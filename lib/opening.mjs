// Opening balances are a separate starting state. They never become monthly activity.
export const openingGroups = [
  ['资金与资产', ['1002','1405','1601','1602']],
  ['往来明细', ['1122','2203','1123','2202','1221','2241']],
  ['薪酬与税款', ['2211','2212','2221i','2221p','2221u','2221d','2222','2223','2224','2225']],
  ['所有者权益', ['4001','4104']]
];
export const openingAccounts = openingGroups.flatMap(([,codes])=>codes);
export const detailedAccounts = ['1122','1123','1221','2202','2203','2241'];
export const incomeAccounts = ['6001','6401','6403','6601','6602','6603','6801'];
export const validOpeningMonth = m=>typeof m==='string' && /^20\d\d-(0[1-9]|1[0-2])$/.test(m);
const postedKinds = ['entry','payroll','labor','adjustment','asset','taxPeriod','close','projectReimbursement'];
export const openingBlocked = records=>records.some(r=>postedKinds.includes(r.kind));
const debitOnly = ['1002','1122','1123','1221','1405','1601','2221i','2221p'];
const creditOnly = ['1602','2202','2203','2241','4001','2221d'];
export const defaultCredit = account=>creditOnly.includes(account) || (account.startsWith('2') && !debitOnly.includes(account)) || account==='4104';
const amountOk = (v, signed=false)=> (typeof v==='number'||typeof v==='string')
  && /^-?\d{1,11}(?:\.\d{1,2})?$/.test(String(v))
  && (signed||Number(v)>=0) && Math.abs(Number(v))<=1e10;
const blank = v=>v===undefined||v==='';
const fen = v=>Math.round(Number(v||0)*100);
const badKeys = (obj, keys)=>Object.keys(obj).some(k=>!keys.includes(k));
export function openingTotals(lines) {
  let debit=0, credit=0;
  for(const line of lines) {
    if (amountOk(line?.debit)) debit+=fen(line.debit);
    if (amountOk(line?.credit)) credit+=fen(line.credit);
  }
  return {debit,credit,diff:debit-credit};
}
export function validateOpening(r, records) {
  const errors = [];
  if(r.id!=='opening'||r.kind!=='opening'||records.filter(x=>x.kind==='opening').length>1) errors.push('每个账套只能有一份期初余额');
  if(badKeys(r,['kind','id','month','lines','ytd','confirmed','source','adjustment'])) errors.push('含不支持的期初数据字段');
  if(r.confirmed!==true) errors.push('请先核对原报表并确认');
  if(r.source!==undefined&&(typeof r.source!=='string'||r.source.length>300)) errors.push('来源说明最多 300 字');
  if(!validOpeningMonth(r.month)||records.find(x=>x.kind==='settings')?.startDate!==r.month+'-01') errors.push('启用月须与账套启用日一致，且从月初开始');
  if(!Array.isArray(r.lines)||r.lines.length>1000) return [...errors,'期初余额表最多 1,000 行'];
  const contacts=new Set(records.filter(x=>x.kind==='contact').map(x=>x.id));
  const projects=new Map(records.filter(x=>x.kind==='project').map(x=>[x.id,x]));
  const keys=new Set(),sum={};
  for(const [idx,l] of r.lines.entries()){
    const err=s=>errors.push('第 '+(idx+1)+' 行 · '+s);
    if(!l||typeof l!=='object'||badKeys(l,['account','debit','credit','contactId','projectId'])){err('明细格式错误');continue;}
    const {account:a,credit:c,debit:d,contactId='',projectId=''}=l;
    if(!openingAccounts.includes(a)){err('请选择支持的资产负债科目，损益填入本年累计');continue;}
    if((!blank(d)&&!amountOk(d))||(!blank(c)&&!amountOk(c))){err('请按元填非负金额，最多两位小数、单笔不超过 100 亿元');continue;}
    if((fen(c)>0)===(fen(d)>0)){err('仅借方或贷方一边填正数');continue;}
    if((debitOnly.includes(a)&&fen(c))||(creditOnly.includes(a)&&fen(d))) err('借贷方向异常，请按实际往来重分类后填写');
    if(typeof contactId!=='string'||(detailedAccounts.includes(a)?!contacts.has(contactId):contactId!=='')) err('请按往来对象拆分并选择已登记对象');
    if(typeof projectId!=='string'||(projectId&&!projects.has(projectId))||(projectId&&a!=='1405'&&!detailedAccounts.includes(a))) err('项目不存在或科目不支持关联项目');
    if(a==='1405'&&!projectId) err('在制成本须分项目录入');
    if(a==='1405'&&projects.get(projectId)?.completionDate&&projects.get(projectId).completionDate<r.month+'-01') err('项目在启用前已完工，请复核在制成本');
    const key=JSON.stringify([a,contactId,projectId]);
    if(keys.has(key)) err('同一科目、对象和项目请合并，避免重复');
    keys.add(key);
    sum[a]=(sum[a]||0)+fen(d)-fen(c);
  }
  if(-(sum['1602']||0)>(sum['1601']||0)) errors.push('累计折旧超过固定资产原值');
  if(openingTotals(r.lines).diff!==0) errors.push('期初借贷不平衡');
  if(!r.ytd||Array.isArray(r.ytd)||typeof r.ytd!=='object'||badKeys(r.ytd,incomeAccounts)) return [...errors,'本年累计损益科目无效'];
  if(!blank(r.adjustment)&&!amountOk(r.adjustment,true)) errors.push('期前纳税调整金额无效');
  const january=String(r.month).endsWith('-01');
  if(!january&&incomeAccounts.some(a=>!amountOk(r.ytd[a],true))) errors.push('请核实本年度截至上月的全部损益，确为零时填 0');
  if(january&&(Object.keys(r.ytd).length||fen(r.adjustment)!==0)) errors.push('1 月启用不能带入上一年损益及纳税调整');
  if(!r.lines.length&&!Object.values(r.ytd).some(v=>fen(v)!==0)) errors.push('无余额和损益时可直接用现有零账套记账');
  return [...new Set(errors)];
}

// Validate the final transaction, including nested references and attempts to combine
// unposting or deleting business with replacing opening figures in a single request.
export function openingTransition(before,next,changes,reason){
  const was=before.find(x=>x.kind==='opening');
  const now=next.find(x=>x.kind==='opening');
  if(!was&&!now)return [];
  if(!now)return ['已启用的期初余额不可删除'];
  if(changes.some(c=>c.record.kind==='opening')){
    if(openingBlocked(before)||openingBlocked(next))return ['账套有已录业务、税算或月结，不能再导入或改写期初'];
    if(was&&(!reason||typeof reason!=='string'||!reason.trim())) return ['请说明更正期初的原因'];
  }
  if(next.some(r=>r.kind==='close'&&r.month<now.month))return ['不能结转启用前月份'];
  return validateOpening(now,next);
}
