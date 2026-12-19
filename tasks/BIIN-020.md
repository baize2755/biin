# BIIN-020｜东京独立工作台与柏应中台证书续期交接

- 状态 In Progress。基线为 [BIIN-019](BIIN-019.md) 的 `3ef7e83b25cf4740be838f7b196699bca444331e`。独立交付分支 `ops/BIIN-020-tokyo-tls-handoff`，提交 `fc66d57bbc2ea71734f1dac0d47ad3e7a41342f1`。[ChatGPT Work 执行稿](https://github.com/baize2755/biin/blob/fc66d57bbc2ea71734f1dac0d47ad3e7a41342f1/deploy/cloud/ChatGPT-Work-Tokyo-TLS.md)
- 工作台历史记录为 Let's Encrypt 2027-03-18 到期，首装脚本确认使用独立 Certbot 目录和 standalone HTTP-01。此次 Cloud GET 健康接口返回 200，TLS 对端显示代理签发的证书。其到期日不能用于判断源站的当前到期日。直连 TLS 在 Cloud DNS 阶段未建立连接。
- 中台 [原始回执](BIIN-018-deployment-receipt.md) 确认 9443 独立网关有涵盖管理域和签名域的公信双 SAN 证书，签发时临时使用过 80。当前证书到期日和对应 Certbot lineage 验证器参数由已授权的终端从原机核对。
- 尝试访问 Let's Encrypt staging 目录时 Cloud 代理返回 403，当前环境没有目标主机的运维连接。没有从本 Cloud 发起实际证书 staging 申请，也没有启用线上定时器。已将两张证书的实际到期日、当前申请方式、各自 staging 和启用记录设为执行稿的交付证据。
- 通过两段命令 Bash 语法、两个续期模拟、六个 HTTPS 网关测试和两个升级回退测试，共 **10/10**。systemd 日历表达式可解析。准备使用已验证的原工具切换和保留旧配置，脚本使用相同证书时不触发重启。切换失败保留同一数据目录，核对按工作台和中台各自的原工具回退。无线上配置变更。
- 执行顺序为分别读取在用证书和 Certbot 配置、备份、实机 staging、逐实例启用定时器。优先用 DNS-01，以保持 80 的现状。每次验证和切换前后确认 443 Xray 运行状态。收到脱敏回执后更新实测 UTC 到期日、验证方式与定时器状态。
