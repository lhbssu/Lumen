package com.lumen.android;

import android.app.Activity;
import android.content.Context;
import android.graphics.Color;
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
    static final int BG = Color.rgb(245, 245, 247);
    static final int CARD = Color.rgb(255, 255, 255);
    static final int TEXT = Color.rgb(29, 29, 31);
    static final int MUTED = Color.rgb(110, 110, 115);
    static final int ACCENT = Color.rgb(0, 113, 227);
    static final int GREEN = Color.rgb(52, 199, 89);
    static final int AMBER = Color.rgb(255, 149, 0);
    static final int RED = Color.rgb(255, 59, 48);
    static final int DIVIDER = Color.rgb(229, 229, 234);

    private Ui() {}

    static int dp(Context context, float value) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, context.getResources().getDisplayMetrics());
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
        button.setBackgroundResource(accent ? R.drawable.lumen_accent_button : R.drawable.lumen_button);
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
        view.setBackgroundResource(R.drawable.lumen_divider);
        view.setLayoutParams(new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(context, 1)));
        return view;
    }

    static void space(LinearLayout parent, int dp) {
        View spacer = new View(parent.getContext());
        parent.addView(spacer, new LinearLayout.LayoutParams(1, dp(parent.getContext(), dp)));
    }

    static LinearLayout card(Context context) {
        LinearLayout card = column(context);
        card.setBackgroundResource(R.drawable.lumen_card_bg);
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
