package com.lumen.android;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.res.Configuration;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

/** Validates the editable transport override without touching imported profiles. */
public final class TransportPolicy {
    private static final String PREFS = "lumen_ui";
    private static final String FORCE_UDP53 = "force_udp53";
    private static final String SPLIT_TUNNEL = "split_tunnel";
    private static final String ADVANCED = "advanced";
    private static final String LAST_PROFILE = "last_profile";
    private static final String THEME = "theme";

    private TransportPolicy() {}

    public static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static boolean forceUdp53(Context context) {
        return preferences(context).getBoolean(FORCE_UDP53, false);
    }

    public static boolean splitTunnel(Context context) {
        return preferences(context).getBoolean(SPLIT_TUNNEL, false);
    }

    public static boolean advanced(Context context) {
        return preferences(context).getBoolean(ADVANCED, false);
    }

    public static String lastProfile(Context context) {
        return preferences(context).getString(LAST_PROFILE, "");
    }

    public static void setLastProfile(Context context, String uuid) {
        preferences(context).edit().putString(LAST_PROFILE, uuid).apply();
    }

    /** "system", "light" or "dark"; dark is the Lumen default. */
    public static String themeMode(Context context) {
        String mode = preferences(context).getString(THEME, "dark");
        if (!"system".equals(mode) && !"light".equals(mode) && !"dark".equals(mode)) mode = "dark";
        return mode;
    }

    public static void setThemeMode(Context context, String mode) {
        if (!"system".equals(mode) && !"light".equals(mode) && !"dark".equals(mode)) mode = "dark";
        preferences(context).edit().putString(THEME, mode).apply();
    }

    public static boolean isDark(Context context) {
        String mode = themeMode(context);
        if ("dark".equals(mode)) return true;
        if ("light".equals(mode)) return false;
        int night = context.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        return night == Configuration.UI_MODE_NIGHT_YES;
    }

    public static String normalizedProtocol(String value) {
        if ("tcp".equalsIgnoreCase(value) || "tcp-client".equalsIgnoreCase(value)) return "TCP";
        if ("udp".equalsIgnoreCase(value)) return "UDP";
        throw new IllegalArgumentException("Only UDP and TCP are supported");
    }

    public static int port(int value) {
        if (value < 1 || value > 65535) throw new IllegalArgumentException("Invalid port");
        return value;
    }

    /** Reject executable hooks, external files and management channels in imports. */
    public static List<String> findDangerousDirectives(String source) {
        List<String> result = new ArrayList<>();
        String inline = "";
        for (String raw : String.valueOf(source == null ? "" : source).split("\\r?\\n")) {
            String line = raw.trim().toLowerCase(Locale.ROOT);
            if (line.matches("<[a-z0-9_-]+>")) {
                inline = line.substring(1, line.length() - 1);
                continue;
            }
            if (line.matches("</[a-z0-9_-]+>")) {
                inline = "";
                continue;
            }
            if ((!inline.isEmpty() && !"connection".equals(inline)) || line.isEmpty()
                    || line.startsWith("#") || line.startsWith(";")) continue;
            String[] parts = line.split("\\s+", 2);
            String directive = parts[0];
            String args = parts.length > 1 ? parts[1] : "";
            boolean executable = directive.matches("up|down|route-up|route-pre-down|ipchange|tls-verify|auth-user-pass-verify|client-connect|client-disconnect|learn-address|tls-crypt-v2-verify");
            boolean external = directive.matches("plugin|management|management-client-user|management-client-group|pkcs11-providers|cryptoapicert|include|config|providers")
                    || directive.startsWith("management-");
            boolean scripts = "script-security".equals(directive) && args.matches("^[23](?:\\s|$).*");
            if (executable || external || scripts) {
                if (!result.contains(directive)) result.add(directive);
            }
        }
        return Collections.unmodifiableList(result);
    }
}
