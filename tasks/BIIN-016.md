# BIIN-016｜鸿蒙 0.3.1 真机 UI 反馈与经营数据状态

- 状态 Review。工作线 04 鸿蒙及 06 验证。基于 [BIIN-015](BIIN-015.md) 的 `8248724e0e75dc0fcda653b5183204ba5c278597`。独立分支 `feat/BIIN-016-harmony-ui-review`，提交 `e3de17a837150bad10b2756e5d0a44a29aaa46d3`，鸿蒙目录 tree `3f5f49d7df73149c526c6dd6cd09616c7ccf7303`。[固定提交](https://github.com/baize2755/biin/commit/e3de17a837150bad10b2756e5d0a44a29aaa46d3)
- 用片场账本鸿蒙设计 Skill 的单主操作、页面层级、语义颜色和系统安全区规范改版。原生详情继续使用 `NavDestination` 处理内层返回。快捷入口、手填、编辑和识别结果保持各自退出路径，未保存内容在离开前确认。[ArkUI 导航文档](https://github.com/openharmony/docs/blob/f0ad1cb3ccba07b0e15e70d33d53c74ed5d1b295/zh-cn/application-dev/reference/apis-arkui/arkui-ts/ts-basic-components-navdestination.md)
- 线索合并截图、文件和文字来源，AI 建议经核对再填入，手动表单按基本信息、联系与跟进、预算与备注分组。云盘优先展示文件，上传默认仅内部，筛选与低频操作各自通过面板和更多菜单承接。日历集中月、周、列表及分类筛选，保留明确的新建操作。底栏、日期字段和「我的」使用统一线条资源，账号头像保留实心。

## 经营概况与协作

- 原版「经营数据暂未同步」由 `/ledger/api/mobile/overview` 读取失败触发。独立 OPC 工作室在未加入柏应时可以读取自己的经营数据及财务待办。隔离 HTTPS 以未入网的工作室复现并验证。
- 本地复现较早 `83e99d7` 仍公开标示服务 3.5.0，已有移动描述接口返回 `200`，但经营端点返回 `403`。0.3.1 会用同权限移动接口区分旧版接口未提供和权限不足，同时分别处理断网、首次加载、真实空状态。临时失败时保留同一账号及同月上次成功数据，继续展示读取成功的其他模块。
- 经营接口已随 [BIIN-014 整合服务端](BIIN-014.md) 和 BIIN-015 候选提供。东京测试站实际运行提交未在本工单经授权凭据核验。手机若提示工作台未提供经营数据，再核对当前服务端提交及接口配置。

## 交付与验收

- Cloud 通过根项目类型检查、373 项全量测试、332 项鸿蒙可移植回归和 21 项鸿蒙模块及隔离 HTTPS 契约。设计 Skill 检查 45 个 ArkTS 文件，基础颜色缺项 0，已有的 `LeadPreviewRoute.id` 是传参接口字段的文本误报。深浅色共 26 个图标渲染检查通过。
- `BIIN-HarmonyOS-0.3.1-API26-DevEco-Source.zip` 为 1,099,359 字节，SHA-256 `838ebce146cad4bfd5b262103527b3cc7444fde79dca98746749647069d77ecd`。ZIP 与固定源码逐文件核对。另含 DevEco 简明步骤及哈希核验过的德佟打印 HAR。应用 `com.biin.workspace`，versionCode `301`，API 26.0.0，沿用设备已安装版本的签名可用于覆盖试装。
- 此候选等待 DevEco 真机编译、原生布局、系统手势、深色和大字号、打印验收。此次更新鸿蒙客户端和测试源码，未改服务端、Gitee、生产或 OTA 通道。
