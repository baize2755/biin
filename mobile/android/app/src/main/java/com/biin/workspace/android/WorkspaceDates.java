package com.biin.workspace.android;

import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

final class WorkspaceDates {
    private static final DateTimeFormatter MONTH = DateTimeFormatter.ofPattern("yyyy年M月", Locale.CHINA);
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("M月d日 E", Locale.CHINA);

    static LocalDate today() {
        return LocalDate.now(ZoneId.of("Asia/Shanghai"));
    }

    static String month(LocalDate date) { return MONTH.format(date); }
    static String day(LocalDate date) { return DAY.format(date); }

    static boolean valid(LocalDate date) {
        return date.getYear() >= 2000 && date.getYear() <= 2099;
    }

    static LocalDate selectMonth(LocalDate date, int delta, LocalDate today) {
        YearMonth month = YearMonth.from(date).plusMonths(delta);
        return month.equals(YearMonth.from(today)) ? today : month.atDay(1);
    }

    static boolean occurs(String start, String end, LocalDate date) {
        String chosen = date.toString();
        return !start.isEmpty() && start.compareTo(chosen) <= 0
                && chosen.compareTo(end.isEmpty() ? start : end) <= 0;
    }

    static String validateEvent(LocalDate start, LocalDate end, String from, String to) {
        if (!valid(start) || !valid(end)) return "日期须在 2000 至 2099 年之间。";
        if (end.isBefore(start)) return "结束日期不能早于开始日期。";
        if (from.isEmpty() && to.isEmpty()) return "";
        if (from.isEmpty() || to.isEmpty()) return "请同时选择开始和结束时间。";
        if (!start.equals(end)) return "指定时间的日程需在同一天。";
        if (from.compareTo(to) >= 0) return "结束时间需晚于开始时间。";
        return "";
    }
}
