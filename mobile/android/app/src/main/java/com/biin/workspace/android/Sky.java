package com.biin.workspace.android;

import android.animation.ValueAnimator;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.Shader;
import android.os.SystemClock;
import android.view.View;

/** A decorative forecast illustration. The city, temperature and forecast are separate accessible text. */
final class Sky extends View {
    private final Paint ink = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Shader sun = new RadialGradient(28, 16, 21, 0xffffeb96, 0xffff9533, Shader.TileMode.CLAMP);
    private final Shader cloud = new LinearGradient(28, 19, 44, 49,
            new int[]{0xffffffff, 0xffd5eaff, 0xff8baaf0}, null, Shader.TileMode.CLAMP);
    private final Shader storm = new LinearGradient(28, 19, 44, 49, 0xffb3cbfa, 0xff667dc5, Shader.TileMode.CLAMP);
    private final Path bolt = new Path();
    private String condition = "";

    Sky(android.content.Context host) {
        super(host);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        bolt.moveTo(37, 38);
        bolt.lineTo(30, 49);
        bolt.lineTo(36, 49);
        bolt.lineTo(32, 59);
        bolt.lineTo(46, 44);
        bolt.lineTo(40, 44);
        bolt.lineTo(44, 38);
        bolt.close();
    }

    void forecast(String value) {
        condition = value;
        invalidate();
    }

    @Override protected void onDraw(Canvas canvas) {
        // At rest a static representative icon remains, including precipitation.
        boolean animate = !condition.isEmpty() && isShown() && ValueAnimator.areAnimatorsEnabled();
        float t = animate ? (SystemClock.uptimeMillis() % 4800L) / 4800f : .15f;
        canvas.scale(getWidth() / 72f, getHeight() / 60f);
        boolean sunOnly = condition.equals("sun");
        boolean lightning = condition.equals("storm");
        if (condition.isEmpty() || condition.equals("cloudy") || sunOnly) {
            canvas.save();
            if (sunOnly) canvas.translate(6, 6);
            ink.setColor(0x25ffa024);
            canvas.drawCircle(27, 23, 21, ink);
            ink.setAlpha(255);
            ink.setShader(sun);
            canvas.drawCircle(27, 23, 16, ink);
            ink.setShader(null);
            ink.setColor(0xffffb433);
            for (int i = 0; i < 8; i++) {
                double angle = (i + t) * Math.PI / 4;
                canvas.drawCircle(27 + (float) Math.sin(angle) * 24,
                        23 + (float) Math.cos(angle) * 22, i % 2 == 0 ? 1.8f : 1.1f, ink);
            }
            canvas.restore();
        }
        if (!sunOnly) {
            canvas.save();
            canvas.translate((float) Math.sin(t * Math.PI * 2) * 2.5f, 0);
            ink.setColor(0x26728ab9);
            canvas.drawOval(16, 38, 65, 51, ink);
            ink.setColor(0xffffffff);
            ink.setShader(lightning ? storm : cloud);
            canvas.drawCircle(42, 30, 15, ink);
            canvas.drawCircle(26, 36, 11, ink);
            canvas.drawRoundRect(21, 28, 65, 47, 10, 10, ink);
            ink.setShader(null);
            canvas.restore();
        }
        if (lightning) {
            ink.setColor(0xffffb42b);
            canvas.drawPath(bolt, ink);
        }
        if (condition.equals("fog")) {
            ink.setColor(0xff92ade2);
            canvas.drawRoundRect(10, 46, 55, 49, 1.5f, 1.5f, ink);
            canvas.drawRoundRect(20, 54, 65, 57, 1.5f, 1.5f, ink);
        }
        if (condition.equals("rain") || condition.equals("snow") || lightning) {
            boolean snow = condition.equals("snow");
            ink.setStrokeCap(Paint.Cap.ROUND);
            ink.setStrokeWidth(2.5f);
            for (int i = 0; i < 6; i++) {
                if (lightning && (i == 2 || i == 3)) continue;
                float phase = (t * (snow ? 2 : 4) + i * .36f) % 1f;
                float x = 20 + i * 8 - phase * 5;
                float y = 45 + phase * 12;
                ink.setColor(snow ? 0xff729bd8 : 0xff417cd8);
                ink.setAlpha((int) (255 * Math.sin(phase * Math.PI)));
                if (snow) canvas.drawCircle(x, y, 2, ink);
                else canvas.drawLine(x, y, x - 1.5f, y + 3, ink);
            }
        }
        if (animate) postInvalidateDelayed(50);
    }
}
