import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {once} from 'node:events';
import {createHash,generateKeyPairSync,randomBytes} from 'node:crypto';
import {openHub,hubServer} from '../network/hub.mjs';
import {HUB_FILES,HUB_VERSION,MAX_HUB_PACKAGE,buildHubPackage} from '../network/hub-update.mjs';

const version=HUB_VERSION.replace(/\d+$/,n=>String(Number(n)+1)),notes='合成升级包，验证中台自身升级。';
const password=()=> 'Qa3-'+randomBytes(18).toString('hex');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const ok=result=>{
 assert.equal(result.status,200,result.route+' '+(result.data.error||''));
 return result.data;
};
const denied=result=>assert.ok(result.status>=400&&result.status<500,result.route+' '+result.status);

async function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'biin-hub-api-'));
 const queue=path.join(root,'queue'),keyFile=path.join(root,'public.pem'),source=path.join(root,'source');
 const heartbeat=path.join(queue,'heartbeat'),ready=path.join(queue,'inbox/ready.biinhub');
 const keys=generateKeyPairSync('ed25519');
 fs.mkdirSync(path.dirname(ready),{recursive:true});
 fs.writeFileSync(keyFile,keys.publicKey.export({format:'pem',type:'spki'}));
 const pulse=()=>fs.writeFileSync(heartbeat,JSON.stringify(Date.now()));
 pulse();
 for(const name of HUB_FILES){
  const file=path.join(source,name);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,'// fixture '+name);
 }
 function build(v,key=keys.privateKey){
  fs.writeFileSync(path.join(source,'network/hub-update.mjs'),"export const HUB_VERSION='"+v+"';\n");
  return buildHubPackage(source,key.export({format:'pem',type:'pkcs8'}),notes);
 }
 const bytes=build(version),sha256=digest(bytes),origin='http://127.0.0.1:8790';
 const hub=openHub(path.join(root,'data'),{origin,upgrade:{queue,keyFile}});
 const server=hubServer(hub).listen(0,'127.0.0.1');
 await once(server,'listening');
 t.after(async()=>{
  const closed=once(server,'close');
  server.close();server.closeAllConnections();await closed;
  hub.close();fs.rmSync(root,{recursive:true,force:true,maxRetries:3});
 });
 function client(){
  let cookie='',csrf='';
  const request=async(route,body,extra={})=>{
   const binary=Buffer.isBuffer(body);
   const input=binary?body:body===undefined?undefined:Buffer.from(JSON.stringify(body));
   const headers={origin,host:new URL(origin).host,cookie,'x-baoying-csrf':csrf,
    'content-type':binary?'application/octet-stream':'application/json',...extra};
   const response=await new Promise((resolve,reject)=>{
    const req=http.request({host:'127.0.0.1',port:server.address().port,path:'/admin/'+route,
     method:input?'POST':'GET',headers,agent:false,signal:AbortSignal.timeout(8000)},resolve);
    req.on('error',reject);
    req.end(input);
   });
   let text='';
   for await(const chunk of response)text+=chunk;
   const data=JSON.parse(text);
   assert.ok(!text.includes(root)&&!text.includes('BEGIN PUBLIC KEY'));
   if(response.headers['set-cookie'])cookie=response.headers['set-cookie'][0].split(';')[0];
   if(data.csrf)csrf=data.csrf;
   return {route,status:response.statusCode,data};
  };
  return {
   request,
   setup:async(ticket,pw)=>ok(await request('setup',{ticket:ticket.split('#setup=')[1],password:pw})),
   status:()=>request('hub-upgrade/status'),
   upload:(data=bytes,extra)=>request('hub-upgrade/upload',data,extra),
   apply:(hash=sha256,extra)=>request('hub-upgrade/apply',{sha256:hash},extra),
   cancel:(hash=sha256,extra)=>request('hub-upgrade/cancel',{sha256:hash},extra)
  };
 }
 const owner=client(),pw=password();
 await owner.setup(hub.issueSetup(),pw);
 const events=()=>hub.db.prepare("SELECT name,member,details FROM events WHERE name LIKE 'hub.update.%' ORDER BY id").all();
 return {owner,client,pw,queue,keyFile,heartbeat,pulse,ready,bytes,sha256,build,events};
}

test('仅主管理员可使用自助升级，拒绝未登录、运营角色、跨站和失效会话',async t=>{
 const {owner,client,ready,pw}=await fixture(t);
 const guest=client(),manager=client();
 const account=ok(await owner.request('command',{action:'account',username:'tester',role:'manager'}));
 await manager.setup(account.ticket,password());
 for(const caller of [guest,manager]){
  denied(await caller.status());denied(await caller.upload());
  denied(await caller.apply());denied(await caller.cancel());
 }
 denied(await owner.upload(undefined,{origin:'https://other.example.test'}));
 denied(await owner.upload(undefined,{'x-baoying-csrf':'invalid'}));
 assert.equal(ok(await owner.status()).status,'idle');
 ok(await owner.upload());
 ok(await owner.request('logout',{}));
 denied(await owner.upload());
 ok(await owner.request('login',{username:'admin',password:pw}));
 assert.equal(ok(await owner.status()).status,'idle');
 denied(await owner.apply());
 assert.equal(fs.existsSync(ready),false);
});

test('拒绝无效、旧版、同版、超限包和错误密钥，更新程序离线时不可投递',async t=>{
 const {owner,ready,bytes,build,heartbeat,pulse,keyFile}=await fixture(t);
 const idle=ok(await owner.status());
 assert.equal(idle.currentVersion,HUB_VERSION);assert.equal(idle.enabled,true);
 const bad=Buffer.from(bytes);bad[bad.length-1]^=1;
 for(const body of [Buffer.from('invalid'),bad,build('3.6.0'),build(HUB_VERSION),build(version,generateKeyPairSync('ed25519').privateKey)])
  denied(await owner.upload(body));
 denied(await owner.upload(bytes,{'content-type':'application/json'}));
 denied(await owner.upload(bytes,{'content-length':String(MAX_HUB_PACKAGE+1)}));
 assert.equal(ok(await owner.status()).status,'idle');
 fs.utimesSync(heartbeat,new Date(0),new Date(0));
 assert.equal(ok(await owner.status()).enabled,false);
 denied(await owner.upload());
 pulse();
 ok(await owner.upload());
 fs.unlinkSync(heartbeat);
 denied(await owner.apply());
 pulse();
 fs.writeFileSync(keyFile,generateKeyPairSync('ed25519').publicKey.export({format:'pem',type:'spki'}));
 denied(await owner.apply());
 fs.unlinkSync(keyFile);
 denied(await owner.apply());
 assert.equal(fs.existsSync(ready),false);
});

test('验签暂存和确认绑定会话与摘要，取消不投递，并发升级至多提交一次',async t=>{
 const {owner,pw,client,bytes,sha256,ready,queue,events}=await fixture(t);
 const other=client();
 ok(await other.request('login',{username:'admin',password:pw}));
 const staged=ok(await owner.upload());
 assert.equal(staged.status,'staged');assert.equal(staged.sha256,sha256);
 assert.equal(staged.notes,notes);assert.equal(staged.version,version);assert.equal(staged.size,bytes.length);
 assert.equal(ok(await owner.status()).status,'staged');
 denied(await other.apply());denied(await other.cancel());denied(await other.upload());
 const hidden=ok(await other.status());
 assert.equal(hidden.enabled,false);assert.equal(hidden.notes,undefined);
 denied(await owner.apply('0'.repeat(64)));denied(await owner.cancel('0'.repeat(64)));
 denied(await owner.apply(sha256,{'x-baoying-csrf':'invalid'}));
 assert.equal(ok(await owner.cancel()).status,'idle');
 denied(await owner.apply());
 assert.equal(fs.existsSync(ready),false);
 ok(await owner.upload());
 const attempts=await Promise.all([owner.apply(),owner.apply()]);
 const accepted=attempts.find(r=>r.status===200);
 assert.ok(accepted);
 assert.equal(ok(accepted).status,'queued');
 denied(attempts.find(r=>r!==accepted));
 assert.deepEqual(fs.readFileSync(ready),bytes);
 const log=events();
 assert.deepEqual(log.map(e=>e.name),['hub.update.upload','hub.update.cancel','hub.update.upload','hub.update.apply']);
 for(const {details,member} of log){
  assert.equal(member,'ops:admin');
  assert.equal(JSON.parse(details).sha256,sha256);
  assert.ok(!details.includes(notes));
 }
 assert.equal(ok(await owner.status()).status,'queued');
 denied(await owner.upload());denied(await owner.cancel());
 fs.unlinkSync(ready);
 for(const status of ['running','rolledBack','failed','success']){
  const record={status,version,sha256,message:'合成运行状态',updatedAt:new Date().toISOString()};
  fs.writeFileSync(path.join(queue,'status.json'),JSON.stringify(record));
  const result=ok(await owner.status());
  assert.equal(result.status,status);assert.equal(result.sha256,sha256);assert.equal(result.version,version);
  if(status==='running')denied(await owner.upload());
 }
});
