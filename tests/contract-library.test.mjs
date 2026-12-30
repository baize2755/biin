import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createContractLibrary} from '../network/contract-library.mjs';
import {openHub,hubServer} from '../network/hub.mjs';
import {initializeStore} from '../desktop/store.mjs';
import {syncContractTemplates} from '../desktop/contract-service.mjs';
import {fillDocx,inspectDocx} from '../desktop/docx.mjs';
import {issueFirstOwner} from './first-owner-fixture.cjs';
import {firstOwnerForm} from './first-owner-https-fixture.mjs';

const content=fs.readFileSync(new URL('../assets/sample-contract.docx',import.meta.url)).toString('base64');
const fields=JSON.parse(fs.readFileSync(new URL('../assets/sample-contract-fields.json',import.meta.url))).fields.slice(0,4);
const sample={id:'sample-a',name:'测试合同',role:'甲方',content,fields};
const seeds=[sample,{...sample,id:'sample-b',role:'乙方'},{...sample,id:'sample-c',name:'测试合同简版'}];
const secret=()=>randomBytes(24).toString('hex');
function temporary(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'biin-library-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 return dir;
}
function library(dir,initial){
 const db=new DatabaseSync(path.join(dir,'hub.sqlite'));
 db.exec('CREATE TABLE IF NOT EXISTS config(key TEXT PRIMARY KEY,value TEXT)');
 const commit=fn=>{
  db.exec('BEGIN IMMEDIATE');
  try{const result=fn();db.exec('COMMIT');return result}
  catch(e){db.exec('ROLLBACK');throw e}
 };
 const events=[],audit=(...event)=>events.push(event);
 try{
  const lib=createContractLibrary({db,commit,audit,initial});
  return {admin:body=>commit(()=>lib.admin(body,'operator')),list:()=>lib.serve('123456',{}).items,
    serve:data=>lib.serve('123456',data),events,close:()=>db.close()};
 }catch(e){db.close();throw e}
}

test('一次性导入原子执行，后续空包与同版重装均保留替换或停用的模板',t=>{
 const dir=temporary(t);
 library(dir,[]).close();
 assert.throws(()=>library(dir,[sample,{...sample,id:'invalid',content:'bad'}]));
 assert.deepEqual(libraryCount(),0);
 function libraryCount(){const service=library(dir,[]);try{return service.list().length}finally{service.close()}}
 const lib=library(dir,seeds);
 assert.equal(lib.list().length,3);
 const [first,second]=lib.list();
 assert.equal(first.role,'甲方');assert.equal(second.role,'乙方');
 assert.equal(first.fieldCount,4);
 assert.ok(!JSON.stringify(lib.events).includes(content));
 const change={action:'save',...first,name:'新修订',fields};
 lib.admin(change);
 assert.throws(()=>lib.admin(change),{status:409});
 lib.admin({...second,action:'enable',enabled:false});
 assert.throws(()=>lib.serve(first),{status:409});
 assert.throws(()=>lib.serve(second),{status:409});
 assert.throws(()=>lib.admin({...second,action:'save',fields}),{status:409});
 lib.close();
 for(const batch of [[],seeds]){
  const reopened=library(dir,batch);
  assert.equal(reopened.list().length,2);
  const item=reopened.list().find(r=>r.id===first.id);
  assert.equal(item.name,'新修订');assert.equal(item.revision,2);
  assert.equal(reopened.serve(item).item.content,content);
  assert.equal(reopened.admin({action:'list'}).items.length,3);
  assert.deepEqual(reopened.events,[]);
  reopened.close();
 }
});

test('拒绝模板锚点篡改、原件错误、重复或越权字段，工作台再次验证下载内容并在写入异常时清理原件',async t=>{
 const dir=temporary(t),lib=library(dir,[sample]),store=initializeStore(path.join(dir,'local'));
 t.after(()=>{store.close();lib.close()});
 const [remote]=lib.list(),first=fields[0];
 for(const invalid of [{...first,original:'错误锚点'},{...first,id:'constructor'},{...first,binding:'partyA.password'}]){
  assert.throws(()=>lib.admin({...remote,action:'save',fields:[invalid]}),{status:422});
 }
 assert.throws(()=>lib.admin({...remote,action:'save',fields:[first,first]}),{status:422});
 assert.throws(()=>lib.admin({...remote,action:'save',content:'bad'}),{status:422});
 const opc={providerIdentity:()=>secretKey,callProvider:async body=>lib.serve(body)};
 let secretKey='test';
 const sync=(props={})=>syncContractTemplates({opc,store,authorize:async()=>{},exclusive:fn=>fn(),saveOps:async()=>{throw Error('写入失败')},...props});
 await assert.rejects(sync({opc:{...opc,callProvider:async body=>{
  const data=lib.serve(body);if(data.item)data.item.name='修改过的名称';return data;
 }}}),/重新同步/);
 await assert.rejects(sync({authorize:async()=>{secretKey='renewed'}}),/连接已变化/);
 await assert.rejects(sync(),/未能保存/);
 assert.equal(store.sqlite.prepare('SELECT count(*) AS n FROM ledger_uploads').get().n,0);
 assert.deepEqual(fs.readdirSync(store.attachments),[]);
});

test('主管理员发布、成员签名同步、原件可填写，幂等保留本地编辑，禁用或撤销后不再下发',async t=>{
 const dir=temporary(t),old=process.env,bridgeToken=secret(),target={};
 const server=hubServer(target).listen(0,'127.0.0.1');await once(server,'listening');
 const origin='http://127.0.0.1:'+server.address().port;
 const hub=openHub(path.join(dir,'hub'),{origin});Object.assign(target,hub);
 let studio;
 t.after(async()=>{
  await studio?.shutdownForUpdate();process.env=old;
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));hub.close();
 });
 function admin(){
  let cookie='',csrf='';
  return async(page,body,status=200,cross=false)=>{
   const response=await fetch(origin+'/admin/'+page,{method:'POST',headers:{origin,cookie,'Content-Type':'application/json','X-Baoying-Csrf':cross?'wrong':csrf},body:JSON.stringify(body)});
   const data=await response.json();assert.equal(response.status,status,data.error);
   if(data.csrf)csrf=data.csrf;
   if(response.headers.has('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];
   return data;
  };
 }
 const root=admin(),observer=admin(),setup=ticket=>({ticket:ticket.split('#setup=')[1],password:'Q3'+secret()});
 await root('templates',{action:'list'},401);
 await root('setup',setup(hub.issueSetup()));
 const invite=await root('command',{action:'account',username:'viewer',role:'observer'});
 await observer('setup',setup(invite.ticket));
 await observer('templates',{action:'list'},403);
 await root('templates',{action:'list'},403,true);
 const {info}=await root('templates',{action:'inspect',content});
 assert.ok(info.paragraphs.length);
 const {items:[item]}=await root('templates',{action:'save',name:sample.name,role:sample.role,fields,content});
 assert.equal(item.sha256,info.sha256);assert.ok(!item.content);
 assert.deepEqual((await root('templates',{...item,action:'detail'})).fields,fields);
 process.env={...old,BAICE_STANDALONE:'1',BIIN_INSTALLED_LOCAL:'0',BAICE_PUBLIC_ORIGIN:'',
  LEDGER_DATA_DIR:path.join(dir,'studio'),LEDGER_HOST:'127.0.0.1',LEDGER_PORT:'0',
  LEDGER_BRIDGE_TOKEN:bridgeToken,AI_INTERNAL_URL:'http://127.0.0.1:0',ARK_API_KEY:''};
 studio=await import('../cloud/server.mjs?library='+secret());
 if(!studio.server.listening)await once(studio.server,'listening');
 const address='http://127.0.0.1:'+studio.server.address().port;
 let cookie='';
 async function request(route,body,status=200,session=cookie){
  const response=await fetch(address+'/ledger/'+route,{method:body?'POST':'GET',redirect:'error',headers:{Origin:address,'Content-Type':'application/json',Cookie:session},body:body&&JSON.stringify(body)});
  const data=await response.json();assert.equal(response.status,status,route+' '+(data.error||''));
  return {data,cookie:response.headers.getSetCookie()[0]?.split(';')[0]};
 }
 const token=await issueFirstOwner(address,{bridgeToken});
 const pending=await request('auth/setup',{token});
 cookie=(await request('auth/setup/complete',firstOwnerForm,200,pending.cookie)).cookie;
 const api=async(route,...args)=>(await request('api/'+route,...args)).data;
 await api('opc/templates',{},401,'');
 await api('opc/templates',{},403);
 const {me:{code}}=await api('opc/join',{name:'测试工作室',invitation:hub.invite()});
 await api('opc/templates',undefined,405);
 await api('opc/templates?url=local',{},403);
 const reader=await api('accounts',{action:'invite',username:'qa-reader',displayName:'财务人员',roles:['finance']});
 const member=await request('auth/activate',{token:reader.activationToken,password:secret()+'Q1'});
 await api('opc/templates',{},403,member.cookie);
 const sync=()=>api('opc/templates',{});
 const outcome=await Promise.all([sync(),sync()]);
 assert.equal(outcome[0].added+outcome[1].added,1);
 const ledger=await api('data');
 const local=ledger.records.find(r=>r.librarySource?.id===item.id);
 assert.deepEqual(local.fields,fields);assert.equal(local.sha256,info.sha256);
 const bytes=fs.readFileSync(path.join(dir,'studio','data','attachments',local.fileId));
 const output=path.join(dir,'contract.docx');
 fillDocx(bytes,local.fields,{[fields[0].id]:'新的合同名称'},output);
 assert.match(inspectDocx(fs.readFileSync(output)).paragraphs[0].text,/新的合同名称/);
 const modified={...local,name:'自定义合同'};
 await api('data',{revision:ledger.revision,ops:[{action:'save',record:modified}]});
 assert.equal((await sync()).added,0);
 const next=await root('templates',{action:'save',...item,name:'另一份合同',role:'乙方',fields});
 assert.equal((await sync()).added,1);
 const records=(await api('data')).records;
 assert.equal(records.find(r=>r.id===local.id).name,modified.name);
 assert.ok(records.some(r=>r.role==='乙方'&&r.librarySource?.revision===2));
 await root('templates',{...next.items[0],action:'enable',enabled:false});
 assert.equal((await sync()).total,0);
 hub.revoke(code);
 await api('opc/templates',{},403);
});
