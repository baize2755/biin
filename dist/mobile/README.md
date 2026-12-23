# 柏应工作台 · 安卓分发

**自动化固定读取仓库根目录下的 `dist/mobile/manifest.json`。** 在同一次检出的 main 提交中，选 `artifacts` 里唯一的 `platform=android` 项。`path` 相对于仓库根目录，指向完整的 Release APK。已用柏应安卓专用证书签名，请原样同步，不要重新签名或解包重压。

## 给网站上传流程

1. 记录本次 main 的提交号，从 Gitee 回读同一提交。`sourceCommit` 是构建应用时使用的源码提交，安装包在后续提交加入。对照 `sourceTrees` 核实安卓和共享代码仍然匹配。
2. 使用清单的 `path`、`size`、`sha256` 核对文件。只接受 `com.biin.workspace.android`、`release` 及已签名的包。首次分发时从受信任的证书副本独立核对证书指纹，后续保持固定。缺包、来源变化或验证失败时保留旧下载，不要回落到历史文件。
3. 只对更高的 `versionCode` 更新下载。同号同摘要跳过，同号不同摘要或版本倒退则停下核对。上传到新版本路径，回读并复核文件大小和 SHA-256 后再切换网站链接。只向下载区提供 APK。
4. 官网如有旧测试版用户，请提示他们先确认草稿等本机内容已保存。首次正式签名无法覆盖旧调试签名。不要自动卸载或清空旧应用。以后安卓升级沿用本次正式签名并递增版本号。

在有 Git、Python 3、JDK 和 Android SDK Build Tools 35.0.0 的干净仓库执行，确保 `apksigner` 与 `aapt` 已在 PATH 中。第二条命令成功时只输出可上传的 APK 路径。

```sh
sha256sum -c dist/mobile/SHA256SUMS.txt
python3 dist/mobile/verify.py
```

[签名与版本记录](../../tasks/BIIN-037.md) · [Android 应用签名说明](https://developer.android.com/studio/publish/app-signing?hl=zh-cn)

## 自动更新

[Android release](https://github.com/baize2755/biin/actions/workflows/android-release.yml) 在 main 推送后核对两个源码目录。没有变化时保留已有包。安卓或共享代码变化时会测试并构建 Release、核对首次发行证书、签名及回读，再将新 APK 和清单一起推回 main。每个版本只保留当前文件，旧文件可从原 Git 提交取回。外部同步应在清单更新后读取同一提交里的安装包，避开仍在编译的源码提交。

- 首次由仓库所有者在 GitHub 环境 `biin-android-release` 中只允许分支 `main`，设置 `BIIN_ANDROID_KEYSTORE_BASE64` 与 `BIIN_ANDROID_STORE_PASSWORD`。两项均使用 Environment secrets。根据本地配置向导操作。不要用普通变量或把原件放在仓库中。请独立保存两份原始备份，并限制主线与发布工作流的修改权限。
- 在 Actions 选择 `Run workflow → main → check`，查看 `sign` 步骤核对原证书的结果。该模式不发布。首次设置前漏发或遇到构建、推送失败时，修复后选择 `release` 重新检查当前主线。签名缺失、证书不符或测试失败会保留上一个可用下载。
- 若版本号和构建号都未改动，自动递增末位和构建号。例如 0.3.2（302）到 0.3.3（303）。也可在 `mobile/android/app/build.gradle` 同时指定两个更高的值。禁止回退，更新单个值会报错。自动写回使用普通快进，develop 与 main 原来一致时一并更新。
- [GitHub 环境配置](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments) · [工作流令牌](https://docs.github.com/en/actions/concepts/security/github_token)。由工作流令牌写回的推送通常不会再次触发同仓库的 push 工作流。Gitee 如依赖这种触发方式，应改为从外部检查清单或在发布成功后接续。
