package com.darwishtech.pass.files;

import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Saves a file where the user chooses (see web/src/native/save-file.ts).
 *
 * The place is chosen first and the content arrives in a second call. Capacitor keeps the data of
 * the call that opens another screen in the activity's saved state, which Android stores outside
 * the app and limits to about 1 MB, and an export can be a large list of plain passwords.
 */
@CapacitorPlugin(name = "DarwishFiles")
public class FilesPlugin extends Plugin {

    /** The place chosen last, until its content is written. */
    private Uri target;

    @PluginMethod
    public void choose(PluginCall call) {
        target = null;
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType(call.getString("type", "application/octet-stream"))
                .putExtra(Intent.EXTRA_TITLE, call.getString("name", "darwish-pass"));
        try {
            startActivityForResult(call, i, "chosen");
        } catch (ActivityNotFoundException e) {
            call.reject("no_file_app");
        }
    }

    @ActivityCallback
    private void chosen(PluginCall call, ActivityResult result) {
        Intent data = result.getData();
        Uri uri = data == null ? null : data.getData();
        // Android closed the app while the user was choosing: the page that had the content is gone.
        if (call == null || PluginCall.CALLBACK_ID_DANGLING.equals(call.getCallbackId())) {
            if (uri != null) removeIfEmpty(uri);
            return;
        }
        target = uri;
        call.resolve(new JSObject().put("chosen", uri != null));
    }

    @PluginMethod
    public void write(PluginCall call) {
        Uri uri = target;
        target = null;
        String content = call.getString("content");
        if (uri == null || content == null) {
            call.reject("nothing_to_write");
            return;
        }
        // The user may have picked a file that was already there: only a new one is removed on failure.
        boolean isNew = isEmpty(uri);
        try (OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
            if (out == null) throw new IOException("no stream");
            out.write(content.getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            if (isNew) remove(uri);
            call.reject("write_failed");
            return;
        }
        call.resolve();
    }

    private boolean isEmpty(Uri uri) {
        ContentResolver files = getContext().getContentResolver();
        try (Cursor c = files.query(uri, new String[] {OpenableColumns.SIZE}, null, null, null)) {
            return c != null && c.moveToFirst() && !c.isNull(0) && c.getLong(0) == 0;
        } catch (Exception e) {
            return false;
        }
    }

    private void removeIfEmpty(Uri uri) {
        if (isEmpty(uri)) remove(uri);
    }

    private void remove(Uri uri) {
        try {
            DocumentsContract.deleteDocument(getContext().getContentResolver(), uri);
        } catch (Exception ignored) {
            // The place doesn't allow removing files: an empty one stays there.
        }
    }
}
