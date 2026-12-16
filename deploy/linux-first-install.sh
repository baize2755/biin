#!/usr/bin/env bash
# One-time, loopback-only installation of a reviewed 3.4.3 release.
set -Eeuo pipefail
umask 077
die(){ echo "停止：$*" >&2; exit 1; }
[[ $EUID == 0 ]] || die '需要以 root 身份安装系统服务。'
[[ $# == 1 || $# == 2 ]] || die '用法：sudo bash linux-first-install.sh /绝对路径/预构建目录 [/绝对路径/node]'
[[ $1 == /* && -d $1 ]] || die '请选择已经解压的源码根目录。'
src=$(cd -- "$1" && pwd -P)
[[ $src != / ]] || die '必须指定独立程序目录。'
nodebin=$(command -v node || true)
if [[ $# == 2 ]]; then nodebin=$2; fi
[[ $nodebin == /* && -x $nodebin ]] || die '请先安装 Node.js 24.20.x 并提供绝对路径。'
nodebin=$(readlink -f -- "$nodebin")
[[ $nodebin =~ ^/(usr|opt)/[a-zA-Z0-9./_+-]+$ && $(stat -c %u "$nodebin") == 0 ]] || die '请使用 /usr 或 /opt 下由 root 管理的 Node.js。'
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
unset NODE_OPTIONS NODE_PATH
for tool in getent useradd runuser systemctl ss install curl grep find awk stat readlink flock; do
  command -v "$tool" >/dev/null || die "缺少 $tool"
done
[[ -d /run/systemd/system ]] || die '需要由 systemd 管理的 Linux 主机。'
exec 9>/run/biin-first-install.lock
flock -n 9 || die '另一安装程序正在运行。'
"$nodebin" --no-warnings -e 'const [major,minor]=process.versions.node.split(".").map(Number); if(major!==24||minor<20) process.exit(1); require("node:sqlite")' || die '需要 Node.js 24.20 或更高的 24.x，包含内置 SQLite。'
for d in /opt/biin /var/lib/biin; do
  [[ ! -e $d && ! -L $d ]] || die "$d 已存在。此前数据原样保留，请勿重复执行首次安装。"
done
for name in biin-hub biin-baice; do
  if getent passwd "$name" >/dev/null || getent group "$name" >/dev/null; then die "已存在账户或组 $name"; fi
  unit="/etc/systemd/system/$name.service"
  [[ ! -e $unit && ! -L $unit && ! -e $unit.d ]] || die "$unit 已存在。"
  [[ $(systemctl show "$name.service" -p LoadState --value) == not-found ]] || die "已有 $name.service 或无法验证系统服务。"
done
[[ ! -e "$src/.env" ]] || die '禁止使用包含私有配置的源码目录。'
for f in start.mjs cloud/public/app.js cloud/public/style.css cloud/public/index.html cloud/public/bridge.js cloud/server.mjs lib/ledger.mjs network/operate.mjs network/control.html tools/workspace-manager.mjs desktop/schema.sql desktop/vendor/openai-sdk.mjs; do
  [[ -s "$src/$f" ]] || die "缺少 $f。请使用包含构建产物的部署包。"
done
grep -Fq "export const VERSION = '3.4.3'" "$src/lib/ledger.mjs" || die '安装程序只适配 3.4.3。'
parts=(start.mjs tools cloud desktop network lib)
cd -- "$src"
bad=$(find "${parts[@]}" \( ! -type f ! -type d -o -name '.env*' -o -name '*.secret' -o -name '*.key' -o -name '*.sqlite*' -o -name '*.pem' -o -name '*.flbackup' -o -name '*.log' -o -name 'node_modules' -o -name 'workspace-plan.json' -o -name 'opc-connection.bin' \) -print -quit)
[[ -z $bad ]] || die '程序目录含链接、私有数据或不支持的内容。'
listen=$(ss -H -ltn)
if awk '$4 ~ /:(8787|8790)$/ {found=1} END{exit !found}' <<<"$listen"; then die '8787 或 8790 已占用。未停止任何已有服务。'; fi
nologin=$(command -v nologin) || die '缺少 nologin。'
echo '预检完成。创建独立账户和回环服务。'
trap 'echo "安装未完成，请保留现有目录并按说明排查。不要删除数据或覆盖重装。" >&2' ERR
install -d -m 0755 /opt/biin /opt/biin/app
install -d -m 0711 /var/lib/biin
cp -R --no-preserve=ownership,mode -- "${parts[@]}" /opt/biin/app/
find /opt/biin/app -type d -exec chmod 755 {} +
find /opt/biin/app -type f -exec chmod 644 {} +
ln -s "$nodebin" /opt/biin/node
cd /opt/biin/app
for role in hub baice; do
  name="biin-$role"; home="/var/lib/biin/$role"
  useradd --system --user-group --no-create-home --home-dir "$home" --shell "$nologin" "$name"
  install -d -m 0700 -o "$name" -g "$name" "$home" "$home/data"
  runuser -u "$name" -- /opt/biin/node --version >/dev/null
  cat >"/etc/systemd/system/$name.service" <<UNIT
[Unit]
Description=Biin $role private loopback service
After=network.target

[Service]
Type=simple
User=$name
Group=$name
Environment=HOME=$home
Environment=TZ=Asia/Shanghai
WorkingDirectory=/opt/biin/app
UMask=0077
ExecStart=/opt/biin/start-private $role
Restart=on-failure
RestartSec=5
TimeoutStopSec=90
KillMode=mixed
ProtectSystem=strict
ReadWritePaths=$home
ProtectHome=true
PrivateTmp=true
NoNewPrivileges=true
StandardOutput=null
StandardError=null

[Install]
WantedBy=multi-user.target
UNIT
  chmod 644 "/etc/systemd/system/$name.service"
done
cat >/opt/biin/start-private <<'WRAP'
#!/bin/bash
set -eu
umask 077
case "$1" in
  hub)
    export BAOYING_DATA_DIR=/var/lib/biin/hub/data BAOYING_PORT=8790
    test -s "$BAOYING_DATA_DIR/baoying.sqlite3" || exit 1
    exec /opt/biin/node network/operate.mjs serve >/var/lib/biin/hub/startup.log 2>&1;;
  baice)
    export LEDGER_DATA_DIR=/var/lib/biin/baice/data LEDGER_PORT=8787
    exec /opt/biin/node start.mjs --no-open >/var/lib/biin/baice/startup.log 2>&1;;
  *) exit 2;;
esac
WRAP
chmod 755 /opt/biin/start-private
cat >/opt/biin/private-entry <<'ENTRY'
#!/bin/bash
set -eu
umask 077
[[ $EUID == 0 && -t 0 && -t 1 ]] || { echo '请使用 SSH 私密交互终端，仅供服务器管理员本人操作。' >&2; exit 1; }
cd /opt/biin/app
case "${1:-show}" in
  admin|owner|invite)
    runuser -u biin-hub -- env -i HOME=/var/lib/biin/hub PATH=/usr/bin:/bin BAOYING_PORT=8790 BAOYING_DATA_DIR=/var/lib/biin/hub/data /opt/biin/node network/operate.mjs "$1" ;;
  show|connect)
    echo '以下只供本人使用。完成激活后请使用正常登录地址，旧邀请使用后失效。'
    grep -E '^http://127\.0\.0\.1:8787/ledger/access/' /var/lib/biin/baice/startup.log || echo '工作台正在启动，请稍后重试。'
    grep -E '^http://127\.0\.0\.1:8790/(admin/)?#(setup|join)=' /var/lib/biin/hub/initial.log || echo '中台初始化链接未保存或已归档。'
    if [[ ${1:-show} == connect ]]; then read -r -p '保持本窗口，结束使用后按回车关闭连接。' _; fi ;;
  *) echo '支持 show / admin / owner / invite'; exit 2;;
esac
ENTRY
chmod 700 /opt/biin/private-entry
runuser -u biin-hub -- env -i HOME=/var/lib/biin/hub PATH=/usr/bin:/bin BAOYING_DATA_DIR=/var/lib/biin/hub/data BAOYING_PORT=8790 /opt/biin/node network/operate.mjs init http://127.0.0.1:8790 >/var/lib/biin/hub/initial.log 2>&1
systemctl daemon-reload
systemctl enable --now biin-hub.service biin-baice.service
for port in 8790 8787; do
  ok=0
  for ((i=0;i<45;i++)); do
    if body=$(curl --noproxy '*' -fsS --max-time 2 "http://127.0.0.1:$port/health" 2>/dev/null) &&
       grep -q '"ok":true' <<<"$body" &&
       { [[ $port == 8790 ]] || grep -q '"version":"3.4.3"' <<<"$body"; }; then ok=1; break; fi
    sleep 1
  done
  [[ $ok == 1 ]] || die "端口 $port 健康检查未通过。请查阅私有启动日志。"
  ss -H -ltn | awk -v p="$port" '$4 ~ (":"p"$") {seen++;if($4!="127.0.0.1:"p)bad=1} END{exit seen!=1||bad}' || die "端口 $port 监听地址异常。"
done
systemctl is-active --quiet biin-hub.service
systemctl is-active --quiet biin-baice.service
echo '两项服务已在 127.0.0.1 启动并通过健康检查。请在自己的电脑上启动 SSH 双端口转发。'
echo '仅在私密 SSH 终端使用 sudo /opt/biin/private-entry show 获取初始化入口。'
