// Isolated hub and synthetic identities only. No DNS lookup or production network.
import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {once} from 'node:events';
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync,spawnSync} from 'node:child_process';
import {openHub,hubServer} from '../network/hub.mjs';
import {hubOriginAliases} from '../network/hub-update.mjs';
import {readInvite,signedBytes} from '../network/protocol.mjs';
import {digest,signRecord,validateRecord} from '../lib/update-format.mjs';
import {checkHubInvites} from '../deploy/cloud/check-hub-invites.mjs';

const previous='https://net.example.test',primary=previous+':9443',local='http://127.0.0.1:8790';
const host=url=>new URL(url).host;
const proxy=origin=>({host:host(origin),'x-forwarded-proto':'https','x-real-ip':'192.0.2.44'});
function setup(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'biin-hub-origin-'));
 const env=process.env;
 process.env={...env,BAOYING_PRIVATE_ADMIN:'1',BAOYING_PORT:'8790'};
 delete process.env.BIIN_PUBLIC_ORIGIN_ALIASES;
 delete process.env.BAOYING_ADMIN_ORIGIN;
 const pair=generateKeyPairSync('ed25519');
 function packet(origin,action='state',data={}){
  const body={publicKey:pair.publicKey.export({format:'der',type:'spki'}).toString('base64url'),
   time:Date.now(),nonce:randomBytes(18).toString('hex'),data};
  return {...body,signature:sign(null,signedBytes(origin,action,body),pair.privateKey).toString('base64url')};
 }
 let current;
 function open(origin=primary,bindLocal=false){
  current?.close();
  current=openHub(dir,{origin,bindLocal});
  return current;
 }
 t.after(()=>{process.env=env;current?.close();fs.rmSync(dir,{recursive:true,force:true,maxRetries:4})});
 return {open,dir,packet};
}
async function serve(t,hub){
 const server=hubServer(hub).listen(0,'127.0.0.1');
 await once(server,'listening');
 t.after(()=>new Promise(done=>server.close(done)));
 const address='http://127.0.0.1:'+server.address().port;
 const request=http.request.bind(http);
 const send=async(route,headers,body)=>{
  const req=request(address+route,{agent:false,method:body?'POST':'GET',headers:{...headers,'content-type':'application/json'}});
  const pending=once(req,'response');
  req.end(JSON.stringify(body));
  const [res]=await pending;
  let text='';for await(const part of res)text+=part;
  return {status:res.statusCode,body:JSON.parse(text),headers:res.headers};
 };
 return {send,address,request};
}

test('同一工作室在 443、9443 和原本机端口保持身份，重启后旧入口仍可用，邀请只用主入口',async t=>{
 const {open,packet}=setup(t);
 const old=open(local);
 const ticket=readInvite(old.invite({admin:true})).ticket;
 const code=old.process('join',packet(local,'join',{ticket,name:'样例工作室'})).me.code;
 old.db.exec('DELETE FROM invites');
 process.env.BIIN_PUBLIC_ORIGIN_ALIASES=previous;
 open(primary,true);
 const hub=open();
 assert.equal(hub.db.prepare('SELECT COUNT(*) AS n FROM invites').get().n,0);
 const {send}=await serve(t,hub);
 for(const origin of [primary,previous,local]){
  const headers=origin===local?{host:host(local)}:proxy(origin);
  const body=packet(origin);
  const result=await send('/v1/state',headers,body);
  assert.equal(result.status,200);
  assert.equal(result.body.origin,origin);
  const health=await send('/health',headers);
  assert.equal(health.status,200);
  assert.equal(health.body.origin,origin===previous?previous:undefined);
  assert.equal(health.body.canonicalOrigin,origin===previous?primary:undefined);
  assert.equal(result.body.canonicalOrigin,origin===previous?primary:undefined);
  assert.equal(result.body.me.code,code);
  assert.equal((await send('/v1/state',headers,body)).status,409);
  for(const wrong of [primary,previous,local].filter(v=>v!==origin)){
   const mismatch=await send('/v1/state',headers,packet(wrong));
   assert.equal(mismatch.status,401);
   assert.match(mismatch.body.error,/签名校验/);
  }
 }
 const invite=await send('/v1/invite',proxy(previous),packet(previous,'invite'));
 assert.equal(invite.body.origin,previous);
 assert.equal(readInvite(invite.body.invitation).origin,primary);
 assert.equal(hub.list().length,1);
 const unauthorized=await send('/health',{host:host(previous)});
 assert.equal(unauthorized.status,401);
 assert.ok(!unauthorized.body.canonicalOrigin);
 const oldJoin=await send('/v1/join',proxy(previous),{});
 assert.equal(oldJoin.status,401);
 assert.equal(oldJoin.headers['x-biin-signing-origin'],previous);
 assert.notEqual((await send('/admin/session',proxy(previous),{})).status,200);
});

test('仅明确的同域 HTTPS 配置和可信本机代理可以选中旧端口，不根据转发主机推测',t=>{
 assert.deepEqual(hubOriginAliases(primary),[]);
 assert.deepEqual(hubOriginAliases(primary,previous+','+previous+':8443'),[previous,previous+':8443']);
 for(const value of [primary,local,'https://other.example.test',previous+'@admin.example.test',previous+':443',
   previous+'/path',previous+'?x=1',previous+':8790',previous+':80',previous+',',previous+','+previous])
   assert.throws(()=>hubOriginAliases(primary,value),/旧协作入口/);
 assert.throws(()=>hubOriginAliases(local,previous),/旧协作入口/);
 const {open,packet}=setup(t);
 const req=(headers,remoteAddress='127.0.0.1')=>({headers,socket:{remoteAddress}});
 assert.equal(open().requestOrigin(req(proxy(previous))),primary);
 process.env.BIIN_PUBLIC_ORIGIN_ALIASES=previous;
 const hub=open();
 hub.process('join',packet(primary,'join',{ticket:readInvite(hub.invite({})).ticket,name:'签名测试'}));
 assert.equal(hub.requestOrigin(req({...proxy(previous),host:host(previous)+':443','x-forwarded-host':host(previous)})),previous);
 assert.equal(hub.requestOrigin(req({...proxy(primary),'x-forwarded-host':host(previous)})),primary);
 for(const bad of [req(proxy(previous),'192.0.2.44'),req({host:host(previous)}),
  ...[{'x-forwarded-proto':'https,http'},{'x-forwarded-proto':'http'},{forwarded:'proto=https'},
   {'x-forwarded-host':'other.example.test'},{'x-real-ip':'invalid'}].map(extra=>req({...proxy(previous),...extra})),
  req({...proxy(previous),host:'other.example.test@net.example.test'}),req({...proxy(previous),host:'net.example.test:7443'}),
  {...req(proxy(previous)),headersDistinct:{host:[host(previous),host(primary)]}}]){
  assert.throws(()=>hub.process('state',packet(previous),bad),{status:401});
  assert.throws(()=>hub.authenticate('providers',packet(previous,'providers'),bad),{status:401});
 }
});

test('公网直接初始化的中台按请求入口投影已核验目录，保留历史原件并拒绝异常记录',async t=>{
 const {open,dir,packet}=setup(t);
 process.env.BIIN_PUBLIC_ORIGIN_ALIASES=previous;
 const hub=open(),{send}=await serve(t,hub);
 const ticket=readInvite(hub.invite({})).ticket;
 const actor=hub.process('join',packet(primary,'join',{ticket,name:'测试工作室'}));
 const key=generateKeyPairSync('ed25519').privateKey;
 const folder=path.join(dir,'releases'),file=path.join(folder,'catalog.json');
 fs.mkdirSync(folder);
 fs.writeFileSync(path.join(folder,'release-signing.pem'),key.export({format:'pem',type:'pkcs8'}));
 const url='https://download.example.test/test.apk';
 const row=origin=>signRecord({id:'01234567-0000-4000-8000-0123456789ab',origin,platform:'android',version:'1.0.0',
    notes:'样例',at:new Date().toISOString(),size:0,sha256:digest(url),name:'demo.apk',url},key);
 const call=origin=>send('/v1/releases/list',proxy(origin),packet(origin,'releases/list'));
 for(const source of [primary,previous]){
  const raw=JSON.stringify([row(source)]);
  fs.writeFileSync(file,raw);
  for(const origin of [primary,previous]){
   const r=await call(origin);
   assert.equal(r.status,200);
   assert.equal(r.body.origin,origin);
   validateRecord(r.body.items[0],r.body.publicKey,origin);
   assert.equal(fs.readFileSync(file,'utf8'),raw);
  }
 }
 for(const bad of [{...row(previous),notes:'已改动'},row('https://other.example.test')]){
  fs.writeFileSync(file,JSON.stringify([bad]));
  assert.equal((await call(primary)).status,403);
 }
 assert.equal(hub.authenticate('providers',packet(previous,'providers'),{headers:proxy(previous),socket:{remoteAddress:'127.0.0.1'}}),actor.me.code);
 hub.revoke(actor.me.code);
 assert.equal((await call(previous)).status,401);
});

test('续期保留旧入口，自检用临时身份核对两种签名，错配或重定向停止',async t=>{
 const {open,dir}=setup(t);
 process.env.BIIN_PUBLIC_ORIGIN_ALIASES=previous;
 const hub=open(),file=path.join(dir,'baoying.sqlite3');
 const {address,request}=await serve(t,hub);
 const write=(name,content)=>fs.writeFileSync(path.join(dir,name),content);
 const openssl=(...args)=>execFileSync('openssl',args,{cwd:dir,stdio:'pipe'});
 const req=['req','-new','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-nodes'];
 openssl(...req,'-x509','-subj','/CN=TestCA','-keyout','ca.key','-out','ca.crt','-days','5');
 openssl(...req,'-subj','/CN=net.example.test','-keyout','tls.key','-out','leaf.csr');
 write('extensions','subjectAltName=DNS:net.example.test\nbasicConstraints=CA:FALSE\n');
 openssl('x509','-req','-in','leaf.csr','-CA','ca.crt','-CAkey','ca.key','-set_serial','1','-days','3','-extfile','extensions','-out','tls.crt');
 write('origin',primary);
 const common='BAOYING_ORIGIN='+primary+'\nBAOYING_PRIVATE_ADMIN=1\nBAOYING_PORT=8790\nBAOYING_DATA_DIR=/var/lib/biin-net/data\n'+
  'BIIN_TLS_ROLE=hub\nBIIN_UPSTREAM_PORT=8790\nBIIN_PUBLIC_ORIGIN_ALIASES='+previous+'\n';
 write('common',common);
 // Exercise the actual setup functions without running a system service or changing file ownership.
 if(process.platform==='linux'){
  const script=fs.readFileSync(new URL('../deploy/cloud/setup.sh',import.meta.url),'utf8');
  const fn=name=>script.match(new RegExp('^'+name+'\\(\\)\\{[\\s\\S]+?^\\}', 'm'))[0];
  const harness=['set -eu','die(){ exit 3; }','chgrp(){ :; }','role=hub; port=8790; edge=test; data=/var/lib/biin-net',
   'nodebin=$1; here=$2; cfg=$3; cert=$cfg/tls.crt; key=$cfg/tls.key',
   ...['parse','parse_admin','check_aliases','load','new_config'].map(fn),'load "$cfg"','new_config','cat "$next/common"'].join('\n');
  const renew=()=>spawnSync('bash',['-c',harness,'test',process.execPath,path.resolve('deploy/cloud'),dir],{encoding:'utf8'});
  const result=renew();
  assert.equal(result.status,0,result.stderr);
  assert.ok(result.stdout.split('\n').includes('BIIN_PUBLIC_ORIGIN_ALIASES='+previous));
  write('common',common+'BIIN_PUBLIC_ORIGIN_ALIASES='+previous+'\n');
  assert.notEqual(renew().status,0);
  write('common',common);
 }
 let wrong=false,redirect=false,blocked=false;
 t.mock.method(http,'request',(url,options,callback)=>request(address+url.pathname,options,callback));
 t.mock.method(https,'request',(url,options,callback)=>{
  const target=wrong?primary:url.origin;
  assert.equal(options.rejectUnauthorized,true);
  return request(address+url.pathname,{method:options.method,headers:{...options.headers,...proxy(target)},agent:false},res=>{
   if(redirect&&url.origin===previous)res.statusCode=308;
   if(blocked&&url.origin===previous&&url.pathname==='/v1/providers')res.statusCode=404;
   callback(res);
  });
 });
 assert.match(await checkHubInvites({dir,file}),/验签隔离通过/);
 assert.equal(hub.db.prepare('SELECT COUNT(*) AS n FROM nonces').get().n,0);
 assert.equal(hub.list().length,0);
 blocked=true;
 await assert.rejects(checkHubInvites({dir,file}),/旧协作入口的企业服务/);
 blocked=false;wrong=true;
 await assert.rejects(checkHubInvites({dir,file}),/验签检查未通过/);
 wrong=false;redirect=true;
 await assert.rejects(checkHubInvites({dir,file}),/重定向/);
 write('common',common.replace(previous+'\n','https://other.example.test\n'));
 await assert.rejects(checkHubInvites({dir,file,configOnly:true}),/旧协作入口配置有误/);
});

test('旧工作台只向已保存的协作域核实端口变更，接回原号和项目历史',async t=>{
 const {open,dir}=setup(t);
 process.env.BIIN_PUBLIC_ORIGIN_ALIASES=previous;
 const hub=open();
 const {address,request}=await serve(t,hub);
 const {default:dns}=await import('node:dns/promises');
 process.env.BIIN_ENROLLMENT_ORIGIN=previous;
 const {createOpcNetwork}=await import('../cloud/opc-network.mjs');
 const {cloudSecretStorage}=await import('../cloud/secrets.mjs');
 const seen=[];
 // Stub the outbound transport only. Both services execute the existing request protocol.
 t.mock.method(dns,'lookup',async hostname=>{
  assert.equal(hostname,host(previous));
  return [{family:4,address:'203.1.1.11'}];
 });
 t.mock.method(https,'request',(url,opts,done)=>{
  assert.equal(url.origin,previous);
  seen.push([opts.method,url.pathname]);
  return request(address+url.pathname,{method:opts.method,agent:false,headers:{...opts.headers,...proxy(previous)}},done);
 });
 const bridgeToken=randomBytes(32).toString('hex'),safe=cloudSecretStorage(bridgeToken);
 const workspace=createOpcNetwork({root:dir,bridgeToken,store:{snapshot:()=>({records:[]})}});
 const call=(op,body)=>workspace.handle({method:body?'POST':'GET',path:'/opc/'+op,body:body||{},actor:{source:'local',roles:['admin']}});
 const old=hub.invite({reserve:'123456'}).replace(primary,previous);
 const {me:{code}}=await call('join',{name:'样例工作室',invitation:old});
 const file=path.join(dir,'opc-connection.bin');
 const read=()=>JSON.parse(safe.decryptString(fs.readFileSync(file)));
 const links={order:'project'},financeLinks={settlement:'entry'};
 fs.writeFileSync(file,safe.encryptString(JSON.stringify({...read(),links,financeLinks})));
 hub.revoke(code);
 const {previous:info}=await call('state');
 const invitation=hub.invite({restore:code});
 const restore=ticket=>call('restore',{invitation:ticket,confirm:true,revision:info.revision});
 const before=fs.readFileSync(file);
 seen.length=0;
 await assert.rejects(restore(invitation.replace(primary,'https://other.example.test')),{status:409});
 assert.equal(seen.length,0);
 await assert.rejects(restore(invitation.replace(':9443',':8443')),{status:409});
 assert.deepEqual(seen,[['GET','/health']]);
 assert.deepEqual(fs.readFileSync(file),before);
 seen.length=0;
 const renewed=await restore(invitation);
 assert.deepEqual(seen.slice(0,2),[['GET','/health'],['POST','/v1/join']]);
 assert.equal(renewed.me.code,code);
 assert.equal(renewed.origin,previous);
 assert.deepEqual(read().links,links);
 assert.deepEqual(read().financeLinks,financeLinks);
});

test('工作台区分 308、上游异常和签名错误，拒绝重发并隐藏响应内容',async t=>{
 const {remote,opcProblem}=await import('../cloud/opc-network.mjs');
 const hits=[];
 const server=http.createServer((req,res)=>{
  hits.push(req.url);
  const status=hits.length===1?308:hits.length===2?502:401;
  res.writeHead(status,{Location:'/secret'}).end(status===401?JSON.stringify({error:'工作台签名校验未通过。'}):'private details');
 }).listen(0,'127.0.0.1');
 await once(server,'listening');
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 for(const key of ['HTTP-308','HTTP-502','SIGNATURE']){
  await assert.rejects(remote('http://127.0.0.1:'+server.address().port,'state',{}),e=>{
   assert.ok(opcProblem(e).includes('OPC-'+key));assert.doesNotMatch(opcProblem(e),/secret|private/);return true;
  });
 }
 assert.deepEqual(hits,Array(3).fill('/v1/state'));
 assert.match(opcProblem({code:'ENOTFOUND'}),/OPC-DNS/);
 assert.match(opcProblem({code:'ERR_TLS_CERT_ALTNAME_INVALID'}),/OPC-TLS/);
 assert.doesNotMatch(opcProblem(Error('secret')),/secret/);
});

test('工作台按实收偏移分片，旧签名与跨端口接续有效，其他包维持 2 MiB',async t=>{
 const {open,dir,packet}=setup(t);
 process.env.BIIN_PUBLIC_ORIGIN_ALIASES=previous;
 const hub=open(),{send}=await serve(t,hub);
 const ticket=readInvite(hub.invite({})).ticket;
 const actor=hub.process('join',packet(primary,'join',{ticket,name:'示例工作室'}));
 const key=generateKeyPairSync('ed25519').privateKey;
 const folder=path.join(dir,'releases'),catalog=path.join(folder,'catalog.json');
 fs.mkdirSync(folder);
 fs.writeFileSync(path.join(folder,'release-signing.pem'),key.export({format:'pem',type:'pkcs8'}));
 const limit=512*1024,bytes=randomBytes(4*limit+29);
 function release(platform,name,last){
  const id='01234567-0000-4000-8000-0123456789a'+last;
  fs.writeFileSync(path.join(folder,id),bytes);
  return signRecord({id,origin:primary,platform,version:'3.6.3',notes:'测试分片',at:new Date().toISOString(),
   name,size:bytes.length,sha256:digest(bytes),url:''},key);
 }
 const workspace=release('workspace','test.bup',1),mobile=release('harmony','test.hap',2);
 const rows=JSON.stringify([workspace,mobile]);
 fs.writeFileSync(catalog,rows);
 const request=(origin,id,offset)=>send('/v1/releases/file',proxy(origin),packet(origin,'releases/file',{id,offset}));
 const pieces=[];
 for(let offset=0;offset<bytes.length;){
  const origin=pieces.length%2?previous:primary;
  const {status,body}=await request(origin,workspace.id,offset);
  assert.equal(status,200);
  assert.equal(body.id,workspace.id);
  assert.equal(body.offset,offset);
  const part=Buffer.from(body.base64,'base64');
  assert.equal(part.length,Math.min(limit,bytes.length-offset));
  pieces.push(part);offset+=part.length;
 }
 assert.equal(pieces.length,5);
 assert.deepEqual(Buffer.concat(pieces),bytes);
 const unaligned=await request(primary,workspace.id,19);
 assert.deepEqual(Buffer.from(unaligned.body.base64,'base64'),bytes.subarray(19,19+limit));
 for(const offset of [-1,bytes.length,1.5])assert.equal((await request(primary,workspace.id,offset)).status,400);
 const other=await request(previous,mobile.id,0);
 assert.deepEqual(Buffer.from(other.body.base64,'base64'),bytes.subarray(0,2*1024*1024));
 assert.equal(fs.readFileSync(catalog,'utf8'),rows);
 fs.writeFileSync(catalog,JSON.stringify([{...workspace,withdrawn:true},mobile]));
 assert.equal((await request(primary,workspace.id,limit)).status,404);
 hub.revoke(actor.me.code);
 assert.equal((await request(previous,mobile.id,0)).status,401);
});
