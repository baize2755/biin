#!/bin/bash
# One standalone HTTP-01 lineage for the newly provisioned workspace.
set -euo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin LC_ALL=C
cd /
state=/opt/biin-move/private
base=/opt/biin-opc
cfg=/etc/biin-opc
[[ $EUID == 0 && $# == 1 && $(stat -c '%u %a' "$state") == '0 700' ]]
read -r domain region _ <"$state/identity"
[[ $domain =~ ^[a-z0-9][a-z0-9.-]+$ ]]
case "$region" in
 outside) legal=--outside-mainland ;;
 mainland) legal=--icp-confirmed ;;
 *) exit 1 ;;
esac
case "$1" in
 issue) [[ /proc/$$/fd/9 -ef /run/biin-deploy.lock ]] ;;
 renew)
  exec 9>>/run/biin-deploy.lock
  flock -n 9
  [[ ! -e $cfg/transfer.hold && ! -L $cfg/transfer.hold ]]
  [[ $(cat "$base/.biin-350") == biin-opc && $(cat "$cfg/current/origin") == "https://$domain" ]]
  ;;
 *) exit 1 ;;
esac
# Use the distro's Certbot client library directly so installing it doesn't
# enable a machine-wide certbot.timer. All three directories are private.
python3 -I -c 'from certbot.main import main; raise SystemExit(main())' certonly \
 --config /dev/null --config-dir "$state/acme" --work-dir "$state/work" --logs-dir "$state/logs" \
 --server https://acme-v02.api.letsencrypt.org/directory --no-directory-hooks --standalone \
 --non-interactive --agree-tos --register-unsafely-without-email --keep-until-expiring \
 --preferred-challenges http --cert-name biin-opc -d "$domain"
if [[ $1 == issue ]]; then exit 0; fi

live=$state/acme/live/biin-opc
cert=$live/fullchain.pem
if cmp -s "$cert" "$cfg/current/tls.crt"; then exit 0; fi
expiry(){
 local end
 end=$(openssl x509 -in "$1" -noout -enddate)
 date -u -d "${end#notAfter=}" +%s
}
candidate=$(expiry "$cert")
current=$(expiry "$cfg/current/tls.crt")
(( candidate > current ))
# setup.sh checks the private key, hostname and trust chain, then probes
# the new configuration and rolls back on a failed service check.
exec bash "$base/setup.sh" switch "https://$domain" --cert "$cert" --key "$live/privkey.pem" "$legal"
