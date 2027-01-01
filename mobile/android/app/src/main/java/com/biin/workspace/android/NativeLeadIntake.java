package com.biin.workspace.android;

import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.provider.MediaStore;
import android.text.Editable;
import android.text.TextWatcher;
import android.util.Base64;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.FileInputStream;
import java.io.IOException;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static com.biin.workspace.android.NativeLeadDesk.*;
import static com.biin.workspace.android.NativeNetwork.map;

/** The editor owns this state. Files stay in memory until the user chooses
 * upload or recognition. Upload successes survive retries within the form. */
final class NativeLeadIntake {
    private final MainActivity host;
    private final NativeLeadForm form;
    private final NativeBridge api;
    private final JSONObject data;
    private final boolean create, follow;
    final LinearLayout panel;
    private final LinearLayout inbox, sources, selected, actions, suggestions;
    private final TextView status;
    private EditText chat;
    private final List<JSONObject> stored = new ArrayList<>();
    private final List<String> original;
    private final List<LeadMedia.Part> local = new ArrayList<>();
    private Uri camera;
    private AlertDialog prompt;
    private boolean busy, ready, ai, closed, picking;
    private int generation;
    private JSONObject review, match;

    NativeLeadIntake(NativeLeadForm form, NativeBridge api, String kind, JSONObject data, JSONObject record) {
        this.form=form; this.api=api; this.data=data; host=form.host;
        create=kind.equals("createLead"); follow=kind.equals("touch_lead");
        if (kind.equals("save_lead")) stored.addAll(rows(record,"materials"));
        original=ids();
        panel=host.column();
        panel.setBackground(host.glass());
        int pad=host.dp(14);
        panel.setPadding(pad,pad,pad,pad);
        inbox=host.column(); sources=host.column(); selected=host.column(); actions=host.column(); suggestions=host.column();
        panel.addView(inbox);
        panel.addView(host.text(follow?"整理本次沟通":"从客户材料开始",18,host.text,true));
        status=host.text("正在连接材料服务…",14,host.muted,false);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        for(View v:new View[]{sources,selected,status,actions,suggestions}) panel.addView(v);
    }

    private void add(LinearLayout box,View view) { host.addBlock(box,view,8,-2); }
    private void hint(LinearLayout box,String label) { if(!label.isEmpty()) add(box,host.text(label,14,host.muted,false)); }
    private Button button(String label,boolean primary,Runnable task) {
        Button result=host.button(label,primary);
        result.setOnClickListener(v->{if(!closed && form.open()) task.run();});
        return result;
    }
    private void half(LinearLayout line, String text, Runnable click) {
        Button b=button(text,false,click);
        b.setTextSize(14); b.setMinWidth(0); b.setMinimumWidth(0); b.setPadding(host.dp(6),0,host.dp(6),0);
        var layout=new LinearLayout.LayoutParams(0,-2,1);
        if(line.getChildCount()>0) layout.setMarginStart(host.dp(6));
        line.addView(b,layout);
    }
    private void message(String text) {
        status.setText(text);
        status.setVisibility(text.isEmpty()?View.GONE:View.VISIBLE);
        status.setPadding(0,host.dp(10),0,0);
    }
    private void confirm(String title,String text,String action,Runnable run) {
        if(busy || closed) return;
        prompt=new AlertDialog.Builder(host).setTitle(title).setMessage(text).setNegativeButton("取消",null)
            .setPositiveButton(action,(d,i)->{if(form.open()&&!closed&&!busy)run.run();}).create();
        prompt.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        prompt.show();
    }
    boolean working(){return busy||picking;}
    boolean maySave() {
        if(working()) {message("请等待材料处理完成。");return false;}
        if(!local.isEmpty()) {message("请先识别、仅上传或移出未上传的文件。"); reveal(status);return false;}
        return true;
    }
    void addAttachments(Map<String,Object> body) {
        if(ready && !ids().equals(original))body.put("materialIds",ids());
    }
    private List<String> ids(){
        ArrayList<String> result=new ArrayList<>();
        for(JSONObject file:stored)result.add(file.optString("id"));
        return result;
    }
    void close(){
        closed=true;
        generation++;
        if(busy)api.cancel();
        host.dismissLeadPicker(this);
        LeadCameraProvider.release(host,camera);
        if(prompt!=null)prompt.dismiss();
        review=null;
        local.clear();
    }

    void start(){
        if(closed||busy)return;
        busy=true;
        int ticket=++generation;
        api.send("leadIntake",map("action","status"),reply->{
            if(!live(ticket))return;
            busy=false;
            JSONObject intake=reply==null?null:object(reply,"intake");
            ready=intake!=null && reply.optBoolean("ok") && intake.optInt("intakeVersion")>=2;
            if(!ready){
                message("材料服务暂不可用，请核对工作台版本或权限。仍可手工填写。");
                actions.removeAllViews();
                add(actions,button("重新连接",false,this::start));
                return;
            }
            ai=intake.optBoolean("aiReady");
            message("截图、Word、PDF 或聊天文字 · 单份 8 MB");
            LinearLayout line=new LinearLayout(host);
            half(line,"截图",()->pick(true));
            half(line,"拍照",this::camera);
            half(line,"文件",()->pick(false));
            half(line,"粘贴",this::paste);
            add(sources,line);
            add(sources,button("输入聊天记录",false,()->{if(!working()){chat().requestFocus();reveal(chat);}}));
            refreshInbox(); redraw();
        });
    }
    private boolean live(int ticket){return !closed && generation==ticket && form.open();}
    void refreshInbox(){
        inbox.removeAllViews();
        LeadMedia.Selection packet=LeadMedia.pending();
        if(packet==null || !ready)return;
        hint(inbox,"本机分享 · "+packet.label());
        LinearLayout line=new LinearLayout(host);
        half(line,"导入本次材料",()->{
            if(working())return;
            if(LeadMedia.pending()!=packet){message("分享已失效，请重新分享。");refreshInbox();return;}
            if(append(packet)){LeadMedia.discard(packet);refreshInbox();}
        });
        half(line,"移除",()->confirm("移除本机分享？","不会删除来源应用中的内容。","移除",()->{
            LeadMedia.discard(packet);refreshInbox();
        }));
        add(inbox,line);
    }
    private EditText chat(){
        if(chat!=null)return chat;
        chat=new EditText(host); chat.setHint("聊天记录或客户需求"); chat.setTextColor(host.text);
        chat.setHintTextColor(host.muted); chat.setTextSize(16); chat.setMinLines(3); chat.setMaxLines(8);
        chat.setSingleLine(false); chat.setSaveEnabled(false); chat.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        chat.setImeOptions(android.view.inputmethod.EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        chat.addTextChangedListener(new TextWatcher(){
            @Override public void beforeTextChanged(CharSequence s,int a,int b,int c){}
            @Override public void onTextChanged(CharSequence s,int a,int b,int c){}
            @Override public void afterTextChanged(Editable value){
                invalidate();
                message(value.length()>LeadMedia.MAX_TEXT?"文字超过 16,000 字，请分次识别。":value.length()+" / 16,000 字");
                controls();
            }
        });
        add(sources,chat);
        return chat;
    }
    private String text(){return chat==null?"":chat.getText().toString();}
    private void pick(boolean photo) {
        if(working())return;
        if(local.size()+stored.size()>=8){message("一次最多 8 份材料。");return;}
        Intent intent;
        if(photo&&android.os.Build.VERSION.SDK_INT>=33 && local.size()+stored.size()<7){
            intent=new Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*")
                    .putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX,8-local.size()-stored.size());
        }else{
            intent=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(photo?"image/*":"*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true);
            if(!photo)intent.putExtra(Intent.EXTRA_MIME_TYPES,LeadMedia.MIMES);
        }
        picking=host.pickLead(this,intent);
        if(!picking)message("选取器无法打开，请改用文件或粘贴。");
    }
    private void camera(){
        if(working())return;
        if(local.size()+stored.size()>=8){message("一次最多 8 份材料。");return;}
        camera=LeadCameraProvider.prepare(host);
        Intent intent=new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT,camera)
            .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION|Intent.FLAG_GRANT_READ_URI_PERMISSION);
        intent.setClipData(ClipData.newRawUri("客户材料",camera));
        picking=host.pickLead(this,intent);
        if(!picking){LeadCameraProvider.release(host,camera);camera=null;message("无法打开相机，请从相册选择。");}
    }
    private void paste(){
        if(working())return;
        try {
            ClipboardManager manager=(ClipboardManager)host.getSystemService(Context.CLIPBOARD_SERVICE);
            ClipData clip=manager.getPrimaryClip(); // only after a user tap
            if(clip!=null){
                Intent selected=new Intent(Intent.ACTION_SEND);
                selected.setClipData(clip);
                read(selected,true,null);
                return;
            }
        }catch(RuntimeException ignored){}
        chat().requestFocus();
        message("请在文字框中长按粘贴，或选择截图。");
    }
    void picked(boolean ok,Intent intent){
        if(!picking)return;
        picking=false;
        Uri photo=camera;
        camera=null;
        if(!ok||closed){
            LeadCameraProvider.release(host,photo);
            return;
        }
        read(intent,false,photo);
    }
    private void read(Intent selection,boolean paste,Uri photo){
        int ticket=begin("正在读取所选内容…");
        host.runBackground(()->{
            try{
                LeadMedia.Selection packet;
                if(photo!=null){
                    packet=new LeadMedia.Selection();
                    byte[] bytes=LeadMedia.bounded(new FileInputStream(LeadCameraProvider.output(host)));
                    packet.add(new LeadMedia.Part("现场照片.jpg",bytes));
                }else packet=LeadMedia.read(host,selection,paste);
                host.runOnUiThread(()->{
                    if(!live(ticket))return;
                    finish("");
                    append(packet);
                });
            }catch(Exception e){
                host.runOnUiThread(()->{if(live(ticket))finish("未能读取。请核对格式和大小，或改用聊天文字。");});
            }finally{LeadCameraProvider.release(host,photo);}
        });
    }

    private boolean append(LeadMedia.Selection packet){
        try{
            LeadMedia.Selection next=new LeadMedia.Selection();
            next.append(text());next.append(packet.text);
            for(LeadMedia.Part item:local)next.add(item);
            for(LeadMedia.Part item:packet.parts)next.add(item);
            long total=next.total;
            for(JSONObject file:stored)total+=file.optLong("size");
            if(total>LeadMedia.MAX_TOTAL||stored.size()+next.parts.size()>8)throw new IOException("最多 8 个文件，合计 24 MB。");
            local.clear();local.addAll(next.parts);
            if(!packet.text.isEmpty())chat().setText(next.text);
            invalidate();
            message("仅在本机 · 选择下方方式后处理");
            redraw();
            return true;
        }catch(IOException invalid){ message(invalid.getMessage());return false; }
    }

    private void invalidate(){
        form.materialChange();
        review=null;
        drawSuggestions();
    }
    private void reveal(View view){
        view.post(()->view.requestRectangleOnScreen(new android.graphics.Rect(0,0,view.getWidth(),view.getHeight())));
    }
    private void redraw(){
        selected.removeAllViews();
        for(JSONObject file:stored)row(file.optString("name"),"内部云盘",()->{
            stored.remove(file); message("仅取消关联，保留云盘原件。");
        });
        for(LeadMedia.Part file:local)row(file.name,"待上传",()->local.remove(file));
        controls();
    }
    private void row(String name,String state,Runnable remove){
        LinearLayout line=new LinearLayout(host);
        line.setGravity(android.view.Gravity.CENTER_VERTICAL);
        line.addView(host.text(name+" · "+state,14,host.text,false),new LinearLayout.LayoutParams(0,-2,1));
        Button drop=button("移出",false,()->{if(!working()){remove.run();invalidate();redraw();}});
        drop.setContentDescription("移出"+name);
        line.addView(drop);
        add(selected,line);
    }
    private void controls(){
        actions.removeAllViews();
        if(!ready)return;
        if(busy){
            add(actions,button("停止处理",false,()->{
                generation++;api.cancel();finish("已停止。已上传的文件保留在内部云盘。");
            }));
            return;
        }
        if((local.isEmpty()&&stored.isEmpty()&&text().trim().isEmpty())||text().length()>LeadMedia.MAX_TEXT)return;
        add(actions,button(ai?"豆包识别":"提取可读文字",true,()->request(ai,false)));
        if(ai || !local.isEmpty()){
            LinearLayout line=new LinearLayout(host);
            if(ai)half(line,"仅在工作室提取",()->request(false,false));
            if(!local.isEmpty())half(line,"仅上传原件",()->request(false,true));
            add(actions,line);
        }
    }
    private int begin(String status){
        busy=true;
        message(status);
        if(chat!=null)chat.setEnabled(false);
        controls();
        return ++generation;
    }
    private void finish(String status){
        busy=false;
        if(chat!=null)chat.setEnabled(true);
        message(status);redraw();
    }
    private void request(boolean model,boolean uploadOnly){
        if(working() || !ready || (model&&!ai))return;
        Runnable run=()->{
            review=null;drawSuggestions();
            int ticket=begin("正在准备材料…");
            upload(ticket,model,uploadOnly);
        };
        if(!model && local.isEmpty()) {run.run();return;}
        String detail=local.isEmpty()?"":"文件上传到当前工作室的内部云盘。取消填表不会删除原件。\n";
        detail+=model?"所选内容和聊天文字经工作室配置的豆包处理，可能消耗额度。请确认有权使用。":
                uploadOnly?"保存后才会关联到本次记录。":"只在工作室服务器提取可读文字，不调用豆包。";
        confirm("确认处理客户材料？",detail,model?"同意并识别":"继续",run);
    }
    private void upload(int ticket,boolean model,boolean uploadOnly){
        if(!live(ticket))return;
        if(!local.isEmpty()){
            LeadMedia.Part part=local.get(0);
            message("正在上传 · 还剩 "+local.size()+" 份");
            host.runBackground(()->{
                String content=Base64.encodeToString(part.bytes,Base64.NO_WRAP);
                host.runOnUiThread(()->{
                    if(!live(ticket))return;
                    api.uploadLead(map("action","upload","confirmed",true,"name",part.name),content,reply->{
                        if(!live(ticket))return;
                        JSONObject file=reply==null?null:object(reply,"intake").optJSONObject("file");
                        if(file==null||!reply.optBoolean("ok")||file.optInt("size")!=part.bytes.length||file.optString("id").isEmpty()){
                            finish("未能确认上传，请核对内部云盘后再试。");return;
                        }
                        stored.add(file);local.remove(0);redraw();
                        upload(ticket,model,uploadOnly);
                    });
                });
            });
            return;
        }
        if(uploadOnly){finish("已归入内部云盘，保存后关联本次记录。");return;}
        message(model?"豆包正在整理…":"正在工作室提取…");
        api.send("leadIntake",map("action","recognize","materialIds",ids(),"confirmed",true,
                "text",text(),"allowAI",model),reply->{
            if(!live(ticket))return;
            if(reply==null||!reply.optBoolean("ok")||object(reply,"intake").optInt("intakeVersion")<2){
                finish(reply==null?"未返回建议，请重试或手填。":reply.optString("error","请稍后重试。"));return;
            }
            review=object(reply,"intake");
            finish("识别完成 · 核对后再保存");
            drawSuggestions();
            reveal(status);
        });
    }

    private void drawSuggestions(){
        suggestions.removeAllViews();
        if(match!=null){
            add(suggestions,host.text("将追加到 · "+match.optString("title"),17,host.accent,true));
            add(suggestions,button("返回新建线索",false,()->{
                if(working())return;
                match=null;
                form.switchTarget(null,0,"");
                drawSuggestions();
            }));
        }
        if(review==null)return;
        JSONObject draft=object(review,"draft"), advice=object(review,"follow");
        if(create&&match==null&&review.has("revision")&&!rows(review,"matches").isEmpty()){
            add(suggestions,host.text("可能已有记录",17,host.text,true));
            for(JSONObject related:rows(review,"matches")){
                LinearLayout card=host.column();
                int pad=host.dp(12);
                card.setPadding(pad,pad,pad,pad);
                card.setBackground(MainActivity.background(host.accentContainer,host.dp(18)));
                card.addView(host.text(related.optString("title"),16,host.text,true));
                boolean lead=related.optString("type").equals("lead");
                if(lead)hint(card,join(related.optString("company"),phase(related.optString("phase"))));
                hint(card,related.optString("reason"));
                add(card,button(lead?"追加跟进":"使用客户名称",false,()->{
                    if(working())return;
                    if(!lead){form.setValue("company",related.optString("company"),false);return;}
                    match=related;
                    form.switchTarget(match,review.optLong("revision"),advice.optString("note",draft.optString("notes")));
                    for(String key:new String[]{"person","company","contact"})form.setValue(key,draft.optString(key),true);
                    drawSuggestions();
                }));
                add(suggestions,card);
            }
            hint(suggestions,"不选择就继续新建，不会自动合并。");
        }
        add(suggestions,host.text("核对建议 · "+review.optString("source","工作室"),17,host.text,true));
        Map<String,String> values=new LinkedHashMap<>();
        boolean touching=follow||match!=null;
        if(touching)values.put("note",advice.optString("note",draft.optString("notes")));
        else values.put("title",draft.optString("title"));
        for(String key:new String[]{"company","person","contact"})values.put(key,draft.optString(key));
        if(!touching){
            values.put("source",draft.optString("source"));
            values.put("categoryId",draft.optString("categoryId"));
            if(!draft.isNull("expectedCents"))values.put("expected",BigDecimal.valueOf(draft.optLong("expectedCents"),2).toPlainString());
            values.put("notes",draft.optString("notes"));
        }else{
            values.put("phase",advice.optString("phase"));
            values.put("next",advice.optString("next"));
        }
        values.put("followUpDate",advice.optString("followUpDate"));
        values.values().removeIf(String::isEmpty);
        if(!values.isEmpty()){
            add(suggestions,button("填入空白项",true,()->{
                values.forEach((key,value)->form.setValue(key,value,true));
                message("已填入空白项。更新已有日期或阶段，请逐项采用。");
            }));
            Map<String,String> labels=NativeLeadForm.options(
                new String[]{"note","title","company","person","contact","source","categoryId","expected","notes","phase","next","followUpDate"},
                new String[]{"沟通记录","需求","客户","联系人","联系方式","来源","业务类型","预估金额","备注","推进阶段","下一步","下次跟进"});
            values.forEach((key,value)->{
                String display=value;
                if(key.equals("phase"))display=phase(value);
                if(key.equals("expected"))display="¥ "+value;
                if(key.equals("categoryId")) for(JSONObject item:rows(data,"categories"))
                    if(value.equals(item.optString("id")))display=item.optString("name");
                LinearLayout line=new LinearLayout(host);
                line.setGravity(android.view.Gravity.CENTER_VERTICAL);
                LinearLayout pair=host.column();
                pair.addView(host.text(labels.get(key),13,host.muted,false));
                TextView body=host.text(display,15,host.text,true);
                body.setTextIsSelectable(true);
                pair.addView(body);
                line.addView(pair,new LinearLayout.LayoutParams(0,-2,1));
                Button choose=button("采用",false,()->{
                    form.setValue(key,value,false);
                    message("已采用"+labels.get(key)+"，请在下方核对。");
                });
                choose.setContentDescription("采用"+labels.get(key));
                line.addView(choose);
                add(suggestions,line);
            });
        }
        JSONArray warnings=review.optJSONArray("warnings");
        if(warnings!=null)for(int i=0;i<warnings.length();i++)hint(suggestions,warnings.optString(i));
        JSONObject guide=object(review,"guide");
        if(!guide.optString("reply").isEmpty()) {
            add(suggestions,button("沟通建议与回复草稿",false,()->{
                StringBuilder body=new StringBuilder();
                JSONArray steps=guide.optJSONArray("nextSteps");
                if(steps!=null)for(int i=0;i<steps.length();i++)body.append(steps.optString(i)).append("\n");
                body.append("\n").append(guide.optString("reply"));
                confirm("沟通建议与回复草稿",body.toString(),"复制回复",()->{
                    ClipboardManager clip=(ClipboardManager)host.getSystemService(Context.CLIPBOARD_SERVICE);
                    clip.setPrimaryClip(ClipData.newPlainText("回复草稿",guide.optString("reply")));
                });
            }));
        }
    }
}
