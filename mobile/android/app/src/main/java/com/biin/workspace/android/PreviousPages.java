package com.biin.workspace.android;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import java.util.function.Consumer;
import java.util.function.LongSupplier;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * An encrypted, bounded projection of the last owner's read-only screens. No web
 * credentials, attachments, actions or editor state. All I/O is serialized across
 * activity instances, so queued saves cannot race an account change or logout.
 */
final class PreviousPages {
    private static final Executor DISK = Executors.newSingleThreadExecutor();
    private static final String ALIAS = "biin-recent-pages-v1";
    private static final int MAX_FILE = 2 * 1024 * 1024;
    private static final int MAX_PAGE = 512 * 1024;
    static final long MAX_AGE = 72 * 60 * 60_000L;

    interface Keys {
        SecretKey get(boolean create) throws Exception;
        void delete() throws Exception;
    }

    private static final class DeviceKeys implements Keys {
        private KeyStore store() throws Exception {
            KeyStore store = KeyStore.getInstance("AndroidKeyStore");
            store.load(null);
            return store;
        }

        @Override public SecretKey get(boolean create) throws Exception {
            SecretKey key = (SecretKey) store().getKey(ALIAS, null);
            if (key != null || !create) return key;
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256).build());
            return generator.generateKey();
        }

        @Override public void delete() throws Exception { store().deleteEntry(ALIAS); }
    }

    static final class Saved {
        final JSONObject data;
        final long time;
        Saved(JSONObject data, long time) { this.data = data; this.time = time; }
    }

    private final Executor worker;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final AtomicFile file;
    private final Keys keys;
    private final LongSupplier clock;

    PreviousPages(Context context) {
        this(new File(context.getNoBackupFilesDir(), "recent-pages.v1"), new DeviceKeys(), DISK, System::currentTimeMillis);
    }

    PreviousPages(File path, Keys keys, Executor worker, LongSupplier clock) {
        file = new AtomicFile(path);
        this.keys = keys;
        this.worker = worker;
        this.clock = clock;
    }

    static String scope(JSONObject reply) {
        String value = reply != null && reply.optBoolean("ok") ? reply.optString("cacheScope") : "";
        return value.matches("[a-f0-9]{64}") ? value : "";
    }

    // The application calls this before requesting a fresh identity. Do not read
    // a key, any private data or even the project list until authorization returns.
    void ifPresent(Runnable checkIdentity) {
        worker.execute(() -> {
            if (file.getBaseFile().isFile()) main.post(checkIdentity);
        });
    }

    void erase() { worker.execute(this::discard); }

    private void discard() {
        file.delete();
        try { keys.delete(); } catch (Exception ignored) { /* No software fallback. */ }
    }

    private static boolean supported(String key) {
        return key != null && key.length() <= 300 && (key.equals("calendar") || key.equals("contracts")
                || key.equals("projects") || key.matches("(overview|entries):20[0-9]{2}-(0[1-9]|1[0-2])")
                || key.startsWith("project:") && key.length() > 8);
    }

    void restore(String scope, String key, Consumer<Saved> show) {
        if (!supported(key) || !scope.matches("[a-f0-9]{64}")) return;
        worker.execute(() -> {
            long now = clock.getAsLong();
            JSONArray pages = read(scope, now);
            for (int i = 0; i < pages.length(); i++) {
                JSONObject entry = pages.optJSONObject(i);
                if (!entry.optString("key").equals(key)) continue;
                Saved saved = new Saved(entry.optJSONObject("data"), entry.optLong("time"));
                main.post(() -> { if (recent(saved.time, clock.getAsLong())) show.accept(saved); });
                return;
            }
        });
    }

    void save(String key, JSONObject reply) {
        if (!supported(key)) return;
        String scope = scope(reply);
        if (scope.isEmpty()) { erase(); return; }
        long now = clock.getAsLong();
        worker.execute(() -> {
            try {
                JSONArray previous = read(scope, now);
                JSONObject data = projection(reply);
                JSONArray next = new JSONArray();
                int budget = MAX_FILE - 1024;
                int size = data.toString().getBytes(StandardCharsets.UTF_8).length;
                if (size <= MAX_PAGE) {
                    next.put(new JSONObject().put("key", key).put("time", now).put("data", data));
                    budget -= size;
                }
                // Reserve room for the overview and calendar even after opening many projects.
                for (int pass = 0; pass < 2; pass++) {
                    for (int i = 0; i < previous.length() && next.length() < 8; i++) {
                        JSONObject item = previous.getJSONObject(i);
                        String prior = item.getString("key");
                        if (key.equals(prior) || (prior.equals("calendar") || prior.startsWith("overview:")) != (pass == 0)) continue;
                        int cost = item.toString().getBytes(StandardCharsets.UTF_8).length;
                        if (cost <= budget) {
                            next.put(item);
                            budget -= cost;
                        }
                    }
                }
                if (next.length() == 0) discard();
                else write(scope, next);
            } catch (Exception unavailable) {
                discard();
            }
        });
    }

    private static boolean recent(long saved, long now) {
        return saved > 0 && saved <= now && now - saved < MAX_AGE;
    }

    private JSONArray read(String scope, long now) {
        JSONArray pages = new JSONArray();
        if (!file.getBaseFile().isFile()) return pages;
        try {
            long length = file.getBaseFile().length();
            if (length < 28 || length > MAX_FILE) throw new IllegalStateException();
            byte[] bytes = file.readFully();
            Cipher aes = Cipher.getInstance("AES/GCM/NoPadding");
            aes.init(Cipher.DECRYPT_MODE, keys.get(false), new GCMParameterSpec(128, Arrays.copyOf(bytes, 12)));
            aes.updateAAD((ALIAS + ":" + scope).getBytes(StandardCharsets.UTF_8));
            JSONArray decoded = new JSONArray(new String(aes.doFinal(bytes, 12, bytes.length - 12), StandardCharsets.UTF_8));
            for (int i = 0; i < decoded.length() && i < 8; i++) {
                JSONObject item = decoded.getJSONObject(i);
                if (recent(item.optLong("time"), now) && item.optJSONObject("data") != null) pages.put(item);
            }
            if (pages.length() == 0) discard();
        } catch (Exception unavailable) {
            discard();
            return new JSONArray();
        }
        return pages;
    }

    private void write(String scope, JSONArray pages) throws Exception {
        Cipher aes = Cipher.getInstance("AES/GCM/NoPadding");
        aes.init(Cipher.ENCRYPT_MODE, keys.get(true));
        aes.updateAAD((ALIAS + ":" + scope).getBytes(StandardCharsets.UTF_8));
        byte[] iv = aes.getIV();
        byte[] bytes = aes.doFinal(pages.toString().getBytes(StandardCharsets.UTF_8));
        if (iv.length != 12 || bytes.length + iv.length > MAX_FILE) throw new IllegalStateException();
        FileOutputStream output = file.startWrite();
        try {
            output.write(iv);
            output.write(bytes);
            file.finishWrite(output);
        } catch (Exception failed) {
            file.failWrite(output);
            throw failed;
        }
    }

    // Copy only fields used in the visible summary. In particular, never persist
    // arbitrary bridge responses, document text, thumbnail bytes, draft or write tokens.
    private static JSONObject projection(JSONObject reply) throws JSONException {
        JSONObject view = new JSONObject();
        for (String name : new String[]{"title", "subtitle", "date", "accountKey"}) {
            if (reply.opt(name) instanceof String value) view.put(name, value);
        }
        for (String name : new String[]{"items", "projects", "recentEntries", "agenda", "metrics"}) {
            JSONArray rows = reply.optJSONArray(name);
            if (rows == null) continue;
            JSONArray result = new JSONArray();
            for (int i = 0; i < rows.length(); i++) {
                JSONObject row = rows.optJSONObject(i);
                if (row == null) continue;
                JSONObject summary = new JSONObject();
                for (String field : new String[]{"id", "ref", "title", "subtitle", "status", "amount",
                        "date", "end", "kind", "fromTime", "toTime", "label", "value", "done"}) {
                    Object value = row.opt(field);
                    if (value instanceof String || value instanceof Boolean) summary.put(field, value);
                }
                result.put(summary);
            }
            view.put(name, result);
        }
        return view;
    }
}
