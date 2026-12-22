# AGENTS.md — BIIN 开发团队工作规范

## 使命与范围

Biin（柏应）是统一协作网络及独立广告工作台产品。柏应 Network 提供成员接入、能力报价、委托协同、运营与版本发布；OPC 工作台可不加入网络独立使用，处理广告项目、CRM、账务、合同、报销、云盘、日历、门户等。柏策、北双是自主命名的部署实例，不是独立源码分支。每家工作室的数据目录、数据库、凭据、管理员和备份相互独立。产品原则：好用、轻量、数据可控、必要操作少、人工决定财务入账及正式外发。

## 开始任务前

从 [总控交接](docs/CODEX_HANDOFF.md) 恢复上下文。`main` 为稳定源码，`develop` 为日常集成分支。新任务以最新核实的 `origin/develop` 为起点。按 [开发流程](docs/DEV_WORKFLOW.md) 管理任务、验收、版本标签和回退。生产部署、Gitee 同步、安装包与 OTA 另按授权执行。

1. 仓库根目录核对 `git status --short --branch`、`git rev-parse HEAD`；明确任务号、负责人、基线 commit。不要把客户端版本当作服务运行版本。
2. 优先读取 `README.md`、`docs/PRODUCT.md`、`docs/ARCHITECTURE.md`、`docs/PROJECT_STATUS.md`、`docs/RESPONSIBILITIES.md`、`docs/DEV_WORKFLOW.md`，再读相关业务说明、接口和测试。文档未建立、过期或与代码不符时先核实源码及实际状态。
3. 采用任务级独立 Git worktree / branch，不直接修改 main；同一文件或共享协议不能并行无协调写入。先记录影响和验收标准，再实施必要变更。不覆盖其他未提交内容。
4. 财务口径、数据库、API / 协作协议、安全边界、部署与版本规则的改变须先形成变更提案，经总控协调。不能仅凭一个客户端的需求改全局规则。
5. 未经用户本次明确许可，不部署、不停生产服务、不迁移已用账套、不发布正式版本、不开放端口、不改变 TLS / 防火墙 / 权限、不写入生产凭据或修改外部仓库。开发完成不代表获准上线。

## 工作边界

- `network/`：柏应独立服务、中台、发布与协议。管理员私有入口与工作室受控 `/v1/` 网络入口不同；保留身份校验、最小授权与现有约束。
- `cloud/`、`src/`、`lib/`：工作台服务、UI、公共业务逻辑；`desktop/` 包含共享数据路由、账套、凭据、文档及适配层，不是纯桌面安装器目录。交叉修改按分工文档审查。
- `install/`、`desktop/main.mjs`、`desktop/preload.cjs`：桌面连接、启动、系统集成和安装；云端连接版、本地运行版和柏应管理端含义不同。Logo/名称由实例配置决定。
- `mobile/` 包含 Android、iOS 与鸿蒙客户端。移动网页回归、原生构建、实机安装和签名发行分别记录。
- `deploy/`、`tools/`、`build/`、`docs/Doubao-*.md`：构建、维护、部署、Gitee 与豆包安装交接；`tests/`：回归及平台验证。
- 不能将旧片场账本真实账套直接覆盖进 Biin。本产品尚未经过跨产品真实账套迁入验证，应另立迁移任务、演练与授权。

## 安全、数据与 AI

- 柏应仅保存协作协议中明确提供的成员与协作数据等，不等于集中保存 OPC 的全部客户、附件与财务。共享数据、项目资料、制作报价依据用户授权；权限变更须有负向测试。
- 真实 API Key、密码、SSH / TLS 私钥、签名私钥、开通链接、Cookie、会话令牌、数据库、账套、业务附件、备份和客户材料不能加入 Git、Prompt、公开工单、截图、日志或构建产物。用合成测试数据、占位符；`.env.example` 不含真实值。实际凭据通过环境变量或受保护存储管理。`.env`、`workspace-plan.json`、`opc-connection.bin` 等私密文件不得提交。
- AI 一处连接、按业务自动调用。目前仅使用 Agent Plan 的 `https://ark.cn-beijing.volces.com/api/plan/v3`、模型 `ark-code-latest`；后端统一调用（`desktop/ark-chat.mjs`、`cloud/workspace-ai.mjs`），禁止额外按量计费接口、隐藏跨供应商兜底或前端接触密钥。保持限流、超时、有限重试、去敏错误及后台任务不阻塞其他业务。客户材料处理须获授权。结构化业务输出由 schema 校验后使用，费用取真实报价，草稿不自动入账或外发。参考 `lib/partner-plan.mjs`、`lib/plan-schema.mjs`、`docs/项目规划JSON.md`。
- TLS 校验失败不得忽略；独立核实指纹来源。安装包文件 SHA-256、TLS 证书指纹、OTA 发布方指纹是不同概念。
- 当前公开源码保留版权，元数据 UNLICENSED；未经用户明确许可不得添加新许可证或将私有材料公开。遵守第三方组件许可。

## 验证与交接

- 带内置 SQLite 的 Node.js 24.20.x 或同系列较新补丁；核对当前 `package.json` 和环境状态。隔离数据目录与端口，用合成测试资料，禁止在真实账套测试。
- 基本流程（依据环境和改动范围）：`npm ci`、`npm run build:workspace`、`npm run typecheck`、`npm test`；另加 HTTP、浏览器、跨工作台协作、安装包与平台真机回归。未实测不写通过；记录环境、命令、结果、失败原因、未覆盖内容。
- 财务、合同、项目、云盘引用、委托、权限与升级兼容测试必须包含负向或隔离用例。数据库变更须说明迁移、历史余额与附件、备份恢复、回滚；新 API 须考虑旧服务器或旧客户端。
- 源码与构建产物可能同时存在；先改源码，运行规定构建命令，再检查生成差异，不手工重写生成文件替代源码改动。
- 鸿蒙 `.ets` 按 [API 26 编码与构建规范](mobile/harmony/ARKTS_API26.md) 编写。SDK 对象字面量需要显式类型上下文；向 `ArrayBuffer` 接口传自己分配并持有的缓冲区；`@Component` 与 `@ComponentV2` 不声明名为 `create` 的成员。打包后从 ZIP 回读这次修复涉及的文件，逐字节核对实际提交。只能把 DevEco/Hvigor 的实际编译结果记为原生构建通过。
- 按 `docs/DEV_WORKFLOW.md` 在 `tasks/` 留交接记录，含 ID、branch、base/final commit、影响接口与数据、测试证据、未测、审查结论、发布授权状态；维护 `docs/PROJECT_STATUS.md`。报告不得泄露凭据。
