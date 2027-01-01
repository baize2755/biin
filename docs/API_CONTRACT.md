# API 与数据契约

本文以 3.5.2 交付包为起点，按工单维护接口索引。改动公共接口时同步更新本文、消费端和契约测试。

## BIIN-050 · 服务来源与双入口自检

- 现有成员通道 POST /v1/providers 的 grants 在已授权服务上可附 readiness，值为 ready、missing 或 unreadable。仅反映中台存储可读性，不代表外部服务商可用。旧中台省略此字段时保持兼容。管理端 status 的同名字段仅供主管理员。供应商鉴权失败及出网异常返回固定提示与 422，限流返回 429。
- 工作台主账号 POST /ledger/api/opc/providers 的 status、grants 可附 notice、各项 problem 和 recovery。后者包含当前 origin、code、revision、providers。主账号核对后发送 action 为 reconnect、confirmed 为 true，并带回 revision 和 providers。服务器重新核对当前成员、原有选择、实时授权及凭据可读性。仅修复旧绑定，不改变自有服务或授权范围，不调用付费接口。
- 原号恢复限原签名入口、原编号和可证明的原选择。换号或缺少证明不自动迁移。升级包和协作附件允许较长等待，所有连接继续使用保存的签名入口，不跟随重定向，不改端口重发。

## BIIN-045 · 税务日历与协作入口

- 工作台 /ledger/api/mobile/tax-reminders 在原财务读权限下返回 calendar，包含 enabled 与 kinds。各 events 项附 calendarSelected。设置以 settings.taxCalendar 按工作台保存。未设置沿用全部适用事项，非法旧值按关闭处理。kinds 仅接受无重复的 vat、cit、pit、stamp、ad、input、yearend、annual、evidence，开启至少一项。不会扩展实际税费种或改变日期与登记。
- POST 使用原 revision 和可选 month。action 为 calendar 时只提交 calendar，须先核定纳税身份。configure 可连同原 profile 一起提交 calendar，省略时保留原选择。需财务读写和设置管理，版本冲突返回 409。税务详情仍返回完整事项，独立提醒、内部催票与外部日历相互独立。
- 工作台 /ledger/api/mobile/overview 的 items 增加 kind 为 tax 的临近、当日与过期未登记事项。id 加 tax: 前缀，target 是原事项 ID。内部日历按原财务读权限列出选中类别，不用于伙伴忙闲、冲突或公开大屏。
- 中台 3.6.2 使用 BIIN_PUBLIC_ORIGIN_ALIASES 明示同一主机旧 HTTPS 入口。[部署约束](BIIN-045-HUB.md)。旧入口 GET /health 及 POST /v1/state 带原 origin 与 canonicalOrigin。工作台不跟随签名 API 跳转。恢复邀请与原地址端口不同时只向已保存的原地址探测，严格核对一对地址后仍在原入口完成原号恢复，不改写历史关联。

## BIIN-043 · 原号恢复和本地连接管理

工作台沿用 `/ledger/api/opc/` 下的本工作室管理员及既有管理、财务读取和采购审批权限。POST 只收同源 JSON。下表仅列新增或扩展行为。

| 请求 | 行为 |
| --- | --- |
| GET connection | 直接读工作台本地凭据，返回 `{origin,code,revision}` 或 null，无法证明中台是否在线。仅返回本地尚未确认撤销的连接。 |
| GET state | 在线的完整状态增加 revision。无连接但仍有上次成员资料时提供 previous 摘要。已确认撤销时还返回 revoked。普通网络异常继续返回错误，不误报成新工作台。 |
| POST restore | 必须有 `confirm: true`、revision 及 invitation。由本地记录确定原号，要求同一 origin。中台须核对绑定该号的恢复邀请。 |
| POST replace | 同样要求显式确认、revision 与邀请，另需公开名称 name。允许换中台或号码。收到并校验完整快照后才切换。 |
| POST forget | 只收确认与 revision，本地归档关联并移除凭据。不需要中台应答，不调用远端解除。已签发的分享及远端授权独立管理。 |
| POST disconnect | 继续要求确认并请求中台真正解除。新版网页附带 revision，传入则校验。只有明确的授权已失效或断开成功才能清除连接。 |

revision 只用于检测陈旧确认，按代更新，不代替登录与权限检查。连接写操作进入原有串行队列。临时接入私钥仅在原加密连接文件中暂存，用于领取成功而应答丢失后的重试。原中台同号可取回加密归档内的委托和资金关联。普通断网不改变档期共享。明确断开并重新接入后，须复核共享与中台服务授权。

中台 `POST /v1/join` 保留普通加入的签名格式。新增原号专用载荷 `{ticket,restore}`，restore 为六位号码。中台在已有领取事务内先核验邀请对应的原号，再处理首次领取或同一签名者重试。纯恢复请求无新建成员所需的 name，老中台会在领取之前拒绝。先升级中台，后升级工作台。旧工作台和手机的普通 join 保持兼容，不会自动获得新网页的原号核对流程。号码的唯一范围是单个中台，不能用服务器 IP、域名或号码直接恢复已撤销的访问权限。

## BIIN-036 · 页面提示和项目入口

工作台同源路径前缀为 `/ledger/api/mobile/`。请求使用现有工作台本地账号会话，拒绝跨站请求。登录、激活、纯离线端和运营中台只显示本机提示。

| 请求 | 输入 | 结果 |
| --- | --- | --- |
| `GET guide?topic=project` | 恰好一个固定主题，完整枚举见 [page-guides](../lib/page-guides.mjs) | `{summary,canAsk,ai:false}`，不请求模型 |
| `POST guide` | 主动点击后提交 JSON `{"topic":"entry"}`，上限 128 字节，无其他字段和查询参数 | `{summary,canAsk:true,ai:true}`。示例为限长纯文本，禁止作为操作执行 |

仅独立工作台中具有完整管理权限和项目读取权限、已连接服务的主账号可生成。请求只使用目录中的标题、步骤与注意事项。每工作台进程串行，至少间隔 15 秒。相同主题、账号和连接可复用 30 分钟。模型应答后复核账号与连接，失败不缓存。未知主题返回 400，未登录 401，无权或连接变化 403，过大 413，类型错误 415，不合规输出 422，频繁请求 429。服务失败或旧站不支持时保留本机帮助。

iOS 与 Android 的受控桥新增 `guide` 和 `projectAction`。前者仅接受主题及布尔生成标记。项目列表返回 `canCreate`，项目详情返回 `canEdit/canRecord/canContracts/canLifecycle`。后者限定 `create` 或携带项目 ID 的 `entry/contracts/lifecycle/edit`。操作前确认当前身份和项目可见性。项目账务新建、编辑和记业务沿用账套财务读写校验，合同需财务可读，全周期按项目或财务可见范围打开，节点更新权限独立核对。表单未完成、旧页面或未接管操作返回 409，不能借此命令保存记录。

## BIIN-035 · 多端今日总览

网页、鸿蒙、iOS 和 Android 复用工作台同源接口。下表路径统一以 `/ledger/api/mobile/` 开头。简报和天气要求本工作室已登录账号至少具有 `project.read`、`finance.read`、`sales.read` 中的一项，拒绝跨站请求。对原有数据库、协作协议和账务计算规则无迁移要求。

| 操作 | 返回与边界 |
| --- | --- |
| GET overview?month=YYYY-MM | 限 `finance.read`。保留 month、metrics、items。metrics 在 receivable、revenue、grossProfit、bank 之外增加 customerReceived、supplierPaid，均为整数分。无财务权限返回 403，无效月份返回 400 |
| GET brief | 返回 date、greeting、summary、ai、canAsk、projects。按北京时间确定今天。只有具备项目读权限且未受项目范围限制的工作室管理员可以获得 agenda。最多 12 项当日安排和 3 个进行中项目，受限用户仅接收获授权的项目。读取使用既有工作台数据及可用的建议缓存，不触发模型 |
| POST brief | 独立工作台上同时具备完整日历读取权限、工作台主账号身份与可用 AI 连接时允许。要求同源 JSON 空对象 `{}`，不带查询串。仅发送时段和分类计数，结果须通过格式、当前身份与连接复核。新增生成请求间隔至少 30 秒，繁忙或过频返回 429。相同账号、连接、日期与汇总的建议可在 30 分钟内复用 |
| GET weather | 返回 cities 城市名列表和 places 城市中心列表，每项含 city、lat、lon。客户端可手选，或在用户启用并授权后在设备上匹配 65 公里内最近城市 |
| GET weather?city=杭州 | 仅接受目录支持的城市名，返回 city、temperature（摄氏整数）、condition（sun、cloudy、rain、snow、fog、storm）、label、asOf。未知城市返回 400，服务繁忙或不可用时可稍后再试。工作台仅用预设城市中心坐标请求 MET Norway，设备坐标留在客户端 |

[收付口径](../lib/ledger.mjs)使用当月 entry 流水。客户实收为 `sale_bank + receive_ar + receive_advance − refund_client − refund_advance`，供应商实付为 `vendor_bank + pay_vendor + prepay_vendor − refund_vendor`。保留负数和真实零值。旧服务缺少字段时使用「待核对」或「—」，不从确认收入推算。首页小眼睛仅切换客户端显示，偏好按工作台和账号保存在本机，隐藏时向界面和读屏提供遮挡文本，服务端权限与返回值保持不变。

[简报和收付测试](../tests/home-brief.test.mjs) · [网页总览](../tests/home-browser.mjs) · [鸿蒙服务契约](../mobile/harmony/tests/server-contract.test.mjs) · [原生桥接测试](../mobile/tests/workbench-browser.test.mjs)

## BIIN-033 · 从旧站自动安装空白服务器

[操作指南](备份恢复.md) · [状态机](../cloud/server-move.mjs) · [标准安装](../deploy/cloud/STANDARD.md)

独立工作台的 `GET /ledger/api/maintenance` 追加 `serverMove`。缺少字段或 `enabled=false` 时保留原有文件路径。新接口为 `POST /ledger/api/maintenance/server-move`，同源 JSON，禁止查询串。只限具备管理及财务读写权限的主账号。异步受理返回 202 和 `{serverMove}`，不代表安装或切换成功。继续轮询原 GET。错误不回显远端输出、密码或完整请求。

| action | 输入与边界 |
| --- | --- |
| identify | `domain`、`username`、`port`、`currentPassword`。复验旧站密码，限制独立公网 IPv4 和登录端口，仅读取 ED25519 主机指纹 |
| check | 同会话的 `id`、`verified=true`、`region`（outside 或 mainland）、新机 `password`。再次核对解析及指纹，通过单次 SSH 连接以固定流程检查空目标。不得在浏览器持久化或记录密码 |
| start | 同会话的 `id`、`agreeTls=true`、`confirm=true`、旧站 `currentPassword`。再次验证后才允许安装并申请证书 |
| cancel | 同会话的 `id`。只允许 identifying、identity、checking、ready 阶段 |

`serverMove.stage` 从 idle 经 identifying、identity、checking、ready、installing、backup、sending、verifying、activating 到 completed，出错为 failed 或 uncertain。核对阶段另一个登录会话只见 busy。两次等待用户确认均限 10 分钟。按阶段返回 id、domain、ip、username、port、fingerprint、expiresAt、done、total、message、paused。工作台 3.6.3 起 ready 阶段额外提供 version，供主账号确认新站即将安装的版本。旧服务无此字段时，界面仍可继续。拒绝用户指定地址覆盖、远程命令、文件路径、脚本或信任绕过。没有通用 SSH 代理接口。

新机安装完毕且仍禁止启动后，旧站才暂停。临时程序包与试恢复备份放在旧站数据目录外。启用前持久化阶段记录，只有收端确认启用且公开 HTTPS 健康检查成功、返回版本与当前工作台一致才标记完成。中断后区分启用前、可能已启用和已完成。后两者禁止普通 resume、重置、导入、升级或再次切换。重启不会解锁旧站。无业务数据库结构变更。既有 `.baice`、`.flbackup`、重置、预配对接口仍可独立使用。

## BIIN-032 · 整站搬家与工作台重置

[向导](备份恢复.md) · [任务与验收](../tasks/BIIN-032.md) · [切换前检查](../lib/workspace-replacement.mjs) · [启动恢复](../lib/workspace-swap.mjs)

沿用独立工作台主账号、管理权限、同源、受信任传输、无查询串及密码复验限制。整站接收和重置还要求有财务读写权限及新版启动服务。旧版服务缺字段时客户端保留原有入口。以下路径相对 `/ledger`，提交使用 JSON，只有文件段使用二进制。

| 请求 | 行为 |
| --- | --- |
| GET /api/maintenance | 增加 `movePaused` 和 `workspaceSwapEnabled`。专用备份增加 `purpose` 和 `downloaded` |
| POST /api/maintenance | 原 `backup` 可加 `purpose: "move"` 或 `"reset"`。前者先持久暂停旧站的业务请求，后者绑定当前登录并记录业务摘要。均要求独立备份密码和登录密码，均在隔离目录试恢复。未指定用途时保留普通备份行为 |
| GET /api/maintenance/download/{id} | 按原协议下载，仅完整传输完成后记录下载成功。重置备份限发起会话查看与下载。服务端无法感知用户是否保留了本地文件，另需主动勾选 |
| POST /api/maintenance | `action: "resume"` 与 `currentPassword` 只解除旧站暂停。已暂停的旧站可登录、重新打包、下载或取消搬家。禁止工作台业务、分享、外部提交、升级与其他切换 |
| POST /api/workspace-change | `start` 传 `size`，仅空白目标返回 `id, chunkSize`。同一工作台限一个整站上传。临时目录和文件名完全由服务端指定 |
| POST /api/workspace-change/chunk | `application/octet-stream`，头 `X-Import-Id`、`X-Import-Offset`。顺序追加，每段最多 4 MiB，返回下一 `offset` |
| POST /api/workspace-change | `preview` 传 `id, password`，隔离验证归档、账号、数据库、附件和云盘，返回 `id, summary, expiresSeconds`。摘要仅含工作台名称和记录、项目、账号、文件数。30 分钟空闲过期，用 `cancel, id` 取消 |
| POST /api/workspace-change | `restore` 传预检的 `id`，或 `reset` 传 1 小时内完整下载的 `backupId`。均需 `currentPassword` 和 `confirm: true`。202 的 `{accepted:true,id}` 仅表示已受理，禁止自动重发 |
| GET /health | 仅当 `X-Workspace-Change` 匹配最后受理且已结束的操作时，附带 `workspaceChange: {id,status}`。状态为 `completed` 或 `failed`。切换中可能短暂断连或 503。失去回执时只查询并重新登录核对 |

向导不接收服务器命令、路径、主机名或证书。整站备份只用于受控的自有工作台。接收时保留目标的发布信任，撤销旧会话和未完成的激活、开通、外部报销邀请。新站使用归档内的业务凭据。重置使用新的内部密钥，只保留本地主账号登录和名称，恢复默认设置与当月启用日。在用目标不会被整站导入或片场账本导入直接覆盖。

切换前暂停接入，等候工作进程退出，复核目标业务摘要和待启用目录的完整性。临时文件、自动备份、会话及瞬时认证活动不计入业务变化。重置核对日历时按记录键排序，仅在识别出标准委托缓存格式时忽略最外层同步时间。成员身份、委托内容、个人日程和其他资料仍参与比对。该规则不改变备份内容、空站限制或待启用目录的校验。同文件系统重命名并持久记录中间状态，候选工作台启动成功并写入完成记录后才开放服务。失败优先回到原目录，目录身份不确定时拒绝创建新库。部署必须同时更新启动器和服务文件，旧启动器单独接收 OTA 时不开放目录切换。旧版在线配对通道和原有账套接口保留。

## BIIN-031 · 导入片场账本

[任务与验收](../tasks/BIIN-031.md) · [操作说明](备份恢复.md) · [上传与会话](../cloud/filmledger-import.mjs) · [账套校验与写入](../desktop/filmledger-import.mjs)

独立工作台使用 `POST /ledger/api/maintenance/filmledger`，请求体为 JSON，分段请求单独使用下表的二进制路径。仅限本工作台已登录的主账号，要求管理员身份、`finance.read` 和 `finance.write`，排除受限员工。云端使用已配置的 HTTPS 来源，本机版限本机工作台地址。每次请求核对同源和会话，不接受查询串。任务绑定工作台、主账号及本次登录会话，临时 ID 不能替代登录凭据。

| 操作 | 请求 | 成功结果 |
| --- | --- | --- |
| 开始 | `action=start`，`size` 为完整文件的字节数 | 返回 `id,chunkSize`。每个工作台一次处理一份临时备份 |
| 顺序上传 | `POST /ledger/api/maintenance/filmledger/chunk`，`application/octet-stream`，请求头 `X-Import-Id` 和 `X-Import-Offset`。从 0 开始，每段最多 4 MiB | `offset` 为下一段的首字节位置，客户端核对后再继续 |
| 试导入 | `action=preview` 和 `id`，须已收齐文件 | 返回 `date,records,projects,entries,contacts,contracts,files,audit,settings,expiresSeconds`。数量按来源统计，`settings` 表示是否包含设置。有加密收款资料时附加正整数 `encryptedBills`，按来源报销单编号去重，包含操作历史。预览不写目标账套 |
| 确认 | `action=confirm`、`id`、布尔值 `confirm=true` 和当前主账号登录密码 `currentPassword` | 成功返回 `ok=true`、新 `revision` 和来源摘要。确认操作不得自动重试 |
| 取消 | `action=cancel` 和 `id` | 返回 `ok=true`。试导入中取消会在工作线程结束后清理。开始正式写入后不可用此操作撤销 |

- **文件范围。** 接受原始未加密、无压缩的 ZIP32 账套，文件最大 4 GiB 减 1 字节，单项不超过 256 MiB。清单为 `filmledger-full-backup` 第 1 版，数据为 `filmledger-offline` 或 `filmledger-cloud` 的 schema 1。核对目录、文件头、大小、CRC、清单 SHA-256、业务引用及原件。拒绝混合归属，统一把有效附件归到本账套，保留原 ID。独立账号、云盘、客户管理和协作凭据不随账套导入。
- **片场账本历史格式。** 支持旧版 `manualDelete` 记录的特定空快照组合，保留删除历史。只允许外部报销单及其对应历史在顶层携带符合格式的加密收款字段，核对单号、回执及同一单据的密文一致性。仅校验密文格式，不代表能在新站解密。旧站收款密钥不随账套导入。摘要、账套和历史读取接口不返回密文。协作资金关联、云盘及客户管理依赖仍阻止账套导入。
- **写入保护。** 上传空闲和预览有效期各为 15 分钟。临时工作台试导入后，确认时再次核对密码、会话、文件摘要、账套版本及空白条件。写入前生成并回读 `auto-backups/before-filmledger-*.flbackup`。在事务内写入业务、操作历史、项目编号进度和 `import-filmledger` 记录。出现原件冲突则拒绝覆盖，回滚数据库并撤回本次已放置的原件。
- **错误处理。** 认证或权限问题返回 401 或 403，文件格式、大小、媒体类型错误可返回 400、413 或 415，任务过期、偏移不符、目标已使用或校验后发生变化可返回 409。确认响应丢失先刷新核对账套。旧服务不支持此入口时应升级目标工作台，禁止自动改用旧版覆盖恢复接口。
- **验证入口。** [归档与回滚](../tests/filmledger-import.test.mjs)、[权限与会话](../tests/filmledger-http.test.mjs)、[跨服务器浏览器演练](../tests/filmledger-browser.mjs)、[本机自检](../tests/filmledger-offline-browser.mjs) 使用合成测试资料。真实账套可用性须单独核对。

## BIIN-030 · iOS 与 Android 的应用内数据读取

BIIN-030 的原生桥接沿用工作台 HTTPS 会话和权限，BIIN-035 扩展总览、简报和天气。以下路径以 `/ledger/api/` 开头。

| 客户端操作 | 工作台请求 | 约束 |
| --- | --- | --- |
| overview | GET mobile/brief，按权限读取 crm 和 mobile/overview?month=YYYY-MM | 财务读取取决于 finance.read。缺少财务权限时只提供获授权的线索或项目。记线索使用 CRM 权限和修订号 |
| brief | POST mobile/brief | 主动请求，提交空对象。返回当日简报展示字段 |
| weather | GET mobile/weather，可带 city | 不带城市时返回目录，带城市时返回预报 |
| projects、entries、contacts、contracts、reimbursements | GET data，按 next 游标翻页 | 读取本账号可见记录，页间修订号不同则丢弃结果。流水按月筛选，账套金额用元，概况与项目指标用分 |
| project | GET projects/overview?compact=1&projectId=… | 按项目授权，核对返回的项目 ID。未下发的指标不显示 |
| leads、createLead | GET / POST crm | 新建使用 save_lead、revision 及每份表单独立的 requestId，重复保存受服务端校验 |
| calendar、createEvent | GET calendar/state，POST calendar/personal | 公司管理员与项目读写权限。使用 personalVersion，按北京时间处理。占用档期前检查重叠，选择继续后才发送创建请求 |
| tax、markTax | GET / POST mobile/tax-reminders | 显示所选月适用的指标，按 canConfigure 提供登记和撤销。仅提交 mark、revision、month、id、done |
| drive | GET drive/state | 列出当前可见且未回收的文件信息。文件打开、下载及编辑沿用工作台 |

`mobile/shared/workspace.js` 随两个应用打包，仅在已验证工作台顶层文档运行。SwiftUI 与 Android Views 调用 `BiinMobile.request(id, action, input)`，以 UUID 关联请求。受理返回 1，不支持的动作、重复编号或超过并发限制返回 0。每次先核对 `info` 的本地账号身份，凭据留在原会话中。原生端接收展示所需数据，不能指定任意请求地址、方法或请求头。

- `take(id)` 等待期间返回空字符串。完成时只返回一次 JSON，基础字段包含 ok、status、error、title、subtitle、revision、canWrite、metrics、items。总览额外返回简报、获授权的 agenda 与 projects，以及按工作台来源和账号派生的 accountKey，供本机偏好分区。详情字段是 label/value 对。离页或切换工作室后取消读取并丢弃结果。取消不能撤销服务端已经提交的记录。
- 401 要求重新登录，403 表示权限不足。409 表示表单尚未处理、数据变化或需要核对提交结果。412 是客户端档期冲突提示，返回修改或本次明确选择继续。客户端的 confirmOverlap 只用于确认当前提交，不写入服务端。超时和冲突后先核对，禁止自动重放。
- 已确认的原生写入通过同页 `biin-mobile-saved` 事件通知工作台。事件只带动作名，业务页面自行重新读取。旧工作台不监听时可手动刷新。旧客户端原有的 open、ready、canLeave 仍可用。

回归见 [隔离 HTTPS 验证](../mobile/tests/workbench-browser.test.mjs)、[Android 原生界面](../mobile/android/README.md) 和 [iOS 模拟器](../mobile/ios/README.md)。

## BIIN-029 · 工作室税务提醒

- 独立 OPC 同源路径 `/ledger/api/mobile/tax-reminders`。限本工作室已登录账号及 `finance.read`。匿名 401，无权 403。GET 可带 `month=YYYY-MM`，默认北京时间当月。返回 `today,month,revision,profile,periodProfile,events,evidence,tips,canConfigure,canAnalyze`。运营中台、伙伴接口和公开日历不提供账套税务数据。
- `profile` 为现行配置，缺省身份 unknown。`periodProfile` 用于所查月份的核算。首次配置前不推断身份。变更从当前月开始，history 按 before 排列，以该月为不含上界。dates 为按节点 ID 核定日期，done 为工作室已登记的日期。两者仅供提醒。日期均为 YYYY-MM-DD。明细和汇总金额字段以 Fen 结尾，单位为分。税差 null 表示不适用或不能测算，不得补零。
- POST 须同源 JSON，不接受查询串。保存需额外具备 `settings.manage` 与 `finance.write` 并带最新 revision。使用 action=configure 时，profile 仅收 vatType（general 或 small）、vatCycle（月 month 或季 quarter）、citCycle（月、季或 off）、布尔值 pit、stamp、ad，及整数 leadDays（1 至 30）。action=date 传 id 和 dueDate，空字符串恢复参考期限。action=mark 传 id 和布尔值 done。写入沿用工作室设置记录与审计，冲突 409 先刷新，返回新面板。
- action=analyze 可带 month，限拥有上述权限并已连接模型的主账号。只送汇总和候选核对项，按限定结构排序。返回 analysis，复核会话与账套版本，不持久化。未配置为 409，忙时 429，异常输出 422。无后台自动模型调用。
- 授权工作日历新增 kind=tax，ref 为节点 ID。只读、非忙碌。申报需在正式渠道完成。见[税务说明](财税工作流.md)和[移动端对照](BIIN-029-移动端对齐.md)。

## BIIN-028 · 图解指南

- 独立工作台 `GET` 或 `HEAD /ledger/guide/` 返回固定公开教程。`#intelligence` 等章节片段由浏览器处理。静态白名单仅含阅读页、脚本、样式、登记的 PNG 及 `manual.pdf`，不提供元数据 JSON、目录遍历或上传能力。阅读器自身禁用网络连接，不加载登录桥，不读取实例数据。无需开通令牌。
- 登录后的工作台用 `GET /ledger/api/guide/manual.pdf` 直接下载同一文件，兼容客户端的同源 API 下载规则。未登录仍返回 401。匿名整本 PDF 入口是 `/ledger/guide/manual.pdf`。分享固定网址，单篇锚点只控制初始位置。保留原业务权限。
- 详见 [BIIN-027 维护接口](../tasks/BIIN-027.md)。备份、导出与迁移均不属于公开指南路径。

## BIIN-024 研发增量 · 资金与收益

- 公开前缀下的 `POST /ledger/api/opc/finance` 要求同源 JSON、工作室管理员和已有协作管理权限，另需 `project.read`、`finance.write`。服务健康能力为 `joint-finance`。工作台只在本地处理 `explain`、`bind` 和 `post`。本地入账核对本方项目、版本、凭证和账期。进入详情只读。
- OPC 经原签名网关请求 `POST /v1/finance`。读取 `list`，或凭合作 id 与 lineId 取 `file`。变更使用 `settings`、`submit`、`review`、`invoice`、`vendorPaid`、`recognize`、`pay`、`verify`，携带 id、version、requestId。金额为整数分，比例为基点。相同请求重试只取当前快照，内容不符或旧版本返回 409。原有 partners 摘要补充 financeTasks。
- 可选一份 4 MiB 以内 PDF/JPEG/PNG，单独读取校验摘要。未批准仅提交方与发起方可见。收支明细按工作室裁剪。旧工作台不能办理新资金事件，旧版共同开支仍在原入口核实。先升级中台和网关，再升级各参与方 OPC。
- 以 [签名侧规则](../network/finance.mjs)、[本地处理](../cloud/finance-service.mjs) 与 [多工作室回归](../tests/joint-finance.test.mjs) 为准。

## 工作台 HTTP

UI 路径 /ledger/；`cloud/server.mjs` 进入后剥去 /ledger 前缀，故下列表中为**外部完整路径**。认证与授权检查涉及本地会话和历史集成兼容逻辑，不能只根据 UI 禁用按钮。机器客户端先用能力探测（如 /ledger/api/mobile、/ledger/api/info）并核对权限。普通工作室通过自己的服务器访问，不能用柏应管理员 cookie。

| 路径 | 方法/用途 | 主要实现 |
|---|---|---|
| /ledger/auth/setup | GET 查询本浏览器的短时开通会话，POST 兑换首位管理员一次性链接 | cloud/server.mjs, cloud/agency-accounts.mjs |
| /ledger/auth/setup/complete | POST 用有效的开通会话创建首位管理员并初始化工作室 | 同上 |
| /ledger/internal/setup/reissue | POST 在服务器回环上由持有本机凭据的部署工具签发或重新签发 | cloud/server.mjs, tools/setup-entry.mjs |
| /ledger/auth/activate | POST 使用常规成员邀请建立账号 | cloud/server.mjs, cloud/agency-accounts.mjs |
| /ledger/api/info | GET；版本/修订/有限身份和能力信息 | cloud/server.mjs |
| /ledger/api/mobile | GET；移动端能力标识与默认设置；不等同于已发行 App | 同上 |
| /ledger/api/mobile/overview | GET 核算月份六项经营指标和财务待办，需本工作室财务读权限 | cloud/server.mjs, lib/ledger.mjs |
| /ledger/api/mobile/brief | GET 今日摘要，POST 按需生成 AI 建议 | cloud/server.mjs, cloud/home-brief.mjs |
| /ledger/api/mobile/weather | GET 可用城市或所选城市天气 | cloud/server.mjs, cloud/home-weather.mjs |
| /ledger/api/updates/harmony/{status,download} | GET；读取受信鸿蒙发行目录及分段下载；工作室会话与发行方签名校验 | cloud/updates.mjs, network/releases.mjs |
| /ledger/api/data | GET/POST；读账套、按 revision 与 ops 更新；非财务权限采用限权投影 | desktop/data-route.mjs, cloud/server.mjs, cloud/agency-authority.mjs |
| /ledger/api/accounts | 成员账号、权限与操作 | cloud/agency-accounts.mjs |
| /ledger/api/crm、/ledger/api/crm/operations、/ledger/api/crm/portal | CRM、业务操作、合作门户；按动作权限 | cloud/agency-crm.mjs, agency-operations.mjs, agency-supplier-portal.mjs |
| /ledger/api/leads/status、/ledger/api/leads/recognize | GET 返回 aiReady、intakeVersion。POST multipart 提交重复 id、text 及单个 allowAI，版本 2 增加 follow、matches 和 revision。仅按可见 CRM 匹配，不自动写入 | cloud/lead-intake.mjs |
| /ledger/api/leads/read-text | POST multipart 单份内部文档 id，按材料权限返回 text、truncated，不调用模型 | cloud/lead-intake.mjs |
| /ledger/api/mobile/insights | 同源 JSON POST，action 取 settings/configure/ask/read/stop/forget/resume。按会话和权限复检，ask/read 返回 used、analysisState，卡片允许为空，shared 仅指获准分析的指标 | cloud/insights.mjs |
| /ledger/api/projects/overview、/ledger/api/projects/command | GET 概览、POST 项目动作 | cloud/project-service.mjs |
| /ledger/api/projects/position | GET；项目经营口径与增项合同金额分解，保留现有财务读权限 | cloud/server.mjs, lib/business-view.mjs, lib/project-addons.mjs |
| /ledger/api/projects/jobs、/ledger/api/projects/recognize | GET/POST 任务、POST 识别 | cloud/project-jobs.mjs, project-recognition.mjs |
| /ledger/api/projects/document、/ledger/api/projects/preview、/ledger/api/projects/confirm | GET 文档和预览、POST 确认导入 | cloud/project-documents.mjs, project-service.mjs |
| /ledger/api/receipts/status、/ledger/api/receipts/recognize | GET 状态、POST 识别 | cloud/receipts.mjs |
| /ledger/api/reimbursements/command、/ledger/api/reimbursements/external | 报销状态动作/外部报销 | cloud/reimbursement-service.mjs, external-reimbursements.mjs |
| /ledger/api/files | POST 附件 | desktop/files-route.mjs |
| /ledger/api/drive/*、/ledger/api/website/* | 云盘、外链、门户、品牌 | cloud/drive.mjs, website.mjs |
| /ledger/api/opening/status、/ledger/api/opening/recognize | GET 识别状态、POST 期初资料识别 | cloud/statements.mjs |
| /ledger/api/assistant/status、/ledger/api/assistant/chat、/ledger/api/assistant/config、/ledger/api/assistant/tasks、/ledger/api/project-planner | AI配置、聊天、任务与组队；有相应权限才可读写 | cloud/workspace-ai.mjs, assistant-tasks.mjs, project-planner.mjs |
| /ledger/api/opc/* | 工作台内的网络桥；state 为 GET，其他动作 POST，详见下一节 | cloud/opc-network.mjs |
| /ledger/api/opc/disclosure | GET；工作室管理员核对拟共享的项目字段，默认无授权。发送时服务重新校验已勾选值 | cloud/server.mjs, lib/project-disclosure.mjs |
| /ledger/api/calendar/*、/ledger/api/updates/* | 工作日历、发布目录与升级 | cloud/calendar.mjs, updates.mjs |
| /ledger/api/maintenance/filmledger、/ledger/api/maintenance/filmledger/chunk | POST 主账号分段上传、试导入、确认或取消，仅写空账套 | cloud/filmledger-import.mjs, cloud/filmledger-job.mjs, desktop/filmledger-import.mjs |
| /ledger/api/backup、/ledger/api/backup/preview、/ledger/api/backup/restore | GET 下载、POST 预览/恢复；高风险、仅管理员 | cloud/server.mjs, desktop/backup.mjs |

对外门户/资料分享由独立分享令牌和路径实现，**不**等同公开业务 API。内网 /ledger/internal/summary 等路径不能通过公共网关暴露；新网关配置在 `deploy/cloud/front.mjs`，验收时主动测试匿名 /ledger/api/data 与 /admin/、internal 路径隔离。所有写入保持现有 revision 并发检查、权限和审计语义；错误返回不得泄漏用户凭据。

首位管理员链接在签发后 30 分钟内只能兑换一次。兑换设置路径为 `/ledger/auth/setup` 的短时 Cookie，从兑换时起有效 15 分钟，使用 `HttpOnly` 和 `SameSite=Strict`，HTTPS 上另外设置 `Secure`。浏览器通过 GET 请求恢复同一个开通会话，可在刷新后重新填写表单。提交成功时服务同时建立正常登录会话并清除开通 Cookie。每次重新签发会在同一事务内使旧链接和旧开通会话失效，已有正式账户的工作台拒绝再签发。签发接口只接受带本机凭据的直接回环请求，浏览器、桌面代理和公网网关均无法转发到该接口。

鸿蒙线索页与 OPC 网页共用 `/ledger/api/crm`。`save_lead`、`touch_lead`、`archive_lead` 和 `convert_lead` 使用 CRM 自己的 `revision`。新建线索提交可带稳定的 `requestId`，重复请求由服务端拒绝，原线索可刷新查阅。转商机保留需求、预估金额及跟进历史。赢单和立项继续经过现有商机与报价流程。

`GET /ledger/api/projects/position?id=…` 在原返回上增加 `contractAmounts`。它包含 `baseCents`、`signedCents`、`provisionalCents`、`pendingCents`、`totalCents`，以及逐增项列示 `id`、`source`、`cents` 的 `addons` 列表。金额以分为单位，按同一个 `asOf` 日期和 OPC 工作台的 `projectContractAmounts` 规则计算。已生效客户增补金额替代对应的暂估报价。费用和实收仍使用原有账务口径。旧服务缺少此字段时，鸿蒙可从已授权账套用同口径显示，并保留原接口的账务数据。

## 柏应网络 /v1

`cloud/opc-network.mjs` 代理成员的操作，`network/protocol.mjs` 的 clean() 白名单检查请求，`network/hub.mjs` 的 hubServer()/process() 检查签名、成员与授权。不是所有工作台接口均原样映射到 Hub（如 bind/costPreview 由工作台处理）。

- `GET /health`：有限健康检查。
- `POST /v1/{join,state,profile,invite,order,action,cost,costFile,disconnect}`：按操作白名单。签名 envelope 包含 publicKey、nonce、time、data、signature；使用 `signedBytes(origin, action, envelope)` 构造签名材料。不能自定义序列化替代原函数，也不能把私钥交给浏览器或其他工作室。服务器验证 nonce/时间及成员权限。
- 柏应号为 6 位成员标识；网络订单 ID、requestId、version 等字段由 protocol 校验，不能用本地项目编号代替。金额字段（amountCents 等）使用整数分；时间/日期及状态按当前验证器校验。
- order/action/cost 受成员权限和双方关系约束。已有 action 包括 accept/decline/cancel、quote 与撤回/接受/拒绝报价、propose/acceptChange/rejectChange、deliver/revise/approve、pay/receipt、share/unshare、costPermission/costApprove/costReject。状态机/审计来自 `hub.mjs`；重复、冲突等业务错误不得在前端强制覆盖。
- `projectView` 按委托方逐项授权生成。原项目名/类别/客户及财务指标不是默认共享；制作排期/进度默认允许且可关闭；私有账套记录、支付明细、合同原件等不自动发送。名称、费用等需按当次确认值共享。停止共享不等于已下载副本消失，外链需另行撤销。依据 `docs/委托中的项目共享.md`、`lib/project-share.mjs`。

## 管理与发行契约

- 指定 `BAOYING_ADMIN_ORIGIN` 后，仅独立管理域可代理 `/admin/`。协作域只允许原签名请求。管理请求校验 Host、Origin、来源网关及限流，写操作继续校验角色和 CSRF。工作台账号及成员签名不能登录中台。
- 首次开通由私密终端签发 30 分钟链接。页面 POST `/admin/setup/exchange` 提交片段凭证，服务端原子替换 `by_admins.setup_hash` 为独立会话摘要，设置 Secure、HttpOnly、SameSite=Strict、主机限定的 Cookie。有效期沿用原时限。再次签发会同时撤销旧链接及开通会话。凭证不能单独读取管理数据。
- GET `/admin/session` 返回登录身份与 CSRF，或匿名状态 `needsSetup`、`managementOrigin` 和仅限有效开通会话的 `setup`。POST `/admin/setup` 提交账号及密码，只有首次主管理员可以改名。旧私有入口兼容原票据提交。已开通实例及密码恢复期间均禁止再次初始化。
- 日常使用 POST `/admin/login`、`/admin/logout`，GET `/admin/state`、POST `/admin/command`。会话最长 8 小时，权限、停用和重置操作沿用原规则。
- `/admin/releases/list`、`/admin/releases/download`（GET），`/admin/releases/publish`、`/admin/releases/withdraw`（写动作）；供授权管理员。
- `POST /v1/releases/list` 与 `POST /v1/releases/file` 为签名成员接口，目录版本、文件下载、摘要及签名的校验由 `network/releases.mjs` 与 `cloud/updates.mjs` 完成。发布不是自动升级所有实例；OTA 工作台包和多平台桌面安装器是不同发行渠道。发布管理必须同时校验签名、版本兼容、文件摘要。 中台 3.6.3 起，工作台程序包每片最多 512 KiB，其他平台仍为 2 MiB。offset 表示文件原始字节位置，客户端按每次解码后的实际字节数推进，直到签名记录中的完整长度并核对摘要。

## AI 组队契约

`desktop/ark-chat.mjs` 使用服务端 Agent Plan 的 OpenAI 兼容 chat/completions，模型 ark-code-latest（当前代码）；其他接入必须先确认费用、凭据及其是否属于 Agent Plan。用户通过一个全局配置运行识别和助手。

- model 格式 `baice.assignment.v2`：schemaVersion、summary、steps、gaps、assignments，伙伴代号的键必须与本次候选相同，每个伙伴 0 或 1 份委托，服务代号只能属于该伙伴，lines.qty 必须合法。因此 AI 输出不是最终账务数据。
- 服务端校验、可纠一次格式问题；仍失败按待处理草稿/显式错误处理。`lib/partner-plan.mjs` 解析后转换 `baice.plan.v1`（`lib/plan-schema.mjs`）；工作台基于实际报价重算金额，使用者确认才批量发送。
- 完整字段示例见 `docs/项目规划JSON.md`。格式可为未来向量检索做输入准备，现有代码不代表已实现向量存储或检索。

兼容要求：新增字段优先可选并有默认值；破坏性变化须版本化与双端迁移；旧版协议不得被客户端静默拒绝而无提示。测试重点为 `tests/network.test.mjs`、`tests/opc-e2e.mjs`、`tests/project-share.test.mjs`、`tests/partner-plan36.test.mjs`、`tests/release-e2e.mjs`、`tests/cloud-gateway.test.mjs`、`tests/project-http.test.mjs`、`tests/mobile-contract-http.test.mjs`。
