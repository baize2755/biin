import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCipheriv,generateKeyPairSync,randomBytes,sign,verify} from 'node:crypto';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {openHub,hubServer} from '../network/hub.mjs';
import {createPayment,validateGateway,verifyPayment} from '../network/payment-gateways.mjs';
import {parseMerchantNotification} from '../network/pay-merchant-notify.mjs';

// Disposable merchant and payment platform keys. No external requests or persistent data.
const pair = () => generateKeyPairSync('rsa',{modulusLength:2048,
  publicKeyEncoding:{format:'pem',type:'spki'},privateKeyEncoding:{format:'pem',type:'pkcs8'}});
const merchant = pair(), platform = pair();
const keys = {privateKey:merchant.privateKey,publicKey:platform.publicKey};
const wx = {...keys,appId:'wx1234567890abcdef',mchId:'1000000000',serialNo:'ABCD12345678',
  publicKeyId:'PUB_KEY_ID_3000000001',apiV3Key:randomBytes(16).toString('hex'),notifyUrl:'https://example.invalid/wechat'};
const ali = {...keys,appId:'2026121234567890',sellerId:'2088000000000001',notifyUrl:'https://example.invalid/alipay'};
const orderId = randomBytes(16).toString('hex'), transactionId = '1234509876001', amountCents = 109;
const paid = {event:'paid',eventId:'notification-1',orderId,transactionId,amountCents};
const rejected = {status:400,message:'支付平台通知未通过核验。'};
const signature = data => sign('sha256',data,platform.privateKey).toString('base64');

function wxSign(data,offset=0) {
  const raw = Buffer.from(JSON.stringify(data,null,2));
  const timestamp = String(Math.floor(Date.now()/1000)+offset), nonce = 'wx-nonce';
  return {raw,headers:{'content-type':'application/json; charset=UTF-8','wechatpay-timestamp':timestamp,
    'wechatpay-nonce':nonce,'wechatpay-signature-type':'WECHATPAY2-SHA256-RSA2048','wechatpay-serial':wx.publicKeyId,
    'wechatpay-signature':signature(Buffer.concat([Buffer.from(timestamp+'\n'+nonce+'\n'),raw,Buffer.from('\n')]))}};
}

function wxRequest(changes={},event='TRANSACTION.SUCCESS',resourceChanges={},offset=0,eventId=paid.eventId) {
  const refund = event.startsWith('REFUND.');
  const tx = {mchid:wx.mchId,out_trade_no:orderId,transaction_id:transactionId,
    ...(refund ? {refund_id:'500001',refund_status:event.slice(7),amount:{total:amountCents,refund:49}}
      : {appid:wx.appId,trade_type:'NATIVE',trade_state:'SUCCESS',amount:{total:amountCents,currency:'CNY'}}),
    ...changes};
  const nonce = randomBytes(6).toString('hex'), type = refund ? 'refund' : 'transaction';
  const cipher = createCipheriv('aes-256-gcm',Buffer.from(wx.apiV3Key),Buffer.from(nonce));
  cipher.setAAD(Buffer.from(type));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(tx)),cipher.final(),cipher.getAuthTag()]).toString('base64');
  return wxSign({id:eventId,event_type:event,resource_type:'encrypt-resource',create_time:new Date().toISOString(),
    resource:{algorithm:'AEAD_AES_256_GCM',original_type:type,nonce,ciphertext,associated_data:type,...resourceChanges}},offset);
}
const parseWx = (request,config=wx) => parseMerchantNotification('wechat',config,request);

test('WeChat authenticates the exact bytes, decrypts APP, Native and H5, and separates refund outcomes',async ()=>{
  for (const trade_type of ['NATIVE','APP','MWEB']) {
    const request = wxRequest({trade_type});
    assert.deepEqual(await parseWx(request),paid);
    assert.deepEqual(await parseWx(request),paid);
    await assert.rejects(parseWx({...request,raw:Buffer.from(JSON.stringify(JSON.parse(request.raw)))}),rejected);
  }
  assert.deepEqual(await parseWx(wxRequest({},'REFUND.SUCCESS')),{...paid,event:'refund',refundCents:49});
  for (const state of ['CLOSED','ABNORMAL'])
    assert.deepEqual(await parseWx(wxRequest({},'REFUND.'+state)),{...paid,event:'ignore'});
});

test('WeChat rejects stale signatures, invalid authenticated data, unbound transactions and wrong amounts',async ()=>{
  const request = wxRequest();
  for (const header of [{'wechatpay-signature':'WECHATPAY/SIGNTEST/test'},{'wechatpay-serial':'PUB_KEY_ID_9000000000'},
    {'wechatpay-nonce':'different'},{'wechatpay-signature-type':'unknown'},{'content-type':'text/plain'}]) {
    await assert.rejects(parseWx({...request,headers:{...request.headers,...header}}),rejected);
  }
  for (const offset of [-360,360]) await assert.rejects(parseWx(wxRequest({},undefined,{},offset)),rejected);
  for (const apiV3Key of [undefined,randomBytes(16).toString('hex')])
    await assert.rejects(parseWx(request,{...wx,apiV3Key}),rejected);
  for (const change of [{original_type:'refund'},{algorithm:'other'},{associated_data:'invalid'},{ciphertext:'!'},
    {nonce:'1234567'}]) await assert.rejects(parseWx(wxRequest({},undefined,change)),rejected);
  for (const change of [{mchid:'111111'},{appid:'other'},{trade_type:'JSAPI'},{transaction_id:1},
    {out_trade_no:'foreign'},{trade_state:'REFUND'},{amount:{currency:'USD',total:1}},
    {amount:{currency:'CNY',total:0}},{amount:{currency:'CNY',total:1.01}}])
    await assert.rejects(parseWx(wxRequest(change)),rejected);
  for (const change of [{refund_status:'CLOSED'},{mchid:'111111'},{appid:'other'},{refund_id:null},
    {amount:{total:109,refund:110}},{amount:{total:109,refund:1,currency:'USD'}}])
    await assert.rejects(parseWx(wxRequest(change,'REFUND.SUCCESS')),rejected);
});

const chinaTime = (offset=0) => new Date(Date.now()+8*3600000+offset).toISOString().slice(0,19).replace('T',' ');
function aliRequest(changes={}) {
  const fields = {trade_status:'TRADE_SUCCESS',trade_no:transactionId,notify_id:paid.eventId,
    notify_type:'trade_status_sync',app_id:ali.appId,seller_id:ali.sellerId,
    out_trade_no:orderId,notify_time:chinaTime(),total_amount:'1.09',charset:'utf-8',subject:'中文 + & 5% %2B',...changes};
  const data = Object.keys(fields).sort().map(key=>key+'='+fields[key]).join('&');
  const form = new URLSearchParams({...fields,sign_type:'RSA2',sign:signature(Buffer.from(data))});
  return {headers:{'content-type':'application/x-www-form-urlencoded;charset=utf-8'},raw:Buffer.from(form.toString())};
}
const parseAli = (request,config=ali) => parseMerchantNotification('alipay',config,request);

test('RSA2 notifications decode once, bind the merchant, and distinguish partial refunds from payments',async ()=>{
  for (const trade_status of ['TRADE_SUCCESS','TRADE_FINISHED'])
    assert.deepEqual(await parseAli(aliRequest({trade_status})),paid);
  for (const trade_status of ['WAIT_BUYER_PAY','TRADE_CLOSED'])
    assert.deepEqual(await parseAli(aliRequest({trade_status})),{...paid,event:'ignore'});
  for (const [trade_status,refund_fee,refundCents] of [['TRADE_SUCCESS','0.1',10],['TRADE_CLOSED','1.09',109]])
    assert.deepEqual(await parseAli(aliRequest({trade_status,refund_fee,gmt_refund:chinaTime()})),
      {...paid,event:'refund',refundCents});
  assert.deepEqual(await parseAli(aliRequest({refund_fee:'1.00',refund_amount:'0.25'})),
    {...paid,event:'refund',refundCents:100});
});

test('Alipay rejects ambiguous forms, stale requests, foreign IDs and invalid amounts without leaking data',async ()=>{
  const request = aliRequest(), form = request.raw.toString();
  for (const raw of [form+'&%61pp_id='+ali.appId,form+'&sign=secret',form+'&bad=%FF',form+'&bad=%',
    form.replace('1.09','1.10'),form.replace('RSA2','RSA'),form.replace('sign=','sign=secret'),Buffer.alloc(262145)])
    await assert.rejects(parseAli({...request,raw:Buffer.from(raw)}),rejected);
  for (const change of [{notify_time:chinaTime(-360000)},{notify_time:chinaTime(360000)},{notify_time:'secret'},
    {notify_id:''},{notify_type:'unknown'},{trade_status:'unknown'},{app_id:'other'},{seller_id:'other'},
    {auth_app_id:'other'},{currency:'USD'},{charset:'gbk'},{passback_params:'secret'},{trade_no:'abc'},
    {total_amount:'1.001'},{total_amount:'0.00'},{total_amount:'1e2'},{refund_fee:'-1'},{refund_fee:'1.10'},
    {gmt_refund:chinaTime()},{refund_fee:'0',refund_amount:'0.01'},{subject:'ambiguous&other=data'}])
    await assert.rejects(parseAli(aliRequest(change)),rejected);
  await assert.rejects(parseAli(request,{...ali,notifyUrl:undefined}),rejected);
  await assert.rejects(parseMerchantNotification('other',ali,request),rejected);
});

test('The signed checkout includes the configured notify URL on both platforms, never the APIv3 key',async t=>{
  for (const apiV3Key of ['A'.repeat(31),'中'.repeat(32),'!'.repeat(32)])
    assert.throws(()=>validateGateway('wechat',{...wx,apiV3Key}),{status:400});
  for (const notifyUrl of ['http://example.invalid','https://user@example.invalid','https://example.invalid/?bad'])
    assert.throws(()=>validateGateway('alipay',{...ali,notifyUrl}),{status:400});
  const now = Date.now();
  let expected;
  t.mock.method(globalThis,'fetch',(url,{body})=>{
    if (url === 'https://openapi.alipay.com/gateway.do') {
      assert(!new URLSearchParams(body).has('notify_url'));
      const response = JSON.stringify({code:'10000',out_trade_no:orderId,trade_status:'WAIT_BUYER_PAY'});
      return new Response('{"alipay_trade_query_response":'+response+',"sign":"'+signature(Buffer.from(response))+'"}');
    }
    assert.equal(JSON.parse(body).notify_url,wx.notifyUrl);
    assert(!body.includes(wx.apiV3Key));
    const {raw,headers} = wxSign(expected === 'web' ? {code_url:'weixin://wxpay/bizpayurl?pr=123'} : {prepay_id:'abc'});
    return new Response(raw,{headers});
  });
  for (const client of ['android','web']) {
    expected = client;
    const order = {id:orderId,amountCents,channel:'alipay',platform:client,createdAt:now};
    const result = await createPayment(order,ali);
    const form = new URLSearchParams(result.orderInfo ?? new URL(result.url).search);
    assert.equal(form.get('notify_url'),ali.notifyUrl);
    const signData = Buffer.from(form.get('sign'),'base64');
    form.delete('sign');
    form.sort();
    assert(verify('sha256',Buffer.from([...form].map(([k,v])=>k+'='+v).join('&')),merchant.publicKey,signData));
    const {passback_params} = JSON.parse(form.get('biz_content'));
    assert.deepEqual(await parseAli(aliRequest({passback_params})),paid);
    assert.deepEqual(await verifyPayment(order,ali),{paid:false});
    const payload = await createPayment({...order,channel:'wechat'},wx);
    assert(!JSON.stringify(payload).includes(wx.apiV3Key));
  }
});

test('Signed WeChat HTTP notifications persist before lookup, issue once and hold refunds for review',async t=>{
  const root=mkdtempSync(join(tmpdir(),'biin-wx-notices-'));
  const origin='https://hub-biin.bzhome.site:9443';
  const notifyUrl='https://biin.work/payments/wechat/notify';
  let hub=openHub(root,{origin});
  const server=hubServer({get enrollment(){return hub.enrollment}}).listen(0,'127.0.0.1');
  t.after(async()=>{
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    hub.close();
    rmSync(root,{recursive:true,force:true});
  });
  await once(server,'listening');
  const endpoint=c=>'http://127.0.0.1:'+server.address().port+'/payments/'+c+'/notify';
  const post=async({headers,raw},channel='wechat')=>{
    const r=await fetch(endpoint(channel),{method:'POST',headers,body:raw,redirect:'error'});
    assert.equal(r.headers.get('x-biin-payment-endpoint'),channel);
    const body=await r.text();
    if(channel==='alipay')assert.equal(body,'failure');
    if(r.status===204)assert.equal(body,'');
    return r.status;
  };
  for(const channel of ['wechat','alipay','apple','huawei']){
    const type=channel==='alipay'?'application/x-www-form-urlencoded':'application/json';
    assert.equal(await post({headers:{'content-type':type},raw:channel==='alipay'?'test=1':'{}'},channel),503);
    const get=await fetch(endpoint(channel));
    assert.equal(get.status,404);
    await get.text();
  }
  const admin=(action,data={})=>hub.enrollment.admin({action,...data},'fixture-owner');
  const state=()=>admin('status');
  assert.throws(()=>admin('channel',{channel:'wechat',credentials:{...wx,apiV3Key:undefined},enabled:true}),{status:400});
  // Use the real gateway for validation and automatic URL selection. Only replace
  // outbound order creation and status queries after reopening the saved database.
  admin('channel',{channel:'wechat',credentials:wx,enabled:true});
  assert.equal(state().notifications.find(n=>n.channel==='wechat').notifyUrl,notifyUrl);
  assert(!JSON.stringify(state()).includes(wx.apiV3Key));
  const plan={id:'month',title:'月度',months:1,priceCents:amountCents,discount:100};
  const {revision}=admin('settings',{revision:state().revision,mode:'paid',plans:[plan],ocr:false,
    support:{email:'test@example.invalid',feishu:''}});
  const lookups=[],txns=new Map();
  const gateway={
    validateGateway,
    async createPayment(order,config){
      assert.equal(config.notifyUrl,notifyUrl);
      return {codeUrl:'weixin://wxpay/bizpayurl?pr=fixture'};
    },
    async verifyPayment(order,config){
      const pending=hub.db.prepare("SELECT txn FROM by_payment_notice WHERE orderId=? AND state='pending'").get(order.id);
      lookups.push({id:order.id,url:config.notifyUrl,txn:pending?.txn});
      return {paid:true,transactionId:txns.get(order.id),amountCents};
    }
  };
  const restart=()=>{hub.close();hub=openHub(root,{origin,gateway})};
  restart();
  async function apply(name,txn){
    const pub=generateKeyPairSync('ed25519').publicKey.export({type:'spki',format:'der'}).toString('base64url');
    const send=(action,data={})=>hub.enrollment.serve(pub,{platform:'web',action,...data});
    await send('apply',{name,legalName:name,city:'杭州',identityType:'personal',consent:true,
      image:'data:image/png;base64,'+Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(160,1)]).toString('base64')});
    admin('decide',{id:state().pending.find(p=>p.name===name).id,approve:true});
    const {order}=await send('order',{revision,channel:'wechat',planId:plan.id});
    txns.set(order.id,txn);
    const notice=(eventId,event='TRANSACTION.SUCCESS',changes={})=>
      wxRequest({out_trade_no:order.id,transaction_id:txn,...changes},event,{},0,eventId);
    return {send,notice,id:order.id};
  }
  const notices=id=>hub.db.prepare('SELECT * FROM by_payment_notice WHERE orderId=? ORDER BY rowid').all(id);
  const waitFor=async(id,expected)=>{
    for(let i=0;i<100&&notices(id).at(-1)?.state!==expected;i++)await delay(10);
    assert.equal(notices(id).at(-1)?.state,expected);
  };
  const a=await apply('合成测试工作室一',transactionId);
  const signed=a.notice('paid-once');
  assert.equal(await post({...signed,raw:Buffer.concat([signed.raw,Buffer.from(' ')])}),400);
  assert.equal(notices(a.id).length,0);
  assert.equal(await post(a.notice('wrong-txn',undefined,{transaction_id:'999999'})),204);
  await waitFor(a.id,'review');
  assert.equal(admin('lookup',{id:a.id}).status,'ordered');
  assert.equal(hub.list().length,0);
  assert.deepEqual(lookups,[{id:a.id,url:notifyUrl,txn:'999999'}]);
  assert.deepEqual(await Promise.all([post(signed),post(signed)]),[204,204]);
  await waitFor(a.id,'paid');
  assert.equal(lookups.length,2);
  assert.equal(lookups[1].txn,transactionId);
  assert.equal(hub.list().length,1);
  const {code,until}=admin('lookup',{id:a.id});
  assert.match(code,/^\d{6}$/);
  assert(until>Date.now());
  restart();
  assert.equal(await post(signed),204);
  assert.equal(notices(a.id).length,2);
  assert.equal((await a.send('activate')).me.code,code);
  const refund=a.notice('refund-once','REFUND.SUCCESS');
  assert.equal(await post(refund),204);
  assert.equal(await post(refund),204);
  assert.equal(notices(a.id).length,3);
  assert.equal(lookups.length,2);
  const review=state().paymentReviews.find(r=>r.kind==='refund'&&r.orderId===a.id);
  assert.equal(review.amountCents,49);
  assert.equal(admin('lookup',{id:a.id}).until,until);
  assert.throws(()=>admin('resolveNotification',{id:review.id}),{status:409});
  admin('resolveNotification',{id:review.id,confirmed:true});
  assert(!state().paymentReviews.some(r=>r.id===review.id));
  const b=await apply('合成测试工作室二','12345678');
  assert.equal(await post(b.notice('refund-first','REFUND.SUCCESS')),204);
  assert.equal(await post(b.notice('paid-later')),204);
  await waitFor(b.id,'review');
  assert.deepEqual(notices(b.id).map(r=>r.state),['refund','review']);
  assert.equal(admin('lookup',{id:b.id}).status,'ordered');
  await assert.rejects(b.send('activate'),{status:409});
  assert.equal(hub.list().length,1);
});

test('微信入网拒单不会卡住，原商户更新凭据后可查旧单，其他商户和旧页面均不能接手',async t=>{
 const root=mkdtempSync(join(tmpdir(),'biin-wx-recovery-'));
 const hub=openHub(root,{origin:'https://hub-biin.bzhome.site:9443'});
 t.after(()=>{hub.close();rmSync(root,{recursive:true,force:true})});
 const admin=(action,data={})=>hub.enrollment.admin({action,...data},'fixture-owner');
 const save=credentials=>admin('channel',{channel:'wechat',enabled:true,credentials});
 save(wx);
 const plan={id:'month',months:1,priceCents:amountCents,title:'月',discount:100};
 const {revision}=admin('settings',{revision:admin('status').revision,mode:'paid',plans:[plan],ocr:false,
  support:{email:'test@example.invalid',feishu:''}});
 const pub=generateKeyPairSync('ed25519').publicKey.export({type:'spki',format:'der'}).toString('base64url');
 const send=(action,data={})=>hub.enrollment.serve(pub,{platform:'web',action,...data});
 await send('apply',{name:'合成',legalName:'仅测试',city:'杭州',identityType:'personal',consent:true,
  image:'data:image/png;base64,'+Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(160,1)]).toString('base64')});
 admin('decide',{id:admin('status').pending[0].id,approve:true});
 const calls=[],fixed={...wx,serialNo:'FEED12341234'};
 t.mock.method(globalThis,'fetch',async(url,{method,headers})=>{
  assert.match(url,/^https:\/\/api\.mch\.weixin\.qq\.com\/v3\/pay\/transactions\//);
  calls.push(method);
  if(!headers.Authorization.includes(fixed.serialNo))
   return new Response(JSON.stringify({code:'SIGN_ERROR',message:'must stay private'}),{status:401});
  const result=wxSign(method==='GET'?{code:'ORDER_NOT_EXIST'}:{code_url:'weixin://wxpay/bizpayurl?pr=demo'});
  return new Response(result.raw,{headers:result.headers,status:method==='GET'?404:200});
 });
 const buy=extra=>send('order',{revision,channel:'wechat',planId:plan.id,...extra});
 const denied={status:424,message:/WX-SIGN/};
 await assert.rejects(buy(),denied);
 assert.equal(admin('status').wechatHealth.issues[0].code,'WX-SIGN');
 assert(!JSON.stringify(admin('status')).includes('must stay private'));
 const id=(await send('catalog')).application.order.id;
 hub.db.prepare("UPDATE by_checkout SET metadata=json_set(metadata,'$.expiresAt',?) WHERE id=?").run(Date.now()-5000,id);
 save({...fixed,mchId:'1234567890'});
 await assert.rejects(send('verify',{orderId:id}),denied);
 assert.deepEqual(calls,['POST','GET']);
 save(fixed);
 assert.deepEqual(await send('verify',{orderId:id}),{paid:false,closed:true});
 assert.deepEqual(calls,['POST','GET','GET','GET']);
 assert.equal((await send('catalog')).application.status,'approved');
 await assert.rejects(buy({resumeOrderId:id}),{status:409});
 assert.notEqual((await buy()).order.id,id);
 assert.equal(admin('status').wechatHealth.issues.length,0);
 assert.equal(hub.list().length,0);
});
