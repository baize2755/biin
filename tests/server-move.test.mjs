import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {PassThrough} from 'node:stream';
import test from 'node:test';
import assert from 'node:assert/strict';
import {LocalStore} from '../desktop/store.mjs';
import {createAgencyAccounts} from '../cloud/agency-accounts.mjs';
import {createServerMove} from '../cloud/server-move.mjs';
import {sourceHold} from '../cloud/workspace-change.mjs';
import {stageRelease,digestFile} from '../cloud/move-bundle.mjs';
import {firstOwnerFixture,firstOwnerForm,setupPath} from './first-owner-https-fixture.mjs';

const maintenance='/ledger/api/maintenance',route=maintenance+'/server-move';
const post=(body,headers)=>({body,headers,method:'POST'});
const {username,password:currentPassword}=firstOwnerForm;
const domain='new.example.test';
const identify={action:'identify',domain,port:22,username:'root',currentPassword};
const check={action:'check',verified:true,region:'outside',password:randomBytes(18).toString('hex')};
const start={action:'start',confirm:true,agreeTls:true,currentPassword};
function cookie(r,p='/ledger'){
 assert.equal(r.status,200,r.data.error);
 return {Cookie:r.headers['set-cookie'].find(s=>s.split(/;\s*/).includes('Path='+p)).split(';')[0]};
}
async function ownerSetup(app){
 const setup=cookie(await app.public(setupPath,post({token:await app.issue()})),setupPath);
 return cookie(await app.public(setupPath+'/complete',post(firstOwnerForm,setup)));
}
async function waitStatus(load,expected){
 for(let i=0;i<400;i++){
  const state=await load();
  if(state.stage===expected)return state;
  if(['failed','uncertain','completed'].includes(state.stage))assert.fail(state.message);
  await delay(50);
 }
 assert.fail('等待状态超时 '+expected);
}
test('自动搬家只允许标准云端启动环境；其他环境保留导入入口',async t=>{
 const app=await firstOwnerFixture(t,{managed:true});if(!app)return;
 const headers=await ownerSetup(app);
 const state=(await app.public(maintenance,{headers})).data;
 assert.equal(state.serverMove.enabled,false);
 assert.equal(state.workspaceSwapEnabled,true);
 assert.equal((await app.public(route,post(identify,headers))).status,409);
 assert.equal((await app.public(maintenance+'/filmledger',post({action:'start',size:1048},headers))).status,200);
});
test('主账号通过隔离 HTTPS 迁移到模拟空主机，真实备份、传输、接收和重启后禁止双写',{timeout:60000},async t=>{
 const app=await firstOwnerFixture(t,{managed:true,mockServerMove:true});if(!app)return;
 const auth=await ownerSetup(app);
 const second=cookie(await app.public('/ledger/auth/login',post({username,password:currentPassword})));
 const call=(body,headers=auth)=>app.public(route,post(body,headers));
 const state=async(headers=auth)=>{
  const response=await app.public(maintenance,{headers});
  const text=JSON.stringify(response.data);
  for(const value of [check.password,auth.Cookie,currentPassword,app.dataRoot])assert.ok(!text.includes(value));
  return response.data.serverMove;
 };
 const stage=s=>waitStatus(()=>state(),s);
 assert.equal((await state()).enabled,true);
 assert.equal((await call(identify,{})).status,401);
 assert.equal((await call(identify,{...auth,Origin:'https://example.invalid'})).status,403);
 assert.equal((await call(identify,{...auth,'Content-Type':'text/plain'})).status,415);
 assert.equal((await call({...identify,domain:'file:///tmp/xx'})).status,400);
 assert.equal((await call({...identify,currentPassword:'wrong-password'})).status,401);
 assert.equal((await call(identify)).status,202);
 const first=await stage('identity');
 assert.equal((await state(second)).stage,'busy');
 assert.equal((await call({...check,id:first.id},second)).status,409);
 assert.equal((await call({...check,id:first.id,verified:false})).status,400);
 assert.equal((await call({...start,id:first.id})).status,409);
 assert.equal((await call({action:'cancel',id:first.id})).status,202);
 assert.equal((await state()).stage,'idle');
 assert.equal((await call(identify)).status,202);
 const {id}=await stage('identity');
 assert.notEqual(id,first.id);
 assert.equal((await call({...check,id})).status,202);
 await stage('ready');
 assert.equal((await call({...start,id,agreeTls:false})).status,400);
 assert.equal((await call({...start,id,confirm:false})).status,400);
 assert.equal((await call({...start,id,currentPassword:'wrong-password'})).status,401);
 assert.equal((await app.public(maintenance,post({action:'backup'},auth))).status,409);
 assert.equal((await app.public('/ledger/api/data',{headers:auth})).status,200);
 assert.equal((await call({...start,id})).status,202);
 assert.notEqual((await call({...start,id})).status,202);
 assert.equal((await stage('completed')).paused,true);
 const dest=path.join(path.dirname(app.dataRoot),'receiver','data');
 const store=new LocalStore(path.join(dest,'data'));
 try{
  const accounts=createAgencyAccounts({store});
  assert.equal(accounts.authenticate(auth.Cookie.split('=')[1]),null);
  assert.equal((await accounts.login({username,password:currentPassword})).actor.username,username);
  assert.equal(store.snapshot().records[0].workspaceName,firstOwnerForm.brand);
 }finally{store.close()}
 for(const value of [check.password,currentPassword,auth.Cookie])assert.ok(!app.logs().includes(value));
 for(const name of fs.readdirSync(path.dirname(app.dataRoot)))assert.ok(!name.startsWith('.biin-outgoing-'));
 await app.restart();
 assert.equal((await state()).stage,'completed');
 assert.equal((await app.public(maintenance,post({action:'resume',currentPassword},auth))).status,409);
 assert.equal((await app.public('/ledger/api/data',{headers:auth})).status,423);
});

function scratch(t){
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'biin-move-'));
 t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 return base;
}
for(const fault of ['dns','preflight','install','archive','verified','activate','https']){
 test('搬家中断保护 '+fault,async t=>{
  const root=path.join(scratch(t),'data'),hold=sourceHold(root);
  const stdin=new PassThrough(),stdout=new PassThrough();
  let attempt=0,activated=false,paused=false;
  const options={root,enabled:true,hold,pause(){hold.pause();paused=true},available:()=>true,
   loadTransport:async()=>({
    resolveDestination:async()=>({domain,username:'root',port:22,ip:fault==='dns'&&attempt++?'192.0.2.2':'192.0.2.1'}),
    inspectHost:async()=>'SHA256:example',openDestination:async()=>({stdin,stdout,stop(){stdin.destroy();stdout.destroy()}})
   }),
   async bundle(job){
    fs.writeFileSync(path.join(job.folder,'program.tar.gz'),'p');
    return {size:1,digest:'program',requiredBytes:1};
   },
   async makeBackup(job,dir,file){
    if(fault==='archive')throw Error('confidential');
    fs.writeFileSync(file,'b');return {size:1,digest:'backup'};
   },
   async verifyHealth(){throw Error('confidential')}
  };
  stdin.on('data',chunk=>{
   const line=chunk.toString();
   if(line.startsWith(domain))stdout.write(fault==='preflight'?'ERROR TARGET\n':'READY\n');
   if(line==='p')stdout.write(fault==='install'?'ERROR TLS\n':'INSTALLED\n');
   if(line==='b')stdout.write(fault==='verified'?'ERROR BACKUP\n':'VERIFIED\n');
   if(line==='ACTIVATE\n'){activated=true;stdout.end(fault==='activate'?'':'ACTIVE\n')}
  });
  const move=createServerMove(options);
  const view=()=>move.view('session');
  const call=input=>move.handle({input,identity:'session',authenticate(){},reauthenticate:async()=>{}});
  await call({...identify});
  const {id}=await waitStatus(view,'identity');
  await call({...check,id});
  if(!['dns','preflight'].includes(fault)){
   await waitStatus(view,'ready');await call({...start,id});
  }
  const committed=['activate','https'].includes(fault);
  const done=await waitStatus(view,committed?'uncertain':'failed');
  assert.ok(!JSON.stringify(done).includes('confidential'));
  assert.equal(activated,committed);
  assert.equal(hold.active(),committed);
  assert.equal(paused,!['dns','preflight','install'].includes(fault));
  if(committed){
   const boot=createServerMove({...options,hold:sourceHold(root)});
   assert.equal(boot.locked(),true);
   assert.equal(boot.view().stage,'uncertain');
  }
 });
}
test('标准程序包可复现且隔离业务目录，拒绝链接和额外配置',{skip:process.platform!=='linux'},async t=>{
 const tmp=scratch(t),base=path.join(tmp,'base'),app=path.join(base,'app'),runtime=path.join(base,'node');
 for(const name of ['tools','cloud','desktop','lib','network']){
  fs.mkdirSync(path.join(app,name),{recursive:true,mode:0o700});
  fs.writeFileSync(path.join(app,name,'example.mjs'),'program',{mode:0o644});
 }
 for(const file of ['app/start.mjs','move-setup.sh','preflight.mjs','front.mjs','node'])fs.writeFileSync(path.join(base,file),'content');
 fs.writeFileSync(path.join(base,'private.secret'),'test');
 const pack=()=>stageRelease({base,folder:fs.mkdtempSync(path.join(tmp,'job-')),runtime,uid:process.getuid(),trustRoot:tmp});
 const packed=pack();
 assert.equal(await digestFile(packed),await digestFile(pack()));
 const files=execFileSync('/usr/bin/tar',['-tzf',packed],{encoding:'utf8'});
 assert.ok(files.includes('runtime/node')&&files.includes('deploy/cloud/setup.sh')&&!files.includes('private.secret'));
 const bad=path.join(app,'tools','private.json');
 fs.writeFileSync(bad,'private');assert.throws(pack);
 fs.unlinkSync(bad);fs.symlinkSync(runtime,path.join(app,'cloud','bad.mjs'));assert.throws(pack);
});
