# BIIN-030 · iOS 和 Android 原生工作台

状态 Review。主责 04，协同 02、05、06。[Linear BII-3](https://linear.app/biin/issue/BII-3) · [草稿 PR #10](https://github.com/baize2755/biin/pull/10) → develop。

## 基线与交付

- 任务分支 `feat/BIIN-030-native-mobile`，开发起点为 main 和 develop 共用的 `48c046b1d122eb1633191bcd7606b40724c5dcd4`。未修改两条主分支。
- iOS 和共享读取层 `b1cc68b`，Android 与应用内工作台刷新 `ec1ea42`，iOS 及共享日历冲突等修正 `a472464`，Android 表单保护及原生界面回归 `067113a`。程序、说明和图解交付点 `d6d2ba92ec3a9e12e08084b05a3c586d0937b6b8`。跨端模型测试与源码 ZIP 交付点 `e5a198994e9234fee226f1ca697f61d8d10b4eae`。后续验收记录对应的分支头见 PR。
- [iOS 0.3.0（3）](../mobile/ios/README.md) 用 SwiftUI，iOS 26 使用系统 Liquid Glass 导航、工具栏和强调按钮，兼容 iOS 17 起的系统外观。[Android 0.3.0（300）](../mobile/android/README.md) 用原生 Views，参考 Material 3，最低 Android 8，支持手机底栏、平板侧栏和深色外观。
- [工作台 3.6.0](../mobile/README.md) 版本字段未变。原 3.6.0 标签不包含本轮改动。鸿蒙仍为 0.4.2（402），无鸿蒙代码变更。

## 体验与边界

五个一级页面依次为总览、项目、日历、流水、我的。「往来」移至「我的」。原生列表和详情覆盖经营指标、项目预算与成本、执行排期、往来、合同、报销、工作云盘文件信息、销售线索及税务提醒。原生表单支持新建线索、添加个人日程、登记或撤销税务办理状态。登录、附件、入账、报销审批、合同编辑、AI 及协作工作流继续用应用内完整工作台。离线账套和德佟直打仍在鸿蒙端。

[数据契约](../docs/API_CONTRACT.md) 沿用本工作室登录会话及既有权限、锁账和修订检查。客户端仅开放指定操作。手机展示账套金额和概况指标时分别处理元和分，未提供的指标留空。发生多人修改或超时时先刷新核对，客户端不自动重试写入。重叠的占用档期需要再次确认。税务登记只改提醒状态，无申报和缴款。工作台前端增加原生保存后的刷新，服务端、数据库和伙伴协议未变，无需数据迁移。

## 隔离验证

2026-12-23，Linux、Node.js 24.22.3、Chromium、隔离 HTTPS 工作室及合成用户。未使用生产工作室或付费服务。

| 范围 | 结果与复跑入口 |
| --- | --- |
| 工作台 | npm ci --ignore-scripts、npm run build:workspace、npm run typecheck、npm test 的 470 项、npm run test:browser 的 6 个流程均通过 |
| 浏览器专项 | company-services、desktop-backup、finance、guide、ledger-export、maintenance、partner-projects、partnership、partnership-tax 共 10 项通过。首次 partner-projects 未找到 Playwright 浏览器，指定 PLAYWRIGHT_BROWSERS_PATH 指向使用系统 Chromium 的隔离目录后全组重跑通过，未改断言 |
| 移动工作台 | node --test mobile/tests/workbench-browser.test.mjs 共 19 项通过。验证含三家工作室、金额单位、只读排期、重叠与相邻时段、税务登记撤销、重复保存、过期版本、退出登录和表单保护 |
| 安卓 | SDK 35、JDK 21、Gradle 8.11.1，assembleDebug 和 lintDebug 通过。地址 36 项、日期 17 项、Robolectric API 35 原生界面 24 项通过。普通和截图模式各跑一次，生成 17 张合成图。Lint 0 错误、3 项提示，涉及旧版返回键兼容、API 33 属性与 WebView JavaScript |
| 苹果 | Linux Swift 6.2 解析 10 个 Swift 文件，41 项地址校验通过。Swift 直接解码 Android 测试使用的 15 份响应，核对权限、金额、搜索、时区和跨年排期通过。[首轮构建](https://github.com/baize2755/biin/actions/runs/51232550867) 用 Xcode 26.3、iOS 26.2 iPhone 17 Pro 模拟器通过 2 项界面测试，覆盖无效连接地址、五栏、项目详情和新建线索。最终应用代码在 [Xcode 26.3 复测](https://github.com/baize2755/biin/actions/runs/51235671613) 中编译成功，地址拒绝测试通过，录入线索时 UI 快照超时。arm64 池两次未分配到运行机。[最终复测](https://github.com/baize2755/biin/actions/runs/51238797772) 在 macOS 26 Intel、Xcode 26.6 上提前启动模拟器并单独执行原有断言，编译和两项 UI 测试均通过。复测提交 `fed85a5` 与先前超时版本的 iOS 和共享脚本完全一致 |
| 鸿蒙 | test-parity.mjs 的 365 项、mobile/harmony/tests/*.test.mjs 的 25 项、check-record-keys.cjs 扫描的 86 个源文件通过，未进行 DevEco 构建 |
| [图解指南](../cloud/public/guide/manual.pdf) | 新增「手机原生工作台」#mobile 和带箭头的原生示例图，公开阅读器和 PDF 同步。8 章、57 篇、59 页、46 张图。guide:pdf、guide:check 及 2 项指南浏览器测试通过（含在上述 10 项中）。第 58 页人工查看，57 个目录入口、57 个返回和全部 231 处内部链接验证通过 |

Android APK 为调试签名，版本 0.3.0（300），APK v2 验签通过。包内 workspace.js 与提交相同，SHA-256（APK）为 `82f579286fd50871a7b6aeafc3a85127eb89752d41b6f5252f8580152cfd84ab`。iOS 与 Android 源码 ZIP 回读 65 个文件，逐个比对通过。安装包和签名材料不入库。

## 产品验收与发布

1. 在独立测试工作室分别用管理员和受限账号登录。核对五栏、按月流水、项目搜索、金额与排期，确认销售账号无法获取财务信息。
2. 手机新增线索并切回完整工作台，核对同一条记录。尝试相邻及重叠时段，分别返回修改和确认安排。在其他设备先保存，再检查冲突后的草稿与记录数。
3. 检查日历与税务登记联动、撤销、文件选择和打印。检查切换工作室、退出、前后台和锁屏。检验大字号、系统手势、平板布局与 iOS 26 玻璃效果。
4. 当前仅完成研发分支和隔离测试。两端真机与已登录工作台的端到端联调、iPad、iOS 较早版本、系统打印、正式签名与分发待验收。已生成面向真机的未签名 IPA，安装前需完成设备适用的 Apple 签名。未合并、未发版、未部署、未同步 Gitee、未触发 OTA。
5. 回退时恢复上一版客户端及匹配的工作台静态资源即可。旧版保留应用内业务入口，已保存的工作室记录继续有效。

## iOS 补充交付 · 2026-12-23

在独立测试分支 `test/BIIN-030-ios-shots` 完成本次复验，基线为 PR #10 的 `98547f6c97dc37bc662453ef9e7c794f9da1319a`。未修改业务源码、权限或操作步骤，图解指南继续沿用第 58 页。

- [真机 Release 构建](https://github.com/baize2755/biin/actions/runs/51243879779) 单独检出上述基线，以 Xcode 26.3 和 iPhoneOS 26.2 SDK 编译。交付文件 `BIIN-iOS-0.3.0-3-unsigned.ipa`，包标识 `com.biin.workspace`，iPhone 与 iPad，最低 iOS 17。大小 568725 字节，SHA-256 为 `2ca6bb5db90c6fd512d7a268232fdd2d6a2f069ae402a71060d9185aef65c5ae`。
- 回读确认 Payload/Biin.app 目录、可执行位、arm64 Mach-O、LC_BUILD_VERSION 对应 iOS、版本、图标资源及 workspace.js 一致。未包含截图用例、模拟器样例入口、描述文件或签名材料。没有可用的开发者团队签名配置，当前包不能直接安装。未连接实机或提交至分发渠道。
- [模拟器运行和截图](https://github.com/baize2755/biin/actions/runs/51243509135) 通过。Xcode 26.3 在 iPhone 17 Pro 模拟器上运行 iOS 26.2。仅在临时副本中注入示例数据和导航步骤，由系统绘制原生页面。总览、项目详情、新增线索、日历、项目列表、流水各有浅色和深色两张原图，共 12 张，分辨率 1206 × 2622。
- 交付原图压缩包与 6 页浅深对照 PDF。逐张比对原图与构建产物一致。静态截图可检查底栏、工具栏及按钮外观，滚动时的玻璃变化和触控反馈仍需真机验收。
