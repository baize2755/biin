import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash, generateKeyPairSync, sign, verify, X509Certificate} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

// Load the two processes' adapter modes in separate module instances. Runtime
// environment mutations and any client "sandbox" flag must have no effect.
const previousSandbox = process.env.BIIN_STORE_SANDBOX;
delete process.env.BIIN_STORE_SANDBOX;
const {createPayment,validateGateway,verifyPayment} = await import('../network/payment-gateways.mjs?production');
process.env.BIIN_STORE_SANDBOX = '1';
const review = await import('../network/payment-gateways.mjs?review');
if (previousSandbox === undefined) delete process.env.BIIN_STORE_SANDBOX;
else process.env.BIIN_STORE_SANDBOX = previousSandbox;

const keyPair = (ec = false) => generateKeyPairSync(ec ? 'ec' : 'rsa', {
  ...(ec ? {namedCurve:'prime256v1'} : {modulusLength:2048}),
  publicKeyEncoding:{format:'pem',type:'spki'}, privateKeyEncoding:{format:'pem',type:'pkcs8'}
});
const admin = keyPair(), vendor = keyPair(), developer = keyPair(true);
const rsaKeys = {privateKey:admin.privateKey,publicKey:vendor.publicKey};
const ali = {...rsaKeys, appId:'2026121234567890',sellerId:'2088123400000000'};
const wx = {...rsaKeys, appId:'wx0123456789abcdef',mchId:'9876543210',serialNo:'AB0000112233',
  publicKeyId:'PUB_KEY_ID_01234567890123456789',notifyUrl:'https://example.invalid/notify'};
const order = {id:'c3456789abcdef0123456789abcdef01',amountCents:19900,createdAt:Date.now()-1000,
  expiresAt:Date.now()+1799000,platform:'android',channel:'alipay'};
const invalid = {status:400}, mismatch = {status:422};
const rsa = value => sign('sha256',Buffer.from(value),vendor.privateKey).toString('base64');
const accepted = (transactionId,amountCents=order.amountCents) => ({paid:true,transactionId,amountCents});
const token = part => JSON.parse(Buffer.from(part,'base64url').toString('utf8'));
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');

test('unconfigured, wrong platform, wrong key type and malformed orders cannot start a payment', async t => {
  const calls = t.mock.method(globalThis,'fetch', () => assert.fail('Unexpected outbound request'));
  for (const c of ['apple','huawei','wechat','alipay','__proto__','not-a-channel']) {
    assert.throws(() => validateGateway(c,{}),invalid);
  }
  for (const config of [{...wx, notifyUrl:'http://example.invalid'}, {...wx, notifyUrl:'https://user@invalid.example'},
    {...wx, publicKeyId:'unknown'}, {...wx,privateKey:developer.privateKey}, {...wx,publicKey:admin.publicKey}]) {
    assert.throws(() => validateGateway('wechat',config),invalid);
  }
  for (const change of [{platform:'harmony'},{amountCents:1.23},{amountCents:0},{currency:'USD'},{id:'../foreign'},
    {amountCents:'19900'}, {createdAt:NaN},{platform:'ios',channel:'apple',productId:''}]) {
    await assert.rejects(createPayment({...order,...change},ali),invalid);
  }
  await assert.rejects(createPayment({...order,expiresAt:Date.now()},ali),{status:409});
  await assert.rejects(verifyPayment(order, {}, {paid:true}),invalid);
  await assert.rejects(review.createPayment(order,ali),invalid);
  await assert.rejects(review.createPayment({...order,channel:'wechat'},wx),invalid);
  assert.equal(calls.mock.callCount(),0);
});

function readAliForm(form) {
  const fields = new URLSearchParams(form);
  const signature = fields.get('sign');
  fields.delete('sign');
  fields.sort();
  const payload = [...fields].map(([k,v])=>k+'='+v).join('&');
  assert(verify('sha256',Buffer.from(payload),admin.publicKey,Buffer.from(signature,'base64')));
  assert.equal(fields.get('sign_type'),'RSA2');
  assert.equal(fields.get('app_id'),ali.appId);
  return {method:fields.get('method'),data:JSON.parse(fields.get('biz_content'))};
}

test('Alipay signs app and page order in cents and only accepts a signed app-scoped trade query',async t=>{
  const calls = [];
  let response, corrupt = false;
  t.mock.method(globalThis,'fetch',(url,options)=>{
    calls.push({url,options});
    const object = JSON.stringify(response,null,2);
    return new Response('{"alipay_trade_query_response":' + object + ',"sign":"' + rsa(corrupt ? object+' ' : object) + '"}');
  });
  for (const platform of ['web','android']) {
    const current = {...order,platform};
    const payload = await createPayment(current,ali);
    const web = platform === 'web';
    if (web) assert.equal(new URL(payload.url).origin,'https://openapi.alipay.com');
    const {method,data} = readAliForm(web ? new URL(payload.url).search : payload.orderInfo);
    assert.equal(method, web ? 'alipay.trade.page.pay' : 'alipay.trade.app.pay');
    assert.equal(data.product_code,web ? 'FAST_INSTANT_TRADE_PAY' : 'QUICK_MSECURITY_PAY');
    if (!web) assert.equal(data.seller_id,ali.sellerId);
    assert.equal(data.out_trade_no,order.id);
    assert.equal(data.total_amount,'199.00');
    assert.match(data.passback_params,/^[0-9a-f]{64}$/);
    const tx = {code:'10000',trade_status:'TRADE_SUCCESS',trade_no:'2026122900001234',out_trade_no:order.id,
      total_amount:'199.00',passback_params:data.passback_params};
    response = tx;
    assert.deepEqual(await verifyPayment(current,ali),accepted(tx.trade_no));
    const {url,options} = calls.at(-1);
    assert.equal(url,'https://openapi.alipay.com/gateway.do');
    assert.equal(options.redirect,'error');
    assert.equal(options.method,'POST');
    assert.deepEqual(readAliForm(options.body),{method:'alipay.trade.query',data:{out_trade_no:order.id}});
    for(const bad of [{trade_status:'UNKNOWN'}, {trade_no:''}, {trans_currency:'USD'}, {seller_id:'2088000000000000'},
      {out_trade_no:'foreign'}, {amount:'199',total_amount:'198.99'}, {total_amount:'199.001'}, {app_id:'other'},
      {passback_params:null}, {passback_params:'other'}]) {
      response = {...tx,...bad};
      await assert.rejects(verifyPayment(current,ali,{paid:true,...tx}),mismatch);
    }
    response = {code:'40004',sub_code:'ACQ.TRADE_NOT_EXIST'};
    assert.deepEqual(await verifyPayment(current,ali),{paid:false});
    response = {...tx,trade_status:'WAIT_BUYER_PAY'};
    assert.deepEqual(await verifyPayment(current,ali,{paid:true}),{paid:false});
    response = {...tx,trade_status:'TRADE_CLOSED'};
    assert.deepEqual(await verifyPayment(current,ali),{paid:false,closed:true});
    corrupt = true;
    await assert.rejects(verifyPayment(current,ali),mismatch);
    corrupt = false;
  }
  assert.equal(readAliForm((await createPayment({...order,amountCents:1},ali)).orderInfo).data.total_amount,'0.01');
});

test('WeChat Pay API v3 signs both prepay and APP, checks response headers and transaction',async t=>{
  const calls = [];
  let response, stale = false, badKey = false, unsigned = false;
  t.mock.method(globalThis,'fetch',(url,options)=>{
    calls.push({url,options});
    const body = JSON.stringify(response);
    const time = String(Math.floor(Date.now()/1000) - (stale ? 400 : 0));
    return new Response(body,{headers:{'Wechatpay-Serial':badKey?'unknown':wx.publicKeyId,
      'Wechatpay-Timestamp':time,'Wechatpay-Nonce':'test-value',
      'Wechatpay-Signature':unsigned?'':rsa([time,'test-value',body,''].join('\n'))}});
  });
  function assertRequest(path,method) {
    const {url,options} = calls.at(-1);
    assert.equal(url,'https://api.mch.weixin.qq.com'+path);
    assert.equal(options.method,method);
    assert.equal(options.redirect,'error');
    const fields = Object.fromEntries([...options.headers.Authorization.matchAll(/(\w+)="([^"]+)"/g)].map(([,k,v])=>[k,v]));
    assert.equal(fields.mchid,wx.mchId);
    assert.equal(fields.serial_no,wx.serialNo);
    const bytes = [method,path,fields.timestamp,fields.nonce_str,options.body||'',''].join('\n');
    assert(verify('sha256',Buffer.from(bytes),admin.publicKey,Buffer.from(fields.signature,'base64')));
  }
  for (const platform of ['web','android']) {
    const current = {...order,channel:'wechat',platform};
    const app = platform === 'android';
    response = app ? {prepay_id:'wx102030405'} : {code_url:'weixin://wxpay/bizpayurl?pr=wX1234'};
    const payload = await createPayment(current,wx);
    assertRequest('/v3/pay/transactions/'+(app?'app':'native'),'POST');
    const create = JSON.parse(calls.at(-1).options.body);
    assert.equal(create.out_trade_no,order.id);
    assert.equal(create.scene_info,undefined);
    assert.deepEqual(create.amount,{currency:'CNY',total:19900});
    if (app) {
      const bytes = [wx.appId,payload.timeStamp,payload.nonceStr,response.prepay_id,''].join('\n');
      assert(verify('sha256',Buffer.from(bytes),admin.publicKey,Buffer.from(payload.sign,'base64')));
      assert.equal(payload.partnerId,wx.mchId);
      assert.equal(payload.packageValue,'Sign=WXPay');
    } else {
      assert.equal(payload.codeUrl,response.code_url);
      response = {code_url:'https://example.invalid/'};
      await assert.rejects(createPayment(current,wx),mismatch);
    }
    const tx = {out_trade_no:order.id,appid:wx.appId,mchid:wx.mchId,trade_state:'SUCCESS',trade_type:app?'APP':'NATIVE',
      transaction_id:'432123456780000',amount:{currency:'CNY',total:19900}};
    response = tx;
    assert.deepEqual(await verifyPayment(current,wx),accepted(tx.transaction_id));
    assertRequest('/v3/pay/transactions/out-trade-no/'+order.id+'?mchid='+wx.mchId,'GET');
    for (const bad of [{amount:{total:19900,currency:'USD'}},{amount:{total:19899,currency:'CNY'}},{trade_type:'OTHER'},{trade_type:'MWEB'},
      {transaction_id:null},{appid:null},{mchid:'11111'},{out_trade_no:'foreign'}, {trade_state:'REFUND'}]) {
      response = {...tx,...bad};
      await assert.rejects(verifyPayment(current,wx,{paid:true,...tx}),mismatch);
    }
    response = {...tx,trade_state:'NOTPAY'};
    assert.deepEqual(await verifyPayment(current,wx),{paid:false});
    response = {...tx,trade_state:'CLOSED'};
    assert.deepEqual(await verifyPayment(current,wx),{paid:false,closed:true});
    response = tx;
    stale = true;
    await assert.rejects(verifyPayment(current,wx),{status:424,message:/WX-KEY/});
    stale = false;
    badKey = true;
    await assert.rejects(verifyPayment(current,wx),{status:424,message:/WX-KEY/});
    badKey = false;
    unsigned = true;
    await assert.rejects(verifyPayment(current,wx),{status:424,message:/WX-KEY/});
    unsigned = false;
  }
});

test('H5 prepay uses the cashier device, signs the Wap scene and only returns the original WeChat link',async t=>{
  const current = {...order,platform:'web',channel:'wechat',wechatH5:true};
  const base = 'https://wx.tenpay.com/cgi-bin/mmpayweb-bin/checkmweb';
  const link = base+'?prepay_id=wx123&ct=1788231340&sign=x%2Byz+/==&package=123';
  let h5_url = link;
  const calls = t.mock.method(globalThis,'fetch',(url,{method,body,headers})=>{
    assert.equal(url,'https://api.mch.weixin.qq.com/v3/pay/transactions/h5');
    assert.equal(method,'POST');
    const fields = Object.fromEntries([...headers.Authorization.matchAll(/(\w+)="([^"]+)"/g)].map(([,k,v])=>[k,v]));
    const bytes = [method,new URL(url).pathname,fields.timestamp,fields.nonce_str,body,''].join('\n');
    assert(verify('sha256',Buffer.from(bytes),admin.publicKey,Buffer.from(fields.signature,'base64')));
    return wxReply({h5_url});
  });
  for (const payerClientIp of [undefined,'','host','127.0.0.1','192.168.1.4','10.0.0.1','::','::1','::ffff:127.0.0.1',
    'fe80::1','2001:db8::ff%eth0','203.0.113.4,127.0.0.1',['203.0.113.4']])
    await assert.rejects(createPayment({...current,payerClientIp},wx),invalid);
  const payerClientIp = '203.0.113.4';
  for (const change of [{platform:'android'},{channel:'alipay'},{wechatH5:'true'}])
    await assert.rejects(createPayment({...current,payerClientIp,...change},wx),invalid);
  assert.equal(calls.mock.callCount(),0);
  for (const ip of [payerClientIp,'2001:db8::7']) {
    assert.deepEqual(await createPayment({...current,payerClientIp:ip},wx),{h5Url:link});
    const req = JSON.parse(calls.mock.calls.at(-1).arguments[1].body);
    assert.deepEqual(req.scene_info,{payer_client_ip:ip,h5_info:{type:'Wap'}});
    assert.equal(req.out_trade_no,current.id);
    assert.equal(req.notify_url,wx.notifyUrl);
    assert.deepEqual(req.amount,{currency:'CNY',total:current.amountCents});
    assert.equal(Date.parse(req.time_expire),Math.floor(current.expiresAt/1000)*1000);
  }
  for (h5_url of [undefined,base,link.replace('https','http'),link.replace('.com/','.com.example.invalid/'),
    link.replace('.com/','.com@invalid.example/'),link.replace('checkmweb','checkout'),link+'#foo',link+'\n',
    link+'&redirect_url=https%3A%2F%2Fexample.invalid',link+'&redirect%5furl=example'])
    await assert.rejects(createPayment({...current,payerClientIp},wx),mismatch);
});

function wxReply(data,status=200,valid=true) {
  const body = status===204?'':JSON.stringify(data), time = String(Math.floor(Date.now()/1000));
  return new Response(status===204?null:body,{status,headers:{'Wechatpay-Serial':wx.publicKeyId,
    'Wechatpay-Timestamp':time,'Wechatpay-Nonce':'wx-h5-test',
    'Wechatpay-Signature':valid?rsa([time,'wx-h5-test',body,''].join('\n')):''}});
}

test('H5 lookup binds MWEB and only retires expired absent orders after a signed lookup',async t=>{
  const current = {...order,platform:'web',channel:'wechat',wechatH5:true};
  const expired = {...current,createdAt:Date.now()-1801000,expiresAt:Date.now()-1000};
  const tx = {out_trade_no:order.id,appid:wx.appId,mchid:wx.mchId,trade_state:'SUCCESS',trade_type:'MWEB',
    transaction_id:'432123456780000',amount:{currency:'CNY',total:19900}};
  let response = tx, status = 200, valid = true;
  t.mock.method(globalThis,'fetch',(url,{method})=>{
    assert.equal(method,'GET');
    assert.equal(url,'https://api.mch.weixin.qq.com/v3/pay/transactions/out-trade-no/'+order.id+'?mchid='+wx.mchId);
    return wxReply(response,status,valid);
  });
  assert.deepEqual(await verifyPayment(current,wx),accepted(tx.transaction_id));
  assert.deepEqual(await verifyPayment(expired,wx),accepted(tx.transaction_id));
  for (const bad of [{trade_type:'APP'},{trade_type:'NATIVE'},{trade_type:undefined},{out_trade_no:'foreign'},
    {amount:{total:19901,currency:'CNY'}},{trade_state:'CLOSED',trade_type:'APP'}]) {
    response = {...tx,...bad};
    await assert.rejects(verifyPayment(current,wx,{...tx,paid:true}),mismatch);
  }
  response = {...tx,trade_state:'CLOSED'};
  assert.deepEqual(await verifyPayment(expired,wx),{paid:false,closed:true});
  for (const trade_state of ['NOTPAY','USERPAYING']) {
    response = {...tx,trade_state,trade_type:undefined};
    assert.deepEqual(await verifyPayment(expired,wx),{paid:false});
  }
  response = {code:'ORDER_NOT_EXIST'};
  await assert.rejects(verifyPayment(expired,wx),mismatch);
  status = 404;
  assert.deepEqual(await verifyPayment(current,wx),{paid:false});
  assert.deepEqual(await verifyPayment(expired,wx),{paid:false,closed:true});
  assert.deepEqual(await verifyPayment({...expired,wechatH5:false},wx),{paid:false,closed:true});
  assert.deepEqual(await verifyPayment({...expired,wechatH5:false,platform:'android'},wx),{paid:false,closed:true});
  valid = false;
  await assert.rejects(verifyPayment(expired,wx),{status:424,message:/WX-KEY/});
  valid = true;
  response = {code:'OTHER'};
  await assert.rejects(verifyPayment(expired,wx),{status:424});
});

test('payment errors never reveal platform bodies or credentials and reject oversized responses',async t=>{
  let response;
  t.mock.method(globalThis,'fetch',()=>response());
  for (response of [()=>new Response('secret upstream body',{status:500}),()=>{throw new Error('secret value')},
    ()=>new Response('secret'.repeat(50000))]) {
    await assert.rejects(verifyPayment(order,ali),e=>!e.message.includes('secret') && [422,503].includes(e.status));
  }
});

// Throwaway fixtures generated for this process. Only these tests invoke openssl.
// No test key, trust override, endpoint override, or signing material ships in the hub.
function testChain(apple, badPurpose=false) {
  const cwd = mkdtempSync(join(tmpdir(),'biin-iap-'));
  const run = (...args) => execFileSync('openssl',args,{cwd,stdio:['ignore','pipe','pipe']});
  const save = (name,text)=>writeFileSync(join(cwd,name),text,{mode:0o600});
  const read = name=>readFileSync(join(cwd,name),'utf8');
  try {
    const rootName = apple?'Apple Root CA - G3':'Huawei CBG Root CA G2';
    save('root.key',keyPair(true).privateKey);
    run('req','-new','-x509','-days','1','-subj','/CN='+rootName,'-key','root.key','-out','root.pem',
      '-addext','basicConstraints=critical,CA:TRUE','-addext','keyUsage=keyCertSign');
    function issue(name,parent,extensions) {
      save(name+'.key',keyPair(true).privateKey);
      save('extensions.cnf',extensions);
      run('req','-new','-subj','/CN='+name,'-key',name+'.key','-out',name+'.csr');
      run('x509','-req','-days','1','-in',name+'.csr','-CA',parent+'.pem','-CAkey',parent+'.key',
        '-CAcreateserial','-out',name+'.pem','-extfile','extensions.cnf');
    }
    issue('issuer','root','basicConstraints=critical,CA:TRUE\nkeyUsage=keyCertSign\n1.2.840.113635.100.6.2.1=DER:05:00');
    const oid = badPurpose?'1.2.3.4':apple?'1.2.840.113635.100.6.11.1':'1.3.6.1.4.1.2011.2.415.1.1';
    issue('leaf','issuer','basicConstraints=critical,CA:FALSE\nkeyUsage=digitalSignature\n'+oid+'=DER:05:00');
    const x5c = ['leaf','issuer','root'].map(name=>new X509Certificate(read(name+'.pem')).raw.toString('base64'));
    const key = read('leaf.key');
    return {rootCert:read('root.pem'), jws(tx, changes={}) {
      const bytes = encode({alg:'ES256',x5c,...changes})+'.'+encode(tx);
      return bytes+'.'+sign('sha256',Buffer.from(bytes),{key,dsaEncoding:'ieee-p1363'}).toString('base64url');
    }};
  } finally { rmSync(cwd,{recursive:true,force:true}) }
}

for (const apple of [true,false]) {
  test((apple?'StoreKit 2':'HarmonyOS IAP Kit')+' checks order binding, product, signed price, issuer and certificate purpose', async t=>{
    const chain = testChain(apple);
    const config = {privateKey:developer.privateKey,rootCert:chain.rootCert,
      issuerId:'12345678-1000-4000-beef-123456789abc',keyId:'FAKEKEY123',
      ...(apple?{bundleId:'com.example.biin'}:{appId:'010001234'})};
    const current = {...order,channel:apple?'apple':'huawei',platform:apple?'ios':'harmony',productId:'biin.membership.year'};
    const proof = apple?{transactionId:'999988887777'}:{purchaseOrderId:'order.111.222',purchaseToken:'token.111.222'};
    let receipt, responseCode = '0';
    const calls = [];
    t.mock.method(globalThis,'fetch',(url,options)=>{
      calls.push({url,options});
      return Response.json(apple?{signedTransactionInfo:receipt}:{responseCode,jwsPurchaseOrder:receipt});
    });
    const prepare = await createPayment(current,config);
    assert.equal(prepare.productId,current.productId);
    if (apple) assert.equal(prepare.appAccountToken,'c3456789-abcd-ef01-2345-6789abcdef01');
    else assert.equal(prepare.developerPayload,current.id);
    await assert.rejects(verifyPayment(current,config,{paid:true}),invalid);
    assert.equal(calls.length,0);
    const tx = {currency:'CNY',quantity:1,...proof,...prepare,...(apple?{
      price:current.amountCents*10,purchaseDate:Date.now(),bundleId:config.bundleId,
      type:'Non-Renewing Subscription',environment:'Production',inAppOwnershipType:'PURCHASED'
    }:{
      price:current.amountCents,purchaseTime:Date.now(),applicationId:config.appId,productType:'3',environment:'NORMAL'
    })};
    receipt = chain.jws(tx);
    assert.deepEqual(await verifyPayment(current,config,proof),accepted(proof.transactionId||proof.purchaseOrderId));
    const {url,options} = calls.at(-1);
    const [header,payload,signature] = options.headers.Authorization.slice(7).split('.');
    assert(verify('sha256',Buffer.from(header+'.'+payload),{key:developer.publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(signature,'base64url')));
    assert.equal(token(header).kid,config.keyId);
    const claims = token(payload);
    assert.equal(claims.iss,config.issuerId);
    assert.equal(claims.exp-claims.iat,300);
    if (apple) {
      assert.equal(url,'https://api.storekit.apple.com/inApps/v1/transactions/'+proof.transactionId);
      assert.equal(claims.bid,config.bundleId);
      assert.equal(claims.aud,'appstoreconnect-v1');
    } else {
      assert.equal(url,'https://iap.cloud.huawei.com/order/harmony/v1/application/order/status/query');
      assert.equal(claims.aid,config.appId);
      assert.equal(claims.aud,'iap-v1');
      assert.equal(claims.digest,createHash('sha256').update(options.body).digest('hex'));
      assert.deepEqual(JSON.parse(options.body),proof);
      responseCode = '100';
      await assert.rejects(verifyPayment(current,config,proof),mismatch);
      responseCode = '0';
    }
    const credits = {...current,kind:'credits'};
    await assert.rejects(verifyPayment(credits,config,proof),mismatch);
    receipt=chain.jws({...tx,...(apple?{type:'Consumable'}:{productType:'0'})});
    assert.deepEqual(await verifyPayment(credits,config,proof),accepted(proof.transactionId||proof.purchaseOrderId));
    await assert.rejects(verifyPayment(current,config,proof),mismatch);
    receipt=chain.jws(tx);
    const sandbox = {...tx, environment:apple?'Sandbox':'SANDBOX'};
    assert.equal((await review.createPayment(current,config)).sandbox,true);
    // Even an authentic production receipt is invalid on the review hub.
    await assert.rejects(review.verifyPayment(current,config,proof),mismatch);
    receipt = chain.jws(sandbox);
    assert.deepEqual(await review.verifyPayment(current,config,proof),accepted(proof.transactionId||proof.purchaseOrderId));
    assert.equal(calls.at(-1).url,apple?'https://api.storekit-sandbox.apple.com/inApps/v1/transactions/'+proof.transactionId:url);
    const count = calls.length;
    await assert.rejects(verifyPayment({...current,sandbox:true},{...config,sandbox:true},{...proof,sandbox:true}),mismatch);
    assert.equal(calls.at(-1).url,url);
    assert.equal(calls.length,count+1);
    const channelSpecific = apple?
      [{appAccountToken:null},{transactionId:'other'},{revocationDate:Date.now()},{revocationReason:0},{purchaseDate:1},
        {type:'Consumable'},{bundleId:'other'},{inAppOwnershipType:'FAMILY_SHARED'}]:
      [{purchaseTime:1},{purchaseOrderId:null},{purchaseToken:'other'},{purchaseState:2},{revocationTime:Date.now()},
        {purchaseOrderRevocationReasonCode:'0'},{developerPayload:null},{applicationId:'other'},{productType:'2'}];
    for (const bad of [...channelSpecific,{environment:'SANDBOX'},{currency:'USD'},{quantity:2},{price:null},{price:tx.price-1},{productId:'wrong'}]) {
      receipt = chain.jws({...tx,...bad});
      await assert.rejects(verifyPayment(current,config,proof),mismatch);
    }
    const [h,p,s] = chain.jws(tx).split('.');
    receipt = h+'.'+p+'.'+(s[0]==='a'?'b':'a')+s.slice(1);
    await assert.rejects(verifyPayment(current,config,proof),mismatch);
    receipt = chain.jws(tx,{alg:'none'});
    await assert.rejects(verifyPayment(current,config,proof),mismatch);
    const wrong = testChain(apple,true);
    receipt = wrong.jws(tx);
    await assert.rejects(verifyPayment(current,config,proof),mismatch);
    await assert.rejects(verifyPayment(current,{...config,rootCert:wrong.rootCert},proof),mismatch);
  });
}

test('过期微信先查后关再查，支付竞态、未签名、未确认和支付中均不能触发重新下单',async t=>{
 const current={...order,channel:'wechat',createdAt:Date.now()-1801000,expiresAt:Date.now()-1000};
 const paths=[],tx={appid:wx.appId,mchid:wx.mchId,trade_type:'APP',out_trade_no:order.id,trade_state:'NOTPAY',amount:{currency:'CNY',total:19900}};
 let queue=[];
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  paths.push(options.method);
  if(options.method==='POST'){
   assert.equal(url,'https://api.mch.weixin.qq.com/v3/pay/transactions/out-trade-no/'+order.id+'/close');
   assert.deepEqual(JSON.parse(options.body),{mchid:wx.mchId});
  }
  return wxReply(...queue.shift());
 });
 const invoke=async responses=>{
  queue=responses;paths.length=0;
  return verifyPayment(current,wx,{},()=>true);
 };
 const ok=[null,204],closed=[{...tx,trade_state:'CLOSED'}];
 assert.deepEqual(await invoke([[tx],ok,closed]),{paid:false,closed:true});
 assert.deepEqual(paths,['GET','POST','GET']);
 const success=[{...tx,trade_state:'SUCCESS',transaction_id:'800001'}];
 for(const ack of [ok,[{code:'ORDERPAID'},400]]){
  assert.deepEqual(await invoke([[tx],ack,success]),accepted('800001'));
  assert.deepEqual(paths,['GET','POST','GET']);
 }
 assert.deepEqual(await invoke([[{...tx,trade_state:'USERPAYING'}]]),{paid:false});
 assert.deepEqual(paths,['GET']);
 assert.deepEqual(await invoke([[tx],ok,[tx]]),{paid:false});
 await assert.rejects(invoke([[tx],[null,204,false],closed]),{status:424,message:/WX-KEY/});
 assert.deepEqual(paths,['GET','POST']);
 await assert.rejects(invoke([[tx],ok,[{code:'ORDER_NOT_EXIST'},404]]),mismatch);
 await assert.rejects(invoke([[{...tx,trade_type:'NATIVE'}],ok,closed]),mismatch);
 assert.deepEqual(paths,['GET']);
 queue=[[tx]];paths.length=0;
 assert.deepEqual(await verifyPayment(current,wx,{canClose:true}),{paid:false});
 assert.deepEqual(paths,['GET']);
});

test('微信拒单返回可操作的固定提示且没有第三方原文、订单号或密钥',async t=>{
 const current={...order,channel:'wechat'};
 let response;
 t.mock.method(globalThis,'fetch',()=>response());
 for(const [code,status,hint] of [['SIGN_ERROR',401,'SIGN'],['NO_AUTH',403,'AUTH'],['APPID_MCHID_NOT_MATCH',400,'BIND'],
   ['INVALID_REQUEST',400,'PARAM'],['ORDERPAID',400,'ORDER'],['SYSTEM_ERROR',500,'NET'],['unknown',400,'NET']]){
  response=()=>new Response(JSON.stringify({code,message:'private response '+order.id}),{status});
  for(const invoke of [createPayment,verifyPayment])await assert.rejects(invoke(current,wx),e=>
   e.status===424&&e.message.endsWith('[WX-'+hint+']')&&!e.message.includes('private')&&!e.message.includes(order.id));
 }
 response=()=>{throw Error('private response')};
 await assert.rejects(createPayment(current,wx),{status:424,message:/WX-NET/});
 response=()=>new Response(JSON.stringify({code:'ORDER_NOT_EXIST'}),{status:404});
 await assert.rejects(verifyPayment({...current,expiresAt:Date.now()-1000},wx),{status:424,message:/WX-KEY/});
});

test('主动取消微信订单先查后关再查，支付中不关，查到成功以支付为准',async t=>{
 const tx={out_trade_no:order.id,appid:wx.appId,mchid:wx.mchId,trade_type:'APP',
  amount:{total:order.amountCents,currency:'CNY'},transaction_id:'17000001'};
 let state='NOTPAY',final='CLOSED',closes=0;
 t.mock.method(globalThis,'fetch',(url,options)=>{
  if(url.endsWith('/close')){
   assert.equal(options.method,'POST');
   assert.equal(state,'NOTPAY');closes++;state=final;
   return wxReply({},204);
  }
  return wxReply({...tx,trade_state:state});
 });
 const query=(requested=true,allow=true)=>verifyPayment({...order,channel:'wechat'},wx,{cancelRequested:true},()=>allow,requested);
 assert.deepEqual(await query(false),{paid:false});
 assert.deepEqual(await query(true,false),{paid:false});
 state='USERPAYING';
 assert.deepEqual(await query(),{paid:false});
 assert.equal(closes,0);
 state='NOTPAY';
 assert.deepEqual(await query(),{paid:false,closed:true});
 state='NOTPAY';final='SUCCESS';
 assert.deepEqual(await query(),accepted(tx.transaction_id));
 assert.equal(closes,2);
});

test('支付宝签名链接尚可用时查无交易不释放，等待买家付款时验签关闭并复查',async t=>{
 let state='missing',closes=0;
 t.mock.method(globalThis,'fetch',(url,{body})=>{
   const {method,data}=readAliForm(body);
   assert.equal(data.out_trade_no,order.id);
   const response={out_trade_no:order.id,code:'10000',total_amount:'199.00'};
   if(method==='alipay.trade.close'){
     closes++;
     state='TRADE_CLOSED';
   }else if(state==='missing'){
     Object.assign(response,{code:'40004',sub_code:'ACQ.TRADE_NOT_EXIST'});
   }else response.trade_status=state;
   const object=JSON.stringify(response);
   return new Response(JSON.stringify({[method.replaceAll('.','_')+'_response']:response,sign:rsa(object)}));
 });
 const check=()=>verifyPayment(order,ali,{},()=>true,true);
 assert.deepEqual(await check(),{paid:false});
 state='WAIT_BUYER_PAY';
 assert.deepEqual(await check(),{paid:false,closed:true});
 assert.equal(closes,1);
});
