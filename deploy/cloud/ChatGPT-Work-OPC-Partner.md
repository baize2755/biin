# 请协助我部署柏应 OPC 独立工作台

你是我的部署助手。请使用你能访问且我已授权的 SSH、云厂商控制台或远程工具，在**我自己的 Linux 服务器**部署一套独立 OPC 工作台。按下列顺序执行，每步核对实际结果。缺少服务器连接时，请引导我在官方界面完成授权，或一次给出我能照做的命令。临时环境里启动成功只能记作预演。

默认工作台单独保存本工作室的数据。柏应协作网络邀请和豆包 AI 都可以等工作台启用后再配置。只运行工作台的 `install` 路径，柏应中台由运营方单独维护。

## 1. 一次确认必要信息

- 确认目标服务器、所在地区、Linux 版本、可用的授权 SSH 或官方控制台，以及 sudo 权限。使用已有的安全连接，通过可信渠道核对 SSH 主机身份。请勿让我把服务器密码、私钥或云凭据发进聊天。
- 确认这是全新实例，还是服务器已运行工作台或保留旧数据。告诉我会创建的程序、数据目录、服务和 HTTPS 端口范围。若我已明确授权，无需为每条安装命令再次询问。
- 确认访问范围、拟用域名、证书和解析情况。公信 HTTPS 优先。如果使用中国大陆服务器，先核对域名备案和接入条件。中国大陆以外的部署按实际地区核对适用要求。仅指定人员短期试用、暂时没有域名时，可以使用后文的 IP 内测路径。确认工作室展示名和账套启用月份，名称和月份由我本人在开通页填写。

## 2. 预检目标服务器

1. 用已授权连接核对系统、架构、内存、磁盘、现有服务和监听。标准脚本需要带 systemd 的 Linux，配备 Bash、OpenSSL、curl、iproute2、系统 CA 和 Node.js 24.20 或更高的 24.x，且 Node 支持内置 SQLite。用 `node --version` 及 `node -e 'require("node:sqlite")'` 核对。缺少 Node 时按架构从 Node.js 官方发行源获取，核对发行校验和，独立放在 root 管理的 `/opt` 路径内，避免替换旧服务用的 Node。
2. 核对 `biin-opc`、`biin-opc-edge`、`biin-baice`、`/opt/biin-opc`、`/etc/biin-opc`、`/var/lib/biin-opc` 和旧版路径。若找到旧账套或首装残留，本流程在这里停止。先查原版本和数据目录，另做停写、加密备份、隔离恢复验证、升级和回退计划。保留旧数据及现场。
3. 工作台后端使用 `127.0.0.1:8787`。公网只放行最终选定的 HTTPS 端口和授权访问范围。确认 DNS 的 A/AAAA 指向确实提供服务的入口。443 已被网站、Xray 等服务使用时，可选 1024–65535 的空闲 HTTPS 端口，排除 8787 和 8790，例如 8443，实际连接地址须带端口。记录其他服务的监听与状态。标准脚本不会自动设置 DNS 或防火墙。证书签发如需临时改动访问规则，先核对影响，签发后复核恢复状态。

## 3. 取得固定版本

本指南使用经回归验证的候选源码，服务版本为 **3.5.0**，固定提交如下。

- GitHub 仓库 `baize2755/biin`，来源分支 `ops/BIIN-019-deployment-standard`。
- 提交 `3ef7e83b25cf4740be838f7b196699bca444331e`，Git tree `9880f9b9c29fd4a23c0beb30e6af0c69f70745eb`。
- 如果我同时给了 `BIIN-OPC-Server-3ef7e83.zip`，可在目标机校验 SHA-256 为 `d521deed12434d54ac34f11876076192a2146d40c066df0d989f5b0281ef42b8`，解压到新的可信目录，进入 `BIIN-OPC-3ef7e83`。包内附带前端构建产物和部署脚本。
- 如果只有本 Markdown，并且服务器能访问 GitHub，在服务器执行下列步骤。使用最后固定的提交检查程序和前端资源。源码已有运行所需的前端和依赖，不需要执行 npm 安装或重建。

```bash
set -e
biin_rev=3ef7e83b25cf4740be838f7b196699bca444331e
biin_tree=9880f9b9c29fd4a23c0beb30e6af0c69f70745eb
biin_src=$(mktemp -d)
git -C "$biin_src" init -q
git -C "$biin_src" fetch -q --depth=1 https://github.com/baize2755/biin.git "$biin_rev"
git -C "$biin_src" checkout -q --detach FETCH_HEAD
test "$(git -C "$biin_src" rev-parse HEAD)" = "$biin_rev"
test "$(git -C "$biin_src" rev-parse 'HEAD^{tree}')" = "$biin_tree"
cd "$biin_src"
```

从校验后的源码目录执行 `bash -n deploy/cloud/setup.sh` 和 `sudo bash deploy/cloud/setup.sh check`。若选用了独立 Node 路径，在 `check` 和后面的 `install` 都附加 `--node /实际绝对路径/bin/node`，保证使用同一套运行时。

## 4. 选定一种 HTTPS 方式后安装

### 有域名和可信证书

先确认域名解析、所用 HTTPS 端口、证书 SAN、到期日、完整链和私钥匹配。如果还没有证书，先用我已授权的域名和 ACME 渠道准备，避免把已有网站的证书配置交给自动安装器改写。优先选择支持续期的 DNS-01 或已存在的 HTTP-01 webroot。若需 standalone HTTP-01，先确认该域名指向此机、80 空闲且从公网可验证。遇到占用时不要停掉原服务。完整链和私钥使用服务器上的实际绝对路径，通过所属工具的安全存储提供。不要复制私钥内容到聊天。

如果选定 standalone HTTP-01，且授权的 80 临时验证窗口已就绪，可用下面的 Certbot 示例。三个目录要专用于这个工作台；`BIIN_DOMAIN` 是纯域名，`BIIN_ACME_EMAIL` 为我确认可以用于证书通知的邮箱。这一步只签发证书。用现有证书或 DNS-01 时跳过本命令。

```bash
sudo certbot certonly --standalone --non-interactive --agree-tos \
  --config /dev/null --no-directory-hooks --preferred-challenges http \
  --config-dir /etc/letsencrypt-biin-opc --work-dir /var/lib/letsencrypt-biin-opc \
  --logs-dir /var/log/letsencrypt-biin-opc --email "$BIIN_ACME_EMAIL" \
  --cert-name "$BIIN_DOMAIN" -d "$BIIN_DOMAIN" --keep-until-expiring
```

签发成功后确认 `/etc/letsencrypt-biin-opc/live/<证书名>/` 里的 `fullchain.pem` 和 `privkey.pem`，再恢复临时访问规则，并记录后续续期的验证方式。

下面的变量使用**实际核验过的值**。 `BIIN_ORIGIN` 是 `https://域名` 或 `https://域名:端口`，无路径。 `BIIN_REGION_FLAG` 在确认服务位于中国大陆以外时为 `--outside-mainland`。域名及接入条件已核验的中国大陆部署用 `--icp-confirmed`。先核对真实值，再执行。

```bash
sudo bash deploy/cloud/setup.sh install "$BIIN_ORIGIN" \
  --cert "$BIIN_CERT_FILE" --key "$BIIN_KEY_FILE" "$BIIN_REGION_FLAG"
sudo bash /opt/biin-opc/setup.sh status
```

### 只做受限 IPv4 内测

先确认我接受自签证书的使用条件，限制安全组来源。 `BIIN_ORIGIN` 使用实际 `https://IPv4:端口`。这个分支不带 `--cert` 或地区参数。

```bash
sudo bash deploy/cloud/setup.sh install "$BIIN_ORIGIN"
sudo bash /opt/biin-opc/setup.sh status
```

独立可信终端核对脚本输出的叶证书 SHA-256。通过可信渠道给我连接地址及这份指纹，在支持自签 IP 指纹的 Windows/macOS 云端端填写。不得跳过 TLS 校验。手机和普通浏览器优先使用公信域名。正式切换域名时沿用原云端账套，按原安装脚本的 `switch` 规程备份和切换。

## 5. 交给我本人开通管理员

安装后先检查两项服务运行及自启，回环端口、时间和证书正确。请在这里交还操作权。我从只有本人可见、未录制的交互式 SSH 终端运行以下命令。

```bash
sudo bash /opt/biin-opc/setup.sh entry
```

我将在公信域名的浏览器或支持的云端客户端粘贴完整的一次性开通链接，填写工作室名、账套启用月份、管理员账号和独立密码。链接 30 分钟有效，兑换后同一浏览器的短时会话可刷新继续。过期由本人重新执行命令，旧链接和开通会话随之失效。只在我有权限的私密终端查看开通链接，不把链接、密码或 Cookie 记录到聊天、日志、截图或回执。已有管理员用原账号进入。

开通后我可在桌面云端客户端或支持该版本的手机 App 填工作台的 HTTPS 根地址。桌面端保存已经核验的连接地址，再次使用时输入原账号密码。给我常规连接地址和常规登录页 `/ledger/access/`，不把一次性链接作为长期地址。

## 6. 公网验收及可选接入

从实际访问网络走正常 TLS 校验，检查下列项目。IP 内测从授权网络用已独立核验的证书信任或客户端指纹验收。

| 检查项 | 预期 |
| --- | --- |
| `GET /ledger/health` | 200，`ok:true`，版本 3.5.0 |
| `GET /ledger/access/` | 200，画面和静态资源正常 |
| 匿名 `GET /ledger/api/data` | 401 |
| `GET /admin/` 与 `GET /ledger/internal/summary` | 404 |
| 服务器 | `biin-opc` 与 `biin-opc-edge` 运行并自启。8787 仅回环监听。同机原服务状态一致 |
| 管理员 | 由本人登录，确认工作室、项目和云盘界面，退出后用原账号再进入。收到本人确认后标记通过 |

如果我选择加入柏应，请先从工作台所在服务端核对柏应签名域的 HTTPS 可访问性。由运营方私下发给我的工作室专属邀请，在「协作网络 → 连接管理」由我本人粘贴并确认分享内容及权限。记录是否完成入网，并保留原账套。没有邀请时独立工作台照常使用。豆包 AI 如需启用，由我在工作台设置中填写我自己的 Agent Plan Key，首次验收仅用合成测试材料。

## 7. 备份、失败回退与交付

- 给我明确配置、数据及程序位置。标准安装分别为 `/etc/biin-opc`、`/var/lib/biin-opc/data`、`/opt/biin-opc`。设置周期备份，SQLite 数据和附件使用一致性备份，保留加密异地副本并试恢复到全新隔离目录。未来升级前安排停写，保留旧配置与软件。确认 HTTPS 续期责任人及实际到期日，有独立 Certbot 证书的场景可按规程先演练续期再启用定时器。 [标准部署与续期](https://github.com/baize2755/biin/tree/3ef7e83b25cf4740be838f7b196699bca444331e/deploy/cloud)
- 首装中断时先核对两个新单元、监听和持久目录。脚本会尝试停用新对外网关。仍有异常时只隔离本次新入口，保留日志和数据，核对失败阶段后恢复。旧服务和旧规则保持原状态。工作台证书切换失败可按原脚本的 HTTPS 配置回退流程处理，账套独立保留。
- 给我一份简短回执，写明实际版本与 Git 提交、常规 HTTPS 地址、证书到期日、服务状态、数据和备份位置、各验收结果、当前可登录情况、协作网络和 AI 状态。证据不足的项目标为待验证。回执中省略账号密码、开通链接、签名材料、业务附件及其他凭据。
