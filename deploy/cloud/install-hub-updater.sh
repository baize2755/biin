#!/usr/bin/env bash
# First installation only. Never edit the app, its configuration, data or keys.
set -Eeuo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
unset NODE_OPTIONS NODE_PATH TAR_OPTIONS PYTHONPATH PYTHONHOME
die() { printf '%s\n' "$1" >&2; exit 1; }
usage='首次安装请用 sudo bash deploy/cloud/install-hub-updater.sh /绝对路径/hub-public.pem。只上传独立的 Ed25519 公钥，私钥请留在离线签包设备上。'
[[ $# -eq 1 && $1 == /* && -s $1 && -f $1 && ! -L $1 ]] || die "$usage"
pub=$1
[[ $EUID == 0 && -d /run/systemd/system && $(uname -s) == Linux ]] || die '仅支持由 systemd 管理的标准 Linux 中台，需要管理员权限。'
here=$(cd -- "$(dirname -- "$0")" && pwd -P)
source_root=$(cd -- "$here/../.." && pwd -P)
base=/opt/biin-net
runner=$base/updater
vault=$base/.ota
queue=/var/lib/biin-net-updates
backups=/var/backups/biin-net-updates
units=/etc/systemd/system
dropin=$units/biin-net.service.d
name=biin-net-updater
for cmd in python3 flock cp tar sync curl systemctl id sleep; do
 [[ -x /usr/bin/$cmd ]] || die "缺少系统工具 /usr/bin/$cmd 。"
done
/usr/bin/python3 -I -S -c 'import ctypes; ctypes.CDLL(None).renameat2' >/dev/null 2>&1 || die '需要支持原子交换目录的 Linux 和 Python 3。'
tar --version | grep -Fq 'GNU tar' || die '需要 GNU tar 以完整保留备份权限。'
exec 9>/run/biin-deploy.lock
flock -n 9 || die '另一项部署正在进行，请稍后再试。'
secure() {
 local p=$1
 [[ $(readlink -f -- "$p") == "$p" ]] || die '检测到非标准链接路径，已停止安装。'
 while [[ $p != / ]]; do
  [[ $(stat -c %u -- "$p") == 0 ]] && (( (8#$(stat -c %a -- "$p") & 0022) == 0 )) || die "请核查目录所有者及权限 $p"
  p=$(dirname -- "$p")
 done
}
for dir in "$base" "$base/app" "$units" /var/lib /var/backups /etc/biin-net; do
 [[ -d $dir ]] || die '缺少标准部署路径，请先完成中台和管理域名部署。'
 secure "$dir"
done
node=$(readlink -f -- "$base/node")
[[ $node =~ ^/(usr|opt)/[a-zA-Z0-9./_+-]+$ && -x $node ]] || die 'Node.js 运行环境与标准安装不符。'
secure "$node"
"$node" -e 'const [a,b]=process.versions.node.split(".").map(Number); if(a!==24||b<20) process.exit(1)' ||
 die '需要 Node.js 24.20 或更高的 24.x。'
for user in biin-net biin-net-edge; do
 [[ $(id -u "$user") -gt 0 && $(id -g "$user") -gt 0 ]] || die '缺少中台专用低权限账户。'
done
[[ $(id -u biin-net) != "$(id -u biin-net-edge)" ]] || die '中台与边缘服务必须分开运行。'
for path in "$runner" "$vault" "$queue" "$backups" "$dropin" "$units/$name.service" "$units/$name.timer"; do
 [[ ! -e $path && ! -L $path ]] || die "已有配置或备份，请人工核查，未覆盖 $path 。"
done
for unit in "$name.service" "$name.timer"; do
 [[ $(systemctl show "$unit" -p LoadState --value) == not-found && ! -e $units/$unit.d && ! -L $units/$unit.d ]] ||
  die '已有更新器或自定义配置，未修改。'
done
for file in network/hub-update.mjs network/hub-upgrade-api.mjs; do
 secure "$base/app/$file"
 cmp -s -- "$source_root/$file" "$base/app/$file" || die '请先部署并运行本次可信发行版本的中台程序。'
done
for file in "$here/hub-updater.mjs" "$source_root/network/hub-update.mjs"; do
 [[ -s $file && -f $file && ! -L $file ]] || die '请使用完整的可信中台发行目录。'
 "$node" --check "$file"
done

# Read once, reject a private key or trailing material, and write only the
# canonical public key. Never copy a user-supplied file as an executable.
key=$("$node" --input-type=module - "$pub" <<'JS'
import fs from 'node:fs';
import { createPublicKey } from 'node:crypto';
try {
 const file = process.argv[2];
 if (fs.statSync(file).size > 1024) throw Error();
 const pem = fs.readFileSync(file, 'utf8').replaceAll('\r\n','\n').trim();
 if (!pem.startsWith('-----BEGIN PUBLIC KEY-----\n')) throw Error();
 const key = createPublicKey(pem);
 const text = key.export({type:'spki',format:'pem'}).trim();
 if (key.asymmetricKeyType !== 'ed25519' || pem !== text) throw Error();
 process.stdout.write(text);
} catch { process.exitCode = 1; }
JS
) || die "$usage"

install -d -m 0755 "$runner"
cleanup_preflight() {
 rm -f -- "$runner/hub-updater.mjs" "$runner/hub-update.mjs" "$runner/public.pem"
 rmdir -- "$runner"
}
trap cleanup_preflight EXIT
install -m 0600 "$here/hub-updater.mjs" "$runner/hub-updater.mjs"
install -m 0600 "$source_root/network/hub-update.mjs" "$runner/hub-update.mjs"
printf '%s\n' "$key" >"$runner/public.pem"
chmod 0644 "$runner/public.pem"
"$node" "$runner/hub-updater.mjs" --preflight ||
 die '请确认两个标准服务已在运行，中台版本正确，管理域名与协作域名分别通过 HTTPS 检查。'
trap - EXIT

install -d -o root -g biin-net -m 0750 "$queue"
install -d -o root -g biin-net -m 0770 "$queue/inbox"
install -d -m 0700 "$queue/private" "$vault" "$backups"
install -d -m 0755 "$dropin"
cat >"$dropin/biin-updates.conf" <<'UNIT'
[Unit]
ConditionPathExists=|!/var/lib/biin-net-updates/private/transaction.json
ConditionPathExists=|/run/biin-net-updater/testing

[Service]
ReadWritePaths=/var/lib/biin-net-updates/inbox
UNIT

cat >"$units/$name.service" <<'UNIT'
[Unit]
Description=BIIN hub signed application updater
After=network.target

[Service]
Type=oneshot
User=root
UMask=0077
RuntimeDirectory=biin-net-updater
RuntimeDirectoryMode=0700
WorkingDirectory=/opt/biin-net/updater
ExecStart=/usr/bin/flock -n -E 0 /run/biin-deploy.lock /opt/biin-net/node /opt/biin-net/updater/hub-updater.mjs
TimeoutStartSec=30min
NoNewPrivileges=true
PrivateTmp=true
PrivateDevices=true
ProtectHome=true
ProtectKernelTunables=true
ProtectControlGroups=true
ProtectSystem=strict
ReadWritePaths=/opt/biin-net /var/lib/biin-net-updates /var/backups/biin-net-updates /run
ReadOnlyPaths=/opt/biin-net/updater /var/lib/biin-net
CapabilityBoundingSet=CAP_DAC_READ_SEARCH CAP_DAC_OVERRIDE CAP_FOWNER
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK
UNIT

cat >"$units/$name.timer" <<'UNIT'
[Unit]
Description=Poll BIIN hub update inbox and recover interrupted updates

[Timer]
OnBootSec=10s
OnUnitInactiveSec=20s
AccuracySec=1s
Unit=biin-net-updater.service

[Install]
WantedBy=timers.target
UNIT
chmod 0644 "$dropin/biin-updates.conf" "$units/$name.service" "$units/$name.timer"
systemctl daemon-reload
systemctl enable --now "$name.timer"
systemctl is-active --quiet "$name.timer"
printf '%s\n' '已安装独立更新器。请在维护窗口重启 biin-net.service、biin-net-edge.service，确认双域正常，再在运营中台查看升级状态。'
