package com.biin.workspace.android;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** Only content URIs selected by the user. No requests, paths or URIs are
 * persisted. The inbox survives a switch of activities in this process only. */
final class LeadMedia {
    static final int MB = 1024 * 1024, MAX_FILE = 8 * MB, MAX_TOTAL = 24 * MB, MAX_TEXT = 16000;
    static final String[] MIMES = {"image/*","text/plain","text/markdown","text/csv","application/pdf",
        "application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation"};
    static final long EXPIRES = 60 * 60 * 1000L;
    static final class Part {
        final String name;
        final byte[] bytes;
        Part(String name, byte[] bytes) { this.name = name; this.bytes = bytes; }
    }

    static final class Selection {
        final List<Part> parts = new ArrayList<>();
        String text = "";
        int total;
        void append(String value) throws IOException {
            if (value == null || value.trim().isEmpty()) return;
            if ((long)value.length()+text.length()+(text.isEmpty()?0:1)>MAX_TEXT) throw new IOException("聊天记录最多 16,000 字，请分次粘贴。");
            text += (text.isEmpty() ? "" : "\n") + value;
        }
        void add(Part part) throws IOException {
            if (part.bytes.length == 0 || part.bytes.length > MAX_FILE) throw new IOException("请使用非空文件，单份不超过 8 MB。");
            for (Part old : parts) if (Arrays.equals(old.bytes,part.bytes)) return;
            if (parts.size() >= 8 || total + part.bytes.length > MAX_TOTAL) throw new IOException("一次最多 8 份材料，合计 24 MB。");
            parts.add(part);
            total += part.bytes.length;
        }
        boolean empty() { return text.trim().isEmpty() && parts.isEmpty(); }
        String label() {
            if (parts.isEmpty()) return text.length() + " 字聊天内容";
            return parts.size() + " 份文件" + (text.isEmpty() ? "" : " 和聊天内容");
        }
    }

    private static Selection pending;
    private static long expires;
    private static final Runnable expire = LeadMedia::pending;
    static synchronized Selection pending() {
        if (SystemClock.elapsedRealtime() >= expires) pending = null;
        return pending;
    }
    static synchronized void stage(Selection selection) throws IOException {
        if (selection.empty()) throw new IOException("没有可导入的内容。");
        if (pending() != null) throw new IOException("柏应还有一组分享未处理，请先导入或移除。");
        pending = selection;
        expires = SystemClock.elapsedRealtime() + EXPIRES;
        new Handler(Looper.getMainLooper()).postDelayed(expire, EXPIRES + 1);
    }
    static synchronized void discard(Selection expected) {
        if (expected == pending) pending = null;
    }

    static Selection read(Context context, Intent data, boolean share) throws IOException {
        Selection value = new Selection();
        if (data == null) throw new IOException("未选中材料。");
        String action = data.getAction();
        if (share && !Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action))
            throw new IOException("请从系统分享菜单打开。");
        Set<Uri> uris = new LinkedHashSet<>();
        if (share) {
            CharSequence text = data.getCharSequenceExtra(Intent.EXTRA_TEXT);
            if (text != null) value.append(text.toString());
            if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
                ArrayList<Uri> streams = data.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (streams != null) uris.addAll(streams);
                ArrayList<CharSequence> texts = data.getCharSequenceArrayListExtra(Intent.EXTRA_TEXT);
                if (texts != null) for (CharSequence s : texts) if (s != null) value.append(s.toString());
            } else {
                Uri uri = data.getParcelableExtra(Intent.EXTRA_STREAM);
                if (uri != null) uris.add(uri);
            }
        } else if (data.getData() != null) uris.add(data.getData());
        ClipData clip = data.getClipData();
        if (clip != null) {
            boolean useText = share && value.text.isEmpty();
            for (int i=0;i<clip.getItemCount();i++) {
                ClipData.Item item = clip.getItemAt(i);
                if (item.getUri() != null) uris.add(item.getUri());
                if (useText && item.getText() != null) value.append(item.getText().toString());
            }
        }
        if (uris.size() > 8) throw new IOException("一次最多选 8 个文件。");
        for (Uri uri: uris) {
            if (uri == null || !"content".equals(uri.getScheme()) || uri.getAuthority() == null ||
                    uri.getAuthority().endsWith(context.getPackageName()+".lead-camera"))
                throw new IOException("仅支持系统授权的本机内容，请在柏应里选择文件。");
            value.add(readPart(context.getContentResolver(),uri));
        }
        if (value.empty()) throw new IOException("应用没有提供可读内容，请改用文件选择或粘贴。");
        return value;
    }

    static byte[] bounded(InputStream source) throws IOException {
        if (source == null) throw new IOException("未能打开文件。");
        try (InputStream in = source; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] chunk = new byte[32768];
            int count;
            while ((count=in.read(chunk))!=-1) {
                if (out.size()+count>MAX_FILE) throw new IOException("单份材料不能超过 8 MB，请压缩或拆分。");
                out.write(chunk,0,count);
            }
            return out.toByteArray();
        }
    }

    static Part readPart(ContentResolver resolver, Uri uri) throws IOException {
        String name = "";
        try (Cursor cursor = resolver.query(uri,new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE},null,null,null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int column = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME), bytes = cursor.getColumnIndex(OpenableColumns.SIZE);
                if (column>=0 && !cursor.isNull(column)) name=cursor.getString(column);
                if (bytes>=0 && !cursor.isNull(bytes) && cursor.getLong(bytes)>MAX_FILE)
                    throw new IOException("文件超过 8 MB，请先压缩或拆分。");
            }
        }
        String mime = resolver.getType(uri);
        name = name.replaceAll("[/\\\\:\\p{Cntrl}]","_");
        String suffix = name.contains(".") ? name.substring(name.lastIndexOf('.')+1).toLowerCase(Locale.ROOT) : "";
        if (!suffix.matches("jpe?g|png|webp|txt|md|csv|docx?|xlsx|pptx|pdf|hei[cf]")) {
            suffix = mime==null ? "" : MimeTypeMap.getSingleton().getExtensionFromMimeType(mime);
            if (suffix == null || !suffix.matches("jpe?g|png|webp|txt|md|csv|docx?|xlsx|pptx|pdf|hei[cf]"))
                throw new IOException("支持图片、Word、PDF、Excel、PPTX、文本或表格。");
            name = "客户材料." + suffix;
        }
        byte[] bytes = bounded(resolver.openInputStream(uri));
        if (name.length() > 116) name = "客户材料."+suffix;
        if (suffix.matches("hei[cf]")) {
            Bitmap image = decode(bytes,2560);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            if (image == null || !image.compress(Bitmap.CompressFormat.JPEG,88,out))
                throw new IOException("照片格式无法处理，请改用 JPEG。");
            image.recycle();
            bytes = out.toByteArray();
            name = "照片-转换.jpg";
        }
        return new Part(name,bytes);
    }

    static Bitmap decode(byte[] bytes,int maximum) {
        BitmapFactory.Options opt = new BitmapFactory.Options();
        opt.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes,0,bytes.length,opt);
        if (opt.outWidth<1 || opt.outHeight<1) return null;
        opt.inSampleSize = 1;
        while (Math.max(opt.outHeight,opt.outWidth)/opt.inSampleSize > maximum) opt.inSampleSize*=2;
        opt.inJustDecodeBounds = false;
        return BitmapFactory.decodeByteArray(bytes,0,bytes.length,opt);
    }
}
