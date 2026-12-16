import assert from 'node:assert/strict';
import {test} from 'node:test';
import {calculate,validateRecord} from '../lib/ledger.mjs';
import {projectContractAmounts} from '../lib/project-addons.mjs';
import {financeSnapshot} from '../cloud/project-service.mjs';
import {businessCases,projectPosition} from '../lib/business-view.mjs';
import {validateBusinessLinks} from '../lib/business-links.mjs';
import {useServer} from './reimbursement-fixture.mjs';
import {inspectBackup} from '../desktop/backup.mjs';
import fs from 'node:fs';
import path from 'node:path';

const addon={id:'addon-pickup',kind:'projectAddon',projectId:'project',name:'增拍访谈',status:'待确认',requestedOn:'2026-11-20',quotedAmount:'6000.00'};
const base={id:'contract-main',kind:'contract',projectId:'project',contactId:'advancer',name:'原制作合同',code:'HT-ORIGINAL',amount:'10000',status:'已签署',role:'乙方',signDate:'2026-11-15'};
const supplement={...base,id:'supplement',code:'HT-ADD',name:'动态访谈增补',addonId:addon.id,baseContractId:base.id,amount:'6000',signDate:'2026-11-21'};
const core=[{kind:'project',id:'project',name:'主项目',budget:12000},{kind:'contact',id:'advancer',name:'客户'},{kind:'contact',id:'supplier',name:'供应商'}];
const entry=(id,type,amount,more={})=>({id,kind:'entry',type,amount,date:'2026-11-24',doc:'DOC-'+id,projectId:'project',contactId:'advancer',rate:0,...more});
const received=entry('paid','receive_ar','9000',{contractId:base.id});
const allocation=(id,contractId,amount)=>({id,kind:'contractEvent',eventType:'payment',contractId,entryId:received.id,amount,date:received.date});
const cost=entry('sound','vendor_bank','1000',{addonId:addon.id,contactId:'supplier'});
const metrics=(view,key)=>view.metrics.find(row=>row.key===key).value;

test('增项和补充合同没有新增分录，共用回款明确分摊且主项目只统计一次',()=>{
 const rows=[...core,base,received,cost];
 const add=[...rows,addon,supplement,allocation('share-main',base.id,'6000'),allocation('share-add',supplement.id,'3000')];
 assert.deepEqual(calculate(rows,'2026-11'),calculate(add,'2026-11'));
 const view=projectPosition(add,'project','2026-11-28');
 assert.deepEqual(view.addons[0],{id:addon.id,quotedCents:600000,hasQuote:true,signedCents:600000,receivedCents:300000,costCents:100000,contractCount:1,signedCount:1});
 assert.equal(view.contractWait.text,'¥ 7,000.00');
 assert.equal(metrics(view,'received'),900000);
 assert.equal(metrics(view,'cost'),100000);
 assert.equal(metrics(view,'paid'),100000);
 assert.equal(businessCases(add).find(row=>row.id===cost.id).addonName,addon.name);
 const next=[...add,{...supplement,id:'late',name:'Future',signDate:'2026-11-30'}];
 assert.equal(projectPosition(next,'project','2026-11-28').addons[0].signedCents,600000);
});

test('拒绝跨主项目关联、跨增项拼单和把增补合同当作主合同',()=>{
 const rows=[...core,addon,base,supplement];
 assert.deepEqual(validateRecord({...supplement,baseContractId:base.id},rows),[]);
 assert.match(validateRecord({...supplement,contactId:'supplier'},rows).join(),/主合同/);
 assert.match(validateRecord({...supplement,baseContractId:supplement.id},rows).join(),/主合同/);
 assert.match(validateRecord({...supplement,addonId:'other'},rows).join(),/归属/);
 const coreEntry=entry('regular','sale_ar',100),addonEntry=entry('extra','receive_ar',100,{contractId:supplement.id});
 assert.match(validateBusinessLinks([...rows,coreEntry,addonEntry,{id:'pair',kind:'businessLink',rootId:'regular',entryId:'extra'}]).join(),/增项/);
});

test('云端可从旧项目添加增项、开票回款和增项报销，全量备份包含新增关联',async()=>{
 await useServer(async({request,put,ok,records,post,upload,dir})=>{
  await put(base,addon,supplement);
  const before=(await records()).records;
  assert.equal(before.filter(r=>r.kind==='project').length,1);
  const parent=projectPosition(before,'project','2026-11-29');
  assert.equal(parent.contractWait.text,'¥ 16,000.00');
  const invoice=entry('addon-invoice','sale_ar','6000',{addonId:addon.id,contractId:supplement.id,invoice:'0000008888'});
  await put(invoice,entry('addon-first','receive_ar','3000',{contractId:supplement.id}),
    {id:'linked-addon',kind:'businessLink',rootId:'addon-invoice',entryId:'addon-first'});
  const group=(await ok(await request('/api/business?id=addon-invoice'))).group;
  assert.equal(group.state,'部分回款');
  assert.equal(group.addonName,addon.name);
  const bill={id:'bill-addon',projectId:'project',addonId:addon.id,contactId:'advancer',lines:[
    {id:'line-addon',date:'2026-11-24',purpose:'访谈停车',category:'停车',merchant:'停车场',amount:'30.00',receiptStatus:'待补票',attachments:[]}
  ]};
  const saved=await ok(await post('/api/reimbursements/command',{action:'save',...bill,expectedVersion:0}));
  assert.equal(saved.bill.addonId,addon.id);
  const approved=await ok(await post('/api/reimbursements/command',{action:'approve',id:bill.id,expectedVersion:saved.bill.version,confirmed:true}));
  const proof=await upload('回单.png',8);
  const paid=await ok(await post('/api/reimbursements/command',{action:'repay',id:bill.id,expectedVersion:approved.bill.version,confirmed:true,date:'2026-11-25',amount:'30.00',fileId:proof.id}));
  assert.equal(paid.bill.status,'paid');
  const view=await ok(await request('/api/projects/position?id=project'));
  assert.equal(view.addons[0].costCents,3000);
  assert.equal(view.addons[0].receivedCents,300000);
  assert.equal(view.contractWait.text,'¥ 13,000.00');
  assert.equal(metrics(view,'employee'),0);
  assert.equal(metrics(view,'cost'),3000);
  const latest=await records();
  const managed=latest.records.filter(r=>r.kind==='entry'&&r.reimbursementId===bill.id);
  assert.equal(managed.length,2);
  assert.ok(managed.every(r=>r.addonId===addon.id));
  const deletion=await post('/api/data',{revision:latest.revision,ops:[{action:'delete',record:addon}],reason:'测试'});
  assert.equal(deletion.status,400);
  const response=await request('/api/backup');
  assert.equal(response.status,200);
  const file=path.join(dir,'addon.flbackup');
  fs.writeFileSync(file,Buffer.from(await response.arrayBuffer()));
  const backup=inspectBackup(file);
  try{assert.ok(backup.data.records.some(r=>r.id===addon.id&&r.kind==='projectAddon'));}
  finally{backup.zip.close();}
 });
});

const original={...core[0],contract:'56000.25'};
const byDay=(items,asOf='2026-11-29')=>projectContractAmounts([original,base,...items],asOf).get(original.id);
test('项目合同总额区分确认报价和待确认，取消后还原，不回写原额或账目',()=>{
 const active={...addon,status:'进行中',quotedAmount:'22900.05'};
 const other={...addon,id:'other'};
 const totals=byDay([active,other]);
 assert.equal(totals.baseCents,5600025);
 assert.equal(totals.provisionalCents,2290005);
 assert.equal(totals.pendingCents,600000);
 assert.equal(totals.totalCents,7890030);
 assert.equal(byDay([{...active,status:'已完成'}]).totalCents,7890030);
 assert.equal(byDay([active],'2026-10-31').totalCents,5600025);
 assert.equal(byDay([{...active,status:'已取消'},supplement]).totalCents,5600025);
 assert.equal(byDay([addon]).totalCents,5600025);
 assert.equal(byDay([addon,supplement]).totalCents,6200025);
 assert.deepEqual(calculate([original,base],'2026-11'),calculate([original,base,active,other,supplement],'2026-11'));
 assert.equal(original.contract,'56000.25');
});
test('同一增项按有效客户补充合同累计，去重并替换暂估，不累加供应商、未生效或已终止的合同',()=>{
 const active={...addon,status:'已完成'};
 const second={...supplement,id:'s2',status:'履约中',amount:'400.01'};
 const ended={...supplement,id:'ended',status:'已终止'};
 const vendor={...supplement,id:'vendor',role:'甲方',amount:'5000'};
 const future={...supplement,id:'later',signDate:'2026-12-01'};
 const items=[active,active,supplement,supplement,second,ended,vendor,future,
  {...supplement,id:'draft',status:'待签署'},
  {...supplement,id:'foreign',projectId:'elsewhere'},
  {...addon,id:'foreign-addon',projectId:'elsewhere',status:'进行中'}];
 const totals=byDay(items);
 assert.equal(totals.totalCents,6240026);
 assert.equal(totals.signedCents,640001);
 assert.equal(totals.provisionalCents,0);
 assert.equal(byDay([active,ended]).totalCents,5600025);
 assert.equal(byDay([active,future]).totalCents,5600025);
 assert.equal(byDay([active,{...supplement,amount:0}]).totalCents,5600025);
 assert.equal(byDay([active,vendor]).totalCents,6200025);
 assert.equal(byDay([active,{...supplement,status:'草稿'}]).provisionalCents,600000);
 assert.equal(byDay([active,{...second,status:'已完结'}]).totalCents,5640026);
});
test('全周期含税参考额与项目卡同算，增项不抬高成本预算、不生成收入',()=>{
 const raw=[original,{...addon,status:'进行中',requestedOn:'2001-01-01'}];
 const estimated=financeSnapshot(original,{},raw);
 assert.equal(estimated.quoteGrossCents,6200025);
 assert.equal(estimated.provisionalAddonCents,600000);
 const signed=financeSnapshot(original,{},[...raw,{...supplement,signDate:'',amount:'4970.98'}]);
 assert.equal(signed.quoteGrossCents,6097123);
 assert.equal(signed.provisionalAddonCents,0);
 assert.equal(signed.budgetCents,1200000);
 assert.equal(signed.actualCents,0);
 assert.equal(signed.committedCents,0);
});
