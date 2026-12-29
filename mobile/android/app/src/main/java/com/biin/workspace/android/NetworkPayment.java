package com.biin.workspace.android;

import android.net.Uri;
import com.alipay.sdk.app.PayTask;
import com.tencent.mm.opensdk.modelpay.PayReq;
import com.tencent.mm.opensdk.openapi.WXAPIFactory;
import org.json.JSONObject;
import java.util.Arrays;
import java.math.BigDecimal;

final class NetworkPayment {
    private NetworkPayment() {}

    static boolean configured(String channel) {
        return switch (channel) {
            case "wechat" -> !BuildConfig.WECHAT_APP_ID.isEmpty() && !BuildConfig.WECHAT_MERCHANT_ID.isEmpty();
            case "alipay" -> !BuildConfig.ALIPAY_APP_ID.isEmpty();
            default -> false;
        };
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
            if (api.isWXAppInstalled() && api.registerApp(request.appId) && request.checkArgs() && api.sendReq(request)) return;
        } catch (RuntimeException ignored) { /* Never infer a payment result from SDK exceptions. */ }
        host.notice("未能打开微信，请检查微信安装和登录状态。");
    }
}
