---
name: biin-harmony-hds
description: 设计、开发和评审柏应工作台鸿蒙客户端时使用。适用于 ArkUI 首页、项目、工作日历、流水、税务提醒、详情、表单、HDS 顶底导航、原生符号、金额排版与隐私。以当前工程的商业 HarmonyOS Stage 模型和目标 SDK 为准。
---

# 柏应鸿蒙界面设计

从鸿蒙工程根目录执行。独立源码的根目录含 `build-profile.json5`，完整仓库中位于 `mobile/harmony`。先读 `README.md`、`ARKTS_API26.md` 和 `SYMBOLS.md`。在完整仓库中同时参考仓库的 `biin-design`。

## 改动前

1. 核对 `entry/src/main/resources/base/profile/main_pages.json` 和 `entry/src/main/ets/pages/Index.ets`，确定是注册页、导航栈内详情、页签内容还是半模态表单，找出实际承载纵向滚动的组件。记录顶部是否重复、搜索与筛选是否混淆、最后一项是否会被悬浮层遮住。
2. 记录原有权限、返回、保存确认、草稿、锁屏和加载失败路径。列出要保留的动作和状态。用合成样例覆盖长名称、负数、零值、缺值和大字号。
3. 逐项核对 `SYMBOLS.md` 和[华为 Symbol 图标库](https://developer.huawei.com/consumer/cn/design/harmonyos-symbol/HarmonyOS)。确认资源名与目标 SDK 匹配，补齐对照表再编码。功能图标使用 `SymbolGlyph`，页签使用 `SymbolGlyphModifier`。保留独立的桌面图标、品牌图和业务图片。

## 顶部和底部

- 复用 `components/HarmonyChrome.ets`。`@kit.UIDesignKit` 提供 HDS，`@kit.ArkUI` 提供尺寸、符号修饰器与控件材质。一级容器用 `HdsNavigation`，已有路径栈内的详情用 `HdsNavDestination`。各页只保留一份页面标题。登录与启动不展示账户数据。
- 首页左上角为「柏应工作台」。其余入口用「项目」「工作日历」「流水」「我的」或实际子页名称。账套和更新时间放在「我的 → 同步与草稿」。离线、未同步和错误消息按需要放入内容区。
- 在 `.titleBar(harmonyTitleBar((): void => this.harmonyHeader()))` 中构建透明标题行。内容穿过导航下方，`.bindToScrollable([this.scroller])` 绑定实际滚动控制器，切页签时切换绑定。渐变模糊从 0 到 32 vp，图标和标题始终清晰。让 HDS 外层通过 `ignoreLayoutSafeArea` 延伸到状态栏和手势区，外层只留横向挖孔避让。`avoidLayoutSafeArea: true` 负责标题控件避让。页面滚动内容内部预留 `safeTop + TITLE_BAR_HEIGHT + 12`，底部增加 `safeBottom` 和悬浮操作空间。半模态面板使用面板自己的可用视口。固定分栏或 Web、PDF 等独立视口使用 `reserveTitle = true`，不要再加一次标题高度或干扰原生手势。
- 顶部操作用 44 vp 圆形热区、透明底和 `glassButtonMaterial()`，用语义色，提供读屏说明。`PageGuide({ glass: true, topic: … })` 跟随页面主题。保留返回、刷新、更多和 AI 任务入口。减少动态效果时关闭交互光效。
- 五个主入口用 `HdsTabs`、`BottomTabBarStyle`、常态与选中态系统符号。悬浮底栏用 `barOverlap`、渐变遮罩与沉浸光感材质。留出手势区、底栏、悬浮按钮及末项滚动空间。保持页面主操作易于单手触达。

## 信息布局

- 首页顺序为今日问候与天气、经营情况、记线索、工作排期、待处理、税务提醒、进行中的项目、最近业务。各块沿用原有权限。税务提醒在待处理之后。全局小星星提供当前页面的操作帮助，只有明确触发才请求 AI，禁止自动发送表单内容。
- 经营卡左右各 20 vp。客户实收和供应商实付各自「标签在上，金额在下」，同一左边线和字号。标签与金额间隔 8 vp，组间 22 vp。按较长金额适配，保留符号、千分位、负号和分位，极长数允许横向查看。其余四项通常两列，大字或宽度不足时一起转单列。缺值用破折号，隐藏金额同时处理读屏和摘要。小眼睛为 16 vp 图标和 44 vp 操作区。
- 搜索用独立的 48 vp 底色与细描边，间隔 16 vp 再排等宽状态栏。用字重、选中色和 24 × 3 vp 短线标示选项，设置 `accessibilitySelected`。筛选必须保留原始值，搜索或切换状态时重置分页。项目新建仍用右下角加号。
- 税务提醒把纳税身份与申报周期分行，设置按权限显示。三栏下方再排待办和已登记。整行展开详情，登记、恢复等写入动作独立确认。保留历史账月、内部提醒和参考日期说明。

## 操作与授权

- 让用户先看到当前业务和下一步。协作先列待我处理，再按收发角色分组。一次只突出一个动作，步骤中说明分享对象和范围，返回时保留草稿。长说明按需展开。
- 项目、流水的新增用同一右下角圆形加号。详情操作浮在内容上方，阅读时可缩短，反向滚动时展开。核心动作始终可点，减弱动态效果时保持展开。资金与经营数据之间保留清晰的段间距。
- 企业服务与授权放在工作台设置的同一圆角分组。先显示正在使用的服务及今日额度，密钥和切换收进「管理」。只按工作台返回的授权状态显示，保留已选的自有来源。网络失败不得替用户更换计费来源。
- 往来方详情右上角用系统放大镜进入该企业。先读取已保存报告，按资料查询时间轻量标明新旧。已选企业不用再手填。模型用于整理查询结果，费用与数据去向紧邻动作，一次主动操作即可生成并归档。明细与 AI 建议分开，缺失、零条和部分返回有不同含义。

## 交付前

- 对照 `UI_REVIEW.md` 逐项验证。运行 `node scripts/check-record-keys.cjs`、`node scripts/test-parity.mjs`、`node --test tests/*.test.mjs`。这些测试依赖完整仓库、锁定依赖与合成服务端。单独的 DevEco 工程可在补齐本地依赖后独立构建。
- DevEco 检查商业 SDK 类型、编译安装、轻扫与连续快速滚动、切换页签、返回、横竖屏、深色、大字体、减少动态效果和读屏。分开记录源码检查、设备实测及未验证项。交付源码排除签名、账户材料、调试缓存、构建产物和未经授权分发的依赖。
- 资料以[布局安全区](https://developer.huawei.com/consumer/cn/doc/harmonyos-references/ts-universal-attributes-expand-safe-area/)、[标题栏动态模糊](https://developer.huawei.com/consumer/cn/doc/HarmonyOS-Guides/ui-design-navigation-dynamic-blur/)、[导航容器](https://developer.huawei.com/consumer/cn/doc/doccenter-references/api/ui-design-hdsnavigation/)、[详情容器](https://developer.huawei.com/consumer/cn/doc/doccenter-references/api/ui-design-hdsnavdestination/)、[悬浮底栏](https://developer.huawei.com/consumer/cn/doc/harmonyOS-guides/ui-design-hds-tabs-bar-floating/)与[系统材质](https://developer.huawei.com/consumer/cn/doc/HarmonyOS-guides/ui-design-hds-component-material/)为起点。遇到版本差异先核对目标 SDK 声明，记录兼容策略，避免将开源声明等同于商用构建结果。
