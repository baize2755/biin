# BIIN 质量与安全验收计划

## 原则及基线证据

测试负责人独立审查需求、源码差异、配置兼容性和实际交付。不在生产账套或客户资料上做自动化；每个测试工作区使用独立临时库、模拟客户、示例 Logo、测试密钥与隔离端口。禁止拿真实 API Key、邀请、运营密码、私钥等进入测试快照。测试结果必须标记实际执行、未执行、失败和因环境阻塞项。历史 3.5.2 本机 `suite352.log` 的摘要为 362 pass、0 fail、0 skipped（约 46 秒），这只是先前一次执行记录，不等于本轮复验，也不包含所有系统安装/线上验收。正式发版从目标提交重新运行。

## 1. 自动化入口

- 依赖安装及工作台构建后执行 `npm run guide:check`、`npm run test:guide`。对照[指南维护说明](使用指南维护.md)核实内置版、公开版和 PDF。跨端分享从无登录窗口复核，验证无业务请求、原域名、直达章节、图片、窄屏、搜索和无凭据泄露。

从干净、已选定的源码提交开始，使用 Node 24.x（24.20+、支持内置 SQLite）：

```sh
npm ci --ignore-scripts
npm run build:workspace
npm run typecheck
npm test
```

其中 `npm test` 对应 `node --test tests/*.test.mjs`。服务端测试使用已知代码中的 `tests/*.test.mjs`；UI 浏览器测试脚本需准备相应 Playwright 浏览器环境。例如 `npm run test:browser` 是 `node tests/receipt-browser.cjs`，其它 `*-browser.cjs`、`*-browser.mjs` 脚本需要按任务逐项运行并记录实际环境。不将 a11y/性能评价或 UI 截图代替业务验证。完整发布需包含下述场景；输入明细与验收预期先作为工单附件保留，不使用真实账套。

## 2. 业务、协议与安全验证切片

| 范围 | 现存测试代表（`tests/`） | 关键新增/人工复核 |
|---|---|---|
| CRM、项目线索 | `agency-crm.test.mjs`、`crm-leads.test.mjs`、`lead-intake.test.mjs` | 线索附件识别、客户选择/合并、权限、线索转项目仅执行一次 |
| 合同/项目/增项 | `contracts.test.mjs`、`project-addons.test.mjs`、`project-lifecycle.test.mjs`、`project-http.test.mjs`、`cloud-contract-textbox.test.mjs`、`signed-contract-http.test.mjs` | 含税合同总额与增项/增补合同联动；不得误入别项目；合同模板正文与附件、变更历史完整 |
| 财务和凭证 | `ledger.test.mjs`、`receipts.test.mjs`、`statements.test.mjs`、`vat-choice.test.mjs`、`reimbursement-advances.test.mjs`、`reimbursement-vouchers.test.mjs` | 项目预算/结算/回款开票、预支报销核销、带票/无票、重复入账、月结及会计数据前后核对；税务入口不泄露税号账务、不承诺代申报 |
| 协作网络/权限 | `network.test.mjs`、`control.test.mjs`、`order-inbox.test.mjs`、`project-share.test.mjs`、`partner-projects.test.mjs`、`opc-e2e.mjs` | 两至三个独立工作室，邀请只用一次、撤销和停用、签名版本和重放、接拒单、多委托供应商报价、项目卡及成本同步、只公开获授权字段；匿名/成员不得进运营管理与私有文件 |
| 文件与门户 | `drive.test.mjs`、`drive-refs.test.mjs`、`drive-naming.test.mjs`、`drive-library.test.mjs`、`project-materials.test.mjs`、`website-32.test.mjs` | 新项目/接单建项目文件目录、引用禁止删除、回收与永久删除、AI 标签/文件名整理失败保留原件；门户仅发布选定案例及 Logo，撤回链接失效 |
| 日历及 AI | `calendar.test.mjs`、`assistant-tasks.test.mjs`、`analysis-tags.test.mjs`、`project-planner.test.mjs`、`planner-files.test.mjs`、`personal-assistant.test.mjs` | 档期冲突可定位，调动影响关联节点；后台任务状态、失败提示/重试、结构 JSON 解析与错误回退，区分真实模型输出和本地规则；用模拟 provider 或单独授权的非生产 Key 进行真实接通测试 |
| 外部报销/H5 手机接口 | `external-reimbursement-http.test.mjs`、`mobile-130.test.mjs`、`mobile-contract-http.test.mjs`、`reimbursement-http.test.mjs` | 手机文件/拍照/图片、混合票据、单次链接过期/撤销与数据隔离；已有这些 HTTP 测试不代表原生鸿蒙、Android、iOS 已开发或安装通过 |
| 运营及发布 | `cloud-gateway.test.mjs`、`release-e2e.mjs`、`safecopy.test.mjs`、`desktop-pinned-ip.test.mjs`、`api-offline.test.mjs` | 版本/摘要/签名、撤回、仅授权角色访问、旧版兼容、备份恢复、错误更新回滚、HTTPS、匿名拒绝及证书轮换；实际生产升级另须批准 |

测试文件列表是基线中存在的代码依据，不把每条人工补充项写成过去已通过。额外业务需求或 bug 都要新建对应回归用例。开发者应优先复现用户真实问题（用脱敏模拟），修复后复跑该用例及影响范围。

## 3. 跨端与环境矩阵（发布目标）

| 环境 | 正式发版最低验收 |
|---|---|
| Linux 服务端（目标发行版/systemd） | 备份恢复、服务启动/停止/自启、受限监听、HTTPS 正反向、匿名拒绝、权限、证书有效与 pin、旧服务迁移方案、正常与失败的升级；生产只在授权后核验，不提前修改 |
| Windows 10/11 x64 三种 MSI | 从干净设备安装、首次启动、品牌、云端/本地/管理端选择、正确/错误证书路径、退出托盘进程、重新打开、跨版更新、卸载保留账套；真实截图/测试结果而非仅检查 MSI 存在 |
| macOS 13.5+ Intel 和 Apple 芯片三种 PKG | 对两种真实设备重复上述功能和菜单栏验证、运行权限、签名/公证/Gatekeeper 核验，不能关闭系统保护；目前 3.5.2 未证明全部真实设备通过 |
| OPC 云端跨设备 | 同一工作室两台不同电脑登录后看到一致业务与附件；网络中断准确提示且不创建假数据；退出/撤销会话有效；不同实例与账号决不串账 |
| OPC 本地离线 | 无网首次创建/登录、重启数据保留、附件独立、无云端自动同步承诺；可选协作、AI、OTA 依联网和授权 |
| 柏应管理端 | 运行 `npm run test:hub:browser`、`node tests/control-browser.cjs` 和桌面桥接测试。验证管理域与签名域隔离、刷新、过期、重发、已有账号登录、客户端重启与 TLS 失败。8790 始终保持本机访问 |
| 鸿蒙 / Android / iOS | 只有实际实现/签署并准备发布的应用才能纳入验收；分别验证兼容系统、账户、文件/拍照、后台队列、网络与证书、版本渠道、安装/更新权限；目前为规划，不标通过 |

## 4. 数据一致性、升级和回滚门禁

- 升级前冻结写入、制作并验读加密备份、独立目录试恢复，检查数据库完整性和附件。把测试记录中的源版本、目标版本、数据/附件计数、关键账目对比、异常保存，不导出真实客户内容到公开仓库。
- 测试升级路径允许版本、拒绝同/低版本、坏包和签名不符、源撤回及网络中断；失败不得默默重置账套。预启动成功后再切换。写入新业务后，恢复旧代码前必须判断数据库兼容性与新增流水如何保全。
- 协作项目与报价需核对双方项目号、委托金额、订单状态、共享字段、引用附件状态、重复/重试幂等。管理员与公司/外包员工只见授权数据。税务与财务测试只能用模拟金额并核对系统逻辑，不替代专业会计审核或税务机关申报结果。
- 接入模型服务对 401、429、5xx、超时/结构错误分别记录；恢复后任务队列不得重复生成项目、合同或入账；不以模型可访问文本接口就宣称所有 PDF/OCR/规划均正常，不通过硬编码凭据修复。
- 线上发布前需要代码审查、测试回执、SHA-256 清单、实际包签名/公证状态、备份恢复回执、目标组件版本矩阵、维护窗口及负责人确认；任何关键测试失败或未执行则限制测试范围，阻止将未经验证的平台标为正式可用。

## 5. 测试回执模板

`工单号 / 组件与版本 / Git 完整提交 / 运行环境与设备 / 运行命令与退出码 / 实际数据来源（虚构） / 通过失败及跳过数量 / 脱敏证据 / 未执行与原因 / 风险 / 回滚演练 / 复核人 / 是否达到发布条件`。截图、日志在授权环境保护；公共记录仅留脱敏摘要。发布工作线需要独立回读远端标签、发行附件及清单，不用本地可访问链接冒充已发布。
