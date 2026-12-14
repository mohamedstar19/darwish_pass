package com.darwishtech.pass.autofill;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.view.autofill.AutofillManager;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** The vault's side of autofill (see web/src/native/autofill.ts). */
@CapacitorPlugin(name = "DarwishAutofill")
public class AutofillPlugin extends Plugin {

    @Override
    public void load() {
        PendingSaves.setListener(() -> getActivity().runOnUiThread(this::deliverSaves));
        deliverSaves();
    }

    @Override
    protected void handleOnResume() {
        deliverSaves();
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        deliverSaves();
    }

    /** Passwords typed in other apps: the vault asks the user how to save each one. */
    private void deliverSaves() {
        for (PendingSaves.Item s : PendingSaves.drain()) {
            JSObject o = new JSObject();
            o.put("username", s.username);
            o.put("password", s.password);
            if (s.domain != null) o.put("domain", s.domain);
            if (s.app != null) o.put("app", s.app);
            if (s.appName != null) o.put("appName", s.appName);
            if (s.filledId != null) o.put("filledId", s.filledId);
            notifyListeners("saveRequest", o, true);
        }
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject();
        boolean supported = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P;
        AutofillManager am = getContext().getSystemService(AutofillManager.class);
        r.put("supported", supported && am != null && am.isAutofillSupported());
        r.put("enabled", am != null && am.hasEnabledAutofillServices());
        r.put("ready", AutofillIndex.exists(getContext()));
        r.put("secure", AutofillIndex.isDeviceSecure(getContext()));
        call.resolve(r);
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_REQUEST_SET_AUTOFILL_SERVICE)
                .setData(Uri.parse("package:" + getContext().getPackageName()));
        try {
            getActivity().startActivity(i);
        } catch (ActivityNotFoundException e) {
            getActivity().startActivity(new Intent(Settings.ACTION_SETTINGS));
        }
        call.resolve();
    }

    @PluginMethod
    public void setIndex(PluginCall call) {
        JSArray entries = call.getArray("entries");
        if (entries == null) {
            call.reject("entries required");
            return;
        }
        if (!AutofillIndex.isDeviceSecure(getContext())) {
            call.reject("no screen lock", "insecure");
            return;
        }
        try {
            AutofillIndex.save(getContext(), entries.toString());
            call.resolve();
        } catch (Exception e) {
            call.reject("could not save", "failed", e);
        }
    }

    @PluginMethod
    public void clearIndex(PluginCall call) {
        AutofillIndex.clear(getContext());
        call.resolve();
    }

    @PluginMethod
    public void takeLinks(PluginCall call) {
        try {
            JSObject r = new JSObject();
            r.put("links", new JSArray(AutofillIndex.takeLinks(getContext()).toString()));
            call.resolve(r);
        } catch (Exception e) {
            call.reject("could not read", e);
        }
    }
}
