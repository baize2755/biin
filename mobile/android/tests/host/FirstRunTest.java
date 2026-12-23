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
        screen.capture("first-run");
    }
}
