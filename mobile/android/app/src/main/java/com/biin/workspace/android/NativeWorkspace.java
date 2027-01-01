package com.biin.workspace.android;

import android.app.AlertDialog;
import android.app.DatePickerDialog;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.os.Build;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.EditText;
import android.widget.HorizontalScrollView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.YearMonth;
import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.function.BooleanSupplier;

import static com.biin.workspace.android.MainActivity.background;

/** Screen state is scoped to a single verified workspace document. */
final class NativeWorkspace {
    private static final int PAGE_SIZE = 30;

    private static final class Page {
        final String route;
        String id = "";
        String query = "";
        LocalDate date = WorkspaceDates.today();
        boolean taxOnly;
        String statusGroup = "";
        int scrollY;
        int limit;
        int billingPage;

        Page(String route) {
            this.route = route;
            resetLimit();
        }

        void resetLimit() { limit = route.equals("overview") ? 5 : PAGE_SIZE; }

        String title() {
            return switch (route) {
                case "overview" -> "总览";
                case "projects" -> "项目";
                case "project" -> "项目详情";
                case "calendar" -> "日历";
                case "entries" -> "流水";
                case "tax" -> "税务提醒";
                case "contacts" -> "往来";
                case "network" -> "协作网络";
                case "billing" -> "服务点与订单";
                case "leads" -> "线索池";
                case "drive" -> "工作云盘";
                case "contracts" -> "合同";
                case "reimbursements" -> "项目报销";
                default -> "我的";
            };
        }

        boolean monthly() {
            return route.equals("overview") || route.equals("entries") || route.equals("tax");
        }

        String webRoute() {
            if (route.equals("network")) return "opc-network";
            return route.equals("project") ? "projects" : route;
        }
    }

    private final MainActivity host;
    private final NativeBridge bridge, assistant, weather, identity;
    private final BooleanSupplier trusted;
    private long viewTicket;
    private String scope = "";
    private String restoredAt = "";
    private final NativeGuide guide;
    private final NativeSnapshots snapshots = new NativeSnapshots();
    private final NativeThumbnails thumbnails;
    private TextView freshness;
    private boolean stale, offline;
    private boolean openingProject;
    private final ArrayDeque<Page> history = new ArrayDeque<>();
    private Page page;
    private ScrollView scroll;
    private JSONObject snapshot;
    private LinearLayout rows;
    private AlertDialog dialog;
    private NativeEditor editor;
    private Enrollment enrollment;
    private ServiceBilling billing;

    void picked(android.net.Uri uri) {
        if (enrollment != null && trusted.getAsBoolean()) enrollment.picked(uri);
    }

    void support() {
        if (!inBrowser && !suspended && page.route.equals("more")) {
            bridge.send("enroll", Enrollment.request("support"), response -> {
                if (response == null || !response.optBoolean("ok")) host.notice("暂时无法读取反馈渠道，请稍后重试。");
                else Enrollment.support(host, response.optJSONObject("support"), this::show);
            });
        }
    }
    private boolean inBrowser;
    private boolean suspended;
    private boolean wide;
    private boolean resumeAfterEdit;
    private final NearbyCity nearby;
    private OverviewPrivacy privacy;
    private TodayHeader todayHeader;

    NativeWorkspace(MainActivity host, WebView source, WorkspaceOrigin origin, BooleanSupplier trusted) {
        this.host = host;
        this.trusted = trusted;
        identity = new NativeBridge(source, origin, trusted);
        bridge = new NativeBridge(source, origin, trusted);
        assistant = new NativeBridge(source, origin, trusted);
        weather = new NativeBridge(source, origin, trusted);
        guide = new NativeGuide(host, new NativeBridge(source, origin, trusted), new NativeBridge(source, origin, trusted));
        nearby = new NearbyCity(host);
        thumbnails = new NativeThumbnails(host, new NativeBridge(source, origin, trusted));
    }

    void help() {
        if (!inBrowser && !suspended && page != null) guide.open(page.route.equals("more") ? "profile" : page.route, page.route.equals("project") ? page.id : "");
    }

    LinearLayout helpHeading(String title, String topic) {
        LinearLayout bar = horizontal();
        bar.addView(heading(title), new LinearLayout.LayoutParams(0, -2, 1));
        bar.addView(host.helpIcon(() -> guide.open(topic)));
        return bar;
    }

    void locationResult() { nearby.permissionResult(); }

    private void cancelHeader() {
        nearby.cancel();
        assistant.cancel();
        weather.cancel();
    }

    boolean showingWeb() { return inBrowser; }

    private void cancelRestore() {
        viewTicket++;
        identity.cancel();
    }

    private void forgetSavedPages() {
        cancelRestore();
        scope = "";
        snapshots.clear();
        thumbnails.clear();
    }

    void webOpened() {
        forgetSavedPages();
        bridge.cancel();
        rememberPosition();
        inBrowser = true;
        clearContent();
    }

    void tab(String route) {
        history.clear();
        page = new Page(route);
        load();
    }

    void open(String route) {
        switch (route) {
            case "leads", "tax", "contacts", "drive", "contracts", "reimbursements", "billing" ->
                    push(new Page(route));
            case "tax-desk" -> host.shortcut("tax");
            case "opc-network" -> push(new Page("network"));
            default -> host.shortcut(route);
        }
    }

    boolean back() {
        if (!inBrowser && history.isEmpty()) {
            if (page.route.equals("overview")) return false;
            tab("overview");
        } else {
            if (!inBrowser) page = history.pop();
            load();
        }
        return true;
    }

    void close() {
        forgetSavedPages();
        bridge.cancel();
        if (editor != null) editor.dismiss();
        if (dialog != null) dialog.dismiss();
        clearContent();
        guide.dispose();
        history.clear();
    }

    void suspend() {
        if (inBrowser) return;
        if (enrollment != null && enrollment.picking) return; // Secure dialog awaits the system file picker.
        if (enrollment != null) enrollment.close();
        suspended = true;
        forgetSavedPages();
        guide.close();
        cancelHeader();
        if (editor != null) {
            resumeAfterEdit = true;
            return; // Keep form input and never replay a pending write.
        }
        rememberPosition();
        bridge.cancel();
        if (dialog != null) dialog.dismiss();
        if (scroll != null) scroll.setVisibility(View.INVISIBLE);
    }

    void resume() {
        if (!suspended) return;
        suspended = false;
        if (editor == null) load();
    }

    void reload() {
        rememberPosition();
        load();
    }

    void resize() {
        if (snapshot != null && !inBrowser && editor == null && dialog == null && !page.route.equals("overview") && wide != useColumns()) {
            rememberPosition();
            render();
        }
    }

    private boolean useColumns() {
        var config = host.getResources().getConfiguration();
        return config.screenWidthDp >= 365 && config.fontScale < 1.3f;
    }

    private void rememberPosition() {
        if (scroll != null && snapshot != null) page.scrollY = scroll.getScrollY();
    }

    private void clearContent() {
        if (enrollment != null) enrollment.close();
        enrollment = null;
        billing = null;
        thumbnails.cancel();
        freshness = null;
        stale = offline = false;
        restoredAt = "";
        guide.close();
        openingProject = false;
        cancelHeader();
        privacy = null;
        todayHeader = null;
        snapshot = null;
        rows = null;
        scroll = null;
    }

    private void push(Page next) {
        rememberPosition();
        history.push(page);
        page = next;
        load();
    }

    private boolean currentView(long ticket) {
        return ticket == viewTicket && !suspended && !inBrowser && trusted.getAsBoolean();
    }

    private void restorePage(String key) {
        long ticket = viewTicket;
        host.previousPages.ifPresent(() -> {
            if (!currentView(ticket)) return;
            // Auth and the normal page read run independently. The cached copy
            // can never delay or replace a newer successful response.
            identity.send("cacheIdentity", new HashMap<>(), result -> {
                if (!currentView(ticket)) return;
                String confirmed = PreviousPages.scope(result);
                if (confirmed.isEmpty()) {
                    snapshots.clear();
                    thumbnails.clear();
                    scope = "";
                    host.previousPages.erase();
                    return;
                }
                if (!scope.isEmpty() && !scope.equals(confirmed)) {
                    snapshots.clear();
                    thumbnails.clear();
                }
                scope = confirmed;
                host.previousPages.restore(confirmed, key, saved -> {
                    if (!currentView(ticket) || snapshot != null || !scope.equals(confirmed)) return;
                    restoredAt = DateTimeFormatter.ofPattern("M月d日 HH:mm", Locale.CHINA)
                            .format(Instant.ofEpochMilli(saved.time).atZone(ZoneId.of("Asia/Shanghai")));
                    stale = true;
                    snapshot = saved.data;
                    render();
                });
            });
        });
    }

    private String freshnessLabel() {
        if (restoredAt.isEmpty()) return offline ? "更新失败 · 正在显示上次数据，请刷新" : "上次数据 · 正在更新";
        return restoredAt + (offline ? " 的数据 · 更新失败，请刷新" : " 的数据 · 正在更新");
    }

    private void load() {
        cancelRestore();
        bridge.cancel();
        clearContent();
        inBrowser = false;
        if (suspended) return;
        if (page.route.equals("more")) {
            host.showMore();
            return;
        }
        String top = history.isEmpty() ? page.route : history.getLast().route;
        host.updateSelected(top);
        host.setHeader(page.title(), !history.isEmpty(), true);
        String key = NativeSnapshots.key(page.route, YearMonth.from(page.date).toString(), page.id);
        snapshot = snapshots.read(key);
        if (snapshot != null) {
            stale = true;
            render();
        } else {
            LinearLayout loading = host.panel();
            loading.setGravity(Gravity.CENTER);
            ProgressBar spinner = new ProgressBar(host);
            spinner.setContentDescription("正在加载" + page.title());
            loading.addView(spinner);
            scroll = host.showPanel(loading);
            if (key != null) restorePage(key);
        }
        Map<String, Object> query = new HashMap<>();
        if (page.route.equals("billing")) {
            query.put("action", "status");
            query.put("platform", "android");
            query.put("page", page.billingPage);
        }
        if (page.monthly()) query.put("month", YearMonth.from(page.date).toString());
        if (page.route.equals("project")) query.put("id", page.id);
        bridge.send(page.route, query, result -> {
            if (result == null || !result.optBoolean("ok")) {
                int status = result == null ? 0 : result.optInt("status");
                boolean temporary = status == 0 || status == 408 || status >= 500;
                if (stale && temporary) {
                    offline = true;
                    if (freshness != null) freshness.setText(freshnessLabel());
                    return;
                }
                if (!temporary) {
                    forgetSavedPages();
                    if (status == 401 || status == 403 || status == 404) host.previousPages.erase();
                }
                clearContent();
                offline = temporary;
                if (dialog != null) dialog.dismiss();
                showFailure(result);
                return;
            }
            cancelRestore();
            if (key != null) {
                String freshScope = PreviousPages.scope(result);
                if (!scope.isEmpty() && !scope.equals(freshScope)) {
                    snapshots.clear();
                    thumbnails.clear();
                    if (dialog != null) dialog.dismiss();
                }
                scope = freshScope;
                host.previousPages.save(key, result);
            }
            snapshots.save(key, result);
            if (stale) {
                rememberPosition();
                cancelHeader();
                todayHeader = null;
                stale = false;
                freshness = null;
            }
            snapshot = result;
            render();
        });
    }

    private void showFailure(JSONObject response) {
        int status = response == null ? 0 : response.optInt("status");
        if (status == 401) {
            host.signInAgain();
            return;
        }
        LinearLayout panel = host.panel();
        String message = response == null ? "" : response.optString("error");
        add(panel, heading(status == 403 ? "当前账号无权查看" : "暂时无法读取" + page.title()), 14);
        if (!message.isEmpty()) add(panel, host.text(message, 15, host.muted, false), 8);
        if (status == 409 && page.route.equals("billing") && response.optBoolean("needsNetwork")) {
            add(panel, action("前往协作网络", true, () -> open("opc-network")), 20);
        } else if (status != 403) add(panel, action("重新加载", true, this::load), 20);
        if (page.route.equals("overview")) shortcuts(panel);
        if (status != 403 && page.route.equals("network")) {
            add(panel, host.text("中台已解除接入？请在「管理连接」选择「恢复原号」，使用运营方提供的恢复邀请。", 14, host.muted, false), 18);
            add(panel, action("管理连接", false, () -> host.shortcut("opc-network")), 12);
        } else if (status != 403 && !page.route.equals("billing")) webButton(panel);
        scroll = host.showPanel(panel);
    }

    private void joinNetwork(Map<String, Object> input) {
        if (suspended || inBrowser || snapshot == null || !page.route.equals("network")
                || !snapshot.optBoolean("canJoin")) return;
        snapshot = null;
        page.scrollY = 0;
        LinearLayout panel = host.panel();
        add(panel, heading("正在加入协作网络"), 20);
        add(panel, host.text("如果连接中断，请先刷新核对结果。", 14, host.muted, false), 12);
        scroll = host.showPanel(panel);
        bridge.send("joinNetwork", input, result -> {
            if (result == null || !result.optBoolean("ok") || !result.optBoolean("connected")) {
                showFailure(result);
                return;
            }
            snapshot = result;
            render();
        });
    }

    private void render() {
        wide = useColumns();
        boolean overview = page.route.equals("overview");
        LinearLayout panel = host.panel(20);
        if (stale) {
            freshness = host.text(freshnessLabel(), 13, host.muted, false);
            add(panel, freshness, 0);
        }
        if (page.route.equals("billing")) {
            if (billing == null) {
                long ticket = viewTicket;
                billing = new ServiceBilling(host, bridge, this::show, index -> {
                    page.billingPage = index;
                    page.scrollY = 0;
                    load();
                }, () -> currentView(ticket) && snapshot != null
                        && page.route.equals("billing") && billing != null);
            }
            billing.draw(panel, snapshot.optJSONObject("billing"), page.billingPage);
            scroll = host.showPanel(panel);
            return;
        }
        if (page.route.equals("network")) {
            if (enrollment != null) enrollment.close();
            enrollment = new Enrollment(host, bridge, this::show, this::reload);
            new NetworkDesk(host, this, snapshot, this::show, this::joinNetwork).draw(panel, enrollment);
            boolean recover = snapshot.optBoolean("revoked") || snapshot.optBoolean("needsRecovery");
            add(panel, action(recover ? "管理连接" : "打开完整协作工作台", recover, () -> host.shortcut("opc-network")), 24);
            scroll = host.showPanel(panel);
            return;
        }
        if (overview) {
            overview(panel);
        } else if (page.route.equals("project")) {
            projectSummary(panel);
        } else {
            if (page.monthly() || page.route.equals("calendar")) period(panel);
            String subtitle = snapshot.optString("subtitle");
            if (!subtitle.isEmpty() && !subtitle.equals(YearMonth.from(page.date).toString())) {
                add(panel, host.text(subtitle, 14, host.muted, false), 6);
            }
            metrics(panel);
        }
        if (page.route.equals("project")) {
            add(panel, heading("项目排期"), 22);
        } else if (page.route.equals("calendar")) {
            dates(panel);
            taxFilter(panel);
        } else if (!overview) {
            search(panel);
        }
        if (snapshot.optBoolean("canWrite")) {
            if (page.route.equals("calendar")) add(panel, createButton("添加个人日程", () -> edit(null)), 12);
            if (page.route.equals("leads")) add(panel, createButton("记录线索", () -> edit(null)), 12);
            JSONObject settings = snapshot.optJSONObject("taxCalendar");
            if (page.route.equals("tax") && settings != null) {
                String label = settings.optBoolean("configured") ?
                        (settings.optBoolean("enabled") ? "提醒设置 · 已加入全局日历和待办" : "提醒设置 · 未加入全局日历和待办")
                        : "先在工作台核定税务身份";
                Button configure = action(label, false, () -> {
                    if (settings.optBoolean("configured")) edit("taxCalendar", settings);
                    else host.shortcut("tax");
                });
                configure.setContentDescription("提醒设置，" + label.substring(label.lastIndexOf(' ') + 1));
                configure.setCompoundDrawablesRelativeWithIntrinsicBounds(R.drawable.ic_calendar, 0, R.drawable.ic_next, 0);
                configure.setCompoundDrawableTintList(ColorStateList.valueOf(host.accent));
                add(panel, configure, 12);
            }
        }
        if (page.route.equals("contracts") && snapshot.optBoolean("canReview")) {
            add(panel, action("审查对方合同", false, () -> studioAction("review", "")), 10);
        }
        if (page.route.equals("leads") && snapshot.optBoolean("canPitch")) {
            add(panel, action("协作线索与共担", false, () -> host.shortcut("network-pitches")), 8);
        }
        if (page.route.equals("tax") || page.route.equals("leads")) scopeBar(panel);
        rows = host.column();
        add(panel, rows, 6);
        drawRows();
        if (overview) {
            homeGroup(panel, "进行中的项目", "查看全部", "projects", snapshot.optJSONArray("projects"));
            homeGroup(panel, "最近的业务", "全部流水", "entries", snapshot.optJSONArray("recentEntries"));
            shortcuts(panel);
        }
        webButton(panel);
        scroll = host.showPanel(panel);
        boolean projectFab = page.route.equals("projects") && snapshot.optBoolean("canCreate");
        boolean entryFab = page.route.equals("entries") && snapshot.optBoolean("canWrite");
        if (projectFab || entryFab) {
            ImageView create = host.iconButton(R.drawable.ic_add, projectFab ? "新建项目" : "记一笔业务", () -> {
                if (projectFab) projectAction("create");
                else host.shortcut("quick-entry");
            });
            create.setBackground(host.actionBackground(29));
            create.setColorFilter(host.onAction);
            host.floatOver(scroll, create, true);
        } else if (page.route.equals("project")) projectBar();
        int position = page.scrollY;
        ScrollView current = scroll;
        current.post(() -> current.scrollTo(0, position));
        if (page.route.equals("tax") && !page.id.isEmpty()) {
            JSONArray items = snapshot.optJSONArray("items");
            String target = page.id;
            page.id = "";
            for (int i = 0; items != null && i < items.length(); i++) {
                JSONObject row = items.optJSONObject(i);
                if (row != null && target.equals(row.optString("id"))) {
                    detail(row);
                    return;
                }
            }
            host.notice("该提醒已更新，请核对当前清单。");
        }
    }

    private void projectSummary(LinearLayout panel) {
        LinearLayout title = host.column();
        add(title, host.text("项目情况", 14, host.accent, true), 10);
        add(title, heading(snapshot.optString("title")), 5);
        String meta = snapshot.optString("subtitle");
        if (!meta.isEmpty()) add(title, host.text(meta, 14, host.muted, false), 4);
        JSONArray metrics = snapshot.optJSONArray("metrics");
        FinancialOverview card = new FinancialOverview(host, title,
                metrics == null ? new JSONArray() : metrics, false);
        if (snapshot.optBoolean("canLifecycle")) {
            Button lifecycle = action("全周期管理", false, () -> projectAction("lifecycle"));
            lifecycle.setCompoundDrawablesRelativeWithIntrinsicBounds(R.drawable.ic_calendar, 0, R.drawable.ic_next, 0);
            lifecycle.setCompoundDrawableTintList(ColorStateList.valueOf(host.accent));
            lifecycle.setCompoundDrawablePadding(host.dp(8));
            lifecycle.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
            lifecycle.setBackground(host.buttonBackground(host.accentContainer));
            lifecycle.setPaddingRelative(host.dp(14), host.dp(8), host.dp(10), host.dp(8));
            add(card, lifecycle, 18);
        }
        add(panel, card, 6);
        if (snapshot.optBoolean("canFinance")) {
            LinearLayout finance = host.column();
            int inset = host.dp(18);
            finance.setPadding(inset, inset, inset, inset);
            finance.setBackground(host.buttonBackground(host.surface));
            finance.setFocusable(true);
            finance.setOnClickListener(v -> host.shortcut("finance"));
            TextView link = host.text("资金与收益", 17, host.text, true);
            link.setCompoundDrawablesRelativeWithIntrinsicBounds(0, 0, R.drawable.ic_next, 0);
            link.setCompoundDrawableTintList(ColorStateList.valueOf(host.muted));
            add(finance, link, 0);
            add(finance, host.text("查看全部协作资金单，按项目核对收付与分成。", 14, host.muted, false), 8);
            add(panel, finance, 18);
        }
    }

    private Button projectSide(String title, int icon, Runnable click) {
        Button button = action(title, false, click);
        button.setBackground(host.buttonBackground(Color.TRANSPARENT));
        button.setContentDescription(title.equals("更多") ? "更多项目操作" : title);
        button.setMinWidth(host.dp(48));
        button.setMinimumWidth(host.dp(48));
        button.setTextSize(14);
        button.setCompoundDrawablesRelativeWithIntrinsicBounds(icon, 0, 0, 0);
        button.setCompoundDrawableTintList(ColorStateList.valueOf(host.text));
        button.setTextColor(host.text);
        button.setCompoundDrawablePadding(host.dp(4));
        return button;
    }

    private void projectBar() {
        LinearLayout bar = horizontal();
        bar.setGravity(Gravity.CENTER);
        int pad = host.dp(8);
        bar.setPadding(pad, pad, pad, pad);
        bar.setBackground(host.floatingGlass());
        Button contracts = projectSide("合同", R.drawable.ic_entries, () -> projectAction("contracts"));
        Button more = projectSide("更多", R.drawable.ic_ellipsis, this::projectMenu);
        Button record = createButton("记业务", () -> projectAction("entry"));
        record.setContentDescription("记业务");
        record.setCompoundDrawablePadding(host.dp(4));
        record.setPadding(pad, host.dp(6), pad, host.dp(6));
        record.setTextSize(16);
        record.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        record.addOnLayoutChangeListener((v, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
            float textWidth = record.getPaint().measureText(record.getText().toString());
            int iconWidth = record.getCompoundDrawablesRelative()[0].getIntrinsicWidth();
            int start = Math.max(0, (int) ((right - left - iconWidth - record.getCompoundDrawablePadding() - textWidth) / 2));
            if (start != record.getPaddingStart()) record.setPaddingRelative(start, host.dp(6), 0, host.dp(6));
        });
        if (snapshot.optBoolean("canContracts")) bar.addView(contracts);
        if (snapshot.optBoolean("canRecord")) bar.addView(record, new LinearLayout.LayoutParams(0, -2, 1));
        if (snapshot.optBoolean("canEdit") || snapshot.optBoolean("canReview") || snapshot.optBoolean("canPitch")) bar.addView(more);
        if (bar.getChildCount() == 0) return;
        host.floatOver(scroll, bar, false);
        android.content.res.Configuration config = host.getResources().getConfiguration();
        int fullWidth = config.screenWidthDp >= 470 ? host.dp(424) : -1;
        if (fullWidth > 0 && bar.getLayoutParams() instanceof android.widget.FrameLayout.LayoutParams expanded) {
            expanded.width = fullWidth;
            expanded.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
            bar.setLayoutParams(expanded);
        }
        boolean small = config.screenWidthDp < 330 || config.fontScale > 1.15f;
        projectLabels(contracts, more, small);
        if (!android.animation.ValueAnimator.areAnimatorsEnabled() || config.fontScale > 1.15f || record.getParent() == null) return;
        scroll.setOnScrollChangeListener(new View.OnScrollChangeListener() {
            int anchor;
            boolean compact;
            @Override public void onScrollChange(View view, int x, int y, int oldX, int oldY) {
                anchor = compact ? Math.max(anchor, y) : Math.min(anchor, y);
                if (compact ? y > host.dp(24) && anchor - y < host.dp(44)
                        : y < host.dp(96) || y - anchor < host.dp(52)) return;
                if (!(bar.getParent() instanceof android.widget.FrameLayout frame)) return;
                compact = !compact;
                anchor = y;
                android.transition.TransitionManager.beginDelayedTransition(frame,
                        new android.transition.ChangeBounds().setDuration(180));
                android.widget.FrameLayout.LayoutParams bounds = (android.widget.FrameLayout.LayoutParams) bar.getLayoutParams();
                bounds.width = compact ? Math.min(host.dp(236), frame.getWidth() - bounds.leftMargin - bounds.rightMargin) : fullWidth;
                bounds.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
                bar.setLayoutParams(bounds);
                projectLabels(contracts, more, compact || small);
            }
        });
    }

    private void projectLabels(Button contracts, Button more, boolean iconsOnly) {
        contracts.setText(iconsOnly ? "" : "合同");
        more.setText(iconsOnly ? "" : "更多");
        int inset = host.dp(iconsOnly ? 12 : 8);
        for (Button side : new Button[]{contracts, more}) {
            side.setCompoundDrawablePadding(iconsOnly ? 0 : host.dp(4));
            side.setPadding(inset, 0, inset, 0);
            side.setLayoutParams(new LinearLayout.LayoutParams(host.dp(iconsOnly ? 48 : 76), -2));
        }
    }

    private void projectMenu() {
        LinearLayout items = host.panel();
        if (snapshot.optBoolean("canEdit")) add(items, action("编辑", false, () -> {
            dialog.dismiss();
            projectAction("edit");
        }), 12);
        if (snapshot.optBoolean("canReview")) add(items, action("审查对方合同", false, () -> {
            dialog.dismiss();
            studioAction("review", page.id);
        }), 10);
        if (snapshot.optBoolean("canPitch")) add(items, action("前期投入与协作", false, () -> {
            dialog.dismiss();
            studioAction("projectPitch", page.id);
        }), 10);
        show(new AlertDialog.Builder(host).setView(items).setNegativeButton("取消", null).create());
    }

    private void studioAction(String operation, String id) {
        if (openingProject || suspended || inBrowser || snapshot == null) return;
        if (stale) { host.notice("请在数据更新后操作。"); return; }
        Map<String, Object> args = new HashMap<>();
        boolean report = operation.equals("report");
        if (!report) args.put("operation", operation);
        args.put("id", id);
        openingProject = true;
        host.openingProject(true);
        bridge.send(report ? "contactReport" : "studioAction", args, result -> {
            openingProject = false;
            host.openingProject(false);
            if (result != null && result.optBoolean("ok")) host.showProjectAction();
            else if (result != null && result.optInt("status") == 401) host.signInAgain();
            else host.notice(result == null ? "请刷新工作台后重试。" : result.optString("error", "未能打开，请先完成表单。"));
        });
    }

    private void projectAction(String operation) {
        if (openingProject || suspended || inBrowser || snapshot == null) return;
        if (stale) { host.notice("请在数据更新后操作。"); return; }
        boolean list = page.route.equals("projects");
        boolean detail = page.route.equals("project") && !page.id.trim().isEmpty();
        boolean allowed = switch (operation) {
            case "create" -> list && snapshot.optBoolean("canCreate");
            case "edit" -> detail && snapshot.optBoolean("canEdit");
            case "entry" -> detail && snapshot.optBoolean("canRecord");
            case "contracts" -> detail && snapshot.optBoolean("canContracts");
            case "lifecycle" -> detail && snapshot.optBoolean("canLifecycle");
            default -> false;
        };
        if (!allowed) return;
        Map<String, Object> input = new HashMap<>();
        input.put("operation", operation);
        if (!operation.equals("create")) input.put("id", page.id);
        openingProject = true;
        host.openingProject(true);
        bridge.send("projectAction", input, result -> {
            openingProject = false;
            host.openingProject(false);
            if (result != null && result.optBoolean("ok")) host.showProjectAction();
            else if (result != null && result.optInt("status") == 401) host.signInAgain();
            else host.notice(result == null ? "暂时无法打开，请刷新后重试。" : result.optString("error", "请刷新后重试。"));
        });
    }

    private void overview(LinearLayout panel) {
        if (todayHeader == null) {
            privacy = new OverviewPrivacy(host, snapshot.optString("accountKey"));
            todayHeader = new TodayHeader(host, snapshot, assistant, weather, nearby, privacy, this::show, stale);
        } else {
            // Toggling visibility is local. Preserve the greeting, pending forecast and any generated brief.
            ((LinearLayout) todayHeader.getParent()).removeView(todayHeader);
            todayHeader.refreshPrivacy();
        }
        add(panel, todayHeader, 0);
        JSONArray metrics = snapshot.optJSONArray("metrics");
        if (metrics != null && metrics.length() > 0) {
            LinearLayout title = horizontal();
            boolean compact = host.getResources().getConfiguration().fontScale > 1.05f
                    || host.getResources().getConfiguration().screenWidthDp < 360;
            if (compact) title.setOrientation(LinearLayout.VERTICAL);
            LinearLayout heading = horizontal();
            TextView label = heading("经营情况");
            label.setTextSize(19);
            heading.addView(label);
            ImageView eye = host.iconButton(privacy.hidden() ? R.drawable.ic_eye_closed : R.drawable.ic_eye_open,
                    privacy.hidden() ? "显示首页金额" : "隐藏首页金额", () -> {
                        rememberPosition();
                        privacy.toggle();
                        render();
                    });
            eye.setColorFilter(host.muted);
            heading.addView(eye, new LinearLayout.LayoutParams(host.dp(48), host.dp(48)));
            if (compact) title.addView(heading, new LinearLayout.LayoutParams(-1, -2));
            else title.addView(heading, new LinearLayout.LayoutParams(0, -2, 1));
            LinearLayout controls = horizontal();
            ImageView previous = host.iconButton(R.drawable.ic_previous, "上个月", () -> shiftMonth(-1));
            ImageView next = host.iconButton(R.drawable.ic_next, "下个月", () -> shiftMonth(1));
            previous.setEnabled(WorkspaceDates.valid(page.date.minusMonths(1)));
            next.setEnabled(WorkspaceDates.valid(page.date.plusMonths(1)));
            controls.addView(previous);
            Button month = action(YearMonth.from(page.date).toString(), false, this::chooseMonth);
            month.setContentDescription("核算月份 " + WorkspaceDates.month(page.date));
            month.setMinimumWidth(host.dp(58));
            month.setMinWidth(host.dp(58));
            month.setBackground(host.buttonBackground(Color.TRANSPARENT));
            month.setTextSize(14);
            month.setPadding(0, 0, 0, 0);
            if (compact) controls.addView(month, new LinearLayout.LayoutParams(0, -2, 1));
            else controls.addView(month);
            controls.addView(next);
            title.addView(controls, new LinearLayout.LayoutParams(compact ? -1 : -2, -2));
            add(panel, new FinancialOverview(host, title, metrics, privacy.hidden()), 14);
        }
        if (snapshot.optBoolean("canWrite") && snapshot.optLong("revision", -1) >= 0) {
            Button lead = createButton("记线索", () -> edit(null));
            lead.setTextSize(16);
            add(panel, lead, 14);
        }
        JSONArray agenda = snapshot.optJSONArray("agenda");
        if (agenda != null) {
            boolean previousDay = stale && !WorkspaceDates.today().toString().equals(snapshot.optString("date"));
            section(panel, previousDay ? "上次排期" : "工作排期", "全部排期", "calendar");
            if (agenda.length() == 0) add(panel, host.text(previousDay ? "当日暂无安排" : "今天暂无安排", 15, host.muted, false), 8);
            for (int i = 0; i < Math.min(3, agenda.length()); i++) add(panel, row(agenda.optJSONObject(i)), 0);
        }
        String title = snapshot.optString("subtitle");
        if (title.isEmpty() || metrics != null && metrics.length() > 0) title = "待处理";
        JSONArray items = snapshot.optJSONArray("items");
        add(panel, heading(title + (items != null && items.length() > 0 ? "  " + items.length() : "")), 26);
        taxFilter(panel);
    }

    private void taxFilter(LinearLayout panel) {
        JSONArray items = snapshot.optJSONArray("items");
        page.taxOnly = false;
        for (int i = 0; items != null && i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item == null || !"tax".equals(item.optString("kind"))) continue;
            android.widget.CheckBox filter = new android.widget.CheckBox(host);
            filter.setText("只看税务");
            filter.setMinHeight(host.dp(48));
            filter.setTextColor(host.accent);
            filter.setOnCheckedChangeListener((v, selected) -> {
                page.taxOnly = selected;
                page.resetLimit();
                drawRows();
            });
            add(panel, filter, 4);
            break;
        }
    }

    private void homeGroup(LinearLayout panel, String title, String action, String route, JSONArray list) {
        if (list == null || list.length() == 0) return;
        section(panel, title, action, route);
        LinearLayout group = host.column();
        group.setPaddingRelative(host.dp(16), host.dp(4), host.dp(12), host.dp(4));
        group.setBackground(host.glass());
        for (int i = 0; i < Math.min(4, list.length()); ++i) {
            JSONObject item = list.optJSONObject(i);
            if (item == null) continue;
            if (i > 0) {
                View line = new View(host);
                line.setBackgroundColor((host.muted & 0x00ffffff) | 0x20000000);
                group.addView(line, new LinearLayout.LayoutParams(-1, 1));
            }
            LinearLayout tile = horizontal();
            tile.setPadding(0, host.dp(13), 0, host.dp(13));
            tile.setBackground(host.buttonBackground(Color.TRANSPARENT));
            tile.setFocusable(true);
            tile.setOnClickListener(v -> detail(item));
            LinearLayout summary = host.column();
            TextView label = host.text(shown(item.optString("title")), 16, host.text, true);
            label.setMaxLines(2);
            label.setEllipsize(android.text.TextUtils.TruncateAt.END);
            add(summary, label, 0);
            String secondary = shown(item.optString("subtitle"));
            String date = item.optString("date");
            if (!date.isEmpty()) secondary = date + (secondary.isEmpty() ? "" : "  ·  " + secondary);
            if (!secondary.isEmpty()) add(summary, host.text(secondary, 13, host.muted, false), 5);
            String value = shown("amount", item.optString("amount"));
            String badge = value.isEmpty() ? shown(item.optString("status")) : value;
            TextView tag = host.text(badge, 14, host.accent, true);
            tag.setFontFeatureSettings("tnum");
            tile.addView(summary, new LinearLayout.LayoutParams(0, -2, 1));
            if (!badge.isEmpty()) {
                if (wide && badge.length() <= 12) {
                    tag.setPaddingRelative(host.dp(10), 0, host.dp(8), 0);
                    tile.addView(tag);
                } else add(summary, tag, 6);
            }
            ImageView next = new ImageView(host);
            next.setImageResource(R.drawable.ic_next);
            next.setColorFilter(host.muted);
            tile.addView(next);
            add(group, tile, 0);
        }
        add(panel, group, 6);
    }

    private void section(LinearLayout panel, String title, String action, String route) {
        LinearLayout bar = horizontal();
        bar.addView(heading(title), new LinearLayout.LayoutParams(0, -2, 1));
        Button all = action(action, false, () -> {
            if (route.equals("entries")) {
                Page next = new Page("entries");
                next.date = page.date;
                push(next);
            } else tab(route);
        });
        all.setTextSize(14);
        all.setPadding(host.dp(8), 0, 0, 0);
        all.setBackground(host.buttonBackground(Color.TRANSPARENT));
        bar.addView(all);
        add(panel, bar, 20);
    }

    private void chooseMonth() {
        LocalDate date = page.date;
        DatePickerDialog picker = new DatePickerDialog(host, (view, year, index, day) -> {
            if (dialog != null) selectDate(LocalDate.of(year, index + 1, day));
        }, date.getYear(), date.getMonthValue() - 1, date.getDayOfMonth());
        if (page.route.equals("overview")) {
            picker.setButton(AlertDialog.BUTTON_NEUTRAL, "本月", (sheet, which) -> selectDate(WorkspaceDates.today()));
        }
        show(picker);
    }

    private void shortcuts(LinearLayout panel) {
        LinearLayout bar = horizontal();
        String[] names = {"线索池", "项目报销", "税务提醒"};
        String[] routes = {"leads", "reimbursements", "tax"};
        int[] icons = {R.drawable.ic_lead, R.drawable.ic_entries, R.drawable.ic_tax};
        for (int i = 0; i < routes.length; i++) {
            String route = routes[i];
            Button button = action(names[i], false, () -> open(route));
            button.setBackground(host.buttonBackground(Color.TRANSPARENT));
            button.setPadding(host.dp(2), host.dp(12), host.dp(2), host.dp(12));
            button.setCompoundDrawablesRelativeWithIntrinsicBounds(0, icons[i], 0, 0);
            button.setCompoundDrawableTintList(ColorStateList.valueOf(host.accent));
            button.setCompoundDrawablePadding(host.dp(6));
            equalWidth(bar, button);
        }
        add(panel, bar, 14);
    }

    private void webButton(LinearLayout panel) {
        String text = switch (page.route) {
            case "overview" -> "进入完整工作台";
            case "project", "projects" -> "打开项目管理";
            case "calendar" -> "管理工作日历";
            case "tax" -> "打开税务与月结";
            case "entries" -> "管理收支与报销";
            default -> "在工作台管理" + page.title();
        };
        Button open = action(text, false, () -> host.shortcut(page.webRoute()));
        if (page.route.equals("project")) open.setBackground(host.buttonBackground(Color.TRANSPARENT));
        add(panel, open, 18);
    }

    private void period(LinearLayout panel) {
        LinearLayout bar = horizontal();
        ImageView previous = host.iconButton(R.drawable.ic_previous, "上个月", () -> shiftMonth(-1));
        ImageView next = host.iconButton(R.drawable.ic_next, "下个月", () -> shiftMonth(1));
        previous.setEnabled(WorkspaceDates.valid(page.date.minusMonths(1)));
        next.setEnabled(WorkspaceDates.valid(page.date.plusMonths(1)));
        bar.addView(previous);
        Button month = action(WorkspaceDates.month(page.date), false, this::chooseMonth);
        month.setPadding(host.dp(4), 0, host.dp(4), 0);
        bar.addView(month, new LinearLayout.LayoutParams(0, -2, 1));
        bar.addView(next);
        boolean calendar = page.route.equals("calendar");
        Button reset = action(calendar ? "今天" : "本月", false, () -> selectDate(WorkspaceDates.today()));
        reset.setMinWidth(host.dp(56));
        reset.setMinimumWidth(host.dp(56));
        reset.setPadding(host.dp(8), 0, host.dp(8), 0);
        bar.addView(reset);
        add(panel, bar, 0);
    }

    private void shiftMonth(int delta) {
        selectDate(WorkspaceDates.selectMonth(page.date, delta, WorkspaceDates.today()));
    }

    private void selectDate(LocalDate date) {
        if (!WorkspaceDates.valid(date)) {
            host.notice("请选择 2000 至 2099 年之间的日期。");
            return;
        }
        page.date = date;
        page.scrollY = 0;
        page.resetLimit();
        if (page.route.equals("calendar")) render();
        else load();
    }

    private void dates(LinearLayout panel) {
        HorizontalScrollView strip = new HorizontalScrollView(host);
        strip.setHorizontalScrollBarEnabled(false);
        LinearLayout days = horizontal();
        LocalDate first = page.date.withDayOfMonth(1);
        Button selected = null;
        for (int day = 1; day <= first.lengthOfMonth(); day++) {
            LocalDate date = first.withDayOfMonth(day);
            boolean chosen = date.equals(page.date);
            String weekday = "一二三四五六日".substring(date.getDayOfWeek().getValue() - 1, date.getDayOfWeek().getValue());
            Button chip = action(weekday + "\n" + day, chosen, () -> selectDate(date));
            chip.setTextSize(14);
            chip.setContentDescription(WorkspaceDates.day(date));
            chip.setSelected(chosen);
            chip.setPadding(host.dp(8), host.dp(8), host.dp(8), host.dp(8));
            chip.setMinWidth(host.dp(48));
            chip.setMinimumWidth(host.dp(48));
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-2, -2);
            params.setMarginEnd(host.dp(6));
            days.addView(chip, params);
            if (chosen) selected = chip;
        }
        strip.addView(days);
        add(panel, strip, 12);
        Button target = selected;
        strip.post(() -> strip.scrollTo(target.getLeft() - (strip.getWidth() - target.getWidth()) / 2, 0));
        add(panel, heading(WorkspaceDates.day(page.date)), 16);
    }

    private void metrics(LinearLayout panel) {
        JSONArray metrics = snapshot.optJSONArray("metrics");
        if (metrics == null || metrics.length() == 0) return;
        LinearLayout group = host.column();
        group.setBackground(host.glass());
        group.setPadding(host.dp(18), host.dp(4), host.dp(18), host.dp(18));
        LinearLayout line = null;
        for (int i = 0; i < metrics.length(); i++) {
            JSONObject metric = metrics.optJSONObject(i);
            if (metric == null) continue;
            if (line == null || !wide || i % 2 == 0) {
                line = horizontal();
                add(group, line, 14);
            }
            LinearLayout pair = host.column();
            pair.addView(host.text(metric.optString("label"), 13, host.muted, false));
            TextView value = host.text(metric.optString("value"), 20, host.text, true);
            value.setFontFeatureSettings("tnum");
            add(pair, value, 3);
            equalWidth(line, pair);
        }
        add(panel, group, 12);
    }

    private void search(LinearLayout panel) {
        EditText search = new EditText(host);
        search.setSingleLine(true);
        search.setHint("搜索" + page.title());
        search.setText(page.query);
        search.setTextSize(16);
        search.setSaveEnabled(false);
        search.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        search.setImeOptions(EditorInfo.IME_ACTION_SEARCH | EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        search.setTextColor(host.text);
        search.setHintTextColor(host.muted);
        search.setPadding(host.dp(16), host.dp(10), host.dp(16), host.dp(10));
        search.setMinHeight(host.dp(52));
        search.setBackground(host.glass());
        search.setCompoundDrawablesRelativeWithIntrinsicBounds(R.drawable.ic_search, 0, 0, 0);
        search.setCompoundDrawableTintList(ColorStateList.valueOf(host.muted));
        search.setCompoundDrawablePadding(host.dp(12));
        search.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {}
            @Override public void afterTextChanged(Editable text) {
                if (!search.isAttachedToWindow() || snapshot == null) return;
                page.query = text.toString();
                page.resetLimit();
                drawRows();
            }
        });
        add(panel, search, 12);
    }

    private void drawRows() {
        rows.removeAllViews();
        JSONArray items = snapshot.optJSONArray("items");
        String query = page.query.trim().toLowerCase(Locale.ROOT);
        int count = 0;
        for (int i = 0; items != null && i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item == null) continue;
            if (page.route.equals("calendar") && !WorkspaceDates.occurs(
                    item.optString("date"), item.optString("end"), page.date)) continue;
            if (page.taxOnly && !item.optString("kind").equals("tax")) continue;
            if (!query.isEmpty() && !matches(item, query)) continue;
            if (!page.statusGroup.isEmpty() && !inGroup(item, page.statusGroup)) continue;
            if (++count > page.limit) {
                add(rows, action("显示更多", false, () -> {
                    page.limit += PAGE_SIZE;
                    drawRows();
                }), 12);
                break;
            }
            add(rows, row(item), page.route.equals("overview") ? 0 : 8);
        }
        if (count == 0) {
            String message = page.taxOnly ? "当天暂无税务提醒" : !query.isEmpty() ? "没有匹配的记录" : switch (page.route) {
                case "overview" -> "本月暂无待处理事项";
                case "project" -> "暂无排期";
                case "calendar" -> "当天暂无日程";
                case "tax" -> "暂无提醒，请在税务与月结核对设置。";
                default -> "暂无" + page.title() + "记录";
            };
            TextView empty = host.text(message, 16, host.muted, false);
            empty.setGravity(Gravity.CENTER);
            empty.setPadding(0, host.dp(26), 0, host.dp(26));
            add(rows, empty, 8);
        }
    }

    private static boolean matches(JSONObject row, String query) {
        for (String key : new String[]{"title", "subtitle", "detail", "status", "date", "amount", "note"}) {
            if (row.optString(key).toLowerCase(Locale.ROOT).contains(query)) return true;
        }
        return false;
    }

    private static String dateLabel(JSONObject item) {
        String start = item.optString("date");
        String end = item.optString("end");
        String from = item.optString("fromTime");
        String to = item.optString("toTime");
        if (start.isEmpty()) return "";
        String label = switch (item.optString("kind")) {
            case "tax" -> "参考日 ";
            case "lead" -> "跟进 ";
            default -> "";
        };
        if (!end.isEmpty() && !start.equals(end)) return label + start + " 至 " + end;
        if (!from.isEmpty() && !to.isEmpty()) return label + start + "  " + from + "–" + to;
        return label + start;
    }

    private String shown(String value) {
        return privacy == null ? value : privacy.text(value);
    }

    private String shown(String key, String value) {
        if (privacy != null && privacy.hidden() && key.equals("amount") && !value.isEmpty()) return OverviewPrivacy.MASK;
        return shown(value);
    }

    private boolean inGroup(JSONObject item, String group) {
        String status = item.optString("status");
        if (group.isEmpty()) return true;
        if (page.route.equals("tax")) return switch (group) {
            case "先处理" -> status.equals("已过参考日") || status.equals("今天");
            case "待核对" -> !item.optBoolean("done");
            case "已登记" -> item.optBoolean("done");
            default -> false;
        };
        return group.equals(status);
    }

    private void scopeBar(LinearLayout panel) {
        HorizontalScrollView strip = new HorizontalScrollView(host);
        strip.setHorizontalScrollBarEnabled(false);
        LinearLayout chips = horizontal();
        strip.addView(chips);
        boolean tax = page.route.equals("tax");
        JSONArray items = snapshot.optJSONArray("items");
        String[] groups = tax ? new String[]{"", "先处理", "待核对", "已登记"} :
                new String[]{"", "需求沟通", "准备方案", "已提交", "待反馈", "暂停", "已中选", "未中选", "已转商机", "已归档"};
        for (String group : groups) {
            int count = 0;
            for (int i = 0; items != null && i < items.length(); i++) {
                JSONObject item = items.optJSONObject(i);
                if (item != null && inGroup(item, group)) count++;
            }
            if (count == 0 && !group.isEmpty() && !page.statusGroup.equals(group)) continue;
            Button chip = action((group.isEmpty() ? "全部" : group) + "  " + count, false, () -> {
                page.statusGroup = group;
                page.resetLimit();
                for (int i = 0; i < chips.getChildCount(); i++) {
                    Button child = (Button) chips.getChildAt(i);
                    boolean active = group.equals(child.getTag());
                    child.setSelected(active);
                    child.setBackground(host.buttonBackground(active ? host.accentContainer : Color.TRANSPARENT));
                }
                drawRows();
            });
            chip.setTag(group);
            chip.setSelected(page.statusGroup.equals(group));
            chip.setTextSize(14);
            chip.setTextColor("先处理".equals(group) ? host.errorTone : host.accent);
            chip.setBackground(host.buttonBackground(chip.isSelected() ? host.accentContainer : Color.TRANSPARENT));
            chips.addView(chip);
        }
        add(panel, strip, 12);
    }

    private View leadCard(JSONObject item) {
        LinearLayout card = horizontal();
        card.setPaddingRelative(host.dp(16), host.dp(12), host.dp(12), host.dp(12));
        card.setBackground(host.buttonBackground(host.surface));
        card.setOnClickListener(v -> studioAction("lead", item.optString("id")));
        card.setFocusable(true);
        LinearLayout details = host.column();
        TextView name = host.text(item.optString("title"), 17, host.text, true);
        name.setMaxLines(2);
        name.setEllipsize(android.text.TextUtils.TruncateAt.END);
        details.addView(name);
        String next = item.optString("detail");
        if (!next.isEmpty()) add(details, host.text(next, 14, host.muted, false), 4);
        String date = dateLabel(item);
        if (!date.isEmpty()) add(details, host.text(date, 13, host.muted, false), 4);
        card.addView(details, new LinearLayout.LayoutParams(0, -2, 1));
        String phase = item.optString("status");
        Button tag = action(phase, false, () -> studioAction("timeline", item.optString("id")));
        int color = switch (item.optString("ref")) {
            case "paused", "archived" -> host.muted;
            case "lost" -> host.errorTone;
            case "waiting" -> Color.luminance(host.surface) > .5 ? 0xff8f510b : 0xffffbe6f;
            case "submitted", "won" -> Color.luminance(host.surface) > .5 ? 0xff6a42b2 : 0xffc6b3ff;
            default -> host.accent;
        };
        tag.setTextColor(color);
        tag.setTextSize(13);
        tag.setContentDescription(phase + "，查看推进时间线");
        tag.setBackground(host.buttonBackground((color & 0x00ffffff) | 0x16000000));
        card.addView(tag);
        return card;
    }

    private View row(JSONObject item) {
        if ("lead".equals(item.optString("kind")) && snapshot.optBoolean("studioActions") && !stale)
            return leadCard(item);
        LinearLayout card = horizontal();
        boolean home = page.route.equals("overview");
        boolean schedule = page.route.equals("project");
        int inset = schedule ? host.dp(8) : host.dp(12);
        card.setPadding(home || schedule ? 0 : host.dp(16), inset, home || schedule ? 0 : host.dp(10), inset);
        card.setBackground(host.buttonBackground(home || schedule ? Color.TRANSPARENT : host.surface));
        card.setMinimumHeight(host.dp(64));
        card.setFocusable(true);
        card.setOnClickListener(view -> detail(item));
        thumbnails.bind(card, item.optString("previewId"), stale);
        LinearLayout description = host.column();
        String subtitle = shown(item.optString("subtitle"));
        String status = shown(item.optString("status"));
        String value = shown("amount", item.optString("amount"));
        String label = shown(item.optString("title"));
        String date = dateLabel(item);
        if (home && !date.isEmpty() && item.optString("date").equals(snapshot.optString("date"))) {
            date = item.optString("fromTime").isEmpty() ? "全天" : item.optString("fromTime");
            TextView time = host.text(date, 15, host.accent, true);
            time.setFontFeatureSettings("tnum");
            time.setMinWidth(host.dp(54));
            card.addView(time);
            View marker = new View(host);
            marker.setBackground(background(host.accent, host.dp(2)));
            LinearLayout.LayoutParams line = new LinearLayout.LayoutParams(host.dp(3), host.dp(34));
            line.setMarginEnd(host.dp(12));
            card.addView(marker, line);
            date = status = "";
        }
        if (page.route.equals("calendar") && date.startsWith(page.date.toString()) && !date.contains(" 至 ")) {
            date = date.substring(10).trim();
        }
        String meta = date.isEmpty() ? status : status.isEmpty() ? date : date + "  ·  " + status;
        if (!meta.isEmpty()) {
            description.addView(host.text(meta, 13, status.contains("已过参考日") ? host.errorTone : host.accent, true));
        }
        TextView title = host.text(label, 17, host.text, true);
        title.setMaxLines(2);
        title.setEllipsize(android.text.TextUtils.TruncateAt.END);
        if (schedule && wide && !subtitle.isEmpty() && subtitle.length() <= 6) {
            LinearLayout task = horizontal();
            task.addView(title, new LinearLayout.LayoutParams(0, -2, 1));
            TextView phase = host.text(subtitle, 13, host.muted, false);
            phase.setPaddingRelative(host.dp(8), 0, host.dp(4), 0);
            task.addView(phase);
            add(description, task, 2);
        } else {
            add(description, title, 2);
            if (!subtitle.isEmpty()) add(description, host.text(subtitle, 14, host.muted, false), 3);
        }
        if (!value.isEmpty()) add(description, host.text(value, 18, host.accent, true), 6);
        card.addView(description, new LinearLayout.LayoutParams(0, -2, 1));
        if (page.route.equals("calendar") && !stale && snapshot.optBoolean("studioActions")
                && item.optString("kind").equals("task") && !item.optBoolean("done") && !item.optString("date").isEmpty())
            card.addView(action("排期", false, () -> studioAction("schedule", item.optString("id"))));
        if (page.route.equals("contacts") && !stale && snapshot.optBoolean("canReport"))
            card.addView(host.iconButton(R.drawable.ic_search, "查看信息报告", () -> studioAction("report", item.optString("id"))));
        ImageView next = new ImageView(host);
        next.setImageResource(R.drawable.ic_next);
        next.setColorFilter(host.muted);
        card.addView(next);
        return card;
    }

    private void detail(JSONObject item) {
        String kind = item.optString("kind");
        if (kind.equals("project") || kind.equals("receivable")) {
            Page next = new Page("project");
            next.id = item.optString(kind.equals("receivable") ? "ref" : "id");
            push(next);
            return;
        }
        if ((page.route.equals("calendar") || page.route.equals("overview")) && kind.equals("tax")) {
            Page next = new Page("tax");
            next.date = page.date;
            try {
                LocalDate target = LocalDate.parse(item.optString("date"));
                if (WorkspaceDates.valid(target)) next.date = target;
            } catch (java.time.DateTimeException ignored) { /* Older servers may omit the date. */ }
            next.id = item.optString("ref");
            push(next);
            return;
        }
        if (page.route.equals("tax") && snapshot.optBoolean("canWrite")) {
            edit(item);
            return;
        }
        LinearLayout details = describe(item);
        AlertDialog.Builder sheet = new AlertDialog.Builder(host)
                .setView(scrollable(details)).setNegativeButton("关闭", null);
        sheet.setPositiveButton("在工作台查看", (dialog, which) ->
                host.shortcut(kind.equals("entry") ? "entries" : page.webRoute()));
        show(sheet.create());
    }

    LinearLayout describe(JSONObject item) {
        LinearLayout details = host.panel();
        String topic = switch (item.optString("kind")) {
            case "entry" -> "entry";
            case "lead", "follow" -> "leads";
            case "tax" -> "tax";
            case "personal", "task", "milestone", "order" -> page.route.equals("project") ? "project" : "calendar";
            default -> page.route;
        };
        LinearLayout heading = helpHeading(shown(item.optString("title")), topic);
        if (topic.equals("contacts") && snapshot.optBoolean("canReport")) {
            heading.addView(host.iconButton(R.drawable.ic_search, "综合调查报告", () -> {
                if (openingProject || suspended || inBrowser || dialog == null) return;
                dialog.dismiss();
                openingProject = true;
                host.openingProject(true);
                Map<String, Object> input = new HashMap<>();
                input.put("id", item.optString("id"));
                bridge.send("contactReport", input, response -> {
                    openingProject = false;
                    host.openingProject(false);
                    if (response != null && response.optBoolean("ok")) host.showProjectAction();
                    else if (response != null && response.optInt("status") == 401) host.signInAgain();
                    else host.notice("暂时无法打开综合调查报告，请核对权限及工作台版本。");
                });
            }));
        }
        add(details, heading, 2);
        String date = dateLabel(item);
        if (!date.isEmpty()) add(details, host.text(date, 15, host.accent, true), 6);
        for (String key : new String[]{"status", "amount", "subtitle", "detail", "note"}) {
            String value = shown(key, item.optString(key));
            if (!value.isEmpty()) add(details, host.text(value, key.equals("amount") ? 24 : 16,
                    key.equals("status") ? host.accent : host.text, key.equals("amount")), 8);
        }
        JSONArray fields = item.optJSONArray("fields");
        for (int i = 0; fields != null && i < fields.length(); i++) {
            JSONObject field = fields.optJSONObject(i);
            if (field == null || field.optString("value").isEmpty()) continue;
            add(details, host.text(field.optString("label"), 13, host.muted, true), 14);
            add(details, host.text(shown(field.optString("value")), 16, host.text, false), 2);
        }
        JSONArray covers = item.optJSONArray("previewIds");
        for (int i = 0; covers != null && i < covers.length(); i++) {
            LinearLayout row = horizontal();
            row.addView(host.text(covers.length() == 1 ? "附件" : "附件 " + (i + 1), 14, host.muted, false));
            thumbnails.bind(row, covers.optString(i), stale);
            add(details, row, 14);
        }
        return details;
    }

    ScrollView scrollable(View child) {
        ScrollView scrollView = new ScrollView(host);
        scrollView.addView(child);
        return scrollView;
    }

    private void show(AlertDialog next) {
        dialog = next;
        dialog.setOnDismissListener(ignored -> {
            if (dialog == next) dialog = null;
        });
        dialog.show();
    }

    private void edit(JSONObject reminder) {
        edit(page.route.equals("overview") ? "leads" : page.route, reminder);
    }

    private void edit(String route, JSONObject reminder) {
        if (editor != null) return;
        if (stale) { host.notice("请在数据更新后操作。"); return; }
        editor = new NativeEditor(host, this, bridge, snapshot.optLong("revision"), page.date);
        editor.show(route, reminder);
    }

    void editingEnded(boolean refresh, LocalDate day) {
        editor = null;
        if (refresh || resumeAfterEdit) {
            if (refresh) host.previousPages.erase();
            forgetSavedPages();
            resumeAfterEdit = false;
            if (day != null) page.date = day;
            page.query = "";
            page.scrollY = 0;
            load();
        }
    }

    private TextView heading(String value) {
        TextView result = host.text(value, 20, host.text, true);
        if (Build.VERSION.SDK_INT >= 28) result.setAccessibilityHeading(true);
        return result;
    }

    private Button action(String label, boolean primary, Runnable click) {
        Button button = host.button(label, primary);
        button.setOnClickListener(view -> click.run());
        return button;
    }

    private Button createButton(String label, Runnable click) {
        Button button = action(label, true, click);
        button.setCompoundDrawablesRelativeWithIntrinsicBounds(R.drawable.ic_add, 0, 0, 0);
        button.setCompoundDrawableTintList(ColorStateList.valueOf(host.onAction));
        button.setPaddingRelative(host.dp(16), host.dp(8), host.dp(40), host.dp(8));
        return button;
    }

    private LinearLayout horizontal() {
        LinearLayout line = new LinearLayout(host);
        line.setGravity(Gravity.CENTER_VERTICAL);
        return line;
    }

    private void equalWidth(LinearLayout line, View item) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, -2, 1);
        if (line.getChildCount() > 0) params.setMarginStart(host.dp(8));
        line.addView(item, params);
    }

    private void add(LinearLayout parent, View content, int margin) {
        host.addBlock(parent, content, margin, -2);
    }
}
