package com.darwishtech.pass.autofill;

import android.app.KeyguardManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import com.darwishtech.pass.KeystoreRsa;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * The phone's copy of the sign-in entries, for filling other apps.
 *
 * The app writes it after the vault is unlocked: the entries are encrypted with a fresh AES-256
 * key, and that key is wrapped with an RSA key kept in the Android Keystore. Wrapping needs only
 * the public key; unwrapping needs the private key, which the Keystore releases only right after
 * the fingerprint or screen lock. So the copy can be refreshed while the phone is unlocked, but
 * nothing can read it without the user.
 */
public final class AutofillIndex {
    private static final String KEY_ALIAS = "darwish_autofill";
    private static final String FILE = "autofill-index.json";
    private static final String PREFS = "darwish_autofill";
    /** After an unlock, entries stay open this long, so a two-page sign-in asks only once. */
    private static final long OPEN_MS = 2 * 60 * 1000;

    private static List<Entry> openEntries;
    private static long openUntil;

    private AutofillIndex() {}

    public static final class Entry {
        public final String id, title, label, username, password;
        public final List<String> domains = new ArrayList<>();
        public final List<String> apps = new ArrayList<>();

        Entry(JSONObject o) throws JSONException {
            id = o.getString("id");
            title = o.optString("title");
            label = o.optString("label");
            username = o.optString("username");
            password = o.optString("password");
            JSONArray d = o.optJSONArray("domains");
            for (int i = 0; d != null && i < d.length(); i++) domains.add(d.getString(i).toLowerCase(Locale.ROOT));
            JSONArray a = o.optJSONArray("apps");
            for (int i = 0; a != null && i < a.length(); i++) apps.add(a.getString(i).toLowerCase(Locale.ROOT));
        }

        /** "Router (Clinic)": the label is what tells apart entries with the same username. */
        public String name() {
            String t = title.isEmpty() ? username : title;
            return label.isEmpty() ? t : t + " (" + label + ")";
        }

        /** Same rule as entryMatches() in web/src/native/autofill.ts. */
        boolean matches(String domain, String app) {
            if (domain != null) {
                for (String d : domains) if (domain.equals(d) || domain.endsWith("." + d)) return true;
                return false;
            }
            return app != null && apps.contains(app.toLowerCase(Locale.ROOT)); // as in com.Slack
        }
    }

    // ---------- state ----------

    public static boolean isDeviceSecure(Context ctx) {
        KeyguardManager km = ctx.getSystemService(KeyguardManager.class);
        return km != null && km.isDeviceSecure();
    }

    public static boolean exists(Context ctx) {
        return file(ctx).exists();
    }

    /** Entries opened in the last two minutes, or null. */
    public static synchronized List<Entry> openedEntries() {
        if (openEntries == null || System.currentTimeMillis() > openUntil) {
            openEntries = null;
            return null;
        }
        return openEntries;
    }

    public static synchronized void forgetOpened() {
        openEntries = null;
    }

    private static File file(Context ctx) {
        return new File(ctx.getFilesDir(), FILE);
    }

    // ---------- writing (no unlock needed) ----------

    public static synchronized void save(Context ctx, String entriesJson) throws Exception {
        if (!KeystoreRsa.exists(KEY_ALIAS)) createKey();
        SecretKey aes = KeyGenerator.getInstance("AES").generateKey();
        byte[] iv = new byte[12];
        new SecureRandom().nextBytes(iv);
        Cipher gcm = Cipher.getInstance("AES/GCM/NoPadding");
        gcm.init(Cipher.ENCRYPT_MODE, aes, new GCMParameterSpec(128, iv));
        byte[] ct = gcm.doFinal(entriesJson.getBytes(StandardCharsets.UTF_8));
        byte[] wrapped = KeystoreRsa.seal(KEY_ALIAS, aes.getEncoded());

        JSONObject out = new JSONObject();
        out.put("v", 1);
        out.put("key", b64(wrapped));
        out.put("iv", b64(iv));
        out.put("data", b64(ct));
        File tmp = new File(ctx.getFilesDir(), FILE + ".tmp");
        try (FileOutputStream fo = new FileOutputStream(tmp)) {
            fo.write(out.toString().getBytes(StandardCharsets.UTF_8));
        }
        if (!tmp.renameTo(file(ctx))) throw new IllegalStateException("rename");
        forgetOpened(); // the next fill reads the new copy
    }

    public static synchronized void clear(Context ctx) {
        //noinspection ResultOfMethodCallIgnored
        file(ctx).delete();
        forgetOpened();
        prefs(ctx).edit().remove("links").apply();
        KeystoreRsa.delete(KEY_ALIAS);
    }

    private static void createKey() throws Exception {
        KeyGenParameterSpec.Builder spec = KeystoreRsa.spec(KEY_ALIAS);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            // Every use needs a fresh fingerprint or screen-lock check.
            spec.setUserAuthenticationParameters(0,
                    KeyProperties.AUTH_BIOMETRIC_STRONG | KeyProperties.AUTH_DEVICE_CREDENTIAL);
        } else {
            // Android 9-10 can't tie the screen lock to one use: allow 30 seconds after the check.
            //noinspection deprecation
            spec.setUserAuthenticationValidityDurationSeconds(30);
        }
        KeystoreRsa.create(spec.build());
    }

    // ---------- reading (after the user unlocks) ----------

    /** A cipher ready to unwrap the copy's key; hand it to BiometricPrompt as the CryptoObject. */
    public static Cipher unwrapCipher() throws Exception {
        return KeystoreRsa.openCipher(KEY_ALIAS);
    }

    /** Opens the copy with a cipher the user just unlocked, and keeps it open for two minutes. */
    public static synchronized List<Entry> open(Context ctx, Cipher unlocked) throws Exception {
        JSONObject in = new JSONObject(new String(Files.readAllBytes(file(ctx).toPath()), StandardCharsets.UTF_8));
        byte[] raw = unlocked.doFinal(unb64(in.getString("key")));
        Cipher gcm = Cipher.getInstance("AES/GCM/NoPadding");
        gcm.init(Cipher.DECRYPT_MODE, new SecretKeySpec(raw, "AES"), new GCMParameterSpec(128, unb64(in.getString("iv"))));
        java.util.Arrays.fill(raw, (byte) 0);
        JSONArray arr = new JSONArray(new String(gcm.doFinal(unb64(in.getString("data"))), StandardCharsets.UTF_8));
        List<Entry> out = new ArrayList<>();
        for (int i = 0; i < arr.length(); i++) out.add(new Entry(arr.getJSONObject(i)));
        openEntries = out;
        openUntil = System.currentTimeMillis() + OPEN_MS;
        return out;
    }

    // ---------- matching ----------

    /** Entries for this site (domain, from a browser) or app (package name). */
    public static List<Entry> matches(Context ctx, List<Entry> all, String domain, String app) {
        List<String> linked = new ArrayList<>();
        String target = domain != null ? "https://" + domain : "androidapp://" + app;
        for (String[] l : links(ctx)) if (l[1].equalsIgnoreCase(target)) linked.add(l[0]);
        List<Entry> out = new ArrayList<>();
        for (Entry e : all) if (e.matches(domain, app) || linked.contains(e.id)) out.add(e);
        return out;
    }

    // ---------- "remember for this app" ----------

    public static synchronized void addLink(Context ctx, String id, String uri) {
        try {
            JSONArray arr = new JSONArray(prefs(ctx).getString("links", "[]"));
            arr.put(new JSONObject().put("id", id).put("uri", uri));
            prefs(ctx).edit().putString("links", arr.toString()).apply();
        } catch (JSONException ignored) {
            // keep the old list
        }
    }

    static List<String[]> links(Context ctx) {
        List<String[]> out = new ArrayList<>();
        try {
            JSONArray arr = new JSONArray(prefs(ctx).getString("links", "[]"));
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.getJSONObject(i);
                out.add(new String[] {o.getString("id"), o.getString("uri")});
            }
        } catch (JSONException ignored) {
            // none
        }
        return out;
    }

    /** Hands the links to the vault (which adds them to the entries) and forgets them here. */
    public static synchronized JSONArray takeLinks(Context ctx) throws JSONException {
        JSONArray arr = new JSONArray(prefs(ctx).getString("links", "[]"));
        prefs(ctx).edit().remove("links").apply();
        return arr;
    }

    // ---------- helpers ----------

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static String b64(byte[] b) {
        return Base64.encodeToString(b, Base64.NO_WRAP);
    }

    private static byte[] unb64(String s) {
        return Base64.decode(s, Base64.NO_WRAP);
    }
}
