# ChatGPT Work 执行稿｜东京测试站升级到 GitHub main 的 v3.6.0

## 执行任务

请把东京测试站的独立 OPC 工作台和柏应中台原地更新到 GitHub `main` 上已验收的 `v3.6.0`。使用我已有的 GitHub 和东京运维授权。这份 Markdown 取代此前指向 BIIN-024 研发分支的执行稿。预检后先告诉我预计停写时长和受影响的入口。正式切换前验证备份和回滚材料。原管理员需要登录验收时，由我本人在私密页面输入。

| 目标 | 外部入口 | 本机应用 | 可停开单元 |
| --- | --- | --- | --- |
| 柏应中台 | 当前管理域和签名域共用 HTTPS 9443 | `127.0.0.1:8790` | `biin-net.service`、`biin-net-edge.service` |
| OPC 工作台 | `https://opc-test.fuma.hk:8443` | `127.0.0.1:8787` | `biin-opc.service`、`biin-opc-edge.service` |

持续保护原有 443 上的 Xray。全程保持其监听、进程、单元、证书和网络配置。只对确需切换的实例操作表中对应单元。机器、地址或各服务的映射关系与现有授权记录不一致时，请暂停并向我报告差异。禁止重启主机、操作 Xray 或监听 80、443，禁止更改 DNS、安全组、防火墙、反代、TLS 和续期计划。保留原管理员、工作室成员及业务资料，沿用原数据目录、域名、签名根和 HTTPS 证书。沿用已有运维权限。升级不含正式发布、客户端打包、付费接口试用、自动续期改造或网络规则调整。

**仅升级东京这两套服务。** 其他 OPC 由各自管理员独立安排。先升级中台和随仓库提供的 BIIN 专用 HTTPS 网关程序，再升级 OPC 和对应网关程序。新版本使用同一 9443 签名域的 `/v1/finance`，不需要新增域名、暴露新端口或改动 Xray。尚未更新的伙伴工作台可能无法查看、审批或确认新资金事件。请在回执中提示参与方先核对版本再使用新功能。

本轮只做原地升级和只读功能验收。禁止建立真实付款或测试付款事件、发起或审批报销、提交发票附件、确认转账或到账、生成财务凭证、核销预付款、执行抵扣或清分。不要修改任一工作室的收款账户、授权、预算、份额、委托约定或财务参数。禁止在现用账套中用小额真实交易或模拟单据验证。

## 1. 固定 GitHub 版本并暂存

| 项目 | 固定值 |
| --- | --- |
| 仓库 | `https://github.com/baize2755/biin.git` |
| 主线 | `main` |
| 固定标签 | `v3.6.0` |
| 目标提交 | `983651e220def0dee0f0879e539d1986fd7ef9fa` |
| Git tree | `00a6caa781846b8546ee0189ab0fb1e44b20642c` |

目标为 **3.6.0 稳定源码**。PR #7 合入时核对了 434 项自动化测试。部署所需文件与旧执行稿的 BIIN-024 提交 `905e305` 逐字节一致。只看版本号 3.6.0 无法区分更早的 BIIN-022 或 BIIN-023。若旧执行稿已经装好并在运行同一套程序，请按第 2 节做「仅核验」。本次使用仓库内生成好的 Web 资源及两个实例原有 Node，无需在服务器安装编译工具。[固定标签](https://github.com/baize2755/biin/tree/v3.6.0) · [合并记录](https://github.com/baize2755/biin/pull/7)

若缺少既有授权连接、备份目的地或可靠的回滚条件，请在停服前报告阻塞，保留原站运行。请勿要求用户把私钥、令牌或密码贴进聊天。

在受控管理环境执行下列 Bash 命令，从 GitHub 取出固定标签及主线。验证标签解析出的提交、该提交属于 `main` 的历史、文件树摘要一致。若主线以后前进，仍执行此文件固定的版本。服务器只接收通过校验的程序归档和摘要。

```bash
set -euo pipefail
umask 077
revision=983651e220def0dee0f0879e539d1986fd7ef9fa
expected_tree=00a6caa781846b8546ee0189ab0fb1e44b20642c
fetch_dir=$(mktemp -d)
git -C "$fetch_dir" init --quiet
git -C "$fetch_dir" fetch --no-tags https://github.com/baize2755/biin.git \
  refs/heads/main:refs/remotes/origin/main refs/tags/v3.6.0:refs/tags/v3.6.0
test "$(git -C "$fetch_dir" rev-parse 'refs/tags/v3.6.0^{commit}')" = "$revision"
git -C "$fetch_dir" merge-base --is-ancestor "$revision" refs/remotes/origin/main
test "$(git -C "$fetch_dir" rev-parse "${revision}^{tree}")" = "$expected_tree"
git -C "$fetch_dir" archive --format=tar --output="$fetch_dir/biin-v3.6.0.tar" "$revision" \
  start.mjs tools cloud desktop network lib \
  deploy/cloud/front.mjs deploy/cloud/preflight.mjs deploy/cloud/setup.sh
(cd "$fetch_dir" && sha256sum biin-v3.6.0.tar > biin-v3.6.0.tar.sha256)
printf '%s\n' "$fetch_dir"
```

将归档和校验文件经已核验 SSH 主机身份的通道交给服务器 root 专用暂存目录。执行 `sha256sum -c biin-v3.6.0.tar.sha256`，再和管理环境独立记录的散列核对。确认 tar 仅包含上列相对路径及父目录，无绝对路径、越界、链接、设备、凭据、私有配置或数据库文件。解压到空目录，保留这份未改动的源文件作为校验基准。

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

先执行 `biin_program_manifest "$source_root" source` 生成目标清单，变量示意请换成实际受控路径。分别用 `biin_program_manifest /opt/biin-opc installed` 和 `biin_program_manifest /opt/biin-net installed` 为当前实例生成清单。用 `cmp` 比对整份文件。核对 GitHub 归档中的 `deploy/cloud/front.mjs`、`network/hub.mjs`、`network/finance.mjs`、`network/partnerships.mjs`、`cloud/finance-service.mjs`、`cloud/finance-postings.mjs`、`cloud/opc-network.mjs`、`cloud/project-assessment.mjs`、`cloud/assessment-queue.mjs`、`cloud/server.mjs`、`cloud/public/app.js`、`cloud/public/style.css`、`network/control-panel.mjs` 均非空。若需人工检查差异，仅在私密终端查看。发现定制文件先保留和核实，禁止无记录地删除或覆盖。

本次提交的静态资源 SHA-256 如下。暂存和公网验收各核一次。

| GitHub 文件 | SHA-256 |
| --- | --- |
| `cloud/public/app.js` | `41ec83bcd29a45095c19a76f2114b360ffa63716d9efde82649380515e583f63` |
| `cloud/public/style.css` | `605d9fdb1a9437c4c7c1e9b92ae0ee3801c808e31eec31b195524534e10abcf0` |
| `network/control-panel.mjs` | `21abd52f831f41de3d0d94472d3ae283c0e33c9792f18a817c3cb1ef7a27903f` |

## 2. 实机预检与切换范围

- 对照东京历史回执。实际运行可能已经包含 BIIN-024 的 `905e305`，也可能还在 BIIN-023、BIIN-022 或更早版本。这份程序已包含此前改动，可直接按本稿升级。核对两套服务实际启动的程序、现有配置和原升级记录。如果发现来源不明的版本、实例目录或配置与记录不符，保存现场并核清实际路径后再决定。混合版本时按实例比对。[东京实机回执](https://github.com/baize2755/biin/blob/5a5e4758d2daab55958a6558f5d5f602c2da4549/tasks/BIIN-018-deployment-receipt.md)
- 检查 systemd 的 `FragmentPath`、`DropInPaths`、`User`、`WorkingDirectory`、`ExecStart`、`EnvironmentFiles`、活动和启用状态。标准布局中，应用是 `/opt/<实例>/start workspace` 或 `/opt/<实例>/start hub`，边缘是 `/opt/<实例>/node /opt/<实例>/front.mjs`。分别由实例和边缘用户运行。两套应用都使用 `/var/lib/<实例>/data` 的现有数据及 `/etc/<实例>/current/common` 的配置。只在私密终端核对实际路径，回执省略环境变量值和完整日志。
- 从 `/etc/biin-opc/current/origin`、`/etc/biin-net/current/origin` 和 `/etc/biin-net/current/admin-origin` 读取真实根地址。中台签名域须与原数据库 `config` 表内的 `origin` 一致。两个 9443 域名须不同且当前公信证书 SAN 覆盖两域。对 8443 和两个 9443 域名分别检查正常 TLS 连接、证书指纹和有效期。使用相应 `current/tls.crt` 与 `current/tls.key` 做本机配对验证。出现证书失败、端口与记录不符或单元残留，先明确原因再切换。使用已安装的 Node 24.x，最低 24.20，并确认能载入 `node:sqlite`。
- 核对工作台现有签名 OTA。用 `realpath -e /var/lib/biin-opc/data` 输出的路径字符串计算 SHA-256，取前 16 位，对应 `/var/lib/biin-opc/.BaiceVersions-<前16位>/active.json`。哈希输入不含换行。如有指针，核对其签名版本和实际加载路径。核对当前是否由 OTA 工作进程提供服务，以及重启时会选择哪一套程序。若正在运行更高版本、替换后仍会加载内容有差异的 OTA，或者实际代码无法核实，暂停并报告。仅版本号相同不能证明程序相同。保留版本指针、缓存和所有发行信任资料。
- 记录磁盘与备份介质可用容量。检查四个 BIIN 单元和回环端口，记录 TCP 443 上 Xray 的监听地址、PID、进程启动时间以及相应 unit 的 `MainPID`、`InvocationID`。可用 `ss -H -ltnp 'sport = :443'`，核对监听地址和进程字段。若现有 Xray 用到 UDP 443，也记录该监听。以监听与进程核对结果为准。操作前留存基线，备份后、每套切换后和回滚后复查。确认本次窗口内没有其他 BIIN 发布、续期或运维操作。
- 先按第 5 节验证旧环境已有入口及权限，旧版本按原健康版本和静态文件校验值检查。新增接口只在升级后测。若有变更，维护前在本对话告知我需暂停业务写入、管理变更、合伙和发布。确认没有来自其他工作室的持续写入，不向伙伴对外发信。若有正在进行的资金审批、对公付款登记、收款核实、预付结转或记账，请先等当前操作结束并确认写入结果。不得以清空、作废或自动批准的方式消除待办。存在未结事项可以正常保留，记录其脱敏基线。无法确认已暂停业务写入时不执行切换。核对工作台 AI 队列及识别、导入、云盘、协作和发布任务。等待已排队和运行中的任务完成，并给原服务正常退出及自动备份留足时间。重启可能中断任务，请勿强行取消、清理或重新提交。

### 选择最小切换范围

- 两套服务各自判断。清单、实际生效的程序和网关都与目标一致时，标记该实例为「仅核验」，按第 5、7 节做验收和回执。原记录写 `905e305` 也适用。它的安装提交维持原记录，注明运行字节与主线一致。两端都一致时，保持进程运行，无需再次停写、切换或重启。核对已有备份的状态。需要新备份时可用已验证的在线一致性备份机制，避免把运行中的 SQLite 主文件单独复制出来。仅对需替换的实例执行下述停写与切换步骤。
- 对需要切换的实例，在其 `/opt/biin-*` 下建立唯一 root 管理的暂存目录，和在用 `app` 同文件系统。六项程序 `start.mjs tools cloud desktop network lib` 放在暂存的 `app/`，三项 `front.mjs preflight.mjs setup.sh` 放在暂存根目录。目录 0755，普通文件 0644，外层 `setup.sh` 0700，属主 root。用实例原 Node 的 `--check` 核对 `app/network/finance.mjs`、`app/network/hub.mjs`、`app/network/partnerships.mjs`、`app/cloud/finance-service.mjs`、`app/cloud/finance-postings.mjs`、`app/cloud/opc-network.mjs`、`app/cloud/server.mjs`、`app/cloud/project-assessment.mjs`、`app/cloud/assessment-queue.mjs`、`app/network/operate.mjs`、`app/network/control.mjs`、`front.mjs`、`preflight.mjs`，对 `setup.sh` 运行 `bash -n`。以暂存根目录和 `installed` 模式生成清单，必须与目标清单完全一致。
- 在停服前确认有足够空间完成受控备份和恢复演练，记录原程序清单、回退路径及原服务状态。任何预检失败先保留旧服务，禁止转入首装。

## 3. 停写、完整备份与验证

在同一个服务器 root Bash 会话中持有部署锁，持续到切换成功或回滚完成。若锁由其他任务持有，等该任务结束后重新做预检。优先用已有可重连的运维会话。状态脚本如需使用应在取锁前运行。避开现有续期窗口。仓库续期工具还使用各实例的独立锁，以下按续期锁、部署锁顺序取得。若获取失败，请退出本次专用 shell，原单元保持运行。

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
| OPC 账套和附件 | `/var/lib/biin-opc/data/data/filmledger.sqlite3` 和同层附件，包括已有报销原件、银行回单和本地会计审计记录 |
| OPC 身份和设置 | `/var/lib/biin-opc/data` 里的 `bridge.secret`、已有的连接文件、加密的 `assistant-tasks/` 目录、模型设置、企业服务配置和发行信任资料，以及同级上层 OTA 缓存 |
| 中台账套和发布身份 | `/var/lib/biin-net/data/baoying.sqlite3`，整个 `data/releases` 和已有 `data/providers.secret`。保全同库内资金事件、共享材料和回单防重信息 |
| HTTPS 和单元 | 两套 `/etc/biin-*`、四个 BIIN 单元及实查引用文件 |

4. 归档放在 root 专用 `0700` 目录中，私密文件权限 `0600`。检查归档过程无读取错误。归档包含 SQLite 日志时，在副本中由 SQLite 处理，保留库和日志配套。计算并复核本地归档的 SHA-256。在权限受控的独立目录实际恢复一份，确认能够完整解包、打开各库、复用回退程序和配置，核对关键文件与原文件一致。使用既有获授权的异地渠道时，额外保存加密副本，实际取回并核对解密后的归档散列。回执注明副本的受控位置和恢复结果。全量数据不传到聊天、GitHub 或临时公开地址。没有核验通过的完整备份，恢复原服务并结束此次切换。
5. 从停写后原库与隔离恢复副本用 SQLite 只读打开，要求 `PRAGMA integrity_check` 全部为 `ok`。保存升级前的基线到受控目录。OPC 比较整个 `agency_accounts` 行集合（含原身份、激活状态、密码摘要和权限，只输出比对结果）、`ledger_records`、`ledger_uploads`、`ledger_audit` 和账套修订号，重点核对报销单、流水、调整凭证及业务关联。另核对原 CRM 客户、线索、商机、报价以及已有 `project_budget_drafts` 和 `project_assessments`。中台比较 `by_admins`（含原凭据摘要和角色，只输出比对结果）、`members`、`orders`、已有合伙记录、已有 `joint_finance`、`joint_evidence`、`joint_bank_refs`、原 `by_grants`、`by_providers`、`by_provider_usage`、既有发布与原签名根。之前没有的可选表单独记录。对已有共享材料核对条数、长度和内容摘要，仅输出是否一致。切勿在回执粘贴银行资料、共享材料、发票、业务引用或防重摘要。私下核对原始附件、现存配置文件及密钥的完整性。该基线在首次人工登录前复查。将会话、登录时间、防重 nonce 等验收期可能产生的运行记录单独核对。首次人工登录后、解除停写前，再复查受保护的业务行和文件确认没有并发写入。发现意外业务写入时先保全当前数据并暂停，按第 6 节处理。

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
3. 中台新版首次启动在原 SQLite 库自动创建缺失的 `joint_finance`（资金事件和收付状态）、`joint_evidence`（授权共享的附件）、`joint_bank_refs`（付款回单防重）。按只读方式检查三表存在。原来没有的表应为空，原来已有的业务数据应与停写基线一致。OPC 继续使用本地账套、会计审计记录和项目关联。保留 `project_assessments` 与 `project_budget_drafts`。从更早版本升级还会按需创建预算、合伙和供应商表。禁止手工建表、改表、清表、重算历史项目或批量补跑 AI。保留所有历史数据和密钥。现行旧版脚本的 `install`、`hub-install` 用于首装，`switch`、`rollback`、`hub-renew` 修改 HTTPS 配置，`upgrade-hub-admin.sh` 和 `upgrade-hub-343.sh` 适用于旧版迁移。此次使用上面的程序切换路径。保留现有管理员账号，禁止执行开通、重签、重置、初始化、重新配对、签名根变更或发布操作。
4. 任一步中断后先复核实际单元、现用程序清单、备份以及切换进度。按实际状态恢复或回滚。不要仅凭 SSH 断开或脚本退出码重复覆盖。保留旧程序目录和全量备份。回执中只写脱敏标识和恢复入口。

## 5. 验收并解除停写

先从服务器回环连接验证实际源站。测试 HTTPS 用域名作为 URL，`curl --noproxy '*' --resolve "<域名>:<原公网端口>:127.0.0.1"` 保持原 Host 和 SNI，然后从独立外网位置用正常 DNS 和 TLS 重测。连接失败先诊断，禁止使用 `-k`。请求不跟随重定向、不携带现有会话，响应只记录状态码和必要字段。检查库基线通过后再启动边缘单元对公网验收，验收期间继续保持业务停写。匿名签名网关检查用无 Cookie 的 curl 发起，保持签名域的真实域名和 SNI。后续经授权的只读列表查询可能刷新会话或签名防重记录，不得因此忽略任何业务数据差异。

| 入口 | 检查 | 预期 |
| --- | --- | --- |
| OPC 回环和公网 | 回环 `GET /health`，公网 `GET /ledger/health` | 200，`ok:true`，`version:"3.6.0"`。公网 `/ledger/health` 的 `features` 还应包含 `joint-finance`、`project-assessment` 和 `company-reference-prices` |
| OPC 登录 | `GET /ledger/access/` | 200，原账号登录入口 |
| OPC 匿名业务 | `GET /ledger/api/data` 及 `GET /ledger/auth/me` | 401 |
| OPC 匿名新业务 | 同源 `POST /ledger/api/opc/company`、`providers`、`budget`、`assessment`、`partnerships`，正文 `{}` | 401。请求带工作台根地址作为 Origin，使用 JSON |
| OPC 匿名资金接口 | 同源 `POST /ledger/api/opc/finance`，带正确 Origin 和 JSON `{"action":"list"}`，不带 Cookie 或凭据 | 401，不能返回项目、账户、票据或金额 |
| OPC 隔离 | `GET /admin/`、`GET /ledger/internal/summary`、`POST /ledger/internal/setup/reissue` | 404 |
| 中台回环 | `GET http://127.0.0.1:8790/health` | 200，`ok:true` |
| 中台管理域 | `GET /`、`GET /admin/`、`GET /admin/state`、`GET /admin/session` | 302、200、401、200 且 `needsSetup:false` |
| 中台管理域 | 同源匿名 `POST /admin/providers`，JSON `{}` | 401 |
| 9443 双域隔离 | 签名域 `GET /admin/` 与 `GET /admin/state`。管理域 `POST /v1/releases/list`、`/v1/partnerships`、`/v1/finance`、`/v1/providers` | 均为 404 |
| 中台签名域 | 无 Cookie、Origin 或签名，`POST /v1/releases/list`、`/v1/partnerships`、`/v1/finance`、`/v1/providers`，JSON `{}` | 401 |
| 资金网关 | 签名域 `GET /v1/finance`，以及带浏览器 Origin 的 `POST /v1/finance`（同一个 JSON 空对象） | 依次 404、403。裸 JSON 无签名 POST 应是 401，404 表示程序或网关可能仍为旧版 |
| 实际安装内容 | 查两套已安装程序清单。用禁用缓存、Accept-Encoding 为 identity 的 HTTP 200 响应，比较公网 OPC `/ledger/app.js`、`/ledger/style.css` 与 `cloud/public/` 下对应文件，管理域 `/admin/control-panel.mjs` 与 `network/control-panel.mjs` 的 SHA-256 | 字节一致，区分所有同名 3.6.0 构建 |
| 主机与数据 | 四单元运行及原启用状态，原证书指纹与域名，内部 8787、8790 仅回环，切换范围内原库完整性及账号、数据对照，443 Xray 和原基线复查 | 全部通过 |

### 私密登录与功能抽查

以下检查仅在原管理员私密操作窗口进行。只核对页面和响应状态，禁止把私密数据、材料或截图复制到会话。签名请求仅由现有 OPC 客户端生成，不导出密钥和签名重放，不用自造请求验证写操作。

1. 私密使用原管理员验证已有账号，核对 `GET /ledger/auth/me` 和中台管理员会话。通过已有授权的只读查询核对原项目、账务、附件、中台成员及授权。维护窗口内先避开工作台首页和协作总览等会触发协作同步的入口。若出现首次开通或原账号异常，停止操作并按第 6 节核查。服务重启后中台会话可能需要重新登录。浏览器显示旧页面时先用新会话核对实际静态资源，不清空包含草稿的本机存储。
2. 已接入且具备对应权限时，可通过当前登录会话核对 `POST /ledger/api/opc/finance` 的 `list`。它使用工作台正式连接经签名域 `/v1/finance` 查询。只核对成功状态和既有授权。只看返回是否符合原账号授权，不留存响应正文。没有接入、没有权限或缺对应实例时说明原因，禁止临时扩权和重新绑定。若原本已接入且有权访问的账号出现签名失败、错误业务归属或数据异常，暂停并排查或回滚。
3. 用现有只读结果核对项目、排期、合伙份额、委托、报销和月结。中台核对原有成员、授权与签名服务。项目重评、企业核查和队列只验入口与状态，请勿发起模型任务、收费查询或更改额度。
4. 不能私密登录或无业务样本的项目明确标记「待本人验收」。跨工作室写入、转款抵扣、回单重放、审批、填票及实际入账只允许在隔离的合成环境回归。公网和回环均通过、原账号和历史数据核对无误、Xray 基线无变化，才解除业务停写。涉及公网验收时，在网关启动前保持已确认的停写窗口，并在验收后复核业务基线。两套服务仅核验时省略停写步骤。退出持锁 shell 后检查服务仍可用。外网受限时如实写明，不能仅凭回环成功宣布公网通过。
5. 解除停写后，再从项目详情查看现有项目的「资金与收益」，核对预计或结算利润、待收付、共同费用及预付状态。已有委托可核对原包干或约定报销范围。若相应功能页会触发自动协作同步，按正常上线后业务流程验收。没有样本时记为待验收。

## 6. 回滚

1. 若新程序无法启动、TLS／隔离不符、数据基线异常或 443 基线变化，停止继续切换和开放写入，保留备份和日志。443 基线变化时记录差异并报告，由原运维负责人判断 Xray。BIIN 回滚的范围仅为两套 BIIN 服务及其程序，不操作 Xray。先停止切换范围内的边缘、应用并核实停写，将失败现场和当前两库另存完整备份。仅单端切换失败时核实原配套版本的兼容性，不能让新版 OPC 连到不支持资金接口的旧中台继续办理资金业务。需双端回退时，按 **先 OPC、后中台** 的顺序切回程序。
2. 保留数据库及配置，默认仅回滚程序与外层脚本。回退前再次比较 `joint_finance`、`joint_evidence`、`joint_bank_refs`、合伙记录、委托记录、本地账务和审核记录与基线。若退回的版本不具备新版资金管理能力，且存在新资金事件、未核实付款、已批准代垫、待结转预付、已共享材料或本地凭证变动，旧端可能误读合伙分摊且无法继续办结。此时暂停普通回退及业务写入，保全当前双端数据库和凭据，请我确认恢复到兼容版本的路径。不可用旧端重新录入或结清。禁止删表或清除防重标记。回退应用不会撤销真实银行汇款或已确认会计凭证。旧版兼容性或库完整性检查失败时，停止对该实例开放写入，在隔离目录使用已验证归档演练恢复。真正恢复到在线目录前，须核对升级后写入与原备份的差异并取得我的明确同意。不要拿旧库直接覆盖在线库。
3. 核实满足回退条件且仍然停写后，在同盘将失败的 `app` 改名留存，把预留旧 `app` 移回原路径，同时恢复原三份外层脚本。若切换只完成一部分，以前面记录的移动状态逐项恢复。沿用原数据、配置、运行时、密钥及证书，再按应用、边缘顺序启动。若另一实例已停机但未切换，记得按原状态恢复它的单元。对照原有文件清单和旧版本重复回环、外网、SQLite、账号和 Xray 验收。
4. 将实际回退结果和可继续使用的入口发给我。若程序回退也失败，留下现场和所有快照，报告具体阻塞，不转去重装或更改 Xray。

## 7. 脱敏回执

完成后分别报告 GitHub 取包提交、两套服务原版本、已安装提交或「历史提交与目标字节一致」，以及实机网关和页面校验结果，记录停写起止 UTC、HTTPS 入口、正常公网访问、认证隔离、SQLite 与原账号及数据比对、443 原进程比对、备份校验和解密恢复抽检、回退材料及可用状态。明确是否实际回滚、哪些测试还需要我本人完成。分开标记「已切换」「仅核验」「已回滚」「受阻」。列出 `joint-finance` 能力、资金接口匿名保护和双域隔离、三张中台表、原工作室登录、项目「资金与收益」和委托/合伙入口的验证结果。说明哪些仅经过只读检查，哪些需要其他伙伴升级。明确是否发生资金业务写入、真实模型或付费调用。若有任何意外写入应报告并继续停写。只交付结果和受控备份标识。请省去密码、密钥、签名材料、Cookie、开通链接、原始日志、数据库记录、银行账户、收付款信息、发票、材料以及客户资料。
