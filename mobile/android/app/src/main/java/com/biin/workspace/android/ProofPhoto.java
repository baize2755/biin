package com.biin.workspace.android;

import android.content.ContentResolver;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.net.Uri;
import android.util.Base64;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;

/** Re-encode the selected image without EXIF/location metadata. Never store a copy. */
final class ProofPhoto {
    private ProofPhoto() {}

    static String load(ContentResolver resolver, Uri uri) throws IOException {
        if (!"content".equals(uri.getScheme())) throw new IOException();
        ByteArrayOutputStream input = new ByteArrayOutputStream();
        try (InputStream stream = resolver.openInputStream(uri)) {
            if (stream == null) throw new IOException();
            byte[] buffer = new byte[8192];
            int read;
            while ((read = stream.read(buffer)) > 0) {
                if (input.size() + read > 16 * 1024 * 1024) throw new IOException();
                input.write(buffer, 0, read);
            }
        }
        byte[] bytes = input.toByteArray();
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
        int side = Math.max(options.outWidth, options.outHeight);
        if (side <= 0 || side > 30000) throw new IOException();
        options.inJustDecodeBounds = false;
        options.inSampleSize = 1;
        while (side / options.inSampleSize > 2304) options.inSampleSize *= 2;
        Bitmap image = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
        if (image == null) throw new IOException();
        int orientation = new ExifInterface(new ByteArrayInputStream(bytes)).getAttributeInt(
                ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
        Matrix rotation = new Matrix();
        if (orientation == ExifInterface.ORIENTATION_ROTATE_90) rotation.postRotate(90);
        if (orientation == ExifInterface.ORIENTATION_ROTATE_180) rotation.postRotate(180);
        if (orientation == ExifInterface.ORIENTATION_ROTATE_270) rotation.postRotate(270);
        Bitmap corrected = Bitmap.createBitmap(image, 0, 0, image.getWidth(), image.getHeight(), rotation, true);
        try {
            for (int quality = 90; quality >= 48; quality -= 14) {
                ByteArrayOutputStream jpg = new ByteArrayOutputStream();
                if (corrected.compress(Bitmap.CompressFormat.JPEG, quality, jpg) && jpg.size() <= 1572864) {
                    return "data:image/jpeg;base64," + Base64.encodeToString(jpg.toByteArray(), Base64.NO_WRAP);
                }
            }
            throw new IOException();
        } finally {
            if (image != corrected) image.recycle();
            corrected.recycle();
        }
    }
}
