# ChatGPT Work 执行稿｜BIIN-023 东京测试站升级 · 项目自动评估与企业核查

## 执行任务

请使用我已授权的 GitHub 和东京 Vultr 运维连接，按本文件执行东京测试站的原地升级。先只读核对两个实例，备份和回滚准备就绪后再切换程序。请在停写前告知预计维护时间和影响范围。由 ChatGPT Work 执行命令并完成验证。需要原管理员登录验收时，请让我在私密页面自行输入，回执记录实际验证结果。

| 目标 | 外部入口 | 本机应用 | 可停开单元 |
| --- | --- | --- | --- |
| 柏应中台 | 当前管理域和签名域共用 HTTPS 9443 | `127.0.0.1:8790` | `biin-net.service`、`biin-net-edge.service` |
| OPC 工作台 | 当前测试域 HTTPS 8443 | `127.0.0.1:8787` | `biin-opc.service`、`biin-opc-edge.service` |

持续保护原有 443 上的 Xray。全程保持其监听、进程、单元、证书和网络配置。只对确需切换的实例操作表中对应单元。机器、地址或各服务的映射关系与现有授权记录不一致时，请暂停并向我报告差异。禁止重启主机、操作 Xray 或监听 80、443，禁止更改 DNS、安全组、防火墙、反代、TLS 和续期计划。保留原管理员、工作室成员及业务资料，沿用原数据目录、域名、签名根和 HTTPS 证书。沿用已有运维权限。升级不含正式发布、付费接口试用、自动续期改造或网络规则调整。

## 1. 固定 GitHub 版本并暂存

| 项目 | 固定值 |
| --- | --- |
| 仓库 | `https://github.com/baize2755/biin.git` |
| 分支 | `feat/BIIN-023-project-autoplan` |
| 目标提交 | `e8ed362ff6619856df2dfd3d63775656d9a7d116` |
| Git tree | `62402db5192bc55985b597f7e95835e538cbfea3` |

本次仍为 **3.6.0 研发候选**，仅看版本号无法区分 BIIN-022 和 BIIN-023。目标是 OPC 立项后自动进入 AI 队列、项目卡片重评、企业核查入口和参考单价更新，并核对中台服务与网关兼容。采用仓库已生成的 Web 资源，由两套服务的原 Node 运行时启动。请使用 GitHub 中这个固定提交，不从旧 ZIP、旧安装包或浮动分支头部署。[目标源码](https://github.com/baize2755/biin/tree/e8ed362ff6619856df2dfd3d63775656d9a7d116)

若缺少既有授权连接、备份目的地或可靠的回滚条件，请在停服前报告阻塞，保留原站运行。请勿要求用户把私钥、令牌或密码贴进聊天。

在受控管理环境取源码。通过已有 GitHub 身份访问私有仓库，凭据留在授权客户端。已验证的提交可直接从该环境以受保护方式传给东京服务器。服务器无需安装 Git、npm 或 Node 新版本。以下打包命令在 Linux 的 Bash 执行，保持文件原始字节和 LF。

```bash
set -euo pipefail
umask 077
revision=e8ed362ff6619856df2dfd3d63775656d9a7d116
expected_tree=62402db5192bc55985b597f7e95835e538cbfea3
fetch_dir=$(mktemp -d)
git -C "$fetch_dir" init --quiet
git -C "$fetch_dir" fetch --no-tags https://github.com/baize2755/biin.git feat/BIIN-023-project-autoplan
git -C "$fetch_dir" merge-base --is-ancestor "$revision" FETCH_HEAD
test "$(git -C "$fetch_dir" rev-parse "${revision}^{tree}")" = "$expected_tree"
git -C "$fetch_dir" archive --format=tar --output="$fetch_dir/biin-023.tar" "$revision" \
  start.mjs tools cloud desktop network lib \
  deploy/cloud/front.mjs deploy/cloud/preflight.mjs deploy/cloud/setup.sh
(cd "$fetch_dir" && sha256sum biin-023.tar > biin-023.tar.sha256)
```

将归档和校验文件经已核验 SSH 主机身份的通道交给服务器 root 专用暂存目录。执行 `sha256sum -c biin-023.tar.sha256`，再和管理环境独立记录的散列核对。确认 tar 仅包含上列相对路径及父目录，无绝对路径、越界、链接、设备、凭据、私有配置或数据库文件。解压到空目录，保留这份未改动的源文件作为校验基准。

把以下函数定义在受控 Bash 会话。参数是解压根目录或现有安装根目录。仅比较程序与三份外层脚本。每份清单都写入权限受控的独立文件并检查命令退出状态，失败或缺文件时禁止将两个不完整清单判为一致。

```bash
biin_program_manifest() (
  set -euo pipefail
  cd -- "$1" || exit 1
  case "$2" in
    source) app=. outer=deploy/cloud ;;
    installed) app=app outer=. ;;
    *) exit 2 ;;
  esac
  test -d "$app" && test ! -L "$app" || exit 1
  (
    cd -- "$app" || exit 1
    bad=$(find . ! -type d ! -type f -print -quit) || exit 1
    test -z "$bad" || exit 1
    parts=(start.mjs tools cloud desktop network lib)
    if [[ "$2" == installed ]]; then parts=(.); fi
    find "${parts[@]}" -type f -print0 |
      sed -z 's|^\./||' | LC_ALL=C sort -z | xargs -0 -r sha256sum --
  ) || exit 1
  (
    cd -- "$outer" || exit 1
    for f in front.mjs preflight.mjs setup.sh; do
      test -f "$f" && test ! -L "$f" || exit 1
      sha256sum -- "$f" || exit 1
    done
  )
)
```

先执行 `biin_program_manifest "$source_root" source` 生成目标清单，变量示意请换成实际受控路径。分别用 `biin_program_manifest /opt/biin-opc installed` 和 `biin_program_manifest /opt/biin-net installed` 为当前实例生成清单。用 `cmp` 比对整份文件。核对 GitHub 归档中的 `cloud/project-assessment.mjs`、`cloud/assessment-queue.mjs`、`cloud/server.mjs`、`cloud/public/app.js`、`cloud/public/style.css`、`network/control-panel.mjs` 均非空。若需人工检查差异，仅在私密终端查看。发现定制文件先保留和核实，禁止无记录地删除或覆盖。

本次提交的静态资源 SHA-256 如下。暂存和公网验收各核一次。

| GitHub 文件 | SHA-256 |
| --- | --- |
| `cloud/public/app.js` | `ca246a8da55b0b27c517112782643549984dd7e075167cc6ca8fa22cdc17037a` |
| `cloud/public/style.css` | `fc5d4799d5bf00ea35dc34ce8fd97fb36716d936a8001c8ba99e006b0fd67cac` |
| `network/control-panel.mjs` | `21abd52f831f41de3d0d94472d3ae283c0e33c9792f18a817c3cb1ef7a27903f` |

## 2. 实机预检与切换范围

- 对照东京历史回执。本执行稿包含上一轮改动，无需先执行 BIIN-022 手册。若已执行上一轮升级，两个实例可能运行 BIIN-022 的 `2213e3e4301f74afe96c7054bdaa05c15058c096`。更早的工作台记录为 `1a4f2fb3f7765c8e03fd4a9b74257e9af36cd1c5`，中台记录为 `8c3c7f22461b2da9f718861f638d6ad88ce2682e`。以服务器实查为准。核对实际程序路径、已有变更与升级记录。已运行目标提交且清单完全一致的服务只做验收。若遇到无记录的版本或自定义单元、目录或监听，先私下核清并保存当前程序，再决定是否符合下述切换路径。[东京实机回执](https://github.com/baize2755/biin/blob/5a5e4758d2daab55958a6558f5d5f602c2da4549/tasks/BIIN-018-deployment-receipt.md)
- 检查 systemd 的 `FragmentPath`、`DropInPaths`、`User`、`WorkingDirectory`、`ExecStart`、`EnvironmentFiles`、活动和启用状态。标准布局中，应用是 `/opt/<实例>/start workspace` 或 `/opt/<实例>/start hub`，边缘是 `/opt/<实例>/node /opt/<实例>/front.mjs`。分别由实例和边缘用户运行。两套应用都使用 `/var/lib/<实例>/data` 的现有数据及 `/etc/<实例>/current/common` 的配置。只在私密终端核对实际路径，回执省略环境变量值和完整日志。
- 从 `/etc/biin-opc/current/origin`、`/etc/biin-net/current/origin` 和 `/etc/biin-net/current/admin-origin` 读取真实根地址。中台签名域须与原数据库 `config` 表内的 `origin` 一致。两个 9443 域名须不同且当前公信证书 SAN 覆盖两域。对 8443 和两个 9443 域名分别检查正常 TLS 连接、证书指纹和有效期。使用相应 `current/tls.crt` 与 `current/tls.key` 做本机配对验证。出现证书失败、端口与记录不符或单元残留，先明确原因再切换。使用已安装的 Node 24.x，最低 24.20，并确认能载入 `node:sqlite`。
- 核对工作台现有签名 OTA。用 `realpath -e /var/lib/biin-opc/data` 输出的路径字符串计算 SHA-256，取前 16 位，对应 `/var/lib/biin-opc/.BaiceVersions-<前16位>/active.json`。哈希输入不含换行。如有指针，核对其签名版本和实际加载路径。若 OTA 高于目标版本、无法确认实际代码或会造成降级，停止切换并报告。保留版本指针、缓存和所有发行信任资料。
- 记录磁盘与备份介质可用容量。检查四个 BIIN 单元和回环端口，记录 443 Xray 的监听地址、PID、进程启动时间以及相应 unit 的 `MainPID`、`InvocationID`。可用 `ss -H -ltnp 'sport = :443'`，核对监听地址和进程字段，队列计数不用于判断服务变化。操作前留存基线，备份后、每套切换后和回滚后复查。确认本次窗口内没有其他 BIIN 发布、续期或运维操作。
- 先按第 5 节验证旧环境已有入口及权限，旧版本按原健康版本和静态文件校验值检查。新增接口只在升级后测。若有变更，维护前在本对话告知我需暂停业务写入、管理变更、合伙和发布。确认没有来自其他工作室的持续写入，不向伙伴对外发信。核对工作台 AI 队列及识别、导入、云盘、协作和发布任务。等待已排队和运行中的任务完成。重启可能中断任务，请勿强行取消、清理或重新提交。

### 选择最小切换范围

- 双端清单、启动路径、运行内容均与目标一致时，只做第 5 节验收和第 7 节回执，跳过停服、文件替换和重启。单端已一致时，将该实例标记为「仅核验」，保留运行，核对原有已验证备份。只有缺少安全备份时才先通过既有在线一致性快照渠道备份，禁止直接复制运行中的 SQLite 主文件。只对需要变更的实例执行后面的停服备份与切换。
- 对需要切换的实例，在其 `/opt/biin-*` 下建立唯一 root 管理的暂存目录，和在用 `app` 同文件系统。六项程序 `start.mjs tools cloud desktop network lib` 放在暂存的 `app/`，三项 `front.mjs preflight.mjs setup.sh` 放在暂存根目录。目录 0755，普通文件 0644，外层 `setup.sh` 0700，属主 root。用实例原 Node 的 `--check` 核对 `app/cloud/server.mjs`、`app/cloud/project-assessment.mjs`、`app/cloud/assessment-queue.mjs`、`app/network/operate.mjs`、`app/network/control.mjs`、`front.mjs`、`preflight.mjs`，对 `setup.sh` 运行 `bash -n`。以暂存根目录和 `installed` 模式生成清单，必须与目标清单完全一致。
- 在停服前确认可以完成备份、异地加密保存和恢复演练，记录原程序清单、回退路径及原服务状态。任何预检失败先保留旧服务，禁止转入首装。

## 3. 停写、完整备份与验证

在同一个服务器 root Bash 会话中持有部署锁，持续到切换成功或回滚完成。优先用已有可重连的运维会话。状态脚本如需使用应在取锁前运行。避开现有续期窗口。仓库续期工具还使用各实例的独立锁，以下按续期锁、部署锁顺序取得。若获取失败，请退出本次专用 shell，原单元保持运行。

```bash
umask 077
exec 7>/run/biin-opc-certbot-renew.lock || exit 1
flock -n 7 || exit 1
exec 8>/run/biin-net-certbot-renew.lock || exit 1
flock -n 8 || exit 1
exec 9>/run/biin-deploy.lock || exit 1
flock -n 9 || { printf '%s\n' '已有 BIIN 部署或续期任务，请等待完成。' >&2; exit 1; }
```

1. 锁内重新比对程序清单和进程状态，若预检后发生变化则停止。对切换范围内的实例先停边缘单元，再停应用单元。两套都要切换时先停两侧边缘，再停应用。先记下停止清单，若未开始换程序就出现异常，按应用、边缘顺序恢复本次停止的原单元。每个单元都确认已停止、`MainPID=0`，且没有其他进程写入受影响数据。重新核对工作台 OTA 指针和 443 Xray。
2. 为停写范围生成同一时点完整归档。下述清单按实例选取，两端都需切换时包含两套 `/var/lib/biin-opc`、`/var/lib/biin-net`，两套 `/etc/biin-*` 的全部配置版本及符号链接，两套 `/opt/biin-*` 的现有程序和启动器，四个单元文件及实际存在的 drop-in。排除刚暂存的新程序目录。核查被引用的 Node、本实例证书续期配置等外部路径，记录实际路径和备份方式。只复制 BIIN 所用资料。使用 tar 保留属主、模式、ACL、扩展属性和链接。完整复制 SQLite 和同时存在的 WAL/SHM，以及时点一致的附件。若存在指向实例目录以外的真实数据链接，按其实际位置补备份。
3. 备份范围至少包括下表。直接整目录归档，保留已有密钥及不存在某些可选文件的事实，不生成替代值。

| 数据 | 核对位置 |
| --- | --- |
| OPC 账套和附件 | `/var/lib/biin-opc/data/data/filmledger.sqlite3` 和同层附件 |
| OPC 身份和设置 | `/var/lib/biin-opc/data` 里的 `bridge.secret`、已有的连接文件、加密的 `assistant-tasks/` 目录、模型设置、企业服务配置和发行信任资料，以及同级上层 OTA 缓存 |
| 中台账套和发布身份 | `/var/lib/biin-net/data/baoying.sqlite3`，整个 `data/releases` 和已有 `data/providers.secret` |
| HTTPS 和单元 | 两套 `/etc/biin-*`、四个 BIIN 单元及实查引用文件 |

4. 归档放在 root 专用 `0700` 目录中，私密文件权限 `0600`。检查归档过程无读取错误。归档包含 SQLite 日志时，在副本中由 SQLite 处理，保留库和日志配套。使用现有获授权、具有完整性保护的加密异地备份渠道，校验本地归档和异地加密副本。实际取回异地副本，解密到权限受控的独立恢复目录，验证认证标签和解密后归档的 SHA-256。验证归档能完整解包、归档内各库能打开、程序和配置具备回退材料，核对关键文件与原文件一致。全量数据不传到聊天、GitHub 或临时公开地址。没有核验通过的完整备份，恢复原服务并结束此次切换。
5. 从停写后原库与隔离恢复副本用 SQLite 只读打开，要求 `PRAGMA integrity_check` 全部为 `ok`。保存升级前的基线到受控目录。OPC 比较整个 `agency_accounts` 行集合（含原身份、激活状态、密码摘要和权限，只输出比对结果）、`ledger_records`、`ledger_uploads`、原 CRM 客户、线索、商机、报价以及已有 `project_budget_drafts` 和 `project_assessments`。中台比较 `by_admins`（含原凭据摘要和角色，只输出比对结果）、`members`、`orders`、已有合伙记录、原 `by_grants`、`by_providers`、`by_provider_usage`、既有发布与原签名根。之前没有的可选表单列记录，不和原有业务行混淆。私下核对原始附件、现存配置文件及密钥的完整性。该基线在首次人工登录和新业务写入前复查。

可用原 Node 执行以下只读完整性检查。将最后一个参数换成实际库路径，分别检查本次停写的原库、解密恢复副本以及切换后的库。原库用相应实例的运行用户执行，避免在其数据目录创建 root 属主的 WAL 或 SHM。以下为 OPC 原库示例。中台改用 `biin-net` 用户、对应 Node、实际库路径。恢复副本在受控恢复目录中独立检查。报告仅收录返回的状态。

```bash
runuser -u biin-opc -- /opt/biin-opc/node --no-warnings --input-type=module - /var/lib/biin-opc/data/data/filmledger.sqlite3 <<'JS'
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

1. 范围内备份全部验证通过后，先切柏应中台，再切 OPC。标记「仅核验」的实例跳过所有替换和重启步骤。以下用中台示例。保持对应两个单元停止。在同一文件系统把现有 `/opt/biin-net/app` 重命名保存为原程序目录，将已验真的暂存目录中的 `app` 移到其位置。先保留原外层 `front.mjs`、`preflight.mjs`、`setup.sh` 的逐文件副本，再用同盘重命名逐个部署同提交的文件。每次移动在私密维护日志记下进度及原路径。启动前再次用 `installed` 模式比对完整目标清单，逐项核对属主、模式和服务用户的读取权限。沿用原 `node`、`start`、`.biin-350`、systemd 配置和 `current` 证书配置。
2. 先启动 `biin-net.service`，确认回环健康和数据库基线后启动 `biin-net-edge.service`，完成中台验收，再对 OPC 按同一方法切换 `/opt/biin-opc/app` 及三份外层文件。先启动 `biin-opc.service`，复核回环健康与数据库基线后启动 `biin-opc-edge.service`，完成 OPC 验收。为每套启动预留不超过 90 秒的健康检查窗口，超时按第 6 节处理。
3. 本次在 OPC 原库由程序按需建立 `project_assessments` 保存最近一次成功评估，`project_budget_drafts` 保存预算草稿。从更早版本升级还会按需创建预算、合伙和供应商表。禁止手工建表、改表、清表、重算历史项目或批量补跑 AI。保留所有历史数据和密钥。现行旧版脚本的 `install`、`hub-install` 用于首装，`switch`、`rollback`、`hub-renew` 修改 HTTPS 配置，`upgrade-hub-admin.sh` 和 `upgrade-hub-343.sh` 适用于旧版迁移。此次使用上面的程序切换路径。保留现有管理员账号，禁止执行开通、重签、重置、初始化、重新配对、签名根变更或发布操作。
4. 任一步中断后先复核实际单元、现用程序清单、备份以及切换进度。按实际状态恢复或回滚。不要仅凭 SSH 断开或脚本退出码重复覆盖。保留旧程序目录和全量备份。回执中只写脱敏标识和恢复入口。

## 5. 验收并解除停写

先从服务器回环连接验证实际源站。测试 HTTPS 用域名作为 URL，`curl --noproxy '*' --resolve "<域名>:<原公网端口>:127.0.0.1"` 保持原 Host 和 SNI，然后从独立外网位置用正常 DNS 和 TLS 重测。连接失败先诊断，禁止使用 `-k`。请求不跟随重定向、不携带现有会话，响应只记录状态码和必要字段。检查库基线通过后再启动边缘单元对公网验收，验收期间继续保持业务停写。

| 入口 | 检查 | 预期 |
| --- | --- | --- |
| OPC 回环和公网 | 回环 `GET /health`，公网 `GET /ledger/health` | 200，`ok:true`，`version:"3.6.0"`。公网 `/ledger/health` 的 `features` 还应包含 `project-assessment` 和 `company-reference-prices` |
| OPC 登录 | `GET /ledger/access/` | 200，原账号登录入口 |
| OPC 匿名业务 | `GET /ledger/api/data` 及 `GET /ledger/auth/me` | 401 |
| OPC 匿名新业务 | 同源 `POST /ledger/api/opc/company`、`providers`、`budget`、`assessment`、`partnerships`，正文 `{}` | 401。请求带工作台根地址作为 Origin，使用 JSON |
| OPC 隔离 | `GET /admin/`、`GET /ledger/internal/summary`、`POST /ledger/internal/setup/reissue` | 404 |
| 中台回环 | `GET http://127.0.0.1:8790/health` | 200，`ok:true` |
| 中台管理域 | `GET /`、`GET /admin/`、`GET /admin/state`、`GET /admin/session` | 302、200、401、200 且 `needsSetup:false` |
| 中台管理域 | 同源匿名 `POST /admin/providers`，JSON `{}` | 401 |
| 9443 双域隔离 | 签名域 `GET /admin/` 与 `GET /admin/state`。管理域 `POST /v1/releases/list`、`/v1/partnerships`、`/v1/providers` | 均为 404 |
| 中台签名域 | 无 Cookie、Origin 或签名，`POST /v1/releases/list`、`/v1/partnerships`、`/v1/providers`，JSON `{}` | 401 |
| 实际安装内容 | 查两套已安装程序清单。用禁用缓存、Accept-Encoding 为 identity 的 HTTP 200 响应，比较公网 OPC `/ledger/app.js`、`/ledger/style.css` 与 `cloud/public/` 下对应文件，管理域 `/admin/control-panel.mjs` 与 `network/control-panel.mjs` 的 SHA-256 | 字节一致，区分所有同名 3.6.0 构建 |
| 主机与数据 | 四单元运行及原启用状态，原证书指纹与域名，内部 8787、8790 仅回环，切换范围内原库完整性及账号、数据对照，443 Xray 和原基线复查 | 全部通过 |

### 私密登录与功能抽查

1. 在新页面用原管理员私密登录，确认原 OPC 项目、账务、附件以及原中台成员、授权和历史记录均可见。若出现首次开通或原账号异常，停止操作并按第 6 节核查。服务重启后中台会话可能需要重新登录。浏览器显示旧页面时先用新会话核对实际静态资源，不清空包含草稿的本机存储。
2. 只读打开已有项目，检查卡片下方的「重新评估该项目」入口及 AI 队列。已连接豆包的主账号在后续正常新建项目或赢单立项后将自动排队。此次升级不应批量评估历史项目。不要创建项目、确认赢单、点击重评或测试任何真实供应商请求。
3. 在企业名称输入框右侧打开核查图标，切换用途，核对小字显示当前来源的参考价或尚未设置单价的说明，界面不显示供应商接口编号。查看后关闭，禁止保存价格、改服务来源或授权。中台「服务授权」核对原有用途和额度不变。不要发出邀请、委托，或进行真实记账和签名写操作。
4. 无法私密登录或没有真实业务样本，逐项标记「待本人验收」。本次服务器检查不能替代合成数据的自动评估、重评、人工修改保护和计费验证。基线和必要的技术验收都通过后，再解除业务停写，退出持锁 shell，确认实际工作台与中台可用。若外部验收受限，注明具体限制，不能仅凭回环成功宣布公网通过。

## 6. 回滚

1. 若新程序无法启动、TLS／隔离不符、数据基线异常或 443 基线变化，停止继续切换和开放写入，保留备份和日志。优先恢复失败组件。若两套都已切换且要整体回到旧版，按 **先 OPC、后中台** 顺序回退。
2. 停止相应边缘和应用，确认已停写。先另存当前程序和数据快照，避免丢失已产生的新记录。在同盘将失败的 `app` 改名留存，把预留旧 `app` 移回原路径，同时恢复原三份外层脚本。若切换只完成一部分，以前面记录的移动状态逐项恢复。沿用原数据、配置、运行时、密钥及证书，再按应用、边缘顺序启动。若另一实例已停机但未切换，记得按原状态恢复它的单元。对照原有文件清单和旧版本重复回环、外网、SQLite、账号和 Xray 验收。
3. 保留数据库及配置，默认仅回滚程序与外层脚本。若出现新项目评估、人工调整、已排队的 AI 任务、合伙或服务授权，旧版可能无法展示或处理新增记录，保留数据并核查未完成操作。旧版兼容性或库完整性检查失败时，停止对该实例开放写入，在隔离目录使用已验证归档演练恢复。真正恢复到在线目录前，须核对升级后写入与原备份的差异并取得我的明确同意。不要拿旧库直接覆盖在线库。
4. 将实际回退结果和可继续使用的入口发给我。若程序回退也失败，留下现场和所有快照，报告具体阻塞，不转去重装或更改 Xray。

## 7. 脱敏回执

完成后报告两套服务各自的旧版本、实际安装提交和实机网关／页面校验结果，记录停写起止 UTC、HTTPS 入口、正常公网访问、认证隔离、SQLite 与原账号及数据比对、443 原进程比对、备份校验和解密恢复抽检、回退材料及可用状态。明确是否实际回滚、哪些测试还需要我本人完成。分开标记「已切换」「仅核验」「已回滚」「受阻」。列出项目重评入口、AI 队列、核查菜单和参考单价的只读检查结果，注明有没有进行真实模型或付费调用。只交付结果和受控备份标识。请省去密码、密钥、签名材料、Cookie、开通链接、原始日志、数据库记录和客户资料。
