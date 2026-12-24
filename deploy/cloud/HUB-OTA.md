# 柏应运营中台自助升级

首版中台应用为 3.6.1。3.6.2 支持同一协作域名的旧端口。3.6.3 将工作台更新分片减至 512 KiB，已发的工作台更新包可继续使用。已有 443 兼容反代、9443 主入口或临时修复时，请先按[双入口升级说明](../../docs/BIIN-045-HUB.md)核对。版本号在 `network/hub-update.mjs` 独立维护。工作台的版本、发布文件及签名独立维护。只有运营主管理员可使用此入口。中台无权启动 shell、安装系统服务或写程序目录。

## 3.6.4 企业服务核验

先以受信的本版源文件运行在线检查，再核对工作台自身授权。检查脚本独立于中台应用包，用未注册的临时身份探测各协作入口的 POST /v1/providers。仅发 grants，核对成员鉴权拒绝，不会查询企业或启动模型。配置检查参数 --config-only 不访问网络。若该路径单独失败，请检查独立网关与外部代理是否均放行原路径、原 Host 和 HTTPS 转发信息。应用包不更新两者。

中台主管理员核对服务凭据可读性、工作室授权、场景和当日用量。工作台主账号到公司与设置的企业核验与服务来源，查看中台授权。仅当身份待恢复且已核对当前中台与柏应号，才确认恢复。不要先解除连接。凭据可读无法证明服务商开通状态、出口网络、余额或白名单。

## 首次启用

适用于标准 Linux systemd 双域部署，应用位于 `/opt/biin-net/app`，运行身份为 `biin-net`。操作前核对现有服务、域名、DNS、证书、数据目录、独立备份与恢复能力、可用磁盘空间。需要 Node 24.20 或更高的 24.x、GNU tar、Python 3、flock、curl 及支持原子目录交换的本地 Linux 文件系统。只在经复核的可信发行目录运行。不得将代码直接检出到现有程序或数据目录。

```bash
sudo /opt/biin-net/node deploy/cloud/check-hub-invites.mjs --config-only
sudo bash deploy/cloud/bootstrap-hub.sh
sudo /opt/biin-net/node deploy/cloud/check-hub-invites.mjs
```

预检返回 0 使用以上普通流程。仅在返回 2、已确认是原中台、HTTPS 签名根可用且管理地址独立时，使用 `sudo bash deploy/cloud/bootstrap-hub.sh --bind-local` 替代上面的首次升级命令。首次升级会停写、保存冷备并校验，只覆盖中台清单中的 24 个应用文件，切换后检查公网实例是否一致。只在本机升级的场景临时使用 `BAOYING_BIND_LOCAL=1`，完成后移除并重启核对。失败时尝试恢复原程序，保留数据和备份。不得自动覆盖其他公网身份。单域、纯本机、容器、自定义代理等环境应先分析实际拓扑并采用匹配方案。

平台所有者应独立保管签发私钥。将已核实哈希的专用公钥存于代码目录之外。本例假设公钥为 `/root/biin-hub-public.pem`。确认健康后再运行以下命令。

```bash
sudo bash deploy/cloud/install-hub-updater.sh /root/biin-hub-public.pem
sudo systemctl restart biin-net.service
sudo systemctl restart biin-net-edge.service
sudo systemctl is-active biin-net-updater.timer
sudo systemctl start biin-net-updater.service
sudo /opt/biin-net/node deploy/cloud/check-hub-invites.mjs
```

确认更新程序的心跳有效，主管理员在「版本发布 → 中台自身升级」看到正确版本。仅在首次使用时安装。已有配置、密钥或自定义服务覆盖项会停止自动安装，需先核实来源。独立更新器和公钥不能通过上传包更换。

## 已有代理的部署

升级前核对独立更新器的 standardServices 检查。既有标准部署中，中台服务的 DropInPaths 仅允许 biin-updates.conf，edge 为空。若另有依赖配置，先确认其来源、内容及维护授权。单纯的代理 Wants 依赖可使用 systemd 的 [.wants/ 目录](https://www.freedesktop.org/software/systemd/man/latest/systemd.unit.html)配置。保留依赖关系和代理的退出状态配置，未知差异先停止。不得放宽更新器检查。新应用包不会替换独立更新器。

## 以后签发中台包

只从已审查的固定提交离线构建，先递增独立中台版本，测试升级和回退。仅支持与前一版数据兼容的程序更新。需要迁移数据库、变更服务单元、更新网关、修改证书或增减文件清单的版本需另行计划。不允许在服务器、仓库或聊天里保存私钥和口令。

```bash
# 专用密钥仅在全新、独立的发行环境生成一次。已有签名备份时跳过。
node tools/build-hub-update.mjs keygen /offline/new-keys
# 示例版本号以实际发行版本为准。使用明文私钥时省略最后的口令文件路径。
node tools/build-hub-update.mjs build /offline/issuer.pem /offline/BIIN-3.6.3.biinhub "本次更新说明" /offline/passphrase.txt
node tools/build-hub-update.mjs verify /offline/hub-update-public.pem /offline/BIIN-3.6.3.biinhub 3.6.2
```

验签第二个版本参数为实际正在运行的旧版本。公钥 PEM 文件摘要与升级包 SHA-256 不同。使用 Ed25519 独立签名，单文件上限 24 MiB。固定清单不接受脚本路径、目录、符号链接和归档解压指令。在线操作参阅[使用说明](../../docs/柏应运营中台.md)。

## 运行与恢复

- 主管理员先预览，确认时再次核对当前会话、权限、CSRF、版本、签名与摘要。独立更新器约每 20 秒接收请求，使用与应用分离的验证器和公钥复验。共用部署锁，停止中台及网关后备份并逐项比较，原子交换应用目录，检查两个服务、版本、协作及管理接口的访问隔离。
- 首次升级备份保存在 `/var/backups/biin-net-bootstrap.*/hub.tar`，原程序在 `/opt/biin-net/.bootstrap.*/previous`。日常 OTA 停写备份位于 `/var/backups/biin-net-updates/<任务编号>/biin-net.tar`，原程序保留在 `/opt/biin-net/.ota/<任务编号>/app`。均为本机私有文件，另行加密异地备份，核对恢复能力并定期检查空间。程序保留副本不会自动清除。
- 新版启动检查失败时尝试回切程序。主机中断后根据事务记录恢复，保留当前业务数据，不自动将旧数据库覆盖到现场。若 `/var/lib/biin-net-updates/private/blocked` 存在，暂停后续升级，核对原目录、事务记录、服务、版本和备份后人工恢复。不要直接删标记重试。
