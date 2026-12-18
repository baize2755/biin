# BIIN 部署与运维（开发基线）

> 2026-12-17 初始化规范；本文不是部署回执，不执行服务器变更。现有正式运行服务、数据、账户、证书、网络身份一律保留。

## 1. 版本及环境

| 组件 | 3.5.2 源码包实际版本 | 说明 |
|---|---|---|
| 独立工作台业务服务 | 3.5.0 | `package.json`、`lib/ledger.mjs`；前端预构建产物在 `cloud/public` 等目录 |
| 柏应网络服务 / 管理页面 | 3.5.0 | `network/`；普通 OPC 不需要部署自己的柏应 |
| Windows/macOS 云端、本地、管理客户端 | 3.5.2 | `install/` 下相应安装及连接工具，云端运行数据不在客户端 |
| 工作台 OTA | 3.5.0 | `Baice-3.5.0.bup`，不等于桌面客户端升级或中台更新 |
| 鸿蒙/Android/iOS | 仅具备发布渠道 | 此包未交付三端原生程序；旧片场账本鸿蒙不等同于 BIIN 移动端 |

分为开发、隔离集成测试、生产三个环境。开发/测试数据仅用虚构材料；不要借生产库做联调。生产状态须从经授权的管理终端只读核对，不能由本地版本推断。历史信息：已有原始 `biin-baice`、`biin-hub`、`biin-gateway` 的独立部署；工作台经 HTTPS、运营中台通过私有 SSH 隧道。现有服务未在本轮重新登录或变更，实际版本和路径需另行核实。勿将原始部署当作新装以下通用脚本的同名服务。

## 2. 环境和开发启动

使用 Node.js 24.20.x 或更高 24.x 补丁，内置 `node:sqlite`；开发依赖使用锁文件。仅运行已编译的工作台不需要安装开发依赖。需要改 UI 时运行 `npm ci --ignore-scripts`、`npm run build:workspace`、`npm run typecheck`。不要以默认真实数据路径运行开发实例。

PowerShell 中设置当前会话的**全新、独立测试目录**及空闲端口后启动：

```powershell
node --version
node -e "require('node:sqlite')"
$env:LEDGER_DATA_DIR = Join-Path $env:TEMP ('biin-demo-' + [guid]::NewGuid().ToString('N'))
$env:LEDGER_PORT = '18887'
node start.mjs --no-open
```

跑源码环境时，常规启动输出只包含登录地址。由授权测试人员在另一个私密交互终端运行 `node tools/setup-entry.mjs --data-dir "<该实例的实际数据目录>" --port 18887`，直接使用终端展示的链接。服务继续使用原进程，端口和数据目录与该测试实例相同。请把开通链接留在私密终端和工作台页面。

不同工作台使用独立数据目录与端口；不要提交 `dev-data/`、运行配置、业务数据或凭据。在仓库外设置测试数据更佳。`start.cmd` 等默认路径可能指向用户原账套；本地安装版数据位于 `~/BiinLocal/Workspace`，源码运行默认 `~/BaiceData`；柏应默认 `~/BaoyingNetwork`。不启动工作台第二个实例写同一个目录。网络内测初始化详见《运营与部署.md》及《柏应运营中台.md》，单独设置 BAOYING_DATA_DIR、BAOYING_PORT、BAOYING_ORIGIN（按新建的回环测试网络地址），不能拿正式邀请做测试。

## 3. 新 OPC 云端部署（仅新实例）

现有实现见 `deploy/cloud/README.md`、`deploy/cloud/setup.sh`。Linux 需 Bash 4.4+、systemd、OpenSSL、curl、iproute2、Node.js 24.20+ 内置 SQLite；程序及 Node 的路径受 root 保护，服务进程不使用 root。先确认部署方授权、地区/备案、DNS、合法证书、HTTPS 端口、安全组、独立账户及数据目录。域名在中国大陆对外提供服务前需另行核实实际备案与接入要求；IP 暂时内测不是备案的替代途径。以下为文档中的示例地址，禁止直接用于线上。

```bash
sudo bash deploy/cloud/setup.sh check
# 已核实准备好的新服务，二选一；须获明确部署授权
sudo bash deploy/cloud/setup.sh install https://10.0.1.10:8443
sudo bash deploy/cloud/setup.sh install https://studio.example.org --cert /etc/ssl/studio/fullchain.pem --key /etc/ssl/studio/privkey.pem --icp-confirmed
sudo bash /opt/biin-opc/setup.sh status
```

新普通 OPC 安装服务 `biin-opc`、`biin-opc-edge`；程序 `/opt/biin-opc`、数据 `/var/lib/biin-opc`、配置证书 `/etc/biin-opc`；内部 127.0.0.1:8787。安全组和防火墙不由脚本修改，网关会监听 IPv4。先检查原端口与安全边界，不能停用已有其他网站或开放内部数据库/管理接口。

由工作室负责人在私密交互终端亲自运行 `sudo bash /opt/biin-opc/setup.sh entry`，在工作台页面填写真实工作室名、启用月份、账号和密码。每次重新领用会作废此前的链接与开通会话。操作细节见 [首位管理员开通](../deploy/cloud/README.md#首位管理员开通)。安装云端客户端选择本工作室 HTTPS 地址；自签 IP 需独立可信渠道确认 TLS 叶证书完整 SHA-256 和到期日。公信域名应使用标准信任链。数据留在云端，其他电脑安装客户端并登录同一实例即可；本地版没有云服务器则全部业务数据本机隔离运行。云端/本地账套迁移不是自动完成，先独立验收导入。

### 新柏应运营方（普通成员不执行）

新网络根地址必须稳定，签名、网络身份和六位号与所属网络相关。`hub-install`、`hub-status`、`hub-entry` 流程见 `deploy/cloud/README.md`。仅运营方的新部署生成 `biin-net`（私有 127.0.0.1:8790），可选 `biin-net-edge` 仅对外提供经过限制的签名接口。从授权设备核对 SSH 主机身份后建立私有管理隧道。不可把 `/admin/`、激活路由、内部端口或运营账户开放给成员。已有原始网络不能随便改根地址或重新初始化；回环邀请不能用于异地工作台，异地协作需单独设计和验证稳定网络根地址/迁移。直接 HTTPS 管理入口是待开发/待安全验收事项，不是已上线承诺。

## 4. 现有系统升级、域名切换和回滚

- 明确生产维护窗口、影响范围、当前程序/数据路径、目标版本、哈希、可用空间、备份回执及恢复验证；由产品负责人批准，再进行变更。不同实例逐一执行，不自动向所有 OPC 推送。先预演；停写后备份一致的程序、账套、附件、配置、公私钥及系统服务配置；单独保护密钥。数据目录备份不能只复制一个 SQLite 文件。
- 对原始 `biin-baice`/`biin-hub` 兼容升级，仓库有 `deploy/cloud/upgrade-hub-343.sh check`，`apply --maintenance-confirmed` 与 `rollback --maintenance-confirmed` **仅针对脚本声明适用的 3.4.3 原始回环中台**。不代表所有现有部署可直接使用，且不替换工作台。新渠道发布后降级可能不兼容，不能强行回退。已有服务先评审，禁止重跑首装脚本覆盖。
- `sudo bash /opt/biin-opc/setup.sh switch https://studio.example.org --cert ... --key ... --icp-confirmed` 仅适用上述新式 OPC 部署且所有前提完成。`rollback` 回退的是 HTTPS 配置，不是业务数据。原始柏应网络根地址迁移另起方案。证书续签后需按部署方式重新载入；自签 IP 轮换证书后必须重新核对 pin。
- 工作台 OTA 独立于网络服务与桌面安装器，见《RELEASE_PROCESS.md》《升级发布.md》。工作台自动更新失败保留现场及上一版本；数据写入后不能假定程序回滚即可恢复数据。
- 工作台提供 `backup.cmd`/`restore.cmd` 与 `node tools/safecopy.mjs verify <备份文件>`（本人在私密终端输密码）。加密 `.baice` 备份非旧版 `.flbackup`，不得混用。恢复至全新独立目录，抽查客户、余额、合同、项目、外部报销与原附件，再获得批准后切换。柏应单独备份网络 DB、完整 releases、签名密钥及配置，恢复验收需重新检查权限撤销与发布身份。
- 上线后按本轮验收清单只读确认 HTTPS/证书、授权设备跨端登录、业务数据、附件、匿名拒绝、管理员与成员隔离、版本号及服务自启。检查失败暂停写入，不自发重置管理员、修改证书、任意开放端口或清理历史数据。

## 5. 运维交接记录（模板）

填写环境别名、服务名与版本、程序提交、维护窗口、状态/健康检查、备份与再恢复检验、实际访问方式、授权范围、证书有效期、回滚路径及负责人。生产 IP、连接凭据、真实 pin、一次性链接、密钥、个人资料与详细运维记录只保存在受保护的独立运维档案，公开仓库只留环境别名和非敏感结论。不得把工作台 TLS pin、SSH 主机身份指纹、安装包 SHA-256 及发布公钥指纹混淆。
