# BIIN 项目状态｜2026-12-18

本文件用于新对话恢复工作上下文。以实际 Git 提交、版本清单、测试回执和线上健康检查为证据。状态变化由总控更新，不写入真实服务器地址、凭据、成员隐私、生产数据。

## 当前交接与多端协作

- 在 Codex Cloud 中从 [云端交接](CODEX_HANDOFF.md) 开始。交接分支 `chore/biin-cloud-handoff` 从候选提交 `b972736816` 派生。当前 [草稿 PR #1](https://github.com/baize2755/biin/pull/1) 的头分支为 `chore/biin-dev-foundation`，头提交为 `b37fb2e10e870e433b569d7b8c7a6ed69d55b059`。桌面客户端源码 3.5.2，业务服务与 OTA 源码 3.5.0。
- Codex Cloud 已完成接管复验，见 [BIIN-007](../tasks/BIIN-007.md)。以 `471662a2552eb547fa39832a0a4c07c2e866cfd9` 隔离运行，类型检查通过，`npm test` **363 通过、0 失败、0 跳过**。桌面桥接专项 **6 项全部通过**，含 [BIIN-003](../tasks/BIIN-003.md) 新增双客户端用例。下方 362 项是新增用例前的历史基线。
- [BIIN-006](../tasks/BIIN-006.md) 的“合作方”定位修复经 [PR #2](https://github.com/baize2755/biin/pull/2) 合入 PR #1 的头分支。合入提交 `b37fb2e` 复跑浏览器 **6 个流程通过、0 页面错误**，类型检查通过，`npm test` **362 通过、0 失败、0 跳过**。交接基线多 1 项双客户端测试。
- [BIIN-004](../tasks/BIIN-004.md) 的鸿蒙 0.2.0 研发源码完成三方对照、全局云盘与 AI 任务队列复验。本轮回补 DevEco 26 报告的源码修复及手机 HTTPS 登录说明，[草稿 PR #3](https://github.com/baize2755/biin/pull/3) 当前提交 `bb5d3fd`。鸿蒙可移植回归 307 项、连接与契约 13 项、BIIN 全量 364 项和 6 个浏览器流程均通过。待修复版的 API 26 构建和真机验收。
- 鸿蒙 API 26 标准源码 ZIP 支持从厂商或原片场账本 ZIP 校验导入德佟 2.2.0。已另给用户交付预置同一打印库的私有 DevEco 真机封装包。[BIIN-004](../tasks/BIIN-004.md#发布路径) 记录两份包的 SHA-256 及回读结果。
- [BIIN-008](../tasks/BIIN-008.md) 的三款桌面产品首次连接、开通指引和图标改动在 [草稿 PR #4](https://github.com/baize2755/biin/pull/4)，提交 `b2ee6b1`。连接成功后设备保存域名，日常启动自动连接。通过类型检查、363 项全量测试和 6 个浏览器流程。三款产品保留可重新打包的源码及脚本，安装包按需生成。
- [BIIN-009](../tasks/BIIN-009.md) 已按豆包回执验收 GitHub → Gitee 候选源码同步。回执中的提交 `83e99d7ed4f0c50201deabe0eb88c9700126e269` 与 tree 均匹配 GitHub 草稿 PR #4 的交付版本。Codex Cloud 回读了 GitHub，Gitee 独立回读受出网代理限制。[Gitee 候选分支](https://gitee.com/little-black-lt/biin/tree/feat/BIIN-008-desktop-onboarding)
- [BIIN-010](../tasks/BIIN-010.md) 已准备 Android 与 iOS 0.1.0 研发候选，采用鸿蒙 0.2.0 功能基线，使用同一 OPC 工作室。共用流程通过隔离 HTTPS 浏览器验证，Android 调试 APK 已构建、验证签名并安装至 Cloud 模拟器，系统解锁及实际 App 启动验收受 CPU 软件模拟阻塞。iOS 待 Mac/Xcode 运行。源码保留于任务工作树和已核验的源码包，平台运行验收后提交对应候选分支。
- [BIIN-011](../tasks/BIIN-011.md) 东京独立测试工作台由 ChatGPT Work 部署，服务版本 3.5.0，测试入口使用 HTTPS 8443。Cloud 匿名复验通过健康接口、登录页、匿名数据拦截与内部路由隔离。待首位管理员私密开通、多端实际登录及独立证书续期配置。
- [BIIN-012](../tasks/BIIN-012.md) 修复东京测试反馈的首开刷新丢失问题。[草稿 PR #5](https://github.com/baize2755/biin/pull/5) 已提供短时开通会话及无需重启的私密重签。构建、类型检查、372 项全量测试及 7 个浏览器流程通过。待与 PR #4 的桌面入口合并验证及后续发布验收。
- [BIIN-013](../tasks/BIIN-013.md) 鸿蒙 0.3.0 候选已原生接入商务、云盘、日历、协作、AI 任务与升级，重新组织总览和我的。[候选草稿 PR](https://github.com/baize2755/biin/pull/6) 待 DevEco API 26 编译、真机安装升级和集成验收。
- [BIIN-014](../tasks/BIIN-014.md) 已交付鸿蒙 0.3.0 含打印 HAR 的 DevEco 源码包与东京测试站更新说明。独立服务整合分支 `ops/BIIN-014-harmony-test` 已通过隔离回归及旧版账套切换，待测试站执行与手机验收。
- [BIIN-015](../tasks/BIIN-015.md) 的独立候选 `ops/BIIN-015-gitee-sync` 整合新版首任管理员开通、鸿蒙对接和此前已镜像的桌面改动。已准备豆包 Work 可直接执行的固定提交同步说明及逐步伙伴安装指引。待 Gitee 回读回执。
- [BIIN-016](../tasks/BIIN-016.md) 根据真机截图优化鸿蒙 0.3.1 的线索、工作云盘、日历、「我的」和返回导航。经营加载状态与协作入网状态各自处理。源码与打印 HAR 已打包，待 API 26 构建和真机复验。[GitHub 候选](https://github.com/baize2755/biin/tree/feat/BIIN-016-harmony-ui-review)
- [BIIN-017](../tasks/BIIN-017.md) 根据 0.3.1 的 DevEco ArkTS 报告修复两项编译阻断及伴随警告，更新编码规范和回归检查。鸿蒙 0.3.2 源码包含打印 HAR，已逐文件与固定提交核对，待 DevEco API 26 原生构建。[GitHub 候选](https://github.com/baize2755/biin/tree/fix/BIIN-017-harmony-arkts-build)
- [BIIN-018](../tasks/BIIN-018.md) 在 [独立分支](https://github.com/baize2755/biin/tree/feat/BIIN-018-hub-onboarding) 交付中台 HTTPS 独立管理域名、私密首开、自选账号、桌面地址记忆和升级回退方案。候选提交 `8c3c7f2`，全量 382 项通过，[Windows 与 macOS 原生构建](https://github.com/baize2755/biin/actions/runs/50297593104) 通过。3.5.3 管理端为未签名测试包，服务端需配套启用。
- Linear 对应工单为 `BII-2`。旧版 Linear 自动派发入口已停用，当前可由总控在同一 Codex 会话并行调度子任务，并以独立 Git 工作树隔离写入。云端任务按编号从核准的提交开始，保留测试证据、未覆盖范围和下一步。真实安装与签名由平台环境单独验证。

| 需求举例 | 先核对的部分 | 通过条件 |
| --- | --- | --- |
| 同一工作室在电脑和手机改排期 | 02 工作台统一规则，03 桌面、04 移动、06 验证 | 双端重新读取一致，旧版本冲突有提示，不丢改动 |
| 一家工作室委托另一家 | 01 网络、02 工作台、06 验证 | 订单状态同步，预算只算一次，未授权资料不可见，撤权生效 |
| 柏应中台无黑框登录 | 01 管理后台、03 客户端、05 部署、06 验证 | 专用 HTTPS 入口仅授权设备可用，普通业务地址拒绝后台访问，有回退方案 |
| 客户端升级 | 05 发布、涉及的平台、06 验证 | 旧版可升级，工作室品牌与账套保留，失败可回退。正式上线单独授权 |

## 已核实的基线

| 组件 | 核实结果 |
| --- | --- |
| 原 GitHub main | `a47d64ba7f4262a3b492a9756975bda0d37683d3`，与 3.5.1 源码包 403 个文件的 Git blob 哈希逐一完全一致 |
| 3.5.2 源码包 | 409 个文件；相对原 main 新增 6、修改 24、删除 0；SHA-256 `a652a364c1fc612974c4e2ae354155dd14f79c888c72cca75d5edaa37268829c` |
| 3.5.2 客户端源代码树 | Git tree `2752f7ad62c71d8467a6d220c7bc5ad8ebcfee40`，源码提交 `7ad56c4e6cddfa83319e2c9a274e747ad3bad7c5`，管理文档为其后的独立提交 |
| GitHub 候选基线 | `chore/biin-dev-foundation` 当前为 `b37fb2e10e870e433b569d7b8c7a6ed69d55b059`。历史导入提交 `cf1fa6a4fb43a8165d1724c8cae4e3ea1b85329c` 的树为 `de0a888cd48197139fce150f4f16977e43d5202a`，有 427 个跟踪文件。[PR #1](https://github.com/baize2755/biin/pull/1) 仍为草稿 |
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
- GitHub 草稿 PR #1 已建立；main 保留旧提交，Gitee 未同步，正式环境未部署。该次云端导入时 Codex 应用接口未能自动创建或读取云端对话，接管后的能力以 [BIIN-007](../tasks/BIIN-007.md) 为准。

## 正式环境 / 已知限制

- 上次交付记录为云端业务 3.5.0；本次正常证书校验的公开 HTTPS 健康请求因 IP 证书不受系统信任而终止，未能重新判定服务版本。没有绕过 TLS，也没有登录、改变、重启或部署云端服务器。
- BIIN-018 已完成中台 HTTPS 管理候选与隔离验收。已部署实例的访问方式取决于实际版本和管理域名配置。本轮未变更线上入口。
- 鸿蒙工程已进入研发评审，签名安装包和真机结果待验证。Android 与 iOS 已有 OPC 候选工程。德佟打印 SDK 下载来源已存档，两平台的厂商原 ZIP 与标签实机打印待核验。[BIIN-004](../tasks/BIIN-004.md#ios-和-android-打印-sdk-来源) · [BIIN-010](../tasks/BIIN-010.md)
- 原版六个 3.5.2 桌面附件超过 Cloud 32 MiB 单文件传输上限，GitHub 未发现旧版发行件，Gitee 的下载路径受 Cloud 出网限制。旧包哈希、候选 Windows 和 macOS 安装及签名待目标平台验收。[BIIN-008](../tasks/BIIN-008.md)
- 当前可用路径为总控会话内并行子任务、任务级 Git 工作树和仓库工单。独立云端任务的启动、读取及向 Linear 自动回写仍待验证。

## 总控工作台

阅读顺序：[产品定义](PRODUCT.md) → [架构](ARCHITECTURE.md) → [职责](RESPONSIBILITIES.md) → [开发流程](DEV_WORKFLOW.md) → [启动指南](START_HERE.md)。

| 任务 | 状态 | 下一步 |
| --- | --- | --- |
| BIIN-001 开发治理及 3.5.2 源码基线 | Review | GitHub 候选分支、云端导入及 BIIN-006 浏览器回归已核对。工作线接入及总控验收见 [任务](../tasks/BIIN-001.md) |
| BIIN-002 柏应云端管理免黑框连接 | Review | [BIIN-018](../tasks/BIIN-018.md) 已实现，待指定中台部署验收 |
| BIIN-003 云端/本地版跨端回归 | In Progress | [双客户端与跨工作室验证](../tasks/BIIN-003.md)通过，云端复验纳入 363 项基线。待本地断网重启、品牌及会话隔离、真实界面与真机验收 |
| BIIN-004 鸿蒙工作台与 OPC 对齐 | Review | [草稿 PR #3](https://github.com/baize2755/biin/pull/3) 交付 0.2.0 研发源码。见 [三方对照与验收回执](../tasks/BIIN-004.md)，待 DevEco API 26 构建和真机验收 |
| BIIN-005 发布完整性与镜像 | Backlog | 校验 GitHub/Gitee、建立可重复发布流程；不得擅自部署 |
| BIIN-006 浏览器回归定位器及完整复验 | Merged | 06｜质量与安全。Linear `BII-2`。[PR #2](https://github.com/baize2755/biin/pull/2) 已纳入 PR #1 的头分支，见 [合入后验收回执](../tasks/BIIN-006.md) |
| BIIN-007 Codex Cloud 接管与基线复验 | Accepted | [接管记录](../tasks/BIIN-007.md)记录环境、分支、测试、调度和 Linear 核验 |
| BIIN-008 桌面安装包验收与首次连接 | Review | [草稿 PR #4](https://github.com/baize2755/biin/pull/4) 保存三款桌面产品的改动及构建入口。按需打包并做目标系统验收。 |
| BIIN-009 豆包伙伴安装与 Gitee 源码同步 | Accepted | [交接记录](../tasks/BIIN-009.md) 保存豆包回执摘要、固定提交及核对范围。 |
| BIIN-010 OPC Android 与 iOS 客户端 | Blocked | [移动交接](../tasks/BIIN-010.md) 保存源码快照、测试与签名状态。待 Android 可用设备和 Mac/Xcode 运行验收。 |
| BIIN-011 东京独立测试工作台 | In Progress | [测试环境交接](../tasks/BIIN-011.md) 记录首装与公网复验。待首位管理员、多端联调及证书续期。 |
| BIIN-012 首位管理员开通与重签 | Review | [候选验收](../tasks/BIIN-012.md) 保存测试证据、旧版兼容及集成冲突。未部署。 |
| BIIN-013 鸿蒙原生工作台 0.3.0 | Review | [开发与验收](../tasks/BIIN-013.md) 记录原生路径、隔离测试及原生构建和发行验收缺项。 |
| BIIN-014 鸿蒙真机试装与东京测试站交接 | Review | [打包与更新回执](../tasks/BIIN-014.md) 记录 ZIP、测试站更新说明、固定整合提交与验证结果。 |
| BIIN-015 GitHub 至 Gitee 源码同步与伙伴安装说明 | Review | [同步交接](../tasks/BIIN-015.md) 记录固定 Git 提交和校验值，待接收豆包 Work 的 Gitee 回执。 |
| BIIN-016 鸿蒙真机 UI 反馈与经营数据状态 | Review | [体验与回归记录](../tasks/BIIN-016.md) 保存改动、旧版接口复现、下载包校验值和真机验收项。 |
| BIIN-017 鸿蒙 API 26 ArkTS 编译修复 | Review | [编译反馈与回归](../tasks/BIIN-017.md) 保存规则、修复提交、修正版源码包和核验。待官方工具链及真机复验。 |
| BIIN-018 柏应中台直连与首次开通 | Review | [实现、打包与验证](../tasks/BIIN-018.md) 记录开通方式、隔离边界、升级前提和安装包摘要。待签名、设备与服务器验收 |

具体进度以仓库分支/PR、工单和实际回执为准。待办不代表尚未有对应旧版业务实现，也不承诺发布日期。
