package com.darwishtech.pass.autofill;

import android.app.PendingIntent;
import android.app.assist.AssistStructure;
import android.content.Intent;
import android.os.CancellationSignal;
import android.service.autofill.AutofillService;
import android.service.autofill.FillCallback;
import android.service.autofill.FillContext;
import android.service.autofill.FillEventHistory;
import android.service.autofill.FillRequest;
import android.service.autofill.SaveCallback;
import android.service.autofill.SaveRequest;

import java.util.List;

/**
 * Android's autofill service. Offers the vault's entries under sign-in fields in other apps and
 * in browsers, and offers to save a password the user typed.
 */
public class DarwishAutofillService extends AutofillService {

    @Override
    public void onFillRequest(FillRequest request, CancellationSignal cancel, FillCallback callback) {
        try {
            List<FillContext> contexts = request.getFillContexts();
            FieldParser p = new FieldParser(contexts.get(contexts.size() - 1).getStructure());
            // Never fill Darwish Pass itself, the phone's lock, screens with no sign-in fields, or before autofill is on.
            if (getPackageName().equals(p.packageName) || p.phoneLock || !p.hasFields() || !AutofillIndex.exists(this)) {
                callback.onSuccess(null);
                return;
            }
            List<AutofillIndex.Entry> open = AutofillIndex.openedEntries();
            callback.onSuccess(open != null ? Responses.unlocked(this, p, open) : Responses.locked(this, p));
        } catch (Exception e) {
            callback.onSuccess(null);
        }
    }

    @Override
    public void onSaveRequest(SaveRequest request, SaveCallback callback) {
        try {
            List<FillContext> contexts = request.getFillContexts();
            AssistStructure last = contexts.get(contexts.size() - 1).getStructure();
            FieldParser p = new FieldParser(last);
            String username = p.usernameValue;
            // A sign-in split over two screens: the username was on an earlier one.
            for (int i = contexts.size() - 2; username == null && i >= 0; i--) username = new FieldParser(contexts.get(i).getStructure()).usernameValue;
            if (p.passwordValue == null || p.passwordValue.isEmpty() || getPackageName().equals(p.packageName) || p.phoneLock) {
                callback.onSuccess();
                return;
            }
            PendingSaves.Item item = new PendingSaves.Item();
            item.username = username == null ? "" : username;
            item.password = p.passwordValue;
            item.domain = p.domain;
            item.app = p.domain == null ? p.packageName : null;
            item.appName = FieldParser.appLabel(this, p.packageName);
            item.filledId = lastFilledId();
            PendingSaves.add(item);

            // Open the vault to finish saving: it asks whether this is a new entry or an update.
            Intent open = new Intent(this, SaveActivity.class);
            PendingIntent pi = PendingIntent.getActivity(this, 0, open,
                    PendingIntent.FLAG_CANCEL_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            callback.onSuccess(pi.getIntentSender());
        } catch (Exception e) {
            callback.onFailure(e.getMessage() == null ? "error" : e.getMessage());
        }
    }

    /** Which suggestion the user picked on this screen, if any. */
    private String lastFilledId() {
        FillEventHistory history = getFillEventHistory();
        if (history == null || history.getEvents() == null) return null;
        String id = null;
        for (FillEventHistory.Event e : history.getEvents()) {
            if (e.getType() == FillEventHistory.Event.TYPE_DATASET_SELECTED && e.getDatasetId() != null) id = e.getDatasetId();
        }
        return id;
    }
}
