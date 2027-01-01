package com.biin.workspace.android;

import android.animation.ValueAnimator;
import android.graphics.drawable.GradientDrawable;
import android.text.InputFilter;
import android.view.Gravity;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;

/** A question is sent explicitly on the current authenticated dashboard. No disk transcript. */
final class NativeInsights {
    private final MainActivity host;
    private final NativeBridge api;
    private final Runnable close;
    private boolean allowLinks;
    private final List<Turn> history = new ArrayList<>();
    private final android.os.Handler expiry = new android.os.Handler(android.os.Looper.getMainLooper());
    private String page = "", project = "", current = "";
    private LinearLayout panel, transcript;
    private EditText draft;
    private Button send;
    private TextView info;
    private boolean visible, busy, unscoped;
    private ValueAnimator pulse;

    private static final class Turn {
        final String id, query;
        final JSONObject fact;
        final OverviewPrivacy privacy;
        final long opened = android.os.SystemClock.elapsedRealtime();
        String notes = "", warning = "";
        boolean reveal, plain;
        Turn(String id, String query, JSONObject fact, OverviewPrivacy privacy) {
            this.id = id; this.query = query; this.fact = fact; this.privacy = privacy;
        }
    }

    NativeInsights(MainActivity host, NativeBridge api, Runnable close) { this.host = host; this.api = api; this.close = close; }

    private static Map<String, Object> body(String action) {
        Map<String, Object> data = new HashMap<>();
        data.put("action", action);
        return data;
    }

    private void add(LinearLayout parent, View child, int space) {
        host.addBlock(parent, child, space, -2);
    }

    private Button button(String caption, Runnable action) {
        Button b = host.button(caption, false);
        b.setTextSize(14);
        b.setMinWidth(host.dp(52));
        b.setOnClickListener(v -> action.run());
        return b;
    }

    private LinearLayout line() {
        LinearLayout line = new LinearLayout(host);
        line.setGravity(Gravity.CENTER_VERTICAL);
        return line;
    }

    private void grow(LinearLayout parent, View v) {
        parent.addView(v, new LinearLayout.LayoutParams(0, -2, 1));
    }

    private void pruneHistory() {
        expiry.removeCallbacksAndMessages(null);
        long now = android.os.SystemClock.elapsedRealtime();
        history.removeIf(t -> now < t.opened || now - t.opened >= 595000L);
        if (!history.isEmpty()) {
            long remaining = history.get(0).opened + 595000L - now;
            expiry.postDelayed(() -> { pruneHistory(); if(visible)showHistory(); }, Math.max(100L,remaining));
        }
    }

    void mount(LinearLayout parent, String topic, String projectId, boolean allowLinks) {
        pruneHistory();
        for (Turn t : history) { t.reveal = false; t.privacy.refresh(); }
        this.allowLinks = allowLinks;
        unscoped = false;
        visible = true; page = topic; project = projectId; busy = false;
        panel = host.column();
        add(parent, panel, 16);
        LinearLayout top = line();
        View orb = new View(host);
        GradientDrawable sphere = new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                new int[]{0xffc7f4ff, 0xff609bf7, 0xff9365ee});
        sphere.setShape(GradientDrawable.OVAL);
        orb.setBackground(sphere);
        top.addView(orb, new LinearLayout.LayoutParams(host.dp(32),host.dp(32)));
        if (ValueAnimator.areAnimatorsEnabled()) {
            pulse = ValueAnimator.ofFloat(.9f, 1.02f);
            pulse.setDuration(2400);
            pulse.setRepeatCount(ValueAnimator.INFINITE);
            pulse.setRepeatMode(ValueAnimator.REVERSE);
            pulse.addUpdateListener(a -> {
                float value = (float) a.getAnimatedValue();
                orb.setScaleX(value);orb.setScaleY(value);orb.setRotation((value-1f)*240);
            });
            pulse.start();
        }
        TextView title = host.text("经营问答", 17, host.text, true);
        title.setPaddingRelative(host.dp(10),0,0,0);
        grow(top,title);
        top.addView(button("设置", this::settings));
        top.addView(button("清空", this::clear));
        add(panel,top,0);
        if (!project.isEmpty()) {
            CheckBox scope = check("关联当前项目", true);
            scope.setOnCheckedChangeListener((v,on) -> unscoped = !on);
            add(panel,scope,4);
        }
        LinearLayout entry = line();
        draft = new EditText(host);
        draft.setTextColor(host.text);
        draft.setHintTextColor(host.muted);
        draft.setHint(project.isEmpty() ? "明天我有活吗？" : "这单还有多少没收？");
        draft.setMinHeight(host.dp(48));draft.setTextSize(16);draft.setSingleLine(true);
        draft.setFilters(new InputFilter[]{new InputFilter.LengthFilter(600)});
        draft.setSaveEnabled(false);
        draft.setImeOptions(EditorInfo.IME_ACTION_SEND | EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        draft.setOnEditorActionListener((v,id,e) -> {
            if (id != EditorInfo.IME_ACTION_SEND) return false;
            if (!busy) ask(draft.getText().toString(),false,"");
            return true;
        });
        grow(entry,draft);
        send=button("发送",()->{
            if (busy) stop(); else ask(draft.getText().toString(),false,"");
        });
        send.setBackground(host.actionBackground(24));send.setTextColor(host.onAction);
        entry.addView(send);
        add(panel,entry,8);
        info = host.text("查数在工作台完成。分析范围可在设置中调整。", 13, host.muted, false);
        info.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        add(panel,info,7);
        transcript = host.column(); add(panel,transcript,4);
        if (!history.isEmpty()) {
            Map<String,Object> data = body("resume");
            ArrayList<String> ids = new ArrayList<>();
            for (Turn t : history) ids.add(t.id);
            data.put("ids",ids);
            call(data,r->{if (!r.optBoolean("valid"))history.clear();showHistory();});
        } else showHistory();
    }

    private void call(Map<String,Object> payload, Consumer<JSONObject> ready) {
        api.send("insight",payload,result->{
            if (!visible) return;
            JSONObject value = result == null ? null : result.optJSONObject("insight");
            if (value == null || !result.optBoolean("ok")) {
                if (result!=null && (result.optInt("status")==403 || result.optInt("status")==401 || result.optInt("status")==409)) {
                    history.clear();transcript.removeAllViews();
                }
                reset();
                info.setText(result==null?"连接中断，请重新核对。":result.optString("error","请刷新工作台。"));
                return;
            }
            ready.accept(value);
        });
    }

    private void ask(String text, boolean analyze, String selected) {
        String question = text.trim();
        if (!visible || busy || question.isEmpty()) return;
        current = UUID.randomUUID().toString();
        String id = current;
        busy = true;
        send.setText("停止");info.setText("正在核对工作台…");
        Map<String,Object> args = body("ask"), context = new HashMap<>();
        context.put("page",page);
        if (!selected.isEmpty()) context.put("projectId",selected);
        else if (!unscoped && !project.isEmpty()) context.put("projectId",project);
        args.put("context",context);args.put("text",question);args.put("id",id);
        if (analyze) args.put("analyze",true);
        if (!unscoped && !history.isEmpty()) args.put("previous",history.get(history.size()-1).id);
        api.send("insight", args, result -> {
            if (!visible || !id.equals(current)) return;
            JSONObject r = result==null?null:result.optJSONObject("insight");
            if (r==null || !result.optBoolean("ok")) {
                if (result!=null && (result.optInt("status")==403 || result.optInt("status")==401 || result.optInt("status")==409)) {
                    history.clear(); transcript.removeAllViews();
                }
                reset();info.setText(result==null?"请刷新工作台后重试。":result.optString("error","经营问答暂不可用。"));
                return;
            }
            Turn t = new Turn(id,question,r,new OverviewPrivacy(host,result.optString("accountKey")));
            history.add(t);
            if(history.size()>10)history.remove(0);
            pruneHistory();
            draft.setText("");
            t.notes = r.optString("analysis","");
            if (r.optBoolean("running")) {
                info.setText("已查到记录，正在整理建议…");
                showHistory();read(t,t.notes.length());
            } else {
                reset();showHistory();
            }
        });
    }

    private void read(Turn turn,int offset) {
        if (!visible || !current.equals(turn.id)) return;
        Map<String,Object> data = body("read");
        data.put("id",turn.id);data.put("offset",offset);
        call(data,r->{
            if(!turn.id.equals(current))return;
            turn.notes+=r.optString("chunk","");
            turn.warning=r.optString("warning","");
            if (r.optBoolean("done")) reset();
            showHistory();
            if (busy) panel.postDelayed(() -> read(turn,r.optInt("offset",turn.notes.length())),100);
        });
    }

    private void reset() {
        current="";busy=false;
        if (visible) { send.setText("发送");info.setText("仅核对当前权限内的记录，对话临时保留。"); }
    }

    private void stop() {
        if(current.isEmpty())return;
        Map<String,Object> stop=body("stop");stop.put("id",current);
        reset();api.send("insight",stop,r->{});
        if (visible) {info.setText("已停止。");showHistory();}
    }

    private void clear() {
        reset();history.clear();expiry.removeCallbacksAndMessages(null);
        draft.setText("");showHistory();
        api.send("insight",body("forget"),r->{});
    }

    private void suggestions(String[] values){
        for (String s : values) add(transcript,button(s,()->ask(s,false,"")),4);
    }

    private static String[] strings(JSONArray array) {
        if (array==null) return new String[0];
        String[] items=new String[array.length()];
        for(int i=0;i<items.length;i++)items[i]=array.optString(i);
        return items;
    }

    // Display only workspace-verified cards. No model output becomes a number
    // or a navigation action. Switching views never performs another request.
    private void facts(Turn t) {
        JSONObject r=t.fact;
        JSONArray cards=r.optJSONArray("cards");
        boolean has=cards!=null && cards.length()>0;
        if (has && !t.plain) {
            for (int index=0;index<cards.length();index++) {
                JSONObject cell=cards.optJSONObject(index);
                if (cell==null) continue;
                boolean main=index==0;
                int tone="attention".equals(cell.optString("tone"))?host.errorTone:host.accent;
                LinearLayout tile=host.column();
                int pad=host.dp(main?15:12);
                tile.setPaddingRelative(pad,pad,pad,pad);
                GradientDrawable background=new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                    new int[]{main?host.accentContainer:host.surface,host.surface});
                background.setCornerRadius(host.dp(16));
                tile.setBackground(background);
                add(tile,host.text(cell.optString("label"),13,tone,true),0);
                String figure=cell.optString("value");
                TextView number=host.text(figure,main&&figure.length()<14?25:19,main?tone:host.text,true);
                number.setFontFeatureSettings("tnum");
                add(tile,number,5);
                String detail=cell.optString("detail");
                if (!detail.isEmpty()) add(tile,host.text(detail,13,host.muted,false),4);
                add(transcript,tile,8);
            }
            String topic=r.optString("topic");
            if(!"pitch".equals(topic)&&!"money".equals(topic)) {
                String[] rows=strings(r.optJSONArray("lines"));
                for(int i=0;i<Math.min(3,rows.length);i++)add(transcript,host.text(rows[i],14,host.text,false),5);
            }
        } else {
            add(transcript,host.text(r.optString("summary"),17,host.text,true),6);
            for(String s:strings(r.optJSONArray("lines")))add(transcript,host.text(s,15,host.text,false),6);
        }
        if(has){
            Button flip=button(t.plain?"查看卡片":"查看原文",()->{ t.plain=!t.plain;showHistory(); });
            flip.setMinHeight(host.dp(44));
            flip.setTextSize(12);
            flip.setPaddingRelative(0,0,host.dp(6),0);
            flip.setGravity(Gravity.START|Gravity.CENTER_VERTICAL);
            flip.setBackground(host.buttonBackground(android.graphics.Color.TRANSPARENT));
            flip.setTextColor(host.accent);
            add(transcript,flip,2);
        }
    }

    private static boolean hasAmount(JSONArray cards) {
        for (int i=0;cards!=null && i<cards.length();i++) {
            JSONObject card=cards.optJSONObject(i);
            if (card!=null && "amount".equals(card.optString("kind")))return true;
        }
        return false;
    }

    private void showHistory() {
        if (!visible)return;
        transcript.removeAllViews();
        if(history.isEmpty()){
            suggestions(project.isEmpty()?new String[]{"明天我有活吗？","这周有哪些线索要跟进？"}:
                    new String[]{"这个项目进度怎么样？","这单还剩多少应收？"});
            return;
        }
        for (int i=history.size()-1;i>=0;i--) {
            Turn t=history.get(i);
            JSONObject r=t.fact;
            boolean latest=i==history.size()-1;
            String topic=r.optString("topic");
            boolean privateAnswer=t.privacy.hidden() && (topic.equals("money")||topic.equals("tax")||topic.equals("pitch")||
                    r.has("shared")||!t.privacy.text(t.query).equals(t.query)||!t.privacy.text(t.notes).equals(t.notes)||
                    !t.privacy.text(r.toString()).equals(r.toString())||hasAmount(r.optJSONArray("cards")));
            if(privateAnswer && !t.reveal) {
                add(transcript,button("仅显示这条金额",()->{t.reveal=true;showHistory();}),6);
                continue;
            }
            add(transcript,host.text(t.query,15,host.accent,true),14);
            add(transcript,host.text(r.optString("scope")+"  "+r.optString("period"),13,host.muted,false),3);
            facts(t);
            if(privateAnswer)add(transcript,button("隐藏这条金额",()->{t.reveal=false;showHistory();}),6);
            if(!r.optString("notice").isEmpty())add(transcript,host.text(r.optString("notice"),13,host.muted,false),5);
            if(!t.notes.isEmpty())add(transcript,host.text("智能分析 · 供参考\n"+t.notes,15,host.accent,false),10);
            if(!t.warning.isEmpty())add(transcript,host.text(t.warning,13,host.errorTone,false),6);
            if(!latest)continue;
            JSONArray choices=r.optJSONArray("choices");
            for(int k=0;choices!=null&&k<choices.length();k++){
                JSONObject c=choices.optJSONObject(k);
                if(c!=null)add(transcript,button(c.optString("label"),()->ask(c.optString("text"),false,c.optString("projectId"))),5);
            }
            StringBuilder source=new StringBuilder(r.optString("used"));
            for(String s:strings(r.optJSONArray("shared")))source.append("\n").append(s);
            add(transcript,host.text(source.toString(),13,host.muted,false),8);
            JSONArray links=r.optJSONArray("sources");
            for(int k=0;links!=null&&k<links.length();k++){
                JSONObject link=links.optJSONObject(k);
                if (link==null) continue;
                String route=switch(link.optString("page")){
                    case "network" -> "network-pitches";
                    case "crm" -> "leads";
                    case "calendar","projects","reports","tax","entries","contracts" -> link.optString("page");
                    default -> "";
                };
                String caption="来源 · "+link.optString("label");
                if(allowLinks&&!route.isEmpty())
                    add(transcript,button(caption,()->openSource(link,route)),4);
                else add(transcript,host.text(caption,13,host.muted,false),6);
            }
            if(!busy&&r.optBoolean("canAnalyze")&&!r.has("shared"))
                add(transcript,button("进一步分析",()->ask(t.query,true,"")),8);
            if(!busy)suggestions(strings(r.optJSONArray("prompts")));
        }
    }

    private void openSource(JSONObject link, String route) {
        if(!visible || !allowLinks || busy) return;
        String key=link.optString("id"), operation="";
        if ("network-pitches".equals(route) || "leads".equals(route) && !"opportunities".equals(key)) {
            NativeLeadDesk.Route target = NativeLeadDesk.Route.source(route, key, link.optBoolean("pitch"), link.optBoolean("timeline"));
            close.run();
            if (target == null || !host.openLeadSource(target)) host.shortcut(route);
            return;
        }
        if("calendar".equals(route) && !key.isEmpty()) operation="day";
        else if("tax".equals(route) && "evidence".equals(key)) {
            operation="proof";
            key=link.optString("month");
        }
        else if("projects".equals(route) && !key.isEmpty()) operation="sourceProject";
        else if("leads".equals(route) && "opportunities".equals(key)) operation="opportunities";
        else if(!link.optString("month").isEmpty()) {
            operation=switch(route) {
                case "entries" -> "sourceEntries";
                case "reports" -> "sourceReports";
                case "tax" -> "sourceTax";
                default -> "";
            };
        }
        boolean period="sourceEntries".equals(operation)||"sourceReports".equals(operation)||"sourceTax".equals(operation);
        if(operation.isEmpty() || (!period && key.isEmpty())) { close.run();host.shortcut(route);return; }
        Map<String,Object> args=new HashMap<>();
        if(period)args.put("month",link.optString("month"));
        args.put("operation",operation);args.put("id",key);
        busy=true;
        api.send("studioAction",args,reply->{
            if(!visible) return;
            reset();
            if(reply!=null && reply.optBoolean("ok")) { close.run();host.showProjectAction(); }
            else if(reply!=null && reply.optInt("status")==401){close.run();host.signInAgain();}
            else info.setText(reply==null?"请刷新工作台后重试。":reply.optString("error","请先完成当前表单。"));
        });
    }

    private CheckBox check(String caption,boolean on){
        CheckBox c=new CheckBox(host);c.setText(caption);c.setTextColor(host.text);c.setChecked(on);
        c.setMinHeight(host.dp(44));c.setSaveEnabled(false);
        return c;
    }

    private void settings(){
        if(busy)return;
        info.setText("正在核对服务来源…");
        call(body("settings"),s->{
            transcript.removeAllViews();
            add(transcript,button("返回对话",this::showHistory),6);
            info.setText("设置只影响经营问答，票据识别不受影响。");
            if(!s.optBoolean("canManage")){
                add(transcript,host.text("请用主账号管理智能分析。当前账号按权限查数。",14,host.muted,false),8);return;
            }
            add(transcript,host.text(s.optString("source")+"\n"+s.optString("model")+" · "+s.optString("charge"),14,host.text,true),12);
            add(transcript,host.text("询问原因、建议或选择进一步分析时，将发送所选模块的必要汇总，可能消耗服务额度。原问题、单据和客户名留在工作台。",14,host.muted,false),10);
            if(!s.optBoolean("ready"))add(transcript,host.text("请先在豆包连接中核对服务。",14,host.errorTone,false),8);
            CheckBox use=check("开启智能分析",s.optBoolean("enabled"));
            use.setEnabled(s.optBoolean("ready")||use.isChecked());add(transcript,use,8);
            CheckBox financial=check("允许分析金额和财税状态",s.optBoolean("financial"));add(transcript,financial,0);
            String[] keys={"calendar","projects","leads","money","tax","pitch"};
            String[] names={"排期","项目","线索","收支","税务","共担"};
            List<String> selected=java.util.Arrays.asList(strings(s.optJSONArray("modules")));
            CheckBox[] modules=new CheckBox[keys.length];
            for(int i=0;i<keys.length;i++){
                modules[i]=check(names[i],selected.contains(keys[i]));add(transcript,modules[i],0);
            }
            Runnable sync=()->{
                financial.setEnabled(use.isChecked());
                for(int i=0;i<keys.length;i++)modules[i].setEnabled(use.isChecked()&&(i<3||financial.isChecked()));
            };
            sync.run();
            use.setOnCheckedChangeListener((v,on)->sync.run());
            financial.setOnCheckedChangeListener((v,on)->{
                for(int i=3;i<keys.length;i++)modules[i].setChecked(on);
                sync.run();
            });
            add(transcript,button("保存问答设置",()->{
                Map<String,Object> config=body("configure");
                config.put("revision",s.optInt("revision"));config.put("origin",s.optString("origin"));
                config.put("enabled",use.isChecked());config.put("financial",financial.isChecked());
                ArrayList<String> scope=new ArrayList<>();
                for(int i=0;i<keys.length;i++)if(modules[i].isChecked())scope.add(keys[i]);
                config.put("modules",scope);
                call(config,answer->{history.clear();showHistory();info.setText("问答设置已保存。");});
            }),10);
        });
    }

    void detach() {
        visible=false;
        if(pulse!=null){pulse.cancel();pulse=null;}
        if(busy)stop();else api.cancel();
        panel=transcript=null;send=null;info=null;draft=null;
    }

    void dispose(){
        detach();expiry.removeCallbacksAndMessages(null);history.clear();
    }
}
