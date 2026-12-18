#!/usr/bin/env bash
# Renew one isolated Certbot lineage and hand a new certificate to the installed BIIN setup tool.
set -Eeuo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin:/usr/local/bin
unset NODE_OPTIONS NODE_PATH NODE_EXTRA_CA_CERTS NODE_TLS_REJECT_UNAUTHORIZED SSL_CERT_FILE SSL_CERT_DIR CURL_CA_BUNDLE
die(){ printf '%s\n' "$*" >&2; exit 1; }
if [[ ${1:-} == --help ]]; then
 printf '%s\n' 'Usage: renew-tls.sh check|dry-run|renew workspace|hub CONFIG_DIR WORK_DIR LOGS_DIR CERT_NAME --icp-confirmed|--outside-mainland'
 exit 0
fi
[[ $# == 7 ]] || die '请通过 --help 查看参数。'
mode=$1
role=$2
config=$3
work=$4
logs=$5
lineage=$6
legal=$7
[[ $mode == check || $mode == dry-run || $mode == renew ]] || die '模式须为 check、dry-run 或 renew。'
case "$role" in
 workspace) instance=biin-opc; apply=switch ;;
 hub) instance=biin-net; apply=hub-renew ;;
 *) die '服务须为 workspace 或 hub。' ;;
esac
[[ $legal == --icp-confirmed || $legal == --outside-mainland ]] || die '缺少适用地区参数。'
[[ $EUID == 0 ]] || die '请使用服务器的授权运维终端执行。'
[[ $lineage =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$ ]] || die '证书名称无效。'
for directory in "$config" "$work" "$logs"; do
 [[ $directory =~ ^/[a-zA-Z0-9._/-]+$ && -d $directory && $(readlink -f -- "$directory") == "$directory" ]] ||
  die '请提供已创建的、规范的独立 Certbot 目录。'
 [[ $directory != / && $directory != /etc/letsencrypt && $directory != /var/lib/letsencrypt && $directory != /var/log/letsencrypt ]] ||
  die '请勿使用系统或其他服务的共享目录。'
 [[ $(stat -c '%u %a' -- "$directory") == '0 700' ]] || die '独立 Certbot 目录须由 root 持有且权限为 700。'
done
[[ $config != "$work" && $config != "$logs" && $work != "$logs" ]] || die '三个独立目录必须不同。'

previous=/etc/$instance/current
base=/opt/$instance
current_revision=$(readlink -f -- "$previous")
setup=$base/setup.sh
origin=$(cat "$previous/origin")
node=$base/node
preflight=$base/preflight.mjs
[[ -x $node && -s $preflight && -f $setup && $(cat "$base/.biin-350") == "$instance" ]] || die '找不到标准 BIIN 安装。'
[[ -s $previous/tls.crt && -s $previous/tls.key ]] || die '实例未配置 HTTPS 证书。'
fields=$("$node" "$preflight" "$origin")
read -r canonical kind host port <<< "$fields"
[[ $kind == domain && $canonical == "$origin" ]] || die '自动续期仅用于已有可信 HTTPS 域名。'

admin=
if [[ $role == hub && -f $previous/admin-origin ]]; then
 admin=$(cat "$previous/admin-origin")
 fields=$("$node" "$preflight" admin "$origin" "$admin")
 read -r _ _ admin_host _ <<< "$fields"
fi

renewal=$config/renewal/$lineage.conf
live=$config/live/$lineage
cert=$live/fullchain.pem
key=$live/privkey.pem
[[ -f $renewal && -r $cert && -r $key ]] || die '请先核对隔离目录中的 Certbot 证书名与续期配置。'
# Existing HTTP-01 standalone installations require a separate, reviewed challenge plan.
# No hook inherited from an unrelated certificate or service should run in this task.
grep -Eq '^authenticator[[:space:]]*=[[:space:]]*(dns-[a-z0-9_-]+|webroot)[[:space:]]*$' "$renewal" ||
 die '请先配置可无人值守的 DNS 插件或当前长期可用的 HTTP-01 webroot。'
if grep -Eiq '^[[:space:]]*(pre_hook|post_hook|renew_hook|deploy_hook)[[:space:]]*=' "$renewal"; then
 die '此专用证书的续期配置含外部钩子，请核对并在隔离目录移除后再继续。'
fi
command -v certbot >/dev/null || die '请先安装 Certbot 和对应的认证插件。'
verify_chain(){
 "$node" "$preflight" "$origin" "$cert" "$key" || return 1
 openssl verify -purpose sslserver -verify_hostname "$host" -untrusted "$cert" "$cert" >/dev/null || return 1
 if [[ $admin ]]; then
  "$node" "$preflight" admin "$origin" "$admin" "$cert" "$key" >/dev/null || return 1
  openssl verify -purpose sslserver -verify_hostname "$admin_host" -untrusted "$cert" "$cert" >/dev/null || return 1
 fi
}

if [[ $mode == check ]]; then
 verify_chain >/dev/null
 openssl x509 -in "$previous/tls.crt" -noout -enddate
 exit
fi

# Coordinates this timer and its manual test. The installed setup tool takes the BIIN deploy lock.
exec 9>"/run/$instance-certbot-renew.lock"
flock -n 9 || die '此实例的续期正在执行。'
certbot_args=(renew --config /dev/null --non-interactive --no-directory-hooks
 --config-dir "$config" --work-dir "$work" --logs-dir "$logs" --cert-name "$lineage")
if [[ $mode == dry-run ]]; then
 certbot "${certbot_args[@]}" --dry-run
 exit
fi
certbot "${certbot_args[@]}"
fingerprint=$(verify_chain) || die '新证书的密钥、信任链或域名校验失败。'
active=$(openssl x509 -in "$previous/tls.crt" -noout -fingerprint -sha256 | tr -d ':' | cut -d= -f2 | tr 'A-F' 'a-f')
if [[ $fingerprint == "$active" ]]; then
 printf '%s\n' '当前网关证书已与续期目录一致，无需重启。'
 exit
fi
# Never apply a local lineage older than the installed certificate.
end_epoch(){
 local end
 end=$(openssl x509 -in "$1" -noout -enddate)
 date -u -d "${end#notAfter=}" +%s
}
candidate_end=$(end_epoch "$cert")
active_end=$(end_epoch "$previous/tls.crt")
(( candidate_end > active_end )) || die '续期目录的证书并不比当前证书更新，未切换。'
[[ $(readlink -f -- "$previous") == "$current_revision" ]] || die '续期期间已有配置切换，请重新核对。'
if [[ $admin ]]; then
 [[ $(cat "$previous/admin-origin") == "$admin" ]] || die '管理地址已改变，请重新核对。'
fi
# Using the installed, version-matched tool retains the existing validation and rollback.
# Hub renewal omits --admin-origin so the existing management domain is retained.
bash "$setup" "$apply" "$origin" --cert "$cert" --key "$key" "$legal"
