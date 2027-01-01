package com.biin.workspace.android;

import android.app.AlertDialog;
import android.graphics.Color;
import android.os.Build;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.function.Consumer;
import java.util.function.Function;

/** All three views use the same permission-filtered snapshot. Changing dates never fetches or writes data. */
final class NativeCalendar {
    enum Mode { MONTH, WEEK, LIST }

    static final class State {
        Mode mode = Mode.MONTH;
        int category;
        boolean list() { return mode == Mode.LIST; }
    }

    private static final String[] KINDS = {"", "task", "order", "personal", "follow", "milestone", "tax"};
    private static final String[] LABELS = {"全部类别", "项目", "委托", "个人", "跟进", "节点", "税务"};
    private static final String[] DAYS = {"一", "二", "三", "四", "五", "六", "日"};
    private final MainActivity host;
    private final LocalDate day, first;
    private final State state;
    private final Consumer<LocalDate> select;
    private final List<JSONObject> agenda = new ArrayList<>(), undated = new ArrayList<>();
    private final List<List<JSONObject>> dots = new ArrayList<>();

    NativeCalendar(MainActivity host, State state, LocalDate day, JSONArray items, Consumer<LocalDate> select) {
        this.host = host;
        this.state = state;
        this.day = day;
        this.select = select;
        LocalDate month = day.withDayOfMonth(1);
        boolean week = state.mode == Mode.WEEK;
        LocalDate anchor = week ? day : month;
        first = anchor.minusDays(anchor.getDayOfWeek().getValue() - 1);
        int cells = state.list() ? 0 : week ? 7 : first.plusDays(35).getMonth() == day.getMonth() ? 42 : 35;
        List<String> dates = new ArrayList<>();
        for (int i = 0; i < cells; i++) {
            dots.add(new ArrayList<>());
            dates.add(first.plusDays(i).toString());
        }
        String start = (state.list() ? month : day).toString();
        String end = (state.list() ? day.withDayOfMonth(day.lengthOfMonth()) : day).toString();
        for (int i = 0; items != null && i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item == null || state.category != 0 && !item.optString("kind").equals(KINDS[state.category])) continue;
            String from = item.optString("date"), to = item.optString("end");
            if (from.isEmpty()) {
                if (item.optBoolean("editable")) undated.add(item);
                continue;
            }
            if (to.isEmpty()) to = from;
            if (from.compareTo(to) > 0) continue;
            if (from.compareTo(end) <= 0 && to.compareTo(start) >= 0) agenda.add(item);
            for (int index = 0; index < cells; index++) {
                String value = dates.get(index);
                if (from.compareTo(value) <= 0 && to.compareTo(value) >= 0) dots.get(index).add(item);
            }
        }
        agenda.sort(Comparator.comparing((JSONObject e) -> e.optString("date"))
                .thenComparing(e -> e.optString("fromTime")));
    }

    private boolean conflict() {
        String until = "";
        for (JSONObject item : agenda) {
            if (!item.optBoolean("busy", "占用档期".equals(item.optString("status")))) continue;
            String start = item.optString("fromTime"), end = item.optString("toTime");
            boolean allDay = start.isEmpty() || end.isEmpty() || !item.optString("date").equals(item.optString("end"));
            if (!until.isEmpty() && (allDay || until.compareTo(start) > 0)) return true;
            until = allDay ? "24:00" : end;
        }
        return false;
    }

    static int color(MainActivity host, JSONObject event) {
        return switch (event.optString("kind")) {
            case "order" -> host.getColor(R.color.calendar_shoot);
            case "milestone" -> host.getColor(R.color.calendar_delivery);
            case "tax" -> host.errorTone;
            case "follow" -> host.getColor(R.color.calendar_prep);
            case "task" -> switch (event.optString("phase")) {
                case "shoot" -> host.getColor(R.color.calendar_shoot);
                case "edit", "finish" -> host.getColor(R.color.calendar_post);
                case "preproduction" -> host.getColor(R.color.calendar_prep);
                case "delivery" -> host.getColor(R.color.calendar_delivery);
                default -> host.accent;
            };
            default -> host.accent;
        };
    }

    private LinearLayout line() {
        LinearLayout result = new LinearLayout(host);
        result.setGravity(Gravity.CENTER_VERTICAL);
        return result;
    }

    private void equal(LinearLayout line, View item) {
        line.addView(item, new LinearLayout.LayoutParams(0, -2, 1));
    }

    private Button button(String title, Runnable click) {
        Button b = host.button(title, false);
        b.setMinWidth(host.dp(44));
        b.setMinimumWidth(host.dp(44));
        b.setPadding(0, 0, 0, 0);
        b.setBackground(host.buttonBackground(Color.TRANSPARENT));
        b.setOnClickListener(v -> click.run());
        return b;
    }

    private void tab(LinearLayout bar, String label, Mode mode) {
        boolean active = state.mode == mode;
        LinearLayout tab = host.column();
        tab.setGravity(Gravity.CENTER);
        tab.setMinimumHeight(host.dp(48));
        tab.setBackground(host.buttonBackground(Color.TRANSPARENT));
        tab.setSelected(active);
        tab.setContentDescription(label + "视图");
        tab.setFocusable(true);
        tab.setOnClickListener(v -> { state.mode = mode; select.accept(day); });
        TextView caption = host.text(label, 16, active ? host.accent : host.muted, active);
        caption.setGravity(Gravity.CENTER);
        tab.addView(caption);
        View rule = new View(host);
        rule.setBackground(MainActivity.background(active ? host.accent : Color.TRANSPARENT, host.dp(2)));
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(host.dp(24), host.dp(3));
        p.topMargin = host.dp(6);
        tab.addView(rule, p);
        equal(bar, tab);
    }

    private View move(boolean forward) {
        boolean week = state.mode == Mode.WEEK;
        int offset = forward ? 1 : -1;
        LocalDate next = week ? day.plusWeeks(offset) : day.plusMonths(offset);
        View control = host.iconButton(forward ? R.drawable.ic_next : R.drawable.ic_previous,
                week ? (forward ? "下一周" : "上一周") : (forward ? "下个月" : "上个月"), () -> select.accept(next));
        control.setEnabled(WorkspaceDates.valid(next));
        if (!control.isEnabled()) control.setAlpha(.35f);
        return control;
    }

    private View cell(int index, LocalDate today) {
        LocalDate date = first.plusDays(index);
        boolean selected = day.equals(date), week = state.mode == Mode.WEEK;
        boolean inside = week || date.getMonth() == day.getMonth();
        List<JSONObject> events = dots.get(index);
        LinearLayout cell = host.column();
        cell.setGravity(Gravity.CENTER);
        cell.setMinimumHeight(host.dp(week ? 64 : 44));
        cell.setBackground(host.buttonBackground(selected ? host.accentContainer : Color.TRANSPARENT));
        cell.setSelected(selected);
        cell.setEnabled(WorkspaceDates.valid(date));
        cell.setFocusable(cell.isEnabled());
        cell.setOnClickListener(v -> select.accept(date));
        cell.setContentDescription(date.getYear() + "年" + WorkspaceDates.day(date) + "，" + events.size() +
                "项日程" + (today.equals(date) ? "，今天" : ""));
        if (week) {
            TextView weekday = host.text("周" + DAYS[index], 11, host.muted, false);
            weekday.setGravity(Gravity.CENTER);
            cell.addView(weekday);
        }
        TextView number = host.text(String.valueOf(date.getDayOfMonth()), 15,
                selected || today.equals(date) ? host.accent : inside ? host.text : host.muted, selected || today.equals(date));
        number.setGravity(Gravity.CENTER);
        number.setFontFeatureSettings("tnum");
        if (!inside) number.setAlpha(.65f);
        cell.addView(number);
        LinearLayout markers = line();
        markers.setMinimumHeight(host.dp(9));
        for (int i = 0; i < Math.min(events.size(), 3); i++) {
            View mark = new View(host);
            mark.setBackground(MainActivity.background(color(host, events.get(i)), host.dp(2)));
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(host.dp(4), host.dp(4));
            if (i > 0) params.setMarginStart(host.dp(3));
            markers.addView(mark, params);
        }
        if (events.size() > 3) markers.addView(host.text("+", 10, host.muted, true));
        cell.addView(markers, new LinearLayout.LayoutParams(-2, -2));
        return cell;
    }

    void draw(LinearLayout panel, Runnable choose, Consumer<AlertDialog> show, Runnable create,
              Function<JSONObject,View> row, int limit, Runnable more) {
        LinearLayout tabs = line();
        tab(tabs, "月", Mode.MONTH);
        tab(tabs, "周", Mode.WEEK);
        tab(tabs, "列表", Mode.LIST);
        if (create != null) {
            View plus = host.iconButton(R.drawable.ic_add, "添加个人日程", create);
            plus.setBackground(host.buttonBackground(host.accentContainer));
            tabs.addView(plus, host.dp(48), host.dp(48));
        }
        host.addBlock(panel, tabs, 0, -2);
        LinearLayout grid = host.column();
        grid.setBackground(MainActivity.background(host.surface, host.dp(18)));
        grid.setPadding(host.dp(5), host.dp(6), host.dp(5), host.dp(8));
        LinearLayout header = line();
        Button month = button(WorkspaceDates.month(day), choose);
        month.setTextColor(host.text);
        month.setTextSize(17);
        month.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        month.setPaddingRelative(host.dp(8), 0, 0, 0);
        month.setContentDescription("跳转日期，当前" + WorkspaceDates.month(day));
        equal(header, month);
        header.addView(button("今天", () -> select.accept(WorkspaceDates.today())));
        header.addView(move(false));
        header.addView(move(true));
        grid.addView(header);
        if (state.mode == Mode.MONTH) {
            LinearLayout week = line();
            for (String name : DAYS) {
                TextView label = host.text(name, 12, host.muted, false);
                label.setGravity(Gravity.CENTER);
                equal(week, label);
            }
            host.addBlock(grid, week, 0, 24);
        }
        LocalDate today = WorkspaceDates.today();
        for (int index = 0; index < dots.size(); index += 7) {
            LinearLayout cells = line();
            for (int i = index; i < index + 7; i++) equal(cells, cell(i, today));
            grid.addView(cells);
        }
        host.addBlock(panel, grid, 10, -2);
        LinearLayout bar = line(), labels = host.column();
        TextView title = host.text(state.list() ? "本月日程" : WorkspaceDates.day(day), 19, host.text, true);
        if (Build.VERSION.SDK_INT >= 28) title.setAccessibilityHeading(true);
        labels.addView(title);
        labels.addView(host.text(agenda.size() + " 项日程", 13, host.muted, false));
        equal(bar, labels);
        Button filter = button(state.category == 0 ? "全部" : LABELS[state.category], () -> show.accept(
                new AlertDialog.Builder(host).setTitle("筛选日程类别").setSingleChoiceItems(LABELS, state.category, (dialog, index) -> {
                    dialog.dismiss();
                    state.category = index;
                    select.accept(day);
                }).setNegativeButton("取消", null).create()));
        filter.setContentDescription("筛选日程类别，当前" + LABELS[state.category]);
        filter.setCompoundDrawablesRelativeWithIntrinsicBounds(R.drawable.ic_filter, 0, 0, 0);
        filter.setCompoundDrawableTintList(android.content.res.ColorStateList.valueOf(host.accent));
        filter.setCompoundDrawablePadding(host.dp(6));
        filter.setPadding(host.dp(12), 0, host.dp(12), 0);
        if (state.category != 0) filter.setBackground(host.buttonBackground(host.accentContainer));
        bar.addView(filter);
        host.addBlock(panel, bar, 16, -2);
        if (!state.list() && conflict()) host.addBlock(panel, host.text("同期有多项工作，请核对档期", 14, host.errorTone, true), 8, -2);
        if (agenda.isEmpty()) {
            TextView none = host.text((state.list() ? "本月" : "当天") + (state.category == 0 ? "暂无日程" : "没有该类别的日程"), 15, host.muted, false);
            none.setGravity(Gravity.CENTER);
            host.addBlock(panel, none, 20, -2);
            if (state.category != 0) host.addBlock(panel, button("清除筛选", () -> {
                state.category = 0; select.accept(day);
            }), 6, -2);
        } else group(panel, agenda, row, limit);
        if (!undated.isEmpty()) {
            host.addBlock(panel, host.text("日期待定", 17, host.text, true), 16, -2);
            group(panel, undated, row, limit);
        }
        if (agenda.size() > limit || undated.size() > limit)
            host.addBlock(panel, button("显示更多", more), 10, -2);
    }

    private void group(LinearLayout parent, List<JSONObject> items, Function<JSONObject,View> row, int limit) {
        LinearLayout group = host.column();
        group.setBackground(MainActivity.background(host.surface, host.dp(18)));
        for (int i = 0; i < Math.min(items.size(), limit); i++) {
            if (i != 0) {
                View line = new View(host);
                line.setBackgroundColor(host.getColor(R.color.home_rule));
                LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, 1);
                params.setMarginStart(host.dp(26));
                group.addView(line, params);
            }
            group.addView(row.apply(items.get(i)));
        }
        host.addBlock(parent, group, 10, -2);
    }
}
