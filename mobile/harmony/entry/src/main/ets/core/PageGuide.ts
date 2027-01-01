import { DataRecord, LedgerError, text } from './LedgerCore';

export const GUIDE_API: string = '/ledger/api/mobile/guide';

export interface GuideTopic {
  key: string;
  title: string;
  start: string;
  check: string;
}

export interface GuideReply {
  summary: string;
  ai: boolean;
  canAsk: boolean;
}

// Only a catalog key may leave the device. Never derive it from a page title,
// a document name, a route parameter or the user's text.
const TOPICS: GuideTopic[] = [
  { key: 'overview', title: '今日总览', start: '点月份切换经营数据，点小眼睛遮住首页金额。打开天气可手选城市。',
    check: '今日安排按北京时间显示。客户实收、供应商实付都已扣除当月对应退款。' },
  { key: 'projects', title: '项目列表', start: '用项目名或编号查找，点项目看详情。有权限时，点右下角「＋」新建。',
    check: '先检查已有项目和本机草稿，避免重复立项。找不到项目时，试试其他状态。' },
  { key: 'project', title: '项目详情', start: '点「全周期管理」查看节点。底部可查合同、记业务，在更多菜单中编辑项目。',
    check: '核对项目编号、客户和增项。合同金额与实际收款分开记录，权限决定可用操作。' },
  { key: 'projectForm', title: '项目资料', start: '先填便于团队识别的项目名称，再核对客户、原合同含税额和制作预算。',
    check: '已有增项请单独维护，避免再加进原合同。填写完工日期前确认实际交付和成本结转日期。' },
  { key: 'entry', title: '记业务', start: '按实际发生的业务选场景，填写日期和金额，核对带入的项目、往来方和合同。',
    check: '先核对银行流水、票据和已有记录。收付款与开票分开处理，识别结果需人工核对。' },
  { key: 'contracts', title: '合同与履约', start: '核对签约方和所属项目，按原件填写编号、含税金额、日期与履约节点。',
    check: '增补合同时核对关联增项。收付款以实际流水为准，归档或打印前再核对编号与版本。' },
  { key: 'lifecycle', title: '全周期管理', start: '从项目排期找到当前节点，核对日期、负责人和依据，完成后再更新进度。',
    check: '检查识别结果、金额和日期。分摊成本或匹配收付款时，先核对来源单据，避免重复归集。' },
  { key: 'calendar', title: '工作日历', start: '选择日期看当天安排。筛选「税务」，打开日程可回到对应的税务提醒。',
    check: '注意跨天安排和占用档期的冲突。已有项目节点需要调整时，回对应项目核对。' },
  { key: 'eventForm', title: '个人日程', start: '填清事项和起止时间。跨天时同时核对结束日期与时间。',
    check: '保存前确认占用档期及共享范围。遇到重叠提示先看已有安排。' },
  { key: 'leads', title: '商务与客户', start: '先按客户或需求查找已有记录，再补充跟进情况和下一步安排。',
    check: '转商机或立项前检查归属与重复记录。发送报价、采购或交付资料前核对接收方。' },
  { key: 'leadForm', title: '商务资料', start: '新建或跟进都可拍照、选截图、导入 Word 或 PDF、粘贴聊天。从系统分享选柏应后，先核对账号再导入。',
    check: '有相似记录可选追加跟进。只填空白项会保留原值。核对联系人、阶段和日期，保存后可从时间线查看本次原件。' },
  { key: 'entries', title: '流水', start: '按月份、往来方或项目查找记录。点一条流水查看业务场景与原始附件。',
    check: '修改前检查关联业务和月锁。报销产生的流水应回到对应报销单核对。' },
  { key: 'contacts', title: '往来方', start: '按名称或税号查重。打开资料核对合作角色、联系人、开票和邮寄信息。',
    check: '名称相近时用税号核对主体。使用企业服务前确认查询对象和费用提示。' },
  { key: 'contactsForm', title: '往来方资料', start: '先选合作角色，按正式资料填写全称与税号，再补充联系人和开票资料。',
    check: '税号与银行账号逐位核对，保留开头的零。识别结果请对照原件确认。' },
  { key: 'reimbursements', title: '报销与预支', start: '选对项目和经办人，逐项填写支出、日期、金额与原始凭证。',
    check: '核对预支抵扣和本次应付，保存后先看报销状态，避免重复记业务。' },
  { key: 'drive', title: '云盘与附件', start: '先确认项目和文件夹，再按文件名查找原件。上传前检查格式与版本。',
    check: '整理、保存或分享前核对来源、可见范围及重名文件，不在公共设备保留敏感材料。' },
  { key: 'tax', title: '税务提醒', start: '在「提醒设置」打开「加入全局日历和待办」，勾选所需类别并保存。关闭后仍可在这里核对。',
    check: '确认实际办理后再标记。提醒状态不会代办申报或付款。' },
  { key: 'profile', title: '我的', start: '在这里进入往来、合同、工作云盘等功能，也可查看同步与草稿、外观与应用锁。',
    check: '切换账号、换机或退出前先检查本机草稿是否同步。入口随账号权限变化。' },
  { key: 'settings', title: '设置与授权', start: '先确认工作台和当前账号，再根据提示调整设置。变更前记下原有选项。',
    check: '仅在可信设备操作，切勿把密码、密钥或验证码发给他人。' },
  { key: 'invoice', title: '票据与凭证', start: '选清晰完整的原件，核对票号、日期、价税合计和关联业务。',
    check: '原件与识别结果逐项核对。发票不能单独证明款项到账。' },
  { key: 'expenses', title: '资金与费用', start: '核对项目、收付款方及费用依据，区分垫付、预支和实际支付。',
    check: '共同付款要核对各方份额、凭证和审批状态，避免重复付款或重复入账。' },
  { key: 'network', title: '协作与合伙', start: '先核对工作室和合作方，再检查工作范围、报价、分成及计划日期。',
    check: '发送前检查接收方与可见资料。协作审批、实际付款和账务记录需分别确认。' },
  { key: 'report', title: '财务报表', start: '先选核算期间，沿报表明细核对来源单据。',
    check: '区分期间发生额与期末余额。异常金额请回到实际流水和凭证核对。' },
  { key: 'assets', title: '固定资产', start: '按资产原件核对名称、购入日期、金额与使用情况。',
    check: '核对已有资产编号和关联凭证，避免重复登记。' },
  { key: 'people', title: '人员与劳务', start: '按实际合作关系核对人员、服务期间、劳务内容和金额。',
    check: '核对收款人和已有付款记录，仅向有权限的经办人提供个人资料。' },
  { key: 'backup', title: '备份与迁移', start: '先确认来源、目标和备份时间，按对应向导操作。',
    check: '重置、迁移或恢复前核对可用备份和操作范围。' },
  { key: 'accounts', title: '账号与权限', start: '按成员分工选择所需功能和项目范围。',
    check: '变更后核对财务和资料可见范围，避免超出工作需要。' },
  { key: 'crm', title: '商务与客户', start: '选择当前业务阶段，先查是否有同一客户和需求的记录。',
    check: '转商机或立项前核对客户、报价和授权。对外发送时检查接收方与资料范围。' },
  { key: 'website', title: '门户网站', start: '核对作品、工作室介绍、联系方式和可见范围。',
    check: '发布前预览访客页面，核对客户与作品授权。' },
  { key: 'guide', title: '使用指南', start: '输入想办的事情或页面名称，例如「记线索」。',
    check: '对照当前账号权限和平台版本，实际数据以本工作台为准。' },
  { key: 'general', title: '使用提示', start: '先确认当前工作台和操作对象，按实际资料填写必填项。',
    check: '提交前核对日期、金额和可见范围。未收到保存确认时，先刷新核对再决定是否重试。' }
];

export const SIGN_IN_GUIDE: GuideTopic = {
  key: 'general', title: '连接工作台', start: '还没有工作台时，点「自建部署教程」。已有工作台可直接输入 HTTPS 地址、账号和密码。',
  check: '首次登录需要联网。遇到证书或地址错误请先和管理员核对。请勿分享密码。'
};

// Some native screens share a broader server topic and need more specific local instructions.
interface ScreenTip {
  screen: string;
  guide: GuideTopic;
}

const SCREENS: ScreenTip[] = [
  { screen: 'sync', guide: { key: 'profile', title: '同步与草稿', start: '联网后查看待同步记录，逐项处理冲突。',
    check: '草稿只保存在当前设备。收到保存与同步确认之前，保留原有资料。' } },
  { screen: 'tasks', guide: { key: 'general', title: 'AI 任务', start: '查看任务状态，完成后进入对应资料核对结果。',
    check: '先确认任务来源。识别或评估结果需人工核对，移除任务前确认已经处理。' } },
  { screen: 'projectAddon', guide: { key: 'project', title: '项目增项', start: '按新增需求填写名称、提出日期和变更金额，标明确认依据。',
    check: '核对增补合同与主合同的关系，避免把同一增项重复计入原项目金额。' } },
  { screen: 'contractLabel', guide: { key: 'contracts', title: '打印归档标签', start: '核对合同编号、名称与归档信息，连接对应标签机。',
    check: '检查标签尺寸和打印权限，用合成资料试印后再正式打印。' } },
  { screen: 'intake', guide: { key: 'reimbursements', title: '外部报销', start: '检查填写范围、项目、垫付人和原始凭证，再核对是否已有报销单。',
    check: '仅向指定对象提供填写链接。采纳前逐笔核对金额和票据。' } },
  { screen: 'billing', guide: { key: 'settings', title: '服务点与订单', start: '先核对柏应号、余额与单价，再按需购买。已付款请先核对订单。',
    check: '获授权的豆包默认免费。仅付费项目按成功调用扣点，一个任务可能调用多次。' } },
  { screen: 'updates', guide: { key: 'settings', title: '鸿蒙版本与升级', start: '先核对当前安装版本，再检查工作台提供的更新。',
    check: '升级前先同步本机草稿。请确认安装来源与签名，不要为覆盖安装而删除本机数据。' } },
  { screen: 'planner', guide: { key: 'network', title: '项目总览与智能组队', start: '核对项目需求与预算范围，再看候选团队和对应报价。',
    check: '组队建议需要人工确认。发出委托前核对合作方、日期和费用依据。' } }
];

export function pageTopic(key: string): GuideTopic {
  const native = SCREENS.find((item: ScreenTip) => item.screen === key);
  if (native) {
    return native.guide;
  }
  return TOPICS.find((topic: GuideTopic) => topic.key === key) || TOPICS[TOPICS.length - 1];
}

export function workspaceTopic(section: string): string {
  switch (section) {
    case 'opc-network': return 'network';
    case 'ai-settings': return 'settings';
    case 'ai-tasks': return 'tasks';
    case 'invoices': return 'invoice';
    case 'reports': return 'report';
    default: return pageTopic(section).key;
  }
}

export function readGuide(record: DataRecord): GuideReply {
  if (!record || typeof record['summary'] !== 'string' || !text(record, 'summary').trim() ||
    text(record, 'summary').length > 800 || typeof record['ai'] !== 'boolean' || typeof record['canAsk'] !== 'boolean') {
    throw new LedgerError('暂时无法读取页面提示。', 422);
  }
  return { summary: text(record, 'summary').trim(), ai: record['ai'] === true, canAsk: record['canAsk'] === true };
}
