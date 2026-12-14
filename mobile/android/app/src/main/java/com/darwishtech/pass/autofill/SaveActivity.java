package com.darwishtech.pass.autofill;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

import com.darwishtech.pass.MainActivity;

/**
 * Started by Android after "Save to Darwish Pass?": brings the vault to the front, where the
 * pending password is shown with "save as new / update" choices. Not exported, so only our own
 * autofill service can start it.
 */
public class SaveActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent main = new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        startActivity(main);
        finish();
    }
}
