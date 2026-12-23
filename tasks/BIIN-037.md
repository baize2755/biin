# BIIN-037 · 安卓首个正式签名包

04 移动端、05 发布、06 验收。分支 `ops/BIIN-037-mobile-packages`，基线 main 与 develop 均为 `70f6dfb147009af63766ce22f71aec5b773c8e2b`。柏泽指定仅安卓，由项目创建专用正式签名并通过 GitHub 主线交付，供外部 Gitee 与网站自动化读取。此次不执行 Gitee 同步、网站上传或线上服务操作。

## 范围与验收

- [固定清单](../dist/mobile/manifest.json) · [同步说明](../dist/mobile/README.md)。仅一份已签名的 Release APK，包名 `com.biin.workspace.android`，0.3.2（302），minSdk 26，targetSdk 35。完整性与签名身份分别校验。源码、界面、账务、接口和应用内操作均未改变。下载与旧测试版升级提示在分发说明维护。
- 首次正式签名与历史测试签名不同。旧测试版不能直接覆盖，避免丢失未同步资料。后续沿用同一证书并递增 versionCode。密钥及密码仅私下交付，禁止入库。证书 SHA-256 为 `1af5aadea46fe343a4e073a683816a383238640f7961545fc24ffb40fc2b3c11`。
- Gradle 8.11.1、Android Build Tools 35.0.0 离线执行 `:app:assembleRelease :app:lintRelease`。两次独立构建，包括从固定 Git 归档全新构建，未签名 APK 逐字节相同。Lint 0 错误，保留返回手势、兼容属性和 WebView 脚本三项既有警告。
- Release 变体 Robolectric 41 项、地址 36 项、日期 17 项均通过。通过 `zipalign`、`apksigner verify -Werr` 和 `aapt dump badging`，v2/v3 单一签名、不可调试、嵌入的共享脚本一致。已验证私密备份可复用，二次签名产物逐字节一致。最终 141009 字节，文件 SHA-256 为 `8bb0ad5ef9f8ace1316562cc3d682dd4af60d3b555b09172c3729232b5b2fc2d`。
- 未进行安卓真机安装、升级或网站回读。隔离验证接受本次 APK，拒绝过旧源码、错误 SDK、摘要不符、修改后重算摘要的损坏包、旧调试签名包、未签名包和证书记录不符共七类反例。上线回退可恢复原下载入口，已安装正式包的修复需使用更高版本号。
