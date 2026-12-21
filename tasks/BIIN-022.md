# BIIN-022 项目合伙、预算与企业查询

## 当前交付 · 886 企业模糊搜索

[交付提交 2213e3e](https://github.com/baize2755/biin/tree/2213e3e4301f74afe96c7054bdaa05c15058c096) · [研发分支](https://github.com/baize2755/biin/tree/feat/BIIN-022-project-partnership) · [本次工单](https://github.com/baize2755/biin/blob/2213e3e4301f74afe96c7054bdaa05c15058c096/tasks/BIIN-022.md)

基于候选 0391c81。沿用工作室和中台的企查查连接，在已有企业查询中增加独立授权的 fuzzy 场景。仅在主动确认时按页查询 886。保留本地免费筛选，既有 search 授权仍只对应 410。每页最多 5 个候选，授权、页码和关键词隔离缓存。选中候选仅回填草稿，核验或深入查询须再次确认。验收覆盖文档示例、分页、缺字段、无结果、额度、撤权、来源隔离和多端操作。禁止真实扣费与线上变更。

**补充验收完成**　[代码提交 1b5f03c](https://github.com/baize2755/biin/commit/1b5f03c34cd1fe74286579d1185fd4497fca4e51)。服务及本地包保持 3.6.0 研发候选，以本次提交与 SHA-256 为准。鸿蒙更新至 0.4.1（401），Android 和 iOS 0.2.0 继续使用原来的内嵌工作台。沿用现有 API、签名网关、凭据与授权表，无新增数据库迁移。升级及回退见[使用与验收](https://github.com/baize2755/biin/blob/2213e3e4301f74afe96c7054bdaa05c15058c096/docs/BIIN-022-使用与验收.md)，接口和费用见[企查查核对表](https://github.com/baize2755/biin/blob/2213e3e4301f74afe96c7054bdaa05c15058c096/docs/BIIN-022-QCC.md)。

- Node 24.22.3 的工作台构建、类型检查、413 项全量回归（相对前次增加 5 项）和 6 个原浏览器流程通过。企查查与工作室服务专项 18 项包含在全量中。
- 5 个产品的文档 JSON 示例已逐项离线解析。独立 Chromium 企业服务回归通过。模拟 6 家企业分两页，检查 360 像素宽度、缓存、取消、换词、核验草稿、商业登记号码和 410、886 双向隔离。没有向真实服务商提交任何请求。
- 13 项移动工作台浏览器、350 项鸿蒙可移植和 22 项鸿蒙 HTTPS 与契约测试通过。鸿蒙私有 ZIP 内 195 个仓库文件逐字节与 Git 核对，另附原 LPAPI 2.2.0 和说明。Windows x64 便携版和 macOS Universal 本地版重新打包，完成解包、内容比对及隔离 Node 与 Chromium 启动和开通检查。
- 文档列出补充产品不代表账号已开通。真实计费与境外服务器调用许可、DevEco 构建、签名和实体设备验收待核对。未合并、发布、更新 Gitee 或变更现有服务器。

### 886 修订交付校验值

```text
51e34ad6538df044da55a230b450f70da9967adead94cbf5a076d13076561f7b  BIIN-022-QCC.md
d3f9e16220a763e07b60eacdc1040b3cf557aecda0a9b77e4b5a8b12b29b9087  BIIN-022-使用与验收.md
70bf2101f7c36c62baa3c8f6b026c6b5a3a07bba52b1ca91b6efc9f33ea264af  BIIN-3.6.0-886-Source.zip
ed6d0bb3617633466271fd69640ecd8e0e2a255770422279e94f183e2b6ec268  BIIN-886-Preview.png
d89bbed70603e9cc89488fd9721072fc99963977858da54a9aba4111daabfb79  BIIN-HarmonyOS-0.4.1-API26-DevEco-Source.zip
4925589d242e41e9a6a146b8f4f247b2ae73a5c2baf42e648e15aec8e0dc32d9  desktop/独立工作台本地版-3.6.0-Windows-x64-Portable.zip
5f55192f35c8dafabb65d014057e34a2baea5f9b2e00a4225485bbc37c69a1b9  desktop/独立工作台本地版-3.6.0-macOS-universal-unsigned.pkg
```

## 东京测试站升级交接

已交付 [ChatGPT Work 执行稿](../deploy/cloud/ChatGPT-Work-BIIN-022-Tokyo-Upgrade.md)，以 GitHub `2213e3e` 为源码目标。原中台和 OPC 工作台均在原数据目录上切换，保留原账号、业务、证书及签名根。先校验完整停写备份与恢复副本，再按中台、OPC 顺序切换。程序回退沿用现账套，持续对照 443 的 Xray 原进程。已在隔离环境验证 Git 归档、Bash 与 Node 语法、只读 SQLite 检查及 11 项网关和授权测试。执行和实机结果等待 ChatGPT Work 回执。

## 首批候选归档 · 0391c81

首批交付提交为 [0391c817887601ffcf59b990141ca8e4b9eee9ce](https://github.com/baize2755/biin/tree/0391c817887601ffcf59b990141ca8e4b9eee9ce)，其中 91f3e48 之后仅补充说明与任务状态。以下验证在对应的代码版本完成。此交接分支仅存回执。代码、构建脚本和测试位于研发分支。请勿直接以交接分支为部署来源。

## 候选与验收结论

[研发分支](https://github.com/baize2755/biin/tree/feat/BIIN-022-project-partnership) 从 BIIN-021 `b8767dbfba9c855477a6f1dc7112397974e29767` 派生。服务、Web、桌面和移动工程首批提交为 `abfa8b0c2fd7d92d660a50b3a61d3d5fa63e5d46`。鸿蒙首批提交为 `666862f5a1538d2428581b7378e3a6d073ba969c`。按实际企查查文档适配的完整代码提交为 [91f3e48](https://github.com/baize2755/biin/commit/91f3e48df152eb3e78e9a0d5b2b5d765341727aa)。隔离回归通过，供试用审查。未合并、未签正式发行包、未更新 Gitee、未部署或迁移已有服务器。

[操作、份额和账务案例、备份与回退](https://github.com/baize2755/biin/blob/0391c817887601ffcf59b990141ca8e4b9eee9ce/docs/BIIN-022-使用与验收.md) · [企查查接口与计费待核表](https://github.com/baize2755/biin/blob/0391c817887601ffcf59b990141ca8e4b9eee9ce/docs/BIIN-022-QCC.md)

- 3.6.0 中台、签名网关、OPC 云端和本地工作台、三种 Windows 和 macOS 客户端。鸿蒙 0.4.0（400，API 26），Android 0.2.0（200），iOS 0.2.0（2）。后两者沿用原生导航和应用内工作台。旧服务需单独安排兼容升级。
- 固定价能力委托保留。项目合伙按项目总份额顺序认领，确认风险，未认领份额回归，按分计算预计盈亏、出资、清分以及补齐尾差。预算基于赢单材料，经同意调用豆包，允许 1 至 12 项联动调节。资金核实、票税与关联流水对账有单独入口，不自动支付、记账、开票或申报。项目份额仅记录本项目的合作约定。
- 服务来源逐项选择。自有凭据保留在工作室，中台按工作室、每日次数和企业查询用途授权代理。撤权后无自动回退。开放前需确认上游代理许可和材料授权。

## 接口和数据

- 工作台在 `/ledger/api/opc/` 下新增 `partnerships`、`budget`、`providers` 和 `company`。网关签名域放行 `/v1/partnerships` 和 `/v1/providers`，中台运营主账号单独访问 `/admin/providers`。拒绝未授权跨工作室读写。旧客户端不识别新流程，升级单端无法提供全链路能力。
- 中台 SQLite 增量创建 partnerships、partnership_readers、by_providers、by_grants 和 by_provider_usage。工作台增加 project_budget_drafts 与受保护的 workspace-providers.bin。保留历史记录、余额和附件，不迁移旧账。中台单独保护 providers.secret。部署前须备份数据、附件、凭据及对应保护文件，核对旧网关与服务。回退保留新数据并核对未完事项，禁止以旧库覆盖现有账套。

## 测试记录

1. Node 24.22.3，`npm run build:workspace`、`npm run typecheck` 和 `npm test` 通过。408 项通过，0 失败、0 跳过。相对上一整合基线 384 项增加 24 项。Chromium 上 `npm run test:browser` 6 个原流程通过，0 页面错误。工作台和中台首次开通浏览器测试各 1 项通过。
2. `node --test tests/partnership-browser.mjs tests/company-services-browser.mjs tests/partnership-tax-browser.mjs` 全部 3 项通过。覆盖授权、撤权、额度、预算采纳、票据及账套隔离和对账。
3. `node --test mobile/tests/workbench-browser.test.mjs` 13 项通过。三个独立 HTTPS 工作台与签名中台使用合成资料，顺序分配 84%、11%、5%。10,000 元开支含 500 元税，按 8,400、1,100、500 元确认，30,000 元净回款对应 16,800、2,200、1,000 元利润。未重复记账。各端测试套件分别统计。
4. `node mobile/harmony/scripts/test-parity.mjs` 348 项和 `node --test mobile/harmony/tests/*.test.mjs` 22 项通过。私有源码包 195 个仓库条目逐一回读，包含之前修复的两个 ArkTS 文件，另附核对过的原始 LPAPI 2.2.0 HAR 与打开说明。打印库不进 Git。Cloud 缺 DevEco/Hvigor，待实际编译及真机验收。
5. Android 调试 APK 构建和签名校验通过，lint 无错误、有 2 个警告，JVM 规则检查 36 项。iOS Swift 源码与 41 项地址规则检查通过。[Xcode 编译和 iOS 模拟器测试](https://github.com/baize2755/biin/actions/runs/50822515214) 通过，1 项 UI 测试覆盖首次启动时拒绝不受信任的工作台地址，未在模拟器完成全部业务验收。
6. Windows x64 便携版、macOS 通用未签 PKG 各三款，已校验应用文件与版本，在隔离环境用 Node 和 Chromium 检查启动页面及本地版开通。[管理端独立 CI](https://github.com/baize2755/biin/actions/runs/50822514980) 在 Windows 上完成 MSI 安装、包内连接页和卸载测试，在 macOS 上完成 PKG 完整展开和包内连接页测试。待真实用户设备和原版覆盖升级验收。
7. 按用户提供的接口文档逐条离线回放 410、2001、2003、2006 四个示例。2001 示例中的非标准长度代码未误判为一致。2006 同时验证风险和报告。合成上游测试和授权测试 13 项通过，浏览器使用同一适配器和模拟响应。重新生成并复查两款桌面本地包和鸿蒙源码包。其余连接客户端保留已验收的包体。
8. 额外试算 2,000 组份额和预算，共 26,255 笔模拟开支。逐笔核对总额、个人上限、分配尾差及利润合计，均通过。未写入真实账套。

## 发布前仍需核对

- 豆包和企查查未做真实付费联调。企查查依据 2026-12-21 账号文档而非公开样例路径，尚需复核真实权限、单价、失败计费、跨组织代理许可及日本部署的数据跨境限制。禁止将未返回的数据视为零。
- 需核对书面合伙协议、争议与违约处理、发票和税务归属。当前不提供锁定后的改份额、撤销已核实费用或重开清分。以合同、实际凭证和财务人员核实为准。
- 发布前需完成多端签名及真机测试，在隔离副本演练兼容升级、回退和数据核对。任何线上变更另行授权。


## 首批私有交付 SHA-256

以下为本轮实际交付包，源码压缩文件均已逐项回读。GitHub 仓库不包含打印厂商库、真实查询资料或二进制安装包。桌面归档分别含云端连接、本地工作台和管理端。

```text
4ca92a44bcd60028ee9a8bfa65c5ba15f636b2f2934e2bae85783256470d5ac1  BIIN-022-Guide.html
c2c6f5598cf4626bf3530a485f8efb1e3e513161f3144097af49b1598ca0d1db  BIIN-022-QCC.md
24e6820eabb7d2c3a63c1df3809d2803f364a2f92f49dfb974b33543f7950576  BIIN-022-使用与验收.md
a4701d6981a7d9386639020308b47a6f22f3a1976ecee375d5a8ae53fc3dc94c  BIIN-3.6.0-Source.zip
fa7d1ffe143f3235a7bc741f5820a842c51c3f7f8951ac774816ace547fc55e9  BIIN-Android-0.2.0-debug.apk
d9f92474cfc2aafc1498d30a40086bf87c8c71a415c44bf23329520163d3088e  BIIN-Desktop-3.6.0-Windows.zip
afe7720c136fdf8096c647da3f3e431ff204ff2f96a267dfa226c3a1937498ec  BIIN-Desktop-3.6.0-macOS.zip
609cc63b18f91ee0affb370344ef7f8404333655e7497d9d3add4b813456b48d  BIIN-HarmonyOS-0.4.0-API26-DevEco-Source.zip
f2e6aa18858a7515a5b0dfbcd29ea28eabd0c0b28212ae10173296afef59a298  BIIN-Mobile-0.2.0-Source.zip
```
