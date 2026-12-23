# BIIN 技术架构与开发边界

架构从 3.5.2 源码包起按工单维护。工作台版本字段沿用 3.6.0。线上部署和各客户端发行以对应回执为准。

## 页面引导与项目入口

- 网页和桌面共享渲染层。工作台在 `FilmApp` 渲染一个 `WorkspaceStar`，活动表单优先。主题取自固定页面标识和组件类型，跳过业务文本。手机使用原生按钮与离线指引，网络协议见[接口契约](API_CONTRACT.md)。失去连接仍可使用本机文字。登录页与中台各自提供本地说明。
- 页面示例与总览简报分开处理。工作台服务使用自有或已授权连接，`cloud/page-assistant.mjs` 只将 `lib/page-guides.mjs` 中的固定说明交给生成接口。原生客户端不能传入提示词。缓存限当前工作台进程，失效后无持久记录。
- iOS 和 Android 原生项目入口先通过现有登录会话确认身份、项目范围以及可编辑性。再由完整工作台依据当前账套的记录打开相应表单，保存仍由原业务模块办理。鸿蒙继续走原生页面和已有账号控制。没有新增数据库表、凭据类型或跨工作室请求。

## 逻辑拓扑

```text
普通 OPC 浏览器 / Windows / macOS / 鸿蒙 / Android / iOS
    -> 本地宿主或 HTTPS 工作台网关
    -> cloud/server.mjs (/ledger/)
       -> SQLite + 附件、独立工作室账号/权限
       -> 收支合同/CRM/项目/云盘/门户
       -> 后端 Agent Plan（用户授权材料，统一配置）
       -> cloud/home-weather.mjs -> MET Norway（仅查询目录中选定城市的中心坐标）
       -> cloud/opc-network.mjs -> 签名 /v1/* 请求
                                      |
                                      v
                              network/hub.mjs
                              -> 柏应网络库 baoying.sqlite3
                              -> network/control.mjs （私有管理入口）
                              -> network/releases.mjs（签名发行）
```

柏应是独立服务、各 OPC 账套是独立服务+数据目录。成员不需要运行中台。网络端不直接读取成员私有 SQLite。跨组织的共享内容既有授权也可能被网络数据库保存，不能笼统宣称“全部数据不出本机”。

## 代码与技术栈

- [移动端](../mobile/README.md) 使用原生导航、总览、列表、详情与表单。鸿蒙 ArkTS 由 `CloudClient` 读取同源工作台接口。iOS SwiftUI 和 Android Views 通过 `mobile/shared/workspace.js` 复用应用内的工作台会话。WKWebView 和 WebView 承载登录与复杂编辑，原生端接收按操作限定的数据。见[移动端契约](API_CONTRACT.md)。
- `cloud/home-brief.mjs` 根据工作台已有的授权数据生成当日摘要。只有主账号主动申请 AI 建议时才使用既有工作台 AI 通道，向模型提供时段与分类计数。服务器在内存中短暂缓存已核验的建议。
- `cloud/home-weather.mjs` 提供城市目录与小时预报。前台位置由鸿蒙、iOS、Android 或浏览器在本机匹配为城市。工作台接收城市名，设备坐标不进入工作台请求。客户端独立保存天气模式或城市名、首页金额显示选择。金额开关只控制首页呈现，财务读取权限仍由服务端校验。

- `src/`: React 19 + TypeScript。使用 lucide-react、CSS；`build/build-renderer.mjs` 构建，`cloud/build-cloud.mjs` 生成 Web 运行资源。对源代码修改需重新构建并核对生成产物。`cloud/public/` 同时含访问页、合作页、客户门户及生成的应用资源，不能全部视为可覆盖的产物。
- `lib/`: 共用业务计算、标识、流程状态、税务准备以及项目规划格式（含 `ledger.mjs`, `project-addons.mjs`, `project-share.mjs`, `partner-budget.mjs`, `plan-schema.mjs`, `update-format.mjs`）。跨域变更先列出服务/UI/协议依赖。
- `cloud/`: Node 原生 HTTP、工作台路由与各业务服务。`cloud/server.mjs` 的 /ledger/ UI/API 由工作台运行；`agency-authority.mjs` 执行本地账号、角色、项目范围控制。标准单实例仅监听回环。
- `desktop/`: 数据持久化（`store.mjs`, `schema.sql`）、接口兼容适配、备份、附件/PDF/Word、模型请求及历史 Electron 入口（`main.mjs`, `preload.cjs`）。3.5.2 落地 MSI/PKG 并非简单把整个 Electron 项目加载。
- `network/`: 运营独立服务，`hub.mjs` 管理签名协作协议，`protocol.mjs` 输入校验和签名格式，`control.mjs` 运营身份与权限，`releases.mjs` 发行文件与目录。
- `install/`: 通用连接、品牌设置、启动、Win 原生 MSI 与托盘宿主、Mac 原生 PKG 与菜单栏宿主。`install/connection.cjs`、`launch.cjs`、`branding.cjs` 相关入口。云端版不建本机正式账套，本地版启动本机服务并保持业务文件独立。
- `deploy/cloud/`: 新部署采用 `setup.sh`、`front.mjs`；TLS、端口、私有 admin 边界都应验收。旧 `deploy/cloud/windows`、`sfx`、`configure.mjs` 属历史兼容，不应作为新部署默认。
- `tools/`：工作台管理、更新封装、复制等维护工具；`tests/` 为单元、HTTP、协议、UI 及安全验证。开发要求 Node.js 24.20.x 系列、npm 锁文件（SQLite 由 Node 提供）。

## 环境与数据归属

标准源码启动默认用户家目录 BaiceData；可配置独立 `LEDGER_DATA_DIR` 与 `LEDGER_PORT`。标准已安装本地版默认家目录 BiinLocal/Workspace。标准云端部署程序与业务数据使用不同目录；见 `deploy/cloud/README.md`。生产旧部署路径、系统服务、版本可能不同，必须先做只读盘点，禁止按新安装目录猜测。中台独立 `BAOYING_DATA_DIR`，管理员与 OPC 管理员不共用账号。

1. 开发、测试使用随机临时目录、独立 SQLite、测试证书、受控端口，禁止继承生产配置或真实账套。
2. 中台可显式启用独立的公信 HTTPS 管理域名。网关校验 TLS SNI 与 Host，协作域只路由签名接口，管理域仅路由管理页面和接口。两者共用 TLS 端口与双域名证书，后端只监听回环。未配置管理域名时保留私有管理。普通工作台独立部署，IP 内测按可信管理员回执核对 SHA-256 叶证书指纹。
3. AI 配置服务端密钥、文件及模型处理授权，接口返回不包含密钥。3.5.2 固定 Agent Plan 兼容路由及模型（`desktop/ark-chat.mjs`）；外发前校验结果，不自动签订单。
4. 公共协议/数据库变更：先写接口契约及迁移测试，协议保持向后兼容；绝不通过重装替代迁移。OTA 发行签名、安装器 SHA-256、TLS 叶证书指纹、SSH 主机指纹四者不可混用。

## 工作线与联审范围

| 工作线 | 通常代码范围 | 必须联审 |
|---|---|---|
| HUB | network/，协议及运营中台测试 | protocol ⇄ cloud/opc-network.mjs, lib/project-share.mjs |
| WORKSPACE | src/, cloud/, lib/, desktop/ 的业务存储适配 | 共用账务、账号、云盘接口与数据库 |
| DESKTOP | install/, desktop/main.mjs/preload.cjs、安装客户端测试 | TLS、首次启动、品牌、升级、数据目录 |
| MOBILE | mobile/harmony、mobile/android、mobile/ios、mobile/shared、mobile/tests | 工作台 API、权限、媒体上传、版本渠道 |
| OPS | deploy/, tools/, build/, release 文档与发行流水线 | 网关、发布协议、签名、备份/恢复 |
| QA | tests/, 验收清单、安全测试 | 独立验证上述所有变更 |

共用目录是归属协调，不是排他文件权限。每次任务使用独立分支/工作树、计划列影响范围；禁止多个任务无协议协调修改同一公共接口。主分支仅合并已复核变更，测试完成后经明确维护授权才部署。
