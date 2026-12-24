package com.biin.workspace.android;

import android.app.AlertDialog;
import android.app.DatePickerDialog;
import android.app.Dialog;
import android.app.TimePickerDialog;
import android.os.Build;
import android.text.InputFilter;
import android.text.InputType;
import android.view.KeyEvent;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONObject;
import org.json.JSONArray;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

final class NativeEditor {
    private final MainActivity host;
    private final NativeWorkspace screens;
    private final NativeBridge bridge;
    private final Map<String, Object> values = new HashMap<>();
    private final Map<String, EditText> inputs = new HashMap<>();
    private final LocalDate day;
    private final TextView error;
    private CheckBox timed;
    private android.widget.Switch calendarSwitch;
    private final java.util.Set<String> initialKinds = new java.util.HashSet<>();
    private final java.util.List<CheckBox> kinds = new java.util.ArrayList<>();
    private Button startTime;
    private Button endTime;
    private AlertDialog form;
    private Dialog picker;
    private LinearLayout content;
    private ScrollView scroll;
    private String command;
    private boolean reload;
    private String saveLabel;
    private boolean refreshed;
    private LocalDate savedDay;

    NativeEditor(MainActivity host, NativeWorkspace screens, NativeBridge bridge, long revision, LocalDate day) {
        this.host = host;
        this.screens = screens;
        this.bridge = bridge;
        this.day = day;
        values.put("revision", revision);
        error = host.text("", 15, host.errorTone, false);
        error.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        error.setVisibility(View.GONE);
    }

    void show(String route, JSONObject reminder) {
        content = host.panel();
        AlertDialog.Builder builder = new AlertDialog.Builder(host);
        String submit;
        if (route.equals("taxCalendar")) {
            command = "taxCalendar";
            values.put("month", YearMonth.from(day).toString());
            content.addView(screens.helpHeading("提醒设置", "tax"));
            calendarSwitch = new android.widget.Switch(host);
            calendarSwitch.setText("加入全局日历和待办");
            calendarSwitch.setTextSize(16);
            calendarSwitch.setMinHeight(host.dp(48));
            calendarSwitch.setChecked(reminder.optBoolean("enabled"));
            calendarSwitch.setTag(calendarSwitch.isChecked());
            host.addBlock(content, calendarSwitch, 8, -2);
            host.addBlock(content, host.text("仅有财务查看权限的成员可见。关闭后保留选择，税务提醒和办理记录不变。", 14, host.muted, false), 8, -2);
            JSONArray options = reminder.optJSONArray("options"), selected = reminder.optJSONArray("kinds");
            for (int i = 0; selected != null && i < selected.length(); i++) initialKinds.add(selected.optString(i));
            for (int i = 0; options != null && i < options.length(); i++) {
                JSONObject item = options.optJSONObject(i);
                if (item == null) continue;
                String key = item.optString("value");
                CheckBox box = option(item.optString("label"), initialKinds.contains(key));
                box.setTag(key);
                box.setVisibility(calendarSwitch.isChecked() ? View.VISIBLE : View.GONE);
                kinds.add(box);
            }
            calendarSwitch.setOnCheckedChangeListener((button, checked) -> {
                for (CheckBox box : kinds) box.setVisibility(checked ? View.VISIBLE : View.GONE);
            });
            submit = "保存设置";
        } else if (route.equals("tax")) {
            command = "markTax";
            boolean done = reminder.optBoolean("done");
            content = screens.describe(reminder);
            values.put("id", reminder.optString("id"));
            values.put("done", !done);
            values.put("month", YearMonth.from(day).toString());
            host.addBlock(content, host.text("仅更新工作室的提醒状态，申报和缴款需在正式渠道办理。", 14, host.muted, false), 16, -2);
            submit = done ? "撤销登记" : "登记已办理";
        } else if (route.equals("leads")) {
            command = "createLead";
            content.addView(screens.helpHeading("记录线索", "leadForm"));
            values.put("requestId", UUID.randomUUID().toString());
            input("title", "线索内容（必填）", 160, false);
            input("company", "客户名称", 160, false);
            input("person", "联系人", 140, false);
            input("contact", "联系方式", 140, false);
            date("followUpDate", "下次跟进", "");
            input("notes", "需求备注", 2000, true);
            submit = "保存线索";
        } else {
            command = "createEvent";
            content.addView(screens.helpHeading("添加个人日程", "eventForm"));
            input("title", "日程名称（必填）", 96, false);
            date("start", "开始日期", day.toString());
            date("end", "结束日期", day.toString());
            timed = option("指定起止时间", false);
            LinearLayout clock = host.column();
            clock.setVisibility(View.GONE);
            content.addView(clock);
            startTime = time(clock, "开始时间", "09:00");
            endTime = time(clock, "结束时间", "10:00");
            timed.setOnCheckedChangeListener((button, checked) -> clock.setVisibility(checked ? View.VISIBLE : View.GONE));
            CheckBox busy = option("占用档期", true);
            input("note", "备注", 360, true);
            values.put("busy", true);
            busy.setOnCheckedChangeListener((button, checked) -> values.put("busy", checked));
            submit = "保存日程";
        }
        host.addBlock(content, error, 12, -2);
        scroll = screens.scrollable(content);
        saveLabel = submit;
        form = builder.setView(scroll).setNegativeButton("取消", null).setPositiveButton(submit, null).create();
        form.setCanceledOnTouchOutside(false);
        form.setOnDismissListener(ignored -> screens.editingEnded(reload || refreshed, savedDay));
        form.show();
        form.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> submit());
        form.getButton(AlertDialog.BUTTON_NEGATIVE).setOnClickListener(view -> closeDraft());
        if (Build.VERSION.SDK_INT >= 33) {
            form.getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_OVERLAY, this::closeDraft);
        } else {
            form.setOnKeyListener((dialog, code, event) -> {
                if (code != KeyEvent.KEYCODE_BACK) return false;
                if (event.getAction() == KeyEvent.ACTION_UP && !event.isCanceled()) closeDraft();
                return true;
            });
        }
    }

    private boolean edited() {
        if (calendarSwitch != null) {
            if (!calendarSwitch.getTag().equals(calendarSwitch.isChecked())) return true;
            for (CheckBox box : kinds) {
                if (box.isChecked() != initialKinds.contains(box.getTag())) return true;
            }
            return false;
        }
        for (EditText field : inputs.values()) if (field.length() != 0) return true;
        if (command.equals("createLead")) return !"".equals(values.get("followUpDate"));
        return command.equals("createEvent") && (timed.isChecked() || !Boolean.TRUE.equals(values.get("busy"))
                || !day.toString().equals(values.get("start")) || !day.toString().equals(values.get("end")));
    }

    private void closeDraft() {
        if (!form.getButton(AlertDialog.BUTTON_NEGATIVE).isEnabled()) return;
        if (!edited()) {
            form.dismiss();
            return;
        }
        picker = new AlertDialog.Builder(host).setTitle("放弃填写的内容？")
                .setNegativeButton("继续填写", null)
                .setPositiveButton("放弃", (dialog, which) -> form.dismiss()).show();
    }

    private CheckBox option(String label, boolean checked) {
        CheckBox box = new CheckBox(host);
        box.setText(label);
        box.setTextSize(16);
        box.setChecked(checked);
        box.setMinHeight(host.dp(48));
        host.addBlock(content, box, 4, -2);
        return box;
    }

    private void input(String key, String label, int limit, boolean multiline) {
        TextView caption = host.text(label, 14, host.muted, true);
        host.addBlock(content, caption, 14, -2);
        EditText field = new EditText(host);
        field.setId(View.generateViewId());
        caption.setLabelFor(field.getId());
        field.setSingleLine(!multiline);
        field.setInputType(InputType.TYPE_CLASS_TEXT | (multiline ? InputType.TYPE_TEXT_FLAG_MULTI_LINE : 0));
        field.setImeOptions(EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        field.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        field.setSaveEnabled(false);
        field.setTextSize(16);
        field.setMinHeight(host.dp(multiline ? 80 : 48));
        field.setFilters(new InputFilter[]{new InputFilter.LengthFilter(limit)});
        host.addBlock(content, field, 2, -2);
        inputs.put(key, field);
    }

    private void date(String name, String label, String value) {
        values.put(name, value);
        String unset = host.getString(R.string.unscheduled);
        Button choose = host.button(host.getString(R.string.date_field, label, value.isEmpty() ? unset : value), false);
        host.addBlock(content, choose, 10, -2);
        choose.setOnClickListener(button -> {
            String current = (String) values.get(name);
            LocalDate date = current.isEmpty() ? day : LocalDate.parse(current);
            DatePickerDialog calendar = new DatePickerDialog(host, (view, year, month, selected) -> {
                LocalDate result = LocalDate.of(year, month + 1, selected);
                if (!WorkspaceDates.valid(result)) {
                    host.notice("请选择 2000 至 2099 年之间的日期。");
                    return;
                }
                values.put(name, result.toString());
                choose.setText(host.getString(R.string.date_field, label, result));
            }, date.getYear(), date.getMonthValue() - 1, date.getDayOfMonth());
            if (name.equals("followUpDate")) {
                calendar.setButton(AlertDialog.BUTTON_NEUTRAL, "清除", (dialog, which) -> {
                    values.put(name, "");
                    choose.setText(host.getString(R.string.date_field, label, unset));
                });
            }
            picker = calendar;
            picker.show();
        });
    }

    private Button time(LinearLayout parent, String label, String initial) {
        Button choose = host.button(host.getString(R.string.date_field, label, initial), false);
        host.addBlock(parent, choose, 4, -2);
        choose.setTag(initial);
        choose.setOnClickListener(button -> {
            String value = (String) choose.getTag();
            picker = new TimePickerDialog(host, (view, hour, minute) -> {
                String selected = String.format(Locale.ROOT, "%02d:%02d", hour, minute);
                choose.setText(host.getString(R.string.date_field, label, selected));
                choose.setTag(selected);
            }, Integer.parseInt(value.substring(0, 2)), Integer.parseInt(value.substring(3)), true);
            picker.show();
        });
        return choose;
    }

    private void submit() {
        if (reload) {
            if (command.equals("markTax") || calendarSwitch != null) form.dismiss();
            else refreshDraft();
            return;
        }
        Map<String, Object> request = new HashMap<>(values);
        if (calendarSwitch != null) {
            if (!edited()) { form.dismiss(); return; }
            JSONArray selected = new JSONArray();
            for (CheckBox box : kinds) if (box.isChecked()) selected.put(box.getTag());
            if (calendarSwitch.isChecked() && selected.length() == 0) {
                warn("请至少选择一种提醒，或关闭加入全局日历和待办。");
                return;
            }
            request.put("enabled", calendarSwitch.isChecked());
            request.put("kinds", selected);
        }
        for (Map.Entry<String, EditText> field : inputs.entrySet()) {
            request.put(field.getKey(), field.getValue().getText().toString().trim());
        }
        if (inputs.containsKey("title") && request.get("title").equals("")) {
            inputs.get("title").setError("请填写必填内容");
            inputs.get("title").requestFocus();
            return;
        }
        if ("createEvent".equals(command)) {
            request.put("fromTime", timed.isChecked() ? startTime.getTag() : "");
            request.put("toTime", timed.isChecked() ? endTime.getTag() : "");
            String warning = WorkspaceDates.validateEvent(LocalDate.parse((String) request.get("start")),
                    LocalDate.parse((String) request.get("end")), (String) request.get("fromTime"),
                    (String) request.get("toTime"));
            if (!warning.isEmpty()) {
                warn(warning);
                return;
            }
        }
        send(request);
    }

    private void beginRequest(String message) {
        form.setCancelable(false);
        form.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(false);
        form.getButton(AlertDialog.BUTTON_NEGATIVE).setEnabled(false);
        enableInputs(false);
        error.setTextColor(host.accent);
        error.setText(message);
        error.setVisibility(View.VISIBLE);
    }

    private Button endRequest() {
        form.setCancelable(true);
        form.getButton(AlertDialog.BUTTON_NEGATIVE).setEnabled(true);
        Button positive = form.getButton(AlertDialog.BUTTON_POSITIVE);
        positive.setEnabled(true);
        return positive;
    }

    private void refreshDraft() {
        beginRequest("正在核对最新记录…");
        bridge.send(command.equals("createLead") ? "leads" : "calendar", new HashMap<>(), result -> {
            if (result != null && result.optInt("status") == 401) {
                host.signInAgain();
                return;
            }
            Button positive = endRequest();
            if (result == null || !result.optBoolean("ok") || !result.optBoolean("canWrite")
                    || result.optLong("revision", -1) < 0 || result.optJSONArray("items") == null) {
                warn("未能核对，请检查网络和账号权限后重试。");
                return;
            }
            values.put("revision", result.optLong("revision"));
            refreshed = true;
            reload = false;
            positive.setText(saveLabel);
            enableInputs(true);
            String title = inputs.get("title").getText().toString().trim();
            JSONArray items = result.optJSONArray("items");
            for (int i = 0; i < items.length(); i++) {
                JSONObject item = items.optJSONObject(i);
                if (item != null && title.equals(item.optString("title"))) {
                    warn("已有同名记录，请先确认是否重复。");
                    return;
                }
            }
            warn("已刷新。请核对填写内容后再保存。");
        });
    }

    private void send(Map<String, Object> request) {
        beginRequest("正在提交…");
        bridge.send(command, request, result -> {
            int status = result == null ? 0 : result.optInt("status");
            if (status == 401) {
                host.signInAgain();
                return;
            }
            if (result != null && result.optBoolean("ok")) {
                if (command.equals("createEvent")) savedDay = LocalDate.parse((String) request.get("start"));
                host.notice("已保存");
                reload = true;
                form.dismiss();
                return;
            }
            Button positive = endRequest();
            String message = result == null ? "未确认保存结果，请先刷新核对。" : result.optString("error");
            if (status == 412 && command.equals("createEvent")) {
                enableInputs(true);
                error.setVisibility(View.GONE);
                picker = new AlertDialog.Builder(host)
                        .setTitle("档期有重叠")
                        .setMessage(message)
                        .setNegativeButton("返回修改", null)
                        .setPositiveButton("仍要安排", (dialog, which) -> {
                            request.put("confirmOverlap", true);
                            send(request);
                        }).show();
                return;
            }
            if (status == 409 || status == 403 || status == 408 || status == 0 || status >= 500) {
                reload = true;
                positive.setText("刷新核对");
            } else {
                enableInputs(true);
            }
            warn(message);
        });
    }

    private void enableInputs(boolean enabled) {
        for (int i = 0; i < content.getChildCount(); i++) content.getChildAt(i).setEnabled(enabled);
        if (startTime != null) {
            startTime.setEnabled(enabled);
            endTime.setEnabled(enabled);
        }
    }

    private void warn(String message) {
        error.setTextColor(host.errorTone);
        error.setText(message);
        error.setVisibility(View.VISIBLE);
        scroll.post(() -> scroll.fullScroll(View.FOCUS_DOWN));
    }

    void dismiss() {
        if (picker != null) picker.dismiss();
        form.setOnDismissListener(null);
        form.dismiss();
    }
}
