# macOS 桌面安装包

适用于 macOS 13.5 及以上版本的 Apple 芯片和 Intel Mac。每份安装包包含原生菜单栏程序、两个架构的 Node.js 24.20.0、Node 许可文件和对应产品的负载。用户不需要安装 Node、Python 或 npm。

## 三个独立应用

| 构建参数 | 安装到应用程序 | 菜单栏 | 业务位置 |
| --- | --- | --- | --- |
| cloud | 独立工作台云端.app | 云端工作台 | 自己部署的云端工作台 |
| hub | 柏应管理端.app | 柏应 | 专用 HTTPS 柏应中台 |
| local | 独立工作台本地版.app | 本地工作台 | 当前用户的 ~/BiinLocal/Workspace |

打开应用后，系统默认浏览器显示工作台或首次设置页。关掉网页后应用仍在菜单栏运行，选择“打开工作台”可返回。云端版和管理端可通过“切换服务器…”更换连接。退出请使用菜单栏的“退出”。卸载程序不会清除用户目录的业务数据。更新前需先备份数据并退出正在运行的同名应用。

## 构建

在仓库根目录使用 Python 3.11 及更高版本，不加 `-O`。先按安装包构建说明生成三份独立的、无业务数据的负载，以下示例放在仓库外的 `../payload/`。请确保 `install/product.txt` 的内容与构建参数一致。安装程序会跳过根目录的 Windows 运行时，加入双架构 macOS 运行时。

```sh
version=3.5.2
python3 install/fetch-runtimes.py ../runtime
python3 install/prepare.py ../payload --version "$version"
python3 -B install/pack-mac/build.py --kind cloud --version "$version" --source ../payload/cloud --runtime-dir ../runtime --output "../dist/独立工作台云端-$version-macOS.pkg"
python3 -B install/pack-mac/build.py --kind hub --version "$version" --source ../payload/hub --runtime-dir ../runtime --output "../dist/柏应管理端-$version-macOS.pkg"
python3 -B install/pack-mac/build.py --kind local --version "$version" --source ../payload/local --runtime-dir ../runtime --output "../dist/独立工作台本地版-$version-macOS.pkg"
python3 -B install/pack-mac/verify.py ../dist/*.pkg
```

仅构建柏应管理端 3.5.3 候选包时，在运行时准备完成后执行以下命令。首位管理员在连接页粘贴私密的一次性开通链接。已有管理员使用中台 HTTPS 域名登录。

```sh
version=3.5.3
python3 install/prepare.py ../payload --kind hub --version "$version"
python3 -B install/pack-mac/build.py --kind hub --version "$version" --source ../payload/hub --runtime-dir ../runtime --output "../dist/柏应管理端-$version-macOS.pkg"
python3 -B install/pack-mac/verify.py "../dist/柏应管理端-$version-macOS.pkg"
```

在 macOS 上使用 Xcode 命令行工具。其他系统交叉构建时给每条 build.py 命令添加 `--llvm /path/to/llvm/bin`，该目录应有支持 arm64、x86_64 和 Mach-O 的 clang 与 ld64.lld。默认构建的是供内部验证的未签名组件包。每次构建会校验两个架构的运行时及许可文件、XAR 目录、BOM 清单、CPIO 负载、应用标识和运行权限。未完成 macOS 实机验收及发布者签名的产物不应作为正式公证版分发。

## 正式签名与公证

只在发行方控制的 Mac 上执行。使用钥匙串配置已获授权的 Developer ID Application 和 Developer ID Installer 两项身份，并用 notarytool 建立独立的公证凭据配置。在当前进程设置环境变量 `BIIN_APP_IDENTITY`、`BIIN_INSTALLER_IDENTITY`、`BIIN_NOTARY_PROFILE`，值分别为两个身份名称和钥匙串配置名称。不要将证书私钥、Apple ID 密码或令牌写入仓库。

给每条构建命令加上 `--apple-release` 并选用新的输出文件。此选项会签名内嵌运行时和应用，使用 productbuild 构建签名安装包，将安装包提交 Apple 公证，附加公证票据并校验 Gatekeeper。公证完成后再生成最终 SHA-256 和发行清单。此流程会向 Apple 上传整个安装包，请先检查不含任何私人配置或数据。正式包使用 pkgutil、stapler 和 spctl 验证，不能套用仅适用于内部组件包的 verify.py。可参考 [Apple 公证说明](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow)。

## 安装验收

在两种架构的干净 Mac 上分别验收。双击已签名并公证的安装包，核对开发者与发行清单后安装。从应用程序打开，逐项检查首次连接、登录、重新打开、切换服务器和退出。测试本地版断网启动、重启后数据保留及恢复演练。确认菜单栏应用退出后不会残留工作台进程。如果系统阻止安装，请向发布者索取通过签名、公证和测试的版本，保留系统安全设置。
