package com.kevinai.pro;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import android.util.Base64;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

@CapacitorPlugin(name = "DocumentFile")
public class DocumentFilePlugin extends Plugin {

    private static final String SUBFOLDER_NAME = "Izi AI";

    private static String sanitizeFileName(String raw) {
        String base = raw != null ? raw.trim() : "";
        base = base.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]+", "_").replaceAll("\\.\\.+", "_").trim();
        if (base.isEmpty() || base.equals(".") || base.equals("_")) {
            return "Izi_AI_Document.pdf";
        }
        if (base.length() > 140) {
            int dot = base.lastIndexOf('.');
            if (dot > 0 && base.length() - dot <= 10) {
                String ext = base.substring(dot);
                base = base.substring(0, 140 - ext.length()) + ext;
            } else {
                base = base.substring(0, 140);
            }
        }
        return base;
    }

    private static String stripMimeParams(String mimeType) {
        if (mimeType == null) return "application/octet-stream";
        int semi = mimeType.indexOf(';');
        String clean = (semi >= 0 ? mimeType.substring(0, semi) : mimeType).trim().toLowerCase();
        return clean.isEmpty() ? "application/octet-stream" : clean;
    }

    private static String withCounter(String fileName, int counter) {
        int dot = fileName.lastIndexOf('.');
        if (dot > 0) {
            return fileName.substring(0, dot) + " (" + counter + ")" + fileName.substring(dot);
        }
        return fileName + " (" + counter + ")";
    }

    private boolean existsInMediaStore(ContentResolver resolver, String relativePath, String displayName) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false;
        Cursor cursor = null;
        try {
            String selection = MediaStore.Downloads.DISPLAY_NAME + "=? AND " + MediaStore.Downloads.RELATIVE_PATH + "=?";
            String[] selectionArgs = new String[] { displayName, relativePath };
            cursor = resolver.query(
                    MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    new String[] { MediaStore.Downloads._ID },
                    selection,
                    selectionArgs,
                    null
            );
            return cursor != null && cursor.getCount() > 0;
        } catch (Throwable ignored) {
            return false;
        } finally {
            if (cursor != null) {
                cursor.close();
            }
        }
    }

    private Uri resolveShareableUri(Context context, String rawUri) {
        Uri parsed = Uri.parse(rawUri);
        if ("file".equalsIgnoreCase(parsed.getScheme()) && parsed.getPath() != null) {
            File f = new File(parsed.getPath());
            return FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", f);
        }
        return parsed;
    }

    @PluginMethod
    public void saveToDownloads(PluginCall call) {
        String rawName = call.getString("fileName", "Izi_AI_Document.pdf");
        String mimeType = stripMimeParams(call.getString("mimeType", "application/octet-stream"));
        String base64Data = call.getString("base64Data");

        if (base64Data == null || base64Data.isEmpty()) {
            call.reject("Missing file data.");
            return;
        }

        byte[] bytes;
        try {
            bytes = Base64.decode(base64Data, Base64.DEFAULT);
        } catch (IllegalArgumentException err) {
            call.reject("Invalid base64 file data: " + err.getMessage());
            return;
        }
        if (bytes.length == 0) {
            call.reject("Generated file was empty.");
            return;
        }

        String requestedName = sanitizeFileName(rawName);
        Context context = getContext();

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = context.getContentResolver();
                String relativePath = Environment.DIRECTORY_DOWNLOADS + "/" + SUBFOLDER_NAME + "/";
                String uniqueName = requestedName;
                int attempt = 1;
                while (existsInMediaStore(resolver, relativePath, uniqueName) && attempt < 100) {
                    uniqueName = withCounter(requestedName, attempt);
                    attempt += 1;
                }

                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, uniqueName);
                values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
                values.put(MediaStore.Downloads.RELATIVE_PATH, relativePath);
                values.put(MediaStore.Downloads.IS_PENDING, 1);

                Uri collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                Uri insertedUri = resolver.insert(collection, values);
                if (insertedUri == null) {
                    call.reject("Could not create file in Downloads.");
                    return;
                }

                try (OutputStream out = resolver.openOutputStream(insertedUri)) {
                    if (out == null) {
                        throw new IllegalStateException("Failed to open output stream for Downloads.");
                    }
                    out.write(bytes);
                    out.flush();
                } catch (Throwable writeErr) {
                    try {
                        resolver.delete(insertedUri, null, null);
                    } catch (Throwable ignored) {}
                    throw writeErr;
                }

                ContentValues finalizeValues = new ContentValues();
                finalizeValues.put(MediaStore.Downloads.IS_PENDING, 0);
                resolver.update(insertedUri, finalizeValues, null, null);

                JSObject result = new JSObject();
                result.put("uri", insertedUri.toString());
                result.put("displayName", uniqueName);
                result.put("location", "Downloads/" + SUBFOLDER_NAME + "/" + uniqueName);
                result.put("mimeType", mimeType);
                result.put("sizeBytes", bytes.length);
                call.resolve(result);
                return;
            }

            // Android 9 (API 28) and below
            File baseDir = null;
            boolean isPublicDownloads = false;
            File publicDownloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
            if (publicDownloads != null) {
                File candidate = new File(publicDownloads, SUBFOLDER_NAME);
                if (candidate.exists() || candidate.mkdirs()) {
                    if (candidate.canWrite()) {
                        baseDir = candidate;
                        isPublicDownloads = true;
                    }
                }
            }
            if (baseDir == null) {
                File appDownloads = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (appDownloads != null) {
                    File candidate = new File(appDownloads, SUBFOLDER_NAME);
                    if (candidate.exists() || candidate.mkdirs()) {
                        baseDir = candidate;
                    }
                }
            }
            if (baseDir == null) {
                baseDir = new File(context.getFilesDir(), "documents");
                if (!baseDir.exists() && !baseDir.mkdirs()) {
                    call.reject("Could not create document storage folder.");
                    return;
                }
            }

            File target = new File(baseDir, requestedName);
            int attempt = 1;
            while (target.exists() && attempt < 100) {
                target = new File(baseDir, withCounter(requestedName, attempt));
                attempt += 1;
            }

            try (FileOutputStream fos = new FileOutputStream(target)) {
                fos.write(bytes);
                fos.flush();
            }

            if (isPublicDownloads) {
                MediaScannerConnection.scanFile(
                        context,
                        new String[] { target.getAbsolutePath() },
                        new String[] { mimeType },
                        null
                );
            }

            Uri contentUri = FileProvider.getUriForFile(
                    context,
                    context.getPackageName() + ".fileprovider",
                    target
            );
            JSObject result = new JSObject();
            result.put("uri", contentUri.toString());
            result.put("displayName", target.getName());
            result.put(
                    "location",
                    isPublicDownloads
                            ? "Downloads/" + SUBFOLDER_NAME + "/" + target.getName()
                            : "App Documents/" + target.getName()
            );
            result.put("mimeType", mimeType);
            result.put("sizeBytes", bytes.length);
            call.resolve(result);
        } catch (Throwable err) {
            call.reject("Failed to save document: " + (err.getMessage() != null ? err.getMessage() : "Storage error."));
        }
    }

    @PluginMethod
    public void openDocument(PluginCall call) {
        String rawUri = call.getString("uri");
        String mimeType = stripMimeParams(call.getString("mimeType", "*/*"));
        String fileName = call.getString("fileName", "document");

        if (rawUri == null || rawUri.trim().isEmpty()) {
            call.reject("Missing saved file URI.");
            return;
        }

        try {
            Context context = getContext();
            Uri contentUri = resolveShareableUri(context, rawUri.trim());

            Intent viewIntent = new Intent(Intent.ACTION_VIEW);
            viewIntent.setDataAndType(contentUri, mimeType);
            viewIntent.setClipData(ClipData.newRawUri(fileName, contentUri));
            viewIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);

            Intent chooser = Intent.createChooser(viewIntent, "Open " + fileName);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(chooser);
            call.resolve(new JSObject().put("opened", true));
        } catch (ActivityNotFoundException err) {
            call.reject("No app installed on this phone can open " + mimeType + " files.");
        } catch (Throwable err) {
            call.reject("Could not open document: " + (err.getMessage() != null ? err.getMessage() : "Unknown error."));
        }
    }

    @PluginMethod
    public void shareDocument(PluginCall call) {
        String rawUri = call.getString("uri");
        String mimeType = stripMimeParams(call.getString("mimeType", "*/*"));
        String fileName = call.getString("fileName", "document");
        String title = call.getString("title", "Share " + fileName);

        if (rawUri == null || rawUri.trim().isEmpty()) {
            call.reject("Missing saved file URI.");
            return;
        }

        try {
            Context context = getContext();
            Uri contentUri = resolveShareableUri(context, rawUri.trim());

            Intent sendIntent = new Intent(Intent.ACTION_SEND);
            sendIntent.setType(mimeType);
            sendIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
            sendIntent.putExtra(Intent.EXTRA_SUBJECT, fileName);
            sendIntent.setClipData(ClipData.newRawUri(fileName, contentUri));
            sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            Intent chooser = Intent.createChooser(sendIntent, title);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(chooser);
            call.resolve(new JSObject().put("shared", true));
        } catch (Throwable err) {
            call.reject("Could not share document: " + (err.getMessage() != null ? err.getMessage() : "Unknown error."));
        }
    }

    @PluginMethod
    public void verifySavedFile(PluginCall call) {
        String rawUri = call.getString("uri");
        if (rawUri == null || rawUri.trim().isEmpty()) {
            call.resolve(new JSObject().put("exists", false));
            return;
        }
        try {
            Uri parsed = Uri.parse(rawUri.trim());
            if ("file".equalsIgnoreCase(parsed.getScheme()) && parsed.getPath() != null) {
                File f = new File(parsed.getPath());
                call.resolve(new JSObject().put("exists", f.exists() && f.length() > 0));
                return;
            }
            try (ParcelFileDescriptor pfd = getContext().getContentResolver().openFileDescriptor(parsed, "r")) {
                call.resolve(new JSObject().put("exists", pfd != null && pfd.getStatSize() > 0));
            }
        } catch (Throwable ignored) {
            call.resolve(new JSObject().put("exists", false));
        }
    }
}
