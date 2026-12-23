# ChatGPT Work 执行稿｜东京测试站 · BIIN-029 智能税务提醒与新版图解手册

## 给 ChatGPT Work 的任务

**请执行 [PR #9](https://github.com/baize2755/biin/pull/9) 合并后的东京测试站程序升级。** 本次只增加工作室税务提醒、催票和按需 AI 核对，含此前的备份、图解指南及新版工作台资源。与上次指南版相比，中台 24 项运行依赖完全相同。核实已匹配时，中台两个单元都不得停止或重启。工作台升级不等于给手机安装应用。

请使用已有的 GitHub 和东京运维授权，按本文从 `main` 的指定提交更新东京独立工作台，并核验同机柏应中台。**预期仅切换 OPC。** 若中台尚未升级到兼容资金业务的版本，先核实来源，再按本文为确有差异的中台做同样的保护和更新。已在运行相同中台程序时只做只读验收。预检后先告知负责人预计停写时长、影响入口和备份计划。

**这次是原地程序升级，禁止搬迁服务器。** 不执行 `prepare-target`、`tools/transfer-service.sh` 或任何迁移、配对、切换主机、覆盖在用账套、首装、重新开通管理员和重置密码操作。保留原账号、权限、业务、签名关系和全部文件。升级前必须有已验证可恢复的独立完整备份。禁止借用在线下载的 `.baice` 或旧账务 `.flbackup` 代替系统级备份。

| 目标 | 公网入口 | 本机应用 | 仅确需切换时允许停开 |
| --- | --- | --- | --- |
| OPC 工作台 | `https://opc-test.fuma.hk:8443` | `127.0.0.1:8787` | `biin-opc.service`、`biin-opc-edge.service` |
| 柏应中台 | 原签名域和管理域，共用 HTTPS 9443 | `127.0.0.1:8790` | `biin-net.service`、`biin-net-edge.service` |

完成后，把已从独立公网验收的 [图解指南](https://opc-test.fuma.hk:8443/ledger/guide/)、[AI 亮点](https://opc-test.fuma.hk:8443/ledger/guide/#intelligence) 和 [整本 PDF](https://opc-test.fuma.hk:8443/ledger/guide/manual.pdf) 链接交给我。公开内容只允许通用操作说明与合成样例。禁止对外发送业务材料或分享带登录票据的链接，不代发给伙伴。

全程保留 443 上 Xray 的监听、进程、单元、证书和网络配置。禁止重启主机、操作 Xray、监听 80 或 443、更改 DNS、端口、安全组、防火墙、反向代理、TLS 和续期计划。保留 BIIN 当前域名、证书、签名根、运行用户、数据位置和原管理员。仅更新授权范围内的 BIIN 自身程序。不涉及其他工作室、Gitee、发布、签名、客户端安装包和 OTA。若缺授权、存在不明变更、机器映射与记录不符、备份条件不足或无法安全回退，保留原站，报告差异。禁止在对话中索取密码、令牌或私钥。

验收只读。不要主动生成正式账套导出、完成迁移配对、试付、审批、结算、上传附件、录入发票、核销、记账、改权限、重算项目、调用付费 API 或重跑 AI。不得在真实库中创建模拟业务。不得替公司选择一般或小规模身份、变更申报日期、登记完成或执行任何申报、抵扣、缴款和催票。不要在回执中披露纳税人身份、账务或票据金额。

## 1. 固定 GitHub 提交并准备程序

| 项目 | 固定值 |
| --- | --- |
| 仓库 | `https://github.com/baize2755/biin.git` |
| 来源 | `main` 中的 [48c046b1d122eb1633191bcd7606b40724c5dcd4](https://github.com/baize2755/biin/tree/48c046b1d122eb1633191bcd7606b40724c5dcd4) |
| 完整程序清单 SHA-256 | `4405df1a932800aebd46e012982c0e75840c5a8d7d4cc99ddfc09e447aa2a263` |
| 完整清单文件数 | 233，含外层三份脚本 |
| 中台运行依赖清单 | 24 项，SHA-256 `d3188c2de99a417ef6ffd8d2b8cb61a9235fac3eac9bd871f3847c3fd6a984d7` |
| 图解手册 PDF | 58 页，SHA-256 `5cb24fe9e1604cf83e1bc036969241a7a6546998e8c9b81ae45f0c393d0ace6d` |

**版本字段仍是 3.6.0。** 旧标签 `v3.6.0` 和 BIIN-026 旧稿指向 `983651e`，缺少后续工作台更新。PR #8 的 `9910d15` 已含备份和指南，但不含智能税务提醒。不要下载旧标签、功能分支或未来浮动的 main 分支头。目标提交若不在 GitHub main 历史中，请停止并报告。禁止仅凭版本号相同或健康检查 200 跳过升级。

在受控管理环境使用 Bash、Git 和 GNU 工具，下载下列固定提交的程序文件。使用仓库中已构建的资源和两个实例原有的 Node。服务器不需要 npm、浏览器或 PDF 生成环境。

```bash
set -euo pipefail
umask 077
revision=48c046b1d122eb1633191bcd7606b40724c5dcd4
fetch_dir=$(mktemp -d)
git -C "$fetch_dir" init --quiet
git -C "$fetch_dir" fetch --no-tags https://github.com/baize2755/biin.git \
  refs/heads/main:refs/remotes/origin/main
git -C "$fetch_dir" merge-base --is-ancestor "$revision" refs/remotes/origin/main
git -C "$fetch_dir" archive --format=tar --output="$fetch_dir/biin-opc.tar" "$revision" \
  start.mjs tools cloud desktop network lib \
  deploy/cloud/front.mjs deploy/cloud/preflight.mjs deploy/cloud/setup.sh
(cd "$fetch_dir" && sha256sum biin-opc.tar > biin-opc.tar.sha256)
printf '%s\n' "$fetch_dir"
```

经已独立核实主机身份的 SSH 通道传输程序归档和校验文件到 root 专用目录。用 `sha256sum -c biin-opc.tar.sha256` 验证，复核与发送端独立记录的归档 SHA-256 一致。归档字节摘要与本稿的程序清单摘要用途不同。确认归档仅包含上述相对路径及父目录，无绝对路径、越界、链接、设备、凭据、私有配置和数据库，才解压至专用空目录。记录 `source_root` 为解压后的根目录。不得在原安装目录解包。

以下函数在服务器受保护的 Bash 会话中使用。清单按文件名排序计算，包含完整程序与三份外层脚本。每次生成全新清单必须检查退出状态，禁止用失败后的空清单判定相同。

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

# 只用于中台运行程序的对照。不用于判断 OPC 或代替完整程序清单。
biin_hub_manifest() (
  set -euo pipefail
  cd -- "$1" || exit 1
  case "$2" in
    source) app=. outer=deploy/cloud ;;
    installed) app=app outer=. ;;
    *) exit 2 ;;
  esac
  (
    cd -- "$app" || exit 1
    find network cloud/windows-private.mjs cloud/secrets.mjs \
      desktop/ark-chat.mjs desktop/vendor/openai-sdk.mjs \
      lib/company-queries.mjs lib/service-tiers.mjs lib/qcc.mjs \
      lib/update-format.mjs lib/partnership-money.mjs -type f -print0 |
      LC_ALL=C sort -z | xargs -0 -r sha256sum --
  ) || exit 1
  (cd -- "$outer" && sha256sum -- front.mjs preflight.mjs)
)

umask 077
: "${source_root:?请先设置解压根目录}"
checks=$(mktemp -d) || exit 1
biin_program_manifest "$source_root" source > "$checks/target" || exit 1
(cd "$checks" && printf '%s  target\n' '4405df1a932800aebd46e012982c0e75840c5a8d7d4cc99ddfc09e447aa2a263' | sha256sum -c -) || exit 1
biin_hub_manifest "$source_root" source > "$checks/hub-target" || exit 1
(cd "$checks" && printf '%s  hub-target\n' 'd3188c2de99a417ef6ffd8d2b8cb61a9235fac3eac9bd871f3847c3fd6a984d7' | sha256sum -c -) || exit 1
[[ $(wc -l < "$checks/target") == 233 && $(wc -l < "$checks/hub-target") == 24 ]] || exit 1
biin_program_manifest /opt/biin-opc installed > "$checks/before-opc" || exit 1
biin_program_manifest /opt/biin-net installed > "$checks/before-net" || exit 1
if ! biin_hub_manifest /opt/biin-net installed > "$checks/hub-before"; then
  printf '%s\n' '中台依赖缺失，不能判为相同。对照原提交清单核实原因后再决定。' >&2
  printf '%s\n' 'incomplete' > "$checks/hub-before" || exit 1
fi
sha256sum -- "$checks/"{target,before-opc,before-net,hub-target,hub-before}
```

在私密终端检查目标清单及授权的原安装记录。关键文件包含 `cloud/tax-reminders.mjs`、`cloud/tax-advice.mjs`、`lib/tax-profile.mjs`、`lib/tax-reminders.mjs`、`lib/tax-evidence.mjs`、 `cloud/guide.mjs`、 `cloud/maintenance.mjs`、`cloud/backup-job.mjs`、`lib/safecopy.mjs`、`lib/online-backup.mjs`、`tools/safecopy.mjs`、`tools/transfer-service.sh`、`tools/transfer-service.mjs`、`tools/transfer.mjs`、`desktop/ledger-export-worker.mjs`、`desktop/ledger-exports.mjs`、`cloud/public/app.js`、`cloud/public/style.css`、`cloud/public/bridge.js`、`cloud/public/guide/` 下全部页面、脚本、样例图片和 `manual.pdf`。缺一项或清单不符时禁止切换。保留目标清单，供安装后和公网静态资源逐字节核对。

## 2. 实机预检与切换范围

- 对照东京历史回执。可能已运行 `9910d15`、`983651e`、BIIN-024 的 `905e305`，也可能还在 BIIN-023、BIIN-022 或更早版本。先核对程序来源和升级条件。核对两套服务实际启动的程序、现有配置和原升级记录。如果发现来源不明的版本、实例目录或配置与记录不符，保存现场并核清实际路径后再决定。混合版本时按实例比对。[东京实机回执](https://github.com/baize2755/biin/blob/5a5e4758d2daab55958a6558f5d5f602c2da4549/tasks/BIIN-018-deployment-receipt.md)
- 检查 systemd 的 `FragmentPath`、`DropInPaths`、`User`、`WorkingDirectory`、`ExecStart`、`EnvironmentFiles`、活动和启用状态。标准布局中，应用是 `/opt/<实例>/start workspace` 或 `/opt/<实例>/start hub`，边缘是 `/opt/<实例>/node /opt/<实例>/front.mjs`。分别由实例和边缘用户运行。标准安装的两套应用都使用 `/var/lib/<实例>/data` 的现有数据及 `/etc/<实例>/current/common` 的配置。只在私密终端核对实际路径，回执省略环境变量值和完整日志。
- 从 `/etc/biin-opc/current/origin`、`/etc/biin-net/current/origin` 和 `/etc/biin-net/current/admin-origin` 读取真实根地址。中台签名域须与原数据库 `config` 表内的 `origin` 一致。两个 9443 域名须不同且当前公信证书 SAN 覆盖两域。对 8443 和两个 9443 域名分别检查正常 TLS 连接、证书指纹和有效期。使用相应 `current/tls.crt` 与 `current/tls.key` 做本机配对验证。出现证书失败、端口与记录不符或单元残留，先明确原因再切换。使用已安装的 Node 24.x，最低 24.20，并确认能载入 `node:sqlite`。
- 核对工作台现有签名 OTA。用 `realpath -e /var/lib/biin-opc/data` 输出的路径字符串计算 SHA-256，取前 16 位，对应 `/var/lib/biin-opc/.BaiceVersions-<前16位>/active.json`。哈希输入不含换行。如有指针，核对其签名版本和实际加载路径。核对当前是否由 OTA 工作进程提供服务，以及重启时会选择哪一套程序。若正在运行更高版本、替换后仍会加载内容有差异的 OTA，或者实际代码无法核实，暂停并报告。仅版本号相同不能证明程序相同。保留版本指针、缓存和所有发行信任资料。
- 记录磁盘与备份介质可用容量。检查四个 BIIN 单元和回环端口，记录 TCP 443 上 Xray 的监听地址、PID、进程启动时间以及相应 unit 的 `MainPID`、`InvocationID`。可用 `ss -H -ltnp 'sport = :443'`，核对监听地址和进程字段。若现有 Xray 用到 UDP 443，也记录该监听。以监听与进程核对结果为准。操作前留存基线，备份后、每套切换后和回滚后复查。确认本次窗口内没有其他 BIIN 发布、续期或运维操作。
- 先按第 5 节验证旧环境已有入口及权限，旧版本按原健康版本和静态文件校验值检查。新增接口只在升级后测。若有变更，维护前在本对话告知我需暂停业务写入、管理变更、合伙和发布。确认没有来自其他工作室的持续写入，不向伙伴对外发信。若有正在进行的资金审批、对公付款登记、收款核实、预付结转或记账，请先等当前操作结束并确认写入结果。不得以清空、作废或自动批准的方式消除待办。存在未结事项可以正常保留，记录其脱敏基线。无法确认已暂停业务写入时不执行切换。核对工作台 AI 队列及识别、导入、云盘、协作和发布任务。等待已排队和运行中的任务完成，并给原服务正常退出及自动备份留足时间。重启可能中断任务，请勿强行取消、清理或重新提交。

### 选择最小切换范围

1. **OPC**。在条件分支内比较 `cmp "$checks/before-opc" "$checks/target"`，返回 0 且核实实际运行的程序、网关和静态资源也一致，才可标「仅核验」。若仍为旧版 3.6.0，则需替换包括 `tools` 及 `lib` 在内的整套程序。不要只替换页面。旧 `9910d15` 为 226 项，SHA-256 为 `57ca8a2080cf4c95868114fec4ba8c57fcecbac025065d59900d23fc9e356c98`。旧 `983651e` 或 `905e305` 的全量清单有 167 项，SHA-256 为 `6afacd58bc542f9b129dd695cd14dd89d99709ad4ca71346622d25baed9c7b1f`，应能与本次目标区分。
2. **中台**。在条件分支内用 `cmp "$checks/hub-before" "$checks/hub-target"` 对照运行所需的网络模块、供应商、签名、网关和公共依赖。比较命令返回 1 表示有差异，返回 2 或读写失败应停止。若显示 `incomplete`，仅在全量清单与已核实的旧提交逐文件一致且明确属于旧版缺少对应依赖时继续按升级处理，其他情况立即停止。当前中台全量清单必须能追溯到已核实的受信版本。若为已核实的旧 167 项、226 项完整清单或本次 233 项目标清单，运行依赖清单相同，实际生效程序、原启动入口和 9443 检查通过，则**只做中台只读验收，保持两个中台单元和原安装记录不变**。忽略同包中未由中台加载的工作台 UI、工具和未执行的预置安装脚本差异。不得仅因附带的 OPC 代码变化重启中台。若为其他已核实版本，先比对完整清单及差异并核准依赖，再按相同原则处理。若确实是兼容资金接口之前的已知旧版中台，必须将中台纳入此次完整停写、备份和切换，先中台后 OPC。来源不明或发现定制文件时先保留，查明后再继续。
3. **范围确认**。两套都完全符合条件时，只做第 5、7 节，只读复核现有备份状态，无须停机或替换程序。只更新 OPC 时，不停、不重启、不切换中台，不热拷贝中台数据库。第 3、4、6 节仅对确需切换的实例执行。中台业务在维护窗口仍应避免并发改动。
4. 对需要切换的实例，在其 `/opt/biin-*` 下建立独立 root 暂存目录，与在用 `app` 同文件系统。六项程序 `start.mjs tools cloud desktop network lib` 放在暂存的 `app/`，三项 `front.mjs preflight.mjs setup.sh` 放在暂存根目录。程序目录 0755，普通文件 0644，外层 `setup.sh` 0700，属主 root。用实例原 Node 的 `--check` 检查新模块和启动入口，对 `setup.sh` 与 `app/tools/transfer-service.sh` 仅做 `bash -n`。以暂存根目录和 `installed` 模式生成清单，必须与已校验的 `$checks/target` 完全一致。任何预检失败均保留原服务。
5. 预检工作台禁止存在迁移中的 `/etc/biin-opc/transfer.hold`、`/var/lib/biin-opc/.opc-transfer.sock`、未结束的接收目录、传送助手、打包或下载任务。若发现这些状态，请联系负责人核实，等待安全结束。不得删锁或强杀。先完成电脑上未完成的下载，重启可能使服务器的临时导出失效。

## 3. 停写、完整备份与验证

在同一个服务器 root Bash 会话中持有部署锁，持续到切换成功或回滚完成。若锁由其他任务持有，等该任务结束后重新做预检。优先用已有可重连的运维会话。状态脚本如需使用应在取锁前运行。避开现有续期窗口。仓库续期工具还使用各实例的独立锁，以下按续期锁、部署锁顺序取得。只更新 OPC 时可省略与中台有关的两行 fd 8，切勿让其他运维操作与本次并行。若获取失败，请退出本次专用 shell，原单元保持运行。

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
2. 为停写范围生成同一时点完整归档。下述清单按实例选取，每一套受影响的实例都要包含其数据、配置、安装目录和单元文件。两端都需切换时包含两套 `/var/lib/biin-opc`、`/var/lib/biin-net`，两套 `/etc/biin-*` 的全部配置版本及符号链接，两套 `/opt/biin-*` 的现有程序和启动器，四个单元文件及实际存在的 drop-in。排除刚暂存的新程序目录。核查被引用的 Node、本实例证书续期配置等外部路径，记录实际路径和备份方式。只复制 BIIN 所用资料。使用 tar 保留属主、模式、ACL、扩展属性和链接。完整复制 SQLite 和同时存在的 WAL/SHM，以及时点一致的附件。若存在指向实例目录以外的真实数据链接，按其实际位置补备份。
3. 备份范围至少包括下表。直接整目录归档，保留已有密钥及不存在某些可选文件的事实，不生成替代值。

| 数据 | 核对位置 |
| --- | --- |
| OPC 账套和附件 | `/var/lib/biin-opc/data/data/filmledger.sqlite3` 和同层附件，包括已有报销原件、银行回单和本地会计审计记录 |
| OPC 身份和设置 | `/var/lib/biin-opc/data` 里的 `bridge.secret`、已有的连接文件、加密的 `assistant-tasks/` 目录、模型设置、企业服务配置和发行信任资料，以及同级上层 OTA 缓存 |
| 中台账套和发布身份 | `/var/lib/biin-net/data/baoying.sqlite3`，整个 `data/releases` 和已有 `data/providers.secret`。保全同库内资金事件、共享材料和回单防重信息 |
| HTTPS 和单元 | 本次停写实例的 `/etc/biin-*`、对应两个 BIIN 单元及实查引用文件 |

4. 归档放在 root 专用 `0700` 目录中，私密文件权限 `0600`。检查归档过程无读取错误。归档包含 SQLite 日志时，在副本中由 SQLite 处理，保留库和日志配套。计算并复核本地归档的 SHA-256。在权限受控的独立目录实际解包恢复一份仅供离线核验的副本。禁止将副本联网启动。确认能够完整解包、打开各库、复用回退程序和配置，核对关键文件与原文件一致。使用既有获授权的异地渠道时，额外保存加密副本，实际取回并核对解密后的归档散列。回执注明副本的受控位置和恢复结果。全量数据不传到聊天、GitHub 或临时公开地址。没有核验通过的完整备份，恢复原服务并结束此次切换。
5. 从停写后原库与隔离恢复副本用 SQLite 只读打开，要求 `PRAGMA integrity_check` 全部为 `ok`。保存升级前的基线到受控目录。OPC 比较整个 `agency_accounts` 行集合（含原身份、激活状态、密码摘要和权限，只输出比对结果）、`ledger_records`、`ledger_uploads`、`ledger_audit` 和账套修订号，重点核对报销单、流水、调整凭证及业务关联。另核对原 CRM 客户、线索、商机、报价以及已有 `project_budget_drafts` 和 `project_assessments`。只读核验的中台不进入停写备份流程。若需切换中台，则比较 `by_admins`（含原凭据摘要和角色，只输出比对结果）、`members`、`orders`、已有合伙记录、已有 `joint_finance`、`joint_evidence`、`joint_bank_refs`、原 `by_grants`、`by_providers`、`by_provider_usage`、既有发布与原签名根。之前没有的可选表单独记录。对已有共享材料核对条数、长度和内容摘要，仅输出是否一致。切勿在回执粘贴银行资料、共享材料、发票、业务引用或防重摘要。私下核对原始附件、现存配置文件及密钥的完整性。该基线在首次人工登录前复查。将会话、登录时间、防重 nonce 等验收期可能产生的运行记录单独核对。首次人工登录后、解除停写前，再复查受保护的业务行和文件确认没有并发写入。发现意外业务写入时先保全当前数据并暂停，按第 6 节处理。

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

## 4. 程序切换

1. 确认全部受影响站点备份恢复通过。只更新 OPC 时直接处理 `/opt/biin-opc`。如需同时更新中台，则先处理 `/opt/biin-net`，通过该侧验收后再处理工作台。全程保持该侧旧网关和应用均已停止。以下步骤每次只针对当前切换的实例执行。
2. 在同一文件系统把原 `app` 目录重命名留存，原外层 `front.mjs`、`preflight.mjs`、`setup.sh` 逐一备份。将暂存的 `app` 及三份外层程序同盘重命名到原有位置。在私密运维记录中逐项记下路径和移动结果。切勿混合新旧模块或将新版覆盖到旧目录。启动前再次执行 `biin_program_manifest` 的 `installed` 模式，比对完整目标清单，逐项核对属主、权限和服务用户的读取权限。沿用原 `node`、`start`、`.biin-350`、systemd 单元、`current` 证书和原数据配置。此次不改变启用状态，不改网关参数。
3. 先启动该侧应用 `biin-opc.service` 或 `biin-net.service`，确认回环健康、账号和业务基线。再启动本侧 `-edge.service` 做 HTTPS 验收。每套预留最多 90 秒启动健康检查时间，超时或异常按第 6 节。标为「仅核验」的一侧不执行停开、替换和重新配置。
4. 旧 3.6.0 到本次程序无新增业务库迁移要求。税务提醒仅在有权人员主动保存时写入工作室设置，升级时不得预填 `taxReminders` 或通过脚本改库。若需升级更早的已知中台，首次启动会按需创建 `joint_finance`、`joint_evidence`、`joint_bank_refs` 等表。核对新增表为空、原有数据完整。禁止手工建表、清表、改账、清除防重标记、重发开通凭据或更新发布信任。禁止执行 `setup.sh install`、`hub-install`、`prepare-target`、`entry`、`switch`、`rollback`、`hub-renew`、旧版迁移脚本或任何配对命令。这里只替换程序。
5. 发生 SSH 中断、进程暂停或命令失败时，先核实实际单元、程序清单、写入和已保存的旧程序及备份，按真实状态处理。不得盲目重复移动、覆盖或重新初始化。

## 5. 验收并解除停写

先从服务器回环连接验证实际源站。测试 HTTPS 用域名作为 URL，`curl --noproxy '*' --resolve "<域名>:<原公网端口>:127.0.0.1"` 保持原 Host 和 SNI，然后从独立外网位置用正常 DNS 和 TLS 重测。连接失败先诊断，禁止使用 `-k`。请求不跟随重定向、不携带现有会话，响应只记录状态码和必要字段。检查库基线通过后再启动边缘单元对公网验收，验收期间继续保持业务停写。匿名签名网关检查用无 Cookie 的 curl 发起，保持签名域的真实域名和 SNI。后续经授权的只读列表查询可能刷新会话或签名防重记录，不得因此忽略任何业务数据差异。

| 入口 | 检查 | 预期 |
| --- | --- | --- |
| OPC 回环和公网 | 回环 `GET /health`，公网 `GET /ledger/health` | 200，`ok:true`，`version:"3.6.0"`。公网 `/ledger/health` 的 `features` 还应包含 `tax-reminders`、`joint-finance`、`project-assessment` 和 `company-reference-prices` |
| OPC 税务隔离 | 匿名 `GET /ledger/api/mobile/tax-reminders` | 401，禁止公开账期、日程、明细、设置和分析结果。返回 404 须检查是否仍运行旧程序 |
| OPC 登录 | `GET /ledger/access/` | 200，原账号登录入口 |
| OPC 图解指南 | 匿名 `GET /ledger/guide/` | 200、HTML，直接显示指南。新建无痕窗口打开，不应跳到登录页，不出现本机账号、账务、客户、上传文件或私密入口 |
| OPC 导出 PDF | 匿名 `GET /ledger/guide/manual.pdf` | 200、`application/pdf`，正文以 `%PDF-` 开头，字节与固定提交一致。可离线打开，第 8 页为税务提醒设置，第 47 页为催票清单与 AI 分析，另含备份和换机说明 |
| OPC 备份隔离 | 匿名 `GET /ledger/api/maintenance`、`GET /ledger/api/backup/export` 和 `GET /ledger/api/maintenance/download/00000000-0000-0000-0000-000000000000` | 均为 401。只能公开通用说明书，不得公开真实备份或任务状态 |
| OPC 匿名业务 | `GET /ledger/api/data` 及 `GET /ledger/auth/me` | 401 |
| OPC 匿名请求登录版 PDF | `GET /ledger/api/guide/manual.pdf` | 401。公开下载仍使用不含 api 的指南路径 |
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

### 税务与图解指南专项

- 分别无痕访问 [税务提醒](https://opc-test.fuma.hk:8443/ledger/guide/#taxAlerts) 和 [催票与 AI](https://opc-test.fuma.hk:8443/ledger/guide/#taxEvidence)，验证刷新仍定位当前篇、箭头指向操作位置、返回目录和手机阅读正常。匿名页只有通用教程。

- **AI 亮点**。先在无痕窗口打开指南，点「AI 能帮我做什么？」进入「一条广告片，哪些事可以交给 AI？」。再复制当前篇链接，在另一个未登录的窗口直接打开 [AI 亮点](https://opc-test.fuma.hk:8443/ledger/guide/#intelligence)，刷新后仍到同一篇，能看到 AI 预算分项示例和箭头。核对材料识别、立项自动评估、重评、报销与云盘整理说明。只看教程，禁止调用真实模型。`#intelligence` 由浏览器读取，服务器不会收到该片段，不能仅凭 curl 返回 200 认定跳转通过。
- 在公开页检查搜索、图片与箭头，手机宽度下复核按钮和图片。用分享功能分别复制整本和当前篇链接，核对原工作台 HTTPS 域名，链接不得带入本机回环地址、开通凭据、登录票据或账套信息。阅读时不得请求工作室业务数据。打开 PDF 核对中文、AI 亮点、备份和换机步骤。无法实测的部分标记待验。
- 以下函数逐一匿名下载指南首页、阅读器 JS 和 CSS、AI 预算分项示例图、备份示例图、两张税务示例图和整本 PDF。每项均须 HTTP 200，MIME 正确，SHA-256 与固定提交解压后的对应文件一致。任一失败都不能记为通过。两处均先设置已验证的 `source_root`，定义下列函数，只执行本机角色对应的调用。禁止跳过证书检查、跟随登录跳转或带入 Cookie。

```bash
biin_guide_check() (
  set -euo pipefail
  umask 077
  : "${source_root:?请先设置已核验程序的解压根目录}"
  base='https://opc-test.fuma.hk:8443/ledger/guide/'
  case "${1:-}" in
    origin) route=(--resolve 'opc-test.fuma.hk:8443:127.0.0.1') ;;
    public) route=() ;;
    *) printf '%s\n' '请指定 origin 或 public' >&2; exit 2 ;;
  esac
  tmp=$(mktemp) || exit 1
  trap 'rm -f -- "$tmp"' EXIT
  for file in index.html reader.js reader.css cost.png backup.png taxAlerts.png taxEvidence.png manual.pdf; do
    url="$base$file"
    case "$file" in
      index.html) mime=text/html; url="$base" ;;
      reader.js) mime=text/javascript ;;
      reader.css) mime=text/css ;;
      *.png) mime=image/png ;;
      manual.pdf) mime=application/pdf ;;
    esac
    src="$source_root/cloud/public/guide/$file"
    [[ -f "$src" && -s "$src" && ! -L "$src" ]] || exit 1
    expected=$(sha256sum -- "$src") || exit 1
    reply=$(curl -q --noproxy '*' --silent --show-error --fail \
      --connect-timeout 5 --max-time 120 -H 'Accept-Encoding: identity' \
      -H 'Cache-Control: no-cache' "${route[@]}" --output "$tmp" \
      --write-out '%{http_code} %{content_type}' "$url") || exit 1
    [[ "${reply%%;*}" == "200 $mime" ]] || {
      printf '%s\n' "$file 状态码或 MIME 不符" >&2
      exit 1
    }
    actual=$(sha256sum -- "$tmp") || exit 1
    [[ "${expected%% *}" == "${actual%% *}" ]] || {
      printf '%s\n' "$file 摘要不符" >&2
      exit 1
    }
    if [[ "$file" == manual.pdf ]]; then
      [[ "$(head -c 5 "$tmp")" == '%PDF-' ]] || exit 1
    fi
    printf '%s\n' "$1 $file 200 $mime SHA-256 OK"
  done
)
# 目标服务器执行 biin_guide_check origin
# 独立外网管理环境执行 biin_guide_check public
```

### 私密登录与功能抽查

以下检查仅在原管理员私密操作窗口进行。只核对页面和响应状态，禁止把私密数据、材料或截图复制到会话。签名请求仅由现有 OPC 客户端生成，不导出密钥和签名重放，不用自造请求验证写操作。

1. 私密使用原管理员验证已有账号，核对 `GET /ledger/auth/me` 和中台管理员会话。通过已有授权的只读查询核对原项目、账务、附件、中台成员及授权。请在私密窗口由负责人亲自输入原密码。维护窗口内先避开工作台首页和协作总览等会触发协作同步的入口。若出现首次开通或原账号异常，停止操作并按第 6 节核查。服务重启后中台会话可能需要重新登录。浏览器显示旧页面时先用新会话核对实际静态资源，不清空包含草稿的本机存储。
2. 已接入且具备对应权限时，可通过当前登录会话核对 `POST /ledger/api/opc/finance` 的 `list`。它使用工作台正式连接经签名域 `/v1/finance` 查询。只核对成功状态和既有授权。只看返回是否符合原账号授权，不留存响应正文。没有接入、没有权限或缺对应实例时说明原因，禁止临时扩权和重新绑定。若原本已接入且有权访问的账号出现签名失败、错误业务归属或数据异常，暂停并排查或回滚。
3. 用现有只读结果核对项目、排期、合伙份额、委托、报销和月结。中台核对原有成员、授权与签名服务。项目重评、企业核查和队列只验入口与状态，请勿发起模型任务、收费查询或更改额度。
   - **工作室税务检查**。在原工作室主账号私密窗口，通过当前同源会话只读核验 `GET /ledger/api/mobile/tax-reminders` 为 200，检查 profile、periodProfile、events、evidence 和 tips 字段存在。未设置时 profile.vatType 为 unknown，首次空日程正常。只核对结构和状态，禁止复制响应内容或在终端提取 Cookie。若已配置，保留原身份、历史核定日和登记状态。原有非财务账号如可用，核验其无法读取。匿名泄露、错账套、已授权主账号异常拒绝或数据丢失均按异常处理。
   - 原账号打开「税务与月结 → 税务提醒」，检查「申报日程」「催票清单」「AI 分析」和顶栏入口。可查看登记入口但不提交。未设身份先由负责人稍后按实际核定资料自行设置，预计期限需在正式渠道核实。AI 页面只看本地提示，禁止点「请豆包分析」或「重新分析」。公开排期不得出现税务事件。设备无法实测时如实记录。Android、iOS 0.2.0 重新加载同一站点，鸿蒙原生卡片另需签名安装 0.4.2，禁止在服务器上代为打包或发布。
4. 不能私密登录或无业务样本的项目明确标记「待本人验收」。跨工作室写入、转款抵扣、回单重放、审批、填票及实际入账只允许在隔离的合成环境回归。公网和回环均通过、原账号和历史数据核对无误、Xray 基线无变化，才解除业务停写。涉及公网验收时，在网关启动前保持已确认的停写窗口，并在验收后复核业务基线。两套服务仅核验时省略停写步骤。退出持锁 shell 后检查服务仍可用。外网受限时如实写明，不能仅凭回环成功宣布公网通过。
5. 解除停写后，用主账号在「使用指南」核对导出 PDF 和分享链接。登录后的下载使用同源 `GET /ledger/api/guide/manual.pdf`，文件摘要应与上表相同。打开「公司与设置 → 工作台与备份」，只看「导出完整备份」和折叠的「高级维护」入口。不输入密码、不启动备份、不配对、不迁移、不办理升级。再从项目详情查看现有项目的「资金与收益」，核对预计或结算利润、待收付、共同费用及预付状态。已有委托可核对原包干或约定报销范围。若相应功能页会触发自动协作同步，按正常上线后业务流程验收。没有样本时记为待验收。

## 6. 回滚

1. 若新程序无法启动、税务接口或鉴权异常、指南或 PDF 缺失、公开内容泄露、TLS／隔离不符、数据基线异常或 443 基线变化，停止继续切换和开放写入，保留备份和日志。443 基线变化时记录差异并报告，由原运维负责人判断 Xray。BIIN 回滚的范围仅为两套 BIIN 服务及其程序，不操作 Xray。先停止切换范围内的边缘、应用并核实停写，为受影响的实例单独保存失败现场、当前数据及完整备份。仅单端切换失败时核实原配套版本的兼容性，不能让新版 OPC 连到不支持资金接口的旧中台继续办理资金业务。需双端回退时，按 **先 OPC、后中台** 的顺序切回程序。
2. 保留数据库及配置，默认仅回滚程序与外层脚本。若已出现新版税务设置或办结记录，先保存现状，确认旧版本能安全保留这些字段。无法确认时维持停写，申请兼容修复，不得删除相关记录。回退前再次比较 `joint_finance`、`joint_evidence`、`joint_bank_refs`、合伙记录、委托记录、本地账务和审核记录与基线。若退回的版本不具备新版资金管理能力，且存在新资金事件、未核实付款、已批准代垫、待结转预付、已共享材料或本地凭证变动，旧端可能误读合伙分摊且无法继续办结。此时暂停普通回退及业务写入，保全受影响的数据库和凭据，请我确认恢复到兼容版本的路径。不可用旧端重新录入或结清。禁止删表或清除防重标记。回退应用不会撤销真实银行汇款或已确认会计凭证。旧版兼容性或库完整性检查失败时，停止对该实例开放写入，在隔离目录使用已验证归档演练恢复。真正恢复到在线目录前，须核对升级后写入与原备份的差异并取得我的明确同意。不要拿旧库直接覆盖在线库。
3. 核实满足回退条件且仍然停写后，在同盘将失败的 `app` 改名留存，把预留旧 `app` 移回原路径，同时恢复原三份外层脚本。若切换只完成一部分，以前面记录的移动状态逐项恢复。沿用原数据、配置、运行时、密钥及证书，再按应用、边缘顺序启动。若另一实例已停机但未切换，记得按原状态恢复它的单元。对照原有文件清单和旧版本重复回环、外网、SQLite、账号和 Xray 验收。旧版本原先没有的税务提醒、指南外链、PDF 和备份入口可以在程序回退后消失，请在回执中说明。
4. 将实际回退结果和可继续使用的入口发给我。若程序回退也失败，留下现场和所有快照，报告具体阻塞，不转去重装或更改 Xray。

## 7. 给负责人的脱敏回执

- 工作台和中台分别列出「已切换」「仅核验」「已回滚」或「受阻」，原程序与固定目标提交、实际文件清单核验和已验证的生效内容。仅核验中台应说明未重启及其依赖比对结果，不把历史安装提交写成本次提交。
- 记录停写起止 UTC、可回退程序位置标识、受保护的备份标识、实际恢复演练及摘要核对结果。注明是否真实回滚，是否影响账号、权限、账套、云盘、资金事件、附件、证书和续期。复核 Xray 443 的原 PID、启动时间、监听和单元标识均保持一致。
- 分别报告回环、公网、管理域和签名域隔离、税务特性标志、匿名 401 和有权账号 200、两个税务指南直达、匿名业务和备份权限、原账号登录、指南搜索、AI 亮点直达与刷新、首页及 JS、CSS、PNG、PDF 的回环与公网校验。提供实际验证通过的公开指南与 PDF 地址，说明首次设置由负责人在「公司与设置 → 税务提醒」完成。列出未测、需本人验收项及是否有任何意外写入、发布、收费调用或迁移。不得把仅能本机访问报告为公网通过。
- 回执只保留结果。不得包含密码、密钥、授权、签名材料、Cookie、开通链接、内部日志、备份文件、客户和财务明细。
