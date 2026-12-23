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
