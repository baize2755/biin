# 柏应工作台鸿蒙界面核对 · BIIN-041

本包是鸿蒙客户端源码，沿用应用 ID `com.biin.workspace`、研发版本 0.4.4（404）和 API 26。界面版本按 BIIN-041 辨认。使用 DevEco Studio 打开含 `build-profile.json5` 的目录。构建前从上一份可构建工程复制 `entry/libs/dz-lpapi-2.2.0.har` 到新工程相同位置，或按 [README](README.md) 导入。原工程和本机签名请保留。

## 屏幕变化

| 原来的问题 | 本次处理 | 真机检查 |
| --- | --- | --- |
| 顶栏重复品牌、账套和时间，白底切断背景 | 首页保留品牌，其他页左上角只放当前页面标题与必要数量。同步时间移至「我的 → 同步与草稿」 | 切换「项目」「工作日历」「流水」「我的」，再从详情返回。标题应同步更新，每屏只出现一次 |
| 内容上滑到顶栏时突然截断 | 原生标题栏跟随滚动渐变模糊，操作区用圆形沉浸光感按钮 | 滑动到顶、慢速上滑、快速回滚，检查背景过渡，标题和按钮保持清晰 |
| 底栏图标粗细不一致，容易遮住末行 | 悬浮底栏配合系统符号双态与渐变遮罩，为末项和新建按钮预留空间 | 核对系统手势区、底栏最后一行、项目加号和流水「记一笔」 |
| 收付标签和数字挤在一行 | 两笔金额分别排在标签下，左边线和字号统一。下方四项自适应两列或一列 | 用合成负数、真零、长金额检查分位、横向查看、小眼睛及读屏遮挡 |
| 项目页的搜索和状态难区分 | 搜索独立描边，等宽状态行使用短下划线。「重新评估」改为轻量操作 | 输入名称和编号，切换四个状态，检查清空条件、加载更多、空结果及新建权限 |
| 税务页设置和栏目挤在一起 | 纳税人身份、申报周期分行。设置按权限出现。点日程整行展开，登记仍需确认 | 从首页「待处理」下方进入「税务提醒」，核对待办、已登记、历史账月、只读账号和撤销确认 |

## 实现位置

- `entry/src/main/ets/components/HarmonyChrome.ets` 统一 [HdsNavigation](https://developer.huawei.com/consumer/cn/doc/doccenter-references/api/ui-design-hdsnavigation/) 和 [HdsNavDestination](https://developer.huawei.com/consumer/cn/doc/doccenter-references/api/ui-design-hdsnavdestination/) 的标题栏配置。`@kit.UIDesignKit` 的 `GRADIENT_BLUR` 绑定滚动控制器，`@kit.ArkUI` 的 `uiMaterial.ImmersiveMaterial` 用于局部按钮。网页和附件预览保留系统视口与手势，外层为顶栏预留空间，内层网页或 PDF 自行滚动时不承诺联动模糊。
- `pages/Index.ets` 使用 [HdsTabs 悬浮底栏](https://developer.huawei.com/consumer/cn/doc/harmonyOS-guides/ui-design-hds-tabs-bar-floating/)。`core/Today.ts` 统一金额排版判断。`pages/TaxReminders.ets` 处理日程、催票和分析。原生功能符号见 [图标对照表](SYMBOLS.md)。桌面图标、品牌图片和预览内容保持原用途。
- [鸿蒙项目 Skill](.agents/skills/biin-harmony-hds/SKILL.md) 收录后续开发与验收规则。若文件管理器隐藏点开头的目录，可直接按链接或路径访问。

## 验证边界

已做鸿蒙专项测试、隔离服务端契约测试、ArkTS 语法解析、资源与相对导入检查。实际视觉表现取决于设备、系统材质策略和显示设置。当前环境没有 DevEco、商业 HarmonyOS API 26 SDK 与打印厂商依赖，未生成 HAP，未做设备渲染验收。

真机验收建议覆盖 320 vp、360 vp 和平板分屏，普通与放大字体，浅色与深色，减少动态效果和读屏。用独立测试账号复核离线提示、权限隐藏、草稿恢复、锁屏和返回。若目标 SDK 缺少商业 HDS 声明，先核实工程选用的 SDK。移植到较旧 SDK 时需另做 ArkUI Navigation、NavDestination 与 Tabs 的兼容分支，本包未下调目标版本。
