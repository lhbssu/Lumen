package com.lumen.android;

import android.app.Activity;
import android.content.Context;
import android.graphics.Color;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import de.blinkt.openvpn.R;

final class Ui {
    static final int BG = Color.rgb(16, 16, 16);
    static final int CARD = Color.rgb(24, 24, 24);
    static final int TEXT = Color.rgb(245, 245, 245);
    static final int MUTED = Color.rgb(161, 161, 161);
    static final int ACCENT = Color.rgb(70, 168, 255);
    static final int GREEN = Color.rgb(114, 207, 131);
    static final int AMBER = Color.rgb(255, 199, 96);

    private Ui() {}

    static int dp(Context context, float value) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, context.getResources().getDisplayMetrics());
    }

    static TextView text(Context context, String value, float size, int color) {
        TextView view = new TextView(context);
        view.setText(value);
        view.setTextSize(TypedValue.COMPLEX_UNIT_SP, size);
        view.setTextColor(color);
        view.setLineSpacing(dp(context, 3), 1f);
        view.setPadding(0, dp(context, 3), 0, dp(context, 3));
        return view;
    }

    static TextView label(Context context, String value) {
        TextView view = text(context, value, 14, MUTED);
        view.setPadding(0, dp(context, 18), 0, dp(context, 8));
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
        button.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        button.setAllCaps(false);
        button.setGravity(Gravity.CENTER);
        button.setMinHeight(dp(context, 48));
        button.setBackgroundResource(accent ? R.drawable.lumen_accent_button : R.drawable.lumen_button);
        button.setPadding(dp(context, 16), dp(context, 10), dp(context, 16), dp(context, 10));
        return button;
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
        card.setBackgroundResource(R.drawable.lumen_button);
        card.setPadding(dp(context, 18), dp(context, 10), dp(context, 18), dp(context, 10));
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
