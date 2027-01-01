package com.biin.workspace.android;

import android.app.AlertDialog;
import android.app.DatePickerDialog;
import android.text.Editable;
import android.text.InputFilter;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONObject;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.function.Supplier;

import static com.biin.workspace.android.NativeLeadDesk.*;

/** In-memory native edits. No customer data or unconfirmed defaults are persisted by Android. */
final class NativeLeadForm {
    final MainActivity host;
    final LinearLayout fields;
    final Map<String,String> values = new LinkedHashMap<>();
    private final NativeBridge api;
    private final NativeWorkspace screens;
    private final String title;
    private NativeLeadIntake intake;
    private final Map<String,Consumer<String>> fill = new LinkedHashMap<>();
    private final Map<String,String> initialLead = new LinkedHashMap<>();
    private int formStart;
    private long refreshedRevision = -1;
    private boolean refreshNeeded;
    private JSONObject creation;
    private boolean leadWrite;
    private final Map<String,String> required = new LinkedHashMap<>();
    private final Map<String,CheckBox> confirmations = new LinkedHashMap<>();
    private final List<JSONObject> members = new ArrayList<>();
    private final List<String[]> partners = new ArrayList<>();
    private LinearLayout shares;
    private TextView preview, error;
    private String self = "", command, submit, requestId = UUID.randomUUID().toString();
    private Supplier<Map<String,Object>> packet;
    private Consumer<JSONObject> success;
    private AlertDialog popup, secondary;
    private boolean dirty, busy, saved, fetchMembers;

    NativeLeadForm(MainActivity host, NativeWorkspace screens, NativeBridge api, String title, String topic) {
        this.host = host; this.screens = screens; this.api = api; this.title = title;
        fields = host.panel();
        fields.addView(screens.helpHeading(title,topic));
        submit = "确认" + title;
    }

    void show(Consumer<Boolean> close) {
        error = host.text("",15,host.errorTone,false);
        error.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        error.setVisibility(View.GONE);
        add(fields,error);
        popup = new AlertDialog.Builder(host).setView(screens.scrollable(fields))
                .setNegativeButton("返回",null).setPositiveButton(submit,null).create();
        popup.setCanceledOnTouchOutside(false);
        popup.setCancelable(false);
        popup.setOnKeyListener((d,key,event) -> {
            if (key != android.view.KeyEvent.KEYCODE_BACK) return false;
            if (event.getAction() == android.view.KeyEvent.ACTION_UP) leave();
            return true;
        });
        popup.setOnDismissListener(d -> {
            if (intake != null) intake.close();
            if (secondary != null) secondary.dismiss();
            close.accept(saved);
        });
        popup.getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE,WindowManager.LayoutParams.FLAG_SECURE);
        popup.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        popup.show();
        if (android.os.Build.VERSION.SDK_INT >= 33) {
            popup.getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_OVERLAY, this::leave);
        }
        popup.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> send());
        popup.getButton(AlertDialog.BUTTON_NEGATIVE).setOnClickListener(v -> leave());
        if (intake != null) intake.start();
        if (fetchMembers) api.send("pitchMembers",new LinkedHashMap<>(),reply -> {
            if (popup.isShowing() && reply != null && reply.optBoolean("ok")) members.addAll(rows(reply,"pitchMembers"));
        });
    }
    void dismiss() { if (popup != null) popup.dismiss(); }
    private void leave() {
        if (busy) return;
        if (!dirty && (intake == null || !intake.working())) { dismiss(); return; }
        secondary = new AlertDialog.Builder(host).setTitle("放弃本次填写的内容？")
                .setNegativeButton("继续填写",null).setPositiveButton("放弃",(d,i) -> dismiss()).show();
    }
    void hint(String label) { if (!label.isEmpty()) add(fields,host.text(label,14,host.muted,false)); }
    private void add(LinearLayout box, View v) { host.addBlock(box,v,10,-2); }
    private void changed() {
        dirty = true;
        if (!leadWrite) requestId = UUID.randomUUID().toString();
        for (CheckBox check : confirmations.values()) check.setChecked(false);
        if (preview != null) preview.setText(plan(false));
    }
    private void update(String key,String value) {
        values.put(key,value);
        changed();
    }
    void materialChange() { changed(); }
    void refreshInbox() { if (intake != null) intake.refreshInbox(); }
    boolean open() { return popup != null && popup.isShowing(); }
    void setValue(String key, String value, boolean blankOnly) {
        if (value.isEmpty() || !fill.containsKey(key) || (blankOnly && !values.getOrDefault(key,"").trim().isEmpty())) return;
        fill.get(key).accept(value);
    }
    private void invalid(String message) { throw new IllegalArgumentException(message); }
    private void warn(String message) {
        error.setText(message);
        error.setVisibility(View.VISIBLE);
        error.post(() -> error.requestRectangleOnScreen(new android.graphics.Rect(0,0,error.getWidth(),error.getHeight())));
    }
    String requestId() { return requestId; }
    void configure(String command, Supplier<Map<String,Object>> packet, Consumer<JSONObject> success) {
        this.command = command; this.packet = packet; this.success = success;
    }
    private void verifyNewDraft() {
        busy = true;
        enable(fields,false);
        popup.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(false);
        api.send("leads",new LinkedHashMap<>(),result -> {
            if(!open())return;
            busy = false;
            enable(fields,true);
            Button save = popup.getButton(AlertDialog.BUTTON_POSITIVE);
            save.setEnabled(true);
            if(result==null || !result.optBoolean("ok") || !result.optBoolean("canWrite") ||
                result.optLong("revision",-1)<0 || result.optJSONArray("items")==null ||
                intake!=null && !result.optBoolean("canIntake")){
                warn("未能核对，请检查网络和线索权限。");return;
            }
            refreshedRevision = result.optLong("revision");
            refreshNeeded = false;
            save.setText("保存线索");
            boolean duplicate = rows(result,"items").stream().anyMatch(row -> row.optString("title").equals(values.get("title")));
            warn(duplicate ? "已存在同名线索，请先核对是否已经保存。" : "已刷新。请核对原稿后再保存。");
        });
    }
    private void send() {
        if (busy) return;
        if (refreshNeeded && "createLead".equals(command)) { verifyNewDraft(); return; }
        Map<String,Object> args;
        if (intake != null && !intake.maySave()) return;
        try {
            for (Map.Entry<String,String> f : required.entrySet()) if (values.get(f.getKey()).trim().isEmpty())
                invalid("请填写" + f.getValue());
            for (CheckBox check : confirmations.values()) if (!check.isChecked()) invalid("请先核对并勾选确认。");
            args = packet.get();
        } catch (IllegalArgumentException ex) { warn(ex.getMessage()); return; }
        if (command == null) { saved = true; dismiss(); return; }
        busy = true;
        enable(fields,false);
        popup.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(false);
        popup.getButton(AlertDialog.BUTTON_NEGATIVE).setEnabled(false);
        api.send(command,args,result -> {
            if (!popup.isShowing()) return;
            busy = false;
            if (result != null && result.optBoolean("ok")) {
                if (success != null) success.accept(result);
                saved = true; dismiss();
            } else {
                enable(fields,true);
                popup.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(true);
                popup.getButton(AlertDialog.BUTTON_NEGATIVE).setEnabled(true);
                if ("createLead".equals(command) && (result == null || result.optInt("status")==409
                        || result.optInt("status")==408 || result.optInt("status")>=500)) {
                    refreshNeeded = true;
                    popup.getButton(AlertDialog.BUTTON_POSITIVE).setText("刷新核对");
                }
                warn(result == null ? "未收到提交结果，请先刷新核对，勿重复提交。" :
                        result.optString("error","暂未保存，请核对后重试。"));
            }
        });
    }
    private void enable(View v, boolean on) {
        v.setEnabled(on);
        if (v instanceof android.view.ViewGroup group)
            for (int i = 0; i < group.getChildCount(); i++) enable(group.getChildAt(i),on);
    }
    private void action(LinearLayout box,String name,Runnable click) {
        Button b = host.button(name,false);
        b.setOnClickListener(v -> click.run());
        add(box,b);
    }
    private EditText input(LinearLayout box,String label,String kind,String value,int max,Consumer<String> update) {
        TextView text = host.text(label,14,host.muted,true);
        add(box,text);
        EditText e = new EditText(host);
        e.setId(View.generateViewId()); text.setLabelFor(e.getId());
        e.setHint(label); e.setTextColor(host.text); e.setTextSize(16);
        e.setMinHeight(host.dp(48)); e.setSaveEnabled(false);
        e.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        e.setFilters(new InputFilter[]{new InputFilter.LengthFilter(max)});
        e.setSingleLine(!kind.equals("long"));
        if (kind.equals("amount") || kind.equals("number")) e.setInputType(InputType.TYPE_CLASS_NUMBER |
                (kind.equals("amount") ? InputType.TYPE_NUMBER_FLAG_DECIMAL : 0));
        if (kind.equals("long")) e.setMinLines(2);
        if (kind.equals("secret")) e.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        e.setText(value);
        e.addTextChangedListener(new TextWatcher() {
            public void beforeTextChanged(CharSequence s,int start,int count,int after) {}
            public void onTextChanged(CharSequence s,int start,int before,int count) {}
            public void afterTextChanged(Editable s) { update.accept(s.toString().trim()); }
        });
        host.addBlock(box,e,0,-2);
        return e;
    }
    EditText field(String key,String label,String kind,String value,int limit,boolean needed) {
        values.put(key,value);
        if (needed) required.put(key,label);
        EditText result = input(fields,label,kind,value,limit,v -> update(key,v));
        fill.put(key, result::setText);
        return result;
    }
    CheckBox check(String key,String label,boolean needed,boolean on) {
        CheckBox check = new CheckBox(host);
        check.setText(label); check.setTextColor(host.text); check.setMinHeight(host.dp(48)); check.setSaveEnabled(false);
        check.setChecked(on); values.put(key,Boolean.toString(on));
        if (needed) confirmations.put(key,check);
        check.setOnCheckedChangeListener((v,state) -> {
            values.put(key,Boolean.toString(state));
            if (needed) dirty = true;
            else changed();
        });
        add(fields,check);
        return check;
    }
    private void menu(String label,String[] names,Consumer<Integer> select) {
        secondary = new AlertDialog.Builder(host).setTitle(label)
                .setItems(names,(d,i) -> select.accept(i)).setNegativeButton("取消",null).show();
    }
    Button choice(String key,String label,String value,Map<String,String> options,Consumer<String> after) {
        values.put(key,value);
        Button b = host.button("",false);
        Runnable render = () -> b.setText(label + " · " + options.getOrDefault(values.get(key),"请选择"));
        b.setOnClickListener(v -> {
            String[] keys = options.keySet().toArray(new String[0]);
            menu(label,options.values().toArray(new String[0]),i -> {
                update(key,keys[i]); render.run();
                if (after != null) after.accept(keys[i]);
            });
        });
        fill.put(key, next -> {
            if (options.containsKey(next)) { update(key,next); render.run(); if(after!=null)after.accept(next); }
        });
        render.run(); add(fields,b);
        return b;
    }
    static Map<String,String> options(String[] keys,String[] labels) {
        Map<String,String> out = new LinkedHashMap<>();
        for (int i=0;i<keys.length;i++) out.put(keys[i],labels[i]);
        return out;
    }
    void date(String key,String label,String value) {
        values.put(key,value);
        Button b = host.button("",false);
        Runnable render = () -> b.setText(label + " · " + (values.get(key).isEmpty() ? "未安排" : values.get(key)));
        render.run();
        fill.put(key, next -> { update(key,next); render.run(); });
        b.setOnClickListener(v -> {
            LocalDate initial;
            try { initial = LocalDate.parse(values.get(key)); }
            catch (java.time.DateTimeException e) { initial = WorkspaceDates.today(); }
            DatePickerDialog picker = new DatePickerDialog(host,(view,y,m,d) -> {
                update(key,LocalDate.of(y,m+1,d).toString()); render.run();
            },initial.getYear(),initial.getMonthValue()-1,initial.getDayOfMonth());
            picker.setButton(AlertDialog.BUTTON_NEUTRAL,"清除",(dialog,which) -> { update(key,""); render.run(); });
            secondary = picker;
            picker.show();
        });
        add(fields,b);
    }
    void filter(Route route) {
        submit = "应用筛选";
        Map<String,String> stages = new LinkedHashMap<>();
        stages.put("","全部阶段"); stages.putAll(options(PHASES,PHASE_NAMES));
        choice("stage","阶段",route.stage,stages,null);
        choice("view","参与方式",route.view,options(new String[]{"","todo","mine","owner"},
                new String[]{"全部协作","待我处理","我方负责","我发起的"}),null);
        date("through","截止日期及以前",route.through);
        configure(null,() -> {
            route.offset = 0; route.stage = values.get("stage"); route.view = values.get("view"); route.through = values.get("through");
            return new LinkedHashMap<>();
        },null);
    }
    void lead(JSONObject data,JSONObject lead,String kind) {
        leadWrite = true;
        if (kind.equals("createLead")) { creation = data; submit = "保存线索"; }
        if (data.optBoolean("canIntake") && (kind.equals("save_lead") || kind.equals("createLead") || kind.equals("touch_lead"))) {
            intake = new NativeLeadIntake(this,api,kind,data,lead);
            add(fields, intake.panel);
        }
        formStart = fields.getChildCount();
        leadFields(data,lead,kind);
    }
    void switchTarget(JSONObject target, long revision, String suggestedNote) {
        if (creation == null || !open() || busy) return;
        boolean follow = target != null;
        Map<String,String> previous = new LinkedHashMap<>(values);
        if (follow) {
            initialLead.clear();
            initialLead.putAll(previous);
        }
        refreshNeeded = false;
        fields.removeViews(formStart,fields.getChildCount()-formStart);
        values.clear(); required.clear(); fill.clear();
        if (follow) {
            hint("追加到 · "+target.optString("title"));
            leadFields(new JSONObject(java.util.Collections.singletonMap("revision", revision)),target,"touch_lead");
            setValue("note",suggestedNote,false);
            for (String key : new String[]{"company","person","contact"}) setValue(key,previous.getOrDefault(key,""),false);
        } else {
            leadFields(creation,new JSONObject(),"createLead");
            initialLead.forEach((key,v) -> setValue(key,v,false));
        }
        error.setVisibility(View.GONE);
        add(fields,error);
        popup.getButton(AlertDialog.BUTTON_POSITIVE).setText(follow ? "确认追加跟进" : "保存线索");
        changed();
    }
    private void leadFields(JSONObject data,JSONObject lead,String kind) {
        boolean create = kind.equals("createLead"), convert = kind.equals("convert_lead"), edit = create || kind.equals("save_lead"), archive = kind.equals("archive_lead");
        if (archive) hint(lead.optString("title") + ("archived".equals(lead.optString("status"))
                ? " · 恢复后回到待跟进列表。" : " · 保留客户和跟进记录，之后可以恢复。"));
        if (convert || edit) {
            field("title",convert ? "商机名称" : "线索内容","text",lead.optString("title"),160,true);
            Map<String,String> categories = new LinkedHashMap<>();
            categories.put("","未分类");
            for (JSONObject r : rows(data,"categories")) categories.put(r.optString("id"),r.optString("name"));
            choice("categoryId","业务类别",lead.optString("categoryId"),categories,null);
        }
        if (edit) {
            field("company","客户公司","text",lead.optString("company"),160,false);
            field("person","联系人","text",lead.optString("person"),140,false);
            field("contact","联系方式","text",lead.optString("contact"),140,false);
            String[] sources = {"客户复购","朋友转介绍","代理公司","微信","小红书","抖音","活动现场","主动开发","官网","其他"};
            Map<String,String> channels = new LinkedHashMap<>();
            if (create) channels.put("","未指定");
            channels.putAll(options(sources,sources));
            choice("source","来源",lead.optString("source",create ? "" : "其他"),channels,null);
            field("expected","预估金额（元）","amount",lead.isNull("expectedCents") ? "" :
                    BigDecimal.valueOf(lead.optLong("expectedCents"),2).toPlainString(),14,false);
            field("notes","需求备注","long",lead.optString("notes"),2000,false);
        }
        if (convert) clients(data,lead);
        if (kind.equals("touch_lead")) {
            choice("phase","阶段",lead.optString("phase","brief"),options(Arrays.copyOf(PHASES,7), Arrays.copyOf(PHASE_NAMES,7)),null);
            field("note","这次沟通","long","",2200,true);
            field("next","下一步","text",lead.optString("next"),120,false);
            hint("选择未中选后，工作台会清除下次跟进日期。");
            field("company","本次客户或品牌","text","",160,false);
            field("person","本次联系人","text","",140,false);
            field("contact","本次联系方式","text","",140,false);
            hint("仅补全可确认的空白资料，不替换原联系人。");
        }
        if (!archive) date("followUpDate","下次跟进",lead.optString("followUpDate"));
        configure(create ? "createLead" : "leadChange",() -> {
            Map<String,Object> out = new LinkedHashMap<>(values);
            out.put("kind",kind); out.put("revision",data.optLong("revision")); out.put("id",lead.optString("id"));
            if (edit) {
                String raw = values.get("expected");
                if (!raw.isEmpty() && !raw.matches("[0-9]{1,11}(\\.[0-9]{1,2})?")) invalid("预估金额请填写到分。");
                out.remove("expected");
                out.put("expectedCents",raw.isEmpty()?JSONObject.NULL:new BigDecimal(raw).movePointRight(2).longValueExact());
                out.put("requestId",requestId);
            }
            if (create && refreshedRevision >= 0) out.put("revision",refreshedRevision);
            if (kind.equals("touch_lead")) out.put("requestId",requestId);
            if (intake != null) intake.addAttachments(out);
            if (archive) out.put("archived",!"archived".equals(lead.optString("status")));
            if (convert) {
                if (!values.get("clientId").isEmpty()) out.put("company","");
                else if (!data.optBoolean("canMaintain") || values.get("company").isEmpty()) invalid("请选择客户或填写公司全称。");
                out.put("createPerson",values.get("personId").isEmpty() && "true".equals(values.get("createPerson")));
            }
            return out;
        },result -> host.notice(convert ? "已转为商机，可继续准备报价。" : "线索已更新。"));
    }
    private void clients(JSONObject data,JSONObject lead) {
        boolean maintain = data.optBoolean("canMaintain");
        Map<String,String> clients = new LinkedHashMap<>(), people = new LinkedHashMap<>();
        clients.put("",maintain ? "新建或关联账本客户" : "请选择");
        String company = lead.optString("company"), match = "";
        int matches = 0;
        for (JSONObject client : rows(data,"clients")) if (!client.optBoolean("ledgerMissing")) {
            clients.put(client.optString("id"),client.optString("name"));
            if (client.optString("name").equals(company)) { match = client.optString("id"); matches++; }
        }
        Runnable[] redraw = new Runnable[1];
        choice("clientId","客户",matches == 1 ? match : "",clients,ignored -> redraw[0].run());
        LinearLayout group = host.column();
        fields.addView(group);
        values.put("company",company);
        input(group,"客户公司全称","text",company,160,v -> update("company",v));
        Button contact = choice("personId","关联联系人","",people,null);
        redraw[0] = () -> {
            String id = values.get("clientId");
            group.setVisibility(id.isEmpty() && maintain ? View.VISIBLE : View.GONE);
            people.clear(); people.put("","暂不关联");
            for (JSONObject p : rows(data,"team")) if (!id.isEmpty() && id.equals(p.optString("clientId")))
                people.put(p.optString("id"), join(p.optString("name"),p.optString("phone")));
            values.put("personId","");
            contact.setText("关联联系人 · 暂不关联");
            contact.setVisibility(people.size()>1 ? View.VISIBLE : View.GONE);
        };
        redraw[0].run();
        if (maintain && !lead.optString("person").isEmpty())
            check("createPerson","未关联时将" + lead.optString("person") + "加入客户档案",false,false);
        choice("stage","商机阶段","brief",options(new String[]{"brief","proposal","quote","negotiation"},
                new String[]{"确认需求","创意提案","报价","商务洽谈"}),null);
        hint("已有线索和跟进记录一并带入。填写新客户会同步建立客户档案与账本往来方，立项还需批准报价并赢单。");
    }

    void pitch(Route route, JSONObject pitch, JSONObject form) {
        self = pitch.optString("code");
        JSONObject item = object(pitch,"item");
        String kind = form.optString("kind");
        hint(form.optString("hint"));
        submit = "确认 · " + title;
        for (JSONObject f : rows(form,"fields")) {
            String key = f.optString("key"), name = f.optString("label"), type = f.optString("kind"), value = f.optString("value");
            if (key.equals("people")) {
                fetchMembers = true;
                hint("输入伙伴柏应号和共担比例。我方份额自动计算。");
                if (!value.isEmpty()) for (String line : value.split("\n")) {
                    String[] row = line.split(" ");
                    if (row.length == 2) partners.add(row);
                }
                shares = host.column();
                add(fields,shares); drawShares();
                action(fields,"添加合伙人",() -> {
                    if (partners.size() >= 12) { warn("最多可邀请 12 位伙伴。"); return; }
                    partners.add(new String[]{"",""}); drawShares(); changed();
                });
            } else if (type.equals("check")) check(key,name,true,false);
            else if (type.equals("date")) date(key,name,value);
            else if (type.equals("choice")) {
                Map<String,String> options = new LinkedHashMap<>();
                for (JSONObject option : rows(f,"options")) options.put(option.optString("value"),option.optString("label"));
                choice(key,name,value,options,null);
            } else {
                boolean partner = name.contains("柏应号");
                EditText e = field(key,name,type,value,partner ? 6 : 2200,f.optBoolean("required"));
                if (partner) { fetchMembers = true; pickPartner(fields,e); }
            }
            if (key.equals("loss")) {
                preview = host.text(plan(false),15,host.accent,true);
                preview.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
                add(fields,preview);
            }
        }
        configure("pitches",() -> {
            if (shares != null) plan(true);
            Map<String,Object> out = new LinkedHashMap<>();
            JSONObject extra = object(form,"extra");
            for (String k : new String[]{"type","task","entry","to"}) if (extra.has(k)) out.put(k,extra.opt(k));
            out.put("kind",kind); out.put("audience",route.audience); out.put("expectedCode",self);
            out.put("requestId",requestId); out.put("values",new LinkedHashMap<>(values));
            if (!item.optString("id").isEmpty()) {
                out.put("id",item.optString("id")); out.put("version",item.optLong("version"));
            }
            String leadId = item.optString("source");
            if (leadId.isEmpty()) leadId = object(pitch,"lead").optString("id",route.lead);
            if (!leadId.isEmpty()) out.put("leadId",leadId);
            return out;
        },result -> {
            JSONObject p = object(object(result,"pitch"),"item");
            if (!p.optString("id").isEmpty()) route.id = p.optString("id");
            if (kind.equals("create")) route.tab = 2;
            host.notice("已提交，正在核对最新记录。");
        });
    }
    private void pickPartner(LinearLayout box, EditText edit) {
        action(box,"从伙伴中选择",() -> {
            List<JSONObject> list = new ArrayList<>();
            for (JSONObject m : members) if (!self.equals(m.optString("code"))) list.add(m);
            if (list.isEmpty()) { host.notice("未读取到伙伴，可直接输入柏应号。"); return; }
            String[] names = new String[list.size()];
            for (int i=0;i<list.size();i++) names[i] = join(list.get(i).optString("name"),list.get(i).optString("code"));
            menu("选择伙伴",names,i -> edit.setText(list.get(i).optString("code")));
        });
    }
    private void drawShares() {
        shares.removeAllViews();
        for (String[] row : partners) {
            LinearLayout tile = host.column();
            tile.setBackground(host.glass());
            int p = host.dp(12); tile.setPadding(p,0,p,p);
            EditText code = input(tile,"伙伴柏应号","number",row[0],6,v -> { row[0] = v; changed(); });
            pickPartner(tile,code);
            input(tile,"承担比例（%）","amount",row[1],6,v -> { row[1] = v; changed(); });
            action(tile,"移除这位伙伴",() -> { partners.remove(row); drawShares(); changed(); });
            add(shares,tile);
        }
    }
    // Largest remainders with invitation-order ties, identical to lib/partnership-money.mjs.
    static long[] limits(long total, int[] weights) {
        long[] out = new long[weights.length];
        int[] remainders = new int[weights.length];
        long missing = total;
        for (int i=0;i<weights.length;i++) {
            out[i] = total * weights[i] / 10000;
            remainders[i] = (int)(total * weights[i] % 10000);
            missing -= out[i];
        }
        if (missing < 0 || missing >= weights.length) throw new IllegalArgumentException("请核对共担比例。");
        while (missing-- > 0) {
            int best = 0;
            for (int i=1;i<weights.length;i++) if (remainders[i]>remainders[best]) best = i;
            out[best]++; remainders[best] = -1;
        }
        return out;
    }
    private String plan(boolean submit) {
        try {
            int[] weights = new int[partners.size()+1];
            weights[0] = 10000;
            HashSet<String> codes = new HashSet<>();
            List<String> lines = new ArrayList<>();
            int i = 1;
            for (String[] r : partners) {
                if (!r[0].matches("[1-9][0-9]{5}")) invalid("请填写 6 位柏应号。");
                if (r[0].equals(self)) invalid("我方份额自动计算，无需填写自己的柏应号。");
                if (!codes.add(r[0])) invalid("同一伙伴只需添加一次。");
                if (!r[1].matches("(0|[1-9][0-9]?)(\\.[0-9]{1,2})?")) invalid("比例必须大于 0，最多两位小数。");
                weights[i] = new BigDecimal(r[1]).movePointRight(2).intValueExact();
                if (weights[i] <= 0) invalid("比例必须大于 0。");
                weights[0] -= weights[i++];
                lines.add(r[0]+" "+r[1]);
            }
            if (weights[0] <= 0) invalid("请为发起方保留份额，伙伴比例合计须低于 100%。");
            String amount = values.getOrDefault("budgetCents","");
            if (!amount.matches("[1-9][0-9]{0,8}(\\.[0-9]{1,2})?|0\\.[0-9]{1,2}")) invalid("填写现金预算上限后可预览共担金额。");
            long total = new BigDecimal(amount).movePointRight(2).longValueExact();
            if (total <= 0) invalid("预算上限须大于 0。");
            long[] caps = limits(total,weights);
            StringBuilder text = new StringBuilder("中选时承担上限");
            for (i=0;i<weights.length;i++)
                text.append("\n").append(i == 0 ? "我方" : partners.get(i-1)[0]).append("  ")
                        .append(percent(weights[i])).append("  ").append(money(caps[i]));
            if ("owner".equals(values.get("loss"))) text.append("\n未中选或取消由我方独自承担，上限 ").append(money(total));
            else text.append("\n未中选或取消仍按比例共担已确认投入。");
            if (submit) values.put("people",String.join("\n",lines));
            return text.toString();
        } catch (IllegalArgumentException ex) {
            if (submit) throw ex;
            return ex.getMessage();
        }
    }
}
