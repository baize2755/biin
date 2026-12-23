# BIIN 产品定义

核对基线：v3.5.2 源码交付包（`outputs/v352/biin-3.5.2-source.zip`），README 与 `package.json` 显示服务端和 OTA 为 3.5.0、三种桌面客户端发行号为 3.5.2。以下“已有”指源码中存在对应实现，不代替生产运行和全平台实机验收。

## 产品边界

- **柏应 Network** 是独立的跨工作室协作基础设施：六位柏应号、能力名片、委托订单、共享授权、交付/结算事件、运营权限和发行目录。运营中台只供授权运营账号使用，不是 OPC 日常经营软件。
- **OPC 独立工作台** 管理一家工作室自己的经营活动和资料。柏策、北双是不同的实例而不是不同代码库；品牌名、Logo、数据目录、管理员、模型配置、业务及备份均独立。禁止把实例名称硬编码到通用产品。现有代码中仍有历史 “柏策/Filmledger” 命名（例如 `cloud/server.mjs` 的备份文件名）；清理须经兼容验收。
- **消费者入口** 与管理入口分离：客户门户、经授权的资料外链、对外报销表单，不等于管理员访问权限。工作室企业 Logo 可复用到侧栏和新建门户。现有门户不会随着 Logo 自动重新发布。
- 本地版单机经营为主，云端版使用自有服务的同一账套，多设备登录访问。成员仅跨工作室协作才连接柏应，不能借网络成为其他工作室的财务管理员。

## 现有源码能力索引

| 子域 | 用户场景 | 实现入口/依据 |
|---|---|---|
| 日常 | 概况、工作日历、冲突和排期 | `src/WorkspaceHome.tsx`, `CalendarDesk.tsx`, `cloud/calendar.mjs` |
| CRM | 客户/线索、材料、立项 | `src/AgencyCRM.tsx`, `LeadDesk.tsx`, `SmartLead.tsx`, `cloud/lead-intake.mjs` |
| 项目 | 全周期、增补、预算、委托、项目资料 | `src/ProjectViews.tsx`, `ProjectLifecycle.tsx`, `ProjectAddons.tsx`, `ProjectPartners.tsx`, `cloud/project-service.mjs`, `lib/project-addons.mjs` |
| 合同及财税 | 合同模板、流水、发票、外部报销、资产报表、税务准备、期初 | `src/ContractCenter.tsx`, `InvoiceRecon.tsx`, `ReimbursementCenter.tsx`, `TaxDesk.tsx`, `OpeningDesk.tsx`, `lib/ledger.mjs`, `lib/tax-preparation.mjs` |
| 云盘及门户 | 项目附件、标签、预览、受授权的外链、独立门户 | `src/Drive.tsx`, `DriveProtection.tsx`, `WebsiteBuilder.tsx`, `cloud/drive*.mjs`, `cloud/website.mjs` |
| 协作 | 名片、能力定价档位、项目组队、订单 | `src/OpcNetwork.tsx`, `OrderSharing.tsx`, `ProjectPlanner.tsx`, `cloud/opc-network.mjs`, `network/hub.mjs` |
| AI | 单处配置、助手、识别、草稿任务、失败恢复 | `src/AssistantSettings.tsx`, `TaskCenter.tsx`, `cloud/workspace-ai.mjs`, `cloud/assistant-tasks.mjs`, `desktop/ark-chat.mjs` |
| 管理与运营 | 工作室成员权限、柏应管理员、发布目录 | `cloud/agency-accounts.mjs`, `cloud/agency-authority.mjs`, `network/control.mjs`, `network/releases.mjs` |
| 桌面部署 | Windows MSI / macOS PKG，云端、本地、管理客户端 | `install/`, `deploy/cloud/`, `docs/Doubao-Work-3.5.2.md` |

财税功能是经营记账、计算、资料核对与辅助申报工具，不代表代办报税或保证合规；电子税务局外链仅跳转。银行付款登记不等于实际付款。AI 数据需结构校验、用户确认；无授权不能自动外发发票、合同或财务资料。

## 尚需完成或核实

- 柏应管理端 3.5.3 候选使用公信 HTTPS 管理域名。本人凭私密链接设置首位管理员，已有账号直接登录。设备记住管理地址。服务端必须显式配置管理域名，协作域只允许签名接口，8790 仅监听回环。见 [管理端](柏应运营中台.md)。
- 普通工作台 HTTPS 支持生产域名或可信指纹的自签 IP；域名备案、证书、云安全组、网络根地址迁移需另行验证。
- 移动端更新至 BIIN-030。仓库提供 [鸿蒙](../mobile/harmony/README.md)、[Android](../mobile/android/README.md)、[iOS](../mobile/ios/README.md) 原生工程与响应式工作台。三端采用总览、项目、日历、流水、我的。离线、附件与打印能力按各端说明验收，安装和正式发行单独记录。
- macOS Intel/Apple 芯片真机安装及签名公证、Windows 平台签名需正式分发前验收（见 README 与 `install/README.md`）。
- OTA 签名版本发布能力已在源码中存在，实际客户端安装/回滚及移动平台商店分发能力分别核验。禁止把未测试安装包标为正式支持。
- 真实生产版本、Gitee 镜像状态以实测回执及发布清单为准，不从客户端发行号推断服务版本。

产品原则：操作直观、日常经营独立、跨组织最小数据共享、合规安全、AI 自动规划但可核对、升级保留真实账套。需求、代码、测试、发行回执均可追溯。
