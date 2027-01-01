import {cents,money,typeInfo,calculate} from './ledger.mjs';
import {businessFamily,ownerMap,BUSINESS_LINK} from './business-links.mjs';
import {REIMBURSEMENT,reimbursementTotal} from './reimbursements.mjs';
import {resolveNode} from './project-lifecycle.mjs';
import {PAY_IN,REFUND_OUT} from './contracts.mjs';
import {addonFor,addonSummaries} from './project-addons.mjs';
import {ADVANCE_SETTLED,ADVANCE_SETTLED_LABEL,adoptedAdvanceExpenseIds,correctedEmployeeExpenseIds} from './reimbursement-advances.mjs';

const unit=value=>'¥ '+money(value);
const actions={
  customer:[['receive_ar','登记回款'],['sale_ar','登记验收开票'],['receive_advance','登记客户预付款'],['advance_sale','预收款验收开票'],['early_invoice','登记提前开票'],['early_revenue','确认已开票收入'],['refund_advance','退还预付款'],['discount','登记红字折让'],['refund_client','登记客户退款']],
  supplier:[['pay_vendor','登记付款'],['vendor_ap','登记分包结算'],['prepay_vendor','登记预付'],['settle_prepay','核销供应商预付'],['refund_vendor','登记退回预付']],
  employee:[['repay_employee','登记还款'],['employee_expense','追加垫付']],
  float:[['producer_expense','核销备用金'],['producer_return','登记退回'],['producer_advance','追加备用金']]
};
const eventRow = e=>({id:e.id,date:e.date,title:typeInfo(e.type)?.[1]||'业务流水',type:e.type,doc:e.doc,amount:cents(e.amount),invoice:e.invoice||'',memo:e.memo||''});
function caseFacts(rows,family,advanceBills=[]) {
  const byType=new Map();
  for(const r of rows) byType.set(r.type,(byType.get(r.type)||0)+cents(r.amount));
  const sum=(...types)=>types.reduce((n,t)=>n+(byType.get(t)||0),0);
  const has=(...types)=>types.some(t=>byType.has(t));
  const invoiced=sum('sale_ar','sale_bank','early_invoice','advance_sale')-sum('discount');
  if(family==='customer'){
    const received=sum('receive_ar','sale_bank','receive_advance')-sum('refund_advance','refund_client');
    const receivable=sum('sale_ar','early_invoice','defer_sale','refund_client')-sum('receive_ar','discount');
    const payableBase=sum('sale_ar','early_invoice','defer_sale','sale_bank')-sum('discount');
    const advance=sum('receive_advance')-sum('refund_advance');
    const paidToAr=sum('receive_ar','sale_bank')-sum('refund_client');
    const state=receivable<0?'回款待匹配':receivable>0?(paidToAr>0?'部分回款':'待回款'):payableBase>0?'已收齐':received>0?'已收款':(has('refund_advance','refund_client')?'已登记退款':'待核对');
    const total=Math.max(0,payableBase+sum('advance_sale'));
    const invoiceStatus=invoiced>0 ? (invoiced<total?'部分开票':'已开票') : has('discount')?'红字已登记':has('advance_vat','defer_vat')?'开票金额待核对':'未登记开票';
    return {amount:total||Math.abs(advance)||Math.abs(received)||cents(rows[0].amount),
      state,invoiceStatus,measures:[['净收客户款',received],['净开票额',invoiced],['账面待收',Math.max(0,receivable)]],
      remaining:Math.max(0,receivable),next:receivable>0?'receive_ar':advance>sum('advance_sale')?'advance_sale':'',};
  }
  const hasInvoice=rows.some(row=>Boolean(row.invoice));
  const invoiceStatus=hasInvoice?'有票号记录':'待核对票据';
  if(family==='supplier'||family==='employee'){
    const employee=family==='employee';
    const payable=employee?sum('employee_expense'):sum('vendor_ap','mgmt_ap','commission','asset_ap');
    const settled=employee?sum('repay_employee'):sum('pay_vendor');
    const immediate=sum('vendor_bank','mgmt_bank','asset_buy'),prepaid=sum('prepay_vendor')-sum('refund_vendor'),consumed=sum('settle_prepay');
    const remaining=payable-settled;
    const state=remaining<0?'付款待匹配':remaining>0?(settled>0?'部分支付':employee?'待还款':'待付款'):payable+immediate>0?(employee?'已还清':'已付清'):prepaid>consumed?'已预付':consumed>0?'已核销':'已登记';
    return {amount:payable+immediate+consumed||Math.abs(prepaid)||settled,state,invoiceStatus,remaining:Math.max(0,remaining),
      measures:[[employee?'员工垫付':'已确认支出',payable+immediate+consumed],[employee?'公司已还':'实际净付款',settled+immediate+prepaid],[employee?'待归还':'待付款',Math.max(0,remaining)]],
      next:remaining>0?(employee?'repay_employee':'pay_vendor'):prepaid>consumed?'settle_prepay':''};
  }
  if(family==='float'){
    const sent=sum('producer_advance'),used=sum('producer_expense')+advanceBills.reduce((n,bill)=>n+bill.amount,0),returned=sum('producer_return'),balance=sent-used-returned;
    return {amount:sent||used||returned,state:balance>0?'待核销':balance<0?'核销待匹配':'已核清',invoiceStatus,remaining:Math.max(0,balance),measures:[['已预支',sent],['已核销',used],['已退回',returned],['剩余备用金',balance]],next:balance>0?'producer_expense':''};
  }
  return {amount:cents(rows[0].amount),state:'已登记',invoiceStatus:hasInvoice?'有票号记录':'',remaining:0,next:'',measures:[]};
}
function advancesByBusiness(records,owners){
  const result=new Map();
  for(const bill of records.filter(row=>row.kind===REIMBURSEMENT&&row.status===ADVANCE_SETTLED)){
    for(const allocation of bill.advanceSettlement.allocations){
      const id=owners.get(allocation.advanceId)||allocation.advanceId;
      if(!result.has(id))result.set(id,new Map());
      const group=result.get(id);
      const amount=(group.get(bill.id)?.amount||0)+cents(allocation.amount);
      group.set(bill.id,{id:bill.id,code:bill.code,amount,amountText:unit(amount)});
    }
  }
  return result;
}
export function businessCases(records) {
  const owners=ownerMap(records), members=new Map(), names=new Map(records.map(r=>[r.id,r.name||'']));
  const byContract=new Map(records.filter(r=>r.kind==='contract').map(r=>[r.id,r]));
  const links=new Map(records.filter(r=>r.kind===BUSINESS_LINK).map(r=>[r.entryId,r.id]));
  const adopted=adoptedAdvanceExpenseIds(records), corrected=correctedEmployeeExpenseIds(records);
  const advanceCases=advancesByBusiness(records,owners);
  for(const e of records.filter(r=>r.kind==='entry')){
    const id=owners.get(e.id)||e.id;
    if(!members.has(id))members.set(id,[]);
    members.get(id).push(e);
  }
  const groups=[];
  for(const root of records){
    const bill=root.kind===REIMBURSEMENT;
    if(!bill&&(root.kind!=='entry'||owners.has(root.id)))continue;
    const rows=(members.get(root.id)||[]).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
    const events=rows.map(e=>({...eventRow(e),linkId:links.get(e.id)||'',...(corrected.has(e.id)?{title:'原员工垫付 · 已更正'}:{})}));
    const family=bill?'bill':businessFamily(root.type), label=names.get(root.contactId)||'';
    const sum=bill?reimbursementTotal(root.lines):0;
    const outstanding=bill&&root.status==='approved'?sum:0;
    const advanceBills=[...(advanceCases.get(root.id)?.values()||[])];
    const settledWithAdvance=bill&&root.status===ADVANCE_SETTLED;
    const facts=bill?{amount:sum,state:({draft:'草稿待审',approved:'待还款',paid:'已还清',[ADVANCE_SETTLED]:ADVANCE_SETTLED_LABEL})[root.status],
      invoiceStatus:root.lines.some(l=>l.receiptStatus==='待补票')?'有待补票':'票据齐备',remaining:outstanding,next:'',
      measures:[['报销合计',sum],[settledWithAdvance?'已用备用金核销':'实际已还',settledWithAdvance||root.status==='paid'?sum:0],['已入账待还',outstanding]]}:
      caseFacts(rows.some(row=>row.type==='producer_advance') ? rows.filter(row=>!adopted.has(row.id)) : rows,family,advanceBills);
    const days=[...new Set([...rows.map(r=>r.date),...(bill?(root.lines||[]).map(l=>l.date):[])].filter(Boolean))].sort();
    if(!days.length&&bill)days.push(String(root.updatedAt||root.createdAt||'').slice(0,10));
    const nextActions=(actions[family]||[]).map(([type,label])=>({type,label}));
    const contractId=rows.find(e=>e.contractId)?.contractId||'';
    const addonId=addonFor(root,byContract);
    groups.push({id:root.id,family,addonId,addonName:names.get(addonId)||'',projectId:root.projectId||'',contactId:root.contactId||'',projectName:names.get(root.projectId)||'',contactName:label,
      contractId,title:bill?(label||'项目')+' · 项目报销单':root.memo||typeInfo(root.type)?.[1]||'业务',code:bill?root.code:root.doc,
      days,latest:days.at(-1)||'',events,advanceBills,detailCount:bill?root.lines.length:rows.length,...facts,
      measures:facts.measures.map(([label,value])=>({label,value,text:unit(value)})),actions:nextActions.sort((a,b)=>Number(b.type===facts.next)-Number(a.type===facts.next))});
  }
  return groups.sort((a,b)=>b.latest.localeCompare(a.latest)||a.id.localeCompare(b.id));
}
export function linkCandidates(group,groups){
  if(!group?.family||group.family==='bill')return [];
  return groups.filter(c=>c.id!==group.id&&c.family===group.family&&c.addonId===group.addonId&&c.events.length===1&&c.projectId===group.projectId&&c.contactId===group.contactId&&(!c.contractId||!group.contractId||c.contractId===group.contractId));
}

function contractCash(entries,events,contracts){
  const byEntry=new Map();
  for(const e of events){
    if(e.kind!=='contractEvent'||e.eventType!=='payment')continue;
    if(!byEntry.has(e.entryId))byEntry.set(e.entryId,[]);
    byEntry.get(e.entryId).push(e);
  }
  return contracts.map(contract=>{
    const received=entries.map(e=>{
      const parts=byEntry.get(e.id)||[];
      const matching=parts.filter(a=>a.contractId===contract.id).reduce((s,a)=>s+cents(a.amount),0);
      const direct=e.contractId===contract.id?Math.max(0,cents(e.amount)-parts.reduce((s,a)=>s+cents(a.amount),0)):0;
      return {id:e.id,type:e.type,date:e.date,amount:(matching+direct)*(REFUND_OUT.includes(e.type)?-1:1)};
    }).filter(e=>e.amount!==0);
    return {contract,received};
  });
}

export function projectPosition(records,id,asOf) {
  const project=records.find(r=>r.kind==='project'&&r.id===id);
  if(!project)return null;
  const {journals,settings}=calculate(records,asOf.slice(0,7));
  const byContact=new Map(), projectJournals=journals.filter(j=>j.projectId===id&&j.date<=asOf);
  const costSources=new Set(), cashSources=new Set(), arSources=new Set(),payableSources=new Set();
  let cost=0,cashOut=0;
  for(const j of projectJournals){
    const key=j.contactId||'', balances=byContact.get(key)||{ar:0,ap:0};
    let costMove=0;
    for(const {account,amount} of j.lines){
      if(account==='1405'||account==='6401')costMove+=amount;
      if(account==='1002'&&amount<0){cashOut-=amount;cashSources.add(j.source);}
      if(account==='1122'){balances.ar+=amount;arSources.add(j.source);}
      if(account==='2202'){balances.ap-=amount;payableSources.add(j.source);}
    }
    if(costMove){cost+=costMove;costSources.add(j.source);}
    byContact.set(key,balances);
  }
  const valid=records.filter(r=>r.kind==='entry'&&r.date>=settings.startDate&&r.date<=asOf);
  const entries=valid.filter(r=>r.projectId===id);
  const deposits=entries.filter(r=>['receive_advance','refund_advance'].includes(r.type));
  const advance=deposits.reduce((s,r)=>s+cents(r.amount)*(r.type==='refund_advance'?-1:1),0);
  const plan=records.find(r=>r.kind==='projectPlan'&&r.projectId===id);
  const validIds=new Set(valid.map(e=>e.id));
  const current=records.filter(r=>r.kind==='entry'?validIds.has(r.id):r.kind!=='contractEvent'||r.date<=asOf);
  const nodes=(plan?.nodes||[]).filter(n=>n.status!=='cancelled').map(n=>resolveNode({...n,entryAllocations:(n.entryAllocations||[]).filter(a=>validIds.has(a.entryId))},plan,current));
  const expected=nodes.filter(n=>n.category==='receivable'&&(n.preset==='client_deposit'||/预付|首款|定金|订金/.test(n.title||'')));
  const targets=expected.map(n=>({id:n.id,title:n.title,planned:n.amountCents,received:n.allocatedCents,review:n.refundReview,
    sources:(n.entryAllocations||[]).map(a=>a.entryId)}));
  // Contract deposit rates supply targets only when that contract has no dedicated node.
  const unscoped=expected.some(n=>!n.contractId);
  const receipts=entries.filter(r=>PAY_IN.includes(r.type)||REFUND_OUT.includes(r.type));
  const contracts=records.filter(r=>r.kind==='contract'&&r.projectId===id&&r.role==='乙方'&&['已签署','履约中','已完结'].includes(r.status)&&(!r.signDate||r.signDate<=asOf));
  const cashByContract=contractCash(receipts,current,contracts);
  if(!unscoped)for(const {contract:c,received} of cashByContract){
    if(Number(c.depositRate)<=0||!Number.isFinite(Number(c.depositRate))||expected.some(n=>n.contractId===c.id))continue;
    const payments=received.filter(p=>p.type==='receive_advance'||p.type==='refund_advance');
    targets.push({id:c.id,title:c.name+' · 合同首款',planned:Math.round(cents(c.amount)*Math.round(Number(c.depositRate)*100)/10000),received:payments.reduce((s,e)=>s+e.amount,0),sources:payments.map(e=>e.id),review:false});
  }
  const targetKnown=targets.length&&targets.every(t=>Number.isSafeInteger(t.planned)&&t.planned>0);
  const target=targetKnown?targets.reduce((s,n)=>s+n.planned,0):null;
  const matched=targets.reduce((s,n)=>s+n.received,0);
  const depositDue=expected.filter(n=>n.settlementStatus!=='paid'&&n.dueDate).map(n=>n.dueDate).sort()[0]||'';
  const status=targets.some(t=>t.review)?'退款待核对':!targetKnown?(advance>0?'有到账，目标待确认':'未设置预付目标'):
    targets.every(t=>t.received>=t.planned)?'预付款已到位':matched>0?'部分到位':advance>0?'已收款，待匹配':'未匹配到账';
  const reportBills=records.filter(r=>r.kind===REIMBURSEMENT&&r.projectId===id&&r.status!=='draft');
  const corrected=correctedEmployeeExpenseIds(records,asOf);
  const employeeEntries=entries.filter(r=>['employee_expense','repay_employee'].includes(r.type)&&!corrected.has(r.id));
  const attachedIds=new Set(entries.map(e=>e.id));
  const outsidePayments=reportBills.flatMap(b=>b.payment?.entryId&&!attachedIds.has(b.payment.entryId)?valid.filter(e=>e.id===b.payment.entryId&&!e.projectId):[]);
  const employeeBalances=new Map();
  for(const e of [...employeeEntries,...outsidePayments]) employeeBalances.set(e.contactId,(employeeBalances.get(e.contactId)||0)+cents(e.amount)*(e.type==='repay_employee'?-1:1));
  for(const e of outsidePayments){cashOut+=cents(e.amount);cashSources.add(e.id);}
  const positive=list=>[...list].reduce((s,n)=>s+Math.max(0,n),0);
  const cashIn=receipts.reduce((s,r)=>s+cents(r.amount)*(REFUND_OUT.includes(r.type)?-1:1),0);
  const tasks=(plan?.tasks||[]).filter(t=>!t.archived&&!t.done&&(t.endDate||t.startDate)>=asOf).sort((a,b)=>(a.startDate||a.endDate).localeCompare(b.startDate||b.endDate));
  const pendingNode=n=>['receivable','payable'].includes(n.category)?n.settlementStatus!=='paid':n.status!=='done';
  const nextNode=nodes.filter(n=>n.dueDate&&pendingNode(n)).sort((a,b)=>a.dueDate.localeCompare(b.dueDate))[0];
  const metric=(key,label,value,sources)=>({key,label,value,text:unit(value),sources:[...sources]});
  const approved=plan?.budget?.lines||[];
  const budget=approved.length?approved.reduce((s,l)=>s+l.amountCents,0):cents(project.budget);
  const budgetLabel=approved.length?'已批准预算':'项目制作预算';
  let contractWait=null;
  if(cashByContract.length){
    const remaining=cashByContract.reduce((sum,c)=>sum+Math.max(0,cents(c.contract.amount)-c.received.reduce((n,p)=>n+p.amount,0)),0);
    const assigned=new Map();
    for(const c of cashByContract)for(const e of c.received)assigned.set(e.id,(assigned.get(e.id)||0)+Math.abs(e.amount));
    const unmatched=receipts.some(r=>(assigned.get(r.id)||0)<cents(r.amount));
    contractWait={value:remaining,text:unit(remaining),unmatched,sources:[...new Set(cashByContract.flatMap(c=>[c.contract.id,...c.received.map(e=>e.id)]))]};
  }
  const addons=addonSummaries(records,id,asOf,entries,projectJournals,current);
  const activeTask=tasks.find(t=>t.startDate&&t.startDate<=asOf)||tasks[0];
  return {asOf,status,advance,target,matched,targets,depositDue,budgetLabel,contractWait,addons,stage:project.status||'',task:activeTask?.title||'',taskDate:activeTask?.startDate||activeTask?.endDate||'',nextNode:nextNode?.title||'',dueDate:nextNode?.dueDate||'',
    metrics:[metric('cost','已入账项目成本',cost,costSources),metric('ar','账面应收',positive([...byContact.values()].map(b=>b.ar)),arSources),metric('received','客户净实收',cashIn,receipts.map(e=>e.id)),metric('paid','实际已支出',cashOut,cashSources),metric('employee','员工待还垫付',positive(employeeBalances.values()),[...employeeEntries,...outsidePayments].map(e=>e.id)),metric('ap','供应商待付',positive([...byContact.values()].map(b=>b.ap)),payableSources)],
    budget,available:budget-cost,depositSources:deposits.map(e=>e.id)};
}

export function matchCase(group,{q='',project='',month='',family='',type=''}={}) {
  if(project&&group.projectId!==project||family&&group.family!==family||month&&!group.days.some(day=>day.startsWith(month)))return false;
  if(type&&!group.events.some(e=>e.type===type))return false;
  const needle=q.trim().toLocaleLowerCase();
  return !needle||[group.title,group.code,group.projectName,group.contactName,group.addonName,group.state,group.invoiceStatus,...group.events.flatMap(e=>[e.title,e.memo,e.doc,e.invoice])].some(v=>String(v||'').toLocaleLowerCase().includes(needle));
}

export function businessResponse(groups,params) {
  const brief=g=>({id:g.id,title:g.title,latest:g.latest,state:g.state,invoiceStatus:g.invoiceStatus,projectName:g.projectName,contactName:g.contactName,addonName:g.addonName,
    amountText:unit(g.amount),family:g.family,code:g.code,detailCount:g.detailCount});
  const id=params.get('id');
  if(id){
    const group=groups.find(g=>g.id===id);
    if(!group)throw Object.assign(Error('业务已变更，请返回列表刷新'),{status:404});
    return {group,candidates:linkCandidates(group,groups).map(brief)};
  }
  const options=Object.fromEntries(['q','project','month','family','type'].map(k=>[k,params.get(k)||'']));
  const filtered=groups.filter(g=>matchCase(g,options));
  const offset=Math.max(0,Number.parseInt(params.get('offset'),10)||0);
  return {total:filtered.length,rows:filtered.slice(offset,offset+60).map(brief)};
}
