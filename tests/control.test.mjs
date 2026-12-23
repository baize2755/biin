import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {randomUUID,generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {openHub,hubServer} from '../network/hub.mjs';
import {readInvite,signedBytes} from '../network/protocol.mjs';

const secret=()=>'Q3'+randomBytes(18).toString('base64url');
const activate=(s,p)=>({ticket:s.split('#setup=')[1],password:p});
async function fixture(t){
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'baoying-control-'));
 const gate=createServer().listen(0,'127.0.0.1');await once(gate,'listening');
 const port=gate.address().port,origin='http://127.0.0.1:'+port;
 gate.close();await once(gate,'close');
 const h=openHub(folder,{origin}),server=hubServer(h).listen(port,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{server.close();server.closeAllConnections();await once(server,'close');h.close();fs.rmSync(folder,{recursive:true,force:true,maxRetries:4})});
 function client(){
  let cookie='',csrf='';
  const api=async(p,b,status=200,extra={})=>{
   const response=await fetch(origin+'/admin/'+p,{method:b?'POST':'GET',headers:{origin,cookie,'x-baoying-csrf':csrf,'Content-Type':'application/json',...extra},body:b?JSON.stringify(b):undefined});
   const output=await response.json();assert.equal(response.status,status,p+': '+JSON.stringify(output.error||''));
   if(response.headers.get('Set-Cookie'))cookie=response.headers.get('Set-Cookie').split(';')[0];
   if(output.csrf)csrf=output.csrf;
   return output;
  };
  return {api,cmd:(b,status,extra)=>api('command',b,status,extra),state:(status)=>api('state',null,status)};
 }
 function workstation(){
  const keys=generateKeyPairSync('ed25519');
  const envelope=(operation,data={})=>{
   const packet={publicKey:keys.publicKey.export({format:'der',type:'spki'}).toString('base64url'),time:Date.now(),nonce:secret(),data};
   return {...packet,signature:sign(null,signedBytes(origin,operation,packet),keys.privateKey).toString('base64url')};
  };
  const run=(op,data)=>h.process(op,envelope(op,data));
  return {run,envelope,join:(ticket,name='北双')=>run('join',{ticket:readInvite(ticket).ticket,name})};
 }
 const root=client(),password=secret(),setup=h.issueSetup();
 assert.equal(h.adminReady(),false);
 await root.api('setup',activate(setup,password));assert.equal(h.adminReady(),true);
 return {h,client,root,password,setup,workstation,origin};
}
test('中台独立认证、一次性激活、跨站保护、角色、停用和密码恢复',async t=>{
 const {h,root,password,setup,client,workstation,origin}=await fixture(t);
 const guest=client();await guest.state(401);
 await guest.api('setup',activate(setup,password),410);
 assert.throws(()=>h.issueSetup(),{status:409});
 const owner=workstation();const code=owner.join(h.invite({admin:true})).me.code;
 await guest.api('login',{username:'member'+code,password},401);
 await root.cmd({action:'invite'},403,{origin:'https://not-this-host.example'});
 await root.cmd({action:'invite'},403,{'X-Baoying-CSRF':'bad'});
 await root.cmd({action:'invite',code:'618273'},409,{'X-Forwarded-Proto':'https'});
 assert.equal((await root.state()).invites.length,0);
 const setup2=await root.cmd({action:'account',username:'watch',role:'observer'});
 const staff=client();await staff.api('setup',activate(setup2.ticket,password));
 const s=await staff.state();assert.equal(s.members.length,1);assert.deepEqual(s.admins,[]);
 assert.equal(s.invites.length,0);assert.equal(s.admin.role,'observer');
 await staff.cmd({action:'revoke',code},403);
 await staff.api('releases/list',undefined,403);
 await staff.cmd({action:'invite'},403);
 await root.cmd({action:'role',username:'watch',role:'manager'});
 await staff.state(401);
 await staff.api('login',{username:'watch',password});
 assert.ok((await staff.cmd({action:'invite'})).ticket);
 await staff.cmd({action:'invite',invite:true},403);
 await staff.cmd({action:'revoke',code},403);
 await root.cmd({action:'enabled',username:'watch',enabled:false});await staff.state(401);
 await staff.api('login',{username:'watch',password},401);
 const reset=h.issueSetup({username:'admin',reset:true});
 await root.state(401);await root.api('setup',activate(reset,secret()));
 await root.api('logout',{});await root.state(401);
 const page=await fetch(origin+'/admin/');assert.ok(page.ok);assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);
});
test('中台可预分配柏应号，冻结隐藏工作室，原号重绑后旧签名失效',async t=>{
 const {h,root,workstation}=await fixture(t);
 const a=workstation(),b=workstation(),replacement=workstation();
 const invite=(await root.cmd({action:'invite',code:'435617',note:'虚构工作室',invite:true})).ticket;
 await root.cmd({action:'invite',code:'435617'},409);
 assert.equal(a.join(invite,'柏策').me.code,'435617');b.join(h.invite());
 const code='435617',prior=a.run('invite').invitation;
 await root.cmd({action:'permissions',code,invite:false,order:false,receive:false,publish:false});
 assert.throws(()=>replacement.join(prior),{status:410});
 assert.deepEqual(a.run('state').capabilities,{invite:false,order:false,receive:false,publish:false});
 assert.throws(()=>a.run('profile',{...a.run('state').me,services:[]}),{status:403});
 assert.equal(b.run('state').members[0].available,false);
 const suspended=()=>root.cmd({action:'suspend',code,suspended:true});
 await suspended();assert.throws(()=>a.run('state'),{status:403});
 assert.throws(()=>h.authenticate('releases/list',a.envelope('releases/list')),{status:403});
 assert.deepEqual(b.run('state').members,[]);
 await root.cmd({action:'suspend',code,suspended:false});assert.equal(a.run('state').me.code,code);
 const env=a.envelope('releases/list');assert.equal(h.authenticate('releases/list',env),code);
 assert.throws(()=>h.authenticate('releases/list',env),{status:409});
 await root.cmd({action:'recover',code},409);await root.cmd({action:'revoke',code});
 assert.throws(()=>a.run('state'),{status:401});
 const ticket=(await root.cmd({action:'recover',code})).ticket;
 assert.equal(replacement.join(ticket).me.code,code);assert.throws(()=>a.run('state'),{status:401});
 const fresh=await root.cmd({action:'invite',code:'435618'});
 const current=(await root.state()).invites.find(i=>i.code==='435618');
 await root.cmd({action:'cancelInvite',id:current.id});assert.throws(()=>a.join(fresh.ticket),{status:410});
 assert.ok((await root.cmd({action:'invite',code:'435618'})).ticket);
});
test('协作单监控只读取授权的网络摘要，隐藏委托备注、文件地址、原始密钥及共享财务',async t=>{
 const {h,root,workstation}=await fixture(t);
 const a=workstation(),b=workstation();a.join(h.invite(),'柏策');b.join(h.invite());
 const target=b.run('profile',{...b.run('state').me,bio:'hidden-bio',services:[{id:'camera',name:'摄影',unit:'天',group:'拍摄',priceCents:130000}]});
 const sent=a.run('order',{to:target.me.code,title:'现场摄制',scope:'hidden-brief',amountCents:130000,lines:[{id:'camera',qty:1}],profileVersion:target.me.version,due:'2027-03-01',payDue:'2027-03-08',requestId:randomUUID()}).orders[0];
 b.run('action',{id:sent.id,action:'accept',version:1,requestId:randomUUID()});
 h.db.prepare("UPDATE orders SET data=json_set(data,'$.projectView.finances','hidden-customer','$.projectView.materials','hidden-url') WHERE id=?").run(sent.id);
 const s=await root.state();assert.equal(s.orders[0].title,'现场摄制');assert.equal(s.orders[0].amountCents,130000);assert.equal(s.orders[0].status,'accepted');
 assert.doesNotMatch(JSON.stringify(s),/hidden-|setup_hash|password_hash|#join|publicKey|\.pem/);
 assert.ok(s.log.some(e=>e.name==='accept'));
});
