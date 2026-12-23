# ChatGPT Work 执行单｜柏应 BIIN-032 / 033 · 现有东京独立工作台原地升级

> 柏泽将这份文件交给 ChatGPT Work，用于更新现有工作台。请先核对当前会话的服务器操作授权、目标和维护窗口，完成现场预检、停写备份、恢复演练、程序升级、只读验收和脱敏回执。由你执行技术步骤，无需柏泽输入命令。请使用已授权的私密连接，禁止在聊天中收取密码、令牌、证书私钥或账套。

**只升级现有柏应工作台程序。保留所有业务数据，包括已有账号、公司资料、登录设置、账务、项目、云盘和附件。** 此次让主账号看到「搬到空白服务器」「旧站打包」「新站导入」「导入片场账本」「重置工作台」。禁止实际搬家、探测新机、重置、导入、配对、开通新站、签发或更换证书。严禁在现有机器运行首装、prepare-target、move-target.sh、move-receive.mjs 或 move-renew.sh。

此文件沿用上次东京 OPC 实例的资产记录。先只读核实。若被指定的目标与下表不符，不得改动其他实例。新机的 80/443 等要求仅用于未来单独授权的搬家，本次保留当前入口。

| 角色 | 现有地址或位置 | 此次范围 |
| --- | --- | --- |
| 东京 Debian 独立工作台 OPC | `https://opc-test.fuma.hk:8443`，应用回环 `127.0.0.1:8787` | 只允许更新 `/opt/biin-opc/app` 和外层的 `front.mjs`、`preflight.mjs`、`setup.sh` 和新增只读副本 `move-setup.sh`。尽量只停一次工作台 |
| 同机柏应中台 | 签名域、管理域共用 HTTPS 9443，回环 8790 | 只读核对。与上一主线相比运行依赖不变，不停机、不替换、不复制运行中的数据库 |
| 原 Xray 和证书 | TCP 443，含现有 UDP 监听 | 不改动服务、进程、证书、续期规则、配置和网络。禁止重启主机、开端口、调整防火墙、安全组、DNS、TLS、网关或代理 |

以负责人指定目标、已有资产清单、SSH 主机指纹和站点配置交叉核对。若机器或实例与上表不符，停在只读阶段并报告。禁止按域名猜测 SSH 主机。不得操作其他工作室、迁移旧片场账本服务器、发布 OTA、更新 Gitee、安装手机应用或调用收费模型。程序获取和备份传输必须使用已核验的安全通道。

## 1　固定程序来源

本次经 [PR #13](https://github.com/baize2755/biin/pull/13) 和 [PR #14](https://github.com/baize2755/biin/pull/14) 合入 [GitHub 主线](https://github.com/baize2755/biin/tree/8fdf0d87c3fc9d0b807c8c9e203931eac5578cf4)。工作台仍显示 **3.6.0**。历史标签 `v3.6.0` 缺少本次功能，不能用版本号或健康码代替文件核验。

| 依据 | 预期值 |
| --- | --- |
| 固定 main 提交 | `8fdf0d87c3fc9d0b807c8c9e203931eac5578cf4` |
| OPC 程序清单，254 项 | SHA-256 `cc65397242ba4e60f8dc01f3a689d6a1858e2d4a752601f87009d444702543a2` |
| 中台运行依赖清单，24 项 | SHA-256 `d3188c2de99a417ef6ffd8d2b8cb61a9235fac3eac9bd871f3847c3fd6a984d7` |
| 公开图解 PDF，60 页 | SHA-256 `c8be9692c6ce33c8f66443a9bc747db3c34a08008090381489be9335646444cf` |
| 可选离线包 `BIIN-033-8fdf0d8-OPC.tar.gz` | SHA-256 `835a31739ce7c504cfa598856f1fddc7a20d0ff13049525b91063eb84c234c32` |

程序清单按原规则计算，含工作台 251 个文件和外层 3 个原始文件。外层新增的 `move-setup.sh` 来自同一份 setup.sh，另行检查内容、属主和权限。独立核对[标准安装条件](https://github.com/baize2755/biin/blob/8fdf0d87c3fc9d0b807c8c9e203931eac5578cf4/deploy/cloud/STANDARD.md)及[本次验收边界](https://github.com/baize2755/biin/blob/8fdf0d87c3fc9d0b807c8c9e203931eac5578cf4/tasks/BIIN-033.md)。线上是否已装上次版本需现场核实。

**正常只需这份 Markdown。** 在可信管理机上执行 A，从 GitHub 取得固定代码。若收到随附的离线包，可改用 B。两种路径都要核对第 2 节程序清单。程序已构建，不在服务器上运行 npm、重建前端或安装依赖。

### A　从 GitHub 获取

使用独立的 Bash 会话和空目录。脚本只导出运行所需目录。若网络无法访问 GitHub，使用 B，禁止从第三方镜像下载同名包。

```bash
set -euo pipefail
umask 077
revision=8fdf0d87c3fc9d0b807c8c9e203931eac5578cf4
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
printf '%s  %s\n' '835a31739ce7c504cfa598856f1fddc7a20d0ff13049525b91063eb84c234c32' 'BIIN-033-8fdf0d8-OPC.tar.gz' | sha256sum -c -
test ! -e biin-opc.tar
gzip -dc -- BIIN-033-8fdf0d8-OPC.tar.gz > biin-opc.tar
printf '%s  biin-opc.tar\n' '2dde8db4ea4e01cae2eb43dcf751ef579c62860a0f0faab622dbd04ca9e93e45' | sha256sum -c -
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
printf '%s  %s\n' 'cc65397242ba4e60f8dc01f3a689d6a1858e2d4a752601f87009d444702543a2' "$checks/target" 'd3188c2de99a417ef6ffd8d2b8cb61a9235fac3eac9bd871f3847c3fd6a984d7' "$checks/hub-target" \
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
fi
```

4. 对照[实机回执](https://github.com/baize2755/biin/blob/5a5e4758d2daab55958a6558f5d5f602c2da4549/tasks/BIIN-018-deployment-receipt.md)及负责人持有的后续资料。早期回执记录过工作台 `1a4f2fb`、中台 `8c3c7f2`，后续升级稿不能证明已经实装。旧工作台完整程序清单可按下表辨识。

| 旧基线 | 项数 | 清单 SHA-256 |
| --- | ---: | --- |
| `041dead`（上一版 BIIN-031） | 240 | `ce7e69427a2bf9d4e8abf738e0797978c19b65d7db17e1945df3ee4f779763e4` |
| `48c046b` | 233 | `4405df1a932800aebd46e012982c0e75840c5a8d7d4cc99ddfc09e447aa2a263` |
| `9910d15` | 226 | `57ca8a2080cf4c95868114fec4ba8c57fcecbac025065d59900d23fc9e356c98` |
| `983651e` 或 `905e305` | 167 | `6afacd58bc542f9b129dd695cd14dd89d99709ad4ca71346622d25baed9c7b1f` |
| `1a4f2fb` | 154 | `ef87e76d5ac458162a8b7e386453bcb4839bf70978f4f674d0fde20cb4a8093e` |

5. 查看 `LEDGER_DATA_DIR` 实际位置。标准路径是 `/var/lib/biin-opc/data`。对其真实绝对路径字符串做 SHA-256，输入不含换行。取前 16 位，核对父目录 `.BaiceVersions-<前16位>/active.json`、签名、当前实际工作进程与重启后会加载的程序。检查同级所有 `.BaiceVersions-*/active.json`。任一活动指针会禁用空机向导。发现指针时保留原状并报告，勿删指针、绕过信任或强制降级。程序已经与目标一致、外层安装副本也已核实且服务确实加载本版时，执行第 5、7 节只读验收，**无需重启**。仅清单相同不足以判定已安装。
6. 现场版本不明、存在本地定制、更新版本或不兼容改库时保留现场。对表外可信提交用相同算法重新生成对照清单。中台完整清单可能因随附工作台资源而不同，需另比对 24 项运行依赖。若为早期中台，核实是否已接入及协作、合伙、资金和签名协议兼容性。涉及旧版跨代变化时先在隔离环境验证升级与回退。确认依赖不兼容、需联动更新中台或无法排除影响时，**停在原站运行状态，说明差异并另行安排中台升级**。不要按旧稿自动扩大范围。
7. 以原运行用户核对已装 Node 24.x，最低 24.20，支持 `node:sqlite`、`node:worker_threads`。核对 `ProtectSystem`、`ReadWritePaths` 等有效配置。临时上传在数据根的**父目录** `/var/lib/biin-opc/.biin-import-*`。工作台用户需能遍历和写入父目录、数据根、`data/auto-backups` 和 `data/data/attachments`（后两者相对 `/var/lib/biin-opc`）。缺失可选目录时核实其父目录允许应用自行创建。在相同文件系统的独立临时目录用合成文件验证硬链接与目录 fsync。禁止改宽权限或删除旧文件腾空间。
8. 磁盘须足以容纳新旧程序、全量归档、隔离恢复及异常现场。另检查将来导入的存储余量。上传时父分区至少需备份大小的两倍加 64 MiB，确认时数据根分区至少需备份大小加 64 MiB，另留数据库和保护备份空间。网关应保留 Host、Origin、Cookie、`X-Import-Id`、`X-Import-Offset`，允许每段 4 MiB 的二进制请求和最长约 14 分钟的预览或确认。仅核对配置，不改网关。
9. 本版的程序、启动器和全部迁移工具必须一起更新，单独替换网页或只做 OTA 无法启用向导。确认 `/opt/biin-opc/app`、Node 实际文件及父目录由 root 管理且组和其他用户均不可写。新版本要求标准 Linux x64 或 ARM64、配置的 HTTPS 来源、标准数据路径，以及可用的 `/usr/bin/ssh`、GNU `/usr/bin/tar`、gzip。SSH 和 tar 须为 root 管理的可信常规可执行文件。核对服务私有 /tmp 可运行临时验证助手。本次不要发起 SSH 探测、安装系统包、修改安全策略或给工作台提权。缺少前提条件先报告，不能认定自动搬家可用。
10. 核实 `/var/lib/biin-opc/data/bridge.secret` 为受保护的非链接常规文件，链接数为 1，至多 4096 字节，去掉首尾空白后至少 32 字符。只看检查结果，不打印值。数据目录必须是真实目录，非单独挂载点，允许服务账号在其父目录同盘创建和重命名工作目录。确认 `X-Workspace-Change` 请求头能送达健康接口，维护和健康响应不被缓存，代理及日志不记录请求体和口令。记录原 `move-setup.sh` 是否存在。若存在须为可信常规文件，核对来源和模式并纳入回退。任何异常保持旧站运行。
11. 仅当确需更新时，在原程序同一文件系统准备全新暂存目录。不可在原 app 上直接解压或逐个覆盖。以下只暂存和校验，不启动服务。

```bash
stage=$(mktemp -d "$base/.stage-033-XXXXXXXX")
install -d -m 0755 "$stage/app"
for part in start.mjs tools cloud desktop network lib; do
  cp -R --no-preserve=ownership,mode -- "$source_root/$part" "$stage/app/"
done
find "$stage/app" -type d -exec chmod 0755 {} +
find "$stage/app" -type f -exec chmod 0644 {} +
install -m 0644 "$source_root/deploy/cloud/"{front.mjs,preflight.mjs} "$stage/"
install -m 0700 "$source_root/deploy/cloud/setup.sh" "$stage/"
install -m 0644 "$source_root/deploy/cloud/setup.sh" "$stage/move-setup.sh"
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
biin_check_installer "$stage"
biin_program_manifest "$stage" installed > "$checks/staged"
cmp "$checks/staged" "$checks/target"
"$base/node" --no-warnings -e 'const [a,b]=process.versions.node.split(".").map(Number);if(a!==24||b<20)process.exit(1);require("node:sqlite");require("node:worker_threads")'
for f in app/start.mjs app/cloud/{server,filmledger-import,filmledger-job,agency-accounts}.mjs \
  app/desktop/{filmledger-import,archive}.mjs app/lib/{filmledger-portable,online-backup,workspace-replacement,workspace-swap}.mjs \
  app/cloud/{workspace-change,workspace-change-job,server-move,move-bundle,maintenance,backup-job}.mjs \
  app/tools/{workspace-manager,workspace-worker,move-ssh,move-askpass,move-receive}.mjs front.mjs preflight.mjs; do
  "$base/node" --check "$stage/$f"
done
bash -n "$stage/setup.sh"
bash -n "$stage/app/tools/transfer-service.sh"
bash -n "$stage/app/tools/move-target.sh"
bash -n "$stage/app/tools/move-renew.sh"
```

## 3　维护窗口、完整备份和恢复演练

**先向柏泽说明影响范围、预计停写时长、备份与回退安排。** 确认已进入约定窗口，原主账号可以私密验收，所有用户与关联写入已暂停。确保迁移、升级、备份、导出、上传、云盘、识别、AI 和协作队列没有进行中的任务。核对 `/etc/biin-opc/transfer.hold`、`/var/lib/biin-opc/.opc-transfer.sock`、接收目录、`.biin-import-*` 和附件目录下的 `.filmledger-*`。同时检查数据根同级的 `.biin-paused-*`、`.biin-server-move-*`、`.biin-outgoing-*`、`.biin-swap-*`、`.biin-history-*/state.json` 及实际维护状态。旧站停写、新站可能已启用、正在切换、待恢复或待确认时，禁止通过升级、降级或清理标记恢复写入。存在未核清的状态先等待，绝不强杀、删锁或清理这些目录。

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

1. 锁内复核现场清单、原程序路径、维护状态、OTA 指针、磁盘和 443 基线。准备同盘 root 专用回退目录与逐项移动记录。先 `systemctl stop biin-opc-edge.service`，再 `systemctl stop biin-opc.service`。确认两个单元 inactive、MainPID 为 0、无残留写入进程。如果尚未替换程序就遇到异常，确认数据安全后先恢复本次停止的原应用，再恢复原边缘。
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

## 4　只切换工作台程序

1. 确认已通过完整恢复演练、停写仍有效、暂存与旧程序同盘。新建 root 专用空目录保存旧版。按 `app`、`front.mjs`、`preflight.mjs`、`setup.sh`、`move-setup.sh` 逐项将原件同盘重命名至回退目录，将暂存对应项移入原路径。旧版没有 move-setup.sh 时仅新增该文件并记录原先缺失。每步使用不覆盖已有目的项的方式，检查源路径及目的路径实际状态并记录完成项。中断时依据记录逐项恢复，不盲目重跑。保留原 `start`、`node`、安装标记、用户、数据、证书、服务定义和启用状态。
2. 新程序在 `/opt/biin-opc` 下用 `biin_program_manifest "$base" installed > "$checks/after-opc"` 重新生成清单，确认命令成功并执行 `cmp "$checks/after-opc" "$checks/target"`。核对程序归 root，目录 0755，程序文件 0644，外层 setup.sh 为 0700，move-setup.sh 为 0644，并执行 `biin_check_installer "$base"` 校验两份安装源。用实际运行账号检查必需模块和网关文件可读。只检查脚本，**不得执行安装、重新开通、配对、迁移、更新证书或切换站点命令**。
3. 执行 `systemctl start biin-opc.service`。最多等待 90 秒，应用回环 `http://127.0.0.1:8787/health` 应为 200、ok 为 true、版本为 3.6.0。确认实际加载路径、SQLite 完整性和基线一致，再执行 `systemctl start biin-opc-edge.service`，检查 8443、9443 与 Xray。不得手工建表、改库、跑导入、初始化管理员或临时授予权限。
4. 保持业务停写，进入验收。超时、非预期退出、程序不一致或无法排除错误写入时按第 6 节处理。

## 5　源站、公网与主账号验收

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
- **原账号。** 核对业务基线后，由主账号在私密窗口登录。以同源会话只读检查 `GET /ledger/auth/me` 和 `GET /ledger/api/maintenance` 均为 200。维护结果须包含 `workspaceSwapEnabled=true`、`movePaused=false`、`serverMove.enabled=true`、`serverMove.stage="idle"`。不得复制登录信息、上传真实业务响应或截图。若原账号无法私密登录，将此项记为未验收，不能用管理员初始化或重置来替代。
- **维护接口。** 同一主账号会话仅发送 GET 到 `/ledger/api/maintenance/server-move`、`/ledger/api/workspace-change`、`/ledger/api/workspace-change/chunk`、`/ledger/api/maintenance/filmledger` 和 `/ledger/api/maintenance/filmledger/chunk`，均应返回 405。匿名 401 不能单独证明新功能已经安装。禁止提交维护 POST、验证新主机、下载或上传账套。
- **向导入口。** 进入「公司与设置 → 工作台与备份 → 高级维护」。确认「搬到空白服务器」显示新地址、核对身份、确认、搬家四步，停在第一步后取消。确认「旧站打包」「新站导入」.baice、「导入片场账本」.flbackup、「重置工作台」仍各自可见。只看初始界面，禁止填密码、选择文件、清空、迁移、触发打包或试记账。有可用普通员工账号时只读验证不具备维护权限。

- **指南与数据。** 无痕浏览器打开[搬到空白服务器](https://opc-test.fuma.hk:8443/ledger/guide/#migrate)、[重置工作台](https://opc-test.fuma.hk:8443/ledger/guide/#reset)和[导入片场账本](https://opc-test.fuma.hk:8443/ledger/guide/#filmledger)。刷新应定位相应章节，图示与箭头清晰。核实 [PDF 第 57–59 页](https://opc-test.fuma.hk:8443/ledger/guide/manual.pdf) 和窄屏显示。保持原项目、收支、合同、报销、客户、附件和权限不变，复核原始业务行与文件。只读验收不进行任何资金、税务或共享操作。
- **收尾。** 程序、数据、私密登录、源站及独立公网验收通过后才解除停写。退出持锁会话，复查服务、监听、证书和启用状态。无法完成的步骤如实标注，区分外部验证环境不可用与服务本身异常。无法按窗口完成时告知柏泽，按已验证的回退条件恢复原服务，禁止把未验证状态报成成功。

## 6　异常与回退

1. 发现非预期登录初始化、权限泄露、程序混装、数据变化、启动超时、TLS 异常或公网功能退化，立即暂停后续操作，保持停写。按边缘、应用顺序只停止本次切换的工作台单元，保存当前程序、日志、数据和异常时间点的受控备份。Xray 或中台异常只记录并报告，不操作这两项。
2. 判断是否出现新业务写入、自动升级、后台任务或库结构不兼容。无新增业务、原程序兼容且已验证可回退时，默认只恢复旧程序。把失败版本移到新的隔离目录，按移动记录逐项归还旧 `app` 及四份外层文件。原先没有 move-setup.sh 时，将新增副本随失败程序移至隔离目录。原先有时还原原件并核对原摘要、权限。只恢复实际更换过的项目。若可能已发生工作台切换或出现迁移保护记录，禁止通过降级绕过暂停，须先确认唯一可写端。重新生成 installed 清单与 `$checks/before-opc` 逐字节核对。
3. 保留数据、账号、密钥、配置及证书，先启动原应用，验证原库和回环，再启动原边缘，按旧基线复查原账号、公网 HTTPS、权限、原件、9443 与 443。旧版缺少向导时按原功能验收。回执明确已回退及仍可用的入口。
4. 有写入、账套已被导入、兼容性不明、数据库异常或原程序无法启动时，保持现场、阻止继续写入。先离线恢复验证并比对差异，报告需要保全的新增内容。未经柏泽另行明确授权不得恢复覆盖在线库，不得删除任何业务数据或直接重装。

## 7　请给柏泽的脱敏回执

将结果写在一条回复里。未执行和无法验证的项目写明原因，不粘贴原始响应、凭据、机器内部日志、客户资料、真实账务截图及备份文件。

| 回执项 | 请填写 |
| --- | --- |
| 更新结论 | 已切换、原本已是目标版本、已回退或受阻。记录 UTC 起止时间、实际停写时长及当前能否使用 |
| 版本证据 | 原程序来源、目标完整提交、254 项程序清单比对、安装副本一致性与权限、实际运行路径及 OTA 判定 |
| 安全保障 | 备份标识与还原演练结果、原库和副本完整性、原账号权限、账务及附件比对、旧程序可回退位置标识 |
| 工作台验收 | 源站和独立公网结果、匿名 401、主账号维护状态、五个只读 GET 405、两种导入与搬家和重置入口、静态资源、指南及 PDF |
| 保持不变 | 中台 9443 隔离和运行状态、Xray 443、证书与续期，是否发生意外变更 |
| 后续 | 明确本次是否触及账套、迁移、模型或发布。列出未测项、遗留风险和需要柏泽本人处理的事项 |

**本次只验收现有工作台程序升级。** 请明确告诉柏泽是否可以正常使用原工作台。本次不验证空白云机上的实际安装、公网证书签发、续期和切换。新版空机流程已完成模拟演练，正式搬家前应另用获准的测试主机验证。不要根据按钮可见或状态为 idle 推断已可在生产中切换。
