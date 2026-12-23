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

    @Before public void launch() throws Exception {
        MainActivity host = Robolectric.buildActivity(MainActivity.class).setup().get();
        screen = new Screen(host);
        web = new SyntheticWebView(host);
        idle();
        assertEquals("overview", web.action);
        assertTrue(screen.texts().contains("营业收入"));
    }

    private void checkScreen(String route, String content) {
        assertEquals(route, web.action);
        assertTrue("Missing " + content + " on " + route, screen.texts().contains(content));
        screen.capture(route);
    }

    @Test public void dashboardAndTabs() {
        checkScreen("overview", "应收账款");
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
        screen.click("流水");
        checkScreen("entries", "银行手续费");
        screen.click("我的");
        assertTrue(screen.texts().contains("快速办理"));
        screen.capture("profile");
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

    @Test @Config(qualifiers = "zh-rCN-w360dp-h740dp-night-xhdpi")
    public void night() {
        screen.capture("overview-night");
        screen.click("日历");
        assertTrue(screen.texts().contains("客户提案沟通"));
        screen.capture("calendar-night");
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
        assertFalse(screen.texts().contains("添加个人日程"));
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
        screen.click("进入完整工作台");
        web.draft = true;
        screen.click("日历");
        assertEquals("overview", web.action);
        web.draft = false;
        screen.click("日历");
        assertEquals("calendar", web.action);
    }
}
