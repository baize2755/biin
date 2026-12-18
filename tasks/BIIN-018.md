# BIIN-018｜柏应中台 HTTPS 直连与首次开通

- 对应 BIIN-002。工作线 01、03、05、06。基线 `569ea950e1f1e07b77f80c8567cd31f00c53010e`，候选分支 `feat/BIIN-018-hub-onboarding`。
- 变更范围为中台管理网页、桌面连接、管理域名网关、部署升级与打包。为授权运维显式启用独立管理域名，保留现有签名协作源、工作台隔离与回环后端。只更新候选分支，不自动改线上实例。
- 验收要求为私密链接首次设置账号密码，刷新可继续，重新签发撤销旧链接和开通会话，已有主管理员不能重开，普通访问不允许抢注，客户端只保存地址，旧版私有安装不得被自动开放。

## 实现与交付

- 状态 Review。服务与客户端实现 `854d63f96ee2611c6e9bac3ad892c8aab93172ea`，加入原生构建后增加装包验证，[最终候选](https://github.com/baize2755/biin/tree/8c3c7f22461b2da9f718861f638d6ad88ce2682e) 为 `8c3c7f22461b2da9f718861f638d6ad88ce2682e`，Git tree `44ae0a8eace99a2a031ff37deca35ccbddd76ba4`。候选交付时没有新建 PR，未合入 main。后续测试部署见本页回执。继承鸿蒙 0.3.2 源码，未改变移动端。
- 运营中台 3.5.3 桌面候选使用专用 HTTPS 管理域名。只记住验证通过的管理地址，旧回环连接需改填一次管理域名。原工作台和服务业务版本不变。管理入口与伙伴的签名根地址使用不同主机名、同一 TLS 端口及覆盖两者的证书，网关核对 Host 和 SNI，后端 8790 仍仅监听回环。未指定管理域名的旧实例保持原有访问范围。
- 新装采用 `init-db`，无初始凭证日志。授权人员在私密交互终端使用 `hub-entry`。已开通只返回普通登录页。首次通过界面设置账号密码，启用后登录。链接兑换为短时、主机限定、Secure、HttpOnly、SameSite=Strict 的 Cookie。服务端沿用原表的摘要与到期时间，不增加列、不保存明文。重新签发同时撤销旧链接与旧会话。受邀账号与密码恢复不允许改名。
- [部署 Agent 指南](https://github.com/baize2755/biin/blob/8c3c7f22461b2da9f718861f638d6ad88ce2682e/deploy/cloud/ChatGPT-Work-Hub.md) 仅适用于中台。现有标准 3.5.0 且已有公信签名域名的实例按 [检查、备份、启用和回退](https://github.com/baize2755/biin/blob/8c3c7f22461b2da9f718861f638d6ad88ce2682e/deploy/cloud/HUB-ADMIN.md) 操作。保留原根地址、数据库、成员和签名密钥。仅回环、原始双服务、自定义代理或 systemd 不自动升级。不能覆盖 OPC 实例。切换后需重新登录，旧开通链接应重签。

## 验收

- Node.js 24.22.3。类型检查通过，`npm test` 为 382 项通过、0 失败、0 跳过。相对 BIIN-017 的 373 项增加 2 项网关、2 项旧安装升级回退演练、5 项开通回归。覆盖过期重发、并发兑换与提交、重复初始化、密码恢复、旧管理员和成员邀请保留、角色、错误证书与跨域请求。仅临时合成数据。升级脚本的 systemd、续证及部分主机检查使用模拟环境。
- 系统 Chromium 的 `npm run test:hub:browser` 完成真实隔离 HTTPS 双域首开、刷新、登录和协作域签名接入。`node tests/control-browser.cjs` 的运营概览、成员权限、协作单、版本表单、账号、审计、窄屏和退出重登通过。OPC 首次开通与 6 个票据浏览器流程通过。
- [GitHub 原生打包与验证](https://github.com/baize2755/biin/actions/runs/50297593104) 两项成功。Windows Server 2022 运行 MSI 当前用户安装、包内 Node 启动连接页面及卸载。macOS 15 通过系统 pkgutil 展开、通用二进制与运行时校验、包内 Node 启动连接页面。两端核验连接源码与 Git 一致。构建脚本和工作流保留在候选分支，Actions 附件保留 14 天，预计 2027-01-01 12:43 UTC 到期。以下摘要针对解压得到的文件。
- [Windows x64 MSI](https://github.com/baize2755/biin/actions/runs/50297593104/artifacts/17227097506) 的 SHA-256 为 `549e84711f4f141d4a0a83a760b110112cb8d0f2659c6e8cbcc5f7e9dc427040`。[macOS 通用 PKG](https://github.com/baize2755/biin/actions/runs/50297593104/artifacts/17227352888) 的 SHA-256 为 `312b7edcb3fc409845c2e6a91bff8151f407e6bb4732a2daffd78065b11b3f1c`。均未作发行签名或公证。原生 CI 通过。Windows 10/11 图形托盘、macOS Installer、Gatekeeper 及实体机仍待验收。目标测试服务器通过后续实际部署验收。
- 服务端归档 `BIIN-Hub-Server-8c3c7f2.zip` 的 SHA-256 为 `e073d04c2af9cb13a830429435916591c745cbc8c969041283128d85cff8d44f`。177 个文件与固定提交逐项核对通过。从解压目录验证空库初始化和私密交互终端重新签发。另有 Windows 便携测试包和本地交叉构建的 macOS 候选包，均与 Actions 原生安装包独立核算。

## 实际测试环境回执

- 独立测试中台实际运行 `8c3c7f22461b2da9f718861f638d6ad88ce2682e`，仓库 tree 与运行关键文件 blob 均核对匹配。加密异地备份完成隔离恢复校验，原数据库、管理员及签名根保留。公网双域 TLS 与 8 项边界检查通过，管理员已配置。参见 [原始部署记录](BIIN-018-deployment-receipt.md#2-中台biin-018) 与 [后续验收](BIIN-019.md)。
