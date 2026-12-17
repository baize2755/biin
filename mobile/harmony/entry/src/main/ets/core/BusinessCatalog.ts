// Exact cloud ledger 1.3.4 catalog. The server remains authoritative for postings.
export interface EntryType { key: string; title: string; group: string; mode: string; project: boolean; note: string; }
export const ENTRY_TYPES: EntryType[] = [
  {"key": "sale_ar", "title": "验收开票（未收款）", "group": "客户收入", "mode": "sale", "project": false, "note": "确认收入和销项，同时形成客户应收。"},
  {"key": "sale_bank", "title": "验收开票并收款", "group": "客户收入", "mode": "sale", "project": false, "note": "确认收入及销项，款项同时到账。"},
  {"key": "receive_ar", "title": "收到客户款（冲应收）", "group": "客户收入", "mode": "money", "project": false, "note": "仅冲销已登记的应收款，不重复确认收入。"},
  {"key": "receive_advance", "title": "收到客户预付款", "group": "客户收入", "mode": "money", "project": false, "note": "尚未确认收入的客户来款。若已到增值税纳税时点，另记相应税额。"},
  {"key": "advance_sale", "title": "预收款验收开票", "group": "客户收入", "mode": "sale", "project": false, "note": "将未计销项的预收款转为收入及销项，不再重复记收款。"},
  {"key": "early_invoice", "title": "提前开票（未验收）", "group": "客户收入", "mode": "sale", "project": false, "note": "先形成应收、预收性质净额和销项，收入稍后确认。"},
  {"key": "advance_vat", "title": "预收款提前开票税额", "group": "客户收入", "mode": "tax", "project": false, "note": "只填应确认的销项税额，冲预收款。"},
  {"key": "early_revenue", "title": "先开票后确认收入", "group": "客户收入", "mode": "sale", "project": false, "note": "按原含税额和税率换算净额，转出预收款并确认收入，不重复计税。"},
  {"key": "defer_sale", "title": "验收未到纳税时点", "group": "客户收入", "mode": "sale", "project": false, "note": "需要确有依据：确认收入，税额记待转销项。"},
  {"key": "defer_vat", "title": "待转销项转正", "group": "客户收入", "mode": "tax", "project": false, "note": "只填转正的税额。"},
  {"key": "discount", "title": "销售折让红字冲销", "group": "客户收入", "mode": "sale", "project": false, "note": "填正数折让金额，程序自动反向冲减收入、销项和应收。需真实折让及合规红字凭证。"},
  {"key": "refund_client", "title": "退还客户款", "group": "客户收入", "mode": "money", "project": false, "note": "实际退款，冲应收贷方余额；不再次冲收入。"},
  {"key": "refund_advance", "title": "退还客户预付款", "group": "客户收入", "mode": "money", "project": false, "note": "退还尚未结算的客户预收款。"},
  {"key": "vendor_ap", "title": "制作分包挂账", "group": "项目支出", "mode": "cost", "project": true, "note": "分包已结算，先挂应付款；项目成本先进入在制。"},
  {"key": "vendor_bank", "title": "制作分包直接付款", "group": "项目支出", "mode": "cost", "project": true, "note": "分包已结算且当日付款；不适用于仅付定金。"},
  {"key": "pay_vendor", "title": "支付供应商款", "group": "项目支出", "mode": "money", "project": false, "note": "结清已入账的应付，不再重复确认成本。"},
  {"key": "prepay_vendor", "title": "预付供应商", "group": "项目支出", "mode": "money", "project": false, "note": "仅预付款，暂不确认制作成本。"},
  {"key": "settle_prepay", "title": "预付款结算制作成本", "group": "项目支出", "mode": "cost", "project": true, "note": "结算供应商预付，形成成本及符合条件的待认证进项。"},
  {"key": "refund_vendor", "title": "供应商退预付款", "group": "项目支出", "mode": "money", "project": false, "note": "供应商实际退回预付款。"},
  {"key": "producer_advance", "title": "制片预支备用金", "group": "制片报销", "mode": "money", "project": false, "note": "公司先打给制片备用金，暂不计成本。"},
  {"key": "producer_expense", "title": "制片报销核销备用金", "group": "制片报销", "mode": "cost", "project": true, "note": "根据真实费用凭证冲制片备用金，形成项目成本。"},
  {"key": "producer_return", "title": "制片退回备用金", "group": "制片报销", "mode": "money", "project": false, "note": "未使用备用金退回公司。"},
  {"key": "employee_expense", "title": "员工垫付项目费用", "group": "制片报销", "mode": "cost", "project": true, "note": "员工先垫付的真实项目费用，公司形成对员工的应付款。"},
  {"key": "repay_employee", "title": "归还员工垫付款", "group": "制片报销", "mode": "money", "project": false, "note": "支付已登记的垫付款，不重复记成本。"},
  {"key": "expense_bank", "title": "项目报销即时付款", "group": "制片报销", "mode": "cost", "project": true, "note": "费用已发生，公司当日支付。"},
  {"key": "mgmt_ap", "title": "管理费用挂账", "group": "公司费用", "mode": "cost", "project": false, "note": "非项目日常管理费用，款项尚未支付。"},
  {"key": "mgmt_bank", "title": "管理费用直接付款", "group": "公司费用", "mode": "cost", "project": false, "note": "非项目日常管理费用，当日支付。"},
  {"key": "commission", "title": "真实中介佣金挂账", "group": "公司费用", "mode": "cost", "project": false, "note": "仅真实、独立的中介服务；个人所得税及扣除限额另核实。不是个人回扣出款通道。"},
  {"key": "deduct_vat", "title": "进项勾选抵扣", "group": "税费社保", "mode": "tax", "project": false, "note": "只填本属期确认抵扣的进项税额，从待认证转入进项。"},
  {"key": "transfer_vat", "title": "进项税额转出", "group": "税费社保", "mode": "tax", "project": false, "note": "只填不得抵扣而需转出的进项税额，计入指定项目或管理费用。"},
  {"key": "pay_vat", "title": "缴纳增值税", "group": "税费社保", "mode": "money", "project": false, "note": "实际缴纳已计提增值税。"},
  {"key": "pay_surcharge", "title": "缴纳附加等税费", "group": "税费社保", "mode": "money", "project": false, "note": "实际缴纳已计提附加。其他税种用调整凭证计提。"},
  {"key": "pay_cit", "title": "缴纳企业所得税", "group": "税费社保", "mode": "money", "project": false, "note": "实际所得税预缴或补缴，不再重复计所得税费用。"},
  {"key": "pay_pit", "title": "缴纳代扣个人所得税", "group": "税费社保", "mode": "money", "project": false, "note": "实际缴纳已代扣的工资、劳务个税。"},
  {"key": "pay_social", "title": "缴纳社保公积金", "group": "税费社保", "mode": "money", "project": false, "note": "缴纳工资表已计提的单位及个人部分合计。"},
  {"key": "social_employer", "title": "零工资时单位社保计提", "group": "税费社保", "mode": "money", "project": false, "note": "仅用于未在工资表计提的单位承担部分，避免重复。"},
  {"key": "social_personal", "title": "代垫个人社保", "group": "税费社保", "mode": "money", "project": false, "note": "形成对员工的其他应收与应缴社保。实际总扣款另记缴纳。"},
  {"key": "social_repay", "title": "收回代垫个人社保", "group": "税费社保", "mode": "money", "project": false, "note": "员工实际归还公司代垫个人社保。"},
  {"key": "asset_buy", "title": "购置固定资产", "group": "资产资金", "mode": "cost", "project": false, "note": "资产已达到确认条件，付款当日完成；另建折旧卡片，不重复记购置。"},
  {"key": "asset_ap", "title": "购置固定资产（未付款）", "group": "资产资金", "mode": "cost", "project": false, "note": "资产已确认但尚未付款，稍后用支付供应商款。"},
  {"key": "owner_loan", "title": "股东借款给公司", "group": "资产资金", "mode": "money", "project": false, "note": "真实借款到账，形成对股东负债，不是营业收入。"},
  {"key": "owner_repay", "title": "归还股东借款", "group": "资产资金", "mode": "money", "project": false, "note": "归还已登记的股东借款。"},
  {"key": "capital", "title": "股东实缴出资", "group": "资产资金", "mode": "money", "project": false, "note": "实际收到出资，不是认缴注册资本。"},
  {"key": "bank_fee", "title": "银行手续费", "group": "资产资金", "mode": "money", "project": false, "note": "实际银行手续费。"},
  {"key": "bank_interest", "title": "银行存款利息", "group": "资产资金", "mode": "money", "project": false, "note": "实际收到存款利息，冲减财务费用。"},
];

export function businessGroups(): string[] {
  const groups: string[] = [];
  for (const item of ENTRY_TYPES) if (!groups.includes(item.group)) groups.push(item.group);
  return groups;
}
export function businessChoices(group: string, query: string): EntryType[] {
  const needle: string = query.trim().toLowerCase();
  return ENTRY_TYPES.filter((item: EntryType) => (!group || item.group === group) &&
    (!needle || (item.title + ' ' + item.note + ' ' + item.group + ' ' + item.key).toLowerCase().includes(needle)));
}
export function requiresOriginalRate(key: string): boolean { return key === 'advance_vat' || key === 'defer_vat'; }
export function amountLabel(key: string): string {
  const item: EntryType | undefined = ENTRY_TYPES.find((value: EntryType) => value.key === key);
  return item && item.mode === 'tax' ? '本次税额 · 元' : '含税金额 / 实际收付额 · 元';
}
