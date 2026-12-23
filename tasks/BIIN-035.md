# BIIN-035 · 今日总览与收付重点

产品与总控，04 移动、02 工作台、06 验收。基线 `4f43f6fb7be67af2837dc77980505a3039cdda64`，分支 `feat/BIIN-035-overview`。沿用 BIIN-030 原生候选 `98547f6` 的 iOS、Android 和共享桥接及保存刷新，保留最新工作台的重置、搬家、导入能力。使用独立任务分支，合并后由[总控交接](https://github.com/baize2755/biin/blob/chore/biin-cloud-handoff/docs/PROJECT_STATUS.md)记录主线 SHA 与复验。

## 改动提案和验收

- 三端以鸿蒙为基准，今日问候、可选天气、本月客户实收与供应商实付、四项次级指标、横向记线索、排期、待办及项目。用截图同量级及超长金额检验单行显示、深色和窄屏。保留权限、导航和完整分位。
- 经营概况只追加两个分单位字段，沿用工作台收付口径和 finance.read 校验。新增同源今日简报和按城市查询天气。只用已有 AI 通道与权限，最小化输入，缺少服务时可独立浏览。不得默认读取定位、上传账套或泄露用户资料。
- 同步网页及图解指南。用合成资料核对兼容旧服务器、受限角色、无连接、空状态、真实零值、交互和各端构建能力。柏泽已授权测试通过后合入 develop 和 main，不发布、不部署。

## 交付内容

- [PR #17](https://github.com/baize2755/biin/pull/17) · [BII-8](https://linear.app/biin/issue/BII-8)，00 总控，04 移动端，02 工作台，06 质量。产品负责人已授权完成测试后合入 develop、main。服务版本字段保持 3.6.0，历史标签不变。
- [BIIN-030](BIIN-030.md) 的 [候选 PR #10](https://github.com/baize2755/biin/pull/10) 与本次原生工作台一并纳入。对照从 `48c046b` 到 `98547f6` 的全部 64 条路径，核对原生页面、会话、桥接、工作台保存后刷新及原测试。先移植到更新的工作台，再用 `6b8e5b8` 保留候选历史。与 `1737517` 同树，无须再次合入旧版客户端或指南。
- `f23d180` 统一收付、今日简报和按城市查询，`6f87572` 增加前台定位和本机匹配，`753b3a6` 补齐 iOS 小眼睛。鸿蒙、Android、网页、图解指南与回归见 `1737517`。模拟器截图流程见 `3de78df`，超大金额与负余额回归见 `a212ce7`。
- 手机以鸿蒙的信息顺序为准。淡色渐变承载问候、星星与天气，经营情况优先列出本月客户实收与供应商实付，其他四项两列显示，宽度或字体变化时调整排列。长条「记线索」在指标下方，排期、待办和项目用列表。保留系统导航、无障碍操作和减弱动效支持。网页保留原有快捷操作，新增今日简报、天气和金额开关。
- 「经营情况」旁的小眼睛隐藏首页六项金额和关联待办等金额文本，再点恢复显示。按设备、工作台和账号记住选择。详情页继续按原有权限显示，开关不变更数据和权限。移动端新建线索、保存日程或登记税务后，已打开的工作台首页立即重读待办与简报。
- 设计参考 [鸿蒙 UI Design Kit](https://developer.huawei.com/consumer/cn/doc/HarmonyOS-Guides/ui-design-introduction/)、[Apple Materials](https://developer.apple.com/design/human-interface-guidelines/materials) 与 [Material 3 Expressive](https://design.google/library/expressive-material-design-google-research)。各端使用本地绘制的天气动效。详见[移动端说明](../mobile/README.md)和[图解指南](../cloud/public/guide/manual.pdf)第 6、61 页。

## 接口、权限和数据

- [API 契约](../docs/API_CONTRACT.md) 规定同源工作台的 `mobile/overview`、`mobile/brief`、`mobile/weather`。按已入账流水的日期和金额计算收付，扣除对应退款，金额以分传输。仅开票、未收款和非现金确认不计入实收实付。旧服务缺字段时显示待核对。账务数据库、协作签名、导入、搬家和备份格式不变。
- 今日摘要按北京时间、已有日历范围和账号权限生成。打开首页不请求模型。工作台主账号已连接豆包后点「AI 简报」才可能计费。仅向现有通道发送时段与分类计数。30 秒限流，按账号、连接、日期和事实缓存建议最多 30 分钟。校验返回文本、会话和授权后才展示，失败可继续看工作台摘要。
- 初次不定位。主动选择「使用当前位置」才申请前台位置权限，设备在 65 公里内匹配最近的支持城市。拒绝、超时或超出覆盖范围可手选。当前 396 个城市，地点来自内置目录，部分中心点选自 [Natural Earth](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-populated-places/)。仅提交城市名。工作台使用城市中心查询 [MET Norway 小时预报](https://api.met.no/weatherapi/locationforecast/2.0/documentation)，保留缓存、并发控制及 [CC BY 4.0 署名与转换说明](https://creativecommons.org/licenses/by/4.0/)。天气故障不影响其他功能。

## 隔离验收

只使用合成资料、回环 HTTPS、隔离账号与模拟设备。未访问真实账套或调用收费 AI。实测公开城市中心的预报可读取，浏览器地理位置、天气分支和付费模型响应使用受控样例。

| 范围 | 已验证 |
| --- | --- |
| 工作台 | Node 24.22.3，npm ci --ignore-scripts、build:workspace、typecheck、npm test。548 项通过，含收付口径、权限、旧服务、AI 最小输入、限流和天气缓存 |
| 网页 | Chromium 6 项核心业务、首页专项、企业服务、资金和合伙专项通过。7 种宽度从 320 到 1440，22 笔大额流水、负余额、隐藏后页面及读屏、刷新保持、拒绝定位后切换城市、按需生成均通过 |
| 兼容与隔离 | 11 项额外浏览器回归通过，覆盖桌面备份、工作台导出、34 MiB 合成片场账本导入及两项离线检查、维护、合伙与税务、委托缓存刷新后重置、空白新机向导、两站迁移 |
| 指南 | guide:pdf、guide:check、test:guide 两项通过，8 章 60 篇 62 页 49 张图。回读 PDF 的 243 个跳转目标和目录 60 个入口，复核第 6、61 页的箭头 |
| 移动端与工作台 | node --test mobile/tests/workbench-browser.test.mjs 共 20 项通过，含三个隔离工作室的协作、保存刷新、受限账号、冲突保护 |
| 鸿蒙 0.4.3（403） | test-parity 377 项、HTTPS 契约 25 项和 91 个源文件 Record 键名检查通过。本环境没有 DevEco、Hvigor 和厂商打印 HAR，未构建 HAP |
| Android 0.3.1（301） | SDK 35、JDK 21、Gradle 8.11.1，assembleDebug、lintDebug、Robolectric 35 项、地址 36 项和日期 17 项通过。Lint 保留 3 条旧兼容性与 WebView 提示。核对调试 APK 签名以及包内共享脚本，验看手机、窄屏、金额隐藏、深色和大字体样例 |
| iOS 0.3.1（4） | Swift 6.2 解析真机和模拟器条件分支，41 项地址校验及 18 份跨端响应解码通过。Xcode 构建和 3 项界面测试通过，详见下文 |

[iPhone 模拟器运行记录](https://github.com/baize2755/biin/actions/runs/51329279475) 对应 `753b3a6`，与本轮集成的 iOS 和共享桥接源码逐字节一致。Xcode 26.3、iPhone 17 Pro 模拟器上验证了连接地址拦截、五栏导航、项目与线索、超长金额小眼睛、简报、天气切换和受限用户界面，3 项全部通过。该次浅色与超大金额截图有效，深色首次截图过早。[截图复验](https://github.com/baize2755/biin/actions/runs/51331648167) 改为在已打开的页面切换外观并等待渲染。工程当前 Swift 5 语言模式下，Xcode 提示定位代理在未来 Swift 6 模式下需复核主线程隔离，另有既有 WebKit 异步建议与未使用 AppIntents 的提示。没有验证真实定位弹窗与硬件精度。

导出鸿蒙源码 216 个文件、iOS 与 Android 源码 79 个文件，回读比对 Git 文件内容一致。Android 调试 APK 的 SHA-256 为 `c6e63c584846444ea2cd0e6a18089cf81a5103b7b0d54856e9236582526da80b`。

## 合并前城市名称复核

[PR #17](https://github.com/baize2755/biin/pull/17) 进入 develop 后，从 `3df0240` 新建 `fix/BIIN-035-weather`。城市数据中的 Anxi 误标为「安溪」，对应坐标在甘肃原安西县。按[甘肃地方志《瓜州年鉴》](https://www.gsdfszw.org.cn/gsxnj/jqs_304/gznj/202403/P020240318579802534076.pdf#page=70)和[福建安溪县政府的县域介绍](https://www.fjax.gov.cn/zjax/)核对，更正为「瓜州」，加回归断言。总数、城市中心坐标、定位策略和客户端不变。

## 升级与回退

完整功能需同步升级工作台程序以及各设备客户端。服务端保留既有账号、数据、证书和附件。部署前另行核实目标实例、备份和回退点。可回退到对应的旧客户端与工作台程序，无数据库降级操作。实机检查包括授权与撤销、真实定位、带大字号和辅助功能的窄屏、设备切换与锁屏保护。未执行部署、Gitee 同步、OTA 或正式签名分发，未在真实设备验证。
