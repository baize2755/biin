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
    private JSONObject original;
    private JSONObject task;
    private JSONObject project;
    private JSONArray people;
    private String projectId;
    void taskContext(String project, JSONArray value) { projectId = project; people = value; }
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
        } else if (route.equals("saveTask")) {
            command = route;
            task = reminder;
            String ref = task.optString("ref");
            values.put("id",ref);
            values.put("projectId",projectId);
            values.put("requestId",UUID.randomUUID().toString());
            content.addView(screens.helpHeading(ref.isEmpty() ? "新建任务" : "编辑任务", "lifecycle"));
            input("title","任务名称（必填）",240,false);
            inputs.get("title").setText(task.optString("title"));
            choosePhase();
            input("location","地点",Math.max(240,task.optString("location").length()),false);
            inputs.get("location").setText(task.optString("location"));
            host.addBlock(content,host.text("日期可暂不填。只选一天时，当天开始并结束。",14,host.muted,false),14,-2);
            date("start","开始日期",task.optString("date"));
            date("end","结束日期",task.optString("end"));
            submit = "保存任务";
        } else if (route.equals("taskCompletion")) {
            command = route;
            task = reminder;
            boolean done = !task.optBoolean("done");
            values.put("id", task.optString("ref"));
            values.put("projectId", projectId);
            values.put("requestId", UUID.randomUUID().toString());
            values.put("confirmed", true);
            values.put("done", done);
            content.addView(screens.helpHeading(done ? "登记任务完成" : "撤销任务完成", "lifecycle"));
            host.addBlock(content, host.text(task.optString("title"), 18, host.text, true), 14, -2);
            if (done) date("actualDate", "实际完成日", WorkspaceDates.today().toString());
            else values.put("actualDate", "");
            host.addBlock(content, host.text(done ? "请核对实际完成日，完成后会释放此任务占用的档期。"
                    : "撤销将清空实际完成日，原计划日期保留。", 14, host.muted, false), 8, -2);
            submit = done ? "确认完成" : "确认撤销";
        } else if (route.equals("scheduleEvent")) {
            command = "scheduleEvent";
            task = reminder;
            values.put("id", task.optString("id"));
            content.addView(screens.helpHeading("项目排期", "calendar"));
            host.addBlock(content, host.text(task.optString("title"), 18, host.text, true), 14, -2);
            host.addBlock(content, host.text("只调整这一个节点，其他排期保持不变。", 14, host.muted, false), 4, -2);
            date("start", "开始日期", task.optString("date").isEmpty() ? day.toString() : task.optString("date"));
            date("end", "结束日期", task.optString("end").isEmpty() ? day.toString() : task.optString("end"));
            if (people != null && people.length() > 0) chooseMember();
            CheckBox tentative = option("暂占档期", task.optBoolean("tentative"));
            values.put("tentative", tentative.isChecked());
            tentative.setOnCheckedChangeListener((button, checked) -> values.put("tentative", checked));
            submit = "保存排期";
        } else if (route.equals("projectForm")) {
            command = "saveProject";
            project = reminder;
            String id = project.optString("id");
            values.put("id", id);
            values.put("requestId", UUID.randomUUID().toString());
            values.put("contactId", project.optString("contactId"));
            content.addView(screens.helpHeading(id.isEmpty() ? "新建项目" : "编辑项目", "projectForm"));
            String info = id.isEmpty() ? "保存后自动分配项目编号" : "项目编号  " + project.optString("code");
            host.addBlock(content, host.text(info, 14, host.muted, false), 8, -2);
            input("name", "项目名称（必填）", Math.max(160,project.optString("name").length()), false);
            inputs.get("name").setText(project.optString("name"));
            projectContacts(project.optJSONArray("contacts"));
            projectNumber("contract","原项目合同含税额（元）");
            projectNumber("budget","制作预算（元）");
            projectNumber("rate","合同税率（%）");
            submit = id.isEmpty() ? "新建项目" : "保存修改";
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
            original = reminder;
            command = original == null ? "createEvent" : "changeEvent";
            content.addView(screens.helpHeading(original == null ? "添加个人日程" : "编辑个人日程", "eventForm"));
            input("title", "日程名称（必填）", 96, false);
            date("start", "开始日期", original == null ? day.toString() : original.optString("date"));
            date("end", "结束日期", original == null ? day.toString() : original.optString("end"));
            boolean hasTime = original != null && !original.optString("fromTime").isEmpty();
            timed = option("指定起止时间", hasTime);
            LinearLayout clock = host.column();
            clock.setVisibility(hasTime ? View.VISIBLE : View.GONE);
            content.addView(clock);
            startTime = time(clock, "开始时间", hasTime ? original.optString("fromTime") : "09:00");
            endTime = time(clock, "结束时间", hasTime ? original.optString("toTime") : "10:00");
            timed.setOnCheckedChangeListener((button, checked) -> clock.setVisibility(checked ? View.VISIBLE : View.GONE));
            CheckBox busy = option("占用档期", original == null || original.optBoolean("reserve", true));
            input("note", "备注", 360, true);
            values.put("busy", busy.isChecked());
            busy.setOnCheckedChangeListener((button, checked) -> values.put("busy", checked));
            if (original != null) {
                values.put("id", original.optString("ref"));
                values.put("done", original.optBoolean("done"));
                for (String key : inputs.keySet()) inputs.get(key).setText(original.optString(key));
                CheckBox done = option("已完成", original.optBoolean("done"));
                done.setOnCheckedChangeListener((button, checked) -> values.put("done", checked));
                Button remove = host.button("移除日程", false);
                remove.setTextColor(host.errorTone);
                remove.setOnClickListener(v -> confirmRemove());
                host.addBlock(content, remove, 12, -2);
            }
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

    private void projectNumber(String key, String label) {
        String value = project.optString(key);
        input(key, label, Math.max(16,value.length()), false);
        EditText field = inputs.get(key);
        field.setInputType(InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL);
        field.setHint(key.equals("rate") ? "按合同填写" : "0.00");
        field.setText(value);
    }

    private void projectContacts(JSONArray contacts) {
        String[] labels = new String[contacts.length()+1];
        labels[0] = "暂不关联";
        int current = project.optString("contactId").isEmpty() ? 0 : -1;
        for (int i = 1; i < labels.length; i++) {
            JSONObject contact = contacts.optJSONObject(i-1);
            if (contact == null) return;
            labels[i] = contact.optString("name");
            if (contact.optString("id").equals(values.get("contactId"))) current = i;
        }
        String prefix = "客户 / 代理 · ";
        Button selection = host.button(prefix + (current < 0 ? "保留原客户" : labels[current]), false);
        selection.setTag(current);
        selection.setOnClickListener(v -> picker = new AlertDialog.Builder(host).setTitle("选择客户或代理")
                .setSingleChoiceItems(labels, (int)selection.getTag(), (dialog, selected) -> {
                    selection.setTag(selected);
                    selection.setText(prefix + labels[selected]);
                    values.put("contactId", selected == 0 ? "" : contacts.optJSONObject(selected-1).optString("id"));
                    dialog.dismiss();
                }).setNegativeButton("取消", null).show());
        host.addBlock(content, selection, 12, -2);
    }

    private void choosePhase() {
        String[] keys = {"creative","preproduction","shoot","edit","finish","delivery","custom"};
        String[] names = {"创意脚本","前期筹备","拍摄","剪辑","后期制作","交付","其他制作"};
        int current = keys.length-1;
        for (int index=0; index < keys.length; index++)
            if (keys[index].equals(task.optString("phase"))) current = index;
        values.put("phase",keys[current]);
        Button phase = host.button("阶段 · " + names[current],false);
        phase.setTag(current);
        phase.setOnClickListener(v -> picker = new AlertDialog.Builder(host).setTitle("选择制作阶段")
                .setSingleChoiceItems(names,(int)phase.getTag(),(dialog, selected) -> {
                    phase.setTag(selected);
                    phase.setText("阶段 · " + names[selected]);
                    values.put("phase",keys[selected]);
                    dialog.dismiss();
                }).setNegativeButton("取消",null).show());
        host.addBlock(content,phase,10,-2);
    }

    private void chooseMember() {
        String[] names = new String[people.length() + 1], ids = new String[names.length];
        ids[0] = "";
        names[0] = "未指派";
        String assignee = task.optString("assigneeId");
        int selected = assignee.isEmpty() ? 0 : -1;
        for (int i = 1; i < names.length; i++) {
            JSONObject person = people.optJSONObject(i - 1);
            if (person == null) return;
            names[i] = person.optString("name");
            ids[i] = person.optString("id");
            if (assignee.equals(ids[i])) selected = i;
        }
        Button member = host.button("负责人 · " + (selected < 0 ? "保留原负责人" : names[selected]), false);
        member.setTag(selected);
        member.setOnClickListener(v -> picker = new AlertDialog.Builder(host).setTitle("选择负责人")
                .setSingleChoiceItems(names, (int)member.getTag(), (dialog, option) -> {
                    member.setText("负责人 · " + names[option]);
                    member.setTag(option);
                    values.put("assigneeId", ids[option]);
                    dialog.dismiss();
                }).setNegativeButton("取消", null).show());
        host.addBlock(content, member, 10, -2);
    }

    private boolean edited() {
        if (project != null) {
            for (Map.Entry<String, EditText> field : inputs.entrySet()) {
                if (!project.optString(field.getKey()).contentEquals(field.getValue().getText())) return true;
            }
            return !project.optString("contactId").equals(values.get("contactId"));
        }
        if (command.equals("saveTask")) {
            return !task.optString("title").contentEquals(inputs.get("title").getText())
                    || !task.optString("location").contentEquals(inputs.get("location").getText())
                    || !task.optString("phase","custom").equals(values.get("phase"))
                    || !task.optString("date").equals(values.get("start")) || !task.optString("end").equals(values.get("end"));
        }
        if (command.equals("taskCompletion")) return Boolean.TRUE.equals(values.get("done"))
                && !WorkspaceDates.today().toString().equals(values.get("actualDate"));
        if (task != null) {
            return !task.optString("date").equals(values.get("start")) || !task.optString("end").equals(values.get("end"))
                    || task.optBoolean("tentative") != (boolean) values.get("tentative")
                    || values.containsKey("assigneeId") && !task.optString("assigneeId").equals(values.get("assigneeId"));
        }
        if (calendarSwitch != null) {
            if (!calendarSwitch.getTag().equals(calendarSwitch.isChecked())) return true;
            for (CheckBox box : kinds) {
                if (box.isChecked() != initialKinds.contains(box.getTag())) return true;
            }
            return false;
        }
        if (original != null) {
            return !original.optString("title").contentEquals(inputs.get("title").getText())
                    || !original.optString("note").contentEquals(inputs.get("note").getText())
                    || !original.optString("date").equals(values.get("start"))
                    || !original.optString("end").equals(values.get("end"))
                    || !original.optString("fromTime").equals(timed.isChecked() ? startTime.getTag() : "")
                    || !original.optString("toTime").equals(timed.isChecked() ? endTime.getTag() : "")
                    || original.optBoolean("reserve", true) != (boolean) values.get("busy")
                    || original.optBoolean("done") != (boolean) values.get("done");
        }
        for (EditText field : inputs.values()) if (field.length() != 0) return true;
        if (command.equals("createLead")) return !"".equals(values.get("followUpDate"));
        return command.equals("createEvent") && (timed.isChecked() || !Boolean.TRUE.equals(values.get("busy"))
                || !day.toString().equals(values.get("start")) || !day.toString().equals(values.get("end")));
    }

    private void confirmRemove() {
        if (original == null || reload) return;
        picker = new AlertDialog.Builder(host).setTitle("移除这项个人日程？")
                .setMessage("「" + original.optString("title") + "」将从工作日历中移除，未保存的修改也会丢失。")
                .setNegativeButton("保留日程", null)
                .setPositiveButton("确认移除", (dialog, which) -> {
                    Map<String, Object> remove = new HashMap<>();
                    remove.put("revision", values.get("revision"));
                    remove.put("id", values.get("id"));
                    remove.put("remove", true);
                    remove.put("confirmed", true);
                    send(remove);
                }).show();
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
            if (name.equals("followUpDate") || command.equals("saveTask")) {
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
            else if (task != null || project != null) {
                picker = new AlertDialog.Builder(host).setTitle(project != null ? "关闭并刷新项目资料？" : "关闭并刷新项目排期？")
                        .setMessage("请先核对最新记录。关闭后本次修改不会保留。")
                        .setNegativeButton("保留草稿", null).setPositiveButton("关闭并刷新", (dialog, which) -> form.dismiss()).show();
            }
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
        if (project != null) {
            if (request.get("name").equals("")) {
                inputs.get("name").setError("请输入项目名称");
                inputs.get("name").requestFocus();
                return;
            }
            if (!edited()) { form.dismiss(); return; }
        }
        if (inputs.containsKey("title") && request.get("title").equals("")) {
            inputs.get("title").setError("请填写必填内容");
            inputs.get("title").requestFocus();
            return;
        }
        if (command.equals("saveTask") && !edited()) { form.dismiss(); return; }
        if (timed != null || command.equals("scheduleEvent")) {
            if (task != null && !edited()) { form.dismiss(); return; }
            if (timed != null) {
                request.put("fromTime", timed.isChecked() ? startTime.getTag() : "");
                request.put("toTime", timed.isChecked() ? endTime.getTag() : "");
            }
            String warning = WorkspaceDates.validateEvent(LocalDate.parse((String) request.get("start")),
                    LocalDate.parse((String) request.get("end")), (String) request.getOrDefault("fromTime", ""),
                    (String) request.getOrDefault("toTime", ""));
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
            if (original != null) {
                // Never overwrite a concurrent edit by silently attaching a newer revision to this draft.
                JSONObject target = null;
                JSONArray entries = result.optJSONArray("items");
                for (int i = 0; i < entries.length(); i++) {
                    JSONObject entry = entries.optJSONObject(i);
                    if (entry != null && "personal".equals(entry.optString("kind"))
                            && original.optString("ref").equals(entry.optString("ref"))) target = entry;
                }
                if (target == null || !target.optBoolean("editable") || !sameEvent(target)) {
                    warn("原日程已变更或移除。草稿已保留，请复制所需内容，再关闭并核对最新日程。");
                    enableInputs(true);
                    return;
                }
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
                if (item != null && title.equals(item.optString("title"))
                        && (original == null || !item.optString("ref").equals(original.optString("ref")))) {
                    warn("已有同名记录，请先确认是否重复。");
                    return;
                }
            }
            warn("已刷新。请核对填写内容后再保存。");
        });
    }

    private boolean sameEvent(JSONObject item) {
        for (String field : new String[]{"title","note","date","end","fromTime","toTime","done","reserve"}) {
            if (!original.optString(field).equals(item.optString(field))) return false;
        }
        return true;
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
                if ((timed != null || command.equals("scheduleEvent")) && request.containsKey("start")) savedDay = LocalDate.parse((String) request.get("start"));
                host.notice(Boolean.TRUE.equals(request.get("remove")) ? "已移除日程" : "已保存");
                reload = true;
                form.dismiss();
                return;
            }
            Button positive = endRequest();
            String message = result == null ? "未确认保存结果，请先刷新核对。" : result.optString("error");
            if (status == 412 && (timed != null || task != null)) {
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
