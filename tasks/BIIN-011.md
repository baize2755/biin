# BIIN-011｜东京测试工作台与多端联调

- 状态为 In Progress。东京实例已从用户的 Windows 通过公钥登录，测试子域已查到指定 IPv4。下一步是从这条 SSH 会话检查现有服务和端口，再执行独立工作台部署及公信 HTTPS 验收。Codex Cloud 没有到目标的独立 TCP 运维入口。
- 05 云端与发布主责，02 工作台、03 桌面、04 移动及 06 验证协同。源版本固定为 [GitHub 草稿 PR #3](https://github.com/baize2755/biin/pull/3) 的 `bb5d3fd524588e583b551457b025cc3890124ee2`，该工作台服务版本为 3.5.0。应用安装件、服务版本与生产发布分别验收。

## 实查与准备

- 用户控制台截图显示东京 Debian 13 x64，1 vCPU、1 GiB 内存及 25 GB 磁盘。目标主机实际架构、磁盘剩余、现有网站、监听范围、SSH 主机身份及备份仍待授权终端核对。工作台使用已跟踪的预构建前端与固定 Node 24.x，无须在目标机完整构建。
- 独立查询公共 DNS 的 NS、SOA 与 A/AAAA。域名的现行权威 DNS 为阿里云。首次查测试子域为 NXDOMAIN，Vultr 中的同名区域未被委派。用户在现行权威区新增 A 记录后独立复核，已多次取得正确 IPv4，TTL 600 秒。同期部分公共递归查询仍返回 NXDOMAIN，证书签发和实机前应等待目标网络稳定解析。
- 确认 Cloud 未配置 VPN，TCP 出站域名及 IP 范围皆为空，无法通过 Cloud SSH 到目标。浏览器侧无法打开 Vultr 控制台。对已允许的测试域名发出 HTTPS 查询，Cloud 代理返回 503 上游连接错误，未拿到测试工作台的 HTTPS 响应。
- 用户最初从 Windows 测试标准 SSH 收到 `Permission denied (publickey)`。Vultr 控制台确认 root 仅允许非密码方式、开启公钥认证且使用标准授权文件。用户通过控制台添加对应公钥后，Windows 的 SSH 登录回执显示已进入 Debian root shell。现有 SSH 登录策略保留，凭据与截图不入库。
- 对固定源码运行 `bash -n deploy/cloud/setup.sh`，以及 `node --test tests/cloud-gateway.test.mjs mobile/harmony/tests/server-contract.test.mjs`。8 项全部通过，含隔离 TLS、身份边界、移动端线索、增项与附件等真实回环服务契约。目标机尚未部署，测试账号和外部入口尚未开通。
- 已交付经过语法检查的私有《豆包Work-BIIN-Vultr测试部署.md》，可交由有权访问目标主机的环境执行。指定地址及访问凭据留在私下沟通。发布范围仅为独立测试服务。

## 验收门槛

1. 从实际终端复核目标实例与在用服务，以独立程序、测试账套和 HTTPS 入口运行。在 443 或其他标准安装端口有冲突时先核对保留原服务的替代配置。
2. 从设备所在网络确认测试 DNS、可信 TLS 及证书有效期，`/ledger/health` 和登录页可达，匿名业务接口拒绝访问，公网内部与运营路由屏蔽。
3. 管理员在私密终端领取一次性开通链接并设置测试账号。鸿蒙、Android、iOS 及 Windows、macOS 云端工作台使用同一测试入口，逐机记录登录、账套、文件、权限和业务回读。已通过的隔离测试不替代平台原生验收。[BIIN-010](BIIN-010.md)
