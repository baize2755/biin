package com.biin.workspace.android;

import android.graphics.Color;
import android.os.Build;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

/** Project-scoped timeline. Production tasks and contractual milestones keep independent status. */
final class NativeLifecycle {
    private final MainActivity host;

    NativeLifecycle(MainActivity host) { this.host = host; }

    private LinearLayout line() {
        LinearLayout layout = new LinearLayout(host);
        layout.setGravity(Gravity.CENTER_VERTICAL);
        return layout;
    }

    private TextView heading(String name, int size) {
        TextView label = host.text(name, size, host.text, true);
        if (Build.VERSION.SDK_INT >= 28) label.setAccessibilityHeading(true);
        return label;
    }

    void draw(LinearLayout panel, JSONObject data, String group, Consumer<String> select, Consumer<JSONObject> open,
              int limit, Runnable more) {
        JSONArray items = data.optJSONArray("items");
        Map<String, List<JSONObject>> groups = new LinkedHashMap<>();
        for (String phase : new String[]{"创意脚本", "前期筹备", "拍摄", "剪辑", "后期制作", "交付", "其他制作", "履约节点"})
            groups.put(phase, new ArrayList<>());
        int total = 0, done = 0, count = 0;
        for (int index = 0; items != null && index < items.length(); index++) {
            JSONObject row = items.optJSONObject(index);
            if (row == null) continue;
            boolean task = "task".equals(row.optString("kind"));
            if (task) {
                total++;
                if (row.optBoolean("done")) done++;
            }
            if (group.equals("待完成") && row.optBoolean("done") || group.equals("履约节点") && task) continue;
            String label = task ? row.optString("subtitle") : "履约节点";
            groups.getOrDefault(label, groups.get("其他制作")).add(row);
            count++;
        }
        LinearLayout summary = host.column();
        int inset = host.dp(18);
        summary.setPadding(inset, inset, inset, inset);
        summary.setBackground(host.glass());
        summary.addView(heading(data.optString("title"), 22));
        host.addBlock(summary, host.text(data.optString("subtitle"), 14, host.muted, false), 4, -2);
        host.addBlock(summary, host.text("制片任务已完成 " + done + " / " + total, 15, host.accent, true), 16, -2);
        LinearLayout track = line();
        track.setBackground(MainActivity.background(host.accentContainer, host.dp(3)));
        track.setWeightSum(Math.max(total, 1));
        if (done > 0) {
            View progress = new View(host);
            progress.setBackground(MainActivity.background(host.accent, host.dp(3)));
            track.addView(progress, new LinearLayout.LayoutParams(0, -1, done));
        }
        host.addBlock(summary, track, 8, 6);
        host.addBlock(panel, summary, 0, -2);
        LinearLayout filters = line();
        for (String value : new String[]{"", "待完成", "履约节点"}) {
            Button tab = host.button(value.isEmpty() ? "全部" : value, false);
            tab.setSelected(value.equals(group));
            tab.setMinWidth(0);
            tab.setMinimumWidth(0);
            tab.setPadding(0,0,0,0);
            tab.setTextColor(tab.isSelected() ? host.accent : host.muted);
            tab.setBackground(host.buttonBackground(tab.isSelected() ? host.accentContainer : Color.TRANSPARENT));
            tab.setOnClickListener(v -> select.accept(value));
            filters.addView(tab, new LinearLayout.LayoutParams(0, -2, 1));
        }
        host.addBlock(panel, filters, 12, -2);
        int remaining = limit;
        for (Map.Entry<String,List<JSONObject>> phase : groups.entrySet()) {
            if (phase.getValue().isEmpty() || remaining == 0) continue;
            host.addBlock(panel, heading(phase.getKey() + "  ·  " + phase.getValue().size(), 17), 18, -2);
            LinearLayout section = host.column();
            section.setBackground(MainActivity.background(host.surface, host.dp(18)));
            for (JSONObject row : phase.getValue()) {
                if (remaining == 0) break;
                if (section.getChildCount() > 0) {
                    View divider = new View(host);
                    divider.setBackgroundColor(host.getColor(R.color.home_rule));
                    LinearLayout.LayoutParams position = new LinearLayout.LayoutParams(-1, 1);
                    position.setMarginStart(host.dp(28));
                    section.addView(divider, position);
                }
                section.addView(task(row, open));
                remaining--;
            }
            host.addBlock(panel, section, 8, -2);
        }
        if (count > limit) {
            Button next = host.button("显示更多", false);
            next.setOnClickListener(v -> more.run());
            host.addBlock(panel, next, 10, -2);
        }
        if (count == 0) host.addBlock(panel, host.text(group.equals("履约节点") ? "暂无履约节点" :
                group.equals("待完成") ? "暂无待完成事项" : "暂无制片任务或履约节点", 15, host.muted, false), 22, -2);
    }

    private View task(JSONObject item, Consumer<JSONObject> open) {
        LinearLayout row = line();
        row.setPadding(host.dp(14), host.dp(12), host.dp(10), host.dp(12));
        row.setBackground(host.buttonBackground(Color.TRANSPARENT));
        row.setFocusable(true);
        row.setOnClickListener(view -> open.accept(item));
        View marker = new View(host);
        marker.setBackground(MainActivity.background(NativeCalendar.color(host, item), host.dp(2)));
        row.addView(marker, host.dp(4), host.dp(34));
        LinearLayout info = host.column();
        info.setPaddingRelative(host.dp(10), 0, host.dp(6), 0);
        info.addView(host.text(item.optString("title"), 16, host.text, true));
        String start = item.optString("date"), end = item.optString("end");
        String range = start.isEmpty() ? "日期待定" : start + (!end.isEmpty() && !end.equals(start) ? " 至 " + end : "");
        String status = item.optBoolean("tentative") && !item.optBoolean("done") ? "暂占" : item.optString("status");
        if (!item.optString("detail").isEmpty()) status += " · " + item.optString("detail");
        host.addBlock(info, host.text(status + " · " + range, 13, host.muted, false), 4, -2);
        row.addView(info, new LinearLayout.LayoutParams(0, -2, 1));
        ImageView next = new ImageView(host);
        next.setImageResource(R.drawable.ic_next);
        next.setColorFilter(host.muted);
        row.addView(next);
        return row;
    }
}
