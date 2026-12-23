# BIIN · Codex Cloud 总控交接

更新于 2026-12-23。适用于已关联 `baize2755/biin` 的云端环境。项目负责人可用一个总控对话提出业务需求。总控确认受影响的端、分配工单、协调共享接口、复核证据。以仓库和工单为持续记录，避免依赖其他对话的聊天历史。

首次接管复验见 [BIIN-007](../tasks/BIIN-007.md)。新对话从同一交接分支的 [项目状态](PROJECT_STATUS.md) 读取当前进度，再按分配的工单核对实际基线。 新服务器按 [标准云端部署](https://github.com/baize2755/biin/blob/3ef7e83b25cf4740be838f7b196699bca444331e/deploy/cloud/STANDARD.md) 执行。既有测试实例的运行版本与验收见 [部署回执](../tasks/BIIN-018-deployment-receipt.md)。

## 第一次接手

1. 在本分支查看 [BIIN-025](../tasks/BIIN-025.md) 和最新工单。稳定源码用 `main`，新任务从核实后的 `origin/develop` 建立独立分支。具体开发规范见[主线交接](https://github.com/baize2755/biin/blob/main/docs/CODEX_HANDOFF.md)。本分支保留历史源码供交接复验。
2. 在云端仓库中执行下列只读检查。允许环境使用临时分支名。核对实际提交和测试文件，不要求挂载任何本机目录。若基线不符，先报告差异并保留未提交内容。
3. 阅读 [AGENTS.md](../AGENTS.md)、[README](../README.md)、[产品](PRODUCT.md)、[架构](ARCHITECTURE.md)、[状态](PROJECT_STATUS.md)、[职责](RESPONSIBILITIES.md) 和 [开发流程](DEV_WORKFLOW.md)，再看 [BIIN-003](../tasks/BIIN-003.md)、[BIIN-006](../tasks/BIIN-006.md)。
4. 首次只要求接管时，用中文汇报实际提交、运行环境、已核实能力、缺项及下一步。若同时收到明确的开发任务，在独立任务分支继续，记录与交接基线的差异。

```sh
git status --short --branch
git rev-parse HEAD
git log -3 --oneline
git ls-files docs/CODEX_HANDOFF.md tasks/BIIN-003.md tasks/BIIN-006.md
git rev-parse HEAD:tests/desktop-bridge.test.mjs
node --version
npm --version
```

交接时的测试文件 Git blob 为 `b0b02d4cbc831467555cc9c529630b892ef4fdd9`。后续开发可能改变该值，以提交历史为准。不将本机目录、密钥、账号、证书、真实账套或客户材料上传给云端任务。

## 初次交接的任务安排（历史）

| 优先事项 | 责任与验收 |
| --- | --- |
| BIIN-006 · 浏览器回归 | 06 复现“合作方”定位歧义，限定到录入对话框的下拉控件，保留原断言。原工单以 PR #1 为评审对象。从交接分支开展时记录共同基线，将测试修复单独提交，避免把交接文件混入原 PR。 |
| BIIN-002 · 柏应管理登录 | 01、03、05、06 核对专用 HTTPS 管理入口。桌面已具备私有 HTTPS 连接能力，后台线上直连仍待验证。普通工作台地址不得开放管理路由。 |
| BIIN-003 · 跨端回归 | 同一工作室按权限共享项目、附件与排期，旧页面提交冲突不得覆盖新数据。与另一工作室委托时只共享授权字段，接单建卡与预算去重。补验真实 UI、离线重启与品牌隔离。 |
| BIIN-004 / 005 · 移动与发布 | 三端实现、实测和待验收范围见 [BIIN-029](../tasks/BIIN-029.md)。现有移动 HTTP 接口和下载渠道不代表已有原生安装包。Windows、macOS 安装与签名、各端升级和恢复分别核验。 |

## 云端复验

[BIIN-036](../tasks/BIIN-036.md) 已合入主线。[PR #20](https://github.com/baize2755/biin/pull/20) 进入 develop，[PR #21](https://github.com/baize2755/biin/pull/21) 合入 [main 70f6dfb](https://github.com/baize2755/biin/commit/70f6dfb147009af63766ce22f71aec5b773c8e2b)。develop 已快进到相同提交。 以后涉及页面和表单，先用仓库的 [`$biin-design`](https://github.com/baize2755/biin/blob/70f6dfb147009af63766ce22f71aec5b773c8e2b/.agents/skills/biin-design/SKILL.md)。三端均有项目操作调整，安卓和 iOS 的部分操作继续走工作台已有表单。小星星按需生成通用示例，登录、中台和纯离线只提供本机帮助。仍待真机和独立发布授权。

历史 [BIIN-035](../tasks/BIIN-035.md) 已将原生候选和多端总览合入主线。main 与 develop 同为 `b8af8e3`，工作台 548 项通过。图解指南 62 页。未部署或发布，请按主线实际提交另行核验目标站与客户端。

历史 [BIIN-034](../tasks/BIIN-034.md) 已修复委托缓存刷新导致的确认重置误报。main 与 develop 均为 `4f43f6f`，主线 538 项通过。东京工作台按 [ChatGPT Work 升级单](../deploy/cloud/ChatGPT-Work-Tokyo-BIIN-034-OPC-Main.md) 先核对原程序，禁止在实机执行重置验收。尚未部署，等待脱敏回执。

历史 [BIIN-032](../tasks/BIIN-032.md) 和 [BIIN-033](../tasks/BIIN-033.md) 合并点为 `8fdf0d8`，主线 535 项通过。[原 ChatGPT Work 执行单](../deploy/cloud/ChatGPT-Work-Tokyo-BIIN-033-OPC-Main.md) 保留供追溯。

历史 [BIIN-031](../tasks/BIIN-031.md) 的主线 `041dead` 为 487 项，develop 已同步。原东京工作台[历史执行单](../deploy/cloud/ChatGPT-Work-Tokyo-BIIN-031-OPC-Main.md)，待脱敏实机回执。历史 [BIIN-029](../tasks/BIIN-029.md) 主线 `48c046b` 为 470 项。上一版 [BIIN-028](../tasks/BIIN-028.md) 合并后主线 `9910d15` 为 451 项，原 `v3.6.0` 标签为 434 项，另计浏览器和移动端验收。后续每次迭代核对图解使用指南并与业务操作同步更新。在实际任务源码工作树执行测试。早期交接分支的 363 项仅供历史核对。

先核对 Node.js 24.20 或更高的兼容 24.x 版本、内置 SQLite、锁定依赖和可用 Chromium。使用合成数据、隔离临时目录和回环端口。只在全新任务工作区按需执行 `npm ci --ignore-scripts`。浏览器路径用当前环境实际值。

```sh
node --test tests/desktop-bridge.test.mjs
npm run typecheck
npm test
BROWSER_EXECUTABLE="$(command -v chromium)" npm run test:browser
```

历史云端基线为 362 项。新增一项双客户端测试后，Windows 隔离运行 363 项通过。续接具体研发工单时，记录对应提交的通过、失败、跳过和未执行项目。浏览器回归单独计数。任务交接包含基线、提交、测试、未覆盖范围和发布授权。不得凭自动化通过推断线上已升级或设备已验收。
