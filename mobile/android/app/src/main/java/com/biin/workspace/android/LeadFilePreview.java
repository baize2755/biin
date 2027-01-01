package com.biin.workspace.android;

import android.app.AlertDialog;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.pdf.PdfRenderer;
import android.os.ParcelFileDescriptor;
import android.util.Base64;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.Locale;

import static com.biin.workspace.android.NativeNetwork.map;

/** Native image, PDF and readable Office text preview. No externally readable URL. */
final class LeadFilePreview {
    private final MainActivity host;
    private final NativeBridge bridge;
    private final JSONObject file;
    private final String id,name;
    private final int size;
    private final LinearLayout body;
    private final AlertDialog dialog;
    private final ByteArrayOutputStream data=new ByteArrayOutputStream();
    private PdfRenderer renderer;
    private Bitmap bitmap;
    private boolean loading;

    LeadFilePreview(MainActivity host, NativeBridge bridge, JSONObject file) {
        this.host=host;this.bridge=bridge;this.file=file;
        id=file.optString("id");name=file.optString("name");size=file.optInt("size");
        body=host.panel();
        ScrollView scroll=new ScrollView(host);
        scroll.addView(body);
        dialog=new AlertDialog.Builder(host).setTitle(name).setView(scroll).setNegativeButton("关闭",null).create();
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.setOnDismissListener(d->{
            if(loading)bridge.cancel();
            if(renderer!=null)renderer.close();
            if(bitmap!=null)bitmap.recycle();
        });
    }
    void close(){dialog.dismiss();}
    void show(){
        dialog.show();
        if(size<=0||size>LeadMedia.MAX_FILE||id.isEmpty()){failed();return;}
        body.addView(host.text("正在读取内部材料…",15,host.muted,false));
        loading=true;
        if(name.toLowerCase(Locale.ROOT).matches(".*\\.(txt|md|csv|docx?|xlsx|pptx)")){
            bridge.send("leadIntake",map("action","documentText","id",id),reply->{
                if(!dialog.isShowing())return;
                loading=false;
                if(reply==null||!reply.optBoolean("ok")||reply.optString("text").isEmpty()){failed();return;}
                body.removeAllViews();
                body.addView(host.text("正文预览 · 原格式请以云盘原件为准",13,host.muted,false));
                TextView text=host.text(reply.optString("text"),16,host.text,false);
                text.setTextIsSelectable(true);
                host.addBlock(body,text,10,-2);
            });
        }else read();
    }
    private void failed(){
        loading=false;body.removeAllViews();
        body.addView(host.text("无法显示，请刷新后重试或在工作云盘核对原件。",15,host.muted,false));
    }
    private void read(){
        if(!dialog.isShowing())return;
        bridge.send("leadIntake",map("action","preview","id",id,"size",size,"offset",data.size()),reply->{
            if(!dialog.isShowing())return;
            if(reply==null||!reply.optBoolean("ok")){failed();return;}
            try{
                byte[] chunk=Base64.decode(reply.optString("base64"),Base64.NO_WRAP);
                if(chunk.length==0||data.size()+chunk.length>size){failed();return;}
                data.write(chunk);
                if(data.size()<size){read();return;}
                loading=false;
                byte[] bytes=data.toByteArray();
                data.reset();
                if(name.toLowerCase(Locale.ROOT).endsWith(".pdf")){
                    File tmp=File.createTempFile("lead-preview-",".pdf",host.getCacheDir());
                    try {
                        try(FileOutputStream output=new FileOutputStream(tmp)){output.write(bytes);}
                        ParcelFileDescriptor pdf=ParcelFileDescriptor.open(tmp,ParcelFileDescriptor.MODE_READ_ONLY);
                        try{renderer=new PdfRenderer(pdf);}catch(Exception invalid){pdf.close();throw invalid;}
                    }finally{tmp.delete();}
                    page(0);
                }else{
                    bitmap=LeadMedia.decode(bytes,2400);
                    if(bitmap==null){failed();return;}
                    body.removeAllViews(); image();
                }
            }catch(IOException|RuntimeException invalid){failed();}
        });
    }
    private void image(){
        ImageView view=new ImageView(host);
        view.setContentDescription(name);
        view.setAdjustViewBounds(true);view.setImageBitmap(bitmap);
        host.addBlock(body,view,8,-2);
    }
    private void page(int index){
        try(PdfRenderer.Page sheet=renderer.openPage(index)){
            int count=renderer.getPageCount();
            float scale=Math.min(3f,2200f/Math.max(sheet.getWidth(),sheet.getHeight()));
            body.removeAllViews();
            if(bitmap!=null)bitmap.recycle();
            bitmap=Bitmap.createBitmap(Math.max(1,Math.round(sheet.getWidth()*scale)),
                    Math.max(1,Math.round(sheet.getHeight()*scale)),Bitmap.Config.ARGB_8888);
            bitmap.eraseColor(Color.WHITE);
            sheet.render(bitmap,null,null,PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
            LinearLayout line=new LinearLayout(host);
            line.setGravity(android.view.Gravity.CENTER);
            Button previous=host.button("上一页",false),next=host.button("下一页",false);
            previous.setEnabled(index>0);next.setEnabled(index+1<count);
            previous.setOnClickListener(v->page(index-1));next.setOnClickListener(v->page(index+1));
            line.addView(previous);
            line.addView(host.text("  "+(index+1)+" / "+count+"  ",14,host.muted,false));
            line.addView(next);
            body.addView(line);
            image();
        }catch(RuntimeException invalid){failed();}
    }
}
