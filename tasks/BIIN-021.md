# BIIN-021｜普通 OPC 伙伴的 ChatGPT Work 部署交接

- 状态 Accepted，指执行稿与源码包已核验。伙伴的实际服务器由其本人授权后部署，待验收回执。工作线 02、05、06。
- [伙伴执行稿](https://github.com/baize2755/biin/blob/b8767dbfba9c855477a6f1dc7112397974e29767/deploy/cloud/ChatGPT-Work-OPC-Partner.md) 位于 `docs/BIIN-021-partner-gpt-deploy`。适用于伙伴私有 Linux 运行独立 OPC。包含连接能力确认、系统预检、既有数据保护、固定源码、两种 HTTPS 路径、本人私密首开、公网与本机验收、按需入网和备份回退。
- 固定运行基线 `3ef7e83b25cf4740be838f7b196699bca444331e`，Git tree `9880f9b9c29fd4a23c0beb30e6af0c69f70745eb`，工作台服务版本 3.5.0。选择该候选是因为包含标准部署规范，并已完成集成回归。东京工作台实地回执对应另外的 `1a4f2fb`。
- 可附 `BIIN-OPC-Server-3ef7e83.zip` 给无法在目标机访问 GitHub 的伙伴。SHA-256 `d521deed12434d54ac34f11876076192a2146d40c066df0d989f5b0281ef42b8`，解包回读 183 个文件与固定 Git blob 齐全且逐字节一致。源码包通过安全命名范围和安装脚本语法检查。
- 执行稿内 5 组 Bash 命令语法通过。Cloud 的 `tests/cloud-gateway.test.mjs` 与 `tests/first-owner-setup.test.mjs` 合计 **12/12** 通过，覆盖 TLS 隔离、工作台首次开通、刷新和重签。尚无伙伴服务器的实际执行结果。
