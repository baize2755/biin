package com.biin.workspace.android;

import android.app.AlertDialog;
import android.database.Cursor;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.util.Base64OutputStream;
import android.view.View;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.function.BooleanSupplier;

import static com.biin.workspace.android.NativeLeadDesk.*;
import static com.biin.workspace.android.NativeNetwork.map;

/** Selection and review live only in the current workspace page. No file grants are persisted. */
final class NativeReview {
    static final int MAX = 12 * 1024 * 1024;
    private final MainActivity host;
    private final NativeWorkspace screens;
    private final NativeBridge api;
    private final String originalProject, template;
    private final int offset;
    private final Handler queue = new Handler(Looper.getMainLooper());
    private final BooleanSupplier trusted;
    private String project, sender="客户", role="乙方", filename="", job="";
    private JSONObject status;
    private LinearLayout panel, inputs;
    private TextView note, selection;
    private CheckBox consent;
    private Button start, stop;
    private AlertDialog chooser;
    private volatile int generation;
    private volatile boolean closed;
    private boolean busy, sent;
    private Thread reader;
    private Uri source;
    boolean picking;

    NativeReview(MainActivity host, NativeWorkspace screens, NativeBridge api, String project, String template, int offset, BooleanSupplier trusted) {
        this.host=host;this.screens=screens;this.api=api;this.originalProject=project;this.project=project;
        this.template=template;this.offset=offset;this.trusted=trusted;
    }
    private boolean live() { return !closed && trusted.getAsBoolean(); }
    void close() {
        closed=true;
        cancelRead();
        host.dismissPicker(this);
        if (chooser!=null) chooser.dismiss();
        source=null;
    }
    private void cancelRead() {
        generation++;
        if (reader!=null) reader.interrupt();
        reader=null;
        queue.removeCallbacksAndMessages(null);
    }
    private void add(LinearLayout box, View child) { host.addBlock(box,child,10,-2); }
    private LinearLayout card() {
        LinearLayout box=host.column();box.setBackground(host.glass());
        int p=host.dp(16);box.setPadding(p,host.dp(6),p,p);add(panel,box);return box;
    }
    private void hint(LinearLayout box,String text) { if(!text.isEmpty()) add(box,host.text(text,15,host.muted,false)); }
    private void heading(LinearLayout box,String text) { add(box,host.text(text,18,host.text,true)); }
    private Button button(LinearLayout box,String label,boolean primary,Runnable click) {
        Button b=host.button(label,primary);
        b.setOnClickListener(v -> {if(live()) click.run();});
        add(box,b); return b;
    }
    private CheckBox check(LinearLayout box,String caption) {
        CheckBox boxCheck=new CheckBox(host);
        boxCheck.setText(caption);boxCheck.setTextColor(host.text);boxCheck.setMinHeight(host.dp(48));boxCheck.setSaveEnabled(false);
        add(box,boxCheck);return boxCheck;
    }
    private void select(String label,String value,Map<String,String> names,Consumer<String> update) {
        Button b=host.button(label+" · "+names.getOrDefault(value,"关联项目待核对"),false);
        b.setOnClickListener(v -> {
            if (busy || !live()) return;
            String[] keys=names.keySet().toArray(new String[0]);
            chooser=new AlertDialog.Builder(host).setTitle(label).setNegativeButton("取消",null)
                    .setItems(names.values().toArray(new String[0]),(d,i) -> {
                        if (!live()) return;
                        resetConsent(); update.accept(keys[i]); b.setText(label+" · "+names.get(keys[i]));
                    }).show();
        });
        add(inputs,b);
    }
    void draw(LinearLayout panel,JSONObject raw) {
        this.panel=panel;
        if (raw==null) {hint(panel,"工作台未返回审查资料，请刷新。");return;}
        if (!template.isEmpty()) { if(template.equals(raw.optString("id"))) detail(raw); else hint(panel,"模板已变化，请刷新。"); return; }
        status=raw;
        inputs=card();
        if (raw.optBoolean("ready") && !raw.optString("proof").isEmpty()) {
            heading(inputs,"核对来稿与我方角色");
            Map<String,String> projects=new LinkedHashMap<>();
            projects.put("","暂不关联");
            for (JSONObject p:rows(raw,"projects")) projects.put(p.optString("id"),join(p.optString("code"),p.optString("name")));
            select("关联项目",project,projects,id -> project=id);
            select("来稿方",sender,NativeLeadForm.options(new String[]{"客户","供应商"},new String[]{"客户","供应商"}),s -> sender=s);
            select("我方角色",role,NativeLeadForm.options(new String[]{"甲方","乙方"},new String[]{"甲方","乙方"}),s -> role=s);
            hint(inputs,"选择 12 MB 内的 DOCX 或文字版 PDF，审查通过后保存原件和待核对模板。");
            button(inputs,"选择来稿",false,() -> {
                if (busy || picking) return;
                picking=true;
                if (!host.pickContract(this)) {picking=false;host.notice("暂时无法打开文件选择器。");}
            });
            selection=host.text("尚未选择文件",14,host.accent,true);add(inputs,selection);
            hint(inputs,join(raw.optString("source"),raw.optString("model"),raw.optString("charge")));
            consent=check(inputs,"已获授权，同意将可提取的合同文字和双方角色发送到上述服务初筛，并确认计费方式。");
            start=button(inputs,"审查并存入模板库",true,this::begin);
            start.setEnabled(false);
            consent.setOnCheckedChangeListener((v,on) -> start.setEnabled(on && source!=null && !busy));
            note=host.text("",14,host.muted,false);
            note.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);add(panel,note);
            stop=button(panel,"停止审查",false,this::stop);
            stop.setVisibility(View.GONE);
        } else hint(inputs,"请先在「公司与设置」核对豆包服务连接和使用额度。");
        heading(panel,"审查记录 · "+raw.optInt("total"));
        for (JSONObject item:rows(raw,"recent")) {
            LinearLayout tile=card();
            heading(tile,item.optString("name"));
            hint(tile,join(item.optBoolean("pending")?"模板待核对":"已核对",item.optInt("high")+" 项优先协商"));
            button(tile,"查看审查结果",false,() -> { if (!busy) screens.reviewPage(originalProject,item.optString("id")); });
        }
        if(offset>0)button(panel,"上一页",false,() -> {if (!busy) screens.reviewOffset(offset-10);});
        if(raw.optBoolean("more"))button(panel,"下一页",false,() -> {if (!busy) screens.reviewOffset(offset+10);});
    }
    private void resetConsent() { job=""; consent.setChecked(false); }
    void picked(Uri uri) {
        if (!picking || !live()) return;
        picking=false;
        if(uri==null) return;
        cancelRead();resetConsent();source=null;
        selection.setText("正在核对文件…");
        if (!"content".equals(uri.getScheme()) || uri.getAuthority()==null) {
            selection.setText("请在系统文件选择器中选择来稿。");return;
        }
        final int version=generation;
        reader=new Thread(() -> {
            try (Cursor cursor=host.getContentResolver().query(uri,
                    new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE},null,null,null)) {
                if(cursor==null || !cursor.moveToFirst()) throw new IOException();
                String name=cursor.getString(0);
                if (name==null || !name.matches("(?i)[^\\\\/\\p{Cntrl}\\u202A-\\u202E\\u2066-\\u2069]{1,140}\\.(pdf|docx)")
                        || !cursor.isNull(1) && cursor.getLong(1)>MAX) throw new IOException();
                queue.post(() -> {
                    if(!live() || generation!=version) return;
                    source=uri;filename=name;selection.setText(name);note.setText("");resetConsent();
                });
            } catch (IOException | RuntimeException ex) {
                queue.post(() -> { if(live() && generation==version) selection.setText("请重新选择 12 MB 内的 DOCX 或文字版 PDF。"); });
            }
        },"biin-contract-name");
        reader.start();
    }
    static String encode(InputStream input,String filename) throws IOException {
        boolean pdf=filename.toLowerCase(Locale.ROOT).endsWith(".pdf");
        if (!pdf && !filename.toLowerCase(Locale.ROOT).endsWith(".docx")) throw new IOException();
        int[] header=pdf?new int[]{37,80,68,70,45}:new int[]{80,75,3,4};
        ByteArrayOutputStream bytes=new ByteArrayOutputStream();
        int size=0;
        byte[] chunk=new byte[32768];
        try(Base64OutputStream output=new Base64OutputStream(bytes,Base64.NO_WRAP)) {
            for (int n;(n=input.read(chunk))!=-1;) {
                if (Thread.currentThread().isInterrupted() || size+n>MAX || n==0) throw new IOException();
                for(int i=0;i<n && size+i<header.length;i++) if(chunk[i]!=header[size+i]) throw new IOException();
                output.write(chunk,0,n);
                size+=n;
            }
        }
        if(size<=header.length) throw new IOException();
        return bytes.toString("US-ASCII");
    }
    private void running(boolean on,String text) {
        busy=on;
        for(int i=0;i<inputs.getChildCount();i++) inputs.getChildAt(i).setEnabled(!on);
        start.setEnabled(!on && source!=null && consent.isChecked());
        note.setText(text);stop.setVisibility(on?View.VISIBLE:View.GONE);
    }
    private void begin() {
        if (!live() || busy || source==null || !consent.isChecked()) return;
        cancelRead();
        if(job.isEmpty()) job=UUID.randomUUID().toString();
        sent=false;running(true,"正在读取原件…");
        int version=generation;
        Uri uri=source;
        reader=new Thread(() -> {
            try (InputStream input=host.getContentResolver().openInputStream(uri)) {
                if (input==null) throw new IOException();
                String encoded=encode(input,filename);
                queue.post(() -> {
                    if (!live() || generation!=version || !busy || !consent.isChecked()) return;
                    note.setText("正在提交审查…");
                    sent=true;
                    api.review(map("action","start","projectId",project,"id",job,"name",filename,
                            "role",role,"from",sender,"proof",status.optString("proof"),"confirmed",true),encoded,this::receive);
                });
            } catch(IOException|RuntimeException ex) {
                queue.post(() -> {if (live() && generation==version) running(false,"无法读取原件，请重新选择 12 MB 内的 DOCX 或文字版 PDF。");});
            }
        },"biin-contract-reader");
        reader.start();
    }
    private void receive(JSONObject reply) {
        if (!live()) return;
        JSONObject result=reply==null?null:reply.optJSONObject("raw");
        if (result==null || !reply.optBoolean("ok")) {
            running(false,reply==null?"未收到结果，请先刷新审查记录。":reply.optString("error","审查未完成，请核对后重试。"));
            consent.setChecked(false);return;
        }
        if (result.optBoolean("stopped")) {running(false,"已停止本次审查。");resetConsent();return;}
        JSONObject item=object(result,"item");
        if(result.optBoolean("done") && !item.optString("id").isEmpty()) {
            running(false,"审查已归档。");
            screens.reviewPage(originalProject,item.optString("id"));return;
        }
        if (result.optString("id").isEmpty()) {running(false,"请刷新核对审查结果。");return;}
        job=result.optString("id");
        note.setText(result.optString("step","正在核对…"));
        queue.postDelayed(() -> {
            if(live()&&busy)api.send("contractReview",map("action","read","id",job),this::receive);
        },1400);
    }
    private void stop() {
        if(!busy || !live()) return;
        cancelRead();api.cancel();
        if (!sent) {running(false,"已停止读取。");resetConsent();return;}
        note.setText("正在核对停止结果…");stop.setVisibility(View.GONE);
        api.send("contractReview",map("action","stop","id",job),this::receive);
    }
    private void detail(JSONObject item) {
        JSONObject review=object(item,"review");
        LinearLayout hero=card();
        hint(hero,join(item.optBoolean("pending")?"模板待核对":"已核对",item.optInt("high")+" 项优先协商"));
        heading(hero,item.optString("name"));
        hint(hero,join(item.optString("project"),item.optString("from")+"来稿","我方"+item.optString("role")));
        hint(hero,review.optString("note"));
        hint(hero,join(review.optString("filename"),"已核对 "+review.optInt("checkedParagraphs")+" 段"));
        hint(hero,"以下为智能初筛建议，重要合同请由专业人士复核。");
        if (item.optBoolean("revised")) hint(hero,"模板已有修改，以下风险提示对应原件。");
        if (review.optBoolean("pdf")) hint(hero,"已另排为 Word，请对照原 PDF 核对表格、排版和签章位置。");
        for (JSONObject risk:rows(review,"risks")) {
            LinearLayout row=card();
            String tag=switch(risk.optString("level")) {case "high" -> "优先协商";case "medium" -> "建议修改";default -> "注意";};
            add(row,host.text(join(tag,risk.optString("location")),14,tag.equals("优先协商")?host.errorTone:host.accent,true));
            heading(row,risk.optString("title"));
            hint(row,risk.optString("quote"));hint(row,risk.optString("why"));hint(row,risk.optString("suggest"));
        }
        heading(panel,"模板待填项");
        boolean enabled=false;
        for (JSONObject slot:rows(item,"slots")) {
            LinearLayout row=card();
            enabled|=slot.optBoolean("enabled");
            heading(row,slot.optString("label"));
            hint(row,join(!slot.optBoolean("enabled")?"已停用":slot.optString("binding").isEmpty()?"手填":"自动关联",slot.optString("original")));
        }
        if(item.optBoolean("pending") && enabled && !item.optBoolean("archived") && !item.optString("digest").isEmpty()) {
            CheckBox agree=check(panel,"已对照原件核对条款、待填项与签章位置。");
            Button accept=button(panel,"确认模板可用",true,() -> {
                if(!agree.isChecked() || busy) return;
                busy=true;agree.setEnabled(false);
                api.send("contractReview",map("action","confirm","id",template,"confirmed",true,"digest",item.optString("digest")),result -> {
                    if(!live()) return;
                    busy=false;
                    if(result!=null && result.optBoolean("ok")) { host.notice("模板已核对。");screens.reload(); }
                    else { agree.setEnabled(true);agree.setChecked(false);host.notice("未能确认模板，请刷新核对。"); }
                });
            });
            accept.setEnabled(false);agree.setOnCheckedChangeListener((v,on) -> accept.setEnabled(on));
        } else if(item.optBoolean("pending")) hint(panel,"请在模板库核对可用字段和归档状态。");
        hint(panel,join(review.optString("source"),review.optString("model")));
    }
}
