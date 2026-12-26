package com.biin.workspace.android;

import android.os.SystemClock;
import android.util.LruCache;

import org.json.JSONObject;

/** Main-thread, one authenticated dashboard document only. Never saved to a Bundle or disk. */
final class NativeSnapshots {
    private static final int MAX_CHARS = 1024 * 1024;
    private static final long MAX_AGE = 3 * 60_000L;
    private static final class Snapshot {
        final long time = SystemClock.elapsedRealtime();
        final JSONObject data;
        final int cost;
        Snapshot(JSONObject data, int cost) { this.data = data; this.cost = cost; }
    }

    private final LruCache<String, Snapshot> pages = new LruCache<>(MAX_CHARS) {
        @Override protected int sizeOf(String key, Snapshot entry) { return entry.cost; }
    };

    static String key(String route, String month, String project) {
        return switch (route) {
            case "overview", "entries" -> route + ":" + month;
            case "project" -> route + ":" + project;
            case "projects", "calendar", "contracts" -> route;
            default -> null;
        };
    }

    JSONObject read(String key) {
        Snapshot entry = key == null ? null : pages.get(key);
        if (entry == null) return null;
        if (SystemClock.elapsedRealtime() - entry.time < MAX_AGE) return entry.data;
        pages.remove(key);
        return null;
    }

    void save(String key, JSONObject reply) {
        if (key == null || !reply.optBoolean("ok")) return;
        pages.remove(key);
        int size = reply.toString().length();
        if (size <= MAX_CHARS / 2) pages.put(key, new Snapshot(reply, Math.max(MAX_CHARS / 8, size)));
    }

    void clear() { pages.evictAll(); }
}
