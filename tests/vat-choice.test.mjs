import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculate,DEFAULTS,validateRecord} from '../lib/ledger.mjs';
import {vatChoices,confirmVat,reverseVat,vatChoiceErrors} from '../lib/vat-choice.mjs';
import {addonCandidates,linkAddonContract} from '../lib/project-addons.mjs';
import {taxReview} from '../lib/tax-preparation.mjs';
import {useServer} from './reimbursement-fixture.mjs';

const settings={...DEFAULTS,kind:'settings',id:'settings',startDate:'2026-10-01'},
 contact={id:'advancer',kind:'contact',name:'同行'},
 project={id:'project',kind:'project',name:'新片拍摄'},
 source={id:'source',kind:'entry',doc:'C001',date:'2026-11-12',type:'vendor_ap',evidence:'齐全',contactId:'advancer',projectId:'project',rate:6,amount:'1060',invoice:'0000312',vat:'60.00',deductible:true};
const month='2026-12',all=[settings,contact,project,source];
const year=(records)=>calculate(records,month);
test('已入待认证的发票可在后续所属期确认，成本、付款、原始入账保持不变',()=>{
 const list=vatChoices(all,month);assert.equal(list.pending.length,1);
 assert.equal(year(all).balance.pendingVat,6000);
 const tr={kind:'taxPeriod',id:'tax-'+month,month,confirmed:true,adjustment:0,otherTaxes:0};
 const [save,reopen]=confirmVat([...all,tr],month,source.id);
 assert.equal(reopen.record.confirmed,false);
 const claim=save.record;
 assert.equal(claim.amount,'60.00');assert.equal(claim.date,'2026-12-31');
 const next=all.concat(claim);assert.deepEqual(validateRecord(claim,next),[]);
 assert.equal(year(next).balance.pendingVat,0);assert.equal(year(next).tax.input,6000);
 assert.equal(year(next).balance.wip,100000);assert.equal(year(next).balance.payable,106000);
 assert.equal(year(next).balance.diff,0);
 assert.equal(calculate(next,'2026-11').balance.pendingVat,6000);
 assert.equal(vatChoices(next,month).confirmed,6000);
 assert.equal(vatChoices(next,'2026-11').pending.length,0);
 assert.throws(()=>confirmVat(next,month,source.id),/已经确认/);
 assert.throws(()=>reverseVat(next,'2026-11',source.id),/所属期/);
 assert.equal(reverseVat(next,month,source.id)[0].record.id,claim.id);
 assert.throws(()=>confirmVat([...all,{kind:'close',month,locked:true}],month,source.id),/锁定/);
});
test('匹配票号、检查红冲与凭证、拦截重复及金额篡改，手工凭证需核对',()=>{
 for(const x of [{invoice:''},{vat:'0'},{evidence:'待补'},{vat:'-12.00'},{vat:'1200'},{date:'2027-01-01'}]){
   const records=[...all.slice(0,-1),{...source,...x}];assert.throws(()=>confirmVat(records,month,source.id));
 }
 const dup={...source,id:'dup',doc:'C002',invoice:'００００３１２ '};
 assert.throws(()=>confirmVat([...all,dup],month,source.id),/多笔业务/);
 const manual={...source,id:'many',doc:'C003',type:'deduct_vat',amount:'30',invoice:'',deductible:false};
 assert.throws(()=>confirmVat([...all,manual],month,source.id),/汇总/);
 assert.throws(()=>confirmVat([...all,manual],month,source.id,true),/余额/);
 const [op]=confirmVat(all,month,source.id),r=op.record;
 assert.deepEqual(vatChoiceErrors(all,[...all,r],[op]),[]);
 assert.ok(vatChoiceErrors(all,[...all,{...r,amount:'61.00'}],[op]).length);
 assert.ok(vatChoiceErrors(all,[...all,r,{...manual,invoice:source.invoice}],[op]).length);
 assert.ok(vatChoiceErrors(all,[...all,r,{...r,id:'second'}],[op]).length);
 assert.equal(confirmVat([...all.slice(0,-1),{...source,vat:''}],month,source.id)[0].record.amount,'60.00');
});
test('同月入账的项目报销，经财务核实可抵扣后按税额重分类，不变更垫付金额',()=>{
 const e={...source,deductible:false,type:'employee_expense',reimbursementId:'bill'};
 const l={entryId:e.id,vatReview:'可抵扣',receiptStatus:'已取得发票',invoiceNumber:e.invoice,invoiceTax:e.vat,category:'住宿',date:e.date};
 const bill={id:'bill',code:'BX-123',kind:'projectReimbursement',projectId:'project',lines:[l],status:'approved'};
 const rows=[...all.slice(0,-1),e,bill];
 const [op]=confirmVat(rows,'2026-11',e.id);
 assert.equal(op.record.kind,'adjustment');
 const next=rows.concat(op.record);assert.deepEqual(validateRecord(op.record,next),[]);
 assert.deepEqual(vatChoiceErrors(rows,next,[op]),[]);
 const calc=calculate(next,'2026-11');assert.equal(calc.tax.input,6000);assert.equal(calc.balance.pendingVat,0);assert.equal(calc.balance.wip,100000);
 assert.equal(calc.balance.otherAp,106000);assert.equal(calc.balance.diff,0);
 const review=taxReview(next,calc,'2026-11');
 assert.equal(review.issues.some(i=>i.title==='核实报销进项入账'),false);assert.equal(review.items.some(i=>i.type==='报销进项确认'),true);
 assert.throws(()=>confirmVat(rows,month,e.id),/跨期报销/);
 assert.throws(()=>confirmVat([...rows.slice(0,-1),{...bill,lines:[{...l,category:'餐饮'}]}],'2026-11',e.id),/餐饮/);
});
test('增项可关联独立合同，保持编号和金额，防止跨项目、主合同循环和已有增项串单',()=>{
 const a={id:'a',kind:'projectAddon',projectId:'project',name:'增拍'};
 const main={id:'m',kind:'contract',code:'HT-001',projectId:'project',contactId:'advancer',role:'乙方',amount:10000,status:'已签署'};
 const other={...main,id:'n',name:'增拍合同',code:'HT-002',amount:4000};
 const data=[...all,a,main,other,{...other,id:'other',code:'HT-OTHER',projectId:'foreign'},{...other,id:'old',code:'HT-OLD',status:'已终止'}];
 assert.deepEqual(addonCandidates(data,a).map(c=>c.id),['m','n']);
 const n=linkAddonContract(data,a.id,other.id,main.id);assert.equal(n.code,other.code);assert.equal(n.amount,4000);
 assert.deepEqual(validateRecord(n,data),[]);
 assert.equal(addonCandidates([...data.filter(r=>r.id!=='n'),n],a).length,0);
 assert.throws(()=>linkAddonContract(data,a.id,other.id,other.id),/主合同/);
 assert.throws(()=>linkAddonContract(data,a.id,'other'),/同项目/);
});
test('HTTP 重新读取、禁止重复和删原票、跨期撤销限制、恢复待认证及锁月',async()=>{
 await useServer(async({put,ok,records,post})=>{
  const tr={kind:'taxPeriod',id:'tax-'+month,month,confirmed:true,adjustment:0,otherTaxes:0};
  await put(source,tr);
  const send=async ops=>post('/api/data',{ops,reason:'本地抵扣核对',revision:(await records()).revision});
  const rows=async()=>(await records()).records;
  const ops=confirmVat(await rows(),month,source.id),r=ops[0].record;
  await ok(await send(ops));
  assert.equal(year(await rows()).tax.input,6000);
  assert.equal((await rows()).find(x=>x.id===tr.id).confirmed,false);
  assert.equal((await send(ops)).status,400);
  assert.equal((await send([{action:'delete',record:source}])).status,400);
  assert.equal((await send([{action:'save',record:{...r,amount:'1000'}}])).status,400);
  await ok(await send(reverseVat(await rows(),month,source.id)));assert.equal(year(await rows()).balance.pendingVat,6000);
  await put(tr,{kind:'close',id:'close-'+month,month,locked:true});
  assert.notEqual((await send(ops)).status,200);
 });
});

test('HTTP 报销单附票审核、逐票确认、核对底稿和撤销并保持原垫付金额',async()=>{
 await useServer(async({records,post,ok,upload})=>{
   const file=await upload('票据.png',6);
   const line={id:'line-vat-one',date:'2026-11-04',category:'住宿',purpose:'外景',merchant:'外景公寓',
    amount:'106',invoiceNumber:'00000000000002345670',invoiceDate:'2026-11-04',invoiceTax:'6',
    receiptStatus:'已取得发票',attachments:[{id:file.id,use:'invoice'}]};
   const bill={id:'bill-vat-one',projectId:'project',contactId:'advancer',lines:[line]};
   const send=async input=>(await ok(await post('/api/reimbursements/command',input))).bill;
   const saved=await send({action:'save',...bill,expectedVersion:0});
   const approved=await send({action:'approve',id:bill.id,expectedVersion:saved.version,confirmed:true});
   const checked=await send({action:'tax',id:bill.id,lineId:line.id,expectedVersion:approved.version,vatReview:'可抵扣',incomeTaxReview:'可扣除'});
   const id=checked.lines[0].entryId,prior=await records(),period='2026-11';
   assert.equal(vatChoices(prior.records,period).pending[0].source.id,id);
   await ok(await post('/api/data',{revision:prior.revision,ops:confirmVat(prior.records,period,id),reason:'当期已确认'}));
   const after=await records(),calc=calculate(after.records,period);
   assert.equal(calc.tax.input,600);assert.equal(calc.balance.otherAp,10600);assert.equal(calc.balance.wip,10000);
   const summary=taxReview(after.records,calc,period);
   assert.ok(summary.items.some(i=>i.input===600&&i.invoice===line.invoiceNumber));
   assert.ok(!summary.issues.some(i=>i.title==='手工凭证涉及税费'||i.title.includes('存在差额')));
   await ok(await post('/api/data',{revision:after.revision,ops:reverseVat(after.records,period,id),reason:'误录撤销'}));
   const final=calculate((await records()).records,period);
   assert.equal(final.tax.input,0);assert.equal(final.balance.wip,10600);
 });
});
