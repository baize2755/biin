package com.biin.workspace.android;

import android.os.Handler;
import android.os.Looper;
import android.webkit.ValueCallback;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

import static org.junit.Assert.assertTrue;

/** Replace only the WebView transport. MainActivity, NativeBridge and the Views run unchanged. */
final class SyntheticWebView extends WebView {
    private static final String REQUEST = "window.BiinMobile.request(";
    private static final String PAYLOAD = ",JSON.parse(";
    final JSONObject fixture;
    final List<String> mutations = new ArrayList<>();
    final List<JSONObject> writes = new ArrayList<>();
    String action, previousAction;
    JSONObject syntheticAnswer;
    JSONObject payload;
    String holdNext;
    boolean draft;
    int moduleOpens, generated;
    boolean guideAvailable = true;
    private String identityId;
    // Guide and resume are separate native channels and can complete in either order.
    private static final class Request {
        final String action;
        final JSONObject payload;
        boolean firstPoll = true;
        Request(String action, JSONObject payload) { this.action=action; this.payload=payload; }
    }
    private final java.util.Map<String, Request> pending = new java.util.HashMap<>();
    boolean holdIdentity;
    int identityCalls;
    int contractBytes, contractParts;
    String contractRequest;
    private JSONObject failure;

    SyntheticWebView(MainActivity app) throws Exception {
        super(app);
        Path data = Path.of(System.getProperty("biin.fixtures"));
        fixture = new JSONObject(new String(Files.readAllBytes(data), StandardCharsets.UTF_8));
        fixture.put("enroll", new JSONObject().put("ok", true).put("enrollment", new JSONObject().put("mode", "invite")));
        // Enter the verified-document path without configuring an address or contacting a server.
        set(app, "web", this);
        set(app, "origin", WorkspaceOrigin.parse("studio.example.org"));
        var verify = MainActivity.class.getDeclaredMethod("verifyDocument", WebView.class, String.class);
        verify.setAccessible(true);
        verify.invoke(app, this, getUrl());
    }

    private static void set(MainActivity app, String name, Object value) throws ReflectiveOperationException {
        var field = MainActivity.class.getDeclaredField(name);
        field.setAccessible(true);
        field.set(app, value);
    }

    @Override public String getUrl() {
        return "https://studio.example.org/ledger/#overview";
    }

    void failNext(int status, String error) throws JSONException {
        failure = new JSONObject().put("ok", false).put("status", status).put("error", error);
    }

    private void request(String source) throws JSONException {
        assertTrue(source.startsWith("location.origin==="));
        String args = source.substring(source.indexOf(REQUEST) + REQUEST.length());
        int start = args.indexOf(PAYLOAD);
        JSONArray header = new JSONArray("[" + args.substring(0, start) + "]");
        if (header.getString(1).equals("cacheIdentity")) {
            identityId = header.getString(0);
            identityCalls++;
            return;
        }
        String lastId = header.getString(0);
        previousAction = action;
        action = header.getString(1);
        String encoded = args.substring(start + PAYLOAD.length(), args.length() - 2);
        payload = new JSONObject(new JSONArray("[" + encoded + "]").getString(0));
        assertTrue(pending.put(lastId,new Request(action,payload))==null);
        if (List.of("leadChange", "createLead", "createEvent", "changeEvent", "scheduleEvent", "taskCompletion", "saveTask", "saveProject", "markTax", "taxCalendar", "joinNetwork").contains(action)
                || action.equals("contractReview") && List.of("confirm","start","stop").contains(payload.optString("action"))
                || action.equals("networkAction") && payload.optBoolean("confirmed")
                || action.equals("pitches") && !List.of("list", "sources", "detail").contains(payload.optString("kind"))
                || action.equals("billing") && !payload.optString("action").equals("status")
                || action.equals("enroll") && !List.of("catalog", "support").contains(payload.optString("action"))) {
            mutations.add(action);
            writes.add(payload);
        }
    }

    private String take(String source) throws JSONException {
        if (identityId != null && source.contains(identityId)) {
            return JSONObject.quote(holdIdentity ? "" : fixture.getJSONObject("cacheIdentity").toString());
        }
        String id=pending.keySet().stream().filter(source::contains).findFirst().orElseThrow();
        Request work=pending.get(id);
        String action=work.action;
        JSONObject payload=work.payload;
        if (work.firstPoll || action.equals(holdNext)) {
            work.firstPoll = false;
            return JSONObject.quote("");
        }
        pending.remove(id);
        String key = action.equals("weather") && payload.length() == 0 ? "cities" : action;
        JSONObject response;
        if (failure != null) response = failure;
        else if (key.equals("projectForm") && payload.optString("id").isEmpty()) response = fixture.getJSONObject("newProject");
        else if (key.equals("saveProject")) response = new JSONObject().put("ok",true).put("projectId","mock-p1");
        else if (key.equals("companyDossier")) response = new JSONObject().put("ok", true)
                .put("raw", new JSONObject().put("name", "云岚文化").put("allow", true).put("via", "hub")
                        .put("cost", "12 点 / 次").put("history", new JSONArray()));
        else if (key.equals("changeEvent") || key.equals("scheduleEvent") || key.equals("taskCompletion") || key.equals("saveTask") || key.equals("studioAction") || key.equals("projectAction") || key.equals("contactReport")) response = new JSONObject().put("ok", true);
        else if (key.equals("insight")) {
            String op = payload.getString("action");
            JSONObject value = new JSONObject();
            if (op.equals("ask") && syntheticAnswer != null) {
                value=new JSONObject(syntheticAnswer.toString()).put("id", payload.getString("id"));
            } else if (op.equals("ask")) {
                value.put("id", payload.getString("id")).put("topic", "calendar")
                        .put("summary", "已核对两项安排").put("running", true)
                        .put("scope","工作室").put("period","1月2日").put("used","工作台核对 · 正在请求火山方舟")
                        .put("cards", new JSONArray().put(new JSONObject().put("label","查询日期").put("value","1月2日 · 周六")))
                        .put("sources", new JSONArray().put(new JSONObject().put("page", "calendar").put("label", "排期")));
            } else if (op.equals("read")) {
                value.put("chunk", "本周先确认提案日").put("done", true).put("offset", 8)
                        .put("used","工作台核对 · 火山方舟 已回复（经柏应中台）");
            } else if (op.equals("settings")) {
                value.put("canManage", false);
            }
            if (op.equals("resume")) value.put("valid",true);
            response = new JSONObject().put("ok", true).put("insight", value)
                    .put("accountKey",fixture.getJSONObject("overview").getString("accountKey"));
        }
        else if (key.equals("leadIntake")) {
            JSONObject intake = new JSONObject().put("intakeVersion",2).put("aiReady",false);
            if (payload.optString("action").equals("recognize")) {
                intake.put("revision",51).put("source","工作室").put("draft",new JSONObject()
                        .put("company","澄野设计").put("title","春季品牌提案").put("contact","sample_studio").put("person","顾老师")
                        .put("expectedCents",2400000).put("source","微信"))
                        .put("follow",new JSONObject().put("note","提交春季提案").put("phase","submitted")
                                .put("next","确认样张").put("followUpDate","2027-03-16"))
                        .put("matches",new JSONArray().put(new JSONObject()
                                .put("id","lead-sample").put("type","lead").put("title","春季品牌提案").put("company","澄野设计")
                                .put("phase","proposal").put("reason","客户名称相同 · 需求相似")));
            } else if (payload.optString("action").equals("upload")) {
                intake.put("file",new JSONObject().put("id","00000000-1111-4333-8999-000000000001")
                        .put("name","Brief.txt").put("size",5));
            }
            response=new JSONObject().put("ok",true).put("intake",intake);
        }
        else if (key.equals("guide")) {
            boolean ai = payload.getBoolean("generate");
            if (ai) generated++;
            String summary = payload.optString("topic").equals("project") ?
                    "先核对客户和项目编号。排期和交付进全周期管理，收支进记业务，查约定进合同。" : "";
            response = new JSONObject().put("ok", true).put("canAsk", guideAvailable)
                    .put("ai", ai).put("summary", ai ? "先说明拍摄主题和交付日期，再补充预算范围。" : summary);
        } else response = fixture.getJSONObject(key);
        failure = null;
        return JSONObject.quote(response.toString());
    }

    private String evaluate(String source) throws JSONException {
        if (source.contains("return 'ledger'")) return JSONObject.quote("ledger");
        if (source.contains("Boolean(window.BiinMobile")) return "true";
        if (source.contains("biinSaveBlob")) return "null"; // Export channel initialization.
        String marker = "window.BiinMobile.contractPart(";
        if (source.contains(marker)) {
            assertTrue(source.startsWith("location.origin==="));
            JSONArray parts = new JSONArray("[" + source.substring(source.indexOf(marker)+marker.length(),source.length()-1)+"]");
            if (contractRequest == null) contractRequest = parts.getString(0);
            assertTrue(contractRequest.equals(parts.getString(0)));
            assertTrue(parts.getInt(1) == contractBytes);
            assertTrue(parts.getString(2).length() <= 131072);
            contractBytes += parts.getString(2).length();
            contractParts++;
            return "1";
        }
        if (source.contains(REQUEST)) {
            request(source);
            return "1";
        }
        if (source.contains("window.BiinMobile.take(")) return take(source);
        if (source.contains("window.BiinMobile.canLeave(")) return draft ? "false" : "true";
        if (source.contains("window.BiinMobile.open(")) moduleOpens++;
        if (source.contains("window.BiinMobile.cancel(")) {
            pending.keySet().removeIf(source::contains);
            return "1";
        }
        if (source.contains("window.BiinMobile.open(")
                || source.contains("window.BiinMobile.ready(")) return "1";
        throw new AssertionError("Unexpected script on synthetic WebView");
    }

    @Override public void evaluateJavascript(String source, ValueCallback<String> callback) {
        try {
            String answer = evaluate(source);
            if (callback != null) {
                new Handler(Looper.getMainLooper()).post(() -> callback.onReceiveValue(answer));
            }
        } catch (JSONException failure) {
            throw new AssertionError(failure);
        }
    }
}
