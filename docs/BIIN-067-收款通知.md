# 柏应收款配置与验收 · 3.8.1

进入柏应运营中台，选择「入网与订单 → 收款渠道」。仅主管理员可保存配置。复制带路径的完整地址，不要在末尾加斜杠。通知是支付平台发起的 POST 请求，在浏览器直接打开不会展示网页。

| 渠道 | 正式通知地址 | 配置位置 |
| --- | --- | --- |
| 微信支付 | `https://biin.work/payments/wechat/notify` | 中台下单时自动带入，微信商户平台的退款通知可填同一地址。 |
| 支付宝 | `https://biin.work/payments/alipay/notify` | 签约后随交易下单传入，暂不启用。 |
| Apple 内购 | `https://biin.work/payments/apple/notify` | App Store Connect → 柏应 → App 信息 → App Store 服务器通知 → 生产服务器 URL，选择版本 2。 |
| 华为应用内支付 | `https://biin.work/payments/huawei/notify` | AppGallery Connect 中柏应的 IAP 服务，填写正式环境关键事件通知地址，使用 HarmonyOS V3。 |

## 开通微信支付

1. 先在微信支付商户平台核对商户 API 证书。若曾露出私钥，请更换证书与成对私钥，配置完并核对其他使用场景后再作废旧证书。私钥、APIv3 密钥请在中台中直接填写，勿发到聊天、截图或客服工单。[证书说明](https://pay.wechatpay.cn/doc/v3/merchant/4013053057)
2. 核对实际应用、商户和已签约产品。安卓使用移动应用 AppID，微信开放平台登记的包名和签名必须与正式 APK 对应。网页扫码还需要 Native 支付权限。共用配置时请确认同一商户和应用可以下这两种订单。
3. 在「微信支付」填 App ID、商户号、新证书序列号、微信支付公钥 ID、32 位 APIv3 密钥、配套商户 API 私钥 PEM 及微信支付公钥 PEM。重新保存时整组填写。先保持停用，核对凭据和平台权限。[微信支付通知](https://pay.wechatpay.cn/doc/v3/merchant/4013070368)由下单时指定，[退款结果通知](https://pay.wechatpay.cn/doc/v3/merchant/4013071031)另行登记。
4. 选择受控的测试时段和已授权的测试工作室，核实商品、价格、对应平台权限后再启用。分别验证网页扫码、安卓调起、取消支付、付款后关闭页面、同笔再次核对、原渠道退款和发票状态。真实交易会发生资金划转。验收前不要面向全部工作室开放付费入网。
5. 若提示扣款但未开通，用原购买平台核对同一订单。回到工作台完成开通或同步柏应号。充值只增加该工作室的服务点。切勿重复支付。

## 其他平台

- [Apple 服务器通知](https://developer.apple.com/documentation/appstoreservernotifications/enabling-app-store-server-notifications)使用 V2。配置 Bundle ID、数字 Apple ID（建议填写）、签发者 ID、内购密钥 ID、私钥及 Apple Root CA - G3，核对商品映射。用平台测试通知核对投递，再做沙盒购买与退款。使用独立沙盒服务器。
- [华为关键事件](https://developer.huawei.com/consumer/cn/doc/harmonyos-references/iap-key-event-notifications)使用 V3。配置数字应用 ID、签发者、密钥 ID、IAP 私钥及 Huawei CBG Root CA G2。沙盒另设，正式端拒绝沙盒交易。
- 支付宝待开通后，核对签约应用 ID、收款方 PID、应用私钥和支付宝公钥，使用 RSA2 普通公钥模式。安卓还需另发绑定支付宝应用的正式包。参见[支付宝 SDK](https://github.com/alipay/alipay-sdk-nodejs-all)。

## 对账与异常

服务端核验平台签名，成功通知入队后查原订单。金额、渠道或流水冲突时不自动发放权益。停用渠道仍受理已配置的原订单通知。历史商户配置缺少通知能力时需补录才可接受新订单。退款通知请在「收款渠道 → 待核对通知」核对实际退款和原订单，分别处理服务权益、余额和发票。标记「已核对」只清除该待办。部分退款、无通知或通知超时仍需对照渠道账单核查。平台测试通知通过只代表投递通过。
