package com.darwishtech.pass.autofill;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.IntentSender;
import android.os.Build;
import android.service.autofill.Dataset;
import android.service.autofill.FillResponse;
import android.service.autofill.SaveInfo;
import android.view.autofill.AutofillId;
import android.view.autofill.AutofillValue;
import android.widget.RemoteViews;

import com.darwishtech.pass.R;

import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

/** Builds what Android shows under a sign-in field. */
@SuppressWarnings("deprecation") // the RemoteViews forms work on every Android version we support
final class Responses {
    static final String EXTRA_MODE = "mode";
    static final String MODE_UNLOCK = "unlock";
    static final String MODE_PICK = "pick";
    private static final int MAX_SUGGESTIONS = 8;
    private static final AtomicInteger requestCodes = new AtomicInteger(1);

    private Responses() {}

    static RemoteViews row(Context ctx, String title, String subtitle) {
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.autofill_item);
        v.setTextViewText(R.id.autofill_title, title);
        v.setTextViewText(R.id.autofill_subtitle, subtitle == null ? "" : subtitle);
        return v;
    }

    /** Locked: one row, "Unlock Darwish Pass", that opens the fingerprint / screen-lock check. */
    static FillResponse locked(Context ctx, FieldParser p) {
        FillResponse.Builder b = new FillResponse.Builder()
                .setAuthentication(p.allIds(), unlockSender(ctx, MODE_UNLOCK),
                        row(ctx, ctx.getString(R.string.autofill_unlock), p.place(ctx)));
        addSaveInfo(b, p);
        return b.build();
    }

    /** Unlocked: one row per matching entry (each with its own password), then "Search". */
    static FillResponse unlocked(Context ctx, FieldParser p, List<AutofillIndex.Entry> all) {
        FillResponse.Builder b = new FillResponse.Builder();
        List<AutofillIndex.Entry> found = AutofillIndex.matches(ctx, all, p.domain, p.packageName);
        for (int i = 0; i < found.size() && i < MAX_SUGGESTIONS; i++) b.addDataset(dataset(ctx, p, found.get(i)));
        Dataset.Builder search = new Dataset.Builder(row(ctx, ctx.getString(R.string.autofill_search), p.place(ctx)));
        for (AutofillId id : p.allIds()) search.setValue(id, null);
        search.setAuthentication(unlockSender(ctx, MODE_PICK));
        b.addDataset(search.build());
        addSaveInfo(b, p);
        return b.build();
    }

    static Dataset dataset(Context ctx, FieldParser p, AutofillIndex.Entry e) {
        String sub = e.username.isEmpty() ? ctx.getString(R.string.autofill_no_username) : e.username;
        Dataset.Builder d = new Dataset.Builder(row(ctx, e.name(), sub));
        d.setId(e.id);
        for (AutofillId id : p.usernameIds) d.setValue(id, AutofillValue.forText(e.username));
        for (AutofillId id : p.passwordIds) d.setValue(id, AutofillValue.forText(e.password));
        return d.build();
    }

    private static void addSaveInfo(FillResponse.Builder b, FieldParser p) {
        if (p.passwordIds.isEmpty()) return;
        int type = SaveInfo.SAVE_DATA_TYPE_PASSWORD | (p.usernameIds.isEmpty() ? 0 : SaveInfo.SAVE_DATA_TYPE_USERNAME);
        SaveInfo.Builder s = new SaveInfo.Builder(type, p.passwordIds.toArray(new AutofillId[0]))
                .setFlags(SaveInfo.FLAG_SAVE_ON_ALL_VIEWS_INVISIBLE);
        if (!p.usernameIds.isEmpty()) s.setOptionalIds(p.usernameIds.toArray(new AutofillId[0]));
        b.setSaveInfo(s.build());
    }

    private static IntentSender unlockSender(Context ctx, String mode) {
        Intent i = new Intent(ctx, UnlockActivity.class).putExtra(EXTRA_MODE, mode);
        // Mutable: Android adds the screen's structure to this intent before starting it.
        int flags = PendingIntent.FLAG_CANCEL_CURRENT
                | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
        return PendingIntent.getActivity(ctx, requestCodes.incrementAndGet(), i, flags).getIntentSender();
    }
}
