# ChatGPT Work 执行稿｜东京测试站升级到 BIIN 3.6.0（886 修订）

## 执行任务

请使用我已授权的 GitHub 和东京 Vultr 运维连接，按本文件执行两套已投用测试服务的原地升级。先在对话里告知短暂停写的时间和影响范围，再按下述条件继续。由 ChatGPT Work 执行命令并完成验证。需要原管理员登录验收时，请让我在私密页面自行输入，回执记录实际验证结果。

| 目标 | 外部入口 | 本机应用 | 可停开单元 |
| --- | --- | --- | --- |
| 柏应中台 | 当前管理域和签名域共用 HTTPS 9443 | `127.0.0.1:8790` | `biin-net.service`、`biin-net-edge.service` |
| OPC 工作台 | 当前测试域 HTTPS 8443 | `127.0.0.1:8787` | `biin-opc.service`、`biin-opc-edge.service` |

持续保护原有 443 上的 Xray。全程保持其监听、进程、单元、证书和网络配置。只操作表中四个 BIIN 单元。保留原管理员、工作室成员及业务资料，沿用原数据目录、域名、签名根和 HTTPS 证书。沿用已有运维权限。升级不含正式发布、付费接口试用、自动续期改造或网络规则调整。

## 1. 固定 GitHub 版本并暂存

| 项目 | 固定值 |
| --- | --- |
| 仓库 | `https://github.com/baize2755/biin.git` |
| 分支 | `feat/BIIN-022-project-partnership` |
| 目标提交 | `2213e3e4301f74afe96c7054bdaa05c15058c096` |
| Git tree | `4128228fff858ba99837f6e16d81248f7a39aba2` |

该提交是包含企查查 886 的 3.6.0 候选。采用仓库已生成的 Web 资源，由两套服务的原 Node 运行时启动。请使用 GitHub 中这个固定提交，不从旧 ZIP、旧安装包或浮动分支头部署。[目标源码](https://github.com/baize2755/biin/tree/2213e3e4301f74afe96c7054bdaa05c15058c096)

在受控管理环境取源码。通过已有 GitHub 身份访问私有仓库，凭据留在授权客户端。已验证的提交可直接从该环境以受保护方式传给东京服务器。服务器无需安装 Git、npm 或 Node 新版本。以下包命令在 Linux 兼容 shell 执行，保持文件原始字节和 LF。

```bash
set -euo pipefail
umask 077
revision=2213e3e4301f74afe96c7054bdaa05c15058c096
expected_tree=4128228fff858ba99837f6e16d81248f7a39aba2
fetch_dir=$(mktemp -d)
git -C "$fetch_dir" init --quiet
git -C "$fetch_dir" fetch --no-tags   https://github.com/baize2755/biin.git feat/BIIN-022-project-partnership
git -C "$fetch_dir" merge-base --is-ancestor "$revision" FETCH_HEAD
test "$(git -C "$fetch_dir" rev-parse "${revision}^{tree}")" = "$expected_tree"
git -C "$fetch_dir" archive --format=tar --output="$fetch_dir/biin-3.6.0-886.tar" "$revision"   start.mjs tools cloud desktop network lib deploy/cloud/front.mjs   deploy/cloud/preflight.mjs deploy/cloud/setup.sh
(cd "$fetch_dir" && sha256sum biin-3.6.0-886.tar > biin-3.6.0-886.tar.sha256)
```

将归档和校验文件放到服务器 root 专用的暂存目录。从暂存目录执行 `sha256sum -c biin-3.6.0-886.tar.sha256`，检查 tar 仅包含上列相对路径下的普通文件和目录。解压到单独目录。为每套服务分别在对应 `/opt/biin-*` 下建立 root 管理的暂存目录，和原 `app` 同文件系统。将六项程序 `start.mjs tools cloud desktop network lib` 放在暂存的 `next-app/`，将 `front.mjs preflight.mjs setup.sh` 放在 `next-outer/`。目录 0755，程序普通文件 0644，外层 `setup.sh` 0700，属主 root。以每套服务的现有 Node 运行 `node --check` 检查 `cloud/server.mjs`、`network/operate.mjs`、`network/control.mjs`、`front.mjs`、`preflight.mjs`，对外层 `setup.sh` 执行 `bash -n`。生成包含两组目录的 SHA-256 文件清单，切换后校验。目标 `front.mjs` 依赖同一提交的 `preflight.mjs`。

## 2. 实机预检

- 对照东京历史回执。工作台记录为 `1a4f2fb3f7765c8e03fd4a9b74257e9af36cd1c5`，中台记录为 `8c3c7f22461b2da9f718861f638d6ad88ce2682e`。以服务器实查为准。核对实际程序路径、已有变更与升级记录。已运行目标提交的服务只做验收。若遇到无记录的版本或自定义单元、目录或监听，先私下核清并保存当前程序，再决定是否符合下述切换路径。[东京实机回执](https://github.com/baize2755/biin/blob/5a5e4758d2daab55958a6558f5d5f602c2da4549/tasks/BIIN-018-deployment-receipt.md)
- 检查 systemd 的 `FragmentPath`、`DropInPaths`、`User`、`WorkingDirectory`、`ExecStart`、`EnvironmentFiles`、活动和启用状态。标准布局中，应用是 `/opt/<实例>/start workspace` 或 `/opt/<实例>/start hub`，边缘是 `/opt/<实例>/node /opt/<实例>/front.mjs`。分别由实例和边缘用户运行。两套应用都使用 `/var/lib/<实例>/data` 的现有数据及 `/etc/<实例>/current/common` 的配置。只在私密终端核对实际路径，回执省略环境变量值和完整日志。
- 从 `/etc/biin-opc/current/origin`、`/etc/biin-net/current/origin` 和 `/etc/biin-net/current/admin-origin` 读取真实根地址。中台签名域须与原数据库 `config` 表内的 `origin` 一致。两个 9443 域名须不同且当前公信证书 SAN 覆盖两域。对 8443 和两个 9443 域名分别检查正常 TLS 连接、证书指纹和有效期。使用相应 `current/tls.crt` 与 `current/tls.key` 做本机配对验证。出现证书失败、端口与记录不符或单元残留，先明确原因再切换。使用已安装的 Node 24.x，最低 24.20，并确认能载入 `node:sqlite`。
- 核对工作台现有签名 OTA。用 `realpath -e /var/lib/biin-opc/data` 输出的路径字符串计算 SHA-256，取前 16 位，对应 `/var/lib/biin-opc/.BaiceVersions-<前16位>/active.json`。哈希输入不含换行。有指针时先根据实际运行版本安排兼容切换，保留指针和所有发行信任资料。
- 记录磁盘与备份介质可用容量。检查四个 BIIN 单元和回环端口，记录 443 Xray 的监听地址、PID、进程启动时间以及相应 unit 的 `MainPID`、`InvocationID`。可用 `ss -H -ltnp 'sport = :443'`，核对监听地址和进程字段，队列计数不用于判断服务变化。操作前留存基线，备份后、每套切换后和回滚后复查。确认本次窗口内没有其他 BIIN 发布、续期或运维操作。
- 先按第 5 节验证旧环境已有入口及权限，新增接口只在升级后测。维护前向使用者和测试伙伴说明暂停写入、变更管理权限、合伙与发布。若实际有其他工作室接入东京中台，也让它们暂停发起变更。核对原工作台已有的识别和导入任务，等待运行中的任务结束。对已排队且可能在启动后继续执行的识别，先与用户核对原任务状态，通过已有界面处理，保留任务和资料。

## 3. 停写、完整备份与验证

在同一个具备 sudo 的稳定服务器 shell 中持有部署锁，持续到切换成功或回滚完成。优先用已有可重连的运维会话。TLS 切换或续期脚本也使用部署锁，状态脚本如需使用应在取锁前运行。

```bash
umask 077
exec 9>/run/biin-deploy.lock
flock -n 9 || { printf '%s\n' '已有 BIIN 部署或续期任务，请等待完成。' >&2; exit 1; }
```

1. 先停两个 BIIN 边缘单元，再停两个应用单元。每个单元都确认已停止、`MainPID=0`，且没有其他进程写这两套数据。重新核对工作台 OTA 指针和 443 Xray。
2. 生成同一时点完整归档。包含两套 `/var/lib/biin-opc`、`/var/lib/biin-net`，两套 `/etc/biin-*` 的全部配置版本及符号链接，两套 `/opt/biin-*` 的现有程序和启动器，四个单元文件及实际存在的 drop-in。排除刚暂存的新程序目录。核查被引用的 Node、本实例证书续期配置等外部路径，记录实际路径和备份方式。只复制 BIIN 所用资料。使用 tar 保留属主、模式、ACL、扩展属性和链接。完整复制 SQLite 和同时存在的 WAL/SHM，以及时点一致的附件。若存在指向实例目录以外的真实数据链接，按其实际位置补备份。
3. 备份范围至少包括下表。直接整目录归档，保留已有密钥及不存在某些可选文件的事实，不生成替代值。

| 数据 | 核对位置 |
| --- | --- |
| OPC 账套和附件 | `/var/lib/biin-opc/data/data/filmledger.sqlite3` 和同层附件 |
| OPC 身份和设置 | `/var/lib/biin-opc/data` 里的 `bridge.secret`、已有的连接文件、模型设置、企业服务配置和发行信任资料 |
| 中台账套和发布身份 | `/var/lib/biin-net/data/baoying.sqlite3`，整个 `data/releases` 和已有 `data/providers.secret` |
| HTTPS 和单元 | 两套 `/etc/biin-*`、四个 BIIN 单元及实查引用文件 |

4. 归档放在 root 专用 `0700` 目录中，私密文件权限 `0600`。检查归档过程无读取错误。归档包含 SQLite 日志时，在副本中由 SQLite 处理，保留库和日志配套。使用现有获授权的加密异地备份渠道，校验本地归档和异地加密副本。把备份解密到权限受控的独立恢复目录进行实读验证。验证归档能完整解包、两个库能打开、程序和配置具备回退材料，核对关键文件与原文件一致。全量数据不传到聊天、GitHub 或临时公开地址。没有核验通过的完整备份，恢复原服务并结束此次切换。
5. 从停写后原库与隔离恢复副本用 SQLite 只读打开，要求 `PRAGMA integrity_check` 全部为 `ok`。保存升级前的基线到受控目录。OPC 比较整个 `agency_accounts` 行集合（含原身份、激活状态、密码摘要和权限，只输出比对结果）、`ledger_records`、`ledger_uploads`。中台比较 `by_admins`（含原凭据摘要和角色，只输出比对结果）、`members`、`orders`、既有发布与原签名根。私下核对原始附件、现存配置文件及密钥的完整性。该基线在首次人工登录和新业务写入前复查。

可用原 Node 执行以下只读完整性检查。将最后一个参数换成实际库路径，分别检查两个停写原库、解密恢复副本以及切换后两套库。报告仅收录返回的状态。

```bash
/opt/biin-opc/node --no-warnings --input-type=module - /var/lib/biin-opc/data/data/filmledger.sqlite3 <<'JS'
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync(process.argv[2], { readOnly: true });
try {
  const result = db.prepare('PRAGMA integrity_check').all();
  if (result.length !== 1 || result[0].integrity_check !== 'ok') process.exitCode = 1;
  else console.log('integrity_check OK');
} finally {
  db.close();
}
JS
```

## 4. 切换顺序

1. 两套都备份验证通过后，先切柏应中台。保持对应两个单元停止。在同一文件系统把现有 `/opt/biin-net/app` 重命名保存为原程序目录，将已验真的 `next-app` 移到其位置。先保留原外层 `front.mjs`、`preflight.mjs`、`setup.sh` 的逐文件副本，再用同盘重命名逐个部署同提交的文件。每次移动在私密维护日志记下进度及原路径。确认代码、网关和实机关键文件 SHA-256 与暂存清单相符。沿用原 `node`、`start`、`.biin-350`、systemd 配置和 `current` 证书配置。
2. 先启动 `biin-net.service`，确认回环健康后启动 `biin-net-edge.service`，完成中台验收，再对 OPC 按同一方法切换 `/opt/biin-opc/app` 及三份外层文件。先启动 `biin-opc.service`，再启动 `biin-opc-edge.service`，完成 OPC 验收。为每套启动预留不超过 90 秒的健康检查窗口，超时按第 6 节处理。
3. 这一版在原库按需建立预算、合伙和供应商相关表。保留所有历史数据和密钥。现行旧版脚本的 `install`、`hub-install` 用于首装，`switch`、`rollback`、`hub-renew` 修改 HTTPS 配置，`upgrade-hub-admin.sh` 和 `upgrade-hub-343.sh` 适用于旧版迁移。此次使用上面的程序切换路径。保留现有管理员帐号，禁止执行开通、重签、重置、初始化、重新配对、签名根变更或发布操作。
4. 任一步中断后先复核实际单元、现用程序清单、备份以及切换进度。按实际状态恢复或回滚。不要仅凭 SSH 断开或脚本退出码重复覆盖。保留旧程序目录和全量备份。回执中写明保留位置和恢复入口。

## 5. 验收并解除停写

先从服务器回环连接验证实际源站。测试 HTTPS 用域名作为 URL，`curl --noproxy '*' --resolve "<域名>:<原公网端口>:127.0.0.1"` 保持原 Host 和 SNI，然后从独立外网位置用正常 DNS 和 TLS 重测。连接失败先诊断，禁止使用 `-k`。需要输出时只记状态码和必要字段。

| 入口 | 检查 | 预期 |
| --- | --- | --- |
| OPC 回环和公网 | 回环 `GET /health`，公网 `GET /ledger/health` | 200，`ok:true`，`version:"3.6.0"` |
| OPC 登录 | `GET /ledger/access/` | 200，原账号登录入口 |
| OPC 匿名业务 | `GET /ledger/api/data` 及 `GET /ledger/auth/me` | 401 |
| OPC 匿名新业务 | 同源 `POST /ledger/api/opc/company`、`providers`、`budget`、`partnerships`，正文 `{}` | 401。请求带工作台根地址作为 Origin，使用 JSON |
| OPC 隔离 | `GET /admin/`、`GET /ledger/internal/summary`、`POST /ledger/internal/setup/reissue` | 404 |
| 中台回环 | `GET http://127.0.0.1:8790/health` | 200，`ok:true` |
| 中台管理域 | `GET /`、`GET /admin/`、`GET /admin/state`、`GET /admin/session` | 302、200、401、200 且 `needsSetup:false` |
| 中台管理域 | 同源匿名 `POST /admin/providers`，JSON `{}` | 401 |
| 9443 双域隔离 | 签名域 `GET /admin/` 与 `GET /admin/state`。管理域 `POST /v1/releases/list`、`/v1/partnerships`、`/v1/providers` | 均为 404 |
| 中台签名域 | 无 Cookie、Origin 或签名，`POST /v1/releases/list`、`/v1/partnerships`、`/v1/providers`，JSON `{}` | 401 |
| 实际安装内容 | 查两套已安装程序清单。比较公网 OPC `/ledger/app.js` 和管理域 `/admin/control-panel.mjs` 的 SHA-256 与 GitHub 对应文件 | 字节一致，区分所有同名 3.6.0 构建 |
| 主机与数据 | 四单元运行及原启用状态，原证书指纹与域名，内部 8787、8790 仅回环，两个原库完整性及账号、数据对照，443 Xray 和原基线复查 | 全部通过 |

在现有管理员能私密登录时，确认能看见原 OPC 项目、账务及附件和原中台成员、权限、历史记录。在 OPC 打开企业查询核对 886 菜单。在中台打开服务授权核对 886 独立选项。已接入的测试身份可仅调用签名的 `providers` 状态请求，或只读查询原网络状态。保存授权、付费企查查调用、测试写单和重新邀请均留给后续明确授权。实际登录或签名测试无法完成时，在回执分别标明待验收项。中台现有账号密码沿用原值，服务重启后中台会话需要重新登录。

## 6. 回滚

1. 若新程序无法启动、TLS／隔离不符、数据基线异常或 443 基线变化，停止继续切换和开放写入，保留备份和日志。优先恢复失败组件。若两套都已切换且要整体回到旧版，按 **先 OPC、后中台** 顺序回退。
2. 停止相应边缘和应用，确认已停写。先另存当前程序和数据快照，避免丢失已产生的新记录。在同盘将失败的 `app` 改名留存，把预留旧 `app` 移回原路径，同时恢复原三份外层脚本。若切换只完成一部分，以前面记录的移动状态逐项恢复。沿用原数据、配置、运行时、密钥及证书，再按应用、边缘顺序启动。对照旧版本重复回环、外网、SQLite、账号和 Xray 验收。
3. 保留数据库及配置，默认仅回滚程序与外层脚本。若已用新功能写入合伙或服务授权，旧版可能无法展示新增记录，保留数据并核查未完成操作。旧版兼容性或库完整性检查失败时，停止对该实例开放写入，在隔离目录使用已验证归档演练恢复。真正恢复到在线目录前，须核对升级后写入与原备份的差异并取得我的明确同意。不要拿旧库直接覆盖在线库。
4. 将实际回退结果和可继续使用的入口发给我。若程序回退也失败，留下现场和所有快照，报告具体阻塞，不转去重装或更改 Xray。

## 7. 脱敏回执

完成后报告两套服务各自的旧版本、实际安装提交和实机网关／页面校验结果，记录停写起止 UTC、HTTPS 入口、正常公网访问、认证隔离、SQLite 与原账号及数据比对、443 原进程比对、备份校验和解密恢复抽检、回退材料及可用状态。明确是否实际回滚、哪些测试还需要我本人完成。只交付结果和受控备份标识。请省去密码、密钥、签名材料、Cookie、开通链接、原始日志、数据库记录和客户资料。
