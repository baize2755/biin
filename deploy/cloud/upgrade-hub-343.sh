#!/usr/bin/env bash
# Upgrade only the loopback hub installed by the original 3.4.3 dual-unit installer.
# No cloud workspace, reverse proxy, firewall or primary data path changes.
set -Eeuo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
unset NODE_OPTIONS NODE_PATH NODE_EXTRA_CA_CERTS NODE_TLS_REJECT_UNAUTHORIZED
die(){ printf '%s\n' "$*" >&2; exit 1; }
[[ $EUID == 0 ]] || die '请使用 sudo。'
action=${1:-check}
case "$action" in
 check) ;;
 apply|rollback) [[ ${2:-} == --maintenance-confirmed ]] || die '请审核来源、完成异地备份、停止发布及协作写入，并在维护窗口加 --maintenance-confirmed 。';;
 *) die '命令为 check、apply 或 rollback。';;
esac
src=$(cd -- "$(dirname "$0")/../.." && pwd -P)
svc=biin-hub.service
live=/var/lib/biin/hub
app=/opt/biin/hub-3.5.0
node=/opt/biin/node
dropdir=/etc/systemd/system/$svc.d
drop=$dropdir/95-biin-hub-350.conf
exec 9>/run/biin-deploy.lock
flock -n 9 || die '正在进行其他维护。'
for t in systemctl curl ss runuser cmp diff readlink; do
 command -v "$t" >/dev/null || die "缺少 $t"
done
[[ -x $node && -f $live/data/baoying.sqlite3 && -d /run/systemd/system ]] || die '未发现标准私有柏应实例。'
[[ $(systemctl show "$svc" -p User --value) == biin-hub && $(systemctl show "$svc" -p FragmentPath --value) == /etc/systemd/system/biin-hub.service ]] || die '自定义单元请人工评审。'
[[ ! -L $dropdir && ! -L $live && ! -L $app ]] || die '有不支持的路径链接。'
"$node" --no-warnings -e 'const [a,b]=process.versions.node.split(".").map(Number);if(a!==24||b<20)process.exit(1);require("node:sqlite")'
if [[ $action != rollback ]]; then
 [[ $(systemctl show "$svc" -p WorkingDirectory --value) == /opt/biin/app ]] || die '原程序目录不符合 3.4.3 双服务结构。'
 grep -Fq "export const VERSION = '3.4.3'" /opt/biin/app/lib/ledger.mjs || die '仅支持原始 3.4.3。'
 grep -Fq "export const VERSION = '3.5.0'" "$src/lib/ledger.mjs" || die '目标包必须为 3.5.0。'
 [[ ! -e $drop && ! -L $drop && ! -e $app ]] || die '发现预存版本或配置，请勿覆盖。'
 for f in network/operate.mjs network/hub.mjs network/releases.mjs network/control.mjs network/release-panel.mjs lib/update-format.mjs cloud/windows-private.mjs deploy/cloud/check-legacy-hub.mjs; do
  [[ -s "$src/$f" && ! -L "$src/$f" ]] || die "缺少部署文件 $f"
  "$node" --check "$src/$f"
 done
 [[ -z $(find "$src/network" "$src/lib" \( ! -type d ! -type f -o -name '.env*' -o -name '*.pem' -o -name '*.sqlite*' -o -name '*.key' -o -name '*.log' \) -print -quit) ]] || die '发布来源含异常文件。'
else
 [[ $(systemctl show "$svc" -p WorkingDirectory --value) == "$app" && -L $drop && $(readlink "$drop") == "$app/override.conf" ]] || die '此前未由本工具升级。'
fi
healthy(){
 systemctl is-active --quiet "$svc" &&
 ss -H -ltn | awk '$4 ~ /:8790$/ {n++;if($4!="127.0.0.1:8790")bad=1} END{exit n!=1||bad}' &&
 curl -q --noproxy '*' -fsS --max-time 3 http://127.0.0.1:8790/health 2>/dev/null | grep -q '"ok":true' &&
 curl -q --noproxy '*' -fsS --max-time 3 -o /dev/null http://127.0.0.1:8790/admin/ 2>/dev/null
}
healthy || die '请先确认现有服务健康且只监听本机。'
[[ $action != check ]] || { echo '旧版服务形态与目标程序预检通过。数据库、旧签名和发布文件将在维护停写后校验。'; exit 0; }
if [[ $action == apply ]]; then
 install -d -m 0755 "$app" "$app/cloud" "$app/deploy/cloud"
 [[ -d $dropdir ]] || install -d -m 0755 "$dropdir"
 chmod 0755 "$app/deploy"
 cp -R --no-preserve=ownership,mode -- "$src/network" "$src/lib" "$app/"
 install -m 0644 "$src/cloud/windows-private.mjs" "$app/cloud/"
 install -m 0644 "$src/deploy/cloud/check-legacy-hub.mjs" "$app/deploy/cloud/"
 cat >"$app/override.conf" <<'UNIT'
[Service]
WorkingDirectory=/opt/biin/hub-3.5.0
Environment=BAOYING_DATA_DIR=/var/lib/biin/hub/data
Environment=BAOYING_PORT=8790
Environment=BAOYING_PRIVATE_ADMIN=1
ExecStart=
ExecStart=/opt/biin/node network/operate.mjs serve
UNIT
 find "$app" -type d -exec chmod 0755 {} +
 find "$app" -type f -exec chmod 0644 {} +
fi
snap=$(mktemp -d /var/lib/biin/hub-maintenance.XXXXXXXX)
systemctl cat "$svc" >"$snap/previous-unit"
touched=0
on_error(){
 local rc=$?
 trap - EXIT
 if [[ $rc != 0 ]]; then
  set +e
  if [[ $touched == 1 ]]; then
   systemctl stop "$svc"
   if [[ $action == apply && -L $drop ]]; then mv -T "$drop" "$snap/failed-override"; fi
   if [[ $action == rollback && -L $snap/disabled-override ]]; then mv -T "$snap/disabled-override" "$drop"; fi
  fi
  systemctl daemon-reload
  systemctl start "$svc"
  echo "已尝试恢复原服务配置。请人工确认健康，原数据未被备份替换。维护目录 $snap" >&2
 fi
 exit "$rc"
}
trap on_error EXIT
systemctl stop "$svc"
[[ $(systemctl show "$svc" -p ActiveState --value) == inactive ]] || die '中台未完全停止。'
[[ -z $(find "$live" ! -type f ! -type d -print -quit) ]] || die '发现非普通文件，停止自动迁移。'
cp -a --reflink=auto -- "$live" "$snap/state"
diff -qr -- "$live" "$snap/state" >/dev/null
(cd "$app";runuser -u biin-hub -- env -i HOME="$live" PATH=/usr/bin:/bin "$node" --no-warnings deploy/cloud/check-legacy-hub.mjs "$live/data")
if [[ $action == apply ]]; then
 ln -s "$app/override.conf" "$drop"
 target=$app
else
 mv -T "$drop" "$snap/disabled-override"
 target=/opt/biin/app
fi
touched=1
systemctl daemon-reload
[[ $(systemctl show "$svc" -p WorkingDirectory --value) == "$target" ]] || die '新服务路径未生效。'
systemctl start "$svc"
for ((i=0;i<30;i++)); do
 if healthy; then
  trap - EXIT
  echo "私有中台健康检查通过。当前程序 $target 。请核验发布中心。维护备份 $snap/state"
  exit 0
 fi
 sleep 1
done
die '新版本健康检查失败。'
