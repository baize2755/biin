# BIIN-007｜Codex Cloud 接管与 363 项基线复验

- 状态：Accepted（总控接管复验完成）
- 日期：2026-12-18（UTC+8）
- 主责：00 产品总控。06 质量与安全配合复验，覆盖全部六条工作线的交接。
- 测试基线：`chore/biin-cloud-handoff` 的 `471662a2552eb547fa39832a0a4c07c2e866cfd9`。桌面客户端源码 3.5.2，工作台、柏应服务及 OTA 源码 3.5.0。
- 记录分支：`docs/BIIN-007-cloud-takeover`。复验工作树：`/workspace/.worktrees/biin-BIIN-007`。记录随交接分支维护。

## 环境和分支

- Cloud 运行并已连接。Debian 13 x86_64，Node.js 24.22.3，npm 11.19.1，内置 SQLite 3.54.1，OpenSSL 3.5.7，Chromium 156.0.8078.79（`/usr/bin/chromium`）。按锁文件安装 TypeScript 5.9.3 与 Playwright 1.62.1 等依赖。
- 默认 `/workspace/biin` 的 `work` 分支启动在干净的 `a47d64ba7f4262a3b492a9756975bda0d37683d3`，与 GitHub `main` 一致。通过 HTTPS 读取并取回交接分支，在独立工作树从交接提交复验。该提交比 `main` 多 4 个提交，含 [草稿 PR #1](https://github.com/baize2755/biin/pull/1) 的头提交 `b972736816c498ace28b377171532bc526529459`。PR #1 仍待评审。
- `tests/desktop-bridge.test.mjs` 的 Git blob 为 `b0b02d4cbc831467555cc9c529630b892ef4fdd9`，与交接说明一致。新增用例覆盖两个独立桌面桥接进程、同工作室共享项目与原始附件、排期更新、旧写入返回 409 并保留新日期，以及单客户端退出。
- 当前 Cloud 网络允许 GitHub 和包管理器所需域名，已实测取回源码和安装 npm 依赖。Gitee 不在当前环境已生效的出网许可列表，镜像和发行附件尚未核验。测试提交无受版本跟踪的 GitHub Actions 工作流。

## 测试回执

在干净的交接提交上运行。各命令使用单独的临时目录，应用测试使用隔离数据目录、合成资料、临时证书及回环端口。移除测试进程继承的应用及模型配置。

| 命令 | 结果 | 退出码 |
| --- | --- | --- |
| `npm ci --ignore-scripts` | 安装 28 个锁定依赖包 | 0 |
| `node --test tests/desktop-bridge.test.mjs` | 6 通过、0 失败、0 跳过，含新增双客户端用例 | 0 |
| `npm run typecheck` | 通过 | 0 |
| `npm test` | **363 通过、0 失败、0 跳过、0 取消**。较旧云端基线多 1 项，与 Windows 交接基线一致 | 0 |
| `BROWSER_EXECUTABLE=/usr/bin/chromium npm run test:browser` | 6 个脚本流程中 0 完整通过、1 失败、5 未执行。`tests/receipt-browser.cjs:31` 的“合作方”标签同时匹配导航按钮与录入表单下拉框 | 1 |

浏览器回归由 [BIIN-006](BIIN-006.md) 继续。专项 6 项已包含在 363 项中。原始日志在本轮 Cloud 的 `/workspace/scratch/biin-BIIN-007/`，仓库保留可跨会话恢复的脱敏摘要。

## 调度和工单

- 在当前 Codex 会话实际并行运行了两项独立只读核验，分别复核交接源码和接入能力。Git 工作树已创建并关联当前会话。独立远程 Codex 任务的创建、读取及后续调度接口在当前工作区不可用。
- Linear 读取已验证。团队键 `BII`，项目 `P-BII-1`，BIIN-006 对应 `BII-2`（Todo / Urgent）。该工单已委派给 Codex，既有回执确认 Linear 入口无法新建旧版 Codex Cloud 任务。仓库工单作为技术记录。本轮只读 Linear，执行状态及回执的自动回写尚未验证。

## 后续与交付范围

1. **BIIN-006（06）**：以 PR #1 头提交为评审基线，在独立任务分支将“合作方”定位限定到“记一笔业务”对话框，保留断言。复跑 6 个浏览器流程，再按所选分支核对全量用例计数。
2. **BIIN-002（01、03、05、06）**：在隔离环境核对桌面私有 HTTPS 管理连接、普通 OPC 地址拒绝管理路由和 SSH 回退。线上直连另行核验。
3. **BIIN-003（01、02、03、04、06）**：补验真实界面刷新和冲突提示、离线重启及品牌和会话隔离。按平台核对 Windows、macOS 安装与登录，核对跨工作室授权和预算去重。
4. **BIIN-004 / BIIN-005（03、04、05、06）**：先评估鸿蒙原生客户端，再排 Android 和 iOS。独立验证桌面签名、Mac 公证、OTA 升级和回滚、GitHub/Gitee 发行回读。

本工单交付为接管文档和测试回执。实际记录提交从交接分支的 Git 历史查询。业务代码、接口、数据库、版本号和安装器未修改。生产版本、真实模型接入、真机安装、签名公证和 Gitee 镜像均未在本轮验收。没有合并 main 或获得生产发布授权，未部署生产。
