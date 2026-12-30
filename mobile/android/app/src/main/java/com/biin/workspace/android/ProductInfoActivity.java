package com.biin.workspace.android;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

/** Public app information. Does not construct a workspace, web view, payment client or AI bridge. */
public final class ProductInfoActivity extends Activity {
    private static final String POLICY = "showPolicy";
    private int ink, muted, accent, surface;
    private boolean privacy;

    static void open(Activity caller, boolean policy) {
        caller.startActivity(new Intent(caller, ProductInfoActivity.class).putExtra(POLICY, policy));
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        privacy = getIntent().getBooleanExtra(POLICY, false);
        ink = getColor(R.color.text_primary);
        muted = getColor(R.color.text_secondary);
        accent = getColor(R.color.accent);
        surface = getColor(R.color.surface);
        LinearLayout root = column();
        root.setBackground(new LayerDrawable(new android.graphics.drawable.Drawable[]{
                new ColorDrawable(getColor(R.color.canvas)), TodayHeader.dawn(this)}));
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                var safe = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                v.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        int width = getResources().getConfiguration().screenWidthDp;
        int side = dp(Math.max(width < 360 ? 14 : 20, (width - 600) / 2));
        LinearLayout bar = new LinearLayout(this);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(dp(8), dp(4), dp(8), dp(4));
        bar.addView(icon(R.drawable.ic_back, "返回", this::finish));
        setTitle(privacy ? "柏应隐私政策" : "关于柏应");
        TextView title = text(getTitle().toString(), 21, ink, true);
        title.setPaddingRelative(dp(8), 0, dp(4), 0);
        bar.addView(title, new LinearLayout.LayoutParams(0, -2, 1));
        bar.addView(icon(R.drawable.ic_star, "页面帮助", this::help));
        root.addView(bar, -1, -2);

        ScrollView scroll = new ScrollView(this);
        scroll.setId(R.id.product_info_scroll);
        LinearLayout page = column();
        page.setPadding(side, dp(14), side, dp(38));
        scroll.addView(page, -1, -2);
        root.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));
        identity(page);
        if (privacy) policy(page);
        else about(page);
        setContentView(root);
    }

    private void identity(LinearLayout page) {
        LinearLayout card = card(page, 0);
        LinearLayout line = new LinearLayout(this);
        line.setGravity(Gravity.CENTER_VERTICAL);
        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.biin_launch_mark);
        logo.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        int size = dp(privacy ? 50 : 64);
        line.addView(logo, size, size);
        LinearLayout name = column();
        name.setPaddingRelative(dp(14), 0, 0, 0);
        name.addView(text(getString(R.string.app_name), 24, ink, true));
        String info = privacy ? getString(R.string.biin_policy_revision) : "Android  " + BuildConfig.VERSION_NAME;
        name.addView(text(info, 13, muted, false));
        line.addView(name, new LinearLayout.LayoutParams(0, -2, 1));
        card.addView(line);
        divider(card);
        add(card, text("应用开发者与运营者", 13, muted, false), 14);
        add(card, text(getString(R.string.biin_developer), 17, ink, true), 4);
        add(card, text("隐私联系邮箱", 13, muted, false), 14);
        Button contact = link(getString(R.string.biin_privacy_email), this::copyAddress);
        contact.setContentDescription("复制隐私联系邮箱 " + getString(R.string.biin_privacy_email));
        contact.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        contact.setPadding(0, 0, 0, 0);
        contact.setTextSize(16);
        contact.setCompoundDrawablesRelativeWithIntrinsicBounds(0, 0, R.drawable.ic_copy_address, 0);
        contact.setCompoundDrawablePadding(dp(6));
        card.addView(contact, -1, -2);
    }

    private void about(LinearLayout page) {
        add(page, text("柏应能做什么", 18, ink, true), 26);
        add(page, text(getString(R.string.biin_about), 16, muted, false), 8);
        Button read = link("隐私政策", () -> open(this, true));
        read.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        read.setCompoundDrawablesRelativeWithIntrinsicBounds(0, 0, R.drawable.ic_next, 0);
        read.setBackground(MainActivity.background(surface, dp(18)));
        read.setPaddingRelative(dp(18), dp(14), dp(14), dp(14));
        add(page, read, 24);
    }

    private void policy(LinearLayout page) {
        add(page, text(getString(R.string.biin_privacy_intro), 16, ink, false), 20);
        for (String line : getResources().getStringArray(R.array.biin_privacy_sections)) {
            if (line.startsWith("##")) {
                add(page, text(line.substring(2), 18, ink, true), 24);
            } else {
                add(page, text(line, 16, muted, false), 9);
            }
        }
        LinearLayout links = card(page, 24);
        links.addView(text("第三方服务规则", 17, ink, true));
        links.addView(text("点击后使用浏览器打开服务商网站。", 14, muted, false));
        links.addView(link("微信 OpenSDK 个人信息处理规则", () -> external(
                "https://support.weixin.qq.com/cgi-bin/mmsupportacctnodeweb-bin/pages/RYiYJkLOrQwu0nb8")), -1, -2);
        links.addView(link("支付宝 SDK 隐私权政策", () -> external(
                "https://opendocs.alipay.com/open/54/01g6qm")), -1, -2);
        add(page, link("复制隐私联系邮箱", this::copyAddress), 16);
    }

    private void external(String url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException missing) {
            Toast.makeText(this, "请先安装可用的浏览器", Toast.LENGTH_SHORT).show();
        }
    }

    private void copyAddress() {
        ClipboardManager clipboard = getSystemService(ClipboardManager.class);
        if (clipboard == null) return;
        clipboard.setPrimaryClip(ClipData.newPlainText("柏应隐私联系邮箱", getString(R.string.biin_privacy_email)));
        if (Build.VERSION.SDK_INT < 33) Toast.makeText(this, "邮箱已复制", Toast.LENGTH_SHORT).show();
    }

    private void help() {
        new AlertDialog.Builder(this).setTitle("如何联系开发者")
                .setMessage("点邮箱即可复制地址。请在邮件中写明使用的功能和需要处理的问题。\n\n请勿发送密码、验证码或完整证件照片。")
                .setPositiveButton("知道了", null).show();
    }

    private int dp(int value) {
        return Math.round(getResources().getDisplayMetrics().density * value);
    }

    private LinearLayout column() {
        LinearLayout view = new LinearLayout(this);
        view.setOrientation(LinearLayout.VERTICAL);
        return view;
    }

    private LinearLayout card(LinearLayout page, int top) {
        LinearLayout group = column();
        GradientDrawable background = new GradientDrawable(GradientDrawable.Orientation.TR_BL,
                new int[]{getColor(R.color.home_tint), surface, surface});
        background.setCornerRadius(dp(22));
        group.setBackground(background);
        group.setPadding(dp(18), dp(20), dp(18), dp(12));
        add(page, group, top);
        return group;
    }

    private void divider(LinearLayout parent) {
        View rule = new View(this);
        rule.setBackgroundColor(getColor(R.color.home_rule));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, dp(1));
        params.topMargin = dp(16);
        parent.addView(rule, params);
    }

    private void add(LinearLayout parent, View child, int top) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = dp(top);
        parent.addView(child, params);
    }

    private TextView text(String content, int size, int color, boolean heading) {
        TextView label = new TextView(this);
        label.setText(content);
        label.setTextSize(size);
        label.setTextColor(color);
        label.setLineSpacing(dp(heading ? 1 : 4), 1);
        if (heading) label.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        if (Build.VERSION.SDK_INT >= 28) label.setAccessibilityHeading(heading);
        return label;
    }

    private ImageButton icon(int drawable, String description, Runnable action) {
        ImageButton view = new ImageButton(this, null, android.R.attr.borderlessButtonStyle);
        view.setImageResource(drawable);
        view.setContentDescription(description);
        view.setPadding(dp(12), dp(12), dp(12), dp(12));
        view.setLayoutParams(new LinearLayout.LayoutParams(dp(48), dp(48)));
        view.setOnClickListener(v -> action.run());
        return view;
    }

    private Button link(String label, Runnable action) {
        Button button = new Button(this, null, android.R.attr.borderlessButtonStyle);
        button.setText(label);
        button.setTextSize(15);
        button.setAllCaps(false);
        button.setMinHeight(dp(48));
        button.setTextColor(accent);
        button.setOnClickListener(v -> action.run());
        return button;
    }
}
