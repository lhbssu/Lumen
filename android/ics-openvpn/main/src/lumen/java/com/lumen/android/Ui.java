package com.lumen.android;

import android.app.Activity;
import android.content.Context;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.PathInterpolator;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import de.blinkt.openvpn.R;

final class Ui {
    static int BG;
    static int CARD;
    static int TEXT;
    static int MUTED;
    static int ACCENT;
    static int GREEN;
    static int AMBER;
    static int RED;
    static int DIVIDER;
    static int SEGMENT;
    static int SEGMENT_ACTIVE;
    static int BORDER;
    static boolean dark;

    private Ui() {}

    static void applyTheme(Context context) {
        dark = TransportPolicy.isDark(context);
        if (dark) {
            BG = Color.rgb(0, 0, 0);
            CARD = Color.rgb(28, 28, 30);
            TEXT = Color.rgb(245, 245, 247);
            MUTED = Color.rgb(142, 142, 147);
            ACCENT = Color.rgb(10, 132, 255);
            GREEN = Color.rgb(48, 209, 88);
            AMBER = Color.rgb(255, 159, 10);
            RED = Color.rgb(255, 69, 58);
            DIVIDER = Color.rgb(56, 56, 58);
            SEGMENT = Color.rgb(28, 28, 30);
            SEGMENT_ACTIVE = Color.rgb(58, 58, 60);
            BORDER = Color.rgb(56, 56, 58);
        } else {
            BG = Color.rgb(245, 245, 247);
            CARD = Color.rgb(255, 255, 255);
            TEXT = Color.rgb(29, 29, 31);
            MUTED = Color.rgb(110, 110, 115);
            ACCENT = Color.rgb(0, 113, 227);
            GREEN = Color.rgb(52, 199, 89);
            AMBER = Color.rgb(255, 149, 0);
            RED = Color.rgb(255, 59, 48);
            DIVIDER = Color.rgb(229, 229, 234);
            SEGMENT = Color.rgb(233, 233, 237);
            SEGMENT_ACTIVE = Color.rgb(255, 255, 255);
            BORDER = Color.rgb(210, 210, 215);
        }
    }

    static int dp(Context context, float value) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, context.getResources().getDisplayMetrics());
    }

    private static GradientDrawable shape(int color, float radiusDp, int strokeDp, int strokeColor) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setColor(color);
        drawable.setCornerRadius(radiusDp);
        if (strokeDp > 0) drawable.setStroke(strokeDp, strokeColor);
        return drawable;
    }

    static GradientDrawable cardBackground(Context context) {
        return shape(CARD, dp(context, 18), 0, Color.TRANSPARENT);
    }

    static GradientDrawable buttonBackground(Context context, boolean accent) {
        return accent
                ? shape(ACCENT, dp(context, 28), 0, Color.TRANSPARENT)
                : shape(CARD, dp(context, 14), dp(context, 1), BORDER);
    }

    static GradientDrawable segmentBackground(Context context, boolean active) {
        return shape(active ? SEGMENT_ACTIVE : SEGMENT, dp(context, active ? 15 : 18), 0, Color.TRANSPARENT);
    }

    static GradientDrawable ringBackground(Context context) {
        GradientDrawable drawable = shape(CARD, dp(context, 90), dp(context, 1), BORDER);
        drawable.setShape(GradientDrawable.OVAL);
        return drawable;
    }

    static TextView text(Context context, String value, float size, int color) {
        TextView view = new TextView(context);
        view.setText(value);
        view.setTextSize(TypedValue.COMPLEX_UNIT_SP, size);
        view.setTextColor(color);
        view.setFontFeatureSettings("kern");
        view.setLineSpacing(dp(context, 4), 1f);
        view.setPadding(0, dp(context, 3), 0, dp(context, 3));
        return view;
    }

    static TextView title(Context context, String value, float size) {
        TextView view = text(context, value, size, TEXT);
        view.setTypeface(android.graphics.Typeface.create("sans-serif", android.graphics.Typeface.BOLD));
        view.setLetterSpacing(-0.02f);
        return view;
    }

    static TextView label(Context context, String value) {
        TextView view = text(context, value, 12, MUTED);
        view.setLetterSpacing(0.04f);
        view.setPadding(0, dp(context, 24), 0, dp(context, 8));
        return view;
    }

    static LinearLayout column(Context context) {
        LinearLayout layout = new LinearLayout(context);
        layout.setOrientation(LinearLayout.VERTICAL);
        return layout;
    }

    static LinearLayout row(Context context) {
        LinearLayout layout = new LinearLayout(context);
        layout.setOrientation(LinearLayout.HORIZONTAL);
        layout.setGravity(Gravity.CENTER_VERTICAL);
        return layout;
    }

    static Button button(Context context, String text, boolean accent) {
        Button button = new Button(context);
        button.setText(text);
        button.setTextColor(accent ? Color.WHITE : TEXT);
        button.setTextSize(TypedValue.COMPLEX_UNIT_SP, accent ? 16 : 15);
        button.setAllCaps(false);
        button.setGravity(Gravity.CENTER);
        button.setMinHeight(dp(context, accent ? 52 : 46));
        button.setBackground(buttonBackground(context, accent));
        button.setPadding(dp(context, 18), dp(context, 10), dp(context, 18), dp(context, 10));
        if (accent) {
            button.setTypeface(android.graphics.Typeface.create("sans-serif", android.graphics.Typeface.BOLD));
        }
        pressable(button);
        return button;
    }

    static void pressable(View view) {
        final PathInterpolator curve = new PathInterpolator(0.25f, 0.1f, 0.25f, 1f);
        view.setOnTouchListener((v, event) -> {
            if (event.getActionMasked() == MotionEvent.ACTION_DOWN) {
                v.animate().scaleX(0.97f).scaleY(0.97f).setDuration(120).setInterpolator(curve).start();
            } else if (event.getActionMasked() == MotionEvent.ACTION_UP
                    || event.getActionMasked() == MotionEvent.ACTION_CANCEL) {
                v.animate().scaleX(1f).scaleY(1f).setDuration(220).setInterpolator(curve).start();
            }
            return false;
        });
    }

    static View divider(Context context) {
        View view = new View(context);
        view.setBackgroundColor(DIVIDER);
        view.setLayoutParams(new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(context, 1)));
        return view;
    }

    static void space(LinearLayout parent, int dp) {
        View spacer = new View(parent.getContext());
        parent.addView(spacer, new LinearLayout.LayoutParams(1, dp(parent.getContext(), dp)));
    }

    static LinearLayout card(Context context) {
        LinearLayout card = column(context);
        card.setBackground(cardBackground(context));
        card.setPadding(dp(context, 20), dp(context, 12), dp(context, 20), dp(context, 12));
        card.setElevation(dp(context, 2));
        return card;
    }

    static void toast(Context context, String message) {
        if (context instanceof Activity) ((Activity) context).runOnUiThread(() ->
                android.widget.Toast.makeText(context, message, android.widget.Toast.LENGTH_LONG).show());
    }

    static String title(String text) {
        return TextUtils.isEmpty(text) ? "未选择配置" : text;
    }
}
