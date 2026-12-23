#!/bin/bash
# Run as a fixed bash -c command over one authenticated, pinned SSH channel.
# FD 4 is the wire. Never feed requests to package scripts or read shell code.
set +x
exec 3>&1 4<&0 </dev/null >/dev/null 2>&1
set -euo pipefail
umask 077
ulimit -c 0
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C HOME=/root
unset BASH_ENV NODE_OPTIONS NODE_PATH NODE_EXTRA_CA_CERTS NODE_TLS_REJECT_UNAUTHORIZED SSL_CERT_FILE SSL_CERT_DIR CURL_CA_BUNDLE TAR_OPTIONS GZIP
cd /
scratch=''
error=INPUT
finish(){
 local rc=$?
 trap - EXIT
 if [[ -n $scratch ]]; then rm -rf -- "$scratch" || true; fi
 if (( rc )); then printf 'ERROR %s\n' "$error" >&3; fi
 exit "$rc"
}
trap finish EXIT
[[ $# == 0 ]]
IFS= read -r -t 60 -u 4 -n 400 line
[[ $line =~ ^([a-z0-9.-]{3,253})\ (outside|mainland)\ (x64|arm64)\ ([1-9][0-9]{0,15})\ ([a-f0-9]{64})$ ]]
domain=${BASH_REMATCH[1]}
region=${BASH_REMATCH[2]}
arch=${BASH_REMATCH[3]}
required=${BASH_REMATCH[4]}
digest=${BASH_REMATCH[5]}
[[ $domain =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,63}|xn--[a-z0-9-]{1,58}[a-z0-9])$ ]]
[[ ! $domain =~ \.(internal|local|localdomain|localhost|home|lan|arpa|test|invalid|example|onion)$ ]]
legal=--outside-mainland
if [[ $region == mainland ]]; then legal=--icp-confirmed; fi
identity="$domain $region $arch $digest"
base=/opt/biin-opc
runtime=/opt/biin-move
state=$runtime/private
cfg=/etc/biin-opc
home=/var/lib/biin-opc
units=/etc/systemd/system
services=(biin-opc.service biin-opc-edge.service)
renew=biin-opc-renew
absent(){ [[ ! -e $1 && ! -L $1 ]]; }
trusted(){ [[ ! -L $1 && $(stat -c '%u %a' "$1") == "0 $2" ]]; }
space(){
 local available
 available=$(df -B1 --output=avail -- "$1" | awk 'NR==2{print $1}')
 [[ $available =~ ^[0-9]+$ ]] && (( available >= $2 ))
}
# The sole retry case is our own still-empty, stopped, held recipient, or
# an interrupted prerequisite installation before setup.sh created it.
check_target(){
 local file names name unit allowed='' ports=(/proc/net/tcp)
 error=TARGET
 held=0
 if ! absent "$runtime"; then
  trusted "$runtime" 711
  trusted "$state" 700
  trusted "$state/identity" 600
  [[ $(cat "$state/identity") == "$identity" ]]
  if ! absent "$base"; then
   held=1
   trusted "$base" 755
   trusted "$cfg" 711
   [[ $(cat "$base/.biin-350") == biin-opc && $(readlink "$base/node") == "$runtime/node" ]]
   [[ ! -L $cfg/transfer.hold && $(cat "$cfg/transfer.hold") == recipient ]]
   [[ $(cat "$cfg/current/origin") == "https://$domain" ]]
   grep -Fx "BAICE_PUBLIC_ORIGIN=https://$domain" "$cfg/current/common"
   grep -Fx "LEDGER_DATA_DIR=$home/data" "$cfg/current/common"
   [[ ! -L $home && $(stat -c '%U %G %a' "$home") == 'biin-opc biin-opc 700' ]]
   absent "$home/data"
   for file in "$home"/*; do
    [[ $file == "$home"/.incoming-?????? && -d $file && ! -L $file ]]
   done
   for unit in "${services[@]}"; do
    [[ $(systemctl show "$unit" -p ActiveState --value) == inactive ]]
    [[ $(systemctl show "$unit" -p UnitFileState --value) == disabled ]]
    [[ $(systemctl show "$unit" -p FragmentPath --value) == "$units/$unit" ]]
   done
   allowed='^(biin-opc|biin-opc-edge)$'
  fi
 fi
 for file in /opt/biin* /etc/biin* /var/{lib,log,backups}/biin* /usr/local/{bin,sbin}/biin* \
  /root/{BaiceData,BiinLocal} /home/*/{BaiceData,BiinLocal} "$units"/biin* "$units"/*.wants/biin*; do
  absent "$file" && continue
  if [[ $file == "$runtime" ]]; then continue; fi
  (( held ))
  case "$file" in
   "$base"|"$cfg"|"$home"|"$units"/biin-opc.service|"$units"/biin-opc-edge.service|"$units"/"$renew".service|"$units"/"$renew".timer) ;;
   *) exit 1 ;;
  esac
 done
 names=$(getent passwd && getent group)
 while IFS=: read -r name _; do
  if [[ $name == biin* ]]; then [[ -n $allowed && $name =~ $allowed ]]; fi
 done <<<"$names"
 names=$(systemctl list-unit-files --no-legend --no-pager 'biin*')
 while read -r name _; do
  if [[ -n $name ]]; then
   (( held ))
   [[ $name =~ ^biin-opc((-edge)?\.service|-renew\.(service|timer))$ ]]
  fi
 done <<<"$names"
 error=PORT
 if [[ -e /proc/net/tcp6 ]]; then ports+=(/proc/net/tcp6); fi
 # Check LISTEN sockets before installing iproute2 on minimal images.
 # 80, 443, 8443, 8787, 8790 and 9443.
 awk '$4=="0A" && $2 ~ /:(0050|01BB|20FB|2253|2256|24E3)$/ {exit 1}' "${ports[@]}"
 error=DISK
 space /var/lib "$((required+(held ? 67108864 : 2147483648)))"
 space /opt "$((held ? 536870912 : 2147483648))"
 space /usr 536870912
}
error=SYSTEM
[[ $EUID == 0 && $(uname -s) == Linux && -d /run/systemd/system ]]
grep -Eq '^ID="?(ubuntu|debian)"?$' /etc/os-release
for dir in /opt /etc /etc/systemd /etc/systemd/system /var /var/lib /run; do
 [[ -d $dir && ! -L $dir && $(stat -c %u "$dir") == 0 ]]
 (( (8#$(stat -c %a "$dir") & 0022) == 0 ))
done
for tool in apt-get getent systemctl flock sha256sum tar gzip dd df awk find stat install mktemp cmp; do
 command -v "$tool"
done
error=CPU
case "$arch:$(uname -m)" in x64:x86_64|arm64:aarch64) ;; *) exit 1 ;; esac
shopt -s nullglob dotglob
check_target
printf 'READY\n' >&3

# Only INSTALL, following explicit owner confirmation, permits any changes.
error=INPUT
IFS= read -r -t 1800 -u 4 -n 40 line
[[ $line =~ ^INSTALL\ ([1-9][0-9]{0,9})$ ]]
size=${BASH_REMATCH[1]}
(( size <= 1073741824 ))
error=TARGET
exec 9>>/run/biin-deploy.lock
flock -n 9
check_target
error=PROGRAM
scratch=$(mktemp -d /opt/.biin-release.XXXXXXXX)
tree=$scratch/release
mkdir "$tree"
dd iflag=fullblock,count_bytes bs=1M count="$size" of="$scratch/release.tar.gz" status=none <&4
[[ $(stat -c %s "$scratch/release.tar.gz") == "$size" ]]
printf '%s  %s\n' "$digest" "$scratch/release.tar.gz" | sha256sum -c -
tar --no-same-owner --no-same-permissions --keep-old-files -xzf "$scratch/release.tar.gz" -C "$tree"
bad=$(find "$tree" ! -type d \( ! -type f -o -links +1 \) -print -quit)
[[ -z $bad ]]
for file in runtime/node tools/move-receive.mjs tools/move-renew.sh deploy/cloud/{setup.sh,front.mjs,preflight.mjs}; do
 [[ -s $tree/$file ]]
done
if absent "$runtime"; then
 mkdir -m 0711 "$scratch/runtime"
 mkdir -m 0700 "$scratch/runtime/private"
 printf '%s\n' "$identity" >"$scratch/runtime/private/identity"
 mv -T "$scratch/runtime" "$runtime"
fi
if absent "$runtime/node"; then
 install -m 0755 "$tree/runtime/node" "$scratch/node"
 mv -T "$scratch/node" "$runtime/node"
fi
trusted "$runtime/node" 755
cmp "$tree/runtime/node" "$runtime/node"

if (( ! held )); then
 error=PACKAGES
 (
  umask 022
  export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l
  apt=(apt-get -o Acquire::AllowInsecureRepositories=false -o APT::Get::AllowUnauthenticated=false)
  "${apt[@]}" update
  "${apt[@]}" install -y --no-install-recommends --no-upgrade --no-remove \
   ca-certificates curl openssl iproute2 libstdc++6 python3-certbot diffutils openssh-client
  python3 -I -c 'from certbot.main import main'
 ) 3>&- 4<&- 9>&-
 error=PROGRAM
 bash "$tree/deploy/cloud/setup.sh" check --node "$runtime/node"
 error=TLS
 bash "$tree/tools/move-renew.sh" issue
 live=$state/acme/live/biin-opc
 error=INSTALL
 bash "$tree/deploy/cloud/setup.sh" prepare-target "https://$domain" --cert "$live/fullchain.pem" \
  --key "$live/privkey.pem" --node "$runtime/node" "$legal"
 check_target
 (( held ))
fi

# Retry only when the actual installed program still matches the authenticated
# release. Never execute a stale helper, replace data or patch a partial install.
error=PROGRAM
bad=$(find "$base/app" \( ! -uid 0 -o -perm /022 -o -type l \) -print -quit)
[[ -z $bad ]]
trusted "$base/move-setup.sh" 644
cmp "$tree/deploy/cloud/setup.sh" "$base/move-setup.sh"
for file in start.mjs tools cloud desktop network lib; do
 diff -qr --no-dereference "$tree/$file" "$base/app/$file"
done
for file in setup.sh preflight.mjs front.mjs; do
 cmp "$tree/deploy/cloud/$file" "$base/$file"
done
error=TLS
"$runtime/node" "$base/preflight.mjs" "https://$domain" "$cfg/current/tls.crt" "$cfg/current/tls.key"
openssl verify -purpose sslserver -verify_hostname "$domain" -untrusted "$cfg/current/tls.crt" "$cfg/current/tls.crt"
error=INSTALL
cat >"$scratch/$renew.service" <<'SERVICE'
[Unit]
Description=Renew the workspace HTTPS certificate
After=network-online.target
ConditionPathExists=!/etc/biin-opc/transfer.hold

[Service]
Type=oneshot
UMask=0077
ExecStart=/bin/bash /opt/biin-opc/app/tools/move-renew.sh renew
StandardOutput=null
StandardError=null
SERVICE
cat >"$scratch/$renew.timer" <<'TIMER'
[Unit]
Description=Check the workspace HTTPS certificate twice daily

[Timer]
OnCalendar=*-*-* 00,12:00:00
RandomizedDelaySec=3600
Persistent=true

[Install]
WantedBy=timers.target
TIMER
for file in "$renew.service" "$renew.timer"; do
 if absent "$units/$file"; then install -m 0644 "$scratch/$file" "$units/$file"; fi
 trusted "$units/$file" 644
 cmp "$scratch/$file" "$units/$file"
done
systemctl daemon-reload
rm -rf -- "$scratch"
scratch=''
printf 'INSTALLED\n' >&3

# The fixed worker owns the remainder of the input, including the password.
# It emits VERIFIED, waits for ACTIVATE and only then promotes its trial.
error=BACKUP
runuser -u biin-opc -- env -i HOME="$home" PATH=/usr/bin:/bin \
 "$base/node" --no-warnings "$base/app/tools/move-receive.mjs" <&4 >&3 3>&- 4<&- 9>&-
error=ACTIVATE
[[ $(cat "$cfg/transfer.hold") == recipient && -d $home/data && ! -L $home/data ]]
[[ -s $home/data/bridge.secret && -s $home/data/data/filmledger.sqlite3 ]]
rm "$cfg/transfer.hold"
sync -f "$cfg"
systemctl enable --now "${services[@]}" "$renew.timer"
systemctl is-active --quiet "$renew.timer"
for ((attempt=0;attempt<30;attempt++)); do
 if bash "$base/setup.sh" status; then
  printf 'ACTIVE\n' >&3
  exit 0
 fi
 sleep 1
done
exit 1
