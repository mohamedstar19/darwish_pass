package com.darwishtech.pass.autofill;

import android.app.assist.AssistStructure;
import android.content.Context;
import android.content.pm.PackageManager;
import android.app.assist.AssistStructure.ViewNode;
import android.text.InputType;
import android.util.Pair;
import android.view.View;
import android.view.ViewStructure;
import android.view.autofill.AutofillId;
import android.view.autofill.AutofillValue;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** Finds the username and password fields on a screen, and who the screen belongs to. */
public final class FieldParser {
    /**
     * Browsers we trust to report the site's real address. Inside any other app a web page's
     * address is ignored and the app is matched by its package name, so an app can't load a
     * bank's page in its own WebView and collect the bank's password.
     */
    static final Set<String> BROWSERS = new HashSet<>(Arrays.asList(
            "com.android.chrome", "com.chrome.beta", "com.chrome.dev", "com.chrome.canary",
            "org.chromium.chrome", "com.google.android.apps.chrome",
            "org.mozilla.firefox", "org.mozilla.firefox_beta", "org.mozilla.fenix", "org.mozilla.focus",
            "com.microsoft.emmx", "com.sec.android.app.sbrowser", "com.sec.android.app.sbrowser.beta",
            "com.opera.browser", "com.opera.mini.native", "com.opera.gx",
            "com.brave.browser", "com.duckduckgo.mobile.android", "com.vivaldi.browser",
            "com.kiwibrowser.browser", "com.mi.globalbrowser", "com.huawei.browser",
            "com.yandex.browser", "com.ecosia.android", "mark.via.gp"));

    private static final String SETTINGS = "com.android.settings";

    private static final String[] USER_WORDS = {
            "user", "email", "e-mail", "login", "logon", "account", "phone", "mobile", "identifier", "uname",
            "اسم", "مستخدم", "بريد", "ايميل", "إيميل", "هاتف", "موبايل", "جوال"};

    public final String packageName;
    /** The site, only when the screen is a trusted browser. */
    public final String domain;
    /** The phone's own PIN, pattern or password screen: nothing on it is an account's password. */
    public final boolean phoneLock;
    public final List<AutofillId> usernameIds = new ArrayList<>();
    public final List<AutofillId> passwordIds = new ArrayList<>();
    public String usernameValue;
    public String passwordValue;

    private String webDomain;
    private AutofillId lastTextField;
    private final List<AutofillId> textFields = new ArrayList<>();

    public FieldParser(AssistStructure structure) {
        packageName = structure.getActivityComponent().getPackageName();
        phoneLock = isPhoneLock(packageName, structure.getActivityComponent().getClassName());
        for (int i = 0; i < structure.getWindowNodeCount(); i++) walk(structure.getWindowNodeAt(i).getRootViewNode());
        if (usernameIds.isEmpty() && !passwordIds.isEmpty() && lastTextBeforePassword != null) {
            usernameIds.add(lastTextBeforePassword);
            usernameValue = lastTextBeforePasswordValue;
        }
        String d = webDomain == null ? null : webDomain.toLowerCase(Locale.ROOT).replaceAll("\\.$", "");
        if (d != null && d.startsWith("www.")) d = d.substring(4);
        domain = BROWSERS.contains(packageName) && d != null && !d.isEmpty() ? d : null;
    }

    /** Only the lock screens: Android's settings also ask for Wi-Fi passwords, which the vault can hold. */
    static boolean isPhoneLock(String pkg, String activity) {
        if (pkg.equals("com.android.systemui")) return true;
        if (!pkg.equals(SETTINGS)) return false;
        String a = activity.toLowerCase(Locale.ROOT);
        return a.contains(".password.") || a.contains("lockpassword") || a.contains("lockpattern");
    }

    public boolean hasFields() {
        return !usernameIds.isEmpty() || !passwordIds.isEmpty();
    }

    public AutofillId[] allIds() {
        List<AutofillId> all = new ArrayList<>(usernameIds);
        all.addAll(passwordIds);
        return all.toArray(new AutofillId[0]);
    }

    /** "chrome: example.com" style label for prompts: the site in a browser, else the app. */
    /** Where the user is, as they'd name it: the site, or the app's name (its package if hidden). */
    public String place(Context ctx) {
        return domain != null ? domain : appLabel(ctx, packageName);
    }

    public static String appLabel(Context ctx, String pkg) {
        try {
            PackageManager pm = ctx.getPackageManager();
            return pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString();
        } catch (Exception e) {
            return pkg;
        }
    }

    // ---------- walking the screen ----------

    private AutofillId lastTextBeforePassword;
    private String lastTextBeforePasswordValue;
    private String lastTextValue;

    private void walk(ViewNode node) {
        if (node == null) return;
        if (webDomain == null && node.getWebDomain() != null && !node.getWebDomain().isEmpty()) webDomain = node.getWebDomain();
        if (node.getVisibility() == View.VISIBLE) classify(node);
        for (int i = 0; i < node.getChildCount(); i++) walk(node.getChildAt(i));
    }

    private void classify(ViewNode node) {
        AutofillId id = node.getAutofillId();
        if (id == null || node.getAutofillType() != View.AUTOFILL_TYPE_TEXT) return;
        if (node.getImportantForAutofill() == View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
                || node.getImportantForAutofill() == View.IMPORTANT_FOR_AUTOFILL_NO) return;
        // A digits-only secret in Android's settings is the phone's or the SIM's PIN.
        if (SETTINGS.equals(packageName) && isPin(node.getInputType())) return;
        String value = textOf(node.getAutofillValue());
        if (isPassword(node)) {
            if (passwordIds.isEmpty()) {
                lastTextBeforePassword = lastTextField;
                lastTextBeforePasswordValue = lastTextValue;
            }
            passwordIds.add(id);
            if (passwordValue == null && value != null && !value.isEmpty()) passwordValue = value;
        } else if (isUsername(node)) {
            usernameIds.add(id);
            if (usernameValue == null && value != null && !value.isEmpty()) usernameValue = value;
        } else if (isTextInput(node)) {
            lastTextField = id;
            lastTextValue = value;
            textFields.add(id);
        }
    }

    private static String textOf(AutofillValue v) {
        return v != null && v.isText() ? v.getTextValue().toString() : null;
    }

    private static boolean isTextInput(ViewNode n) {
        ViewStructure.HtmlInfo html = n.getHtmlInfo();
        if (html != null) {
            if (!"input".equalsIgnoreCase(html.getTag())) return false;
            String type = attr(html, "type");
            return type == null || type.isEmpty() || type.equals("text") || type.equals("tel") || type.equals("email");
        }
        return (n.getInputType() & InputType.TYPE_MASK_CLASS) == InputType.TYPE_CLASS_TEXT
                || (n.getInputType() & InputType.TYPE_MASK_CLASS) == InputType.TYPE_CLASS_PHONE
                || (n.getClassName() != null && n.getClassName().contains("EditText"));
    }

    private static boolean isPassword(ViewNode n) {
        String[] hints = n.getAutofillHints();
        if (hints != null) for (String h : hints) {
            String l = h.toLowerCase(Locale.ROOT);
            if (l.contains("password") && !l.contains("otp")) return true;
        }
        ViewStructure.HtmlInfo html = n.getHtmlInfo();
        if (html != null) {
            String type = attr(html, "type");
            return "password".equalsIgnoreCase(type);
        }
        int t = n.getInputType();
        int cls = t & InputType.TYPE_MASK_CLASS, var = t & InputType.TYPE_MASK_VARIATION;
        if (cls == InputType.TYPE_CLASS_TEXT && (var == InputType.TYPE_TEXT_VARIATION_PASSWORD
                || var == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD
                || var == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD)) return true;
        return isPin(t);
    }

    private static boolean isPin(int inputType) {
        return (inputType & InputType.TYPE_MASK_CLASS) == InputType.TYPE_CLASS_NUMBER
                && (inputType & InputType.TYPE_MASK_VARIATION) == InputType.TYPE_NUMBER_VARIATION_PASSWORD;
    }

    private static boolean isUsername(ViewNode n) {
        String[] hints = n.getAutofillHints();
        if (hints != null) for (String h : hints) {
            String l = h.toLowerCase(Locale.ROOT);
            if (l.contains("username") || l.contains("email") || l.equals("phone") || l.contains("phonenumber")) return true;
        }
        ViewStructure.HtmlInfo html = n.getHtmlInfo();
        if (html != null) {
            if (!"input".equalsIgnoreCase(html.getTag())) return false;
            String type = attr(html, "type");
            if ("email".equalsIgnoreCase(type)) return true;
            String ac = attr(html, "autocomplete");
            if (ac != null && (ac.contains("username") || ac.contains("email"))) return true;
            if (type != null && !type.isEmpty() && !type.equals("text") && !type.equals("tel")) return false;
            return hasUserWord(attr(html, "name")) || hasUserWord(attr(html, "id"))
                    || hasUserWord(attr(html, "placeholder")) || hasUserWord(attr(html, "aria-label"));
        }
        int t = n.getInputType();
        int var = t & InputType.TYPE_MASK_VARIATION;
        if ((t & InputType.TYPE_MASK_CLASS) == InputType.TYPE_CLASS_TEXT
                && (var == InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS || var == InputType.TYPE_TEXT_VARIATION_WEB_EMAIL_ADDRESS)) return true;
        if (!isTextInput(n)) return false;
        return hasUserWord(n.getIdEntry()) || hasUserWord(n.getHint() == null ? null : n.getHint().toString());
    }

    private static boolean hasUserWord(String s) {
        if (s == null || s.isEmpty()) return false;
        String l = s.toLowerCase(Locale.ROOT);
        for (String w : USER_WORDS) if (l.contains(w)) return true;
        return false;
    }

    private static String attr(ViewStructure.HtmlInfo html, String name) {
        List<Pair<String, String>> attrs = html.getAttributes();
        if (attrs == null) return null;
        for (Pair<String, String> p : attrs) if (name.equalsIgnoreCase(p.first)) return p.second == null ? null : p.second.toLowerCase(Locale.ROOT);
        return null;
    }
}
