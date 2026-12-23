# 柏应工作台 · Android 0.3.0（300）

连接工作室并使用原有账号登录后，可直接在 Android 原生页面查看业务。手机底部有五个入口，较宽的平板窗口使用侧栏。返回上一级可继续查看刚才的搜索结果。右上角的刷新按钮重新读取工作室数据。

| 入口 | 操作 |
| --- | --- |
| 总览 | 切换核算月份，查看有权限的经营指标和待办。点「线索池」可记录线索、联系人及下次跟进日期。 |
| 项目 | 搜索项目，查看报价、预算、成本与排期。点排期查看阶段和地点。 |
| 日历 | 横向选择日期或点月份跳转。具备排期权限时，可点「添加个人日程」选起止日、是否占用档期，单日可指定时间。遇到档期重叠，可选「返回修改」或核对后选「仍要安排」。点税务事项查看对应提醒。 |
| 流水 | 按月搜索业务，点开核对金额、项目、往来方和票据。点「记一笔业务」进入工作台原有编辑器。 |
| 我的 | 查看往来、合同、工作云盘、报销单和税务提醒。具备相应权限的管理员可登记或撤销税务事项的办理状态。 |

填写线索或个人日程后，点「取消」或系统返回可选择继续填写或放弃。遇到版本冲突、超时或结果未确认时，点「刷新核对」会保留当前表单并重新读取最新记录。先核对是否已保存，避免重复提交。

列表下方可进入工作台继续办理。登录、合同编辑、入账、报销审批、附件、发票、云盘管理及其他复杂操作沿用应用内 WebView，保留[项目合伙与预算、企业查询、服务授权](../README.md#项目合伙与企业查询)入口。提醒登记只更新当前工作室的提醒状态，缴款与申报由用户在线下或正式渠道办理。

界面沿用 Android 平台 Views 和工作室配色，按 Material 3 的导航、卡片和触控尺寸设计。系统栏与键盘占用区域由 WindowInsets 处理，日期和时间使用系统选择器。原生页面依赖同一已登录的 HTTPS 工作室，只读取当前权限所允许的业务字段。离开页面或更换工作室时丢弃未完成读取的结果。[导航规范](https://developer.android.com/develop/ui/compose/components/navigation-bar) · [边到边布局](https://developer.android.com/develop/ui/views/layout/edge-to-edge) · [无障碍设计](https://developer.android.com/design/ui/mobile/guides/foundations/accessibility)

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

查看 `app/build/reports/tests/testDebugUnitTest/index.html` 获取测试结果。截图保存在 `app/build/biin-host/screenshots/`，包括总览 `overview.png`、日历 `calendar.png` 和项目详情 `project.png`。样例日期随上海时区当天变化。

`tests/fixtures.mjs` 用合成记录和内存接口执行共享的 `workspace.js`。测试用模拟 WebView 传递这些结果，运行应用的 Activity 和原生视图，检查导航、搜索、只读权限、日程重叠、草稿保护和办理确认。截图由 Robolectric 的原生图形模式生成。真实登录、WebView 引擎、设备输入法和系统手势仍需单独验收。

## 发行签名

在 Android Studio 中使用「Generate Signed Bundle / APK」，选定发行应用 ID、递增版本号，并使用发行方持有的正式密钥。仅设备内测使用调试签名。同一个应用 ID 的不同签名不能直接覆盖安装。正式密钥和密码保存在发行方受控位置，多次发布沿用相应的更新签名。
