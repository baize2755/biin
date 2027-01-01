package com.biin.workspace.android;

import android.app.AlertDialog;
import android.graphics.Color;
import android.graphics.drawable.InsetDrawable;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.util.HashMap;
import java.util.Map;

/** Guide requests carry only a predefined page key and an explicit generation choice. */
final class NativeGuide {
    private final MainActivity host;
    private final NativeBridge channel;
    private final NativeInsights chat;
    private AlertDialog active;

    NativeGuide(MainActivity host, NativeBridge channel) {
        this(host, channel, null);
    }

    NativeGuide(MainActivity host, NativeBridge channel, NativeBridge insightChannel) {
        chat = insightChannel == null ? null : new NativeInsights(host, insightChannel, this::close);
        this.host = host;
        this.channel = channel;
    }

    void close() {
        if (channel != null) channel.cancel();
        if (chat != null) chat.detach();
        AlertDialog popup = active;
        active = null;
        if (popup != null) popup.dismiss();
    }

    void dispose() {
        close();
        if (chat != null) chat.dispose();
    }

    // Available instantly, including on a disconnected device or with an older workspace.
    private static String[] hints(String topic) {
        return switch (topic) {
            case "billing" -> new String[]{"服务点与订单", "主账号核对余额与单价后，点「购买服务点」选择套餐。工作室免费或渠道未开通时，余额下方会说明原因。", "有待付订单时先核对结果。可取消未付订单，确认关闭后才能重新选购。已付款请勿重复支付。"};
            case "network" -> new String[]{"协作网络", "先看待我处理，核对伙伴、交付内容与日期。", "只向可信任的工作室共享资料。核对实际银行回单后再登记收付。"};
            case "connect" -> new String[]{"连接工作空间", "请先确认工作室的地址。不要在地址栏填写账号、密码或验证码。", "填写工作室提供的 HTTPS 域名。若带端口号，请一并保留。连接成功后，在登录页使用原账号登录。"};
            case "overview" -> new String[]{"总览", "实收和实付反映当月实际收付，确认收入用的是另一种口径。", "核对月份后查看金额。点经营情况旁的小眼睛可隐藏首页金额。"};
            case "projects" -> new String[]{"项目", "先搜索项目名或编号，避免重复建项。", "点项目看排期和预算。有新建权限时，点右下角的加号录入新项目。"};
            case "project" -> new String[]{"项目详情", "先核对项目编号和客户，区分项目预算、实际成本和预计成本。", "在全周期管理里安排阶段和节点。登记收支时，先核对业务日期、金额和往来方。"};
            case "projectForm" -> new String[]{"项目资料", "给项目取一个便于团队识别的名称，保存时自动分配编号。", "核对客户、原项目合同含税额、制作预算与合同税率。增项与合同附件请在完整工作台管理。"};
            case "lifecycle" -> new String[]{"全周期管理", "点「新建任务」填写名称和阶段。日期尚未确定时可先留空。", "点任务查看排期和负责人。有权限时可调整单个任务的日期，或核对实际完成日后登记。"};
            case "calendar" -> new String[]{"日历", "月、周可点选日期，圆点表示日程。列表汇总当月安排，点「全部」筛选类别。", "点加号记个人日程，点日程查看详情。有编辑权限时可修改或移除，保存前核对档期冲突。"};
            case "eventForm" -> new String[]{"个人日程", "保存前检查起止日期、时间和占用档期的选择。", "名称写清事项。需要具体时段时，打开指定起止时间，再分别选择开始和结束时间。"};
            case "leads" -> new String[]{"线索池", "共享前请用代称，勿填写客户隐私。服务费与合伙分摊分开核对。", "点卡片看详情，点阶段看推进时间线。进入前期投入可登记提案、邀请伙伴并确认未中选的承担方式。"};
            case "leadForm" -> new String[]{"记录线索", "可手填、粘贴、拍照，或从系统分享选择柏应，再导入聊天截图、Word 和 PDF。确认上传后存入内部云盘。", "仅提取文字不调用豆包。识别后可逐项采用或只填空白，核对联系人和日期。匹配到已有线索可选择追加跟进，原件保存在对应时间线节点。"};
            case "entries", "entry" -> new String[]{"流水", "确认业务日期、收付方向和账户，注意是否已有相同记录。", "查找对应项目和凭证。记业务时核对对方、实际金额和付款方式。"};
            case "contacts" -> new String[]{"往来", "留意相似名称，核对客户或供应商身份。", "用全称搜索后查看详情。新增前确认签约主体和联系人。"};
            case "contracts" -> new String[]{"合同", "请核对签约主体、合同编号、项目和金额。", "查找合同名称或编号，核对签订日期、收付款条件和交付节点。"};
            case "reimbursements" -> new String[]{"项目报销", "检查费用是否已报销，确认项目和报销人。", "按实际发生日期逐项核对用途、金额和凭证。"};
            case "drive" -> new String[]{"工作云盘", "共享前检查文件是否含有内部信息。", "用文件名搜索。在详情里核对目录、格式和文件版本。"};
            case "tax" -> new String[]{"税务提醒", "登记已办理只更新提醒状态，不能代替正式申报或缴款。", "在提醒设置里选择要加入全局日历和待办的事项。先核对所属期和办理回执，再登记。"};
            case "profile" -> new String[]{"我的", "操作前核对工作空间地址。切换账号前请保存正在填写的内容。", "按业务分类选择入口。遇到权限限制时，请联系工作空间管理员。"};
            default -> new String[]{"操作提示", "操作前核对工作空间和当前记录。", "先填写必填项，再检查日期、金额和关联对象。"};
        };
    }

    void open(String topic) { open(topic, null); }

    void open(String topic, String projectId) {
        close();
        String[] tips = hints(topic);
        LinearLayout content = host.panel(20);
        content.setBackground(null);
        LinearLayout title = new LinearLayout(host);
        title.setGravity(Gravity.CENTER_VERTICAL);
        ImageView star = new ImageView(host);
        star.setImageResource(R.drawable.ic_star);
        title.addView(star);
        TextView heading = host.text(tips[0] + " · 操作提示", 19, host.text, true);
        heading.setPaddingRelative(host.dp(10), 0, 0, 0);
        title.addView(heading, new LinearLayout.LayoutParams(0, -2, 1));
        if (chat == null) host.addBlock(content, title, 12, -2);
        host.addBlock(content, host.text("注意事项", 14, host.accent, true), 20, -2);
        host.addBlock(content, host.text(tips[1], 16, host.text, false), 6, -2);
        host.addBlock(content, host.text("操作与填写", 14, host.accent, true), 18, -2);
        TextView explanation = host.text(tips[2], 16, host.text, false);
        host.addBlock(content, explanation, 6, -2);

        TextView status = host.text("", 14, host.muted, false);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        host.addBlock(content, status, 18, -2);
        Button ask = host.button("生成 AI 建议", true);
        ask.setVisibility(View.GONE);
        host.addBlock(content, ask, 12, -2);
        Button done = host.button("关闭", false);
        done.setBackground(host.buttonBackground(Color.TRANSPARENT));
        ScrollView scroll = new ScrollView(host);
        scroll.addView(content, new ScrollView.LayoutParams(-1,-2));
        LinearLayout shell = host.column();
        if (chat == null) {
            host.addBlock(content, done, 6, -2);
            shell.addView(scroll);
        } else {
            chat.mount(shell, topic, projectId == null ? "" : projectId, projectId != null, tips[0], scroll, done);
        }
        AlertDialog.Builder builder = new AlertDialog.Builder(host);
        if (chat == null) builder.setView(shell);
        AlertDialog popup = builder.create();
        active = popup;
        popup.setOnDismissListener(ignored -> {
            if (active == popup) close();
        });
        done.setOnClickListener(v -> popup.dismiss());
        if (chat != null) {
            popup.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
            popup.getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE,WindowManager.LayoutParams.FLAG_SECURE);
        }
        popup.show();
        if (chat == null) {
            var background = host.glass();
            background.setAlpha(255);
            popup.getWindow().setBackgroundDrawable(new InsetDrawable(background, host.dp(16)));
        } else {
            // The viewport can shrink with the keyboard. The composer is a sibling of the feed.
            var window = popup.getWindow();
            // AlertDialog's custom panel measures children with wrap_content even
            // in a full-height window. Mount directly so the feed gets the remainder.
            window.setContentView(shell,new android.view.ViewGroup.LayoutParams(-1,-1));
            window.setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(host.canvas));
            window.setGravity(Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
            window.setLayout(Math.min(host.dp(752), host.getResources().getDisplayMetrics().widthPixels), -1);
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                window.setDecorFitsSystemWindows(false);
                shell.setOnApplyWindowInsetsListener((v, insets) -> {
                    android.graphics.Insets safe = insets.getInsets(android.view.WindowInsets.Type.systemBars()
                            | android.view.WindowInsets.Type.displayCutout() | android.view.WindowInsets.Type.ime());
                    v.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                    return android.view.WindowInsets.CONSUMED;
                });
                shell.requestApplyInsets();
            }
        }
        if (channel == null || topic.equals("billing")) {
            status.setVisibility(View.GONE);
            return;
        }
        ask.setOnClickListener(v -> request(topic, true, popup, explanation, status, ask));
        request(topic, false, popup, explanation, status, ask);
    }

    private void request(String topic, boolean generate, AlertDialog popup, TextView explanation,
                         TextView status, Button ask) {
        Map<String, Object> data = new HashMap<>();
        data.put("topic", topic);
        data.put("generate", generate);
        ask.setEnabled(false);
        status.setText(generate ? "正在生成建议…" : "正在检查助手是否可用…");
        channel.send("guide", data, result -> {
            if (active != popup || !popup.isShowing()) return;
            ask.setEnabled(true);
            if (result == null || !result.optBoolean("ok")) {
                if (result != null && result.optInt("status") == 401) {
                    close();
                    host.signInAgain();
                    return;
                }
                if (result != null && result.optInt("status") == 403) ask.setVisibility(View.GONE);
                status.setText(generate ? "暂时无法生成，请稍后再试。" : "当前显示本机提示。");
                return;
            }
            boolean available = result.optBoolean("canAsk");
            String summary = result.optString("summary").trim();
            if (generate && result.optBoolean("ai") && !summary.isEmpty()) {
                status.setText(host.getString(R.string.guide_result, summary));
                ask.setVisibility(View.GONE);
                return;
            }
            if (!generate && !summary.isEmpty()) explanation.setText(summary);
            ask.setVisibility(available ? View.VISIBLE : View.GONE);
            status.setText(!available ? "当前账号暂不可生成 AI 建议。"
                    : generate ? "暂时无法生成，请稍后再试。" : "只发送页面主题，不发送你填写的内容。生成建议可能消耗 AI 额度。");
        });
    }
}
