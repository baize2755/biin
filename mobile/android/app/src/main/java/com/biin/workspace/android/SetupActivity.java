package com.biin.workspace.android;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.Toast;

/** The deployment guide never installs the signed-in workspace bridge. */
public final class SetupActivity extends Activity {
    static final String GUIDE = "https://biin-setup.bzhome.site/";
    private static boolean isolated;
    private WebView viewer;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (Build.VERSION.SDK_INT >= 28 && !isolated) {
            WebView.setDataDirectorySuffix("public-guide");
            isolated = true;
        }
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setFitsSystemWindows(true);
        LinearLayout tools = new LinearLayout(this);
        addButton(tools, "返回", this::finish);
        addButton(tools, "复制网址", () -> {
            getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("柏应部署教程", GUIDE));
            if (Build.VERSION.SDK_INT < 33) Toast.makeText(this, "已复制教程网址", Toast.LENGTH_SHORT).show();
        });
        addButton(tools, "浏览器打开", () -> {
            try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(GUIDE))); }
            catch (ActivityNotFoundException error) {
                Toast.makeText(this, "请复制网址到浏览器查看", Toast.LENGTH_SHORT).show();
            }
        });
        page.addView(tools);
        viewer = new WebView(this);
        viewer.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        WebSettings settings = viewer.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSafeBrowsingEnabled(true);
        settings.setJavaScriptEnabled(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(viewer, false);
        viewer.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (permitted(request.getUrl())) return false;
                if (request.hasGesture()) Toast.makeText(SetupActivity.this, "如需访问外部网站，请点「浏览器打开」", Toast.LENGTH_SHORT).show();
                return true;
            }
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                if (!permitted(Uri.parse(url))) view.stopLoading();
            }
        });
        page.addView(viewer, new LinearLayout.LayoutParams(-1, 0, 1));
        setContentView(page);
        viewer.loadUrl(GUIDE);
    }

    static boolean permitted(Uri url) {
        return "https".equals(url.getScheme()) && "biin-setup.bzhome.site".equals(url.getEncodedAuthority());
    }

    private void addButton(LinearLayout row, String title, Runnable action) {
        Button button = new Button(this, null, android.R.attr.borderlessButtonStyle);
        button.setText(title);
        button.setTextColor(getColor(R.color.accent));
        button.setOnClickListener(v -> action.run());
        row.addView(button, new LinearLayout.LayoutParams(0, -2, 1));
    }

    @Override protected void onDestroy() {
        if (viewer != null) {
            ((LinearLayout) viewer.getParent()).removeView(viewer);
            viewer.destroy();
        }
        super.onDestroy();
    }
}
