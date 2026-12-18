# 为现有柏应中台启用独立 HTTPS 管理入口

本指南适用于通过 `deploy/cloud/setup.sh hub-install` 部署、已绑定公信 HTTPS 签名域名的柏应中台服务 3.5.0。已有工作室继续使用原签名根地址。管理员从独立的 HTTPS 管理域名打开 `/admin/`，使用现有运营账号登录。维护使用原数据库 `/var/lib/biin-net/data`，沿用管理员、柏应号、协作记录和发布签名。

## 维护前核对

1. 由负责运维的人员核实发布包来源和 SHA-256。先在同类 Linux 和 systemd 环境用独立测试数据演练启用、失败恢复和回退。使用完整的预构建发行包，在可信的解压目录执行命令。
2. 核对运行的是标准 `biin-net.service` 和 `biin-net-edge.service`，程序在 `/opt/biin-net`，配置在 `/etc/biin-net`，应用仍仅监听 `127.0.0.1:8790`。原始 3.4.3 双服务、纯回环安装、反向代理改造或自定义 systemd 单元需单独评估。
3. 为管理域名配置独立的 DNS 主机名。签名域名和管理域名解析到该 HTTPS 网关，使用相同的端口及同一套公信证书和私钥。证书的 SAN 必须覆盖两个主机名，PEM 完整链应以叶证书开头。核对实际使用的 IP、端口、备案与接入要求。管理域名按管理员实际访问范围设置接入边界，本机回连不能验证外部 DNS、网络或访问限制。
4. 对整个 `/var/lib/biin-net`、`/etc/biin-net`、`/opt/biin-net` 和两个中台 systemd 单元做完整的加密异地备份，并验证能恢复。数据库、历史激活凭证、签名私钥和 TLS 私钥按敏感资料存放。为服务器 `/var/backups` 预留至少容纳一份同规模维护备份的空间，执行显式回退时还会保存一份当前状态。预先安排暂停协作写入和发布，维护期间也暂停通过 SSH 直接操作中台。

## 预检及启用

将示例管理域名和证书文件名替换为已核准的实际值。经核实服务器位于中国大陆以外时，可改用 `--outside-mainland`。

```bash
sudo bash deploy/cloud/upgrade-hub-admin.sh check \
  --admin-origin https://admin.example.org:9443 \
  --cert /etc/ssl/network/fullchain.pem --key /etc/ssl/network/privkey.pem \
  --icp-confirmed
```

预检读取现有运行配置和 SQLite 内的签名地址，核对它们一致，并检查现有入口与新证书。预检通过、异地备份验证及停写完成后，在维护窗口执行。

```bash
sudo bash deploy/cloud/upgrade-hub-admin.sh apply \
  --admin-origin https://admin.example.org:9443 \
  --cert /etc/ssl/network/fullchain.pem --key /etc/ssl/network/privkey.pem \
  --icp-confirmed --maintenance-confirmed
```

工具暂停中台及其中台网关，把停写后的数据与现有程序、证书、配置和单元保存到 root 专用的 `/var/backups/biin-net-admin.*`，并校验数据副本。它随后复用 `hub-renew` 启用管理域名，用同一数据库启动两项服务。普通工作室服务、DNS、安全组和防火墙由各自的管理流程维护。保留终端显示的本机备份目录。升级失败时工具会尝试恢复原程序和配置，并重新检查服务；若恢复检查失败，先隔离公网入口并在服务器核对日志和备份。自动恢复沿用实时数据目录。

## 验收及日常管理

```bash
sudo bash /opt/biin-net/setup.sh hub-status
```

1. 由现有管理员在授权终端访问 `https://admin.example.org:9443/admin/`，检查公信证书并使用原运营账号登录。核对成员、既有协作记录和发布签名指纹。普通工作室成员继续使用原工作台和原签名网络根地址。
2. 从代表实际工作室和授权管理员的外部网络验证两个域名。签名域名的 `/admin/` 应为 404，使用旧工作台验证原签名网络依然可连接。管理域名匿名访问 `/admin/state` 应为 401，并拒绝 `/v1/state`。证书、DNS 和业务连通同时通过后再恢复协作写入与发布。
3. 已有运营账号直接登录。若确实尚未设置首个运营账号，由负责人单独在私密交互终端运行 `sudo bash /opt/biin-net/setup.sh hub-entry`，按显示的入口完成开通。管理域名变化后，先前未使用的开通链接可能仍指向旧入口，请在新入口下重新领取。避免将完整链接或凭证交给部署助手或记录到工单。
4. 后续给同一对域名续签证书，用现有签名根地址运行 `hub-renew`。始终保持证书 SAN 同时覆盖两个主机名。

```bash
sudo bash /opt/biin-net/setup.sh hub-renew https://network.example.org:9443 \
  --admin-origin https://admin.example.org:9443 \
  --cert /etc/ssl/network/fullchain.pem --key /etc/ssl/network/privkey.pem \
  --icp-confirmed
```

## 回退至私有隧道管理

再次安排停写，核对旧签名域名证书仍可用，确认新版本期间已经写入的数据可由原发行版读取，再从可信发布目录执行。

```bash
sudo bash deploy/cloud/upgrade-hub-admin.sh rollback --maintenance-confirmed
```

回退前也会保存当前数据和配置副本。回退切回原程序、原证书和原配置，继续使用实时数据目录。签名网络根地址沿用原值，管理员通过原授权 SSH 隧道访问 `http://127.0.0.1:8790/admin/`。若首个运营账号仍未设置，回退后请由负责人重新运行 `hub-entry` 领取回环管理链接。公网管理域名的 DNS 与接入规则由运维另行回收。旧证书已过期、发现自定义部署或需要恢复历史数据时，应从隔离环境验证并制定专项恢复步骤，避免丢失启用后发生的业务写入。
