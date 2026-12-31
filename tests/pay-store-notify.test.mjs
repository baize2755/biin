import assert from 'node:assert/strict';
import {test} from 'node:test';
import {execFileSync} from 'node:child_process';
import {generateKeyPairSync, sign, X509Certificate} from 'node:crypto';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseStoreNotification} from '../network/pay-store-notify.mjs';
import {verifyPayment} from '../network/payment-gateways.mjs';

const sandbox = process.env.BIIN_STORE_SANDBOX === '1';
const invalid = {status:400};
const headers = {'content-type':'application/json; charset=UTF-8'};
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const request = (value, sandboxMode = sandbox) => ({headers,raw:Buffer.from(JSON.stringify(value)),sandbox:sandboxMode});
const orderId = 'c3456789abcdef0123456789abcdef01';
const order = {id:orderId,amountCents:19900,createdAt:Date.now()-1000,productId:'test.membership.year'};
const developerKey = generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey.export({format:'pem',type:'pkcs8'});

// Per-run synthetic trust anchors, issuer and leaf. Nothing is installed or retained.
function signer(apple) {
  const cwd = mkdtempSync(join(tmpdir(),'biin-notice-'));
  const openssl = (...args) => execFileSync('openssl',args,{cwd,stdio:['ignore','pipe','pipe']});
  const read = name => readFileSync(join(cwd,name),'utf8');
  const key = ['-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-nodes'];
  try {
    const cn = apple ? 'Apple Root CA - G3' : 'Huawei CBG Root CA G2';
    openssl('req','-new','-x509',...key,'-days','1','-subj','/CN='+cn,'-keyout','root.key','-out','root.pem',
      '-addext','basicConstraints=critical,CA:TRUE','-addext','keyUsage=keyCertSign');
    function issue(name,parent,extensions) {
      openssl('req','-new',...key,'-subj','/CN='+name,'-keyout',name+'.key','-out',name+'.csr');
      writeFileSync(join(cwd,'ext.cnf'),extensions);
      openssl('x509','-req','-days','1','-CA',parent+'.pem','-CAkey',parent+'.key','-CAcreateserial',
        '-in',name+'.csr','-out',name+'.pem','-extfile','ext.cnf');
    }
    issue('issuer','root','basicConstraints=critical,CA:TRUE\nkeyUsage=keyCertSign\n1.2.840.113635.100.6.2.1=DER:05:00');
    const oid = apple ? '1.2.840.113635.100.6.11.1' : '1.3.6.1.4.1.2011.2.415.1.1';
    issue('leaf','issuer','basicConstraints=critical,CA:FALSE\nkeyUsage=digitalSignature\n'+oid+'=DER:05:00');
    const x5c = ['leaf','issuer','root'].map(name=>new X509Certificate(read(name+'.pem')).raw.toString('base64'));
    const leaf = read('leaf.key');
    const config = {privateKey:developerKey,rootCert:read('root.pem'),issuerId:'12345678-1000-4000-beef-123456789abc',
      keyId:'FAKEKEY123',...(apple ? {bundleId:'com.example.biin',appAppleId:'1234567890'} : {appId:'101234567'})};
    return {config,jws(payload,extra={}) {
      const bytes = encode({alg:'ES256',typ:'JWT',x5c,...extra})+'.'+encode(payload);
      return bytes+'.'+sign('sha256',Buffer.from(bytes),{key:leaf,dsaEncoding:'ieee-p1363'}).toString('base64url');
    }};
  } finally { rmSync(cwd,{recursive:true,force:true}) }
}

function corrupt(jws) {
  const [header,payload,signature] = jws.split('.');
  return [header,payload,(signature[0] === 'a' ? 'b' : 'a')+signature.slice(1)].join('.');
}

const apple = signer(true), huawei = signer(false);
const appleEventId = '02837ff0-2153-4969-a266-4cf36d017cc6';
const appleTx = {transactionId:'1000234567',appAccountToken:'C3456789-ABCD-EF01-2345-6789ABCDEF01',
  type:'Non-Renewing Subscription',inAppOwnershipType:'PURCHASED',productId:order.productId,
  bundleId:apple.config.bundleId,price:199000,currency:'CNY',quantity:1,purchaseDate:Date.now()};
function appleNotice(mode,fields={},tx={},app={}) {
  const environment = mode ? 'Sandbox' : 'Production';
  const data = {bundleId:apple.config.bundleId,environment,...(!mode && {appAppleId:1234567890}),
    ...(tx && {signedTransactionInfo:apple.jws({...appleTx,environment,...tx})}),...app};
  return {version:'2.0',notificationUUID:appleEventId,notificationType:'ONE_TIME_CHARGE',
    signedDate:Date.now(),data,...fields};
}
const parseApple = (notice,mode=sandbox,config=apple.config) =>
  parseStoreNotification('apple',config,request({signedPayload:apple.jws(notice)},mode));

test('Apple checks both JWSs, normalizes milliunits and returns a usable transaction locator', async t=>{
  const calls = t.mock.method(globalThis,'fetch',()=>Response.json({
    signedTransactionInfo:apple.jws({...appleTx,environment:sandbox?'Sandbox':'Production'})
  }));
  const proof = {transactionId:appleTx.transactionId};
  const expected = {event:'paid',eventId:appleEventId,orderId,transactionId:appleTx.transactionId,amountCents:19900,proof};
  for (const mode of [false,true]) {
    const notice = appleNotice(mode,{signedDate:Date.now()-3*86400000});
    assert.deepEqual(await parseApple(notice,mode),expected);
    assert.deepEqual(await parseApple(notice,mode,{...apple.config,appAppleId:''}),expected);
    assert.deepEqual(await parseApple(appleNotice(mode,{}, {type:'Consumable'}),mode),expected);
    assert.equal((await parseApple(appleNotice(mode,{notificationType:'TEST'},null),mode)).event,'test');
    await assert.rejects(parseApple(notice,!mode),invalid);
  }
  for (const type of ['CONSUMPTION_REQUEST','REFUND_DECLINED','REFUND_REVERSED','REVOKE','FUTURE']) {
    assert.equal((await parseApple(appleNotice(sandbox,{notificationType:type},null))).event,'ignore');
  }
  const parsed = await parseApple(appleNotice(sandbox));
  assert.equal(calls.mock.callCount(),0);
  assert.deepEqual(await verifyPayment({...order,channel:'apple',platform:'ios'},apple.config,parsed.proof),
    {paid:true,...proof,amountCents:19900});
  assert.equal(calls.mock.callCount(),1);
});

test('Apple flags actual refunds for review without estimating a partial refund', async ()=>{
  const refund = tx=>parseApple(appleNotice(sandbox,{notificationType:'REFUND'},tx));
  const revoked = {revocationDate:Date.now(),revocationReason:0};
  const expected = {event:'refund',eventId:appleEventId,orderId,transactionId:appleTx.transactionId,amountCents:19900};
  assert.deepEqual(await refund({...revoked,revocationType:'REFUND_FULL',revocationPercentage:100000}),
    {...expected,refundCents:19900});
  assert.deepEqual(await refund({...revoked,revocationType:'REFUND_PRORATED',revocationPercentage:45678}),expected);
  assert.deepEqual(await refund(revoked),expected);
  await assert.rejects(refund({}),invalid);
});

test('Apple rejects signature, app, environment, transaction and price mismatches', async ()=>{
  const notice = appleNotice(false);
  for (const signedPayload of [corrupt(apple.jws(notice)),apple.jws(notice,{alg:'none'}),huawei.jws(notice)]) {
    await assert.rejects(parseStoreNotification('apple',apple.config,request({signedPayload},false)),invalid);
  }
  for (const changes of [{appAppleId:1234},{appAppleId:undefined},{bundleId:'com.example.other'},
    {signedTransactionInfo:corrupt(notice.data.signedTransactionInfo)},{signedTransactionInfo:undefined}]) {
    await assert.rejects(parseApple(appleNotice(false,{}, {},changes),false),invalid);
  }
  for (const fields of [{version:'1.0'},{notificationUUID:null},{signedDate:Date.now()+3600000}]) {
    await assert.rejects(parseApple(appleNotice(false,fields),false),invalid);
  }
  for (const tx of [{appAccountToken:orderId},{transactionId:'not-an-id'},{bundleId:'wrong'},{environment:'Sandbox'},
    {revocationReason:0},{revocationDate:Date.now()},{revocationPercentage:0},{revocationType:'REFUND_FULL'},
    {inAppOwnershipType:'FAMILY_SHARED'},{price:199001},{price:0},{price:'199000'},{currency:'USD'},{quantity:2}]) {
    await assert.rejects(parseApple(appleNotice(false,{},tx),false),invalid);
  }
});

const proof = {purchaseOrderId:'test.order.101',purchaseToken:'test.token.101'};
const eventId = 'a1b2c3d4'.repeat(8);
const environment = sandbox ? 'SANDBOX' : 'NORMAL';
const meta = {...proof,applicationId:huawei.config.appId,environment,type:3,packageName:'com.example.harmony'};
const huaweiTx = {...proof,applicationId:huawei.config.appId,environment,developerPayload:orderId,price:19900,
  currency:'CNY',productType:'3',productId:order.productId,purchaseTime:Date.now()};
const huaweiNotice = (fields={},metadata={}) => ({notificationRequestId:eventId,notificationVersion:'v3',
  notificationType:'DID_NEW_TRANSACTION',notificationSubtype:'INITIAL_BUY',signedTime:Date.now(),
  notificationMetaData:{...meta,...metadata},...fields});
const parseHuawei = (notice,mode=sandbox) => parseStoreNotification('huawei',huawei.config,
  request({jwsNotification:huawei.jws(notice)},mode));
const purchase = {event:'paid',eventId,orderId,transactionId:proof.purchaseOrderId,amountCents:19900,proof};
const refund = {event:'refund',eventId,orderId,transactionId:proof.purchaseOrderId,amountCents:19900};

test('Huawei v3 uses signed query bindings and never takes developerPayload or amount from metadata',async t=>{
  let tx = huaweiTx;
  const calls = t.mock.method(globalThis,'fetch',()=>Response.json({responseCode:'0',jwsPurchaseOrder:huawei.jws(tx)}));
  const notice = huaweiNotice({signedTime:Date.now()-86400000},{developerPayload:'a'.repeat(32),price:1});
  const parsed = await parseHuawei(notice);
  assert.deepEqual(parsed,purchase);
  assert.deepEqual(await parseHuawei(notice),purchase);
  assert.equal(calls.mock.callCount(),2);
  const [url,options] = calls.mock.calls[0].arguments;
  assert.equal(url,'https://iap.cloud.huawei.com/order/harmony/v1/application/order/status/query');
  assert.deepEqual(JSON.parse(options.body),proof);
  assert.deepEqual(await verifyPayment({...order,channel:'huawei',platform:'harmony'},huawei.config,parsed.proof),
    {paid:true,transactionId:proof.purchaseOrderId,amountCents:19900});
  tx = {...huaweiTx,productType:'0'};
  assert.deepEqual(await parseHuawei(huaweiNotice({}, {type:0})),purchase);
  tx = {...huaweiTx,purchaseOrderRevocationReasonCode:'0',revocationTime:Date.now()};
  assert.deepEqual(await parseHuawei(huaweiNotice({notificationType:'REVOKE',notificationSubtype:'REFUND_TRANSACTION'})),refund);
  assert.deepEqual(await parseHuawei(notice),refund);
});

test('Huawei rejects untrusted notifications before any outbound query, TEST and ignored events do not grant',async t=>{
  const calls = t.mock.method(globalThis,'fetch',()=>assert.fail('Unexpected outbound request'));
  const testNotice = huaweiNotice({notificationType:'TEST',notificationSubtype:undefined},
    {environment:'NORMAL',type:0,packageName:'testPackageName'});
  assert.deepEqual(await parseHuawei(testNotice,false),{event:'test',eventId,orderId:'',transactionId:''});
  await assert.rejects(parseHuawei(testNotice,true),invalid);
  for (const notice of [huaweiNotice({notificationType:'FUTURE'}),huaweiNotice({notificationSubtype:'DID_RENEW'}),
    huaweiNotice({}, {type:2}),huaweiNotice({notificationType:'REVOKE',notificationSubtype:'UNKNOWN'})]) {
    assert.deepEqual(await parseHuawei(notice),{event:'ignore',eventId,orderId:'',transactionId:''});
  }
  for (const jwsNotification of [corrupt(huawei.jws(huaweiNotice())),apple.jws(huaweiNotice()),
    huawei.jws(huaweiNotice(),{alg:'none'})]) {
    await assert.rejects(parseStoreNotification('huawei',huawei.config,request({jwsNotification})),invalid);
  }
  for (const fields of [{notificationVersion:'v2'},{notificationRequestId:''},{signedTime:Date.now()+3600000}]) {
    await assert.rejects(parseHuawei(huaweiNotice(fields)),invalid);
  }
  for (const metadata of [{applicationId:'other'},{environment:'UNKNOWN'},{type:'3'},
    {purchaseOrderId:'bad id'},{purchaseToken:'x'.repeat(257)},{purchaseToken:undefined}]) {
    await assert.rejects(parseHuawei(huaweiNotice({},metadata)),invalid);
  }
  await assert.rejects(parseHuawei(huaweiNotice(),!sandbox),invalid);
  assert.equal(calls.mock.callCount(),0);
});

test('Huawei query failures are retryable, signed orders cannot cross bindings and unsupported values cannot grant',async t=>{
  let response;
  t.mock.method(globalThis,'fetch',()=>response());
  const parsed = ()=>parseHuawei(huaweiNotice());
  const retry = error=>error.status===503 && !error.message.includes('secret') && !error.message.includes(proof.purchaseToken);
  for (response of [()=>{throw new Error('secret')},()=>new Response('secret',{status:503}),
    ()=>Response.json({responseCode:'1'}),()=>Response.json({responseCode:'0',jwsPurchaseOrder:corrupt(huawei.jws(huaweiTx))})]) {
    await assert.rejects(parsed(),retry);
  }
  for (const tx of [{applicationId:'other'},{purchaseOrderId:'other'},{purchaseToken:'other'},
    {environment:sandbox?'NORMAL':'SANDBOX'},{developerPayload:'invalid'},{price:0},{price:'19900'},
    {currency:'USD'},{quantity:2},{productType:'0'},{purchaseState:2}]) {
    response = ()=>Response.json({responseCode:'0',jwsPurchaseOrder:huawei.jws({...huaweiTx,...tx})});
    await assert.rejects(parsed(),e=>[400,503].includes(e.status));
  }
});

test('Store ingress rejects malformed, oversized or non-JSON requests without disclosing payloads',async ()=>{
  for (const options of [{headers,raw:Buffer.from('secret')},{headers,raw:Buffer.alloc(256*1024+1)},
    {headers,raw:Buffer.from([0xff])},request({signedPayload:'secret'}),{...request({}),headers:{'content-type':'text/plain'}},
    {...request({}),sandbox:'1'}]) {
    await assert.rejects(parseStoreNotification('apple',apple.config,options),e=>e.status===400 && !e.message.includes('secret'));
  }
  await assert.rejects(parseStoreNotification('other',huawei.config,request({})),invalid);
});
