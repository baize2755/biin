# BIIN-028 · 工作台图解指南与 AI 应用实例

状态 **Accepted**。主责 02 工作台，协同 03 桌面、04 移动兼容、05 安装和 06 验收。按用户指定，指南直接在 `feat/BIIN-027-backup-migration` 的 `27cd144` 上完成，随 BIIN-027 一起合入主线。[指南程序 b897c5c](https://github.com/baize2755/biin/commit/b897c5cc07b13c44495637f707a1071504e7bc26) · [合并及交付记录](https://github.com/baize2755/biin/blob/chore/biin-cloud-handoff/tasks/BIIN-028.md)

## 交付范围

- 保留原先 31 篇覆盖的工作，把最新业务整理成 8 章 54 篇，每篇 3 至 4 步。按任务搜索，放大看图，登录后按当前权限跳转。43 张隔离示例截图配橙色箭头，复杂协作流程另画顺序图。
- 首页和 PDF 封面均有「AI 能帮我做什么？」入口。以广告片为例说明识别聊天和 Brief、赢单后自动评估、预算试算、组队、项目变化再评估、票据识别和云盘整理。明确权限、收费服务来源、人工核对与财务确认边界。
- 内置指南、匿名阅读器和 [A4 整本 PDF](../cloud/public/guide/manual.pdf) 共用文章。公开链接 `/ledger/guide/` 支持直接打开 `#intelligence`，分享不带凭据、原业务页面参数或个人数据，所有文章均可阅读。纯本地可导出。云桌面分享使用配置的 HTTPS 域名。iOS 兼容登录后的同源 API 文件下载。未改客户端权限策略或业务数据。
- 按[指南维护规则](../docs/使用指南维护.md)同步更新 AGENTS、开发流程、工单和验收清单。无对外发布、线上迁移、真实 AI 调用、正式签名或安装器发行。

## 验收

Linux、Node 24.22.3、Chromium、隔离 HTTPS 工作台，使用合成数据。构建、类型、指南摘要和两份 shell 脚本语法检查通过。`npm test` 451 通过、0 失败、0 跳过，较原 3.6.0 增加 15 项维护和 2 项指南测试。`npm run test:browser` 6 个流程通过，无页面错误。

```bash
BROWSER_EXECUTABLE=/usr/bin/chromium BIIN_TEST_LARGE_BACKUP=1 \
  node --test --test-concurrency=1 tests/{guide,maintenance,desktop-backup,ledger-export,finance,partnership,company-services,partner-projects,partnership-tax}-browser.mjs
```

- 9 份脚本共 10 项专项通过。伙伴报价脚本初次未找到 Playwright 默认浏览器，配置临时浏览器目录指向系统 Chromium 后整组复验通过。512 MiB 合成媒体导出、下载和新目录恢复成功。模拟停写前流程，未切换真实系统。
- 375 像素下逐篇查看 54 篇、加载 43 张示例图，检查直达、搜索、刷新、返回、放大和剪贴板。验证匿名浏览不请求业务数据、匿名 API 拒绝、云桌面使用模拟的远端 HTTPS 域名复制链接，两种 PDF 入口下载文件相同。
- 56 页 A4，目录 54 项，封面、目录、跨篇和返回链接共 214 个。检查渲染、分页和文字。纯本地安装输入目录和程序包内 49 份指南资源逐字节核对。权限导航仍由工作台控制。实际域名、Windows/macOS、移动设备和跨服务器切换待独立验收。
