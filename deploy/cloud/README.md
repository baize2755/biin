# 3.5.2 发行版 · 3.5.0 独立工作台与柏应中台服务部署

每个工作室独立选择本地或云端。纯本地版在自己的电脑安装，无须运行本目录的脚本。已经有云端工作台的成员只需安装对应系统的云端客户端，填写工作室的 HTTPS 地址并登录。每家普通 OPC 只安装一个工作台。仅运营方另行建立柏应中台。

## 部署前检查

请使用经过来源和 SHA-256 核验的 3.5.2 发行版预构建源码（工作台/柏应服务 3.5.0）。在专用 Linux 主机上解压到独立、可信、不可由其他用户改写的目录。不要将业务备份、私钥、个人配置或旧版目录混入安装源。以下命令在发布包根目录运行。文档中的 IP 和域名都是示例。

- 使用 Bash 4.4+、systemd、GNU 工具、OpenSSL 1.1.1+、curl、系统 CA 信任库、iproute2 和 Node.js 24.20 或更高的 24.x。Node.js 及其各级路径须由 root 管理，位于 /usr 或 /opt。找不到 node 时可在命令末尾追加 `--node /opt/node/bin/node`。
- 核对工作室名称、是否有自有 Logo、是否仅本机运行或跨设备，以及账套启用月份。通用工作台使用中性名称，Logo 可在部署后设置。新管理员账号默认 `admin`，由本人在开通页填写账号与 12–128 位、同时含英文字母和数字的独立密码。不要把密码、SSH 私钥、激活链接、豆包 API Key 或发布私钥发进聊天、工单和代码仓库。
- 先确认部署地区、域名备案和证书情况。中国大陆服务器使用域名前，核实该域名的备案及接入要求。IP 内测不替代备案。若尚未准备好，可以使用仅限本人或可信团队的 IP 内测，或选择本地版。对外开放前另行确认适用要求。
- 对外网关会监听全部 IPv4 接口。先在云安全组与主机防火墙限制入口来源。确认公网 HTTPS 端口空闲，服务器 8787、8790、数据库、管理面板和 SSH 管理端口不向无关来源开放。脚本不修改 DNS、云安全组和防火墙。已有网站占用 443 时选择独立的端口，切勿停掉其他服务。

```bash
sudo bash deploy/cloud/setup.sh check
```

检查已有服务和数据目录。发现同一角色已安装、旧版或部分安装残留时，先核对原部署，禁止重复首装。3.5.0 已内置 HTTPS 入口支持。`configure.mjs` 仅供 3.4.3 历史构建，不要对本版运行。

## 普通工作室首次安装

以下两条只选一条。第一条为内网 IP 内测。第二条为已完成备案和 DNS 解析、具备公信证书的域名。服务器经确认位于中国大陆以外时可用 `--outside-mainland` 替换 `--icp-confirmed`。完整证书链 PEM 的首张须为服务器叶证书。配套私钥须能由服务无人值守读取，原件仅限授权管理员。

```bash
sudo bash deploy/cloud/setup.sh install https://10.0.1.10:8443
sudo bash deploy/cloud/setup.sh install https://studio.example.org --cert /etc/ssl/studio/fullchain.pem --key /etc/ssl/studio/privkey.pem --icp-confirmed
```

这会创建禁止交互登录的 biin-opc 和 biin-opc-edge 账户，并安装两个同名 systemd 单元。工作台仅监听 127.0.0.1:8787。TLS 网关只转发工作台路径，屏蔽内部接口和管理路由。工作台数据和已安装 OTA 保存在 /var/lib/biin-opc，程序在 /opt/biin-opc，证书与配置在 /etc/biin-opc。

```bash
sudo bash /opt/biin-opc/setup.sh status
```

1. `status` 输出 HTTPS 根地址、叶证书 SHA-256 和到期日。它验证本机回连，不代表其他电脑已可访问。IP 内测使用独立的自签证书，有效期 365 天。通过独立可信的管理员通道核对指纹。交接必须返还经核对的实际 HTTPS 地址、64 位叶证书 SHA-256 及到期日。可在可信服务器管理终端执行 `sudo openssl x509 -in /etc/biin-opc/current/tls.crt -noout -fingerprint -sha256`；去掉冒号、忽略大小写后应与 status 输出一致。既有部署先确认实际证书路径再计算，绝不新生成证书来替代未找到的指纹。自签 IP 连接时在客户端展开「自签 IP 证书」填写；公信域名通常不用手填，依然核验系统信任链。不能把 SHA-256 安装器摘要、SSH 主机密钥指纹或 OTA 签名字段填在该处。浏览器默认不信任此类证书，请用支持指纹校验的专用客户端。不要关闭 TLS 校验。
2. 由工作室负责人按下节完成首位管理员开通。需要时在客户端填本机显示备注，再从「公司与设置 → 企业 Logo」选择授权图片，核对侧栏及门户显示。
3. 从授权网络用另一台电脑验证登录、账套和附件，确认匿名访问 `/ledger/api/data` 被拒绝、`/admin/` 与 `/ledger/internal/summary` 不可访问。客户端仅连接输入的工作台。跨工作室协作再按需要粘贴受邀的柏应网络邀请。
4. 配置定期加密异地备份，实际恢复验证后再承载业务。停写备份应包含整个 /var/lib/biin-opc 和 /etc/biin-opc，包括 bridge.secret、已信任的发布源和托管附件。切勿只复制单个 SQLite 文件。主机快照与备份含敏感数据，不得上传至公开仓库。

## 首位管理员开通

工作室负责人在已授权的服务器上打开仅自己可见的交互式 SSH 终端。由本人运行以下命令，直接使用终端显示的地址。普通部署和状态查询只输出常规连接信息。请关闭终端录制与屏幕共享，避免把链接带入日志、聊天、自动化输出、连接文件或工单。

```bash
sudo bash /opt/biin-opc/setup.sh entry
```

1. 将包含 `/ledger/access/#setup=` 的完整链接粘贴到 Windows 或 macOS 云端客户端的工作台地址栏，或者在可信 HTTPS 域名的浏览器打开完整链接。自签 IPv4 使用支持证书指纹校验的客户端。普通登录地址上的「首次开通」提供领取指引。
2. 链接签发后有效 30 分钟且只可兑换一次。页面清除地址中的凭据片段，并通过 15 分钟的短时开通会话继续填写。直接访问 HTTPS 工作台时，浏览器使用设置了 `Secure`、`HttpOnly` 与 `SameSite=Strict` 的专用 Cookie。同一窗口刷新后可以继续开通，需要重新输入表单内容。请在该窗口中填写工作室名、账套启用月份、管理员账号和密码并完成开通。
3. 链接过期、被提前使用或开通会话失效时，负责人可在开通完成前再次运行 `entry`。每次调用会原子签发新链接，同时作废此前链接与已兑换的开通会话，无需重启服务。已有正式账户的工作台会拒绝领取首位管理员链接，成员继续通过原账号登录或在收到邀请后使用成员入驻流程。

旧版本的 `startup.log`、历史终端记录或备份可能含曾打印的开通链接。将这些资料按凭据保管。领取使用当前脚本签发的链接。安装助手可核对普通入口、证书和服务状态，并在这一步交还操作权。请由工作室负责人亲自领取链接、填写密码和提交开通。

## 工作台从 IP 切换到域名

先核对 DNS、备案、公信证书链、来源范围和授权终端。告知成员短暂停写，做好完整备份，再切换。命令会保留上一次配置，短暂重启工作台和网关，失败时尝试恢复原入口。不会重建账套。

```bash
sudo bash /opt/biin-opc/setup.sh switch https://studio.example.org --cert /etc/ssl/studio/fullchain.pem --key /etc/ssl/studio/privkey.pem --icp-confirmed
sudo bash /opt/biin-opc/setup.sh status
```

成员在客户端更改连接地址并重新登录，核对原数据与权限。重新生成仍使用中的对外链接，验证后收回旧端口。需要退回上一份仍有效的配置时执行 `sudo bash /opt/biin-opc/setup.sh rollback`。此命令只回退 HTTPS 配置，不回退数据。

证书不会从原路径自动续载。公信证书续签后以相同域名再次执行 switch。IP 模式执行 switch 和原 IP 会生成新的密钥与指纹，必须通知所有客户端重新核验。请在到期前安排更新。

## 柏应运营方

普通工作室无需执行。首次须选定稳定的网络根地址，成员邀请和签名均依赖它。仅单机管理或同服务器内网使用可选第一条。跨工作室协作选第二条，独立公信域名须解析到合适的对外地址并能从目标工作室访问。不要先创建回环网络再自行改库切域名。

```bash
sudo bash deploy/cloud/setup.sh hub-install
sudo bash deploy/cloud/setup.sh hub-install https://network.example.org:9443 --cert /etc/ssl/network/fullchain.pem --key /etc/ssl/network/privkey.pem --icp-confirmed
```

柏应使用 biin-net 服务，私有管理入口始终位于服务器 127.0.0.1:8790。第二种方式另装 biin-net-edge，公网网关仅放行明确定义的签名 API 请求。管理员从授权设备建立私有隧道并保持在线，核对 SSH 主机身份后连接。

```bash
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:8790:127.0.0.1:8790 user@server
```

在另一个私密服务器终端执行以下命令。首次激活链接限时 30 分钟。重复领取会替换上一次未使用的激活凭证。后续在柏应管理端点击「使用已建立的本机私有隧道」并连接 `http://127.0.0.1:8790/admin/`，使用独立运营账号。这个 SSH 隧道中的 HTTP 地址不需要工作台的 TLS SHA-256 输入；隧道建立时须独立核实 SSH 主机身份，保持终端连接。部署方交接说明必须含实际 SSH 访问方式、可信 SSH 主机公钥指纹、私有管理地址、服务状况，并注明 TLS pin 不适用。普通成员不接收此管理员配置。不得重新初始化或重置既有管理员密码。

```bash
sudo bash /opt/biin-net/setup.sh hub-status
sudo bash /opt/biin-net/setup.sh hub-entry
```

公信证书续签使用 `hub-renew`，与 hub-install 的域名、端口及证书参数保持对应。中台签名网络根地址不可直接更改。备份 /var/lib/biin-net 整个目录及 /etc/biin-net，特别是 releases/ 下的私钥、目录与包。发布工作台 OTA 前，管理员核对安装包来源和版本，成员再核对签名指纹。桌面安装包与工作台 OTA 为不同渠道。

## 已有 3.4.3 双服务升级

原始 `biin-hub` 与 `biin-baice` 双服务切勿执行新装。以下专用工具只升级原始回环柏应中台，保留原管理员、网络号码、工作台、中台数据库和发布密钥。不会直接更改柏策 HTTPS 网关、原工作台服务或防火墙。自定义路径、单元、域名网络及其他版本须先单独评审。

1. 先核对发布来源和管理权限，执行预检。确认从其它节点隔离业务写入、停止版本发布、预留完整副本空间。加密异地备份 /var/lib/biin、/opt/biin、相关 systemd 单元及旧 HTTPS 配置，验证可恢复后安排维护。
2. 执行 apply。工具在停写后复制并逐文件比对中台目录，检查 SQLite、一致的回环网络地址与旧签名、发布包摘要。通过 systemd 附加配置切换独立程序目录。保留原配置和副本，新服务健康检查失败时尝试回到原代码，不自动覆盖业务数据。
3. 在原 SSH 隧道或管理员客户端登录，检查成员和协作单、发布签名指纹与版本渠道。确认成功后再发布。工作台通过已信任的原网络升级至 3.5.0 的 .bup。尚未关联网络的工作台需先私下接收邀请并核对发布源。绑定本机回环的原网络只适用于可达同一个回环端口的部署，不能将回环邀请直接发到其他服务器。
4. 需要退回旧中台代码时，仍须停写、备份。仅在尚未发布新平台或采用新格式时执行 rollback。脚本会拒绝带有不兼容渠道的降级，包括已撤回但仍列在目录中的版本。此时保留新版，单独制定恢复方案，不删除渠道、私钥或数据。自动停止后请先核验维护目录和单元状态，再决定后续动作。

```bash
sudo bash deploy/cloud/upgrade-hub-343.sh check
sudo bash deploy/cloud/upgrade-hub-343.sh apply --maintenance-confirmed
# 仅在符合回退条件且确有需要时执行
sudo bash deploy/cloud/upgrade-hub-343.sh rollback --maintenance-confirmed
```

首次上线前应在相同 Linux 发行版和 systemd 版本的隔离主机完成安装、恢复、切换和重启演练。可先执行 `node --test tests/cloud-gateway.test.mjs` 测试地址校验、管理隔离、管理员激活和 HTTPS 反代。最后一项需要 OpenSSL。不要把任何激活链接和私钥放到测试记录。
