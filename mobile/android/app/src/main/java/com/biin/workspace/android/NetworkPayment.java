package com.biin.workspace.android;

import android.app.AlertDialog;
import android.net.Uri;
import android.view.View;
import android.widget.Button;
import android.widget.TextView;
import com.alipay.sdk.app.PayTask;
import com.tencent.mm.opensdk.modelpay.PayReq;
import com.tencent.mm.opensdk.openapi.WXAPIFactory;
import org.json.JSONObject;
import java.util.Arrays;
import java.math.BigDecimal;
import java.util.Map;

final class NetworkPayment {
    private NetworkPayment() {}

    static boolean configured(String channel) {
        return switch (channel) {
            case "wechat" -> !BuildConfig.WECHAT_APP_ID.isEmpty() && !BuildConfig.WECHAT_MERCHANT_ID.isEmpty();
            case "alipay" -> !BuildConfig.ALIPAY_APP_ID.isEmpty();
            default -> false;
        };
    }

    static String unavailable(String reason, boolean hasChannel) {
        return switch (reason) {
            case "billing_off" -> "运营方尚未启用按量计费，暂不开放充值。";
            case "free" -> "工作室已获免费授权，无需充值。";
            case "no_access" -> "工作室暂无已授权的收费项目，无需充值。";
            case "fee_unset" -> "安卓定价尚未启用，请联系运营方核对安卓佣金设置。";
            case "no_channel" -> "安卓支付尚未开通，请联系运营方核对微信 APP 支付渠道。";
            case "no_plan" -> "暂无可用方案，请联系运营方核对安卓定价。";
            default -> hasChannel ? "当前安装包不支持已开通的支付方式，请核对柏应版本。"
                    : "安卓支付暂不可用，请联系运营方核对渠道和定价。";
        };
    }

    static boolean webWechat(JSONObject order) {
        return "web".equals(order.optString("platform")) && "wechat".equals(order.optString("channel"));
    }

    static void verification(Map<String, Object> input, JSONObject order) {
        input.put("orderId", order.optString("id"));
        if (webWechat(order)) {
            input.put("orderPlatform", "web");
            input.put("channel", "wechat");
            if (order.optBoolean("wechatH5")) input.put("wechatH5", true);
        }
    }

    static boolean canCancel(JSONObject order) {
        if (!order.optString("id").matches("[a-f0-9]{32}")) return false;
        String channel = order.optString("channel");
        return ("web".equals(order.optString("platform")) || "android".equals(order.optString("platform")))
                && ("wechat".equals(channel) || "alipay".equals(channel));
    }

    static AlertDialog confirmCancel(MainActivity host, JSONObject order, String description, Runnable cancel) {
        String method = "wechat".equals(order.optString("channel")) ? "微信支付" : "支付宝";
        return new AlertDialog.Builder(host).setTitle("取消这笔订单？")
                .setMessage(description + " · " + method + "\n订单号 " + order.optString("id")
                        + "\n\n将先核对付款结果。未付款的订单关闭后，可重新下单。已付款的订单会继续处理，不会退款。")
                .setNegativeButton("保留订单", null)
                .setPositiveButton("确认取消", (dialog, which) -> cancel.run()).create();
    }

    static void cancellation(Map<String, Object> fields, JSONObject order) {
        fields.put("orderId", order.optString("id"));
        fields.put("originalPlatform", order.optString("platform"));
        fields.put("wechatH5", webWechat(order) && order.optBoolean("wechatH5"));
        fields.put("channel", order.optString("channel"));
        fields.put("confirmed", true);
    }

    // A visible payment window may time out while the user is deciding. Retire
    // only the local launch control. The hub is solely responsible for settlement.
    static void watchWindow(JSONObject order, TextView hint, Button verify, Button resume, String retry) {
        Runnable expire = () -> {
            if (resume != null) resume.setVisibility(View.GONE);
            hint.setText("支付已超时。先核对原订单，确认未付且订单关闭后可重新选择。");
            verify.setText(retry);
        };
        long remaining = order.optLong("expiresInMs", -1);
        if (order.optBoolean("expired") || remaining == 0) expire.run();
        else if (remaining > 0 && remaining <= 1800000L) {
            hint.postDelayed(expire, remaining);
            hint.addOnAttachStateChangeListener(new View.OnAttachStateChangeListener() {
                @Override public void onViewAttachedToWindow(View view) {}
                @Override public void onViewDetachedFromWindow(View view) {
                    view.removeCallbacks(expire);
                    view.removeOnAttachStateChangeListener(this);
                }
            });
        }
    }

    // A self-hosted workspace must not redirect the user to another app or merchant.
    static boolean matches(String channel, JSONObject payload, String wx, String merchant, String ali) {
        if (payload == null) return false;
        if (channel.equals("wechat")) {
            return !wx.isEmpty() && !merchant.isEmpty() && wx.equals(payload.optString("appId"))
                    && merchant.equals(payload.optString("partnerId")) && "Sign=WXPay".equals(payload.optString("packageValue"))
                    && !payload.optString("sign").isEmpty() && !payload.optString("prepayId").isEmpty()
                    && !payload.optString("nonceStr").isEmpty() && payload.optString("timeStamp").matches("[0-9]{10}");
        }
        if (!channel.equals("alipay") || ali.isEmpty()) return false;
        String value = payload.optString("orderInfo");
        if (value.isEmpty() || value.length() > 32768 || value.contains("#") || value.contains("?")) return false;
        Uri params = Uri.parse("https://pay.invalid/?" + value);
        for (String key : Arrays.asList("app_id", "method", "sign", "sign_type", "biz_content")) {
            if (params.getQueryParameters(key).size() != 1 || params.getQueryParameters(key).get(0).isEmpty()) return false;
        }
        return ali.equals(params.getQueryParameter("app_id")) && "RSA2".equals(params.getQueryParameter("sign_type"))
                && "alipay.trade.app.pay".equals(params.getQueryParameter("method"));
    }

    static boolean matchesAmount(JSONObject order, JSONObject payload) {
        try {
            Uri params = Uri.parse("https://pay.invalid/?" + payload.getString("orderInfo"));
            JSONObject biz = new JSONObject(params.getQueryParameter("biz_content"));
            return order.getString("id").equals(biz.getString("out_trade_no"))
                    && "QUICK_MSECURITY_PAY".equals(biz.getString("product_code"))
                    && new BigDecimal(biz.getString("total_amount")).movePointRight(2).longValueExact() == order.getLong("amountCents");
        } catch (Exception invalid) { return false; }
    }

    static void launch(MainActivity host, JSONObject details, Runnable recheck) {
        if (details.optBoolean("expired") || details.optLong("expiresInMs", -1) == 0) {
            host.notice("支付已超时，请先核对原订单。");
            return;
        }
        String channel = details.optString("channel");
        JSONObject payload = details.optJSONObject("payload");
        if (!matches(channel, payload, BuildConfig.WECHAT_APP_ID, BuildConfig.WECHAT_MERCHANT_ID, BuildConfig.ALIPAY_APP_ID)
                || channel.equals("alipay") && !matchesAmount(details, payload)) {
            host.notice("支付参数与本应用不符，请联系运营方核对订单。");
            return;
        }
        if (channel.equals("alipay")) {
            String order = payload.optString("orderInfo");
            host.runBackground(() -> {
                try { new PayTask(host).payV2(order, true); }
                catch (RuntimeException ignored) { /* Outcome unknown, query the server. */ }
                host.runOnUiThread(recheck);
            });
            return;
        }
        PayReq request = new PayReq();
        request.appId = BuildConfig.WECHAT_APP_ID;
        request.partnerId = BuildConfig.WECHAT_MERCHANT_ID;
        request.prepayId = payload.optString("prepayId");
        request.nonceStr = payload.optString("nonceStr");
        request.timeStamp = payload.optString("timeStamp");
        request.packageValue = payload.optString("packageValue");
        request.sign = payload.optString("sign");
        try {
            var api = WXAPIFactory.createWXAPI(host, request.appId, true);
            if (!api.isWXAppInstalled()) {
                host.notice("未检测到可用的微信，请安装或更新微信后继续原订单。");
                return;
            }
            if (!request.checkArgs() || !api.registerApp(request.appId)) {
                host.notice("微信未接受支付请求，请联系运营方核对应用与签名。");
                return;
            }
            if (api.sendReq(request)) return;
        } catch (RuntimeException ignored) { /* Never infer a payment result from SDK exceptions. */ }
        host.notice("未能打开微信，请检查微信登录状态，再核对原订单。");
    }
}
