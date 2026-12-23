package com.biin.workspace.android;

import java.time.LocalDate;

/** Runs on a plain JDK. Use fixed dates so this can run on any build machine. */
public final class WorkspaceDatesTest {
    private static int checked;

    private static void check(boolean expected) {
        if (!expected) throw new AssertionError("Failed date check " + (checked + 1));
        checked++;
    }

    public static void main(String[] args) {
        LocalDate leap = LocalDate.of(2028, 2, 29);
        LocalDate march = leap.plusDays(1);
        check(WorkspaceDates.occurs("2028-02-29", "", leap));
        check(!WorkspaceDates.occurs("2028-02-29", "", march));
        check(!WorkspaceDates.occurs("", "", leap));
        check(WorkspaceDates.occurs("2028-02-29", "2028-03-01", leap));
        check(WorkspaceDates.occurs("2028-02-29", "2028-03-01", march));
        check(!WorkspaceDates.occurs("2028-02-29", "2028-03-01", march.plusDays(1)));
        check(WorkspaceDates.selectMonth(leap, 1, leap).equals(march));
        check(WorkspaceDates.selectMonth(march, -1, leap).equals(leap));
        check(WorkspaceDates.month(leap).equals("2028年2月"));
        check(WorkspaceDates.valid(LocalDate.of(2000, 1, 1)));
        check(!WorkspaceDates.valid(LocalDate.of(2100, 1, 1)));
        check(WorkspaceDates.validateEvent(leap, leap, "12:15", "13:30").isEmpty());
        check(WorkspaceDates.validateEvent(leap, march, "", "").isEmpty());
        check(!WorkspaceDates.validateEvent(leap, march, "12:15", "13:30").isEmpty());
        check(!WorkspaceDates.validateEvent(leap, leap, "", "13:30").isEmpty());
        check(!WorkspaceDates.validateEvent(leap, leap, "13:30", "13:30").isEmpty());
        check(!WorkspaceDates.validateEvent(march, leap, "", "").isEmpty());
        System.out.println(checked + " native calendar checks passed");
    }
}
