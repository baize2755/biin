# BIIN 柏应接管复验｜2026-12-23

## GitHub 与研发记录

- `main` 与 `develop` 均为 `48c046b1d122eb1633191bcd7606b40724c5dcd4`。GitHub 确认 PR #9 已于 2026-12-23 合并。PR 头提交 `79a8bde` 与合并提交内容一致。工作台与中台的版本字段为 3.6.0。历史 `v3.6.0` 标签仍指向 `983651e`，早于备份换机、图解指南和税务提醒。完整交接基线为 `d308bfc`。[PR #9](https://github.com/baize2755/biin/pull/9) · [历史标签](https://github.com/baize2755/biin/tree/v3.6.0)
- 核对了接管前的 26 个远端分支。PR #3 至 #6 仍在草稿状态，四个头提交均已在 `main` 的历史中。独立保留的分支包括总控交接、BIIN-011 运维引导、BIIN-018 部署回执和历史传输分支。GitHub 没有待处理 Issue，也没有 GitHub Releases 条目。仓库工单及独立发布回执继续记录状态。[PR 列表](https://github.com/baize2755/biin/pulls)
- 回读 BIIN-001 至 BIIN-029 的工单与状态表。BIIN-002 和 BIIN-005 只有状态表条目。BIIN-002 的实现与验收进度可从 BIIN-018 恢复，BIIN-005 仍跟踪发布完整性和镜像。BIIN-030 无分支或工单记录，留待下一项产品需求。Linear 的 `BII-2` 已完成，对应 BIIN-006。此次只读取 Linear。[项目状态](PROJECT_STATUS.md) · [BIIN-018](../tasks/BIIN-018.md)
- 交接分支的 `AGENTS.md` 与主线的部分早期产品、架构和分工文档沿用 3.5.x 的移动端描述。当前三端工程、职责边界和已验收入口以 `main` 的代码、根目录规范及 BIIN-029 对照为准。[主线规范](https://github.com/baize2755/biin/blob/48c046b1d122eb1633191bcd7606b40724c5dcd4/AGENTS.md) · [三端对照](https://github.com/baize2755/biin/blob/48c046b1d122eb1633191bcd7606b40724c5dcd4/docs/BIIN-029-移动端对齐.md)

## 本次 Cloud 复验

原工作区初始为 `a47d64b`。通过现有 HTTPS 仓库拉取远端引用，在独立 Git 工作树以 `48c046b` 装入锁定依赖并运行。环境为 Debian Linux、Node.js 24.22.3、npm 11.19.1、Node 内置 SQLite 3.54.1、Chromium 156 和 Playwright 1.62.1。OpenSSL、JDK 21 和会话内三个并行子任务均可用。GitHub API 确认当前连接具有写入权限。Linear 可读取项目及工单，自动回写未验证。已读取 `filmledger-harmony-design`，供后续鸿蒙原生页面研发使用。

| 检查 | 当前结果 |
| --- | --- |
| `npm test` | 470 通过，0 失败，0 跳过 |
| `npm run typecheck` | 通过 |
| `npm run test:browser` | 6 个核心业务流程通过，0 页面错误 |
| 浏览器专项 | 10 通过，0 失败，0 跳过。包含 2 项指南测试及 512 MiB 合成附件的隔离备份、下载和还原 |
| `npm run guide:check`、`npm run test:guide` | 清单与 PDF 校验通过。专项中的 2 项指南浏览器测试独立复验通过。8 章、56 篇、58 页、45 张图 |
| 共享移动页面 Chromium | 14 通过，0 失败，0 跳过 |
| 鸿蒙可移植逻辑、HTTPS 契约及 Record 键名 | 365 项、25 项及 86 个文件通过 |

浏览器和接口测试使用合成数据、隔离存储和回环网络。当前环境没有独立 `sqlite3` 命令，测试使用 Node 内置 SQLite。当前环境未装 Android SDK 35、Gradle、Swift/Xcode 或 DevEco API 26，故本轮未重建原生安装包。德佟 `dz-lpapi-2.2.0.har` 未在主线跟踪，也未在当前任务文件中找到，该依赖可由先前交付的私有源码包导入。

## 已开发及已合入

- 已从源码和测试对照首页总览、待办、排期、线索识别、商务客户、采购交付、项目报价及预算、合同增项、财务核算与结算、发票报销、云盘和权限日历。立项和赢单可在主账号已连接并启用服务时自动入队评估，支持重评、预算滑块与组队建议。现有账务分录、锁账、修订和审计由工作室自己的数据与权限控制。
- BIIN-011 至 BIIN-021 建立了东京试点、首位管理员开通、移动端基础、中台专用管理入口、伙伴部署交接和证书续期流程。BIIN-014 记录工作台实机升级，BIIN-016 根据设备反馈改进鸿蒙界面，BIIN-017 依据 DevEco 报告修正 ArkTS 兼容问题，BIIN-018 记录中台实机升级。[BIIN-014](../tasks/BIIN-014.md) · [BIIN-016](../tasks/BIIN-016.md) · [BIIN-017](../tasks/BIIN-017.md) · [BIIN-018](../tasks/BIIN-018.md)
- BIIN-022 至 BIIN-024 已合入项目合伙、传统固定价委托、顺序认购与余额归还、共同付款、报销抵扣、票据归属及独立工作室入账。需双方工作台和中台使用兼容版本，实机验收仍待授权伙伴参与。企查查本地优先，在线查询有用途与价格确认。中台和工作室可分别管理自有或授权额度。[企查查使用说明](https://github.com/baize2755/biin/blob/48c046b1d122eb1633191bcd7606b40724c5dcd4/docs/BIIN-022-QCC.md) · [资金与收益](https://github.com/baize2755/biin/blob/48c046b1d122eb1633191bcd7606b40724c5dcd4/docs/BIIN-024-资金与收益.md)
- PR #8 已合入 BIIN-027 后台备份与受控换机、BIIN-028 公开图解指南。PR #9 已合入 BIIN-029 税务日程、真实业务凭证催收、按需 AI 核对及应用内日历提醒。工作台保留历史身份与人工核定日期，2026 年之外的参考日需要按正式通知核定。尚无系统后台推送。以后用户可见的改动需同步更新图文、公开阅读器和 PDF。[PR #8](https://github.com/baize2755/biin/pull/8) · [指南维护](https://github.com/baize2755/biin/blob/48c046b1d122eb1633191bcd7606b40724c5dcd4/docs/使用指南维护.md) · [BIIN-029 工单](../tasks/BIIN-029.md)

## 客户端、安装包与发布

| 平台 | 当前源码及既有证据 | 仍待验收 |
| --- | --- | --- |
| 鸿蒙 0.4.2（402），API 26 | 总览、项目、日历、流水、我的。原生税务卡、业务模块、离线草稿和快照，以及德佟蓝牙或星闪标签打印。完整发票处理与月结仍有内嵌页面 | DevEco 原生编译、原厂打印依赖、签名 HAP、真机覆盖安装和实印 |
| Android 0.2.0（200） | 原生导航与 WebView 共用 OPC 业务页。历史 Debug APK 与 Lint 通过，0 错误、2 项提示 | 真机 WebView、文件、PDF、打印、升级和正式签名 |
| iOS 0.2.0（2） | SwiftUI 与 WKWebView 共用 OPC 业务页。历史 BIIN-022 `abfa8b0` 有 Xcode 模拟器构建及测试证据。BIIN-029 记录 6 个 Swift 文件语法通过，源码与历史模拟器版本已有差异 | 当前提交的 Xcode 模拟器和 iPhone／iPad 测试、签名、TestFlight 或上架 |
| Windows／macOS | 历史 3.5.2 有三种用途的六个安装包记录。3.5.3-rc.1 中台管理端及 BIIN-022 的 3.6.0 中台管理端有未签名 Windows MSI、macOS PKG 的 CI 产物记录。BIIN-029 未生成新安装器或 OTA | 实体 Windows／Mac 安装、正常管理员登录、托盘／菜单栏、升级回滚、正式签名与 macOS 公证 |

Android 和 iOS 尚无鸿蒙同等的离线草稿、快照和德佟打印。三端需实测系统选档、PDF、权限联动和税务提醒。真实豆包服务与企查查授权和计费须另行验收。本轮使用合成供应商结果。[移动端对照](https://github.com/baize2755/biin/blob/48c046b1d122eb1633191bcd7606b40724c5dcd4/docs/BIIN-029-移动端对齐.md) · [历史 iOS CI](https://github.com/baize2755/biin/actions/runs/50822515214) · [3.5.3 桌面 CI](https://github.com/baize2755/biin/actions/runs/50297593104) · [3.6.0 管理端候选 CI](https://github.com/baize2755/biin/actions/runs/50825545199)

## 已部署与待办回执

- **东京现有部署证据。** 仓库最后一份实机回执确认 OPC 测试工作台 BIIN-014 `1a4f2fb` 和柏应中台 BIIN-018 `8c3c7f2`。中台管理、签名域隔离 8 项通过，回执记录保留原账号、账套及 Xray。当前运行版本待 ChatGPT Work 回执。[历史脱敏回执](../tasks/BIIN-018-deployment-receipt.md)
- **BIIN-029 待部署。** 回读最新执行稿和 Git 归档，核对固定目标 `48c046b`、233 个工作台程序文件、PDF 和 24 个中台依赖的摘要。五段 Bash 与内嵌 JS 语法通过。执行稿涵盖备份和恢复演练、最小切换、回滚、HTTPS 和权限验收、证书续期及 Xray 保护。实际升级待 ChatGPT Work 执行并提供脱敏回执。[东京执行稿](../deploy/cloud/ChatGPT-Work-Tokyo-BIIN-029-Tax-Main.md) · [对应接管工单](../tasks/BIIN-029.md)
- **待运维与伙伴验收。** BIIN-020 已有两套证书的续期执行稿和隔离测试，待确认源站证书到期日、实机 staging 续期、自动定时器及回执。BIIN-019 已验证隔离 HTTPS 签名链路，待真实授权伙伴走完跨工作室业务。BIIN-027 的双服务器备份、切换和回滚仍待实机。BIIN-015 待豆包 Work 回读 Gitee，BIIN-021 待伙伴独立部署回执。[BIIN-019](../tasks/BIIN-019.md) · [BIIN-020](../tasks/BIIN-020.md) · [BIIN-027](../tasks/BIIN-027.md) · [BIIN-015](../tasks/BIIN-015.md) · [BIIN-021](../tasks/BIIN-021.md)

本轮新增独立文档记录。业务源码、线上服务器、数据、发行物和工单状态均未操作。
