# BIIN 项目状态｜2026-12-23

本文件用于新对话恢复工作上下文。以实际 Git 提交、版本清单、测试回执和线上健康检查为证据。状态变化由总控更新，不写入真实服务器地址、凭据、成员隐私、生产数据。

## 当前交接与多端协作

- [BIIN-036](../tasks/BIIN-036.md) · [BII-9](https://linear.app/biin/issue/BII-9) · [PR #20](https://github.com/baize2755/biin/pull/20) 进入 develop，[PR #21](https://github.com/baize2755/biin/pull/21) 合入 [main 70f6dfb](https://github.com/baize2755/biin/commit/70f6dfb147009af63766ce22f71aec5b773c8e2b)。develop 已快进到相同提交。
- 以 [柏应多端设计 Skill](https://github.com/baize2755/biin/blob/70f6dfb147009af63766ce22f71aec5b773c8e2b/.agents/skills/biin-design/SKILL.md) 开始新界面任务。已完成小星星指引、项目入口及安卓金额排版。工作台版本字段 3.6.0。主线 558 项通过。[指南 PDF](https://github.com/baize2755/biin/blob/70f6dfb147009af63766ce22f71aec5b773c8e2b/cloud/public/guide/manual.pdf) 共 63 页。
- 鸿蒙 0.4.4（404）逻辑与接口通过，待 DevEco 和真机。安卓 0.3.2（302）已有调试 APK，iOS 0.3.2（5）通过 Xcode 模拟器。无正式签名、真机或服务器部署回执。

### 历史交接

- [BIIN-035](../tasks/BIIN-035.md) · Merged · [PR #17](https://github.com/baize2755/biin/pull/17) 引入总览与原生候选，[PR #18](https://github.com/baize2755/biin/pull/18) 校正天气目录，[PR #19](https://github.com/baize2755/biin/pull/19) 合入 [main b8af8e3](https://github.com/baize2755/biin/commit/b8af8e3378c5d95a8eacbd79c53c6fadfc7a9936)。develop 已快进到相同提交。
- 鸿蒙 0.4.3、iOS 与 Android 0.3.1、网页总览新增收付重点、隐藏金额、今日简报和前台定位天气。主线 548 项通过。尚未部署或正式发布。历史东京升级单仅匹配当时的提交。

- [BIIN-034](../tasks/BIIN-034.md) 已经 [PR #15](https://github.com/baize2755/biin/pull/15) 和 [PR #16](https://github.com/baize2755/biin/pull/16) 合并，main 与 develop 均为 [4f43f6f](https://github.com/baize2755/biin/commit/4f43f6fb7be67af2837dc77980505a3039cdda64)。修复委托同步导致的重置误报。真实变更仍阻止清空。主线 538 项通过。
- [东京工作台 ChatGPT Work 升级单](../deploy/cloud/ChatGPT-Work-Tokyo-BIIN-034-OPC-Main.md) 适用于已核实的 BIIN-033 实例。仅更新一个工作台模块。尚未部署，禁止用真实重置验收。

- [BIIN-032](../tasks/BIIN-032.md) 与 [BIIN-033](../tasks/BIIN-033.md) · Merged · [PR #13](https://github.com/baize2755/biin/pull/13) 合入 develop，[PR #14](https://github.com/baize2755/biin/pull/14) 合入 [main 8fdf0d8](https://github.com/baize2755/biin/commit/8fdf0d87c3fc9d0b807c8c9e203931eac5578cf4)，develop 已同步。高级维护增加从旧站安装空白服务器、整站文件搬迁与重置，保留两类备份导入。主线 535 项通过，同树浏览器 13 个流程通过。实际部署待回执。
- **BIIN-033 历史 [ChatGPT Work 执行单](../deploy/cloud/ChatGPT-Work-Tokyo-BIIN-033-OPC-Main.md)**。只更新现有 OPC 程序和启动组件，保留数据及其他服务。未执行服务器部署、导入、重置、配对、迁移或客户端发布。

- [BIIN-031](../tasks/BIIN-031.md) · Merged · [PR #11](https://github.com/baize2755/biin/pull/11) 合入 develop，[PR #12](https://github.com/baize2755/biin/pull/12) 合入 [main 041dead](https://github.com/baize2755/biin/commit/041deadf9d0a2a98a32c8a42b5974e94431963cf)，develop 已同步。高级维护新增旧账套导入和换机向导，主线复验 487 项、6 个主浏览器流程、2 项指南和 5 项专项通过。3.6.0 字段与历史标签保持不变。
- **上一版东京工作台[ChatGPT Work 执行单](../deploy/cloud/ChatGPT-Work-Tokyo-BIIN-031-OPC-Main.md)**。已核验程序清单和离线包及校验命令。待实机部署回执。只更新工作台程序，保留原账号、数据、证书和 Xray，中台只读核对。未迁移账套。移动端候选独立跟进。

- [BIIN-029](../tasks/BIIN-029.md) · Merged · [PR #9](https://github.com/baize2755/biin/pull/9) 已通过 develop 合入 [48c046b](https://github.com/baize2755/biin/commit/48c046b1d122eb1633191bcd7606b40724c5dcd4)，并核对远端 main 和 develop 同步。全量 470 项、原 6 个浏览器流程及类型检查通过。保留 3.6.0 版本字段及历史标签。
- [三端对照](https://github.com/baize2755/biin/blob/48c046b1d122eb1633191bcd7606b40724c5dcd4/docs/BIIN-029-移动端对齐.md) · 鸿蒙原生候选 0.4.2，Android 和 iOS 0.2.0 共用升级后的工作台。全局税务提醒、真实成本凭据、进项税差与按需 AI 分析已纳入 58 页指南。待真机、正式签名与真实模型验证。
- **历史交接 [BIIN-029 ChatGPT Work 执行稿](../deploy/cloud/ChatGPT-Work-Tokyo-BIIN-029-Tax-Main.md)**。程序和清单已核验，未操作服务器，待实机回执。中台运行依赖一致时保持运行，保护原账号、数据、证书与 Xray。

- [BIIN-027](../tasks/BIIN-027.md) 与 [BIIN-028](../tasks/BIIN-028.md) · Merged · 由同一分支 `feat/BIIN-027-backup-migration` 经 [PR #8](https://github.com/baize2755/biin/pull/8) 合并到 [`9910d15`](https://github.com/baize2755/biin/commit/9910d1598a6abfe6c86e0f149612bf8182031a3f)，`main` 与 `develop` 均已核对。 版本字段沿用 3.6.0，旧标签无这两项功能。后续研发从最新核实的 develop 创建独立分支。
- [图解手册 PDF](https://github.com/baize2755/biin/blob/9910d1598a6abfe6c86e0f149612bf8182031a3f/cloud/public/guide/manual.pdf) 8 章 54 篇，含 AI 应用实例、预算、委托合伙、资金报销、云盘、备份及换机。每次迭代需执行[指南同步规范](https://github.com/baize2755/biin/blob/9910d1598a6abfe6c86e0f149612bf8182031a3f/docs/使用指南维护.md)。合并前 451 项全量、6 个原浏览器流程和 10 个专项通过，合并后从主线归档复验全量、原流程和指南。
- **[历史 ChatGPT Work 执行稿](../deploy/cloud/ChatGPT-Work-Tokyo-BIIN-027-Guide-Main.md)**。仅升级确有差异的程序，保护原账号、数据和 Xray。执行稿已交付，本稿已由 BIIN-029 取代。双机接管、桌面和移动设备仍待实机验收。

- [BIIN-025](../tasks/BIIN-025.md) 已通过 [PR #7](https://github.com/baize2755/biin/pull/7) 将 3.6.0 合入 [main](https://github.com/baize2755/biin/tree/main)。[v3.6.0](https://github.com/baize2755/biin/tree/v3.6.0) 固定合并点 `983651e`。[develop](https://github.com/baize2755/biin/tree/develop) 从同一提交建立。新任务从最新的 develop 创建独立分支，经回归与验收、获准后合入 main。交接分支保留工单与部署回执。
- 合入后复跑 434 项全量和原 6 个浏览器流程均通过。恢复双客户端测试，业务程序与 BIIN-024 一致。已通过隔离 Git 索引核对源码可恢复至原 main 的 `v3.5.1`。本轮仅合并源码，客户端安装和服务器部署按各自回执跟踪。

- [BIIN-024](../tasks/BIIN-024.md) 3.6.0 业务基线 [`905e305`](https://github.com/baize2755/biin/tree/905e3050bb56fabe5cc0d9921775b43ecb9f973d)，分支 `feat/BIIN-024-joint-finance`。[资金与收益](https://github.com/baize2755/biin/blob/905e3050bb56fabe5cc0d9921775b43ecb9f973d/docs/BIIN-024-资金与收益.md) 前置到项目详情。共同付款按份额筹集，发起方审批伙伴报销，垫付差额抵扣，委托包干与另约实报分开，各方确认本地凭证。全量 433 项、原浏览器 6 流程、专项、移动浏览器 13 项、鸿蒙 359 + 24 项通过。Android 调试构建通过，待鸿蒙和 iOS 原生构建、各平台真机与真实供应商验收。
- [历史东京测试站主线 v3.6.0 升级稿](../deploy/cloud/ChatGPT-Work-Tokyo-v3.6.0-Main-Upgrade.md) 固定合并提交 `983651e`。与旧 BIIN-024 程序逐字节一致，已装同一程序只验收。隔离环境核对 167 个程序文件、两套 HTTPS 网关 33 项及合成备份恢复。见 [BIIN-026](../tasks/BIIN-026.md)，已由 BIIN-028 取代。

- [BIIN-023](../tasks/BIIN-023.md) 上一轮研发候选 [`e8ed362`](https://github.com/baize2755/biin/tree/e8ed362ff6619856df2dfd3d63775656d9a7d116)，分支 `feat/BIIN-023-project-autoplan`。独立主账号连接豆包后立项自动入队，卡片重评更新总览、预算及组队建议，保留人工修改。企业名右侧按用途核查，展示可配置的参考单价。工作台仍为 3.6.0 研发候选。422 项全量、6 个原浏览器流程、13 项移动浏览器回归及专项通过。真实供应商计费、鸿蒙原生构建与真机待验。
- [BIIN-023 历史升级稿](../deploy/cloud/ChatGPT-Work-BIIN-023-Tokyo-Upgrade.md) 仅保留供追溯。本次重置修复见 BIIN-034 升级单。

- 在 Codex Cloud 中从 [云端交接](CODEX_HANDOFF.md) 开始。交接分支从 `b972736` 派生，其早期 3.5.2 工作区供历史复验。新开发请核对 [主线交接](https://github.com/baize2755/biin/blob/main/docs/CODEX_HANDOFF.md)。
- Codex Cloud 已完成接管复验，见 [BIIN-007](../tasks/BIIN-007.md)。以 `471662a2552eb547fa39832a0a4c07c2e866cfd9` 隔离运行，类型检查通过，`npm test` **363 通过、0 失败、0 跳过**。桌面桥接专项 **6 项全部通过**，含 [BIIN-003](../tasks/BIIN-003.md) 新增双客户端用例。下方 362 项是新增用例前的历史基线。
- [BIIN-006](../tasks/BIIN-006.md) 的“合作方”定位修复经 [PR #2](https://github.com/baize2755/biin/pull/2) 合入 PR #1 的头分支。合入提交 `b37fb2e` 复跑浏览器 **6 个流程通过、0 页面错误**，类型检查通过，`npm test` **362 通过、0 失败、0 跳过**。交接基线多 1 项双客户端测试。
- [BIIN-004](../tasks/BIIN-004.md) 的鸿蒙 0.2.0 研发源码完成三方对照、全局云盘与 AI 任务队列复验。本轮回补 DevEco 26 报告的源码修复及手机 HTTPS 登录说明，[草稿 PR #3](https://github.com/baize2755/biin/pull/3) 当前提交 `bb5d3fd`。鸿蒙可移植回归 307 项、连接与契约 13 项、BIIN 全量 364 项和 6 个浏览器流程均通过。待修复版的 API 26 构建和真机验收。
- 鸿蒙 API 26 标准源码 ZIP 支持从厂商或原片场账本 ZIP 校验导入德佟 2.2.0。已另给用户交付预置同一打印库的私有 DevEco 真机封装包。[BIIN-004](../tasks/BIIN-004.md#发布路径) 记录两份包的 SHA-256 及回读结果。
- [BIIN-008](../tasks/BIIN-008.md) 的三款桌面产品首次连接、开通指引和图标改动在 [草稿 PR #4](https://github.com/baize2755/biin/pull/4)，提交 `b2ee6b1`。连接成功后设备保存域名，日常启动自动连接。通过类型检查、363 项全量测试和 6 个浏览器流程。三款产品保留可重新打包的源码及脚本，安装包按需生成。
- [BIIN-009](../tasks/BIIN-009.md) 已按豆包回执验收 GitHub → Gitee 候选源码同步。回执中的提交 `83e99d7ed4f0c50201deabe0eb88c9700126e269` 与 tree 均匹配 GitHub 草稿 PR #4 的交付版本。Codex Cloud 回读了 GitHub，Gitee 独立回读受出网代理限制。[Gitee 候选分支](https://gitee.com/little-black-lt/biin/tree/feat/BIIN-008-desktop-onboarding)
- [BIIN-010](../tasks/BIIN-010.md) 已准备 Android 与 iOS 0.1.0 研发候选，采用鸿蒙 0.2.0 功能基线，使用同一 OPC 工作室。共用流程通过隔离 HTTPS 浏览器验证，Android 调试 APK 已构建、验证签名并安装至 Cloud 模拟器，系统解锁及实际 App 启动验收受 CPU 软件模拟阻塞。iOS 待 Mac/Xcode 运行。源码保留于任务工作树和已核验的源码包，平台运行验收后提交对应候选分支。
- [BIIN-011](../tasks/BIIN-011.md) 东京独立测试工作台由 ChatGPT Work 完成首装，后经 BIIN-014 升级。测试环境公网匿名验收通过，管理员已配置。待多端实机与证书自动续期。
- [BIIN-012](../tasks/BIIN-012.md) 的首位管理员短时开通与私密重签已随 BIIN-014 整合提交部署到东京测试站。原账号保留，[草稿 PR #5](https://github.com/baize2755/biin/pull/5) 继续用于审查。
- [BIIN-013](../tasks/BIIN-013.md) 鸿蒙 0.3.0 候选已原生接入商务、云盘、日历、协作、AI 任务与升级，重新组织总览和我的。[候选草稿 PR](https://github.com/baize2755/biin/pull/6) 待 DevEco API 26 编译、真机安装升级和集成验收。
- [BIIN-014](../tasks/BIIN-014.md) 已在东京测试站升级至 `1a4f2fb`。回执核对完整备份、SQLite 与原管理员、HTTPS 8443 公网验收。手机签名包和多端业务验收单列。
- [BIIN-015](../tasks/BIIN-015.md) 的独立候选 `ops/BIIN-015-gitee-sync` 整合新版首任管理员开通、鸿蒙对接和此前已镜像的桌面改动。已准备豆包 Work 可直接执行的固定提交同步说明及逐步伙伴安装指引。待 Gitee 回读回执。
- [BIIN-016](../tasks/BIIN-016.md) 根据真机截图优化鸿蒙 0.3.1 的线索、工作云盘、日历、「我的」和返回导航。经营加载状态与协作入网状态各自处理。源码与打印 HAR 已打包，待 API 26 构建和真机复验。[GitHub 候选](https://github.com/baize2755/biin/tree/feat/BIIN-016-harmony-ui-review)
- [BIIN-017](../tasks/BIIN-017.md) 根据 0.3.1 的 DevEco ArkTS 报告修复两项编译阻断及伴随警告，更新编码规范和回归检查。鸿蒙 0.3.2 源码包含打印 HAR，已逐文件与固定提交核对，待 DevEco API 26 原生构建。[GitHub 候选](https://github.com/baize2755/biin/tree/fix/BIIN-017-harmony-arkts-build)
- [BIIN-018](../tasks/BIIN-018.md) 以 `8c3c7f2` 完成中台实际升级，管理域和签名域的 8 项公网隔离检查通过，管理员已配置。3.5.3 候选安装包已完成原生 CI 构建与包内程序启动，实体客户端和真实伙伴仍待验收。
- [BIIN-019](../tasks/BIIN-019.md) 汇总回执、合并顺序、Windows/macOS 验收和续期。新服务器采用 [标准部署流程](https://github.com/baize2755/biin/blob/3ef7e83b25cf4740be838f7b196699bca444331e/deploy/cloud/STANDARD.md)。
- [BIIN-020](../tasks/BIIN-020.md) 已交付东京两套证书的 [ChatGPT Work 执行稿](https://github.com/baize2755/biin/blob/fc66d57bbc2ea71734f1dac0d47ad3e7a41342f1/deploy/cloud/ChatGPT-Work-Tokyo-TLS.md)。续期、网关与回退回归 10 项通过，源站证书当前到期日、两套 staging 及定时器启用状态待运维回执。
- [BIIN-021](../tasks/BIIN-021.md) 已交付普通 OPC 伙伴的 [ChatGPT Work 部署稿](https://github.com/baize2755/biin/blob/b8767dbfba9c855477a6f1dc7112397974e29767/deploy/cloud/ChatGPT-Work-OPC-Partner.md) 和可选固定源码 ZIP，涵盖云端首装及私密开通。待各伙伴实际部署回执。
- [BIIN-022](../tasks/BIIN-022.md) [上一轮多端候选 2213e3e](https://github.com/baize2755/biin/tree/2213e3e4301f74afe96c7054bdaa05c15058c096) 包含项目合伙、豆包预算、共同支出与票税清分、中台授权和企查查 410、886、2001、2003、2006。新增 886 模糊搜索独立授权与逐页确认。服务与桌面 3.6.0（886 修订），鸿蒙 0.4.1（401），Android 和 iOS 0.2.0。413 项全量、6 个原浏览器流程、企业专项和 13 项移动浏览器回归通过。待真实授权与计费、DevEco 及真机。未合并或部署。
- 886 修订的东京测试站原地升级执行稿已由 BIIN-023 取代。目标提交 `2213e3e`，两套 BIIN 服务停写备份、逐套切换与程序回退，复核原账号、数据及 443 Xray。[执行稿](../deploy/cloud/ChatGPT-Work-BIIN-022-Tokyo-Upgrade.md)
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
| GitHub 候选基线 | `chore/biin-dev-foundation` 当前为 `b37fb2e10e870e433b569d7b8c7a6ed69d55b059`。历史导入提交 `cf1fa6a4fb43a8165d1724c8cae4e3ea1b85329c` 的树为 `de0a888cd48197139fce150f4f16977e43d5202a`，有 427 个跟踪文件。[PR #1](https://github.com/baize2755/biin/pull/1) 已随 3.6.0 合入主线 |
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

- 旧版受控自签 IP 的历史访问受 Cloud 对证书的标准校验限制。当前东京测试工作台公信 HTTPS 验收以 BIIN-018 回执及 BIIN-019 匿名复验为准。
- 当前独立测试部署、运行提交和验证边界见 [实际回执](../tasks/BIIN-018-deployment-receipt.md)。线上证书自动续期尚未启用。
- 鸿蒙工程已进入研发评审，签名安装包和真机结果待验证。Android 与 iOS 已有 OPC 候选工程。德佟打印 SDK 下载来源已存档，两平台的厂商原 ZIP 与标签实机打印待核验。[BIIN-004](../tasks/BIIN-004.md#ios-和-android-打印-sdk-来源) · [BIIN-010](../tasks/BIIN-010.md)
- 原版六个 3.5.2 桌面附件超过 Cloud 32 MiB 单文件传输上限，GitHub 未发现旧版发行件，Gitee 的下载路径受 Cloud 出网限制。旧包哈希、候选 Windows 和 macOS 安装及签名待目标平台验收。[BIIN-008](../tasks/BIIN-008.md)
- 当前可用路径为总控会话内并行子任务、任务级 Git 工作树和仓库工单。独立云端任务的启动、读取及向 Linear 自动回写仍待验证。

## 总控工作台

阅读顺序：[产品定义](PRODUCT.md) → [架构](ARCHITECTURE.md) → [职责](RESPONSIBILITIES.md) → [开发流程](DEV_WORKFLOW.md) → [启动指南](START_HERE.md)。

| 任务 | 状态 | 下一步 |
| --- | --- | --- |
| BIIN-001 开发治理及 3.5.2 源码基线 | Merged | [PR #1](https://github.com/baize2755/biin/pull/1) 已被 3.6.0 主线包含 |
| BIIN-002 柏应云端管理免黑框连接 | Review | [BIIN-018](../tasks/BIIN-018.md) 公网管理入口已部署验收，待 3.5.3 实机登录 |
| BIIN-003 云端/本地版跨端回归 | In Progress | [双客户端用例](../tasks/BIIN-003.md) 已适配 3.6.0 并纳入主线。待离线、品牌和多平台真机验收 |
| BIIN-004 鸿蒙工作台与 OPC 对齐 | Review | [草稿 PR #3](https://github.com/baize2755/biin/pull/3) 交付 0.2.0 研发源码。见 [三方对照与验收回执](../tasks/BIIN-004.md)，待 DevEco API 26 构建和真机验收 |
| BIIN-005 发布完整性与镜像 | Backlog | 校验 GitHub/Gitee、建立可重复发布流程；不得擅自部署 |
| BIIN-006 浏览器回归定位器及完整复验 | Merged | 06｜质量与安全。Linear `BII-2`。[PR #2](https://github.com/baize2755/biin/pull/2) 已纳入 PR #1 的头分支，见 [合入后验收回执](../tasks/BIIN-006.md) |
| BIIN-007 Codex Cloud 接管与基线复验 | Accepted | [接管记录](../tasks/BIIN-007.md)记录环境、分支、测试、调度和 Linear 核验 |
| BIIN-008 桌面安装包验收与首次连接 | Review | [草稿 PR #4](https://github.com/baize2755/biin/pull/4) 保存三款桌面产品的改动及构建入口。按需打包并做目标系统验收。 |
| BIIN-009 豆包伙伴安装与 Gitee 源码同步 | Accepted | [交接记录](../tasks/BIIN-009.md) 保存豆包回执摘要、固定提交及核对范围。 |
| BIIN-010 OPC Android 与 iOS 客户端 | Blocked | [移动交接](../tasks/BIIN-010.md) 保存源码快照、测试与签名状态。待 Android 可用设备和 Mac/Xcode 运行验收。 |
| BIIN-011 东京独立测试工作台 | In Progress | [测试环境交接](../tasks/BIIN-011.md) 公网验收及管理员配置完成。待多端实机、续期 |
| BIIN-012 首位管理员开通与重签 | Review | [候选验收](../tasks/BIIN-012.md) 已随 BIIN-014 在测试站部署，进入整合审查 |
| BIIN-013 鸿蒙原生工作台 0.3.0 | Review | [开发与验收](../tasks/BIIN-013.md) 记录原生路径、隔离测试及原生构建和发行验收缺项。 |
| BIIN-014 鸿蒙真机试装与东京测试站交接 | Review | [打包与升级回执](../tasks/BIIN-014.md) 服务端已升级验收，手机实测单列 |
| BIIN-015 GitHub 至 Gitee 源码同步与伙伴安装说明 | Review | [同步交接](../tasks/BIIN-015.md) 记录固定 Git 提交和校验值，待接收豆包 Work 的 Gitee 回执。 |
| BIIN-016 鸿蒙真机 UI 反馈与经营数据状态 | Review | [体验与回归记录](../tasks/BIIN-016.md) 保存改动、旧版接口复现、下载包校验值和真机验收项。 |
| BIIN-017 鸿蒙 API 26 ArkTS 编译修复 | Review | [编译反馈与回归](../tasks/BIIN-017.md) 保存规则、修复提交、修正版源码包和核验。待官方工具链及真机复验。 |
| BIIN-018 柏应中台直连与首次开通 | Review | [实现、打包与实际部署](../tasks/BIIN-018.md) 中台与公网隔离验收通过，待实机签名和伙伴联调 |
| BIIN-019 部署规范、签名接口与证书续期 | Review | [整合审查及运维计划](../tasks/BIIN-019.md) 已验证隔离回归，待真机、授权伙伴与线上续期 |
| BIIN-020 东京双实例证书续期 | In Progress | [运维执行稿及证据](../tasks/BIIN-020.md) 已完成，待授权环境核对在用证书、跑 staging 并启用定时器 |
| BIIN-021 普通 OPC 伙伴云端部署交接 | Accepted | [执行稿、源码与核验](../tasks/BIIN-021.md) 已交付，伙伴服务器待其授权环境部署 |
| BIIN-022 项目合伙与企业服务 | Merged | [源码及核验](../tasks/BIIN-022.md) 随 3.6.0 合入 |
| BIIN-023 立项自动评估 | Merged | [源码及验收](../tasks/BIIN-023.md) 随 3.6.0 合入 |
| BIIN-024 资金与收益 | Merged | [多端实现和升级稿](../tasks/BIIN-024.md)，现网验收另记 |
| BIIN-025 稳定主线与研发流程 | Merged | [3.6.0 合并及恢复点](../tasks/BIIN-025.md) |
| BIIN-026 东京测试站原主线升级交接 | 已归档 | [旧版执行稿](../tasks/BIIN-026.md)，已由 BIIN-028 取代 |
| BIIN-027 工作台备份与换机 | Merged | [源码验收](../tasks/BIIN-027.md) |
| BIIN-028 图解指南和 AI 示例 | Merged | [合并记录及东京交付](../tasks/BIIN-028.md)，已由 BIIN-029 取代 |
| BIIN-029 智能税务提醒及移动端对照 | Merged | [合并记录与东京升级说明](../tasks/BIIN-029.md)，待实机回执 |

具体进度以仓库分支/PR、工单和实际回执为准。待办不代表尚未有对应旧版业务实现，也不承诺发布日期。
