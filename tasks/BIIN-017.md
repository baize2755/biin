# BIIN-017｜鸿蒙 0.3.2 ArkTS 构建回归修复

- 状态 Review。工作线 04 鸿蒙和 06 验证。基线为 [BIIN-016](BIIN-016.md) 的 `e3de17a837150bad10b2756e5d0a44a29aaa46d3`。候选分支 `fix/BIIN-017-harmony-arkts-build`，提交 `569ea950e1f1e07b77f80c8567cd31f00c53010e`，鸿蒙 Git tree `99776b1fbefd65793f0cf8233a03a1d08cc98e97`。[固定源码](https://github.com/baize2755/biin/commit/569ea950e1f1e07b77f80c8567cd31f00c53010e)
- 对比两个已校验旧 ZIP，报错的 `CloudClient.ets` 和 `LeadMaterials.ets` 在 0.3.0 与 0.3.1 中逐字节相同。0.3.1 修订未修改这两处代码。新版 `workspaceForm` 的回调返回值与 multipart 中间对象显式声明为 `http.MultiFormData`。线索材料持有自建 `ArrayBuffer`，分块写入其字节视图，上传传同一缓冲区。
- 外部报销成员改名 `createIntakeLink`，保留服务端 `create` 操作字。版本与升级使用现代 `UIContext.getHostContext()` 和 `UIContext.getRouter().back()`，沿用独立 `@Entry` 页面生命周期，使系统文件选择器短暂切到后台时不因 Index 导航卸载而取消保存。文件服务处理打开、写入、核对大小、关闭的异常，保留先发生的错误，部分写入先尝试清空并明确提示结果。[API 26 编码规范](https://github.com/baize2755/biin/blob/569ea950e1f1e07b77f80c8567cd31f00c53010e/mobile/harmony/ARKTS_API26.md)

## 回归与交付

- Cloud 根项目类型检查、373 项全量测试、339 项鸿蒙可移植回归以及 21 项鸿蒙模块与隔离 HTTPS 回归通过。旧固定提交可检出四项新增源码守卫，修复版通过。从 0.3.1 已交付 ZIP 取原始代码运行与构建报告直接对应的三项检查均触发失败，从 0.3.2 ZIP 重新解压后同样检查全部通过。更新文件保存回归覆盖大小读取、关闭异常及部分写入清理。
- `BIIN-HarmonyOS-0.3.2-API26-DevEco-Source.zip` 为 1,103,101 字节，SHA-256 `139c30a87b2339b7a19cdfc683d1f36e9fbee868036fe584a4fb50a28ca3ab88`。源码与固定 Git tree 逐字节一致，另含简明构建指引和经验证的德佟打印 HAR。包名 `com.biin.workspace`，versionCode `302`，API 26.0.0。
- Cloud 缺 DevEco、HarmonyOS API 26 SDK 和 Hvigor。完整 ArkTS 构建、签名试装及真机上传、保存、返回待官方环境复验。服务端、main、Gitee 与生产未变更。
