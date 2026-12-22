// Real loopback-only release test. All credentials and ledgers are disposable.
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import {randomBytes,generateKeyPairSync,sign} from 'node:crypto';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import {gunzipSync,gzipSync} from 'node:zlib';
import {openHub,hubServer} from '../network/hub.mjs';
import {signedBytes,readInvite} from '../network/protocol.mjs';
import {remote} from '../cloud/opc-network.mjs';
import {packProgram,digest,validateRecord} from '../lib/update-format.mjs';
import {VERSION} from '../lib/ledger.mjs';
import {writeZip} from '../desktop/archive.mjs';
import {restore} from '../tools/safecopy.mjs';
import { issueFirstOwner, waitForWorkspace } from './first-owner-fixture.cjs';
const source=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'ota-qa-')),company=path.join(root,'company');
const home=process.env.TEST_WORKSPACE_DIR||source;
const host='http://127.0.0.1:',origin=host+'19492',workspace=host+'19491';
const hub=openHub(path.join(root,'network'),{origin}),server=hubServer(hub);
const password='Qx7A'+randomBytes(4).toString('hex'),wait=t=>new Promise(r=>setTimeout(r,t));
const headers={};let csrf,child;
async function ask(base,p,body,expected=200){
 const binary=Buffer.isBuffer(body);
 const res=await fetch(base+p,{method:body===undefined?'GET':'POST',headers:{origin:base,...(headers[base]?{cookie:headers[base]}:{}),...(csrf&&base===origin?{'x-baoying-csrf':csrf}:{}),'content-type':binary?'application/octet-stream':'application/json'},body:binary?body:body!==undefined?JSON.stringify(body):undefined});
 const cookies=res.headers.getSetCookie();
 const cookie=cookies.find(line=>/^[^=]+=[^;]+;/.test(line))||cookies[0];
 if(cookie)headers[base]=cookie.split(';')[0];
 let data=await res.json();assert.equal(res.status,expected,p.split('?')[0]+' '+res.status+' '+(data.error||''));return data;
}
const post=(p,body,status)=>ask(workspace,'/ledger/api/'+p,body,status);
const list=()=>post('updates/status');
const publish=(platform,version,name,bytes,expected,url='',sha256='')=>ask(origin,'/admin/releases/publish?'+new URLSearchParams({platform,version,name,notes:'虚构网络版本联调',url,sha256}),bytes,expected);
function harmonyFixtures(){
 const sourceFile=path.join(root,'unsigned-fixture.hap');
 const moduleInfo=Buffer.from(JSON.stringify({app:{bundleName:'com.biin.workspace',versionName:'1.0.0'}}));
 writeZip(sourceFile,[{name:'module.json',bytes:moduleInfo},{name:'fixture.bin',bytes:Buffer.alloc(9*1024*1024)}]);
 const unsigned=fs.readFileSync(sourceFile),end=unsigned.length-22,central=unsigned.readUInt32LE(end+16);
 // A synthetic sign-block shape tests archive screening. It is not an installable HAP.
 const footer=Buffer.alloc(35),tail=Buffer.from(unsigned.subarray(central));
 footer.writeUInt32LE(1,3);footer.writeBigUInt64LE(BigInt(footer.length),7);
 footer.write('<hap sign block>',15);footer.writeUInt32LE(3,31);
 tail.writeUInt32LE(central+footer.length,tail.length-6);
 const hap=Buffer.concat([unsigned.subarray(0,central),footer,tail]);
 const packed=path.join(root,'fixture.app');
 writeZip(packed,[{name:'pack.info',bytes:Buffer.from('{}')},{name:'entry-default.hap',bytes:hap}]);
 return {unsigned,hap,app:fs.readFileSync(packed)};
}
async function channels(){
 const empty=Buffer.alloc(0),zip=Buffer.from([80,75,3,4,1,2,3,4]),msi=Buffer.from('d0cf11e0a1b11ae1','hex'),pkg=Buffer.from('xar!sample');
 const exe=Buffer.alloc(2*1024*1024+23);
 exe.write('MZ');exe.writeUInt32LE(64,60);exe.write('PE',64);
 await publish('windows-cloud','1.0.0','fixture.pkg',pkg,400);
 await publish('windows-cloud','1.0.0','fixture.exe',zip,400);
 await publish('windows-cloud','1.0.0','fixture.exe',exe,409,'',digest(msi));
 await publish('windows-cloud','1.0.0','fixture.exe',exe,200,'',digest(exe));
 await publish('windows-local','1.0.0','fixture.msi',msi);
 await publish('macos-local','1.0.0','fixture.pkg',pkg);
 await publish('macos-cloud','1.0.0','',empty,400,'http://example.invalid/demo.pkg',digest(pkg));
 await publish('macos-cloud','1.0.0','',empty,400,'https://example.invalid/demo.pkg');
 await publish('macos-cloud','1.0.0','',empty,200,'https://example.invalid/demo.pkg',digest(pkg));
 await publish('windows-hub','1.0.0','fixture.zip',zip);
 await publish('macos-hub','1.0.0','fixture.pkg',pkg);
 const harmony=harmonyFixtures();
 await publish('harmony','1.0.0','fixture.hap',harmony.hap,400);
 await publish('harmony','1.0.0','fixture.hap',zip,400,'',digest(zip));
 await publish('harmony','1.0.0','fixture.hap',harmony.unsigned,400,'',digest(harmony.unsigned));
 await publish('harmony','1.0.0','fixture.hap',harmony.hap,409,'',digest(zip));
 await publish('harmony','1.0.0','fixture.hap',harmony.hap,200,'',digest(harmony.hap));
 await publish('harmony','1.1.0','fixture.app',harmony.app,200,'',digest(harmony.app));
 await publish('harmony','1.2.0','',empty,400,'https://appgallery.huawei.com.example.invalid/app/C123456');
 await publish('harmony','1.2.0','',empty,200,'https://appgallery.huawei.com/#/app/C123456');
 const admin=await ask(origin,'/admin/releases/list'),hubPackage=admin.items.find(m=>m.platform==='macos-hub');
 const ownerURL=origin+'/admin/releases/download?id='+hubPackage.id;
 assert.equal((await fetch(ownerURL)).status,401);
 const reply=await fetch(ownerURL,{headers:{cookie:headers[origin]}});
 assert.equal(reply.status,200);assert.deepEqual(Buffer.from(await reply.arrayBuffer()),pkg);
 const {privateKey,publicKey}=generateKeyPairSync('ed25519');
 function call(op,data){
  const env={data,publicKey:publicKey.export({format:'der',type:'spki'}).toString('base64url'),time:Date.now(),nonce:randomBytes(20).toString('base64url')};
  env.signature=sign(null,signedBytes(origin,op,env),privateKey).toString('base64url');
  return remote(origin,op,env)
 }
 const {ticket}=readInvite(hub.invite({admin:false}));
 await call('join',{ticket,name:'独立升级测试',city:'杭州'});
 const legacy=await call('releases/list',{});
 assert(legacy.items.some(m=>m.platform==='workspace'));
 assert(legacy.items.every(m=>['workspace','harmony','ios','android'].includes(m.platform)));
 const current=await call('releases/list',{catalog:2});
 assert(!current.items.some(m=>m.platform.endsWith('-hub')));
 await assert.rejects(call('releases/file',{id:hubPackage.id,offset:0}),e=>e.status===404);
 if(!process.env.TEST_WORKSPACE_DIR){
  const member=await list();assert(member.trusted);
  const downloads=member.items.filter(m=>m.platform.includes('-'));
  assert.equal(downloads.length,4);
  const item=downloads.find(m=>m.platform==='windows-cloud');
  await post('updates/install',{id:item.id,password,confirm:true,sha256:item.sha256},409);
  const dl=await fetch(workspace+'/ledger/api/updates/download?id='+item.id,{headers:{cookie:headers[workspace]}});
  assert.equal(dl.status,200);assert.deepEqual(Buffer.from(await dl.arrayBuffer()),exe);
  const native=await post('updates/harmony/status');
  assert.equal(native.trusted,true);assert.equal(native.items.length,3);
  assert.ok(native.items.every(row=>row.platform==='harmony'));
  const selected=native.items.find(row=>row.name.endsWith('.hap'));
  const download=workspace+'/ledger/api/updates/harmony/download?id=';
  assert.equal((await fetch(download+selected.id+'&offset=0')).status,401);
  const auth={headers:{cookie:headers[workspace]}};
  assert.equal((await fetch(download+item.id+'&offset=0',auth)).status,404);
  assert.equal((await fetch(download+selected.id+'&offset=3',auth)).status,400);
  const chunkSize=8*1024*1024;
  const chunks=[];
  for(let offset=0;offset<harmony.hap.length;offset+=chunkSize){
   const response=await fetch(download+selected.id+'&offset='+offset,auth);
   assert.equal(response.status,200);
   chunks.push(Buffer.from(await response.arrayBuffer()));
  }
  assert.deepEqual(Buffer.concat(chunks),harmony.hap);
  assert.equal(digest(Buffer.concat(chunks)),selected.sha256);
  await ask(origin,'/admin/releases/withdraw',{id:selected.id});
  assert.equal((await fetch(download+selected.id+'&offset=0',auth)).status,404);
 }
 console.log('Desktop and mobile channels, HTTPS and SHA-256, owner-only administration packages, old catalog and multichunk downloads checked');
}
const fake=(v,bad=false)=>{
 const doc=JSON.parse(gunzipSync(packProgram(source,VERSION)));
 doc.version=v;
 for(const row of doc.files.filter(x=>['lib/ledger.mjs','cloud/public/app.js','cloud/server.mjs'].includes(x.path))){
  let s=Buffer.from(row.base64,'base64').toString('utf8');
  if(row.path==='cloud/server.mjs'){if(bad)s='throw Error("test preflight failure");\n'+s}
  else s=s.replaceAll(VERSION,v);
  row.hash=digest(s);row.base64=Buffer.from(s).toString('base64')
 }
 return gzipSync(JSON.stringify(doc))
};
async function start(){
 const env={...process.env,BAICE_PUBLIC_ORIGIN:'',BAICE_DISABLE_OTA:'',AI_INTERNAL_URL:'',LEDGER_DATA_DIR:company,LEDGER_PORT:'19491'};
 child=spawn(process.execPath,['start.mjs','--no-open'],{cwd:home,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
 child.stdout.resume();
 child.stderr.on('data',b=>console.error(String(b).slice(0,220)));
 await waitForWorkspace(workspace,child);
}
async function stop(){
 if(!child||child.exitCode!==null||child.signalCode!==null)return;
 const done=once(child,'exit');child.kill();await done;
}
async function change(item,version,success){
 const data={id:item.id,password,confirm:true,sha256:item.sha256};
 await post('updates/install',data,202);
 for(let k=0;k<150;k++){
  try{const s=await list();if(s.last?.version===item.version&&s.current===version&&s.last.status===(success?'installed':'failed'))return s.last}catch{}
  await wait(250)
 }
 throw Error('升级超时 '+version)
}
try{
 server.listen(19492,'127.0.0.1');await once(server,'listening');
 let ticket=hub.issueSetup().split('#setup=')[1];
 const auth=await ask(origin,'/admin/setup',{ticket,password});csrf=auth.csrf;
 await start();
 const token=await issueFirstOwner(workspace,{dataDirectory:company});
 await ask(workspace,'/ledger/auth/setup',{token});
 await ask(workspace,'/ledger/auth/setup/complete',{username:'admin',password,month:'2026-12',brand:'测试工作室'});
 const j=await post('opc/join',{name:'测试工作室',city:'杭州',invitation:hub.invite({admin:false})});assert(j.connected);
 const startData=await post('data');
 await post('data',{revision:startData.revision,ops:[{action:'save',record:{id:'fixture-project',kind:'project',name:'本机升级验证项目',contract:1000,rate:6,status:'制作中',budget:200,categoryId:'tvc'}}]});
 const bytes=Buffer.from('旧项目里的拍摄要求。2026-12。仅测试用。');
 const fixture=await post('drive/upload?projectId=fixture-project&name=fixture-brief.txt',bytes);
 const verifyFile=async()=>{
   const r=await fetch(workspace+'/ledger/api/drive/file/'+fixture.id,{headers:{cookie:headers[workspace]}});
   assert.equal(r.status,200);assert.deepEqual(Buffer.from(await r.arrayBuffer()),bytes);
 };
 await verifyFile();
 const previous=await post('data');assert(previous.records.some(r=>r.id==='fixture-project'));console.log('enrolled');
 const first=await list();assert(!first.trusted);
 const [major,minor,patch]=VERSION.split('.'),real=!!process.env.BAICE_TEST_RELEASE_BUNDLE,
 v=real?VERSION:major+'.'+minor+'.'+(Number(patch)+1),v2=major+'.'+minor+'.'+(Number(patch)+(real?1:2));
 console.log('initial version',first.current);
 await publish('workspace',v,'bogus.bup',Buffer.from('invalid'),400);
 await publish('workspace',v,'Baice.bup',real?fs.readFileSync(process.env.BAICE_TEST_RELEASE_BUNDLE):fake(v));
 const release=(await list()).items[0];assert(release.version===v);
 assert.throws(()=>validateRecord({...release,version:v2},first.publicKey,origin));
 await post('updates/install',{id:release.id,sha256:release.sha256,password,confirm:true},409);
 await post('updates/trust',{fingerprint:'0'.repeat(64),origin,verified:true},409);
 await post('updates/trust',{fingerprint:first.fingerprint,origin,verified:true});
 await publish('ios','1.0.0','',Buffer.alloc(0),200,'https://apps.apple.com/');
 const appbytes=Buffer.from([80,75,3,4,1,2,3,4]);
 await publish('android','1.0.0','fixture.apk',appbytes);
 const app=(await list()).items.find(x=>x.platform==='android');
 const dl=await fetch(workspace+'/ledger/api/updates/download?id='+app.id,{headers:{cookie:headers[workspace]}});
 assert.deepEqual(Buffer.from(await dl.arrayBuffer()),appbytes);
 await ask(origin,'/admin/releases/withdraw',{id:app.id});assert(!(await list()).items.find(x=>x.id===app.id));
 await channels();
 console.log('invalid package, altered manifest and untrusted publisher blocked; download/withdraw passed');
 const status=await change(release,v,true);
 assert.deepEqual((await post('data')).records,previous.records);
 await verifyFile();console.log('3.2 fixture attachment bytes preserved');assert.equal((await post('assistant/status')).mode,'agent_plan');assert.equal((await post('drive/project?projectId=fixture-project')).project.id,'fixture-project');
 restore({archive:status.archive,password,destination:path.join(root,'restored')});
 console.log('upgrade '+v+' passed, encrypted restore OK');
 await stop();await start();
 assert.equal(await issueFirstOwner(workspace,{dataDirectory:company,expectedStatus:409}),undefined);
 await ask(workspace,'/ledger/auth/login',{username:'admin',password});assert.equal((await list()).current,v);
 await publish('workspace',v2,'bad-start.bup',fake(v2,true));
 await change((await list()).items.find(x=>x.version===v2),v,false);
 assert.deepEqual((await post('data')).records,previous.records);
 await verifyFile();console.log('restart persistence and failed release preflight retained '+v);
}finally{await stop();server.closeAllConnections();server.close();hub.close()}
