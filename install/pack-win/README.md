# Windows x64 安装包

安装器是 Windows Installer 的单文件 MSI。使用者双击安装即可，无需额外安装 Node、PowerShell 模块或运行命令。支持 Windows 10 / 11 x64，托盘程序依赖 .NET Framework 4.8。普通用户可安装在自己的账户下。

| 产品 | 构建参数 | 安装目录（当前用户的 LocalAppData 下） |
| --- | --- | --- |
| 独立工作台云端 | cloud | Programs\BiinCloud |
| 柏应管理端 | hub | Programs\BiinHub |
| 独立工作台本地版 | local | Programs\BiinLocal |

安装完成后请通过桌面或开始菜单打开。关闭浏览器后，服务继续运行。再次启动或双击托盘图标会打开正在运行的应用。云端和中台用户可以右击托盘图标选择“切换服务器”。退出、升级或卸载前，请先保存编辑内容，再右击托盘图标选择“退出”。

通过 Windows 设置中的“应用”卸载。卸载只移除程序、安装标记及快捷方式。工作室资料和连接设置必须放在应用安装目录之外。

## 构建

在仓库根目录使用 Windows PowerShell 5.1 或 PowerShell 7，准备一个只包含对应产品所需运行文件的目录。将已核对 SHA-256 的 Windows x64 Node 24 发行版中的 node.exe 和 LICENSE 放在运行目录顶层，将 LICENSE 命名为 LICENSE-node.txt。确认目录包含 install/launch.cjs，并且 install/product.txt 里的产品标识与 -Kind 一致。不要混入账套、真实配置或用户文件。将已确认的桌面发行版本设为 `$version`，然后运行云端构建示例。

```powershell
& .\install\pack-win\build.ps1 -Kind cloud -Payload .\staging\cloud -Output ".\release\独立工作台云端-$version-Windows-x64.msi" -Version $version
```

柏应管理端 3.5.3 候选包使用独立的 `hub` 负载。先用 `install/fetch-runtimes.py` 准备经过校验的 Node 运行时，再在 Windows x64 构建机运行以下命令。普通连接使用中台 HTTPS 域名。首位管理员在连接页粘贴私密的一次性开通链接。

```powershell
$version='3.5.3'
python install/prepare.py ../payload --kind hub --windows ../runtime/windows --version $version
& .\install\pack-win\build.ps1 -Kind hub -Payload ..\payload\hub -Output "..\dist\柏应管理端-$version-Windows-x64.msi" -Version $version
```

- 版本号使用三段十进制数。按产品区分升级标识，每次发布递增版本号。三个产品可以共存。
- 输出路径不能指向已有文件或位于运行目录内部。独立工作台默认使用 `build/baice-icon.png`，柏应管理端默认使用 `build/hub-icon.png`。可使用 `-IconPath` 指定图标。桌面和开始菜单快捷方式使用 `Biin.exe` 内嵌的图标，Windows 已安装应用列表使用 MSI 内的产品图标。
- 构建时验证安装数据库及快捷方式目标，读回内嵌 CAB 并解压逐文件核对 SHA-256，通过只读 Windows Installer 句柄检查运行条件、安装目录及空间核算。不在构建机注册产品。
- 首次发布与更新发布都需在干净的目标设备完成安装、启动、退出、跨版本更新和卸载回归。发布方可在分发前用自己的代码签名证书签署 MSI，随后重新计算对外发布的文件哈希。未提供签名时，Windows 可能显示未知发布者提示。

## 托盘和启动脚本

运行时工作目录为安装目录，进程接收环境变量 `BIIN_TRAY=1`。启动脚本负责第一次打开应用界面，持续读取标准输入，以换行分隔命令。`open` 打开工作界面，`settings` 进入连接设置，`quit` 或输入管道关闭时完成收尾并退出。不会把子进程日志写入硬盘。
