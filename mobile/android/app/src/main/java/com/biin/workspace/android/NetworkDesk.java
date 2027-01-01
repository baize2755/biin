package com.biin.workspace.android;

import android.app.AlertDialog;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.net.Uri;
import android.text.InputFilter;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Native inbox. Re-read the selected order and permission before presenting actions. */
final class NetworkDesk {
    private final MainActivity host;
    private final NativeWorkspace workspace;
    private final JSONObject data;
    private final Consumer<AlertDialog> present;
    private final Consumer<Map<String, Object>> confirm;
    private final LinearLayout body;
    private final LinearLayout tabs;
    private final String[] labels = {"协作单", "找伙伴", "我的主页"};
    private static final Pattern INVITE = Pattern.compile("^(https://[^\\s/?#@]+?)\\/#join=[A-Za-z0-9_-]{43}$");
    private int shown = 8;

    NetworkDesk(MainActivity host, NativeWorkspace workspace, JSONObject data,
                Consumer<AlertDialog> present, Consumer<Map<String, Object>> confirm) {
        this.host = host;
        this.workspace = workspace;
        this.data = data;
        this.present = present;
        this.confirm = confirm;
        body = host.column();
        tabs = line();
    }

    void draw(LinearLayout panel, Enrollment enrollment) {
        if (!data.optBoolean("connected")) {
            disconnected(panel, enrollment);
            return;
        }
        LinearLayout identity = line();
        identity.addView(host.text(data.optString("myName"), 16, host.text, true), weight());
        identity.addView(host.text("柏应号 " + data.optString("myCode"), 13, host.muted, false));
        add(panel, identity, 8);
        if (data.optBoolean("canPitch")) add(panel, action("协作线索 · 前期投入与共担", false,
                () -> workspace.open("network-pitches")), 12);
        add(panel, tabs, 16);
        add(panel, body, 12);
        select(0);
    }

    private void select(int active) {
        tabs.removeAllViews();
        for (int i = 0; i < labels.length; ++i) {
            final int index = i;
            boolean chosen = index == active;
            LinearLayout choice = host.column();
            choice.setGravity(Gravity.CENTER);
            choice.setMinimumHeight(host.dp(52));
            choice.setBackground(host.buttonBackground(Color.TRANSPARENT));
            choice.setFocusable(true);
            choice.setSelected(chosen);
            choice.setContentDescription(labels[i]);
            choice.setOnClickListener(v -> { shown = 8; select(index); });
            TextView label = host.text(labels[i], 15, chosen ? host.accent : host.muted, chosen);
            label.setGravity(Gravity.CENTER);
            label.setPadding(0, host.dp(8), 0, host.dp(9));
            choice.addView(label);
            View marker = new View(host);
            marker.setBackground(MainActivity.background(chosen ? host.accent : Color.TRANSPARENT, host.dp(2)));
            choice.addView(marker, new LinearLayout.LayoutParams(host.dp(24), host.dp(3)));
            tabs.addView(choice, weight());
        }
        body.removeAllViews();
        if (active == 0) orders();
        if (active == 1) partners();
        if (active == 2) profile();
    }

    private void orders() {
        List<JSONObject> pending = new ArrayList<>(), inbox = new ArrayList<>(), sent = new ArrayList<>(), done = new ArrayList<>();
        JSONArray items = data.optJSONArray("items");
        for (int i = 0; items != null && i < items.length(); ++i) {
            JSONObject item = items.optJSONObject(i);
            if (item == null) continue;
            if (item.optBoolean("done")) done.add(item);
            else if ("pending".equals(item.optString("note"))) pending.add(item);
            else if ("received".equals(item.optString("kind"))) inbox.add(item);
            else sent.add(item);
        }
        LinearLayout focus = card();
        JSONObject first = pending.isEmpty() ? null : pending.get(0);
        add(focus, host.text(first == null ? "暂无待办" : "待我处理  " + pending.size(), 15, host.accent, true), 0);
        if (first != null) {
            add(focus, host.text(first.optString("title"), 21, host.text, true), 10);
            add(focus, hint(partner(first)), 6);
            add(focus, action(first.optString("detail"), true, () -> order(first)), 18);
        } else {
            boolean empty = inbox.isEmpty() && sent.isEmpty();
            add(focus, hint(empty ? "从伙伴主页核对服务、档期和报价，再发出委托。" : "现在轮到伙伴处理。点击下方协作单查看进度。"), 8);
            if (empty) add(focus, action("找合作伙伴", true, () -> select(1)), 14);
        }
        add(body, focus, 0);
        if (first != null) pending.remove(0);
        group("其他待办", pending);
        group("我收到的", inbox);
        group("我发出的", sent);
        group("已结束", done);
        LinearLayout tools = host.column();
        tools.setBackground(host.glass());
        add(tools, link("全部协作单", "network-jobs"), 0);
        add(tools, link("项目合伙与预算", "partnerships"), 0);
        if (data.optBoolean("canFinance")) add(tools, link("资金与收益", "finance"), 0);
        add(body, tools, 22);
    }

    private String partner(JSONObject item) {
        return ("received".equals(item.optString("kind")) ? "来自 " : "发给 ") + item.optString("subtitle");
    }

    private void group(String title, List<JSONObject> values) {
        if (values.isEmpty()) return;
        add(body, host.text(title + "  " + values.size(), 17, host.text, true), 24);
        for (int i = 0; i < Math.min(shown, values.size()); i++) {
            JSONObject item = values.get(i);
            LinearLayout tile = row(item.optString("title"), partner(item), item.optString("detail"));
            tile.setOnClickListener(v -> order(item));
            add(body, tile, 8);
        }
        if (values.size() > shown) more(0);
    }

    private void order(JSONObject item) {
        LinearLayout detail = host.panel(20);
        add(detail, workspace.helpHeading(item.optString("title"), "network"), 4);
        add(detail, hint(partner(item) + " · " + item.optString("ref")), 8);
        add(detail, host.text(item.optString("status"), 15, host.accent, true), 18);
        add(detail, host.text(item.optString("detail"), 18, host.text, true), 6);
        if (!item.optString("date").isEmpty()) add(detail, hint("约定日期  " + item.optString("date")), 8);
        if (!item.optString("amount").isEmpty()) add(detail, hint("约定总额  " + item.optString("amount")), 8);
        add(detail, hint("进入协作单后，核对伙伴与委托名称再办理。此处不会接单或登记付款。"), 18);
        present.accept(new AlertDialog.Builder(host).setView(workspace.scrollable(detail))
                .setNegativeButton("关闭", null).setPositiveButton("进入协作单", (d, which) -> workspace.networkPage("network-jobs",item.optString("id"))).create());
    }

    private String identity(String type) {
        return switch (type) { case "company" -> "企业"; case "personal" -> "个人"; default -> ""; };
    }

    private void partners() {
        JSONArray members = data.optJSONArray("members");
        int count = members == null ? 0 : members.length();
        LinearLayout focus = card();
        add(focus, host.text("合作伙伴  " + count, 19, host.text, true), 0);
        add(focus, hint(data.optBoolean("canOrder") ? "选伙伴 → 核对服务与报价 → 确认委托" : "目前可浏览公开主页，发单权限已暂停。"), 10);
        add(focus, action("搜索全部伙伴", true, () -> workspace.open("network-find")), 14);
        add(body, focus, 0);
        for (int i = 0; i < Math.min(count, shown); ++i) {
            JSONObject item = members.optJSONObject(i);
            if (item == null) continue;
            String city = item.optString("subtitle");
            String kind = identity(item.optString("kind"));
            String label = item.optString("id") + (kind.isEmpty() ? "" : " · " + kind) + (city.isEmpty() ? "" : " · " + city);
            LinearLayout tile = row(item.optString("title"), label, item.optString("status"));
            tile.setOnClickListener(v -> present.accept(new AlertDialog.Builder(host)
                    .setTitle(item.optString("title")).setMessage(label + "\n" + item.optString("detail")
                            + (item.optString("note").isEmpty() ? "" : "\n" + item.optString("note"))
                            + "\n\n进入伙伴列表后，可按上方柏应号搜索并查看报价。")
                    .setNegativeButton("关闭", null)
                    .setPositiveButton("打开伙伴列表", (d, which) -> workspace.networkPage("network-find",item.optString("id"))).create()));
            add(body, tile, 10);
        }
        if (count > shown) more(1);
    }

    private void more(int tab) {
        add(body, action("显示更多", false, () -> { shown += 8; select(tab); }), 10);
    }

    private void profile() {
        LinearLayout profile = card();
        add(profile, host.text("公开主页", 14, host.accent, true), 0);
        add(profile, host.text(data.optString("myName"), 20, host.text, true), 8);
        if (!identity(data.optString("myIdentity")).isEmpty()) add(profile, hint(identity(data.optString("myIdentity"))), 6);
        if (!data.optString("myContact").isEmpty()) add(profile, hint(data.optString("myContact")), 6);
        if (data.optString("myHeadline").isEmpty()) add(profile, hint("补充擅长的服务、报价与公开联系方式，方便伙伴向你发出委托。"), 10);
        if (!data.optString("myCity").isEmpty()) add(profile, hint(data.optString("myCity")), 6);
        if (!data.optString("myHeadline").isEmpty()) add(profile, hint(data.optString("myHeadline")), 6);
        if (!data.optBoolean("canReceive")) add(profile, hint("当前接单权限已暂停。"), 10);
        add(profile, action(data.optBoolean("canPublish") ? "完善能力与报价" : "查看我的主页", true,
                () -> workspace.open("network-profile")), 16);
        add(body, profile, 0);
        add(body, link(data.optBoolean("canInvite") ? "邀请伙伴与连接管理" : "连接管理", "network-settings"), 20);
    }

    private void disconnected(LinearLayout panel, Enrollment enrollment) {
        LinearLayout focus = card();
        boolean revoked = data.optBoolean("revoked");
        if (revoked || data.optBoolean("needsRecovery")) {
            add(focus, host.text(revoked ? "原连接已失效" : "本地已断开", 21, host.text, true), 0);
            add(focus, hint("请向运营方领取原号恢复邀请，再到「管理连接」选择「恢复原号」。普通新邀请无法保留原号的协作记录。"), 10);
            add(panel, focus, 14);
            return;
        }
        if (data.optBoolean("canJoin")) {
            enrollment.draw(panel);
            add(panel, action("核对邀请", false, this::startJoin), 14);
        } else add(panel, hint("请联系工作室管理员开通协作网络。"), 12);
    }

    static String inviteOrigin(String invitation) {
        if (invitation.length() > 600) return "";
        Matcher match = INVITE.matcher(invitation);
        if (!match.matches()) return "";
        String origin = match.group(1);
        Uri uri = Uri.parse(origin);
        String name = uri.getHost();
        if (name == null || !name.matches("[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.[a-z][a-z0-9-]*") ||
                name.endsWith(".local") || name.endsWith(".localhost") ||
                !origin.matches("https://[a-z0-9.-]+(?::[0-9]{1,5})?") || uri.getPort() > 65535) return "";
        return origin;
    }

    private void startJoin() {
        LinearLayout form = host.panel(20);
        add(form, workspace.helpHeading("1 / 2   核对邀请", "network"), 0);
        add(form, hint("粘贴完整邀请，核对下方公开服务地址。确认加入前不会提交链接。"), 10);
        EditText ticket = field(form, "邀请链接", 600, true);
        TextView status = hint("只接受 HTTPS 服务地址");
        add(form, status, 12);
        AlertDialog dialog = new AlertDialog.Builder(host).setView(workspace.scrollable(form))
                .setNegativeButton("取消", null).create();
        add(form, action("下一步", true, () -> {
            String value = ticket.getText().toString().trim();
            String origin = inviteOrigin(value);
            if (origin.isEmpty()) {
                status.setText(R.string.invalid_network_invite);
                return;
            }
            ticket.setText("");
            dialog.dismiss();
            confirmJoin(value, origin);
        }), 18);
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        present.accept(dialog);
    }

    private void confirmJoin(String invitation, String origin) {
        LinearLayout form = host.panel(20);
        add(form, workspace.helpHeading("2 / 2   确认公开资料", "network"), 0);
        add(form, host.text(origin, 16, host.accent, true), 8);
        add(form, hint("请与邀请方核对以上域名。加入后名称、城市和柏应号会对成员公开。"), 8);
        EditText name = field(form, "公开名称", 50, false);
        EditText city = field(form, "城市（可选）", 40, false);
        AlertDialog dialog = new AlertDialog.Builder(host).setView(workspace.scrollable(form))
                .setNegativeButton("取消", null).create();
        add(form, action("确认加入", true, () -> {
            String label = name.getText().toString().trim();
            if (label.isEmpty()) { name.setError("请输入公开名称"); return; }
            Map<String, Object> args = new HashMap<>();
            args.put("invitation", invitation);
            args.put("name", label);
            args.put("city", city.getText().toString().trim());
            args.put("confirmed", true);
            dialog.dismiss();
            confirm.accept(args);
        }), 18);
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        present.accept(dialog);
    }

    private EditText field(LinearLayout form, String label, int limit, boolean password) {
        add(form, host.text(label, 14, host.text, true), 14);
        EditText field = new EditText(host);
        field.setHint(label);
        field.setTextColor(host.text);
        field.setHintTextColor(host.muted);
        field.setMinHeight(host.dp(52));
        field.setSingleLine(true);
        field.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        field.setSaveEnabled(false);
        field.setInputType(InputType.TYPE_CLASS_TEXT | (password ? InputType.TYPE_TEXT_VARIATION_PASSWORD : 0));
        field.setFilters(new InputFilter[]{new InputFilter.LengthFilter(limit)});
        add(form, field, 4);
        return field;
    }

    private LinearLayout row(String title, String description, String next) {
        LinearLayout group = host.column();
        group.setBackground(host.buttonBackground(host.surface));
        group.setFocusable(true);
        int pad = host.dp(16);
        group.setPadding(pad, pad, pad, pad);
        TextView heading = host.text(title, 16, host.text, true);
        heading.setCompoundDrawablesRelativeWithIntrinsicBounds(0, 0, R.drawable.ic_next, 0);
        heading.setCompoundDrawableTintList(ColorStateList.valueOf(host.muted));
        add(group, heading, 0);
        add(group, hint(description), 5);
        add(group, host.text(next, 14, host.accent, false), 8);
        return group;
    }

    private LinearLayout card() {
        LinearLayout group = host.column();
        int pad = host.dp(20);
        group.setPadding(pad, pad, pad, pad);
        group.setBackground(host.glass());
        return group;
    }

    private LinearLayout line() {
        LinearLayout group = new LinearLayout(host);
        group.setGravity(Gravity.CENTER_VERTICAL);
        return group;
    }

    private LinearLayout.LayoutParams weight() { return new LinearLayout.LayoutParams(0, -2, 1); }
    private TextView hint(String value) { return host.text(value, 14, host.muted, false); }
    private Button link(String label, String route) {
        Button button = action(label, false, () -> workspace.open(route));
        button.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
        button.setPaddingRelative(host.dp(16), host.dp(8), host.dp(16), host.dp(8));
        button.setBackground(host.buttonBackground(Color.TRANSPARENT));
        button.setCompoundDrawablesRelativeWithIntrinsicBounds(0, 0, R.drawable.ic_next, 0);
        button.setCompoundDrawableTintList(ColorStateList.valueOf(host.muted));
        return button;
    }
    private Button action(String label, boolean primary, Runnable run) {
        Button action = host.button(label, primary);
        action.setOnClickListener(v -> run.run());
        return action;
    }
    private void add(LinearLayout group, View child, int top) { host.addBlock(group, child, top, -2); }
}
