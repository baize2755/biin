package com.biin.workspace.android;

import android.content.ClipboardManager;
import android.content.Intent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.EditText;
import android.widget.TextView;

import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.Shadows;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;

import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, qualifiers = "zh-rCN-w432dp-h960dp-400dpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class ProductInfoTest {
    private static final String COMPANY = "杭州推拉摇移文化传媒有限公司";
    private static final String EMAIL = "liutong@foomym.com";

    private ProductInfoActivity from(android.app.Activity parent, String label) {
        new Screen(parent).click(label);
        Intent intent = Shadows.shadowOf(parent).getNextStartedActivity();
        assertEquals(ProductInfoActivity.class.getName(), intent.getComponent().getClassName());
        var info = Robolectric.buildActivity(ProductInfoActivity.class, intent).setup().get();
        Screen.idle();
        assertNull(Shadows.shadowOf(info).getNextStartedActivity());
        var page = new Screen(info);
        assertTrue(page.hasAction(COMPANY));
        assertTrue(page.hasAction(EMAIL));
        assertTrue(page.hasAction("柏应"));
        assertFalse(page.hasAction("生成 AI 建议"));
        return info;
    }

    private void checkView(View view) {
        assertFalse(view instanceof WebView);
        if (view.getVisibility() != View.VISIBLE) return;
        if (view instanceof TextView label && label.length() > 0) {
            var layout = label.getLayout();
            String text = label.getText().toString();
            assertNotNull(text, layout);
            assertTrue(text, layout.getHeight() <= label.getHeight());
            for (int line = 0; line < layout.getLineCount(); line++) {
                assertEquals(text, 0, layout.getEllipsisCount(line));
                assertTrue(text, layout.getLineMax(line) <= layout.getWidth() + 1);
            }
        }
        if (view instanceof ViewGroup group) {
            for (int index = 0; index < group.getChildCount(); index++) checkView(group.getChildAt(index));
        }
    }

    @Test public void offlineBeforeConnectionAndReturn() {
        var home = Robolectric.buildActivity(MainActivity.class).setup().get();
        var screen = new Screen(home);
        screen.capture("privacy-entry");
        screen.capture("privacy-entry.jpg");
        var domain = screen.first(EditText.class);
        domain.setText("draft.example.org");
        var about = from(home, "关于柏应");
        var detail = new Screen(about);
        detail.capture("about-android");
        detail.capture("about-android.jpg");
        checkView(about.findViewById(android.R.id.content));
        var privacy = from(about, "隐私政策");
        var reader = new Screen(privacy);
        reader.capture("privacy-android");
        reader.capture("privacy-android.jpg");
        reader.capture("privacy-complete", true);
        checkView(privacy.findViewById(android.R.id.content));
        assertTrue(reader.hasAction("如何管理你的信息"));
        assertTrue(reader.hasAction("未成年人和政策更新"));
        reader.click(EMAIL);
        assertEquals(EMAIL, privacy.getSystemService(ClipboardManager.class)
                .getPrimaryClip().getItemAt(0).getText().toString());
        reader.click("页面帮助");
        assertTrue(Screen.inDialog(Screen.dialog(), "知道了"));
        assertFalse(Screen.inDialog(Screen.dialog(), "生成 AI 建议"));
        Screen.dialog().dismiss();
        reader.click("返回");
        assertTrue(privacy.isFinishing());
        detail.click("返回");
        assertTrue(about.isFinishing());
        assertEquals("draft.example.org", domain.getText().toString());
        assertEquals("", home.getSharedPreferences("workspace", 0).getString("address", ""));
    }

    @Test @Config(qualifiers = "zh-rCN-w320dp-h680dp-night-xhdpi")
    public void directLinkOnSmallDarkScreen() {
        var home = Robolectric.buildActivity(MainActivity.class).setup().get();
        var privacy = from(home, "隐私政策");
        var page = new Screen(privacy);
        assertTrue(page.hasAction("柏应隐私政策"));
        page.capture("privacy-dark");
        checkView(privacy.findViewById(android.R.id.content));
        page.click("微信 OpenSDK 个人信息处理规则");
        Intent external = Shadows.shadowOf(privacy).getNextStartedActivity();
        assertEquals(Intent.ACTION_VIEW, external.getAction());
        assertEquals("support.weixin.qq.com", external.getData().getHost());
    }

    @Test @Config(qualifiers = "zh-rCN-w320dp-h680dp-xhdpi")
    public void largerText() {
        float previous = org.robolectric.RuntimeEnvironment.getApplication().getResources().getConfiguration().fontScale;
        org.robolectric.RuntimeEnvironment.setFontScale(1.4f);
        try {
            var home = Robolectric.buildActivity(MainActivity.class).setup().get();
            var info = from(home, "关于柏应");
            new Screen(info).capture("about-large", true);
            checkView(info.findViewById(android.R.id.content));
        } finally {
            org.robolectric.RuntimeEnvironment.setFontScale(previous);
        }
    }
}
