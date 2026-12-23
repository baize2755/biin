import test from 'node:test';
import assert from 'node:assert/strict';
import {calculate, DEFAULTS} from '../lib/ledger.mjs';
import {confirmVat} from '../lib/vat-choice.mjs';
import {taxEvidence} from '../lib/tax-evidence.mjs';

const settings = {...DEFAULTS,id:'settings',kind:'settings',startDate:'2025-01-01',small:'是'};
const records = [settings,{id:'project',kind:'project',name:'测试样片'},{id:'supplier',kind:'contact',name:'示例供应商'}];
const opts = {month:'2026-12',today:'2026-12-23',vatType:'general',vatCycle:'month'};
const entry = (id,type,amount,extra={}) => ({id,doc:id,kind:'entry',type,amount,projectId:'project',contactId:'supplier',
  date:'2026-12-12',rate:6,evidence:'待补',...extra});
const purchase = (id,extra={}) => entry(id,'vendor_ap','1060.00',{invoice:'10001234',evidence:'齐全',deductible:true,vat:'60.00',...extra});
const sale = entry('sale','sale_ar',1060,{evidence:'齐全'});
const evaluate = (extra,overrides={}) => taxEvidence([...records,...extra],{...opts,...overrides});

test('待补成本只取本年已入账支出，区分当季与当年，含精确到分的劳务和伙伴成本',()=>{
  const cost = entry('unpaid','vendor_ap','120.01',{date:'2026-02-01'});
  const nonCost = ['prepay_vendor','producer_advance','pay_vendor','receive_ar','repay_employee','sale_bank','capital','pay_pit'];
  const result = evaluate([cost,entry('posted','settle_prepay','12.23',{financeRequest:'posted'}),
    {kind:'labor',id:'labor',doc:'L',date:'2026-12-11',name:'演员',gross:'300.02',document:'do-not-copy',batch:'12',evidence:'待补'},
    ...nonCost.map(t=>entry(t,t,120)),entry('prior','vendor_bank',30,{date:'2025-12-31'}),
    entry('tomorrow','vendor_bank',45,{date:'2026-12-24'}),entry('not-needed','mgmt_bank',25,{evidence:'无需发票'}),
    entry('asset','asset_buy',200),entry('verified','mgmt_ap',30,{evidence:'齐全'}),
    {kind:'projectReimbursement',id:'draft',status:'draft',lines:[{date:cost.date,receiptStatus:'待补票',amount:300}]}]);
  assert.equal(result.missingCount,3);
  assert.equal(result.missingFen,43226);
  assert.equal(result.quarterMissingCount,2);
  assert.equal(result.quarterMissingFen,31225);
  assert.equal(result.rows.find(r=>r.id==='unpaid').party,'示例供应商');
  assert.deepEqual(result.rows.filter(r=>r.missing).map(r=>r.id),['unpaid','labor','posted']);
  assert.doesNotMatch(JSON.stringify(result),/do-not-copy/);
  assert.equal(result.pendingFen,0);
});

test('缺票、未明确票面税额和无需发票都不能按税率推算抵扣；小规模与未知身份无抵扣情景',()=>{
  const rows=[sale,purchase('pending'),purchase('estimate',{vat:'',invoice:'002'}),
    purchase('missing',{evidence:'待补',invoice:''}),purchase('no-vat',{deductible:false,invoice:'003'})];
  const before=structuredClone(rows);
  const data=evaluate(rows);
  assert.deepEqual([data.missingCount,data.missingFen],[1,106000]);
  assert.deepEqual([data.pendingCount,data.pendingFen,data.dueFen,data.possibleSavingFen],[1,6000,6000,6000]);
  assert.deepEqual(data.rows.filter(r=>r.taxFen!==null).map(r=>r.id),['pending']);
  assert.match(data.rows.find(r=>r.id==='estimate').reason,/原票/);
  for(const vatType of ['small','unknown']){
    const d=evaluate(rows,{vatType});
    assert.equal(d.missingFen,106000);
    assert.deepEqual([d.pendingCount,d.pendingFen,d.dueFen,d.possibleSavingFen],[0,0,null,null]);
  }
  assert.deepEqual(rows,before);
});

test('上期留抵、红字销售、进项转出和已确认进项均按账簿计算，潜在差额不得超过当期测算',()=>{
  const previous=purchase('prior',{invoice:'1111',date:'2026-11-10'});
  const carry=confirmVat([...records,previous],'2026-11',previous.id)[0].record;
  const red=entry('red','discount',530);
  const source=purchase('this');
  const txs=[previous,carry,entry('a','sale_bank',2120),red,source,entry('transfer','transfer_vat',3)];
  const before=evaluate(txs);
  assert.deepEqual([before.pendingFen,before.dueFen,before.possibleSavingFen],[6000,3300,3300]);
  const selected=confirmVat([...records,...txs],opts.month,source.id)[0].record;
  assert.equal(selected.date,'2026-12-31');
  const after=evaluate([...txs,selected]);
  assert.deepEqual([after.pendingCount,after.pendingFen,after.dueFen,after.possibleSavingFen],[0,0,0,0]);
  assert.equal(after.rows.some(r=>r.id===source.id),false);
  const locked=evaluate(txs.concat({kind:'close',month:'2026-12',locked:true}));
  assert.equal(locked.possibleSavingFen,null);
  assert.equal(locked.pendingFen,0);
});

test('重复票号、无票号汇总抵扣、手工调整或汇总余额不足均先核对，不重复计入候选',()=>{
  const p=purchase('p');
  const dup=purchase('b',{invoice:' １０００１２３４ '});
  const duplicate=evaluate([p,dup]);
  assert.equal(duplicate.pendingFen,0);
  assert.match(duplicate.rows[0].reason,/重复/);
  const manual=entry('deduct','deduct_vat',2,{date:'2026-12-16'});
  const p2=purchase('two',{invoice:'2222'});
  const d=evaluate([sale,p,p2,manual]);
  assert.equal(d.dueFen,5800);
  assert.equal(d.pendingFen,0);
  assert.match(d.rows[0].reason,/手工/);
  const adj={kind:'adjustment',id:'adj',date:manual.date,invoice:p.invoice,
    lines:[{account:'2221i',debit:60},{account:'2221p',credit:60}]};
  const matched=evaluate([p,p2,adj]);
  assert.equal(matched.pendingFen,6000);
  assert.equal(matched.rows.find(r=>r.pending).id,'two');
  assert.equal(evaluate([p,p2,{...manual,invoice:'other'}]).pendingFen,0);
});

test('季度按季净额重算留抵，不把已在季内冲减的留抵再跨季使用',()=>{
  const p=purchase('p',{date:'2026-09-01'});
  const deduction=confirmVat([...records,p],'2026-09',p.id)[0].record;
  const saleQ3={...sale,id:'q3',date:'2026-07-01'};
  const saleQ4={...sale,id:'q4',date:'2026-10-01'};
  const q4 = [saleQ3,p,deduction,saleQ4,sale];
  assert.equal(evaluate(q4).dueFen,6000);
  const d=evaluate(q4,{vatCycle:'quarter'});
  assert.equal(d.periodStart,'2026-10-01');
  assert.equal(d.dueFen,12000);
  assert.equal(evaluate(q4,{month:'2026-09',vatCycle:'quarter'}).dueFen,0);
});

test('报销待补和流水只计一次，同月取得原票后按审核结果核对，逐票重分类后不再催办',()=>{
  const expense=entry('e','employee_expense',1060,{reimbursementId:'bill',reimbursementLineId:'line',deductible:false});
  const line={id:'line',entryId:expense.id,date:expense.date,amount:'1060',merchant:'样例酒店',category:'住宿',purpose:'外景住宿',
    receiptStatus:'待补票',vatReview:'待确认',incomeTaxReview:'待确认'};
  const bill={kind:'projectReimbursement',id:'bill',status:'paid',lines:[line]};
  const d=evaluate([expense,bill,entry('repay','repay_employee',1060)]);
  assert.equal(d.missingCount,1);
  assert.equal(d.rows[0].billId,'bill');
  assert.equal(d.rows[0].party,'样例酒店');
  const received={...line,receiptStatus:'已取得发票',invoiceNumber:'001234',invoiceTax:'60.00',invoiceDate:expense.date,vatReview:'可抵扣'};
  const receivedEntry={...expense,evidence:'齐全',vat:'60.00',invoice:'001234'};
  const bills=(more={})=>[sale,receivedEntry,{...bill,lines:[{...received,...more}]}];
  assert.equal(evaluate(bills()).missingCount,0);
  assert.equal(evaluate(bills()).pendingFen,6000);
  for(const invalid of [{category:'餐饮'},{vatReview:'不可抵扣'},{vatReview:'待确认'},{invoiceDate:'2026-12-24'}]){
    assert.equal(evaluate(bills(invalid)).pendingFen,0);
  }
  const posted=confirmVat([...records,...bills()],opts.month,expense.id)[0].record;
  assert.equal(evaluate(bills().concat(posted)).pendingFen,0);
  assert.equal(evaluate(bills().concat(posted)).dueFen,0);
});

test('备用金汇总核销以报销明细为准，后来补票不再催旧流水；伙伴借款与资金往来不作费用',()=>{
  const source=entry('old','producer_expense','200');
  const line={id:'line',amount:'200',date:source.date,receiptStatus:'待补票',merchant:'样例商家'};
  const bill={kind:'projectReimbursement',id:'old-bill',status:'advance_settled',advanceSettlement:{expenseIds:[source.id]},lines:[line]};
  assert.equal(evaluate([source,bill]).missingFen,20000);
  assert.equal(evaluate([source,{...bill,lines:[{...line,receiptStatus:'已取得发票',invoiceNumber:'12345'}]}]).missingFen,0);
  const journal=(id,debit,credit)=>({id,financeRequest:'request',kind:'adjustment',date:source.date,
    lines:[{account:debit,debit:'300'},{account:credit,credit:'300'}]});
  const d=evaluate([journal('partner','1405','2241'),journal('loan','1221','1002'),journal('tx','1002','2241')]);
  assert.deepEqual(d.rows.map(r=>r.id),['partner']);
  assert.equal(d.missingFen,0);
  assert.equal(d.pendingFen,0);
});

test('不含未来业务，已有整月缓存也按截至日期核算，未启用或有余额异常时不报节税金额',()=>{
  const future={...sale,date:'2026-12-25'};
  const calc=calculate([...records,future],opts.month);
  assert.equal(calc.tax.due,6000);
  assert.equal(evaluate([future],{calc}).dueFen,0);
  assert.equal(evaluate([],{month:'2024-12'}).dueFen,null);
  assert.equal(evaluate([sale,entry('deduct','deduct_vat',100)]).possibleSavingFen,null);
  assert.throws(()=>evaluate([],{month:'2026-13'}),/日期/);
});

test('变更前的缺口仍按年催收，已收进项按业务和开票期分开复核，不改变原始记录',()=>{
  const rows=[sale,purchase('old',{date:'2026-11-30'}),
    purchase('prior-invoice',{invoice:'2222',invoiceDate:'2026-11-30'}),
    purchase('current',{invoice:'3333',date:'2026-12-01'}),
    entry('missing','vendor_ap','105.01',{date:'2026-10-05'})];
  const before=structuredClone(rows);
  assert.equal(evaluate(rows).pendingFen,18000);
  const d=evaluate(rows,{vatSince:'2026-12'});
  assert.deepEqual([d.missingFen,d.quarterMissingFen,d.pendingFen,d.dueFen,d.possibleSavingFen],[10501,10501,6000,6000,6000]);
  assert.deepEqual(d.rows.filter(r=>r.pending).map(r=>r.id),['current']);
  for(const id of ['old','prior-invoice']){
    const item=d.rows.find(r=>r.id===id);
    assert.equal(item.taxFen,null);
    assert.match(item.reason,/变更/);
  }
  assert.deepEqual(rows,before);
  assert.throws(()=>evaluate(rows,{vatSince:'2026-13'}),/所属期/);
});

test('跨身份或跨周期的当季暂停税额与差额，整季按同一口径时正常测算',()=>{
  const rows=[{...sale,id:'oct',date:'2026-10-08'},sale,purchase('confirmed-amount')];
  const changed=evaluate(rows,{vatCycle:'quarter',vatSince:'2026-11'});
  assert.deepEqual([changed.dueFen,changed.possibleSavingFen,changed.pendingFen],[null,null,6000]);
  assert.match(changed.note,/分段申报/);
  const full=evaluate(rows,{vatCycle:'quarter',vatSince:'2026-10'});
  assert.deepEqual([full.dueFen,full.possibleSavingFen],[12000,6000]);
});

test('切换前留抵余额尚未核清时不提示差额，已用尽后下个独立期间恢复测算',()=>{
  const previous=purchase('before',{invoice:'1111',date:'2026-11-01'});
  const carry=confirmVat([...records,previous],'2026-11',previous.id)[0].record;
  const rows=[previous,carry,{...sale,amount:2120},purchase('now')];
  const calc=calculate([...records,...rows],opts.month);
  const before=structuredClone(calc);
  const d=evaluate(rows,{vatSince:'2026-12',calc});
  assert.deepEqual([d.pendingFen,d.dueFen,d.possibleSavingFen],[6000,null,null]);
  assert.match(d.note,/变更前的留抵/);
  assert.deepEqual(calc,before);
  const next=evaluate([...rows,{...sale,id:'jan',date:'2027-01-05'}],
    {month:'2027-01',today:'2027-01-10',vatSince:'2026-12'});
  assert.deepEqual([next.dueFen,next.possibleSavingFen],[6000,6000]);
});
