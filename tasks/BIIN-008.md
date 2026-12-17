# BIIN-008｜Windows 3.5.2 两款安装包验收

- 状态为 Blocked。源码、隔离启动页与登录已核对，待取得两份发行 MSI 和 Windows 真机回执。
- 日期为 2026-12-18（UTC+8）。03 桌面端主责，02 工作台、01 运营中台、05 发布及 06 QA 协同。
- 源码基线为草稿 PR #1 的 `b37fb2e10e870e433b569d7b8c7a6ed69d55b059`。Windows 包装、启动、连接及默认图标文件与 GitHub 的 3.5.2 归档源码 `7ad56c4e6cddfa83319e2c9a274e747ad3bad7c5` 一致。
- 验收记录由 `docs/BIIN-008-windows-audit` 维护，同步到 `chore/biin-cloud-handoff`。

## 发行件来源

目标文件为 `独立工作台云端-3.5.2-Windows-x64.msi` 和 `柏应管理端-3.5.2-Windows-x64.msi`。用户提供的 3.5.2 发行记录指向 Gitee 提交 `039361f038a97dd44427cc52f7975107dcdeb7cb`，记载发行清单 SHA-256 为 `2e35257c676749e16cfce055746bc90a86b2c13b0d2d68df46bed1e252537dd5`；清单与 MSI 原件需取回后重新核验。[Gitee 发行页](https://gitee.com/little-black-lt/biin/releases/tag/v3.5.2)

GitHub 有 Windows 源码和 MSI 构建脚本。已查询 `baize2755/biin` 的 Releases、标签、Actions 产物和仓库对象，未发现 3.5.2 的实际 MSI 或发行清单。Gitee 发行页请求在 Cloud HTTPS 代理处返回 CONNECT 403。当前检查依据为源码及合成环境。[GitHub Releases](https://github.com/baize2755/biin/releases)

## 品牌与登录

| 检查项 | 独立工作台云端 | 柏应管理端 |
| --- | --- | --- |
| Windows 包装 | `cloud` 类型。独立安装目录 `BiinCloud`，蓝色树形图标 | `hub` 类型。独立安装目录 `BiinHub`，绿色三道斜线图标 |
| 启动及账号 | 连接自己的独立 OPC 工作台，使用该工作室原账号。自签 IPv4 内测接入使用独立核验的证书指纹 | 标准部署先建立经授权的 SSH 私有隧道。客户端选「使用已建立的本机私有隧道」，经 `http://127.0.0.1:8790/admin/` 进入并使用运营账号 |
| 域名与备案 | 中国大陆对公网提供服务时，按接入商完成备案和接入。配置域名 DNS、可信 HTTPS 证书及工作台网关，沿用现有服务和账套。Windows 托盘选择「切换服务器」后再次用原账号登录 | 私有隧道和运营账号可独立验收。柏应对外协作 API 的域名及备案情况单独核对。标准公网网关没有 `/admin/` 入口 |

两款包装源码分别引用对应的 512 × 512 图标，构建时嵌入 `Biin.exe`。桌面与开始菜单快捷方式指向对应的启动器，托盘据此取图。MSI 快捷方式同时显式指定 `Product.ico`。实际 Windows 上应核对 `.lnk`、托盘和 Edge 应用窗口的图标，Windows 任务栏会受到系统和浏览器窗口承载方式影响。[Windows 构建脚本](https://github.com/baize2755/biin/blob/b37fb2e10e870e433b569d7b8c7a6ed69d55b059/install/pack-win/build.ps1) · [Microsoft Icon 表](https://learn.microsoft.com/en-us/windows/win32/msi/icon-table)

连接页面走查发现柏应的输入占位文字仍沿用工作台的 HTTPS 提示，本机隧道按钮及预填 `http://127.0.0.1:8790/admin/` 正常。OPC 网页登录页顶部还有旧图案，与当前蓝色树形图标不一致。Windows MSI 版本身份、签名和实际快捷方式显示须验收发行原件。

## 已执行验证

| 检查 | 结果 |
| --- | --- |
| Linux 准备 Windows 待打包目录 | 分别核对云端、本地、柏应三种产品标记和图标字节 |
| 桌面连接、固定 IPv4 证书、HTTPS 网关及中台相关用例 | 合成环境 20 项通过，含官方登录入口、工作台首次激活与已有账号路径、原有会话清理、权限及网关路由 |
| 工作台从 IP 切换至 HTTPS 域名 | 在隔离环境用真实桌面连接代码，从自签 IP 切到可信测试域名。错误主机名被拒绝，使用原账号重新登录后读到相同账号 ID、项目记录和账套修订号。演练采用同一数据目录，未执行实际部署切换 |
| Chromium 隔离启动和中台登录 | 三种桌面连接或启动页面均打开。柏应通过首次激活、常规登录、退出及重新登录，验证进入管理页面 |
| 发行 MSI 和 Windows 安装 | 待取得实际文件及 Windows 环境。应对照发行清单核验单包 SHA-256、签名和 ICO 资源，在 Windows x64 复验并存及首次启动 |

本次交付范围为验收记录。域名切换及备案后的实网验证需在部署侧确认。[工作台域名切换](../deploy/cloud/README.md#工作台从-ip-切换到域名) · [柏应运营中台](../docs/柏应运营中台.md)
