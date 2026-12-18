# BIIN-011｜东京测试工作台与多端联调

- 状态为 In Progress。东京测试工作台已部署，公网匿名验收通过。管理员已配置，待以同一测试账套完成各端真机联调。独立证书续期流程待配置。
- 05 云端与发布主责，02 工作台、03 桌面、04 移动及 06 验证协同。首装源版本固定为 [GitHub 草稿 PR #3](https://github.com/baize2755/biin/pull/3) 的 `bb5d3fd524588e583b551457b025cc3890124ee2`，该工作台服务版本为 3.5.0。应用安装件、服务版本与生产发布分别验收。

## 实查与准备

- 用户控制台截图显示东京 Debian 13 x64，1 vCPU、1 GiB 内存及 25 GB 磁盘。工作台使用已跟踪的预构建前端与固定 Node 24.x，无须在目标机完整构建。
- 独立查询公共 DNS 的 NS、SOA 与 A/AAAA。域名的现行权威 DNS 为阿里云。首次查测试子域为 NXDOMAIN，Vultr 中的同名区域未被委派。用户在现行权威区新增 A 记录后独立复核，已多次取得正确 IPv4，TTL 600 秒。同期部分公共递归查询仍返回 NXDOMAIN，证书签发和实机前应等待目标网络稳定解析。
- Cloud 无到目标的独立 TCP 运维入口，部署由可达目标的授权环境执行。部署前经 Cloud 对测试入口发起 HTTPS 查询时，代理返回 503 上游连接错误。
- 用户最初从 Windows 测试标准 SSH 收到 `Permission denied (publickey)`。Vultr 控制台确认 root 仅允许非密码方式、开启公钥认证且使用标准授权文件。用户通过控制台添加对应公钥后，Windows 的 SSH 登录回执显示已进入 Debian root shell。现有 SSH 登录策略保留，凭据与截图不入库。
- 用户 SSH 预检显示内存可用 559 MiB、交换空间总量约 2.3 GiB、磁盘可用 14 GiB。443 正由现有 Xray 使用，80、8443、8787 和 8790 在当时未见监听。未发现标准 BIIN 目录，git、Node、Certbot 尚未安装。选定 BIIN 网关 8443、内网工作台 8787，80 用于 Certbot 独立签发公信证书。保留 Xray 服务，签发依赖证书机构能从外网访问 80，测试设备需能访问 8443。
- 首装命令固定目标仓库提交，使用官方经 SHA-256 核验的 Node.js 24.20.0 x64 与独立 Certbot 配置目录。重新检查目标端口、DNS 与已存在的 BIIN 目录后执行。已在 Cloud 验证固定提交浅拉取、Bash 语法和官方 Node 摘要。Cloud 预部署的 8443 请求由代理返回上游超时，实机安装及公网证书回执待补。
- 多行粘贴受终端输入状态影响，新增 Vultr 网页控制台的单次下载入口。通用脚本在单独分支 `ops/BIIN-011-bootstrap`，固定脚本提交 `f1a0f56db7b921a952115dc235deb527db2eab14`，目标域名和 IPv4 由操作者在控制台声明。已验证 GitHub 原始下载逐字节相同、Bash 语法通过、四项参数错误安全停止。[控制台引导脚本](https://github.com/baize2755/biin/blob/f1a0f56db7b921a952115dc235deb527db2eab14/deploy/test.sh)
- 对固定源码运行 `bash -n deploy/cloud/setup.sh`，以及 `node --test tests/cloud-gateway.test.mjs mobile/harmony/tests/server-contract.test.mjs`。8 项全部通过，含隔离 TLS、身份边界、移动端线索、增项与附件等真实回环服务契约。
- 已私下交付并检查东京测试站部署说明。旧文件标题包含「豆包 Work」，实际执行环境以用户确认的 ChatGPT Work 为准。指定地址及访问凭据留在私下沟通。发布范围仅为独立测试服务。

## 实际部署与公网验收

- 用户确认东京测试站由 ChatGPT Work 完成部署。部署回执记录了 SSH 预检、首装、公信证书签发和服务开机自启。测试网关使用 8443，临时验证用的 80 已收回，443 上的原有 Xray 进程继续运行。回执注明源站 Let's Encrypt 证书有效期至 2027-03-18，独立证书目录暂未配置自动续期。
- Cloud 独立匿名复验了测试入口的 8 个路径。根地址 `302` 转至同源 `/ledger/`，`/ledger/health` 返回 `200`、`ok:true`、版本 `3.5.0`，`/ledger/access/` 返回 `200` 并包含账号、密码与登录脚本。`/ledger/auth/me`、`/ledger/api/data`、`/ledger/api/mobile` 均返回 `401`，`/admin/` 和 `/ledger/internal/summary` 均返回 `404`。
- Cloud 的 HTTPS 校验通过其网络代理进行，观测到代理的叶证书。源站证书有效期、服务自启、80 已收回和 Xray 运行情况依据部署回执。后续由能直连源站的设备实测证书链及各客户端。

## BIIN-014 升级回执

- 测试站现运行 `1a4f2fb3f7765c8e03fd4a9b74257e9af36cd1c5`。停写归档、SQLite 检查、原管理员和业务表行数对照、公网 HTTPS 与隔离均通过。2026-12-19 Cloud 再核对健康和登录 200、匿名数据 401、管理与内部路由 404。见 [实际验收](BIIN-018-deployment-receipt.md#1-工作台biin-011--biin-014)。

## 待办

1. 管理员已配置。后续由本人在各端完成真实登录并回执。
2. 鸿蒙、Android、iOS 及 Windows、macOS 云端版使用同一测试 HTTPS 入口，逐机记录登录、账套、文件、权限和业务回读。已通过的隔离测试不替代平台原生验收。[BIIN-010](BIIN-010.md)
3. 在证书到期前配置获准的续期验证流程，并将续签证书应用于 BIIN 测试网关。
