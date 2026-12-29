package com.biin.workspace.android;

import android.content.ComponentName;
import android.content.Context;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.drawable.Drawable;
import android.view.ContextThemeWrapper;

import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;

import static org.junit.Assert.assertEquals;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, qualifiers = "zh-rCN-w390dp-h844dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class LaunchWindowTest {
    @Test public void launchThemeDoesNotReplaceTheLauncherOrCoverOtherActivities() throws Exception {
        Context app = RuntimeEnvironment.getApplication();
        var manager = app.getPackageManager();
        assertEquals(R.drawable.biin_icon, app.getApplicationInfo().icon);
        assertEquals(R.style.LaunchTheme,
                manager.getActivityInfo(new ComponentName(app, MainActivity.class), 0).getThemeResource());
        assertEquals(R.style.AppTheme,
                manager.getActivityInfo(new ComponentName(app, SetupActivity.class), 0).getThemeResource());
    }

    @Test public void bothWindowsKeepTheSameCompactRoundedMarkInDayAndNight() {
        Context app = RuntimeEnvironment.getApplication();
        for (int mode : new int[]{Configuration.UI_MODE_NIGHT_NO, Configuration.UI_MODE_NIGHT_YES}) {
            Configuration config = new Configuration(app.getResources().getConfiguration());
            config.uiMode = (config.uiMode & ~Configuration.UI_MODE_NIGHT_MASK) | mode;
            Context themed = new ContextThemeWrapper(app.createConfigurationContext(config), R.style.LaunchTheme);
            int background = mode == Configuration.UI_MODE_NIGHT_NO ? 0xfff3f5fb : 0xff101725;
            var attrs = themed.obtainStyledAttributes(new int[]{android.R.attr.windowSplashScreenBackground,
                    android.R.attr.windowSplashScreenAnimatedIcon});
            try {
                assertEquals(background, attrs.getColor(0, 0));
                checkMark(attrs.getDrawable(1), 288, 288, Color.TRANSPARENT);
            } finally {
                attrs.recycle();
            }
            // Render the fallback window used before API 31 independently of the host SDK.
            checkMark(themed.getDrawable(R.drawable.biin_launch_window), 320, 640, background);
            checkMark(themed.getDrawable(R.drawable.biin_launch_window), 960, 600, background);
        }
    }

    private void checkMark(Drawable drawable, int width, int height, int outside) {
        Bitmap bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        drawable.setBounds(0, 0, width, height);
        drawable.draw(new Canvas(bitmap));
        int x = width / 2, y = height / 2;
        assertEquals(outside, bitmap.getPixel(x - 36, y - 36));
        assertEquals(outside, bitmap.getPixel(x - 37, y));
        assertEquals(outside, bitmap.getPixel(x + 36, y));
        assertEquals(outside, bitmap.getPixel(x, y - 37));
        assertEquals(outside, bitmap.getPixel(x, y + 36));
        assertEquals(Color.WHITE, bitmap.getPixel(x, y));
        org.junit.Assert.assertNotEquals(outside, bitmap.getPixel(x - 35, y));
        org.junit.Assert.assertNotEquals(outside, bitmap.getPixel(x + 34, y));
        bitmap.recycle();
    }
}
