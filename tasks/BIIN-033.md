# BIIN-033 · 旧站安装空白服务器与整站搬家

**Merged**　产品负责人已授权合并与编写部署交接。旧站内的自动安装、身份核对、备份、校验和切换流程。 保留 .flbackup 和 .baice 的独立入口。未部署、未操作生产数据、未分发安装包或 OTA。由 ChatGPT Work 另行核对现场并按授权执行。

## 源码记录

- 原 main、develop 均为 `041deadf9d0a2a98a32c8a42b5974e94431963cf`。同一工作台需求分两次实现，任务分支 `feat/BIIN-032-workspace-wizard`，提交 `b79f116`、`5412b9f`、`168d8c8`、`636ff89`。[BIIN-032 原验收](https://github.com/baize2755/biin/blob/8fdf0d87c3fc9d0b807c8c9e203931eac5578cf4/tasks/BIIN-032.md) · [BIIN-033 原验收](https://github.com/baize2755/biin/blob/8fdf0d87c3fc9d0b807c8c9e203931eac5578cf4/tasks/BIIN-033.md)。
- [PR #13](https://github.com/baize2755/biin/pull/13) 经 develop 合并为 `7a98593f9da016a6a838e64517f857729aaf3ba0`。[PR #14](https://github.com/baize2755/biin/pull/14) 合入 [main](https://github.com/baize2755/biin/commit/8fdf0d87c3fc9d0b807c8c9e203931eac5578cf4)，已将 develop 快进至 `8fdf0d87c3fc9d0b807c8c9e203931eac5578cf4`。正式合并点与验收版本文件树同为 `487cce0a72b915cc863c102b563416a50e99f633`。保持 3.6.0 字段和历史标签原指向。不含移动端候选 #10。

## 合并复验

Linux、Node 24.22.3、Chromium，独立工作树。develop 的 npm ci、工作台构建、类型检查、图解一致性检查通过，重建无跟踪文件改动。6 项核心、2 项指南、5 项备份与迁移浏览器流程通过。与浏览器并行的第一轮全量测试中，模拟迁移临时服务启动时提前退出，534/535 通过，未确证退出原因。迁移专项单跑 10/10 通过，develop 独立重跑 535/535 通过。最终 main 再跑 535/535，无跳过，指南 60 页、58 篇、47 图。仅使用合成数据。

## 部署交接

[ChatGPT Work 执行单](../deploy/cloud/ChatGPT-Work-Tokyo-BIIN-033-OPC-Main.md) SHA-256 `b302cc194f24d068c62bbcab55f50bc15bfc7eee2a19e068d34eec1d59841226`。固定主线归档，程序 254 项，安装副本另验。八段 Bash 语法、从 GitHub 下载与离线包回读、两项清单、模拟暂存与防篡改、锁互斥及 SQLite 检查通过。以临时目录属主替代 root 模拟安装，原站有无 move-setup.sh 的两种文件切换与回退均逐项核对通过。临时 HTTPS 站点按两个访问模式各核验 27 条路径，主账号检查维护状态及 5 个只读 405。未在真实服务器上操作系统服务、外网 DNS、SSH、证书、域名或数据库。真实空机安装、证书签发与续期、切换需单独实机演练。

只更新指定独立工作台，先停写、备份、验证还原，再切换与验收。保留账号与数据、中台、现有网络、证书和其他服务。不得迁移、重置或导入。异常优先保护写入与旧数据，按执行单第 6 节回退。待脱敏上线回执。
