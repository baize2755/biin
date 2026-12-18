# BIIN 项目状态｜2026-12-17

本文件用于新对话恢复工作上下文。以实际 Git 提交、版本清单、测试回执和线上健康检查为证据。状态变化由总控更新，不写入真实服务器地址、凭据、成员隐私、生产数据。

## BIIN-018 · 中台管理端 3.5.3 候选

基于 `569ea95`，候选分支 `feat/BIIN-018-hub-onboarding`。首次私密开通，客户端保存管理域名。配套 [桌面说明](柏应运营中台.md) 与 [部署交接](../deploy/cloud/ChatGPT-Work-Hub.md)。本分支保留先前已发布版本的历史记录。当前统一验收记录见 [云端交接工单](https://github.com/baize2755/biin/blob/chore/biin-cloud-handoff/tasks/BIIN-018.md)。

## 已核实的基线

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

## 正式环境 / 已知限制

- 上次交付记录为云端业务 3.5.0；本次正常证书校验的公开 HTTPS 健康请求因 IP 证书不受系统信任而终止，未能重新判定服务版本。没有绕过 TLS，也没有登录、改变、重启或部署云端服务器。
- 原私有管理实例须升级网关并配置独立管理域名，部署情况以实际验收为准。
- 原生鸿蒙 / Android / iOS 客户端尚未在 3.5.2 源码中交付，已有发布渠道和移动 HTTP 接口不等于原生应用。
- 桌面程序 3.5.2 安装包有既有发布记录；本次未重做、签名、公证或实机安装。
- Codex 项目列表、对话列表调用失败；不能宣称实际创建或跨对话调度成功。先以 Git 工作区、工单与交接模板推进，恢复连接后再绑定对话。

## 总控工作台

阅读顺序：[产品定义](PRODUCT.md) → [架构](ARCHITECTURE.md) → [职责](RESPONSIBILITIES.md) → [开发流程](DEV_WORKFLOW.md) → [启动指南](START_HERE.md)。

| 任务 | 状态 | 下一步 |
| --- | --- | --- |
| BIIN-001 开发治理及 3.5.2 源码基线 | Review | GitHub 候选分支与云端导入已核对；等待 QA、工作线接入及总控验收；见 [任务](../tasks/BIIN-001.md) |
| BIIN-002 柏应云端管理免黑框连接 | Review | 由 BIIN-018 实现，待目标设备和服务器验收 |
| BIIN-003 云端/本地版跨端回归 | Backlog | 沙箱数据、双工作台、品牌、版本和真机测试 |
| BIIN-004 原生移动端规划 | Backlog | 先确定平台、SDK、API、签名和首版范围 |
| BIIN-005 发布完整性与镜像 | Backlog | 校验 GitHub/Gitee、建立可重复发布流程；不得擅自部署 |
| BIIN-006 浏览器回归定位器及完整复验 | Ready | 06｜质量与安全；见 [任务](../tasks/BIIN-006.md)，完成后供 PR #1 评审 |

具体进度以仓库分支/PR、工单和实际回执为准。待办不代表尚未有对应旧版业务实现，也不承诺发布日期。
