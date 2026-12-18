#!/usr/bin/env bash
# Add the HTTPS administrator host to an existing setup.sh-managed 3.5.0 hub.
set -Eeuo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin:/usr/local/bin
unset NODE_OPTIONS NODE_PATH NODE_EXTRA_CA_CERTS NODE_TLS_REJECT_UNAUTHORIZED SSL_CERT_FILE SSL_CERT_DIR CURL_CA_BUNDLE

die() { printf '停止。%s\n' "$*" >&2; exit 1; }
usage() {
 cat <<'HELP'
check    --admin-origin https://admin.example.org:9443 --cert /path/fullchain.pem --key /path/privkey.pem --icp-confirmed
apply    --admin-origin https://admin.example.org:9443 --cert /path/fullchain.pem --key /path/privkey.pem --icp-confirmed --maintenance-confirmed
rollback --maintenance-confirmed
中国大陆以外的已核验部署可用 --outside-mainland 替代 --icp-confirmed。详见 HUB-ADMIN.md。
HELP
}

action=${1:-help}
case "$action" in
 help|--help|-h) usage; exit 0 ;;
 check|apply|rollback) shift ;;
 *) usage; die '请指定 check、apply 或 rollback。' ;;
esac
admin=''; cert=''; key=''; legal=''; maintenance=0
while [[ $# -gt 0 ]]; do
 case "$1" in
  --admin-origin|--cert|--key)
   [[ $action != rollback && $# -gt 1 && $2 != --* ]] || die '缺少参数值或参数不适用于当前命令。'
   case "$1" in --admin-origin) admin=$2;; --cert) cert=$2;; --key) key=$2;; esac
   shift 2 ;;
  --icp-confirmed|--outside-mainland)
   [[ $action != rollback && -z $legal ]] || die '只能为 check 或 apply 选择一种部署地区。'
   legal=$1
   shift ;;
  --maintenance-confirmed) maintenance=1; shift ;;
  *) die '不支持此参数。' ;;
 esac
done
[[ $action == check || $maintenance == 1 ]] || die '请先完成异地备份、安排协作和发布停写，再以 --maintenance-confirmed 确认。'
[[ $EUID == 0 ]] || die '请使用 sudo 执行。'
[[ -d /run/systemd/system ]] || die '仅用于由 systemd 管理的 Linux 主机。'

here=$(cd -- "$(dirname -- "$0")" && pwd -P)
src=$(cd -- "$here/../.." && pwd -P)
base=/opt/biin-net
data=/var/lib/biin-net
cfg=/etc/biin-net
units=/etc/systemd/system
backup_parent=/var/backups
marker=$base/.hub-admin-backup
hub=biin-net.service
edge=biin-net-edge.service
node=$base/node
parts=(start.mjs tools cloud desktop network lib)

exec 9>/run/biin-deploy.lock
flock -n 9 || die '另一个安装或切换操作正在运行。'

owned() {
 [[ -x $node && -f $base/.biin-350 && $(cat "$base/.biin-350") == biin-net &&
    -d $base/app && -s $data/data/baoying.sqlite3 && -L $cfg/current ]] || die '未检测到 setup.sh 安装的柏应 3.5.0。'
 local p unit account
 for p in "$base" "$base/app" "$cfg" "$data" "$data/data" "$backup_parent" "$data/data/baoying.sqlite3"; do
  [[ ! -L $p ]] || die '检测到自定义部署路径，请先人工评审。'
 done
 for p in "$base/front.mjs" "$base/preflight.mjs" "$base/setup.sh"; do
  [[ -s $p && ! -L $p ]] || die '检测到自定义或缺失的安装程序，请先人工评审。'
 done
 grep -Eq "export const VERSION *= *['\"]3\.5\.0['\"]" "$base/app/lib/ledger.mjs" || die '原程序版本必须是 3.5.0。'
 for unit in "$hub" "$edge"; do
  account=${unit%.service}
  [[ -f $units/$unit && ! -L $units/$unit &&
     $(systemctl show "$unit" -p FragmentPath --value) == "$units/$unit" &&
     $(systemctl show "$unit" -p User --value) == "$account" &&
     -z $(systemctl show "$unit" -p DropInPaths --value) ]] || die "请先人工评审自定义服务 $unit 。"
  grep -Fxq "EnvironmentFile=$cfg/current/common" "$units/$unit" || die "请先人工评审 $unit 的环境配置。"
 done
 grep -Fxq "ExecStart=$base/start hub" "$units/$hub" &&
 grep -Fxq "ExecStart=$base/node $base/front.mjs" "$units/$edge" || die '服务启动入口与标准部署不一致。'
 local revision
 revision=$(readlink -- "$cfg/current")
 [[ $revision == "$cfg"/revision.* && $(readlink -f -- "$revision") == "$revision" && -d $revision ]] || die '现有配置快照路径异常。'
}

endpoint() { "$node" "$here/preflight.mjs" "$1"; }
tls() {
 [[ $2 == /* && $3 == /* && -f $2 && -r $2 && -f $3 && -r $3 ]] || die '证书和私钥须为可读文件的绝对路径。'
 "$node" "$here/preflight.mjs" "$1" "$2" "$3" >/dev/null
 openssl verify -purpose sslserver -verify_hostname "$4" -untrusted "$2" "$2" >/dev/null || die '证书链或域名未通过系统信任校验。'
}

database_ok() {
 "$node" --no-warnings --input-type=module - "$1/data/baoying.sqlite3" "$signed" <<'JS'
import { DatabaseSync } from 'node:sqlite';
const [file, signed] = process.argv.slice(2);
try {
 const db = new DatabaseSync(file, { readOnly: true });
 try {
  if (db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok' ||
      db.prepare("SELECT value FROM config WHERE key = 'origin'").get()?.value !== signed) throw Error();
  db.prepare('SELECT username FROM by_admins LIMIT 1').get();
 } finally { db.close(); }
} catch {
 process.stderr.write('数据库一致性、签名根地址或管理员表校验失败。\n');
 process.exitCode = 1;
}
JS
}

healthy() {
 local code fields host port admin_addr
 local -a probe=(curl -q --noproxy '*' -s --max-time 4 -o /dev/null -w '%{http_code}')
 systemctl is-active --quiet "$hub" && systemctl is-active --quiet "$edge" || return 1
 ss -H -ltn | awk '$4 ~ /:8790$/ {n++;if($4!="127.0.0.1:8790")bad=1} END{exit n!=1||bad}' || return 1
 curl -q --noproxy '*' -fsS --max-time 3 http://127.0.0.1:8790/health | grep -q '"ok":true' || return 1
 code=$("${probe[@]}" --connect-to "$signed_host:$signed_port:127.0.0.1:$signed_port" "$signed/admin/") || return 1
 [[ $code == 404 ]] || return 1
 code=$("${probe[@]}" --connect-to "$signed_host:$signed_port:127.0.0.1:$signed_port" \
  -H 'Content-Type: application/json' --data '{}' "$signed/v1/releases/list") || return 1
 [[ $code =~ ^(400|401|403)$ ]] || return 1
 if [[ -f $cfg/current/admin-origin ]]; then
  admin_addr=$(cat "$cfg/current/admin-origin") || return 1
  fields=$(endpoint "$admin_addr") || return 1
  read -r _ _ host port <<<"$fields"
  code=$("${probe[@]}" --connect-to "$host:$port:127.0.0.1:$port" "$admin_addr/admin/") || return 1
  [[ $code == 200 ]] || return 1
  code=$("${probe[@]}" --connect-to "$host:$port:127.0.0.1:$port" "$admin_addr/admin/state") || return 1
  [[ $code == 401 ]] || return 1
 else
  curl -q --noproxy '*' -fsS --max-time 3 -o /dev/null http://127.0.0.1:8790/admin/ || return 1
 fi
}

ready() {
 local i
 for ((i=0;i<30;i++)); do
  if healthy; then return 0; fi
  sleep 1
 done
 return 1
}

verify_release() {
 local f bad
 for f in start.mjs network/operate.mjs network/control.mjs network/control.html lib/ledger.mjs cloud/windows-private.mjs; do
  [[ -s $src/$f && ! -L $src/$f ]] || die "发布包缺少 $f 。"
 done
 grep -Eq "export const VERSION *= *['\"]3\.5\.0['\"]" "$src/lib/ledger.mjs" || die '目标发布包的服务版本必须是 3.5.0。'
 grep -Fq -- '--admin-origin' "$here/setup.sh" || die '目标发布包缺少管理域名配置。'
 bad=$(cd "$src" && find "${parts[@]}" \( ! -type f ! -type d -o -name '.env*' -o -name '*.secret' -o -name '*.key' -o -name '*.sqlite*' -o -name '*.pem' -o -name '*.flbackup' -o -name '*.log' -o -name node_modules \) -print -quit)
 [[ -z $bad ]] || die '发布包程序目录含链接、私有配置或数据。'
 "$node" --check "$here/front.mjs"
 "$node" --check "$src/network/operate.mjs"
 bash -n "$here/setup.sh"
}

stage_release() {
 local target=$1
 install -d -m 0755 "$target/app"
 (cd "$src"; cp -R --no-preserve=ownership,mode -- "${parts[@]}" "$target/app/")
 find "$target/app" -type d -exec chmod 0755 {} +
 find "$target/app" -type f -exec chmod 0644 {} +
 install -m 0644 "$here/front.mjs" "$here/preflight.mjs" "$target/"
 install -m 0700 "$here/setup.sh" "$target/setup.sh"
}

take_snapshot() {
 local unit bad
 bad=$(find "$data" ! -type f ! -type d -print -quit)
 [[ -z $bad ]] || die '中台数据目录包含链接或特殊文件，请先人工备份。'
 cp -a --reflink=auto -- "$data" "$snapshot/state"
 diff -qr -- "$data" "$snapshot/state" >/dev/null
 database_ok "$snapshot/state"
 cp -a -- "$cfg" "$snapshot/config"
 cp -a -- "$base/app" "$base/front.mjs" "$base/preflight.mjs" "$base/setup.sh" "$snapshot/"
 install -d -m 0700 "$snapshot/units"
 for unit in "$hub" "$edge"; do cp -a -- "$units/$unit" "$snapshot/units/"; done
}

switch_program() {
 local revision=$1 staging
 staging=$(mktemp -d "$base/.hub-admin-swap.XXXXXXXX") || return 1
 cp -a -- "$revision/app" "$revision/front.mjs" "$revision/preflight.mjs" "$revision/setup.sh" "$staging/" || return 1
 if [[ -d $base/app ]]; then mv -T -- "$base/app" "$staging/displaced" || return 1; fi
 mv -T -- "$staging/app" "$base/app" &&
 mv -Tf -- "$staging/front.mjs" "$base/front.mjs" &&
 mv -Tf -- "$staging/preflight.mjs" "$base/preflight.mjs" &&
 mv -Tf -- "$staging/setup.sh" "$base/setup.sh" || return 1
 rm -rf -- "$staging"
}

switch_config() {
 local revision=$1 slot dest staging
 staging=$(mktemp -d "$cfg/.hub-admin-links.XXXXXXXX") || return 1
 for slot in current previous; do
  if [[ -L $revision/config/$slot ]]; then
   dest=$(readlink -- "$revision/config/$slot") || return 1
   [[ $dest == "$cfg"/revision.* && $(readlink -f -- "$dest") == "$dest" && -d $dest ]] || return 1
   ln -s -- "$dest" "$staging/$slot" && mv -Tf -- "$staging/$slot" "$cfg/$slot" || return 1
  else
   [[ $slot == previous && ! -e $revision/config/$slot ]] && rm -f -- "$cfg/$slot" || return 1
  fi
 done
 rmdir -- "$staging"
}

recover() {
 local result=$?
 trap - EXIT HUP INT TERM
 if [[ $result != 0 ]]; then
  set +e
  if [[ $program_changed == 1 ]]; then
   if ! systemctl stop "$edge" "$hub" || ! switch_program "$snapshot" || ! switch_config "$snapshot"; then
    printf '自动恢复未完成。请隔离公网入口，在服务器核对配置与备份 %s 。\n' "$snapshot" >&2
    exit "$result"
   fi
  fi
  if systemctl start "$hub" "$edge" && ready; then
   printf '已恢复执行前的服务。未使用备份覆盖业务数据。备份目录 %s 。\n' "$snapshot" >&2
  else
   printf '恢复后的健康检查未通过。请隔离公网入口并核对备份 %s 。\n' "$snapshot" >&2
  fi
 fi
 exit "$result"
}

owned
fields=$(endpoint "$(cat "$cfg/current/origin")") || die '现有签名根地址须为 HTTPS 域名。'
read -r signed signed_kind signed_host signed_port <<<"$fields"
[[ $signed_kind == domain ]] || die '仅支持已绑定 HTTPS 公信域名的中台。'
grep -Fxq "BAOYING_ORIGIN=$signed" "$cfg/current/common" &&
grep -Fxq "BAOYING_DATA_DIR=$data/data" "$cfg/current/common" &&
grep -Fxq 'BAOYING_PORT=8790' "$cfg/current/common" || die '运行配置与签名根地址或原数据路径不一致。'
database_ok "$data" || die '请先核对现有数据目录。'

if [[ $action == rollback ]]; then
 [[ -L $marker ]] || die '没有由本工具创建的回退记录。'
 old=$(readlink -- "$marker")
 [[ $old == "$backup_parent"/biin-net-admin.* && ! -L $old && -d $old && -L $old/config/current &&
    $(stat -c '%u %a' -- "$old") == '0 700' ]] || die '回退备份路径异常。'
 revision=$(readlink -- "$old/config/current")
 [[ $revision == "$cfg"/revision.* && $(readlink -f -- "$revision") == "$revision" &&
    -d $revision && $(cat "$revision/origin") == "$signed" && ! -e $revision/admin-origin ]] || die '旧配置无法安全回退。'
 tls "$signed" "$revision/tls.crt" "$revision/tls.key" "$signed_host"
else
 healthy || die '现有中台未通过健康检查。请先排查服务、监听范围和证书有效期。'
 [[ ! -e $marker && ! -L $marker && ! -e $cfg/current/admin-origin ]] || die '已有管理域名或升级记录；证书续签请使用 hub-renew。'
 [[ -n $admin && -n $legal ]] || die '请提供独立管理域名、证书以及备案或部署地区确认。'
 fields=$(endpoint "$admin") || die '请核对管理根地址。'
 read -r admin admin_kind admin_host admin_port <<<"$fields"
 [[ $admin_kind == domain && $admin_host != "$signed_host" && $admin_port == "$signed_port" ]] || die '管理入口需要不同 HTTPS 域名，并与签名 API 使用同一端口。'
 tls "$signed" "$cert" "$key" "$signed_host"
 tls "$admin" "$cert" "$key" "$admin_host"
 verify_release
 if [[ $action == check ]]; then
  printf '预检通过。签名 API %s，管理员入口 %s。请独立核验 DNS、HTTPS 访问范围、异地备份及停写窗口。\n' "$signed" "$admin"
  exit 0
 fi
fi

snapshot=$(mktemp -d "$backup_parent/biin-net-admin.XXXXXXXX")
printf '本次维护的本机备份目录 %s 。\n' "$snapshot"
if [[ $action == apply ]]; then stage_release "$snapshot/target"; fi
program_changed=0
trap recover EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
systemctl stop "$edge" "$hub"
[[ $(systemctl show "$hub" -p ActiveState --value) == inactive && $(systemctl show "$edge" -p ActiveState --value) == inactive ]] || die '中台服务未完全停止。'
take_snapshot
program_changed=1
if [[ $action == apply ]]; then
 switch_program "$snapshot/target"
 # hub-renew reuses the locked descriptor held through the program switch.
 bash "$base/setup.sh" hub-renew "$signed" --admin-origin "$admin" --cert "$cert" --key "$key" "$legal"
 [[ $(cat "$cfg/current/admin-origin") == "$admin" ]] || die '管理域名配置未生效。'
 ready || die 'HTTPS 管理入口未通过复查。'
 ln -s -- "$snapshot" "$marker"
 trap - EXIT HUP INT TERM
 printf '已启用 %s/admin/ 。请由现有管理员从授权终端完成验收。\n' "$admin"
else
 switch_program "$old"
 switch_config "$old"
 systemctl start "$hub" "$edge"
 ready || die '原服务未通过回退检查。'
 rm -- "$marker"
 trap - EXIT HUP INT TERM
 printf '已恢复私有隧道管理。签名根地址 %s。\n' "$signed"
fi
