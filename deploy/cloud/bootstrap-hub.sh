#!/usr/bin/env bash
# First program upgrade only. The root-owned updater is installed separately, after acceptance.
set -Eeuo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
unset NODE_OPTIONS NODE_PATH NODE_EXTRA_CA_CERTS NODE_TLS_REJECT_UNAUTHORIZED SSL_CERT_FILE SSL_CERT_DIR TAR_OPTIONS PYTHONPATH PYTHONHOME
die(){ printf '%s\n' "$1" >&2; exit 1; }
[[ $# == 0 || ( $# == 1 && $1 == --bind-local ) ]] || die '仅支持无参数或 --bind-local。'
[[ $EUID == 0 && -d /run/systemd/system ]] || die '仅支持标准 Linux systemd 中台。'
base=/opt/biin-net
cfg=/etc/biin-net
data=/var/lib/biin-net
units=/etc/systemd/system
hub=biin-net.service
edge=biin-net-edge.service
once=/run/systemd/system/biin-net.service.d
here=$(cd -- "$(dirname -- "$0")" && pwd -P)
source_root=$(cd -- "$here/../.." && pwd -P)
node=$base/node
exec 9>/run/biin-deploy.lock
flock -n 9 || die '另一项部署尚未完成。'
[[ $(cat "$base/.biin-350") == biin-net && -x $node && -L $cfg/current &&
   -f $cfg/current/admin-origin && -s $data/data/baoying.sqlite3 &&
   -d $base/app && ! -L $base/app && ! -e $base/updater && ! -e $base/app/network/hub-update.mjs &&
   ! -e /var/lib/biin-net-updates && ! -e $once && ! -L $once ]] || die '仅支持已有双域名中台的首次升级，请核对部署方式与版本。'
for unit in "$hub" "$edge"; do
 [[ $(systemctl show "$unit" -p FragmentPath --value) == "$units/$unit" &&
    $(systemctl show "$unit" -p User --value) == "${unit%.service}" &&
    -z $(systemctl show "$unit" -p DropInPaths --value) ]] || die '中台单元不符合标准部署。'
 grep -Fxq "EnvironmentFile=$cfg/current/common" "$units/$unit" || die '配置目录不匹配。'
 systemctl is-active --quiet "$unit" || die '应先核对原中台服务状态。'
done
grep -Fxq "ExecStart=$base/start hub" "$units/$hub" || die '中台启动路径不匹配。'
grep -Fxq "ExecStart=$base/node $base/front.mjs" "$units/$edge" || die '中台网关路径不匹配。'
[[ $(realpath "$base") == "$base" && $(stat -c '%u' "$base") == 0 && $(realpath "$data") == "$data" ]] || die '部署路径不受信任。'
bad=$(find "$base/app" \( ! -user root -o -perm /0022 -o \( ! -type f ! -type d \) -o \( -type f -links +1 \) \) -print -quit)
[[ -z $bad ]] || die '请先排查应用目录中的非标准文件或权限。'
"$node" -e 'const [a,b]=process.versions.node.split(".").map(Number); if(a!==24||b<20)process.exit(1);require("node:sqlite")'
probe(){ "$node" "$here/check-hub-invites.mjs" "$@"; }
code=0
probe --config-only || code=$?
if [[ $code == 2 && ${1:-} == --bind-local ]]; then
 echo '将按已核实的公网配置增加一次绑定，保留本机历史身份。'
elif [[ $code != 0 || $# != 0 ]]; then
 die '预检未通过或绑定选项不适用，未切换。'
fi
work=$(mktemp -d "$base/.bootstrap.XXXXXXXX")
snapshot=$(mktemp -d /var/backups/biin-net-bootstrap.XXXXXXXX)
printf '程序留存目录 %s\n冷备目录 %s\n' "$work" "$snapshot"
cp -a -- "$base/app" "$work/app"
cd "$source_root"
"$node" --input-type=module - "$work/app" <<'NODE'
import fs from 'node:fs';
import path from 'node:path';
import {HUB_FILES} from './network/hub-update.mjs';
const dest=process.argv[2];
for(const filename of HUB_FILES){
 const source=path.resolve(filename),target=path.join(dest,filename);
 if(!fs.lstatSync(source).isFile()||fs.realpathSync(source)!==source)throw Error('中台发行目录不完整。');
 fs.mkdirSync(path.dirname(target),{recursive:true,mode:0o755});
 if(fs.realpathSync(path.dirname(target))!==path.dirname(target))throw Error('程序路径异常。');
 fs.copyFileSync(source,target);
 fs.chmodSync(target,0o644);
 fs.chmodSync(path.dirname(target),0o755);
}
NODE
(cd "$work/app"; "$node" --input-type=module -e 'await import("./network/hub.mjs"); await import("./network/releases.mjs")')
moved=0
override=0
clear_override(){
 if [[ $override == 1 ]]; then
  rm -f -- "$once/biin-bind.conf"
  rmdir -- "$once"
  systemctl daemon-reload
  override=0
 fi
}
start_pair(){
 systemctl start "$hub" && systemctl start "$edge"
}
recover(){
 local rc=$?
 trap - EXIT
 if [[ $rc != 0 ]]; then
  echo '首次升级未完成，正在恢复原程序。保留现场数据和冷备。' >&2
  clear_override
  if [[ $moved == 1 ]]; then
   systemctl stop "$edge" "$hub" || die '未能停服，请保留备份并人工核查。'
   if [[ -d $base/app ]]; then mv -T -- "$base/app" "$work/failed"; fi
   mv -T -- "$work/previous" "$base/app"
  fi
  start_pair || die '原服务启动失败，请核对中台配置和冷备。'
 fi
 exit "$rc"
}
trap recover EXIT
systemctl stop "$edge" "$hub"
for unit in "$hub" "$edge"; do
 [[ $(systemctl show "$unit" -p ActiveState --value) == inactive && $(systemctl show "$unit" -p MainPID --value) == 0 ]] ||
  die '未能确认中台停写。'
done
args=(--numeric-owner --acls --xattrs -f "$snapshot/hub.tar" -C / "${base#/}" "${cfg#/}" "${data#/}" "${units#/}/$hub" "${units#/}/$edge")
tar --create "${args[@]}"
tar --compare "${args[@]}"
sync -f "$snapshot/hub.tar"
now=0
probe --config-only || now=$?
[[ $now == "$code" ]] || die '停写后配置检查失败。'
mv -T -- "$base/app" "$work/previous"
moved=1
mv -T -- "$work/app" "$base/app"
if [[ $code == 2 ]]; then
 mkdir -m 0755 "$once"
 override=1
 printf '[Service]\nEnvironment=BAOYING_BIND_LOCAL=1\n' >"$once/biin-bind.conf"
 systemctl daemon-reload
fi
check_live(){
 local i
 for i in {1..25}; do
  if curl -q --noproxy '*' -fsS --max-time 3 http://127.0.0.1:8790/health 2>/dev/null | grep -Fq '"hubVersion":"3.6.1"'; then
   probe && return 0
  fi
  sleep 1
 done
 die '新版健康或公网核对失败。'
}
start_pair
check_live
if [[ $code == 2 ]]; then
 clear_override
 systemctl stop "$edge" "$hub"
 start_pair
 check_live
fi
trap - EXIT
echo '中台程序首次升级通过。请继续安装独立更新程序。'
