# BIIN-006｜浏览器回归定位器与完整复验

- 状态：Review（实现、复跑与独立审查完成，待总控验收）
- 优先级：P0（BIIN-001 评审前置）
- 主责：06｜质量与安全
- 关联：[BIIN-001](BIIN-001.md) · [PR #1](https://github.com/baize2755/biin/pull/1) · Linear `BII-2`
- 基线：PR #1 头提交 `b972736816c498ace28b377171532bc526529459`（`chore/biin-dev-foundation`）。
- 任务分支：`test/BIIN-006-receipt-browser`。Cloud 工作树：`/workspace/.worktrees/biin-BIIN-006`。
- 交付：[测试提交 `0ad3bcb63da8684cf21be18e63a6e53299ca3baa`](https://github.com/baize2755/biin/commit/0ad3bcb63da8684cf21be18e63a6e53299ca3baa)，由 [草稿 PR #2](https://github.com/baize2755/biin/pull/2) 提交至 PR #1 的头分支供评审。

## 变更与审查

从原始基线复跑浏览器测试，首个流程在 `tests/receipt-browser.cjs:31` 退出。全局“合作方”标签同时匹配导航按钮与业务录入表单的下拉框。

修复仅涉及 `tests/receipt-browser.cjs`。两处断言统一使用“记一笔业务”对话框内精确命名为“合作方”的 `combobox`。独立审查逐项对照了脚本中的 30 条断言，确认原断言全部保留，包括供应商选中值、新建合作方、保存与页面错误检查。

## 2026-12-18 验收回执

Codex Cloud Debian 13 x86_64，Node.js 24.22.3，npm 11.19.1，Chromium 156。用锁定依赖、合成资料、独立临时目录和回环服务执行。

| 命令 | 结果 | 退出码 |
| --- | --- | --- |
| `BROWSER_EXECUTABLE=/usr/bin/chromium npm run test:browser`（原始基线） | 首个流程重现定位歧义，0 通过、1 失败、5 未执行 | 1 |
| `BROWSER_EXECUTABLE=/usr/bin/chromium npm run test:browser`（修复后） | 6 通过、0 失败、0 跳过、0 页面错误 | 0 |
| `npm run typecheck` | 通过 | 0 |
| `npm test` | 362 通过、0 失败、0 跳过、0 取消 | 0 |

浏览器覆盖上传识别与确认记账、保留识别期间修改并撤销自动填入、失败重试不重复上传、多票选择和税额重算、移动视口下新建合作方并在同次提交保存业务、模型凭据错误时保留表单。原始日志在本轮 Cloud 的 `/workspace/scratch/biin-BIIN-006/`。

交接提交 `471662a` 在 `tests/desktop-bridge.test.mjs` 新增一项同一工作室的双客户端集成测试，并已由 [BIIN-007](BIIN-007.md) 验证 363 项通过。本工单从 PR #1 较早的头提交出发，保有原有 362 项。浏览器脚本独立执行，6 个流程另计。

本次评审差异只有浏览器测试定位。业务代码、接口、数据库与版本号未改动。真实模型、线上服务、真机安装及签名未在本轮验证。两张 PR 均保留草稿状态，未合并 main，未部署生产。
