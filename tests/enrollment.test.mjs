import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {openHub,hubServer} from '../network/hub.mjs';
import {createOpcNetwork} from '../cloud/opc-network.mjs';

const owner = {source:'local',roles:['admin']};
const image = 'data:image/png;base64,'+Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(180,7)]).toString('base64');
const identity = {name:'演示摄影师',city:'杭州',identityType:'personal',legalName:'仅审核可见的合成证件姓名',
  consent:true,image};
const plan = {id:'year',title:'年度',months:12,priceCents:19900,discount:80,apple:'example.year',huawei:'example.year.harmony'};
const support = {email:'support@example.invalid',feishu:'https://example.feishu.cn/contact'};
const secret = 'test-only-placeholder-must-not-appear-in-plaintext';
const conflict = {status:409}, invalid = {status:400};
const containsNoSecrets = object=>{
  const text = JSON.stringify(object);
  for (const value of [identity.legalName,image,secret]) assert(!text.includes(value));
};

async function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'biin-enrollment-'));
  const previous = process.env.BIIN_ENROLLMENT_ORIGIN;
  let hub;
  const wire = {lose:null};
  const server = hubServer({
    requestOrigin:req=>hub.requestOrigin(req),
    process:(...args)=>hub.process(...args),
    async enroll(packet,req) {
      wire.last = packet;
      const result = await hub.enroll(packet,req);
      if (wire.lose === packet.data.action) {
        wire.lose = null;
        req.socket.destroy(); // The hub has committed. The caller never gets this response.
      }
      return result;
    }
  }).listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin = 'http://127.0.0.1:'+server.address().port;
  process.env.BIIN_ENROLLMENT_ORIGIN = origin;
  t.after(async()=>{
    if (previous === undefined) delete process.env.BIIN_ENROLLMENT_ORIGIN;
    else process.env.BIIN_ENROLLMENT_ORIGIN = previous;
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    hub?.close();
    fs.rmSync(root,{recursive:true,force:true});
  });
  const gateway = {
    result:{paid:false},created:[],verified:[],
    validateGateway(channel,config) {
      if (!config.key) throw Object.assign(new Error('Missing test credentials'),invalid);
    },
    async createPayment(order,config) {
      this.created.push({order,config});
      if(order.channel === 'huawei')return {developerPayload:order.id,productId:order.productId};
      if(order.channel === 'apple')return {appAccountToken:order.id,productId:order.productId};
      return {orderInfo:'test-only-not-a-real-payment'};
    },
    async verifyPayment(order,config,proof) {
      this.verified.push({order,config,proof});
      return this.result;
    }
  };
  function restart() {
    hub?.close();
    hub=openHub(path.join(root,'hub'),{origin,gateway});
  }
  restart();
  const admin = (action,data={})=>hub.enrollment.admin({...data,action},'test-owner');
  const enable = (channel='alipay', key=secret)=>admin('channel',{channel,enabled:true,credentials:{key}});
  const configure = (mode,other={})=>admin('settings',{revision:admin('status').revision,mode,plans:[plan],support,ocr:false,...other});
  const client = ()=>{
    const dir = fs.mkdtempSync(path.join(root,'workspace-'));
    const bridgeToken = randomBytes(32).toString('hex');
    let opc;
    function restart() {
      opc=createOpcNetwork({root:dir,bridgeToken,store:{snapshot:()=>({records:[]})}});
    }
    restart();
    const call = (route,body,actor=owner)=>opc.handle({path:'/opc/'+route,body:body||{},method:body?'POST':'GET',actor});
    const send = (action,fields={},platform='web')=>call('enroll',{platform,...fields,action});
    const approve = async (extra={})=>{
      const fields = {...identity,...extra};
      await send('apply',fields);
      const row = admin('status').pending.find(item=>item.name===fields.name);
      assert(row);
      admin('decide',{id:row.id,approve:true});
    };
    const buy = (data={})=>send('order',{planId:plan.id,channel:'alipay',revision:admin('status').revision,...data});
    return {call,send,approve,buy,restart,hasConnection:()=>fs.existsSync(path.join(dir,'opc-connection.bin'))};
  };
  const replay = body=>fetch(origin+'/v1/join',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  return {admin,client,configure,enable,gateway,restart,wire,replay,get hub(){return hub}};
}

test('入网须本地管理员主动提交，材料加密且仅在审核时可读，免费开通只领一个号码', async t=>{
  const f = await fixture(t);
  const a=f.client(),b=f.client();
  assert.equal((await a.send('catalog')).mode,'invite');
  assert.equal(a.hasConnection(),false,'preview must not bind an enrollment identity');
  await assert.rejects(a.call('enroll',{action:'catalog',platform:'web'},{source:'local',roles:['viewer']}),{status:403});
  await assert.rejects(a.call('enroll',{action:'catalog',platform:'web'},{source:'remote',roles:['admin']}),{status:403});
  await assert.rejects(a.send('apply',identity),conflict);
  assert.throws(()=>f.configure('paid'),invalid);
  assert.throws(()=>f.configure('free',{support:{...support,feishu:'https://example.invalid/'}}),invalid);
  assert.throws(()=>f.configure('free',{plans:[plan,{...plan,id:'another'}]}),invalid);
  f.configure('free');
  assert.deepEqual(await a.send('support'),support);
  assert.deepEqual(await a.call('enroll',{action:'support',platform:'web'},{source:'local',roles:['viewer']}),support);
  await assert.rejects(a.send('recognize',identity),conflict);
  for (const bad of [{consent:false},{identityType:'invalid'},{image:'data:text/plain;base64,AA=='},{legalName:''}]) {
    await assert.rejects(a.send('apply',{...identity,...bad}),invalid);
  }
  const review=await a.send('apply',identity);
  assert.equal(review.application.status,'review');
  containsNoSecrets(review);
  assert.equal((await b.send('catalog')).application,undefined);
  await assert.rejects(a.send('activate'),conflict);
  await assert.rejects(a.send('apply',identity),conflict);
  await assert.rejects(a.send('decide',{approve:true}),conflict);
  const state=f.admin('status');
  containsNoSecrets(state);
  const {id}=state.pending[0];
  const blob=f.hub.db.prepare('SELECT evidence FROM by_enrollment WHERE id=?').get(id).evidence;
  assert(blob.length>0);
  containsNoSecrets(Buffer.from(blob).toString());
  const seen=f.admin('inspect',{id});
  assert.equal(seen.legalName,identity.legalName);
  assert.equal(seen.image,image);
  f.admin('decide',{id,approve:false,reason:'请补全图片'});
  assert.equal(f.hub.db.prepare('SELECT evidence FROM by_enrollment WHERE id=?').get(id).evidence,null);
  assert.throws(()=>f.admin('inspect',{id}),conflict);
  assert.equal((await a.send('catalog')).application.reason,'请补全图片');
  await a.approve();
  const joined=await a.send('activate');
  assert.equal(joined.me.identityType,'personal');
  assert.match(joined.me.code,/^[1-9]\d{5}$/);
  assert.equal(joined.me.expiresAt,undefined);
  assert.equal((await a.send('activate')).me.code,joined.me.code);
  await assert.rejects(a.buy(),conflict);
  const card=await a.call('profile',{...joined.me,identityType:'company',legalName:identity.legalName,contact:'公开工作室联系邮箱'});
  assert.equal(card.me.identityType,'personal');
  await b.approve({identityType:'company',name:'合成制片团队'});
  const second=await b.send('activate');
  assert.equal(second.me.identityType,'company');
  assert.equal(second.members[0].identityType,'personal');
  assert.equal(second.members[0].contact,'公开工作室联系邮箱');
  containsNoSecrets([joined,second,f.admin('status'),f.hub.db.prepare('SELECT * FROM events').all()]);
  assert.equal(f.gateway.created.length,0);
  assert.equal(f.hub.list().length,2);
});

test('老号不重复收费，开启公开收费后旧的新用户邀请失效，原号仍可恢复',async t=>{
  const f=await fixture(t),a=f.client(),b=f.client();
  const oldInvitation=f.hub.invite();
  const joined=await a.call('join',{name:'老工作室',invitation:f.hub.invite({admin:true})});
  const code=joined.me.code;
  f.enable();
  f.configure('paid');
  assert.throws(()=>f.hub.invite(),conflict);
  await assert.rejects(b.call('join',{name:'新工作室',invitation:oldInvitation}),conflict);
  await assert.rejects(a.buy(),conflict);
  await assert.rejects(a.send('apply',identity),conflict);
  assert.equal((await a.send('activate')).me.code,code);
  assert.equal((await a.call('state')).canInvite,false);
  assert.equal(f.hub.enrollment.end(code),undefined);
  f.hub.revoke(code);
  const revived=await b.call('join',{invitation:f.hub.invite({restore:code}),name:'原号恢复'});
  assert.equal(revived.me.code,code);
  assert.equal(revived.me.name,'老工作室');
  assert.equal(f.gateway.created.length,0);
  assert.equal(f.hub.list().length,1);
});

test('中台锁定折后金额、商户和周期，未付款与错金额均拒绝，重启、丢回执和重放不会重复开通',async t=>{
  const f=await fixture(t),a=f.client(),b=f.client();
  f.enable();
  const settings=f.configure('paid');
  assert.equal(settings.plans[0].amountCents,15920);
  await assert.rejects(a.buy(),conflict);
  await a.approve({identityType:'company'});
  await assert.rejects(a.send('activate',{paid:true}),conflict);
  await assert.rejects(a.buy({revision:0}),conflict);
  await assert.rejects(a.buy({platform:'ios'}),conflict);
  await assert.rejects(a.buy({channel:'wechat'}),conflict);
  const {order}=await a.buy({amountCents:1,months:120,paid:true,productId:'wrong'});
  const id=order.id;
  assert.equal(order.amountCents,15920);
  assert.equal(f.gateway.created[0].order.months,12);
  assert.equal((await f.replay(f.wire.last)).status,409);
  assert.equal((await f.replay({...f.wire.last,data:{...f.wire.last.data,action:'activate'}})).status,401);
  await assert.rejects(b.send('verify',{orderId:id}),{status:404});
  await assert.rejects(a.send('withdraw'),conflict);
  f.configure('paid',{plans:[{...plan,discount:50,months:1}]});
  f.enable('alipay','rotated');
  f.restart();a.restart();
  const pending=(await a.send('catalog')).application;
  assert.equal(pending.status,'ordered');
  assert.equal(pending.order.id,id);
  assert.equal(pending.order.amountCents,15920);
  assert.equal((await a.buy()).order.id,id);
  assert.equal(f.gateway.created.at(-1).config.key,secret);
  const verify=()=>a.send('verify',{orderId:id,proof:{paid:true,amountCents:15920,transactionId:'client-assertion'}});
  assert.equal((await verify()).paid,false);
  await assert.rejects(a.send('activate'),conflict);
  f.gateway.result={paid:true,transactionId:'txn-one',amountCents:1};
  await assert.rejects(verify(),conflict);
  assert.equal(f.hub.list().length,0);
  f.gateway.result={paid:true,transactionId:'txn-one',amountCents:15920};
  f.wire.lose='verify';
  await assert.rejects(verify());
  const verifiedCount=f.gateway.verified.length;
  f.restart();a.restart();
  assert.equal((await verify()).paid,true);
  assert.equal(f.gateway.verified.length,verifiedCount);
  assert.equal(f.gateway.verified.at(-1).config.key,secret);
  f.wire.lose='activate';
  await assert.rejects(a.send('activate'));
  f.restart();a.restart();
  const joined=await a.send('activate');
  assert.equal(f.hub.list().length,1);
  assert.equal(joined.me.identityType,'company');
  const days=(Date.parse(joined.me.expiresAt)-Date.now())/86400000;
  assert(days>363 && days<367);
  assert.equal((await a.send('activate')).me.code,joined.me.code);
  const sale=f.hub.db.prepare('SELECT * FROM by_checkout WHERE id=?').get(id);
  assert.equal(sale.credentials,null);
  assert.equal(sale.txn,'txn-one');
  assert.equal(sale.status,'paid');
  const detail=f.admin('lookup',{id});
  assert.equal(detail.transaction,'txn-one');
  const extend={kind:'extend',id,months:1,until:detail.until,confirm:true};
  f.admin('aftercare',extend);
  assert.throws(()=>f.admin('aftercare',extend),conflict);
  const changed=f.admin('lookup',{id});
  assert(changed.until>detail.until);
  const refund={kind:'refunded',id,until:changed.until,confirm:true,transaction:'wrong'};
  assert.throws(()=>f.admin('aftercare',refund),conflict);
  f.admin('aftercare',{...refund,transaction:'txn-one'});
  assert.equal(f.admin('lookup',{id}).status,'refunded');
  const expired=await a.call('state');
  assert.equal(expired.capabilities.order,false);
  assert.equal(expired.capabilities.receive,false);
  assert.equal(expired.me.code,joined.me.code);
  containsNoSecrets([order,pending,joined,sale,f.admin('status'),f.hub.db.prepare('SELECT * FROM events').all()]);
});

test('不同工作台并发验证同一渠道流水仅能有一个成功，确认关闭后才可换渠道',async t=>{
  const f=await fixture(t),a=f.client(),b=f.client();
  f.enable('wechat');f.enable('alipay');f.configure('paid');
  await a.approve();
  await b.approve({identityType:'company',name:'演示海报公司'});
  const clients=[a,b];
  const ids=await Promise.all(clients.map(async c=>(await c.buy()).order.id));
  assert.notEqual(ids[0],ids[1]);
  f.gateway.result={paid:true,transactionId:'same-transaction',amountCents:15920};
  const checks=await Promise.allSettled(clients.map((c,i)=>c.send('verify',{orderId:ids[i]})));
  assert.equal(checks.filter(r=>r.status==='fulfilled'&&r.value.paid).length,1);
  const winner=checks.findIndex(r=>r.status==='fulfilled'),other=1-winner;
  assert.equal(checks[other].reason.status,409);
  const joined=await clients[winner].send('activate');
  const client=clients[other],orderId=ids[other];
  await assert.rejects(client.send('activate'),conflict);
  await assert.rejects(client.buy({channel:'wechat'}),conflict);
  f.gateway.result={paid:false};
  assert.equal((await client.send('verify',{orderId,proof:{closed:true}})).closed,false);
  await assert.rejects(client.buy({channel:'wechat'}),conflict);
  f.gateway.result={paid:false,closed:true};
  assert.deepEqual(await client.send('verify',{orderId}),{paid:false,closed:true});
  const next=await client.buy({channel:'wechat'});
  assert.notEqual(next.order.id,orderId);
  await assert.rejects(client.send('verify',{orderId}),conflict);
  assert.equal(f.hub.list().length,1);
  f.hub.db.prepare('UPDATE by_term SET until_ms=? WHERE code=?').run(Date.now()-1000,joined.me.code);
  const expired=await clients[winner].call('state');
  assert.equal(expired.me.code,joined.me.code);
  assert.equal(expired.capabilities.order,false);
  assert.equal(expired.capabilities.receive,false);
});

test('移动端只返回适配的商店、产品与原订单凭据，切换平台和缺失购买凭据不会入账',async t=>{
  const f=await fixture(t);
  for(const channel of ['apple','huawei','wechat','alipay'])f.enable(channel);
  f.configure('paid',{plans:[plan,{...plan,id:'month',months:1,apple:'',huawei:''}]});
  for(const [channel,platform] of [['apple','ios'],['huawei','harmony']]) {
    const a=f.client();
    const offer=await a.send('catalog',{},platform);
    assert.deepEqual(offer.channels,[channel]);
    assert.equal(offer.plans.length,1);
    assert.equal(offer.plans[0].productId,plan[channel]);
    containsNoSecrets(offer);
    await a.approve();
    await assert.rejects(a.buy({channel,platform,planId:'month'}),conflict);
    await assert.rejects(a.buy({channel:'wechat',platform}),conflict);
    const {order}=await a.buy({channel,platform});
    a.restart();
    const resumed=(await a.send('catalog',{},platform)).application.order;
    assert.equal(resumed.productId,plan[channel]);
    const key=platform==='ios'?'appAccountToken':'developerPayload';
    assert.equal(resumed.payload[key],order.payload[key]);
    const orderId=order.id;
    await assert.rejects(a.send('verify',{orderId}),conflict);
    const count=f.gateway.verified.length;
    await assert.rejects(a.send('verify',{orderId,proof:{paid:true}},platform),invalid);
    assert.equal(f.gateway.verified.length,count);
    const proof=platform==='ios'?{transactionId:'123456789'}:{purchaseOrderId:'111',purchaseToken:'test-only'};
    f.gateway.result={paid:true,transactionId:'mobile-'+channel,amountCents:15920};
    assert.equal((await a.send('verify',{orderId,proof},platform)).paid,true);
    const {me}=await a.send('activate',{},platform);
    assert.match(me.code,/^[1-9]\d{5}$/);
  }
  assert.equal(f.hub.list().length,2);
});

test('退出申请和过期清理移除待审材料，旧审核请求不得改动重新提交的申请',async t=>{
  const f=await fixture(t),a=f.client();
  f.configure('free');
  await a.send('apply',identity);
  const id=f.admin('status').pending[0].id;
  assert.equal((await a.send('withdraw')).application,undefined);
  await a.send('apply',identity);
  assert.throws(()=>f.admin('decide',{id,approve:true}),conflict);
  const fresh=f.admin('status').pending[0].id;
  assert.notEqual(id,fresh);
  f.hub.db.prepare('UPDATE by_enrollment SET created=? WHERE id=?').run(Date.now()-8*86400000,fresh);
  assert.equal(f.admin('status').pending.length,0);
  assert.throws(()=>f.admin('inspect',{id:fresh}),conflict);
  assert.equal((await a.send('catalog')).application,undefined);
});

test('独立进程拒绝用沙盒打开正式中台库，也拒绝把审核库转为生产', t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'biin-review-mode-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const url=new URL('../network/hub.mjs',import.meta.url).href;
  const code=`
    const {openHub}=await import(process.argv[1]);
    try{
      const hub=openHub(process.argv[2],{origin:'http://127.0.0.1:18812'});
      const state=hub.enrollment.admin({action:'status'},'test-owner');
      process.stdout.write(state.sandbox?'review':'live');
      hub.close();
    }catch(error){if(error.status!==409)throw error;process.stdout.write('denied')}
  `;
  function boot(variant,sandbox){
    const result=spawnSync(process.execPath,['--input-type=module','-e',code,url,path.join(root,variant)],{
      env:{...process.env,BIIN_STORE_SANDBOX:sandbox?'1':'0'},encoding:'utf8',windowsHide:true});
    assert.equal(result.status,0,result.stderr);
    return result.stdout;
  }
  for (const yes of [false,true]) {
    const variant=yes?'review':'live';
    assert.equal(boot(variant,yes),variant);
    assert.equal(boot(variant,!yes),'denied');
    assert.equal(boot(variant,yes),variant);
  }
});

test('网页付费开通协作权益后，三端用同一工作室取会员订单，独立的服务点账户不重复收费',async t=>{
  const f=await fixture(t),a=f.client();
  f.enable();f.enable('apple');f.enable('huawei');
  assert.throws(()=>f.configure('free',{ocr:true}),conflict);
  const tariff=f.admin('billing').settings;
  f.admin('billingSettings',{...tariff,enabled:true,qccAuthorized:true,fees:{android:0,ios:2500,harmony:3000}});
  f.configure('paid',{plans:[{...plan,appleCents:25500,huaweiCents:28000}]});
  await a.approve();
  for(const [platform,cents] of Object.entries({web:15920,ios:25500,harmony:28000,android:19104})){
    const offer=await a.send('catalog',{},platform);
    assert.equal(offer.plans[0].amountCents,cents);
  }
  const {order}=await a.buy();
  f.gateway.result={paid:true,amountCents:order.amountCents,transactionId:'synthetic-membership'};
  await a.send('verify',{orderId:order.id});
  const {me}=await a.send('activate');
  for(const platform of ['ios','harmony','android','web']){
    const status=await f.hub.providers.serve(me.code,{action:'billing',request:{action:'status',platform}});
    assert.equal(status.balance,0);
    assert.equal(status.orders.length,1);
    assert.equal(status.orders[0].kind,'membership');
    assert.equal(status.orders[0].id,order.id);
    await assert.rejects(a.send('order',{planId:plan.id},platform),conflict);
  }
  assert.equal(f.admin('billing',{filter:me.code}).orders[0].id,order.id);
  assert.equal(f.gateway.created.length,1);
});
