# 柏应协作网络收款配置与核验

**版本状态**　这是 BIIN-057 的接入与验收说明。目前仅通过合成交易与本机工作台联调，未连真实商户、未扣款、未验证各商店审核环境。初始模式为「仅限邀请」。完成下面的商户、客户端、对账和异常处理验收后，再由负责人决定何时开放收费。

## 运营人员先做这几步

1. 使用运营中台所有者账号打开「入网与支付」。先核对「资料识别与支持」里的客服邮箱、飞书公开联系链接。请勿填机器人地址。仅开启资料识别时才需要中台豆包能力。
2. 在「方案与折扣」添加一项或多项。每项填写名称、月数、人民币原价及实付比例。例如年费 199 元，月数填 12，实付 80% 则本次收取 159.20 元。会员期从领取柏应号开始，按自然月计算，每次购买一次扣款，到期不自动扣费。
3. 在已签约的支付平台创建商品或开通相应产品。iOS 和鸿蒙要分别填写方案对应的商店商品 ID，每个平台内的不同方案使用不同商品。留空则该平台不显示此项。**使用 BIIN-058 后，按[服务定价和佣金设置](BIIN-058-企业服务与计费.md)填写各商店实价，最终标价须与对应渠道的中台报价一致**。修改中台价格不会同步修改商店价格，调整前先处理未结订单。
4. 在「收款渠道」选择相应支付平台，按下表填完整组信息，首次先不勾选启用。只给中台配置一次。客户端、客户工作台、桌面程序无需接触收款私钥。应用包签名证书与支付凭据用途不同，不能混用。
5. 在隔离环境验证各渠道并形成记录，再将验收通过的渠道逐一启用。正式中台切换为「按方案收费」并保存后，新申请经人工审核通过才可付款。选择「免费开通」时，审核通过后直接领取柏应号。原有已接入工作台无需再次购买，解除连接后应走原号恢复。
6. 在「最近订单」看订单号、渠道、金额和状态。**提示扣款但未开通时，只查原订单**。请用户回到原工作台和原应用，使用原商店账号恢复购买或查询结果。切勿重复支付、删除工作台身份文件、重置工作台或补发临时邀请绕过核验。

## 各平台需要准备什么

| 渠道 | 平台侧先完成 | 对应中台字段 |
| --- | --- | --- |
| Apple 内购 | 在 [App Store Connect 创建非续期订阅](https://developer.apple.com/help/app-store-connect/manage-subscriptions/create-non-renewing-subscriptions)，配置中国大陆人民币价格、期限说明、商品审核。为 App Store Server API 创建内购密钥。 | 应用 Bundle ID、签发者 Issuer ID、密钥 Key ID、内购私钥文件的 PEM 内容、[Apple Root CA - G3](https://www.apple.com/certificateauthority/) 根证书 PEM。 |
| 华为应用内支付 | 完成商户签约、[非续期订阅接入](https://developer.huawei.com/consumer/cn/doc/harmonyos-guides/iap-integrate-nonrenewable/)、商品配置与审核，开通 IAP 服务端接口权限。此版面向中国站点。 | 数字应用 App ID、[IAP 密钥签发者 Issuer ID、Key ID、私钥](https://developer.huawei.com/consumer/cn/doc/harmonyos-references/iap-jwt-description/)以及[华为验签说明](https://developer.huawei.com/consumer/cn/doc/harmonyos-references/iap-verifying-signature/)指定的 Huawei CBG Root CA G2 根证书 PEM。 |
| 微信支付 | 使用直连商户，将对应应用与商户号绑定。分别开通 [App 支付](https://github.com/wechatpay-apiv3/wechatpay-go/blob/main/docs/payments/app/AppApi.md) 和 [Native 扫码支付](https://github.com/wechatpay-apiv3/wechatpay-go/blob/main/docs/payments/native/NativeApi.md)。这一版每渠道只保存一组配置，请确认同一 App ID 和商户号具备两个产品的权限。 | App ID、商户号、商户 API 证书序列号、微信支付公钥 ID、商户 HTTPS 通知地址、商户 API 私钥 PEM、微信支付公钥 PEM。使用[微信支付公钥模式](https://github.com/wechatpay-apiv3/wechatpay-java)，不能把商户自己的公钥填到「支付平台公钥」。 |
| 支付宝 | 国内直连商户完成 APP 支付、电脑网站支付签约并关联同一应用。使用 [RSA2 普通公钥模式](https://github.com/alipay/alipay-sdk-nodejs-all)，将应用公钥配置在支付宝侧。 | 16 位应用 App ID、以 2088 开头的收款方 PID、应用私钥 PEM、支付宝公钥 PEM。网页收款主体由签约应用关联关系确定，请核实 PID 对应的实际收款账户。 |

**私钥交给谁**　仅由运营中台所有者通过受保护的管理入口填写。不要发到聊天、工单、日志、仓库或普通工作台。PEM 文本包含首尾标记及中间所有行。Apple、华为使用 P-256 服务端密钥。微信和支付宝使用至少 2048 位的 RSA。根证书若为二进制 DER，请先在可信电脑用证书工具导出 PEM。中台验证字段、密钥格式及根证书有效期，保存成功不代表商户权限已开通。

**应用端还需要匹配**　Android 构建时须设置公开参数 `BIIN_WECHAT_APP_ID`、`BIIN_WECHAT_MERCHANT_ID`、`BIIN_ALIPAY_APP_ID`。包名、正式应用签名和支付平台的应用登记须一致。iOS 和鸿蒙须使用各自商店认可的上架包及对应商品。改动原生功能或构建配置需要重新发客户端，升级两台服务器无法替代发版。

**微信通知地址**　请使用商户已有、受控的公网 HTTPS 通知接收服务，不能填中台管理登录地址、用户工作台地址或自拟的站内接口。不得包含账号、查询参数或片段。此版本的支付适配器主动向平台查单，不提供入站支付通知服务。若没有合格的接收服务，微信先保持停用。通知到达、客户端 SDK 成功、支付截图都不能单独触发开通。

## 应用审核与沙盒

Apple 明确[在沙盒环境审核内购](https://developer.apple.com/help/app-review/before-submitting-for-review/configure-in-app-purchases/)。请准备一套与生产完全分开的测试中台和演示工作台，使用独立域名、全新数据目录、独立账号及合成资料，且仅向测试人员开放。不要更改正式中台、线上的工作台或已接入的真实工作室。

1. 在专用测试中台启动前设置进程环境变量 `BIIN_STORE_SANDBOX=1`。生产实例不设置该变量。测试工作台的 `BIIN_ENROLLMENT_ORIGIN` 指向测试中台的工作室接入 HTTPS 根地址。审核人员登录该演示工作台，按测试账号的原渠道购买。不得使用客户真实证件作为演示材料。
2. 测试中台只允许苹果和华为内购。苹果使用 [App Store Server API 沙盒](https://developer.apple.com/documentation/appstoreserverapi/get-transaction-info)，只接受带 `Sandbox` 标记的有效回执。华为仍用[中国站点](https://developer.huawei.com/consumer/cn/doc/harmonyos-references/iap-rest-common-statement/)，只接受带 `SANDBOX` 标记的订单。测试实例停用微信和支付宝，避免触发真实收款。
3. 服务器开关只影响验单，**无法把真机切换到商店沙盒**。苹果请使用商店认可的审核或测试环境。鸿蒙请先按[华为沙盒测试](https://developer.huawei.com/consumer/cn/doc/harmonyos-guides/iap-sandbox/)配置测试账号、登录测试设备并确认沙盒已激活。收银台未显示预期测试环境时立即取消。
4. 各端分别演练支付、取消、断网恢复、确认发货、应用重启和重复核验。测试权益与正式权益分开，不把测试库、测试柏应号或测试凭证复制到正式实例。正式中台只接受生产凭据，不会在校验失败后转向沙盒。

## 交易发生后如何核实

同一笔 199 元的订单，柏应及[微信支付](https://github.com/wechatpay-apiv3/wechatpay-go/blob/main/docs/payments/app/Amount.md) 使用整数 19900 分，[支付宝](https://github.com/alipay/alipay-easysdk/blob/master/APIDoc.md) 使用十进制字符串 `199.00` 元。Apple 服务端交易价格为 199000。鸿蒙[客户端商品报价](https://developer.huawei.com/consumer/cn/doc/harmonyos-references/iap-iap/)的 `microPrice` 为 199000000，服务端已购订单的 `price` 为 19900 分。验单使用服务端订单数据。

- 中台按审核通过的申请绑定工作台公钥、订单号、方案、周期、折后人民币分值、渠道及当时的凭据。工作台提交的价格与付款结论均不用于放行。更换方案或密钥不会重算已创建订单。
- 网页和安卓的付款窗口为 30 分钟。微信下单后使用商户订单号主动查询，验微信支付平台签名、时间、App ID、商户号、订单号、交易类型、金额、人民币和成功状态。支付宝签发 APP 订单字符串或电脑网站收银台链接，再用签约应用主动查询，按返回的原文验签，并核对平台交易号、商户订单号、金额、状态和[公用回传参数](https://github.com/alipay/alipay-sdk-java-all/blob/master/v2/src/main/java/com/alipay/api/response/AlipayTradeQueryResponse.java)。国内交易可能不回传币种或收款 PID，已签名的回传参数绑定应用、收款 PID、端、原订单和人民币分值。凡平台明确回传不符或缺少绑定参数，一律暂停开通。签约实测须确认两种产品均回传该参数。
- iOS 使用商户订单生成的 `appAccountToken` 绑定 StoreKit 2 购买。中台通过 [Get Transaction Info](https://developer.apple.com/documentation/appstoreserverapi/get-transaction-info) 主动核验生产交易，校验 [Apple 签名证书链](https://developer.apple.com/documentation/appstoreserverapi/jwsdecodedheader)、应用、商品、账号令牌、交易号、所有权、数量、购买时间和撤销字段。Apple [价格单位是千分之一货币单位](https://developer.apple.com/documentation/appstoreserverapi/jwstransactiondecodedpayload)，人民币分值乘 10 后比对。财务核算以平台账单为准。
- 鸿蒙以 `developerPayload` 绑定商户订单。中台使用购买订单号及购买令牌调用[订单状态查询](https://developer.huawei.com/consumer/cn/doc/harmonyos-references/iap-query-order-status/)，校验证书链、应用、非续期商品、购买时间、数量、币种、[人民币分值和撤销字段](https://developer.huawei.com/consumer/cn/doc/harmonyos-references/iap-server-data-model/)。领取权益后，原生客户端[确认发货](https://developer.huawei.com/consumer/cn/doc/harmonyos-guides/iap-delivering-nonrenewable/)。
- 同一渠道的一笔平台交易只允许核销一次。服务端已开通但响应丢失时，原工作台可以恢复同一个柏应号。未经明确关闭的原订单不得改渠道重新付款。收银台没打开、网络超时、平台查无订单均不等于已关闭。异常时请凭订单号核对商户后台，确认平台结果后处理，保留原订单和备份。

### 到期与售后

在「最近订单」输入完整订单号，点「核对订单」。已付款并已领号的原订单可免费补偿 1 至 12 个月。只有在原支付渠道已完成全额退款并核对收款账户后，才可用原交易号登记退款。登记会停止新接单和发单，保留历史和已有项目履约，系统不会向付款账户转款。到期后同样保留原号和历史，本版尚未提供自助续费。仅当渠道明确返回关闭时，网页或安卓原订单才能进入重新选购流程。长时间待核验应交运营核对，不能将超时当成拒付。

## 正式收费前的验收与暂停

- [ ] 在隔离环境逐个验证商户主体、实际收款账户、签名、每个方案及折扣、错误价格拒绝、取消、断网、重启恢复和重复核销。不使用真实客户证件。真实付款演练须由商户负责人另行批准。
- [ ] 确认测试中台与正式中台相互隔离，审核人员有可用的演示账号。Apple 沙盒、TestFlight 和华为沙盒回执均不会授予正式权益。不可通过放宽生产验单条件完成提审。
- [ ] 验证微信通知服务可用、支付宝确实返回绑定参数、平台根证书及商户凭据可轮换，确保中台时间同步及官方服务域名 HTTPS 出站可用。当前主动查单路径有证书链和用途校验，未单独接入证书吊销在线查询。
- [ ] 保留商户平台对账和退款处理渠道。在开通后的退款、拒付自动同步、权益回收、到期续费、异常未付款订单处理有明确方案前，保持邀请或免费模式。此版没有自动退款、自动续费和定时持续查单。
- [ ] 对中台数据库、`admission.secret` 及其他受保护配置做一致备份和隔离恢复演练。私钥及审核材料须限制可读范围。停用某渠道会阻止新订单，已签发的订单仍须继续处理。不要删掉旧凭据或在未结算时直接回退数据库。
- [ ] 分别更新运营中台、工作台和各原生端，检查旧用户登录、旧号恢复、失效邀请、免费入网、付费入网、材料清理与投诉处理。中台切回「仅限邀请」可暂停新自助申请，已有订单仍应按原条件完成核对。

## 可复验范围

在仓库根目录使用 Node.js 24 与 OpenSSL 运行 `node --test tests/payment-gateways.test.mjs tests/enrollment.test.mjs`。前者使用一次性合成证书与模拟平台响应，后者通过本机 HTTP 连接临时工作台和中台并注入模拟网关。测试不连接外部平台、不发起付款。通过仅证明所测接口和异常分支符合预期，商户签约、真实设备、平台回执、回调服务和实际到账仍须独立验收。
