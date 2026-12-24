# 鸿蒙 API 26 编码与构建

本工程使用商业 HarmonyOS Stage 模型。[工程配置](build-profile.json5) 的 `runtimeOS` 为 `HarmonyOS`，兼容及目标 SDK 均为 `26.0.0`。实际编译使用 DevEco Studio 的 HarmonyOS API 26 SDK。[DevEco Studio 下载](https://developer.huawei.com/consumer/cn/download/deveco-studio)

OpenHarmony 7.0 Beta1 的发行说明列出的公开 SDK 为 `26.0.0.25`。其 ArkTS 指南和接口声明可用来核查共同接口。Stage 指南列出了 OpenHarmony 工程在运行时、SDK 配置和设备类型上的区别。当前 Cloud 到 GitCode 的直连返回 403，本次核查取自 OpenHarmony 官方 GitHub 镜像及固定提交。[GitCode 发行说明](https://gitcode.com/openharmony/docs/blob/OpenHarmony-7.0-Beta1/zh-cn/release-notes/OpenHarmony-v7.0-beta1.md) · [镜像发行说明](https://github.com/openharmony/docs/blob/f0ad1cb3ccba07b0e15e70d33d53c74ed5d1b295/zh-cn/release-notes/OpenHarmony-v7.0-beta1.md#L255) · [Stage 模型工程](https://github.com/openharmony/docs/blob/f0ad1cb3ccba07b0e15e70d33d53c74ed5d1b295/zh-cn/application-dev/quick-start/start-with-ets-stage.md#L32-L60)

## 编码检查

- 修改范围内使用两空格缩进，类采用 UpperCamelCase，方法和变量采用 lowerCamelCase，常量使用大写下划线。给条件分支加大括号，每行保留一条语句，链式 UI 调用可分行。[GitCode ArkTS 编程规范](https://gitcode.com/openharmony/docs/blob/OpenHarmony-v7.0-Release/zh-cn/application-dev/quick-start/arkts-coding-style-guide.md) · [已核对的官方镜像](https://github.com/openharmony/docs/blob/f0ad1cb3ccba07b0e15e70d33d53c74ed5d1b295/zh-cn/application-dev/quick-start/arkts-coding-style-guide.md)
- ArkTS 应用代码为参数、返回值、回调及数据模型声明类型。对象字面量用接口或类约束。避免 `any`、`unknown`、依赖结构兼容的类型转换，以及任意对象的展开或动态修改。网络 JSON 在既有 DTO 或数据解析边界处理。[ArkTS 迁移指南](https://github.com/openharmony/docs/blob/f0ad1cb3ccba07b0e15e70d33d53c74ed5d1b295/zh-cn/application-dev/quick-start/typescript-to-arkts-migration-guide.md) · [GitCode ArkTS 编译器](https://gitcode.com/openharmony/arkcompiler_ets_frontend)
- `map` 等回调返回 SDK 记录时，给回调标注 SDK 返回类型，在块内将字面量交给显式类型变量，然后返回该变量。比如 `http.MultiFormData` 先赋给同类型局部变量，外层数组注解本身无法为无类型对象满足 `arkts-no-untyped-obj-literals`。
- SDK 参数声明为 `ArrayBuffer` 时，先分配 `ArrayBuffer`，再用 `new Uint8Array(buffer)` 建立读写视图，最终把持有的原始 `buffer` 交给 SDK。`Uint8Array.buffer` 的声明类型是 `ArrayBufferLike`，禁止用断言规避这一类型差异。
- 自定义 `@Builder` 也要避开组件内置属性名。协作页用 `directionTab(received: boolean)` 区分收发，保留 ArkUI 的 `direction(Direction)`。修改 `.ets` 时显式指定 UTF-8，避免用终端默认编码重新写入。只改标识符时，对照修改前的版本核对差异和中文原文，再执行鸿蒙回归。
- `@Component` 和 `@ComponentV2` 的方法及属性使用业务名，例如 `createIntakeLink`。`create` 是组件保留成员，服务端协议允许的 `action: 'create'` 保留原值。UI 组件从 `getUIContext().getHostContext()` 取得宿主上下文，先确认宿主可用。`NavDestination` 用所属的 `NavPathStack` 返回；现有独立 `@Entry` 页面用 `getUIContext().getRouter()` 操作外层页面栈。文件操作区分读取、校验、关闭失败，保留最先发生的异常。[UIContext Router](https://github.com/openharmony/docs/blob/f0ad1cb3ccba07b0e15e70d33d53c74ed5d1b295/zh-cn/application-dev/reference/apis-arkui/arkts-apis-uicontext-router.md)
- ArkUI 采用声明式布局和语义颜色。系统栏及键盘留白由系统避让区提供，顶部页签采用 `barHeight('auto')`。工作台浏览由 ArkWeb 导航拦截、本机下载委托和系统文件选择器处理。新增或升级组件时核对 `@since`、Stage 支持和所需权限。[ArkUI 接口目录](https://github.com/openharmony/docs/blob/f0ad1cb3ccba07b0e15e70d33d53c74ed5d1b295/zh-cn/application-dev/reference/apis-arkui/Readme-CN.md) · [Tabs 接口](https://github.com/openharmony/docs/blob/f0ad1cb3ccba07b0e15e70d33d53c74ed5d1b295/zh-cn/application-dev/reference/apis-arkui/arkui-ts/ts-container-tabs.md#L185-L221) · [GitCode ArkUI 引擎](https://gitcode.com/openharmony/arkui_ace_engine)
- `CloudClient` 与附件请求保留 `maxRedirects: 0`，此字段自 API 23 起提供。工作云盘使用原生页面与同源认证请求，系统选择器负责选取和保存文件。上传表单为每个字段提供 API 26 所需的 `contentType`。[HTTP 接口声明](https://github.com/openharmony/interface_sdk-js/blob/3de42ffeecdcc26d28995e2503bac4b9ef757792/api/@ohos.net.http.d.ts#L441-L452)
- DevEco 26 实际构建报告覆盖的代码采用 `InputType.NUMBER_DECIMAL`、显式声明的 `SelectOption[]` 和不含指定字段的新记录。附件的异步拒绝保留原有业务错误，ArkUI 的 `if` 块后直接跟下一个组件。便携源码测试覆盖这些模式，官方 SDK 构建验证完整声明式语法。[API 26 输入组件接口](https://github.com/openharmony/interface_sdk-js/blob/3de42ffeecdcc26d28995e2503bac4b9ef757792/api/%40internal/component/ets/text_input.d.ts#L164-L171) · [API 26 选择组件接口](https://github.com/openharmony/interface_sdk-js/blob/3de42ffeecdcc26d28995e2503bac4b9ef757792/api/%40internal/component/ets/select.d.ts#L31-L41)

页面指引沿用 ArkUI 半模态面板。注册页使用 HdsNavigation，项目、往来、流水和合同栈内详情使用 HdsNavDestination。原生标题栏、返回、滚动联动与小星星共用 [HDS 配置](entry/src/main/ets/components/HarmonyChrome.ets)，核对 [真机清单](UI_REVIEW.md)。项目列表的悬浮按钮使用 [ShadowStyle](https://github.com/openharmony/interface_sdk-js/blob/master/api/%40internal/component/ets/common.d.ts)，在滚动区末尾为操作与底栏留出空间。上述声明用于源码核对，实际支持情况以本工程 API 26 编译结果为准。

项目详情沿用总览的 [HdsTabs 悬浮样式](https://developer.huawei.com/consumer/cn/doc/harmonyOS-guides/ui-design-hds-tabs-bar-floating/)。只放一个真实内容页，通过 CustomBuilder 放置三个操作。按钮直接打开原有操作，保持总览页签与详情分段的选择。按商业 SDK 的 [HdsBarWidthRangeOptions](https://developer.huawei.com/consumer/cn/doc/harmonyos-references/ui-design-hdstabs/) 设置 smallWidth、mediumWidth 和 largeWidth。使用 HDS 自适应沉浸光感，背景、边界、模糊和系统降级由 HDS 管理。

## 原生构建验收

1. 在 DevEco 的 SDK Manager 选择 HarmonyOS API 26。打开 `mobile/harmony`，按 [工程说明](README.md#本机准备与构建) 导入原版德佟 HAR 并同步 `entry / default` 依赖。
2. 用 DevEco 构建 `entry / default` 的 HAP，保存 Hvigor 的 ArkTS 编译结果。单独核对正式签名主体和真机安装。
3. 在测试工作室真机复验登录、原生线索识别、AI 队列、云盘选文件与保存、七日排期、原生返回、签名升级及实际打印。使用合成附件验证范围及权限。
4. 发出源码 ZIP 前运行 `node mobile/harmony/scripts/test-parity.mjs`，并解压核对本轮修复的 `.ets` 文件与固定 Git 提交一致。核对应用清单、打印 HAR 和 ZIP 的 SHA-256。原生编译记录需注明 SDK、目标模块及应用版本。

Cloud 的 `npm run typecheck` 检查工作台 TypeScript。鸿蒙可移植回归检查共享 TypeScript、经适配的服务逻辑和接口。当前 Cloud 缺少 DevEco、Hvigor、OHPM、API 26 SDK 及设备工具，完整 `.ets` 编译和设备验收由官方工具链完成。

## BIIN-035 今日总览核对

- 天气入口使用 [Location Kit 单次定位](https://developer.huawei.com/consumer/cn/doc/harmonyOS-references/js-apis-geolocationmanager/) 和 [Ability Kit 权限检查](https://raw.githubusercontent.com/openharmony/docs/f0ad1cb3ccba07b0e15e70d33d53c74ed5d1b295/zh-cn/application-dev/reference/apis-ability-kit/js-apis-abilityAccessCtrl.md)。仅声明前台大致位置权限。首次进入总览或手动选城市时不申请权限。点「使用当前位置」时才可显示授权弹窗，设备端以大圆距离选择 65 公里内的最近城市，原始坐标不出定位函数。撤回权限、关闭位置服务或匹配失败时可改为手动。验证清除天气、切换工作台和退出登录后不读取原账号选择。
- 核对 [ArkUI Text](https://developer.huawei.com/consumer/cn/doc/harmonyos-references/ts-basic-components-text) 和 [UIContext 的 fp2px、px2vp](https://raw.githubusercontent.com/openharmony/docs/f0ad1cb3ccba07b0e15e70d33d53c74ed5d1b295/zh-cn/application-dev/reference/apis-arkui/arkts-apis-uicontext-uicontext.md)。在 320 vp、360 vp 与平板分屏核对收付、应收和账面等金额。负值、多位千分位、末尾为零和真零值须保留分位，大字号时切换为单列。检查日夜配色、减少动态效果、日程切换、从待办返回及底栏手势区。
- 天气图形由 ArkUI 形状组件和显式动画组成，随可见范围和减少动态效果设置启停。实机需核对授权弹出、天气动画及深浅色字形。便携测试使用定位替身，无法替代 DevEco 26 构建或实机验证。
