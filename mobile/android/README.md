# 柏应工作台 · Android 0.2.0（200）

Android 客户端使用平台原生连接页面、五个导航入口和工作台快捷操作，通过 WebView 打开当前工作室的实际 OPC 页面。应用 ID 为 `com.biin.workspace.android`，最低 Android 8.0（API 26），使用 Android SDK 35 构建。应用内的登录、财务、云盘和协作使用该工作室的服务。「我的」包含[项目合伙与预算、企业查询、企业核验与服务来源](../README.md#项目合伙与企业查询)等快捷入口。

## 构建与测试

在 Android Studio 打开本目录，准备 Android SDK Platform 35、AGP 8.9.2、Gradle 8.11.1 和 JDK 17 或 21。保留同一源码树中的 `mobile/shared/workspace.js`，构建会把它作为应用资源。用已安装的 Gradle 可从本目录运行：

```sh
gradle :app:assembleDebug :app:lintDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell am start -W -n com.biin.workspace.android/.MainActivity
```

APK 使用调试签名。先打开应用确认图标、空地址提示、无效地址拦截和系统返回。再使用隔离工作室的系统可信 HTTPS 域名连接，以合成账号验证登录、总览与项目、记账草稿保护、文件选择器、下载到本机及系统打印预览。重新启动核对已验证地址仍可用。换工作室后验证旧会话已结束。浅色、深色、横屏、大字号、系统键盘和手势区分别走查。

客户端验证服务器证书与登录入口后记住工作室地址。支持权限范围内的系统文件选择、附件保存、现有 Web 导出和系统文档打印。跨平台服务回归见 `mobile/tests/workbench-browser.test.mjs`。工作台需要联网，鸿蒙离线账套和德佟标签打印需要单独进行 Android 适配和设备验收。

## 发行签名

在 Android Studio 中使用「Generate Signed Bundle / APK」，选定发行应用 ID、递增版本号，并使用发行方持有的正式密钥。仅设备内测使用调试签名。同一个应用 ID 的不同签名不能直接覆盖安装。正式密钥和密码保存在发行方受控位置，多次发布沿用相应的更新签名。
