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

    Screen(android.app.Activity activity) {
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
        for (int index = 0; index < 2; index++) {
            var primary = values.get(index);
            var label = ((ViewGroup) primary.getParent()).getChildAt(0);
            assertTrue(primary.getTop() >= label.getBottom());
            org.junit.Assert.assertEquals(label.getLeft(), primary.getLeft());
            org.junit.Assert.assertEquals(android.view.Gravity.START,
                    primary.getGravity() & android.view.Gravity.RELATIVE_HORIZONTAL_GRAVITY_MASK);
        }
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

    boolean hasAction(String label) {
        return visible(root).stream().anyMatch(view -> label.equals(view.getContentDescription())
                || view instanceof TextView text && label.contentEquals(text.getText()));
    }

    static boolean inDialog(AlertDialog popup, String label) {
        return visible(popup.getWindow().getDecorView()).stream()
                .anyMatch(view -> view instanceof TextView text && label.contentEquals(text.getText()));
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
                performClick(view);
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

    private static void performClick(View view) {
        // CompoundButton reports only listener handling, even when the checked state changes.
        if (view instanceof android.widget.CompoundButton toggle) {
            boolean before = toggle.isChecked();
            toggle.performClick();
            assertTrue(before != toggle.isChecked());
        } else {
            assertTrue(view.performClick());
        }
    }

    static void clickInDialog(AlertDialog dialog, String caption) {
        for (View view : visible(dialog.getWindow().getDecorView())) {
            if (view instanceof TextView text && caption.contentEquals(text.getText())
                    || caption.equals(view.getContentDescription())) {
                performClick(view);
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

    void capture(String name, boolean fullPage) { capture(name, fullPage, null); }

    void capture(String name, boolean fullPage, AlertDialog dialog) {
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
            height += Math.max(0, scroll.getChildAt(0).getHeight() + scroll.getPaddingTop()
                    + scroll.getPaddingBottom() - scroll.getHeight());
            root.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
                    View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY));
            root.layout(0, 0, width, height);
        }
        Bitmap bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        try {
            Canvas canvas = new Canvas(bitmap);
            root.draw(canvas);
            if (dialog != null) {
                // Robolectric exposes each Android window separately. Draw the actual modal above the Activity.
                var window = dialog.getWindow();
                var decor = window.getDecorView();
                int w = decor.getWidth(), h = decor.getHeight();
                assertTrue(w > 0 && h > 0);
                canvas.drawARGB(Math.round(255 * window.getAttributes().dimAmount), 0, 0, 0);
                canvas.translate((width - w) / 2f, (height - h) / 2f);
                decor.draw(canvas);
            }
            // Export directly from the native bitmap for forms that only accept JPEG.
            boolean jpg = name.endsWith(".jpg");
            Path output = Files.createDirectories(Path.of(directory)).resolve(jpg ? name : name + ".png");
            try (var stream = Files.newOutputStream(output)) {
                assertTrue(bitmap.compress(jpg ? Bitmap.CompressFormat.JPEG : Bitmap.CompressFormat.PNG,
                        jpg ? 96 : 100, stream));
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
