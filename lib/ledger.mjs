import {validTaxProfile,validTaxCalendar} from './tax-profile.mjs';
import {isCategoryId} from './categories.mjs';
import {validateOpening,incomeAccounts} from './opening.mjs';
import {LIFECYCLE_KINDS,validateLifecycle} from './project-lifecycle.mjs';
import {CONTRACT_KINDS,COMPANY,validateContracts,PAY_IN,PAY_OUT,REFUND_IN,REFUND_OUT} from './contracts.mjs';
import {REIMBURSEMENT,validateReimbursement} from './reimbursements.mjs';
// All posted amounts are integer cents. Positive = debit; negative = credit.
import {BUSINESS_LINK,validateBusinessLinks} from './business-links.mjs';
import {PROJECT_ADDON,validateAddonRecord} from './project-addons.mjs';
export const VERSION = '3.6.0';
export const DEFAULTS = {...COMPANY,city:'',startDate:'2026-11-01',accounting:'待核实',rate:6,cityRate:7,eduRate:3,localRate:2,small:'待确认',half:'待确认',eduExempt:'待确认',taxConfirmed:false,priorLoss:0};
export const ACCOUNTS = {
 '1002':'银行存款','1122':'应收账款','1123':'预付账款','1221':'其他应收款','1405':'在制项目成本','1601':'固定资产','1602':'累计折旧',
 '2202':'应付账款','2203':'预收账款','2241':'其他应付款','2211':'应付职工薪酬','2212':'应付社保公积金','2221o':'增值税销项','2221i':'增值税进项','2221p':'待认证进项','2221u':'未交增值税','2221d':'待转销项','2222':'应交代扣个税','2223':'应交附加','2224':'应交企业所得税','2225':'其他应交税费','4001':'实收资本','4104':'未分配利润','6001':'主营业务收入','6401':'主营业务成本','6403':'税金及附加','6601':'销售费用','6602':'管理费用','6603':'财务费用','6801':'所得税费用'
};
// key, friendly title, group, accounting explanation, input mode
export const TYPES = [
 ['sale_ar','验收开票（未收款）','客户收入','确认收入和销项，同时形成客户应收。','sale'],
 ['sale_bank','验收开票并收款','客户收入','确认收入及销项，款项同时到账。','sale'],
 ['receive_ar','收到客户款（冲应收）','客户收入','仅冲销已登记的应收款，不重复确认收入。','money'],
 ['receive_advance','收到客户预付款','客户收入','尚未确认收入的客户来款。若已到增值税纳税时点，另记相应税额。','money'],
 ['advance_sale','预收款验收开票','客户收入','将未计销项的预收款转为收入及销项，不再重复记收款。','sale'],
 ['early_invoice','提前开票（未验收）','客户收入','先形成应收、预收性质净额和销项，收入稍后确认。','sale'],
 ['advance_vat','预收款提前开票税额','客户收入','只填应确认的销项税额，冲预收款。','tax'],
 ['early_revenue','先开票后确认收入','客户收入','按原含税额和税率换算净额，转出预收款并确认收入，不重复计税。','sale'],
 ['defer_sale','验收未到纳税时点','客户收入','需要确有依据：确认收入，税额记待转销项。','sale'],
 ['defer_vat','待转销项转正','客户收入','只填转正的税额。','tax'],
 ['discount','销售折让红字冲销','客户收入','填正数折让金额，程序自动反向冲减收入、销项和应收。需真实折让及合规红字凭证。','sale'],
 ['refund_client','退还客户款','客户收入','实际退款，冲应收贷方余额；不再次冲收入。','money'],
 ['refund_advance','退还客户预付款','客户收入','退还尚未结算的客户预收款。','money'],
 ['vendor_ap','制作分包挂账','项目支出','分包已结算，先挂应付款；项目成本先进入在制。','cost'],
 ['vendor_bank','制作分包直接付款','项目支出','分包已结算且当日付款；不适用于仅付定金。','cost'],
 ['pay_vendor','支付供应商款','项目支出','结清已入账的应付，不再重复确认成本。','money'],
 ['prepay_vendor','预付供应商','项目支出','仅预付款，暂不确认制作成本。','money'],
 ['settle_prepay','预付款结算制作成本','项目支出','结算供应商预付，形成成本及符合条件的待认证进项。','cost'],
 ['refund_vendor','供应商退预付款','项目支出','供应商实际退回预付款。','money'],
 ['producer_advance','制片预支备用金','制片报销','公司先打给制片备用金，暂不计成本。','money'],
 ['producer_expense','制片报销核销备用金','制片报销','根据真实费用凭证冲制片备用金，形成项目成本。','cost'],
 ['producer_return','制片退回备用金','制片报销','未使用备用金退回公司。','money'],
 ['employee_expense','员工垫付项目费用','制片报销','员工先垫付的真实项目费用，公司形成对员工的应付款。','cost'],
 ['repay_employee','归还员工垫付款','制片报销','支付已登记的垫付款，不重复记成本。','money'],
 ['expense_bank','项目报销即时付款','制片报销','费用已发生，公司当日支付。','cost'],
 ['mgmt_ap','管理费用挂账','公司费用','非项目日常管理费用，款项尚未支付。','cost'],
 ['mgmt_bank','管理费用直接付款','公司费用','非项目日常管理费用，当日支付。','cost'],
 ['commission','真实中介佣金挂账','公司费用','仅真实、独立的中介服务；个人所得税及扣除限额另核实。不是个人回扣出款通道。','cost'],
 ['deduct_vat','进项勾选抵扣','税费社保','只填本属期确认抵扣的进项税额，从待认证转入进项。','tax'],
 ['transfer_vat','进项税额转出','税费社保','只填不得抵扣而需转出的进项税额，计入指定项目或管理费用。','tax'],
 ['pay_vat','缴纳增值税','税费社保','实际缴纳已计提增值税。','money'],
 ['pay_surcharge','缴纳附加等税费','税费社保','实际缴纳已计提附加。其他税种用调整凭证计提。','money'],
 ['pay_cit','缴纳企业所得税','税费社保','实际所得税预缴或补缴，不再重复计所得税费用。','money'],
 ['pay_pit','缴纳代扣个人所得税','税费社保','实际缴纳已代扣的工资、劳务个税。','money'],
 ['pay_social','缴纳社保公积金','税费社保','缴纳工资表已计提的单位及个人部分合计。','money'],
 ['social_employer','零工资时单位社保计提','税费社保','仅用于未在工资表计提的单位承担部分，避免重复。','money'],
 ['social_personal','代垫个人社保','税费社保','形成对员工的其他应收与应缴社保。实际总扣款另记缴纳。','money'],
 ['social_repay','收回代垫个人社保','税费社保','员工实际归还公司代垫个人社保。','money'],
 ['asset_buy','购置固定资产','资产资金','资产已达到确认条件，付款当日完成；另建折旧卡片，不重复记购置。','cost'],
 ['asset_ap','购置固定资产（未付款）','资产资金','资产已确认但尚未付款，稍后用支付供应商款。','cost'],
 ['owner_loan','股东借款给公司','资产资金','真实借款到账，形成对股东负债，不是营业收入。','money'],
 ['owner_repay','归还股东借款','资产资金','归还已登记的股东借款。','money'],
 ['capital','股东实缴出资','资产资金','实际收到出资，不是认缴注册资本。','money'],
 ['bank_fee','银行手续费','资产资金','实际银行手续费。','money'],
 ['bank_interest','银行存款利息','资产资金','实际收到存款利息，冲减财务费用。','money']
];
export const typeInfo = key => TYPES.find(t=>t[0]===key);
export const cents = value => Math.round((Number(value)||0)*100);
export const yuan = value => (value||0)/100;
export const money = value => new Intl.NumberFormat('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2}).format(yuan(value));
export const monthOf = d => String(d||'').slice(0,7);
export const monthEnd = month => {const [y,m]=month.split('-').map(Number);return `${month}-${new Date(Date.UTC(y,m,0)).getUTCDate()}`;};
export const addMonth = (m,n) => {let [y,k]=m.split('-').map(Number); const d=new Date(Date.UTC(y,k-1+n,1));return d.toISOString().slice(0,7);};
export function wageTax(t) { const limits=[3600000,14400000,30000000,42000000,66000000,96000000,Infinity], rates=[.03,.1,.2,.25,.3,.35,.45], quick=[0,252000,1692000,3192000,5292000,8592000,18192000];let i=limits.findIndex(l=>t<=l);return Math.max(0,Math.round(t*rates[i]-quick[i])); }
export function laborTax(t){const base=t<=400000?Math.max(0,t-80000):Math.round(t*.8);return Math.max(0,Math.round(base<=2000000?base*.2:base<=5000000?base*.3-200000:base*.4-700000));}
const hasNumber = v => v!=='' && v!==undefined && v!==null && Number.isFinite(Number(v));
export function calcPeople(records) {
 const employees=records.filter(r=>r.kind==='employee'); const result={payroll:[],labor:[]}; const cum={};
 const rows=records.filter(r=>r.kind==='payroll').sort((a,b)=>(a.payDate||'9999').localeCompare(b.payDate||'9999')||a.id.localeCompare(b.id));
 for(const r of rows){ const e=employees.find(e=>e.id===r.employeeId); const gross=cents(r.gross), personal=cents(r.personalSocial)+cents(r.personalFund); let tax=0, taxable=0, count=0;
  if(r.payDate && e){ const key=e.id+'|'+r.payDate.slice(0,4); const c=cum[key]||{income:0,deduction:0,withheld:0,relief:0};c.income+=gross-cents(r.exempt);c.deduction+=personal+cents(r.special)+cents(r.otherDeduction);c.relief+=cents(r.relief);
   const y=Number(r.payDate.slice(0,4));const join=e.joinDate?.slice(0,4)===String(y)?Number(e.joinDate.slice(5,7)):1;count=Math.max(0,Number(r.payDate.slice(5,7))-join+1);taxable=Math.max(0,c.income-c.deduction-count*500000);tax=hasNumber(r.actualPit)?cents(r.actualPit):Math.max(0,wageTax(taxable)-c.relief-c.withheld);c.withheld+=tax;cum[key]=c;
  }
  result.payroll.push({...r,personName:e?.name||'未关联员工',personDoc:e?.document||'',tax,grossCents:gross,net:gross-personal-tax,cost:gross+cents(r.employerSocial)+cents(r.employerFund),taxable,months:count});
 }
 const batches={};for(const r of records.filter(r=>r.kind==='labor').sort((a,b)=>a.date.localeCompare(b.date)||a.doc.localeCompare(b.doc))){const key=r.document+'|'+monthOf(r.date)+'|'+r.batch; const c=batches[key]||{total:0,tax:0};const income=cents(r.gross)-cents(r.invoiceVat);c.total+=income;const tax=hasNumber(r.actualPit)?cents(r.actualPit):Math.max(0,laborTax(c.total)-c.tax);c.tax+=tax;batches[key]=c;result.labor.push({...r,tax,net:cents(r.gross)-tax,cost:cents(r.gross),batchIncome:c.total});}
 return result;
}
// Same cash-flow basis as HarmonyOS monthlyFlow. Never infer cash from an invoice.
export function monthlyFlow(records,month){
 let customerReceived=0,supplierPaid=0;
 for(const r of records){
  if(r.kind!=='entry'||monthOf(r.date)!==month)continue;
  const value=cents(r.amount);
  if(PAY_IN.includes(r.type))customerReceived+=value;
  if(REFUND_OUT.includes(r.type))customerReceived-=value;
  if(PAY_OUT.includes(r.type))supplierPaid+=value;
  if(REFUND_IN.includes(r.type))supplierPaid-=value;
 }
 return {customerReceived,supplierPaid};
}
export function openingBalance(records,month) {
 const opening=records.find(r=>r.kind==='opening');
 if(opening&&opening.month<=month&&opening.month.slice(0,4)===month.slice(0,4))
   return calculate(records,opening.month,true).balance;
 return calculate(records,String(Number(month.slice(0,4))-1)+'-12').balance;
}
export function calculate(records, month='2026-11',openingOnly=false) {
 const settings={...DEFAULTS,...records.find(r=>r.kind==='settings')};const end=monthEnd(month),start=settings.startDate||'2026-11-01';const projects=records.filter(r=>r.kind==='project');const people=calcPeople(records);const journals=[],issues=[];
 const opening=records.find(r=>r.kind==='opening'&&r.month<=month);
 const initial=(opening?.lines||[]).map((l,i)=>({
   source:'opening-'+i,date:start,contactId:l.contactId||'',projectId:l.projectId||'',
   lines:[{account:l.account,amount:cents(l.debit)-cents(l.credit)}]
 }));
 const history=Object.fromEntries(incomeAccounts.map(a=>[a,cents(opening?.ytd?.[a])*(a==='6001'?-1:1)]));
 const openingYear=opening?.month.slice(0,4);
 if(opening&&opening.month.slice(-2)!=='01'){
   if(people.payroll.some(r=>r.payDate?.startsWith(openingYear)&&r.payDate<=end&&!hasNumber(r.actualPit)&&records.find(e=>e.id===r.employeeId)?.joinDate<start))
     issues.push({level:'error',text:'启用前员工的累计扣缴明细未迁入，请按扣缴端逐月填写实扣个税。'});
   if(openingYear===month.slice(0,4))issues.push({level:'info',text:'本年损益含启用前累计；季度业务、工资扣缴及历史预缴明细请另与原账核对。'});
 }
 if(initial.some(j=>j.lines[0].account==='1601'))issues.push({level:'warn',text:'原固定资产仅结转余额，请按原折旧明细逐月补记折旧调整。'});
 const post=(date,source,memo,lines,projectId='',contactId='')=>{if(openingOnly||!date||date>end||date<start)return;const clean=lines.filter(l=>l[1]).map(([account,amount])=>({account,amount:Math.round(amount)}));if(!clean.length)return;const diff=clean.reduce((s,l)=>s+l.amount,0);if(diff)throw Error('分录不平衡：'+source+' '+diff);journals.push({date,source,memo,projectId,contactId,lines:clean});};
 const costAcc = r=>r.projectId?'1405':r.category==='销售'?'6601':'6602';
 for(const r of records.filter(r=>r.kind==='entry')){
 const a=cents(r.amount),info=typeInfo(r.type);if(!info){issues.push({level:'error',text:`未知业务类型：${r.doc}`,id:r.id});continue;}
 const vat=hasNumber(r.vat)?cents(r.vat):Math.round(a*(Number(r.rate)||0)/(100+(Number(r.rate)||0))),net=a-vat;const input=r.deductible?vat:0,n=a-input;let lines=[];const debitCost=[costAcc(r),n],inLine=['2221p',input];
 switch(r.type){
 case 'sale_ar':lines=[['1122',a],['6001',-net],['2221o',-vat]];break;
 case 'sale_bank':lines=[['1002',a],['6001',-net],['2221o',-vat]];break;
 case 'receive_ar':lines=[['1002',a],['1122',-a]];break;
 case 'receive_advance':lines=[['1002',a],['2203',-a]];break;
 case 'advance_sale':lines=[['2203',a],['6001',-net],['2221o',-vat]];break;
 case 'early_invoice':lines=[['1122',a],['2203',-net],['2221o',-vat]];break;
 case 'advance_vat':lines=[['2203',a],['2221o',-a]];break;
 case 'early_revenue':lines=[['2203',net],['6001',-net]];break;
 case 'defer_sale':lines=[['1122',a],['6001',-net],['2221d',-vat]];break;
 case 'defer_vat':lines=[['2221d',a],['2221o',-a]];break;
 case 'discount':lines=[['1122',-a],['6001',net],['2221o',vat]];break;
 case 'refund_client':lines=[['1122',a],['1002',-a]];break;
 case 'refund_advance':lines=[['2203',a],['1002',-a]];break;
 case 'vendor_ap':lines=[debitCost,inLine,['2202',-a]];break;
 case 'vendor_bank':case 'expense_bank':lines=[debitCost,inLine,['1002',-a]];break;
 case 'pay_vendor':lines=[['2202',a],['1002',-a]];break;
 case 'prepay_vendor':lines=[['1123',a],['1002',-a]];break;
 case 'settle_prepay':lines=[debitCost,inLine,['1123',-a]];break;
 case 'refund_vendor':lines=[['1002',a],['1123',-a]];break;
 case 'producer_advance':lines=[['1221',a],['1002',-a]];break;
 case 'producer_expense':lines=[debitCost,inLine,['1221',-a]];break;
 case 'producer_return':lines=[['1002',a],['1221',-a]];break;
 case 'employee_expense':lines=[debitCost,inLine,['2241',-a]];break;
 case 'repay_employee':lines=[['2241',a],['1002',-a]];break;
 case 'mgmt_ap':lines=[['6602',n],inLine,['2202',-a]];break;
 case 'mgmt_bank':lines=[['6602',n],inLine,['1002',-a]];break;
 case 'commission':lines=[['6601',n],inLine,['2202',-a]];break;
 case 'deduct_vat':lines=[['2221i',a],['2221p',-a]];break;
 case 'transfer_vat':lines=[[costAcc(r),a],['2221i',-a]];break;
 case 'pay_vat':lines=[['2221u',a],['1002',-a]];break;
 case 'pay_surcharge':lines=[['2223',a],['1002',-a]];break;
 case 'pay_cit':lines=[['2224',a],['1002',-a]];break;
 case 'pay_pit':lines=[['2222',a],['1002',-a]];break;
 case 'pay_social':lines=[['2212',a],['1002',-a]];break;
 case 'social_employer':lines=[[costAcc(r),a],['2212',-a]];break;
 case 'social_personal':lines=[['1221',a],['2212',-a]];break;
 case 'social_repay':lines=[['1002',a],['1221',-a]];break;
 case 'asset_buy':case 'asset_ap':lines=[['1601',n],inLine,[r.type==='asset_buy'?'1002':'2202',-a]];break;
 case 'owner_loan':lines=[['1002',a],['2241',-a]];break;
 case 'owner_repay':lines=[['2241',a],['1002',-a]];break;
 case 'capital':lines=[['1002',a],['4001',-a]];break;
 case 'bank_fee':lines=[['6603',a],['1002',-a]];break;
 case 'bank_interest':lines=[['1002',a],['6603',-a]];break;
 }
 post(r.date,r.id,r.memo||info[1],lines,r.projectId,r.contactId);
 }
 for(const r of people.payroll){const d=r.month+'-01',social=cents(r.employerSocial)+cents(r.employerFund);post(d,r.id,r.personName+' 工资计提',[[costAcc(r),r.grossCents+social],['2211',-r.grossCents],['2212',-social]],r.projectId,r.employeeId);if(r.payDate){const personal=cents(r.personalSocial)+cents(r.personalFund);post(r.payDate,r.id,r.personName+' 工资发放',[['2211',r.grossCents],['2212',-personal],['2222',-r.tax],['1002',-r.net]],r.projectId,r.employeeId);}}
 for(const r of people.labor)post(r.date,r.id,r.name+' 劳务报酬',[[costAcc(r),r.cost],['2222',-r.tax],['1002',-r.net]],r.projectId,r.document);
 for(const r of records.filter(r=>r.kind==='adjustment'))post(r.date,r.id,r.memo,(r.lines||[]).map(l=>[l.account,cents(l.debit)-cents(l.credit)]),r.projectId,r.contactId);
 for(const r of records.filter(r=>r.kind==='asset')){const base=cents(r.original)-cents(r.residual),life=Number(r.life)||36;let used=0;for(let i=1;i<=life;i++){const m=addMonth(monthOf(r.useDate),i);const d=monthEnd(m);if(d>end||(r.disposeDate&&m>monthOf(r.disposeDate)))break;const dep=Math.min(base-used,Math.round(base/life));used+=dep;post(d,r.id,r.name+' 折旧',[[costAcc(r),dep],['1602',-dep]],r.projectId);}}
 // Transfer each cost at completion (or the later cost date); never transfer revenue automatically.
 const wip=[...initial,...journals];for(const j of wip){const p=projects.find(p=>p.id===j.projectId);const amount=j.lines.filter(l=>l.account==='1405').reduce((s,l)=>s+l.amount,0);if(p?.completionDate&&amount){const date=j.date>p.completionDate?j.date:p.completionDate;post(date,'cost-'+j.source,'项目完工成本结转',[['6401',amount],['1405',-amount]],p.id,j.contactId);}}
 const taxMonths=[];let carry=initial.filter(j=>j.lines[0].account==='2221i').reduce((n,j)=>n+j.lines[0].amount,0);const taxRecords=records.filter(r=>r.kind==='taxPeriod');
 for(let m=monthOf(start);!openingOnly&&m<=month;m=addMonth(m,1)){const d=monthEnd(m),subset=journals.filter(j=>monthOf(j.date)===m),s=acc=>subset.reduce((n,j)=>n+j.lines.filter(l=>l.account===acc).reduce((a,l)=>a+l.amount,0),0);const output=-s('2221o'),input=s('2221i'),available=carry+input,due=Math.max(0,output-available);carry=Math.max(0,available-output);post(d,'vat-'+m,'增值税月末结转',[['2221o',output],['2221i',-output+due],['2221u',-due]]);
 const tr=taxRecords.find(t=>t.month===m)||{};const policy={...settings};for(const k of ['small','half','eduExempt','cityRate','eduRate','localRate'])if(tr[k]!==''&&tr[k]!==undefined&&tr[k]!==null)policy[k]=tr[k];
 const measuredSales=records.filter(r=>r.kind==='entry'&&monthOf(r.date)===m).reduce((sum,r)=>{const a=cents(r.amount),vat=hasNumber(r.vat)?cents(r.vat):Math.round(a*(Number(r.rate)||0)/(100+(Number(r.rate)||0)));if(['sale_ar','sale_bank','advance_sale','early_invoice'].includes(r.type))return sum+a-vat;if(r.type==='discount')return sum-a+vat;if(['advance_vat','defer_vat'].includes(r.type)&&Number(r.rate)>0)return sum+Math.round(a*100/Number(r.rate));return sum;},0);const sale=hasNumber(tr.vatSales)?cents(tr.vatSales):measuredSales;
 const exempt=policy.eduExempt==='是'&&sale<=10000000;const half=policy.half==='是'&&Number(m.slice(0,4))<=2027?.5:1;const surcharge=Math.round(due*(Number(policy.cityRate)+(exempt?0:Number(policy.eduRate)+Number(policy.localRate)))/100*half);post(d,'surcharge-'+m,'附加税费测算计提',[['6403',surcharge],['2223',-surcharge]]);const adjust=cents(tr.adjustment),other=cents(tr.otherTaxes);if(other)post(d,'other-'+m,'其他税费人工核实计提',[['6403',other],['2225',-other]]);
 taxMonths.push({small:policy.small,month:m,output,input,openingCarry:available-input,carry,due,sales:sale,surcharge,adjustment:adjust,confirmed:!!tr.confirmed,other});
 }
 // Cumulative enterprise income tax provision; Q/YTD prepayment is shown separately.
 for(const t of taxMonths){const year=t.month.slice(0,4);const current=journals.filter(j=>j.date<=monthEnd(t.month)&&j.date.startsWith(year));const brought=year===openingYear;const sm=acc=>(brought?history[acc]||0:0)+current.reduce((s,j)=>s+j.lines.filter(l=>l.account===acc).reduce((n,l)=>n+l.amount,0),0);const profit=-sm('6001')-sm('6401')-sm('6403')-sm('6601')-sm('6602')-sm('6603');let loss=year===monthOf(start).slice(0,4)?cents(settings.priorLoss):0;for(const r of taxRecords.filter(r=>r.month.startsWith(year)&&r.month<=t.month).sort((a,b)=>a.month.localeCompare(b.month)))if(hasNumber(r.priorLoss))loss=cents(r.priorLoss);const adjustment=brought?cents(opening.adjustment):0;const taxable=Math.max(0,profit+adjustment+taxMonths.filter(x=>x.month<=t.month&&x.month.startsWith(year)).reduce((s,x)=>s+x.adjustment,0)-loss);const rate=t.small==='是'&&Number(year)<=2027&&taxable<=300000000?.05:.25;const expected=Math.round(taxable*rate),previous=sm('6801');
 // Keep a prior provision discrepancy out of current expense until separately reconciled.
 let gap=0;
 if(brought&&opening.month.slice(-2)!=='01'){
   const initialProfit=-incomeAccounts.filter(a=>a!=='6801').reduce((n,a)=>n+history[a],0);
   const initialTaxable=Math.max(0,initialProfit+adjustment-cents(settings.priorLoss));
   const initialRate=taxMonths[0].small==='是'&&Number(year)<=2027&&initialTaxable<=300000000?.05:.25;
   gap=Math.round(initialTaxable*initialRate)-history['6801'];
   if(gap&&t.month===month)issues.push({level:'warn',text:'启用前所得税累计测算与原表费用差额 '+money(gap)+' 元未自动计提，请对照原申报和预缴记录核实。'});
 }
 const provision=expected-gap-previous;post(monthEnd(t.month),'cit-'+t.month,'所得税累计测算计提',[['6801',provision],['2224',-provision]]);Object.assign(t,{profit,taxable,citCumulative:expected,rate,citProvision:provision,openingCitGap:gap});}
 journals.sort((a,b)=>a.date.localeCompare(b.date)||a.source.localeCompare(b.source));
 const books=[...initial,...journals];
 const balances={},movement={};
 for(const j of books)for(const l of j.lines)balances[l.account]=(balances[l.account]||0)+l.amount;
 for(const j of journals)if(monthOf(j.date)===month)for(const l of j.lines)movement[l.account]=(movement[l.account]||0)+l.amount;
 const pl=b=>{const revenue=-(b['6001']||0)||0,cost=b['6401']||0,surcharge=b['6403']||0,management=b['6602']||0,selling=b['6601']||0,finance=b['6603']||0,cit=b['6801']||0;return {revenue,cost,grossProfit:revenue-cost,surcharge,management,selling,finance,pretax:revenue-cost-surcharge-management-selling-finance,cit,net:revenue-cost-surcharge-management-selling-finance-cit};};
 const year=month.slice(0,4),yb=openingYear===year?{...history}:{};for(const j of journals.filter(j=>j.date.startsWith(year)))for(const l of j.lines)yb[l.account]=(yb[l.account]||0)+l.amount;
 const contacts=records.filter(r=>r.kind==='contact').map(r=>{const b={};for(const j of books.filter(j=>j.contactId===r.id))for(const l of j.lines)b[l.account]=(b[l.account]||0)+l.amount;return {...r,ar:b['1122']||0,prepay:b['1123']||0,otherAr:b['1221']||0,ap:-(b['2202']||0),advance:-(b['2203']||0),otherAp:-(b['2241']||0)};});
 // Reclassify debit/credit balances by counterparty including unmatched manual adjustments.
 const reclass=(a,b)=>{let ap=0,an=0,bp=0,bn=0;const keys=new Set(books.filter(j=>j.lines.some(l=>l.account===a||l.account===b)).map(j=>j.contactId||'_'));for(const k of keys){let av=0,bv=0;for(const j of books.filter(j=>(j.contactId||'_')===k))for(const l of j.lines){if(l.account===a)av+=l.amount;if(l.account===b)bv+=l.amount;}ap+=Math.max(0,av);an+=Math.max(0,-av);bp+=Math.max(0,bv);bn+=Math.max(0,-bv);}return {asset:ap+bp,liability:an+bn};};
 const customer=reclass('1122','2203'),vendor=reclass('1123','2202'),other=reclass('1221','2241');const v=a=>balances[a]||0;const vatNet=v('2221i')+v('2221p')-Math.min(0,-v('2221u'));const taxAccounts=['2221u','2221d','2222','2223','2224','2225'];const taxAsset=taxAccounts.reduce((s,a)=>s+Math.max(0,v(a)),0);const taxLiability=taxAccounts.reduce((s,a)=>s+Math.max(0,-v(a)),0);const social=v('2211')+v('2212');
 const assets=v('1002')+customer.asset+vendor.asset+other.asset+v('1405')+v('1601')+v('1602')+v('2221p')+v('2221i')+taxAsset+Math.max(0,social);const liabilities=customer.liability+vendor.liability+other.liability+taxLiability+Math.max(0,-social);const allProfit=pl(balances).net,equity=-v('4001')-v('4104')+allProfit;
 const projectStats=projects.map(p=>{const b={};let cash=0,costInput=0;for(const j of books.filter(j=>j.projectId===p.id)){for(const l of j.lines){b[l.account]=(b[l.account]||0)+l.amount;if(l.account==='1002')cash+=l.amount;if(l.account==='1405'&&!j.source.startsWith('cost-'))costInput+=l.amount;}}return {...p,revenue:-(b['6001']||0),cost:costInput,wip:b['1405']||0,profit:-(b['6001']||0)-costInput,cash,ar:b['1122']||0,advance:-(b['2203']||0)};});
 if(v('1002')<0)issues.push({level:'error',text:'银行余额为负，请检查漏记收款、股东垫资或重复付款。'});
 if(v('2221p')<0)issues.push({level:'error',text:'进项抵扣超过待认证金额，请检查是否重复抵扣或漏记发票。'});
 for(const p of projectStats)if(p.cost>cents(p.budget)&&cents(p.budget)>0)issues.push({level:'warn',text:p.name+' 已超制作预算',id:p.id});
 for(const r of records.filter(r=>(r.kind==='entry'||r.kind==='labor')&&r.evidence==='待补'&&(r.date||'')<=end))issues.push({level:'warn',text:(r.doc||r.name)+' 凭证待补',id:r.id});
 for(const c of contacts)if(c.otherAr>0)issues.push({level:'info',text:c.name+' 尚有备用金/其他应收 '+money(c.otherAr)+' 元',id:c.id});
 if(Number(month.slice(0,4))>2027)issues.push({level:'warn',text:'优惠政策已超过本版适用期，当前按普通所得税及附加测算，请更新政策口径。'});
 if(!settings.taxConfirmed)issues.push({level:'warn',text:'税务参数尚未核实，税额与报表含暂估计提。',target:'settings'});
 if(!settings.taxId||!settings.city)issues.push({level:'info',text:'补全公司税号与登记城市，完成首次设置。',target:'settings'});
 if(assets-liabilities-equity)issues.push({level:'error',text:'资产负债不平衡，请检查调整凭证。'});
 return {settings,month,end,journals,balances,movement,pl:pl(movement),ytd:pl(yb),contacts,projects:projectStats,people,taxes:taxMonths,tax:taxMonths.find(t=>t.month===month),issues,balance:{bank:v('1002'),receivable:customer.asset,prepay:vendor.asset,otherAr:other.asset,wip:v('1405'),fixed:v('1601')+v('1602'),pendingVat:v('2221p'),vatCarry:v('2221i'),taxAsset,socialAsset:Math.max(0,social),assets,payable:vendor.liability,advance:customer.liability,otherAp:other.liability,social:Math.max(0,-social),tax:taxLiability,liabilities,capital:-v('4001'),retained:-v('4104')+allProfit,equity,diff:assets-liabilities-equity}};
}
export function validateRecord(r, all=[]) {
 if(r.kind==='opening')return validateOpening(r,all);
 if(r.kind==='settings'&&Object.hasOwn(r,'taxCalendar')&&!validTaxCalendar(r.taxCalendar))return ['请核对加入全局日历和待办的税务事项。'];
 if(r.kind==='settings'&&Object.hasOwn(r,'taxReminders')&&!validTaxProfile(r.taxReminders))return ['请核对税务提醒的纳税人身份、核定周期和日期。'];
 const opening=all.find(x=>x.kind==='opening');
 if(opening&&r.kind==='settings'&&r.startDate!==opening.month+'-01')return ['已启用期初余额，请在期初设置中统一变更启用月'];
 if(opening&&r.kind==='close'&&r.month<opening.month)return ['不能结转启用前月份'];
 const errors=[];const req=(v,label)=>{if(v===undefined||v===null||String(v).trim()==='')errors.push('请填写'+label);};const validDate=d=>/^\d{4}-\d{2}-\d{2}$/.test(d||'')&&!Number.isNaN(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;const num=(v,label,zero=true)=>{if(!Number.isFinite(Number(v))||Number(v)<(zero?0:.01)||Math.abs(Number(v))>1e10)errors.push(label+'须为'+(zero?'非负':'大于零的')+'有效金额（单笔不超过100亿元）');};
 if(![...LIFECYCLE_KINDS,...CONTRACT_KINDS,PROJECT_ADDON,BUSINESS_LINK,REIMBURSEMENT,'workReminder','entry','project','contact','employee','payroll','labor','asset','settings','adjustment','taxPeriod','close'].includes(r.kind))return ['无效记录类型'];
 if(r.kind===BUSINESS_LINK){if(Object.keys(r).some(k=>!['id','kind','rootId','entryId'].includes(k)))errors.push('业务关联只记录两笔流水的编号');errors.push(...validateBusinessLinks(all));}
 if(r.kind===REIMBURSEMENT)errors.push(...validateReimbursement(r,all));
 if(r.kind==='workReminder'){
  if(typeof r.title!=='string'||!r.title.trim()||r.title.length>240)errors.push('提醒标题应为1—240字');
  if(!validDate(r.dueDate))errors.push('提醒须填写明确的到期日');
  if(!['delivery','invoice','tax','custom'].includes(r.category))errors.push('提醒类型无效');
  if(typeof r.done!=='boolean')errors.push('提醒状态无效');
  if(r.note!==undefined&&(typeof r.note!=='string'||r.note.length>4000))errors.push('备注最多4000字');
 }
 if(!r.id||!/^[\w-]{1,100}$/.test(r.id))errors.push('记录编号无效');
 const settings={...DEFAULTS,...all.find(x=>x.kind==='settings')};
 if(['entry','labor','adjustment'].includes(r.kind)){if(!validDate(r.date))errors.push('请选择有效业务日期');req(r.doc,'唯一单据号');if(all.some(x=>x.id!==r.id&&['entry','labor','adjustment'].includes(x.kind)&&x.doc===r.doc))errors.push('单据号已存在，请使用新的内部单据号');}
 if(r.projectId&&!all.some(x=>x.kind==='project'&&x.id===r.projectId))errors.push('项目不存在，请先创建项目');
 if(r.contactId&&!all.some(x=>x.kind==='contact'&&x.id===r.contactId))errors.push('往来对象不存在，请先登记');
 if(r.kind==='entry'){if(r.opcOrderId&&all.some(x=>x.kind==='entry'&&x.id!==r.id&&x.opcOrderId===r.opcOrderId))errors.push('这笔协作委托已经挂账，请打开原记录核对');if(['advance_vat','defer_vat'].includes(r.type)&&!(Number(r.rate)>0))errors.push('税额转正类业务需填写原适用税率，用于计算纳税销售额');const t=typeInfo(r.type);if(!t)errors.push('请选择业务类型');num(r.amount,'金额',false);if(t&&['sale','cost'].includes(t[4])){num(r.rate,'税率');if(Number(r.rate)>100)errors.push('税率超出范围');if(hasNumber(r.vat)){num(r.vat,'票面税额');if(cents(r.vat)>cents(r.amount))errors.push('税额不能大于含税金额');}}req(r.contactId,'往来对象');if(['vendor_ap','vendor_bank','settle_prepay','producer_expense','employee_expense','expense_bank'].includes(r.type))req(r.projectId,'项目');}
 if(r.kind==='contact'||r.kind==='employee'||r.kind==='project'||r.kind==='asset')req(r.name,'名称');
 if(r.kind==='contact'&&r.email!=null&&r.email!==''&&(typeof r.email!=='string'||r.email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email)))errors.push('请填写有效的邮箱，例如 name@example.com');
 if(r.kind==='contact'&&all.some(x=>x.id!==r.id&&x.kind==='contact'&&x.name?.trim()===r.name?.trim()))errors.push('该往来对象已登记，请直接使用已有对象');
 if(r.kind==='project'){if(r.categoryId!==undefined&&r.categoryId!==''&&!isCategoryId(r.categoryId))errors.push('请选择有效的项目类别');req(r.code,'项目编号');if(all.some(x=>x.kind==='project'&&x.id!==r.id&&x.code===r.code))errors.push('项目编号已存在');num(r.contract,'合同含税额');num(r.budget,'预算');num(r.rate,'合同税率');if(r.completionDate&&!validDate(r.completionDate))errors.push('完工日期无效');}
 if(r.kind==='employee'){if(all.some(x=>x.kind==='employee'&&x.id!==r.id&&x.document===r.document))errors.push('此证件已登记员工，不要重复建档');req(r.document,'证件号码');if(!validDate(r.joinDate))errors.push('请填写实际入职日期');if(r.resident!=='居民个人')errors.push('本版自动个税仅支持居民个人普通扣缴');}
 if(r.kind==='payroll'){if(!/^\d{4}-\d{2}$/.test(r.month||''))errors.push('请选择工资归属月');const e=all.find(x=>x.id===r.employeeId&&x.kind==='employee');if(!e)errors.push('请先登记员工');if(r.payDate&&!validDate(r.payDate))errors.push('实际发薪日无效');if(e&&r.payDate&&r.payDate<e.joinDate)errors.push('发薪日不能早于入职日');num(r.gross,'应发工资',false);for(const k of ['personalSocial','personalFund','special','otherDeduction','exempt','employerSocial','employerFund','relief'])num(r[k]||0,k);if(hasNumber(r.actualPit))num(r.actualPit,'实扣个税');if(r.payDate&&all.some(x=>x.id!==r.id&&x.kind==='payroll'&&x.employeeId===r.employeeId&&monthOf(x.payDate)===monthOf(r.payDate)))errors.push('同一员工同一发薪月请合并一行，避免累计预扣重复');}
 if(r.kind==='labor'){req(r.name,'收款人姓名');req(r.document,'证件号码');req(r.batch,'连续劳务计税批次');num(r.gross,'税前劳务额',false);num(r.invoiceVat||0,'代开发票增值税');if(cents(r.invoiceVat)>cents(r.gross))errors.push('发票增值税不能超过劳务总额');if(r.category==='项目')req(r.projectId,'项目');if(hasNumber(r.actualPit))num(r.actualPit,'实扣个税');}
 if(r.kind==='asset'){if(r.disposeDate&&(!validDate(r.disposeDate)||r.disposeDate<r.useDate))errors.push('处置日期须为启用之后的有效日期');if(!validDate(r.useDate))errors.push('请填写启用日期');num(r.original,'原值',false);num(r.residual||0,'残值');if(Number(r.residual)>Number(r.original))errors.push('残值不能大于原值');if(!Number.isInteger(Number(r.life))||Number(r.life)<1||Number(r.life)>600)errors.push('折旧月数须为1—600的整数');const purchase=all.find(x=>x.id===r.purchaseId&&x.kind==='entry'&&['asset_buy','asset_ap'].includes(x.type));if(!purchase)errors.push('请先录入购置固定资产业务，并关联本卡片');if(all.some(x=>x.id!==r.id&&x.kind==='asset'&&x.purchaseId===r.purchaseId))errors.push('这笔购置已建立卡片；多台设备请拆分购置记录');if(purchase&&r.useDate<purchase.date)errors.push('启用日期不能早于购置确认日');if(purchase){const vat=hasNumber(purchase.vat)?cents(purchase.vat):Math.round(cents(purchase.amount)*Number(purchase.rate)/(100+Number(purchase.rate)));const original=cents(purchase.amount)-(purchase.deductible?vat:0);if(cents(r.original)!==original)errors.push('卡片原值须等于购置记录的入账原值：'+money(original)+'元');}}
 if(r.kind==='adjustment'){req(r.memo,'调整原因');if(!Array.isArray(r.lines)||r.lines.length<2)errors.push('调整凭证至少两行');else{let sum=0;for(const l of r.lines){if(!ACCOUNTS[l.account])errors.push('无效会计科目');num(l.debit||0,'借方');num(l.credit||0,'贷方');if(Number(l.debit)>0&&Number(l.credit)>0)errors.push('同一分录行不能同时有借贷金额');sum+=cents(l.debit)-cents(l.credit);}if(sum!==0)errors.push('借贷不平衡，差额'+money(sum)+'元');}}
 if(r.kind==='settings'){if(r.taxConfirmed&&(!r.city?.trim()||!r.taxId?.trim()||r.accounting==='待核实'||[r.small,r.half,r.eduExempt].includes('待确认')))errors.push('先补全税号、城市，并确认会计备案和优惠资格，再勾选已核实');if(!validDate(r.startDate))errors.push('启用日期无效');for(const k of ['rate','cityRate','eduRate','localRate']){num(r[k],k);if(Number(r[k])>100)errors.push('税费率不能大于100%');}if(all.some(x=>['entry','payroll','labor','adjustment'].includes(x.kind))&&r.startDate!==settings.startDate)errors.push('已有业务时不能改启用日期，避免历史记录被排除');}
 if(r.kind==='taxPeriod'){for(const k of ['cityRate','eduRate','localRate'])if(hasNumber(r[k])&&(Number(r[k])<0||Number(r[k])>100))errors.push('税费率须在0—100%之间');if(!Number.isFinite(Number(r.adjustment))||Math.abs(Number(r.adjustment))>1e10)errors.push('纳税调整须为有效金额');num(r.otherTaxes||0,'其他税费');if(hasNumber(r.priorLoss))num(r.priorLoss,'本年可弥补亏损');if(hasNumber(r.vatSales)&&Math.abs(Number(r.vatSales))>1e10)errors.push('增值税销售额覆盖值超出范围');}
 if(['taxPeriod','close'].includes(r.kind)&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(r.month||''))errors.push('所属月份无效');
 // Historical projects can serve as archived receivable references. WIP is checked separately.
 for(const d of recordDates(r)){if(d<settings.startDate&&r.kind!=='employee'&&r.kind!=='settings'&&!(opening&&r.kind==='project'))errors.push('业务日期早于本账套启用日');}
 return [...new Set([...errors,...validateContracts(r,all),...validateAddonRecord(r,all),...validateLifecycle(r,all)])];
}
export function recordDates(r){if(!r)return[];if(r.kind==='opening')return [r.month+'-01'];if(r.kind==='entry'||r.kind==='labor'||r.kind==='adjustment')return[r.date].filter(Boolean);if(r.kind==='payroll')return [r.month?r.month+'-01':'',r.payDate].filter(Boolean);if(r.kind==='asset')return[r.useDate];if(r.kind==='project')return[r.completionDate].filter(Boolean);if(r.kind==='taxPeriod')return[r.month+'-01'];return[];}
export function demoRecords(){let n=0;const r=[];const add=(kind,data,id)=>{const rec={kind,id:id||'demo-'+(++n),...data};r.push(rec);return rec.id;};add('settings',{...DEFAULTS,name:'星河影像制作（练习）',taxId:'仅练习不可申报',city:'待核实',startDate:'2026-11-01'},'settings');const client=add('contact',{name:'星河广告有限公司',role:'客户'}),vendor=add('contact',{name:'丁方影视制作有限公司',role:'供应商'}),producer=add('contact',{name:'制片小陈',role:'制片 / 员工'}),owner=add('contact',{name:'股东本人',role:'股东'}),social=add('contact',{name:'社保经办机构',role:'其他'});const p=add('project',{name:'某品牌年度宣传片',code:'P001',contactId:client,contract:106000,rate:6,budget:64000,completionDate:'2026-11-20',status:'已完工'});let d=0;const entry=(date,type,contactId,amount,extra={})=>add('entry',{date:'2026-11-'+date,doc:'P001-'+String(++d).padStart(3,'0'),projectId:p,contactId,amount,type,rate:0,vat:'',deductible:false,evidence:'齐全',...extra});entry('01','owner_loan',owner,20000,{projectId:''});entry('02','receive_advance',client,53000);entry('03','prepay_vendor',vendor,53000);entry('04','producer_advance',producer,10000);entry('12','settle_prepay',vendor,53000,{rate:6,deductible:true,invoice:'练习采购发票-001'});entry('15','producer_expense',producer,8000);entry('15','producer_return',producer,2000);entry('20','advance_sale',client,53000,{rate:6,invoice:'练习销售发票-001'});entry('20','sale_ar',client,53000,{rate:6,invoice:'练习销售发票-001'});entry('22','receive_ar',client,53000);entry('26','pay_social',social,3000,{projectId:''});entry('30','deduct_vat',vendor,3000);const e=add('employee',{name:'员工小李',document:'仅练习不可申报-E001',joinDate:'2026-11-01',resident:'居民个人'});add('payroll',{month:'2026-11',payDate:'2026-11-25',employeeId:e,gross:10000,personalSocial:1000,employerSocial:2000,projectId:'',personalFund:0,special:0,otherDeduction:0,exempt:0,employerFund:0,relief:0});for(let i=0;i<2;i++)add('labor',{date:'2026-11-0'+(5+i),doc:'P001-LW00'+(i+1),projectId:p,name:'摄影师小王',document:'仅练习不可申报-L001',batch:'2026-11-P001-摄影',gross:3000,invoiceVat:0,category:'项目',evidence:'齐全'});return r;}
