# 柏应工作台 iOS 0.3.0（3）

这是 iPhone 和 iPad 的 SwiftUI 开发工程，部署目标为 iOS 17。使用 Xcode 26 构建后，iOS 26 上的 TabView、导航栏、工具栏和系统弹层使用平台的 Liquid Glass。同一套系统控件在较早的 iOS 版本显示相应的平台样式。

应用验证工作室提供的公信 HTTPS 域名，再载入现有 OPC 登录页与工作台。可以填写域名或 HTTPS 根地址，可附端口。域名通过验证后会记住，冷启动会重新验证并打开该工作台的登录页。实际账号与会话在本次运行的 WebKit 临时存储中，由工作台服务验证。应用不会保存密码、开通令牌或业务快照。现有会话权限决定具体功能和数据的可见范围。

## 原生页面

- **总览**按月显示经营指标和待处理事项。仅获商务或项目授权时，显示权限范围内的线索或项目。从「销售线索」进入后，点右上角加号记录需求、公司和跟进日。
- **项目**可搜索，进入详情查看报价、成本、预算及执行排期。点排期任务查看日期和地点。
- **日历**使用系统日历选择日期，显示当天及跨天日程。点加号新增个人日程，可选是否占用档期，按北京时间保存。档期冲突时可返回修改，也可以核对后选择「仍要安排」。点日历中的税务事项进入提醒。
- **流水**支持切换月份、搜索、核对金额与票据详情。右上角菜单的「记一笔业务」继续使用当前工作台的完整录入流程。
- **我的**可进入往来、线索、合同、工作云盘、项目报销和税务提醒的原生列表与详情。在税务提醒按状态筛选，获授权的账号可确认登记或撤销完成记录。登记只更新提醒，申报和缴款请在正式渠道办理。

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

UI 测试覆盖初始连接页和对明文 HTTP/IP 地址的拒绝。模拟器 Debug 配置另有隔离样例，用于验证五栏切换、项目详情及线索录入，样例仅使用内存数据。工作台端到端验收使用独立测试工作室、系统信任的 HTTPS 证书和合成账号，检查首次验证、重开登录、权限与快捷切换、前后台锁屏、文件选择/下载和 iPhone、iPad 打印。真机需要使用开发者自己的团队和签名，工程未绑定组织团队。AirPrint 设备和 iOS 26 实际显示须分别验收。

## 目前边界

工作台导航限定在同源受信页面。企业官网预览采用独立浏览器窗口的流程暂需在 Safari 的同一个测试工作台内办理。外部网页也在独立浏览器中打开。原生 iOS 未接入专用标签打印机、离线稿件或移动安装自动升级。Linux 可检查 Swift 语法、链接资源和纯 Foundation URL 规则，Xcode 编译与 iOS 模拟器运行需要 Mac。
