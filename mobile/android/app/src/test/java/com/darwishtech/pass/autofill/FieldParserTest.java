package com.darwishtech.pass.autofill;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class FieldParserTest {
    private static final String SETTINGS = "com.android.settings";

    @Test
    public void thePhonesLockIsNotAnAccount() {
        assertTrue(FieldParser.isPhoneLock(SETTINGS, "com.android.settings.password.ConfirmLockPassword"));
        assertTrue(FieldParser.isPhoneLock(SETTINGS, "com.android.settings.password.ConfirmLockPassword$InternalActivity"));
        assertTrue(FieldParser.isPhoneLock(SETTINGS, "com.android.settings.password.ChooseLockPassword"));
        assertTrue(FieldParser.isPhoneLock(SETTINGS, "com.android.settings.password.ConfirmLockPattern"));
        assertTrue(FieldParser.isPhoneLock(SETTINGS, "com.android.settings.MiuiConfirmLockPassword"));
        assertTrue(FieldParser.isPhoneLock("com.android.systemui", "com.android.systemui.keyguard.WorkLockActivity"));
    }

    @Test
    public void wifiAndOtherAppsStillFill() {
        assertFalse(FieldParser.isPhoneLock(SETTINGS, "com.android.settings.wifi.WifiDialogActivity"));
        assertFalse(FieldParser.isPhoneLock(SETTINGS, "com.android.settings.SubSettings"));
        assertFalse(FieldParser.isPhoneLock("com.example.bank", "com.example.bank.password.LoginActivity"));
    }
}
