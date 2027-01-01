package com.biin.workspace.android;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.view.Gravity;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.IOException;

/** Explicit, in-process handoff. Opening a share cannot submit or read a studio. */
public final class LeadShareActivity extends Activity {
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        Intent incoming = getIntent();
        if (incoming == null || !(Intent.ACTION_SEND.equals(incoming.getAction()) ||
                Intent.ACTION_SEND_MULTIPLE.equals(incoming.getAction()))) { finish(); return; }
        ScrollView view = new ScrollView(this);
        int spacing = (int)(getResources().getDisplayMetrics().density * 24);
        view.setFillViewport(true);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(spacing,spacing*2,spacing,spacing*2);
        box.setBackgroundColor(getColor(R.color.canvas));
        TextView title = new TextView(this);
        title.setText("发给柏应");
        title.setTextSize(25);
        title.setTextColor(getColor(R.color.text_primary));
        title.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        box.addView(title);
        TextView detail = new TextView(this);
        detail.setPadding(0,spacing,0,spacing);
        detail.setText("把选中的文字或文件带到柏应。仅在本机临时保留，请在一小时内打开线索导入。确认前不会上传。");
        detail.setTextColor(getColor(R.color.text_secondary));
        detail.setTextSize(16);
        detail.setLineSpacing(0,1.25f);
        box.addView(detail);
        Button approve = new Button(this);
        approve.setText("带到柏应");
        approve.setMinHeight(spacing*2);
        approve.setTextColor(getColor(R.color.on_action));
        approve.setBackground(MainActivity.background(getColor(R.color.accent),spacing));
        box.addView(approve,-1,-2);
        Button close = new Button(this);
        close.setText("取消");
        close.setMinHeight(spacing*2);
        close.setBackgroundColor(android.graphics.Color.TRANSPARENT);
        close.setTextColor(getColor(R.color.accent));
        close.setOnClickListener(v -> finish());
        box.addView(close,-1,-2);
        view.addView(box);
        setContentView(view);
        approve.setOnClickListener(v -> {
            if (LeadMedia.pending()!=null) {
                detail.setText("已有一组分享待处理。打开柏应导入或移除后，再分享本次材料。");
                approve.setText("打开柏应处理上一组");
                approve.setOnClickListener(button -> open());
                return;
            }
            approve.setEnabled(false);
            detail.setText("正在读取本次选择…");
            new Thread(() -> {
                try {
                    LeadMedia.Selection selected = LeadMedia.read(this,incoming,true);
                    runOnUiThread(() -> {
                        if (isDestroyed() || isFinishing()) return;
                        try { LeadMedia.stage(selected); open(); }
                        catch (IOException e) { detail.setText(e.getMessage()); approve.setEnabled(true); }
                    });
                } catch (Exception failure) {
                    runOnUiThread(() -> {
                        if (isDestroyed() || isFinishing()) return;
                        detail.setText("未能读取。请确认最多 8 份，单份 8 MB、合计 24 MB。也可以保存到文件后在柏应里选择。");
                        approve.setEnabled(true);
                    });
                }
            }, "biin-lead-share").start();
        });
    }

    private void open() {
        startActivity(new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK |
                Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP));
        finish();
    }
}
