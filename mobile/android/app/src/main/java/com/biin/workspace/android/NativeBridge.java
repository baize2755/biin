package com.biin.workspace.android;

import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;

import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.util.Map;
import java.util.UUID;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;

/** One request per visible screen. Never transfer the browser's cookie to native storage. */
final class NativeBridge {
    private final Handler timer = new Handler(Looper.getMainLooper());
    private final WebView web;
    private final BooleanSupplier trusted;
    private final String guard;
    private String pending;

    NativeBridge(WebView web, WorkspaceOrigin origin, BooleanSupplier trusted) {
        this.web = web;
        this.trusted = trusted;
        guard = "location.origin===" + JSONObject.quote(origin.toString())
                + "&&['/ledger/','/ledger/index.html'].includes(location.pathname)&&window.BiinMobile&&";
    }

    void cancel() {
        timer.removeCallbacksAndMessages(null);
        String id = pending;
        pending = null;
        if (id != null && trusted.getAsBoolean()) {
            web.evaluateJavascript(guard + "window.BiinMobile.cancel(" + JSONObject.quote(id) + ")", null);
        }
    }

    void send(String action, Map<String, Object> arguments, Consumer<JSONObject> receive) {
        cancel();
        if (!trusted.getAsBoolean()) {
            receive.accept(null);
            return;
        }
        String id = pending = UUID.randomUUID().toString();
        timer.postDelayed(() -> {
            if (!id.equals(pending)) return;
            cancel();
            receive.accept(null);
        }, "enroll".equals(action) || "billing".equals(action) ? 65000 : 35000);
        String payload = JSONObject.quote(new JSONObject(arguments).toString())
                .replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
        String script = guard + "window.BiinMobile.request(" + JSONObject.quote(id) + ","
                + JSONObject.quote(action) + ",JSON.parse(" + payload + "))";
        web.evaluateJavascript(script, result -> {
            if (!current(id)) return;
            if ("1".equals(result)) poll(id, receive);
            else finish(null, receive);
        });
    }

    private boolean current(String id) {
        return id.equals(pending) && trusted.getAsBoolean();
    }

    private void poll(String id, Consumer<JSONObject> receive) {
        if (!current(id)) return;
        web.evaluateJavascript(guard + "window.BiinMobile.take(" + JSONObject.quote(id) + ")", result -> {
            if (!current(id)) return;
            if ("\"\"".equals(result)) {
                timer.postDelayed(() -> poll(id, receive), 100);
                return;
            }
            JSONObject response = null;
            try {
                // evaluateJavascript returns a JSON string containing the serialized response.
                Object encoded = result == null ? null : new JSONTokener(result).nextValue();
                if (encoded instanceof String value) response = new JSONObject(value);
            } catch (JSONException ignored) {
                // A missing or malformed result must never be treated as a successful write.
            }
            finish(response, receive);
        });
    }

    private void finish(JSONObject result, Consumer<JSONObject> receive) {
        timer.removeCallbacksAndMessages(null);
        pending = null;
        receive.accept(result);
    }
}
