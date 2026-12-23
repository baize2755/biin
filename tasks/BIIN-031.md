# BIIN-031 · 导入片场账本与跨服务器账套搬迁

**Merged · 2026-12-23**　工作台、共享账套、运维和验收。产品负责人授权合入 develop、main 并提供给 ChatGPT Work 的升级说明。实际服务器升级待独立回执，未执行正式迁移。

## 源码与可复核证据

- 原基线 `48c046b1d122eb1633191bcd7606b40724c5dcd4`。分支 `feat/BIIN-031-filmledger-import` 含程序 `1ca9c7e`、验收 `bc0709a` 和[兼容修订 43f82f4](https://github.com/baize2755/biin/commit/43f82f4f7dc4b4940a3ea2f5172585ff81167612)。只包含 BIIN-031，不含 BIIN-030 移动客户端候选。
- [PR #11](https://github.com/baize2755/biin/pull/11) 合并至 develop，生成 `8ca7c3b6cfd6e3e58d4062d2f9ada91c9c13784c`。[PR #12](https://github.com/baize2755/biin/pull/12) 从 develop 合入 [main 041dead](https://github.com/baize2755/biin/commit/041deadf9d0a2a98a32c8a42b5974e94431963cf)。随后将 develop 快进同步。远端两分支均回读为 `041deadf9d0a2a98a32c8a42b5974e94431963cf`，文件树与验收提交相同，tree `774ad28ca3b250ac8748f77e54c27804b734532f`。
- 版本字段仍为 3.6.0，历史标签 `v3.6.0` 保留原指向。未打新发行标签、未分发 OTA、未同步 Gitee。[功能与合并前验收](https://github.com/baize2755/biin/blob/041deadf9d0a2a98a32c8a42b5974e94431963cf/tasks/BIIN-031.md) · [接口](https://github.com/baize2755/biin/blob/041deadf9d0a2a98a32c8a42b5974e94431963cf/docs/API_CONTRACT.md) · [操作说明](https://github.com/baize2755/biin/blob/041deadf9d0a2a98a32c8a42b5974e94431963cf/docs/备份恢复.md)
- 主账号在「公司与设置 → 工作台与备份 → 高级维护」检查旧版完整账套，确认后写入空白工作台。保留新站账号与显示名称，校验附件，保护原业务账套。加密收款资料以密文保留，旧服务器密钥不随账套移交。跨站只搬账套可用文件，整站切换仍需受控准备和安全配对。

## 主线复验

独立干净工作树，Linux、Node 24.22.3 和 Chromium。npm ci、工作台构建、类型检查、指南摘要通过，重建无跟踪文件差异。npm test 487 项通过，0 失败、0 跳过。6 个主浏览器流程、2 项指南浏览器测试、5 项专项通过，含两套隔离 HTTPS 实例 34 MiB 合成账套导入再导出、两版本机检查、旧版导出和维护。合并前另测 272 MiB 合成账套。指南共 8 章 57 篇、46 张图、59 页，第 57、58 页为迁移和导入。

## 东京交接

使用[ChatGPT Work 原地升级执行单](../deploy/cloud/ChatGPT-Work-Tokyo-BIIN-031-OPC-Main.md)，SHA-256 `225d34b53f166684ad86861adb008e26fa48d93fed90845acc1f9506f08a9033`。已从固定主线单独抓取归档，另生成可选离线程序包。程序共 240 项，摘要 `ce7e69427a2bf9d4e8abf738e0797978c19b65d7db17e1945df3ee4f779763e4`，中台 24 项运行依赖与上一版一致。只更新工作台，核实中台兼容性和 443 保护，要求完整备份和隔离恢复演练，禁止代办账套导入或服务器迁移。

执行单的 8 段 Bash 已做语法核对。独立验证 GitHub 归档及离线包，模拟安装清单、暂存、文件变更拒绝、锁互斥及合成 SQLite 库检查。在本机隔离 HTTPS 服务替换主机端口并信任测试证书，两个校验分支各 23 项通过。主账号只读检查登录和维护接口 200、两条导入接口 405。未连接东京服务器，未执行现场停写、备份、程序切换、公网验证或回退。取得脱敏执行回执后再更新。
