#!/bin/bash
# Run on demand only. The SSH key on the destination must be restricted to "receive".
set -euo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
[[ $EUID == 0 ]] || exit 1
[[ ($# == 2 && $1 == send) || ($# == 1 && $1 == receive) ]] || exit 1
cd /opt/biin-opc/app
exec 9>/run/biin-deploy.lock
flock -n 9 || { echo '正在安装、续期或迁移。' >&2; exit 1; }
exec env -i HOME=/root PATH="$PATH" /opt/biin-opc/node --no-warnings tools/transfer-service.mjs "$@"
