# 工作线职责与交叉审查

依据 3.5.2 发行源码实际目录分工，不执行仓库拆分或重构。责任线不是运行时物理边界。3.5.2 是客户端发行标签；工作台服务及 OTA 沿用 3.5.0，具体以实际 README、发布清单、部署回执、commit 为准。移动端目标与旧片场账本已有移动应用不能混淆。

| 工作线 | 主要负责目录/文件 | 交付内容 |
|---|---|---|
| 00 产品总控 | 任务、产品说明、状态、验收与共同变更；不默认改业务代码 | 需求拆分、基线、路线图、验收与发布决策 |
| 01 柏应 Network | `network/hub.mjs`、`network/protocol.mjs`、`network/control*.mjs/html/css`、`network/releases.mjs`、`network/release-panel.*`；协同 02 的 `cloud/opc-network.mjs`、`cloud/partner-projects.mjs` | 成员、能力报价、柏应号、协作协议、委托、中台、发布目录 |
| 02 OPC 工作台 | `src/`、`cloud/`、`lib/`、`desktop/schema.sql`、`desktop/store.mjs`及数据/文件路由、合同、AI；共享构建文件同 03/05 联审 | CRM、项目、合同、财税、报销、云盘、门户、日历、AI、协作经营联动、私有数据 |
| 03 桌面客户端 | `install/`（`pack-win/`、`pack-mac/`、`launch.cjs`、`connection.cjs`、`branding.cjs` 等），`desktop/main.mjs`、`desktop/preload.cjs` | Windows/Mac 云端连接版、纯本地版、柏应管理端的启动、安装、连接、品牌个性化 |
| 04 移动客户端 | 此源码包尚无独立原生客户端目录；协同 02 审查移动 Web/PWA、`cloud/public/`、`tests/mobile-130.test.mjs`、`tests/mobile-contract-http.test.mjs`；未来源码路径由总控批准 | 未来鸿蒙/Android/iOS 原生应用、拍照上传、通知；先确认技术栈、签名与发布资格 |
| 05 部署 / OTA / 发布 | `deploy/`、`tools/build-update.mjs`、`build/`、`cloud/updates.mjs`（与 02 联审）、`lib/update-format.mjs`、`docs/Doubao-*.md`、`docs/doubao-release*.mjs`；版本记录与 01 联审 | 部署、TLS、备份、迁移、发行、OTA、Gitee 镜像、豆包安装 |
| 06 QA 与安全 | `tests/`、回归计划、发布验证记录；发现缺陷开工单交责任线，不私改生产业务代码 | 单元、集成、浏览器、跨工作台、平台真机、权限隔离、升级恢复、安全审查 |

## 共享资产

- 协作网络：`network/protocol.mjs`、`cloud/opc-network.mjs`、`lib/project-share.mjs`、`lib/project-disclosure.mjs`：01 与 02 共定授权字段、委托状态；项目、财务、资料默认私有。
- 工作台底层：`desktop/schema.sql`、`desktop/store.mjs`、`desktop/data-route*.mjs/ts`、`cloud/server.mjs`：02 主责；涉及本地运行、升级及其他端接口时 03/04/05/06 加审。不能因 desktop 目录名误判账务底层只服务桌面。
- AI：`cloud/workspace-ai.mjs`、`desktop/ark-chat.mjs`、`lib/partner-plan.mjs`、`lib/plan-schema.mjs`：02 主责、06 验证，统一 Agent Plan、格式及权限。
- `build/`、`cloud/public/` 中生成文件：业务源由 02 维护；03/05 协同构建。基于源码重建，不手工改产物替代源码。
- 发布与更新：`network/releases.mjs`、`cloud/updates.mjs`、`lib/update-format.mjs`、`tools/build-update.mjs`、`install/`：01/02/03/05 联审版本、签名、安装包、OTA；06 独立验收。
- `package.json`、锁文件、依赖、公共类型、测试配置须总控协调，记录每次发版的源码 commit 与组件版本。

每工单唯一主责，其他工作线协作。品牌与账套属于独立部署配置，不为客户维护多份源码。移动平台下载入口不代表已交付原生 App；浏览器验收不代替桌面真机安装签名与公证验收。
