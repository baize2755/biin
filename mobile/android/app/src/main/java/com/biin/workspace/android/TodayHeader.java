package com.biin.workspace.android;

import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.text.InputFilter;
import android.graphics.text.LineBreaker;
import android.os.Build;
import android.view.Gravity;
import android.widget.AutoCompleteTextView;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.Collections;
import java.util.Locale;
import java.util.function.Consumer;

/** Independent read channels ensure the optional assistant and weather never block a lead or the ledger. */
@android.annotation.SuppressLint("ViewConstructor") // Created only by NativeWorkspace, never from XML.
final class TodayHeader extends LinearLayout {
    private final MainActivity host;
    private final NativeBridge assistant, weather;
    private final SharedPreferences settings;
    private final String account;
    private final NearbyCity nearby;
    private final Button askButton;
    private static final String FOLLOW = "@nearby";
    private boolean follow, loading;
    private final TextView greeting, summary, temperature, caption;
    private final Sky icon;
    private final LinearLayout forecast;
    private final Consumer<AlertDialog> open;
    private final String day;
    private final OverviewPrivacy privacy;
    private String summaryText;
    private String city, details = "";

    TodayHeader(MainActivity host, JSONObject data, NativeBridge assistant, NativeBridge weather,
                NearbyCity nearby, OverviewPrivacy privacy, Consumer<AlertDialog> open, boolean stale) {
        super(host);
        this.host = host;
        this.assistant = assistant;
        this.weather = weather;
        this.nearby = nearby;
        this.privacy = privacy;
        this.open = open;
        settings = host.getSharedPreferences("forecast", MainActivity.MODE_PRIVATE);
        account = data.optString("accountKey");
        city = account.isEmpty() ? "" : settings.getString(account, "");
        follow = city.equals(FOLLOW);
        if (follow) city = "";
        day = data.optString("date", WorkspaceDates.today().toString());
        setOrientation(VERTICAL);
        LinearLayout top = new LinearLayout(host);
        top.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout hello = host.column();
        LocalDate date;
        try { date = LocalDate.parse(day); }
        catch (DateTimeParseException invalid) { date = WorkspaceDates.today(); }
        hello.addView(host.text(WorkspaceDates.day(date), 13, host.muted, false));
        greeting = host.text(data.optString("greeting", "你好"), 23, host.text, true);
        host.addBlock(hello, greeting, 6, -2);
        boolean large = host.getResources().getConfiguration().fontScale >= 1.3f
                || host.getResources().getConfiguration().screenWidthDp < 346;
        if (large) top.setOrientation(VERTICAL);
        top.addView(hello, large ? new LayoutParams(-1, -2) : new LayoutParams(0, -2, 1));

        forecast = new LinearLayout(host);
        forecast.setGravity(Gravity.CENTER_VERTICAL | Gravity.END);
        forecast.setBackground(host.buttonBackground(Color.TRANSPARENT));
        forecast.setFocusable(true);
        forecast.setOnClickListener(view -> {
            // A manual choice wins over a late provider reply or a pending permission callback.
            if (loading) {
                nearby.cancel();
                weather.cancel();
                display("", "选择城市", "");
            }
            chooseCity();
        });
        icon = new Sky(host);
        forecast.addView(icon, new LayoutParams(host.dp(58), host.dp(52)));
        LinearLayout reading = host.column();
        reading.setGravity(Gravity.END);
        temperature = host.text("", 20, host.text, true);
        caption = host.text("", 13, host.accent, false);
        reading.addView(temperature);
        reading.addView(caption);
        forecast.addView(reading, new LayoutParams(-2, -2));
        top.addView(forecast, large ? new LayoutParams(-2, -2) : new LayoutParams(0, -2, 1.22f));
        host.addBlock(this, top, 10, -2);
        LinearLayout brief = new LinearLayout(host);
        brief.setGravity(Gravity.CENTER_VERTICAL);
        if (large) brief.setOrientation(VERTICAL);
        summary = host.text("", 13, host.muted, false);
        if (Build.VERSION.SDK_INT >= 29) summary.setBreakStrategy(LineBreaker.BREAK_STRATEGY_BALANCED);
        summary.setLineSpacing(host.dp(4), 1f);
        summary.setGravity(Gravity.CENTER_VERTICAL);
        summary.setMinHeight(host.dp(48));
        summary.setCompoundDrawablesRelativeWithIntrinsicBounds(R.drawable.ic_star, 0, 0, 0);
        summary.setCompoundDrawablePadding(host.dp(9));
        summary.setAccessibilityLiveRegion(ACCESSIBILITY_LIVE_REGION_POLITE);
        brief.addView(summary, large ? new LayoutParams(-1, -2) : new LayoutParams(0, -2, 1));
        askButton = host.button("AI 简报", false);
        askButton.setPadding(host.dp(10), 0, host.dp(2), 0);
        askButton.setMinWidth(host.dp(48));
        askButton.setMinimumWidth(host.dp(48));
        askButton.setTextSize(13);
        askButton.setBackground(host.buttonBackground(Color.TRANSPARENT));
        askButton.setOnClickListener(ignored -> ask());
        brief.addView(askButton, new LayoutParams(-2, -2));
        bind(data);
        host.addBlock(this, brief, 14, -2);
        if (stale) {
            askButton.setEnabled(false);
            forecast.setEnabled(false);
            display("", "天气", "");
        } else if (follow) locate(false);
        else if (city.isEmpty()) display("", "添加天气", "");
        else loadCity(city, false);
    }

    static LayerDrawable dawn(android.content.Context host) {
        int canvas = host.getColor(R.color.canvas);
        GradientDrawable sky = new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,
                new int[]{host.getColor(R.color.dawn_start), host.getColor(R.color.dawn_end)});
        GradientDrawable mist = new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{canvas, canvas & 0xffffff, canvas});
        LayerDrawable layer = new LayerDrawable(new GradientDrawable[]{sky, mist});
        for (int i = 0; i < 2; i++) {
            layer.setLayerGravity(i, Gravity.TOP | Gravity.FILL_HORIZONTAL);
            layer.setLayerHeight(i, Math.round(305 * host.getResources().getDisplayMetrics().density));
        }
        return layer;
    }

    private void bind(JSONObject data) {
        boolean available = data.optBoolean("canAsk");
        boolean generated = data.optBoolean("ai");
        String message = data.optString("summary");
        if (message.trim().isEmpty()) message = "今天的安排可以在日历中查看。";
        summaryText = generated && !available ? "AI 简报 · " + message : message;
        refreshPrivacy();
        askButton.setText(generated ? "AI 更新" : "AI 简报");
        askButton.setVisibility(available ? VISIBLE : GONE);
        summary.setOnClickListener(available ? view -> ask() : null);
        summary.setClickable(available);
        summary.setFocusable(available);
    }

    void refreshPrivacy() {
        if (summary.isEnabled()) summary.setText(privacy.text(summaryText));
    }

    private void ask() {
        summary.setText("正在整理今日简报…");
        summary.setEnabled(false);
        askButton.setEnabled(false);
        assistant.send("brief", Collections.emptyMap(), result -> {
            if (result != null && result.optInt("status") == 401) {
                host.signInAgain();
                return;
            }
            summary.setEnabled(true);
            askButton.setEnabled(true);
            if (result == null || !result.optBoolean("ok") || !day.equals(result.optString("date"))
                    || !result.optBoolean("ai") || result.optString("summary").isEmpty()) {
                refreshPrivacy();
                host.notice("AI 简报暂不可用，已保留原有信息。");
                return;
            }
            greeting.setText(result.optString("greeting", greeting.getText().toString()));
            bind(result);
        });
    }

    private void chooseCity() {
        LinearLayout panel = host.panel();
        if (!details.isEmpty()) host.addBlock(panel, host.text(details, 14, host.muted, false), 0, -2);
        Button useHere = host.button("使用当前位置", true);
        host.addBlock(panel, useHere, 12, -2);
        host.addBlock(panel, host.text("授权后，在本机按大致位置匹配 65 公里内最近的城市。打开总览时自动更新。坐标不上传、不保存。", 14, host.muted, false), 8, -2);
        AutoCompleteTextView field = new AutoCompleteTextView(host);
        field.setThreshold(1);
        field.setSingleLine();
        field.setSaveEnabled(false);
        field.setImportantForAutofill(IMPORTANT_FOR_AUTOFILL_NO);
        field.setFilters(new InputFilter[]{new InputFilter.LengthFilter(17)});
        field.setHint("输入城市，如杭州");
        field.setText(city);
        field.selectAll();
        field.setMinHeight(host.dp(48));
        LinearLayout manual = new LinearLayout(host);
        manual.setGravity(Gravity.CENTER_VERTICAL);
        manual.addView(field, new LayoutParams(0, -2, 1));
        Button list = host.button("城市列表", false);
        list.setVisibility(GONE);
        manual.addView(list);
        host.addBlock(panel, manual, 8, -2);
        host.addBlock(panel, host.text("也可以直接输入城市名。只向工作台提交城市名，手动选择或移除后停止自动定位。", 14, host.muted, false), 10, -2);
        host.addBlock(panel, host.text("MET Norway · CC BY 4.0\n气温取整、天气简译\nhttps://creativecommons.org/licenses/by/4.0/",
                12, host.muted, false), 12, -2);
        android.widget.ScrollView scroll = new android.widget.ScrollView(host);
        scroll.addView(panel);
        AlertDialog.Builder picker = new AlertDialog.Builder(host).setTitle("天气城市").setView(scroll)
                .setPositiveButton("查看天气", null).setNegativeButton("取消", null);
        if (follow || !city.isEmpty()) picker.setNeutralButton("移除", (dialog, which) -> {
            nearby.cancel();
            weather.cancel();
            follow = false;
            city = details = "";
            if (!account.isEmpty()) settings.edit().remove(account).apply();
            display("", "添加天气", "");
        });
        AlertDialog chooser = picker.create();
        open.accept(chooser);
        weather.send("weather", Collections.emptyMap(), result -> {
            if (!chooser.isShowing()) return;
            if (result != null && result.optInt("status") == 401) {
                host.signInAgain();
                return;
            }
            JSONArray names = result == null ? null : result.optJSONArray("cities");
            if (names == null || names.length() == 0) return;
            ArrayAdapter<String> cities = new ArrayAdapter<>(host, android.R.layout.simple_dropdown_item_1line);
            for (int i = 0; i < names.length(); i++) cities.add(names.optString(i));
            field.setAdapter(cities);
            list.setVisibility(VISIBLE);
            list.setOnClickListener(button -> {
                field.requestFocus();
                cities.getFilter().filter(null, count -> {
                    if (chooser.isShowing()) field.showDropDown();
                });
            });
        });
        useHere.setOnClickListener(view -> {
            chooser.dismiss();
            locate(true);
        });
        chooser.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(button -> {
            String requested = field.getText().toString().trim();
            if (requested.isEmpty()) {
                field.setError("请输入城市名");
                return;
            }
            chooser.dismiss();
            nearby.cancel();
            if (follow && !account.isEmpty()) settings.edit().remove(account).apply();
            follow = false;
            loadCity(requested, false);
        });
    }

    private void display(String degrees, String description, String condition) {
        loading = false;
        temperature.setText(degrees);
        temperature.setVisibility(degrees.isEmpty() ? GONE : VISIBLE);
        caption.setText(description);
        icon.forecast(condition);
        forecast.setContentDescription(degrees.isEmpty() ? description : description + " " + degrees + "，更换城市");
    }

    private void locate(boolean userAction) {
        nearby.cancel();
        display("", "正在定位…", "");
        loading = true;
        weather.send("weather", Collections.emptyMap(), result -> {
            if (result != null && result.optInt("status") == 401) {
                host.signInAgain();
                return;
            }
            nearby.request(result == null ? null : result.optJSONArray("places"), userAction, match -> {
                if (!match.isEmpty()) {
                    loadCity(match, true);
                    return;
                }
                display("", "选择城市", "");
                details = "未取得附近城市。请检查定位权限、系统定位开关和网络，或手动填写。";
                if (userAction) chooseCity();
            });
        });
    }

    private void loadCity(String requested, boolean automatic) {
        display("", "查询中…", "");
        loading = true;
        details = "";
        weather.send("weather", Collections.singletonMap("city", requested), result -> {
            if (result != null && result.optInt("status") == 401) {
                host.signInAgain();
                return;
            }
            if (result == null || !result.optBoolean("ok") || result.optString("city").isEmpty()
                    || !(result.opt("temperature") instanceof Number) || result.optString("label").isEmpty()) {
                display("", "天气暂不可用", "");
                details = result == null ? "请检查网络后重试。" : result.optString("error");
                return;
            }
            city = result.optString("city");
            follow = automatic;
            if (!account.isEmpty()) settings.edit().putString(account, follow ? FOLLOW : city).apply();
            String degrees = result.optInt("temperature") + "°C";
            String label = city + " · " + result.optString("label");
            display(degrees, label, result.optString("condition"));
            details = (follow ? "自动 · " : "") + label + "  " + degrees;
            try {
                details += "\n" + DateTimeFormatter.ofPattern("M月d日 HH:mm", Locale.CHINA)
                        .withZone(ZoneId.of("Asia/Shanghai")).format(Instant.parse(result.optString("asOf"))) + "（北京时间）";
            } catch (DateTimeParseException absent) {
                // Older servers may not include a forecast time.
            }
        });
    }
}
