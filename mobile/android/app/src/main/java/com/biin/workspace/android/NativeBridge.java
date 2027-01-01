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
        send(action, arguments, null, receive);
    }

    // Split the base64 payload before evaluateJavascript. The final request carries
    // only metadata and length, and consumes exactly this live document's parts.
    void review(Map<String, Object> arguments, String content, Consumer<JSONObject> receive) {
        upload("contractReview", arguments, content, receive);
    }

    void uploadLead(Map<String,Object> arguments, String content, Consumer<JSONObject> receive) {
        upload("leadIntake", arguments, content, receive);
    }

    private void upload(String action, Map<String, Object> arguments, String content, Consumer<JSONObject> receive) {
        if (content == null || content.isEmpty() || content.length() > ("leadIntake".equals(action) ? 11184812 : 16777216)) {
            receive.accept(null);
            return;
        }
        Map<String,Object> fields = new java.util.HashMap<>(arguments);
        fields.put("chunked", true);
        fields.put("contentLength", content.length());
        send(action, fields, content, receive);
    }

    private void send(String action, Map<String,Object> arguments, String content, Consumer<JSONObject> receive) {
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
        }, ("companyDossier".equals(action) || "leadIntake".equals(action)) ? 115000 : "enroll".equals(action) || "billing".equals(action) ? 65000 : 35000);
        String payload = JSONObject.quote(new JSONObject(arguments).toString())
                .replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
        String script = guard + "window.BiinMobile.request(" + JSONObject.quote(id) + ","
                + JSONObject.quote(action) + ",JSON.parse(" + payload + "))";
        if (content != null) part(id, content, 0, script, receive);
        else request(id, script, receive);
    }

    private void part(String id, String content, int offset, String script, Consumer<JSONObject> receive) {
        if (!current(id)) return;
        if (offset == content.length()) {
            request(id, script, receive);
            return;
        }
        int end = Math.min(offset + 131072, content.length());
        String part = guard + "window.BiinMobile.contractPart(" + JSONObject.quote(id) + "," + offset + ","
                + JSONObject.quote(content.substring(offset, end)) + ")";
        web.evaluateJavascript(part, result -> {
            if (!current(id)) return;
            if ("1".equals(result)) timer.post(() -> part(id, content, end, script, receive));
            else { cancel(); receive.accept(null); }
        });
    }

    private void request(String id, String script, Consumer<JSONObject> receive) {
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
