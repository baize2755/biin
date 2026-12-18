# BIIN-011｜东京测试工作台与多端联调

- 状态为 In Progress。东京实例已从用户的 Windows 通过公钥登录，测试子域已查到指定 IPv4。读回主机预检，选定独立 8443 入口和 80 临时证书验证，待通过这条 SSH 会话执行部署和 HTTPS 验收。Codex Cloud 没有到目标的独立 TCP 运维入口。
- 05 云端与发布主责，02 工作台、03 桌面、04 移动及 06 验证协同。源版本固定为 [GitHub 草稿 PR #3](https://github.com/baize2755/biin/pull/3) 的 `bb5d3fd524588e583b551457b025cc3890124ee2`，该工作台服务版本为 3.5.0。应用安装件、服务版本与生产发布分别验收。

## 实查与准备

- 用户控制台截图显示东京 Debian 13 x64，1 vCPU、1 GiB 内存及 25 GB 磁盘。目标主机实际架构、磁盘剩余、现有网站、监听范围、SSH 主机身份及备份仍待授权终端核对。工作台使用已跟踪的预构建前端与固定 Node 24.x，无须在目标机完整构建。
- 独立查询公共 DNS 的 NS、SOA 与 A/AAAA。域名的现行权威 DNS 为阿里云。首次查测试子域为 NXDOMAIN，Vultr 中的同名区域未被委派。用户在现行权威区新增 A 记录后独立复核，已多次取得正确 IPv4，TTL 600 秒。同期部分公共递归查询仍返回 NXDOMAIN，证书签发和实机前应等待目标网络稳定解析。
- 确认 Cloud 未配置 VPN，TCP 出站域名及 IP 范围皆为空，无法通过 Cloud SSH 到目标。浏览器侧无法打开 Vultr 控制台。对已允许的测试域名发出 HTTPS 查询，Cloud 代理返回 503 上游连接错误，未拿到测试工作台的 HTTPS 响应。
- 用户最初从 Windows 测试标准 SSH 收到 `Permission denied (publickey)`。Vultr 控制台确认 root 仅允许非密码方式、开启公钥认证且使用标准授权文件。用户通过控制台添加对应公钥后，Windows 的 SSH 登录回执显示已进入 Debian root shell。现有 SSH 登录策略保留，凭据与截图不入库。
- 用户 SSH 预检显示内存可用 559 MiB、交换空间总量约 2.3 GiB、磁盘可用 14 GiB。443 正由现有 Xray 使用，80、8443、8787 和 8790 在当时未见监听。未发现标准 BIIN 目录，git、Node、Certbot 尚未安装。选定 BIIN 网关 8443、内网工作台 8787，80 用于 Certbot 独立签发公信证书。保留 Xray 服务，签发依赖证书机构能从外网访问 80，测试设备需能访问 8443。
- 首装命令固定目标仓库提交，使用官方经 SHA-256 核验的 Node.js 24.20.0 x64 与独立 Certbot 配置目录。重新检查目标端口、DNS 与已存在的 BIIN 目录后执行。已在 Cloud 验证固定提交浅拉取、Bash 语法和官方 Node 摘要。Cloud 预部署的 8443 请求由代理返回上游超时，实机安装及公网证书回执待补。
- 多行粘贴受终端输入状态影响，新增 Vultr 网页控制台的单次下载入口。通用脚本在单独分支 `ops/BIIN-011-bootstrap`，固定脚本提交 `f1a0f56db7b921a952115dc235deb527db2eab14`，目标域名和 IPv4 由操作者在控制台声明。已验证 GitHub 原始下载逐字节相同、Bash 语法通过、四项参数错误安全停止。服务器还未返回安装结果。[控制台引导脚本](https://github.com/baize2755/biin/blob/f1a0f56db7b921a952115dc235deb527db2eab14/deploy/test.sh)
- 对固定源码运行 `bash -n deploy/cloud/setup.sh`，以及 `node --test tests/cloud-gateway.test.mjs mobile/harmony/tests/server-contract.test.mjs`。8 项全部通过，含隔离 TLS、身份边界、移动端线索、增项与附件等真实回环服务契约。目标机尚未部署，测试账号和外部入口尚未开通。
- 已交付经过语法检查的私有《豆包Work-BIIN-Vultr测试部署.md》，可交由有权访问目标主机的环境执行。指定地址及访问凭据留在私下沟通。发布范围仅为独立测试服务。

## 验收门槛

1. 从实际终端复核目标实例与在用服务，以独立程序、测试账套和 HTTPS 入口运行。在 443 或其他标准安装端口有冲突时先核对保留原服务的替代配置。
2. 从设备所在网络确认测试 DNS、可信 TLS 及证书有效期，`/ledger/health` 和登录页可达，匿名业务接口拒绝访问，公网内部与运营路由屏蔽。
3. 管理员在私密终端领取一次性开通链接并设置测试账号。鸿蒙、Android、iOS 及 Windows、macOS 云端工作台使用同一测试入口，逐机记录登录、账套、文件、权限和业务回读。已通过的隔离测试不替代平台原生验收。[BIIN-010](BIIN-010.md)
