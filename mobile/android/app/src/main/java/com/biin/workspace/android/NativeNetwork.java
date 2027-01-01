package com.biin.workspace.android;

import android.app.AlertDialog;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.function.Supplier;

import static com.biin.workspace.android.NativeLeadDesk.*;
import static com.biin.workspace.android.NativeLeadForm.options;

/** Native collaboration details. Re-read membership and object versions on each navigation. */
final class NativeNetwork {
    static Map<String,Object> map(Object... args) {
        Map<String,Object> out = new LinkedHashMap<>();
        for (int i=0;i<args.length;i+=2) out.put((String)args[i],args[i+1]);
        return out;
    }
    static final class Route {
        final String name,id;
        String search="";
        Route(String name,String id) { this.name=name; this.id=id; }
        String title() { return switch(name) {
            case "network-jobs" -> id.isEmpty() ? "全部协作单" : "协作单详情";
            case "network-find" -> id.isEmpty() ? "找伙伴" : "伙伴主页";
            case "network-profile" -> "我的主页";
            case "finance" -> "资金与收益";
            case "partnerships" -> "项目合伙与预算";
            default -> "管理连接";
        }; }
        void read(NativeBridge api,Consumer<JSONObject> done) {
            api.send("networkAction",map("route",name.equals("connection")?"connection":"state"),reply -> {
                if (reply == null || !reply.optBoolean("ok")) { done.accept(reply); return; }
                if (!name.equals("partnerships") && !name.equals("finance")) { done.accept(reply); return; }
                JSONObject current = object(reply,"raw");
                if (!current.optBoolean("connected")) { done.accept(reply); return; }
                api.send("networkAction",map("route",name,"expectedCode",object(current,"me").optString("code"),
                        "expectedRevision",current.optString("revision"),"body",map("action","list")),response -> {
                    if (response != null && response.optBoolean("ok")) {
                        try { response.put("membership",current); }
                        catch (org.json.JSONException ex) { done.accept(null); return; }
                    }
                    done.accept(response);
                });
            });
        }
    }

    private final MainActivity host;
    private final NativeWorkspace screens;
    private final NativeBridge api;
    private final Route route;
    private final JSONObject raw,state,me,caps;
    private final String code;
    private LinearLayout panel;

    NativeNetwork(MainActivity host,NativeWorkspace screens,NativeBridge api,Route route,JSONObject response) {
        this.host=host;this.screens=screens;this.api=api;this.route=route;
        raw=object(response,"raw");
        state=response.has("membership")?object(response,"membership"):raw;
        me=object(state,"me"); code=me.optString("code");
        caps=object(state,"capabilities");
    }
    void draw(LinearLayout panel) {
        this.panel=panel;
        if (route.name.equals("connection") || route.name.equals("network-settings")) { settings(); return; }
        if (!state.optBoolean("connected") || code.isEmpty()) {
            hint(panel,"请先接入协作网络，已加入的工作室可以恢复原号。");
            button(panel,"查看协作网络",true,() -> screens.open("opc-network")); return;
        }
        if (route.name.equals("network-profile")) { profile(me,true); return; }
        String collection=switch(route.name) {
            case "network-jobs" -> "orders"; case "network-find" -> "members";
            case "partnerships" -> "items"; default -> "books";
        };
        List<JSONObject> data=rows(raw,collection);
        if (!route.id.isEmpty()) {
            for (JSONObject row:data) if (route.id.equals(row.optString(collection.equals("members")?"code":"id"))) {
                switch(collection) {
                    case "orders" -> job(row);
                    case "members" -> profile(row,false);
                    case "items" -> partnership(row);
                    default -> book(row);
                }
                return;
            }
            hint(panel,"记录不可见或已变更，请返回列表核对。"); return;
        }
        if (collection.equals("items")) button(panel,"发起项目合伙",true,this::createAgreement);
        EditText search = new EditText(host);
        search.setHint("按名称或柏应号查找");search.setSingleLine();search.setSaveEnabled(false);
        search.setTextColor(host.text);search.setText(route.search);add(panel,search);
        LinearLayout result=host.column();add(panel,result);
        Runnable fill=() -> {
            result.removeAllViews();
            for (JSONObject row:data) {
                String key=row.optString(collection.equals("members")?"code":"id");
                if (key.isEmpty() || key.equals(code)) continue;
                String title=row.optString("title",row.optString("name"));
                String detail=switch(collection) {
                    case "members" -> join(key,row.optString("city"),row.optString("headline"),row.optBoolean("available")?"可接洽":"暂停接单");
                    case "orders" -> join(code.equals(row.optString("to"))?"来自 "+row.optString("fromName"):"发给 "+row.optString("toName"),status(row),row.optString("due"));
                    case "items" -> join(status(row),"我方份额 "+percent(object(row,"my").optInt("bps")));
                    default -> join(status(row),"待付 "+money(object(row,"my").optLong("dueCents")));
                };
                if (!join(title,key,detail,row.optString("from"),row.optString("to"),row.optString("owner"))
                        .toLowerCase(Locale.ROOT).contains(route.search.toLowerCase(Locale.ROOT))) continue;
                LinearLayout tile=card(result);
                heading(tile,title);hint(tile,detail);
                tile.setBackground(host.buttonBackground(host.surface));tile.setFocusable(true);
                tile.setOnClickListener(v -> screens.networkPage(route.name,key));
            }
            if (result.getChildCount()==0) hint(result,"没有符合条件的记录。");
        };
        search.addTextChangedListener(new TextWatcher() {
            public void beforeTextChanged(CharSequence s,int st,int c,int a) {}
            public void onTextChanged(CharSequence s,int st,int old,int count) {}
            public void afterTextChanged(Editable s) { route.search=s.toString().trim(); fill.run(); }
        });
        fill.run();
    }

    private String status(JSONObject row) {
        return switch(row.optString("status",row.optString("state"))) {
            case "invited" -> row.optJSONObject("quote")!=null?"待确认报价":"待接单";
            case "accepted" -> "待交付"; case "revision" -> "待修改"; case "delivered" -> "待验收";
            case "approved" -> "已通过"; case "paid" -> "待核对到账"; case "settled" -> "已结清";
            case "declined" -> "已谢绝"; case "cancelled" -> "已取消";
            case "inviting" -> code.equals(row.optString("current"))?"待我认领":"邀请中";
            case "active" -> "进行中"; case "pending" -> "待确认"; case "verified" -> "已核实";
            case "returned" -> "已退回"; case "rejected" -> "未通过"; case "due" -> "待付款";
            default -> "待核对";
        };
    }
    private void add(LinearLayout box,View child) { host.addBlock(box,child,10,-2); }
    private void hint(LinearLayout box,String text) { if (!text.isEmpty()) add(box,host.text(text,14,host.muted,false)); }
    private void heading(LinearLayout box,String text) { add(box,host.text(text,18,host.text,true)); }
    private void amount(LinearLayout box,String text,long n) {
        hint(box,text);
        android.widget.HorizontalScrollView line=new android.widget.HorizontalScrollView(host);
        TextView money=host.text(money(n),21,host.accent,true);money.setSingleLine();line.addView(money);add(box,line);
    }
    private void button(LinearLayout box,String text,boolean primary,Runnable action) {
        Button b=host.button(text,primary);b.setOnClickListener(v -> action.run());add(box,b);
    }
    private LinearLayout card(LinearLayout box) {
        LinearLayout tile=host.column();tile.setBackground(host.glass());
        int p=host.dp(16);tile.setPadding(p,host.dp(5),p,p);add(box,tile);return tile;
    }
    private static String yuan(long cents) { return BigDecimal.valueOf(cents,2).stripTrailingZeros().toPlainString(); }
    private static long cents(String amount) {
        if (!amount.matches("-?[0-9]{1,10}(\\.[0-9]{1,2})?")) throw new IllegalArgumentException("请核对金额或比例，最多两位小数。");
        return new BigDecimal(amount).movePointRight(2).longValueExact();
    }
    private NativeLeadForm form(String label) { return new NativeLeadForm(host,screens,api,label,"network"); }
    private void send(NativeLeadForm f,String operation,Supplier<Map<String,Object>> payload) {
        f.configure("networkAction",() -> map("route",operation,"expectedCode",code,
                "expectedRevision",state.optString("revision"),"confirmed",true,"body",payload.get()),reply -> {
            if (operation.equals("invite")) {
                String invitation=object(reply,"raw").optString("invitation");
                if (invitation.isEmpty()) { host.notice("未取得邀请，请刷新核对。");return; }
                TextView link=host.text(invitation,16,host.text,false);link.setTextIsSelectable(true);
                link.setPadding(host.dp(20),host.dp(18),host.dp(20),host.dp(18));
                AlertDialog d=new AlertDialog.Builder(host).setTitle("一次性邀请 · 长按复制").setView(link).setNegativeButton("关闭",null).create();
                d.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);d.show();
            } else host.notice("已提交，正在核对最新状态。");
        });
        screens.leadForm(f);
    }
    private void settings() {
        boolean local=route.name.equals("connection"), online=state.optBoolean("connected");
        JSONObject info=online||local?state:object(state,"previous");
        String identity=online?code:info.optString("code");
        if (identity.isEmpty() || info.optString("revision").isEmpty()) {
            hint(panel,"当前没有可管理的连接，请返回协作网络查看。"); return;
        }
        LinearLayout tile=card(panel);heading(tile,"柏应号 "+identity);hint(tile,info.optString("origin"));
        if (online && state.optBoolean("canInvite")) button(tile,"生成邀请",true,() -> {
            NativeLeadForm f=form("生成邀请"); f.hint("仅发给你信任的工作室。邀请链接只展示一次。");
            send(f,"invite",NativeNetwork::map);
        });
        if (online || local) {
            button(panel,local?"仅断开本地连接":"解除连接",false,() -> {
                NativeLeadForm f=form(local?"仅断开本地连接":"解除连接");
                f.hint("将停止当前工作室的网络协作。保留本地业务记录，恢复原号需要新的邀请。");
                f.check("confirm","已核对柏应号 "+identity+" 和影响范围",true,false);
                send(f,local?"forget":"disconnect",() -> map("revision",info.optString("revision"),"confirm",true));
            });
            return;
        }
        for (boolean replace:new boolean[]{false,true}) {
            String label=replace?"改用新号":"恢复原号";
            button(panel,label,!replace,() -> {
                NativeLeadForm f=form(label);
                f.hint(replace?"新号不继承原协作单和网络身份。":"使用原中台签发的新邀请恢复同一柏应号。");
                f.field("invitation","一次性邀请链接","secret","",600,true);
                if (replace) f.field("name","展示名","text","",50,true);
                f.check("confirm","已核对柏应号与本次操作",true,false);
                send(f,replace?"replace":"restore",() -> map("revision",info.optString("revision"),"confirm",true,
                        "invitation",f.values.get("invitation"),"name",f.values.getOrDefault("name","")));
            });
        }
    }
    private void profile(JSONObject p,boolean own) {
        LinearLayout hero=card(panel);heading(hero,p.optString("name"));
        hint(hero,join(p.optString("code"),p.optString("city"),p.optBoolean("available")?"可接洽":"暂停接单"));
        hint(hero,p.optString("headline"));hint(hero,p.optString("bio"));hint(hero,p.optString("contact"));
        for (JSONObject period:rows(p,"busy")) hint(hero,"已排期 "+period.optString("start")+" 至 "+period.optString("end"));
        boolean publish=own&&caps.optBoolean("publish",true);
        if (publish) button(hero,"编辑公开主页",true,() -> {
            NativeLeadForm f=form("更新公开主页");
            for (String[] field:new String[][]{{"name","展示名","50"},{"city","城市","40"},{"headline","一句话介绍","80"},
                    {"contact","公开联系方式","100"},{"bio","能力介绍","800"}})
                f.field(field[0],field[1],field[0].equals("bio")?"long":"text",p.optString(field[0]),Integer.parseInt(field[2]),field[0].equals("name"));
            f.check("available","接受委托",false,p.optBoolean("available"));
            f.check("shareBusy","公开忙碌日期，不分享日程内容",false,p.optBoolean("shareBusy"));
            f.hint("这些信息会在网络公开展示。请仅填写用于合作的联系方式。");
            send(f,"profile",() -> {
                Map<String,Object> update=profileData();
                update.putAll(f.values);
                for (String key:new String[]{"available","shareBusy"}) update.put(key,"true".equals(f.values.get(key)));
                return update;
            });
        });
        heading(panel,"能力与报价");
        if (publish) button(panel,"添加服务报价",false,() -> editListing(null,true));
        for (JSONObject service:rows(p,"services")) {
            LinearLayout card=card(panel);heading(card,join(service.optString("name"),service.optString("tier")));
            hint(card,join(service.optString("group"),service.optString("scope")));
            if (service.optLong("priceCents")==0) hint(card,"价格面议");
            else amount(card,"每"+service.optString("unit"),service.optLong("priceCents"));
            if (publish) button(card,"编辑服务报价",false,() -> editListing(service,true));
            else if (!own && caps.optBoolean("order",true) && p.optBoolean("available")) button(card,"发出委托",true,() -> order(p,service));
        }
        heading(panel,"代表作品");
        if (publish) button(panel,"添加作品",false,() -> editListing(null,false));
        for (JSONObject work:rows(p,"portfolio")) {
            LinearLayout card=card(panel);heading(card,work.optString("title"));
            TextView url=host.text(work.optString("url"),15,host.accent,false);url.setTextIsSelectable(true);add(card,url);
            if (publish) button(card,"编辑作品",false,() -> editListing(work,false));
        }
    }
    private Map<String,Object> profileData() {
        Map<String,Object> packet=map();
        for (String key:new String[]{"version","name","city","contact","headline","bio","available","shareBusy","busy","accent","avatar","portfolio","services"})
            if (!me.isNull(key)) packet.put(key,me.opt(key));
        return packet;
    }
    private void editListing(JSONObject old,boolean service) {
        NativeLeadForm f=form(service?"保存服务报价":"保存作品");
        f.hint("保存后公开展示在工作室主页。");
        if (service) {
            f.field("name","服务名称","text",old==null?"":old.optString("name"),60,true);
            f.field("group","分类","text",old==null?"":old.optString("group"),30,true);
            f.field("unit","单位","text",old==null?"项":old.optString("unit"),10,true);
            f.field("price","报价（元，面议填 0）","amount",old==null?"":yuan(old.optLong("priceCents")),14,true);
            f.field("scope","交付范围","long",old==null?"":old.optString("scope"),300,true);
        } else {
            f.field("title","作品名称","text",old==null?"":old.optString("title"),100,true);
            f.field("url","作品 HTTPS 链接","text",old==null?"":old.optString("url"),1200,true);
        }
        if (old!=null) f.check("remove","从主页移除此项",false,false);
        String key=service?"services":"portfolio";
        String newId=UUID.randomUUID().toString();
        send(f,"profile",() -> {
            Map<String,Object> packet=profileData();
            Map<String,Object> value=map();
            if (old!=null) for (String field:new String[]{"id","tier","parentId","cover","fileId"})
                if (!old.isNull(field)) value.put(field,old.opt(field));
            value.putAll(f.values);value.remove("remove");
            if (service) {value.put("priceCents",cents(f.values.get("price")));value.remove("price");value.putIfAbsent("id",newId);}
            List<Object> list=new ArrayList<>();
            for (JSONObject element:rows(me,key)) {
                if (element==old) { if (!"true".equals(f.values.get("remove"))) list.add(value); }
                else list.add(element);
            }
            if (old==null) list.add(value);
            packet.put(key,list);return packet;
        });
    }

    private void project(NativeLeadForm f,String current) {
        Map<String,String> projects=mapStrings();
        projects.put("","请选择");
        for (JSONObject p:rows(state,"projects")) projects.put(p.optString("id"),join(p.optString("name"),p.optString("code")));
        f.choice("projectId","关联本地项目",current,projects,null);
    }
    private static Map<String,String> mapStrings() { return new LinkedHashMap<>(); }
    private void dates(NativeLeadForm f,JSONObject o) {
        String due=o.optString("due",WorkspaceDates.today().plusDays(7).toString());
        f.date("workStart","工作开始",o.optString("workStart",o.has("due")?due:WorkspaceDates.today().plusDays(1).toString()));
        f.date("workEnd","工作结束",o.optString("workEnd",due));
        f.date("due","交付日",due);
        f.date("payDue","付款日",o.optString("payDue",WorkspaceDates.today().plusDays(14).toString()));
    }
    private Map<String,Object> schedule(NativeLeadForm f) {
        return map("workStart",f.values.get("workStart"),"workEnd",f.values.get("workEnd"),
                "due",f.values.get("due"),"payDue",f.values.get("payDue"));
    }
    private void order(JSONObject p,JSONObject service) {
        NativeLeadForm f=form("发出委托");
        f.hint(join("承接方",p.optString("name"),p.optString("code"),service.optString("name"),service.optString("tier")));
        project(f,"");
        f.field("title","委托名称（对方可见）","text",service.optString("name"),100,true);
        f.field("scope","交付与验收约定","long",service.optString("scope"),1500,true);
        long price=service.optLong("priceCents");
        f.hint(price>0 ? "单价 "+money(price)+" / "+service.optString("unit")+"，调整数量后请核对委托总额。" : "请先与伙伴确认面议价格。");
        f.field("qty","数量","number","1",4,true);
        f.field("amount","委托总额（元）","amount",price>0 ? yuan(price) : "",14,true);
        dates(f,new JSONObject());
        f.field("brief","共享项目简介（选填）","long","",800,false);
        f.check("allowCost","允许对方提交制作报价",false,false);
        f.check("confirm","已核对对方、档期、总额及共享内容。客户、账本、排期和原件不随委托发送。",true,false);
        send(f,"order",() -> {
            if (f.values.get("projectId").isEmpty()) throw new IllegalArgumentException("请选择本地项目。");
            int qty=Integer.parseInt(f.values.get("qty"));
            long total=cents(f.values.get("amount"));
            if (price>0 && price*qty!=total) throw new IllegalArgumentException("按所选数量合计应为 "+money(price*qty)+"，请核对。");
            Map<String,Object> body=map("title",f.values.get("title"),"scope",f.values.get("scope"),"requestId",f.requestId(),
                    "to",p.optString("code"),"projectId",f.values.get("projectId"),"profileVersion",p.optLong("version"),
                    "lines",Arrays.asList(map("id",service.optString("id"),"qty",qty)),"amountCents",total,
                    "projectView",map("name",f.values.get("title"),"brief",f.values.get("brief"),"files",new JSONArray(),
                            "timeline",JSONObject.NULL,"allowCost","true".equals(f.values.get("allowCost"))));
            body.putAll(schedule(f));return body;
        });
    }
    private void job(JSONObject o) {
        boolean received=code.equals(o.optString("to"));
        if (!received && !code.equals(o.optString("from"))) { hint(panel,"无权查看此协作单。");return; }
        LinearLayout hero=card(panel);
        hint(hero,join(received?"来自 "+o.optString("fromName"):"发给 "+o.optString("toName"),status(o)));
        heading(hero,o.optString("title"));amount(hero,"委托总额",o.optLong("amountCents"));
        hint(hero,"已登记付款 "+money(o.optLong("paidCents")));
        hint(hero,join("工作档期",o.optString("workStart"),o.optString("workEnd")));
        hint(hero,join("交付 "+o.optString("due"),"付款 "+o.optString("payDue")));
        hint(hero,o.optString("scope"));
        JSONObject view=object(o,"projectView");
        if (view.length()>0) {
            hint(hero,join("共享项目",view.optString("name"),view.optString("brief")));
            for (JSONObject material:rows(view,"files")) link(hero,material);
        }
        for (JSONObject line:rows(o,"lines")) hint(hero,join(line.optString("name"),line.optInt("qty")+line.optString("unit"),money(line.optLong("priceCents"))+"/单位"));
        JSONObject quote=object(o,"quote"), change=object(o,"change"), pending=object(o,"pendingCost");
        if (quote.length()>0) { amount(hero,"新报价",quote.optLong("amountCents")); hint(hero,quote.optString("note")); }
        if (change.length()>0) {
            amount(hero,"变更后总额",o.optLong("amountCents")+change.optLong("deltaCents"));
            hint(hero,join("新档期",change.optString("workStart"),change.optString("workEnd")));
            hint(hero,join("新交期 "+change.optString("due"),"新付款日 "+change.optString("payDue"),change.optString("note")));
        }
        for (String key:new String[]{"pendingCost","approvedCost"}) {
            JSONObject sheet=o.optJSONObject(key);
            if (sheet==null) continue;
            amount(hero,key.equals("pendingCost")?"待审制作报价":"已批准制作报价",sheet.optLong("totalCents"));
            hint(hero,join("extra".equals(sheet.optString("mode"))?"原委托外追加":"原委托内含",sheet.optString("note")));
            for (JSONObject line:rows(sheet,"rows")) hint(hero,join(line.optString("name"),line.optString("vendor"),money(line.optLong("amountCents"))));
        }
        for (JSONObject file:rows(o,"deliveries")) link(hero,file);
        for (JSONObject pay:rows(o,"payments")) hint(hero,join("已付 "+money(pay.optLong("amountCents")),pay.optString("ref"),pay.optString("at")));
        String status=o.optString("status");
        switch (status) {
            case "invited" -> {
                if (received && quote.length()>0) operation(o,"withdrawQuote","撤回报价");
                else if (received && caps.optBoolean("receive",true)) {
                    operation(o,"accept","接受委托");operation(o,"quote","重新报价");
                }
                if (received && quote.length()==0) operation(o,"decline","谢绝");
                if (!received) {
                    if (quote.length()>0) { operation(o,"acceptQuote","接受报价");operation(o,"rejectQuote","退回报价"); }
                    operation(o,"cancel","撤回委托");
                }
            }
            case "accepted","revision","delivered" -> {
                if (change.length()>0) {
                    if (!code.equals(change.optString("by"))) {operation(o,"acceptChange","确认变更");operation(o,"rejectChange","拒绝变更");}
                } else {
                    if (!received && pending.length()>0 && view.optBoolean("allowCost")) {
                        operation(o,"costApprove","确认制作预算");operation(o,"costReject","退回制作报价");
                    } else if (status.equals("delivered") && !received) {
                        operation(o,"approve","通过验收");operation(o,"revise","要求修改");
                    } else if (received && !status.equals("delivered")) operation(o,"deliver","提交交付");
                    operation(o,"propose","变更费用或交期");
                    if (received && view.optBoolean("allowCost") && pending.length()==0 && !o.optString("projectId").isEmpty())
                        operation(o,"cost","提交制作报价");
                    if (!received && pending.length()==0 && view.length()>0)
                        operation(o,"costPermission",view.optBoolean("allowCost")?"暂停制作报价":"允许制作报价");
                }
            }
            case "approved" -> { if (!received) operation(o,"pay","登记付款"); }
            case "paid" -> { if (received) operation(o,"receipt","确认收款"); }
        }
        if (received) operation(o,"bind","关联本地项目");
        else if (!Arrays.asList("declined","cancelled","settled").contains(status) && !o.optString("projectId").isEmpty()) {
            operation(o,"share","更新共享项目");
            if (view.length()>0) operation(o,"unshare","停止共享");
        }
        if (!rows(o,"events").isEmpty()) heading(panel,"协作记录");
        for (JSONObject e:rows(o,"events")) hint(panel,join(e.optString("at"),e.optString("by"),label(e.optString("action")),e.optString("note")));
    }
    private void link(LinearLayout box,JSONObject item) {
        hint(box,join(item.optString("name"),item.optString("note"),item.optString("at")));
        TextView url=host.text(item.optString("url"),14,host.accent,false);url.setTextIsSelectable(true);add(box,url);
    }
    private String label(String action) {
        return switch(action) {
            case "accept" -> "已接单"; case "decline" -> "已谢绝"; case "cancel" -> "已撤回"; case "quote" -> "重新报价";
            case "deliver" -> "提交交付"; case "approve" -> "通过验收"; case "revise" -> "要求修改"; case "pay" -> "登记付款";
            case "receipt" -> "确认收款"; case "order","create" -> "发出委托"; case "propose" -> "提出变更";
            case "acceptChange" -> "确认变更"; case "rejectChange" -> "拒绝变更"; case "share" -> "更新共享";
            case "unshare" -> "停止共享"; case "acceptQuote" -> "接受报价";case "rejectQuote","withdrawQuote" -> "退回报价";
            case "costPermission" -> "调整制作权限";case "costSubmit" -> "提交制作报价";case "costApprove" -> "确认制作预算";
            case "costReject" -> "退回制作报价";default -> "协作更新";
        };
    }
    private void operation(JSONObject o,String action,String label) {
        button(panel,label,false,() -> {
            NativeLeadForm f=form(label);
            f.hint(join(o.optString("title"),o.optString("fromName")+" → "+o.optString("toName"),money(o.optLong("amountCents"))));
            Map<String,Object> body=map("id",o.optString("id"),"version",o.optLong("version"),"action",action);
            JSONObject view=object(o,"projectView");
            switch (action) {
                case "bind" -> {project(f,o.optString("projectId"));f.hint("仅改变本工作室的关联。请选择项目，或清空关联。");}
                case "costPermission" -> body.put("allowCost",!view.optBoolean("allowCost"));
                case "costApprove" -> {
                    long total=object(o,"pendingCost").optLong("totalCents");
                    f.hint("核对后批准制作报价 "+money(total)); body.put("totalCents",total);
                }
                case "quote","pay" -> {
                    f.field("amountCents","quote".equals(action)?"整单报价（元）":"实际付款（元）","amount",
                            yuan(o.optLong("amountCents")-o.optLong("paidCents")),14,true);
                    if (action.equals("pay")) f.field("ref","银行付款凭证号","text","",140,true);
                }
                case "propose" -> {f.field("deltaCents","调整差额（元，减少填负数）","text","0",16,true);dates(f,o);}
                case "deliver" -> f.field("url","交付链接（HTTPS）","text","",1500,true);
                case "share" -> {
                    f.field("name","对外名称","text",view.optString("name",o.optString("title")),100,true);
                    f.field("brief","项目简介","long",view.optString("brief"),800,false);
                    f.hint("只共享以上内容，替换原共享范围。排期、客户和账务信息不共享，已有链接请在云盘另行撤销。");
                }
                case "cost" -> {
                    f.choice("mode","费用范围","included",options(new String[]{"included","extra"},new String[]{"原委托内含","原委托外追加"}),null);
                    f.field("name","制作项目","text","",90,true);f.field("vendor","供应商","text","",80,false);
                    f.field("totalCents","报价合计（元）","amount","",14,true);
                }
                case "receipt" -> f.hint("核对实际银行到账后确认，确认后协作单结清。");
                case "acceptQuote" -> f.hint("同意新总额 "+money(object(o,"quote").optLong("amountCents"))+" 后开始合作。");
                case "acceptChange" -> f.hint("新总额 "+money(o.optLong("amountCents")+object(o,"change").optLong("deltaCents"))+"，同意后立即生效。");
                case "approve" -> f.hint("验收通过后形成应付款，请核对文件与授权范围。");
            }
            if (Arrays.asList("quote","deliver","propose","revise","costReject","cost").contains(action))
                f.field("note","说明","long","",action.equals("cost")?480:600,!action.equals("deliver")&&!action.equals("cost"));
            String op=action.equals("bind")||action.equals("cost")?action:"action";
            send(f,op,() -> {
                body.put("requestId",f.requestId());
                if (action.equals("bind")) return map("id",o.optString("id"),"projectId",f.values.get("projectId"));
                if (action.equals("share")) body.put("projectView",map("name",f.values.get("name"),"brief",f.values.get("brief"),
                        "timeline",JSONObject.NULL,"files",new JSONArray(),"allowCost",view.optBoolean("allowCost")));
                else if (action.equals("cost")) {
                    long amount=cents(f.values.get("totalCents"));
                    body.put("projectId",o.optString("projectId"));body.put("mode",f.values.get("mode"));
                    body.put("totalCents",amount);body.put("confirmed",true);body.put("note",f.values.get("note"));
                    body.put("rows",Arrays.asList(map("name",f.values.get("name"),"vendor",f.values.get("vendor"),"amountCents",amount)));
                } else for (Map.Entry<String,String> field:f.values.entrySet())
                    body.put(field.getKey(),field.getKey().endsWith("Cents")?cents(field.getValue()):field.getValue());
                return body;
            });
        });
    }

    private static String joinArray(JSONArray array) {
        List<String> text = new ArrayList<>();
        for (int i=0;array!=null && i<array.length();i++) text.add(array.optString(i));
        return String.join(" ",text);
    }
    private static List<String> codes(String value) {
        return value.isEmpty()?new ArrayList<>():Arrays.asList(value.split("[\\s,，]+"));
    }
    private void createAgreement() {
        NativeLeadForm f=form("发起项目合伙");
        project(f,"");
        f.field("title","共享项目名称","text","",120,true);
        f.field("invitees","按邀请顺序填写柏应号，用空格分隔","long","",160,true);
        f.field("poolBps","开放份额（%）","amount","",6,true);
        f.field("budgetCents","共担预算（元）","amount","",14,true);
        f.field("revenueCents","预期净回款（元）","amount","",14,true);
        f.field("stages","预算分项，每行填写名称和比例（%）","long","前期 20\n制作 50\n后期 30",1600,true);
        f.check("riskAccepted","已核对伙伴、顺序和份额。项目收益不保证，按份额共担支出和亏损。",true,false);
        send(f,"partnerships",() -> {
            List<Object> stages=stages(f.values.get("stages"));
            return map("action","create","projectId",f.values.get("projectId"),"title",f.values.get("title"),
                    "invitees",codes(f.values.get("invitees")),"stages",stages,"riskAccepted",true,
                    "poolBps",cents(f.values.get("poolBps")),"budgetCents",cents(f.values.get("budgetCents")),
                    "revenueCents",cents(f.values.get("revenueCents")),"requestId",f.requestId());
        });
    }
    private List<Object> stages(String input) {
        List<Object> list=new ArrayList<>();
        long sum=0;
        for (String line:input.split("\n")) {
            int space=line.trim().lastIndexOf(' ');
            if (space<=0) throw new IllegalArgumentException("每行按「前期 20」填写，比例合计应为 100%。");
            long weight=cents(line.trim().substring(space+1));
            sum+=weight;
            list.add(map("name",line.trim().substring(0,space),"bps",weight));
        }
        if (sum!=10000) throw new IllegalArgumentException("预算分项比例合计应为 100%。");
        return list;
    }
    private void partnership(JSONObject p) {
        boolean owner=code.equals(p.optString("owner")),active="active".equals(p.optString("status"));
        LinearLayout hero=card(panel);heading(hero,p.optString("title"));
        hint(hero,join(status(p),"发起方 "+p.optString("owner")));
        amount(hero,"共担预算",p.optLong("budgetCents"));
        amount(hero,"已登记支出",p.optLong("expenseCents"));
        amount(hero,"预期净回款",p.optLong("revenueCents"));
        for (JSONObject stage:rows(p,"stages")) hint(hero,join(stage.optString("name"),percent(stage.optInt("bps"))));
        for (JSONObject share:rows(p,"shares"))
            hint(hero,join(share.optString("code"),percent(share.optInt("bps")),"承担上限 "+money(share.optLong("budgetCents")),
                    "待付 "+money(share.optLong("dueCents"))));
        if ("inviting".equals(p.optString("status"))) {
            hint(hero,"剩余可认领 "+percent(p.optInt("remainingBps")));
            if (owner) { action(panel,p,"skip","跳过当前伙伴");action(panel,p,"cancel","取消邀请"); }
            else if (code.equals(p.optString("current")) && caps.optBoolean("receive",true)) {
                action(panel,p,"claim","认领份额");action(panel,p,"decline","放弃本次认领");
            }
        }
        if (owner && active) action(panel,p,"expense","登记共担费用");
        for (JSONObject expense:rows(p,"expenses")) {
            LinearLayout tile=card(panel);
            amount(tile,expense.optString("title"),expense.optLong("amountCents"));
            hint(tile,join(expense.optString("ref"),"已含税额 "+money(expense.optLong("taxCents"))));
            if (!expense.optString("financeId").isEmpty()) {hint(tile,"请在资金与收益核对凭证与实际支付。");continue;}
            Map<String,Object> fields=map("expenseId",expense.optString("id"));
            if (active&&owner) action(tile,p,"invoice","更新票据状态",fields);
            for (JSONObject part:rows(expense,"parts")) {
                String payer=part.optString("code");
                hint(tile,join(payer,status(part),money(part.optLong("amountCents"))));
                if (!active) continue;
                if ("due".equals(part.optString("state")) && payer.equals(code) && !owner)
                    action(tile,p,"pay","登记已付款",fields);
                if (owner && ("paid".equals(part.optString("state")) || payer.equals(code) && "due".equals(part.optString("state"))))
                    action(tile,p,"verify","核实到账 "+payer,map("expenseId",expense.optString("id"),"code",payer));
            }
        }
        if (active && owner) action(panel,p,"settle","核对并清分");
        if ("settled".equals(p.optString("status"))) amount(panel,"我方清分利润",object(p,"my").optLong("profitCents"));
    }
    private void book(JSONObject b) {
        JSONObject bank=object(b,"bank"),mine=object(b,"my");
        boolean owner=code.equals(b.optString("owner")),active="active".equals(b.optString("status")),joint="partnership".equals(b.optString("kind"));
        LinearLayout hero=card(panel);heading(hero,b.optString("title"));
        hint(hero,join(joint?"合伙":"委托",status(b)));
        amount(hero,"我方待付",mine.optLong("dueCents"));amount(hero,"我方待收",mine.optLong("receiveCents"));
        amount(hero,"待核对",mine.optLong("pendingCents"));
        if (bank.length()>0) hint(hero,join(bank.optString("name"),bank.optString("bank"),bank.optString("account")));
        if (owner&&active) action(panel,b,"settings",joint?"管理收款公户与授权":"管理报销额度");
        if (!owner&&joint) action(panel,b,"bind","关联本地项目");
        if (active && (joint || !owner && b.optLong("limitCents")>0)) action(panel,b,"submit","申请报销",map("kind","claim"));
        if (active && joint && bank.length()>0 && (owner || codes(joinArray(b.optJSONArray("delegates"))).contains(code)))
            action(panel,b,"submit","发起付款申请",map("kind","call"));
        List<JSONObject> transfers=rows(b,"transfers");
        for (JSONObject bal:rows(b,"balances")) {
            String other=bal.optString("code");
            long payable=bal.optLong(owner?"receiveCents":"dueCents");
            if (other.equals(b.optString("owner")) || payable<=0 || !owner && bank.length()==0) continue;
            boolean pending=false;
            for (JSONObject t:transfers) if ("pending".equals(t.optString("state"))
                    && (other.equals(t.optString("from"))||other.equals(t.optString("to")))) pending=true;
            if (pending) continue;
            String receiver=owner?other:b.optString("owner");
            action(panel,b,"pay","登记汇款给 "+receiver,map("code",receiver,"amountCents",payable));
        }
        for (JSONObject t:transfers) {
            LinearLayout tile=card(panel);
            amount(tile,join(t.optString("from")+" → "+t.optString("to"),status(t)),t.optLong("amountCents"));
            hint(tile,join(t.optString("ref"),t.optString("createdAt")));
            if ("pending".equals(t.optString("state")) && code.equals(t.optString("to"))) {
                action(tile,b,"verify","核实到账",map("transferId",t.optString("id"),"accept",true));
                action(tile,b,"verify","退回记录",map("transferId",t.optString("id"),"accept",false));
            }
        }
        for (JSONObject line:rows(b,"lines")) {
            LinearLayout tile=card(panel);
            amount(tile,join(line.optString("title"),status(line)),line.optLong("amountCents"));
            hint(tile,join(line.optString("supplier"),line.optString("ref"),line.optString("reason"),line.optString("evidence"),line.optString("note")));
            if (!owner || !active && joint) continue;
            String id=line.optString("id");
            if ("pending".equals(line.optString("state")) && !code.equals(line.optString("by"))) {
                for (String[] decision:new String[][]{{"approve","同意"},{"return","退回修改"},{"reject","拒绝"}})
                    action(tile,b,"review",decision[1],map("lineId",id,"decision",decision[0]));
            } else if ("approved".equals(line.optString("state"))) {
                action(tile,b,"invoice","更新票据状态",map("lineId",id));
                if ("call".equals(line.optString("kind")) && !line.optBoolean("paid")) action(tile,b,"vendorPaid","登记支付供应商",map("lineId",id));
                if (line.optBoolean("paid") && "prepay".equals(line.optString("stage")) && !line.optBoolean("recognized"))
                    action(tile,b,"recognize","确认预付成本",map("lineId",id));
            }
        }
    }
    private void action(LinearLayout tile,JSONObject record,String key,String name) { action(tile,record,key,name,map()); }
    private void action(LinearLayout tile,JSONObject record,String key,String name,Map<String,Object> extras) {
        button(tile,name,false,() -> {
            NativeLeadForm f=form(name);
            boolean finance=route.name.equals("finance"), joint="partnership".equals(record.optString("kind"));
            f.hint(join(record.optString("title"),"柏应号 "+code));
            if (tile!=panel) {
                for(int i=0;i<tile.getChildCount();i++) if (tile.getChildAt(i) instanceof TextView t && !(t instanceof Button))
                    f.hint(t.getText().toString());
            }
            switch (key) {
                case "claim" -> {
                    f.field("bps","认领比例（%）","amount",yuan(record.optLong("remainingBps")),6,true);
                    f.check("riskAccepted","项目收益不保证，按份额承担支出和亏损。",true,false);
                }
                case "expense","submit" -> {
                    f.field("title","费用名称","text","",100,true);
                    f.field("amountCents","金额（元）","amount","",14,true);
                    f.field("ref","业务编号","text","",80,finance);
                    if (finance) {
                        f.field("supplier","供应商","text","",100,true);
                        f.field("reason","用途","long","",500,true);
                        f.field("evidence","材料说明","long","",1000,true);
                        if ("call".equals(extras.get("kind"))) f.choice("stage","付款阶段","full",
                                options(new String[]{"prepay","progress","full"},new String[]{"预付","进度款","全款"}),null);
                    }
                }
                case "settle" -> {
                    f.field("actualRevenueCents","实际净回款（元）","amount","",14,true);
                    f.hint("完成清分后不能再登记合伙支出。");
                }
                case "bind" -> project(f,record.optString("projectId"));
                case "settings" -> {
                    if (joint) {
                        JSONObject bank=object(record,"bank");
                        f.field("name","户名","text",bank.optString("name"),120,true);
                        f.field("bank","开户银行","text",bank.optString("bank"),120,true);
                        f.field("account","对公账号","number",bank.optString("account"),32,true);
                        f.field("delegates","允许申请付款的伙伴柏应号（空格分隔）","text",joinArray(record.optJSONArray("delegates")),160,false);
                    } else {
                        f.field("limitCents","报销额度（元，填 0 停用）","amount",yuan(record.optLong("limitCents")),14,true);
                        f.field("categories","允许报销范围","long",record.optString("categories"),300,false);
                    }
                }
                case "pay","verify","vendorPaid" -> {
                    if (finance && !key.equals("verify")) {
                        if (key.equals("pay")) f.field("amountCents","实际汇款金额（元）","amount",yuan((Long)extras.get("amountCents")),14,true);
                        f.field("ref","银行回单号","text","",80,true);
                    }
                    f.hint("仅登记实际收付情况，请核对银行流水。本操作不会发起转账。");
                }
                case "review" -> f.field("note","审批说明","long","",300,!"approve".equals(extras.get("decision")));
                case "recognize" -> f.field("evidence","结算依据","long","",1000,true);
            }
            if (key.equals("expense") || key.equals("invoice") || key.equals("submit")) {
                f.choice("invoice","发票状态","pending",options(new String[]{"pending","received","none"},new String[]{"待补","已取得","无票"}),null);
                if (finance) f.field("invoiceTitle","发票抬头（已取得时必填）","text","",120,false);
                f.field("taxCents","已含税额（元）","amount","0",14,true);
            }
            send(f,route.name,() -> {
                Map<String,Object> packet=map("id",record.optString("id"),"version",record.optLong("version"),"requestId",f.requestId(),"action",key);
                packet.putAll(extras);
                if (key.equals("settings") && joint) {
                    packet.put("bank",map("name",f.values.get("name"),"bank",f.values.get("bank"),"account",f.values.get("account")));
                    packet.put("delegates",codes(f.values.get("delegates")));
                } else for (Map.Entry<String,String> field:f.values.entrySet()) {
                    String k=field.getKey(),v=field.getValue();
                    packet.put(k,k.endsWith("Cents")||k.equals("bps")?cents(v):k.equals("riskAccepted")?Boolean.valueOf(v):v);
                }
                return packet;
            });
        });
    }
}
