# Android LPAPI 打印库离线准备

本次只在开发机暂存厂商 JAR。应用没有链接这份库，APK 不含它，打印、蓝牙连接和设备兼容性仍需单独接入并实测。脚本不联网、不运行厂商代码、不添加权限，也不修改 Gradle。

## 重新准备

1. 从[厂商 SDK 下载页](https://www.detonger.com/sdk/list)取得 [Android SDK 原始 ZIP](https://dtcloud.d6688.cn/File/Zip/350/350198AC61F518F6943BA4F73C41A76D.zip)，保留原压缩包。
2. 在 `mobile/android` 目录执行以下命令，将引号中的路径替换为实际位置。

   ```sh
   python3 prepare_printer_sdk.py "/path/to/Android-SDK.zip"
   ```

3. 看到“已校验并暂存”后，可在 `vendor/LPAPI/LPAPI-2026-10-21-R.jar` 找到本地副本。该目录已加入 Git 忽略规则。切换开发机后重新准备，无需把文件放入 `app/libs`。

## 验证范围

脚本只读取压缩包根目录和 `Demo/LPAPIDemo/libs/` 中名为 `LPAPI-2026-10-21-R.jar` 的两个条目。两份 JAR 均为 440916 字节，逐字节一致。脚本会核对大小和 SHA-256，仅将根目录版本保存到上述路径。重复执行会复用相同文件。如版本不同、条目重复、目标为符号链接或本地文件不同，脚本会停止并保留原文件。

| 文件 | SHA-256 |
| --- | --- |
| 原始 ZIP，供手动核对 | `116bc546447d4cb2e923744e7d114d126603f81a85d9736656606b3c6810fddf` |
| 根目录 JAR 与 Demo JAR | `39c7b7eddfea8035e5cc3e12875e946dc99a73ffb02eb3222da1c46e0c078b5a` |

使用 JDK 的 `javap -public` 静态查看了 `com.dothantech.lpapi.LPAPI` 及其 `Factory` 类，确认提供示例所需的以下公开方法。

```java
LPAPI.Factory.createInstance()
openPrinter(String)
startJob(double, double, int)
drawTextRegular(String, double, double, double, double, double, int)
commitJob()
```

这些检查仅覆盖本地文件一致性和方法签名。升级厂商版本时，需重新核对来源、方法及摘要。
