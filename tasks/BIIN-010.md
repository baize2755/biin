# BIIN-010｜OPC Android 与 iOS 客户端

- 状态为 Blocked，卡点为两平台的原生运行验收。候选源码保存在工作树并已交付源码包。保留 GitHub 源码提交门槛。
- 04 移动端主责，02 工作台、05 发布与 06 验证协同。以鸿蒙 0.2.0 草稿 PR #3 的 `bb5d3fd524588e583b551457b025cc3890124ee2` 为功能和源码基线。[鸿蒙候选](https://github.com/baize2755/biin/pull/3)
- 本次移动研发号为 0.1.0。原生客户端及共用导航在 `mobile/android`、`mobile/ios`、`mobile/shared`。本地 Android 基线提交 `db38b3550dd807572048b6ebc3eb33cd2d3681a6`，包含两端的共用服务验证。双端候选快照提交 `457d1e88833b4d79ccdb994939bc4aeef2edbc5b`。

## 功能及设计

- Android/iOS 原生连接界面及总览、项目、流水、往来、我的五入口。复用鸿蒙靛蓝设计、原生系统控件和可访问标签。iOS 的 SwiftUI 选项卡、导航栏和工具栏在 iOS 26 上采用系统 Liquid Glass，较早支持的系统采用平台常规样式。
- 两端使用同一 OPC HTTPS 工作台和账号权限。通过系统信任及登录入口校验后记录域名。只用现有服务端读写规则、账套、附件、AI 和协作权限。共用导航调用经过权限过滤的 OPC 控件，表单未结束时保护切页，AI 队列入口只打开队列。
- 文件通过系统选择器、当前工作台认可的下载与系统预览或保存。文档打印接系统框架。iOS 支持可选设备锁。iOS 企业官网独立预览由 Safari 承载。鸿蒙的独立离线快照、持久离线草稿和德佟标签设备直打仍待两平台适配。厂商此前指定的 Android/iOS ZIP 下载被 Cloud 代理拒绝，接口与许可未就绪。

## Cloud 验收

- 在隔离 OPC HTTPS 与合成账号下，Chromium 共用流程 **10 项通过，0 失败、0 跳过**，包括 24 个入口在窄手机和平板两种视口的 48 个组合。实测登录、线索编辑和写回、增项关联已签合同并检查金额、报销、票据原件、云盘上传下载、AI 队列及协作邀请。低权账号的财务、协作和云盘访问按服务端权限阻断。
- 类型检查通过，根测试 **364 项通过**，既有 **6 个浏览器流程通过**。鸿蒙可移植回归 **307 项通过**，真 HTTPS 连接与服务契约 **9 项通过**。此次移动应用开发未改变工作台后端、财务规则或生产数据。
- Android 使用 JDK 21、Gradle 8.11.1、官方 API 35 SDK 执行 `:app:assembleDebug :app:lintDebug` 成功，lint 0 错误。JVM 工作台地址与导航规则 **36 项通过**。调试 APK 经 `apksigner` 验证 APK Signature Scheme v2。
- Cloud 的 API 35 AOSP 模拟器以 CPU 软件模拟运行。调试 APK 经 ADB 安装返回成功，包管理器识别应用和 Launcher Activity。系统首次启动期间 watchdog 两次重启 system_server，Android 用户未完成解锁，无法启动 Activity。现有 AVD 以多核软件模拟重试后，仍无法等待到 `sys.boot_completed=1`。原生连接、文件、打印和认证流程需要硬件加速模拟器或 Android 真机复验。
- iOS 在 Cloud 的 Swift 6.2.4 中通过 Swift 语法、**41 项** Foundation 地址与来源校验、Xcode 工程与 scheme 引用、资源和隐私清单检查。当前 Cloud 为 Linux，无 Apple SDK 或 iOS 模拟器，Xcode 编译与应用启动待 Mac 实测。正式签名需要发行方 Apple Developer Team；Android 正式签名使用发行方的长期密钥。

## 候选交付与发布边界

- Android 调试 APK SHA-256 `696e63f380af0581ff5cc6e74b07c82ecaff0065f552c3af52f6a32d7be850e4`。
- 双端完整源码 ZIP SHA-256 `46cb75591adf1f68ae0f81bbde2e1030d115b1f44592d19a25eabb59c1da8d01`，来自 `457d1e8`。可在根目录读取 `mobile/README.md`，在 Mac 打开 `mobile/ios/Biin.xcodeproj`。保留 `mobile/shared/workspace.js` 与两个项目的相对路径。
- 移动端源码提交保留在本地任务工作树，本轮 GitHub 更新范围为此工单与项目状态。先在具体平台完成运行验收，再提交对应候选分支。正式签名、商店提交、生产部署、Gitee 同步及主分支合并另行处理。
