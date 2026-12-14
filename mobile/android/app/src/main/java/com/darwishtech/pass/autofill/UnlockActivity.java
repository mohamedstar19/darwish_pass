package com.darwishtech.pass.autofill;

import android.app.assist.AssistStructure;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.text.Editable;
import android.text.TextWatcher;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.autofill.AutofillManager;
import android.widget.BaseAdapter;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;

import com.darwishtech.pass.R;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import javax.crypto.Cipher;

/**
 * Opened from a suggestion under a sign-in field: checks the fingerprint or screen lock, opens
 * the phone's copy of the entries, then either lists the matches (unlock) or lets the user search
 * every entry and pick one (pick).
 */
public class UnlockActivity extends AppCompatActivity {
    private FieldParser parser;
    private String mode;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        mode = getIntent().getStringExtra(Responses.EXTRA_MODE);
        @SuppressWarnings("deprecation")
        AssistStructure structure = getIntent().getParcelableExtra(AutofillManager.EXTRA_ASSIST_STRUCTURE);
        if (structure == null || !AutofillIndex.exists(this)) {
            cancel();
            return;
        }
        parser = new FieldParser(structure);
        List<AutofillIndex.Entry> open = AutofillIndex.openedEntries();
        if (open != null) proceed(open);
        else authenticate();
    }

    // ---------- fingerprint / screen lock ----------

    private void authenticate() {
        final boolean perUse = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R;
        Cipher cipher = null;
        if (perUse) {
            try {
                cipher = AutofillIndex.unwrapCipher();
            } catch (KeyPermanentlyInvalidatedException e) {
                keyLost();
                return;
            } catch (Exception e) {
                cancel();
                return;
            }
        }
        int allowed = perUse
                ? BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.DEVICE_CREDENTIAL
                : BiometricManager.Authenticators.BIOMETRIC_WEAK | BiometricManager.Authenticators.DEVICE_CREDENTIAL;
        BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                .setTitle(getString(R.string.autofill_prompt_title))
                .setSubtitle(getString(R.string.autofill_prompt_subtitle, parser.place(this)))
                .setAllowedAuthenticators(allowed)
                .build();
        BiometricPrompt prompt = new BiometricPrompt(this, ContextCompat.getMainExecutor(this), new BiometricPrompt.AuthenticationCallback() {
            @Override
            public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                try {
                    Cipher c = perUse && result.getCryptoObject() != null ? result.getCryptoObject().getCipher() : AutofillIndex.unwrapCipher();
                    proceed(AutofillIndex.open(UnlockActivity.this, c));
                } catch (KeyPermanentlyInvalidatedException e) {
                    keyLost();
                } catch (Exception e) {
                    cancel();
                }
            }

            @Override
            public void onAuthenticationError(int code, @NonNull CharSequence msg) {
                cancel();
            }
        });
        if (cipher != null) prompt.authenticate(info, new BiometricPrompt.CryptoObject(cipher));
        else prompt.authenticate(info);
    }

    /** A new fingerprint was added, so Android retired the key: the app must make a new copy. */
    private void keyLost() {
        AutofillIndex.clear(this);
        Toast.makeText(this, R.string.autofill_reset, Toast.LENGTH_LONG).show();
        cancel();
    }

    private void proceed(List<AutofillIndex.Entry> entries) {
        if (Responses.MODE_PICK.equals(mode)) {
            showPicker(entries);
            return;
        }
        Intent data = new Intent().putExtra(AutofillManager.EXTRA_AUTHENTICATION_RESULT, Responses.unlocked(this, parser, entries));
        setResult(RESULT_OK, data);
        finish();
    }

    private void cancel() {
        setResult(RESULT_CANCELED);
        finish();
    }

    // ---------- picker ----------

    private void showPicker(List<AutofillIndex.Entry> entries) {
        boolean night = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        int bg = night ? 0xFF14363F : 0xFFFFFFFF, fg = night ? 0xFFE6EEF0 : 0xFF14232A, fg2 = night ? 0xFF9DB6BE : 0xFF4C6670;

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0x99000000);
        root.setOnClickListener(v -> cancel());

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(20), dp(18), dp(20), dp(12));
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(bg);
        shape.setCornerRadius(dp(16));
        card.setBackground(shape);
        card.setClickable(true);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(480), Gravity.CENTER);
        lp.setMargins(dp(16), dp(24), dp(16), dp(24));
        root.addView(card, lp);

        TextView title = new TextView(this);
        title.setText(R.string.picker_title);
        title.setTextColor(fg);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        card.addView(title);

        TextView where = new TextView(this);
        where.setText(parser.place(this));
        where.setTextColor(fg2);
        where.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        where.setTextDirection(View.TEXT_DIRECTION_LTR);
        card.addView(where);

        EditText search = new EditText(this);
        search.setHint(R.string.picker_search_hint);
        search.setSingleLine(true);
        search.setTextColor(fg);
        search.setHintTextColor(fg2);
        card.addView(search);

        CheckBox remember = new CheckBox(this);
        remember.setText(getString(R.string.picker_remember, parser.place(this)));
        remember.setTextColor(fg);
        remember.setChecked(AutofillIndex.matches(this, entries, parser.domain, parser.packageName).isEmpty());
        card.addView(remember);

        ListView list = new ListView(this);
        list.setDivider(null);
        TextView empty = new TextView(this);
        empty.setText(R.string.picker_empty);
        empty.setTextColor(fg2);
        empty.setPadding(0, dp(12), 0, dp(12));
        card.addView(empty);
        list.setEmptyView(empty);
        card.addView(list, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        Button close = new Button(this, null, android.R.attr.borderlessButtonStyle);
        close.setText(android.R.string.cancel);
        close.setTextColor(0xFFB07C1F);
        close.setOnClickListener(v -> cancel());
        LinearLayout.LayoutParams clp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        clp.gravity = Gravity.END;
        card.addView(close, clp);

        EntryAdapter adapter = new EntryAdapter(entries, fg, fg2);
        list.setAdapter(adapter);
        list.setOnItemClickListener((parent, view, pos, id) -> {
            AutofillIndex.Entry e = adapter.getItem(pos);
            if (remember.isChecked()) {
                AutofillIndex.addLink(this, e.id, parser.domain != null ? "https://" + parser.domain : "androidapp://" + parser.packageName);
            }
            setResult(RESULT_OK, new Intent().putExtra(AutofillManager.EXTRA_AUTHENTICATION_RESULT, Responses.dataset(this, parser, e)));
            finish();
        });
        search.addTextChangedListener(new TextWatcher() {
            public void beforeTextChanged(CharSequence s, int a, int b, int c) {}
            public void onTextChanged(CharSequence s, int a, int b, int c) {}
            public void afterTextChanged(Editable s) {
                adapter.filter(s.toString());
            }
        });
        setContentView(root);
    }

    private int dp(int v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    private final class EntryAdapter extends BaseAdapter {
        private final List<AutofillIndex.Entry> all;
        private List<AutofillIndex.Entry> shown;
        private final int fg, fg2;

        EntryAdapter(List<AutofillIndex.Entry> all, int fg, int fg2) {
            this.all = all;
            this.shown = new ArrayList<>(all);
            this.fg = fg;
            this.fg2 = fg2;
        }

        void filter(String q) {
            String l = q.trim().toLowerCase(Locale.ROOT);
            shown = new ArrayList<>();
            for (AutofillIndex.Entry e : all) {
                String hay = (e.title + " " + e.label + " " + e.username + " " + String.join(" ", e.domains) + " " + String.join(" ", e.apps)).toLowerCase(Locale.ROOT);
                if (l.isEmpty() || hay.contains(l)) shown.add(e);
            }
            notifyDataSetChanged();
        }

        @Override
        public int getCount() {
            return shown.size();
        }

        @Override
        public AutofillIndex.Entry getItem(int position) {
            return shown.get(position);
        }

        @Override
        public long getItemId(int position) {
            return position;
        }

        @Override
        public View getView(int position, View convertView, ViewGroup parent) {
            LinearLayout row = new LinearLayout(UnlockActivity.this);
            row.setOrientation(LinearLayout.VERTICAL);
            row.setPadding(0, dp(10), 0, dp(10));
            AutofillIndex.Entry e = getItem(position);
            TextView name = new TextView(UnlockActivity.this);
            name.setText(e.name());
            name.setTextColor(fg);
            name.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
            TextView user = new TextView(UnlockActivity.this);
            user.setText(e.username.isEmpty() ? getString(R.string.autofill_no_username) : e.username);
            user.setTextColor(fg2);
            user.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
            user.setTextDirection(View.TEXT_DIRECTION_LTR);
            user.setGravity(Gravity.START);
            row.addView(name);
            row.addView(user);
            return row;
        }
    }
}
