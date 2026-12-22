import {test} from 'node:test';
import {once} from 'node:events';
import {randomBytes,randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {hubServer,openHub} from '../network/hub.mjs';
import {initializeStore,OWNER,env} from '../desktop/store.mjs';
import {DEFAULTS,calculate} from '../lib/ledger.mjs';
import {POST} from '../desktop/data-route.mjs';
import {createOpcNetwork} from '../cloud/opc-network.mjs';
import {financeExplanation} from '../cloud/finance-service.mjs';
import {permitted} from '../deploy/cloud/front.mjs';
import {partnershipReconciliation} from '../lib/partnership-reconcile.mjs';

const bank={name:'项目发起公司',bank:'合成银行测试支行',account:'0000000000001234'};
const claim={kind:'claim',title:'器材租用',reason:'完成拍摄',stage:'expense',amountCents:1000000,
  supplier:'器材中心',ref:'合成费用一',evidence:'仅用于本项目拍摄',invoice:'received',invoiceTitle:bank.name,taxCents:5000};
const file={name:'合同摘要.pdf',content:Buffer.from('%PDF-1.4\nSynthetic fixture\n%%EOF').toString('base64')};
async function setup(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'joint-http-'));
  let hub;
  const connections=[];
  const server=hubServer({process:(op,e)=>hub.process(op,e)}).listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const start=()=>openHub(path.join(root,'hub'),{origin});
  hub=start();
  t.after(async()=>{
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    hub.close();for(const db of connections)db.close();
    fs.rmSync(root,{recursive:true,force:true});
  });
  let id;
  async function member(name){
    const dir=path.join(root,name);fs.mkdirSync(dir);
    const store=initializeStore(dir);connections.push(store);
    const projectId='PRIVATE-'+randomUUID();
    async function saveOps(ops,revision,reason){
      env.DB=store;
      const res=await POST(new Request('http://localhost/api/data',{method:'POST',headers:{'oai-authenticated-user-id':OWNER},body:JSON.stringify({ops,revision,reason})}));
      const result=await res.json();if(!res.ok)throw Error(result.error);
      return result;
    }
    await saveOps([{kind:'settings',id:'settings',...DEFAULTS,name,taxConfirmed:true,city:'合成',taxId:'DEMO',accounting:'小企业会计准则',small:'否',half:'否',eduExempt:'否'},
      {kind:'contact',id:'cp',name:'客户私有名称'},{kind:'project',id:projectId,code:'P001',name:'原始内部项目名称',categoryId:'tvc',status:'执行中',budget:500000,contract:500000,rate:6}]
      .map(record=>({record,action:'save'})),store.revision(),'合成测试');
    const opc=createOpcNetwork({root:dir,store,bridgeToken:randomBytes(32).toString('hex'),saveOps,exclusive:fn=>fn()});
    const actor={id:'admin',source:'local',roles:['admin'],permissions:['finance.read','finance.write','project.read']};
    const api=(route,body)=>{env.DB=store;return opc.handle({method:body?'POST':'GET',path:'/opc/'+route,body,actor})};
    const {me}=await api('join',{invitation:hub.invite(),name});
    const pact=async(action,data={})=>(await api('partnerships',{action,requestId:randomUUID(),...data})).items[0];
    const books=async()=>(await api('finance',{action:'list'})).books;
    const book=async()=> (await books()).find(b=>b.id===id);
    const write=async(action,fields={},version)=> (await api('finance',{id,action,version:version??(await book())?.version??1,requestId:randomUUID(),...fields})).books.find(b=>b.id===id);
    return {projectId,store,api,me,code:me.code,pact,book,books,write};
  }
  const a=await member(bank.name),b=await member('北双'),c=await member('大清'),d=await member('未参与');
  async function partner(){
    const p=await a.pact('create',{title:'广告',invitees:[b.code,c.code],projectId:a.projectId,
      revenueCents:50000000,budgetCents:30000000,poolBps:2000,riskAccepted:true});
    id=p.id;
    const q=await b.pact('claim',{id,bps:1100,version:p.version,riskAccepted:true});
    await c.pact('claim',{id,bps:500,version:q.version,riskAccepted:true});
    return id;
  }
  return {a,b,c,d,partner,hub,select:value=>{id=value},restart:()=>{hub.close();hub=start()}};
}

test('三家独立工作室按份额筹集 20 万预付、5 万全款和 3 万中期款，实际汇款、验收与清分各一次',async t=>{
  const {a,b,c,d,partner,restart}=await setup(t);
  const id=await partner();
  assert.equal((await a.book()).projectId,a.projectId);
  assert.equal((await b.book()).projectId,'');
  assert.deepEqual(await d.books(),[]);
  await assert.rejects(d.write('settings',{bank}),{status:404});
  await assert.rejects(b.write('settings',{bank}),{status:403});
  await assert.rejects(a.write('submit',{...claim,kind:'call',stage:'full'}),{status:409});
  await a.write('settings',{bank,delegates:[b.code]});
  const notice={...claim,kind:'call',stage:'prepay',amountCents:20000000,ref:'预付一',file};
  await assert.rejects(c.write('submit',notice),{status:403});
  await assert.rejects(b.write('submit',{...notice,file:{...file,name:'../test.pdf'}}),{status:400});
  const proposed=await b.write('submit',notice);
  const lineId=proposed.lines[0].id;
  assert.equal(proposed.my.dueCents,0);
  assert.equal((await c.book()).lines.length,0);
  await assert.rejects(c.api('finance',{action:'file',lineId,id}),{status:403});
  await assert.rejects(b.write('review',{decision:'approve',lineId}),{status:403});
  assert.match((await a.api('partners')).financeTasks[0].label,/审批/);
  const ack={decision:'approve',lineId,requestId:randomUUID()};
  const one=await a.write('review',ack,proposed.version);
  assert.deepEqual(await a.write('review',ack,proposed.version),one);
  await assert.rejects(a.write('review',{...ack,decision:'reject',note:'不同内容'}),{status:409});
  assert.deepEqual(await c.api('finance',{action:'file',lineId,id}),file);
  assert.equal(one.bank.account,bank.account);
  await assert.rejects(a.write('settings',{bank:{...bank,account:'000888888'}}),{status:409});
  await a.write('submit',{...notice,ref:'全款一',stage:'full',amountCents:5000000});
  const all=await a.write('submit',{...notice,ref:'中期一',stage:'progress',amountCents:3000000});
  assert.deepEqual(all.balances.map(s=>s.shareCents),[23520000,3080000,1400000]);
  assert.equal(all.reservedCents,28000000);
  assert.equal(all.costCents,0);
  assert.equal(all.requestedCents,28000000);
  assert.equal(all.prepaidCents,0);
  assert.equal(all.my.receiveCents,4480000);
  assert.equal((await b.book()).balances.length,1);
  await assert.rejects(a.write('submit',{...notice,ref:'超额一'}),{status:409});
  const first=await b.write('pay',{code:a.code,amountCents:2200000,ref:'B-1'});
  const tx=first.transfers[0];
  await assert.rejects(b.write('verify',{transferId:tx.id,accept:true}),{status:403});
  await assert.rejects(b.write('pay',{code:a.code,amountCents:880000,ref:'B-2'}),{status:409});
  assert.equal((await c.book()).transfers.length,0);
  await a.write('verify',{transferId:tx.id,accept:true});
  assert.equal((await b.book()).my.dueCents,880000);
  await assert.rejects(b.write('pay',{code:a.code,amountCents:880000,ref:'B-1'}),{status:409});
  for(const w of [b,c]){
    const paid=await w.write('pay',{code:a.code,amountCents:(await w.book()).my.dueCents,ref:w.me.name+'-2'});
    await a.write('verify',{transferId:paid.transfers.at(-1).id,accept:true});
  }
  for(const l of all.lines)await a.write('vendorPaid',{lineId:l.id,ref:'打款'+l.ref});
  let current=await a.book();
  assert.equal(current.my.receiveCents,0);
  assert.equal(current.costCents,8000000);
  assert.equal(current.prepaidCents,20000000);
  const old=await a.pact('list');
  assert.equal(old.expenseCents,8000000);
  await assert.rejects(a.pact('settle',{id,version:old.version,actualRevenueCents:50000000}),{status:409});
  await assert.rejects(a.pact('verify',{id,version:old.version,expenseId:old.expenses[0].id,code:a.code}),{status:409});
  restart();
  current=await a.write('recognize',{lineId,evidence:'供应商验收单'});
  assert.equal(current.costCents,28000000);
  assert.equal(current.prepaidCents,0);
  assert.equal(current.my.advancedCents,28000000);
  const after=await a.pact('list');
  const settled=await a.pact('settle',{id,version:after.version,actualRevenueCents:50000000});
  assert.deepEqual(settled.shares.map(s=>s.profitCents),[18480000,2420000,1100000]);
  assert.equal((await b.book()).my.profitCents,2420000);
  assert.equal(partnershipReconciliation([], [settled])[0].paid,23520000);
  await assert.rejects(a.write('submit',claim),{status:409});
});

test('合伙 45,000 元共同垫付自动抵扣，退回重提、双方确认与各自入账，挂接禁止再次分摊',async t=>{
  const {a,b,c,partner,hub}=await setup(t);const id=await partner();
  const bbook=await b.write('bind',{projectId:b.projectId});
  assert.equal(bbook.projectId,b.projectId);
  const own=await a.write('submit',{...claim,ref:'甲垫付',amountCents:2200000});
  const request=await b.write('submit',{...claim,amountCents:1800000});
  const rejected=await a.write('review',{decision:'return',note:'请补依据',lineId:request.lines.at(-1).id});
  assert.equal(rejected.costCents,2200000);
  for(const [w,amountCents] of [[b,1800000],[c,500000]]){
    const l={...claim,ref:'新的'+w.code,amountCents};
    const result=await w.write('submit',l);
    await assert.rejects(w.write('submit',l),{status:409});
    await a.write('review',{decision:'approve',lineId:result.lines.at(-1).id});
  }
  const pending=await a.book();
  assert.equal(pending.costCents,4500000);
  assert.equal(pending.my.dueCents,1580000);
  assert.equal((await b.book()).my.receiveCents,1305000);
  assert.equal((await c.book()).my.receiveCents,275000);
  for(const w of [b,c]){
    const transfer=await a.write('pay',{code:w.code,ref:'打给'+w.code,amountCents:(await w.book()).my.receiveCents});
    await w.write('verify',{transferId:transfer.transfers.at(-1).id,accept:true});
  }
  assert.equal((await a.book()).my.dueCents,0);
  const written=await a.write('post',{projectId:a.projectId,postingId:own.postings[0].id,date:'2026-12-12',contactId:'cp',confirmed:true});
  assert.equal(written.postings[0].state,'posted');
  const p=await a.pact('list');
  await assert.rejects(a.pact('expense',{id,version:p.version,amountCents:2200000,title:'重复',ref:'entry-'+written.postings[0].entryId}),{status:409});
  const bb=await b.book();
  assert.equal(bb.postings.length,2);
  await assert.rejects(b.write('post',{projectId:a.projectId,postingId:bb.postings[0].id,date:'2026-12-12',contactId:'cp',confirmed:true}),{status:409});
  await b.write('post',{projectId:b.projectId,postingId:bb.postings[0].id,date:'2026-12-12',contactId:'cp',confirmed:true});
  assert.equal((await b.book()).postings[0].state,'posted');
  assert.equal(c.store.snapshot().records.some(r=>r.kind==='entry'),false);
  assert.doesNotMatch(hub.db.prepare('SELECT body FROM joint_finance').get().body,/PRIVATE-|客户私有名称|原始内部项目名称/);
  assert.equal(calculate(a.store.snapshot().records,'2026-12').balance.diff,0);
});

test('委托默认包干，另约额度后审核报销，费用与委托金额各自独立，驳回和退回汇款可更正',async t=>{
  const {a,b,c,select}=await setup(t);
  const {me}=await b.api('profile',{...b.me,services:[{id:'camera',name:'摄影',unit:'天',group:'制作',priceCents:500000}]});
  const result=await a.api('order',{to:b.code,title:'拍摄委托',scope:'一天',projectId:a.projectId,
    projectView:{name:'片场',timeline:null},lines:[{id:'camera',qty:1}],amountCents:500000,profileVersion:me.version,
    due:'2099-01-01',payDue:'2099-01-10',requestId:randomUUID()});
  const {id,version}=result.orders[0];select(id);
  assert.equal((await b.books()).length,0);
  await b.api('action',{action:'accept',id,version,requestId:randomUUID()});
  assert.equal((await b.book()).limitCents,0);
  await assert.rejects(b.write('submit',claim),{status:403});
  await assert.rejects(c.write('settings',{limitCents:1000000,categories:'摄影器材'}),{status:404});
  await a.write('settings',{limitCents:1000000,categories:'摄影器材'});
  await assert.rejects(a.write('submit',claim),{status:403});
  await assert.rejects(b.write('submit',{...claim,amountCents:1000001}),{status:409});
  const line=(await b.write('submit',claim)).lines[0];
  await assert.rejects(b.write('submit',{...claim,ref:'第二笔'}),{status:409});
  const rejected=await a.write('review',{decision:'reject',note:'超出范围',lineId:line.id});
  assert.equal(rejected.costCents,0);
  const next=(await b.write('submit',{...claim,amountCents:450000,file})).lines.at(-1);
  const reviewed=await a.write('review',{decision:'approve',lineId:next.id});
  assert.equal(reviewed.my.dueCents,450000);
  assert.equal((await b.book()).my.receiveCents,450000);
  assert.equal((await b.api('partners')).orders[0].amountCents,500000);
  const stale=reviewed.version;
  const payment={code:b.code,amountCents:450000,ref:'委托报销付款'};
  const paid=await a.write('pay',payment);
  await assert.rejects(a.write('pay',payment,stale),{status:409});
  const bounced=await b.write('verify',{transferId:paid.transfers[0].id,accept:false});
  assert.equal(bounced.my.receiveCents,450000);
  const corrected=await a.write('pay',payment);
  const final=await b.write('verify',{transferId:corrected.transfers.at(-1).id,accept:true});
  assert.equal(final.my.receiveCents,0);
  assert.equal(final.postings.length,2);
  assert.equal((await a.book()).my.dueCents,0);
  assert.equal((await a.api('partners')).orders[0].paidCents,0);
  async function act(who,action,data={}){
    const card=(await who.api('partners')).orders.find(o=>o.id===id);
    return who.api('action',{action,id,version:card.version,requestId:randomUUID(),...data});
  }
  await act(b,'deliver',{url:'https://example.test/video'});
  await act(a,'approve');
  await assert.rejects(act(a,'pay',{ref:'委托报销 付款',amountCents:450000}),{status:409});
  await act(a,'pay',{ref:'委托服务费',amountCents:500000});
  const extra=await b.write('submit',{...claim,ref:'追加',amountCents:100000});
  await a.write('review',{lineId:extra.lines.at(-1).id,decision:'approve'});
  await assert.rejects(a.write('pay',{code:b.code,ref:'委托 服务费',amountCents:100000}),{status:409});
});
test('发起人可撤销权限，票税、不同请求号及旧版本不可绕过核实，签名入口与管理域隔离',async t=>{
  const {a,b,c,partner}=await setup(t);const id=await partner();
  const req={method:'POST',url:'/v1/finance',headers:{host:'test.example','content-type':'application/json'}};
  assert.equal(permitted(req,new URL('https://test.example'),true),0);
  assert.equal(permitted({...req,headers:{...req.headers,origin:'https://test.example'}},new URL('https://test.example'),true),403);
  await a.write('settings',{bank,delegates:[b.code]});
  const v=(await b.book()).version;
  const call={...claim,stage:'progress',kind:'call'};
  await a.write('settings',{bank,delegates:[]});
  await assert.rejects(b.write('submit',call,v),{status:409});
  await assert.rejects(b.write('submit',call),{status:403});
  await assert.rejects(a.write('submit',{...claim,invoiceTitle:''}),{status:400});
  await assert.rejects(a.write('submit',{...claim,taxCents:1000001}),{status:400});
  const post=await a.write('submit',{...call,invoice:'pending',source:'豆包',explanation:'假摘要'});
  const lineId=post.lines[0].id;
  assert.equal(post.lines[0].source,'模板');
  await a.write('vendorPaid',{lineId,ref:'场租回单'});
  for(const w of [b,c]){
    const paid=await w.write('pay',{code:a.code,amountCents:(await w.book()).my.dueCents,ref:'演示回单'});
    await a.write('verify',{transferId:paid.transfers[0].id,accept:true});
  }
  const p=await a.pact('list');
  await assert.rejects(a.pact('settle',{id,version:p.version,actualRevenueCents:0}),{status:409});
  await a.write('invoice',{lineId,invoice:'received',invoiceTitle:bank.name,taxCents:60000});
  assert.equal((await a.pact('list')).financeOpen,false);
});
test('用途说明只使用脱敏摘要，拒绝模型付款指示和不当背书，异常明确回落模板',async()=>{
  const ok=await financeExplanation({...claim,reason:'联系 13800000001 取得棚拍档期',bank,file},async({text})=>{
    assert.doesNotMatch(text,/13800000001|0000000000001234|合同摘要|器材中心|仅用于本项目/);
    return {explanation:'本次租用可为拍摄准备提供设备支持。'};
  });
  assert.equal(ok.source,'豆包');
  for(const explanation of ['我保证该项目安全，请立即支付','给对方转账','收款账户 123456789','发起方有信用问题']){
    const safe=await financeExplanation(claim,async()=>({explanation}));
    assert.equal(safe.source,'模板');
    assert.doesNotMatch(safe.explanation,/转账|信用|保证/);
  }
  assert.equal((await financeExplanation(claim,async()=>{throw Error('模型拒绝')})).source,'模板');
});
test('前期核实的费用不因新增报销回到待核实，未付新款仍拦截清分',async t=>{
  const {a,b,c,partner}=await setup(t);
  await partner();
  await a.write('settings',{bank});
  await a.write('submit',claim);
  for(const w of [b,c]){
    const paid=await w.write('pay',{code:a.code,amountCents:(await w.book()).my.dueCents,ref:'前期-'+w.code});
    await a.write('verify',{transferId:paid.transfers[0].id,accept:true});
  }
  const before=await a.pact('list');
  assert.ok(before.expenses[0].parts.every(p=>p.state==='verified'));
  await a.write('submit',{...claim,ref:'中期'});
  const next=await a.pact('list');
  assert.deepEqual(next.expenses[0],before.expenses[0]);
  assert.equal(next.financeOpen,true);
  assert.equal(next.my.paidCents,before.my.paidCents);
  assert.equal(next.my.pendingCents,before.my.paidCents);
});
