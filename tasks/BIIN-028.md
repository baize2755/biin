# BIIN-028 · 工作台图解指南与 AI 应用实例

状态 **Merged**。主责 02 工作台，协同 03 桌面、04 移动兼容、05 安装和 06 验收。按用户指定，指南直接在 `feat/BIIN-027-backup-migration` 的 `27cd144` 上完成，随 BIIN-027 一起合入主线。[指南程序 b897c5c](https://github.com/baize2755/biin/commit/b897c5cc07b13c44495637f707a1071504e7bc26) · [东京升级执行稿](../deploy/cloud/ChatGPT-Work-Tokyo-BIIN-027-Guide-Main.md)

## 交付范围

- 保留原先 31 篇覆盖的工作，把最新业务整理成 8 章 54 篇，每篇 3 至 4 步。按任务搜索，放大看图，登录后按当前权限跳转。43 张隔离示例截图配橙色箭头，复杂协作流程另画顺序图。
- 首页和 PDF 封面均有「AI 能帮我做什么？」入口。以广告片为例说明识别聊天和 Brief、赢单后自动评估、预算试算、组队、项目变化再评估、票据识别和云盘整理。明确权限、收费服务来源、人工核对与财务确认边界。
- 内置指南、匿名阅读器和 [A4 整本 PDF](https://github.com/baize2755/biin/blob/9910d1598a6abfe6c86e0f149612bf8182031a3f/cloud/public/guide/manual.pdf) 共用文章。公开链接 `/ledger/guide/` 支持直接打开 `#intelligence`，分享不带凭据、原业务页面参数或个人数据，所有文章均可阅读。纯本地可导出。云桌面分享使用配置的 HTTPS 域名。iOS 兼容登录后的同源 API 文件下载。未改客户端权限策略或业务数据。
- 按[指南维护规则](https://github.com/baize2755/biin/blob/9910d1598a6abfe6c86e0f149612bf8182031a3f/docs/使用指南维护.md)同步更新 AGENTS、开发流程、工单和验收清单。无对外发布、线上迁移、真实 AI 调用、正式签名或安装器发行。

## 验收

Linux、Node 24.22.3、Chromium、隔离 HTTPS 工作台，使用合成数据。构建、类型、指南摘要和两份 shell 脚本语法检查通过。`npm test` 451 通过、0 失败、0 跳过，较原 3.6.0 增加 15 项维护和 2 项指南测试。`npm run test:browser` 6 个流程通过，无页面错误。

```bash
BROWSER_EXECUTABLE=/usr/bin/chromium BIIN_TEST_LARGE_BACKUP=1 \
  node --test --test-concurrency=1 tests/{guide,maintenance,desktop-backup,ledger-export,finance,partnership,company-services,partner-projects,partnership-tax}-browser.mjs
```

- 9 份脚本共 10 项专项通过。伙伴报价脚本初次未找到 Playwright 默认浏览器，配置临时浏览器目录指向系统 Chromium 后整组复验通过。512 MiB 合成媒体导出、下载和新目录恢复成功。模拟停写前流程，未切换真实系统。
- 375 像素下逐篇查看 54 篇、加载 43 张示例图，检查直达、搜索、刷新、返回、放大和剪贴板。验证匿名浏览不请求业务数据、匿名 API 拒绝、云桌面使用模拟的远端 HTTPS 域名复制链接，两种 PDF 入口下载文件相同。
- 56 页 A4，目录 54 项，封面、目录、跨篇和返回链接共 214 个。检查渲染、分页和文字。纯本地安装输入目录和程序包内 49 份指南资源逐字节核对。权限导航仍由工作台控制。实际域名、Windows/macOS、移动设备和跨服务器切换待独立验收。

## GitHub 与东京交付回执

2026-12-23（北京时间），[PR #8](https://github.com/baize2755/biin/pull/8) 合并到 [`9910d15`](https://github.com/baize2755/biin/commit/9910d1598a6abfe6c86e0f149612bf8182031a3f)，`main` 与 `develop` 均已核对。 分支头 `df57407a0b45c826df8feb11e7a1c1fd8f83947a` 与合并点树对象同为 `95dbe1a5af4ba71f22bd10386460e1786b77ba7b`。产品版本字段沿用 3.6.0，原标签仍指向 `983651e`。主线提交的干净源码归档复跑指南一致性、类型、451 项全量、2 项指南专项和 6 个浏览器流程均通过。

[交给 ChatGPT Work 的东京原地升级稿](../deploy/cloud/ChatGPT-Work-Tokyo-BIIN-027-Guide-Main.md) 固定合并结果，代替 BIIN-026 的旧版文件。以下均为隔离验收，不代表已经升级东京服务器。

- 从该提交导出指定的 226 个文件，两种方式生成的完整清单一致。中台 24 个运行依赖与原基线相同。已在用同版中台时仅做只读验收，不重启。五段 Bash 及内嵌 Node 语法通过。使用隔离 HTTPS 和测试证书替换目标，双路径各 6 个资源的状态、类型及 SHA-256 全部一致。
- 完整清单 SHA-256 `57ca8a2080cf4c95868114fec4ba8c57fcecbac025065d59900d23fc9e356c98`
- 图解 PDF SHA-256 `d52e4c2cb5fc08482899b8724a7de2e608a7cc54cf81c04af8089b7bfa2a41f4`
- 升级稿 SHA-256 `92fe633c5a6f92eba0547686361d90695643eb012258eb6dc36c2e586e1bfca1`

待 ChatGPT Work 实际回执。原账号、业务、证书和 Xray 必须保留。仅做原地程序升级、可恢复备份、回滚准备和验收，不换机、不开通、不办理 OTA。
