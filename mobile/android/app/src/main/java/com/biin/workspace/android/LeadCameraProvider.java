package com.biin.workspace.android;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;

import java.io.File;
import java.io.FileNotFoundException;
import java.util.UUID;

/** Non-exported camera output. Only the current random URI receives a temporary
 * grant; it cannot enumerate or resolve paths outside one private cache file. */
public final class LeadCameraProvider extends ContentProvider {
    private static Uri current;
    static synchronized Uri prepare(Context context) {
        release(context,current);
        output(context).delete();
        current = new Uri.Builder().scheme("content").authority(context.getPackageName()+".lead-camera")
                .appendPath(UUID.randomUUID().toString()+".jpg").build();
        return current;
    }
    static File output(Context context) { return new File(context.getCacheDir(),"lead-camera.jpg"); }
    static synchronized void release(Context context, Uri uri) {
        if (uri == null || !uri.equals(current)) return;
        context.revokeUriPermission(uri,android.content.Intent.FLAG_GRANT_WRITE_URI_PERMISSION |
                android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION);
        current = null;
        output(context).delete();
    }
    @Override public boolean onCreate() { return true; }
    @Override public ParcelFileDescriptor openFile(Uri uri,String mode) throws FileNotFoundException {
        synchronized(LeadCameraProvider.class) {
            if (!uri.equals(current) || getContext()==null || !(mode.equals("w") || mode.equals("wt") ||
                    mode.equals("r") || mode.equals("rw") || mode.equals("rwt"))) throw new FileNotFoundException();
            return ParcelFileDescriptor.open(output(getContext()),ParcelFileDescriptor.parseMode(mode));
        }
    }
    @Override public String getType(Uri uri) { return "image/jpeg"; }
    @Override public Cursor query(Uri uri,String[] projection,String selection,String[] args,String sort) { return null; }
    @Override public Uri insert(Uri uri,ContentValues values) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri uri,ContentValues values,String where,String[] args) { return 0; }
    @Override public int delete(Uri uri,String where,String[] args) { return 0; }
}
