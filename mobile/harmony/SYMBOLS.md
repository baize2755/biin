# 柏应鸿蒙 · 原生图标对照

工程使用 Stage 模型，兼容、目标版本均为 API 26。图标名按[华为 HarmonyOS Symbol 图标库](https://developer.huawei.com/consumer/cn/design/harmonyos-symbol/HarmonyOS)的[公开名称表](https://developer.huawei.com/allianceCmsResource/resource/HUAWEI_Developer_VUE/template/resources/hm-symbol/name_map_new.json) 2.3 与 [OpenHarmony 7.0 Beta1 的系统资源表](https://github.com/openharmony/global_system_resources/blob/OpenHarmony-7.0-Beta1/systemres/main/resources/base/element/symbol.json)交叉核对。表中名称须加 `sys.symbol.` 前缀，直接引用系统资源。资源表一致性检查无法代替 DevEco 商业 SDK 的编译和设备验证。

## 底部导航

| 入口 | 常态 | 选中 | 用意 |
| --- | --- | --- | --- |
| 总览 | `house` | `house_fill` | 回到经营总览 |
| 项目 | `folder` | `folder_fill` | 按项目归集业务和资料 |
| 日历 | `calendar` | `calendar_fill` | 查看日程和排期 |
| 流水 | `list_bullet_square` | `list_bullet_square_fill` | 按时间排列的账目明细，与日历区分 |
| 我的 | `person` | `person_fill` | 个人与工作台入口 |

## 操作和状态

| 位置或操作 | 系统资源 | 用意 |
| --- | --- | --- |
| 返回上一级 | `arrow_left` | 导航返回与翻日历区别开 |
| 前一周、前一个月 | `chevron_left` | 在当前日历向前翻 |
| 后一周、后一个月、进入详情 | `chevron_right` | 向后翻或继续查看 |
| 展开、收起、状态菜单 | `chevron_down`、`chevron_up` | 指示展开方向或可收起 |
| 小星星 | `star_fill` | 提示与助理入口共用主题星色，按钮读屏说明用途 |
| 刷新 | `arrow_clockwise` | 重新读取当前信息 |
| 更多操作 | `more` | 收起低频操作 |
| 搜索 | `magnifyingglass` | 原生 Search 默认图标，往来方右上角企业查询及综合调查报告使用同名系统符号 |
| 筛选 | `funnel` | 过滤当前列表 |
| 可见、隐藏 | `eye`、`eye_slash` | 直接表达金额当前可见性 |
| 经营月份、表单日期 | `calendar` | 对应日期选择器 |
| 客户实收、供应商实付 | `arrow_down`、`arrow_up` | 用方向和文字共同区分入账与出账 |
| 新建、添加、增加一份 | `plus` | 新建项目、添加节点和增加份数 |
| 减少一份 | `minus` | 与数量增加按钮成对 |
| 关闭 | `xmark` | 关闭提示和浮层 |
| 已选中 | `checkmark` | 当前选项 |
| 合同、附件、空记录 | `doc_text` | 文书内容和原件 |
| 账号 | `person_crop_circle_fill_1` | 个人资料轮廓 |
| 商务与客户 | `person_2` | 客户关系 |
| 协作网络 | `link` | 工作室连接 |
| 工作云盘 | `icloud` | 云端资料 |
| 往来 | `person_square_fill` | 往来方名片 |
| 财务工具 | `calculator_1` | 账务计算 |
| 工作台设置 | `gearshape` | 参数配置 |
| 同步与草稿 | `arrow_2_circlepath` | 同步状态 |
| 外观与应用锁 | `checkmark_shield` | 设备端保护 |
| 雷雨闪电 | `bolt_fill` | 天气插画中的雷电层 |

## 开发与检查

[SymbolGlyph](https://developer.huawei.com/consumer/cn/doc/harmonyos-references/ts-basic-components-symbolglyph/) 使用 `SymbolGlyph($r('sys.symbol.plus')).fontSize(20).fontColor([$r('app.color.accent')])`。颜色参数传数组。导航项中要求修饰器的槽位使用 `@kit.ArkUI` 的 `SymbolGlyphModifier`，参阅[导航返回图标](https://github.com/openharmony/docs/blob/OpenHarmony-7.0-Beta1/zh-cn/application-dev/reference/apis-arkui/arkui-ts/ts-basic-components-navdestination.md#backbuttonicon19)。

- 小图标放在可点击的外层按钮内，纯图标按钮提供动作名称，装饰符号避免重复朗读。按钮尺寸和符号字号分开设置。
- 使用浅色、深色语义资源，日期切换、更多和关闭按钮在窄屏与大字模式复核。选中态配合文字、实心符号或颜色。
- 允许 Image 显示品牌标志、业务图片、打印标签位图和文档预览。天气绘制保留独立图层。不可用图片、表情字符或字形编码替代功能符号。桌面应用图标保持不变。
