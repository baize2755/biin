# BIIN-009｜豆包伙伴安装提示词与 Gitee 源码同步

- 状态为 Accepted。Gitee 候选分支按用户提交的豆包回执验收。完整提交和 tree 与 GitHub 一致，Codex Cloud 的 Gitee 独立回读受出网限制。
- 05 发布主责，03 桌面与 06 验证协同。原基线为桌面草稿 PR #4 的 `b2ee6b1233bbb9ce7104886b129f2edf1dc1b38a`。
- 工作分支为 `docs/BIIN-009-doubao-handoff`。仅文档提交已快进到 `feat/BIIN-008-desktop-onboarding`，提交 `83e99d7ed4f0c50201deabe0eb88c9700126e269`，tree `54818e0a3295c68665b84928c8b5281de0e90f68`。[草稿 PR #4](https://github.com/baize2755/biin/pull/4)

## 两份交互说明

- **伙伴安装**。从原 3.5.2 成员 Markdown 梳理提问顺序。先区分新装、换机、升级和迁移，再确认单机还是共用云端、现有地址及账套。只有新建时问名称、启用月份、历史余额、管理员和可选 Logo。只有涉及新云端或入口切换时再问授权主机、地区、DNS、备案接入、证书或内网。已有账号沿用原凭据。验证后的域名保存于设备，后续重开自动连接。一次性链接与密码由本人私下输入。[伙伴安装提示词](https://github.com/baize2755/biin/blob/83e99d7ed4f0c50201deabe0eb88c9700126e269/docs/Doubao-Work.md)
- **发行方同步源码**。固定一个 GitHub 源分支和 Gitee 对应候选分支。可直接读取 GitHub，或使用 ZIP 内的 Git bundle 保留完全相同的提交。重复同步可回读复用。目标有分歧或权限不足则保留现状。原 3.5.2 发行模板及附件流程保留。[Gitee 同步模板](https://github.com/baize2755/biin/blob/83e99d7ed4f0c50201deabe0eb88c9700126e269/docs/Doubao-Gitee-Sync.md)

## 本次回执

- 同步目标为 `little-black-lt/biin` 的 `feat/BIIN-008-desktop-onboarding`。已交付带固定值的《豆包-Gitee-源码同步-83e99d7.md》、`BIIN-Gitee-83e99d7.zip` 及可直接转发的《OPC伙伴-豆包安装提示词.md》。
- ZIP 为 9,644,965 字节，SHA-256 `816fa44b8ba26787098babb896ef7bcb77ce09d7238e99ff2c17a97bd6897f5e`。ZIP 的 `source/` 逐个核对了 430 个跟踪文件的原字节与可执行位。包内 `biin.bundle` SHA-256 `d98745e319351618c0b821e8ca97b760001e65258b903cfd606c38111c54bdaf`。
- 对 GitHub 分支做了实际远端回读。隔离 Git 仓库验证 bundle 可恢复完整提交与 tree，模拟新增目标、已一致、快进、分歧拒绝及全新仓库回读。模拟环境的默认分支和标签保留。文档相对链接、Markdown 代码围栏及 `git diff --check` 均通过。此次仅改说明，无业务代码、接口、数据或构建变更。

## Gitee 同步验收

- 用户提交《BIIN-Gitee-83e99d7-同步回执.md》，文件 SHA-256 `f4b11fcb8025228a817ba46a2be919345ac328d97ed99b94d793b3a59da68e85`。回执记录豆包直接从 GitHub 取回固定提交，在 Gitee 新建约定分支，并从全新克隆核对 HEAD、tree 及 `docs/Doubao-Work.md`。[Gitee 候选分支](https://gitee.com/little-black-lt/biin/tree/feat/BIIN-008-desktop-onboarding)
- Codex 再次回读 GitHub 源分支，核对 Git 对象和本地交付 ZIP。回执中的完整提交 `83e99d7ed4f0c50201deabe0eb88c9700126e269`、tree `54818e0a3295c68665b84928c8b5281de0e90f68`、ZIP 及 bundle 摘要均匹配。已确认伙伴提示词存在于该 GitHub 提交。[GitHub 固定提交](https://github.com/baize2755/biin/commit/83e99d7ed4f0c50201deabe0eb88c9700126e269)
- Codex Cloud 对 Gitee 的 Git HTTPS 查询和分支页面请求均在出网代理 CONNECT 阶段收到 403。Gitee 的写入范围和新克隆回读以豆包回执为证。该回执记录 Gitee 默认分支、标签、发行与生产环境保持原状态。本工单验收范围为候选源码同步。
