# BIIN 多端版本发布规则

## 1. 统一源码，分组件发布

`biin` 仓库是唯一源码主线；工作室名、Logo、账号、服务器地址与账套均为独立实例配置，不为柏策、北双等成员长期分叉。公共协议/数据库升级须由总控评审，兼容性测试通过才合并。代码提交、发行标签、桌面安装器、工作台 OTA、生产部署分别记录，不可互相代替。

当前稳定源码标签为 `v3.6.0`。工作台版本以 `package.json` 和 `lib/ledger.mjs` 为准，桌面和移动端各自核对构建参数。标签固定代码版本，实际分发以经过验收的安装包、签名和发布清单为准。历史标签保持原指向，同一组件递增版本号。工作台 3.5.0 和桌面 3.5.2 的命令及清单仅用于追溯历史发行。

## 2. 发布流水线（现有手段与规划）

1. 总控批准需求、验收条件、影响范围、目标组件和版本。开发者在独立分支/worktree 从真实基线提交开始，不混入真实数据或运营密钥。共享改动依规范和接口兼容性协调。
2. 审查差异；锁定版本；按 `package.json`、业务版本 `lib/ledger.mjs` 与组件构建参数更新相应版本。运行 `npm ci --ignore-scripts`、`npm run build:workspace`、`npm run typecheck`、`npm test`。移除测试输出、私有连接、日志、业务数据库/附件、凭据和缓存；保留运行必需预构建、锁文件、第三方许可。
3. 质量工作线对实际目标系统及业务做独立验收，记录执行命令、退出码、日期、测试环境、源提交、未通过项。完整发布包必须从同一已验收提交生成；业务/客户端变更分别决定发布哪些包。先预览、内测后正式发布；没有测试的系统不能说已部署或可用。
4. 平台签名、公证、验收后计算最终产物 SHA-256 与大小，生成清单与校验单。检查提交/标签/附件实际回读。一切可回滚且生产授权单独取得。Gitee 同步另获授权后使用已核验的固定提交与对应发行资产；目前已有手动豆包交接方式，自动 CI/CD、自动复制发行附件是待实现规划，不默认已启用。

## 3. 现有构建入口（从干净项目根目录）

```sh
npm ci --ignore-scripts
npm run build:workspace
npm run typecheck
npm test
# 仅在业务服务版本已经更新且需要新工作台 OTA 时执行；输出路径须不存在
node tools/build-update.mjs ../Baice-3.5.0.bup
# 三端桌面负载准备，Python 3.11+，用全新输出目录
python install/fetch-runtimes.py ../runtime
python install/prepare.py ../payload --windows ../runtime/windows
```

上例 OTA 版本仅对应历史 3.5.0；已有同名包不能覆盖或重新冒充新版本。`fetch-runtimes.py` 按固定摘要下载官方 Node 运行时，构建前核对来源，不把私人配置混入 payload。

Windows 以 `install/pack-win/build.ps1` 构建 MSI；kind 分 `cloud`、`local`、`hub`，各产品在独立安装路径并可共存，示例：

```powershell
& .\install\pack-win\build.ps1 -Kind cloud -Payload ..\payload\cloud -Output ..\dist\Biin-Cloud-3.5.2-Windows-x64.msi -Version 3.5.2
```

3.5.2 产物实际中文文件名见其原发行清单；例名仅演示，发布时使用核验后的规定文件名。MSI 运行时准备、参数及验证见 `install/pack-win/README.md`；构建过程校验安装数据库与 CAB 解包哈希不等于安装运行验收。Windows 安装支持 10/11 x64；签名后再计算摘要。

macOS 13.5+ Intel/Apple 双架构，Python 3.11+；`install/pack-mac/README.md`：

```sh
python3 -B install/pack-mac/build.py --kind cloud --version 3.5.2 --source ../payload/cloud --runtime-dir ../runtime --output ../dist/Biin-Cloud-3.5.2-macOS.pkg
python3 -B install/pack-mac/verify.py ../dist/Biin-Cloud-3.5.2-macOS.pkg
```

同理 `--kind local`、`--kind hub`。非 Mac 交叉构建须提供适配的 LLVM 路径。正式公证版只在受控 Mac 上以有效 Developer ID 与 notarytool 凭据执行 `--apple-release`，需另行授权，签名/公证后用平台工具核验。当前 3.5.2 源码自述没有平台开发者签名，Mac 仍需真实设备验收；不能因为组件结构检查成功就宣称全平台通过、公证成功或让用户关闭系统保护。

## 4. 历史 3.5.2 发行附件与校验

| 类别 | 文件 | 版本 |
|---|---|---|
| 源码 | `biin-3.5.2-source.zip` | 3.5.2 发行；服务 3.5.0 |
| 工作台 OTA | `Baice-3.5.0.bup` | 3.5.0 |
| 云端客户端 | `独立工作台云端-3.5.2-Windows-x64.msi`、`独立工作台云端-3.5.2-macOS.pkg` | 3.5.2 |
| 本地客户端 | `独立工作台本地版-3.5.2-Windows-x64.msi`、`独立工作台本地版-3.5.2-macOS.pkg` | 3.5.2 |
| 管理客户端 | `柏应管理端-3.5.2-Windows-x64.msi`、`柏应管理端-3.5.2-macOS.pkg` | 3.5.2 |

原始清单有八个附件，字段 `kind/os/arch/file/size/sha256`，外加 `release-manifest.json` 与 `SHA256SUMS.txt`。原清单中的 `github_commit: null` 不是已经同步的证据。原清单摘要值保存于该发行的 `SHA256SUMS.txt`，新的正式发布必须重新计算，不拿旧摘要验证新的包。用独立可信来源核验清单的 SHA-256，再匹配全部文件大小与摘要。可执行：

```sh
node docs/doubao-release-352.mjs check /path/to/verified-release
```

工具只证明本地文件匹配清单，不证明远端仓库同步、安装成功或生产部署。发布回执记录完整源提交、标签、发行页、清单摘要、每项下载回读、测试/签名状态、访问条件、未验证项；任何缺失如实标记。若历史同名标签/附件已存在，完全相同则复用，有差异停止，不强推、移标签或覆盖。此时总包 `biin-3.5.2-Gitee.zip` 仅为交接用途，拆包后逐个附件核验；不直接用总包作发行附件。

## 5. OTA 与客户端分发边界

现有 `network/releases.mjs` 与《升级发布.md》支持超级管理员发布工作台 .bup（48 MiB）、桌面/手机文件（512 MiB）或限制类型的长期 HTTPS 链接，并签名发布信息。普通工作室仅获取各自允许的渠道，不获得柏应管理端专用下载。移动应用类型为鸿蒙 .hap/.app、Android .apk、iOS .ipa 或符合要求的官方 HTTPS 下载页；安卓正式签名 APK 从 [BIIN-037 同步清单](../dist/mobile/README.md) 读取，文件由 GitHub 主线交付。移动版真正分发须依平台签名/审核，iOS 优先合规的 App Store/TestFlight 路径。

工作台 OTA 发布前备份整个柏应 releases 与私钥，使用受控管理员；工作台「公司与设置 → 版本与升级」核实发布公钥指纹后自主升级。停写、加密备份、隔离预启动、切换、数据复验，视情况 `BAICE_DISABLE_OTA=1` 暂停在线升级。OTA 不更新中台服务、Node、桌面外壳或手机；已撤回不会删除已下载/安装版本，故障用更高兼容修复版本，并指导已升级成员。程序回退不等同于已写入数据回滚，须使用备份验证和业务核对。

必须区分：文件 SHA-256（内容完整）、TLS 叶证书 pin（网络服务器身份）、SSH 主机身份（私有管理传输）、柏应发布公钥指纹（OTA 信任）。私钥始终不分发、不提交到仓库。应用代码签名是独立校验，不由上述摘要代替。

## 6. GitHub → Gitee / 豆包 Work 交接

同步开发候选分支时，按 [豆包 Gitee 源码同步](Doubao-Gitee-Sync.md) 固定 GitHub 提交和 tree，只更新经授权的 Gitee 对应分支。源码同步 ZIP 可提供可读快照和单一源分支的 Git bundle，用于保留原提交。让伙伴选择产品、连接已有工作台或准备部署时，转发 [OPC 伙伴安装提示词](Doubao-Work.md)。正式安装包由发行回执指定。

GitHub 是主源码，Gitee 为经核验镜像；保留版权 `UNLICENSED`，不得假定可用任意开源许可证。采用已有 `docs/Doubao-Gitee-3.5.2.md`、`docs/Doubao-Work-3.5.2.md`、`docs/doubao-release-352.mjs`。给豆包的 Gitee 提示词必须由发行人填入可信总包摘要、清单原字节 SHA-256、实际核实的 GitHub 完整提交及签名/验证状态，并连同总包或真实可访附件。这不是仅靠 MD 的自动发布，也不能替代具有权限的 Gitee 插件。豆包回执须提供实测仓库、实际标签/完整提交、附件回读结果；再生成成员安装提示词，填写经验证的 Gitee 仓库、发行页、提交号、清单摘要。无权限或签名/附件缺失应停下说明；不冒充已经镜像或正式发布。

成员交互安装先询问工作室品牌、Logo、现有账套、目标 OS/架构、本地或云端、云端地区与备案、有效连接信息及管理员本人设置。不让成员领取平台运营密码/私钥，不将真实工作室信息硬编码进通用安装包。安装器以外的具体部署、备份及生产修改需独立授权。
