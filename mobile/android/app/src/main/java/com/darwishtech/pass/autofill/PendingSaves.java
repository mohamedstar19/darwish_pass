package com.darwishtech.pass.autofill;

import java.util.ArrayList;
import java.util.List;

/**
 * Passwords Android asked us to save, waiting for the vault screen. Kept in memory only, and
 * reachable only from inside the app: another app can't plant a fake "save this password?".
 */
public final class PendingSaves {
    public static final class Item {
        public String username, password, domain, app, appName, filledId;
    }

    public interface Listener {
        void onPendingSave();
    }

    private static final List<Item> items = new ArrayList<>();
    private static Listener listener;

    private PendingSaves() {}

    static synchronized void add(Item item) {
        items.add(item);
        if (items.size() > 5) items.remove(0);
        if (listener != null) listener.onPendingSave();
    }

    public static synchronized List<Item> drain() {
        List<Item> out = new ArrayList<>(items);
        items.clear();
        return out;
    }

    public static synchronized void setListener(Listener l) {
        listener = l;
    }
}
