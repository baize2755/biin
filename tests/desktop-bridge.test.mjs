import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync, sign, randomBytes, X509Certificate} from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import {once} from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {runInNewContext} from 'node:vm';
import {deflateSync} from 'node:zlib';
import {openHub,hubServer} from '../network/hub.mjs';
import connection from '../install/connection.cjs';
import { issueFirstOwner, waitForWorkspace } from './first-owner-fixture.cjs';

const root=path.resolve(import.meta.dirname,'..');
const loop='127.0.0.1';
test('ordinary desktop normalizes bare DNS while preserving explicit HTTPS setup and pinned IPv4',()=>{
 const origin='https://studio.example.test';
 const firstUse='#setup=fixture_token_01234';
 for(const [address,canonical] of [
  ['Studio.Example.Test',origin],
  ['studio.example.test:443/',origin],
  ['studio.example.test:8443',origin+':8443'],
  [origin+'/ledger/',origin]
 ]){
  const {profile,fragment}=connection.parse('cloud',{address});
  assert.equal(profile.address,canonical);
  assert.equal(profile.pin,'');
  assert.equal(fragment,'');
 }
 const setup=connection.parse('cloud',{address:origin+'/ledger/access/'+firstUse});
 assert.equal(setup.fragment,firstUse);
 assert.equal(setup.profile.address,origin);
 const pin='a'.repeat(64);
 assert.equal(connection.parse('cloud',{address:'https://127.0.0.1:8443',pin}).profile.pin,pin);
 for(const address of [
  '127.0.0.1:8443', 'localhost', 'studio..example.test', 'studio.example.test:0',
  'studio.example.test/ledger/access/'+firstUse, 'http://studio.example.test', 'https://name@studio.example.test'
 ])assert.throws(()=>connection.parse('cloud',{address}));
 assert.throws(()=>connection.parse('cloud',{address:'studio.example.test',pin}));
 assert.match(connection.diagnostic(Error('bad-entry'),'cloud'),/工作室的 HTTPS 根地址/);
});
test('hub desktop accepts only HTTPS management domains and keeps credentials out of the profile',()=>{
 const origin='https://admin.example.test';
 const fragment='#setup='+randomBytes(32).toString('base64url');
 assert.deepEqual(connection.parse('hub',{address:'Admin.Example.Test/'}),
  {profile:{kind:'hub',address:origin},fragment:''});
 assert.deepEqual(connection.parse('hub',{address:origin+'/admin/'+fragment,label:'旧备注'}),
  {profile:{kind:'hub',address:origin},fragment});
 for(const address of ['http://127.0.0.1:8790/admin/','http://admin.example.test','https://127.0.0.1:8790',
  'https://localhost','https://admin.example.test:0','https://name@admin.example.test',
  'https://admin.example.test/ledger/','https://admin.example.test/?wrong=1',origin+'/'+fragment]){
  assert.throws(()=>connection.parse('hub',{address}));
 }
 assert.throws(()=>connection.parse('hub',{address:origin,pin:'1'.repeat(64)}),/标准 HTTPS/);
 assert.match(connection.diagnostic(Error('bad-entry'),'hub'),/HTTPS 管理域名/);
});
test('connection form starts with a blank hub management address and a neutral workspace name',async()=>{
 const source=fs.readFileSync(path.join(root,'install','connect.js'),'utf8');
 function form(info){
  const controls=new Map();const get=id=>{if(!controls.has(id))controls.set(id,{value:'',textContent:'',disabled:false,hidden:false,open:false,setAttribute(){},append(){},replaceChildren(...x){this.textContent=x.filter(y=>typeof y==='string').join('')},focus(){}});return controls.get(id)};
  const document={getElementById:get,createElementNS:()=>get('svg'),createElement:()=>({}),body:{classList:{add(){}}},title:''};
  runInNewContext(source,{document,location:{hash:'#test'},history:{replaceState(){}},fetch:async()=>({ok:true,json:async()=>info})});return {get,document};
 }
 const hub=form({kind:'hub',config:null,issue:'',brand:''}),cloud=form({kind:'cloud',config:null,issue:'',brand:''});
 await delay(20);
 assert.equal(hub.get('address').value,'');
 assert.equal(hub.get('address').placeholder,'例如 admin.example.com');
 assert.ok(hub.get('more').hidden);
 assert.ok(hub.get('label').hidden);
 assert.equal(hub.get('first-use').hidden,false);
 assert.match(hub.get('first-use-help').textContent,/\/admin\/#setup=/);
 assert.doesNotMatch(hub.get('hint').textContent,/SSH|8790/);
 assert.equal(cloud.get('logo').textContent,'独立工作台');assert.ok(!cloud.document.title.includes('柏策'));
 cloud.get('label').value='北双';cloud.get('label').oninput();assert.equal(cloud.get('logo').textContent,'北双');assert.match(cloud.document.title,/北双/);
});
test('personalised logo and name use a separate local profile and correct icon data',async t=>{
 const folder=scratch(t),home=path.join(folder,'install');fs.mkdirSync(home);fs.copyFileSync(path.join(root,'install','branding.cjs'),path.join(home,'branding.cjs'));fs.copyFileSync(path.join(root,'build','baice-icon.png'),path.join(home,'app-icon.png'));fs.writeFileSync(path.join(home,'product.txt'),'cloud');
 const chunk=(type,data)=>{const bytes=Buffer.concat([Buffer.from(type),data]);let crc=0xffffffff;for(const b of bytes){crc^=b;for(let i=0;i<8;i++)crc=crc&1?0xedb88320^(crc>>>1):crc>>>1}const head=Buffer.alloc(4),tail=Buffer.alloc(4);head.writeUInt32BE(data.length);tail.writeUInt32BE((crc^0xffffffff)>>>0);return Buffer.concat([head,bytes,tail])};
 const hdr=Buffer.alloc(13);hdr.writeUInt32BE(32,0);hdr.writeUInt32BE(32,4);hdr[8]=8;hdr[9]=6;
 const png=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',hdr),chunk('IDAT',deflateSync(Buffer.alloc(32*(32*4+1)))),chunk('IEND',Buffer.alloc(0))]);
 const logo=path.join(folder,'sample.png');fs.writeFileSync(logo,png);
 const cli=launch(t,folder,path.join(home,'branding.cjs'),['--name','工作室乙','--logo',logo]);assert.equal(await cli.match(/(已保存本机专属品牌)/),'已保存本机专属品牌');
 const d=path.join(folder,'.biin-desktop','cloud');assert.equal(fs.readFileSync(path.join(d,'brand-name.txt'),'utf8'),'工作室乙');assert.deepEqual(fs.readFileSync(path.join(d,'brand.png')),png);
 const ico=fs.readFileSync(path.join(d,'brand.ico'));assert.equal(ico.readUInt16LE(2),1);assert.equal(ico[6],32);assert.deepEqual(ico.subarray(22),png);
 const child=path.join(home,'read.cjs');fs.writeFileSync(child,"const b=require('./branding.cjs'); console.log(b.readName('cloud')+' '+b.iconFor('cloud').toString('hex'))");
 const read=launch(t,folder,child,[]);assert.equal(await read.match(/(工作室乙 [a-f0-9]+)/),'工作室乙 '+png.toString('hex'));
});
function scratch(t){
 // Some Windows temporary directories deny rename even though writes succeed.
 // Use a disposable folder on a writable volume that supports atomic configuration saves.
 let p;
 for(const base of new Set([os.tmpdir(),process.cwd()])){
  const candidate=fs.mkdtempSync(path.join(base,'biin-bridge-'));
  try{
   fs.writeFileSync(path.join(candidate,'check.tmp'),'ok',{flag:'wx'});
   fs.renameSync(path.join(candidate,'check.tmp'),path.join(candidate,'check.txt'));
   p=candidate;break;
  }catch(e){
   fs.rmSync(candidate,{recursive:true,force:true});
   if(!['EACCES','EPERM'].includes(e.code))throw e;
  }
 }
 if(!p)throw Error('Test needs a writable directory that supports rename');
 const cleanup=[];t.after(async()=>{for (const fn of cleanup.reverse())await fn()});t.addCleanup=fn=>cleanup.push(fn);
 t.addCleanup(()=>fs.rmSync(p,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
 return p;
}
function launch(t,folder,entry,args,extra={}){
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(SystemRoot|Path|TEMP|TMP|TMPDIR|ComSpec|PATHEXT|WINDIR|LANG)$/i.test(k)));
 const p=spawn(process.execPath,[entry,...args],{cwd:folder,env:{...env,USERPROFILE:folder,HOME:folder,...extra},windowsHide:true});
 let out='';
 p.stdout.setEncoding('utf8').on('data',s=>out+=s);
 p.stderr.resume();p.stdin.on('error',()=>{});
 async function stop(){
  if(p.exitCode!==null||p.signalCode!==null)return;
  const done=once(p,'exit');p.kill();await done;
 }
 t.addCleanup(stop);
 return {p,stop,async match(re){
  for(let i=0;i<200;i++){
   const a=out.match(re);
   if(a)return a[1];
   if(p.exitCode!==null)break;
   await delay(75);
  }
  throw Error('Test process did not become ready: '+path.basename(entry)+' exit='+p.exitCode);
 }};
}
function setupDesktop(t,folder,kind,env={}){
 const home=path.join(folder,'install');
 fs.mkdirSync(home,{recursive:true});
 for(const n of ['launch.cjs','connection.cjs','branding.cjs','connect.html','connect.js','connect.css'])fs.copyFileSync(path.join(root,'install',n),path.join(home,n));
 fs.copyFileSync(path.join(root,'build',kind==='hub'?'hub-icon.png':'baice-icon.png'),path.join(home,'app-icon.png'));
 fs.writeFileSync(path.join(home,'product.txt'),kind);
 return launch(t,folder,path.join(home,'launch.cjs'),['--check-ui'],env);
}
async function req(origin,path,cookie,body,more={}){
 assert.equal(new URL(origin).hostname,loop);
 const binary=Buffer.isBuffer(body);
 const res=await fetch(origin+path,{
  method:body?'POST':'GET',redirect:'manual',signal:AbortSignal.timeout(9000),
  headers:{...(cookie?{cookie}:{}),...(body?{origin,'content-type':binary?'application/octet-stream':'application/json'}:{}),...more},
  body:binary?body:body?JSON.stringify(body):undefined
 });
 let text=await res.text(),data;try{data=JSON.parse(text)}catch{}
 return {status:res.status,data,text,cookie:res.headers.get('set-cookie')};
}
async function desktopForm(client){
 const ui=new URL(await client.match(/WINDOW (http:\/\/127\.0\.0\.1:\d+\/[^\s]+)/));
 const k={'x-biin-window':ui.hash.slice(1)};
 for(const p of ['/','/connect.js','/connect.css'])assert.equal((await req(ui.origin,p)).status,200);
 const logo=await fetch(ui.origin+'/favicon.ico');assert.equal(logo.status,200);assert.equal(logo.headers.get('content-type'),'image/png');
 const info=(await req(ui.origin,'/info',null,{},k)).data;
 assert.deepEqual(Buffer.from(await logo.arrayBuffer()),fs.readFileSync(path.join(root,'build',info.kind==='hub'?'hub-icon.png':'baice-icon.png')));
 assert.equal((await req(ui.origin,'/info',null,{})).status,403);
 assert.equal((await req(ui.origin,'/info',null,{},k)).status,200);
 return {origin:ui.origin,info, headers:k};
}
async function connect(client,fields){
 const {origin,headers}=await desktopForm(client);
 const r=await req(origin,'/connect',null,fields,headers);
 assert.equal(r.status,200,r.data?.error||'connect failed');
 return new URL(r.data.next);
}
async function redeem(link,fragment){
 const token=link.hash.slice(1),origin=link.origin;
 assert.equal((await req(origin,'/.open')).status,200);
 const icon=await fetch(origin+'/favicon.ico');assert.equal(icon.status,200);assert.equal(icon.headers.get('content-type'),'image/png');
 assert.equal((await req(origin,'/.open',null,{token},{origin:'https://example.invalid'})).status,403);
 const r=await req(origin,'/.open',null,{token});
 assert.equal(r.status,200);
 assert.ok(r.data.next.endsWith(fragment));
 assert.match(r.cookie,/^biin_.+; Path=\/; HttpOnly; SameSite=Strict/);
 assert.equal((await req(origin,'/.open',null,{token})).status,403);
 const cookie=r.cookie.split(';')[0];
 const call=(p,b,h)=>req(origin,p,cookie,b,h);
 assert.equal((await call(r.data.next.split('#')[0])).status,200);
 return call;
}
// Ephemeral loopback-only test certificate. The generated key exists only in this isolated test.
function makeCertificate(dir,names=[]){
 const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
 const hex=s=>Buffer.from(s,'hex');
 const der=(tag,...parts)=>{
  const b=Buffer.concat(parts),n=b.length;
  return Buffer.concat([Buffer.from(n<128?[tag,n]:n<256?[tag,129,n]:[tag,130,n>>8,n&255]),b]);
 };
 const seq=(...p)=>der(48,...p),alg=hex('300a06082a8648ce3d040302');
 const name=seq(der(49,seq(hex('0603550403'),der(12,Buffer.from(names[0]||loop)))));
 const stamp=t=>der(23,Buffer.from(new Date(t).toISOString().replace(/\D/g,'').slice(2,14)+'Z'));
 const ext=(id,data)=>seq(hex(id),der(4,data));
 const identities=names.length?names.map(host=>der(130,Buffer.from(host))):[der(135,hex('7f000001'))];
 const exts=seq(ext('0603551d13',seq()),ext('0603551d11',seq(...identities)),ext('0603551d25',seq(hex('06082b06010505070301'))));
 const toSign=seq(hex('a003020102020101'),alg,name,seq(stamp(Date.now()-60000),stamp(Date.now()+86400000)),name,publicKey.export({format:'der',type:'spki'}),der(163,exts));
 const leaf=new X509Certificate(seq(toSign,alg,der(3,Buffer.from([0]),sign('sha256',toSign,privateKey))));
 fs.writeFileSync(path.join(dir,'tls.key'),privateKey.export({format:'pem',type:'pkcs8'}),{mode:0o600});
 fs.writeFileSync(path.join(dir,'tls.crt'),leaf.toString());
 return leaf.fingerprint256;
}
const pw=()=>randomBytes(5).toString('hex')+'Z3';

test('hub desktop onboards once through the dedicated HTTPS management origin and remembers only the domain',async t=>{
 const dir=scratch(t),adminHost='admin.example.test',networkHost='network.example.test';
 makeCertificate(dir,[adminHost,networkHost]);
 const port=Number(await freePort());
 const origin='https://'+adminHost+':'+port,networkOrigin='https://'+networkHost+':'+port;
 const previous=process.env.BAOYING_ADMIN_ORIGIN;
 let hub;
 try{
  process.env.BAOYING_ADMIN_ORIGIN=origin;
  hub=openHub(path.join(dir,'hub'),{origin:networkOrigin});
 }finally{
  if(previous===undefined)delete process.env.BAOYING_ADMIN_ORIGIN;
  else process.env.BAOYING_ADMIN_ORIGIN=previous;
 }
 const plain=hubServer(hub);
 const seen=[];
 plain.on('request',request=>{
  const names=(request.headers.cookie||'').split(/;\s*/).filter(Boolean).map(pair=>pair.split('=')[0]);
  seen.push({path:request.url,names});
 });
 t.addCleanup(()=>{plain.close();plain.closeAllConnections();hub.close()});
 plain.listen(0,loop);await once(plain,'listening');
 const gateway=launch(t,dir,path.join(root,'deploy/cloud/front.mjs'),[],{
  BIIN_TLS_ROLE:'hub',BAOYING_ORIGIN:networkOrigin,BAOYING_ADMIN_ORIGIN:origin,
  BIIN_UPSTREAM_PORT:String(plain.address().port),BIIN_TLS_LISTEN:loop
 });
 const cert=fs.readFileSync(path.join(dir,'tls.crt'));
 for(let attempt=0;attempt<60;attempt++){
  try{
   const status=await new Promise((resolve,reject)=>{
    const request=https.get({host:loop,port,servername:adminHost,ca:cert,path:'/admin/',
      headers:{host:new URL(origin).host},signal:AbortSignal.timeout(1500)}, response=>{
       response.resume();resolve(response.statusCode);
      });
    request.on('error',reject);
   });
   assert.equal(status,200);break;
  }catch(error){
   if(gateway.p.exitCode!==null||attempt===59)throw error;
   await delay(100);
  }
 }
 // The test resolver points only the two fixture names to loopback. TLS SNI,
 // hostname validation and trust-chain validation all remain enabled.
 const resolver=path.join(dir,'fixture-dns.cjs');
 fs.writeFileSync(resolver,`const dns=require('node:dns');
 const names=new Set(${JSON.stringify([adminHost,networkHost])});
 const resolve=dns.lookup;dns.lookup=(host,...args)=>resolve(names.has(host)?'127.0.0.1':host,...args);`);
 const resolverEnv={NODE_OPTIONS:'--require "'+resolver.replaceAll('\\','/')+'"'};
 const env={...resolverEnv,NODE_EXTRA_CA_CERTS:path.join(dir,'tls.crt')};
 const url=new URL(hub.issueSetup()),ticket=url.hash.slice(7);
 const saved=path.join(dir,'.biin-desktop','hub','server.json');
 fs.mkdirSync(path.dirname(saved),{recursive:true});
 fs.writeFileSync(saved,JSON.stringify({kind:'hub',address:'http://127.0.0.1:8790'}));
 const client=setupDesktop(t,dir,'hub',env);
 const form=await desktopForm(client);
 assert.equal(form.info.config,undefined);
 assert.match(form.info.issue,/HTTPS 管理域名/);
 assert.doesNotMatch(form.info.issue,/8790|SSH/);
 const wrong=await req(form.origin,'/connect',null,{address:networkOrigin+'/admin/'+url.hash},form.headers);
 assert.equal(wrong.status,400);
 assert.match(wrong.data.error,/专用 HTTPS 管理域名/);
 assert.ok(!wrong.text.includes(ticket));
 const untrusted=path.join(dir,'untrusted');
 fs.mkdirSync(untrusted);
 const rejectedForm=await desktopForm(setupDesktop(t,untrusted,'hub',resolverEnv));
 const denied=await req(rejectedForm.origin,'/connect',null,{address:url.href},rejectedForm.headers);
 assert.equal(denied.status,400);
 assert.match(denied.data.error,/HTTPS 证书验证失败/);
 assert.ok(!denied.text.includes(ticket));

 const link=await connect(client,{address:url.href});
 const call=await redeem(link,url.hash);
 assert.equal((await call('/ledger/')).status,403);
 assert.equal((await call('/admin/state')).status,401);
 const password=pw();
 const unauthorized=await call('/admin/setup',{username:'ops_owner',password,ticket});
 assert.equal(unauthorized.status,410);
 const exchange=await call('/admin/setup/exchange',{ticket});
 assert.equal(exchange.status,200);
 assert.ok(!exchange.cookie);
 const resumed=await call('/admin/session');
 assert.equal(resumed.data.setup?.firstOwner,true);
 assert.equal(resumed.data.managementOrigin,origin);
 assert.equal((await call('/admin/state')).status,401);
 assert.ok(seen.findLast(request=>request.path==='/admin/session').names.some(name=>name.startsWith('__Host-by_setup_')));
 assert.ok(!seen.findLast(request=>request.path==='/admin/state').names.some(name=>name.startsWith('__Host-by_setup_')));
 const act=await call('/admin/setup',{username:'ops_owner',password});
 assert.equal(act.status,200,act.data?.error);
 assert.ok(!act.cookie);
 assert.equal((await call('/admin/state')).status,200);
 assert.equal((await call('/admin/release-panel.mjs')).status,200);
 assert.equal((await call('/admin/logout',{})).status,403);
 assert.equal((await call('/admin/logout',{}, {'x-baoying-csrf':act.data.csrf})).status,200);
 assert.equal((await call('/admin/state')).status,401);
 const login=await call('/admin/login',{username:'ops_owner',password});
 assert.equal(login.status,200);
 assert.equal((await call('/admin/session')).data.admin.username,'ops_owner');
 assert.ok(!seen.findLast(request=>request.path==='/admin/session').names.some(name=>name.startsWith('__Host-by_setup_')));
 assert.ok(seen.findLast(request=>request.path==='/admin/session').names.some(name=>name.startsWith('__Host-by_ops_')));
 assert.equal((await call('/admin/logout',{}, {'x-baoying-csrf':login.data.csrf})).status,200);
 assert.deepEqual(JSON.parse(fs.readFileSync(saved,'utf8')),{kind:'hub',address:origin});
 await client.stop();
 fs.writeFileSync(saved,JSON.stringify({kind:'hub',address:url.href,label:'旧备注'}));
 const second=setupDesktop(t,dir,'hub',env);
 const secondLink=new URL(await second.match(/WINDOW (http:\/\/127\.0\.0\.1:\d+\/[^\s]+)/));
 const secondCall=await redeem(secondLink,'/admin/');
 assert.equal((await secondCall('/admin/session')).data.admin,null);
 assert.equal((await secondCall('/admin/login',{username:'ops_owner',password})).status,200);
 assert.deepEqual(JSON.parse(fs.readFileSync(saved,'utf8')),{kind:'hub',address:origin});
});

async function freePort(){
 const s=http.createServer();s.listen(0,loop);await once(s,'listening');const p=s.address().port;
 await new Promise(r=>s.close(r));return String(p)
}
async function startCloudFixture(t){
 const dir=scratch(t),pin=makeCertificate(dir);
 const origin='https://127.0.0.1:'+await freePort();
 let port;do{port=await freePort()}while(port===new URL(origin).port);
 const env={BAICE_PUBLIC_ORIGIN:origin,BIIN_UPSTREAM_PORT:port,LEDGER_PORT:port,LEDGER_DATA_DIR:path.join(dir,'workspace')};
 fs.mkdirSync(env.LEDGER_DATA_DIR);
 const app=launch(t,dir,path.join(root,'start.mjs'),['--no-open'],env);
 const upstream='http://'+loop+':'+port;
 await waitForWorkspace(upstream,app.p);
 const token=await issueFirstOwner(upstream,{dataDirectory:env.LEDGER_DATA_DIR});
 const front=launch(t,dir,path.join(root,'deploy/cloud/front.mjs'),[],env);
 for(let attempt=0;attempt<60;attempt++){
  try{
   const checked=await connection.verify(connection.parse('cloud',{address:origin,pin}).profile);
   checked.agent.destroy();break;
  }catch(e){
   if(front.p.exitCode!==null||attempt===59)throw e;
   await delay(100);
  }
 }
 return {dir,origin,pin,token};
}
test('cloud desktop verifies TLS, activates a named owner, edits a studio and persists no login secrets',async t=>{
 const {dir,origin,pin,token}=await startCloudFixture(t);
 const client=setupDesktop(t,dir,'cloud');
 const username='opc_owner',password=pw();
 const owner={username,password},registration={...owner,brand:'独立工作室',month:'2026-12'};
 const plainLink=await connect(client,{address:origin,pin,label:'独立工作室'});
 const plain=await redeem(plainLink,'/ledger/access/');
 assert.equal((await plain('/ledger/auth/me')).status,401);
 assert.equal((await plain('/ledger/auth/login',owner)).status,401);
 const denied=await plain('/ledger/auth/activate',registration);
 assert.equal(denied.status,400);
 assert.match(denied.data.error,/邀请链接无效/);
 const url=origin+'/ledger/access/#setup='+token;
 const link=await connect(client,{address:url,pin,label:'独立工作室'});
 const call=await redeem(link,'#setup='+token);
 assert.equal((await req(link.origin,'/ledger/api/data')).status,403);
 assert.equal((await call('/ledger/api/data')).status,401);
 assert.equal((await call('/ledger/internal/summary')).status,403);
 assert.equal((await call('/admin/')).status,403);
 assert.equal((await call('/ledger/auth/setup',{token},{origin:'https://example.invalid'})).status,403);
 const setup=await call('/ledger/auth/setup',{token});
 assert.equal(setup.status,200,setup.data?.error);
 assert.ok(!setup.cookie);
 assert.equal((await call('/ledger/access/')).status,200);
 const resumed=await call('/ledger/auth/setup');
 assert.equal(resumed.status,200);
 assert.equal(resumed.data?.active,true);
 assert.ok((await call('/ledger/auth/setup/complete',{...registration,password:'a'.repeat(12)})).status>=400);
 const activation=await call('/ledger/auth/setup/complete',registration);
 assert.equal(activation.status,200,activation.data?.error);
 assert.ok(!activation.cookie);
 assert.equal((await call('/ledger/auth/me')).data.actor.username,username);
 const data=(await call('/ledger/api/data')).data;
 const settings=data.records.find(x=>x.kind==='settings');
 assert.equal(settings.workspaceName,registration.brand);
 const rename=await call('/ledger/api/data',{revision:data.revision,ops:[{action:'save',record:{...settings,workspaceName:'工作室乙'}}]});
 assert.equal(rename.status,200,rename.data?.error);
 assert.equal((await call('/ledger/api/crm',{action:'save_client',name:'测试客户甲'})).status,200);
 assert.equal((await call('/ledger/auth/logout',{})).status,200);
 assert.equal((await call('/ledger/api/info')).status,401);
 assert.equal((await call('/ledger/auth/login',owner)).status,200);
 const latest=await call('/ledger/api/data');
 assert.equal(latest.status,200);
 assert.ok(latest.text.includes('工作室乙')&&latest.text.includes('测试客户甲'));
 const stored=fs.readFileSync(path.join(dir,'.biin-desktop','cloud','server.json'),'utf8');
 assert.ok(!stored.includes(password)&&!stored.includes(token)&&!stored.includes('#setup'));
 assert.equal(fs.readFileSync(path.join(dir,'.biin-desktop','cloud','brand-name.txt'),'utf8'),'独立工作室');
 await client.stop();
 const second=setupDesktop(t,dir,'cloud');
 const link2=new URL(await second.match(/WINDOW (http:\/\/127\.0\.0\.1:\d+\/[^\s]+)/));
 const call2=await redeem(link2,'/ledger/access/');
 assert.equal((await call2('/ledger/api/data')).status,401);
 assert.equal((await call2('/ledger/auth/login',owner)).status,200);
 assert.equal((await call2('/ledger/api/info')).status,200);
 await assert.rejects(connection.verify(connection.parse('cloud',{address:origin,pin:'1'.repeat(64)}).profile),/证书/);
});

test('独立云端客户端共享项目、资料与排期，拒绝旧排期覆盖并隔离登录态',async t=>{
 const {dir,origin,pin,token}=await startCloudFixture(t);
 const first=setupDesktop(t,dir,'cloud');
 const setupLink=await connect(first,{address:origin+'/ledger/access/#setup='+token,pin});
 const a=await redeem(setupLink,'#setup='+token);
 const owner={username:'studio_owner',password:pw()};
 const ok=async request=>{
  const res=await request;
  assert.equal(res.status,200,res.data?.error);
  return res.data;
 };
 await ok(a('/ledger/auth/setup',{token}));
 await ok(a('/ledger/auth/setup/complete',{...owner,brand:'联调工作室',month:'2026-12'}));
 // Each desktop process gets its own home, local bridge, cookie jar and login.
 const other=setupDesktop(t,path.join(dir,'other-client'),'cloud');
 const b=await redeem(await connect(other,{address:origin,pin}),'/ledger/access/');
 const data='/ledger/api/data',calendar='/ledger/api/calendar/task';
 assert.equal((await b(data)).status,401);
 await ok(b('/ledger/auth/login',owner));
 const projectId='cross-device',name='模拟客户宣传片';
 const project={id:projectId,kind:'project',name,code:'pending',contract:1000,budget:0,rate:6,status:'制作中'};
 await ok(a(data,{revision:(await ok(a(data))).revision,ops:[{action:'save',record:project}]}));
 const fileText='模拟拍摄要求：横版 30 秒';
 const params=new URLSearchParams({projectId,name:'拍摄要求.txt',material:'1',stage:'需求'});
 const upload=await ok(a('/ledger/api/drive/upload?'+params,Buffer.from(fileText)));
 const snapshot=await ok(b(data));
 const found=snapshot.records.find(r=>r.kind==='project'&&r.id===projectId);
 assert.equal(found?.name,name);
 assert.equal(found.code,'P001');
 const material=await ok(b('/ledger/api/drive/project?projectId='+projectId));
 assert.deepEqual(material.files.map(f=>f.id),[upload.id]);
 const filePath='/ledger/api/drive/file/'+upload.id;
 const file=await b(filePath);
 assert.equal(file.status,200);
 assert.equal(file.text,fileText);

 const overview='/ledger/api/projects/overview?projectId='+projectId;
 await ok(a(calendar,{projectId,revision:snapshot.revision,title:'拍摄日',phase:'shoot',start:'2027-01-05',end:'2027-01-05'}));
 const [stale,before]=await Promise.all([ok(a(overview)),ok(b(overview))]);
 assert.equal(stale.revision,before.revision);
 assert.equal(before.plan.tasks.length,1);
 const [task]=before.plan.tasks;
 assert.equal(task.startDate,'2027-01-05');
 const move={projectId,id:task.id,revision:before.revision,start:'2027-01-08',end:'2027-01-08'};
 await ok(b(calendar,move));
 assert.equal((await a(calendar,{...move,revision:stale.revision,start:'2027-01-09',end:'2027-01-09'})).status,409);
 const after=await ok(a(overview));
 assert.deepEqual(after.plan.tasks.map(x=>[x.id,x.startDate,x.endDate]),[[task.id,move.start,move.end]]);
 await ok(b('/ledger/auth/logout',{}));
 assert.equal((await b(filePath)).status,401);
 assert.equal((await a(filePath)).status,200);
});
