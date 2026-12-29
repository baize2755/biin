package com.biin.workspace.android;

import android.widget.EditText;

import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;

import static org.junit.Assert.assertEquals;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, qualifiers = "zh-rCN-w390dp-h844dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class FirstRunTest {
    @Test public void firstLaunch() {
        var screen = new Screen(Robolectric.buildActivity(MainActivity.class).setup().get());
        assertEquals("", screen.first(EditText.class).getText().toString());
        org.junit.Assert.assertTrue(screen.texts().contains("查看部署教程"));
        org.junit.Assert.assertTrue(screen.texts().contains("连接工作空间"));
        screen.capture("first-run");
        screen.click("页面帮助");
        org.junit.Assert.assertTrue(Screen.inDialog(Screen.dialog(), "注意事项"));
        org.junit.Assert.assertFalse(Screen.inDialog(Screen.dialog(), "生成 AI 建议"));
    }
}
