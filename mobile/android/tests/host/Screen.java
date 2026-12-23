package com.biin.workspace.android;

import android.app.AlertDialog;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import org.robolectric.Shadows;
import org.robolectric.shadows.ShadowAlertDialog;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

final class Screen {
    private final View root;

    Screen(MainActivity activity) {
        root = activity.findViewById(android.R.id.content);
        assertNotNull(root);
    }

    // Advance Robolectric's clock through the bridge's asynchronous poll and UI updates.
    static void idle() {
        Shadows.shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(750));
    }

    private static void visit(View view, List<View> visible) {
        if (view.getVisibility() != View.VISIBLE) return;
        visible.add(view);
        if (view instanceof ViewGroup group) {
            for (int i = 0; i < group.getChildCount(); i++) visit(group.getChildAt(i), visible);
        }
    }

    private static List<View> visible(View root) {
        List<View> result = new ArrayList<>();
        visit(root, result);
        return result;
    }

    static <T extends View> T first(View root, Class<T> type) {
        return visible(root).stream().filter(type::isInstance).map(type::cast).findFirst()
                .orElseThrow(() -> new AssertionError("Missing " + type.getSimpleName()));
    }

    <T extends View> T first(Class<T> type) {
        return first(root, type);
    }

    List<String> texts() {
        return visible(root).stream().filter(TextView.class::isInstance)
                .map(view -> ((TextView) view).getText().toString()).toList();
    }

    void checkAmounts() {
        List<FinancialOverview.Amount> values = visible(root).stream()
                .filter(FinancialOverview.Amount.class::isInstance)
                .map(FinancialOverview.Amount.class::cast).toList();
        org.junit.Assert.assertEquals(6, values.size());
        for (var view : values) {
            var layout = view.getLayout();
            String value = view.getText().toString();
            assertNotNull(value, layout);
            org.junit.Assert.assertEquals(value, 1, layout.getLineCount());
            org.junit.Assert.assertEquals(value, value.length(), layout.getLineEnd(0));
            org.junit.Assert.assertEquals(value, 0, layout.getEllipsisCount(0));
            assertTrue(value + " " + layout.getLineWidth(0) + " > " + view.getWidth(),
                    layout.getLineWidth(0) <= view.getWidth());
            assertTrue(value, view.getWidth() > 0 && view.getHeight() >= layout.getHeight());
        }
    }

    void checkPrivacy() {
        checkAmounts();
        for (View view : visible(root)) {
            if (view instanceof FinancialOverview.Amount value) {
                org.junit.Assert.assertEquals("••••", value.getText().toString());
            }
            for (var field : List.of(String.valueOf(view.getContentDescription()),
                    view instanceof TextView text ? text.getText().toString() : "")) {
                org.junit.Assert.assertFalse(field, field.contains("¥") || field.contains("￥")
                        || field.contains("261,890.00") || field.contains("42,000.00") || field.contains("415元"));
            }
        }
    }

    void click(String label) {
        for (View view : visible(root)) {
            if (!(view instanceof TextView text && label.contentEquals(text.getText()))
                    && !label.equals(view.getContentDescription())) continue;
            // A label inside a card or tab can delegate clicks to an ancestor.
            while (view != null && !view.isClickable()) {
                view = view.getParent() instanceof View parent ? parent : null;
            }
            if (view != null && view.isEnabled()) {
                assertTrue(view.performClick());
                idle();
                return;
            }
        }
        throw new AssertionError("Missing action " + label + " in " + texts());
    }

    static AlertDialog dialog() {
        AlertDialog dialog = ShadowAlertDialog.getLatestAlertDialog();
        assertNotNull(dialog);
        assertTrue(dialog.isShowing());
        return dialog;
    }

    static void clickInDialog(AlertDialog dialog, String caption) {
        for (View view : visible(dialog.getWindow().getDecorView())) {
            if (view instanceof TextView text && caption.contentEquals(text.getText())) {
                assertTrue(view.performClick());
                idle();
                return;
            }
        }
        throw new AssertionError("Missing dialog action " + caption);
    }

    static void submit(AlertDialog dialog) {
        View positive = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
        assertTrue(positive.isEnabled());
        assertTrue(positive.performClick());
        idle();
    }

    void capture(String name) { capture(name, false); }

    void capture(String name, boolean fullPage) {
        String directory = System.getProperty("biin.screenshots");
        if (directory == null) return;
        idle();
        var metrics = root.getResources().getDisplayMetrics();
        int width = metrics.widthPixels;
        int height = metrics.heightPixels;
        root.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY));
        root.layout(0, 0, width, height);
        if (fullPage) {
            // Capture one native layout at its full content height. No stitched frames or synthetic overlay.
            var scroll = first(android.widget.ScrollView.class);
            height += Math.max(0, scroll.getChildAt(0).getHeight() - scroll.getHeight());
            root.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
                    View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY));
            root.layout(0, 0, width, height);
        }
        Bitmap bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        try {
            root.draw(new Canvas(bitmap));
            Path output = Files.createDirectories(Path.of(directory)).resolve(name + ".png");
            try (var stream = Files.newOutputStream(output)) {
                assertTrue(bitmap.compress(Bitmap.CompressFormat.PNG, 100, stream));
            }
        } catch (IOException failure) {
            throw new AssertionError(failure);
        } finally {
            bitmap.recycle();
            if (fullPage) {
                root.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
                        View.MeasureSpec.makeMeasureSpec(metrics.heightPixels, View.MeasureSpec.EXACTLY));
                root.layout(0, 0, width, metrics.heightPixels);
            }
        }
    }
}
