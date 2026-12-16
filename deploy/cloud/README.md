# 3.4.3 云端登录扩展

该目录适用于已用 deploy/linux-first-install.sh 安装的独立工作台。只向外提供柏策，不开放柏应管理页、内部摘要和程序原始端口。提供的是部署源文件，尚未包含任何已配置的服务器、证书或登录信息。

- 先验证旧版可用并停写，备份整个工作台数据目录、原程序和服务配置。将原程序复制到隔离的新目录，运行 node configure.mjs /绝对路径/新目录。此步骤只对匹配的 3.4.3 服务和登录页生效。保留旧目录以便回滚。
- 新实例继续使用原来的 LEDGER_DATA_DIR、端口与服务身份。通过服务环境设置 BAICE_PUBLIC_ORIGIN 为完整 HTTPS 根地址，无结尾斜杠。旧的回环管理入口保留，原始端口不得对公网开放。
- front.mjs 使用 Node 24 的标准库。作为独立低权限服务管理，工作目录只包含服务脚本、tls.crt、tls.key。密钥留在服务器上，严禁提交。服务使用相同的 BAICE_PUBLIC_ORIGIN，BIIN_UPSTREAM_PORT 默认 8787。BIIN_TLS_LISTEN 默认仅回环，管理员确认后设置监听地址。低位端口只授予监听所需的 CAP_NET_BIND_SERVICE。只在已获授权的网络中发布。
- windows 是专用客户端的 Electron 主进程。将 trust.cjs 内的示例 IP 和全零摘要替换成自己的 HTTPS IP 地址与经独立渠道核对的叶证书 SHA-256 小写十六进制指纹。该模式仅适用于自签且具备相符 IP SAN 和 serverAuth 的有效证书。更换证书须同步更新客户端。采用正式域名和公信证书时，改用常规 Chromium 证书链及域名验证。不要关闭验证或安装不必要的系统根证书。
- 将 build/baice-icon.png 复制为 windows/icon.png，在可信 Windows Electron 运行时的 resources/app 中放置 windows 目录里的文件。不要复制旧工作台的数据库、私钥或登录缓存。客户端以独立内存会话加载工作台。外部客户的门户、日历及其他浏览器分享应使用已配置公信证书的正式域名。
- 上线后分别检查 HTTPS 服务、未登录访问拒绝、两个独立会话的写入与读取、自启状态及备份。启用本扩展后请在每次服务器代码升级前复核入口及登录配置。

## 生成 Windows x64 单文件启动程序

1. 准备独立的 Windows x64 Electron 发行目录（本版验证使用 45.2.1），保留运行库、许可证和所需语言包。将 Electron 可执行文件命名为 `柏策.exe`，将上文配置过的客户端代码与图标放入 `resources/app`。使用干净的构建目录，切勿从业务数据目录打包。
2. 将发行目录的**内容**压缩为 ZIP，确保根目录直接含有 `柏策.exe` 和 `resources/app/package.json`。请保留中文路径的 UTF-8 编码。准备 Windows ICO 图标文件。
3. 在本目录使用 Windows PowerShell 和 .NET Framework 4.8 构建。示例命令为 `.\sfx\build.ps1 -ZipPath .\client.zip -OutputPath .\BaiceCloud.exe -IconPath .\client.ico -VerifyOnly`。此选项构建后校验嵌入文件，不启动工作台。签名由发布方另行处理。
4. 在普通用户桌面运行生成的程序。启动器核验嵌入的 ZIP 和各文件哈希，将运行时按包摘要存放在当前用户的 LocalAppData 下。启动器只启动客户端，数据与附件均留在服务端。使用者自己选择下载或导出的文件会保存在电脑上。
5. 确认客户端能显示 HTTPS 登录页面。遇到错误可提供连接诊断码，请勿在故障报告中粘贴凭据或业务内容。证书指纹或有效期校验失败应检查部署配置，不要关闭证书校验。
