#!/usr/bin/env bash
# 3.6.4 • One independent studio OR a separately provisioned operations hub.
set -Eeuo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin:/usr/local/bin
unset NODE_OPTIONS NODE_PATH NODE_EXTRA_CA_CERTS NODE_TLS_REJECT_UNAUTHORIZED SSL_CERT_FILE SSL_CERT_DIR CURL_CA_BUNDLE
die(){ printf '停止。%s\n' "$*" >&2; exit 1; }
usage(){
 cat <<'HELP'
工作台
  check
  install https://IPv4:8443
  install https://studio.example.org --cert /path/fullchain.pem --key /path/privkey.pem --icp-confirmed
  prepare-target https://原工作台域名 --cert /path/fullchain.pem --key /path/privkey.pem --icp-confirmed
  status | entry | rollback
  switch https://studio.example.org --cert /path/fullchain.pem --key /path/privkey.pem --icp-confirmed
柏应运营方
  hub-install
  hub-install https://network.example.org:9443 --cert /path/fullchain.pem --key /path/privkey.pem --icp-confirmed
  hub-status | hub-entry | hub-renew https://network.example.org:9443 --cert ... --key ... --icp-confirmed
  域名安装或续期可加 --admin-origin https://admin.example.org:9443，需同一证书匹配两个域名。
  协作域换过端口时，可加 --public-origin-aliases https://network.example.org 保留受控代理上的旧端口。
  续期省略 --admin-origin 或 --public-origin-aliases 时保留已配置的管理地址和旧入口。
域名服务器位于中国大陆以外并已核对适用要求时使用 --outside-mainland 替代 --icp-confirmed。
可在命令后附加 --node /opt/node/bin/node。绝不将密码、激活凭证、私钥正文作为参数。
HELP
}
cmd=${1:-help}
case "$cmd" in
 help|--help|-h) usage; exit 0 ;;
 check|install|prepare-target|switch|status|entry|rollback|hub-install|hub-status|hub-entry|hub-renew) shift ;;
 *) usage; die '命令不正确。' ;;
esac
[[ $EUID == 0 ]] || die '请用 sudo bash deploy/cloud/setup.sh 执行。'
here=$(cd -- "$(dirname -- "$0")" && pwd -P)
source_root=$(cd -- "$here/../.." && pwd -P)
role=workspace; name=biin-opc; port=8787; legacy=biin-baice
if [[ $cmd == hub-* ]]; then role=hub; name=biin-net; port=8790; legacy=biin-hub; fi
edge=$name-edge
base=/opt/$name
data=/var/lib/$name
cfg=/etc/$name
units=/etc/systemd/system
raw=''; cert=''; key=''; legal=''; nodebin=''; public=0
admin_input=''; admin_origin=''; admin_hostname=''; alias_input=''; aliases=''
if [[ $# -gt 0 && $1 != --* ]]; then raw=$1; shift; fi
while [[ $# -gt 0 ]]; do
 case "$1" in
  --node|--cert|--key)
   [[ $# -gt 1 && $2 == /* ]] || die '需要绝对文件路径。'
   case "$1" in --node) nodebin=$2;; --cert) cert=$2;; --key) key=$2;; esac; shift 2;;
  --public-origin-aliases)
   [[ ($cmd == hub-install || $cmd == hub-renew) && -z $alias_input && $# -gt 1 && -n $2 && $2 != --* ]] ||
    die '仅中台域名安装或续期支持 --public-origin-aliases。'
   alias_input=$2; shift 2;;
  --admin-origin)
   [[ ($cmd == hub-install || $cmd == hub-renew) && -z $admin_input && $# -gt 1 && -n $2 && $2 != --* ]] ||
    die '仅柏应域名安装或续期支持一项 --admin-origin。'
   admin_input=$2; shift 2;;
  --icp-confirmed|--outside-mainland)
   [[ -z $legal ]] || die '只能选一种部署环境。'
   legal=$1; shift;;
  *) die '不支持此参数。' ;;
 esac
done
for tool in getent useradd runuser systemctl ss install curl grep find awk stat readlink flock openssl cmp nologin mktemp tar; do
 command -v "$tool" >/dev/null || die "缺少 $tool"
done
[[ -d /run/systemd/system ]] || die '仅适用于由 systemd 管理的 Linux 主机。'
inherited_deploy_lock=0
# The staged upgrade helper may pass the same already-open lock descriptor.
if [[ /proc/$$/fd/9 -ef /run/biin-deploy.lock ]]; then inherited_deploy_lock=1; else exec 9>/run/biin-deploy.lock; fi
flock -n 9 || die '另一个安装或切换操作正在运行。'
if [[ -x $base/node ]]; then nodebin=$base/node; fi
[[ $nodebin ]] || nodebin=$(command -v node || true)
[[ $nodebin == /* && -x $nodebin ]] || die '请安装 Node.js 24.20 或更高的 24.x。'
nodebin=$(readlink -f -- "$nodebin")
[[ $nodebin =~ ^/(usr|opt)/[a-zA-Z0-9./_+-]+$ && $(stat -c %u "$nodebin") == 0 ]] || die 'Node.js 应由 root 管理并位于 /usr 或 /opt。'
p=$nodebin
while [[ $p != / ]]; do
 [[ $(stat -c %u "$p") == 0 ]] && (( (8#$(stat -c %a "$p") & 0022) == 0 )) || die "Node.js 路径不受信任 $p"
 p=$(dirname "$p")
done
"$nodebin" --no-warnings -e 'const [a,b]=process.versions.node.split(".").map(Number);if(a!==24||b<20)process.exit(1);require("node:sqlite")' || die '需要带内置 SQLite 的 Node.js 24.20 或更高的 24.x。'
parts=(start.mjs tools cloud desktop network lib)
verify_source(){
 local bad f
 [[ ! -e "$source_root/.env" ]] || die '请使用独立的干净发布目录。'
 for f in start.mjs tools/workspace-worker.mjs tools/safecopy.mjs lib/safecopy.mjs lib/online-backup.mjs cloud/maintenance.mjs cloud/backup-job.mjs cloud/workspace-change.mjs cloud/workspace-change-job.mjs cloud/server-move.mjs cloud/move-bundle.mjs tools/move-ssh.mjs tools/move-askpass.mjs tools/move-target.sh tools/move-receive.mjs tools/move-renew.sh lib/workspace-replacement.mjs lib/workspace-swap.mjs cloud/public/move-paused.html cloud/public/move-paused.js cloud/filmledger-import.mjs cloud/filmledger-job.mjs desktop/filmledger-import.mjs lib/filmledger-portable.mjs cloud/tax-advice.mjs cloud/tax-reminders.mjs lib/tax-reminders.mjs lib/tax-profile.mjs lib/tax-evidence.mjs cloud/guide.mjs cloud/public/guide/index.html cloud/public/guide/reader.js cloud/public/guide/reader.css cloud/public/guide/core.json cloud/public/guide/details.json cloud/public/guide/manual.pdf desktop/ledger-exports.mjs desktop/ledger-export-worker.mjs tools/workspace-manager.mjs tools/setup-entry.mjs cloud/public/index.html cloud/public/app.js cloud/public/style.css cloud/public/bridge.js cloud/public/access.html cloud/server.mjs lib/ledger.mjs network/operate.mjs network/control.html network/partnerships.mjs network/finance.mjs cloud/finance-postings.mjs cloud/finance-service.mjs network/providers.mjs lib/qcc.mjs lib/partnership-money.mjs lib/partnership-reconcile.mjs lib/company-queries.mjs cloud/workspace-services.mjs cloud/company-reports.mjs cloud/project-budget.mjs cloud/project-assessment.mjs cloud/assessment-queue.mjs desktop/schema.sql desktop/vendor/openai-sdk.mjs deploy/cloud/preflight.mjs deploy/cloud/front.mjs; do
  [[ -s "$source_root/$f" && ! -L "$source_root/$f" ]] || die "缺少预构建文件 $f"
 done
 grep -Eq "export const VERSION *= *['\"]3\.6\.4['\"]" "$source_root/lib/ledger.mjs" || die '本工具仅适用于完整 3.6.4 构建。'
 bad=$(cd -- "$source_root" && find "${parts[@]}" \( ! -type f ! -type d -o -name '.env*' -o -name '*.secret' -o -name '*.key' -o -name '*.sqlite*' -o -name '*.pem' -o -name '*.flbackup' -o -name '*.log' -o -name node_modules -o -name workspace-plan.json -o -name 'workspace-providers.bin*' -o -name opc-connection.bin \) -print -quit)
 [[ -z $bad ]] || die '程序目录带有私有配置、链接或数据文件。'
}
fresh(){
 local n f
 for f in "$base" "$data" "$cfg" "/var/lib/biin/${legacy#biin-}"; do
  [[ ! -e $f && ! -L $f ]] || die "检测到 $f，请保留现有服务，按升级指南操作。"
 done
 for n in "$name" "$edge" "$legacy"; do
  if getent passwd "$n" >/dev/null || getent group "$n" >/dev/null; then die "已有账户或组 $n"; fi
  [[ $(systemctl show "$n.service" -p LoadState --value) == not-found ]] || die "$n 已有服务或无法验证。"
  f=$units/$n.service
  [[ ! -e $f && ! -L $f && ! -e $f.d ]] || die "$n 已有配置。"
 done
}
free(){
 local table
 table=$(ss -H -ltn)
 if awk -v p="$1" '$4 ~ (":"p"$") {found=1} END{exit !found}' <<<"$table"; then die "端口 $1 已占用，未停止任何已有服务。"; fi
}
owned(){
 [[ -f $base/.biin-350 && $(cat "$base/.biin-350") == "$name" && -d $data/data && -L $cfg/current && -f $units/$name.service ]] || die "未检测到本工具创建的 $name，请不要覆盖其他版本。"
}
parse(){
 local fields
 fields=$("$nodebin" "$here/preflight.mjs" "$1") || die '请检查 HTTPS 地址。'
 read -r origin kind hostname tlsport <<<"$fields"
 public=1
}
parse_admin(){
 local fields
 fields=$("$nodebin" "$here/preflight.mjs" admin "$origin" "$1") || die '请检查运营管理 HTTPS 地址。'
 read -r admin_origin _ admin_hostname _ <<<"$fields"
}
# Only allow canonical same-domain HTTPS roots. Never source a revision as shell input.
check_aliases(){
 local value parsed kind_alias name_alias port_alias fields seen=','
 local -a values
 [[ $aliases =~ ^https://[a-z0-9.:-]+(,https://[a-z0-9.:-]+){0,7}$ ]] || die '请核对旧协作入口格式。'
 IFS=, read -r -a values <<<"$aliases"
 for value in "${values[@]}"; do
  fields=$("$nodebin" "$here/preflight.mjs" "$value") || die '请核对旧协作入口地址。'
  read -r parsed kind_alias name_alias port_alias <<<"$fields"
  [[ $parsed == "$value" && $kind_alias == domain && $name_alias == "$hostname" &&
     $value != "$origin" && $seen != *",$value,"* ]] || die '旧协作入口须为同域的其他端口，且不可重复。'
  seen+="$value,"
 done
}
validate_input(){
 parse "$raw"
 if [[ -n $alias_input ]]; then aliases=$alias_input; fi
 if [[ -n $aliases ]]; then check_aliases; fi
 if [[ -n $admin_input ]]; then parse_admin "$admin_input"; fi
 if [[ $kind == ip ]]; then
  [[ $role == workspace ]] || die '跨工作室协作需要稳定的公信域名。'
  [[ -z $cert && -z $key && -z $legal ]] || die 'IP 模式仅生成独立内测证书，域名参数不可混用。'
  echo 'IP 模式只供授权内测。请在安全组限制来源，核对指纹。IP 地址不能替代备案。'
 else
  [[ $legal ]] || die '请先核对域名备案与部署地区。'
  [[ -r $cert && -f $cert && -r $key && -f $key ]] || die '域名必须提供可读的完整公信证书链和配套私钥。'
  "$nodebin" "$here/preflight.mjs" "$origin" "$cert" "$key" >/dev/null
  openssl verify -purpose sslserver -verify_hostname "$hostname" -untrusted "$cert" "$cert" >/dev/null || die '证书链未通过系统信任检查。'
  if [[ -n $admin_origin ]]; then
   "$nodebin" "$here/preflight.mjs" admin "$origin" "$admin_origin" "$cert" "$key" >/dev/null
   openssl verify -purpose sslserver -verify_hostname "$admin_hostname" -untrusted "$cert" "$cert" >/dev/null ||
    die '运营管理地址的证书链未通过系统信任检查。'
  fi
 fi
}
# Configs are immutable snapshots. Only a root-owned symlink moves on a cutover.
new_config(){
 next=$(mktemp -d "$cfg/revision.XXXXXXXX")
 if [[ $role == workspace ]]; then
  printf 'BAICE_PUBLIC_ORIGIN=%s\nLEDGER_PORT=%s\nLEDGER_DATA_DIR=%s/data\n' "$origin" "$port" "$data" >"$next/common"
 else
  printf 'BAOYING_ORIGIN=%s\nBAOYING_PORT=%s\nBAOYING_DATA_DIR=%s/data\nBAOYING_PRIVATE_ADMIN=1\n' "$origin" "$port" "$data" >"$next/common"
  if [[ -n $aliases ]]; then
   printf 'BIIN_PUBLIC_ORIGIN_ALIASES=%s\n' "$aliases" >>"$next/common"
  fi
  if [[ -n $admin_origin ]]; then
   printf '%s\n' "$admin_origin" >"$next/admin-origin"
   printf 'BAOYING_ADMIN_ORIGIN=%s\n' "$admin_origin" >>"$next/common"
  fi
 fi
 printf '%s\n' "$origin" >"$next/origin"
 if [[ $public == 1 ]]; then
  printf 'BIIN_TLS_ROLE=%s\nBIIN_UPSTREAM_PORT=%s\nBIIN_TLS_LISTEN=0.0.0.0\n' "$role" "$port" >>"$next/common"
  if [[ $kind == ip ]]; then
   openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -sha256 -days 365 \
    -subj "/CN=$hostname" -addext "subjectAltName=IP:$hostname" -addext 'basicConstraints=critical,CA:FALSE' \
    -addext 'keyUsage=critical,digitalSignature' -addext 'extendedKeyUsage=serverAuth' \
    -keyout "$next/tls.key" -out "$next/tls.crt"
  else
   install -m 0600 "$cert" "$next/tls.crt"
   install -m 0600 "$key" "$next/tls.key"
  fi
  "$nodebin" "$here/preflight.mjs" "$origin" "$next/tls.crt" "$next/tls.key" >"$next/fingerprint"
  if [[ -n $admin_origin ]]; then
   "$nodebin" "$here/preflight.mjs" admin "$origin" "$admin_origin" "$next/tls.crt" "$next/tls.key" >/dev/null
  fi
  chgrp "$edge" "$next" "$next/tls.crt" "$next/tls.key"
  chmod 0640 "$next/tls.crt" "$next/tls.key"
  chmod 0750 "$next"
 fi
}
point(){
 [[ $1 == "$cfg"/revision.* && -d $1 && -f $1/common && ! -L $1 ]] || die '配置目录异常。'
 ln -s "$1" "$cfg/.link.$$"
 mv -Tf "$cfg/.link.$$" "$cfg/$2"
}
new_user(){
 useradd --system --user-group --no-create-home --home-dir "$2" --shell "$(command -v nologin)" "$1"
 runuser -u "$1" -- "$base/node" --version >/dev/null
}
unit(){
 local account=$1 more work exec_start cap=''
 if [[ $account == "$name" ]]; then
  work=$base/app
  more="Environment=HOME=$data
ReadWritePaths=$data"
  exec_start="$base/start $role"
 else
  work=$cfg/current
  more="Requires=$name.service
After=$name.service"
  cap=$'AmbientCapabilities=CAP_NET_BIND_SERVICE\nCapabilityBoundingSet=CAP_NET_BIND_SERVICE'
  exec_start="$base/node $base/front.mjs"
 fi
 {
  printf '[Unit]\nDescription=Biin %s\nAfter=network.target\n' "$account"
  if [[ $role == workspace ]]; then printf 'ConditionPathExists=!/etc/biin-opc/transfer.hold\n'; fi
  if [[ $account == "$edge" ]]; then printf '%s\n' "$more"; fi
  printf '\n[Service]\n'
  if [[ $account == "$name" ]]; then printf '%s\n' "$more"; fi
  cat <<UNIT
Type=simple
User=$account
Group=$account
Environment=TZ=Asia/Shanghai
EnvironmentFile=$cfg/current/common
WorkingDirectory=$work
UMask=0077
ExecStart=$exec_start
Restart=on-failure
RestartSec=5
TimeoutStopSec=90
KillMode=mixed
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
NoNewPrivileges=true
ProtectKernelTunables=true
ProtectControlGroups=true
PrivateDevices=true
StandardOutput=null
StandardError=null
$cap

[Install]
WantedBy=multi-user.target
UNIT
 } >"$units/$account.service"
 chmod 0644 "$units/$account.service"
}
hub_operator(){
 (cd "$base/app"; runuser -u "$name" -- env -i HOME="$data" PATH=/usr/bin:/bin BAOYING_DATA_DIR="$data/data" \
  BAOYING_PORT="$port" BAOYING_ORIGIN="$origin" BAOYING_PRIVATE_ADMIN=1 BAOYING_ADMIN_ORIGIN="$admin_origin" \
  "$base/node" network/operate.mjs "$@")
}
stage(){
 local out
 install -d -m 0755 "$base" "$base/app"
 install -d -m 0711 "$cfg"
 ln -s "$nodebin" "$base/node"
 (cd -- "$source_root"; cp -R --no-preserve=ownership,mode -- "${parts[@]}" "$base/app/")
 find "$base/app" -type d -exec chmod 0755 {} +
 find "$base/app" -type f -exec chmod 0644 {} +
 install -m 0644 "$here/front.mjs" "$here/preflight.mjs" "$base/"
 install -m 0700 "$here/setup.sh" "$base/setup.sh"
 # Read-only installer source. The workspace never needs local root privileges.
 if [[ $role == workspace ]]; then install -m 0644 "$here/setup.sh" "$base/move-setup.sh"; fi
 cat >"$base/start" <<'WRAP'
#!/bin/bash
set -eu
umask 077
exec >"$HOME/startup.log" 2>&1
case "$1" in
 workspace) exec /opt/biin-opc/node start.mjs --no-open ;;
 hub)
  test -s "$BAOYING_DATA_DIR/baoying.sqlite3" || exit 1
  exec /opt/biin-net/node network/operate.mjs serve ;;
 *) exit 1 ;;
esac
WRAP
 chmod 0755 "$base/start"
 new_user "$name" "$data"
 install -d -o "$name" -g "$name" -m 0700 "$data" "$data/data"
 if [[ $public == 1 ]]; then new_user "$edge" /nonexistent; fi
 new_config
 point "$next" current
 unit "$name"
 if [[ $public == 1 ]]; then unit "$edge"; fi
 if [[ $role == hub ]]; then
  hub_operator init-db "$origin" >/dev/null
 fi
 printf '%s\n' "$name" >"$base/.biin-350"
 if [[ $cmd == prepare-target ]]; then
  # fresh() proved absence; never remove a populated directory.
  rmdir "$data/data"
  printf 'recipient\n' > "$cfg/transfer.hold"
  systemctl daemon-reload
  return
 fi
 systemctl daemon-reload
 systemctl enable --now "$name.service"
 if [[ $public == 1 ]]; then systemctl enable --now "$edge.service"; fi
}
load(){
 local url stored_admin stored_aliases
 admin_origin=''; admin_hostname=''
 url=$(cat "$1/origin")
 if [[ $url == 'http://127.0.0.1:8790' && $role == hub ]]; then public=0; origin=$url; tlsport=0; else parse "$url"; fi
 aliases=''
 if [[ $role == hub ]]; then
  stored_aliases=$(awk '/^[[:space:]]*BIIN_PUBLIC_ORIGIN_ALIASES[[:space:]]*=/ {print}' "$1/common") || die '无法读取协作入口配置。'
  if [[ -n $stored_aliases ]]; then
   [[ $public == 1 && $stored_aliases == BIIN_PUBLIC_ORIGIN_ALIASES=* ]] || die '旧协作入口配置无效。'
   aliases=${stored_aliases#*=}
   check_aliases
  fi
 fi
 stored_admin=$(grep '^BAOYING_ADMIN_ORIGIN=' "$1/common" || true)
 if [[ -e $1/admin-origin || -L $1/admin-origin ]]; then
  [[ $role == hub && $public == 1 && -f $1/admin-origin && ! -L $1/admin-origin ]] || die '运营管理地址配置无效。'
  parse_admin "$(cat "$1/admin-origin")"
 fi
 if [[ -n $admin_origin ]]; then
  [[ $stored_admin == "BAOYING_ADMIN_ORIGIN=$admin_origin" ]] || die '运营管理地址与运行配置不一致。'
 else
  [[ -z $stored_admin ]] || die '缺少运营管理地址配置记录。'
 fi
}
check_http(){
 local out code
 systemctl is-active --quiet "$name.service" || return 1
 out=$(curl -q --noproxy '*' -fsS --max-time 3 "http://127.0.0.1:$port/health" 2>/dev/null) || return 1
 [[ $out == *'"ok":true'* ]] || return 1
 ss -H -ltn | awk -v p="$port" '$4 ~ (":"p"$") {seen++;if($4!="127.0.0.1:"p)bad=1} END{exit seen!=1||bad}' || return 1
 if [[ $role == hub && -z $admin_origin ]]; then
  curl -q --noproxy '*' -fsS --max-time 3 "http://127.0.0.1:$port/admin/" -o /dev/null 2>/dev/null || return 1
 fi
 if [[ $public == 1 ]]; then
  systemctl is-active --quiet "$edge.service" || return 1
  local -a probe=(curl -q --noproxy '*' -s --max-time 4 --connect-to "$hostname:$tlsport:127.0.0.1:$tlsport" -o /dev/null -w '%{http_code}')
  if [[ $kind == ip ]]; then probe+=(--cacert "$cfg/current/tls.crt"); fi
  code=$("${probe[@]}" "$origin/admin/") || return 1
  [[ $code == 404 ]] || return 1
  if [[ $role == workspace ]]; then
   code=$("${probe[@]}" "$origin/ledger/access/") || return 1
   [[ $code == 200 ]] || return 1
   code=$("${probe[@]}" "$origin/ledger/api/data") || return 1
   [[ $code == 401 ]] || return 1
   code=$("${probe[@]}" "$origin/ledger/internal/summary") || return 1
   [[ $code == 404 ]] || return 1
  else
   code=$("${probe[@]}" -H 'Content-Type: application/json' --data '{}' "$origin/v1/releases/list") || return 1
   [[ $code =~ ^(400|401|403)$ ]] || return 1
   if [[ -n $admin_origin ]]; then
    local -a admin_probe=(curl -q --noproxy '*' -s --max-time 4 --connect-to "$admin_hostname:$tlsport:127.0.0.1:$tlsport" -o /dev/null -w '%{http_code}')
    code=$("${admin_probe[@]}" "$admin_origin/") || return 1
    [[ $code == 302 ]] || return 1
    code=$("${admin_probe[@]}" "$admin_origin/admin/") || return 1
    [[ $code == 200 ]] || return 1
    code=$("${admin_probe[@]}" "$admin_origin/admin/releases/list") || return 1
    [[ $code == 401 ]] || return 1
    code=$("${admin_probe[@]}" -H 'Content-Type: application/json' --data '{}' "$admin_origin/v1/releases/list") || return 1
    [[ $code == 404 ]] || return 1
   fi
  fi
 fi
}
ready(){
 local i
 for ((i=0;i<35;i++)); do
  if check_http; then return 0; fi
  sleep 1
 done
 return 1
}
report(){
 echo "$name 回环服务已检查。当前地址 $origin"
 if [[ $public == 1 ]]; then
  echo "HTTPS 仅完成本机回连，须由另一台设备验证访问范围。"
  printf '叶证书 SHA-256  '; cat "$cfg/current/fingerprint"
  openssl x509 -in "$cfg/current/tls.crt" -noout -enddate
 fi
 if [[ $role == hub ]]; then
  if [[ -n $admin_origin ]]; then
   echo "运营管理 HTTPS 地址 $admin_origin/admin/ 。请在私密终端自行执行 hub-entry。"
  else
   echo '管理员仅走 SSH 转发到 http://127.0.0.1:8790/admin/ 。请在私密终端自行执行 hub-entry。'
  fi
 else
  echo '私密终端执行 entry 获取一次性开通入口。由本人在工作台填写工作室名、启用月份、管理员账号与密码。'
 fi
}
private_entry(){
 [[ -t 0 && -t 1 ]] || die '请由本人在 SSH 私有交互终端执行。'
 echo '一次性激活仅供本人使用。不要保存在聊天、脚本、截图或仓库中。激活后请正常登录。'
 if [[ $role == hub ]]; then
  hub_operator admin
 else
  runuser -u "$name" -- env -i HOME="$data" PATH=/usr/bin:/bin "$base/node" "$base/app/tools/setup-entry.mjs" \
    --origin "$origin" --port "$port" --data-dir "$data/data"
 fi
}
restart_config(){
 systemctl restart "$name.service" && systemctl restart "$edge.service" && ready
}
recover(){
 local rc=$?
 trap - EXIT
 if [[ $rc -ne 0 ]]; then
  echo '切换未完成，恢复原地址与证书。' >&2
  set +e
  systemctl stop "$edge.service"
  point "$old" current
  load "$old"
  restart_config || echo '旧配置已指向原目录，请在服务器核对单元状态与证书有效期。' >&2
 fi
 exit "$rc"
}
change(){
 old=$(readlink -f "$cfg/current")
 load "$old"
 [[ $public == 1 ]] || die '离线柏应不可更改网络根地址。'
 oldport=$tlsport; oldorigin=$origin
 check_http || {
  # An expired edge certificate must not prevent a renewal.
  if [[ $cmd != hub-renew || $inherited_deploy_lock != 1 ]]; then
   systemctl is-active --quiet "$name.service" || die '请先排查应用进程。'
  fi
  echo '现有 HTTPS 未通过完整检查，将在切换后重新验证。'
 }
 if [[ $cmd == rollback ]]; then
  [[ -L $cfg/previous ]] || die '没有可用的上一份配置。'
  next=$(readlink -f "$cfg/previous")
  load "$next"
  "$nodebin" "$here/preflight.mjs" "$origin" "$next/tls.crt" "$next/tls.key" >/dev/null
 else
  if [[ $cmd == hub-renew && -z $admin_input ]]; then admin_input=$admin_origin; fi
  validate_input
  if [[ $role == hub && $oldorigin != "$origin" ]]; then die '柏应已按网络根地址签名，请勿直接更改。'; fi
  new_config
 fi
 if [[ $oldport != "$tlsport" ]]; then free "$tlsport"; fi
 echo "准备从 $oldorigin 切换为 $origin 。旧配置将保留。"
 trap recover EXIT
 systemctl stop "$edge.service"
 point "$next" current
 restart_config || die '新入口验证失败。'
 point "$old" previous
 trap - EXIT
 report
}
case "$cmd" in
 check)
  verify_source
  echo '安装依赖及构建文件检查通过。'
  for n in biin-opc biin-net biin-baice biin-hub; do
   echo "$n $(systemctl show "$n.service" -p LoadState --value)"
  done
  for n in /opt/biin /var/lib/biin /opt/biin-opc /var/lib/biin-opc /opt/biin-net /var/lib/biin-net; do
   if [[ -e $n || -L $n ]]; then echo "已有目录 $n"; fi
  done
  echo '以下列出已占用的常用端口。首装还将执行冲突拦截。'
  ss -H -ltn | awk '$4 ~ /:(443|8443|8787|8790|9443)$/ {print $4}'
  ;;
 install|prepare-target|hub-install)
  verify_source
  if [[ $cmd == prepare-target ]]; then
   for f in tools/transfer.mjs tools/transfer-service.sh tools/transfer-service.mjs cloud/maintenance.mjs; do
    [[ -s "$source_root/$f" ]] || die "缺少迁移组件 $f"
   done
   grep -q 'transfer.hold' "$source_root/start.mjs" || die '缺少防止重复启动的保护。'
  fi
  fresh
  free "$port"
  if [[ $cmd == hub-install && -z $raw && -z $cert && -z $key && -z $legal && -z $admin_input && -z $alias_input ]]; then
   origin='http://127.0.0.1:8790'
   echo '仅初始化私有柏应。网络根地址会被绑定，不用于跨机器部署。'
  else
   validate_input
   if [[ $cmd == prepare-target && $kind == ip ]]; then die '迁移需沿用原工作台的 HTTPS 域名。'; fi
   free "$tlsport"
  fi
  trap 'rc=$?; if [[ $rc -ne 0 ]]; then if [[ -f $units/$edge.service ]]; then systemctl disable --now "$edge.service" 2>/dev/null || true; fi; echo "安装未完成。已尝试停止对外入口，请保留全部目录，从服务器检查服务状态。切勿覆盖重装。" >&2; fi' EXIT
  stage
  if [[ $cmd == prepare-target ]]; then
   trap - EXIT
   echo "目标已预置，未创建账套、启动工作台或签发开通凭证。请按迁移指引配对。"
   exit 0
  fi
  ready || die '健康检查失败。'
  trap - EXIT
  report
  ;;
 status|hub-status|entry|hub-entry)
  owned
  load "$cfg/current"
  check_http || die '健康检查未通过，请核对单元状态、监听范围与证书有效期。'
  if [[ $cmd == *entry ]]; then private_entry; else report; fi
  ;;
 switch|rollback|hub-renew) owned;change ;;
esac
