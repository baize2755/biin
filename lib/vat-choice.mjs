// Keep the source entry unchanged. Confirmations are additional audited ledger records.
import {calculate, typeInfo, monthEnd, cents} from './ledger.mjs';
import {amountCents,invoiceKey,validEvidenceDate} from './reimbursements.mjs';

const cost=r=>r?.kind==='entry'&&typeInfo(r.type)?.[4]==='cost';
const linked=r=>!!r?.vatSourceId;
const monthOf=d=>String(d||'').slice(0,7);
const money=n=>(n/100).toFixed(2);
const validMonth=m=>/^\d{4}-(0[1-9]|1[0-2])$/.test(m);
const taxAmount=s=>s.vat==null||s.vat===''?
 Math.round(cents(s.amount)*Number(s.rate||0)/(100+Number(s.rate||0))):amountCents(s.vat);
const vatParts=r=>r.kind==='adjustment'&&r.lines?.some(l=>['2221p','2221i'].includes(l.account));
function index(records){
 const byId=new Map(),lines=new Map(),numbers=new Map(),manual=new Map(),confirmations=new Map(),undocumented=[];
 function count(no){const key=invoiceKey(no);if(key)numbers.set(key,(numbers.get(key)||0)+1)}
 for(const r of records){
  byId.set(r.id,r);
  if(cost(r))count(r.invoice);
  if(r.kind==='projectReimbursement'&&r.status!=='draft'){
   for(const l of r.lines||[]){
    if(l.entryId)lines.set(l.entryId,{bill:r,line:l});
    else count(l.invoiceNumber);
   }
  }
  if(linked(r))confirmations.set(r.vatSourceId,r);
  else if((r.kind==='entry'&&r.type==='deduct_vat')||vatParts(r)){
   const n=invoiceKey(r.invoice);if(n)manual.set(n,r);else undocumented.push(r);
  }
 }
 return {byId,lines,numbers,manual,confirmations,undocumented};
}
function reason(s,x,month){
 const key=invoiceKey(s.invoice),tax=taxAmount(s),line=x.lines.get(s.id)?.line;
 if(!validEvidenceDate(s.date)||monthOf(s.date)>month)return '原业务日期不在本期或之前';
 if(s.evidence!=='齐全')return '请先补全原始凭证';
 if(!key||!/[0-9]/.test(key))return '请填写扣税凭证号码';
 if(!Number.isSafeInteger(tax)||tax<=0||tax>cents(s.amount))return '请核对原票税额';
 if(x.numbers.get(key)!==1)return '多笔业务共用票号，请核实分摊或重复入账';
 if(x.manual.has(key))return '同一票号已有手工抵扣或调整，请核对原记录';
 if(s.reimbursementId||line){
  if(!line||line.vatReview!=='可抵扣'||line.receiptStatus!=='已取得发票')return '请先在报销单核对抵扣资格';
  if(line.category==='餐饮')return '餐饮用途需单独核实，不能直接确认';
  if(invoiceKey(line.invoiceNumber)!==key||amountCents(line.invoiceTax)!==tax)return '报销明细和入账票据不一致';
  if(monthOf(line.invoiceDate)>month)return '开票日期晚于当前所属期';
 }
 if(!s.deductible){
  if(!line||!s.projectId||!['producer_expense','employee_expense'].includes(s.type))return '原流水尚未记入待认证，请先核实原始入账';
  if(monthOf(s.date)!==month)return '跨期报销已按含税额入账，请核实成本调整';
  if(x.lines.get(s.id).bill.advanceSettlement?.expenseIds?.length)return '报销涉及历史汇总核销，请单独核实原凭证';
 }
 return '';
}
function availableMonth(records,month){
 if(!validMonth(month))throw Error('请核对抵扣所属期');
 if(records.some(r=>r.kind==='close'&&r.locked&&r.month>=month))throw Error('相关月份已锁定，请先核实月结状态');
}
function rowFor(s,x,month){
 const row=x.confirmations.get(s.id),l=x.lines.get(s.id);
 const seller=l?.line.merchant||s.merchant||x.byId.get(s.contactId)?.name||'未填往来方';
 const project=x.byId.get(s.projectId)?.name||'公司费用';
 const tax=taxAmount(s);
 return {source:s,seller,project,tax:Number.isFinite(tax)?tax:0,invoice:s.invoice||'',billId:l?.bill.id||'',
  fromCost:!s.deductible,derived:s.vat==null||s.vat==='',row,issue:row?'':reason(s,x,month)};
}
export function vatChoices(records,month,calc=undefined){
 calc=calc||calculate(records,month);
 const x=index(records),pending=[],checked=[],review=[];
 for(const s of records){
  if(!cost(s)||s.date>calc.end||s.date<calc.settings.startDate)continue;
  if(!s.deductible&&x.lines.get(s.id)?.line.vatReview!=='可抵扣')continue;
  const item=rowFor(s,x,month);
  if(item.row){checked.push(item);continue}
  if(!item.issue&&!item.fromCost&&item.tax>calc.balance.pendingVat)item.issue='本期待认证余额不足，核对已录入的汇总抵扣';
  (item.issue?review:pending).push(item);
 }
 pending.sort((a,b)=>a.source.date.localeCompare(b.source.date));
 checked.sort((a,b)=>b.row.date.localeCompare(a.row.date));
 return {pending,checked,review,manual:x.undocumented.filter(r=>pending.some(item=>r.date>=item.source.date)),
  confirmed:checked.filter(item=>monthOf(item.row.date)===month).reduce((a,b)=>a+b.tax,0)};
}
function reopen(records,month){
 return records.filter(r=>r.kind==='taxPeriod'&&r.confirmed&&r.month>=month)
  .map(r=>({action:'save',record:{...r,confirmed:false}}));
}
function voucher(s,month,id,doc){
 const tax=money(taxAmount(s));
 const common={id,doc,date:monthEnd(month),vatSourceId:s.id,invoice:s.invoice,contactId:s.contactId,
  projectId:s.projectId||'',memo:'核对抵扣 · '+s.invoice+' · 原单 '+s.doc};
 if(s.deductible)return {...common,kind:'entry',type:'deduct_vat',amount:tax,evidence:'齐全',deductible:false};
 // A verified report line was posted at gross cost. Reclassify only its VAT,
 // not its payment, and only in the same accounting period.
 return {...common,kind:'adjustment',lines:[{account:'2221i',debit:tax,credit:''},{account:'1405',debit:'',credit:tax}]};
}
export function confirmVat(records,month,sourceId,manualChecked=false){
 availableMonth(records,month);
 const x=index(records),s=x.byId.get(sourceId);
 if(!cost(s))throw Error('原费用已变化，请刷新');
 if(x.confirmations.has(sourceId))throw Error('此发票已经确认，请勿重复抵扣');
 const issue=reason(s,x,month);if(issue)throw Error(issue);
 if(!manualChecked&&x.undocumented.some(r=>r.date>=s.date))throw Error('请先核对手工汇总凭证，避免重复抵扣');
 const calc=calculate(records,month);
 if(!calc.tax||s.date<calc.settings.startDate)throw Error('请核对账套启用日期');
 if(s.deductible&&calc.balance.pendingVat<taxAmount(s))throw Error('本期待认证进项余额不足，请核对手工抵扣');
 const id='vat-'+crypto.randomUUID();
 const r=voucher(s,month,id,'DK-'+month.replace('-','')+'-'+id.slice(4,12).toUpperCase());
 return [{action:'save',record:r},...reopen(records,month)];
}
export function reverseVat(records,month,sourceId){
 availableMonth(records,month);
 const claim=records.find(r=>r.vatSourceId===sourceId);
 if(!claim||monthOf(claim.date)!==month)throw Error('请切换至原抵扣所属期再撤销');
 return [{action:'delete',record:claim},...reopen(records,month)];
}

// POST /api/data checks the complete resulting batch, including source deletion,
// manual duplicates, reimbursement review changes, and attempts to edit a claim.
export function vatChoiceErrors(before,next,changes){
 const claims=next.filter(linked),newMonths=new Set();
 if(!claims.length&&!changes.some(c=>linked(c.old)))return [];
 const x=index(next),seen=new Set();
 for(const c of changes){
  if(linked(c.old)&&c.action!=='delete')return ['已确认的逐票抵扣不能直接编辑，请先在税务与月结撤销'];
  if(linked(c.old)||linked(c.record))newMonths.add(monthOf(c.old?.date||c.record.date));
 }
 for(const r of claims){
  const s=x.byId.get(r.vatSourceId),month=monthOf(r.date);
  if(!cost(s)||!validMonth(month))return ['抵扣所引用的原票不存在，请先撤销抵扣'];
  if(seen.has(s.id))return ['同一发票不能重复抵扣'];
  seen.add(s.id);
  const issue=reason(s,x,month);if(issue)return [issue+'。如需修改原票，请先撤销抵扣'];
  const expected=voucher(s,month,r.id,r.doc);
  if(!/^vat-[a-f0-9-]{36}$/.test(r.id)||Object.keys(r).length!==Object.keys(expected).length||
    !Object.keys(expected).every(k=>JSON.stringify(r[k])===JSON.stringify(expected[k])))return ['抵扣凭证与原票不符，请在税务与月结重新确认'];
 }
 for(const month of newMonths){
  if(!validMonth(month))return ['抵扣所属期不正确'];
  if(next.some(t=>t.kind==='taxPeriod'&&t.month>=month&&t.confirmed))return ['本期进项有变化，请重新核对税算'];
  if(next.some(t=>t.kind==='close'&&t.month>=month&&t.locked))return ['相关月份已锁定，请先核实月结状态'];
 }
 // Recheck the running pending VAT at each affected month end, including
 // later historic lump-sum deductions which cannot be matched by invoice.
 const affecting=changes.some(c=>[c.old,c.record].some(r=>r&&(linked(r)||cost(r)||r.type==='deduct_vat'||vatParts(r)||r.kind==='opening')));
 if(affecting&&claims.some(r=>r.type==='deduct_vat')){
  const last=next.filter(r=>cost(r)||r.type==='deduct_vat'||vatParts(r)).map(r=>monthOf(r.date)).sort().at(-1);
  if(!validMonth(last))return ['业务日期无效'];
  const calc=calculate(next,last),balance=new Map();
  for(const j of calc.journals)for(const l of j.lines)if(l.account==='2221p'){
   const m=monthOf(j.date);balance.set(m,(balance.get(m)||0)+l.amount);
  }
  let running=calc.balance.pendingVat-[...balance.values()].reduce((a,b)=>a+b,0);
  const earliest=claims.filter(r=>r.type==='deduct_vat').map(r=>monthOf(r.date)).sort()[0];
  for(const m of [...balance.keys()].sort()){
   running+=balance.get(m);
   if(m>=earliest&&running<0)return [m+' 待认证余额不足，请检查手工抵扣是否重复'];
  }
 }
 return [];
}
