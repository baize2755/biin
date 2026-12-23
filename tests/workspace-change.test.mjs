// Real HTTPS front and real managed workers, isolated directories and synthetic data.
import assert from 'node:assert/strict';
import test from 'node:test';
import {randomBytes,randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import {openHub,hubServer} from '../network/hub.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {firstOwnerFixture,firstOwnerForm,setupPath} from './first-owner-https-fixture.mjs';
import {filmledgerSource} from './filmledger-source.mjs';

const base='/ledger/api/',change=base+'workspace-change',desk=base+'maintenance';
const post=(body,headers)=>({method:'POST',body,headers});
const {username,password:currentPassword}=firstOwnerForm;
const password=randomBytes(23).toString('hex');
const raw=async(app,route,headers)=>app.public(route,{headers,raw:true});
function cookie(response,prefix='/ledger'){
 assert.equal(response.status,200,response.data?.error);
 return {Cookie:response.headers['set-cookie'].find(v=>v.split(/;\s*/).includes('Path='+prefix)).split(';')[0]};
}
async function open(app,credentials=firstOwnerForm){
 const token=await app.issue();
 const auth=cookie(await app.public(setupPath,post({token})),setupPath);
 return cookie(await app.public(setupPath+'/complete',post(credentials,auth)));
}
async function login(app,form={username,password:currentPassword}){
 return cookie(await app.public('/ledger/auth/login',post(form)));
}
async function wait(read,done){
 for(let i=0;i<300;i++){
  const result=await read().catch(()=>null);
  if(result&&done(result))return result;
  await delay(80);
 }
 assert.fail('临时工作台状态未在限时内就绪。');
}
async function backup(app,owner,purpose){
 const started=await app.public(desk,post({action:'backup',purpose,currentPassword,password},owner));
 assert.equal(started.status,202,started.data.error);
 const {data}=await wait(()=>app.public(desk,{headers:owner}),r=>r.data?.backup?.status!=='running');
 assert.equal(data.backup.status,'ready',data.backup.error);
 assert.equal(data.backup.purpose,purpose);
 assert.equal(data.backup.downloaded,false);
 assert.equal(data.movePaused,purpose==='move');
 return data.backup.id;
}
async function cutover(app,response){
 assert.equal(response.status,202,response.data.error);
 const {id}=response.data;
 assert.ok(id&&response.data.accepted);
 const finished=await wait(()=>app.public('/ledger/health',{headers:{'X-Workspace-Change':id}}),r=>r.data?.workspaceChange?.id===id);
 assert.deepEqual(finished.data.workspaceChange,{id,status:'completed'});
 assert.equal((await app.public('/ledger/health')).data.workspaceChange,undefined);
}
async function upload(app,owner,bytes,endpoint=change){
 const result=await app.public(endpoint,post({action:'start',size:bytes.length},owner));
 assert.equal(result.status,200,result.data.error);
 const {id,chunkSize}=result.data;
 assert.equal(chunkSize,4194304);
 for(let offset=0;offset<bytes.length;offset+=chunkSize){
  const data=bytes.subarray(offset,offset+chunkSize);
  const headers={...owner,'Content-Type':'application/octet-stream','X-Import-Id':id,'X-Import-Offset':String(offset)};
  if(!offset){
   const wrong=await app.public(endpoint+'/chunk',post(data,{...headers,'X-Import-Offset':'1'}));
   assert.equal(wrong.status,409);
  }
  const response=await app.public(endpoint+'/chunk',post(data,headers));
  assert.equal(response.status,200,response.data.error);
  assert.equal(response.data.offset,offset+data.length);
 }
 return id;
}
async function importLedger(app,owner){
 const {file,records}=filmledgerSource(path.dirname(app.dataRoot),1,5*1024*1024,{legacyRecords:true});
 const endpoint=desk+'/filmledger',id=await upload(app,owner,fs.readFileSync(file),endpoint);
 const preview=await app.public(endpoint,post({action:'preview',id},owner));
 assert.equal(preview.status,200,preview.data.error);
 const result=await app.public(endpoint,post({action:'confirm',id,currentPassword,confirm:true},owner));
 assert.equal(result.status,200,result.data.error);
 return records.find(r=>r.kind==='project').id;
}

test('接入协作后下载重置备份，后台刷新空委托仍能确认重置并重新登录',{timeout:90000},async t=>{
 const app=await firstOwnerFixture(t,{managed:true});if(!app)return;
 const owner=await open(app);
 let hub;
 const server=hubServer({process:(op,message)=>hub.process(op,message)});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>{server.closeAllConnections();server.close();hub?.close()});
 hub=openHub(path.join(path.dirname(app.dataRoot),'hub'),{origin:'http://127.0.0.1:'+server.address().port});
 const join=await app.public(base+'opc/join',post({name:'合成工作室',invitation:hub.invite()},owner));
 assert.equal(join.status,200,join.data?.error);
 const readOrders=()=>{
  const db=new DatabaseSync(path.join(app.dataRoot,'data','filmledger.sqlite3'),{readOnly:true});
  try{return JSON.parse(db.prepare("SELECT data FROM agency_calendar WHERE key='orders'").get().data)}
  finally{db.close()}
 };
 const poll=async()=>{
  const result=await app.public(base+'opc/partners',{headers:owner});
  assert.equal(result.status,200,result.data?.error);
  assert.equal(result.data.connected,true);
 };
 await poll();
 const before=readOrders();
 assert.deepEqual(before.orders,[]);
 const backupId=await backup(app,owner,'reset');
 assert.equal((await raw(app,desk+'/download/'+backupId,owner)).status,200);
 // Same read as the global background poll while the owner types the password.
 await poll();
 const after=readOrders();
 assert.notEqual(after.at,before.at);
 assert.deepEqual({...after,at:before.at},before);
 await cutover(app,await app.public(change,post({action:'reset',backupId,currentPassword,confirm:true},owner)));
 assert.equal((await app.public(base+'data',{headers:owner})).status,401);
 const headers=await login(app);
 const fresh=await app.public(base+'data',{headers});
 assert.equal(fresh.data.records.length,1);
 assert.equal(fresh.data.records[0].workspaceName,firstOwnerForm.brand);
 assert.equal((await app.public(base+'opc/partners',{headers})).data.connected,false);
});

test('重置必须由本次登录主账号完整下载保护备份，发现新数据则拒绝；重置后可再导入片场账本',{timeout:90000},async t=>{
 const app=await firstOwnerFixture(t,{managed:true});if(!app)return;
 const owner=await open(app),second=await login(app);
 const call=(input,headers=owner)=>app.public(change,post(input,headers));
 const start={action:'start',size:100};
 assert.equal((await call(start,{})).status,401);
 assert.equal((await call(start,{...owner,Origin:'https://other.invalid'})).status,403);
 assert.equal((await call(start,{...owner,'Content-Type':'text/plain'})).status,415);
 const begin=await call(start);
 assert.equal(begin.status,200,begin.data.error);
 const cancel={action:'cancel',id:begin.data.id};
 assert.equal((await call(cancel,second)).status,409);
 assert.equal((await call(cancel)).status,200);
 const reset={action:'reset',backupId:randomUUID(),currentPassword,confirm:true};
 assert.equal((await call(reset)).status,409);
 reset.backupId=await backup(app,owner,'reset');
 assert.equal((await call(reset)).status,409);
 const file=desk+'/download/'+reset.backupId;
 assert.equal((await app.public(desk,{headers:second})).data.backup,null);
 assert.equal((await raw(app,file,second)).status,404);
 assert.equal((await raw(app,file,{...owner,Range:'bytes=0-511'})).status,206);
 assert.equal((await call(reset)).status,409);
 assert.equal((await raw(app,file,owner)).status,200);
 assert.equal((await call(reset,second)).status,409);
 assert.equal((await call({...reset,confirm:false})).status,400);
 assert.equal((await call({...reset,currentPassword:'wrong-password'})).status,401);
 const invite=await app.public(base+'accounts',post({action:'invite',username:'second-admin',displayName:'另一管理员',roles:['admin']},owner));
 const admin=cookie(await app.public('/ledger/auth/activate',post({token:invite.data.activationToken,password:'QA-other-owner-demo-123'})));
 assert.equal((await call(start,admin)).status,403);
 assert.equal((await call(reset,admin)).status,403);
 const changed=await call(reset);
 assert.equal(changed.status,409);
 assert.match(changed.data.error,/本次未清空数据.*重新备份/);
 assert.equal((await app.public(base+'data',{headers:admin})).status,200);
 assert.equal((await call(start)).status,409);
 reset.backupId=await backup(app,owner,'reset');
 await raw(app,desk+'/download/'+reset.backupId,owner);
 await cutover(app,await call(reset));
 for(const headers of [owner,second,admin])assert.equal((await app.public(base+'data',{headers})).status,401);
 const fresh=await login(app);
 const {data}=await app.public(base+'data',{headers:fresh});
 assert.equal(data.records.length,1);
 assert.equal(data.records[0].workspaceName,firstOwnerForm.brand);
 assert.ok(!app.logs().includes(password)&&!app.logs().includes(currentPassword));
 const project=await importLedger(app,fresh);
 assert.ok((await app.public(base+'data',{headers:fresh})).data.records.some(r=>r.id===project));
 assert.equal((await call(start,fresh)).status,409);
});

test('整站搬家旧站暂停跨重启有效，分段上传试还原，用旧站账号登录新站，核对项目与原件',{timeout:90000},async t=>{
 const source=await firstOwnerFixture(t,{managed:true}),target=await firstOwnerFixture(t,{managed:true});
 if(!source||!target)return;
 const old=await open(source),project=await importLedger(source,old);
 const form={...firstOwnerForm,brand:'临时空站',username:'second-site',password:'New-Test-Site-QA-1398'};
 const owner=await open(target,form);
 const id=await backup(source,old,'move');
 const protectedFile=await raw(source,desk+'/download/'+id,old);
 assert.equal(protectedFile.status,200);
 assert.ok(protectedFile.data.length>4194304);
 const checkPaused=async()=>{
  assert.equal((await source.public(base+'data',{headers:old})).status,423);
  assert.equal((await source.public(base+'data',post({},old))).status,423);
  assert.equal((await source.public('/ledger/external-reimbursement/submit',post({}))).status,423);
  assert.equal((await source.public(change,post({action:'start',size:1024},old))).status,423);
  assert.equal((await source.public(desk,{headers:old})).data.movePaused,true);
  assert.match((await source.public('/ledger/',{headers:old})).data,/旧站已暂停使用/);
 };
 await checkPaused();await source.restart();await checkPaused();
 const resume=pw=>source.public(desk,post({action:'resume',currentPassword:pw},old));
 assert.equal((await resume('wrong-password')).status,401);
 assert.equal((await resume(currentPassword)).data.movePaused,false);
 assert.equal((await source.public(base+'data',{headers:old})).status,200);
 const again=await backup(source,old,'move');
 const archive=(await raw(source,desk+'/download/'+again,old)).data;
 const call=input=>target.public(change,post(input,owner));
 const badId=await upload(target,owner,archive);
 assert.equal((await call({action:'preview',id:badId,password:'wrong-backup-password'})).status,409);
 const session=await upload(target,owner,archive);
 const restore={action:'restore',id:session,confirm:true,currentPassword:form.password};
 assert.equal((await call(restore)).status,409);
 const ready=await upload(target,owner,archive);
 const preview=await call({action:'preview',id:ready,password});
 assert.equal(preview.status,200,preview.data.error);
 assert.equal(preview.data.summary.workspaceName,firstOwnerForm.brand);
 assert.ok(preview.data.summary.projects&&preview.data.summary.files);
 assert.equal((await target.public(base+'data',{headers:owner})).data.records.length,1);
 await cutover(target,await call({...restore,id:ready}));
 assert.equal((await target.public(base+'data',{headers:owner})).status,401);
 assert.equal((await target.public(base+'data',{headers:old})).status,401);
 assert.equal((await target.public('/ledger/auth/login',post(form))).status,401);
 const moved=await login(target);
 const data=(await target.public(base+'data',{headers:moved})).data;
 assert.ok(data.records.some(record=>record.id===project));
 const dir='data/attachments',files=fs.readdirSync(path.join(source.dataRoot,dir));
 assert.ok(files.length);
 for(const file of files)assert.ok(fs.readFileSync(path.join(source.dataRoot,dir,file)).equals(fs.readFileSync(path.join(target.dataRoot,dir,file))));
 await checkPaused();
 assert.ok(!target.logs().includes(password)&&!source.logs().includes(password));
});
