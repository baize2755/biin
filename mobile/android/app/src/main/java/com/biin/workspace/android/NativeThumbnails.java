package com.biin.workspace.android;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Rect;
import android.os.SystemClock;
import android.util.Base64;
import android.util.LruCache;
import android.view.View;
import android.view.ViewTreeObserver;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.util.Collections;

/** A single optional preview request at a time, separate from the page/editor bridge. */
final class NativeThumbnails {
    private final MainActivity host;
    private final NativeBridge bridge;
    private final LruCache<String, Cover> covers = new LruCache<>(18);
    private boolean busy;

    private static final class Cover {
        final long time = SystemClock.elapsedRealtime();
        final Bitmap image;
        final String text;
        Cover(Bitmap image, String text) { this.image = image; this.text = text; }
    }

    NativeThumbnails(MainActivity host, NativeBridge bridge) {
        this.host = host;
        this.bridge = bridge;
    }

    void cancel() { busy = false; bridge.cancel(); }
    void clear() { cancel(); covers.evictAll(); }

    void bind(LinearLayout row, String id, boolean cachedOnly) {
        if (id.isEmpty()) return;
        Cover previous = covers.get(id);
        if (previous != null && SystemClock.elapsedRealtime() - previous.time < 180_000) {
            show(row, previous);
            return;
        }
        if (cachedOnly) return;
        row.addOnAttachStateChangeListener(new View.OnAttachStateChangeListener() {
            final Rect visible = new Rect();
            final ViewTreeObserver.OnPreDrawListener watcher = this::watch;
            final Runnable fetch = this::load;
            boolean scheduled;
            boolean done;

            @Override public void onViewAttachedToWindow(View view) {
                if (!done) row.getViewTreeObserver().addOnPreDrawListener(watcher);
            }

            @Override public void onViewDetachedFromWindow(View view) {
                row.removeCallbacks(fetch);
                scheduled = false;
                row.getViewTreeObserver().removeOnPreDrawListener(watcher);
            }

            private boolean watch() {
                if (!busy && !scheduled && !done && row.getGlobalVisibleRect(visible)) {
                    scheduled = true;
                    row.postDelayed(fetch, 120);
                }
                return true;
            }

            private void load() {
                scheduled = false;
                if (busy || done || !row.isAttachedToWindow() || !row.isShown() || !row.getGlobalVisibleRect(visible)) return;
                done = true;
                row.getViewTreeObserver().removeOnPreDrawListener(watcher);
                Cover cached = covers.get(id);
                if (cached != null && SystemClock.elapsedRealtime() - cached.time < 180_000) {
                    show(row, cached);
                    return;
                }
                busy = true;
                bridge.send("thumbnail", Collections.singletonMap("id", id), reply -> {
                    busy = false;
                    if (reply != null && reply.optInt("status") == 401) {
                        clear();
                        host.signInAgain();
                        return;
                    }
                    Cover cover = decode(reply);
                    if (cover != null) covers.put(id, cover);
                    else covers.remove(id);
                    if (row.isAttachedToWindow()) show(row, cover);
                    // Wake the next visible row even when this one has no preview.
                    host.getWindow().getDecorView().postInvalidateOnAnimation();
                });
            }
        });
    }

    private static Cover decode(JSONObject reply) {
        if (reply == null || !reply.optBoolean("ok")) return null;
        if ("text".equals(reply.optString("previewKind"))) {
            String text = reply.optString("text");
            return text.isEmpty() ? null : new Cover(null, text);
        }
        String encoded = reply.optString("base64");
        if (!"image".equals(reply.optString("previewKind")) || encoded.length() > 524288) return null;
        try {
            byte[] bytes = Base64.decode(encoded, Base64.DEFAULT);
            BitmapFactory.Options options = new BitmapFactory.Options();
            options.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
            int side = Math.max(options.outHeight, options.outWidth);
            if (side <= 0 || side > 4096) return null;
            options.inSampleSize = 1;
            while (side / options.inSampleSize > 320) options.inSampleSize *= 2;
            options.inJustDecodeBounds = false;
            Bitmap image = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
            return image == null ? null : new Cover(image, "");
        } catch (IllegalArgumentException invalid) {
            return null;
        }
    }

    private void show(LinearLayout row, Cover cover) {
        if (cover == null) return;
        View view;
        if (cover.image != null) {
            ImageView image = new ImageView(host);
            image.setScaleType(ImageView.ScaleType.FIT_CENTER);
            image.setImageBitmap(cover.image);
            view = image;
        } else {
            TextView excerpt = host.text(cover.text, 10, host.muted, false);
            excerpt.setMaxLines(4);
            view = excerpt;
        }
        view.setContentDescription("附件预览");
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(host.dp(78), host.dp(76));
        params.setMarginEnd(host.dp(12));
        row.addView(view, 0, params);
    }
}
