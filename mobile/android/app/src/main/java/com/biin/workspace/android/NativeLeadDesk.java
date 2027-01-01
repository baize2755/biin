package com.biin.workspace.android;

import android.graphics.Color;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Consumer;

/** Native CRM and pitch navigation. History keeps IDs and filters only; each visit rechecks access. */
final class NativeLeadDesk {
    static final String[] PHASES = {"brief","proposal","submitted","waiting","paused","won","lost","cancelled"};
    static final String[] PHASE_NAMES = {"需求沟通","准备方案","已提交","待反馈","暂停","已中选","未中选","已取消"};
    private static final String[] TABS = {"投入概况","服务任务","共担约定","收付核对","推进时间线"};

    static class Route {
        String id = "", lead = "", project = "", audience = "local";
        boolean crm, board, picking, linked;
        int tab, offset;
        String stage = "", view = "", through = "", search = "";

        static Route lead(String id, boolean timeline) {
            Route r = new Route();
            r.crm = true; r.id = id; r.tab = timeline ? 4 : 0;
            return r;
        }
        static Route board(boolean picking) {
            Route r = new Route();
            r.board = true; r.picking = picking; r.audience = "network";
            return r;
        }
        static Route linked(String lead, String audience) {
            Route r = new Route();
            r.linked = true; r.lead = lead; r.audience = audience;
            return r;
        }
        static Route forProject(String id) {
            Route r = linked("", "local"); r.project = id;
            return r;
        }
        static Route source(String route, String id, boolean pitch, boolean timeline) {
            boolean shared = route.equals("network-pitches");
            if (id.isEmpty()) return shared ? board(false) : null;
            if (!pitch) return shared ? board(false) : lead(id, timeline);
            Route r = new Route();
            r.id = id; r.audience = shared ? "network" : "local"; r.tab = timeline ? 4 : 0;
            return r;
        }
        String command() { return crm ? "leadDetail" : "pitches"; }
        boolean network() { return audience.equals("network"); }
        String topic() { return crm ? "leads" : "network"; }
        String title() {
            if (crm) return tab == 4 ? "推进时间线" : "线索详情";
            return board ? picking ? "选择工作室线索" : "协作线索" : "前期投入与协作";
        }
        int pageSize() { return picking ? 30 : 40; }
        void read(NativeBridge api, Consumer<JSONObject> done) {
            Map<String,Object> query = new HashMap<>();
            if (crm) {
                query.put("id", id);
                api.send(command(), query, done);
                return;
            }
            query.put("audience", audience);
            query.put("kind", picking ? "sources" : id.isEmpty() ? "list" : "detail");
            if (board) {
                query.put("offset", offset);
                if (picking) query.put("search", search);
                else {
                    Map<String,String> filter = new HashMap<>();
                    filter.put("stage", stage); filter.put("view", view); filter.put("through", through);
                    query.put("board", filter);
                }
            } else if (!id.isEmpty()) query.put("id", id);
            else if (!lead.isEmpty()) query.put("leadId", lead);
            else query.put("projectId", project);
            api.send(command(), query, response -> {
                JSONObject pitch = response == null ? null : response.optJSONObject("pitch");
                JSONArray items = pitch == null ? null : pitch.optJSONArray("items");
                if (linked && id.isEmpty() && items != null && items.optJSONObject(0) != null
                        && response.optBoolean("ok") && !items.optJSONObject(0).optString("id").isEmpty()) {
                    id = items.optJSONObject(0).optString("id");
                    read(api, done);
                } else done.accept(response);
            });
        }
    }

    private final MainActivity host;
    private final NativeWorkspace screens;
    private final NativeBridge bridge;
    private final Route route;
    private final JSONObject data;
    private final JSONObject pitch, item, display;
    private LinearLayout panel;

    NativeLeadDesk(MainActivity host, NativeWorkspace screens, NativeBridge bridge, Route route, JSONObject data) {
        this.host = host; this.screens = screens; this.bridge = bridge; this.route = route; this.data = data;
        pitch = object(data, "pitch");
        item = object(pitch, "item");
        display = object(item, "display");
    }
    static JSONObject object(JSONObject source, String key) {
        JSONObject o = source.optJSONObject(key);
        return o == null ? new JSONObject() : o;
    }
    static List<JSONObject> rows(JSONObject source, String key) {
        ArrayList<JSONObject> rows = new ArrayList<>();
        JSONArray arr = source.optJSONArray(key);
        for (int i = 0; arr != null && i < arr.length(); i++) {
            JSONObject o = arr.optJSONObject(i);
            if (o != null) rows.add(o);
        }
        return rows;
    }
    static String money(long cents) { return String.format(Locale.CHINA, "¥ %,.2f", BigDecimal.valueOf(cents, 2)); }
    static String percent(int bps) { return BigDecimal.valueOf(bps, 2).stripTrailingZeros().toPlainString() + "%"; }
    static String phase(String key) {
        for (int i = 0; i < PHASES.length; i++) if (key.equals(PHASES[i])) return PHASE_NAMES[i];
        return switch (key) {
            case "converted" -> "已转商机";
            case "archived" -> "已归档";
            default -> "跟进中";
        };
    }
    static String join(String... parts) {
        List<String> present = new ArrayList<>();
        for (String s : parts) if (s != null && !s.isEmpty()) present.add(s);
        return String.join(" · ", present);
    }
    private String state(String s) {
        return switch (s) {
            case "active" -> "约定生效";
            case "accepted" -> "已接受";
            case "declined" -> "已拒绝";
            case "cancelled" -> "已取消";
            default -> "待确认";
        };
    }
    private String person(String code) { return code.equals(pitch.optString("code")) ? "我方" : code; }
    private void add(LinearLayout box, View child, int margin) { host.addBlock(box, child, margin, -2); }
    private void hint(LinearLayout box, String text) {
        if (!text.isEmpty()) add(box, host.text(text, 14, host.muted, false), 5);
    }
    private void heading(LinearLayout box, String label) {
        add(box, host.text(label, 17, host.text, true), 4);
    }
    private LinearLayout card(LinearLayout box, boolean hero) {
        LinearLayout card = host.column();
        int p = host.dp(16);
        card.setPadding(p,p,p,p);
        card.setBackground(hero ? host.glass() : MainActivity.background(host.surface,host.dp(18)));
        add(box, card, 12);
        return card;
    }
    private Button button(String label, boolean primary, Runnable action) {
        Button b = host.button(label, primary);
        b.setOnClickListener(v -> action.run());
        return b;
    }
    private void act(LinearLayout box, String label, boolean primary, Runnable action) {
        add(box, button(label, primary, action), 10);
    }
    private void amount(LinearLayout box, String label, long cents, boolean large) {
        hint(box, label);
        TextView text = host.text(money(cents), large ? 24 : 18, large ? host.accent : host.text, true);
        text.setSingleLine();
        HorizontalScrollView line = new HorizontalScrollView(host);
        line.addView(text);
        add(box, line, 2);
    }
    private void tabs(String[] names, int selected, int omit, Consumer<Integer> choose) {
        HorizontalScrollView strip = new HorizontalScrollView(host);
        strip.setHorizontalScrollBarEnabled(false);
        LinearLayout line = new LinearLayout(host);
        strip.addView(line);
        for (int i = 0; i < names.length; i++) {
            if (i == omit) continue;
            int index = i;
            Button b = button(names[i], false, () -> choose.accept(index));
            b.setSelected(selected == i);
            b.setBackground(host.buttonBackground(selected == i ? host.accentContainer : Color.TRANSPARENT));
            b.setTextSize(14);
            line.addView(b);
            if (selected == i) strip.post(() -> strip.scrollTo(Math.max(0, b.getLeft() - host.dp(18)), 0));
        }
        add(panel, strip, 10);
    }

    void draw(LinearLayout panel) {
        this.panel = panel;
        if (route.crm) crm();
        else if (pitch.length() == 0) hint(panel, "工作台尚未提供协作详情，请更新后再试。");
        else if (route.board) board();
        else detail();
    }
    private void editLead(JSONObject lead, String kind, String title) {
        NativeLeadForm form = new NativeLeadForm(host, screens, bridge, title, "leadForm");
        form.lead(data, lead, kind);
        screens.leadForm(form);
    }
    private void crm() {
        JSONObject lead = object(data, "lead");
        if (!route.id.equals(lead.optString("id"))) { hint(panel, "线索已变化，请刷新。"); return; }
        boolean open = "open".equals(lead.optString("status"));
        boolean archived = "archived".equals(lead.optString("status"));
        String status = open ? lead.optString("phase", "brief") : lead.optString("status");
        LinearLayout hero = card(panel, true);
        hint(hero, join(phase(status), lead.optString("owner"), lead.optString("followUpDate")));
        add(hero, host.text(lead.optString("title"), 22, host.text, true), 6);
        if (!lead.optString("next").isEmpty()) hint(hero, "下一步 · " + lead.optString("next"));
        if (open && data.optBoolean("canWrite")) act(hero, "更新进展", true, () -> editLead(lead,"touch_lead","记录跟进"));
        if (data.optBoolean("canPitch")) act(hero, "前期投入与协作", false,
                () -> screens.leadPage(Route.linked(route.id, "local")));
        tabs(new String[]{"线索详情","推进时间线"}, route.tab == 4 ? 1 : 0, -1,
                tab -> { route.tab = tab == 1 ? 4 : 0; screens.leadRefresh(); });
        if (route.tab == 4) {
            List<JSONObject> events = rows(lead, "timeline");
            for (JSONObject e : events) {
                LinearLayout node = event(e.optString("stamp"),e.optString("title"),e.optString("note"));
                materials(node, e);
            }
            if (events.isEmpty()) {
                for (JSONObject e : rows(lead,"history")) event(e.optString("date"),
                        join(phase(e.optString("phase")),e.optString("actorName")),join(e.optString("note"),e.optString("next"),e.optString("followUpDate")));
                event(lead.optString("createdAt"),"登记线索",lead.optString("title"));
            }
            return;
        }
        LinearLayout info = card(panel,false);
        heading(info, lead.optString("company").isEmpty() ? "客户待补充" : lead.optString("company"));
        hint(info, join(lead.optString("person"), lead.optString("contact"), lead.optString("source")));
        if (!lead.isNull("expectedCents")) amount(info,"预估金额",lead.optLong("expectedCents"),false);
        hint(info, lead.optString("notes"));
        materials(info,lead);
        if (open && data.optBoolean("canWrite")) {
            act(panel,"转为商机",false,() -> editLead(lead,"convert_lead","转为商机"));
            act(panel,"编辑线索",false,() -> editLead(lead,"save_lead","编辑线索"));
        }
        if (!lead.optString("opportunityId").isEmpty())
            act(panel,"打开商机",false,() -> screens.studioAction("opportunities",lead.optString("opportunityId")));
        if (data.optBoolean("canWrite") && (open || archived)) {
            String label = archived ? "恢复线索" : "归档线索";
            act(panel,label,false,() -> editLead(lead,"archive_lead",label));
        }
    }
    private void materials(LinearLayout box,JSONObject record) {
        for(JSONObject file:rows(record,"materials"))
            act(box,"查看 · "+file.optString("name"),false,()->screens.previewLeadFile(file));
    }
    private LinearLayout event(String stamp, String title, String note) {
        LinearLayout row = card(panel,false);
        try {
            stamp = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm", Locale.CHINA)
                    .withZone(ZoneId.of("Asia/Shanghai")).format(Instant.parse(stamp));
        } catch (java.time.DateTimeException ignored) { /* date-only history */ }
        if (!stamp.isEmpty()) add(row,host.text("●  "+stamp,13,host.accent,true),0);
        heading(row,title);
        hint(row,note);
        return row;
    }

    private void board() {
        if (!route.picking) {
            act(panel, "邀请协作", true, () -> screens.leadPage(Route.board(true)));
            act(panel, "筛选阶段、分工与日期", false, () -> {
                NativeLeadForm form = new NativeLeadForm(host,screens,bridge,"筛选协作线索","network");
                form.filter(route);
                screens.leadForm(form);
            });
            hint(panel, join(phaseFilter(route.stage), switch (route.view) {
                case "mine" -> "我方负责"; case "owner" -> "我发起的"; case "todo" -> "待我处理"; default -> "";
            }, route.through.isEmpty() ? "" : "截至 " + route.through));
        } else hint(panel, "这里的线索仅本人可见，确认共享内容后才会发出邀请。");
        EditText find = new EditText(host);
        find.setHint(route.picking ? "查找本地线索" : "在本页搜索标题或柏应号");
        find.setSaveEnabled(false);
        find.setSingleLine();
        find.setText(route.search);
        find.setFilters(new android.text.InputFilter[]{new android.text.InputFilter.LengthFilter(80)});
        add(panel,find,8);
        LinearLayout list = host.column();
        find.addTextChangedListener(new TextWatcher() {
            public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            public void onTextChanged(CharSequence s, int start, int before, int count) {}
            public void afterTextChanged(Editable s) {
                if (!route.picking) { route.search = s.toString(); boardRows(list); }
            }
        });
        if (route.picking) act(panel,"查找",false,() -> {
            route.search = find.getText().toString().trim(); route.offset = 0; screens.leadRefresh();
        });
        add(panel,list,0);
        boardRows(list);
        if (route.offset > 0) act(panel,"上一页",false,() -> { route.offset -= route.pageSize(); screens.leadRefresh(); });
        if (pitch.optBoolean("more")) act(panel,"下一页",false,() -> { route.offset += route.pageSize(); screens.leadRefresh(); });
    }
    private String phaseFilter(String stage) { return stage.isEmpty() ? "" : phase(stage); }
    private void boardRows(LinearLayout list) {
        list.removeAllViews();
        for (JSONObject row : rows(pitch,"items")) {
            String id = row.optString("id"), title = row.optString("title");
            String next = row.optString("todo").isEmpty() ? row.optString("next") : row.optString("todo");
            String owner = route.picking ? row.optString("owner") : person(row.optString("assignee").isEmpty()
                    ? row.optString("owner") : row.optString("assignee"));
            if (!route.picking && !join(title,next,owner,row.optString("owner"),row.optString("assignee"))
                    .toLowerCase(Locale.ROOT).contains(route.search.trim().toLowerCase(Locale.ROOT))) continue;
            LinearLayout tile = new LinearLayout(host);
            tile.setBackground(host.buttonBackground(host.surface));
            tile.setGravity(Gravity.CENTER_VERTICAL);
            int p = host.dp(14); tile.setPadding(p,p,p,p);
            tile.setFocusable(true);
            tile.setOnClickListener(v -> screens.leadPage(route.picking ? Route.linked(id,"network")
                    : Route.source("network-pitches",id,true,false)));
            LinearLayout words = host.column();
            heading(words,title);
            hint(words,join(next,row.optString("due"),owner));
            tile.addView(words,new LinearLayout.LayoutParams(0,-2,1));
            if (!route.picking) {
                String stage = row.optString("stage");
                tile.addView(screens.phaseButton(stage,phase(stage),
                        () -> screens.leadPage(Route.source("network-pitches",id,true,true))));
            }
            add(list,tile,10);
        }
        if (list.getChildCount() == 0) hint(list,route.picking ? "没有可选线索，请先在「线索池」记录。" : "本页没有符合条件的线索。");
    }

    private void detail() {
        if (route.linked) tabs(new String[]{"工作室内部","协作网络"}, route.network() ? 1 : 0,-1, i -> {
            route.id = ""; route.tab = 0; route.audience = i == 0 ? "local" : "network";
            screens.leadRefresh();
        });
        LinearLayout hero = card(panel,true);
        if (item.length() == 0) {
            JSONObject lead = object(pitch,"lead");
            heading(hero,lead.optString("title","前期投入"));
            hint(hero, lead.length() == 0 ? "此项目没有关联已立项的原线索。" : route.network()
                    ? "接受邀请前不产生共担义务。仅共享核对后的内容。" : "可登记外部采购、内部酬劳与工时，记录只留在本工作室。");
            for (JSONObject f : rows(pitch,"forms")) action(hero,f,true);
            return;
        }
        if (!route.id.equals(item.optString("id"))) { hint(hero,"请刷新后再查看。"); return; }
        hint(hero,join(phase(item.optString("stage")),route.network() ? "协作网络" : "工作室内部",item.optString("due")));
        add(hero,host.text(item.optString("title"),22,host.text,true),6);
        hint(hero,join(item.optString("next"),item.optString("assignee").isEmpty() ? "" : "负责人 " + person(item.optString("assignee"))));
        if (item.optJSONObject("issue") != null) hint(hero,"异议核对中 · " + object(item,"issue").optString("note"));
        boolean rounds = !rows(item,"rounds").isEmpty();
        String todo = item.optString("todo");
        if (rounds && "pending".equals(item.optString("inviteState")) && "pending".equals(item.optString("agreement")))
            todo = "查看并确认共担约定";
        int target = todo.equals("确认收付") ? 3 : rounds && (todo.contains("约定") || item.optJSONObject("issue") != null) ? 2 : 1;
        if (!todo.isEmpty() && target != route.tab) act(hero,todo,true,() -> select(target));
        if (route.tab == 2 && !rounds) route.tab = 0;
        tabs(TABS,route.tab,rounds ? -1 : 2,this::select);
        switch (route.tab) {
            case 0 -> overview();
            case 1 -> {
                actions(panel,"tasks","");
                if (rows(display,"tasks").isEmpty()) hint(panel,"暂无任务。可以登记提案、打样或 Demo。");
                entries("tasks","task");
            }
            case 2 -> agreements();
            case 3 -> {
                hint(panel,"仅用于协作对账。垫付、补款和服务费分别核对，不会自动付款。");
                entries("statement","");
                actions(panel,"payments","");
                heading(panel,"收付记录");
                if (rows(display,"entries").isEmpty()) hint(panel,"暂无收付记录");
                entries("entries","payment");
            }
            case 4 -> {
                actions(panel,"timeline","");
                for (JSONObject row : rows(display,"events")) event("",row.optString("title"),row.optString("text"));
            }
        }
    }
    private void select(int index) {
        route.tab = index;
        panel.removeAllViews();
        detail();
        if (panel.getParent() instanceof View v) v.scrollTo(0,0);
    }
    private void overview() {
        JSONObject mine = object(item,"mine");
        if (item.optBoolean("partner")) {
            LinearLayout summary = card(panel,false);
            amount(summary,"已确认投入",item.optLong("spent"),true);
            amount(summary,"我方承担",mine.optLong("share"),true);
            amount(summary,"已承诺",item.optLong("reserved"),false);
            amount(summary,"本轮可用",item.optLong("remaining"),false);
            amount(summary,"已付（含预付）",item.optLong("paid"),false);
            amount(summary,"验收后待付",item.optLong("outstanding"),false);
            hint(summary,"工时估值 " + money(item.optLong("estimated")) + "，未计入现金共担。预付 " + money(item.optLong("prepaid")));
        }
        if (mine.optLong("service") > 0) {
            LinearLayout service = card(panel,false);
            amount(service,"我方服务应收",mine.optLong("service"),true);
            amount(service,"已收 · 合伙份额另算",mine.optLong("collected"),false);
        }
        actions(panel,"overview","");
        if (!item.optString("project").isEmpty()) hint(panel,"已关联立项项目。前期投入单列，不重复写入流水。");
        else if ("won".equals(item.optString("stage")) && item.optString("owner").equals(pitch.optString("code")))
            hint(panel,"本地线索转为商机、批准报价并赢单立项后，可关联项目。");
        int n = 0;
        for (JSONObject e : rows(display,"events")) {
            if (++n > 2) break;
            event("",e.optString("title"),e.optString("text"));
        }
    }
    private void agreements() {
        List<JSONObject> heads = rows(display,"headings");
        int i = 0;
        for (JSONObject r : rows(item,"rounds")) {
            LinearLayout section = card(panel,false);
            heading(section,join(i < heads.size() ? heads.get(i).optString("title") : "共担约定",state(r.optString("state"))));
            i++;
            hint(section,"owner".equals(r.optString("loss")) ? "未中选或取消由发起方独自承担" : "未中选或取消仍按比例共担已确认投入");
            List<JSONObject> members = rows(r,"shares");
            boolean active = "active".equals(r.optString("state"));
            JSONArray amounts = r.optJSONArray(active ? "amounts" : "caps");
            for (int j = 0; amounts != null && j < members.size() && j < amounts.length(); j++) {
                JSONObject m = members.get(j);
                amount(section,join(person(m.optString("code")), (r.optBoolean("solo") ? "原比例 " : "") + percent(m.optInt("bps")),
                        state(m.optString("state")), active ? "承担" : "上限"),amounts.optLong(j),false);
            }
            for (JSONObject row : rows(r,"lines")) {
                String label = "分担明细";
                for (JSONObject task : rows(display,"tasks")) if (task.optString("id").equals(row.optString("id")))
                    label = task.optString("title") + " · 分担明细";
                LinearLayout byTask = host.column();
                byTask.setVisibility(View.GONE);
                act(section,label,false,() -> byTask.setVisibility(byTask.getVisibility() == View.GONE ? View.VISIBLE : View.GONE));
                JSONArray cents = row.optJSONArray("cents");
                for (int j = 0; cents != null && j < members.size() && j < cents.length(); j++)
                    amount(byTask,person(members.get(j).optString("code")),cents.optLong(j),false);
                add(section,byTask,0);
            }
        }
        hint(panel,"接受前请核对各方比例、上限及未中选规则。补充约定仅适用于后续支出。");
        actions(panel,"agreement","");
    }
    private void entries(String key, String section) {
        for (JSONObject row : rows(display,key)) {
            LinearLayout tile = card(panel,false);
            heading(tile,row.optString("title"));
            hint(tile,row.optString("text"));
            if (!section.isEmpty()) actions(tile,section,row.optString("id"));
        }
    }
    private void actions(LinearLayout box, String section, String id) {
        boolean first = true;
        for (JSONObject f : rows(item,"forms")) if (section.equals(f.optString("section")) && id.equals(f.optString("subject"))) {
            action(box,f,first);
            first = false;
        }
    }
    private void action(LinearLayout box, JSONObject f, boolean primary) {
        act(box,f.optString("label"),primary,() -> {
            NativeLeadForm form = new NativeLeadForm(host,screens,bridge,f.optString("label"),"network");
            form.pitch(route,pitch,f);
            screens.leadForm(form);
        });
    }
}
