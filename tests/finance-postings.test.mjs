import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {initializeStore, OWNER,env} from '../desktop/store.mjs';
import {makeBackup,restoreBackup} from '../desktop/backup.mjs';
import {POST} from '../desktop/data-route.mjs';
import {calculate,DEFAULTS} from '../lib/ledger.mjs';
import {financeEntryLinked,financePostings,postFinance} from '../cloud/finance-postings.mjs';
import {createReimbursementService} from '../cloud/reimbursement-service.mjs';

const actor = {id:'admin',source:'local',role:'admin',roles:['admin'],permissions:['finance.write','finance.read']};
const date='2026-11-12';
const owner='300001',peer='300002';
const claim = {id:'outlay',kind:'claim',by:peer,state:'approved',stage:'expense',recognized:true,paid:true,
  amountCents:1000000,title:'场地租赁',invoice:'received',invoiceTitle:'合成项目方',taxCents:50000,ref:'test-plan'};
const payment = {id:'bank',state:'verified',ref:'test-payment',from:owner,to:peer,amountCents:1000000};
const call=(stage,amountCents)=>({...claim,kind:'call',id:stage,stage,amountCents,title:'制作支出',vendorRef:'v-'+stage,recognized:stage!=='prepay'});

async function fixture(t,code=owner,kind='partnership') {
  const dir=mkdtempSync(join(process.env.BIIN_TEST_SCRATCH || tmpdir(),'joint-finance-local-'));
  const store=initializeStore(dir);
  t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true})});
  async function saveOps(ops,revision,reason,command){
    env.DB=store;
    const req = new Request('http://localhost/api/data',{method:'POST',headers:{'oai-authenticated-user-id':OWNER},
      body:JSON.stringify({revision,reason,ops})});
    const response=await POST(req,command);
    const body=await response.json();
    if(!response.ok)throw Object.assign(new Error(body.error),{status:response.status});
    return body;
  }
  const put=(...rows)=>saveOps(rows.map(record=>({record,action:'save'})),store.revision(),'合成测试记录');
  await put({kind:'settings',id:'settings',...DEFAULTS,name:code===owner?'合成项目方':'合成伙伴',taxConfirmed:true,city:'测试',taxId:'DEMO',accounting:'小企业会计准则',small:'否',half:'否',eduExempt:'否'},
    {kind:'contact',id:'company',name:'往来单位'},
    {kind:'contact',id:'second',name:'其他往来单位'},
    {kind:'project',id:'film',code:'P001',name:'测试广告片',contract:800000,budget:500000,rate:6},
    {kind:'project',id:'other',code:'P002',name:'其他项目',contract:100000,budget:50000,rate:6});
  const book={id:'book-1',owner,kind,my:{code},projectId:'film',version:8,lines:[],transfers:[]};
  const context={store,book,code,origin:'https://localhost.test',actor,saveOps};
  const rows=()=>financePostings(context);
  const post=(pos,opts={},overrides={})=>postFinance({...context,...overrides,body:{
    action:'post',id:book.id,version:book.version,requestId:randomUUID(),confirmed:true,
    postingId:rows()[pos]?.id,contactId:'company',date,...opts}});
  const calc=()=>calculate(store.snapshot().records,'2026-11');
  return {rows,post,put,calc,store,saveOps,book,dir};
}

test('共同付款仅实际付出后记账，20 万预付、5 万全款和 3 万中期款，验收前后不重复支付',async t=>{
  const h=await fixture(t),supplier=await fixture(t,peer);
  h.book.lines=[call('prepay',20000000),call('full',5000000),call('progress',3000000),{...call('full',10000),paid:false,id:'unpaid'}];
  supplier.book.lines=h.book.lines;
  assert.deepEqual(supplier.rows(),[]);
  assert.deepEqual(h.rows().map(x=>x.type),['prepay_vendor','vendor_bank','vendor_bank']);
  assert.equal(h.calc().journals.length,0);
  for(const i of [0,1,2])await h.post(i);
  await h.post(0);
  assert.equal(h.calc().balance.prepay,20000000);
  assert.equal(h.calc().balance.bank,-28000000);
  assert.equal(h.calc().projects[0].cost,8000000);
  assert.equal(h.calc().balance.pendingVat,0);
  assert.equal(h.calc().balance.diff,0);
  for(const row of h.rows())assert.equal(row.state,'posted');
  h.book.lines[0].recognized=true;
  await assert.rejects(h.post(1,{contactId:'second'}),/原预付供应商/);
  await assert.rejects(h.post(1,{date:'2026-11-01'}),/日期不能早/);
  await h.post(1,{date:'2026-11-20'});
  assert.equal(h.calc().balance.prepay,0);
  assert.equal(h.calc().balance.bank,-28000000);
  assert.equal(h.calc().projects[0].cost,28000000);
  assert.equal(h.calc().balance.pendingVat,0);
  assert.equal(h.calc().balance.diff,0);
});

test('委托代垫各自入账，收付确认前不动银行，归还后无二次成本和销项',async t=>{
  const client=await fixture(t,owner,'order'),partner=await fixture(t,peer,'order');
  for(const h of [client,partner]){
    h.book.lines=[claim,{...claim,id:'not-reviewed',state:'pending'}];
    h.book.transfers=[{...payment,state:'pending'}];
    assert.equal(h.rows().length,1);
    await h.post(0);
  }
  assert.equal(client.calc().balance.otherAp,1000000);
  assert.equal(client.calc().balance.bank,0);
  assert.equal(client.calc().projects[0].cost,1000000);
  assert.equal(partner.calc().balance.otherAr,1000000);
  assert.equal(partner.calc().balance.bank,-1000000);
  assert.equal(partner.calc().projects[0].cost,0);
  for(const h of [client,partner]){
    h.book.transfers=[payment,{...payment,id:'returned',state:'returned'}];
    assert.equal(h.rows().length,2);
    await h.post(1);
    assert.equal(h.calc().balance.otherAr,0);
    assert.equal(h.calc().balance.otherAp,0);
    assert.equal(h.calc().pl.revenue,0);
    assert.equal(h.calc().balance.pendingVat,0);
    assert.equal(h.calc().balance.diff,0);
  }
  assert.equal(client.calc().balance.bank,-1000000);
  assert.equal(client.calc().projects[0].cost,1000000);
  assert.equal(partner.calc().balance.bank,0);
  assert.equal(partner.calc().projects[0].cost,0);
});

test('合伙份额款及差额抵扣按实际往来核算，凭证抬头不匹配需人工核对',async t=>{
  const client=await fixture(t),partner=await fixture(t,peer);
  for(const h of [client,partner]){
    h.book.transfers=[{...payment,from:peer,to:owner,amountCents:2200000}];
    await h.post(0);
    h.book.lines=[claim];
    h.book.transfers.push({...payment,id:'partial-return',amountCents:890000});
    await h.post(0);
    await h.post(2);
    assert.equal(Math.abs(h.calc().balance.capital),0);
    assert.equal(h.calc().pl.revenue,0);
    assert.equal(h.calc().balance.diff,0);
  }
  assert.equal(client.calc().balance.otherAp,2310000);
  assert.equal(partner.calc().balance.otherAr,2310000);
  client.book.lines[0]={...claim,invoiceTitle:'第三方'};
  assert.equal(client.rows()[0].state,'check');
  await assert.rejects(client.post(0),/发票抬头/);
  const own={...claim,id:'self-payment',invoiceTitle:'合成伙伴'};
  client.book.lines.push(own);partner.book.lines.push(own);
  assert.equal(client.rows()[1].state,'check');
  await partner.post(1);
  assert.equal(partner.calc().projects[0].cost,1000000);
  assert.equal(partner.calc().balance.pendingVat,0);
});

test('关联真实已审核报销单，不改已锁月份、原凭证或金额，防跨项目与重复，完整备份还原后仍可查',async t=>{
  const h=await fixture(t);
  const service=createReimbursementService({...h,clock:()=>Date.parse('2026-12-21T00:00:00Z')});
  const id='claim-test-123';
  await service.command({action:'save',id,expectedVersion:0,projectId:'film',contactId:'company',
    lines:[{id:'line-test-123',category:'场地',date,amount:'10000.00',purpose:'广告拍摄',merchant:'场地公司',receiptStatus:'待补票',attachments:[]}]},actor);
  const approved=await service.command({action:'approve',id,expectedVersion:1,confirmed:true},actor);
  const entryId=approved.bill.lines[0].entryId;
  await h.put({id:'tax-2026-11',kind:'taxPeriod',month:'2026-11',confirmed:true,adjustment:0});
  await h.put({id:'close-2026-11',kind:'close',month:'2026-11',locked:true});
  const before=h.store.snapshot().records;
  h.book.lines=[{...claim,by:owner}];
  await assert.rejects(h.post(0),/已有同日/);
  await assert.rejects(h.post(0,{entryId,contactId:'second'}),/核对/);
  await assert.rejects(h.post(0,{entryId,date:'2026-11-11'}),/核对/);
  h.book.projectId='other';
  await assert.rejects(h.post(0,{entryId}),/核对/);
  h.book.projectId='film';h.book.legacyEntryIds=[entryId];
  await assert.rejects(h.post(0,{entryId}),/已关联/);
  h.book.legacyEntryIds=[];
  await h.post(0,{entryId});await h.post(0,{entryId});
  assert.equal(financeEntryLinked(h.store,entryId),true);
  h.book.lines.push({...claim,id:'duplicate',by:owner});
  await assert.rejects(h.post(1,{entryId}),/已关联/);
  assert.deepEqual(h.store.snapshot().records,before);
  assert.equal(h.calc().projects[0].cost,1000000);
  const backup=join(h.dir,'test.flbackup');
  makeBackup(h.store,backup);
  restoreBackup(h.store,backup);
  assert.equal(h.rows()[0].state,'posted');
  assert.equal(h.rows()[0].entryId,entryId);
  assert.deepEqual(h.store.snapshot().records,before);
});

test('错账、无权限、旧版、未确认与重放保护。月结锁和账套修订由真实 saveOps 校验',async t=>{
  const h=await fixture(t);
  h.book.lines=[{...call('prepay',100000),recognized:true},call('full',50000)];
  await assert.rejects(h.post(1),/原供应商预付/);
  for(const opts of [{confirmed:false},{version:1},{postingId:'other'},{contactId:'bad'},{date:'2026-02-30'}])
    await assert.rejects(h.post(0,opts));
  await assert.rejects(h.post(0,{}, {actor:{...actor,permissions:['finance.read']}}),{status:403});
  h.book.projectId='';
  assert.deepEqual(h.rows(),[]);
  h.book.projectId='film';
  const requestId='local-test-2026';
  await h.post(0,{requestId});
  await assert.rejects(h.post(2,{requestId}),/编号已使用/);
  const entry=h.store.snapshot().records.find(r=>r.kind==='entry');
  assert.equal(financeEntryLinked(h.store,entry.id),true);
  await h.put({...entry,amount:3000});
  assert.equal(h.rows()[0].state,'check');
  await assert.rejects(h.post(0),/变更/);
  await h.saveOps([{action:'delete',record:entry}],h.store.revision(),'合成测试删除');
  await assert.rejects(h.post(0),/删除/);
  await h.put({id:'tax-2026-11',kind:'taxPeriod',month:'2026-11',confirmed:true,adjustment:0});
  await h.put({id:'close-2026-11',kind:'close',month:'2026-11',locked:true});
  await assert.rejects(h.post(2),{status:423});
  assert.equal(h.calc().balance.diff,0);
});
