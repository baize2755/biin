# 柏应工作台鸿蒙界面核对 · BIIN-042

应用 ID `com.biin.workspace`，研发版本 0.4.4（404），HarmonyOS API 26。用 DevEco Studio 打开含 `build-profile.json5` 的工程。单独交付的私有鸿蒙包已带 `entry/libs/dz-lpapi-2.2.0.har`，代码仓库中仍忽略厂商库。保留本机的签名配置和未同步草稿。

## 这版先试的五个操作

1. 打开「我的 → 工作台设置」。企业服务与授权和公司资料在同一个圆角组内。进入后只展示当前服务和今日额度，点「管理」再看切换和自有凭据。主账号以外不显示入口。
2. 打开「我的 → 往来」，点一家企业，再点右上角放大镜。有报告时查看最新资料和距查询时间。无报告时核对全称和本次费用，查完点「生成并保存报告」。打开历史只读已保存资料。
3. 打开「协作网络」。核对邀请来源、确认公开资料。接入后看「协作单」里的下一步。试着从「找伙伴」按选服务、定交付、选资料、核对四步走到发送前。请使用测试工作室。
4. 在「流水」右下角点「＋」打开记一笔。打开项目详情，滚动到「资金与收益」。下滑阅读时底部浮条收窄，上滑返回时展开。打开减少动态效果后操作条维持展开。
5. 查看问候、天气与小字号简报，向下检查三项进行中项目和最近四笔业务。开关小眼睛，检查标题、金额和读屏输出。检查状态栏、手势区背景连续，控件可点，最后一行可滚出浮层。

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

- [华为安全区接口](https://developer.huawei.com/consumer/cn/doc/harmonyos-references/ts-universal-attributes-expand-safe-area/)用于延伸页面的绘制与布局。状态栏文字由系统显示，标题和手势上方的控件保留安全距离。详情操作条根据内容滚动调整宽度，底部五个导航入口保持可见。

- `entry/src/main/ets/components/HarmonyChrome.ets` 统一 [HdsNavigation](https://developer.huawei.com/consumer/cn/doc/doccenter-references/api/ui-design-hdsnavigation/) 和 [HdsNavDestination](https://developer.huawei.com/consumer/cn/doc/doccenter-references/api/ui-design-hdsnavdestination/) 的标题栏配置。`@kit.UIDesignKit` 的 `GRADIENT_BLUR` 绑定滚动控制器，`@kit.ArkUI` 的 `uiMaterial.ImmersiveMaterial` 用于局部按钮。网页和附件预览保留系统视口与手势，外层为顶栏预留空间，内层网页或 PDF 自行滚动时不承诺联动模糊。
- `pages/Index.ets` 使用 [HdsTabs 悬浮底栏](https://developer.huawei.com/consumer/cn/doc/harmonyOS-guides/ui-design-hds-tabs-bar-floating/)。`core/Today.ts` 统一金额排版判断。`pages/TaxReminders.ets` 处理日程、催票和分析。原生功能符号见 [图标对照表](SYMBOLS.md)。桌面图标、品牌图片和预览内容保持原用途。
- [鸿蒙项目 Skill](.agents/skills/biin-harmony-hds/SKILL.md) 收录后续开发与验收规则。若文件管理器隐藏点开头的目录，可直接按链接或路径访问。

## 验证边界

已做鸿蒙专项测试、隔离服务端契约测试、ArkTS 语法解析、资源与相对导入检查。实际视觉表现取决于设备、系统材质策略和显示设置。已校验打印 HAR。当前环境缺少 DevEco 和商业 HarmonyOS API 26 SDK，未生成 HAP。设备渲染、签名安装和打印机联调待真机验收。

真机验收建议覆盖 320 vp、360 vp 和平板分屏，普通与放大字体，浅色与深色，减少动态效果和读屏。用独立测试账号复核离线提示、权限隐藏、草稿恢复、锁屏和返回。若目标 SDK 缺少商业 HDS 声明，先核实工程选用的 SDK。移植到较旧 SDK 时需另做 ArkUI Navigation、NavDestination 与 Tabs 的兼容分支，本包未下调目标版本。
