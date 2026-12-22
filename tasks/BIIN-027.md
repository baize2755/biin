# BIIN-027 · 后台备份与受控换机

状态 **Merged**。[PR #8](https://github.com/baize2755/biin/pull/8) 合并到 [`9910d15`](https://github.com/baize2755/biin/commit/9910d1598a6abfe6c86e0f149612bf8182031a3f)，`main` 与 `develop` 均已核对。 详见 [BIIN-028](BIIN-028.md) 和 [东京升级稿](../deploy/cloud/ChatGPT-Work-Tokyo-BIIN-027-Guide-Main.md)。负责工作线 02 OPC、03 桌面、05 运维、06 验收，总控协调。基线 `origin/develop` @ `983651e220def0dee0f0879e539d1986fd7ef9fa`。独立分支 `feat/BIIN-027-backup-migration`，程序提交 [bb8c614](https://github.com/baize2755/biin/commit/bb8c6144ed17e46380f8c6046d4fa4942f880953)。继续沿用 3.6.0 版本字段，未发布新版本。见[用户和运维指引](https://github.com/baize2755/biin/blob/27cd1448ddf7aa3a9b6310051b2dc89209711662/deploy/cloud/ChatGPT-Work-BIIN-027-Backup-Migration.md)。

## 变更提案与结果

- 原账务导出会等待同步打包和整包缓冲。保留原 `.flbackup` 与旧 API 的兼容，新增后台生成、进度和下载。`/ledger/api/backup/export` 和 `/ledger/api/backup/download` 复核权限与任务所属，网页临时文件有效 15 分钟。离线桌面版使用本机保存对话框。旧格式未加密，只用于账务记录、操作记录和凭证附件。
- 主账号在公司与设置生成整套 `.baice`。工作线程固定 SQLite 已提交快照，配置另存，流式加密大文件，复核原件、读回并验证。复用原加密格式和离线 CLI。排除历史备份和临时文件。新增 `/ledger/api/maintenance` 和绑定主账号、任务 ID 的下载接口，校验登录密码、来源及权限。支持重复下载、范围请求，校验后临时保留 1 小时，过期禁新请求，传输完成清理。备份密码不写日志、地址或任务状态。服务重启不续跑。生成、下载和恢复分别验收。
- 高级维护默认折叠。标准 Linux 独立工作台在同程序、同 HTTPS 地址、无目标账套且经运维预配对的情况下，通过独立 SSH 通道先传云盘与附件。预传期可工作，主账号再次确认才停源站，重核空间、最终文件清单和摘要，传送最新数据库及差异，验证 SQLite 与发起账号，清理目标登录会话。原数据和账号保留。提交前失败尝试恢复，提交后状态不明保持旧站停写，人工核实唯一写入端。禁止覆盖、双写、网页接收服务器密码及选择任意远端命令。
- `deploy/cloud/setup.sh prepare-target` 仅预置新目标，增加启动保护。未变更数据库业务结构、财务口径、中台 API 或协作协议。域名、证书、系统配置、外部存储、历史归档、柏应中台和 Xray 单独管理。线上业务数据、备份和运维密钥均不入库。

## 验收证据

使用 Linux、Node 24.22.3、Chromium 和隔离合成数据。`npm run build:workspace`、`npm run typecheck`、`npm test` 449 通过、0 失败、0 跳过。相对 3.6.0 的 434 项增加 15 项。`BROWSER_EXECUTABLE=/usr/bin/chromium npm run test:browser` 原 6 流程通过，0 页面错误。两个 shell 入口均通过 `bash -n`。

```bash
BROWSER_EXECUTABLE=/usr/bin/chromium BIIN_TEST_LARGE_BACKUP=1 \
  node --test --test-concurrency=1 tests/maintenance-browser.mjs \
  tests/desktop-backup-browser.mjs tests/ledger-export-browser.mjs
```

- 上述 3 个浏览器专项通过，含 HTTPS、刷新、原登录、桌面连接层和新目录恢复。最后一次 512 MiB 合成文件从点击重试至可下载 7.44 秒、下载完成 11.68 秒、恢复完成 15.11 秒。均为本机回环累计时间，不能外推公网表现。
- 验证 WAL 中已提交数据、备份后继续记账、云盘和财务附件、配置解密、弱密码、越权、过期、并发、断点下载、容量不足、原件缺失和改变。迁移覆盖预同步期间的增删改、旧会话失效、目标冲突、构建不一致、校验失败、发起人不匹配、接管回执丢失、非特权双进程。另以临时回环 SSH 强制命令传输 16 MiB 合成文件，核实修改与原账号登录，启停通过隔离回调模拟。
- 真实两机 systemd、真实域名和证书切换、断电恢复、独立运维安全复核、Windows/macOS 安装和设备验收仍待执行。正式切换前按指引核对可恢复备份、可接受停机窗口、唯一写入端及回退。用户授权随指南合入主线。尚未操作线上服务器、迁移或发布。

[指南集成前的 GitHub 任务分支提交](https://github.com/baize2755/biin/tree/27cd1448ddf7aa3a9b6310051b2dc89209711662) 为 `27cd1448ddf7aa3a9b6310051b2dc89209711662`，含使用指引。已用远端引用核对。交接分支只记录状态与验收。
