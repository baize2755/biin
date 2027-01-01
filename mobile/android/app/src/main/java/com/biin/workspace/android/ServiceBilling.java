package com.biin.workspace.android;

import android.app.AlertDialog;
import android.text.InputFilter;
import android.text.InputType;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import java.util.function.IntConsumer;

/** This owner-only screen lives for one dashboard session. Never store billing data in snapshots. */
final class ServiceBilling {
    private final MainActivity host;
    private final NativeBridge bridge;
    private final Consumer<AlertDialog> present;
    private final IntConsumer refresh;
    private final BooleanSupplier active;
    private boolean busy;
    private LinearLayout actions;
    private String expectedCode = "";

    ServiceBilling(MainActivity host, NativeBridge bridge, Consumer<AlertDialog> present,
                   IntConsumer refresh, BooleanSupplier active) {
        this.host = host;
        this.bridge = bridge;
        this.present = present;
        this.refresh = refresh;
        this.active = active;
    }

    private void send(String action, Map<String, Object> fields, Consumer<JSONObject> completion) {
        if (busy || !active.getAsBoolean()) return;
        busy = true;
        fields.put("expectedCode", expectedCode);
        fields.put("platform", "android");
        fields.put("action", action);
        bridge.send("billing", fields, reply -> {
            busy = false;
            if (!active.getAsBoolean()) return;
            if (reply == null || !reply.optBoolean("ok")) {
                String error = reply == null ? "请刷新核对。已付款请勿重复支付。" : reply.optString("error");
                if (action.equals("order") || action.equals("verify") || action.equals("cancel")) {
                    // The server may have created a pending order before the payment app opened.
                    // Force a status read before another attempt and keep the reason visible.
                    actions.removeAllViews();
                    title(actions, "请先核对订单");
                    hint(actions, error);
                    refreshOrders(actions);
                } else host.notice(error);
                return;
            }
            completion.accept(reply);
        });
    }

    void draw(LinearLayout panel, JSONObject wallet, int page) {
        if (wallet == null || !wallet.has("balance") || !wallet.has("accepted")) {
            hint(panel, "服务点信息不完整，请升级工作台并刷新。");
            refreshOrders(panel);
            return;
        }
        expectedCode = wallet.optString("code");
        LinearLayout balance = card(panel);
        hint(balance, "柏应号 " + wallet.optString("code") + "   ·   可用服务点");
        add(balance, host.text(String.format(Locale.CHINA, "%,d", wallet.optLong("balance")), 30, host.accent, true), 6);
        boolean chargeable = wallet.optBoolean("paidAccess");
        hint(balance, "处理中预留 " + wallet.optLong("held") + " 点   ·   工作室共享");
        actions = host.column();
        add(balance, actions, 2);
        JSONObject prior = wallet.optJSONObject("pending");
        if (prior != null) {
            pending(wallet, prior, chargeable);
        } else if (chargeable) {
            offer(wallet);
        } else {
            String reason = wallet.optBoolean("free") ? "free" : !wallet.optBoolean("enabled") ? "billing_off" : "no_access";
            hint(actions, NetworkPayment.unavailable(reason, false));
            refreshOrders(actions);
        }
        if (!wallet.optBoolean("free")) {
            LinearLayout prices = card(panel);
            title(prices, wallet.optBoolean("enabled") ? "服务单价" : "参考单价 · 计费未启用");
            for (JSONObject row : rows(wallet, "rates")) {
                add(prices, host.text(row.optString("label") + "    " + row.optString("value"), 15, host.text, false), 10);
            }
            if (chargeable) hint(prices, "免费服务可直接使用。收费项目按成功调用扣点，一个任务可能调用多次。缓存与自有凭据不扣点。");
            if (chargeable && !wallet.optBoolean("accepted")) button(prices, "确认计费标准", false, () -> {
                present.accept(new AlertDialog.Builder(host).setTitle("确认工作室计费标准？")
                    .setMessage("团队使用付费项目时按本页单价扣点。确认本身不会扣点。")
                    .setNegativeButton("取消", null).setPositiveButton("确认", (d, which) -> {
                        var fields = new HashMap<String, Object>();
                        fields.put("revision", wallet.optLong("revision"));
                        fields.put("confirmed", true);
                        send("accept", fields, result -> refresh.accept(0));
                    }).create());
            });
        }

        title(panel, "订单与开票");
        if (rows(wallet, "orders").isEmpty()) hint(panel, "本页暂无订单");
        for (JSONObject row : rows(wallet, "orders")) {
            LinearLayout tile = card(panel);
            title(tile, row.optString("title") + "   " + row.optString("amount"));
            String state = switch (row.optString("status")) {
                case "paid" -> "已支付";
                case "ordered" -> "待确认";
                case "closed" -> "已关闭";
                case "refunded" -> "已退款";
                default -> "待核对";
            };
            String channel = row.optString("channel");
            hint(tile, row.optString("date") + " · " + paymentName(channel) + " · " + state);
            TextView id = host.text(row.optString("id"), 13, host.muted, false);
            id.setTextIsSelectable(true);
            add(tile, id, 6);
            if (!"paid".equals(row.optString("status"))) continue;
            if ("apple".equals(channel) || "huawei".equals(channel)) {
                hint(tile, "请在原应用商店的购买记录中核对开票方式。");
            } else if ("wechat".equals(channel) || "alipay".equals(channel)) {
                switch (row.optString("invoiceStatus")) {
                    case "issued" -> hint(tile, "已开票   " + row.optString("invoiceNumber"));
                    case "requested" -> hint(tile, "申请处理中");
                    case "none", "returned" -> {
                        if ("returned".equals(row.optString("invoiceStatus"))) hint(tile, "已退回   " + row.optString("invoiceNote"));
                        button(tile, "申请开票", false, () -> invoice(row));
                    }
                    default -> hint(tile, "开票状态待核对");
                }
            }
        }
        title(panel, "点数明细");
        if (rows(wallet, "ledger").isEmpty()) hint(panel, "本页暂无点数明细");
        for (JSONObject row : rows(wallet, "ledger")) {
            long delta = row.optLong("delta");
            hint(panel, row.optString("date") + "   " + row.optString("description") + "   " + (delta > 0 ? "+" : "") + delta + " 点");
        }
        if (page > 0) button(panel, "上一页", false, () -> refresh.accept(page - 1));
        if (wallet.optBoolean("hasMore")) button(panel, "下一页", false, () -> refresh.accept(page + 1));
    }

    private void refreshOrders(LinearLayout section) {
        button(section, "刷新服务点与订单", false, () -> refresh.accept(0));
    }

    private void pending(JSONObject wallet, JSONObject order, boolean chargeable) {
        boolean android = "android".equals(order.optString("platform"));
        String channel = order.optString("channel");
        String origin = android ? "安卓" : "web".equals(order.optString("platform")) ? "网页" : "其他平台";
        title(actions, "待确认订单");
        hint(actions, origin + " · " + paymentName(channel) + " · " + order.optLong("points") + " 点 · " + money(order));
        TextView reference = host.text(order.optString("id"), 13, host.muted, false);
        reference.setTextIsSelectable(true);
        add(actions, reference, 6);
        if (!android && !NetworkPayment.webWechat(order)) {
            hint(actions, "请在下单的平台核对结果，再刷新本页。");
            cancelOption(order);
            refreshOrders(actions);
            return;
        }
        TextView notice = host.text(android ? "已付款请先核对结果，勿重复支付。" : "请在原网页付款，也可在这里核对结果。", 14, host.muted, false);
        add(actions, notice, 8);
        Button verify = button(actions, "核对付款结果", true, () -> reconcile(order, false));
        Button resume = android && chargeable && NetworkPayment.configured(channel)
                ? button(actions, "继续原订单", false, () -> confirm(wallet, order, channel, true)) : null;
        NetworkPayment.watchWindow(order, notice, verify, resume, "核对后重新选购");
        cancelOption(order);
    }

    private void cancelOption(JSONObject order) {
        if (NetworkPayment.canCancel(order)) button(actions, "取消订单", false, () -> {
            if (!busy && active.getAsBoolean()) present.accept(NetworkPayment.confirmCancel(host, order,
                    order.optLong("points") + " 服务点  " + money(order), () -> reconcile(order, true)));
        });
    }

    private void offer(JSONObject wallet) {
        ArrayList<String> channels = new ArrayList<>();
        JSONArray available = wallet.optJSONArray("channels");
        for (int i = 0; available != null && i < available.length(); i++) {
            String channel = available.optString(i);
            if (NetworkPayment.configured(channel)) channels.add(channel);
        }
        ArrayList<JSONObject> plans = rows(wallet, "plans");
        if (channels.isEmpty() || plans.isEmpty() || !wallet.optString("purchaseBlock").isEmpty()) {
            String reason = wallet.optString("purchaseBlock");
            if (reason.isEmpty() && !channels.isEmpty()) reason = "no_plan";
            hint(actions, NetworkPayment.unavailable(reason, available != null && available.length() > 0));
            refreshOrders(actions);
            return;
        }
        String[] labels = new String[plans.size()];
        for (int i = 0; i < plans.size(); i++) {
            JSONObject plan = plans.get(i);
            labels[i] = plan.optLong("points") + " 点    " + money(plan);
        }
        hint(actions, channels.size() == 1 ? paymentName(channels.get(0)) + " · 按次购买，不自动续费" : "选择套餐后可选择支付方式");
        button(actions, "购买服务点", true, () -> present.accept(new AlertDialog.Builder(host)
                .setTitle("选择服务点套餐")
                .setItems(labels, (dialog, index) -> {
                    JSONObject plan = plans.get(index);
                    if (channels.size() == 1) {
                        confirm(wallet, plan, channels.get(0), false);
                        return;
                    }
                    String[] names = new String[channels.size()];
                    for (int i = 0; i < names.length; i++) names[i] = paymentName(channels.get(i));
                    present.accept(new AlertDialog.Builder(host).setTitle("选择付款方式")
                            .setItems(names, (selection, item) -> confirm(wallet, plan, channels.get(item), false))
                            .setNegativeButton("取消", null).create());
                }).setNegativeButton("取消", null).create()));
    }

    private String paymentName(String channel) {
        return switch (channel) {
            case "wechat" -> "微信支付";
            case "alipay" -> "支付宝";
            case "huawei" -> "华为";
            case "apple" -> "App Store";
            default -> "原渠道";
        };
    }

    private void confirm(JSONObject wallet, JSONObject offer, String channel, boolean resume) {
        String planId = offer.optString(resume ? "planId" : "id");
        long amount = offer.optLong("amountCents");
        long points = offer.optLong("points");
        if (planId.isEmpty() || amount <= 0 || points <= 0 || !NetworkPayment.configured(channel)) return;
        present.accept(new AlertDialog.Builder(host).setTitle((resume ? "继续购买 " : "购买 ") + points + " 服务点？")
            .setMessage("柏应号 " + wallet.optString("code") + "\n" + paymentName(channel) + "  " + money(offer)
                + "\n确认本页计费标准，服务点不过期，不能提现。请核对支付应用里的收款方和金额。")
            .setNegativeButton("取消", null).setPositiveButton("继续付款", (dialog, which) -> {
                var fields = new HashMap<String, Object>();
                fields.put("revision", (resume ? offer : wallet).optLong("revision"));
                fields.put("confirmed", true);
                fields.put("channel", channel);
                fields.put("planId", planId);
                if (resume) fields.put("resumeOrderId", offer.optString("id"));
                fields.put("requestId", UUID.randomUUID().toString());
                send("order", fields, reply -> {
                    JSONObject order = reply.optJSONObject("billingOrder");
                    if (order == null || !order.optString("id").matches("[0-9a-f]{32}") ||
                            !channel.equals(order.optString("channel")) || !"android".equals(order.optString("platform"))
                            || !planId.equals(order.optString("planId")) || points != order.optLong("points")
                            || amount != order.optLong("amountCents")
                            || resume && !offer.optString("id").equals(order.optString("id"))) {
                        host.notice("订单已变化，请刷新核对。");
                        return;
                    }
                    NetworkPayment.launch(host, order, () -> reconcile(order, false));
                    if (active.getAsBoolean()) refresh.accept(0);
                });
            }).create());
    }

    private void reconcile(JSONObject order, boolean cancel) {
        var fields = new HashMap<String, Object>();
        if (cancel) NetworkPayment.cancellation(fields, order);
        else NetworkPayment.verification(fields, order);
        send(cancel ? "cancel" : "verify", fields, result -> {
            host.notice(result.optBoolean("paid") ? "已核验到账。" : result.optBoolean("closed") ?
                "原订单已关闭，可以重新选购。" : "付款待确认，请勿重复支付。");
            refresh.accept(0);
        });
    }

    private void invoice(JSONObject row) {
        LinearLayout fields = host.panel(20);
        title(fields, "申请开票   " + row.optString("amount"));
        hint(fields, paymentName(row.optString("channel")) + " · " + row.optString("id"));
        hint(fields, "提交给柏应运营方，按原支付渠道办理。提交后可在本订单查看进度。");
        EditText title = field(fields, "抬头", 100);
        EditText taxId = field(fields, "税号（个人留空）", 18);
        EditText email = field(fields, "接收邮箱", 140);
        email.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        ScrollView scroll = new ScrollView(host);
        scroll.addView(fields);
        AlertDialog dialog = new AlertDialog.Builder(host).setView(scroll).setNegativeButton("取消", null).create();
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        button(fields, "确认并提交申请", true, () -> {
            String name = title.getText().toString().trim();
            String tax = taxId.getText().toString().trim().toUpperCase(Locale.ROOT);
            String mail = email.getText().toString().trim();
            if (name.isEmpty()) { title.setError("请填写抬头"); return; }
            if (!tax.isEmpty() && !tax.matches("[0-9A-Z]{18}")) { taxId.setError("请核对 18 位税号"); return; }
            if (!android.util.Patterns.EMAIL_ADDRESS.matcher(mail).matches()) { email.setError("请核对接收邮箱"); return; }
            var values = new HashMap<String, Object>();
            values.put("confirmed", true);
            values.put("orderId", row.optString("id"));
            values.put("title", name);
            values.put("email", mail);
            values.put("taxId", tax);
            send("invoice", values, result -> {
                dialog.dismiss();
                host.notice("已提交开票申请。");
                refresh.accept(0);
            });
        });
        present.accept(dialog);
    }

    private EditText field(LinearLayout box, String label, int length) {
        hint(box, label);
        EditText field = new EditText(host);
        field.setTextColor(host.text);
        field.setSingleLine();
        field.setSaveEnabled(false);
        field.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        field.setFilters(new InputFilter[]{new InputFilter.LengthFilter(length)});
        field.setMinHeight(host.dp(48));
        add(box, field, 4);
        return field;
    }

    private ArrayList<JSONObject> rows(JSONObject source, String key) {
        ArrayList<JSONObject> items = new ArrayList<>();
        JSONArray values = source.optJSONArray(key);
        for (int i = 0; values != null && i < values.length(); i++) {
            if (values.optJSONObject(i) != null) items.add(values.optJSONObject(i));
        }
        return items;
    }

    private String money(JSONObject row) { return "¥ " + BigDecimal.valueOf(row.optLong("amountCents"), 2).toPlainString(); }
    private void title(LinearLayout panel, String title) { add(panel, host.text(title, 18, host.text, true), 14); }
    private void hint(LinearLayout panel, String value) { add(panel, host.text(value, 14, host.muted, false), 8); }
    private void add(LinearLayout panel, View view, int space) { host.addBlock(panel, view, space, -2); }
    private LinearLayout card(LinearLayout panel) {
        LinearLayout card = host.column();
        card.setBackground(host.glass());
        card.setPadding(host.dp(18), host.dp(10), host.dp(18), host.dp(18));
        add(panel, card, 12);
        return card;
    }
    private Button button(LinearLayout panel, String label, boolean primary, Runnable action) {
        Button button = host.button(label, primary);
        button.setOnClickListener(v -> { if (!busy && active.getAsBoolean()) action.run(); });
        add(panel, button, 10);
        return button;
    }
}
