# 柏应工作台 · Android 0.3.6（306）

连接工作室并使用原有账号登录后，可直接在 Android 原生页面查看业务。手机底部有五个入口，较宽的平板窗口使用侧栏。返回上一级可继续查看刚才的搜索结果。右上角的刷新按钮重新读取工作室数据。

使用有完整管理权限的本地主账号时，Android 会在设备上加密保存最近页面的只读摘要。再次打开时先在线核实工作室、账号和权限，再按需显示 72 小时内的摘要。看到上次数据的时间和更新提示时，先等刷新完成再办理业务。退出账号后清除摘要。无法核对身份时不从磁盘显示旧数据。

| 入口 | 操作 |
| --- | --- |
| 总览 | 先看今日简报、天气和当月收付，再看排期、待办和项目。具备销售写入权限时，点经营情况下方的「记线索」可直接填写。 |
| 项目 | 点右下角「＋」新建，或按项目名、编号、客户搜索。进入项目查看预算、成本与排期。点排期查看阶段和地点。 |
| 日历 | 横向选择日期或点月份跳转。具备排期权限时，可点「添加个人日程」选起止日、是否占用档期，单日可指定时间。遇到档期重叠，可选「返回修改」或核对后选「仍要安排」。点税务事项查看对应提醒。 |
| 流水 | 按月搜索业务，点开核对金额、项目、往来方和票据。点右下角「＋」记一笔，进入工作台原有编辑器。 |
| 我的 | 查看往来、合同、工作云盘、报销单和税务提醒。具备相应权限的管理员可登记或撤销税务事项的办理状态。 |

管理员从「我的 → 协作网络」核对邀请和公开资料。原生页面展示当前待办、收到和发出的协作单、伙伴与公开主页。详情处理、资金确认仍在应用内的工作台完成。主账号打开「往来」详情，点右上角放大镜查看本企业信息。新工作台提供已保存报告、分类明细和按需生成。

**日历和待办**　在「我的 → 税务提醒 → 提醒设置」打开「加入全局日历和待办」，勾选需要的税务事项并保存。已登记的事项会退出待办，日历中仍可核对。关闭后会保留勾选和办理记录。首次核定税务身份需进入应用内的完整工作台。没有配置权限或连接旧工作台时不显示此开关。

**管理连接**　协作网络暂时不可用时先刷新。若中台已解除接入或本地已断开，点「管理连接」，在同一工作台中选「恢复原号」并使用运营方提供的原号恢复邀请。普通新邀请不能继承原号记录。

打印机厂商的 Android 库已做[独立准备](PRINTER_SDK.md)。测试 APK 沿用系统打印路径。此研发版保留包名和版本号，不覆盖正式签名安装。

填写线索或个人日程后，点「取消」或系统返回可选择继续填写或放弃。遇到版本冲突、超时或结果未确认时，点「刷新核对」会保留当前表单并重新读取最新记录。先核对是否已保存，避免重复提交。

列表下方可进入工作台继续办理。登录、合同编辑、入账、报销审批、附件、发票、云盘管理及其他复杂操作沿用应用内 WebView，保留[项目合伙与预算、企业查询、服务授权](../README.md#项目合伙与企业查询)入口。提醒登记只更新当前工作室的提醒状态，缴款与申报由用户在线下或正式渠道办理。

界面沿用 Android 平台 Views 和工作室配色，按 Material 3 的导航、卡片和触控尺寸设计。系统栏与键盘占用区域由 WindowInsets 处理，日期和时间使用系统选择器。原生页面依赖同一已登录的 HTTPS 工作室，只读取当前权限所允许的业务字段。离开页面或更换工作室时丢弃未完成读取的结果。[导航规范](https://developer.android.com/develop/ui/compose/components/navigation-bar) · [边到边布局](https://developer.android.com/develop/ui/views/layout/edge-to-edge) · [无障碍设计](https://developer.android.com/design/ui/mobile/guides/foundations/accessibility)

## 项目与小星星

1. 进入「项目」，先查找是否已经建档。点项目后，在「项目情况」里核对项目编号、客户和金额。点「全周期管理」安排阶段和任务。悬浮栏左侧是「合同」，中间可「记业务」，右侧「更多」可选「编辑」。向上滑动时底栏收窄，两侧保留图标，反向滑动时展开。
2. 每个入口按当前账号权限显示。新建和编辑需要财务读写以及项目写入权限，记业务需要财务读写权限，查看合同需要财务读取权限。进入全周期管理需要项目或财务读取权限。服务器还会复核具体项目范围。旧工作台未提供这些入口时，可从列表或详情下方的「打开项目管理」继续。
3. 点操作按钮会在应用内打开对应工作台页面，打开本身不会新增、保存或入账。核对项目与业务内容后再自行保存。若有未处理的表单，先保存或关闭，再点返回。返回列表时保留搜索词。
4. 点顶栏、表单或详情里的小星星看当前页的注意事项与填写方法。首次连接页只显示本机提示。已登录后，即使网络不通或服务未升级，仍可阅读本机提示。完整工作台使用页面自身的小星星。
5. 有权限且已连接 AI 时，可主动点「生成 AI 建议」。打开提示不会调用模型。生成时只提供预设页面主题和通用提示，不会把表单内容、客户资料、项目编号或金额送给 AI。生成可能消耗 AI 额度，结果供核对，不会替你修改或提交表单。

## 今日总览

1. 在页面上方看今天的问候和日程。当前账号可调用工作台 AI 时，点星星旁的文字或「AI 简报」生成摘要。再次点击「AI 更新」可重新整理。请求未成功时保留原有信息。核算月份只影响经营指标与财务待办，今天的安排仍按北京时间展示。
2. 点「添加天气」，从城市列表选择、直接输入城市名，或点「使用当前位置」并允许 Android 提供大致位置。首次选择自动模式才请求前台粗略定位，不要求精确位置。每次回到总览会检查授权，并在本机匹配服务范围内 65 公里以内最近的城市。客户端只向工作台提交城市名，坐标不上传也不写入本机偏好。定位关闭、未获授权或超出覆盖范围时可手动输入。点天气可看时间和来源、切换城市或移除。手动选择和移除都会停用自动模式。
3. 有财务权限时，本月客户实收、供应商实付各自固定在标签下方，金额左对齐。接着核对期末应收、确认收入、项目毛利、银行账面。点击月份或两侧箭头切换，日期选择器的「本月」可返回当前月份。金额较长时会调整列宽和字号，保留分位。「待核对」表示该值暂缺，旧服务器需升级后才能提供新指标。点「经营情况」旁的小眼睛可把总览中的金额显示为「••••」，再点一次恢复。当前工作室与账号的显示偏好仅保存在本机，进入流水、项目详情等其他页面仍按权限展示原始金额。
4. 通过「全部排期」进入日历，点项目查看详情。原有「线索池」「项目报销」「税务提醒」在总览下方。未启用天气或 AI 也可照常查看账务和记线索。

天气数据来自 [MET Norway](https://api.met.no/weatherapi/locationforecast/2.0/documentation)，采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)，气温取整、天气简译。客户端绘制天气图标，系统停用动画时保留静态图。Android 平台参考 [定位运行时权限](https://developer.android.com/develop/sensors-and-location/location/permissions/runtime) 与 [LocationManager](https://developer.android.com/reference/android/location/LocationManager)。

## 构建与测试

应用 ID 为 `com.biin.workspace.android`，最低支持 Android 8.0（API 26）。在 Android Studio 打开本目录，准备 Android SDK Platform 35、AGP 8.9.2、Gradle 8.11.1 和 JDK 17 或 21。保留同一源码树中的 `mobile/shared/workspace.js`，构建会把它作为应用资源。可在本目录执行下列构建和日程逻辑验证命令。

```sh
gradle :app:assembleDebug :app:lintDebug
javac --release 17 -d app/build/calendar-tests app/src/main/java/com/biin/workspace/android/WorkspaceDates.java tests/WorkspaceDatesTest.java
java -cp app/build/calendar-tests com.biin.workspace.android.WorkspaceDatesTest
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell am start -W -n com.biin.workspace.android/.MainActivity
```

APK 使用调试签名。先打开应用确认图标、空地址提示、无效地址拦截和系统返回。再使用隔离工作室的系统可信 HTTPS 域名连接，以合成账号验证登录、总览与项目、记账草稿保护、文件选择器、下载到本机及系统打印预览。重新启动核对已验证地址仍可用。换工作室后验证旧会话已结束。浅色、深色、横屏、大字号、系统键盘和手势区分别走查。

客户端验证服务器证书与登录入口后记住工作室地址。支持权限范围内的系统文件选择、附件保存、现有 Web 导出和系统文档打印。跨平台服务回归见 `mobile/tests/workbench-browser.test.mjs`。工作台需要联网，鸿蒙离线账套和德佟标签打印需要单独进行 Android 适配和设备验收。

### 可选的原生界面回归

在本目录执行，另需 Node.js 24.20.x 或更高的 24 系列版本。首次运行由 Gradle 下载 JUnit、Robolectric 4.14.1 和配套的 API 35 运行库，缓存完整后可加 `--offline`。仅指定 `-I tests/host.gradle` 时加载这些测试及其依赖，常规构建和 APK 不受影响。

```sh
gradle -I tests/host.gradle -Pandroid.useAndroidX=true :app:testDebugUnitTest
# 同时生成手机浅色、深色和平板界面截图
gradle -I tests/host.gradle -Pandroid.useAndroidX=true -PbiinScreenshots=true :app:testDebugUnitTest
```

查看 `app/build/reports/tests/testDebugUnitTest/index.html` 获取测试结果。截图保存在 `app/build/biin-host/screenshots/`，包括总览 `overview.png`、天气与 AI `overview-weather.png`、整页 `overview-long.png`、隐藏金额 `overview-hidden.png`、暗色 `overview-night.png`、窄屏 `overview-narrow.png`、大字号 `overview-large.png`、日历 `calendar.png`、项目列表 `projects.png`、项目详情 `project.png` 和操作提示 `help.png`。样例日期随上海时区当天变化。

`tests/fixtures.mjs` 用合成记录和内存接口执行共享的 `workspace.js`。测试用模拟 WebView 传递这些结果，运行应用的 Activity 和原生视图，检查导航、搜索、单行金额、只读权限、今日简报、合成定位与城市切换、日程重叠、草稿保护和办理确认。另核对五种项目操作的项目绑定、缺权隐藏、小星星的请求字段、生成失败和草稿保留。测试中不连接真实 AI 或真实工作室。截图由 Robolectric 的原生图形模式生成，弹窗截图按系统窗口的实际尺寸和遮罩强度绘制 Activity 与弹窗两层。真实登录、WebView 引擎、设备输入法和系统手势仍需单独验收。

## 发行签名

在 Android Studio 中使用「Generate Signed Bundle / APK」，选定发行应用 ID、递增版本号，并使用发行方持有的正式密钥。仅设备内测使用调试签名。同一个应用 ID 的不同签名不能直接覆盖安装。正式密钥和密码保存在发行方受控位置，多次发布沿用相应的更新签名。
