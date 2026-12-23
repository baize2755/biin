package com.biin.workspace.android;

import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.text.Layout;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.TextPaint;
import android.text.style.RelativeSizeSpan;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

@android.annotation.SuppressLint("ViewConstructor") // Programmatic panel, not inflated from an XML resource.
final class FinancialOverview extends LinearLayout {
    private final List<LinearLayout> primary = new ArrayList<>(), pairs = new ArrayList<>();
    private final int gap;
    private int minPrimary, minColumn;

    FinancialOverview(MainActivity host, View month, JSONArray metrics, boolean hidden) {
        super(host);
        gap = host.dp(16);
        setOrientation(VERTICAL);
        setPadding(host.dp(18), host.dp(6), host.dp(18), host.dp(18));
        GradientDrawable surface = new GradientDrawable(GradientDrawable.Orientation.TR_BL,
                new int[]{host.getColor(R.color.home_tint), host.surface, host.surface});
        surface.setCornerRadius(host.dp(22));
        setBackground(surface);
        addView(month);

        LinearLayout pair = null;
        for (int i = 0; i < metrics.length(); i++) {
            JSONObject metric = metrics.optJSONObject(i);
            if (metric == null) continue;
            String label = metric.optString("label");
            String value = hidden ? OverviewPrivacy.MASK : metric.optString("value");
            boolean received = label.equals("本月客户实收");
            if (received || label.equals("本月供应商实付")) {
                LinearLayout row = new LinearLayout(host);
                row.setGravity(Gravity.CENTER_VERTICAL);
                TextView name = host.text(label, 14, host.text, false);
                name.setCompoundDrawablesRelativeWithIntrinsicBounds(received ? R.drawable.ic_received : R.drawable.ic_paid, 0, 0, 0);
                name.setCompoundDrawablePadding(host.dp(4));
                Amount amount = new Amount(host, value, 27, received ? host.getColor(R.color.received) : host.accent);
                amount.setGravity(Gravity.END);
                row.addView(name);
                row.addView(amount, new LayoutParams(-1, -2));
                minPrimary = Math.max(minPrimary, gap + width(name) + amount.minimum(23));
                primary.add(row);
                host.addBlock(this, row, 8, -2);
                continue;
            }
            if (pair == null && !primary.isEmpty()) {
                View rule = new View(host);
                rule.setBackgroundColor(host.getColor(R.color.home_rule));
                host.addBlock(this, rule, 16, 1);
            }
            if (pair == null || pair.getChildCount() == 2) {
                pair = new LinearLayout(host);
                pairs.add(pair);
                host.addBlock(this, pair, 14, -2);
            }
            LinearLayout cell = host.column();
            TextView name = host.text(label, 13, host.muted, false);
            Amount amount = new Amount(host, value, 17, host.text);
            cell.addView(name);
            host.addBlock(cell, amount, 3, -2);
            minColumn = Math.max(minColumn, Math.max(width(name), amount.minimum(15)));
            pair.addView(cell, new LayoutParams(0, -2, 1));
        }
    }

    private static int width(TextView text) {
        return (int) Math.ceil(Layout.getDesiredWidth(text.getText(), text.getPaint()))
                + text.getCompoundPaddingLeft() + text.getCompoundPaddingRight();
    }

    // Decide from measured glyphs at the current font scale, not a device-width breakpoint.
    @Override protected void onMeasure(int widthSpec, int heightSpec) {
        int available = MeasureSpec.getSize(widthSpec) - getPaddingLeft() - getPaddingRight();
        boolean stack = available < minPrimary;
        for (LinearLayout row : primary) {
            row.setOrientation(stack ? VERTICAL : HORIZONTAL);
            ((TextView) row.getChildAt(1)).setGravity(stack ? Gravity.START : Gravity.END);
        }
        boolean single = available < minColumn * 2 + gap;
        for (LinearLayout pair : pairs) {
            pair.setOrientation(single ? VERTICAL : HORIZONTAL);
            for (int i = 0; i < pair.getChildCount(); i++) {
                LayoutParams params = (LayoutParams) pair.getChildAt(i).getLayoutParams();
                params.width = single ? -1 : 0;
                params.weight = single ? 0 : 1;
                params.setMarginStart(!single && i > 0 ? gap : 0);
                params.topMargin = single && i > 0 ? gap : 0;
            }
        }
        super.onMeasure(widthSpec, heightSpec);
    }

    /** Keep every digit, including cents and sign. Re-expand when a pane gets wider. */
    static final class Amount extends TextView {
        private final float preferred, naturalWidth;
        private final TextPaint measured;

        Amount(MainActivity host, String value, int size, int color) {
            super(host);
            setMaxLines(1);
            setFontFeatureSettings("tnum");
            setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
            setTextSize(size);
            setTextColor(color);
            SpannableString money = new SpannableString(value.isEmpty() ? "待核对" : value);
            if (value.startsWith("¥")) {
                money.setSpan(new RelativeSizeSpan(.77f), 0, 1, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                int point = value.lastIndexOf('.');
                if (point > 0 && size > 20) {
                    money.setSpan(new RelativeSizeSpan(.8f), point, value.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                }
            }
            setText(money);
            measured = new TextPaint(getPaint());
            preferred = getTextSize();
            naturalWidth = Layout.getDesiredWidth(getText(), getPaint());
        }

        int minimum(int sp) {
            TextPaint paint = new TextPaint(getPaint());
            paint.setTextSize(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp, getResources().getDisplayMetrics()));
            return (int) Math.ceil(Layout.getDesiredWidth(getText(), paint)) + 2;
        }

        @Override protected void onMeasure(int widthSpec, int heightSpec) {
            int available = MeasureSpec.getSize(widthSpec) - 2;
            float size = preferred;
            if (MeasureSpec.getMode(widthSpec) != MeasureSpec.UNSPECIFIED && naturalWidth > available && available > 0) {
                size = (float) Math.floor(preferred * available / naturalWidth);
                measured.setTextSize(size);
                while (size > 1 && Layout.getDesiredWidth(getText(), measured) > available) {
                    measured.setTextSize(--size);
                }
            }
            if (getTextSize() != size) setTextSize(TypedValue.COMPLEX_UNIT_PX, size);
            super.onMeasure(widthSpec, heightSpec);
        }
    }
}
