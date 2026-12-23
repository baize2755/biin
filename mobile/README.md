# 柏应工作台 · Android 与 iOS 0.3.0 候选

[Android 0.3.0（300）](android/README.md) 和 [iOS 0.3.0（3）](ios/README.md) 用原生控件展示五个主页面和业务详情，延续 [HarmonyOS](harmony/README.md) 的导航顺序。原来底栏的「往来」移到「我的」。登录、业务附件、审批和复杂操作继续使用应用内的完整工作台，沿用同一 OPC 账号、账套和权限。手机需要联网。

![安卓原生总览、项目排期和个人日程示例，合成数据](../cloud/public/guide/mobile.png)

## 连接与工作内容

在工作室已开通后输入管理员提供的工作台 HTTPS 域名，可附端口。首次验证成功后记住地址。使用工作室账号登录，换机时重新填域名即可连接同一账套。新工作室的首位管理员按 [云端部署说明](../deploy/cloud/README.md) 开通。受控内网需要设备可达的域名和系统信任的证书。设备继承系统 TLS 校验。桌面客户端的自签 IP 指纹模式未启用于移动端。

| 入口 | 原生页面 | 应用内完整工作台 |
| --- | --- | --- |
| 总览 | 按月看经营指标和待办，按权限展示线索或项目。打开「线索池」或「销售线索」登记新需求、联系方式和跟进日期 | 商机、客户、智能识别、赢单立项 |
| 项目 | 搜索并查看报价、预算、实际与预计成本、阶段、拍摄排期及地点 | 新建和编辑项目、增项、合伙与预算、智能组队 |
| 日历 | 有排期权限的公司管理员选日期，查看工作日程。新增个人日程按北京时间保存，占用档期如有重叠须核对 | 调整已有日程、管理项目排期与共享范围 |
| 流水 | 按月搜索并核对单据、金额、项目、往来方和票据 | 记一笔业务、凭证识别及入账 |
| 我的 | 往来、线索、报销明细、合同、云盘文件信息、税务提醒及完成登记 | 合同编辑、报销审批、文件操作、协作、企业查询、财税设置、账号与升级 |

保存时遇到多人修改或没有收到确认，请先刷新核对。单据仍由工作室校验。返回完整工作台时若有打开的表单，请先保存或取消。旧工作台缺少接口时需核对工作室版本。建议配套含 BIIN-030 的工作台，原生保存后已打开的商务、日历和账务页面会同步读取新状态。

各入口复用 OPC 工作台内的真实流程，读写权限、月锁、修订号、财务口径及 AI 调用由工作室服务器处理。主账号连接豆包后，立项自动进入评估队列，项目卡可重新评估。不同部署的工作台版本和当前账号权限会影响可见入口。换页快捷键在已打开编辑框时先保护当前表单。独立离线账套快照、退出后仍可恢复的本机草稿、德佟标签 QR 和 BLE／星闪设备直打仍由鸿蒙版提供。

## 税务提醒

使用含 BIIN-029 的工作台。0.3.0 可从「总览」或「我的」进入税务提醒，有权限的账号可登记已办理或撤销。此操作只更新提醒。需要调整税务设置、核定日期、检查催票清单或发起 AI 分析时打开完整工作台。原有 0.2.0 候选的快捷入口可继续使用。

1. 管理员在「提醒设置」核对纳税人身份、税费种、申报周期和提前天数。后续修改身份和周期从本月起生效，申报日程和工作日历随设置联动。
2. 打开「催票清单」查看账内待补成本凭证。一般纳税人另看待确认进项，本期差额需核实后才能抵扣。
3. 「AI 分析」由已授权并连接豆包的主账号按需发起。系统不会自动付费调用、提交申报或扣款。

当前提供应用内提醒。历史能力见[三端对照](../docs/BIIN-029-移动端对齐.md)，本轮变化及实测范围见 [BIIN-030](../tasks/BIIN-030.md)。

## 资金与收益

BIIN-024 的 Android 和 iOS 候选使用原生导航打开同一工作台页面。新版服务需同时更新中台和参与办理的 OPC。进入项目详情看预计利润、垫付与待收付，从「我的 → 资金与收益」可集中处理共同付款、报销和对账。各方在自己的账套确认记账。[操作与示例](../docs/BIIN-024-资金与收益.md)。新增快捷入口需要重建客户端。

## 项目合伙与企业查询

Android 0.2.0（200）和 iOS 0.2.0（2）需要配套的 BIIN-022 工作台。跨工作室发起与认领另需支持合伙协议的柏应中台。旧服务缺少相应页面或接口时，先核对服务器版本与账号权限。已有委托继续按报价办理。

1. 在「我的 → 项目合伙与预算」选择本工作室项目，核对收入与预算上限。可在自动评估的建议上调整费用和比例，也可以手动编制。未加入网络也能编制本地预算。
2. 加入网络后，发起人核对预算，设定开放比例、伙伴和先后顺序。伙伴按项目总份额选择自己的比例，结合预计盈亏与共担风险确认。使用同一入口查看轮次、剩余额度、费用分摊、付款核实与结算。在「我的 → 税算／税务 → 合伙对账」核对我方付款、分配、票税和本地凭证。项目约定仅用于协作分配，不能代替公司股权登记或银行付款。
3. 需要查询合作方时，到「我的 → 企业查询 · 企查查」选择用途。先查本地记录。只有简称时可选 在线模糊搜索，每页最多 5 家，查询和翻页均需确认。选用候选不会自动触发其他产品。已知登记全称时可直接选择信息查询或核验用途。查看页面不会自动发起付费查询。报告未提供的参保或税务信息仍需人工核实。
4. 工作台主账号可在「我的 → 企业核验与服务来源」配置自有企查查，分别选择企查查、豆包的调用来源。自有豆包从「豆包连接」配置。中台授权由网络所有者另行管理。手机快捷入口只执行页面导航，密钥由业务表单直接发往受信工作台，不写入客户端配置或跨端分发。

## 设计与平台

延续鸿蒙的靛蓝强调色、五入口、短标签和单页主操作，数据表单和财务摘要保留稳定的实色背景。iOS 采用系统 SwiftUI 导航，iOS 26 用当前 SDK 构建时由系统承载 Liquid Glass。受辅助功能设置影响的材料与动画遵循系统。复杂表单不使用额外透明层覆盖金额和状态。[Apple Liquid Glass](https://developer.apple.com/documentation/technologyoverviews/adopting-liquid-glass)

Android 采用平台 Views，参考 [Material 3 导航规范](https://developer.android.com/develop/ui/compose/components/navigation-bar)，手机显示底栏，宽屏使用侧栏。日期和时间调用系统选择器，内容避开系统手势区和输入法。[Android 边到边布局](https://developer.android.com/develop/ui/views/layout/edge-to-edge)

## 签名与分发

- **Android 测试**可以使用 SDK 测试签名。正式 APK／AAB 需要发行方的长期密钥及正确的应用 ID，保管密钥和密码以便持续更新。Android Studio 可通过「Generate Signed Bundle / APK」使用本机密钥。[Android 应用签名](https://developer.android.com/studio/publish/app-signing)
- **iOS 模拟器**可以在 macOS/Xcode 上免设备签名构建。iPhone 真机、TestFlight 和 App Store 需要在发行方的 Apple Developer Team 中为 Bundle ID 配置签名及对应分发权限。发行方使用 Xcode 的 Signing & Capabilities 与 Archive／Distribute App，或受控的 Xcode Cloud。证书、私钥、描述文件和账户凭据由发行方保管。[Apple 签名证书](https://developer.apple.com/help/account/certificates/certificates-overview/)
- 设备安装、标签机实印、正式签名及商店审核各自记录回执。移动端版本发布流程独立于 OPC 工作台 OTA。

## 可复跑的服务验收

在仓库根目录准备 Node 24、锁定开发依赖、OpenSSL 和 Chromium，运行下列命令。测试启动隔离的 HTTPS 工作室和本地签名中台，跨工作室场景使用三套独立工作台。所有账号、附件和业务记录均为测试数据。

```sh
npm run typecheck
npm run build:workspace
npm test
node --test mobile/tests/workbench-browser.test.mjs
```

浏览器测试覆盖手机与平板布局、登录、线索、增项后的合同金额、报销、凭证原件、云盘、AI 队列、协作邀请、合伙、企业查询、税务设置与催票、凭据表单保护和权限拒绝。Android 安装与 iOS WKWebView、系统文件选择和打印的行为需用各自平台重复验证。

装有 Swift 6.2 的 Mac 或 Linux 可再检查 iOS 与 Android 是否读取同一份数据。用固定日期触发跨年排期，在临时目录运行两项 Swift 验证。

```sh
out=$(mktemp -d)
swiftc mobile/ios/Biin/WorkspaceAddress.swift mobile/tests/ios-workspace-address.swift -o "$out/address"
"$out/address"
node mobile/android/tests/fixtures.mjs mobile/shared/workspace.js 2026-12-30 "$out/mobile.json"
swiftc mobile/ios/Biin/WorkspaceModule.swift mobile/ios/Biin/NativeWorkspace.swift mobile/tests/ios-native-replies.swift -o "$out/replies"
"$out/replies" < "$out/mobile.json"
```
