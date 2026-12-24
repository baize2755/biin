# 柏应工作台 iOS 0.3.2（5）

这是 iPhone 和 iPad 的 SwiftUI 开发工程，部署目标为 iOS 17。使用 Xcode 26 构建后，iOS 26 上的 TabView、导航栏、工具栏和系统弹层使用平台的 Liquid Glass。同一套系统控件在较早的 iOS 版本显示相应的平台样式。

应用验证工作室提供的公信 HTTPS 域名，再载入现有 OPC 登录页与工作台。可以填写域名或 HTTPS 根地址，可附端口。域名通过验证后会记住，冷启动会重新验证并打开该工作台的登录页。实际账号与会话在本次运行的 WebKit 临时存储中，由工作台服务验证。应用不会保存密码、开通令牌或业务快照。现有会话权限决定具体功能和数据的可见范围。

## 原生页面

- **总览**首先显示今日问候与排期摘要。「进行中的项目」和所选月份「最近的业务」分组展示，后者仅向有权限的账号显示。经营情况先列本月客户实收和供应商实付，再列期末应收、本月确认收入、本月项目毛利和期末银行账面。用左右箭头换月，点月份回到本月。实收、实付按流水月份扣除相应退款，保留完整分位。点「经营情况」旁的小眼睛可隐藏首页金额，恢复后仍显示完整分位。选择按工作台和账号记在本机，详情和其他页面不受影响。金额缺失显示「待核对」，无财务权限时隐藏经营指标。获商务写入授权后，点经营情况下方的「记线索」直接录入。
- **项目**可搜索。需要新建项目时，点列表右下角悬浮的加号。进入项目详情，先核对顶部项目名称、编号和客户。点「全周期管理」安排工作，点排期任务查看日期和地点。底栏左侧「合同」查看当前项目的合同，中间「记业务」打开该项目的业务表单，右侧「更多 → 编辑」修改项目资料。
- **日历**使用系统日历选择日期，显示当天及跨天日程。点加号新增个人日程，可选是否占用档期，按北京时间保存。档期冲突时可返回修改，也可以核对后选择「仍要安排」。点日历中的税务事项进入提醒。
- **流水**支持切换月份、搜索、核对金额与票据详情。有写入权限时点右下角的加号，进入工作台完整录入流程。
- **我的**可进入往来、线索、合同、工作云盘、项目报销和税务提醒的原生列表与详情。在税务提醒按状态筛选，获授权的账号可确认登记或撤销完成记录。登记只更新提醒，申报和缴款请在正式渠道办理。

- **协作网络**在「我的」里打开。管理员首次接入时先粘贴邀请，核对公网 HTTPS 域名，再填写公开名称和可选城市，点确认后才发出请求。接入后优先展示「待我处理」，按收到和发出的委托分组。「找伙伴」支持按柏应号、名称或城市搜索，「我的主页」可查看公开介绍。接单、改价、交付等操作仍在应用内工作台核对后完成。若确认时断网，先刷新查看接入结果。
- **往来方**的综合调查报告入口在往来方详情右上角。仅主账号有权限时显示放大镜。轻点只打开预填表单，在线查询前仍需核对企业名称和费用。
- **项目详情**单列有权限的「资金与收益」入口，打开资金台账后按项目名称核对。合同、记业务和更多操作位于底部悬浮栏。iOS 18 起，滚动项目详情可收窄悬浮栏，回到顶部时展开，使用大号文字时保留完整操作区。iOS 26 使用 Apple 的 [Liquid Glass 自定视图](https://developer.apple.com/documentation/swiftui/applying-liquid-glass-to-custom-views)和[滚动收起标签栏](https://developer.apple.com/documentation/swiftui/tabbarminimizebehavior)。开启减弱动态效果时停用标签栏自动收起。较早版本使用系统材质。

### 项目操作与小星星

项目操作按当前账号权限和工作台版本显示。点入口会打开应用内的完整工作台，继续使用已有表单和校验流程。单纯打开不会保存任何业务。若提示已有表单，请从「我的 → 返回工作台当前页面」先保存或关闭原表单，再回来操作。旧工作台可以继续使用原有原生列表与详情。

轻点原生页面右上角的小星星，查看当前页的注意事项和操作指引。表单内的星星会说明填写顺序，关闭提示后可以接着填写。基础提示保存在应用内，断网时仍可阅读。只有点「请 AI 补充建议」才会请求模型，可能消耗 AI 额度。请求只携带固定的页面主题和是否生成的选择，不带项目名、金额、联系人或表单内容。没有授权、服务未配置或请求失败时仍可查看本机提示。

### 今日简报和天气

打开总览先显示工作台按当前权限整理的摘要。已连接豆包的主账号可点「AI 简报」获取建议。工作台只发送时段和事项数量等统计信息。AI 暂不可用时可继续查看排期、待办和项目，打开首页不会主动调用模型。问候和排期按北京时间确定当天。

点「添加天气」后，搜索城市或选择「使用当前位置」。只有主动选择定位时才询问 iOS 使用期间定位权限。应用通过 [Core Location 单次请求](https://developer.apple.com/documentation/corelocation/cllocationmanager/requestlocation()) 获取[大致位置](https://developer.apple.com/documentation/corelocation/kcllocationaccuracyreduced)，在设备上匹配 65 公里内最近的可用城市，只将城市名发给工作台。工作台向 [MET Norway](https://api.met.no/weatherapi/locationforecast/2.0/documentation) 请求城市中心的天气预报，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)，气温取整、天气简译。

自动模式记住选择，回到前台时在仍获授权的情况下重新匹配。手选城市会退出自动模式。设备按工作台和账号分别保存手选城市名或自动模式标记，不保存用户坐标。拒绝授权或附近没有可用城市时可手选。点天气可更换城市或关闭天气。天气图标随「减弱动态效果」设置切换到静态显示。

各业务列表支持下拉刷新。需要编辑合同、处理附件、审批报销或使用完整的协作及账务能力时，在页面右上角菜单选择「打开完整工作台」。结束前先完成或关闭正在编辑的表单，再点左上角返回。「我的 → 返回工作台当前页面」可直接回到尚未完成的工作。原有合伙、企业查询、商机、官网、AI、账号和升级入口仍在「我的」。iOS 安装包通过 Apple 分发渠道升级。

采用系统 TabView、NavigationStack、List、Form 和 DatePicker，iOS 26 对保存按钮使用系统玻璃样式，较早版本采用系统强调按钮。原生页面通过同一临时 WebKit 登录会话读取授权资料，保留服务端修订号和金额显示。账号切换、锁屏和退出时，接收端丢弃未完成的请求结果。遇到保存冲突时先刷新核对，表单保留已填内容。核心界面遵循 [Apple 的 Liquid Glass 指引](https://developer.apple.com/documentation/technologyoverviews/adopting-liquid-glass) 和 [标签栏规范](https://developer.apple.com/design/human-interface-guidelines/tab-bars)。

工作台附件选择器由系统 WebKit 呈现。同源下载可在系统预览中打开，其他文件可交给系统分享选单。工作台打印功能和工具栏「打印此页」调用系统打印页。原生设备锁可在「我的」开启，使用设备密码或系统生物识别。在后台锁定时关闭应用托管的文件预览、分享和打印界面。应用切至非活跃时覆盖工作台内容。

## 打开工程与运行

使用 Mac 安装 Xcode 26 及 iOS 26 模拟器。在同一份完整源码中保留 `mobile/shared/workspace.js`，Xcode 工程由相对路径将该文件打包为资源。

```sh
open mobile/ios/Biin.xcodeproj
xcrun simctl list devices booted
xcodebuild -project mobile/ios/Biin.xcodeproj -scheme Biin \
  -configuration Debug -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build
```

在 Xcode 选用 iPhone 或 iPad 模拟器并运行。运行自带的 UI 验证时，把下方的 ID 替换为已启动的模拟器 ID。

```sh
xcodebuild -project mobile/ios/Biin.xcodeproj -scheme Biin \
  -destination 'platform=iOS Simulator,id=SIMULATOR_ID' \
  -parallel-testing-enabled NO CODE_SIGNING_ALLOWED=NO test
```

UI 测试覆盖初始连接页和对明文 HTTP/IP 地址的拒绝。模拟器 Debug 配置可用 `--native-sample` 加载隔离样例，加 `--large-money` 检查超长收付金额，加 `--sales-only` 查看只读商务账号。UI 测试验证五栏切换、项目详情、项目操作绑定、按需生成提示、总览记线索、AI 简报和天气手选。模拟器截图可在 `--native-sample` 后加 `--projects-sample`、`--project-sample`、`--guide-sample` 或 `--privacy-sample`。每次启动前删除模拟器应用容器里的 `Documents/biin-ready`，等待文件内容变为对应的 `projects`、`project`、`guide` 或 `privacy` 后截图。默认首页标记为 `overview`。仿真数据与标记只在 Debug 模拟器生效。定位需另测允许、拒绝、前后台切换和服务覆盖外场景。工作台端到端验收使用独立测试工作室、系统信任的 HTTPS 证书和合成账号，检查首次验证、重开登录、权限与快捷切换、前后台锁屏、文件选择/下载和 iPhone、iPad 打印。真机需要使用开发者自己的团队和签名，工程未绑定组织团队。AirPrint 设备和 iOS 26 实际显示须分别验收。

## 目前边界

工作台导航限定在同源受信页面。企业官网预览采用独立浏览器窗口的流程暂需在 Safari 的同一个测试工作台内办理。外部网页也在独立浏览器中打开。原生 iOS 未接入专用标签打印机、离线稿件或移动安装自动升级。Linux 可检查 Swift 语法、链接资源和纯 Foundation URL 规则，Xcode 编译与 iOS 模拟器运行需要 Mac。

### 私有标签打印 SDK

在 iOS 工程目录运行 `python3 prepare_printer_sdk.py "/本机路径/iOS SDK (Objective-C).zip"`，校验 2026-03-04 版原始压缩包内的头文件和两套静态库。真机版与模拟器版分别放在 `vendor/LPAPI/Device` 和 `vendor/LPAPI/Simulator`，该目录已由 Git 忽略。当前 Xcode 目标未链接 LPAPI，应用继续提供 iOS 系统打印。蓝牙标签打印仍需单独接入并用真机验证。
