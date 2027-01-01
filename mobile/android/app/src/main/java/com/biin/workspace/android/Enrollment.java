package com.biin.workspace.android;

import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.text.InputFilter;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.function.Consumer;

/** One enrollment per live, authenticated network screen. No image, order or legal name is persisted. */
final class Enrollment {
    static final int PICK_PHOTO = 74;
    private final MainActivity host;
    private final NativeBridge bridge;
    private final Consumer<AlertDialog> present;
    private final Runnable reload;
    private final LinearLayout stage;
    private final TextView note;
    private AlertDialog form;
    private Consumer<String> photoResult;
    boolean picking;
    private boolean busy, closed;

    Enrollment(MainActivity host, NativeBridge bridge, Consumer<AlertDialog> present, Runnable reload) {
        this.host = host;
        this.bridge = bridge;
        this.present = present;
        this.reload = reload;
        stage = host.column();
        note = host.text("", 14, host.muted, false);
        note.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
    }

    void close() {
        closed = true;
        photoResult = null;
        if (form != null) form.dismiss();
    }

    static Map<String, Object> request(String action) {
        Map<String, Object> values = new HashMap<>();
        values.put("platform", "android");
        values.put("action", action);
        return values;
    }

    private void send(Map<String, Object> input, Consumer<JSONObject> success) {
        if (busy || closed) return;
        busy = true;
        note.setText("正在核对…");
        bridge.send("enroll", input, response -> {
            busy = false;
            if (closed) return;
            if (response == null || !response.optBoolean("ok")) {
                String error = response == null ? "连接中断，请刷新核对。已付款请勿重复支付。" : response.optString("error");
                if ("order".equals(input.get("action")) || "verify".equals(input.get("action")) || "cancel".equals(input.get("action"))) {
                    stage.removeAllViews();
                    button(stage, "刷新并查看原订单", true, reload);
                }
                note.setText(error);
                if (form != null && form.isShowing()) host.notice(error);
                return;
            }
            note.setText("");
            success.accept(response);
        });
    }

    void draw(LinearLayout panel) {
        LinearLayout intro = host.column();
        int pad = host.dp(20);
        intro.setPadding(pad, pad, pad, pad);
        intro.setBackground(host.glass());
        LinearLayout hero = new LinearLayout(host);
        hero.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout title = host.column();
        add(title, host.text("影视与广告制作", 13, host.accent, true), 0);
        add(title, host.text("把专长带进\n下一部作品", 22, host.text, true), 6);
        hero.addView(title, new LinearLayout.LayoutParams(0,-2,1));
        ImageView links = new ImageView(host);
        links.setImageResource(R.drawable.biin_links);
        links.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        hero.addView(links, new LinearLayout.LayoutParams(host.dp(90),host.dp(90)));
        add(intro, hero, 0);
        step(intro, R.drawable.ic_search, "找人", "按城市和服务找摄影、剪辑或调色伙伴");
        step(intro, R.drawable.ic_more, "接单", "展示作品方向和报价，让制片人找到你");
        step(intro, R.drawable.ic_projects, "合作", "双方确认委托、档期和交付内容");
        add(panel, intro, 12);
        add(panel, hint("账本和其他项目保留在自己的工作台。"), 12);
        add(panel, stage, 16);
        add(panel, note, 8);
        send(request("catalog"), this::catalog);
    }

    private void step(LinearLayout card, int icon, String title, String detail) {
        LinearLayout line = new LinearLayout(host);
        line.setGravity(Gravity.CENTER_VERTICAL);
        ImageView symbol = new ImageView(host);
        symbol.setImageResource(icon);
        symbol.setColorFilter(host.accent);
        int pad = host.dp(9);
        symbol.setPadding(pad,pad,pad,pad);
        symbol.setBackground(MainActivity.background(host.accentContainer, host.dp(20)));
        line.addView(symbol, new LinearLayout.LayoutParams(host.dp(40),host.dp(40)));
        LinearLayout words = host.column();
        words.setPadding(host.dp(12),0,0,0);
        add(words, host.text(title, 16, host.text, true), 0);
        add(words, hint(detail), 2);
        line.addView(words, new LinearLayout.LayoutParams(0,-2,1));
        add(card, line, 16);
    }

    private void catalog(JSONObject response) {
        JSONObject data = response.optJSONObject("enrollment");
        if (data == null) { note.setText("暂未取得开通方式，请刷新。"); return; }
        stage.removeAllViews();
        JSONObject application = data.optJSONObject("application");
        String status = application == null ? "" : application.optString("status");
        String mode = data.optString("mode");
        if (!status.isEmpty()) add(stage, host.text(application.optString("name"), 18, host.text, true), 4);
        if (status.equals("paid") || status.equals("joined")) {
            add(stage, hint("继续领取柏应号，无需再次付款。"), 8);
            button(stage, "完成开通", true, this::activate);
        } else if (status.equals("ordered")) {
            JSONObject order = application.optJSONObject("order");
            if (order != null && ("android".equals(order.optString("platform")) || NetworkPayment.webWechat(order))) {
                pending(data, order);
                if (!order.optBoolean("expired") && !NetworkPayment.webWechat(order)) reconcile(order, false);
            } else {
                add(stage, hint("请在下单时使用的平台核对付款结果。"), 8);
                if (order != null) cancelOption(order);
                button(stage, "刷新进度", false, reload);
            }
        } else if (status.equals("review")) {
            add(stage, hint("身份资料审核中。审核通过后回到这里继续。"), 8);
            button(stage, "刷新进度", true, reload);
        } else if (mode.equals("invite")) {
            add(stage, hint("目前通过邀请加入。请向邀请人索取完整邀请链接。"), 4);
        } else {
            boolean approved = status.equals("approved");
            if (status.equals("rejected")) add(stage, hint("需补充资料  " + application.optString("reason")), 8);
            if (mode.equals("paid")) {
                add(stage, host.text("开通方案", 18, host.text, true), 8);
                add(stage, hint("身份审核后付款，按所选期限开通，不自动续费。"), 6);
                JSONArray plans = data.optJSONArray("plans");
                boolean available = false;
                for (int index = 0; plans != null && index < plans.length(); index++) {
                    JSONObject plan = plans.optJSONObject(index);
                    if (plan == null) continue;
                    long amount = plan.optLong("amountCents"), list = plan.optLong("priceCents");
                    add(stage, host.text(plan.optString("title") + "  ·  " + plan.optInt("months") + " 个月", 15, host.text, true), 18);
                    add(stage, host.text(money(amount) + (list > amount ? "    省 " + money(list - amount) : ""), 18, host.accent, true), 4);
                    JSONArray channels = data.optJSONArray("channels");
                    for (int j = 0; channels != null && j < channels.length(); j++) {
                        String channel = channels.optString(j);
                        if (!NetworkPayment.configured(channel)) continue;
                        available = true;
                        if (approved) button(stage, channelName(channel) + "  " + money(amount), false,
                                () -> confirm(data, plan, channel));
                    }
                }
                if (!available) {
                    JSONArray channels = data.optJSONArray("channels");
                    String reason = data.optString("purchaseBlock");
                    if (reason.isEmpty() && (plans == null || plans.length() == 0)) reason = "no_plan";
                    add(stage, hint(NetworkPayment.unavailable(reason, channels != null && channels.length() > 0)), 12);
                    button(stage, "刷新开通方案", false, reload);
                }
                if (!approved && available) applyButtons(data);
            } else if (mode.equals("free")) {
                add(stage, host.text("免费加入", 18, host.accent, true), 8);
                if (approved) button(stage, "开通并领取柏应号", true, this::activate);
                else applyButtons(data);
            }
        }
        if (status.equals("review") || status.equals("approved") || status.equals("rejected")) {
            button(stage, "撤回申请", false, () -> present.accept(new AlertDialog.Builder(host)
                    .setTitle("撤回身份申请？").setMessage("撤回后需重新提交资料。")
                    .setNegativeButton("取消", null).setPositiveButton("撤回", (dialog, which) ->
                            send(request("withdraw"), this::catalog)).create()));
        }
        button(stage, "咨询与反馈", false, () -> support(host, data.optJSONObject("support"), present));
    }

    private void applyButtons(JSONObject data) {
        add(stage, hint("选择加入身份，提交资料供运营方审核。"), 10);
        button(stage, "个人加入", true, () -> apply("personal", data.optBoolean("ocr")));
        button(stage, "企业加入", false, () -> apply("company", data.optBoolean("ocr")));
    }

    private void apply(String kind, boolean ocr) {
        boolean person = kind.equals("personal");
        LinearLayout fields = host.panel(20);
        add(fields, host.text(person ? "个人身份" : "企业身份", 19, host.text, true), 8);
        add(fields, hint("公开名称、身份类别与城市会向协作伙伴展示。"), 8);
        EditText name = field(fields, "公开名称", 50);
        EditText city = field(fields, "城市（选填）", 40);
        EditText legalName = field(fields, person ? "身份证姓名（仅审核）" : "企业全称（仅审核）", 100);
        String[] image = {""};
        TextView status = hint("请选择清晰照片。仅在确认识别或提交后上传。");
        add(fields, status, 10);
        CheckBox consent = new CheckBox(host);
        consent.setText("同意经当前工作台向柏应中台提交证件照片与姓名或企业全称，仅供身份审核，审核后删除证件。");
        consent.setTextColor(host.text);
        consent.setSaveEnabled(false);
        add(fields, consent, 12);
        AlertDialog dialog = new AlertDialog.Builder(host).setView(scroll(fields)).setNegativeButton("取消", null).create();
        form = dialog;
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        button(fields, person ? "选择身份证人像面" : "选择营业执照", false, () -> {
            picking = true;
            photoResult = value -> {
                if (!dialog.isShowing()) return;
                image[0] = value;
                legalName.setText("");
                status.setText(value.isEmpty() ? "无法读取照片，请重新选择。" : "照片已就绪，请核对填写内容。");
            };
            try {
                host.startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("image/*").putExtra(Intent.EXTRA_LOCAL_ONLY, true), PICK_PHOTO);
            } catch (ActivityNotFoundException e) { picking = false; host.notice("无法打开文件选择器。"); }
        });
        if (ocr) {
            add(fields, hint("可选自动识别。点击后会将照片发送给中台配置的识别服务，也可手填。"), 10);
            button(fields, "识别并填入证件名称", false, () -> {
                if (!accepted(consent, image[0])) return;
                new AlertDialog.Builder(host).setTitle("同意本次自动识别？")
                        .setMessage("照片将经工作台和柏应中台发送至识别服务。取消后可直接手填。")
                        .setNegativeButton("取消", null).setPositiveButton("同意并识别", (d, which) -> {
                            if (!dialog.isShowing() || !accepted(consent, image[0])) return;
                            status.setText("请核对识别结果。若未填入，可手动填写。");
                            send(evidence("recognize", kind, image[0]), reply -> {
                                String result = reply.optString("recognizedName");
                                if (!result.isEmpty()) legalName.setText(result);
                                status.setText(result.isEmpty() ? "请手动填写证件名称。" : "已识别，请核对姓名或全称。");
                            });
                        }).show();
            });
        }
        button(fields, "提交身份审核", true, () -> {
            if (!accepted(consent, image[0])) return;
            if (value(name).isEmpty()) { name.setError("请填写公开名称"); return; }
            if (value(legalName).isEmpty()) { legalName.setError("请填写证件上的名称"); return; }
            Map<String, Object> input = evidence("apply", kind, image[0]);
            input.put("legalName", value(legalName));
            input.put("name", value(name));
            input.put("city", value(city));
            send(input, response -> { dialog.dismiss(); catalog(response); });
        });
        dialog.setOnDismissListener(d -> { image[0] = ""; photoResult = null; form = null; });
        dialog.show();
    }

    private boolean accepted(CheckBox consent, String image) {
        if (image.isEmpty()) host.notice("请先选择证件照片。");
        else if (!consent.isChecked()) host.notice("请先确认资料用途。");
        else return true;
        return false;
    }

    private Map<String, Object> evidence(String action, String type, String image) {
        Map<String, Object> values = request(action);
        values.put("identityType", type);
        values.put("image", image);
        values.put("consent", true);
        return values;
    }

    void picked(Uri uri) {
        picking = false;
        Consumer<String> callback = photoResult;
        photoResult = null;
        if (uri == null || callback == null) return;
        busy = true;
        host.runBackground(() -> {
            String image;
            try { image = ProofPhoto.load(host.getContentResolver(), uri); }
            catch (Exception unavailable) { image = ""; }
            String normalized = image;
            host.runOnUiThread(() -> {
                busy = false;
                if (!closed) callback.accept(normalized);
            });
        });
    }

    private void pending(JSONObject catalog, JSONObject order) {
        boolean web = NetworkPayment.webWechat(order);
        String channel = order.optString("channel");
        TextView notice = hint(web ? "请在原网页付款，也可在这里核对结果。" : "有一笔待确认订单。已付款请勿重复支付。");
        add(stage, notice, 8);
        TextView reference = hint("订单号  " + order.optString("id"));
        reference.setTextIsSelectable(true);
        add(stage, reference, 8);
        add(stage, host.text(channelName(channel) + "   " + money(order.optLong("amountCents")), 16, host.text, true), 10);
        Button verify = button(stage, "核对付款结果", true, () -> reconcile(order, false));
        Button resume = !web && NetworkPayment.configured(channel)
                ? button(stage, "继续原订单  " + money(order.optLong("amountCents")), false, () -> confirm(catalog, order, channel)) : null;
        NetworkPayment.watchWindow(order, notice, verify, resume, "核对后重选方案");
        cancelOption(order);
    }

    private void cancelOption(JSONObject order) {
        if (NetworkPayment.canCancel(order)) button(stage, "取消订单", false, () -> {
            if (!busy && !closed) present.accept(NetworkPayment.confirmCancel(host, order,
                    "加入协作网络  " + money(order.optLong("amountCents")), () -> reconcile(order, true)));
        });
    }

    private void confirm(JSONObject catalog, JSONObject plan, String channel) {
        String planId = plan.optString("planId", plan.optString("id"));
        long amount = plan.optLong("amountCents");
        boolean resume = plan.has("planId");
        present.accept(new AlertDialog.Builder(host).setTitle("确认开通协作网络？")
                .setMessage((resume ? "继续原订单" : plan.optString("title") + " · " + plan.optInt("months") + " 个月")
                        + "\n" + channelName(channel) + "  " + money(amount) + "\n一次支付，不自动续费。请核对付款页上的商户与金额。")
                .setNegativeButton("取消", null).setPositiveButton("继续付款", (dialog, which) -> {
                    Map<String, Object> input = request("order");
                    input.put("planId", planId);
                    if (resume) input.put("resumeOrderId", plan.optString("id"));
                    input.put("channel", channel);
                    input.put("revision", catalog.optLong("revision"));
                    send(input, reply -> {
                        JSONObject order = reply.optJSONObject("enrollmentOrder");
                        if (order == null || order.optString("id").isEmpty() || !channel.equals(order.optString("channel"))
                                || !planId.equals(order.optString("planId")) || amount <= 0 || order.optLong("amountCents") != amount
                                || !"android".equals(order.optString("platform"))
                                || resume && !order.optString("id").equals(plan.optString("id"))) {
                            note.setText("订单已变化，请刷新核对。"); return;
                        }
                        stage.removeAllViews();
                        pending(catalog, order);
                        NetworkPayment.launch(host, order, () -> reconcile(order, false));
                    });
                }).create());
    }

    private void reconcile(JSONObject order, boolean cancel) {
        Map<String, Object> values = request(cancel ? "cancel" : "verify");
        if (cancel) NetworkPayment.cancellation(values, order);
        else NetworkPayment.verification(values, order);
        send(values, reply -> {
            if (reply.optBoolean("paid")) activate();
            else if (reply.optBoolean("closed")) reload.run();
            else note.setText("暂未收到付款确认。如已付款，请稍后核对，勿重复支付。");
        });
    }

    private void activate() {
        send(request("activate"), response -> {
            if (response.optBoolean("connected")) {
                host.notice("已开通，去「我的主页」完善服务和联系方式。");
                reload.run();
            } else note.setText("开通待确认，请刷新。");
        });
    }

    static void support(MainActivity host, JSONObject support, Consumer<AlertDialog> present) {
        String email = support == null ? "" : support.optString("email");
        Uri feishu = Uri.parse(support == null ? "" : support.optString("feishu"));
        AlertDialog.Builder dialog = new AlertDialog.Builder(host).setTitle("帮助与反馈").setNegativeButton("关闭", null);
        String message = "欢迎咨询开通、合作或反馈问题。请勿附上证件、密码和客户账本。";
        if (email.matches("[a-zA-Z0-9_.+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}")) {
            message += "\n\n" + email;
            dialog.setPositiveButton("发送邮件", (d, w) -> open(host, Intent.ACTION_SENDTO, Uri.fromParts("mailto", email, null)));
        }
        if ("https".equals(feishu.getScheme()) && feishu.getEncodedAuthority() != null &&
                feishu.getEncodedAuthority().matches("([a-zA-Z0-9-]+\\.)*feishu\\.cn")) {
            dialog.setNeutralButton("飞书咨询", (d, w) -> open(host, Intent.ACTION_VIEW, feishu));
        }
        present.accept(dialog.setMessage(message).create());
    }

    private static void open(MainActivity host, String action, Uri url) {
        try { host.startActivity(new Intent(action, url)); }
        catch (ActivityNotFoundException unavailable) { host.notice("未找到可打开此链接的应用。"); }
    }

    private EditText field(LinearLayout fields, String label, int length) {
        add(fields, host.text(label, 14, host.text, true), 10);
        EditText input = new EditText(host);
        input.setHint(label);
        input.setTextColor(host.text);
        input.setSingleLine();
        input.setSaveEnabled(false);
        input.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        input.setFilters(new InputFilter[]{new InputFilter.LengthFilter(length)});
        input.setMinHeight(host.dp(48));
        add(fields, input, 4);
        return input;
    }

    private String channelName(String channel) { return channel.equals("wechat") ? "微信支付" : "支付宝"; }
    private String money(long cents) { return String.format(Locale.CHINA, "¥ %.2f", cents / 100.0); }
    private ScrollView scroll(View view) { ScrollView scroll = new ScrollView(host); scroll.addView(view); return scroll; }
    private String value(EditText field) { return field.getText().toString().trim(); }
    private TextView hint(String value) { return host.text(value, 14, host.muted, false); }
    private void add(LinearLayout panel, View child, int space) { host.addBlock(panel, child, space, -2); }
    private Button button(LinearLayout panel, String title, boolean primary, Runnable click) {
        Button button = host.button(title, primary);
        button.setOnClickListener(v -> { if (!busy && !closed) click.run(); });
        add(panel, button, 12);
        return button;
    }
}
