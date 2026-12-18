# BIIN-015｜Gitee 候选源码同步与 OPC 伙伴安装说明

- 状态 Review。已准备 GitHub 固定候选和豆包 Work 同步说明，待用户转交后核验 Gitee 回执。工作线 05 发布、03 桌面、04 鸿蒙及 06 复验。
- 用户确认 [BIIN-011](BIIN-011.md) 东京测试站由 ChatGPT Work 部署。已更正历史工单和项目状态。豆包 Work 负责本次 Gitee 同步和后续伙伴逐步安装的交接。
- 最新整合来源 [BIIN-014](BIIN-014.md) 为 `1a4f2fb3f7765c8e03fd4a9b74257e9af36cd1c5`，含鸿蒙 0.3.0 及新版首任管理员。上次已镜像的 [BIIN-009](BIIN-009.md) 为 `83e99d7ed4f0c50201deabe0eb88c9700126e269`，含已验收的桌面来源及安装文档。两者在独立候选分支整合。
- 整合提交为 `8248724e0e75dc0fcda653b5183204ba5c278597`，tree 为 `b28da3264dce3f6fdaa20aa9e908c7d3eed265a1`。GitHub 源分支与 Gitee 目标分支均为 `ops/BIIN-015-gitee-sync`。[GitHub 固定提交](https://github.com/baize2755/biin/commit/8248724e0e75dc0fcda653b5183204ba5c278597)

## 变更与交接

- 保留工作台裸域名输入、连接记忆、IPv4 指纹和柏应私有管理入口，协调新版首开会话与浏览器返回登录，原会话仍可在原浏览器的常规入口续办。业务服务及安装器版本号沿用现值。此候选不含 BIIN-010 的 Android、iOS 独立研发工作树。
- 伙伴步骤文件更新了首次使用方式、连接或安装、既有数据备份、首任管理员私密开通、域名切换、协作网络邀请及验收。历史 3.5.2 附件仍根据历史发行清单选择。[伙伴说明](https://github.com/baize2755/biin/blob/8248724e0e75dc0fcda653b5183204ba5c278597/docs/Doubao-Work.md)
- 直接同步模板支持固定提交与 tree 检查、单分支创建或普通快进、同版重跑及 Gitee 独立读取。豆包 Work 使用已获授权的 Git，不需要 ZIP。读取受阻时可另交付校验过的 Git bundle。[同步模板](https://github.com/baize2755/biin/blob/8248724e0e75dc0fcda653b5183204ba5c278597/docs/Doubao-Gitee-Sync.md)
- 交给用户的填值同步说明 `Doubao-Work-BIIN-015-Gitee-Sync.md` SHA-256 为 `b28e14ddbb4497fef6d03d08a6736ec9f965ebe7977d274324b0ee61729927f3`。伙伴说明 `Doubao-Work-OPC-Partner-Setup.md` 与上述 Git 文件逐字节一致，SHA-256 为 `55edb1703f3641f4d38c33886efd7019c2022f121024b8123793d6235515742c`。

## 验收记录与未结项

- Cloud 类型检查通过，`npm test` 373 项全部通过。6 个录入工作台浏览器流程及 1 个首开浏览器流程均通过，包括刷新续办、转到普通登录后恢复原开通会话。安装输入目录生成通过，涵盖云端版、本地版、柏应管理端。
- 鸿蒙可移植类型检查及 325 项测试通过，原生模块及隔离 HTTPS 契约 21 项通过，签名 OTA 回归通过。桌面原生安装件、系统签名与 DevEco 真机不在本轮验收范围。
- 使用两套隔离 Git 仓库及候选真实 Git 对象验证同步命令。新建并独立回读、重复同步无需写入、快进、分歧停止、默认分支保护、tree 故意不匹配停止六种分支均符合预期。既有默认分支、历史候选和模拟发行标签逐项保持原 SHA。
- 本轮仅普通推送 GitHub 候选与交接记录。Gitee 需在豆包 Work 成功回读后核实本记录的分支、提交、tree 与关键文档。未操作东京测试站、生产、发行附件或 OTA 通道。
