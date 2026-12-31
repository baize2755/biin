package com.biin.workspace.android;

import android.content.SharedPreferences;

import java.util.regex.Pattern;

/** Preferences contain only the display choice, keyed by the bridge's workspace/account digest. */
final class OverviewPrivacy {
    static final String MASK = "••••";
    private static final String INTEGER = "[+−-]?[0-9０-９][0-9０-９,，]{0,47}";
    private static final String NUMBER = INTEGER + "(?:[.．][0-9０-９]{1,12})?";
    private static final Pattern MONEY = Pattern.compile(
            "(?i)[+−-]?(?:[¥￥$€£]|人民币|CNY|RMB)\\s*" + NUMBER + "(?:\\s*[万千亿]?元)?"
                    + "|" + NUMBER + "\\s*(?:[千万元亿]元?|块钱)"
                    + "|" + INTEGER + "[.．][0-9０-９]{2}(?![0-9０-９])"
                    + "|[+−-]?[0-9]{1,3}(?:[,，][0-9]{3}){1,12}");
    private final String account;
    private final SharedPreferences settings;
    private boolean hidden;

    OverviewPrivacy(MainActivity host, String account) {
        this.account = account;
        settings = host.getSharedPreferences("overview-privacy", MainActivity.MODE_PRIVATE);
        refresh();
    }

    void refresh() {
        hidden = !account.isEmpty() && settings.getBoolean(account, false);
    }

    boolean hidden() { return hidden; }

    void toggle() {
        hidden = !hidden;
        if (!account.isEmpty()) settings.edit().putBoolean(account, hidden).apply();
    }

    String text(String value) { return hidden ? MONEY.matcher(value).replaceAll(MASK) : value; }
}
