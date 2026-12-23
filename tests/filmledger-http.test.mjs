import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {firstOwnerFixture,firstOwnerForm,setupPath} from './first-owner-https-fixture.mjs';
import {filmledgerSource} from './filmledger-source.mjs';
import {createFilmledgerImport,chunkSize} from '../cloud/filmledger-import.mjs';
import {LocalStore} from '../desktop/store.mjs';

const route='/ledger/api/maintenance/filmledger';
const post=(body,headers)=>({method:'POST',headers,body});
function session(response,prefix='/ledger'){
 assert.equal(response.status,200);
 const cookie=response.headers['set-cookie'].find(value=>value.split(/;\s*/).includes('Path='+prefix));
 return {Cookie:cookie.split(';')[0]};
}

test('账套上传仅本工作台主账号的同源会话可用，拒绝越权、串用会话和不完整文件',{timeout:45000},async t=>{
 const app=await firstOwnerFixture(t);
 if(!app)return;
 const setup=session(await app.public(setupPath,post({token:await app.issue()})),setupPath);
 const user=session(await app.public(setupPath+'/complete',post(firstOwnerForm,setup)));
 const start={action:'start',size:1024};
 const request=(body,headers=user)=>app.public(route,post(body,headers));
 assert.equal((await app.public(route,post(start))).status,401);
 assert.equal((await app.direct(route,post(start,user))).status,403);
 assert.equal((await request(start,{...user,Origin:'https://other.invalid'})).status,403);
 assert.equal((await request(start,{...user,'Sec-Fetch-Site':'cross-site'})).status,403);
 assert.equal((await request(start,{...user,'Content-Type':'text/plain'})).status,415);
 assert.equal((await app.public(route+'?unsafe=1',post(start,user))).status,403);
 assert.equal((await app.public(route+'/chunk',post(start,user))).status,415);
 assert.equal((await app.public(route,{headers:user})).status,405);
 const invite=await app.public('/ledger/api/accounts',post({action:'invite',username:'another-admin',displayName:'测试管理员',roles:['admin']},user));
 const admin=session(await app.public('/ledger/auth/activate',post({token:invite.data.activationToken,password:'QA-synthetic-other-pass-23'})));
 assert.equal((await request(start,admin)).status,403);
 for(const size of [-2,0,40.5,2**32])assert.equal((await request({...start,size})).status,400);
 const job=await request(start);
 assert.equal(job.status,200);
 assert.equal(job.data.chunkSize,chunkSize);
 const {id}=job.data;
 const other=session(await app.public('/ledger/auth/login',post({username:firstOwnerForm.username,password:firstOwnerForm.password})));
 assert.equal((await request({action:'cancel',id},other)).status,409);
 assert.equal((await request({action:'confirm',id,confirm:true})).status,409);
 assert.equal((await request({action:'preview',id})).status,409);
 assert.equal((await request({action:'cancel',id})).status,200);
 assert.equal((await request({action:'preview',id})).status,409);
 assert.ok(!app.logs().includes(id));
});

function fixture(t){
 const parent=fs.mkdtempSync(path.join(os.tmpdir(),'biin-fl-'));
 const root=path.join(parent,'workspace');
 const store=new LocalStore(path.join(root,'data'));
 let available=true,time=1;
 const manager=createFilmledgerImport({root,store,exclusive:job=>job(),available:()=>available,afterImport:()=>{},now:()=>time});
 t.after(()=>{manager.shutdown();store.close();fs.rmSync(parent,{recursive:true,force:true})});
 const {file}=filmledgerSource(parent);
 const raw=fs.readFileSync(file);
 const call=(input,bytes,as={})=>manager.handle({owner:'owner',session:'session',input,bytes,authenticate:()=>{},reauthenticate:async()=>{},...as});
 const start=()=>call({action:'start',size:raw.length});
 const chunk=(id,offset,bytes)=>call({action:'chunk',id,offset:String(offset)},bytes);
 const upload=async()=>{
  const {id}=await start();
  await chunk(id,0,raw);
  return id;
 };
 const temporaries=()=>fs.readdirSync(parent).filter(f=>f.startsWith('.biin-import-'));
 return {call,chunk,start,upload,store,root,parent,temporaries,raw,manager,
  block:()=>{available=false},expire:()=>{time+=901000}};
}
const conflict={status:409};
test('仅顺序接收分段，过期清理，维护期间禁用，坏包不写入',async t=>{
 const h=fixture(t);
 const {id}=await h.start();
 await assert.rejects(h.chunk(id,1,h.raw),conflict);
 await h.chunk(id,0,h.raw.subarray(0,50));
 await assert.rejects(h.chunk(id,0,h.raw.subarray(0,50)),conflict);
 await assert.rejects(h.chunk(id,50,h.raw),conflict);
 await assert.rejects(h.call({action:'preview',id}),conflict);
 h.raw[100]^=1;
 await h.chunk(id,50,h.raw.subarray(50));
 await assert.rejects(h.call({action:'preview',id}),{status:400});
 assert.equal(h.temporaries().length,0);
 const next=await h.upload();
 h.expire();
 await assert.rejects(h.call({action:'preview',id:next}),conflict);
 assert.equal(h.temporaries().length,0);
 h.block();
 await assert.rejects(h.start(),conflict);
 assert.equal(h.store.revision(),0);
});

test('临时试导入不写目标，密码校验期间新增业务会中止写入',async t=>{
 const h=fixture(t),id=await h.upload();
 const preview=await h.call({action:'preview',id});
 assert.equal(preview.files,1);
 assert.equal(preview.projects,1);
 assert.equal(h.store.revision(),0);
 assert.equal(h.store.snapshot().records.length,0);
 await assert.rejects(h.call({action:'confirm',id,confirm:false}),conflict);
 await assert.rejects(h.call({action:'confirm',id,confirm:true},undefined,{reauthenticate:async()=>{
  assert.ok(h.manager.busy());
  await assert.rejects(h.start(),conflict);
  h.store.sqlite.prepare('INSERT INTO ledger_meta VALUES(?,?,?)').run('local-owner',1,'qa');
 }}),/已有更新/);
 assert.equal(h.store.snapshot().records.length,0);
 assert.equal(h.temporaries().length,0);
});
test('检查后临时包变化会中止，未确认登录状态不能写入',async t=>{
 const h=fixture(t);
 for(const change of [false,true]){
  const id=await h.upload();
  await h.call({action:'preview',id});
  if(change)fs.appendFileSync(path.join(h.parent,h.temporaries()[0],'ledger.flbackup'),'!');
  await assert.rejects(h.call({action:'confirm',id,confirm:true},undefined,{authenticate:()=>{if(!change)throw Error('过期')}}),change?/临时文件发生变化/:/过期/);
  assert.equal(h.store.revision(),0);
  assert.equal(h.temporaries().length,0);
 }
});

test('只允许原会话取消正在进行的试导入，工作线程结束即清理临时原件',async t=>{
 const h=fixture(t),id=await h.upload();
 const preview=h.call({action:'preview',id});
 assert.equal(h.manager.busy(),true);
 await assert.rejects(h.call({action:'cancel',id},undefined,{session:'other'}),conflict);
 assert.deepEqual(await h.call({action:'cancel',id}),{ok:true});
 await assert.rejects(preview,conflict);
 assert.equal(h.store.revision(),0);
 assert.deepEqual(h.temporaries(),[]);
});

test('试导入也核对目标开通设置能否生成可还原的保护备份，全程不动正式库',async t=>{
 const h=fixture(t);
 const initial={kind:'settings',id:'settings',name:'初始化示例',workspaceName:'初始化示例',startDate:'2026-07-01'};
 h.store.sqlite.prepare('INSERT INTO ledger_records VALUES(?,?,?,?,?)').run('local-owner','settings','settings',JSON.stringify(initial),new Date().toISOString());
 const id=await h.upload();
 await assert.rejects(h.call({action:'preview',id}),/保护备份无法还原/);
 assert.deepEqual(h.store.snapshot().records,[initial]);
 assert.deepEqual(h.temporaries(),[]);
 assert.equal(fs.existsSync(path.join(h.root,'auto-backups')),false);
});
