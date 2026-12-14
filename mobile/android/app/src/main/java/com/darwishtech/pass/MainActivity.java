package com.darwishtech.pass;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.darwishtech.pass.autofill.AutofillPlugin;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(AutofillPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
