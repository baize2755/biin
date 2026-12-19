# ChatGPT Work 执行稿 · 东京工作台和柏应中台证书自动续期

请在已经授权、能登录东京 Vultr 的环境执行。对象是已投用的测试工作台 `biin-opc`（外部 HTTPS 8443）和柏应中台 `biin-net`（外部 HTTPS 9443 的签名域及管理域）。基于 [部署回执](https://github.com/baize2755/biin/blob/5a5e4758d2daab55958a6558f5d5f602c2da4549/tasks/BIIN-018-deployment-receipt.md)。可查阅 [续期工具及模板](https://github.com/baize2755/biin/tree/3ef7e83b25cf4740be838f7b196699bca444331e/deploy/cloud)。只取续期脚本和 timer 模板，现有 BIIN 程序、账户和业务数据原样保留。原 443 上的 Xray 继续运行，其配置、证书、监听和防火墙规则保持现状。

执行顺序为核对运行证书、备份、分别跑 staging、再分别启用定时器。任一实例 staging 未通过，先处理该实例的验证方式与日志，暂缓启用。

## 1. 核对到期日与现用申请方式

- 从 `/etc/biin-opc/current/origin` 和 `/etc/biin-net/current/{origin,admin-origin}` 在私密终端取得实际入口。确认 `current` 指向相应实例的版本目录，`tls.crt` 对应在用证书。用 `openssl x509 -in <当前tls.crt> -noout -issuer -dates -fingerprint -sha256 -ext subjectAltName` 读取两张证书。通过可直连源站、正常验证 TLS 的外部终端分别对 8443 和两个 9443 域名做 SNI 连接，比对指纹和到期日。确认 9443 两个域名呈现同一张覆盖两域的证书。代理签发的叶证书不参与源站比对。
- 工作台历史记录为 Let's Encrypt、到期日 2027-03-18，首装使用 Certbot standalone HTTP-01。历史独立目录为 `/etc/letsencrypt-biin-test`、`/var/lib/letsencrypt-biin-test`、`/var/log/letsencrypt-biin-test`。按实际路径、证书名称及指纹重新核对。中台回执只确认公信双 SAN 和签发后临时收回 80，具体到期日、CA、Certbot 目录和现行验证器从实机读取。
- 分别检查对应 Certbot 隔离目录里的 `renewal/<cert-name>.conf`，仅读取 `authenticator`、`server` 等所需的非秘密字段。用相同隔离目录执行 `certbot certificates`，匹配在线证书指纹与 SAN。若历史上有更新，记录在线证书和已签发但还未切换的证书。确认配置归属唯一，排查重叠定时器与影响其他服务的钩子。
- 保存工作台、中台和网关的单元状态、回环监听和现有公网基线。记录 443 的实际监听进程标识。若 Xray 由 systemd 管理，同时记录它的 `MainPID` 和 `InvocationID`。这些标识只用于本次前后对照。

外部独立设备可用下式取证，所有位置替换为已核验实际值，保留系统信任链与域名校验。每个入口分别运行。

```bash
set -o pipefail
openssl s_client -connect "${BIIN_HOST}:${BIIN_TLS_PORT}" \
  -servername "$BIIN_HOST" -verify_hostname "$BIIN_HOST" \
  -verify_return_error -showcerts </dev/null 2> "$BIIN_LOCAL_TLS_LOG" |
  openssl x509 -noout -issuer -dates -fingerprint -sha256 -ext subjectAltName
```

## 2. 保存续期前状态和回滚输入

每个实例单独记录原 `current` 和 `previous` 目标，以及三个公网站点的原证书指纹和到期日。保留证书链、私钥及配置快照，验证可读取与密钥匹配。备份对应的 Certbot 隔离目录（包括 renewal 配置和 live/archive 软链接关系）及原定时器状态。备份留在 root 专用目录，敏感副本按现有加密备份流程存放。保存本次备份定位与 SHA-256 核对结果，回执只写状态和脱敏标识。校验旧证书尚在有效期，并符合已安装工具的最低剩余有效期要求。

## 3. 分别跑 Let's Encrypt staging

- 如果实际正在使用可无人值守、权限适当的 DNS-01，沿用已装并受信任的插件，使用原证书名称和完整域名集合。若实际为 standalone HTTP-01，优先将对应证书迁移到 DNS-01，以保持 80 当前关闭状态。先核对权威 DNS、插件版本及受限的验证记录权限。无合适插件或授权凭据时，记录阻塞。若目标已有适用的、持续可从公网访问的 HTTP-01 webroot，也可沿用既有站点并验证路径。
- 对需要迁移的 Certbot 证书，先核对本机版本支持 `reconfigure`。确认待迁移 lineage 和域名集合与原来相同、备份就绪、相关 hook 未配置后，使用本机插件文档中的参数给该 lineage 执行 `certbot reconfigure`。传入独立三目录、`--cert-name`、`--no-directory-hooks`、`--non-interactive` 及所选验证器参数。此命令先运行 staging，通过才保存续期参数。保留原 CA 配置，指定插件凭据文件路径即可。若版本不支持、已有钩子会触发外部服务，或实际 CA 与脚本假设不符，先核对兼容方案再执行。
- 对工作台和中台分别运行下方 `check` 与 `dry-run`，核对 Certbot 日志确实使用 Let's Encrypt staging 端点，且各自的整张证书模拟续签成功。中台的两个域名应同属这一次双 SAN 申请。比对验证前后线上证书指纹及 BIIN、Xray 进程状态。dry-run 不接入 BIIN 的证书切换步骤，保持正常 TLS 校验。记录实际时间、角色、到期日、验证器、staging 结果和失败原因。

以下命令中的变量全部来自各实例实际配置。角色使用 `workspace` 或 `hub`，地区选项沿用原部署核验结果。

```bash
set -e
bash "$BIIN_RENEW_HELPER" check "$BIIN_RENEW_ROLE" \
  "$BIIN_CERT_CONFIG" "$BIIN_CERT_WORK" "$BIIN_CERT_LOGS" "$BIIN_CERT_LINEAGE" "$BIIN_CERT_REGION"
bash "$BIIN_RENEW_HELPER" dry-run "$BIIN_RENEW_ROLE" \
  "$BIIN_CERT_CONFIG" "$BIIN_CERT_WORK" "$BIIN_CERT_LOGS" "$BIIN_CERT_LINEAGE" "$BIIN_CERT_REGION"
```

## 4. staging 通过后，先工作台、再中台

1. 使用上述固定提交取 `renew-tls.sh`、`systemd/biin-cert-renew@.service` 和 `systemd/biin-cert-renew@.timer`，按 [独立续期规程](https://github.com/baize2755/biin/blob/3ef7e83b25cf4740be838f7b196699bca444331e/deploy/cloud/TLS-RENEWAL.md) 核对和放置。为每个实例单独建立 root 权限 0600 的 `/etc/biin-cert-renew/workspace.conf` 或 `hub.conf`，只写入对应三目录、证书名和原地区选项。维持现有系统证书服务和 Xray 单元的状态。
2. 在已允许的时间窗运行对应 service 一次，检查退出状态、日志和健康接口，通过后再启用对应 timer 并核对下一次触发。正常周期检查可能因证书尚未到续期窗口而跳过。指纹一致时脚本跳过重启。无需提前强制续发。若已有更新的证书，正式运行会用工作台的 `switch` 或中台的 `hub-renew`，先校验证书再重启对应 BIIN 服务与网关，之后可能需要重新登录。两个实例分开执行，避免同时切换。
3. 检查对应 service 的失败状态是否能进入现有告警渠道，监控线上证书实际到期日和定时器的下一次运行。通过独立外部设备重新核对 8443 工作台健康和登录 200、匿名数据 401、内部和管理 404。核对 9443 管理域 302/200、匿名管理 401、签名 API 404，签名域拒绝管理请求且无签名的成员请求返回 401。最后比对 443 监听、Xray 的进程标识及 80 入口状态。

## 5. 失败及回滚

- staging 失败时保留当前 BIIN 证书。如果已改过续期参数，只恢复该 lineage 的续期配置，并重新核对两张在线证书。发现签发成功但切换失败时，保留新签发文件供后续重试。避免重复强制发证。
- 若启用 timer 后出错，先停止并禁用本次新增的对应 timer，确认是否已有单次 service 正在执行。切换脚本会尝试把 HTTPS 配置恢复原版本。若自动回滚后自检通过且指纹匹配，无须多次重启。
- 若需手动回退，确认快照证书仍可信且有效。工作台确认 `previous` 确实为本次切换前的同一地址时可运行 `sudo bash /opt/biin-opc/setup.sh rollback`。如 `previous` 已变化，使用原工作台地址和安全快照中的旧证书及密钥，经已安装脚本的 `switch` 恢复。
- 中台用已安装的 `hub-renew` 传回同一签名根、原管理域、旧双 SAN 证书和其匹配密钥。此处只回退证书和网关配置，原中台升级回退工具会回退程序与拓扑，请保留当前双域部署。回退后复验关联的公网入口和 Xray；若旧证书已经失效，使用已核验的公信证书恢复，不关闭 TLS 校验。

## 回执

| 对象 | 在线 CA / 到期日 UTC / SAN | 现用验证方式 | staging 时间及结果 | timer 状态与下次触发 | 公网检查 | 回滚备份核对 |
| --- | --- | --- | --- | --- | --- | --- |
| 工作台 8443 | 待实机填写 | 待填写 | 待填写 | 待填写 | 待填写 | 待填写 |
| 中台 9443 双域 | 待实机填写 | 待填写 | 待填写 | 待填写 | 待填写 | 待填写 |

附 443 Xray 进程前后对照、80 状态以及每个实例单独的成功或阻塞原因。真实凭据、密钥内容、账号、未脱敏配置和日志留在私密运维环境。
