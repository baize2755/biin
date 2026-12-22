# 数据库、文件归属和迁移基线

依据 v3.5.2 源码内 `desktop/schema.sql`、`desktop/store.mjs`、`cloud/server.mjs`、`network/hub.mjs`、`network/control.mjs` 以及相关业务模块。线上路径、数据量/版本未核验。

## BIIN-024 研发增量 · 协作资金

中台在原 SQLite 增建 `joint_finance`（每份合作的约定、申请、版本与收付款记录）、`joint_evidence`（主动共享的材料字节）和 `joint_bank_refs`（付款方与回单摘要联合唯一）。沿用 receipts、events 及合伙版本控制，确认成本时同步合伙分摊摘要。原有费用、历史余额和本地附件不批量迁入。对公账号、业务单据和备份均须按敏感资料管理。

本方项目映射保存在工作室受保护的连接资料中。凭证经本地 saveOps 确认，关联写入 ledger_audit。备份需完整覆盖各实例数据库及其边车、附件、密钥、配置和程序，停写后在隔离目录还原核验。回退前检查是否已有新收支、上传或入账。若已写入，先保全新数据并保持停写，禁止用不识别新分摊的版本结算。禁止随程序回退删表或用旧库覆盖。

## 工作台账套

每个 OPC 单独部署/数据目录，Node SQLite 本地存储；不是共享多租户财务数据库。通过 `cloud/server.mjs` 启动时 `initializeStore(path.join(root,'data'))`，`root` 由 LEDGER_DATA_DIR 或默认路径决定。`desktop/store.mjs` 的 LocalStore 使用 `filmledger.sqlite3` 与同目录的 `attachments/`，启用 WAL、synchronous FULL、busy_timeout 5000、foreign_keys。首次设置 PRAGMA user_version=1；不识别的 schema version 不直接打开。

核心表（schema.sql）：

| 表 | 归属 |
|---|---|
| ledger_records | owner + id 主键，kind，data JSON 文本，updated；主要业务记录容器，项目/流水/客户等不全是独立 SQL 表 |
| ledger_meta | owner 级 revision 与 token |
| ledger_sequences | owner 级 project 顺序号 |
| ledger_audit | 变更操作、before/after、时间、record_id；敏感 |
| ledger_uploads | 附件 id、owner、name、mime、size、object_key、at |

业务模块另有建表与升级：
- `cloud/agency-accounts.mjs`：agency_accounts、agency_account_activations、agency_account_sessions、agency_account_attempts、agency_account_audit；含项目分派/角色/权限；不能把账号视作可跨账套全局管理身份。
- `cloud/drive.mjs`：drive_files、drive_folders、drive_shares、drive_order_shares；引用识别与限制另见 `cloud/drive-refs.mjs`、`drive-library.mjs`，已引用附件不能通过“清空回收站”绕过保护。
- `cloud/website.mjs`：agency_website、agency_brand（Logo、revision）。公开资料仅在发布/分享规则下可见。
- 项目、凭证、报销、任务等业务服务动态使用存储或表；修改前检索实际读写点与数据形状，不凭表名猜字段。

敏感独立文件：`opc-connection.bin`、`opc-budget.bin`（`cloud/opc-network.mjs`）、`workspace-plan.json`（`cloud/workspace-ai.mjs`）、`release-trust.json`（`cloud/updates.mjs`）等均位于 root；此外存在桥接材料、日志、附件、备份和证书配置。禁止复制这些真实文件到 Git、工单、聊天或演示包。

## 柏应网络账套

`network/hub.mjs` openHub 独立数据库 `baoying.sqlite3` 使用网络数据目录；基础表 config、members、invites、orders、cost_originals、events、receipts、nonces。`network/control.mjs` 另有 by_permissions、by_reservations、by_admins 等表。

网络库记录成员及委托协议、授权共享、事件等网络数据，并非各工作室的记账系统；无权读取工作台内部私有数据库。服务器/备份管理员可能看到实际已上传的协作/文件/财务分享内容，不能承诺中台承载数据端到端加密。已领取邀请、密钥、运营角色、历史协作必须按原协议恢复或解除，不因升级随意换号重置。

`network/releases.mjs` 把发行签名私钥、catalog.json、发布文件保存在 releases 目录，数据恢复不能只恢复 SQLite 而丢掉签名状态。发行密钥不能进入公共代码仓库或发给 OPC。

## 变更和数据保护

1. 修改前确认客户端/服务/数据库三种版本、实际文件路径和数据归属。以测试数据创建独立目录；所有开发测试禁止读写真实账套。
2. schema 迁移要显式版本、事务、幂等、保留项目号/合同历史/审计/附件引用、列清字段映射。采用结构变化还是 JSON 记录变化均须验证旧账套升级和兼容边界，不能通过清空数据库消除冲突。
3. 备份先停写或使用已验证的一致性机制。需覆盖账套目录整个内容、配置、附件、授权连接与发布信任；中台含签名私钥和发布目录。分别加密备份，记录校验摘要，在隔离目录试恢复并观察登录、关键余额、项目、附件、角色和历史委托。
4. 工作台内置 .flbackup（desktop/backup.mjs、cloud/server.mjs）与网络 CLI backup 范围不同。后者仅网络数据库，发行目录需另备；两者均不能直接代替生产整机配置备份。不得把备份文件放进源码发行物。
5. 生产迁移仅在已获准的维护窗口执行；指定回退条件与版本；涉及不可逆写入时优先采用完整验证副本和停写计划，避免旧代码读取新版结构。禁止开发任务对生产直接运行新安装、reset-admin、数据库覆盖。
6. 自动化覆盖：`tests/offline-storage.test.mjs`、`tests/ledger.test.mjs`、`tests/project-addons.test.mjs`、`tests/agency-accounts.test.mjs`、`tests/drive-refs.test.mjs`、`tests/network.test.mjs`、`tests/release-e2e.mjs`、`tests/safecopy.test.mjs`。仅写文档不能代表这些测试已运行。

详细备份操作参考 `docs/备份恢复.md`、`deploy/cloud/README.md` 和 `docs/柏应运营中台.md`。
