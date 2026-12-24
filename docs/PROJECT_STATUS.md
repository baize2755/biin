# BIIN 项目状态｜2026-12-24

## BIIN-044 · 鸿蒙项目详情原生底栏与协作页修复

- [原文核对与验收](../tasks/BIIN-044.md)。沿用 0.4.4 工程。项目详情的合同、记业务、更多共同使用总览同款 HDS 原生悬浮栏。协作页仅重命名方向选项构建函数及两处调用，保留 BIIN-042 原版中文。420 项源码与逻辑测试和 26 项接口测试通过。未合并和发布，交付源码待 DevEco 构建与真机复核。

## BIIN-043 · 协作网络断线恢复

- [方案与验收](../tasks/BIIN-043.md) · [接口兼容](API_CONTRACT.md)。工作台网页在中台不可达时显示原号和恢复入口，保留历史，明确授权后才换号。同中台同号可以接回项目与资金关联。需要先更新中台，再更新工作台。本地开发完成，待合并和部署。

## BIIN-042 · 授权、企业报告与三端协作

- [验收与交付](../tasks/BIIN-042.md) · [核查与报告](BIIN-022-QCC.md) · [鸿蒙真机检查](../mobile/harmony/UI_REVIEW.md)。首次连接优先中台授权，切换收进管理。往来方可保存豆包报告并查看查询日期。同步三端协作、流水与项目交互。仅本地研发包，未合并、未部署。使用中台查询时需分别升级中台和工作台。

## BIIN-041 · 鸿蒙工作台界面源码

- [本地交付与验证](../tasks/BIIN-041.md) · [鸿蒙界面核对](../mobile/harmony/UI_REVIEW.md)。鸿蒙 0.4.4 研发源码更新，统一页面标题和滚动导航，调整首页经营、项目筛选、工作日历与税务提醒。未合并或部署，待 DevEco 和真机验证。

## BIIN-040 · 中台自身升级 3.6.1

- [验证记录](../tasks/BIIN-040.md) · [启用与恢复](../deploy/cloud/HUB-OTA.md)。首次安装独立更新器后，主管理员可在版本发布中验签、确认和查看升级结果。仅限中台。

## BIIN-039 · 中台工作室邀请

- [验收与部署核对](../tasks/BIIN-039.md)。旧本机中台可在核对域名后单独绑定 HTTPS 协作地址。未操作线上服务。

## BIIN-038 · 安卓自动交付

- [配置与重试](../dist/mobile/README.md) · [验收记录](../tasks/BIIN-038.md)。仅安卓及共享目录有变化时打包。所有者完成 GitHub 环境密钥配置后启用正式签名，下载清单仍为 `dist/mobile/manifest.json`。未连接或修改外部同步服务。

## BIIN-037 · 安卓正式签名包

- [安卓 0.3.2（302）](../dist/mobile/README.md) · [同步清单](../dist/mobile/manifest.json) · [签名验收](../tasks/BIIN-037.md)。沿用 BIIN-036 应用源码。首个正式签名与旧调试签名不同。本次交付限 GitHub 安卓包，Gitee、网站与真机安装另行核验。

## BIIN-036 · 统一设计、小星星和移动项目

- [BII-9](https://linear.app/biin/issue/BII-9) · [任务与验收](../tasks/BIIN-036.md) · [设计规范](../.agents/skills/biin-design/SKILL.md) · [使用指南](../cloud/public/guide/manual.pdf)。
- 工作台 3.6.0 字段保留。鸿蒙 0.4.4（404）、iOS 0.3.2（5）和安卓 0.3.2（302）为研发候选。工作台与客户端需一起升级才能使用全部项目入口及按需示例。未发布安装包或更新线上服务。

## BIIN-035 · 今日总览、财务显示与前台定位

- [PR #17](https://github.com/baize2755/biin/pull/17) · [验收记录](../tasks/BIIN-035.md) · [移动端操作](../mobile/README.md) · [图解指南第 6 和 61 页](../cloud/public/guide/manual.pdf)。BII-8，基线 `4f43f6f`，分支 `feat/BIIN-035-overview`。吸收 BIIN-030 候选历史与原生功能，更新鸿蒙 0.4.3（403）、iOS 0.3.1（4）、Android 0.3.1（301）和工作台。
- 首页重点为本月实收实付、隐藏金额、简报、天气与记线索。工作台 548 项、移动 HTTPS 浏览器 20 项等已通过。鸿蒙未在 DevEco 构建，各端真机与正式发布待验收。服务版本字段仍为 3.6.0。合并回读见[总控交接](https://github.com/baize2755/biin/blob/chore/biin-cloud-handoff/docs/PROJECT_STATUS.md)，无生产操作。

## BIIN-034 · 修正确认重置时的误报

- [问题、验证与回退](../tasks/BIIN-034.md) · [备份与重置说明](备份恢复.md)。BII-7，分支 `fix/BIIN-034-reset-confirm`，基线 `8fdf0d8`，修复提交 `5508c60`。已接入协作中台的工作台在下载备份后自动刷新委托时，即便内容没变也可能拦截重置。修复后仍核对委托内容、工作室身份、个人日程、账号、账务、原件和临时目录。
- 仅程序模块 `lib/workspace-replacement.mjs` 有运行时变化。版本字段保持 3.6.0，未改数据库或备份格式。产品负责人已批准测试通过后合入两个分支并交付 ChatGPT Work，实际合并与现场部署分别以[总控交接](https://github.com/baize2755/biin/blob/chore/biin-cloud-handoff/docs/PROJECT_STATUS.md)和实机回执核对。服务升级重启后，请保留原下载文件，重新生成并完整下载一份重置保护备份。

## BIIN-033 · 从旧站搬到空白服务器

- [PR #13](https://github.com/baize2755/biin/pull/13) 根据产品负责人补充要求更新，继续使用 `feat/BIIN-032-workspace-wizard`，基线 `5412b9f`，代码提交 `168d8c8`。对应 BII-6。[验收记录](../tasks/BIIN-033.md) · [用户操作](备份恢复.md) · [图解指南第 57–59 页](../cloud/public/guide/manual.pdf)。
- 主账号在「高级维护 → 搬到空白服务器」填写新域名和登录信息、核实新机、确认后由系统安装、申请证书、自动备份、传输并启用。无须新站预装、手动配对或转发指令。继续支持导入片场账本 .flbackup 和新站导入 .baice、重置、已配对迁移。成功及启用结果不明确时旧站保持暂停。
- 535 项自动化、6 个核心浏览器流程、5 个备份迁移浏览器流程和 2 项指南浏览器测试通过。仅合成数据与隔离端点。旧站需同步更新完整标准安装，参阅[部署条件](../deploy/cloud/STANDARD.md)。公网新机安装、真实证书与续期尚待实机验证。PR #13 经 develop 与 [PR #14](https://github.com/baize2755/biin/pull/14) 合入 main，两分支同步到 `8fdf0d8`。未据此推断部署或发包状态。

## BIIN-032 · 自助整站搬家与工作台重置

- [验收与回退](../tasks/BIIN-032.md) · [操作指引](备份恢复.md) · [图解指南第 57–59 页](../cloud/public/guide/manual.pdf)。主账号可暂停旧站、打包、在空白新站预览并切换。此前的新站准备清单由 BIIN-033 的空机向导取代。重置前强制试恢复和完整下载，重置后保留主账号与名称，可再次导入片场账本或柏应整站备份。
- [PR #13](https://github.com/baize2755/biin/pull/13) 指向 develop，基线 `041dead`，程序提交 `b79f116`。开发分支 `feat/BIIN-032-workspace-wizard`。启动服务与工作台程序必须一起更新。510 项自动测试、6 个核心浏览器流程、4 项迁移相关浏览器测试及 2 项指南测试通过，60 页、58 篇、47 张图片。版本字段仍为 3.6.0。当前仅在隔离工作台验证，未部署、未操作正式数据、未发布安装包。

## BIIN-031 · 导入片场账本与换服务器向导

- [PR #11](https://github.com/baize2755/biin/pull/11) 合入 develop，随后 [PR #12](https://github.com/baize2755/biin/pull/12) 合入 main，两分支核对为 `041dead`。主账号从「公司与设置 → 工作台与备份 → 高级维护」选择旧账套文件，在临时工作台检查后确认。只搬账套无需配对，当时的在线整站迁移需准备空目标和安全配对。[验收记录](../tasks/BIIN-031.md) · [使用与回退](备份恢复.md) · [指南第 57–58 页](../cloud/public/guide/manual.pdf)。
- 兼容旧式手动删除与报销收款密文，预览及完成页按报销单去重提示，保留原服务器的密钥边界。487 项自动化、6 个浏览器流程和 2 个指南流程通过。合成 34 MiB、272 MiB 账套均通过独立工作台文件搬迁演练。具体账套须独立验证。保持 3.6.0 字段，实际部署以独立回执为准。

## BIIN-029 · 工作室智能税务提醒

- [验收记录](../tasks/BIIN-029.md) · [三端功能对照](BIIN-029-移动端对齐.md) · [合并和东京交接](https://github.com/baize2755/biin/blob/chore/biin-cloud-handoff/tasks/BIIN-029.md)。通过主线合并前验收，程序提交 `6fbacdc`。版本字段为 3.6.0，部署须按交接单固定提交，原 3.6.0 标签不含本次更新。
- 470 项全量、6 个浏览器流程、10 项专项、14 项移动页面测试通过。税务日程、真实催票清单与按需 AI 核对已纳入[图解指南](../cloud/public/guide/manual.pdf)，8 章 56 篇、58 页。2026 年以外的预计申报日请按主管机关通知调整。
- 鸿蒙原生候选 0.4.2。Android 和 iOS 0.2.0 载入新版工作台。实机验收、Xcode 和 DevEco 签名构建、真实模型及东京升级待各自回执。

## 历史记录 · BIIN-028 和 BIIN-027

- [图解指南与 AI 实例](../tasks/BIIN-028.md) 和 [后台备份与受控换机](../tasks/BIIN-027.md) 按用户要求同在 `feat/BIIN-027-backup-migration` 完成。程序分别为 `b897c5c` 和 `bb8c614`。[合并与东京升级文件回执](https://github.com/baize2755/biin/blob/chore/biin-cloud-handoff/tasks/BIIN-028.md)。旧标签不包含本次更新，使用含这两项的主线提交。
- [图解手册 PDF](../cloud/public/guide/manual.pdf) 当时共 56 页，工作台可搜索、分享整本或单篇。公开阅读使用通用示例。后续每次更新按[指南维护规则](使用指南维护.md)同步。451 项自动化测试、6 个浏览器流程和 10 项专项通过。
- [备份与换机指引](../deploy/cloud/ChatGPT-Work-BIIN-027-Backup-Migration.md)。迁移需运维先配对空目标和主账号二次确认停写，东京原地升级禁止执行迁移。未上线或改动账套。实机、跨服务器接管和实际站点待各自回执。

## BIIN-025 · 3.6.0 稳定源码

[工单与验收](../tasks/BIIN-025.md) · [开发与交接](CODEX_HANDOFF.md) · [合并和标签回执](https://github.com/baize2755/biin/blob/chore/biin-cloud-handoff/tasks/BIIN-025.md)

- `main` 为稳定主线，`v3.6.0` 固定本版。业务程序沿用 BIIN-024 的 [905e305](https://github.com/baize2755/biin/tree/905e3050bb56fabe5cc0d9921775b43ecb9f973d)。新任务从最新核实的 `origin/develop` 创建独立分支。工单和已执行的运维记录见[总控交接分支](https://github.com/baize2755/biin/blob/chore/biin-cloud-handoff/docs/PROJECT_STATUS.md)。
- 新增一项此前仅存在于交接分支的双客户端回归。全量 434 项，6 个原浏览器流程、6 个浏览器专项、13 项移动浏览器测试、鸿蒙 359 项可移植和 24 项接口回归通过。工作台构建、类型检查与 Android 调试构建通过。
- Windows 和 macOS 安装、移动真机、鸿蒙及 iOS 原生构建和签名发行单独验收。服务器程序、账套和 Gitee 以各自实际回执为准。

## BIIN-024 · 资金与收益、共同付款和协作报销

[任务与验收记录](../tasks/BIIN-024.md) · [操作与案例](BIIN-024-资金与收益.md)

原研发分支 `feat/BIIN-024-joint-finance` 基于 `e8ed362`。项目详情突出本方预计或结算利润、垫付和待收付。共同付款按份额分摊，伙伴申请由发起方审批。委托包干与另约实报分开。各公司分别核对票据、回单、往来并确认本方凭证。新版签名接口、网关和工作台须配套上线。

3.6.0 研发候选，按提交核验。全量 433 项、6 个原浏览器流程、资金等专项、13 项移动浏览器、鸿蒙 359 项可移植和 24 项接口测试通过。Android 调试构建通过。真机、iOS 与鸿蒙原生编译、真实服务及财税复核待验。东京站待 ChatGPT Work 执行与回执。无正式发布。

## BIIN-023 · 立项自动评估与按需核查

[任务与测试记录](../tasks/BIIN-023.md) · [操作说明](BIIN-022-使用与验收.md) · [企业服务](BIIN-022-QCC.md)

上一轮分支 `feat/BIIN-023-project-autoplan` 基于 BIIN-022 的 `2213e3e`。主账号连接豆包后立项自动入队，项目卡片支持重评。企业名右侧图标打开用途选择和参考单价。全量测试 422 项、原浏览器 6 个流程、移动浏览器 13 项均通过。服务仍为 3.6.0 研发候选，按提交和资源校验值区分。鸿蒙已改源码，待原生构建和真机验收。东京站待 ChatGPT Work 执行与回执。

## BIIN-022 · 项目合伙与企业服务

[任务记录](../tasks/BIIN-022.md) · [使用与验收](BIIN-022-使用与验收.md) · [企查查核验](BIIN-022-QCC.md)

该轮历史代码提交为 [1b5f03c](https://github.com/baize2755/biin/commit/1b5f03c34cd1fe74286579d1185fd4497fca4e51)。在项目合伙、动态预算、票税对账和中台服务授权基础上，增加企查查 886 企业模糊搜索和按页确认，沿用 410、2001、2003、2006。服务和桌面 3.6.0 研发候选以 886 修订包为准，鸿蒙 0.4.1（401），Android 与 iOS 0.2.0。413 项全量、6 个原浏览器流程、企业服务浏览器专项、13 项移动浏览器、350 项鸿蒙可移植及 22 项接口回归通过。待真实供应商授权与计费、DevEco 构建和真机验收。尚未部署。

本文件用于新对话恢复工作上下文。以实际 Git 提交、版本清单、测试回执和线上健康检查为证据。状态变化由总控更新，不写入真实服务器地址、凭据、成员隐私、生产数据。

## BIIN-018 · 中台管理端 3.5.3 候选

基于 `569ea95`，候选分支 `feat/BIIN-018-hub-onboarding`。首次私密开通，客户端保存管理域名。配套 [桌面说明](柏应运营中台.md) 与 [部署交接](../deploy/cloud/ChatGPT-Work-Hub.md)。本分支保留先前已发布版本的历史记录。当前统一验收记录见 [云端交接工单](https://github.com/baize2755/biin/blob/chore/biin-cloud-handoff/tasks/BIIN-018.md)。

## 历史档案 · 3.5.2 导入时的基线

| 组件 | 核实结果 |
| --- | --- |
| 原 GitHub main | `a47d64ba7f4262a3b492a9756975bda0d37683d3`，与 3.5.1 源码包 403 个文件的 Git blob 哈希逐一完全一致 |
| 3.5.2 源码包 | 409 个文件；相对原 main 新增 6、修改 24、删除 0；SHA-256 `a652a364c1fc612974c4e2ae354155dd14f79c888c72cca75d5edaa37268829c` |
| 3.5.2 客户端源代码树 | Git tree `2752f7ad62c71d8467a6d220c7bc5ad8ebcfee40`，源码提交 `7ad56c4e6cddfa83319e2c9a274e747ad3bad7c5`，管理文档为其后的独立提交 |
| GitHub 候选基线 | `chore/biin-dev-foundation`；Codex Cloud 导入并远端回读验证提交 `cf1fa6a4fb43a8165d1724c8cae4e3ea1b85329c`、树 `de0a888cd48197139fce150f4f16977e43d5202a`、427 个跟踪文件；[草稿 PR #1](https://github.com/baize2755/biin/pull/1)，未合并 main |
| 业务服务 / 柏应服务 / OTA | 源码业务版本 3.5.0；客户端发行版本 3.5.2，不能据此声称云端已经升级 |
| 发行附件 | 3.5.2 源码、六个桌面安装包和 3.5.0 OTA 包均与本地发行清单的长度、SHA-256 一致 |
| 许可证 | 公开仓库保留版权，现有 package.json 为 UNLICENSED；不擅自添加开源许可证 |
| Gitee | 既有镜像提示词、源码和附件；镜像实际版本须单独核对，不把 GitHub 同步视为 Gitee 同步 |

## 回归测试证据（统一源码，Node.js 24.20.0 / Windows）

- 命令：`node --test tests/*.test.mjs`。隔离临时数据目录；不启动生产服务。
- 首轮 362 项：360 通过、1 失败、1 跳过。失败为环境缺 TypeScript，不是判定业务缺陷。
- 补齐源码锁定 TypeScript 5.9.3 后复验：**362 项，361 通过、0 失败、1 跳过，退出码 0**。
- 跳过：`tests/cloud-gateway.test.mjs` 的 OpenSSL TLS 测试；当前执行环境无法启用 Git 的 OpenSSL。独立证书链实测、完整构建/类型检查、浏览器 E2E、Windows/Mac 安装、真实 Agent Plan 和真实服务器升级不属于本轮通过范围。
- 源码压缩包检查未发现常见密钥格式、数据库、客户附件和明显私有运行文件；这不是绝对无漏洞保证。每次发布重新检查。

## Codex Cloud 导入与复验（2026-12-17）

- 独立传输分支的增量 bundle 校验后恢复 2 个提交，云端 `work` 快进且干净；候选分支普通推送成功，GitHub 回读匹配。该传输分支不得合并。
- Linux / Node.js 24.22.3 / TypeScript 5.9.3：`npm run typecheck` 通过；`npm test` **362 通过，0 失败、0 跳过**，含 Windows 先前跳过的 OpenSSL 网关用例。
- 浏览器回归 `BROWSER_EXECUTABLE=/usr/bin/chromium npm run test:browser` 首个流程在 `tests/receipt-browser.cjs:31` 因同名控件定位歧义停止，剩余未验证。QA 任务 BIIN-006 负责独立修复定位器、保留断言及重跑；不能从此推断业务故障或全量通过。
- 原始 CRLF 按 `cr-at-eol` 复核，无额外尾随空格或制表符；未重建软件或正式安装器。
- GitHub 草稿 PR #1 已建立；main 保留旧提交，Gitee 未同步，正式环境未部署。当前总控无法通过 Codex 应用接口自动创建或读取云端对话，需要用户手动启动工作线。

## 3.5.2 导入时的环境与限制

- 上次交付记录为云端业务 3.5.0；本次正常证书校验的公开 HTTPS 健康请求因 IP 证书不受系统信任而终止，未能重新判定服务版本。没有绕过 TLS，也没有登录、改变、重启或部署云端服务器。
- 原私有管理实例须升级网关并配置独立管理域名，部署情况以实际验收为准。
- 原生鸿蒙 / Android / iOS 客户端尚未在 3.5.2 源码中交付，已有发布渠道和移动 HTTP 接口不等于原生应用。
- 桌面程序 3.5.2 安装包有既有发布记录；本次未重做、签名、公证或实机安装。
- Codex 项目列表、对话列表调用失败；不能宣称实际创建或跨对话调度成功。先以 Git 工作区、工单与交接模板推进，恢复连接后再绑定对话。

## 早期工单索引

阅读顺序：[产品定义](PRODUCT.md) → [架构](ARCHITECTURE.md) → [职责](RESPONSIBILITIES.md) → [开发流程](DEV_WORKFLOW.md) → [启动指南](START_HERE.md)。

| 任务 | 状态 | 下一步 |
| --- | --- | --- |
| BIIN-001 开发治理及 3.5.2 源码基线 | Merged | 3.5.2 源码已包含在 3.6.0 主线历史中 |
| BIIN-002 柏应云端管理免黑框连接 | Review | 由 BIIN-018 实现，待目标设备和服务器验收 |
| BIIN-003 云端/本地版跨端回归 | In Progress | 双客户端回归已纳入主线，实机验收另记 |
| BIIN-004 原生移动端 | Review | 移动源码见 mobile，原生构建和实机验收按平台记录 |
| BIIN-005 发布完整性与镜像 | Backlog | 校验 GitHub/Gitee、建立可重复发布流程；不得擅自部署 |
| BIIN-006 浏览器回归 | Merged | [PR #2](https://github.com/baize2755/biin/pull/2) 已包含在 3.6.0 中，6 个流程通过 |

具体进度以仓库分支/PR、工单和实际回执为准。待办不代表尚未有对应旧版业务实现，也不承诺发布日期。
