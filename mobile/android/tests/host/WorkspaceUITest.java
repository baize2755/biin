package com.biin.workspace.android;

import android.app.AlertDialog;
import android.view.ViewGroup;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.ScrollView;
import android.window.OnBackInvokedCallback;

import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;
import org.robolectric.shadows.ShadowApplication;

import java.util.List;

import static com.biin.workspace.android.Screen.dialog;
import static com.biin.workspace.android.Screen.idle;
import static com.biin.workspace.android.Screen.submit;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35, qualifiers = "zh-rCN-w390dp-h844dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class WorkspaceUITest {
    private static final String PROJECT = "山海之间 · 春季品牌片";
    private static final String REMINDER = "年度成本凭证盘点";
    private SyntheticWebView web;
    private Screen screen;
    private MainActivity host;

    @Before public void launch() throws Exception {
        host = Robolectric.buildActivity(MainActivity.class).setup().get();
        screen = new Screen(host);
        web = new SyntheticWebView(host);
        idle();
        assertEquals("overview", web.action);
        assertTrue(screen.texts().contains("本月确认收入"));
    }

    private void checkScreen(String route, String content) {
        assertEquals(route, web.action);
        assertTrue("Missing " + content + " on " + route, screen.texts().contains(content));
        screen.capture(route);
    }

    @Test public void overviewLeadOpensNativeFormAndKeepsRevision() {
        screen.click("记线索");
        AlertDialog form = dialog();
        title(form).setText("春日茶会剪辑");
        submit(form);
        assertEquals(List.of("createLead"), web.mutations);
        assertEquals(51, web.writes.get(0).optLong("revision"));
        assertEquals("overview", web.action);
        assertTrue(screen.texts().contains("本月客户实收"));
    }

    @Test public void overviewQuickLeadHiddenWhenReadOnly() throws Exception {
        web.fixture.getJSONObject("overview").put("canWrite", false).put("canAsk", false);
        screen.click("刷新");
        assertFalse(screen.texts().contains("记线索"));
        assertFalse(screen.texts().stream().anyMatch(text -> text.contains("AI 简报")));
        assertTrue(screen.texts().contains("待处理  2"));
        assertTrue(web.writes.isEmpty());
    }

    private void addWeather() {
        screen.click("添加天气");
        AlertDialog city = dialog();
        var field = (android.widget.AutoCompleteTextView) title(city);
        assertEquals(2, field.getAdapter().getCount());
        field.setText("杭州");
        submit(city);
        assertEquals("weather", web.action);
        assertTrue(screen.texts().contains("18°C"));
    }

    @Test public void weatherAndAiAreOptional() throws Exception {
        assertFalse(screen.texts().contains("18°C"));
        addWeather();
        assertTrue(screen.texts().contains("杭州 · 多云"));
        String initial = "AI 简报";
        web.failNext(503, "暂不可用");
        screen.click(initial);
        assertTrue(screen.texts().contains(initial));
        screen.click(initial);
        assertEquals("brief", web.action);
        assertTrue(screen.texts().stream().anyMatch(text -> text.contains("上午先去勘景")));
        screen.capture("overview-weather");
        screen.capture("overview-long", true);
        screen.click("隐藏首页金额");
        screen.checkPrivacy();
        assertEquals("brief", web.action);
        assertTrue(screen.texts().contains("18°C"));
        assertTrue(screen.texts().stream().anyMatch(text -> text.contains("上午先去勘景")));
        screen.capture("overview-hidden", true);
        screen.click("显示首页金额");
        assertTrue(screen.texts().contains("¥151,745.29"));
        screen.click("刷新");
        assertEquals("weather", web.action);
        screen.click("杭州 · 多云");
        dialog().getButton(AlertDialog.BUTTON_NEUTRAL).performClick();
        idle();
        screen.click("刷新");
        assertEquals("overview", web.action);
        assertTrue(screen.texts().contains("添加天气"));
        assertTrue(web.writes.isEmpty());
    }

    @Test public void coarseLocationChoosesCityOnDevice() throws Exception {
        var app = org.robolectric.Shadows.shadowOf(host.getApplication());
        app.grantPermissions(android.Manifest.permission.ACCESS_COARSE_LOCATION);
        var location = org.robolectric.Shadows.shadowOf(host.getSystemService(android.location.LocationManager.class));
        var fix = new android.location.Location("network");
        fix.setLatitude(30.26);
        fix.setLongitude(120.19);
        fix.setElapsedRealtimeNanos(android.os.SystemClock.elapsedRealtimeNanos());
        for (String provider : List.of("network", "fused")) {
            location.setProviderEnabled(provider, true);
            location.setLastKnownLocation(provider, fix);
        }
        screen.click("添加天气");
        Screen.clickInDialog(dialog(), "使用当前位置");
        assertEquals("weather", web.action);
        assertEquals(1, web.payload.length());
        assertEquals("杭州", web.payload.getString("city"));
        assertTrue(screen.texts().contains("18°C"));
        var values = host.getSharedPreferences("forecast", 0).getAll();
        assertEquals(1, values.size());
        assertTrue(values.containsValue("@nearby"));
        app.denyPermissions(android.Manifest.permission.ACCESS_COARSE_LOCATION);
        screen.click("刷新");
        assertTrue(screen.texts().contains("选择城市"));
        assertFalse(screen.texts().contains("18°C"));
        assertEquals(0, web.payload.length());
        screen.click("选择城市");
        title(dialog()).setText("杭州");
        submit(dialog());
        assertTrue(screen.texts().contains("18°C"));
        assertTrue(host.getSharedPreferences("forecast", 0).getAll().containsValue("杭州"));
    }

    @Test public void denyingLocationAllowsManualCity() {
        org.robolectric.Shadows.shadowOf(host.getApplication()).denyPermissions(android.Manifest.permission.ACCESS_COARSE_LOCATION);
        screen.click("添加天气");
        Screen.clickInDialog(dialog(), "使用当前位置");
        host.onRequestPermissionsResult(NearbyCity.REQUEST,
                new String[]{android.Manifest.permission.ACCESS_COARSE_LOCATION},
                new int[]{android.content.pm.PackageManager.PERMISSION_DENIED});
        idle();
        assertTrue(screen.texts().contains("选择城市"));
        assertFalse(screen.texts().contains("18°C"));
        assertTrue(host.getSharedPreferences("forecast", 0).getAll().isEmpty());
        title(dialog()).setText("杭州");
        submit(dialog());
        assertTrue(screen.texts().contains("18°C"));
    }

    @Test public void noCityOutsideCoverage() throws Exception {
        var far = new android.location.Location("network");
        var options = web.fixture.getJSONObject("cities").getJSONArray("places");
        far.setLatitude(42);
        far.setLongitude(116);
        assertEquals("", NearbyCity.nearest(far, options));
        far.setLatitude(31.2);
        far.setLongitude(121.4);
        assertEquals("上海", NearbyCity.nearest(far, options));
    }

    @Test public void hideMoneyAcrossRowsAndIsolateByAccount() throws Exception {
        var home = web.fixture.getJSONObject("overview");
        String original = home.getString("accountKey");
        home.getJSONArray("projects").getJSONObject(0).put("amount", "¥42,000.00");
        home.getJSONArray("agenda").getJSONObject(1).put("title", "确认 415元 交通费");
        home.put("summary", "今天核对 ￥415.00。");
        screen.click("刷新");
        assertTrue(screen.texts().contains("应收余额 ¥42,000.00"));
        screen.click("隐藏首页金额");
        screen.checkPrivacy();
        var prefs = new OverviewPrivacy(host, original);
        assertEquals("应付 ••••，折扣 ••••，剩 ••••未结", prefs.text("应付 3.4万元，折扣 -¥30.00，剩 123.45未结"));
        assertTrue(screen.texts().contains("确认 •••• 交通费"));
        screen.click("刷新");
        screen.checkPrivacy();
        screen.click("流水");
        assertTrue(screen.texts().contains("¥28.00"));
        screen.click("总览");
        screen.checkPrivacy();
        home.put("accountKey", "other-account");
        screen.click("刷新");
        assertTrue(screen.texts().contains("¥261,890.00"));
        home.put("accountKey", original);
        screen.click("刷新");
        screen.checkPrivacy();
        screen.click("显示首页金额");
        assertTrue(screen.texts().contains("¥151,745.29"));
        assertTrue(web.writes.isEmpty());
    }

    @Test public void weatherScopedToSignedInAccount() throws Exception {
        addWeather();
        web.fixture.getJSONObject("overview").put("accountKey", "other-workspace");
        screen.click("刷新");
        assertEquals("overview", web.action);
        assertTrue(screen.texts().contains("添加天气"));
        assertFalse(screen.texts().contains("杭州 · 多云"));
    }

    @Test public void overviewLinks() {
        screen.click("全部排期");
        assertEquals("calendar", web.action);
        screen.click("总览");
        screen.click("查看全部");
        assertEquals("projects", web.action);
        screen.click("总览");
        screen.click("客户提案沟通");
        assertTrue(dialog().isShowing());
        dialog().dismiss();
        assertTrue(web.writes.isEmpty());
    }

    @Test @Config(qualifiers = "zh-rCN-w320dp-h740dp-xhdpi")
    public void narrowAmountsKeepCents() throws Exception {
        screen.checkAmounts();
        var values = web.fixture.getJSONObject("overview").getJSONArray("metrics");
        values.getJSONObject(0).put("value", "¥90,071,992,547,409.91");
        values.getJSONObject(1).put("value", "¥0.00");
        values.getJSONObject(3).put("value", "待核对");
        values.getJSONObject(4).put("value", "¥-99,999,999,999.09");
        screen.click("刷新");
        screen.checkAmounts();
        assertTrue(screen.texts().contains("¥0.00"));
        assertTrue(screen.texts().contains("待核对"));
        screen.capture("overview-narrow");
    }

    @Test public void largeTypeAndOlderServer() throws Exception {
        float initial = org.robolectric.RuntimeEnvironment.getFontScale();
        try {
            org.robolectric.RuntimeEnvironment.setFontScale(1.65f);
            var response = web.fixture.getJSONObject("overview");
            response.getJSONArray("metrics").getJSONObject(0).put("value", "待核对");
            response.remove("agenda");
            response.remove("projects");
            screen.click("刷新");
            screen.checkAmounts();
            assertFalse(screen.texts().contains("今天暂无安排"));
            assertFalse(screen.texts().contains("进行中的项目"));
            assertTrue(screen.texts().contains("待核对"));
            screen.capture("overview-large");
        } finally {
            org.robolectric.RuntimeEnvironment.setFontScale(initial);
        }
    }

    @Test public void dashboardAndTabs() {
        screen.checkAmounts();
        assertTrue(screen.texts().containsAll(List.of("¥261,890.00", "¥151,745.29", "工作排期", "进行中的项目")));
        checkScreen("overview", "期末应收");
        screen.click("日历");
        checkScreen("calendar", "客户提案沟通");
        screen.click("外景勘察与机位确认");
        dialog().dismiss();
        idle();
        screen.click("项目");
        checkScreen("projects", PROJECT);
        screen.click(PROJECT);
        checkScreen("project", "主视觉拍摄");
        assertTrue(screen.texts().contains("前期筹备"));
        assertTrue(screen.texts().contains("拍摄"));
        assertTrue(screen.texts().contains("资金与收益"));
        assertFalse(screen.hasAction("流水"));
        screen.click("返回");
        screen.click("流水");
        checkScreen("entries", "银行手续费");
        assertTrue(screen.hasAction("记一笔业务"));
        assertFalse(screen.texts().contains("记一笔业务"));
        screen.click("我的");
        assertTrue(screen.texts().contains("快速办理"));
        screen.capture("profile");
        var menu=screen.first(android.widget.ScrollView.class);
        menu.scrollTo(0,menu.getChildAt(0).getHeight());
        idle();
        screen.capture("profile-bottom");
        assertTrue(screen.hasAction("关于柏应"));
        screen.click("隐私政策");
        assertEquals(ProductInfoActivity.class.getName(),
                org.robolectric.Shadows.shadowOf(host).getNextStartedActivity().getComponent().getClassName());
        assertTrue(web.writes.isEmpty());
    }

    @Test public void billingReadOnlyUntilConfirmed() {
        screen.click("我的");
        screen.click("服务点与订单");
        checkScreen("billing", "订单与开票");
        assertEquals("status", web.payload.optString("action"));
        assertEquals("android", web.payload.optString("platform"));
        assertTrue(screen.texts().contains("1000 服务点   ¥18.00"));
        assertTrue(screen.texts().contains("点数明细"));
        assertTrue(NativeSnapshots.key("billing", "", "") == null);
        screen.click("申请开票");
        assertTrue(dialog().isShowing());
        dialog().dismiss();
        assertTrue(web.writes.isEmpty());
    }

    private JSONObject pendingPayment(String platform, boolean expired) throws Exception {
        return new JSONObject().put("platform", platform).put("expired", expired).put("channel", "wechat")
                .put("id", "b".repeat(32)).put("amountCents", 1800).put("points", 1000)
                .put("planId", "credit").put("revision", 8);
    }

    @Test public void billingShowsWeChatAndConfirmsBeforeSending() throws Exception {
        JSONObject wallet = web.fixture.getJSONObject("billing").getJSONObject("billing");
        wallet.put("channels", new org.json.JSONArray().put("wechat"));
        screen.click("我的");
        screen.click("服务点与订单");
        if (NetworkPayment.configured("wechat")) {
            screen.click("购买服务点");
            AlertDialog menu = dialog();
            assertEquals("1000 点    ¥ 18.00", menu.getListView().getItemAtPosition(0));
            menu.getListView().performItemClick(menu.getListView().getChildAt(0), 0, 0);
            idle();
            assertTrue(Screen.inDialog(dialog(), "购买 1000 服务点？"));
            screen.capture("billing-confirm", false, dialog());
            dialog().dismiss();
        } else {
            assertFalse(screen.hasAction("购买服务点"));
            assertTrue(screen.hasAction("刷新服务点与订单"));
            assertTrue(screen.texts().stream().anyMatch(text -> text.contains("当前安装包不支持")));
        }
        assertTrue(web.writes.isEmpty());
    }

    @Test public void billingDisconnectedOpensNetworkWithoutJoining() throws Exception {
        web.fixture.put("billing", web.fixture.getJSONObject("billingDisconnected"));
        screen.click("我的");
        screen.click("服务点与订单");
        assertFalse(screen.hasAction("购买服务点"));
        screen.click("前往协作网络");
        assertEquals("network", web.action);
        assertTrue(web.writes.isEmpty());
    }

    @Test public void billingExplainsMissingAndroidPrice() throws Exception {
        JSONObject wallet = web.fixture.getJSONObject("billing").getJSONObject("billing");
        wallet.put("purchaseBlock", "fee_unset").put("channels", new org.json.JSONArray())
                .put("plans", new org.json.JSONArray()).put("accepted", true);
        screen.click("我的");
        screen.click("服务点与订单");
        assertTrue(screen.texts().stream().anyMatch(text -> text.contains("安卓佣金")));
        assertFalse(screen.hasAction("购买服务点"));
        screen.capture("billing-unavailable");
        screen.click("刷新服务点与订单");
        assertEquals("status", web.payload.optString("action"));
        assertTrue(web.writes.isEmpty());
    }

    @Test public void billingExpiredWebOrderRequiresReconciliationBeforeNewPurchase() throws Exception {
        JSONObject state = web.fixture.getJSONObject("billing");
        JSONObject wallet = state.getJSONObject("billing");
        wallet.put("pending", pendingPayment("web", true));
        screen.click("我的");
        screen.click("服务点与订单");
        assertFalse(screen.hasAction("购买服务点"));
        assertFalse(screen.hasAction("继续原订单"));
        assertTrue(web.writes.isEmpty());
        screen.capture("billing-expired");
        web.failNext(424, "请联系运营方核对微信支付产品权限。 [WX-AUTH]");
        screen.click("核对后重新选购");
        assertEquals("verify", web.payload.optString("action"));
        assertEquals("web", web.payload.optString("orderPlatform"));
        assertEquals("wechat", web.payload.optString("channel"));
        assertFalse(screen.hasAction("购买服务点"));
        assertTrue(screen.texts().stream().anyMatch(text -> text.contains("[WX-AUTH]")));
        screen.click("刷新服务点与订单");
        wallet.remove("pending");
        state.put("closed", true);
        screen.click("核对后重新选购");
        assertEquals(2, web.writes.size());
        assertTrue(web.writes.stream().allMatch(body -> "verify".equals(body.optString("action"))));
        assertEquals("status", web.payload.optString("action"));
        assertEquals(NetworkPayment.configured("wechat") || NetworkPayment.configured("alipay"), screen.hasAction("购买服务点"));
    }

    @Test public void billingTimeoutOnlyChangesUiUntilUserChecks() throws Exception {
        JSONObject wallet = web.fixture.getJSONObject("billing").getJSONObject("billing");
        wallet.put("pending", pendingPayment("android", false).put("expiresInMs", 1200));
        screen.click("我的");
        screen.click("服务点与订单");
        assertTrue(screen.hasAction("核对付款结果"));
        idle();
        idle();
        assertFalse(screen.hasAction("继续原订单"));
        assertTrue(screen.hasAction("核对后重新选购"));
        assertTrue(web.writes.isEmpty());
    }

    @Test public void billingResumeBindsOriginalOrderAndSurfacesFailure() throws Exception {
        JSONObject wallet = web.fixture.getJSONObject("billing").getJSONObject("billing");
        wallet.put("pending", pendingPayment("android", false));
        screen.click("我的");
        screen.click("服务点与订单");
        assertTrue(screen.hasAction("核对付款结果"));
        assertFalse(screen.hasAction("购买服务点"));
        assertEquals(NetworkPayment.configured("wechat"), screen.hasAction("继续原订单"));
        if (!NetworkPayment.configured("wechat")) return;
        screen.click("继续原订单");
        assertTrue(web.writes.isEmpty());
        web.failNext(409, "订单已变化。");
        submit(dialog());
        assertEquals("order", web.payload.optString("action"));
        assertEquals("b".repeat(32), web.payload.optString("resumeOrderId"));
        assertEquals(1, web.writes.size());
        assertTrue(screen.hasAction("刷新服务点与订单"));
        assertFalse(screen.hasAction("继续原订单"));
    }

    @Test public void billingCancelConfirmsOriginalWebOrderAndWaitsForClose() throws Exception {
        JSONObject state = web.fixture.getJSONObject("billing");
        JSONObject wallet = state.getJSONObject("billing");
        wallet.put("pending", pendingPayment("web", false).put("wechatH5", true));
        screen.click("我的");
        screen.click("服务点与订单");
        screen.click("取消订单");
        Screen.clickInDialog(dialog(), "保留订单");
        assertTrue(web.writes.isEmpty());
        screen.click("取消订单");
        state.put("closed", true);
        wallet.remove("pending");
        Screen.clickInDialog(dialog(), "确认取消");
        assertEquals(1, web.writes.size());
        JSONObject sent = web.writes.get(0);
        assertEquals("cancel", sent.getString("action"));
        assertEquals("web", sent.getString("originalPlatform"));
        assertEquals("android", sent.getString("platform"));
        assertEquals("wechat", sent.getString("channel"));
        assertEquals(wallet.getString("code"), sent.getString("expectedCode"));
        assertEquals("b".repeat(32), sent.getString("orderId"));
        assertTrue(sent.getBoolean("confirmed") && sent.getBoolean("wechatH5"));
        assertEquals("status", web.payload.optString("action"));
        assertFalse(screen.hasAction("取消订单"));
        assertFalse(NetworkPayment.canCancel(pendingPayment("ios", false).put("channel", "apple")));
    }

    @Test public void billingCancelWebAlipayWithoutStartingSdk() throws Exception {
        var wallet = web.fixture.getJSONObject("billing").getJSONObject("billing");
        wallet.put("pending",pendingPayment("web",false).put("channel","alipay"));
        screen.click("我的");
        screen.click("服务点与订单");
        assertFalse(screen.hasAction("继续原订单"));
        screen.click("取消订单");
        assertTrue(web.writes.isEmpty());
        Screen.clickInDialog(dialog(),"确认取消");
        assertEquals(1,web.writes.size());
        var sent=web.writes.get(0);
        assertEquals("cancel",sent.getString("action"));
        assertEquals("web",sent.getString("originalPlatform"));
        assertEquals("alipay",sent.getString("channel"));
        assertFalse(sent.optBoolean("wechatH5"));
    }

    @Test public void enrollmentCancelPreservesSuccessfulPayment() throws Exception {
        web.fixture.put("network", new JSONObject().put("ok", true).put("connected", false).put("canJoin", true));
        JSONObject state = web.fixture.getJSONObject("enroll");
        state.getJSONObject("enrollment").put("mode", "paid").put("application", new JSONObject()
                .put("status", "ordered").put("order", pendingPayment("android", true).put("channel", "alipay")));
        screen.click("我的");
        screen.click("协作网络");
        screen.click("取消订单");
        assertTrue(web.writes.isEmpty());
        state.put("paid", true);
        Screen.clickInDialog(dialog(), "确认取消");
        JSONObject sent = web.writes.get(0);
        assertEquals("cancel", sent.getString("action"));
        assertEquals("alipay", sent.getString("channel"));
        assertEquals("android", sent.getString("originalPlatform"));
        assertTrue(sent.getBoolean("confirmed"));
        assertEquals("activate", web.payload.optString("action"));
    }

    @Test public void expiredWebEnrollmentNeverLaunchesSdk() throws Exception {
        web.fixture.put("network", new JSONObject().put("ok", true).put("connected", false).put("canJoin", true));
        web.fixture.getJSONObject("enroll").getJSONObject("enrollment").put("mode", "paid")
                .put("application", new JSONObject().put("status", "ordered").put("order", pendingPayment("web", true)));
        screen.click("我的");
        screen.click("协作网络");
        assertTrue(web.writes.isEmpty());
        assertFalse(screen.texts().stream().anyMatch(text -> text.contains("继续原订单")));
        screen.click("核对后重选方案");
        assertEquals("verify", web.payload.optString("action"));
        assertEquals("web", web.payload.optString("orderPlatform"));
        assertEquals(1, web.writes.size());
    }

    @Test public void freeDoubaoNoPurchaseOrConsent() throws Exception {
        JSONObject wallet = web.fixture.getJSONObject("billing").getJSONObject("billing");
        wallet.put("paidAccess", false);
        wallet.getJSONArray("rates").getJSONObject(4).put("value", "暂不可用");
        screen.click("我的");
        screen.click("服务点与订单");
        assertEquals("billing", web.action);
        screen.capture("billing-free");
        assertTrue(screen.texts().contains("豆包    免费"));
        assertFalse(screen.texts().contains("购买服务点"));
        assertFalse(screen.texts().contains("确认计费标准"));
        assertTrue(web.writes.isEmpty());
    }

    @Test public void profileRoutes() {
        String[][] routes = {
            {"线索池", "leads", "新品视频拍摄"}, {"往来", "contacts", "云岚文化"},
            {"税务提醒", "tax", REMINDER}, {"工作云盘", "drive", "分镜草图.pdf"},
            {"项目报销单", "reimbursements", PROJECT}, {"合同", "contracts", "春季品牌片拍摄合同"}
        };
        for (String[] route : routes) {
            screen.click("我的");
            screen.click(route[0]);
            checkScreen(route[1], route[2]);
        }
        assertTrue(web.writes.isEmpty());
    }

    @Test public void fullWorkspaceFromMoreReusesTheSession() {
        screen.click("我的");
        screen.click("打开完整工作台");
        assertEquals(1,web.moduleOpens);
        screen.click("返回");
        assertTrue(screen.hasAction("打开完整工作台"));
        assertTrue(web.writes.isEmpty());
    }

    @Test public void networkWithNoInvitationsKeepsTopAnchor() throws Exception {
        web.fixture.getJSONObject("network").put("items",new org.json.JSONArray());
        screen.click("我的");
        screen.click("协作网络");
        screen.capture("network-empty");
        ScrollView scroll=screen.first(ScrollView.class);
        assertTrue(scroll.getChildAt(0).getTop()<=scroll.getPaddingTop()+1);
        assertEquals(0,scroll.getScrollY());
    }

    @Test public void nativeNetworkOrderPinsVersionAndWaitsForConfirmation() throws Exception {
        JSONObject inbox=web.fixture.getJSONObject("network");
        String id=inbox.getJSONArray("items").getJSONObject(0).getString("id");
        JSONObject job=new JSONObject().put("id",id).put("from","100002").put("to","100001")
                .put("status","invited").put("version",7).put("title","潮汐 · 航拍").put("amountCents",500000);
        web.fixture.put("networkAction",new JSONObject().put("ok",true).put("raw",new JSONObject()
                .put("connected",true).put("revision","mock").put("me",new JSONObject().put("code","100001"))
                .put("orders",new org.json.JSONArray().put(job))));
        screen.click("我的");
        screen.click("协作网络");
        screen.click("查看邀请，决定是否接单");
        Screen.clickInDialog(dialog(),"进入协作单");
        screen.capture("network-job");
        screen.click("接受委托");
        assertTrue(web.writes.isEmpty());
        Screen.clickInDialog(dialog(),"确认接受委托");
        assertEquals(1,web.writes.size());
        JSONObject packet=web.writes.get(0);
        assertEquals("100001",packet.getString("expectedCode"));
        assertEquals("mock",packet.getString("expectedRevision"));
        assertEquals("accept",packet.getJSONObject("body").getString("action"));
        assertEquals(7,packet.getJSONObject("body").getInt("version"));
        assertEquals(id,packet.getJSONObject("body").getString("id"));
        assertEquals(0,web.moduleOpens);
    }

    @Test public void collaborationStartsWithTheNextDecision() throws Exception {
        web.fixture.getJSONObject("network").put("canPitch",true);
        screen.click("我的");
        screen.click("协作网络");
        checkScreen("network", "潮汐 · 航拍");
        assertTrue(screen.hasAction("协作线索 · 前期投入与共担"));
        assertTrue(screen.texts().contains("待我处理  1"));
        screen.click("查看邀请，决定是否接单");
        dialog().dismiss();
        idle();
        screen.click("找伙伴");
        assertTrue(screen.texts().contains("松影影业"));
        screen.capture("network-members");
        screen.click("我的主页");
        assertTrue(screen.texts().contains("公开主页"));
        assertTrue(web.writes.isEmpty());
    }

    @Test public void revokedOrOfflineNetworkOpensRecoveryAndNeverOffersFreshJoin() throws Exception {
        web.fixture.put("network", new JSONObject().put("ok", true).put("connected", false)
                .put("revoked", true).put("canJoin", true));
        screen.click("我的");
        web.failNext(503, "连接暂时不可用");
        screen.click("协作网络");
        assertTrue(screen.texts().contains("管理连接"));
        assertFalse(screen.texts().contains("核对邀请"));
        screen.click("重新加载");
        assertTrue(screen.texts().contains("原连接已失效"));
        assertFalse(screen.texts().contains("核对邀请"));
        web.fixture.put("networkAction",new JSONObject().put("ok",true).put("raw",new JSONObject()
                .put("previous",new JSONObject().put("code","100001").put("revision","mock"))));
        screen.click("管理连接");
        assertEquals(0, web.moduleOpens);
        assertTrue(screen.hasAction("恢复原号"));
        assertTrue(screen.hasAction("改用新号"));
        assertTrue(web.writes.isEmpty());
    }

    @Test public void lostActivationCanOnlyReclaimExistingNumber() throws Exception {
        web.fixture.put("network", new JSONObject().put("ok", true).put("connected", false).put("canJoin", true));
        web.fixture.getJSONObject("enroll").getJSONObject("enrollment")
                .put("mode", "paid").put("application", new JSONObject().put("status", "joined").put("name", "测试工作室"));
        screen.click("我的");
        screen.click("协作网络");
        assertTrue(screen.texts().contains("完成开通"));
        assertFalse(screen.texts().contains("开通方案"));
        assertTrue(web.writes.isEmpty());
        screen.click("完成开通");
        assertEquals("activate", web.payload.getString("action"));
        assertEquals(1, web.writes.size());
    }

    @Test public void publicEnrollmentKeepsIdentityPrivateAndOffersInvitations() throws Exception {
        web.fixture.put("network", new JSONObject().put("ok", true).put("connected", false).put("canJoin", true));
        web.fixture.getJSONObject("enroll").getJSONObject("enrollment").put("mode", "free");
        screen.click("我的");
        screen.click("协作网络");
        assertTrue(screen.texts().contains("免费加入"));
        assertTrue(screen.texts().contains("核对邀请"));
        screen.click("个人加入");
        assertTrue(Screen.inDialog(dialog(), "选择身份证人像面"));
        Screen.clickInDialog(dialog(), "提交身份审核");
        assertEquals("catalog", web.payload.getString("action"));
        dialog().dismiss();
        idle();
        screen.click("企业加入");
        assertTrue(Screen.inDialog(dialog(), "选择营业执照"));
        assertTrue(web.writes.isEmpty());
    }

    @Test public void unconfiguredBuildShowsPricesButCannotCreateAnOrder() throws Exception {
        web.fixture.put("network", new JSONObject().put("ok", true).put("connected", false).put("canJoin", true));
        JSONObject catalog = web.fixture.getJSONObject("enroll").getJSONObject("enrollment");
        catalog.put("mode", "paid").put("application", new JSONObject().put("status", "approved"));
        catalog.put("plans", new org.json.JSONArray().put(new JSONObject().put("title", "年度").put("months", 12)
                .put("amountCents", 19900).put("priceCents", 24900)));
        catalog.put("channels", new org.json.JSONArray().put("wechat").put("alipay"));
        screen.click("我的");
        screen.click("协作网络");
        assertTrue(screen.texts().contains("年度  ·  12 个月"));
        if (!NetworkPayment.configured("wechat") && !NetworkPayment.configured("alipay")) {
            assertTrue(screen.texts().contains("当前安装包不支持已开通的支付方式，请核对柏应版本。"));
        }
        assertEquals("catalog", web.payload.getString("action"));
    }

    @Test public void disallowsOffOriginGuideAndAlternatePaymentClients() throws Exception {
        assertTrue(SetupActivity.permitted(android.net.Uri.parse(SetupActivity.GUIDE + "#start")));
        assertFalse(SetupActivity.permitted(android.net.Uri.parse("https://biin-setup.bzhome.site@example.org/")));
        assertFalse(SetupActivity.permitted(android.net.Uri.parse("http://biin-setup.bzhome.site/")));
        JSONObject payload = new JSONObject().put("orderInfo",
                "app_id=100&method=alipay.trade.app.pay&sign_type=RSA2&sign=s&biz_content=example");
        assertTrue(NetworkPayment.matches("alipay", payload, "", "", "100"));
        assertFalse(NetworkPayment.matches("alipay", payload, "", "", "101"));
        payload.put("orderInfo", payload.getString("orderInfo") + "&app_id=999");
        assertFalse(NetworkPayment.matches("alipay", payload, "", "", "100"));
        JSONObject order = new JSONObject().put("id", "order").put("amountCents", 19900);
        JSONObject biz = new JSONObject().put("out_trade_no", "order").put("total_amount", "199.00")
                .put("product_code", "QUICK_MSECURITY_PAY");
        payload.put("orderInfo", "biz_content=" + android.net.Uri.encode(biz.toString()));
        assertTrue(NetworkPayment.matchesAmount(order, payload));
        assertFalse(NetworkPayment.matchesAmount(order.put("amountCents", 19899), payload));
        payload = new JSONObject().put("appId","wx1").put("partnerId","200").put("packageValue","Sign=WXPay")
                .put("nonceStr","example").put("timeStamp","1700000000").put("prepayId","sample").put("sign","sample");
        assertTrue(NetworkPayment.matches("wechat", payload, "wx1", "200", ""));
        assertFalse(NetworkPayment.matches("wechat", payload, "wx1", "201", ""));
    }

    @Test public void networkInviteReviewOnlyRevealsHttpsOrigin() {
        String suffix = "/#join=" + "a".repeat(43);
        assertEquals("https://hub.example.org", NetworkDesk.inviteOrigin("https://hub.example.org" + suffix));
        for (String origin : List.of("http://hub.example.org", "https://localhost", "https://127.0.0.1",
                "https://hub.local", "https://a@host.example.org", "https://net.example.org:99999")) {
            assertEquals("", NetworkDesk.inviteOrigin(origin + suffix));
        }
    }

    @Test public void joiningRequiresTwoStepsAndNeverRetriesAfterAnUnknownResult() throws Exception {
        web.fixture.put("network", new JSONObject().put("ok", true).put("connected", false).put("canJoin", true));
        screen.click("我的");
        screen.click("协作网络");
        screen.capture("network-join");
        screen.click("核对邀请");
        AlertDialog first = dialog();
        EditText ticket = title(first);
        assertFalse(ticket.isSaveEnabled());
        ticket.setText("https://hub.example.org/#join=" + "x".repeat(43));
        Screen.clickInDialog(first, "下一步");
        assertTrue(web.writes.isEmpty());
        assertEquals("", ticket.getText().toString());
        assertTrue(Screen.inDialog(dialog(), "https://hub.example.org"));
        title(dialog()).setText("合成接入工作室");
        web.failNext(503, "结果未确认");
        Screen.clickInDialog(dialog(), "确认加入");
        assertEquals(List.of("joinNetwork"), web.mutations);
        assertTrue(web.payload.getBoolean("confirmed"));
        screen.click("重新加载");
        assertEquals("network", web.previousAction);
        assertEquals("enroll", web.action);
        assertEquals("catalog", web.payload.getString("action"));
        assertEquals(1, web.writes.size());
    }

    @Test public void reportMagnifierOnlyOpensTheOwnerDraft() throws Exception {
        screen.click("我的");
        screen.click("往来");
        screen.click("云岚文化");
        assertFalse(Screen.inDialog(dialog(), "综合调查报告"));
        screen.capture("contact-report", false, dialog());
        Screen.clickInDialog(dialog(), "综合调查报告");
        assertEquals("companyDossier", web.action);
        Screen.clickInDialog(dialog(), "查询综合调查报告");
        Screen.clickInDialog(dialog(), "取消");
        assertEquals("companyDossier", web.action);
        assertEquals("mock-c1", web.payload.getString("id"));
        assertEquals(1, web.payload.length());
        assertTrue(web.writes.isEmpty());
    }

    @Test public void readOnlyEntriesOmitTheFloatingAction() throws Exception {
        web.fixture.getJSONObject("entries").put("canWrite", false);
        screen.click("流水");
        assertFalse(screen.hasAction("记一笔业务"));
        assertTrue(web.writes.isEmpty());
    }

    @Test public void projectDockCompactsOnScrollAndRestoresOnBackscroll() throws Exception {
        var tasks = web.fixture.getJSONObject("project").getJSONArray("items");
        for (int i = 0; i < 10; i++) tasks.put(new JSONObject(tasks.getJSONObject(0).toString()).put("id", "task" + i));
        screen.click("项目");
        screen.click(PROJECT);
        ScrollView view = screen.first(ScrollView.class);
        assertTrue(view.getPaddingTop() >= host.dp(56));
        assertFalse(view.getClipToPadding());
        view.scrollTo(0, host.dp(190));
        idle();
        assertTrue(screen.hasAction("记业务"));
        assertTrue(screen.texts().contains("记业务"));
        assertFalse(screen.texts().contains("更多"));
        assertTrue(screen.hasAction("更多项目操作"));
        screen.capture("project-compact");
        view.scrollTo(0, 0);
        idle();
        assertTrue(screen.texts().contains("记业务"));
    }

    @Test @Config(qualifiers = "zh-rCN-w360dp-h740dp-night-xhdpi")
    public void night() throws Exception {
        screen.checkAmounts();
        web.fixture.getJSONObject("weather").put("condition", "rain").put("label", "小雨");
        addWeather();
        screen.capture("overview-night");
        screen.click("日历");
        assertTrue(screen.texts().contains("客户提案沟通"));
        screen.capture("calendar-night");
        screen.click("项目");
        screen.click(PROJECT);
        screen.capture("project-night");
    }

    @Test @Config(qualifiers = "zh-rCN-w960dp-h720dp-xhdpi")
    public void tablet() {
        screen.capture("overview-tablet");
        ViewGroup panel = (ViewGroup) screen.first(ScrollView.class).getChildAt(0);
        // The navigation rail and horizontal margins must not clip the month controls.
        assertTrue(panel.getWidth() > 0);
        assertTrue(panel.getChildAt(0).getRight() <= panel.getWidth() - panel.getPaddingRight());
        screen.click("项目");
        assertTrue(screen.texts().contains(PROJECT));
        screen.capture("projects-tablet");
    }

    @Test public void cancellation() {
        web.holdNext = "entries";
        screen.click("流水");
        assertEquals("entries", web.action);
        screen.click("项目");
        web.holdNext = null;
        idle();
        assertEquals("projects", web.action);
        assertTrue(screen.texts().contains(PROJECT));
        assertFalse(screen.texts().contains("银行手续费"));
    }

    private void checkEntryAction() {
        assertEquals("projectAction", web.action);
        assertEquals("entry", web.payload.optString("operation"));
        assertEquals("mock-p1", web.payload.optString("id"));
        assertEquals(2, web.payload.length());
        assertEquals(0, web.moduleOpens);
        assertFalse(screen.hasAction("页面帮助"));
        assertFalse(screen.hasAction("新建项目"));
        assertFalse(screen.hasAction("记业务"));
        assertTrue(screen.texts().contains("工作台"));
    }

    @Test public void projectActionsOpenExactlyOnceAndProtectDraft() {
        screen.click("项目");
        screen.click(PROJECT);
        screen.click("合同");
        assertEquals("projectContracts",web.action);
        assertEquals("mock-p1",web.payload.optString("id"));
        screen.capture("project-contracts");
        screen.click("春季品牌片拍摄合同");
        assertTrue(Screen.inDialog(dialog(),"HT-026"));
        Screen.clickInDialog(dialog(),"关闭");
        screen.click("返回");
        screen.click("记业务");
        checkEntryAction();
        web.draft = true;
        screen.click("返回");
        checkEntryAction();
        web.draft = false;
        screen.click("返回");
        assertEquals("project",web.action);
        screen.click("返回");
        assertEquals("projects",web.action);
        assertTrue(web.writes.isEmpty());
    }

    @Test public void projectNativeCreateAndEditProtectRevision() {
        screen.click("项目");
        screen.click("新建项目");
        assertEquals("projectForm",web.action);
        var form = dialog();
        submit(form);
        assertTrue(web.writes.isEmpty());
        title(form).setText("包装与视觉设计");
        Screen.clickInDialog(form,"取消");
        Screen.clickInDialog(dialog(),"继续填写");
        assertEquals("包装与视觉设计",title(form).getText().toString());
        submit(form);
        assertEquals(List.of("saveProject"),web.mutations);
        assertEquals("包装与视觉设计",web.writes.get(0).optString("name"));
        assertEquals("",web.writes.get(0).optString("id"));
        assertEquals(41,web.writes.get(0).optLong("revision"));
        assertFalse(web.writes.get(0).optString("requestId").isEmpty());
        assertEquals("projects",web.action);
        screen.click(PROJECT);
        screen.click("更多项目操作");
        Screen.clickInDialog(dialog(),"编辑");
        form = dialog();
        assertEquals(PROJECT,title(form).getText().toString());
        screen.capture("project-edit",false,form);
        title(form).setText("春季主视觉设计");
        submit(form);
        assertEquals(List.of("saveProject","saveProject"),web.mutations);
        var update = web.writes.get(1);
        assertEquals("mock-p1",update.optString("id"));
        assertEquals("mock-c1",update.optString("contactId"));
        assertEquals("98000",update.optString("contract"));
        assertEquals("62000",update.optString("budget"));
        assertEquals("6",update.optString("rate"));
        assertFalse(update.has("code") || update.has("status"));
        assertEquals("project",web.action);
        assertEquals(0,web.moduleOpens);
    }

    @Test public void projectConflictNeverReplaysAgainstNewerData() throws Exception {
        screen.click("项目");
        screen.click(PROJECT);
        screen.click("更多项目操作");
        Screen.clickInDialog(dialog(),"编辑");
        var form = dialog();
        title(form).setText("春季品牌视觉");
        web.failNext(409,"账套已更新");
        submit(form);
        submit(form);
        Screen.clickInDialog(dialog(),"保留草稿");
        assertEquals("春季品牌视觉",title(form).getText().toString());
        submit(form);
        Screen.clickInDialog(dialog(),"关闭并刷新");
        assertEquals(1,web.writes.size());
        assertEquals("project",web.action);
    }

    @Test public void projectPermissionFallback() throws Exception {
        web.fixture.getJSONObject("projects").remove("canCreate");
        var detail = web.fixture.getJSONObject("project");
        detail.put("canEdit", false).put("canContracts", false).put("canRecord", false).remove("canLifecycle");
        screen.click("项目");
        assertFalse(screen.hasAction("新建项目"));
        screen.click(PROJECT);
        for (String action : List.of("新建项目", "记业务", "更多项目操作", "合同", "全周期管理")) {
            assertFalse(action, screen.hasAction(action));
        }
        assertFalse(screen.hasAction("打开项目管理"));
        detail.put("canLifecycle", true);
        screen.click("刷新");
        web.failNext(403, "权限已变更");
        screen.click("全周期管理");
        assertEquals("lifecycle", web.action);
        assertTrue(screen.hasAction("当前账号无权查看"));
        screen.click("返回");
        assertTrue(screen.hasAction("项目详情"));
        assertEquals(0, web.moduleOpens);
    }

    @Test public void nativeLifecycleTaskCreateUndatedThenEdit() throws Exception {
        screen.click("项目");
        screen.click(PROJECT);
        screen.click("全周期管理");
        screen.click("新建任务");
        var form = dialog();
        submit(form);
        assertTrue(web.writes.isEmpty());
        title(form).setText("包装色彩校样");
        screen.capture("project-task",false,form);
        submit(form);
        assertEquals(List.of("saveTask"),web.mutations);
        var create = web.writes.get(0);
        assertEquals("包装色彩校样",create.getString("title"));
        assertEquals("",create.getString("id"));
        assertEquals("",create.getString("start"));
        assertEquals("custom",create.getString("phase"));
        assertEquals("mock-p1",create.getString("projectId"));
        assertEquals(41,create.getLong("revision"));
        screen.click("外景勘察与机位确认");
        Screen.clickInDialog(dialog(),"编辑任务");
        form = dialog();
        title(form).setText("确认外景");
        submit(form);
        assertEquals(List.of("saveTask","saveTask"),web.mutations);
        var edit = web.writes.get(1);
        assertEquals("t1",edit.getString("id"));
        assertEquals("滨江公园",edit.getString("location"));
        assertEquals("preproduction",edit.getString("phase"));
        assertEquals(0,web.moduleOpens);
    }

    @Test public void nativeLifecycleSchedulingAndCompletion() throws Exception {
        screen.click("项目");
        screen.click(PROJECT);
        screen.click("全周期管理");
        checkScreen("lifecycle","制片任务已完成 1 / 3");
        screen.click("待完成");
        assertFalse(screen.texts().contains("分镜脚本确认"));
        screen.click("外景勘察与机位确认");
        Screen.clickInDialog(dialog(),"调整排期");
        var form = dialog();
        Screen.clickInDialog(form,"暂占档期");
        submit(form);
        assertEquals("lifecycle",web.action);
        assertTrue(web.writes.get(0).getBoolean("tentative"));
        screen.click("外景勘察与机位确认");
        Screen.clickInDialog(dialog(),"登记完成");
        Screen.clickInDialog(dialog(),"确认完成");
        assertEquals(List.of("scheduleEvent","taskCompletion"),web.mutations);
        assertEquals("mock-p1",web.writes.get(1).getString("projectId"));
        assertEquals("t1",web.writes.get(1).getString("id"));
        assertTrue(web.writes.get(1).getBoolean("done"));
        assertEquals(41, web.writes.get(1).getInt("revision"));
        assertEquals("lifecycle",web.action);
        assertEquals(0,web.moduleOpens);
        screen.click("返回");
        assertEquals("project",web.action);
    }

    @Test public void projectGuideAndLocalFallback() throws Exception {
        screen.click("项目");
        screen.click(PROJECT);
        screen.click("页面帮助");
        var guide = dialog();
        assertEquals("guide", web.action);
        assertEquals(2, web.payload.length());
        assertEquals("project", web.payload.getString("topic"));
        assertFalse(web.payload.getBoolean("generate"));
        assertEquals(0, web.generated);
        assertFalse(Screen.inDialog(guide, "注意事项"));
        assertTrue(Screen.inDialog(guide,"关联当前项目"));
        Screen.clickInDialog(guide,"指引");
        assertTrue(Screen.inDialog(guide, "注意事项"));
        assertTrue(Screen.inDialog(guide, "生成 AI 建议"));
        screen.capture("help", false, guide);
        Screen.clickInDialog(guide, "关闭");
        web.failNext(503, "离线");
        screen.click("页面帮助");
        Screen.clickInDialog(dialog(),"指引");
        assertTrue(Screen.inDialog(dialog(), "当前显示本机提示。"));
        assertFalse(Screen.inDialog(dialog(), "生成 AI 建议"));
        Screen.clickInDialog(dialog(), "关闭");
        screen.click("返回");
        screen.click("我的");
        web.guideAvailable = false;
        screen.click("页面帮助");
        assertEquals("profile", web.payload.getString("topic"));
        Screen.clickInDialog(dialog(),"指引");
        assertFalse(Screen.inDialog(dialog(), "生成 AI 建议"));
        Screen.clickInDialog(dialog(), "关闭");
        screen.click("日历");
        screen.click("外景勘察与机位确认");
        var details = dialog();
        Screen.clickInDialog(details, "页面帮助");
        assertEquals("calendar", web.payload.getString("topic"));
        Screen.clickInDialog(dialog(), "关闭");
        assertTrue(details.isShowing());
        assertEquals(0, web.generated);
    }

    @Test public void guideDuringEventKeepsInputWhenGenerationFails() throws Exception {
        screen.click("日历");
        screen.click("添加个人日程");
        var form = dialog();
        title(form).setText("会前沟通");
        Screen.clickInDialog(form, "页面帮助");
        assertEquals("eventForm", web.payload.getString("topic"));
        assertFalse(web.payload.getBoolean("generate"));
        Screen.clickInDialog(dialog(),"指引");
        web.failNext(503, "暂时无法生成");
        Screen.clickInDialog(dialog(), "生成 AI 建议");
        assertEquals(2, web.payload.length());
        assertEquals("eventForm", web.payload.getString("topic"));
        assertTrue(web.payload.getBoolean("generate"));
        assertTrue(Screen.inDialog(dialog(), "注意事项"));
        assertTrue(Screen.inDialog(dialog(), "暂时无法生成，请稍后再试。"));
        Screen.clickInDialog(dialog(), "关闭");
        assertTrue(form.isShowing());
        assertEquals("会前沟通", title(form).getText().toString());
        assertTrue(web.writes.isEmpty());
    }

    @Test public void revealingOneAnswerDoesNotUnmaskTheNextOrSurviveReopening() throws Exception {
        screen.click("隐藏首页金额");
        screen.click("记线索");
        var form = dialog();
        Screen.clickInDialog(form,"页面帮助");
        var chat = dialog();
        title(chat).setText("演示制作费用 2000 元");
        Screen.clickInDialog(chat, "发送");idle();idle();
        assertFalse(Screen.inDialog(chat,"演示制作费用 2000 元"));
        Screen.clickInDialog(chat, "仅显示这条金额");
        assertTrue(Screen.inDialog(chat,"演示制作费用 2000 元"));
        title(chat).setText("提案费用 8000 元");
        Screen.clickInDialog(chat, "发送");idle();idle();
        assertFalse(Screen.inDialog(chat,"提案费用 8000 元"));
        assertTrue(Screen.inDialog(chat,"演示制作费用 2000 元"));
        Screen.clickInDialog(chat, "关闭");
        Screen.clickInDialog(form,"页面帮助");idle();
        var again=dialog();
        assertFalse(Screen.inDialog(again,"演示制作费用 2000 元"));
        var concealed=Screen.visible(again.getWindow().getDecorView()).stream()
                .filter(v->v instanceof android.widget.TextView txt && "仅显示这条金额".contentEquals(txt.getText())).toList();
        assertEquals(2,concealed.size());
        assertTrue(concealed.get(1).performClick());idle();
        assertFalse(Screen.inDialog(again,"演示制作费用 2000 元"));
        assertTrue(Screen.inDialog(again,"提案费用 8000 元"));
        Screen.clickInDialog(again,"隐藏这条金额");
        assertFalse(Screen.inDialog(again,"提案费用 8000 元"));
        assertEquals("guide",web.action);
        assertEquals("insight",web.previousAction);
    }

    @Test public void projectInsightsKeepScopeAndUseHighlightsOnlyWhenAvailable() throws Exception {
        screen.click("项目");
        screen.click(PROJECT);
        screen.click("页面帮助");
        var chat = dialog();
        String story = "项目正在制作，主视觉拍摄按计划推进。下一步和客户确认剪辑初版。";
        web.syntheticAnswer = new JSONObject().put("topic", "projects").put("scope", PROJECT)
                .put("period","2026-12").put("used","工作台核对 · 未调用外部模型")
                .put("cards",new org.json.JSONArray()).put("summary", story);
        Screen.clickInDialog(chat,"这个项目整体情况怎么样？"); idle();
        assertEquals("mock-p1",web.payload.getJSONObject("context").getString("projectId"));
        assertFalse(web.payload.has("analyze"));
        assertTrue(Screen.inDialog(chat,story));
        assertFalse(Screen.inDialog(chat,"查看原文"));
        screen.capture("insight-project",false,chat);
        String previous=web.payload.getString("id");
        web.syntheticAnswer = new JSONObject().put("topic","money").put("scope",PROJECT)
                .put("period","截至 2026-12-31").put("used","工作台核对 · 火山方舟 已回复（模拟）")
                .put("summary","按已签合同核对，部分回款尚未到账。开票前请核对合同条款和交付记录。")
                .put("analysis","建议先核对下一笔回款的约定日期，确认已开票记录是否完整。")
                .put("cards",new org.json.JSONArray()
                        .put(new JSONObject().put("kind","amount").put("label","已签合同待收").put("value","¥40,000.00").put("detail","按合同分别核对，已扣退款"))
                        .put(new JSONObject().put("kind","amount").put("label","合同开票差额").put("value","¥70,000.00").put("detail","合同金额减有效发票净额")))
                .put("lines",new org.json.JSONArray().put("有效开票净额 ¥50,000.00。"));
        title(chat).setText("回款还差多少，需要开票吗？帮我评估一下");
        Screen.clickInDialog(chat,"发送");idle();
        assertEquals(previous,web.payload.getString("previous"));
        assertEquals("mock-p1",web.payload.getJSONObject("context").getString("projectId"));
        assertTrue(Screen.inDialog(chat,"已签合同待收"));
        assertTrue(Screen.inDialog(chat,"¥70,000.00"));
        assertTrue(Screen.inDialog(chat,"工作台核对 · 火山方舟 已回复（模拟）"));
        screen.capture("insight-payment",false,chat);
        Screen.clickInDialog(chat,"查看原文");
        assertTrue(Screen.inDialog(chat,"有效开票净额 ¥50,000.00。"));
        assertFalse(Screen.inDialog(chat,"已签合同待收"));
        assertTrue(web.writes.isEmpty());
    }

    @Test public void insightStartsOnRequestAndDoesNotIncludeDraft() throws Exception {
        screen.click("记线索");
        var form = dialog();
        title(form).setText("未保存提案");
        Screen.clickInDialog(form, "页面帮助");
        var chat = dialog();
        assertEquals("guide", web.action);
        screen.capture("insight-welcome",false,chat);
        android.view.View root=chat.getWindow().getDecorView();
        ScrollView feed=root.findViewWithTag("insight-feed");
        android.view.View composer=root.findViewWithTag("insight-composer");
        assertTrue(feed.getParent()==composer.getParent());
        assertTrue(composer.getTop()>=feed.getBottom()&&feed.getHeight()>0);
        assertTrue("empty conversation composer must reach the safe lower edge",
                composer.getBottom()>=root.getHeight()*0.86);
        assertTrue(root.findViewWithTag("insight-query")==title(chat));
        title(chat).setText("明天有哪些安排");
        web.holdNext = "insight";
        Screen.clickInDialog(chat, "发送");
        assertEquals("insight", web.action);
        assertEquals("ask", web.payload.getString("action"));
        assertEquals("明天有哪些安排", web.payload.getString("text"));
        assertFalse(web.payload.toString().contains("未保存提案"));
        title(chat).setText("后天呢？");
        web.holdNext = null;
        idle();
        idle();
        assertTrue(Screen.inDialog(chat, "1月2日 · 周六"));
        assertEquals("后天呢？",title(chat).getText().toString());
        assertTrue(composer.getTop()>=feed.getBottom());
        assertTrue("messages cannot move the composer away from the lower edge",
                composer.getBottom()>=root.getHeight()*0.86);
        assertTrue(Screen.inDialog(chat,"工作台核对 · 火山方舟 已回复（经柏应中台）"));
        screen.capture("insight-cards", false, chat);
        var lastRequest = web.payload;
        Screen.clickInDialog(chat, "查看原文");
        assertTrue(Screen.inDialog(chat, "已核对两项安排"));
        screen.capture("insight-original", false, chat);
        Screen.clickInDialog(chat, "查看卡片");
        assertTrue(Screen.inDialog(chat, "1月2日 · 周六"));
        assertTrue(lastRequest == web.payload);
        assertTrue(Screen.inDialog(chat, "智能分析 · 供参考\n本周先确认提案日"));
        Screen.clickInDialog(chat, "清空");
        assertFalse(Screen.inDialog(chat, "已核对两项安排"));
        assertEquals("forget", web.payload.getString("action"));
        Screen.clickInDialog(chat, "设置");
        assertTrue(Screen.inDialog(chat, "请用主账号管理智能分析。当前账号按权限查数。"));
        Screen.clickInDialog(chat, "关闭");
        assertTrue(form.isShowing());
        assertEquals("未保存提案", title(form).getText().toString());
        assertTrue(web.writes.isEmpty());
    }

    private JSONObject nativeLead(boolean write) throws Exception {
        var page = web.fixture.getJSONObject("leads").put("studioActions", true).put("canPitch", true);
        var card = page.getJSONArray("items").getJSONObject(0).put("ref", "waiting").put("status", "待反馈");
        JSONObject lead = new JSONObject().put("id",card.getString("id")).put("title","新品视频拍摄")
                .put("status","open").put("phase","waiting").put("owner","林然").put("company","云岚文化")
                .put("expectedCents",800000).put("timeline",new org.json.JSONArray().put(new JSONObject()
                        .put("title","提交提案").put("stamp","2026-12-02").put("note","等待客户反馈")));
        web.fixture.put("leadDetail",new JSONObject().put("ok",true).put("canPitch",true).put("canWrite",write)
                .put("canMaintain",write).put("revision",41).put("lead",lead));
        web.fixture.put("leadChange",new JSONObject().put("ok",true));
        return lead;
    }

    @Test public void studioLeadStageOpensTimelineAndReviewKeepsProject() throws Exception {
        JSONObject lead = nativeLead(false);
        web.fixture.getJSONObject("project").put("canReview", true).put("canPitch", true);
        screen.click("线索池");
        screen.click("待反馈，查看推进时间线");
        assertEquals("leadDetail", web.action);
        assertEquals(lead.getString("id"), web.payload.getString("id"));
        assertTrue(screen.texts().contains("提交提案"));
        assertFalse(screen.hasAction("更新进展"));
        screen.capture("lead-timeline");
        screen.click("返回");
        screen.click("新品视频拍摄");
        assertEquals("leadDetail", web.action);
        assertTrue(screen.texts().contains("云岚文化"));
        assertFalse(screen.hasAction("转为商机"));
        screen.click("返回");
        screen.click("项目");
        screen.click(PROJECT);
        screen.click("更多项目操作");
        reviewFixture();
        Screen.clickInDialog(dialog(), "审查对方合同");
        assertEquals("contractReview",web.action);
        assertEquals("status", web.payload.getString("action"));
        assertEquals("mock-p1", web.payload.getString("projectId"));
        assertEquals(0,web.moduleOpens);
        assertTrue(web.writes.isEmpty());
    }

    private void reviewFixture() throws Exception {
        JSONObject status=new JSONObject().put("ready",true).put("source","合成服务").put("charge","成功一次 5 点")
                .put("proof","test-proof").put("total",1)
                .put("projects",new org.json.JSONArray().put(new JSONObject().put("id","mock-p1").put("name",PROJECT)))
                .put("recent",new org.json.JSONArray().put(new JSONObject().put("id","contract-1").put("name","示例模板")));
        web.fixture.put("contractReview",new JSONObject().put("ok",true).put("raw",status));
    }

    @Test public void nativeReviewOpensHistoryWithoutStartingAi() throws Exception {
        reviewFixture();
        web.fixture.getJSONObject("contracts").put("canReview",true);
        screen.click("我的");
        screen.click("合同");
        screen.click("审查对方合同");
        assertEquals("",web.payload.optString("projectId"));
        assertTrue(screen.texts().contains("合成服务 · 成功一次 5 点"));
        screen.capture("review-select");
        screen.click("选择来稿");
        host.onActivityResult(75, android.app.Activity.RESULT_CANCELED,null);
        idle();
        assertTrue(web.writes.isEmpty());
        JSONObject detail=new JSONObject().put("id","contract-1").put("pending",true).put("digest","old")
                .put("name","示例模板").put("slots",new org.json.JSONArray().put(new JSONObject().put("enabled",true).put("label","交付日期")))
                .put("review",new JSONObject().put("risks",new org.json.JSONArray().put(new JSONObject().put("title","核对交付范围").put("level","high"))));
        web.fixture.getJSONObject("contractReview").put("raw",detail);
        screen.click("查看审查结果");
        assertEquals("detail",web.payload.getString("action"));
        assertTrue(screen.texts().contains("核对交付范围"));
        assertTrue(web.writes.isEmpty());
        screen.capture("review-detail");
        screen.click("已对照原件核对条款、待填项与签章位置。");
        screen.click("确认模板可用");
        assertEquals(1,web.writes.size());
        assertEquals("confirm",web.writes.get(0).getString("action"));
        assertEquals("old",web.writes.get(0).getString("digest"));
        assertEquals(0,web.moduleOpens);
    }

    @Test public void nativeReviewDisabledServiceOffersHistoryOnly() throws Exception {
        reviewFixture();
        web.fixture.getJSONObject("contractReview").getJSONObject("raw").put("ready",false);
        web.fixture.getJSONObject("contracts").put("canReview",true);
        screen.click("我的");
        screen.click("合同");
        screen.click("审查对方合同");
        assertFalse(screen.hasAction("选择来稿"));
        assertFalse(screen.hasAction("来稿方 · 客户"));
        assertTrue(screen.hasAction("查看审查结果"));
        assertTrue(web.writes.isEmpty());
    }

    @Test public void nativeReviewRejectsOversizeAndStreamsAtLimit() throws Exception {
        reviewFixture();
        byte[] bytes = new byte[NativeReview.MAX+1];
        java.io.InputStream stream=new java.io.ByteArrayInputStream(bytes);
        org.junit.Assert.assertThrows(java.io.IOException.class,() -> NativeReview.encode(stream,"合同.docx"));
        System.arraycopy("%PDF-".getBytes(java.nio.charset.StandardCharsets.US_ASCII),0,bytes,0,5);
        org.junit.Assert.assertThrows(java.io.IOException.class,() -> NativeReview.encode(new java.io.ByteArrayInputStream(bytes),"合同.pdf"));
        String encoded=NativeReview.encode(new java.io.ByteArrayInputStream(bytes,0,NativeReview.MAX),"合同.pdf");
        assertEquals(16777216,encoded.length());
        var api=new NativeBridge(web,WorkspaceOrigin.parse("studio.example.org"),() -> true);
        api.review(NativeNetwork.map("action","start","confirmed",true),encoded,result -> assertTrue(result.optBoolean("ok")));
        idle();
        assertEquals(128,web.contractParts);
        assertEquals(16777216,web.contractBytes);
        assertTrue(web.payload.getBoolean("chunked"));
        assertEquals(web.contractBytes,web.payload.getInt("contentLength"));
        assertFalse(web.payload.has("content"));
        assertEquals(1,web.writes.size());
    }

    @Test public void nativeLeadStageRecordsTouchAndRefreshesHistory() throws Exception {
        var lead=nativeLead(true);
        var cards=web.fixture.getJSONObject("leads").getJSONArray("items");
        cards.getJSONObject(0).put("detail","确认演示稿与交付时间");
        cards.put(new JSONObject().put("kind","lead").put("id","l2").put("title","品牌主视觉")
                .put("detail","整理设计方向").put("ref","proposal").put("status","准备方案"));
        cards.put(new JSONObject().put("kind","lead").put("id","l3").put("title","冬季新品提案")
                .put("ref","lost").put("status","未中选"));
        screen.click("线索池");
        assertTrue(screen.hasAction("记录线索"));
        assertTrue(screen.hasAction("未中选，查看推进时间线"));
        screen.capture("leads-native");
        screen.click("待反馈，查看推进时间线");
        screen.click("更新进展");
        var dialog=dialog();
        title(dialog).setText("已提供演示稿");
        assertTrue(web.writes.isEmpty());
        Screen.clickInDialog(dialog,"确认记录跟进");
        assertEquals(1,web.writes.size());
        var change=web.writes.get(0);
        assertEquals(lead.getString("id"),change.getString("id"));
        assertEquals("touch_lead",change.getString("kind"));
        assertEquals("已提供演示稿",change.getString("note"));
        assertEquals("waiting",change.getString("phase"));
        assertEquals(41,change.getInt("revision"));
        assertEquals("leadDetail",web.action);
        assertEquals(0,web.moduleOpens);
    }

    @Test public void nativeLeadConversionRequiresConfirmationAndRevision() throws Exception {
        JSONObject lead = nativeLead(true);
        screen.click("线索池");
        screen.click("新品视频拍摄");
        screen.capture("lead-detail");
        screen.click("转为商机");
        assertTrue(web.writes.isEmpty());
        Screen.clickInDialog(dialog(),"确认转为商机");
        assertEquals(1,web.writes.size());
        JSONObject cmd = web.writes.get(0);
        assertEquals("convert_lead",cmd.getString("kind"));
        assertEquals(lead.getString("id"),cmd.getString("id"));
        assertEquals(41,cmd.getInt("revision"));
        assertEquals("云岚文化",cmd.getString("company"));
    }

    @Test public void nativePitchBoardAndSharedTimelineNeverOpenWeb() throws Exception {
        nativeLead(true);
        JSONObject item=new JSONObject().put("id","pitch-a").put("title","品牌主视觉").put("stage","waiting")
                .put("partner",true).put("spent",1000000).put("version",4).put("owner","100001")
                .put("mine",new JSONObject().put("share",600000).put("service",200000))
                .put("display",new JSONObject().put("events",new org.json.JSONArray().put(new JSONObject().put("title","已验收提案"))));
        JSONObject pitch=new JSONObject().put("code","100001").put("items",new org.json.JSONArray().put(item)).put("item",item);
        web.fixture.put("pitches",new JSONObject().put("ok",true).put("pitch",pitch));
        screen.click("线索池");
        screen.click("协作线索与共担");
        assertEquals("list",web.payload.optString("kind"));
        screen.capture("shared-leads");
        screen.click("待反馈，查看推进时间线");
        assertEquals("detail",web.payload.optString("kind"));
        assertEquals("network",web.payload.optString("audience"));
        assertTrue(screen.texts().contains("已验收提案"));
        screen.click("投入概况");
        assertTrue(screen.texts().contains("¥ 6,000.00"));
        assertTrue(screen.texts().contains("我方服务应收"));
        screen.capture("shared-pitch");
        assertEquals(0,web.moduleOpens);
        assertTrue(web.writes.isEmpty());
    }

    @Test public void nativePitchAgreementShowsSharesAndRequiresConsent() throws Exception {
        JSONObject lead = nativeLead(true);
        var fields = new org.json.JSONArray()
                .put(new JSONObject().put("key","title").put("kind","text").put("label","名称").put("value","品牌提案"))
                .put(new JSONObject().put("key","budgetCents").put("kind","amount").put("label","现金上限").put("value","10000"))
                .put(new JSONObject().put("key","people").put("kind","long").put("value","100002 10\n100003 30"))
                .put(new JSONObject().put("key","loss").put("kind","choice").put("label","未中选时").put("value","shared")
                        .put("options",new org.json.JSONArray().put(new JSONObject().put("value","shared").put("label","仍共担"))))
                .put(new JSONObject().put("key","confirmed").put("kind","check").put("label","按约定共担"));
        var form = new JSONObject().put("label","发起共担").put("kind","create").put("fields",fields);
        var pitch = new JSONObject().put("lead",lead).put("code","100001").put("forms",new org.json.JSONArray().put(form));
        web.fixture.put("pitches",new JSONObject().put("ok",true).put("pitch",pitch));
        web.fixture.put("pitchMembers",new JSONObject().put("ok",true).put("pitchMembers",new org.json.JSONArray()));
        screen.click("线索池");
        assertFalse(screen.hasAction("在工作台管理线索池"));
        screen.click("新品视频拍摄");
        screen.click("前期投入与协作");
        screen.click("协作网络");
        screen.click("发起共担");
        var modal = dialog();
        assertTrue(Screen.inDialog(modal,"中选时承担上限\n我方  60%  ¥ 6,000.00\n100002  10%  ¥ 1,000.00\n100003  30%  ¥ 3,000.00\n未中选或取消仍按比例共担已确认投入。"));
        Screen.clickInDialog(modal,"确认 · 发起共担");
        assertTrue(web.writes.isEmpty());
        Screen.clickInDialog(modal,"按约定共担");
        title(modal).setText("品牌提案更新");
        Screen.clickInDialog(modal,"确认 · 发起共担");
        assertTrue(web.writes.isEmpty());
        Screen.clickInDialog(modal,"按约定共担");
        Screen.clickInDialog(modal,"确认 · 发起共担");
        assertEquals(1,web.writes.size());
        var request=web.writes.get(0);
        assertEquals("network",request.getString("audience"));
        assertEquals("100001",request.getString("expectedCode"));
        assertEquals(lead.getString("id"),request.getString("leadId"));
        assertEquals("100002 10\n100003 30",request.getJSONObject("values").getString("people"));
        assertEquals("true",request.getJSONObject("values").getString("confirmed"));
        assertEquals(0,web.moduleOpens);
    }

    @Test public void nativePitchLimitsUseExactCents() {
        org.junit.Assert.assertArrayEquals(new long[]{600000,100000,300000},NativeLeadForm.limits(1000000,new int[]{6000,1000,3000}));
        org.junit.Assert.assertArrayEquals(new long[]{1,0},NativeLeadForm.limits(1,new int[]{5000,5000}));
    }

    @Test public void leadGuideDoesNotSendOrReplaceDraft() throws Exception {
        screen.click("记线索");
        var form = dialog();
        title(form).setText("仅留在本机的文字");
        Screen.clickInDialog(form, "页面帮助");
        assertEquals("guide", web.action);
        assertEquals("leadForm", web.payload.getString("topic"));
        assertEquals(2, web.payload.length());
        assertFalse(web.payload.getBoolean("generate"));
        assertEquals(0, web.generated);
        Screen.clickInDialog(dialog(),"指引");
        Screen.clickInDialog(dialog(), "生成 AI 建议");
        assertTrue(web.payload.getBoolean("generate"));
        assertEquals(2, web.payload.length());
        assertEquals("leadForm", web.payload.getString("topic"));
        assertEquals(1, web.generated);
        Screen.clickInDialog(dialog(), "关闭");
        assertTrue(form.isShowing());
        assertEquals("仅留在本机的文字", title(form).getText().toString());
        assertTrue(web.writes.isEmpty());
    }

    @Test @Config(qualifiers = "zh-rCN-w320dp-h740dp-xhdpi")
    public void narrowProjectActions() {
        float initial = org.robolectric.RuntimeEnvironment.getFontScale();
        try {
            org.robolectric.RuntimeEnvironment.setFontScale(1.65f);
            screen.click("项目");
            screen.click(PROJECT);
            screen.capture("project-large");
            screen.click("记业务");
            checkEntryAction();
        } finally {
            org.robolectric.RuntimeEnvironment.setFontScale(initial);
        }
    }

    @Test public void searchAndBackPreserveQuery() {
        screen.click("项目");
        EditText query = screen.first(EditText.class);
        query.setText("不存在的项目");
        idle();
        assertTrue(screen.texts().contains("没有匹配的记录"));
        query.setText("春季");
        idle();
        assertFalse(screen.texts().contains("麦田计划 · 新品发布会"));
        screen.click(PROJECT);
        assertEquals("project", web.action);
        screen.click("返回");
        assertEquals("projects", web.action);
        assertEquals("春季", screen.first(EditText.class).getText().toString());
        assertTrue(screen.texts().contains(PROJECT));
    }

    @Test public void permissionRefusalAndRecovery() throws Exception {
        web.failNext(403, "无权限");
        screen.click("项目");
        assertTrue(screen.texts().contains("当前账号无权查看"));
        assertFalse(screen.texts().contains(PROJECT));
        screen.click("刷新");
        assertTrue(screen.texts().contains(PROJECT));
    }

    @Test public void cachedCalendarSurvivesSlowNetworkAndExpiresOnPermissionLoss() throws Exception {
        screen.click("日历");
        screen.click("项目");
        web.holdNext = "calendar";
        screen.click("日历");
        assertTrue(screen.texts().contains("客户提案沟通"));
        assertTrue(screen.texts().contains("上次数据 · 正在更新"));
        web.failNext(503, "连接超时");
        web.holdNext = null;
        idle();
        assertTrue(screen.texts().contains("更新失败 · 正在显示上次数据，请刷新"));
        assertTrue(screen.texts().contains("客户提案沟通"));
        web.failNext(403, "已取消权限");
        screen.click("刷新");
        assertTrue(screen.texts().contains("当前账号无权查看"));
        assertFalse(screen.texts().contains("客户提案沟通"));
        web.holdNext = "calendar";
        screen.click("刷新");
        assertFalse(screen.texts().contains("客户提案沟通"));
    }

    @Test public void onlyVisibleRowsRequestCoverAndReuseItOnReturn() throws Exception {
        String file = "87654321-1234-1234-1234-123456789012";
        JSONObject row = web.fixture.getJSONObject("entries").getJSONArray("items").getJSONObject(0);
        row.put("previewId", file);
        web.fixture.put("thumbnail", new JSONObject().put("ok", true).put("previewKind", "text").put("text", "附件摘要"));
        screen.click("流水");
        var view = screen.first(ScrollView.class);
        view.getViewTreeObserver().dispatchOnPreDraw();
        idle();
        assertEquals("thumbnail", web.action);
        assertEquals(file, web.payload.getString("id"));
        assertTrue(screen.texts().contains("附件摘要"));
        screen.click("日历");
        screen.click("流水");
        screen.first(ScrollView.class).getViewTreeObserver().dispatchOnPreDraw();
        idle();
        assertEquals("entries", web.action);
        assertTrue(screen.texts().contains("附件摘要"));
        assertTrue(web.mutations.isEmpty());
    }

    @Test public void cachedOverviewIsReplacedOnSuccess() throws Exception {
        screen.click("项目");
        web.holdNext = "overview";
        screen.click("总览");
        assertTrue(screen.texts().contains("本月确认收入"));
        assertTrue(screen.texts().contains("上次数据 · 正在更新"));
        web.fixture.getJSONObject("overview").put("greeting", "更新后的问候");
        web.holdNext = null;
        idle();
        assertTrue(screen.texts().contains("更新后的问候"));
        assertFalse(screen.texts().contains("上次数据 · 正在更新"));
    }

    @Test public void calendarViewsCategoriesAndRealDaySelection() throws Exception {
        var today = WorkspaceDates.today();
        var other = today.withDayOfMonth(today.getDayOfMonth() == 15 ? 16 : 15);
        var events = web.fixture.getJSONObject("calendar").getJSONArray("items");
        events.put(new JSONObject().put("date", other.minusDays(1).toString()).put("end", other.plusDays(1).toString())
                .put("title", "跨日置景").put("kind", "task").put("busy", true));
        screen.click("日历");
        assertTrue(screen.hasAction(other.getYear() + "年" + WorkspaceDates.day(other) + "，1项日程"));
        screen.click(String.valueOf(other.getDayOfMonth()));
        assertTrue(screen.texts().contains("跨日置景"));
        screen.click("周视图");
        screen.click("今天");
        screen.capture("calendar-week");
        screen.click("下一周");
        assertFalse(screen.texts().contains("客户提案沟通"));
        screen.click("上一周");
        assertTrue(screen.texts().contains("客户提案沟通"));
        screen.click("列表视图");
        assertTrue(screen.texts().containsAll(List.of("本月日程", "客户提案沟通", "跨日置景")));
        screen.capture("calendar-list");
        screen.click("筛选日程类别，当前全部类别");
        var list = dialog().getListView();
        list.performItemClick(list.getChildAt(3), 3, 3);
        idle();
        assertFalse(screen.texts().contains("跨日置景"));
        assertTrue(screen.texts().contains("客户提案沟通"));
        screen.click("月视图");
        screen.click("下个月");
        screen.click("清除筛选");
        assertTrue(screen.hasAction("筛选日程类别，当前全部类别"));
        assertTrue(web.writes.isEmpty());
    }

    @Test public void calendarConflictAndPersonalEdit() throws Exception {
        var items = web.fixture.getJSONObject("calendar").getJSONArray("items");
        items.getJSONObject(1).put("fromTime","10:00");
        screen.click("日历");
        assertTrue(screen.texts().contains("同期有多项工作，请核对档期"));
        screen.click("客户提案沟通");
        Screen.clickInDialog(dialog(),"编辑日程");
        var editor = dialog();
        assertEquals("客户提案沟通", title(editor).getText().toString());
        title(editor).setText("客户返稿沟通");
        Screen.clickInDialog(editor,"已完成");
        submit(editor);
        assertEquals(List.of("changeEvent"), web.mutations);
        JSONObject change = web.writes.get(0);
        assertEquals("客户返稿沟通",change.getString("title"));
        assertEquals("10:00",change.getString("fromTime"));
        assertEquals(items.getJSONObject(1).getString("ref"),change.getString("id"));
        assertEquals(11,change.getInt("revision"));
        assertTrue(change.getBoolean("done"));
        assertEquals("calendar",web.action);
    }

    @Test public void calendarRemovalNeedsConfirmation() throws Exception {
        screen.click("日历");
        screen.click("客户提案沟通");
        Screen.clickInDialog(dialog(),"编辑日程");
        var editor = dialog();
        Screen.clickInDialog(editor,"移除日程");
        Screen.clickInDialog(dialog(),"保留日程");
        assertTrue(web.writes.isEmpty());
        Screen.clickInDialog(editor,"移除日程");
        Screen.clickInDialog(dialog(),"确认移除");
        assertEquals(List.of("changeEvent"),web.mutations);
        assertTrue(web.writes.get(0).getBoolean("confirmed"));
        assertTrue(web.writes.get(0).getBoolean("remove"));
        assertEquals("calendar",web.action);
    }

    @Test public void calendarNativeScheduleKeepsTaskRevision() throws Exception {
        JSONObject calendar = web.fixture.getJSONObject("calendar");
        calendar.put("studioActions",true).put("taskRevision",45)
                .put("participants",new org.json.JSONArray().put(new JSONObject().put("id","member1").put("name","林制片")));
        screen.click("日历");
        screen.click("排期");
        AlertDialog form = dialog();
        Screen.clickInDialog(form,"暂占档期");
        Screen.clickInDialog(form,"负责人 · 未指派");
        var list = dialog().getListView();
        list.performItemClick(list.getChildAt(1),1,1);
        idle();
        screen.capture("calendar-schedule",false,form);
        submit(form);
        assertEquals(List.of("scheduleEvent"), web.mutations);
        assertEquals(45,web.writes.get(0).getInt("revision"));
        assertTrue(web.writes.get(0).getBoolean("tentative"));
        assertEquals("member1",web.writes.get(0).getString("assigneeId"));
        assertEquals("calendar",web.action);
    }

    @Test public void calendarMonthNavigation() {
        screen.click("日历");
        assertTrue(screen.texts().contains("客户提案沟通"));
        screen.click("下个月");
        assertFalse(screen.texts().contains("客户提案沟通"));
        screen.click("今天");
        assertTrue(screen.texts().contains("客户提案沟通"));
    }

    private static EditText title(AlertDialog form) {
        return Screen.first(form.getWindow().getDecorView(), EditText.class);
    }

    private AlertDialog materialDialog() throws Exception {
        web.fixture.put("leadChange",new JSONObject().put("ok",true));
        screen.click("记线索");
        var dialog=dialog();
        idle();
        assertTrue(Screen.inDialog(dialog,"从客户材料开始"));
        Screen.clickInDialog(dialog,"输入聊天记录");
        title(dialog).setText("联系人：顾老师\n确认三月十六日复联");
        return dialog;
    }

    @Test public void recognizeThenAppendToTheReviewedLeadWithNoAutomaticWrite() throws Exception {
        var dialog=materialDialog();
        screen.capture("lead-material-input",false,dialog);
        Screen.clickInDialog(dialog,"提取可读文字");idle();
        assertEquals("leadIntake",web.action);
        assertFalse(web.payload.getBoolean("allowAI"));
        assertTrue(web.payload.getBoolean("confirmed"));
        assertTrue(web.writes.isEmpty());
        assertTrue(Screen.inDialog(dialog,"可能已有记录"));
        screen.capture("lead-material-match",false,dialog);
        Screen.clickInDialog(dialog,"追加跟进");
        Screen.clickInDialog(dialog,"填入空白项");
        Screen.clickInDialog(dialog,"采用推进阶段");
        assertTrue(web.writes.isEmpty());
        Screen.clickInDialog(dialog,"确认追加跟进");
        assertEquals(List.of("leadChange"),web.mutations);
        JSONObject write=web.writes.get(0);
        assertEquals("lead-sample",write.getString("id"));
        assertEquals("touch_lead",write.getString("kind"));
        assertEquals("顾老师",write.getString("person"));
        assertEquals("sample_studio",write.getString("contact"));
        assertEquals("提交春季提案",write.getString("note"));
        assertEquals("submitted",write.getString("phase"));
        assertEquals("2027-03-16",write.getString("followUpDate"));
        assertFalse(write.has("expectedCents"));
        assertFalse(write.has("text"));
        assertEquals(0,web.moduleOpens);
    }

    @Test public void returningToNewRestoresManualInputAndCancellingDropsLateRecognition() throws Exception {
        var form=materialDialog();
        web.holdNext="leadIntake";
        Screen.clickInDialog(form,"提取可读文字");
        Screen.clickInDialog(form,"停止处理");
        web.holdNext=null;
        idle();
        assertFalse(Screen.inDialog(form,"填入空白项"));
        Screen.clickInDialog(form,"提取可读文字");idle();
        Screen.clickInDialog(form,"填入空白项");
        Screen.clickInDialog(form,"追加跟进");
        Screen.clickInDialog(form,"返回新建线索");
        submit(form);
        assertEquals(List.of("createLead"),web.mutations);
        assertEquals("春季品牌提案",web.writes.get(0).getString("title"));
        assertEquals(2400000,web.writes.get(0).getInt("expectedCents"));
        assertEquals("微信",web.writes.get(0).getString("source"));
    }

    @Test public void sharedChatRemainsLocalUntilImportAndExplicitRead() throws Exception {
        var intent=new android.content.Intent(android.content.Intent.ACTION_SEND).putExtra(android.content.Intent.EXTRA_TEXT,"微信聊天");
        var input=LeadMedia.read(host,intent,true);
        LeadMedia.stage(input);
        try{
            screen.click("记线索");
            var form=dialog();
            idle();
            assertTrue(Screen.inDialog(form,"导入本次材料"));
            assertEquals("status",web.payload.getString("action"));
            Screen.clickInDialog(form,"导入本次材料");
            assertTrue(LeadMedia.pending()==null);
            assertTrue(Screen.inDialog(form,"微信聊天"));
            assertEquals("status",web.payload.getString("action"));
            Screen.clickInDialog(form,"提取可读文字");idle();
            assertEquals("微信聊天",web.payload.getString("text"));
            assertTrue(web.writes.isEmpty());
        }finally{LeadMedia.discard(input);}
    }

    @Test public void sharedIntakeRejectsPathsUrlsOversizedAndDuplicateFiles() throws Exception {
        for(String address:new String[]{"file:///tmp/brief.txt","https://example.invalid/brief","content://"+host.getPackageName()+".lead-camera/photo.jpg"}){
            var intent=new android.content.Intent(android.content.Intent.ACTION_SEND).putExtra(android.content.Intent.EXTRA_STREAM,android.net.Uri.parse(address));
            org.junit.Assert.assertThrows(java.io.IOException.class,()->LeadMedia.read(host,intent,true));
        }
        var selection=new LeadMedia.Selection();
        selection.add(new LeadMedia.Part("a.png",new byte[]{1,2}));
        selection.add(new LeadMedia.Part("b.png",new byte[]{1,2}));
        assertEquals(1,selection.parts.size());
        org.junit.Assert.assertThrows(java.io.IOException.class,()->selection.append("a".repeat(16001)));
        org.junit.Assert.assertThrows(java.io.IOException.class,()->LeadMedia.bounded(new java.io.ByteArrayInputStream(new byte[8388609])));
    }

    @Test public void submitLeadAndRefresh() {
        screen.click("线索池");
        screen.click("记录线索");
        AlertDialog form = dialog();
        submit(form);
        assertTrue(web.writes.isEmpty());
        title(form).setText("春日茶会剪辑");
        submit(form);
        assertEquals(List.of("createLead"), web.mutations);
        JSONObject request = web.writes.get(0);
        assertEquals("春日茶会剪辑", request.optString("title"));
        assertEquals(51, request.optLong("revision"));
        assertFalse(request.optString("requestId").isEmpty());
        assertEquals("leads", web.action);
    }

    private AlertDialog newEvent() {
        screen.click("日历");
        screen.click("添加个人日程");
        AlertDialog form = dialog();
        title(form).setText("剧本围读");
        return form;
    }

    @Test public void calendarCreateEvent() {
        submit(newEvent());
        assertEquals(List.of("createEvent"), web.mutations);
        JSONObject request = web.writes.get(0);
        assertEquals("剧本围读", request.optString("title"));
        assertEquals(11, request.optLong("revision"));
        assertTrue(request.optBoolean("busy"));
        assertEquals("calendar", web.action);
    }

    @Test public void timedCalendarEvent() {
        AlertDialog form = newEvent();
        CheckBox timed = Screen.first(form.getWindow().getDecorView(), CheckBox.class);
        timed.performClick();
        idle();
        submit(form);
        assertEquals(List.of("createEvent"), web.mutations);
        assertEquals("09:00", web.writes.get(0).optString("fromTime"));
        assertEquals("10:00", web.writes.get(0).optString("toTime"));
    }

    private AlertDialog overlappingEvent() throws Exception {
        AlertDialog form = newEvent();
        web.failNext(412, "该时段已有安排");
        submit(form);
        assertTrue(form.isShowing());
        assertEquals(List.of("createEvent"), web.mutations);
        assertFalse(web.writes.get(0).optBoolean("confirmOverlap"));
        return form;
    }

    @Test public void overlapRequiresConfirmation() throws Exception {
        AlertDialog form = overlappingEvent();
        AlertDialog warning = dialog();
        assertEquals("仍要安排", warning.getButton(AlertDialog.BUTTON_POSITIVE).getText().toString());
        submit(warning);
        assertFalse(form.isShowing());
        assertEquals(List.of("createEvent", "createEvent"), web.mutations);
        JSONObject first = web.writes.get(0);
        JSONObject confirmed = web.writes.get(1);
        assertTrue(confirmed.getBoolean("confirmOverlap"));
        assertEquals(first.length() + 1, confirmed.length());
        for (var keys = first.keys(); keys.hasNext();) {
            String key = keys.next();
            assertEquals(first.get(key), confirmed.get(key));
        }
        assertEquals("calendar", web.action);
    }

    @Test public void returnToEditAfterOverlap() throws Exception {
        AlertDialog form = overlappingEvent();
        var edit = dialog().getButton(AlertDialog.BUTTON_NEGATIVE);
        assertEquals("返回修改", edit.getText().toString());
        edit.performClick();
        idle();
        assertTrue(form.isShowing());
        assertTrue(title(form).isEnabled());
        assertEquals("剧本围读", title(form).getText().toString());
        assertEquals(1, web.writes.size());
        title(form).setText("修改后的安排");
        submit(form);
        assertEquals(2, web.writes.size());
        assertEquals("修改后的安排", web.writes.get(1).optString("title"));
        assertFalse(web.writes.get(1).optBoolean("confirmOverlap"));
    }

    @Test public void readOnlyCalendar() throws Exception {
        web.fixture.put("calendar", web.fixture.getJSONObject("readOnlyCalendar"));
        screen.click("日历");
        assertTrue(screen.texts().contains("客户提案沟通"));
        assertFalse(screen.hasAction("添加个人日程"));
        screen.click("客户提案沟通");
        assertFalse(Screen.inDialog(dialog(), "编辑日程"));
        assertTrue(web.writes.isEmpty());
    }

    private void checkConflictRefresh(AlertDialog form, String route, String action) throws Exception {
        String draft = title(form).getText().toString();
        web.failNext(409, "版本已更新");
        submit(form);
        assertEquals("刷新核对", form.getButton(AlertDialog.BUTTON_POSITIVE).getText().toString());
        web.fixture.getJSONObject(route).put("revision", 77);
        submit(form);
        assertEquals(route, web.action);
        assertEquals(List.of(action), web.mutations);
        assertTrue(form.isShowing());
        assertTrue(title(form).isEnabled());
        assertEquals(draft, title(form).getText().toString());
        submit(form);
        assertEquals(List.of(action, action), web.mutations);
        assertEquals(77, web.writes.get(1).getLong("revision"));
        assertEquals(draft, web.writes.get(1).getString("title"));
        assertFalse(form.isShowing());
    }

    @Test public void calendarConflictKeepsDraft() throws Exception {
        checkConflictRefresh(newEvent(), "calendar", "createEvent");
    }

    @Test public void leadConflictKeepsDraft() throws Exception {
        screen.click("线索池");
        screen.click("记录线索");
        AlertDialog form = dialog();
        title(form).setText("待确认的线索");
        checkConflictRefresh(form, "leads", "createLead");
    }

    @Test public void cancelEventRequiresDiscardConfirmation() {
        AlertDialog form = newEvent();
        form.getButton(AlertDialog.BUTTON_NEGATIVE).performClick();
        idle();
        var keep = dialog().getButton(AlertDialog.BUTTON_NEGATIVE);
        assertEquals("继续填写", keep.getText().toString());
        keep.performClick();
        idle();
        assertTrue(form.isShowing());
        assertEquals("剧本围读", title(form).getText().toString());
        form.getButton(AlertDialog.BUTTON_NEGATIVE).performClick();
        idle();
        submit(dialog());
        assertFalse(form.isShowing());
        assertTrue(web.writes.isEmpty());
    }

    @Test public void backFromLeadRequiresDiscardConfirmation() throws Exception {
        ShadowApplication.setEnableOnBackInvokedCallback(true);
        screen.click("线索池");
        screen.click("记录线索");
        AlertDialog form = dialog();
        title(form).setText("未保存的线索");
        // API 35 exposes the callback on the host window, without a physical back gesture.
        var dispatcher = form.getWindow().getDecorView().findOnBackInvokedDispatcher();
        var callback = (OnBackInvokedCallback) dispatcher.getClass().getMethod("getTopCallback").invoke(dispatcher);
        callback.onBackInvoked();
        idle();
        assertTrue(form.isShowing());
        assertEquals("放弃", dialog().getButton(AlertDialog.BUTTON_POSITIVE).getText().toString());
        submit(dialog());
        assertFalse(form.isShowing());
        assertTrue(web.writes.isEmpty());
    }

    private void toggleReminder(boolean done) {
        screen.click("税务提醒");
        screen.click(REMINDER);
        assertTrue(web.writes.isEmpty());
        submit(dialog());
        assertEquals(List.of("markTax"), web.mutations);
        assertEquals(41, web.writes.get(0).optLong("revision"));
        assertEquals(done, web.writes.get(0).optBoolean("done"));
        assertEquals("tax", web.action);
    }

    private static final String CALENDAR_SETTINGS = "提醒设置 · 已加入全局日历和待办";

    @Test public void taxCalendarSwitchKeepsSelectionAndNoOtherTaxChanges() throws Exception {
        screen.click("税务提醒");
        screen.click(CALENDAR_SETTINGS);
        AlertDialog settings = dialog();
        screen.capture("tax-settings", false, settings);
        Screen.clickInDialog(settings, "个税扣缴");
        Screen.clickInDialog(settings, "加入全局日历和待办");
        assertFalse(Screen.inDialog(settings, "个税扣缴"));
        assertTrue(web.writes.isEmpty());
        submit(settings);
        assertEquals(List.of("taxCalendar"), web.mutations);
        JSONObject saved = web.writes.get(0);
        assertEquals(41, saved.getLong("revision"));
        assertFalse(saved.getBoolean("enabled"));
        assertEquals("[\"vat\",\"pit\",\"yearend\"]", saved.getJSONArray("kinds").toString());
        assertEquals(4, saved.length());
        assertEquals("tax", web.action);
    }

    @Test public void taxCalendarRejectsEmptySelectionAndNeverReplaysConflict() throws Exception {
        screen.click("税务提醒");
        screen.click(CALENDAR_SETTINGS);
        AlertDialog settings = dialog();
        Screen.clickInDialog(settings, "增值税及附加");
        Screen.clickInDialog(settings, "年末凭证盘点");
        submit(settings);
        assertTrue(settings.isShowing());
        assertTrue(web.writes.isEmpty());
        Screen.clickInDialog(settings, "印花税");
        web.failNext(409, "请刷新核对");
        submit(settings);
        assertTrue(settings.isShowing());
        submit(settings);
        assertEquals(List.of("taxCalendar"), web.mutations);
        assertEquals("tax", web.action);
    }

    @Test public void taxCalendarReadOnlyAndOlderServersHaveNoWriteAction() throws Exception {
        JSONObject tax = web.fixture.getJSONObject("tax");
        tax.put("canWrite", false);
        screen.click("税务提醒");
        assertFalse(screen.hasAction(CALENDAR_SETTINGS));
        tax.put("canWrite", true);
        tax.remove("taxCalendar");
        screen.click("刷新");
        assertFalse(screen.hasAction(CALENDAR_SETTINGS));
        assertTrue(web.writes.isEmpty());
    }

    @Test public void taxTodoOpensOriginalReminderWithoutWriting() throws Exception {
        JSONObject todo = new JSONObject().put("kind", "tax").put("title", "待核实的税务事项")
                .put("ref", "tax1").put("date", "2027-01-03");
        web.fixture.getJSONObject("overview").getJSONArray("items").put(todo);
        screen.click("刷新");
        screen.click("只看税务");
        assertFalse(screen.texts().contains("外景交通费待补凭证"));
        screen.click("待核实的税务事项");
        assertEquals("tax", web.action);
        assertEquals("2027-01", web.payload.getString("month"));
        assertTrue(Screen.inDialog(dialog(), REMINDER));
        assertTrue(web.writes.isEmpty());
    }

    @Test public void markTaxAndRefresh() {
        toggleReminder(true);
    }

    @Test public void revokeTaxAndRefresh() throws Exception {
        web.fixture.getJSONObject("tax").getJSONArray("items").getJSONObject(0)
                .put("done", true).put("status", "已登记");
        toggleReminder(false);
    }

    @Test public void conflictNoReplay() throws Exception {
        screen.click("税务提醒");
        screen.click(REMINDER);
        web.failNext(409, "版本冲突");
        AlertDialog form = dialog();
        submit(form);
        assertTrue(form.isShowing());
        assertEquals("刷新核对", form.getButton(AlertDialog.BUTTON_POSITIVE).getText().toString());
        submit(form);
        assertEquals(List.of("markTax"), web.mutations);
        assertEquals("tax", web.action);
    }

    @Test public void overviewReceivableDetails() {
        screen.click(PROJECT);
        assertEquals("project", web.action);
        assertTrue(screen.texts().contains("实际成本"));
        screen.click("返回");
        assertEquals("overview", web.action);
    }

    @Test public void pendingFormPreventsLeaving() {
        assertFalse(screen.hasAction("进入完整工作台"));
        screen.click("我的");
        screen.click("打开完整工作台");
        web.draft = true;
        screen.click("日历");
        assertEquals("overview", web.action);
        web.draft = false;
        screen.click("日历");
        assertEquals("calendar", web.action);
    }
}
