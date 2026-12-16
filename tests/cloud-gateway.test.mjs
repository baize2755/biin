import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {spawnSync} from 'node:child_process';
import {openHub,hubServer} from '../network/hub.mjs';
import {endpoint,checkTLS} from '../deploy/cloud/preflight.mjs';
import {permitted,createEdge} from '../deploy/cloud/front.mjs';

test('3.5 · HTTPS 根地址解析与冲突端口',()=>{
 assert.deepEqual(endpoint('https://Studio.Example.COM:443/'),{origin:'https://studio.example.com',host:'studio.example.com',kind:'domain',port:443});
 assert.equal(endpoint('https://192.0.2.17:8443').kind,'ip');
 for(const v of ['http://example.net','https://x.y/a','https://x.y?x','https://a:b@x.y','https://.invalid','https://10.2','https://192.0.2.3:8790','https://x.y:8787','https://x.y:22','https://x.y:0','https://x.y:65536','https://x.y\nFOO=bar'])assert.throws(()=>endpoint(v));
});
test('3.5 · 公开入口隔离内部路由、跨站写入和运营页面',()=>{
 const url=new URL('https://example.invalid:8443');
 const check=(p,hub,method='GET',headers={})=>permitted({url:p,method,headers:{host:url.host,...headers}},url,hub);
 for(const u of ['/admin/','/ledger/admin/','/ledger//internal/summary','/ledger/%69nternal/summary','/v1/releases/list','/ledger/%252e%252e/internal/summary','/account-session.js/../admin','/internal/summary','//admin/'])assert.notEqual(check(u,false),0);
 assert.equal(check('/ledger/access/',false),0);
 assert.equal(check('/ledger/auth/login',false,'POST'),403);
 assert.equal(check('/ledger/auth/login',false,'POST',{origin:url.origin}),0);
 assert.equal(check('/ledger/auth/login',false,'POST',{origin:'https://example.invalid'}),403);
 assert.equal(check('/ledger/',false,'GET',{host:'example.invalid'}),421);
 const h={'content-type':'application/json'};
 for(const p of ['/admin/','/admin/setup','/admin/releases/publish','/ledger/access/','/v1/../admin','/v1/releases/publish','/v1/releases/list?x=3'])assert.notEqual(check(p,true,'POST',h),0);
 for(const p of ['/v1/state','/v1/join','/v1/releases/list','/v1/releases/file']){
  assert.equal(check(p,true,'POST',h),0);
  assert.equal(check(p,true,'GET',h),404);
  assert.equal(check(p,true,'POST',{...h,origin:url.origin}),403);
  assert.equal(check(p,true,'POST',{...h,cookie:'any=test'}),403);
 }
});
async function listen(server){
 server.listen(0,'127.0.0.1');await once(server,'listening');return server.address().port
}
function ask(port,uri,{host,origin,body,ca,cookie}={}){
 return new Promise((resolve,reject)=>{
  const headers={...(host?{host}:{}),...(origin?{origin}:{}),...(body?{'content-type':'application/json'}:{}),...(cookie?{cookie}:{})};
  const q=(ca?https:http).request({host:'127.0.0.1',port,path:uri,method:body?'POST':'GET',agent:false,headers,ca,timeout:6000},res=>{
   let raw='';res.setEncoding('utf8');res.on('data',d=>raw+=d);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,raw}));
  });
  q.on('error',reject);q.on('timeout',()=>q.destroy(Error('timeout')));q.end(body?JSON.stringify(body):undefined)
 });
}
test('3.5 · 私有管理会话与公网签名源分离，首位管理员激活和操作鉴权',async t=>{
 const dir=fs.mkdtempSync(path.join(process.cwd(),'.test-biin-ops-'));
 let hub;
 const server=hubServer(new Proxy({},{get:(_,key)=>hub[key]}));
 const port=await listen(server),local='http://127.0.0.1:'+port,origin='https://network.example.com:9443';
 const prev=[process.env.BAOYING_PORT,process.env.BAOYING_PRIVATE_ADMIN];
 t.after(()=>{server.close();hub?.close();fs.rmSync(dir,{recursive:true,force:true});for(const [n,v] of [['BAOYING_PORT',prev[0]],['BAOYING_PRIVATE_ADMIN',prev[1]]]){if(v===undefined)delete process.env[n];else process.env[n]=v}});
 process.env.BAOYING_PORT=String(port);process.env.BAOYING_PRIVATE_ADMIN='1';
 hub=openHub(dir,{origin});
 const url=hub.issueSetup();
 assert.ok(url.startsWith(local+'/admin/#setup='));
 assert.ok(hub.invite().startsWith(origin+'/#join='));
 assert.equal((await ask(port,'/admin/',{host:new URL(origin).host})).status,403);
 assert.equal((await ask(port,'/admin/')).status,200);
 const body={password:'AB12'+randomBytes(16).toString('hex'),ticket:url.split('#setup=')[1]};
 assert.equal((await ask(port,'/admin/setup',{origin,body})).status,403);
 const login=await ask(port,'/admin/setup',{origin:local,body});
 assert.equal(login.status,200);
 const cookie=login.headers['set-cookie'][0].split(';')[0];
 assert.equal((await ask(port,'/admin/state')).status,401);
 assert.equal((await ask(port,'/admin/state',{cookie})).status,200);
 assert.equal((await ask(port,'/admin/releases/list',{cookie})).status,200);
 assert.equal((await ask(port,'/admin/setup',{origin:local,body})).status,410);
 assert.ok([400,401,403].includes((await ask(port,'/v1/releases/list',{body:{}})).status));
});
test('3.5 · HTTPS 真实握手、指纹和受限反代',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'biin-edge-')),cwd=process.cwd();
 let server,up;
 t.after(()=>{process.chdir(cwd);server?.close();up?.close();fs.rmSync(dir,{recursive:true,force:true})});
 const fixture=process.env.BIIN_EPHEMERAL_CERT_FIXTURE;
 if(fixture)for(const f of ['tls.crt','tls.key'])fs.copyFileSync(path.join(fixture,f),path.join(dir,f));
 else{
  const probe=spawnSync('openssl',['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-nodes','-days','3','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1','-addext','basicConstraints=critical,CA:FALSE','-addext','extendedKeyUsage=serverAuth','-keyout','tls.key','-out','tls.crt'],{cwd:dir,windowsHide:true});
  if(probe.error?.code==='ENOENT')return t.skip('Install OpenSSL 1.1.1+ for the TLS test');
  assert.equal(probe.status,0)
 }
 process.chdir(dir);
 const origin='https://127.0.0.1:8443',host=new URL(origin).host,ca=fs.readFileSync('tls.crt');
 assert.match(checkTLS(endpoint(origin),'tls.crt','tls.key'),/^[a-f0-9]{64}$/);
 assert.throws(()=>checkTLS(endpoint('https://127.0.0.2:8443'),'tls.crt','tls.key'));
 up=http.createServer((req,res)=>{res.end(JSON.stringify([req.headers.host,req.headers['x-forwarded-proto'],req.headers['x-real-ip']]))});
 const port=await listen(up);
 server=createEdge({BAICE_PUBLIC_ORIGIN:origin,BIIN_UPSTREAM_PORT:port}).server;
 const ep=await listen(server);
 assert.equal((await ask(ep,'/admin/',{ca,host})).status,404);
 assert.equal((await ask(ep,'/ledger/auth/login',{ca,host,body:{}})).status,403);
 const accepted=await ask(ep,'/ledger/auth/login',{ca,host,origin,body:{}});
 assert.deepEqual(JSON.parse(accepted.raw),[host,'https','127.0.0.1']);
});
