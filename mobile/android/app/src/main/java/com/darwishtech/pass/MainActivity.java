package com.darwishtech.pass;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.darwishtech.pass.autofill.AutofillPlugin;
import com.darwishtech.pass.files.FilesPlugin;
import com.darwishtech.pass.unlock.UnlockPlugin;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(AutofillPlugin.class);
        registerPlugin(FilesPlugin.class);
        registerPlugin(UnlockPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
