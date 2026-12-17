# BIIN 界面与交互规范（现状索引 + 未来约束）

基于 v3.5.2 源码。新 UI 遵循现有结构，本文不是统一设计令牌已完全实施的声明。

## 现有界面入口

- OPC React 应用：`src/FilmApp.tsx`、`src/WorkspaceHome.tsx`、`src/WorkspaceNavigation.tsx`；导航按日常（概况、日历）、业务与协作（CRM/项目/协作/合同/往来方）、财务管理、成员分组；云盘/公司与设置/指南置底。根据权限过滤导航不能替代服务端鉴权。
- `src/WorkspaceNavigation.tsx` 在 <=760px 下为移动抽屉，支持 Esc、焦点约束、滚动限制。保留键盘和移动端可访问性。业务页面是独立组件、CSS 由各域使用。
- `src/baice-brand.css` 与 `src/baice-refined.css` 含历史及当前视觉样式；现有 refined 的主色变量示例 `--ink:#172235`、`--muted:#526274`、`--line:#dce4ee`、`--purple:#34598e`（遗留变量名）、`--bg:#f5f7fb`。不要误认为所有页面已完成同一套令牌迁移。变更前确认实际 CSS 导入/覆盖顺序，避免全局覆盖导致回归。
- 柏应运营中台：`network/control.html`、`control-panel.css`、`control-panel.mjs`、`release-panel.css/mjs`，与日常经营工作台是不同信息架构。
- 云端签入/客户界面：`cloud/public/access.*`、`cloud/public/collaboration/`、`cloud/public/portal/`、`cloud/public/intake/`。企业门户可按工作室配置，不给客户展示内部定价、权限、账套。
- 桌面连接与品牌：`install/connect.html/css/js`、`install/branding.cjs`、`install/personalise-windows.ps1`、`install/pack-win/TrayHost.cs`、`install/pack-mac/Menu.m`。统一程序、任意工作室个性化品牌；不改签名的包、标识、数据目录，不硬编码柏策/北双。原生 App 需另行设计。

## 设计目标与验收（后续开发约束）

1. 真实日常软件优先，操作效率胜于炫技。主要任务入口显眼（线索材料上传、待处理协作、日历冲突等），移动端主操作保证易点按；除实现所必需不增加多重对话框/按钮。
2. 一致的导航层级、表格密度、数字对齐、金额/日期格式、状态样式。常用工作流尽可能在当前页完成，不强迫用户显式触发每次 AI。已有异步任务允许后台执行，失败、待确认和本地规则回退必须直观说明，不伪装成模型完成。
3. 卡片、能力报价档位、项目资料和日历：长名称可截断但保留完整查看；委托发出与收到视觉清晰区分。报价和审批、授权与外发状态可见，金额变更需要明确反馈。
4. 用户品牌与产品通用元素分离：上传合法 Logo，保留原件，派生正方形图标，按工作室配置到工作台、门户或本机显示及快捷方式；发布门户需明确确认。不能让某个成员品牌默认覆盖其他工作室。
5. 遵循最少必要文字、真实空状态/加载/错误、可恢复操作；数据状态不依赖颜色/动画单一维度。表单防止重复提交，键盘导航/焦点/缩放/长文本与窄屏验收。新增动效短小且尊重 prefers-reduced-motion（设计要求，非现状全覆盖声明）。
6. 财务或权限修改须并列显示金额、单位、范围和确认结果；AI 识别需要可编辑、校验及明确数据来源。对外共享可见原项目名、财务、材料哪些被授权，默认隐藏无关隐私。
7. 客户门户可比经营后台更注重作品、公司介绍、品牌美感；性能和访问范围优先于复杂动效。不得复制第三方专有界面或未经许可复用资产。

## 前端修改后的最低验收

- 运行 npm run build:workspace、npm run typecheck，并选取相关浏览器测试（`tests/workspace31-browser.cjs`、`tests/calendar-browser.cjs`、`tests/drive-management-browser.cjs`、`tests/lead-browser.cjs`、`tests/planner-browser.mjs`、`tests/control-browser.cjs`），测试按需再补。
- 比较桌面常见窗口、窄屏 760px 左右及手机视图。检查菜单、表单、输入焦点、表格溢出、按钮禁用与状态、长项目名、本地与云模式。用测试数据和假账号，不把真实客户附件用于截图。
- 修改 UI 时记录源组件与涉及的 CSS、操作路径、测试结果；截图仅在有真实渲染环境时作为证据，不能虚构。
