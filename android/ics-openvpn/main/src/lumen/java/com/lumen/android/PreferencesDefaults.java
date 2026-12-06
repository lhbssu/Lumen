package com.lumen.android;

import android.content.Context;
import android.content.SharedPreferences;

/** Optimal protection defaults are fixed in the app; no unsafe "zero protection" mode. */
final class PreferencesDefaults {
    private PreferencesDefaults() {}

    static void prepare(Context context) {
        SharedPreferences preferences = context.getSharedPreferences(
                context.getPackageName() + "_preferences", Context.MODE_PRIVATE);
        preferences.edit()
                .putBoolean("ovpn3", false)
                .putBoolean("disableconfirmation", true)
                .putBoolean("screenoff", false)
                .putBoolean("useCM7Fix", false)
                .apply();
    }
}
