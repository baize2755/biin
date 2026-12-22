# Biin · 柏应与独立广告工作台

**3.6.0 稳定源码**　[资金与收益、共同付款和协作报销](docs/BIIN-024-资金与收益.md) · [立项自动评估与按需核查](tasks/BIIN-023.md) · [项目合伙、预算与企业服务](docs/BIIN-022-使用与验收.md) · [企查查接口说明](docs/BIIN-022-QCC.md)。下文 3.5.x 为既有发行基线。新版中台、签名网关与 OPC 需要一起安排升级。

为广告公司、制作工作室和独立创作者提供一套可独立运行的业务工作台。柏应负责跨工作室的委托、协作授权和运营管理。每家工作室自行命名，单独保存客户、项目、财务与文件。

## 开发者与产品总控

`main` 保存已验收的源码，`develop` 集成下一版的任务。下载固定版本请使用 [v3.6.0](https://github.com/baize2755/biin/tree/v3.6.0)。[版本及恢复说明](tasks/BIIN-025.md) · [新对话交接](docs/CODEX_HANDOFF.md)

- [开发启动指南](docs/START_HERE.md) · [当前项目状态](docs/PROJECT_STATUS.md) · [长期开发规范](AGENTS.md)
- [产品说明](docs/PRODUCT.md) · [技术架构](docs/ARCHITECTURE.md) · [API 契约](docs/API_CONTRACT.md) · [数据库](docs/DATABASE.md)
- [任务登记](tasks/README.md) · [开发分工](docs/RESPONSIBILITIES.md) · [发布流程](docs/RELEASE_PROCESS.md) · [测试计划](docs/TEST_PLAN.md) · [变更记录](CHANGELOG.md)

## 安装与升级

当前工作台和桌面构建版本为 3.6.0。Windows 和 macOS 管理端支持独立管理域名，需配套中台网关。既有安装包、Gitee 镜像与各服务器的实际版本请查对应发行清单及部署回执。[首次开通与日常登录](docs/柏应运营中台.md) · [已有中台升级与回退](deploy/cloud/HUB-ADMIN.md)

| 你的情况 | 选择程序 | 安装后第一步 |
| --- | --- | --- |
| 已有工作室服务器，或希望跨电脑使用 | 独立工作台云端 | 填自己的 HTTPS 根地址或首次开通链接，验证服务器身份后登录 |
| 只有一台电脑，没有云服务器 | 独立工作台本地版 | 首次创建工作室和管理员，登录使用本机账套 |
| 负责协作网络运营及版本发布 | 柏应管理端 | 首次粘贴私密开通链接，设置运营账号和密码。已有账号填写一次管理域名后直接登录 |

Windows 10/11 x64 使用 MSI，macOS 13.5 及以上 Intel 和 Apple 芯片使用通用 PKG。运行环境随包提供。Windows 通过托盘管理，Mac 使用菜单栏。客户端通过本机浏览器界面工作。使用云端工作台需要持续联网，本地版的客户、项目、账务、附件不依赖云主机。协作、豆包、在线升级与对外网站需要相应的网络条件。每家工作室的云端服务应有独立的数据目录、凭据、账号和备份。

- [发给 OPC 伙伴的豆包安装提示词](docs/Doubao-Work.md) · [发行方用豆包同步 Gitee 源码](docs/Doubao-Gitee-Sync.md)
- 3.5.2 正式发行资料：[Gitee 发行附件提交模板](docs/Doubao-Gitee-3.5.2.md) · [成员安装模板](docs/Doubao-Work-3.5.2.md) · [发布清单校验工具](docs/doubao-release-352.mjs)
- [部署 HTTPS、切换域名和升级旧中台](deploy/cloud/README.md) · [版本发布与 OTA](docs/升级发布.md) · [中台使用说明](docs/柏应运营中台.md)
- [桌面客户端构建与验收](install/README.md) · [Windows MSI](install/pack-win/README.md) · [macOS PKG](install/pack-mac/README.md)
- [项目协作](docs/项目协作与制作报价.md) · [工作台云盘](docs/工作台云盘.md) · [备份恢复](docs/备份恢复.md)

### 首位管理员开通

新建云端工作台时，由工作室负责人在私密交互式 SSH 终端运行 `sudo bash /opt/biin-opc/setup.sh entry`，然后亲自打开得到的完整开通链接。Windows 和 macOS 的本地版从自己的应用入口打开开通页。页面收集工作室名称、账套启用月份、管理员账号和密码。账号默认 `admin`，可自行更改。新密码须为 12–128 位，并包含英文字母和数字。

首位管理员链接限时 30 分钟且只能兑换一次。兑换后，同一浏览器使用短时会话继续开通，刷新页面可继续填写，表单内容需要重新输入。云端可在开通完成前重新运行 `entry` 领链接，旧链接和已兑换的旧开通会话一并失效，无需重启。开通完成后使用工作台常规地址和原账号登录。已有工作台的成员继续用原账号或成员邀请。查看 [首位管理员开通步骤](deploy/cloud/README.md#首位管理员开通)。

安装助手可检查部署、连接和证书，并请负责人接手开通页面。开通链接与密码由负责人在私密终端和工作台页面自行使用。云端连接交接清单包含实际 HTTPS 地址、证书到期日，以及自签 IP 模式下独立核对的叶证书 SHA-256 指纹。

### 数据位置

本地安装版使用当前用户主目录下的 `BiinLocal/Workspace`。下面的源码启动方式默认使用 `BaiceData`。首次启动前确认目标目录，卸载前另存完整备份。旧电脑资料不会自动迁入云端。请先核验备份并在隔离目录试恢复，禁止用空账套覆盖已有工作室。

工作室的 Logo 可在「公司与设置」内选择或上传，侧栏与新建门户可复用。更换服务器时，先保存未提交的项目，再在托盘或菜单栏选择「切换服务器」。本机回环链接和首次开通链接仅供本人使用。

### 发行状态

源码仓库只包含构建脚本和运行所需的前端产物。完整安装包通过经过核验的发行附件分发。库内 Gitee 提示词是待发行信息核实后再填值的模板；只发 Markdown 而不给豆包已核验的发行资源或可访问的实际目录，无法完成二进制附件发布。普通 OPC 不必安装柏应中台。桌面应用首批构建尚未提供平台开发者签名，Mac 尚需真机安装验收与签名公证。生产分发须先完成目标平台验收和签名，再重新生成摘要。旧的 `deploy/cloud/windows`、`deploy/cloud/sfx` 和 `deploy/linux-first-install.sh` 仅保留历史兼容，3.5.0 新部署用上面的入口。

## 本机启动

使用带内置 SQLite 的 Node.js 24.20.x 或同系列更高补丁。此仓库保留了运行所需的前端与服务端构建结果。仅运行工作台时无需安装开发依赖。Windows 可以双击 `start.cmd`。其他系统在项目根目录执行以下命令。

```sh
node --version
node -e "require('node:sqlite')"
node start.mjs --no-open
```

源码启动时输出常规登录地址。首位管理员要开通时，保持服务运行，并在同一系统用户的另一个私密交互终端中运行 `node tools/setup-entry.mjs`。自定义部署使用与运行中实例相同的 `LEDGER_DATA_DIR`、`LEDGER_PORT` 和 `BAICE_PUBLIC_ORIGIN`，也可用 `--data-dir`、`--port`、`--origin` 明确指定。地址填写配置的完整站点根地址，省去末尾斜杠。工具直接读取该实例的本机凭据，负责人只在私密终端查看一次性链接。已有账户可访问默认的 [本机工作台](http://127.0.0.1:8787/ledger/) 登录。

已有旧工作台时先备份，另建工作室需提前设置独立的绝对路径 `LEDGER_DATA_DIR` 和空闲的 `LEDGER_PORT`。默认数据目录在当前系统用户家目录下的 BaiceData。只安装工作台的成员无需启动柏应，收到专属邀请后从协作网络的连接管理加入。

豆包为可选服务。在公司与设置内连接，或由服务端读取 `ARK_API_KEY`。不要在客户端代码、版本库、工单和截图中放入真实密钥。使用云端识别前请确认材料的处理授权。

## 开发与验证

```sh
npm ci
npm run build:workspace
npm run typecheck
npm test
```

- `src/`、`build/` 和 `cloud/public/` 提供界面源码、构建工具和运行资源。
- `cloud/`、`lib/` 和 `desktop/` 包含工作台服务、账务逻辑、文档处理和适配层。
- `network/` 是独立的柏应服务。仅运营方需要初始化。内测使用回环地址和 SSH，正式网络应从一开始使用稳定的 HTTPS 根地址。已创建的网络不能直接改域名。
- `tools/`、`deploy/`、`docs/` 和 `tests/` 分别提供运行维护、内测部署、业务说明和自动化测试。源码包未附带 Node 可执行文件、演示账套、任何真实业务数据或运行凭据。

## 版权

本项目自有代码及文档保留全部权利，当前公开源码，尚未选定开源许可证。项目元数据保留 `UNLICENSED`。第三方组件遵循各自的许可条款，相关声明见 [third-party](third-party/)、[desktop/vendor](desktop/vendor/)、[lib/vendor](lib/vendor/) 和 [升级与开源组件](docs/升级与开源组件.md)。
