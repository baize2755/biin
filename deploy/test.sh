#!/usr/bin/env bash
# Bootstrap an independent OPC test workspace on an overseas Debian x64 host.
set -euo pipefail
umask 022

fail() {
  printf '%s\n' "$*" >&2
  exit 1
}

if [[ $# != 3 || $3 != --outside-mainland ]]; then
  fail 'Usage: bash test.sh <DNS name> <expected IPv4> --outside-mainland'
fi
domain=${1,,}
expected_ip=$2
[[ $domain =~ ^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$ ]] || fail 'Enter the DNS name without a scheme or port.'
[[ $expected_ip =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || fail 'Enter the expected public IPv4.'
[[ $(id -u) == 0 && $(uname -m) == x86_64 && -d /run/systemd/system ]] ||
  fail 'This script requires root on a Debian x64 systemd host.'

origin="https://$domain:8443"
commit=bb5d3fd524588e583b551457b025cc3890124ee2
node_home=/opt/biin-test-node-24.20.0
cert_config=/etc/letsencrypt-biin-test

exec 8>/run/biin-test-bootstrap.lock
flock -n 8 || fail 'Another test bootstrap is running.'
[[ "$(getent ahostsv4 "$domain" | awk '{print $1}' | sort -u)" == "$expected_ip" ]] ||
  fail 'The test DNS name does not resolve exclusively to the expected IPv4.'
busy=$(ss -H -ltn | awk '$4 ~ /:(80|8443|8787)$/ {print $4}')
[[ -z "$busy" ]] || fail "Required port already in use: $busy"
for path in /opt/biin-opc /var/lib/biin-opc /etc/biin-opc /var/lib/biin/baice; do
  [[ ! -e "$path" && ! -L "$path" ]] || fail "Existing installation path: $path"
done
for account in biin-opc biin-opc-edge biin-baice; do
  if getent passwd "$account" >/dev/null || getent group "$account" >/dev/null; then
    fail "Existing service identity: $account"
  fi
  [[ $(systemctl show "$account.service" -p LoadState --value) == not-found ]] ||
    fail "Existing or unverified service: $account"
done

apt-get update
DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l apt-get install -y --no-install-recommends --no-remove ca-certificates curl git xz-utils certbot
work=$(mktemp -d /opt/.biin-install.XXXXXX)
trap 'rm -rf -- "$work"' EXIT

if [[ ! -e "$node_home" && ! -L "$node_home" ]]; then
  curl -fsSL --retry 2 --max-time 180 https://nodejs.org/dist/v24.20.0/node-v24.20.0-linux-x64.tar.xz -o "$work/node.tar.xz"
  printf '%s  %s\n' 2f2c0da162318f0de47665410c7c8c2ed3d36c8f3105de4bbc61176c70a7cbf2 "$work/node.tar.xz" | sha256sum -c -
  mkdir "$work/runtime"
  tar -xJf "$work/node.tar.xz" --strip-components=1 --no-same-owner -C "$work/runtime"
  mv -T "$work/runtime" "$node_home"
fi
node="$node_home/bin/node"

git init -q "$work/src"
git -C "$work/src" fetch -q --depth=1 https://github.com/baize2755/biin.git "$commit"
git -C "$work/src" checkout -q --detach FETCH_HEAD
[[ "$(git -C "$work/src" rev-parse HEAD)" == "$commit" ]] || fail 'The GitHub checkout did not match the requested commit.'
bash "$work/src/deploy/cloud/setup.sh" check --node "$node"
[[ "$("$node" --version)" == v24.20.0 ]] || fail 'Unexpected Node version in the bootstrap runtime directory.'

touch "$work/certbot.ini"
certbot certonly --config "$work/certbot.ini" --config-dir "$cert_config" \
  --work-dir /var/lib/letsencrypt-biin-test --logs-dir /var/log/letsencrypt-biin-test \
  --standalone --preferred-challenges http --http-01-address 0.0.0.0 --no-directory-hooks \
  --non-interactive --agree-tos --register-unsafely-without-email \
  --cert-name "$domain" -d "$domain" --keep-until-expiring

cert="$cert_config/live/$domain"
bash "$work/src/deploy/cloud/setup.sh" install "$origin" --outside-mainland \
  --cert "$cert/fullchain.pem" --key "$cert/privkey.pem" --node "$node"
bash /opt/biin-opc/setup.sh status
curl --noproxy "$domain" --resolve "$domain:8443:127.0.0.1" -fsS "$origin/ledger/health"
printf '\nBIIN_SERVER_OK %s\n' "$origin"
