# BIIN-004｜柏应工作台鸿蒙首个开发版本

- 状态：Review（源码与接口复验完成，待原生构建与设备验收）
- 日期：2026-12-18（UTC+8）
- 主责：04 移动端。02 核对工作台接口，06 审查测试，05 接续签名和发行验收。
- 基线：草稿 PR #1 的头提交 `b37fb2e10e870e433b569d7b8c7a6ed69d55b059`。
- 交付：分支 `feat/BIIN-004-harmony-workspace`，提交 `1386c3563ac8d7663080dc19e00ced25173092ac`，[草稿 PR #3](https://github.com/baize2755/biin/pull/3) 以 `chore/biin-dev-foundation` 为目标，源码位于 [`mobile/harmony/`](https://github.com/baize2755/biin/tree/1386c3563ac8d7663080dc19e00ced25173092ac/mobile/harmony)。

## 本次实现

- 新建 ArkTS/ArkUI Stage 工程，目标为 HarmonyOS API 26，面向手机和平板。研发版本 0.1.0，临时包名 `com.biin.workspace`。
- 实现工作室 HTTPS 地址与账户登录、项目列表与搜索、项目详情及只读制作排期、会话过期处理和退出。
- 参考用户提供的片场账本 2.2.3 工程和合同管理设计规范。采用靛蓝主色、深浅色语义资源、20 vp 常规留白、整卡入口和上下文主操作。使用仓库内现有工作台图标。
- 复用现有 OPC 登录、项目列表和排期接口，会话仅在内存中使用。通过工作台既有权限处理项目和排期可见范围。原生网络限制 HTTPS 根地址及同源会话，禁用重定向。财务角色的旧接口可能返回较广的账套响应，客户端只提取界面所需字段。

## 验证

| 检查 | 结果 |
| --- | --- |
| `node --test mobile/harmony/tests/*.test.mjs` | 11 通过、0 失败、0 跳过。其中 1 项通过真实独立 BIIN 服务与回环 HTTPS 网关，验证登录、项目查询、排期、证书校验和退出 |
| `npm run typecheck` 与鸿蒙共享模型严格 TypeScript 检查 | 通过 |
| `npm test`（PR #1 基线） | 362 通过、0 失败、0 跳过 |
| 上传设计规范的 `check_ui.py` | 3 个 ArkTS 文件，0 颜色缺项、0 提示 |
| DevEco / HarmonyOS API 26、HAP 签名、真机运行 | 当前 Cloud 缺少对应 DevEco、Hvigor、OHPM 和设备工具链，待补验 |

## 发布路径

开发源码、任务、提交和评审留在 GitHub。待正式发版授权及验收后，从已核对的 GitHub 提交生成源码包、签名鸿蒙包、发行清单和 SHA-256 校验文件，再依发布方式提供豆包 Work 需要的仓库链接或 ZIP 与发布 Markdown。Gitee 回读完成后，成员安装 Markdown 使用实际版本、下载入口与校验信息。用户提供的两份 3.5.2 Markdown 用于核对流程，现有版本、摘要和安装说明均属于相应旧版发行。

本次为研发分支交付，主线依旧通过 GitHub 管理。Gitee 同步、生产部署和正式分发均未执行。后续先核实名义包名与签名主体，完成 API 26 真机测试。自签 IP、首次开通、附件及写入功能另列验收范围。
