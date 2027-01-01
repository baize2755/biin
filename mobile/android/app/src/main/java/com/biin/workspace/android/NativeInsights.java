package com.biin.workspace.android;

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
import android.widget.ScrollView;
import android.widget.HorizontalScrollView;
import android.widget.ImageView;
import android.text.Editable;
import android.text.TextWatcher;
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
    private LinearLayout panel, transcript, composer, contextRow;
    private ScrollView feed, help;
    private Button guideButton, clearButton, settingsButton;
    private CheckBox scopeToggle;
    private TextView heading;
    private boolean configuring, restoring;
    private String pending = "", lastPositioned = "";
    private int generation;
    private EditText draft;
    private Button send;
    private TextView info;
    private boolean visible, busy, unscoped;

    private static final class Turn {
        final String id, query;
        final JSONObject fact;
        final OverviewPrivacy privacy;
        final long opened = android.os.SystemClock.elapsedRealtime();
        String notes = "", warning = "";
        boolean reveal, plain, explain;
        String used = "";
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
            expiry.postDelayed(() -> { pruneHistory(); if(visible&&!configuring&&!restoring)showHistory(); }, Math.max(100L,remaining));
        }
    }

    private Button quiet(Button b) {
        b.setBackground(host.buttonBackground(android.graphics.Color.TRANSPARENT));
        b.setMinimumWidth(0);
        b.setMinWidth(host.dp(44));
        b.setMinHeight(host.dp(44));
        b.setPaddingRelative(host.dp(6),0,host.dp(6),0);
        b.setTextSize(14);
        return b;
    }

    private void setComposerState() {
        if (!visible) return;
        boolean ready=busy||(!restoring&&!draft.getText().toString().trim().isEmpty());
        send.setEnabled(ready);
        send.setAlpha(ready?1f:.48f);
        send.setText(busy?"停止":"发送");
        settingsButton.setEnabled(!busy&&!restoring);
        guideButton.setEnabled(!busy&&!restoring);
        clearButton.setEnabled(!busy&&!restoring);
        scopeToggle.setEnabled(!busy&&!restoring);
        contextRow.setVisibility(history.isEmpty()&&project.isEmpty()?View.GONE:View.VISIBLE);
        clearButton.setVisibility(history.isEmpty()?View.GONE:View.VISIBLE);
    }

    private void guide(boolean show) {
        if (busy || restoring || configuring) return;
        if (show) {
            draft.clearFocus();
            var keyboard = host.getSystemService(android.view.inputmethod.InputMethodManager.class);
            if (keyboard != null) keyboard.hideSoftInputFromWindow(draft.getWindowToken(),0);
        }
        guideButton.setText(show ? "返回问答" : "指引");
        heading.setText(show ? "本页指引" : "经营问答");
        settingsButton.setVisibility(show ? View.GONE : View.VISIBLE);
        help.setVisibility(show ? View.VISIBLE : View.GONE);
        feed.setVisibility(show ? View.GONE : View.VISIBLE);
        composer.setVisibility(show ? View.GONE : View.VISIBLE);
    }

    void mount(LinearLayout parent, String topic, String projectId, boolean allowLinks,
               String name, ScrollView tips, Button done) {
        pruneHistory();
        for (Turn t : history) { t.reveal = false; t.privacy.refresh(); }
        this.allowLinks = allowLinks;
        generation++;
        configuring = false;
        unscoped = false;
        lastPositioned = pending = "";
        visible = true; page = topic; project = projectId; busy = false;
        panel = parent;
        panel.setBackground(TodayHeader.dawn(host));
        LinearLayout top = line();
        top.setPaddingRelative(host.dp(18),host.dp(8),host.dp(8),host.dp(8));
        ImageView star = new ImageView(host);
        star.setImageResource(R.drawable.ic_star);
        top.addView(star, new LinearLayout.LayoutParams(host.dp(24),host.dp(24)));
        LinearLayout labels=host.column();
        labels.setPaddingRelative(host.dp(8),0,0,0);
        heading = host.text("经营问答", 19, host.text, true);
        TextView subtitle=host.text(name,12,host.muted,false);
        subtitle.setSingleLine(true);subtitle.setEllipsize(android.text.TextUtils.TruncateAt.END);
        add(labels,heading,0);add(labels,subtitle,1);
        grow(top,labels);
        guideButton=quiet(button("指引",()->guide(help.getVisibility()!=View.VISIBLE)));
        settingsButton=quiet(button("设置",this::settings));
        top.addView(guideButton);top.addView(settingsButton);top.addView(quiet(done));
        add(panel,top,0);

        transcript = host.column();
        transcript.setPaddingRelative(host.dp(18),host.dp(10),host.dp(18),host.dp(14));
        feed=new ScrollView(host);feed.setTag("insight-feed");
        feed.setFocusableInTouchMode(true);
        feed.addView(transcript,new ScrollView.LayoutParams(-1,-2));
        panel.addView(feed,new LinearLayout.LayoutParams(-1,0,1));
        help=tips;help.setVisibility(View.GONE);
        panel.addView(help,new LinearLayout.LayoutParams(-1,0,1));

        composer=host.column();composer.setTag("insight-composer");
        composer.setPaddingRelative(host.dp(14),host.dp(4),host.dp(14),host.dp(14));
        info = host.text("", 13, host.muted, false);
        info.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        info.setMaxLines(3);
        add(composer,info,0);
        info.setVisibility(View.GONE);
        info.addTextChangedListener(new TextWatcher(){
            public void beforeTextChanged(CharSequence s,int start,int count,int after){}
            public void onTextChanged(CharSequence s,int start,int before,int count){}
            public void afterTextChanged(Editable s){info.setVisibility(s.length()==0?View.GONE:View.VISIBLE);}
        });
        contextRow=line();
        scopeToggle=check(project.isEmpty()?"沿用上次提问范围":"关联当前项目", true);
        scopeToggle.setTextSize(13);scopeToggle.setTextColor(host.muted);
        scopeToggle.setOnCheckedChangeListener((v,on) -> { unscoped = !on;showHistory(); });
        grow(contextRow,scopeToggle);
        clearButton=quiet(button("清空",this::clear));
        contextRow.addView(clearButton);
        add(composer,contextRow,0);

        LinearLayout entry = line();entry.setBackground(host.glass());
        entry.setGravity(Gravity.BOTTOM);
        entry.setPaddingRelative(host.dp(12),host.dp(5),host.dp(6),host.dp(5));
        draft = new EditText(host);
        draft.setTag("insight-query");
        draft.setTextColor(host.text);draft.setBackground(null);
        draft.setHintTextColor(host.muted);
        draft.setHint("问问工作台");
        draft.setMinHeight(host.dp(46));draft.setTextSize(16);
        draft.setSingleLine(false);draft.setMaxLines(4);
        draft.setPaddingRelative(host.dp(4),host.dp(9),host.dp(4),host.dp(9));
        draft.setGravity(Gravity.START|Gravity.CENTER_VERTICAL);
        draft.setFilters(new InputFilter[]{new InputFilter.LengthFilter(600)});
        draft.setSaveEnabled(false);
        draft.setImeOptions(EditorInfo.IME_ACTION_SEND | EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING | EditorInfo.IME_FLAG_NO_EXTRACT_UI);
        draft.setOnEditorActionListener((v,id,e) -> {
            if (id != EditorInfo.IME_ACTION_SEND) return false;
            if (!busy) ask(draft.getText().toString(),false,"");
            return true;
        });
        grow(entry,draft);
        send=button("发送",()->{
            if (busy) stop(); else ask(draft.getText().toString(),false,"");
        });
        send.setMinHeight(host.dp(46));
        send.setBackground(host.actionBackground(24));send.setTextColor(host.onAction);
        entry.addView(send,new LinearLayout.LayoutParams(host.dp(66),-2));
        add(composer,entry,3);
        add(panel,composer,0);
        draft.addTextChangedListener(new TextWatcher(){
            public void beforeTextChanged(CharSequence s,int start,int count,int after){}
            public void onTextChanged(CharSequence s,int start,int before,int count){}
            public void afterTextChanged(Editable s){setComposerState();}
        });
        feed.requestFocus();
        restoring=!history.isEmpty();
        setComposerState();
        if (restoring) {
            Map<String,Object> data = body("resume");
            ArrayList<String> ids = new ArrayList<>();
            for (Turn t : history) ids.add(t.id);
            data.put("ids",ids);
            call(data,r->{restoring=false;if (!r.optBoolean("valid"))history.clear();showHistory();});
        } else showHistory();
    }

    private void call(Map<String,Object> payload, Consumer<JSONObject> ready) {
        int ticket=generation;
        String id=current;
        api.send("insight",payload,result->{
            if (!visible || ticket!=generation || !current.equals(id)) return;
            JSONObject value = result == null ? null : result.optJSONObject("insight");
            if (value == null || !result.optBoolean("ok")) {
                if (result!=null && (result.optInt("status")==403 || result.optInt("status")==401 || result.optInt("status")==409)) {
                    history.clear();transcript.removeAllViews();
                }
                if(restoring)history.clear();
                if(busy)markInterrupted("未收到完整分析。");
                restoring=false;
                reset();
                returnToChat();
                info.setText(result==null?"连接中断，请重新核对。":result.optString("error","请刷新工作台。"));
                return;
            }
            ready.accept(value);
        });
    }

    private void ask(String text, boolean analyze, String selected) {
        String question = text.trim();
        if (!visible || busy || restoring || configuring || question.isEmpty()) return;
        current = UUID.randomUUID().toString();
        String id = current;
        busy = true;
        pending = question;
        if (question.equals(draft.getText().toString().trim())) draft.setText("");
        info.setText("正在核对工作台…");
        showHistory();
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
                if(draft.getText().length()==0)draft.setText(pending);
                reset();showHistory();info.setText(result==null?"请刷新工作台后重试。":result.optString("error","经营问答暂不可用。"));
                return;
            }
            Turn t = new Turn(id,question,r,new OverviewPrivacy(host,result.optString("accountKey")));
            history.add(t);
            if(history.size()>10)history.remove(0);
            pruneHistory();
            pending="";
            t.notes = r.optString("analysis","");
            t.used = r.optString("used","");
            t.warning = r.optString("warning","");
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
            String delta=r.optString("chunk","");
            if(r.optInt("offset",-1)!=offset+delta.length() || offset!=turn.notes.length() || offset+delta.length()>16000){
                stop(); info.setText("分析片段不连续，请重新核对。"); return;
            }
            turn.notes+=delta;
            turn.warning=r.optString("warning","");
            turn.used=r.optString("used",turn.used);
            if (r.optBoolean("done")) reset();
            showHistory();
            if (busy) panel.postDelayed(() -> read(turn,r.optInt("offset",turn.notes.length())),100);
        });
    }

    private void reset() {
        current=pending="";busy=false;
        if (visible) { info.setText("");setComposerState(); }
    }

    private void markInterrupted(String message) {
        for(Turn turn:history)if (turn.id.equals(current)){
            turn.warning=message;
            turn.used="工作台已核对 · 分析未完成";
        }
    }

    private void stop() {
        if(current.isEmpty())return;
        Map<String,Object> stop=body("stop");stop.put("id",current);
        if(visible && draft.getText().length()==0&&!pending.isEmpty())draft.setText(pending);
        markInterrupted("已停止。");
        reset();api.send("insight",stop,r->{});
        if (visible) {info.setText("已停止。");showHistory();}
    }

    private void clear() {
        generation++;
        lastPositioned="";
        reset();history.clear();expiry.removeCallbacksAndMessages(null);
        draft.setText("");showHistory();
        api.send("insight",body("forget"),r->{});
    }

    private void suggestions(String[] values){
        if(values.length==0)return;
        HorizontalScrollView scroll=new HorizontalScrollView(host);
        scroll.setHorizontalScrollBarEnabled(false);
        LinearLayout row=line();
        scroll.addView(row);
        for(String s:values){
            Button chip=button(s,()->ask(s,false,""));
            chip.setBackground(host.buttonBackground(host.accentContainer));
            LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-2,-2);
            lp.setMarginEnd(host.dp(8));
            row.addView(chip,lp);
        }
        add(transcript,scroll,14);
    }

    private void welcome(){
        add(transcript,host.text("想先了解什么？",23,host.text,true),18);
        add(transcript,host.text("按你的权限核对已保存的记录，对话临时保留。",14,host.muted,false),6);
        String[] prompts=project.isEmpty()||unscoped?
            new String[]{"明天我有活吗？","本周有哪些线索要跟进？","上个月的税务情况怎么样？"}:
            new String[]{"这个项目整体情况怎么样？","这单还剩多少应收？","回款还差多少，需要开票吗？帮我评估一下"};
        for(String prompt:prompts){
            Button item=button(prompt,()->ask(prompt,false,""));
            item.setTextSize(16);
            item.setMinHeight(host.dp(58));
            item.setGravity(Gravity.START|Gravity.CENTER_VERTICAL);
            item.setPaddingRelative(host.dp(18),host.dp(10),host.dp(16),host.dp(10));
            item.setBackground(host.glass());
            add(transcript,item,12);
        }
    }

    private void bubble(String query){
        LinearLayout row=line();
        row.setGravity(Gravity.END);
        row.setPaddingRelative(host.dp(30),0,0,0);
        TextView text=host.text(query,16,host.text,false);
        text.setBackground(host.buttonBackground(host.accentContainer));
        text.setPaddingRelative(host.dp(16),host.dp(11),host.dp(16),host.dp(11));
        row.addView(text,new LinearLayout.LayoutParams(-2,-2));
        add(transcript,row,14);
    }

    private void position(String id, int index) {
        if (lastPositioned.equals(id)) return;
        lastPositioned=id;
        int ticket=generation;
        feed.post(()->{
            if(!visible||ticket!=generation||!id.equals(lastPositioned)||configuring)return;
            View first=transcript.getChildAt(index);
            if(first!=null)feed.scrollTo(0,Math.max(0,first.getTop()-host.dp(14)));
        });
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
            if(!r.optString("summary").trim().isEmpty())add(transcript,host.text(r.optString("summary"),16,host.text,false),10);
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
            add(transcript,host.text(r.optString("summary"),16,host.text,false),9);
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
        if (!visible||restoring||configuring)return;
        setComposerState();
        transcript.removeAllViews();
        if(history.isEmpty()&&pending.isEmpty()){
            welcome();feed.scrollTo(0,0);
            return;
        }
        int first=0;
        for (int i=0;i<history.size();i++) {
            Turn t=history.get(i);
            JSONObject r=t.fact;
            boolean latest=i==history.size()-1&&pending.isEmpty();
            if(latest)first=transcript.getChildCount();
            String topic=r.optString("topic");
            boolean privateAnswer=t.privacy.hidden() && (topic.equals("money")||topic.equals("tax")||topic.equals("pitch")||
                    r.has("shared")||!t.privacy.text(t.query).equals(t.query)||!t.privacy.text(t.notes).equals(t.notes)||
                    !t.privacy.text(r.toString()).equals(r.toString())||hasAmount(r.optJSONArray("cards")));
            if(privateAnswer && !t.reveal) {
                add(transcript,button("仅显示这条金额",()->{t.reveal=true;showHistory();}),6);
                continue;
            }
            bubble(t.query);
            add(transcript,host.text(r.optString("scope")+"  "+r.optString("period"),13,host.muted,false),3);
            if(!t.used.isEmpty())add(transcript,host.text(t.used,13,host.muted,false),2);
            facts(t);
            if(privateAnswer)add(transcript,button("隐藏这条金额",()->{t.reveal=false;showHistory();}),6);
            if(!r.optString("notice").isEmpty())add(transcript,host.text(r.optString("notice"),13,host.muted,false),5);
            if(!t.notes.isEmpty())add(transcript,host.text((t.warning.isEmpty()?"智能分析 · 供参考\n":"方舟片段 · 分析未完成\n")+t.notes,15,host.accent,false),10);
            if(!t.warning.isEmpty())add(transcript,host.text(t.warning,13,host.errorTone,false),6);
            if(r.has("shared")){
                add(transcript,quiet(button(t.explain?"收起分析依据":"查看分析依据",()->{t.explain=!t.explain;showHistory();})),2);
                if(t.explain)add(transcript,host.text(String.join("\n",strings(r.optJSONArray("shared"))),13,host.muted,false),4);
            }
            if(!latest||busy)continue;
            JSONArray choices=r.optJSONArray("choices");
            for(int k=0;choices!=null&&k<choices.length();k++){
                JSONObject c=choices.optJSONObject(k);
                if(c!=null)add(transcript,button(c.optString("label"),()->ask(c.optString("text"),false,c.optString("projectId"))),5);
            }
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
            suggestions(strings(r.optJSONArray("prompts")));
        }
        if(!pending.isEmpty()){
            int index=transcript.getChildCount();
            bubble("正在核对你的问题…");
            position("pending-"+current,index);
        }else if(!history.isEmpty())position(history.get(history.size()-1).id,first);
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

    private void returnToChat(){
        configuring=false;
        heading.setText("经营问答");
        composer.setVisibility(View.VISIBLE);
        guideButton.setVisibility(View.VISIBLE);settingsButton.setVisibility(View.VISIBLE);
        lastPositioned="";
        info.setText("");showHistory();
    }
    private void settings(){
        if(busy||restoring||configuring)return;
        configuring=true;
        draft.clearFocus();
        var ime=host.getSystemService(android.view.inputmethod.InputMethodManager.class);
        if(ime!=null)ime.hideSoftInputFromWindow(draft.getWindowToken(),0);
        heading.setText("问答设置");
        guideButton.setVisibility(View.GONE);settingsButton.setVisibility(View.GONE);
        composer.setVisibility(View.GONE);
        transcript.removeAllViews();feed.scrollTo(0,0);
        add(transcript,host.text("正在核对服务来源…",14,host.muted,false),10);
        call(body("settings"),s->{
            transcript.removeAllViews();
            add(transcript,button("返回对话",this::returnToChat),6);
            add(transcript,host.text("设置只影响经营问答，票据识别不受影响。",14,host.muted,false),8);
            if(!s.optBoolean("canManage")){
                add(transcript,host.text("请用主账号管理智能分析。当前账号按权限查数。",14,host.muted,false),8);return;
            }
            add(transcript,host.text(s.optString("source")+"\n"+s.optString("model")+" · "+s.optString("charge"),14,host.text,true),12);
            add(transcript,host.text("询问整体情况、评估、原因、建议或选择进一步分析时，将发送所选模块的必要汇总，可能消耗服务额度。原问题、单据和客户名留在工作台。",14,host.muted,false),10);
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
                call(config,answer->{history.clear();returnToChat();info.setText("问答设置已保存。");});
            }),10);
        });
    }

    void detach() {
        visible=false;generation++;
        if(busy)stop();else api.cancel();
        configuring=restoring=false;
        panel=transcript=composer=contextRow=null;send=guideButton=clearButton=settingsButton=null;
        scopeToggle=null;heading=info=null;draft=null;feed=help=null;
    }

    void dispose(){
        detach();expiry.removeCallbacksAndMessages(null);history.clear();
    }
}
