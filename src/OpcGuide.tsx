import {useMemo, useRef, useState} from 'react';
import {ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, ChevronDown, ChevronRight, CircleHelp, Clapperboard, Compass, Handshake, Image, ListFilter, Search, Settings2, Wallet, X, type LucideIcon} from 'lucide-react';

type Topic = {
 id:string;
 name:string;
 title:string;
 page:string;
 path?:string;
 steps:[string,string,string?][];
 qa:[string,string];
 keywords?:string;
};
type Chapter={name:string;Icon:LucideIcon;topics:Topic[]};
type GuideProps={onNavigate?:(name:string)=>void;allowed?:readonly string[]};
const pages:Record<string,string>={
 overview:'工作台',calendar:'全局日历',crm:'商务与客户',projects:'项目管理',network:'协作网络',contracts:'合同中心',
 entries:'收支与报销',contacts:'合作方',people:'工资与劳务',invoices:'发票与凭证',assets:'固定资产',reports:'财务报表',
 tax:'税务与月结',accounts:'账号与权限',drive:'工作云盘',settings:'公司与设置',website:'门户网站'
};
// Help links switch modules through the same permission-aware navigation as the sidebar.
const chapters:Chapter[]=[
 {name:'快速上手',Icon:Compass,topics:[
  {id:'first',name:'第一次做项目',title:'一条品牌片，从询价到收款',page:'overview',keywords:'新手 开始 制片 例子 业务流程',
   steps:[
    ['接到一份 30 秒饮品广告需求','把客户的 Brief 或聊天截图放进「商务与客户」，记下交付日期、预算和下次联系时间。','lead'],
    ['签下项目，安排拍摄','客户确认合作后再把商机转成项目。把交片日和开拍日写进排期，合同关联到同一项目。','project'],
    ['把摄影委托给伙伴','从项目里选摄影服务。假设每天 3,000 元、拍两天，对方接单后，项目预算会增加 6,000 元。','send'],
    ['交片，核对票款','确认收到成片、客户已验收，再按实际业务登记开票和收款。回款时关联原应收，避免重复记收入。','income']
   ],
   qa:['每天打开工作台，先看哪里？','先看「待处理」顶端的红色协作提醒，点对应行进入协作单。然后看本周档期、客户跟进和未收尾款。新账套请先去「公司与设置」核对启用日期，再录入业务。']},
  {id:'setup',name:'设置公司与旧账',title:'带着已有的客户和余额开始记账',page:'settings',path:'旧账启用',keywords:'期初 启用月份 迁入 代账 报表导入 资产负债表 利润表',
   steps:[
    ['确认用哪个公司签约','在左下角打开「公司与设置」，填签约主体、税号和工作台品牌名。和原账确认交接日，选好启用月份。'],
    ['接续上月余额','已有旧账的公司在录入首笔业务前进入「旧账启用」。可上传表格、本地提取或录入明细。识别后点「带入下方核对」。新设公司没有期初数据时可跳过。'],
    ['补全明细再确认','逐项核对银行、往来方、在制项目及税款。年中启用时另查本年累计损益，保留原始报表和明细账。']
   ],
   qa:['录完第一笔业务后还可以补导旧账吗？','已有收支、工资、资产或月结等记录时，工作台会阻止重复导入。先备份，核对启用月份和已录数据。不要把旧余额当作本月新收入。']},
  {id:'ai',name:'连接豆包',title:'在自己的工作台连接一次豆包',page:'settings',path:'豆包助手',keywords:'AI Agent Plan API Key 秘钥 密钥 401 429 模型 OCR 提取 后台 任务 草稿 队列 等待 超时',
   steps:[
    ['填入专属密钥','打开「公司与设置 → 豆包助手」，输入本人 Agent Plan 专属 API Key，点「连接并保存」。需要更换、测试或停用时回到这里。其他工作室各自连接。'],
    ['让工作台自动整理资料','接入后，上传、选取材料或填写相关表单时，工作台会按场景调用豆包识别或生成草稿。请在选择前核对资料是否允许发送给模型。'],
    ['查看后台任务','AI 组队、票据识别和云盘整理自动进入顶部「AI 任务」。关闭浮窗、切页或刷新后，选择「返回填写」或「查看结果」。当前工作台服务要保持运行。已完成的草稿保留 7 天。'],
    ['只采用核实过的结果','尤其要核对金额单位、日期、合同主体、票号和报价小计。建议可以改，原始单据和最终确认记录仍需留存。']
   ],
   qa:['文字能用，图片识别为什么失败？','请检查方舟控制台选用的模型是否支持图片，再用清晰、完整的单页复试。出现 401 时检查密钥类型和有效期，遇到 429 先查看额度。外部报销填报人不会自动调用你的模型。']},
  {id:'today',name:'处理今天的工作',title:'先处理轮到自己的协作，再排今天的事',page:'overview',path:'待处理',keywords:'待办 红色 置顶 提醒 首页',
   steps:[
    ['先看红色协作提醒','点「协作待处理」筛选需要你回复的事项。点具体一行核对伙伴、项目和下一步操作。','receive'],
    ['对照今天的排期','查看本周日历，点有重叠的日期核对任务。临时加拍前，先看看当天还有哪些工作。','calendar'],
    ['处理跟进和回款','查看待办里的商务或财务事项，分别回到线索、项目和往来记录核对。','contacts']
   ],
   qa:['协作单还在进行，为什么没有红色提醒？','红色提醒只列当前轮到你操作的事项。正在等另一方回复时，可以在「协作网络」的收发委托里查进度。']}
 ]},
 {name:'客户与项目',Icon:Clapperboard,topics:[
  {id:'lead',name:'从 Brief 建线索',title:'把聊天记录或 Brief 整理成一条线索',page:'crm',path:'从材料识别',keywords:'客户 线索 客资 CRM 微信 图片 商机 聊天',
   steps:[
    ['把需求放到一起','点「从材料识别」，上传文件、从云盘选取或粘贴客户沟通文字。尽量只选同一客户、同一需求的材料。'],
    ['核对识别结果','已连接豆包时等候识别，也可切回本地提取。检查客户、项目类别、需求、预算和交付时间，特别留意已有的手填信息。有相似客户时先确认是否已登记。'],
    ['明确下一次沟通','记录下一步要确认的事和跟进时间，保存后再转商机。例如先问清竖版是否要重新剪辑，避免漏报。','project']
   ],
   qa:['客户已经确定开工，还要先建线索吗？','可以直接进入「项目管理」新建项目。已从商机转成项目的，不必再建第二张项目卡。']},
  {id:'project',name:'建项目与排期',title:'把客户报价、项目预算和排期放在一起',page:'projects',path:'项目详情',keywords:'编号 建项 项目卡 TVC 制作 全周期 节点 类别 新建',
   steps:[
    ['从商机转入或直接新建','已赢单的商机可转正式项目。直接新建时填名称、类别、客户和金额。保留系统分配的项目编号，便于后续查找。'],
    ['分开填合同额与预算','合同额跟客户约定的收入有关，预算用于估算制作支出。委托被接受后会追加预算，已按相同范围预留的费用要复核。','cost'],
    ['安排制作与商务节点','在项目全周期里排前期、拍摄、后期和交片，再对照合同核对预付及尾款节点。项目卡里可随时打开「项目资料」。','calendar']
   ],
   qa:['为什么接受委托后多了一张项目卡？','接单方同步后会为已接受的工作建立或关联项目。若以前已建过同一项目，先检查协作单的项目关联，再决定是否调整。']},
  {id:'contracts',name:'合同与增项',title:'客户临时加拍，怎样补合同和费用？',page:'contracts',keywords:'签约 追加费用 主合同 补充协议 增补合同 增项',
   steps:[
    ['先查原合同','在「合同中心」核对所属项目、签约对象、原有交付范围和付款约定。留存已签原件。'],
    ['在项目详情登记增项','进入「项目管理 → 项目详情 → 项目增项」。例如追加一天外景，写清新增工作和含税报价。进行中或已完成的增项按报价暂计，待确认的报价和已取消的增项不计。','project'],
    ['关联本次补充协议','已有协议选「关联已有合同」，否则用「新建增补合同」。核对本次金额、主合同、往来方和履约节点。已签客户增补会替换对应增项的暂估报价。项目卡自动汇总，编辑项目时只填原项目金额，避免重复。']
   ],
   qa:['合作摄影师的费用会一起变吗？','客户增项与伙伴委托各有自己的约定。需要调整伙伴价格或工作日时，请在原协作单发起变更，由对方确认。']},
  {id:'calendar',name:'撞期与改期',title:'看清哪两个项目撞期，再决定怎么改',page:'calendar',keywords:'排期 时间 平移 替换 跟进 全局日历 工作计划',
   steps:[
    ['查看冲突','选择日期，展开「档期重叠」，核对项目全名、阶段、任务和起止日期。接委托前也可以先看当天安排。'],
    ['拖动或点开日程','电脑可把能修改的排期拖至新日期，手机可点日程改期。制片节点可只改当前项，也可平移后续或全项目未完成节点。'],
    ['预览后确认','核对受影响的节点，再保存。制片节点会写回项目全周期，跟进日会写回客户记录。协作单上的日期变更须双方确认。']
   ],
   qa:['哪些安排会让别人看到我很忙？','开启并发布忙碌日期后，进行中的制片排期、已承接的工作和勾选「占用档期」的个人安排会参与提示。对外只显示忙碌日期。工作室内其他管理员仍能看到本工作室日程。']},
  {id:'screen',name:'项目简称与大屏',title:'在大屏上同时看清项目和当天任务',page:'calendar',path:'日历大屏',keywords:'简称 主题 日出 日落 屏幕 长名字 电视',
   steps:[
    ['先给长项目名取简称','打开「项目简称」，用容易认的两三个字区分项目。连接豆包后会为未指定的项目自动建议简称。核对后点「保存简称」。'],
    ['按观看场景选内容','点「日历大屏」，选主题和有效期。内部屏幕可用「项目简称与制作阶段」，公共区域可用「仅空忙」。'],
    ['生成并检查链接','点击「生成大屏链接」，复制到展示设备。要换链接或停止展示时回到这里处理。']
   ],
   qa:['为什么电视打不开电脑上的链接？','127.0.0.1 指向当前设备。本机启动时请先在同一台电脑上查看。换设备前，需要让工作台提供可访问的 HTTPS 地址，并保持服务运行。']}
 ]},

 {name:'委托与交付',Icon:Handshake,topics:[
  {id:'send',name:'委托一位伙伴',title:'选定熟悉的伙伴，直接发出委托',page:'network',path:'找伙伴',keywords:'柏应 柏应号 连接管理 加入 邀请 发单 外包 摄影师 找人 保密',
   steps:[
    ['从项目找到人','在项目卡上点「委托伙伴」，或从「协作网络 → 找伙伴」按名称或六位柏应号查找。选服务、报价档位和数量。'],
    ['约定交付和结算','点「填写委托」，明确工作日、交付时间、总价和结算日。拍摄可以写清设备、助手、交通与加班是否另计。'],
    ['核对对方能看到什么','决定是否显示原项目名、阶段、资料和财务信息。未获准外发的客户资料不要写进说明。发出后在「我发出的委托」查看状态。','receive']
   ],
   qa:['一定要登录柏应吗？','柏应用来连接各自独立的工作台。第一次加入，请从「协作网络」右上角的连接管理粘贴运营方发来的一次性邀请。平时就在自己的工作台接单、交付和对账。只做自有项目可以跳过。']},
  {id:'plan',name:'组队与随单发文件',title:'给摄影发分镜，给三维发产品参考',page:'network',path:'AI 项目总览',keywords:'总览 合作 批量 智能 伙伴 组合 外发 文件 传资料 上传 附件',
   steps:[
    ['限定人选和采购上限','从「项目总览 · 智能组队」选择已有项目或填写新需求，写明自做和外包范围，勾选候选伙伴、档期及预算。连接豆包后会自动规划，可先关闭窗口，在「AI 任务」查看结果。系统按伙伴、服务和日期核对分工，金额按公开报价重算。未连接时点「生成协作方案」使用本地规则。'],
    ['把文件放到正确的委托卡','生成方案后，在各伙伴卡的「随单文件」点「从云盘选」或「上传新文件」。所有接收方都能看的版本再放到「共用文件」。'],
    ['逐单复核后再发送','核对每个伙伴的说明、单价、数量、文件名和文件数。移除发错的文件，确认无误再批量发送。每单最多 12 份，重复文件会合并。','files']
   ],
   qa:['给豆包参考的材料会自动发给伙伴吗？','不会。随单外发需另选，标记「仅内部」的文件不能分享。收件方可从协作单打开项目资料，链接有效期为 30 天，持链接者可下载。需要撤销时进「工作云盘 → 文件详情 → 限时分享」。']},
  {id:'receive',name:'接单、变更与验收',title:'收到邀约后，怎样从接单跟到结清？',page:'network',path:'我收到的委托',keywords:'协作单 收件箱 交付 变更 返工 结算 重报价 接受委托 接单',
   steps:[
    ['先对工作范围和档期','从「我收到的委托」打开卡片，核对授权资料、服务和报酬。点「档期重叠」看具体冲突，决定接受、议价或谢绝。'],
    ['接单后回项目卡推进','同步后在「项目管理」查看关联项目。中途需要改日期或费用时，在协作单提出变更，双方确认后生效。','project'],
    ['提交成果，跟到双方确认','接单方交付成果链接，委托方验收或退修。付款与到账分别登记，本地往来和银行收付款还要回本工作台核对。','income']
   ],
   qa:['为什么收件和发件里找不到那张单？','先取消当前筛选，再搜项目名、委托标题或伙伴名称，必要时点刷新。已完成、谢绝和撤回的单据可在已结束的记录里查找。']},
  {id:'cost',name:'制片报价与项目预算',title:'让制片提交制作成本，避免算两遍',page:'projects',path:'项目详情 → 项目协作',keywords:'制作成本报价单 预算 供应商 授权 另计 制片 监制',
   steps:[
    ['委托方先给这一单授权','勾选「允许提交制作成本报价单」。可以只开放报价权限，保留客户和财务信息的原有可见范围。'],
    ['制片方接单后报成本','在项目详情「我收到的委托」点「填报制作成本」。可上传文件、选内部云盘或手填，核对供应商与金额，剔除重复小计。'],
    ['委托方审核增量','若制片费已覆盖供应商支出，选「已含在委托费内」。需另行支付的选「申请另计」，委托方在项目协作里复核后再批准。']
   ],
   qa:['委托费和制片报的制作费如何影响预算？','例如原预算 45,000 元，摄影委托 1,300 元被接受后合计 46,300 元。若制片提交的 2,000 元已包含在原委托中，就不再加。批准另计 2,000 元时才增加到 48,300 元。预算变化不产生银行流水。']}
 ]},
 {name:'资料与展示',Icon:Image,topics:[
  {id:'files',name:'整理项目资料',title:'让 Brief、脚本和交付版都有出处',page:'projects',path:'项目详情 → 项目资料',keywords:'标签 版本 资料包 工作云盘 目录 文件夹 AI 参考 材料',
   steps:[
    ['从项目内放资料','新建或接单生成项目卡后，工作云盘会按项目建立文件夹。在项目卡点「项目资料」，选阶段后点「上传资料」或拖入文件。'],
    ['把已有文件加入资料包','点「从云盘选择」，筛选文件夹、项目或已转入的线索原件。可多选或全选当前结果，点「加入资料包」。'],
    ['标清阶段、版本与用途','例如将定稿分镜设为前期，打上「V2」「客户确认」标签。已连接时，新加入的普通需求和前期文件默认参与规划，可停用 AI 参考。需要外发时再到委托里选择。','plan']
   ],
   qa:['移出资料包会删除原件吗？','移出只解除当前项目对文件的引用与 AI 参考权限。云盘原件、其他项目中的引用和原先发出的链接仍在。']},
  {id:'organize',name:'智能整理与标签',title:'用标签找到项目资料',page:'drive',path:'智能整理',keywords:'工作云盘 文件 自动 整理 命名 原名 恢复 标签 豆包 后台',
   steps:[
    ['先看标签','识别成功且能关联原件时，工作台会把资料类型等标签写回云盘，保留你自己加的标签。你可以按标签筛选，也可以在详情里调整。'],
    ['决定是否改名','主账号在「智能整理」里选择项目、文件夹或单份资料，也可开启自动整理新上传的文件。豆包将参考名称、目录和可提取的正文片段。图片、视频仅参考名称和目录等信息。'],
    ['查看结果','点顶部「AI 任务」查看后台进度。原名仍然能搜到。在详情中可以恢复原名，文件内容和原有引用保持不变。']
   ],
   qa:['只想要标签，可以关闭改名吗？','可以。自动整理默认关闭。业务识别完成时会自动为能对应到原件的资料打标签，无需另点整理。']},
  {id:'driveRefs',name:'引用与永久删除',title:'查清文件用在哪里',page:'drive',path:'文件详情 → 引用',keywords:'引用 占用 来源 附件 回收站 彻底 删除',
   steps:[
    ['先看引用','在云盘选择文件，查看仍在使用它的业务记录、资料包、门户、分享或 AI 草稿。归属项目文件夹本身不会锁定文件。'],
    ['取消不需要的引用','在对应业务里替换或移除附件。已发布的门户需要更新发布，仍有效的分享需要撤销。请先确认资料无须保留。'],
    ['最后清理','没有引用的文件可以移入回收站。确认不需要恢复后，再在回收站选择永久删除。工作台会再检查一次引用。']
   ],
   qa:['永久删除能撤销吗？','不能。它会删除当前云盘里的文件，不会同步删除以前的备份、对方已下载的资料或独立副本。']},
  {id:'drive',name:'云盘分享与撤回',title:'只分享客户要看的文件',page:'drive',path:'文件详情 → 限时分享',keywords:'云盘 链接 文件 共享 下载 限时 撤回 回收站',
   steps:[
    ['找到原件','点左下角云盘图标，按项目文件夹或名称查找。点文件检查预览，核对版本和对外范围。合同、报表等敏感资料设为「仅内部」。'],
    ['给可分享的文件生成链接','在文件详情检查限时分享的有效期，复制链接。发给客户前，用未登录窗口确认实际看到的内容。'],
    ['撤销不再需要的链接','可在「分享中」检查和撤销链接。文件若还用在门户里，需要单独撤下并重新发布。','portal']
   ],
   qa:['撤销之后客户还会有文件吗？','撤销会停用对应链接，已经下载的副本或截图无法追回。云盘中的账务附件另有留档，移动普通素材不会改变原业务附件。']},
  {id:'profile',name:'能力卡与分档报价',title:'同一个摄影服务，怎么报两档价格？',page:'network',path:'我的主页 → 编辑主页',keywords:'能力 个人主页 摄影指导 监制 价格 档位 菜单 滑块',
   steps:[
    ['挑选能稳定交付的服务','编辑主页，填写简介、城市和作品，勾选常接的工种。可搜索「摄影指导」，也可在「制片与跟项目」选择监制。'],
    ['把交付差异写进档位','例如常规拍摄调到每天 3,000 元，点「添加报价档位」，另设精拍每天 5,000 元。说明哪一档包含勘景和布光测试。'],
    ['检查后发布主页','伙伴先看到价格区间，展开后选具体档位。勾选允许查看忙碌日期并发布后，伙伴才能查看你的空忙信息。']
   ],
   qa:['以后调价会改动已发出的报价吗？','旧协作单会保留当时的报价。已有委托要改价，仍需双方在原协作单确认。面议服务请先沟通价格。']},
  {id:'portal',name:'制作客户门户',title:'做一个能直接发给客户的作品网站',page:'website',keywords:'门户网站 公司与设置 LOGO 新片场 PPT PDF 作品 对外 链接 官网 品牌',
   steps:[
    ['从公司设置打开门户','点左下角「公司与设置」里的「门户网站」。选风格、复用企业 Logo，按需要从能力卡导入简介和作品。','profile'],
    ['用客户需求组织案例','在「业务方案」里选择 TVC、晚会、AI 影片或整合营销，把精选作品关联到相应业务。可放新片场外链和供客户查看下载的公司介绍。'],
    ['调整顺序，预览后再发','拖动模块或用上下箭头排序，核对手机和电脑效果。已部署公网域名可发布网站。仅在本机使用时可导出网站，保留整个目录发给客户。']
   ],
   qa:['客户能看见内部报价和云盘其他文件吗？','只展示你选中并发布的内容。发布前核对服务报价开关，以及图片、视频、PDF 和 PPT 里的报价、批注与隐藏页。公司介绍原件可下载，请另备对外版。']}
 ]},

 {name:'收支与月结',Icon:Wallet,topics:[
  {id:'income',name:'开票、回款与付款',title:'同一笔业务，怎样记开票和到账？',page:'entries',keywords:'应收应付 验收开票 收款 回款 付钱 预付款 登记流水',
   steps:[
    ['先查这笔业务记到哪一步','进入「按业务」，查项目和往来方。客户已验收并已开票、尚未收款时，按实际情况选「验收开票（未收款）」，核对金额、票号与项目。'],
    ['实际到账后冲原应收','按银行回单登记收回应收款，选择同一项目和客户。若先收到预付款，按实际交易选相应场景，保留后续结算记录。'],
    ['付款时也查原往来','给制作单位付款前，先看是否已登记应付或预付。完成后查「合作方」余额，用「原始流水」核对分次收付。','contacts']
   ],
   qa:['协作单显示已付款，还要记账吗？','协作单记录双方确认的结算进度，不会自动发起银行转账。请对照本地流水和银行回单，已有同一笔收付就不要重复登记。']},
  {id:'contacts',name:'合作方与往来余额',title:'查清谁还欠尾款、哪些制作费没付',page:'contacts',path:'往来余额',keywords:'客户 供应商 往来方 对账 欠款 应收应付',
   steps:[
    ['核实合作方的真实主体','按合同与收付款资料登记客户、制作单位或垫付人。伙伴主页名和签约公司可能不同，先查有没有同一主体的已有记录。'],
    ['把往来挂回同一个对象','开票、预付款、费用、到账和还款尽量选取同一往来方及项目。迁移旧账时按对象录入期初。','setup'],
    ['核对余额和日期','选定要查的月份，对照应收、应付和预收、预付。出现差额时，回原始流水核对业务日期、对象、部分收付款及未冲销项。']
   ],
   qa:['为什么换个月份，余额就变了？','往来余额按页面显示的截止日期汇总。跨月分次付款时，先把截止日调到最后一笔实际收付之后，再核对各笔明细。']},
  {id:'expense',name:'报销与备用金',title:'制片带回一叠票，怎样只结算一次？',page:'entries',path:'项目报销单',keywords:'制片 费用 垫付 报销 发票 差旅 补票 备用金 核销 还款',
   steps:[
    ['按项目和垫付人建单','在「项目报销单」里新建草稿，添加实际费用明细。记录日期、用途、原商家、金额和附件，缺票可先保留付款凭据。'],
    ['核对后再审核','逐行检查票号、金额和重复项。审核后已登记垫付费用，补票时回原明细补充。'],
    ['按实际结算方式处理','有对应备用金时选「用备用金核销」，检查分摊及余额。另行打款时可关联已有还款流水，或按回单登记还款。']
   ],
   qa:['已经用备用金核销，还要再付一笔吗？','先核对核销记录、实际付款与报销单状态。已由备用金覆盖的金额不要再次打给垫付人。备用金剩余款另行核对。']},
  {id:'invoices',name:'发票与逐票抵扣',title:'对照税务端，逐笔确认本地抵扣记录',page:'tax',path:'逐票抵扣',keywords:'税务 抵扣 发票 凭证 进项 待认证 进项税',
   steps:[
    ['先核对发票和业务','从「发票与凭证」核对对应业务、票号、附件、票面税额及用途。报销单还需要核实具体明细的票据状态。'],
    ['选对税款所属期','按税务端已核对的结果，在「税务与月结 → 逐票抵扣」找到同一张票，核对本次影响金额，点「确认抵扣」。'],
    ['复查本月数字','到「账实核对」比较净进项和外部结果。撤销或改动记录后，要重新核实相关月份的税算。','close']
   ],
   qa:['有发票，为什么列表里找不到？','先查所属期、票号、税额、凭证是否齐全，再看「需核对」、已确认项和报销单。跨期、重复或已手工处理的记录要逐笔复核。本地确认不会替你向税务机关提交申请。']},
  {id:'teamPay',name:'工资、劳务与设备',title:'分开记录员工工资、个人劳务和设备购置',page:'people',keywords:'工资 薪酬 员工 人员 名册 社保 劳务 个税 固定资产 设备 折旧',
   steps:[
    ['员工工资','在「工资与劳务」核实员工名册，再到「工资与社保」核对所属期、应发、实发和支付日期。'],
    ['个人劳务','根据实际合作关系选择「个人劳务」等适用入口，按实际业务核对人员、金额与支付资料。系统账号的角色不决定报酬性质。'],
    ['购置设备','先在收支中登记购置记录，需要管理折旧时到「固定资产」建关联卡片，核对原值、启用日、残值和折旧月数。','assets']
   ],
   qa:['创建员工账号会自动建立工资记录吗？','账号只决定这个人能在工作台中看什么、做什么。工资名册、薪酬及实际付款需分别按业务核实。']},
  {id:'assets',name:'固定资产与折旧',title:'新买的摄影机，怎样关联购置和折旧？',page:'assets',keywords:'购置 新设备 资产卡片',
   steps:[
    ['查原始购置记录','先在「收支与报销」核对设备购置、付款及凭证。多台设备按实际情况拆分记录。'],
    ['建立折旧卡片','进入「固定资产」关联购置，核对启用日、原值、残值、折旧月数与归属。'],
    ['按月复核','查看系统从次月起计算的直线折旧，在报表里核对对应成本费用。','reports']
   ],
   qa:['建卡时还要再记录一笔付款吗？','已在原始业务记过的采购和付款不再登记。折旧卡片用于跟踪后续折旧。']},
  {id:'reports',name:'财务报表与银行流水',title:'收入、毛利和账户余额分别看哪里？',page:'reports',keywords:'财务报表 利润表 资产负债表 自动分录 银行流水 个税明细',
   steps:[
    ['确认月份','先核对当前账期。在「利润表」看收入和成本，在「资产负债表」看期末余额。'],
    ['核对现金收付','进入「银行流水」核对款项实际入账日、金额和往来方。客户已验收但未支付的款项，可到「合作方」查应收。','contacts'],
    ['追查不一致的数字','用「科目余额」和「自动分录」定位异常项目，回原始业务核对类别、日期与是否重复。']
   ],
   qa:['为什么项目有利润，账户却没增加这么多？','收入确认和实际到账可能分属不同月份。再查预付款、未回尾款、供应商欠款和垫付款，分别核对业务与银行记录。']},
  {id:'portalTax',name:'报税快捷入口',title:'从工作台进入税务局',page:'tax',path:'申报准备 → 报税快捷入口',keywords:'电子税务局 自然人 企业 报税 个税 申报 税务登记 城市 省份',
   steps:[
    ['登记省市','在「公司与设置 → 公司资料与期初 → 编辑设置」选择税务登记省份和城市。请按实际税务登记地选择，核对下方显示的入口后保存。','settings'],
    ['企业办税','在「税务与月结」点击属地电子税务局。大连、宁波、厦门、青岛、深圳对应各自入口。'],
    ['个人所得税','点击「自然人电子税务局」打开全国统一入口。工作台保留当前页面，不会向税务网站传送账本或自动申报。']
   ],
   qa:['为什么只有自然人入口可以打开？','旧版登记地为空或不明确时，请点击「设置税务登记省市」。没有权限时请联系公司管理员。']},
  {id:'close',name:'申报准备与月结',title:'月末如何把项目、发票和银行对起来？',page:'tax',path:'申报准备',keywords:'报税 申报 税务 月结 锁账 导出 底稿 账实核对',
   steps:[
    ['选账期，查漏补缺','从「申报准备」开始，复核待补凭证、未完成报销、重复票号和异常记录。需要修改时回原业务处理。'],
    ['保存账实核对结果','用同一期间的税务端和银行数据填写核对值，查清每项差额。空白表示待核对，实际为零再填 0。'],
    ['导出并留档','复核后导出核对底稿。按适用流程完成申报，保留回执及付款记录，再检查未完成事项，确认后月结。']
   ],
   qa:['导出的工作簿能直接报税或恢复账套吗？','工作簿供人工复核。正式申报在相应申报渠道完成，恢复工作台数据需使用完整备份。']}
 ]},
 {name:'团队与维护',Icon:Settings2,topics:[
  {id:'rights',name:'给员工分配项目',title:'只让外包剪辑看到自己负责的项目',page:'accounts',path:'创建账号',keywords:'账号与权限 外包员工 公司员工 成员 权限管理 邀请 身份 登录',
   steps:[
    ['先选角色','打开「账号与权限 → 创建账号」。从「公司员工」和「外包员工」中选一个。维护已有成员可点「编辑权限」。'],
    ['指定项目和动作','给外包剪辑只选本次项目。按需开放排期查看、完成状态更新或节点新增与编辑。客户名称、预算总额单独核实，默认不开放。'],
    ['把激活链接私下交给本人','点「创建并生成激活链接」，让对方设置自己的密码。权限变动后请成员重新登录，离场后及时收回权限。','member']
   ],
   qa:['发协作委托和创建员工账号有什么区别？','有独立工作台的合作伙伴可通过协作网络接单。需要进入你公司工作台参与指定项目的成员，再按职责开独立账号。无需分享管理员密码。']},
  {id:'member',name:'查看分配给我的项目',title:'以员工身份查看项目和更新排期',page:'projects',keywords:'外包员工 公司员工 项目权限 无法查看 进度',
   steps:[
    ['用自己的账号进入','按收到的激活链接设置密码，登录后打开「项目管理」，查看获授权的项目。'],
    ['更新你负责的部分','打开项目排期。根据授予的操作权限，核对时间、更新完成状态，或维护允许编辑的节点。'],
    ['缺少操作时联系管理员','提供项目名和要完成的动作，请管理员核对授权范围。权限变更后重新登录。']
   ],
   qa:['能看排期，为什么看不到客户和预算？','这几项权限独立设置。即使已获准查看项目预算总额，也不表示可以打开公司账套、合同、云盘或管理其他账号。']},
  {id:'backup',name:'备份与版本升级',title:'升级前留好可还原的整套备份',page:'settings',path:'工作台与备份',keywords:'OTA 备份 恢复 还原 换电脑 数据 安装 启动 迁移 服务器 下载 进度 .baice',
   steps:[
    ['用主账号导出','打开「公司与设置 → 工作台与备份」，点「导出完整备份」，核对登录密码并单独设置备份密码。服务运行时可离开页面，回来查看进度和预计剩余时间。'],
    ['下载到本机','校验通过后，1 小时内点「下载到本机」，在下载列表确认 .baice 文件已保存。请把密码与备份分开保管。Windows 离线备份仍可正常关闭程序后使用 backup.cmd。'],
    ['迁移服务器','云端 Linux 工作台先请运维人员准备空目标和证书并完成配对。在「工作台与备份 → 高级维护」确认预同步，停写前再次确认。域名切换与恢复访问需运维人员核对。'],
    ['检查可用版本','在「公司与设置 → 版本与升级」核对发布内容和发布方指纹。按页面提示操作，若说明要求更新启动器，请使用完整包。'],
    ['下载客户端','已部署服务器的工作室选 Windows 或 macOS 云端客户端，在新电脑输入同一 HTTPS 地址后登录。无服务器时选纯本地版，换机前先备份再恢复。移动端按设备选择，外链文件请自行核对文件摘要。'],
    ['重启后抽查关键记录','抽查项目、附件、协作单和往来余额。还原演练请用独立目录，按 restore.cmd 提示操作，勿覆盖正在使用的原账。']
   ],
   qa:['只导出财务报表够吗？','报表不含完整云盘和门户。完整备份要包含账套、文件和相关配置。多工作台练习包请先正常退出，保留整个「练习数据」目录，勿与正式账套混用。']}
 ]}
];


const normalize=(value:string)=>value.normalize('NFKC').toLowerCase().replace(/[\s，、/·“”「」?？。]/g,'');
const topics=chapters.flatMap((chapter,group)=>chapter.topics.map(topic=>({
 ...topic,group,
 primary:normalize([topic.name,topic.title,topic.keywords,pages[topic.page],topic.path].join(' ')),
 secondary:normalize([chapter.name,...topic.steps.flatMap(([a,b])=>[a,b]),...topic.qa].join(' '))
})));
const lookup=(id:string)=>topics.find(t=>t.id===id)??topics[0];
const number=(n:number)=>String(n+1).padStart(2,'0');
const memory='opc.guide.article';
const suggestions=['随单文件','报销','项目权限','豆包'];

export default function OpcGuide({onNavigate,allowed}:GuideProps){
 const [article,setArticle]=useState(()=>{
  if(allowed?.includes('projects')&&!allowed.includes('overview')&&!allowed.includes('settings'))return 'member';
  try{return lookup(sessionStorage.getItem(memory)||'first').id}catch{return 'first'}
 });
 const topic=lookup(article);
 const [opened,setOpened]=useState(topic.group);
 const [query,setQuery]=useState('');
 const [lastSearch,resume]=useState('');
 const [previous,setPrevious]=useState('');
 const panel=useRef<HTMLDivElement>(null);
 const input=useRef<HTMLInputElement>(null);
 const searching=!!query.trim();
 const matches=useMemo(()=>{
  const terms=query.trim().split(/[\s，、/]+/).map(normalize).filter(Boolean);
  if(!terms.length)return [];
  return topics.map(item=>{
   const scores=terms.map(s=>normalize(item.name).includes(s)?8:item.primary.includes(s)?5:normalize(item.qa[0]).includes(s)?3:item.secondary.includes(s)?1:0);
   return {item,score:scores.includes(0)?0:scores.reduce<number>((a,b)=>a+b,0)};
  }).filter(row=>row.score>0).sort((a,b)=>b.score-a.score).map(row=>row.item);
 },[query]);
 const {Icon}=chapters[topic.group];
 const next=topics[(topics.indexOf(topic)+1)%topics.length];
 function focusArticle(){
  requestAnimationFrame(()=>{
   const el=panel.current;
   if(!el)return;
   el.focus({preventScroll:true});
   const rect=el.getBoundingClientRect();
   if(rect.top<74||rect.top>window.innerHeight*.48)el.scrollIntoView({block:'start'});
  });
 }
 function choose(id:string,viaLink=false){
  if(searching)resume(query);
  else if(!viaLink)resume('');
  setPrevious(viaLink?article:'');
  setArticle(id);setOpened(lookup(id).group);setQuery('');
  try{sessionStorage.setItem(memory,id)}catch{}
  focusArticle();
 }
 function search(term:string){setQuery(term);input.current?.focus({preventScroll:true})}
 const canOpen=onNavigate&&(!allowed||allowed.includes(topic.page));
 const path=[...(topic.page==='website'?['公司与设置']:[]),pages[topic.page],...(topic.path?.split(' → ')||[])];
 return <div className="og34">
  <div className="og34-hero">
   <svg className="og34-contours" aria-hidden="true" viewBox="0 0 560 200" preserveAspectRatio="xMidYMid slice">
    {Array.from({length:15},(_,i)=><ellipse key={i} cx={206+i*4} cy={181-i*2} rx={124+i*13} ry={33+i*5} transform="rotate(-34 214 127)"/>)}
   </svg>
   <div className="og34-intro">
    <span><BookOpen size={16}/>OPC 工作台</span>
    <h1>使用指南</h1>
    <p>从客户的第一条消息，到项目尾款结清。</p>
   </div>
   <div className="og34-find">
    <div className="og34-field">
     <Search size={18} aria-hidden="true"/>
     <input ref={input} type="search" aria-label="搜索使用指南" value={query} placeholder="搜索任务、菜单或问题" maxLength={80}
      onChange={e=>setQuery(e.currentTarget.value)} onKeyDown={e=>{
       if(e.nativeEvent.isComposing)return;
       if(e.key==='Escape'){e.preventDefault();search('')}
       if(e.key==='Enter'&&matches.length){e.preventDefault();choose(matches[0].id)}
      }}/>
     {query&&<button type="button" aria-label="清除搜索" onClick={()=>search('')}><X size={16}/></button>}
    </div>
    <div className="og34-suggestions"><span>常用</span>{suggestions.map(s=><button key={s} type="button" onClick={()=>search(s)}>{s}</button>)}</div>
   </div>
  </div>
  {searching?<section className="og34-results" aria-label="指南搜索结果">
   <div className="og34-resulthead"><strong role="status">{matches.length?matches.length+' 条相关指南':'没有匹配的指南'}</strong><button type="button" onClick={()=>search('')}><ArrowLeft size={15}/>返回目录</button></div>
   {!matches.length?<div className="og34-none"><ListFilter size={27}/><p>试试用更短的词，例如「委托」「排期」或「开票」。</p></div>:
    matches.map(item=><button type="button" key={item.id} className="og34-result" onClick={()=>choose(item.id)}>
      <div><small>{chapters[item.group].name}　/　{item.name}</small><strong>{item.title}</strong><span>{item.qa[0]}</span></div><ArrowRight size={17}/>
    </button>)}
  </section>:<div className="og34-body">
   <nav className="og34-index" aria-label="指南目录">
    <div className="og34-label"><span>按任务查找</span><span>{topics.length} 篇</span></div>
    {chapters.map(({Icon:Group,name,topics:list},i)=><div key={name} className="og34-group">
     <button type="button" className="og34-grouphead" aria-expanded={i===opened} onClick={()=>setOpened(i===opened?-1:i)}>
      <Group size={17}/><span>{name}</span><ChevronDown size={15}/>
     </button>
     {i===opened&&<div className="og34-contents">
      {list.map(t=><button key={t.id} type="button" aria-current={t.id===article?'page':undefined} onClick={()=>choose(t.id)}>{t.name}</button>)}
     </div>}
    </div>)}
   </nav>
   <label className="og34-smallindex"><ListFilter size={16}/>指南目录<select aria-label="选择指南章节" value={article} onChange={e=>choose(e.target.value)}>
    {chapters.map(c=><optgroup key={c.name} label={c.name}>{c.topics.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>)}
   </select></label>
   <div className="og34-reader" ref={panel} tabIndex={-1} aria-label={topic.title}>
    <article className="og34-sheet" key={article}>
     <div className="og34-toolbar">
      <span><Icon size={15}/>{chapters[topic.group].name}<ChevronRight size={13}/>{topic.name}</span>
      {previous?<button type="button" onClick={()=>choose(previous)}><ArrowLeft size={14}/>返回上篇</button>:
       lastSearch?<button type="button" onClick={()=>search(lastSearch)}><ArrowLeft size={14}/>返回搜索</button>:null}
     </div>
     <h2>{topic.title}</h2>
     <div className="og34-route">
      <div>{path.map((part,i)=><span key={part}>{i>0&&<ChevronRight size={13}/>}{part}</span>)}</div>
      {canOpen?<button type="button" onClick={()=>onNavigate(topic.page)}>打开{pages[topic.page]}<ArrowUpRight size={15}/></button>:allowed?<small>当前账号未开放此入口</small>:null}
     </div>
     <ol className="og34-steps">
      {topic.steps.map(([name,body,related],i)=><li key={name}>
       <span className="og34-num" aria-hidden="true">{number(i)}</span>
       <div><h3>{name}</h3><p>{body}</p>
        {related&&<button type="button" onClick={()=>choose(related,true)}>{lookup(related).name}<ArrowRight size={14}/></button>}
       </div></li>)}
     </ol>
     <details className="og34-faq">
      <summary><CircleHelp size={17}/><span>{topic.qa[0]}</span><ChevronDown size={16}/></summary>
      <p>{topic.qa[1]}</p>
     </details>
    </article>
    <div className="og34-after">
     <button type="button" onClick={()=>choose(article==='first'?'today':'first')}><BookOpen size={15}/>{article==='first'?'查看每日待办指南':'回到入门示例'}</button>
     <button type="button" onClick={()=>choose(next.id)}><small>下一篇</small>{next.name}<ArrowRight size={16}/></button>
    </div>
   </div>
  </div>}
 </div>
}
