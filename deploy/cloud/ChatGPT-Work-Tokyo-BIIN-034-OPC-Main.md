# ChatGPT Work 执行单｜柏应 BIIN-034 · 东京工作台重置确认热修复

> 交给 ChatGPT Work。请先取得本次服务器升级、短暂停写和重启授权，核实主机及维护窗口。这份文件只提供执行步骤，不代替授权。由你完成技术操作并向柏泽提供脱敏回执。仅使用已授权私密通道，不在聊天中索取密码、会话、密钥或账套。

修复协作委托内容未变、只更新同步时间或记录顺序时，确认重置可能出现的「工作台或临时文件已变化」误报。工作台的业务变更保护仍然生效。此次只替换 **一个服务器程序文件**，保留现有数据、账号、权限、密钥、服务和配置。禁止在生产环境测试重置、导入、导出、搬家、配对、填密码、上传或修改账务，禁止安装新实例、对外发送公司数据或执行数据库改写。只在得到授权并完成备份演练后短暂停启东京工作台的应用及边缘服务。

**先告知柏泽**　重启会使旧的临时重置任务和下载链接失效。若仍有需保存的临时备份，请先由本人保存并确认可结束任务，不得代为下载或取消。已下载文件请妥善保留。升级后若柏泽本人决定重置，须刷新页面，重新创建保护备份，等待检查通过并完整下载，再核实后自行确认。不能沿用旧任务。不要以清空数据作为部署验收。

此文件沿用上次东京 OPC 实例的资产记录。先只读核实。若被指定的目标与下表不符，不得改动其他实例。新机的 80/443 等要求仅用于未来单独授权的搬家，本次保留当前入口。

| 角色 | 现有地址或位置 | 此次范围 |
| --- | --- | --- |
| 东京 Debian 独立工作台 OPC | `https://opc-test.fuma.hk:8443`，应用回环 `127.0.0.1:8787` | 只更新 `/opt/biin-opc/app/lib/workspace-replacement.mjs`，保持启动器、网关和安装源不变 |
| 同机柏应中台 | 签名域、管理域共用 HTTPS 9443，回环 8790 | 只读核对。与上一主线相比运行依赖不变，不停机、不替换、不复制运行中的数据库 |
| 原 Xray 和证书 | TCP 443，含现有 UDP 监听 | 不改动服务、进程、证书、续期规则、配置和网络。禁止重启主机、开端口、调整防火墙、安全组、DNS、TLS、网关或代理 |

以负责人指定目标、已有资产清单、SSH 主机指纹和站点配置交叉核对。若机器或实例与上表不符，停在只读阶段并报告。禁止按域名猜测 SSH 主机。不得操作其他工作室、迁移旧片场账本服务器、发布 OTA、更新 Gitee、安装手机应用或调用收费模型。程序获取和备份传输必须使用已核验的安全通道。

## 1　固定程序来源

[PR #15](https://github.com/baize2755/biin/pull/15) 和 [PR #16](https://github.com/baize2755/biin/pull/16) 对应的[主线固定提交](https://github.com/baize2755/biin/tree/4f43f6fb7be67af2837dc77980505a3039cdda64)。软件显示版本仍为 3.6.0，界面和指南未变化。页面、版本号和健康码不能单独证明热修复生效。

| 核验对象 | 预期值 |
| --- | --- |
| 允许升级的 BIIN-033 提交 | `8fdf0d87c3fc9d0b807c8c9e203931eac5578cf4` |
| BIIN-033 原程序清单 254 项 | SHA-256 `cc65397242ba4e60f8dc01f3a689d6a1858e2d4a752601f87009d444702543a2` |
| BIIN-033 原模块 | SHA-256 `840bb035eba2fc038ffb197e423a98dbc87b14b36cb2769d0fdbdb4c26ffafb9` |
| BIIN-034 目标 main 提交 | `4f43f6fb7be67af2837dc77980505a3039cdda64` |
| BIIN-034 目标程序清单 254 项 | SHA-256 `49db65727d885ef2f35663b2d59e9181141506b6a812d433a51a0b9968ee1462` |
| BIIN-034 新模块 | SHA-256 `0fec7ebc50e8871e7d30aa279402b3d10ded67e9ee7aca0044ab0604d0b7a060` |
| 可选离线包 `BIIN-034-4f43f6f-OPC.tar.gz` | SHA-256 `17dbe9042e98cf8b4c2eaf2b354e46e3a493d6177ef0ab4878516d237a7e23f5` |

归档包含完整只读比对基准。程序清单含 app 内 251 项和外层三份原始文件。另行核对 move-setup.sh。[变更说明与隔离验收](https://github.com/baize2755/biin/blob/4f43f6fb7be67af2837dc77980505a3039cdda64/tasks/BIIN-034.md)。现场只有 **全量清单完全匹配 BIIN-033** 才可操作。不得解压覆盖应用目录、修改外层文件、使用旧标签或用最新分支顶替固定提交。

**正常只需这份 Markdown。** 在可信管理机上执行 A，从 GitHub 取得固定代码。若收到随附的离线包，可改用 B。两种路径都要核对第 2 节程序清单。程序已构建，不在服务器上运行 npm、重建前端或安装依赖。

### A　从 GitHub 获取

使用独立的 Bash 会话和空目录。脚本只导出运行所需目录。若网络无法访问 GitHub，使用 B，禁止从第三方镜像下载同名包。

```bash
set -euo pipefail
umask 077
revision=4f43f6fb7be67af2837dc77980505a3039cdda64
fetch_dir=$(mktemp -d)
git -C "$fetch_dir" init --quiet
git -C "$fetch_dir" fetch --no-tags https://github.com/baize2755/biin.git refs/heads/main:refs/remotes/origin/main
git -C "$fetch_dir" merge-base --is-ancestor "$revision" refs/remotes/origin/main
git -C "$fetch_dir" -c tar.umask=0022 archive --format=tar --output="$fetch_dir/biin-opc.tar" "$revision" \
  start.mjs tools cloud desktop network lib deploy/cloud/front.mjs deploy/cloud/preflight.mjs deploy/cloud/setup.sh
cd "$fetch_dir"
test "$(git get-tar-commit-id < biin-opc.tar)" = "$revision"
sha256sum biin-opc.tar
```

记录发送端归档摘要。经已验证的 SSH 通道把 `biin-opc.tar` 传到服务器全新私密工作目录，核对两端 SHA-256 一致。GNU tar 归档、gzip 文件和程序清单分别计算，不混用摘要。独立公网验收机也保留同一份经过验证的归档。

### B　使用离线包

在只含收到的离线包的全新私密目录执行。核对无误后再解压。无需另行下载仓库。

```bash
set -euo pipefail
umask 077
printf '%s  %s\n' '17dbe9042e98cf8b4c2eaf2b354e46e3a493d6177ef0ab4878516d237a7e23f5' 'BIIN-034-4f43f6f-OPC.tar.gz' | sha256sum -c -
test ! -e biin-opc.tar
gzip -dc -- BIIN-034-4f43f6f-OPC.tar.gz > biin-opc.tar
printf '%s  biin-opc.tar\n' '254ecc755f9d8f19369788c56f2b77f53a59cd704f8869d6ed7d7036c4827332' | sha256sum -c -
```

## 2　离线核验与现场预检

在服务器和独立验收机上，各自在含已核验 `biin-opc.tar` 的私密目录执行本节代码。采用 Bash、GNU 工具、Python 3。各代码块按阶段单独执行。下列变量和函数后续要复用，保留会话。只在停机前的准备会话使用自动退出，停机后每步由执行者核对，有失败立即按第 6 节处理。

```bash
set -euo pipefail
umask 077
checks=$(mktemp -d)
source_root="$checks/source"
mkdir -m 700 "$source_root"
python3 - biin-opc.tar <<'PY'
import sys, tarfile
from pathlib import PurePosixPath
seen=set()
n=0
with tarfile.open(sys.argv[1], 'r:') as archive:
    for row in archive:
        p=PurePosixPath(row.name)
        if (not p.parts or p.is_absolute() or '..' in p.parts or str(p) in seen or
            not (row.isdir() or row.isfile()) or any(ord(c)<32 for c in row.name)):
            raise SystemExit('归档成员异常')
        seen.add(str(p))
        if row.isfile():
            n+=1
            if p.parts[0] not in ('lib','cloud','desktop','tools','network') and str(p) not in (
                'start.mjs','deploy/cloud/front.mjs','deploy/cloud/preflight.mjs','deploy/cloud/setup.sh'):
                raise SystemExit('程序范围异常')
if n!=254: raise SystemExit('文件数不符')
PY
tar --no-same-owner --no-same-permissions -xf biin-opc.tar -C "$source_root"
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

biin_program_manifest "$source_root" source > "$checks/target"
biin_hub_manifest "$source_root" source > "$checks/hub-target"
test "$(wc -l < "$checks/target")" -eq 254
test "$(wc -l < "$checks/hub-target")" -eq 24
printf '%s  %s\n' '49db65727d885ef2f35663b2d59e9181141506b6a812d433a51a0b9968ee1462' "$checks/target" 'd3188c2de99a417ef6ffd8d2b8cb61a9235fac3eac9bd871f3847c3fd6a984d7' "$checks/hub-target" \
  'c8be9692c6ce33c8f66443a9bc747db3c34a08008090381489be9335646444cf' "$source_root/cloud/public/guide/manual.pdf" | sha256sum -c -
```

### 在东京服务器上核对现状

1. 只读核查四个 BIIN 单元的状态、启动时间、启用状态、实际用户、工作路径、启动命令、环境文件及所有覆盖配置。工作台应为 `biin-opc.service` 与 `biin-opc-edge.service`。确认 `/opt/biin-opc/start workspace` 启动应用，边缘使用原 Node 和外层 `front.mjs`。核对 `/etc/biin-opc/current/origin`、`/etc/biin-net/current/origin` 及 `admin-origin`。私下核对三域的证书链、域名、有效期、证书与私钥配对结果、续期任务、时间窗口及最近成功记录。9443 双域须按原规则隔离，证书覆盖两域。若未配置自动续期，列为遗留项，勿修改。
2. 检查 8443、9443、两组回环端口与 443。以 `ss -H -ltnp 'sport = :443'` 及实际单元状态为准，私下记录 Xray 的监听、PID、启动时间、MainPID、InvocationID 和既有 UDP 监听。记录中台两个单元的同类基线。备份后、切换后及任何回退后复查不变。先按第 5 节只读抽查旧站原有功能，区分旧版缺项和原有故障。
3. 在服务器私密会话生成现场清单，任何文件读取失败均不得记为相同。

```bash
base=/opt/biin-opc
biin_program_manifest "$base" installed > "$checks/before-opc"
biin_program_manifest /opt/biin-net installed > "$checks/before-net"
sha256sum "$checks/before-opc" "$checks/before-net"
if biin_hub_manifest /opt/biin-net installed > "$checks/hub-before" && cmp -s "$checks/hub-target" "$checks/hub-before"; then
  printf '%s\n' '中台运行依赖相同，保持运行'
else
  printf '%s\n' '中台运行依赖不匹配或不完整，先核实来源和兼容性' >&2
  exit 1
fi
biin_check_installer() (
  set -euo pipefail
  cd -- "$1" || exit 1
  for f in setup.sh move-setup.sh; do
    test -f "$f" && test ! -L "$f" || exit 1
    test "$(stat -c '%u:%g:%h' -- "$f")" = 0:0:1 || exit 1
  done
  test "$(stat -c %a setup.sh)" = 700 || exit 1
  test "$(stat -c %a move-setup.sh)" = 644 || exit 1
  cmp setup.sh move-setup.sh
)
biin_check_installer "$base"
rel=lib/workspace-replacement.mjs
live="$base/app/$rel"
source_file="$source_root/$rel"
old_sha=840bb035eba2fc038ffb197e423a98dbc87b14b36cb2769d0fdbdb4c26ffafb9
new_sha=0fec7ebc50e8871e7d30aa279402b3d10ded67e9ee7aca0044ab0604d0b7a060
old_tree=cc65397242ba4e60f8dc01f3a689d6a1858e2d4a752601f87009d444702543a2
new_tree=49db65727d885ef2f35663b2d59e9181141506b6a812d433a51a0b9968ee1462
biin_module_ok() (
  set -euo pipefail
  test -f "$1" && test ! -L "$1" || exit 1
  test "$(stat -c '%u:%g:%a:%h' -- "$1")" = 0:0:644:1 || exit 1
  printf '%s  %s\n' "$2" "$1" | sha256sum -c -
)
test "$(realpath -e "$live")" = "$live"
test "$(stat -c %d "$live")" = "$(stat -c %d "$base")"
printf '%s  %s\n' "$new_sha" "$source_file" | sha256sum -c -
"$base/node" --check "$source_file"
if cmp -s "$checks/target" "$checks/before-opc"; then
  biin_module_ok "$live" "$new_sha"
  printf '%s\n' '已是目标文件。禁止重复切换，核对是否已由新进程加载。'
elif printf '%s  %s\n' "$old_tree" "$checks/before-opc" | sha256sum -c -; then
  biin_module_ok "$live" "$old_sha"
  printf '%s\n' '旧基线匹配，继续核对其余前提'
else
  printf '%s\n' '非指定基线。保留原服务，停止更新。' >&2
  exit 1
fi
```

4. 现场若已是目标清单，核对实际进程使用的程序、上一次切换记录、模块元数据和进程启动时间。已确认新程序运行时直接进行第 5、7 节只读验收，不重复重启。若仅磁盘已更新但无法确认加载，保留现场，另核实后再安排重启。不得按旧清单覆盖。
5. 核实工作台的实际目录、进程、系统用户、Node 24.20 及以上 24.x 和 HTTPS 来源。标准数据根为 `/var/lib/biin-opc/data`，应用由 `/opt/biin-opc/app/start.mjs` 管理。程序及父目录由 root 管理，无链接替代、额外挂载、越权可写权限、自定义 ACL 或特殊扩展属性。检查有效服务配置、程序属主、读权限、剩余磁盘及隔离恢复容量。核对父目录 `.BaiceVersions-*/active.json`，遇到 OTA 指针、定制程序、不同来源、混装、数据库异常、启动路径或权限有异一律停在预检，保留现场，禁止删指针、降级或扩大到整站升级。
6. 确认所有核验通过、旧基线匹配且获准升级后才在程序目录外同盘暂存。记录私有路径，供异常重连使用。不要写入 app 内的其他文件。

```bash
printf '%s  %s\n' "$old_tree" "$checks/before-opc" | sha256sum -c -
biin_module_ok "$live" "$old_sha"
stage=$(mktemp -d "$base/.stage-034-XXXXXXXX")
test "$(stat -c %d "$stage")" = "$(stat -c %d "$live")"
install -o root -g root -m 0644 -- "$source_file" "$stage/new.mjs"
biin_module_ok "$stage/new.mjs" "$new_sha"
cmp -- "$source_file" "$stage/new.mjs"
"$base/node" --check "$stage/new.mjs"
```

## 3　维护窗口、完整备份和恢复演练

**先向柏泽说明影响范围、预计停写时长、备份与回退安排。** 确认已进入约定窗口，可使用本人现有的私密登录会话做只读验收，所有用户与关联写入已暂停。确保迁移、升级、备份、导出、上传、云盘、识别、AI 和协作队列没有进行中的任务。核对 `/etc/biin-opc/transfer.hold`、`/var/lib/biin-opc/.opc-transfer.sock`、接收目录、`.biin-import-*` 和附件目录下的 `.filmledger-*`。同时检查数据根同级的 `.biin-paused-*`、`.biin-server-move-*`、`.biin-outgoing-*`、`.biin-swap-*`、`.biin-history-*/state.json` 及实际维护状态。旧站停写、新站可能已启用、正在切换、待恢复或待确认时，禁止通过升级、降级或清理标记恢复写入。存在未核清的状态先等待，绝不强杀、删锁或清理这些目录。

使用可重连的受控 root Bash 会话。先核对实际的续期任务和互斥机制。若与下例一致，先取原续期锁，再取部署锁，持续持有至成功或回退结束。若失败，退出本次专用会话释放已取的锁，保持原站。

```bash
umask 077
exec 7>>/run/biin-opc-certbot-renew.lock || exit 1
flock -n 7 || exit 1
exec 9>>/run/biin-deploy.lock || exit 1
flock -n 9 || exit 1
# 停写后逐步核对状态，保留持锁会话以便处理异常。
set +e
```

**停写期间逐条检查退出码。出错就停止下一步，核对已停单元并处理回退。保持原会话和锁可用。**

1. 锁内复核现场清单、原程序路径、维护状态、OTA 指针、磁盘和 443 基线。准备同盘 root 专用回退目录与切换记录。先 `systemctl stop biin-opc-edge.service`，再 `systemctl stop biin-opc.service`。确认两个单元 inactive、MainPID 为 0、无残留写入进程。如果尚未替换程序就遇到异常，确认数据安全后先恢复本次停止的原应用，再恢复原边缘。
2. 停写后，用支持保留属主、权限、ACL、扩展属性、链接的归档工具在独立的受控位置做完整备份。目录 0700、归档 0600。涵盖整个 `/var/lib/biin-opc`（含隐藏的迁移记录、历史目录、回退副本、暂停标记）、`/etc/biin-opc`、`/opt/biin-opc`（排除刚创建的暂存目录）、实际两个 unit 与覆盖配置、原 Node 及 BIIN 引用的配置和续期材料。核实所有外部数据挂载、指向目录外的链接和真实目标。只备份本实例资料，禁止复制无关服务的私钥。
3. 重点核对 `data/data/filmledger.sqlite3` 以及同时存在的 WAL、SHM、原件目录、云盘、审计、`bridge.secret`、现有 `reimbursement-bank.key`、AI 与连接配置、证书、信任资料、OTA 缓存和指针。保留可选文件原本不存在的事实，不补造密钥。不能用 .flbackup 或 .baice 代替整套备份。
4. 计算并复核归档 SHA-256，按已有授权的加密备份方案独立保存。实际取回、解密、解包到隔离目录，检查原文件与恢复文件、权限、链接和附件逐项一致。原始归档保持只读，恢复副本不联网、不启动、不连接中台。不得将任何备份、数据库、密钥或服务配置发到聊天、GitHub、公共网盘或第三方。
5. 对停写原库和恢复副本分别执行 SQLite 完整性检查。原库使用原服务用户，恢复副本使用有权限的隔离账号。下方为原库示例。运行前先确认实际文件存在。核对还原后可读取旧程序和配置，具备回退条件。任何一项失败都不得换程序。

```bash
runuser -u biin-opc -- /opt/biin-opc/node --no-warnings --input-type=module - /var/lib/biin-opc/data/data/filmledger.sqlite3 <<'JS'
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync(process.argv[2], {readOnly:true});
try {
  const rows=db.prepare('PRAGMA integrity_check').all();
  if(rows.length!==1||rows[0].integrity_check!=='ok')process.exitCode=1;
  else console.log('integrity_check OK');
} finally {db.close()}
JS
```

6. 私下按主键对比全部既有业务行、附件内容摘要和配置。至少覆盖 `agency_accounts` 的原身份、激活、凭据摘要及权限，`ledger_records`、`ledger_uploads`、`ledger_audit`、`ledger_meta`、项目、报销、合同、客户与云盘。先记录升级前基线，区分原本缺少的可选表。登录时间、会话和启动记录单列核对。只回报是否一致，不披露行值、密码摘要或业务统计。

## 4　仅原子替换一个模块

**必须先完成第 3 节，包括停写、停止工作台两个单元和离线恢复演练。** 在持锁会话中先定义下列函数。它只负责核验及单文件替换，不负责授权、停写、备份或服务管理。替换前后用全量清单复查。保留独立原件，不创建硬链接。失败时按第 6 节处理，切勿重复运行。

```bash
biin_swap_034() (
  set -euo pipefail
  case "$1" in
    apply) from="$old_sha" to="$new_sha" expected="$old_tree" result="$new_tree"
           candidate="$stage/new.mjs" keep="$stage/previous.mjs" ;;
    rollback) from="$new_sha" to="$old_sha" expected="$new_tree" result="$old_tree"
           candidate="$stage/return.mjs" keep="$stage/failed.mjs" ;;
    *) exit 2 ;;
  esac
  for unit in biin-opc-edge.service biin-opc.service; do
    test "$(systemctl show "$unit" -p ActiveState --value)" = inactive || exit 1
    test "$(systemctl show "$unit" -p MainPID --value)" = 0 || exit 1
  done
  test "$(realpath -e "$live")" = "$live" || exit 1
  test -d "$stage" && test ! -L "$stage" || exit 1
  test "$(stat -c '%u:%g:%a' "$stage")" = 0:0:700 || exit 1
  biin_check_installer "$base" || exit 1
  biin_program_manifest "$base" installed > "$checks/pre-$1" || exit 1
  printf '%s  %s\n' "$expected" "$checks/pre-$1" | sha256sum -c - || exit 1
  biin_module_ok "$live" "$from" || exit 1
  if [[ "$1" == rollback ]]; then
    biin_module_ok "$stage/previous.mjs" "$old_sha" || exit 1
    test ! -e "$candidate" && test ! -L "$candidate" || exit 1
    cp -a -- "$stage/previous.mjs" "$candidate" || exit 1
  fi
  biin_module_ok "$candidate" "$to" || exit 1
  "$base/node" --check "$candidate" || exit 1
  test ! -e "$keep" && test ! -L "$keep" || exit 1
  cp -a -- "$live" "$keep" || exit 1
  biin_module_ok "$keep" "$from" || exit 1
  sync -f "$stage" || exit 1
  python3 - "$candidate" "$live" <<'PY' || exit 1
import os,sys
src,dst=sys.argv[1:]
if os.stat(src).st_dev!=os.stat(dst).st_dev: raise SystemExit('跨盘，停止')
os.replace(src,dst)
for p in [src,dst]:
    fd=os.open(os.path.dirname(p),os.O_RDONLY|os.O_DIRECTORY)
    try: os.fsync(fd)
    finally: os.close(fd)
PY
  biin_module_ok "$live" "$to" || exit 1
  biin_program_manifest "$base" installed > "$checks/post-$1" || exit 1
  printf '%s  %s\n' "$result" "$checks/post-$1" | sha256sum -c - || exit 1
  biin_check_installer "$base" || exit 1
  runuser -u biin-opc -- "$base/node" --check "$live" || exit 1
)
```

1. 确认持锁、停写和备份验收仍有效，单独执行 `biin_swap_034 apply` 并核对退出码为 0。将 `$checks/post-apply` 与 `$checks/target` 用 cmp 比对。若异常，立即查明当前在线文件和清单，不要盲目重启。保留 `$stage/previous.mjs`。
2. 执行 `systemctl start biin-opc.service`。最多等待 90 秒，应用回环 `http://127.0.0.1:8787/health` 应为 200、ok 为 true、版本为 3.6.0。确认实际加载路径、SQLite 完整性和基线一致，再执行 `systemctl start biin-opc-edge.service`，检查 8443、9443 与 Xray。不得手工建表、改库、跑导入、初始化管理员或临时授予权限。
3. 保持业务停写，进入验收。超时、非预期退出、程序不一致或无法排除错误写入时按第 6 节处理。

## 5　源站、公网与只读验收

以下为只读检查。正常 TLS 校验，不使用 `-k`，不跟随跳转，不带 Cookie。服务器执行 `biin_verify_opc origin`，另一台独立外网管理机执行 `biin_verify_opc public`。各自先按第 2 节得出匹配的 `source_root`，再定义下方函数并执行相应调用。函数会比较实际返回内容，避免把旧版同名资源或登录页当作升级成功。每次执行都核实退出状态。

```bash
biin_verify_opc() (
  set -euo pipefail
  umask 077
  : "${source_root:?先核对目标程序文件}"
  host=opc-test.fuma.hk
  port=8443
  case "$1" in
    origin) route=(--resolve "$host:$port:127.0.0.1") ;;
    public) route=() ;;
    *) exit 2 ;;
  esac
  tmp=$(mktemp) || exit 1
  trap 'unlink -- "$tmp"' EXIT
  probe() {
    local reply
    reply=$(curl -q --noproxy '*' --silent --show-error --connect-timeout 6 --max-time 120 \
      -H 'Accept-Encoding: identity' -H 'Cache-Control: no-cache' "${route[@]}" \
      -o "$tmp" -w '%{http_code} %{content_type}' "https://$host:$port$1") || return 1
    [[ "${reply%% *}" == "$2" ]] || { printf '%s 状态异常 %s\n' "$1" "${reply%% *}" >&2; return 1; }
    if [[ -n "${3:-}" ]]; then
      [[ "${reply%%;*}" == "$2 $3" ]] || return 1
    fi
    printf '%s %s\n' "$1" "$2"
  }
  probe /ledger/health 200 application/json || exit 1
  python3 - "$tmp" <<'PY' || exit 1
import json,sys
with open(sys.argv[1]) as f: value=json.load(f)
features={'tax-reminders','joint-finance','project-assessment','company-reference-prices'}
if value.get('ok') is not True or value.get('version')!='3.6.0' or not features.issubset(value.get('features',[])):
    raise SystemExit('健康标志不符')
PY
  probe /ledger/access/ 200 text/html || exit 1
  for part in api/data auth/me api/maintenance api/maintenance/filmledger api/maintenance/filmledger/chunk \
      api/maintenance/server-move api/workspace-change api/workspace-change/chunk \
      api/maintenance/download/00000000-0000-0000-0000-000000000000 api/backup/export api/guide/manual.pdf api/mobile/tax-reminders; do
    probe "/ledger/$part" 401 || exit 1
  done
  probe /admin/ 404 || exit 1
  probe /ledger/internal/summary 404 || exit 1
  probe /ledger/guide/core.json 404 || exit 1
  for file in app.js style.css bridge.js guide/index.html guide/reader.js guide/reader.css \
      guide/filmledger.png guide/migrate.png guide/reset.png guide/manual.pdf; do
    url="/ledger/$file"
    case "$file" in
      guide/index.html) url=/ledger/guide/; mime=text/html ;;
      guide/reader.js) mime=text/javascript ;;
      *.js) mime=application/javascript ;;
      *.css) mime=text/css ;;
      *.png) mime=image/png ;;
      *.pdf) mime=application/pdf ;;
    esac
    probe "$url" 200 "$mime" || exit 1
    cmp -s "$tmp" "$source_root/cloud/public/$file" || { printf '%s 资源不匹配\n' "$file" >&2; exit 1; }
  done
  printf '%s 工作台资源和匿名权限核对完成\n' "$1"
)
# 服务器执行 biin_verify_opc origin
# 独立外网验收机执行 biin_verify_opc public
```

- **同机隔离。** 原中台回环 `http://127.0.0.1:8790/health` 为 200。对真实管理域、签名域分别保留 Host 和 SNI 做本机与公网验证。管理域 `/` 跳至 `/admin/`，该页面为 200，匿名 `/admin/state` 为 401。签名域 `/admin/` 为 404。管理域不能访问签名 API。复核两个中台单元和 Xray 进程、监听、证书及续期机制未变。原本隔离的回环端口不得外放。
- **只读会话。** 仅使用主账号本人现有、已授权的私密登录会话检查工作台。无现成会话则标记该项未验收，不输入密码，不重置账号，不采集 Cookie。只读 GET `/ledger/auth/me` 和 `/ledger/api/maintenance` 应返回 200。核对 workspaceSwapEnabled 为 true、movePaused 为 false、serverMove.enabled 为 true、stage 为 idle，重启后没有旧临时任务。
- **界面。** 只查看「公司与设置 → 工作台与备份 → 高级维护」中两类文件导入、重置和搬家入口。禁止触发任何维护 POST。不要实际验证清空流程。核对业务资料与权限未变。若需要验证修复逻辑，只能在完全隔离的合成环境中执行回归测试。
- **生效证据。** 新模块摘要、完整目标程序清单、启动前后进程身份变化、启动时间晚于切换时间、实际加载目录、无 OTA 覆盖、新进程健康均需记录。前端和健康检查与上版一致，仅证明服务可用。保持原有入口和业务基线。确认恢复业务的条件及维护窗口，释放本次私密会话的锁，保留回退材料。

## 6　异常与回退

1. 出现意外写入、程序或权限不符、启动或 HTTPS 异常时，停止后续步骤。保持停写并保全现场。复核实际清单及文件摘要，确认没有正在迁移、重置、切换、暂停标志、OTA 更新或其他写入。只处理此次工作台，禁止触碰中台和 Xray。
2. 若尚未替换且完整旧清单未变，确认安全后仅恢复本次停止的旧服务。若已完整切换、数据未变且确认兼容可回退，保留本次故障版本及现场备份，按边缘、应用顺序停止工作台两个单元，持锁执行 `biin_swap_034 rollback` 并确认返回 0。用 `cmp "$checks/post-rollback" "$checks/before-opc"` 确认与原程序完全一致，保留旧版原件和新文件副本。先启应用并验证原库和回环，再启边缘，按第 5 节复验，告知旧版仍可能遇到原误报。
3. 若有新增写入、权限漂移、基线不符、切换状态不明或回退失败，保持现场并报告，禁止跳过校验强行回退、恢复覆盖在线库、重装、手工修库、删保护标志或替换其他文件。任何数据恢复须另行授权。

## 7　向柏泽提供脱敏回执

- 记录 UTC 起止时间、停写时长，结论为已升级、原已生效、已回退或受阻，明确当前站点能否正常使用。
- 记录原始和目标清单、前后模块摘要与权限、固定 main 提交、新进程及路径证据、保护备份与恢复演练、数据一致性、应用及公网检查、中台和 Xray 保持情况。只报核验结果，不回传密码、密钥、完整日志、客户资料、业务数据或备份。
- 明确此次没有重置、导入或迁移任何生产资料。列明未验收项。提醒柏泽，**重启后旧的临时重置任务失效。如仍决定重置，请本人重新生成并完整下载保护备份，保留备份密码，再决定是否确认。**
