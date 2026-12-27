package com.darwishtech.pass.unlock;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.webkit.WebView;

import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricManager.Authenticators;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;

import com.darwishtech.pass.KeystoreRsa;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.nio.charset.StandardCharsets;
import java.security.UnrecoverableKeyException;

import javax.crypto.Cipher;

/**
 * Opens the vault with a fingerprint or face (see web/src/native/quick-unlock.ts).
 *
 * The vault's keys are sealed with a Keystore key that opens for one use, right after a fingerprint
 * or face that Android counts as strong. The screen lock's PIN doesn't open it, and Android retires
 * the key when a fingerprint or face is added: someone who knows the PIN can't add their own finger
 * and open the vault.
 */
@CapacitorPlugin(name = "DarwishUnlock")
public class UnlockPlugin extends Plugin {
    private static final String KEY_ALIAS = "darwish_unlock";
    private static final String PREFS = "darwish_unlock";

    @PluginMethod
    public void status(PluginCall call) {
        int can = BiometricManager.from(getContext()).canAuthenticate(Authenticators.BIOMETRIC_STRONG);
        JSObject r = new JSObject();
        r.put("available", can == BiometricManager.BIOMETRIC_SUCCESS ? "yes"
                : can == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED ? "none" : "no");
        call.resolve(r);
    }

    /** Seals the keys. Asks nothing, so it can also replace them after the master password changes. */
    @PluginMethod
    public void save(PluginCall call) {
        String user = call.getString("user");
        String secret = call.getString("secret");
        if (user == null || secret == null) {
            call.reject("user and secret required", "failed");
            return;
        }
        try {
            if (!KeystoreRsa.exists(KEY_ALIAS)) createKey();
            byte[] sealed = KeystoreRsa.seal(KEY_ALIAS, secret.getBytes(StandardCharsets.UTF_8));
            prefs().edit().putString("user", user).putString("data", Base64.encodeToString(sealed, Base64.NO_WRAP)).apply();
            call.resolve();
        } catch (Exception e) {
            call.reject("could not save", "failed", e);
        }
    }

    @PluginMethod
    public void clear(PluginCall call) {
        forget();
        call.resolve();
    }

    /** Asks for the fingerprint or face and returns the keys. Rejects with cancelled, locked, changed or failed. */
    @PluginMethod
    public void open(PluginCall call) {
        String data = prefs().getString("data", null);
        if (data == null || !prefs().getString("user", "").equals(call.getString("user"))) {
            call.reject("nothing saved", "changed");
            return;
        }
        BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                .setTitle(call.getString("title", ""))
                .setSubtitle(call.getString("subtitle", ""))
                .setNegativeButtonText(call.getString("cancel", "Cancel"))
                .setAllowedAuthenticators(Authenticators.BIOMETRIC_STRONG)
                .setConfirmationRequired(false) // a face is enough, without another tap
                .build();
        byte[] sealed = Base64.decode(data, Base64.NO_WRAP);
        getActivity().runOnUiThread(() -> afterDrawing(() -> ask(call, info, sealed, true)));
    }

    /**
     * Runs it once the page is on the screen. When the app has just been opened, a prompt on top of the
     * first drawing makes a slow phone stop answering for seconds.
     */
    private void afterDrawing(Runnable then) {
        WebView page = getBridge().getWebView();
        page.postVisualStateCallback(0, new WebView.VisualStateCallback() {
            @Override
            public void onComplete(long id) {
                page.postOnAnimation(() -> page.postOnAnimation(then)); // the frame that draws it, then the one after
            }
        });
    }

    private void ask(PluginCall call, BiometricPrompt.PromptInfo info, byte[] sealed, boolean mayRepeat) {
        // On its way to the background: Android would drop the prompt without an answer.
        if (getActivity().getSupportFragmentManager().isStateSaved()) {
            call.reject("in the background", "cancelled");
            return;
        }
        Cipher cipher;
        try {
            cipher = KeystoreRsa.openCipher(KEY_ALIAS);
        } catch (KeyPermanentlyInvalidatedException | UnrecoverableKeyException | IllegalStateException e) {
            forget();
            call.reject("fingerprints changed", "changed");
            return;
        } catch (Exception e) {
            call.reject("could not open", "failed", e);
            return;
        }
        new BiometricPrompt(getActivity(), ContextCompat.getMainExecutor(getContext()), new BiometricPrompt.AuthenticationCallback() {
            @Override
            public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                try {
                    byte[] secret = result.getCryptoObject().getCipher().doFinal(sealed);
                    JSObject r = new JSObject();
                    r.put("secret", new String(secret, StandardCharsets.UTF_8));
                    call.resolve(r);
                } catch (Exception e) {
                    // After too many wrong tries Android asks for the PIN inside this same prompt, and then the
                    // Keystore refuses even the right finger: this use of the key was spent on the PIN. Ask afresh,
                    // once this prompt has closed (it closes right after this callback and would take a new one with it).
                    if (mayRepeat) ContextCompat.getMainExecutor(getContext()).execute(() -> ask(call, info, sealed, false));
                    else call.reject("could not open", "failed", e);
                }
            }

            @Override
            public void onAuthenticationError(int code, @NonNull CharSequence msg) {
                call.reject(msg.toString(), reason(code));
            }
        }).authenticate(info, new BiometricPrompt.CryptoObject(cipher));
    }

    private static String reason(int code) {
        switch (code) {
            case BiometricPrompt.ERROR_NEGATIVE_BUTTON:
            case BiometricPrompt.ERROR_USER_CANCELED:
            case BiometricPrompt.ERROR_CANCELED:
            case BiometricPrompt.ERROR_TIMEOUT:
                return "cancelled";
            case BiometricPrompt.ERROR_LOCKOUT:
            case BiometricPrompt.ERROR_LOCKOUT_PERMANENT:
                return "locked";
            default:
                return "failed";
        }
    }

    private static void createKey() throws Exception {
        KeyGenParameterSpec.Builder spec = KeystoreRsa.spec(KEY_ALIAS).setInvalidatedByBiometricEnrollment(true);
        // Android 9-10: a key without a time limit already means a fingerprint or face for every use.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            spec.setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG);
        }
        KeystoreRsa.create(spec.build());
    }

    private void forget() {
        prefs().edit().clear().apply();
        KeystoreRsa.delete(KEY_ALIAS);
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
