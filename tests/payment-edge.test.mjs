import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import https from 'node:https';
import http from 'node:http';
import {once} from 'node:events';
import {execFileSync} from 'node:child_process';
import {createEdge,permitted} from '../deploy/cloud/front.mjs';

const website=new URL('https://biin.work'),hub=new URL('https://hub-biin.bzhome.site:9443');
const admin=new URL('https://admin.example.test:9443');
const route=channel=>'/payments/'+channel+'/notify';
const checkout='/payments/wechat/checkout/';
const channels=['wechat','alipay','apple','huawei'];
const type=channel=>channel==='alipay'?'application/x-www-form-urlencoded;charset=utf-8':'application/json; charset=UTF-8';

test('Only four exact payment notification routes are available on the hub and the primary website',()=>{
 for(const domain of [hub,website]){
  const check=(url,method='POST',headers={})=>permitted({url,method,headers:{host:domain.host,'content-type':type('wechat'),...headers}},domain,domain===hub);
  for(const channel of channels){
   const p=route(channel);
   assert.equal(check(p,'POST',{'content-type':type(channel)}),0);
   for(const method of ['GET','HEAD','PATCH','DELETE','OPTIONS'])assert.notEqual(check(p,method),0);
   for(const header of ['cookie','origin','authorization','proxy-authorization'])assert.equal(check(p,'POST',{[header]:'test'}),403);
   for(const bad of [p+'/',p+'?a=b',p+'/../notify',p+'/../../ledger',p.replace('notify','%6Eotify'),
    p.replace('payments/','payments//'),p.toUpperCase(),'/payments/nonexistent/notify'])
    assert.notEqual(check(bad),0);
   for(const bad of ['text/plain',type(channel==='alipay'?'apple':'alipay'),'application/json;charset=gbk'])
    assert.equal(check(p,'POST',{'content-type':bad}),415);
  }
  assert.equal(check(route('apple'),'POST',{'content-length':'262145'}),413);
  assert.equal(check(route('apple'),'POST',{'content-encoding':'gzip'}),415);
 }
 for(const host of ['www.biin.work','biin.work:8443','other.example.test'])
  assert.notEqual(permitted({url:route('wechat'),method:'POST',headers:{host,'content-type':type('wechat')}},
    new URL('https://'+host),false),0);
});

test('WeChat checkout has its own domain, exact route, methods, payload size and trusted relay',()=>{
 const relayIP='192.0.2.15',clientIP='203.0.113.10';
 const check=({domain=website,method='GET',url=checkout,headers={},socketIP=relayIP,relay=relayIP}={})=>
  permitted({method,url,headers:{host:domain.host,'x-biin-browser-ip':clientIP,...headers},socket:{remoteAddress:socketIP}},
   domain,domain===hub,relay);
 for(const domain of [new URL('https://www.biin.work'),new URL('https://biin.work:8443'),admin])
  assert.equal(check({domain}),404);
 for(const url of [checkout+'?a=b',checkout.slice(0,-1),checkout+'prepare',checkout+'/',checkout.replace('checkout','Checkout')])
  assert.notEqual(check({url}),0);
 for(const method of ['HEAD','PUT','OPTIONS','DELETE'])assert.notEqual(check({method}),0);
 assert.equal(check({headers:{'content-length':'1'}}),400);
 assert.equal(check({domain:hub,socketIP:'::ffff:'+relayIP}),0);
 for(const relay of ['',clientIP])assert.equal(check({domain:hub,relay}),403);
 assert.equal(check({domain:hub,socketIP:clientIP,headers:{'x-real-ip':relayIP,'x-forwarded-for':relayIP}}),403);
 assert.equal(check({domain:hub,headers:{'x-biin-browser-ip':'invalid'}}),403);
});

async function edges(t,relayIP){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'biin-payment-edge-')),cwd=process.cwd();
 const servers=[];
 const listen=async server=>{
  servers.push(server);server.listen(0,'127.0.0.1');await once(server,'listening');return server.address().port;
 };
 t.after(()=>{
  for(const server of servers){server.close();server.closeAllConnections()}
  fs.rmSync(dir,{recursive:true,force:true});
 });
 execFileSync('openssl',['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-nodes','-days','1',
  '-subj','/CN=biin.work','-addext','subjectAltName=DNS:biin.work,DNS:www.biin.work,DNS:'+hub.hostname+',DNS:'+admin.hostname,
  '-keyout','tls.key','-out','tls.crt'],{cwd:dir,stdio:'ignore'});
 const ca=fs.readFileSync(path.join(dir,'tls.crt'));
 const state={responseStatus:200,trust:true};
 const received=[];
 const backend=await listen(http.createServer(async(req,res)=>{
  const parts=[];for await(const part of req)parts.push(part);
  received.push({headers:req.headers,method:req.method,path:req.url,raw:Buffer.concat(parts)});
  const channel=req.url.split('/')[2];
  res.writeHead(state.responseStatus,{'x-biin-payment-endpoint':channel,'content-type':'text/plain; charset=utf-8',
   'content-security-policy':"default-src 'none'; script-src 'nonce-demo'",
   'location':'https://example.invalid','set-cookie':'ignored=1','x-internal-test':'private'});
  res.end(state.responseStatus===200?'success':'failure');
 }));
 let ingress,relay;
 try{
  process.chdir(dir);
  ingress=createEdge({BIIN_TLS_ROLE:'hub',BAOYING_ORIGIN:hub.origin,BAOYING_ADMIN_ORIGIN:admin.origin,
   BIIN_WECHAT_H5_RELAY_IP:relayIP,BIIN_UPSTREAM_PORT:backend}).server;
  relay=createEdge({BIIN_TLS_ROLE:'workspace',BAICE_PUBLIC_ORIGIN:website.origin,BIIN_UPSTREAM_PORT:backend}).server;
 }finally{process.chdir(cwd)}
 const intakePort=await listen(ingress),relayPort=await listen(relay);
 const original=https.request.bind(https),outbound=[];
 // Only the test transport changes destination and CA, leaving SNI and Host intact.
 t.mock.method(https,'request',(opts,callback)=>{
  outbound.push(opts);
  return original({...opts,hostname:'127.0.0.1',port:intakePort,ca:state.trust?ca:[]},callback);
 });
 return {intakePort,relayPort,original,ca,outbound,received,state};
}

test('Two isolated TLS edges preserve notification bytes, strip credentials and never redirect',async t=>{
 const {intakePort,relayPort,original,ca,outbound,received,state}=await edges(t);
 const wxHeaders={'wechatpay-timestamp':'1111111111','wechatpay-signature':'sample','wechatpay-nonce':'nonce',
  'wechatpay-serial':'PUB_KEY_ID_00000000','wechatpay-signature-type':'WECHATPAY2-SHA256-RSA2048'};
 const extra={'x-internal-test':'test','x-real-ip':'192.0.2.88','x-forwarded-for':'192.0.2.44','wechatpay-extra':'bad',
  'x-biin-payment-endpoint':'not-the-endpoint','user-agent':'discard'};
 async function post(channel,{domain=website,port=relayPort,servername=domain.hostname,raw=Buffer.from('{}'),headers={},chunked=false}={}){
  const req=original({hostname:'127.0.0.1',port,servername,ca,method:'POST',agent:false,path:route(channel),
   headers:{host:domain.host,'content-type':type(channel),...wxHeaders,...extra,...headers},signal:AbortSignal.timeout(5000)});
  const pending=once(req,'response');
  if(chunked){req.write(raw.subarray(0,3));req.end(raw.subarray(3))}else req.end(raw);
  const [res]=await pending;let text='';for await(const chunk of res)text+=chunk;
  return {status:res.statusCode,headers:res.headers,text};
 }
 for(const channel of channels){
  const raw=Buffer.from(channel==='alipay'?'name=%E4%B8%AD+%26&foo=%252B':'{\r\n "text" : "支付通知" \n}\n');
  const result=await post(channel,{raw,chunked:true});
  assert.equal(result.status,200);
  assert.equal(result.text,'success');
  assert.equal(result.headers['x-biin-payment-endpoint'],channel);
  for(const k of ['location','set-cookie','x-internal-test'])assert.equal(result.headers[k],undefined);
  const upstream=outbound.at(-1),record=received.at(-1);
  assert.equal(upstream.hostname,hub.hostname);
  assert.equal(upstream.servername,hub.hostname);
  assert.equal(Number(upstream.port),9443);
  assert.equal(upstream.rejectUnauthorized,true);
  assert.equal(upstream.method,'POST');
  assert.equal(upstream.path,route(channel));
  const keep={host:hub.host,'content-type':type(channel),'content-length':raw.length,...(channel==='wechat'?wxHeaders:{})};
  assert.deepEqual(upstream.headers,keep);
  assert.deepEqual(record,{method:'POST',path:route(channel),raw,headers:{...keep,'content-length':String(raw.length),
   connection:'close','x-forwarded-proto':'https','x-real-ip':'127.0.0.1'}});
 }
 assert.equal(received.length,4);
 assert.equal((await post('apple',{domain:admin,port:intakePort})).status,404);
 assert.equal((await post('apple',{servername:'www.biin.work'})).status,421);
 assert.equal((await post('wechat',{headers:{cookie:'session=blocked'}})).status,403);
 assert.equal((await post('wechat',{domain:hub,port:intakePort,headers:{authorization:'blocked'}})).status,403);
 assert.equal((await post('wechat',{headers:{'wechatpay-serial':['a','b']}})).status,400);
 assert.equal((await post('wechat',{raw:Buffer.alloc(262145),chunked:true})).status,413);
 assert.equal(outbound.length,4);
 assert.equal(received.length,4);
 state.responseStatus=400;
 const rejected=await post('alipay');
 assert.equal(rejected.status,400);assert.equal(rejected.headers['x-biin-payment-endpoint'],'alipay');
 state.responseStatus=307;
 const redirect=await post('wechat');
 assert.equal(redirect.status,502);assert.equal(redirect.headers.location,undefined);
 state.trust=false;
 assert.equal((await post('apple')).status,502);
 assert.equal(received.length,6);
 state.trust=true;
 state.responseStatus=200;
 // Every forwarded request reaches the hub from one socket peer. Ignore spoofed IPs
 // for the counter and keep the other channels available.
 for(let i=1;i<=120;i++){
  const r=await post('huawei',{domain:hub,port:intakePort,headers:{'x-real-ip':'192.0.2.'+i}});
  assert.equal(r.status,i===120?429:200);
 }
 assert.equal((await post('apple',{domain:hub,port:intakePort})).status,200);
});

test('The two TLS edges relay only cashier data, replacing browser IP claims and discarding credentials',async t=>{
 const {relayPort,intakePort,original,ca,outbound,received,state}=await edges(t,'127.0.0.1');
 const ua='Mozilla/5.0 (iPhone) Mobile Safari';
 const headers={'user-agent':ua,cookie:'session=must-stay-local','x-real-ip':'192.0.2.18',
  'x-biin-browser-ip':'203.0.113.7','x-forwarded-for':'192.0.2.1','x-internal-test':'private',
  'wechatpay-signature':'discard',referer:'https://biin.work/ledger/'};
 async function visit({method='POST',domain=website,servername=domain.hostname,extra={},raw='{}',chunked=false}={}){
  const req=original({hostname:'127.0.0.1',port:domain===website?relayPort:intakePort,servername,ca,
   method,path:checkout,agent:false,signal:AbortSignal.timeout(5000),headers:{host:domain.host,...headers,
    ...(method==='POST'?{'content-type':'application/json',origin:website.origin}:{}),...extra}});
  const response=once(req,'response');
  if(method==='GET')req.end();
  else if(chunked){req.write(raw.slice(0,1));req.end(raw.slice(1))}
  else req.end(raw);
  const [res]=await response;
  const finished=once(res,'end');res.resume();await finished;
  return {status:res.statusCode,headers:res.headers};
 }
 for(const action of ['offer','inspect','prepare']){
  const method=action==='offer'?'GET':'POST';
  const raw=method==='GET'?'':JSON.stringify({action,ticket:'D'.repeat(43)});
  const result=await visit({method,raw,chunked:action==='inspect'});
  assert.equal(result.status,200);
  for(const k of ['set-cookie','location','x-internal-test'])assert.equal(result.headers[k],undefined);
  assert.equal(result.headers['referrer-policy'],'origin');
  assert.equal(result.headers['x-frame-options'],'DENY');
  assert.equal(result.headers['cache-control'],'no-store');
  assert.match(result.headers['content-security-policy'],/nonce-demo/);
  const upstream=outbound.at(-1);
  assert.equal(upstream.hostname,hub.hostname);assert.equal(upstream.servername,hub.hostname);
  assert.equal(upstream.rejectUnauthorized,true);assert.equal(upstream.path,checkout);
  const kept={host:hub.host,'x-biin-browser-ip':'127.0.0.1','user-agent':ua,'content-length':raw.length,
    ...(method==='POST'?{'content-type':'application/json',origin:website.origin}:{})};
  assert.deepEqual(upstream.headers,kept);
  assert.deepEqual(received.at(-1),{method,path:checkout,raw:Buffer.from(raw),headers:{...kept,
   'content-length':String(raw.length),connection:'close','x-forwarded-proto':'https','x-real-ip':'127.0.0.1'}});
 }
 assert.equal((await visit({domain:admin})).status,404);
 assert.equal((await visit({servername:'www.biin.work'})).status,421);
 for(const extra of [{origin:'https://www.biin.work'},{origin:'null'},{authorization:'discard'},
   {'proxy-authorization':'discard'},{'content-encoding':'gzip'},{origin:[website.origin,website.origin]}])
  assert.equal((await visit({extra})).status,403);
 assert.equal((await visit({extra:{'content-type':'text/plain'}})).status,415);
 for(const chunked of [false,true])assert.equal((await visit({chunked,raw:'x'.repeat(257)})).status,413);
 assert.equal(outbound.length,3);assert.equal(received.length,3);
 state.responseStatus=302;
 const redirect=await visit({method:'GET'});
 assert.equal(redirect.status,502);
 assert(!redirect.headers.location);
 state.responseStatus=200;state.trust=false;
 assert.equal((await visit()).status,502);
 assert.equal(received.length,4);
});

test('协作体验保留登录态路由，经双端网关隔离浏览器 Cookie 与授权信息',async t=>{
 const {relayPort,original,ca,received,state}=await edges(t,'127.0.0.1');
 const experience='/ledger/experience/';
 const open=async(path,extra={},method='GET',data='')=>{
  const req=original({hostname:'127.0.0.1',port:relayPort,servername:website.hostname,ca,path,method,agent:false,
   headers:{host:website.host,accept:'text/html',...extra},signal:AbortSignal.timeout(4500)});
  const res=once(req,'response');req.end(data);const [reply]=await res;reply.resume();await once(reply,'end');return reply;
 };
 const start=await open('/');
 assert.equal(start.statusCode,302);assert.equal(start.headers.location,experience+'?home');
 const logged=await open(start.headers.location,{cookie:'baice_0123456789abcd=local'});
 assert.equal(logged.headers.location,'/ledger/');assert.equal(received.length,0);
 for(const method of ['GET','HEAD','POST']){
  const post=method==='POST',headers=post?{origin:website.origin,'content-type':'application/json'}:{};
  const r=await open(experience,{cookie:'login=local','x-biin-browser-ip':'192.0.2.13',...headers},method,post?'{}':'');
  assert.equal(r.statusCode,200);
  assert.equal(r.headers['referrer-policy'],'no-referrer');assert.equal(received.at(-1).path,experience);
  assert.equal(received.at(-1).headers.cookie,undefined);assert.equal(received.at(-1).headers['x-biin-browser-ip'],'127.0.0.1');
 }
 assert.equal((await open(experience,{authorization:'fixture'})).statusCode,403);
 state.responseStatus=503;
 assert.equal((await open(start.headers.location)).headers.location,'/ledger/access/');
});
