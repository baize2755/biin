# 独立工作台与中台 HTTPS 证书续期

适用于已配置可信 HTTPS 的标准 `biin-opc` 和 `biin-net` 安装。部署回执中的两个实例最初使用隔离 Certbot 目录。先在授权终端查明实际目录、证书名称、现有验证方式和到期日。使用当前实例所配套的 `setup.sh` 及 `preflight.mjs`。

## 验证方式

- 优先使用权威 DNS 服务商支持的 Certbot DNS 插件。给验证记录所需权限，在服务器私密路径保存凭据。中台一次申请覆盖管理域和签名域的双 SAN 证书。
- 若目标机已有持续提供 `/.well-known/acme-challenge/` 的受控 HTTP 站点，可用 webroot，并从授权外部设备复查可达性。
- 对临时开放 80 的 standalone 证书，先按当地实际部署条件安排迁移到 DNS 插件或可用的 webroot。先用 ACME staging 验证，再在原隔离目录维护对应证书。自动脚本只接受上述两种已配置验证方式，保持既有 443 服务与防火墙策略。若暂时不能自动化，由运维在证书到期前安排现有验证方式的维护窗口。

## 在授权服务器预演

以下为工作台的占位示例。实际值应取自本机已核验安装。中台将角色改为 `hub`，填入中台专用的三个目录和原证书名。三个目录各自由 root 持有，模式为 700。续期配置应仅针对该证书，使用插件或 webroot，不带可能操作其他服务的 Certbot 钩子。

```bash
sudo bash deploy/cloud/renew-tls.sh check workspace \
  /etc/biin-acme/workspace /var/lib/biin-acme/workspace /var/log/biin-acme/workspace \
  workspace-cert --outside-mainland
sudo bash deploy/cloud/renew-tls.sh dry-run workspace \
  /etc/biin-acme/workspace /var/lib/biin-acme/workspace /var/log/biin-acme/workspace \
  workspace-cert --outside-mainland
```

`check` 验证现有证书链、域名和有效期。首次接入时，如现有证书已过期，先按对应签发方式恢复服务。 `dry-run` 使用 Certbot staging 验证续期能力，且不将演练证书应用到网关。再在隔离实例演练应用、故障回滚和外部复验。

## 定时续期

部署本分支的辅助文件时，脚本放在 root 管理的 `/usr/local/sbin/biin-renew-tls`，模式 0755，`systemd/biin-cert-renew@.{service,timer}` 放在系统单元目录。将以下值填入 root 专属的 `/etc/biin-cert-renew/workspace.conf` 或 `hub.conf`，权限 0600。适用地区选项与原安装一致。

```ini
BIIN_CERT_CONFIG=/etc/biin-acme/workspace
BIIN_CERT_WORK=/var/lib/biin-acme/workspace
BIIN_CERT_LOGS=/var/log/biin-acme/workspace
BIIN_CERT_LINEAGE=workspace-cert
BIIN_CERT_REGION=--outside-mainland
```

预演通过且获得目标维护授权后，执行 `systemctl daemon-reload` 并启用对应的 `biin-cert-renew@workspace.timer` 或 `biin-cert-renew@hub.timer`，再用 `systemctl list-timers biin-cert-renew@*` 核对。启用持久定时器可能马上补跑。测试手动启动对应 service 时，也会按正式模式应用已经续签的证书。

续期只处理指定证书。指纹一致时不切换。获得更长有效期且通过域名、公信链和密钥校验的证书，才由该实例已安装的 `switch` 或 `hub-renew` 接手，保留 HTTPS 地址、签名根和管理域名。现有切换脚本会短暂重启对应 BIIN 应用及网关，管理员会话可能需要重新登录。健康检查失败由原脚本按现有配置回退。申请已成功但切换失败时，下一轮仍会比较已签发和正在使用的证书，可再次尝试应用。

监控对应 service 的退出状态、定时器下一次触发时间、线上实际证书到期日，并将失败接入运维告警。切换后从独立外部设备复核 TLS 证书日期和 [公网验收](STANDARD.md#4-公网验收) 项。线上仍使用旧证书时优先核对实例和回退状态，避免重复强制续签。
