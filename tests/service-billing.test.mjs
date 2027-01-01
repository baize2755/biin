import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {once} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {openHub,hubServer} from '../network/hub.mjs';
import {createOpcNetwork} from '../cloud/opc-network.mjs';
const key=()=>randomBytes(24).toString('hex');
const invalid={status:400},blocked={status:403},conflict={status:409};
const plan={id:'starter',points:100,title:'100 服务点',apple:'demo.credits',huawei:'demo.points',appleCents:160,huaweiCents:180};
const prices={doubaoPaid:true,enabled:true,qccAuthorized:true,doubaoAuthorized:true,fees:{android:60,ios:2500,harmony:3000},plans:[plan]};
const invoice={title:'合成片场',email:'invoice@example.invalid',taxId:'A12345678912345678',confirmed:true};
async function fixture(t,options={}){
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'biin-billing-'));
 const gateway={
  validateGateway(){},calls:[],async createPayment(o){
    this.calls.push(o);
    if(o.wechatH5)return {h5Url:'https://wx.tenpay.com/cgi-bin/mmpayweb-bin/checkmweb?prepay_id=example'};
    return o.channel==='apple'?{productId:o.productId,appAccountToken:o.id}:
     o.channel==='huawei'?{productId:o.productId,developerPayload:o.id}:{codeUrl:'mock'};
  },
  async verifyPayment(order){
   return {paid:true,amountCents:order.amountCents,transactionId:order.channel==='apple'?'1234567':'demo-'+order.id,...this.result};
  }
 };
 let hub;
 const server=hubServer(new Proxy({}, {get:(_,k)=>hub[k]})).listen(0,'127.0.0.1');
 await once(server,'listening');
 const origin='http://127.0.0.1:'+server.address().port;
 function restart(){
  hub?.close();
  hub=openHub(path.join(temp,'hub'),{origin,gateway,chat:async()=>({text:'synthetic'}),query:async()=>({companies:[]}),...options});
 }
 restart();
 t.after(async()=>{server.closeAllConnections();await new Promise(done=>server.close(done));hub.close();fs.rmSync(temp,{recursive:true,force:true})});
 const admin=(action,args={})=>hub.enrollment.admin({...args,action},'owner');
 const cfg=()=>admin('billing').settings;
 const set=(fields={})=>admin('billingSettings',{...cfg(),...fields});
 const grant=body=>hub.providers.admin(body,'owner');
 for(const channel of ['wechat','alipay','apple','huawei'])admin('channel',{channel,enabled:true,credentials:{test:key()}});
 grant({action:'save',provider:'doubao',key:key()});grant({action:'save',provider:'qcc',key:key(),secret:key()});
 async function studio(){
   const root=fs.mkdtempSync(path.join(temp,'workspace-'));
   const opc=createOpcNetwork({root,bridgeToken:key(),store:{snapshot:()=>({records:[]})}});
   const call=(name,body,actor={source:'local',roles:['admin']})=>opc.handle({path:'/opc/'+name,actor,body,method:body?'POST':'GET'});
   const {me:{code}}=await call('join',{name:'虚构影像',invitation:hub.invite()});
   const authorize=(revision=0)=>grant({action:'grant',code,revision,qcc:25,doubao:25,scenes:['search','report','risk','fuzzy','verify','identity']});
   authorize();
   const bill=(action='status',data={},platform='web')=>call('billing',{action,platform,expectedCode:code,...data});
   const buy=async(extra={},platform='web')=>bill('order',{revision:(await bill('status',{},platform)).revision,confirmed:true,channel:'wechat',planId:plan.id,requestId:randomUUID(),...extra},platform);
   const verify=(order,proof={})=>bill('verify',{orderId:order.id,proof},order.platform);
   const use=(provider='qcc',keyword='虚构公司',scene='search')=>opc.callProvider({action:'use',provider,input:provider==='qcc'?{scene,keyword,confirmed:true}:
      {messages:[{role:'user',content:'仅合成测试'}]}},opc.providerIdentity());
   return {code,bill,buy,verify,use,call,authorize};
 }
 return {get hub(){return hub},studio,gateway,admin,cfg,set,restart};
}

test('授权和单价分别校验，会员与点数不同商品。免费模式明确启用，原号恢复后不自动确认收费',async t=>{
 const f=await fixture(t),a=await f.studio();
 const first=await a.bill();
 assert.equal(first.free,false);assert.equal(first.enabled,false);assert.equal(first.balance,0);
 assert.equal(first.rates.risk,720);
 await assert.rejects(a.use(),conflict);
 assert.throws(()=>f.set({enabled:true,costs:Object.fromEntries(Object.keys(first.rates).map(k=>[k,null]))}),invalid);
 assert.throws(()=>f.set({...prices,plans:[{...plan,appleCents:159}]}),invalid);
 assert.throws(()=>f.set({...prices,fees:{...prices.fees,ios:1.5}}),invalid);
 f.set(prices);
 const data=await a.bill();
 assert.deepEqual(data.rates,{search:24,fuzzy:12,verify:120,identity:360,risk:720,doubao:10});
 await assert.rejects(a.use(),conflict);
 await assert.rejects(a.bill('accept',{confirmed:true,revision:first.revision}),conflict);
 await a.bill('accept',{confirmed:true,revision:data.revision});
 await assert.rejects(a.use(),{status:402});
 assert.equal(f.hub.providers.admin({action:'status'},'test').grants[0].usedQcc,0);
 const body={code:a.code,revision:0,free:true};
 f.admin('billingFree',body);
 assert.throws(()=>f.admin('billingFree',body),conflict);
 await a.use();
 await a.use('doubao');
 assert.equal((await a.bill()).ledger.length,0);
 await assert.rejects(a.buy(),conflict);
 f.admin('billingFree',{...body,revision:1,free:false});
 await assert.rejects(a.use('doubao'),conflict);
 const {order}=await a.buy();
 await a.verify(order);
 f.hub.revoke(a.code);
 await assert.rejects(a.bill(),blocked);
 const prev=await a.call('connection');
 await a.call('restore',{invitation:f.hub.invite({restore:a.code}),revision:prev.revision,confirm:true});
 const restored=await a.bill();
 assert.equal(restored.balance,100);assert.equal(restored.orders[0].id,order.id);assert.equal(restored.accepted,false);
});

test('共享充值只入账一次，按服务端定价，隔离租户、订单类型与交易号，跨端可见、重启不丢失',async t=>{
 const f=await fixture(t),a=await f.studio(),b=await f.studio();
 f.set(prices);
 await assert.rejects(a.call('billing',{action:'status',platform:'web'},{source:'local',roles:[]}),blocked);
 await assert.rejects(a.buy({expectedCode:b.code}),conflict);
 await assert.rejects(a.buy({channel:'apple'}),conflict);
 await assert.rejects(a.buy({},'ios'),conflict);
 await assert.rejects(a.buy({},'harmony'),conflict);
 const requestId=randomUUID();
 const {order}=await a.buy({requestId,amountCents:1,points:90000,code:b.code});
 assert.equal(order.amountCents,100);assert.equal(order.points,100);
 assert.equal((await a.buy({requestId})).order.id,order.id);
 const resumed=randomUUID();
 assert.equal((await a.buy({requestId:resumed})).order.id,order.id);
 assert.throws(()=>f.admin('lookup',{id:order.id}),{status:404});
 await assert.rejects(b.verify(order),{status:404});
 assert.equal((await b.bill()).orders.length,0);
 f.gateway.result={amountCents:1};
 await assert.rejects(a.verify(order),conflict);
 assert.equal((await a.bill()).balance,0);
 f.gateway.result={paid:false};
 assert.equal((await a.verify(order,{paid:true})).paid,false);
 f.gateway.result={transactionId:'test-origin-txn'};
 f.restart();
 assert.equal((await a.bill()).pending.id,order.id);
 const results=await Promise.all([a.verify(order),a.verify(order)]);
 assert(results.every(r=>r.paid));
 await assert.rejects(a.buy({requestId}),conflict);
 await assert.rejects(a.buy({requestId:resumed}),conflict);
 for(const platform of ['ios','android','harmony','web']){
  const snapshot=await a.bill('status',{},platform);
  assert.equal(snapshot.balance,100);
  assert.equal(snapshot.ledger.length,1);
  assert.equal(snapshot.plans[0].amountCents,{ios:160,android:121,harmony:180,web:100}[platform]);
  assert(!JSON.stringify(snapshot).includes('test-origin-txn'));
 }
 const second=await b.buy();
 await assert.rejects(b.verify(second.order),conflict);
 assert.equal((await b.bill()).balance,0);
 assert.equal(f.admin('billing',{filter:'test-origin-txn'}).orders[0].code,a.code);
 assert.equal(f.admin('status').orders.length,0);
});

test('服务点充值独立选择微信扫码、安卓和 H5，停用不影响原订单核对及一次性入账',async t=>{
 const f=await fixture(t),a=await f.studio(),b=await f.studio();
 f.set(prices);
 const select=(wechatScenes,enabled=true)=>f.admin('channel',{channel:'wechat',enabled,wechatScenes});
 const options=async(fields={})=>(await a.bill('status',fields)).channels;
 assert.deepEqual(await options(),['wechat','alipay']);
 assert.deepEqual(await options({platform:'android'}),['wechat','alipay']);
 assert.deepEqual(await options({wechatH5:true}),['alipay']);
 await assert.rejects(a.buy({wechatH5:true}),conflict);
 await assert.rejects(a.buy({wechatH5:true},'android'),invalid);
 select(['web']);
 assert.deepEqual(await options({platform:'android'}),['alipay']);
 await assert.rejects(a.buy({},'android'),conflict);
 const {order}=await a.buy();
 select(['android']);
 assert.deepEqual(await options(),['alipay']);
 await assert.rejects(a.buy(),conflict);
 await assert.rejects(b.buy(),conflict);
 assert.equal(f.gateway.calls.length,1);
 const android=(await b.buy({},'android')).order;
 assert.equal(android.amountCents,121);
 select(['android'],false);
 await assert.rejects(b.buy({},'android'),conflict);
 f.restart();
 for(const [studio,purchase] of [[a,order],[b,android]]){
  assert.equal((await studio.verify(purchase)).paid,true);
  assert.equal((await studio.verify(purchase)).paid,true);
  assert.equal((await studio.bill()).balance,100);
 }
 assert.equal(f.gateway.calls.length,2);
});

test('H5 充值未发起可到期关闭，收银台重开保留交易类型，关闭 H5 后仍可核对',async t=>{
 const f=await fixture(t),a=await f.studio();
 f.set(prices);
 const select=wechatScenes=>f.admin('channel',{channel:'wechat',enabled:true,wechatScenes});
 select(['h5']);
 const mobile=await a.bill('status',{wechatH5:true});
 assert.deepEqual(mobile.channels,['wechat','alipay']);
 assert.equal(mobile.wechatH5,true);
 assert.equal((await a.bill()).wechatH5,undefined);
 assert.deepEqual((await a.bill()).channels,['alipay']);
 assert.deepEqual((await a.bill('status',{},'android')).channels,['alipay']);
 await assert.rejects(a.buy(),conflict);
 const purchase=()=>a.buy({wechatH5:true});
 const first=(await purchase()).order;
 assert.deepEqual(await a.verify(first),{paid:false,closed:false});
 f.hub.db.prepare("UPDATE by_checkout SET metadata=json_set(metadata,'$.expiresAt',0) WHERE id=?").run(first.id);
 assert.deepEqual(await a.verify(first),{paid:false,closed:true});
 assert.equal((await a.bill()).balance,0);
 const {order}=await purchase();
 assert.equal(order.wechatH5,true);assert.equal(order.amountCents,100);
 assert.match(order.payload.cashierUrl,/^https:\/\/biin\.work\/payments\/wechat\/checkout\/#[-_a-zA-Z0-9]{43}$/);
 assert.equal(f.gateway.calls.length,0);
 select(['web','android','h5']);
 await assert.rejects(a.buy(),conflict);
 await f.hub.enrollment.cashier.prepare(new URL(order.payload.cashierUrl).hash.slice(1),'203.0.113.15');
 assert.equal(f.gateway.calls[0].wechatH5,true);
 assert.equal((await purchase()).order.id,order.id);
 select(['web']);f.restart();
 assert.equal((await a.bill()).pending.wechatH5,true);
 await assert.rejects(purchase(),conflict);
 assert.equal((await a.verify(order)).paid,true);
 assert.equal((await a.bill()).balance,100);
 assert.equal((await a.bill()).ledger.length,1);
});

test('Apple 与华为只能用对应内购，旧交易号不能当新凭证，发票由商店处理',async t=>{
 const f=await fixture(t),a=await f.studio();
 f.set(prices);
 for(const [platform,channel] of [['ios','apple'],['harmony','huawei']]){
  const {order}=await a.buy({channel},platform);
  assert.equal(order.productId,plan[channel]);
  const proof=platform==='ios'?{transactionId:'1234567'}:{purchaseOrderId:'demo-'+order.id,purchaseToken:'demo-proof'};
  await assert.rejects(a.verify(order),invalid);
  await a.verify(order,proof);
  await assert.rejects(a.verify(order,{transactionId:'11111',purchaseOrderId:'different',purchaseToken:'demo-proof'}),conflict);
  await assert.rejects(a.bill('invoice',{...invoice,orderId:order.id}),blocked);
  assert.equal((await a.bill()).orders[0].invoice.status,'store');
 }
 assert.equal((await a.bill()).balance,200);
});

test('风险和报告复用同一缓存，调用失败、未完成的调用和变价不会重复扣费',async t=>{
 let calls=0;
 const f=await fixture(t,{query:async({keyword})=>{
   calls++;
   if(keyword==='异常')throw Error('not sent to member');
   return {companies:[{name:keyword}]};
 },chat:async()=>({text:''})});
 const a=await f.studio();
 f.set({...prices,costs:{...f.cfg().costs,risk:102}});
 const {order}=await a.buy();
 await a.verify(order);
 assert.equal((await a.bill()).rates.risk,2);
 await a.use('qcc','虚构工作室','risk');
 assert((await a.use('qcc','虚构工作室','report')).cached);
 assert.equal(calls,1);
 await assert.rejects(a.use('qcc','异常'),{status:422});
 await assert.rejects(a.use('doubao'),{status:422});
 let s=await a.bill();
 assert.equal(s.balance,98);assert.equal(s.held,0);assert.equal(s.ledger.length,2);
 f.set({doubao:11});
 await assert.rejects(a.use('qcc','重新核对单价'),conflict);
 assert.equal(calls,2);
 assert(!JSON.stringify(f.hub.db.prepare('SELECT * FROM by_movement').all()).includes('虚构工作室'));
});

test('并发使用最后的余额只允许一次，退款校验可用点数，撤权不交付也不记账',async t=>{
 let resolve,notify;
 const started=new Promise(done=>notify=done),wait=new Promise(done=>resolve=done);
 const f=await fixture(t,{chat:async()=>{notify();await wait;return {text:'synthetic'}}});
 const a=await f.studio();f.set({...prices,doubao:100});
 const {order}=await a.buy();await a.verify(order);
 const task=a.use('doubao');await started;
 const s=await a.bill();
 assert.equal(s.held,100);assert.equal(s.balance,0);
 await assert.rejects(a.use('doubao'),{status:402});
 const refund={id:order.id,transaction:'demo-'+order.id,confirmed:true};
 assert.throws(()=>f.admin('billingRefund',refund),conflict);
 a.authorize(1);
 resolve();await assert.rejects(task,blocked);
 assert.equal((await a.bill()).balance,100);
 f.admin('billingRefund',refund);
 assert.throws(()=>f.admin('billingRefund',refund),conflict);
 assert.equal((await a.bill()).balance,0);
 assert.equal((await a.bill()).orders[0].status,'refunded');
});

test('发票按已验单渠道办理，开票资料加密、驳回重提、处理后清除敏感字段',async t=>{
 const f=await fixture(t),a=await f.studio(),b=await f.studio();f.set(prices);
 const {order}=await a.buy({channel:'alipay'});
 const data={...invoice,orderId:order.id,channel:'wechat'};
 await assert.rejects(a.bill('invoice',data),blocked);
 await a.verify(order);
 await assert.rejects(b.bill('invoice',data),blocked);
 await assert.rejects(a.bill('invoice',{...data,email:'invalid'}),invalid);
 await a.bill('invoice',data);
 await assert.rejects(a.bill('invoice',data),conflict);
 const queue=f.admin('billing',{invoiceOnly:true});
 assert.equal(queue.orders.length,1);assert.equal(queue.orders[0].channel,'alipay');
 assert(!JSON.stringify(queue).includes(invoice.email));
 const stored=()=>f.hub.db.prepare('SELECT details FROM by_invoice WHERE id=?').get(order.id).details;
 assert(!Buffer.from(stored()).includes(invoice.email));
 assert.equal(f.admin('invoiceDetail',{id:order.id}).email,invoice.email);
 f.admin('invoiceResult',{id:order.id,issued:false,note:'请核对抬头',confirmed:true});
 assert.equal(stored(),null);
 await a.bill('invoice',data);
 f.admin('invoiceResult',{id:order.id,issued:true,number:'12345678',confirmed:true});
 assert.equal((await a.bill()).orders[0].invoice.number,'12345678');
 assert.equal(stored(),null);
 assert.throws(()=>f.admin('invoiceDetail',{id:order.id}),conflict);
 await assert.rejects(a.bill('invoice',data),conflict);
});

test('工作台不接受第三方中台替换，外网部署拒绝回环邀请',async t=>{
 const f=await fixture(t),a=await f.studio();
 const {revision}=await a.call('connection');
 const invite=f.hub.invite();
 const replace=invitation=>a.call('replace',{invitation,confirm:true,revision,name:'合成工作室'});
 await assert.rejects(replace('https://untrusted.example.invalid/'+invite.slice(invite.indexOf('#'))),blocked);
 const prior=process.env.BAICE_PUBLIC_ORIGIN;
 try{
   process.env.BAICE_PUBLIC_ORIGIN='https://workspace.example.invalid';
   await assert.rejects(replace(invite),blocked);
 }finally{if(prior===undefined)delete process.env.BAICE_PUBLIC_ORIGIN;else process.env.BAICE_PUBLIC_ORIGIN=prior}
 assert.equal((await a.call('connection')).code,a.code);
});

test('存量未勾选的许可不阻断已授权工作室，暂停单项、撤销凭据或用途仍生效',async t=>{
 const f=await fixture(t),a=await f.studio();
 f.set(prices);
 f.admin('billingFree',{code:a.code,free:true,revision:0});
 const saved={...f.cfg(),qccAuthorized:false,doubaoAuthorized:false};
 f.hub.db.prepare("UPDATE config SET value=? WHERE key='service-billing'").run(JSON.stringify(saved));
 f.restart();
 assert.equal(Object.hasOwn(f.cfg(),'qccAuthorized'),false);
 await a.use();
 await a.use('doubao');
 f.set({costs:{...saved.costs,search:null}});
 await assert.rejects(a.use(),conflict);
 await a.use('qcc','虚构公司','report');
 f.hub.providers.admin({action:'clear',provider:'qcc'},'owner');
 await assert.rejects(a.use('qcc','虚构公司','report'),blocked);
 assert.equal((await a.bill()).ledger.length,0);
});

test('默认豆包免费，只有豆包授权时无需确认单价或余额，日限额与撤权照常生效',async t=>{
 let calls=0;
 const f=await fixture(t,{chat:async()=>{calls++;return {text:'sample'}}}),a=await f.studio();
 const grant=(doubao,revision)=>f.hub.providers.admin({action:'grant',code:a.code,qcc:0,doubao,scenes:[],revision},'owner');
 assert.equal(f.cfg().doubaoPaid,false);
 const first=await a.bill();
 assert.equal(first.rates.doubao,0);
 assert.equal(first.paidAccess,false);
 assert.equal(first.free,false);
 assert.equal(first.accepted,false);
 assert.equal((await a.use('doubao')).text,'sample');
 grant(2,1);
 f.set({qccAuthorized:true,enabled:true});
 for(const platform of ['web','ios','android','harmony']){
   const s=await a.bill('status',{},platform);
   assert.equal(s.rates.doubao,0);assert.equal(s.rates.search,null);
   assert.equal(s.paidAccess,false);assert.equal(s.balance,0);
   assert.deepEqual(s.channels,[]);assert.deepEqual(s.plans,[]);
   await assert.rejects(a.bill('accept',{revision:s.revision,confirmed:true},platform),conflict);
 }
 await assert.rejects(a.buy(),conflict);
 await a.use('doubao');
 await assert.rejects(a.use('doubao'),{status:429});
 grant(0,2);
 await assert.rejects(a.use('doubao'),blocked);
 assert.equal((await a.bill()).rates.doubao,null);
 assert.equal((await a.bill()).ledger.length,0);
 assert.equal(calls,2);
});

test('切换豆包计费要求显式授权、同意价格，改回免费不影响企查查和原有点数',async t=>{
 const f=await fixture(t),a=await f.studio();
 f.set({...prices,doubaoPaid:false,doubaoAuthorized:false});
 const {order}=await a.buy();await a.verify(order);
 await a.use('doubao');
 assert.equal((await a.bill()).balance,100);
 await a.use('qcc');
 assert.equal((await a.bill()).balance,76);
 assert.equal(f.cfg().doubaoPaid,false);
 assert.throws(()=>f.set({doubaoPaid:'false'}),invalid);
 const prev=(await a.bill()).revision;
 f.set({doubaoPaid:true});
 f.restart();
 const snapshot=await a.bill();
 assert.equal(snapshot.paidAccess,true);
 assert.equal(snapshot.rates.doubao,10);
 await assert.rejects(a.bill('accept',{confirmed:true,revision:prev}),conflict);
 await assert.rejects(a.use('doubao'),conflict);
 await a.bill('accept',{confirmed:true,revision:snapshot.revision});
 await a.use('doubao');
 assert.equal((await a.bill()).balance,66);
 f.set({enabled:false});
 await assert.rejects(a.use('doubao'),conflict);
 f.set({enabled:true,doubaoPaid:false,doubaoAuthorized:false});
 await a.use('doubao');
 const after=await a.bill();
 assert.equal(after.balance,66);
 assert.deepEqual(after.ledger.map(r=>r.delta),[-10,-24,100]);
 assert.equal(after.paidAccess,true);
 assert.equal(after.accepted,false);
 await assert.rejects(a.use('qcc','另一工作室'),conflict);
});

test('旧版设置已有授权和价格不代表同意豆包计费，升级不重置已付余额',async t=>{
 const f=await fixture(t),a=await f.studio();
 f.set(prices);
 const {order}=await a.buy();await a.verify(order);
 const saved=f.cfg();
 delete saved.doubaoPaid;
 f.hub.db.prepare("UPDATE config SET value=? WHERE key='service-billing'").run(JSON.stringify(saved));
 f.restart();
 assert.equal(f.cfg().doubaoPaid,false);
 await a.use('doubao');
 const s=await a.bill();
 assert.equal(s.rates.doubao,0);assert.equal(s.rates.search,24);
 assert.equal(s.ledger.length,1);assert.equal(s.balance,100);
});

test('申请开票仅绑定原笔实付，前端不能指定附加费用或改写原订单',async t=>{
 const f=await fixture(t),a=await f.studio();f.set(prices);
 const {order}=await a.buy();await a.verify(order);
 const s=await a.bill('invoice',{orderId:order.id,...invoice,amountCents:106,tax:6,extraCharge:true});
 assert.equal(s.orders[0].amountCents,100);
 assert.equal(s.orders[0].invoice.status,'requested');
 assert.equal(s.balance,100);assert.equal(s.ledger.length,1);
 assert.equal(f.admin('billing',{filter:order.id}).orders[0].amountCents,100);
 assert.equal(f.gateway.calls.length,1);
 assert.deepEqual(f.admin('invoiceDetail',{id:order.id}),{title:invoice.title,taxId:invoice.taxId,email:invoice.email});
});

test('只确认过企查查时，后增收费豆包不能沿用旧报价确认、下单或扣点',async t=>{
 const f=await fixture(t),a=await f.studio();
 f.set(prices);
 const grant=(revision,doubao,qcc=10)=>f.hub.providers.admin({action:'grant',code:a.code,qcc,doubao,scenes:['search'],revision},'owner');
 grant(1,0);
 const {order}=await a.buy();await a.verify(order);
 const previous=await a.bill();
 assert.equal(previous.rates.doubao,null);
 assert.equal(previous.accepted,true);
 grant(2,0,20);
 assert.equal((await a.bill()).accepted,true);
 grant(3,10);
 const current=await a.bill();
 assert.equal(current.accepted,false);
 assert.notEqual(current.revision,previous.revision);
 await assert.rejects(a.bill('accept',{confirmed:true,revision:previous.revision}),conflict);
 await assert.rejects(a.buy({revision:previous.revision}),conflict);
 await assert.rejects(a.use('doubao'),conflict);
 assert.equal((await a.bill()).balance,100);
 await a.bill('accept',{confirmed:true,revision:current.revision});
 await a.use('doubao');
 assert.equal((await a.bill()).balance,90);
});

test('通知查单与客户端并发只入账一次，重启可继续核对，异号和先到的退款不能充值',async t=>{
 const f=await fixture(t),a=await f.studio();
 f.set(prices);
 const {order}=await a.buy();
 const insert=(o,txn,kind='paid')=>f.hub.db.prepare(`INSERT INTO by_payment_notice
 (id,channel,orderId,txn,amountCents,kind,state,created,due) VALUES(?,?,?,?,?,?,?,?,0)`)
 .run(key(),o.channel,o.id,txn,o.amountCents,kind,kind==='paid'?'pending':'refund',Date.now());
 insert(order,'demo-'+order.id);
 insert(order,'demo-'+order.id);
 f.restart();
 async function finish(){
  for(let n=0;n<140;n++){
   if(!f.hub.db.prepare("SELECT 1 FROM by_payment_notice WHERE state='pending'").get())return;
   await new Promise(r=>setTimeout(r,50));
  }
  assert.fail('通知超时');
 }
 await finish();
 await a.verify(order);
 assert.equal((await a.bill()).balance,100);
 assert.equal((await a.bill()).ledger.length,1);
 const another=(await a.buy()).order;
 insert(another,'different');
 await finish();
 assert.equal((await a.bill()).balance,100);
 const status=f.admin('status');
 assert.equal(status.paymentReviews[0].orderId,another.id);
 insert(another,'demo-'+another.id,'refund');
 await assert.rejects(a.verify(another),conflict);
 assert.equal((await a.bill()).balance,100);
 const {id}=status.paymentReviews[0];
 assert.throws(()=>f.admin('resolveNotification',{id}),conflict);
 f.admin('resolveNotification',{id,confirmed:true});
 assert.throws(()=>f.admin('resolveNotification',{id,confirmed:true}),conflict);
 assert.equal(f.admin('status').paymentReviews.length,1);
});

test('微信通知丢失时按新订单查单，服务点与客户端核对复用原订单',async t=>{
 const f=await fixture(t),a=await f.studio();
 f.set(prices);
 const {order}=await a.buy();
 assert.equal(f.hub.db.prepare('UPDATE by_payment_scan SET due=0 WHERE id=?').run(order.id).changes,1);
 for(let i=0;i<65&&(await a.bill()).balance===0;i++)await new Promise(r=>setTimeout(r,100));
 assert.equal((await a.bill()).balance,100);
 assert.equal(f.hub.db.prepare('SELECT 1 FROM by_payment_scan WHERE id=?').get(order.id),undefined);
 await a.verify(order);
 assert.equal((await a.bill()).balance,100);
});

test('充值被中断后保留原单。跨端查单、通知争议、已关闭恢复和延迟请求不产生第二笔',async t=>{
 const f=await fixture(t),a=await f.studio();
 assert.equal((await a.bill()).purchaseBlock,'billing_off');
 f.set({...prices,fees:{...prices.fees,android:null}});
 assert.equal((await a.bill('status',{},'android')).purchaseBlock,'fee_unset');
 f.set({...prices,fees:{...prices.fees,android:0}});
 assert((await a.bill('status',{},'android')).plans.length>0);
 const start=f.gateway.createPayment;
 f.gateway.createPayment=async()=>{throw Object.assign(Error('微信未通过商户签名校验。 [WX-SIGN]'),{status:424})};
 await assert.rejects(a.buy(),{status:424,message:/WX-SIGN/});
 const o=(await a.bill('status',{},'android')).pending;
 assert(o.expiresInMs>0);assert.equal(o.expired,false);assert.equal(o.platform,'web');
 f.hub.db.prepare("UPDATE by_checkout SET metadata=json_set(metadata,'$.expiresAt',0) WHERE id=?").run(o.id);
 const old=(await a.bill()).pending;
 assert(old.expired);assert.equal(old.expiresInMs,0);
 const resume={resumeOrderId:o.id};
 f.gateway.createPayment=start;
 await assert.rejects(a.buy(resume),conflict);
 f.gateway.result={paid:false,closed:true};
 const block=key();
 f.hub.db.prepare("INSERT INTO by_payment_notice(id,channel,orderId,kind,state,created) VALUES(?,'wechat',?,'paid','review',?)").run(block,o.id,Date.now());
 await assert.rejects(a.verify(o),{status:424,message:/WX-REVIEW/});
 assert.equal((await a.bill()).pending.id,o.id);
 f.hub.db.prepare('DELETE FROM by_payment_notice WHERE id=?').run(block);
 assert.deepEqual(await a.verify(o),{paid:false,closed:true});
 await assert.rejects(a.buy(resume),conflict);
 assert.equal((await a.bill()).balance,0);
 const next=(await a.buy({},'android')).order;
 assert.notEqual(next.id,o.id);
 await assert.rejects(a.buy({...resume},'android'),conflict);
 assert.equal((await a.bill()).pending.id,next.id);
});

test('工作室和运营端共用取消流程，确认、身份、并发和支付优先',async t=>{
 const f=await fixture(t),a=await f.studio(),b=await f.studio();
 f.set(prices);
 const {order}=await a.buy();
 const cmd={confirmed:true,orderId:order.id};
 const cancel=()=>a.bill('cancel',cmd);
 const ops=()=>f.hub.enrollment.cancelOrder(cmd,'owner',()=>{});
 await assert.rejects(a.bill('cancel',{orderId:order.id}),invalid);
 await assert.rejects(a.bill('cancel',cmd,'android'),conflict);
 await assert.rejects(b.bill('cancel',cmd),{status:404});
 await assert.rejects(f.hub.enrollment.cancelOrder(cmd,'owner',()=>{throw Error('revoked')}),/revoked/);
 let attempts=0;
 f.gateway.verifyPayment=async(o,c,proof,canClose,cancelRequested)=>{
   attempts++;
   assert.equal(cancelRequested,true);
   assert.equal(canClose(),true);
   return {paid:false,closed:true};
 };
 assert.deepEqual(await ops(),{paid:false,closed:true});
 assert.deepEqual(await cancel(),{paid:false,closed:true});
 assert.equal(attempts,1);
 assert.equal((await a.bill()).balance,0);
 assert.equal(f.hub.db.prepare('SELECT credentials FROM by_checkout WHERE id=?').get(order.id).credentials,null);
 const next=await a.buy();
 assert.notEqual(next.order.id,order.id);
 let release,entered;
 const started=new Promise(resolve=>{entered=resolve});
 const resume=new Promise(resolve=>{release=resolve});
 f.gateway.verifyPayment=async o=>{
   entered(); await resume;
   return {paid:true,transactionId:'concurrent-member',amountCents:o.amountCents};
 };
 cmd.orderId=next.order.id;
 const pending=cancel();
 await started;
 await assert.rejects(ops(),conflict);
 release();
 assert.deepEqual(await pending,{paid:true});
 assert.deepEqual(await ops(),{paid:true});
 assert.equal((await a.bill()).balance,plan.points);
 const store=await a.buy({channel:'apple'},'ios');
 cmd.orderId=store.order.id;
 await assert.rejects(ops(),conflict);
 assert.equal((await a.bill()).pending.id,store.order.id);
});
