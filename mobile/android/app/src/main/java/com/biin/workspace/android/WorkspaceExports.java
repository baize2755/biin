package com.biin.workspace.android;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebView;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.function.BooleanSupplier;

import javax.net.ssl.HttpsURLConnection;

final class WorkspaceExports {
    private static final int SAVE_FILE = 27;
    private static final long LIMIT = 64L * 1024 * 1024;
    private static final String CHANNEL_SCRIPT = """
            (() => {
              window.addEventListener('message', event => {
                if (event.data !== TOKEN || event.ports.length !== 1) return;
                const port = event.ports[0];
                const post = value => port.postMessage(JSON.stringify(value));
                async function save(url, name) {
                  try {
                    if (!url.startsWith('blob:' + location.origin + '/')) throw Error();
                    const response = await fetch(url);
                    const blob = await response.blob();
                    if (!response.ok || blob.size > LIMIT) throw Error();
                    const id = crypto.randomUUID();
                    post({kind:'start', id, name, mime:blob.type, size:blob.size});
                    for (let offset = 0; offset < blob.size; offset += 32768) {
                      const data = await new Promise((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onload = () => resolve(reader.result.split(',')[1]);
                        reader.onerror = reject;
                        reader.readAsDataURL(blob.slice(offset, offset + 32768));
                      });
                      post({kind:'chunk', id, data});
                    }
                    post({kind:'end', id});
                  } catch { post({kind:'error'}); }
                }
                window.biinSaveBlob = save;
                window.print = () => post({kind:'print'});
                document.addEventListener('click', event => {
                  const link = event.target.closest?.('a[download][href^="blob:"]');
                  if (!link || event.defaultPrevented) return;
                  event.preventDefault();
                  save(link.href, link.download);
                }, true);
              });
            })()
            """;
    private final MainActivity activity;
    private final ExecutorService background;
    private final File cacheDirectory;
    private WebMessagePort channel;
    private WebView web;
    private WorkspaceOrigin origin;
    private BooleanSupplier trusted;
    private Runnable print;
    private Pending receiving;
    private Pending saving;
    private String transfer;
    private long expectedSize;
    private long bytesReceived;
    private long session;
    private boolean fetching;

    WorkspaceExports(MainActivity activity, ExecutorService background) {
        this.activity = activity;
        this.background = background;
        cacheDirectory = new File(activity.getCacheDir(), "exports");
        cacheDirectory.mkdirs();
        File[] abandoned = cacheDirectory.listFiles();
        if (abandoned != null) for (File file : abandoned) file.delete();
    }

    void attach(WebView source, WorkspaceOrigin approved, BooleanSupplier document, Runnable printPage) {
        detach();
        if (!document.getAsBoolean()) return;
        web = source;
        origin = approved;
        trusted = document;
        print = printPage;
        String token = UUID.randomUUID().toString();
        String script = CHANNEL_SCRIPT.replace("TOKEN", JSONObject.quote(token)).replace("LIMIT", Long.toString(LIMIT));
        String sameOrigin = "location.origin===" + JSONObject.quote(approved.toString());
        source.evaluateJavascript("if (" + sameOrigin + ") {" + script + "}", ignored -> {
            if (source != web || !isTrusted()) return;
            WebMessagePort[] ports = source.createWebMessageChannel();
            channel = ports[0];
            channel.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                @Override public void onMessage(WebMessagePort port, WebMessage message) {
                    if (port == channel && isTrusted()) accept(message.getData());
                }
            });
            source.postWebMessage(new WebMessage(token, new WebMessagePort[]{ports[1]}), Uri.parse(approved.toString()));
        });
    }

    void detach() {
        if (channel != null) channel.close();
        channel = null;
        web = null;
        trusted = null;
        print = null;
        clearTransfer();
    }

    void reset() {
        session++;
        fetching = false;
        detach();
        if (saving != null) saving.file.delete();
        saving = null;
        origin = null;
    }

    private boolean isTrusted() {
        return trusted != null && trusted.getAsBoolean();
    }

    void blob(String url) {
        if (!isTrusted() || !url.startsWith("blob:" + origin + "/")) return;
        web.evaluateJavascript("window.biinSaveBlob?.(" + JSONObject.quote(url) + ",'工作台文件')", null);
    }

    void direct(String url, String disposition, String type, long bytes) {
        if (!isTrusted() || !origin.downloadPage(url)) {
            activity.notice("只可保存当前 HTTPS 工作空间中的文件。");
            return;
        }
        if (hasTransfer()) {
            activity.notice("请先完成当前文件导出。");
            return;
        }
        if (bytes > LIMIT) {
            activity.notice("文件超过 64 MB。请在桌面版工作台下载。");
            return;
        }
        long requested = session;
        String cookie = CookieManager.getInstance().getCookie(url);
        fetching = true;
        background.execute(() -> {
            Pending result = null;
            File file = null;
            HttpsURLConnection connection = null;
            try {
                connection = (HttpsURLConnection) URI.create(url).toURL().openConnection();
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(10000);
                connection.setReadTimeout(20000);
                if (cookie != null) connection.setRequestProperty("Cookie", cookie);
                if (connection.getResponseCode() != 200 || connection.getContentLengthLong() > LIMIT) {
                    throw new IOException("download response");
                }
                String mime = mime(connection.getContentType() != null ? connection.getContentType() : type);
                if ("text/html".equals(mime)) throw new IOException("expected downloadable file");
                String header = connection.getHeaderField("Content-Disposition");
                file = File.createTempFile("download-", null, cacheDirectory);
                try (InputStream input = connection.getInputStream(); OutputStream output = new FileOutputStream(file)) {
                    copy(input, output, LIMIT);
                }
                result = new Pending(file, safeName(URLUtil.guessFileName(url, header == null ? disposition : header, mime)), mime);
            } catch (Exception failed) {
                if (file != null) file.delete();
            } finally {
                if (connection != null) connection.disconnect();
            }
            Pending completed = result;
            activity.runOnUiThread(() -> {
                if (requested != session || activity.isFinishing() || activity.isDestroyed()) {
                    if (completed != null) completed.file.delete();
                    return;
                }
                fetching = false;
                if (completed == null) activity.notice("文件下载失败或超过 64 MB。");
                else save(completed);
            });
        });
    }

    private void accept(String raw) {
        if (raw == null || raw.length() > 50000) return;
        try {
            JSONObject message = new JSONObject(raw);
            String kind = message.getString("kind");
            if (kind.equals("print")) {
                print.run();
                return;
            }
            if (kind.equals("error")) {
                clearTransfer();
                activity.notice("文件导出失败或超过 64 MB。");
                return;
            }
            String id = message.getString("id");
            if (kind.equals("start")) {
                if (hasTransfer()) {
                    activity.notice("请先完成当前文件导出。");
                    return;
                }
                long size = message.getLong("size");
                if (size < 0 || size > LIMIT) return;
                receiving = new Pending(File.createTempFile("export-", null, cacheDirectory),
                        safeName(message.getString("name")), mime(message.getString("mime")));
                transfer = id;
                expectedSize = size;
                bytesReceived = 0;
                return;
            }
            if (receiving == null || !id.equals(transfer)) return;
            if (kind.equals("chunk")) {
                byte[] bytes = Base64.decode(message.getString("data"), Base64.NO_WRAP);
                if (bytesReceived + bytes.length > expectedSize) throw new IOException("incorrect data size");
                try (FileOutputStream output = new FileOutputStream(receiving.file, true)) {
                    output.write(bytes);
                }
                bytesReceived += bytes.length;
            } else if (kind.equals("end")) {
                if (bytesReceived != expectedSize) throw new IOException("incomplete data");
                Pending completed = receiving;
                receiving = null;
                clearTransfer();
                save(completed);
            }
        } catch (Exception invalid) {
            clearTransfer();
            activity.notice("无法保存该文件。");
        }
    }

    private boolean hasTransfer() {
        return fetching || receiving != null || saving != null;
    }

    private void clearTransfer() {
        if (receiving != null) receiving.file.delete();
        receiving = null;
        transfer = null;
        expectedSize = 0;
        bytesReceived = 0;
    }

    private void save(Pending file) {
        Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        create.addCategory(Intent.CATEGORY_OPENABLE);
        create.setType(file.mime);
        create.putExtra(Intent.EXTRA_TITLE, file.name);
        saving = file;
        try {
            activity.startActivityForResult(create, SAVE_FILE);
        } catch (ActivityNotFoundException unavailable) {
            saving = null;
            file.file.delete();
            activity.notice("此设备上没有可用的文件保存位置。");
        }
    }

    void result(int request, int result, Intent intent) {
        if (request != SAVE_FILE || saving == null) return;
        Pending file = saving;
        saving = null;
        Uri target = intent == null ? null : intent.getData();
        if (result != Activity.RESULT_OK || target == null || !"content".equals(target.getScheme())) {
            file.file.delete();
            return;
        }
        background.execute(() -> {
            boolean saved = false;
            try (InputStream input = new FileInputStream(file.file);
                 OutputStream output = activity.getContentResolver().openOutputStream(target, "w")) {
                if (output != null) {
                    copy(input, output, LIMIT);
                    saved = true;
                }
            } catch (IOException | SecurityException failure) {
                saved = false;
            } finally {
                file.file.delete();
            }
            String message = saved ? "文件已保存。" : "无法保存该文件。";
            activity.runOnUiThread(() -> {
                if (!activity.isFinishing() && !activity.isDestroyed()) activity.notice(message);
            });
        });
    }

    private static void copy(InputStream input, OutputStream output, long limit) throws IOException {
        byte[] buffer = new byte[16384];
        long total = 0;
        int length;
        while ((length = input.read(buffer)) != -1) {
            total += length;
            if (total > limit) throw new IOException("file too large");
            output.write(buffer, 0, length);
        }
    }

    private static String safeName(String value) {
        String name = value.replaceAll("[\\x00-\\x1f\\x7f/\\\\]", "_").trim();
        if (name.isEmpty() || name.equals(".") || name.equals("..")) return "工作台文件";
        return name.length() > 180 ? name.substring(0, 180) : name;
    }

    private static String mime(String value) {
        if (value != null) {
            String type = value.split(";", 2)[0].trim();
            if (type.matches("[a-zA-Z0-9.+-]+/[a-zA-Z0-9.+-]+")) return type;
        }
        return "application/octet-stream";
    }

    private static final class Pending {
        final File file;
        final String name;
        final String mime;

        Pending(File file, String name, String mime) {
            this.file = file;
            this.name = name;
            this.mime = mime;
        }
    }
}
