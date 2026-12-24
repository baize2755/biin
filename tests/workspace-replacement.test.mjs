import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {LocalStore,OWNER} from '../desktop/store.mjs';
import {makeBackup} from '../desktop/backup.mjs';
import {importFilmledger} from '../desktop/filmledger-import.mjs';
import {DEFAULTS} from '../lib/ledger.mjs';
import {createAgencyAccounts} from '../cloud/agency-accounts.mjs';
import {createDrive} from '../cloud/drive.mjs';
import {createWebsite} from '../cloud/website.mjs';
import {personalCalendar,rememberCalendarOrders} from '../cloud/calendar.mjs';
import {backfillAnalysisTags} from '../cloud/analysis-tags.mjs';
import {companyReports} from '../cloud/company-reports.mjs';
import {cloudSecretStorage} from '../cloud/secrets.mjs';
import {createAssistantTasks} from '../cloud/assistant-tasks.mjs';
import {onlineBackup} from '../lib/online-backup.mjs';
import {backup} from '../lib/safecopy.mjs';
import {swapDirectory,workspaceBridge} from '../lib/workspace-swap.mjs';
import {prepareReplacement,targetStamp,verifyPortableBackup,verifyWorkspaceSwap} from '../lib/workspace-replacement.mjs';

const secret=()=>randomBytes(32).toString('hex');
const now=new Date().toISOString();
async function fixture(t,brand='合成新站'){
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'biin-replacement-'));
 const root=path.join(base,'workspace'),archive=path.join(base,'online.baice'),password=secret();
 const store=new LocalStore(path.join(root,'data')),db=store.sqlite;
 t.after(()=>{if(db.isOpen)store.close();fs.rmSync(base,{recursive:true,force:true})});
 fs.writeFileSync(path.join(root,'.running'),String(process.pid));
 fs.writeFileSync(path.join(root,'bridge.secret'),secret());
 const drive=createDrive({root,store,extraReferences:()=>[]});
 createWebsite({store,drive});
 const accounts=createAgencyAccounts({store});
 const credentials={username:'qa-'+randomUUID(),password:'B9'+secret()};
 const first=accounts.exchangeSetup(accounts.issueSetup().token);
 const login=await accounts.completeSetup({...credentials,brand,month:'2026-12'},{token:first.token});
 const owner=login.actor.id;
 function insert(record){
  db.prepare('INSERT INTO ledger_records VALUES(?,?,?,?,?)').run(OWNER,record.id,record.kind,JSON.stringify(record),now);
 }
 const record={...DEFAULTS,kind:'settings',id:'settings',name:brand,workspaceName:brand};
 insert(record);
 db.prepare('INSERT INTO ledger_meta VALUES(?,?,?)').run(OWNER,1,randomUUID());
 db.prepare("INSERT INTO ledger_audit VALUES(?,?,?,'create','settings',NULL,?)").run(randomUUID(),OWNER,now,JSON.stringify(record));
 function stage(mode,from,target=root){
  const id=randomUUID(),dir=swapDirectory(target,id),ready=path.join(dir,'ready');
  fs.mkdirSync(dir,{mode:0o700});
  return {id,mode,root:target,owner,stamp:targetStamp(target,mode,owner),dir,ready,archive:from?.archive,password:from?.password};
 }
 function invite(){
  return accounts.command(login.actor,{action:'invite',roles:['admin'],username:'qa-extra',displayName:'其他管理员'});
 }
 function visit(){
  personalCalendar(store);
  rememberCalendarOrders(store,null);
  const tasks=createAssistantTasks({root});
  backfillAnalysisTags(store,()=>{},login.actor,tasks);
  assert.ok(fs.existsSync(path.join(root,'assistant-tasks')));
  assert.ok(db.prepare("SELECT 1 FROM drive_migrations WHERE name='analysis-tags-v1'").get());
 }
 return {base,root,archive,password,store,db,drive,accounts,credentials,owner,login,insert,stage,invite,visit};
}

test('全站校验忽略登录和自动备份，但非主账号、额外账户、业务、设置和未登记的原件均不能覆盖',async t=>{
 const x=await fixture(t);
 const stamp=()=>targetStamp(x.root,'restore',x.owner);
 const before=stamp();
 await x.accounts.verifyMaintenance(x.login.actor,x.credentials.password,'local','restore');
 x.visit();
 fs.mkdirSync(path.join(x.root,'auto-backups'));
 fs.writeFileSync(path.join(x.root,'auto-backups','daily.flbackup'),'synthetic');
 assert.equal(stamp(),before);
 for(const [sql,undo] of [
  ["UPDATE agency_website SET draft='{}'",'UPDATE agency_website SET draft=NULL'],
  ['UPDATE agency_brand SET revision=1','UPDATE agency_brand SET revision=0'],
  ["INSERT INTO drive_folders VALUES('folder','合成资料','')",'DELETE FROM drive_folders'],
  ["UPDATE ledger_records SET data=json_set(data,'$.taxId','test-id')","UPDATE ledger_records SET data=json_set(data,'$.taxId','')"],
  ['UPDATE ledger_sequences SET project=1','UPDATE ledger_sequences SET project=0'],
  ["INSERT INTO agency_calendar VALUES('personal','{\"items\":[{}]}')","DELETE FROM agency_calendar WHERE key='personal'"]
 ]){
  x.db.exec(sql);
  assert.throws(stamp,{status:409});
  x.db.exec(undo);
  assert.doesNotThrow(stamp);
 }
 const file=path.join(x.root,'drive',randomUUID());
 fs.writeFileSync(file,'orphan');
 assert.throws(stamp,{status:409});
 fs.unlinkSync(file);
 const other=x.invite();
 const admin=await x.accounts.activate({token:other.activationToken,password:secret()});
 assert.throws(()=>targetStamp(x.root,'reset',admin.actor.id),{status:409});
 assert.throws(stamp,{status:409});
});

test('重置按日历键核对内容，刷新委托时间和物理行顺序不影响备份与最终复验',async t=>{
 const x=await fixture(t);
 const state={me:{code:'studio'},orders:[{id:'order1',from:'studio',to:'vendor',status:'accepted',title:'样片',version:1}]};
 rememberCalendarOrders(x.store,state);
 const put=x.db.prepare('INSERT OR REPLACE INTO agency_calendar(key,data) VALUES(?,?)');
 const personal={version:1,items:[{id:'a',title:'审片'}]};
 put.run('personal',JSON.stringify(personal));
 const read=()=>x.db.prepare("SELECT data FROM agency_calendar WHERE key='orders'").get().data;
 const keys=()=>x.db.prepare('SELECT key FROM agency_calendar ORDER BY rowid').all().map(row=>row.key);
 const job=x.stage('reset');
 const before=read();
 assert.deepEqual(keys(),['orders','personal']);
 put.run('orders',before);
 assert.deepEqual(keys(),['personal','orders']);
 const stamp=()=>targetStamp(x.root,'reset',x.owner);
 assert.equal(stamp(),job.stamp);
 const order=JSON.parse(before);
 const refreshed={...order,at:'2001-01-01T00:00:00.000Z'};
 put.run('orders',JSON.stringify(refreshed));
 assert.notEqual(read(),before);
 await prepareReplacement(job);
 rememberCalendarOrders(x.store,state);
 await verifyWorkspaceSwap(x.root,job);
 // The sync time remains available to the calendar. A real change after
 // preparation must block even the final supervisor check.
 assert.notEqual(JSON.parse(read()).at,refreshed.at);
 for(const altered of [
  {...order,meCode:'other'}, {...order,orders:[]},
  {...order,orders:[{...order.orders[0],version:2}]},
  {...order,orders:[{...order.orders[0],at:'actual-order-field'}]},
  {...order,added:true}, {...order,at:'invalid'}, {...order,at:null}, null
 ]){
  put.run('orders',JSON.stringify(altered));
  await assert.rejects(verifyWorkspaceSwap(x.root,job),{status:409});
 }
 put.run('orders',before);
 put.run('personal',JSON.stringify({...personal,items:[]}));
 await assert.rejects(verifyWorkspaceSwap(x.root,job),{status:409});
 put.run('personal',JSON.stringify(personal));
 await verifyWorkspaceSwap(x.root,job);
});

test('非标准委托缓存逐字节参与保护，不把异常值折叠为正常同步',async t=>{
 const x=await fixture(t);
 rememberCalendarOrders(x.store,{me:{code:'studio'},orders:[]});
 const stamp=()=>targetStamp(x.root,'reset',x.owner);
 const expected=stamp();
 const put=x.db.prepare("UPDATE agency_calendar SET data=? WHERE key='orders'");
 for(const raw of ['{','{"at":"x"}','{"orders":[],"meCode":"other","meCode":"studio","at":"2026-01-01T00:00:00.000Z"}']){
  put.run(raw);
  assert.notEqual(stamp(),expected);
 }
 put.run('{"orders":[],"meCode":"studio","at":"2026-01-01T00:00:00.000Z"}');
 assert.equal(stamp(),expected);
});

test('重置后仅原主账号可登录，保留工作台名称与本机发布信任，允许首次导入两类备份',async t=>{
 const x=await fixture(t);
 x.invite();
 x.insert({kind:'project',id:'p1',name:'待重置项目'});
 fs.writeFileSync(path.join(x.root,'release-trust.json'),'target');
 fs.writeFileSync(path.join(x.root,'opc-connection.bin'),secret());
 x.db.exec("UPDATE ledger_records SET data=json_set(data,'$.taxId','test-id') WHERE kind='settings'");
 const job=x.stage('reset');
 assert.deepEqual(await prepareReplacement(job),{workspaceName:'合成新站',accounts:1,records:1,files:0,projects:0});
 assert.equal(x.store.snapshot().records.length,2);
 x.store.close();
 await verifyWorkspaceSwap(x.root,job);
 const {ready}=job;
 assert.equal(fs.existsSync(path.join(ready,'.running')),false);
 assert.equal(fs.existsSync(path.join(ready,'opc-connection.bin')),false);
 assert.notEqual(workspaceBridge(ready),workspaceBridge(x.root));
 assert.equal(fs.readFileSync(path.join(ready,'release-trust.json'),'utf8'),'target');
 const store=new LocalStore(path.join(ready,'data'));
 try{
  const accounts=createAgencyAccounts({store});
  assert.equal(accounts.authenticate(x.login.sessionToken),null);
  assert.throws(()=>accounts.issueSetup(),{status:409});
  const current=await accounts.login(x.credentials);
  assert.equal(current.actor.id,x.owner);
  assert.equal(current.actor.isWorkspaceOwner,true);
  assert.equal(accounts.list(current.actor).accounts.length,1);
  assert.equal(store.snapshot().records[0].taxId,DEFAULTS.taxId);
  assert.equal(store.revision(),2);
  assert.doesNotThrow(()=>targetStamp(ready,'restore',x.owner));
  const file=path.join(x.base,'ledger.flbackup');
  makeBackup({snapshot:()=>({records:[{kind:'contact',id:'c',name:'合成客户'}],uploads:[],audit:[]})},file);
  assert.equal(importFilmledger(store,file,{root:ready,revision:2}).contacts,1);
  assert.throws(()=>targetStamp(ready,'restore',x.owner),{status:409});
 }finally{store.close()}
});

test('独立复验完整在线备份，含 WAL、云盘、登记附件及主账号，清除旧会话和邀请，发布信任取自目标',async t=>{
 const x=await fixture(t,'合成旧站'),y=await fixture(t);
 const media=Buffer.concat([Buffer.from('%PDF-1.4\n'),randomBytes(1024*1024+15)]);
 const file=x.drive.put({name:'合成.pdf',bytes:media}),id=randomUUID();
 const key=OWNER+'/'+id;
 fs.writeFileSync(x.store.filePath(key),media);
 x.db.prepare('INSERT INTO ledger_uploads VALUES(?,?,?,?,?,?,?)').run(id,OWNER,'原件.pdf','application/pdf',media.length,key,now);
 x.insert({kind:'project',id:'p1',name:'演练',attachments:[{id,size:media.length,sha256:createHash('sha256').update(media).digest('hex')}]});
 x.visit();
 const invite=x.invite();
 fs.writeFileSync(path.join(x.root,'release-trust.json'),'old');
 fs.writeFileSync(path.join(y.root,'release-trust.json'),'target');
 await onlineBackup(x);
 await verifyPortableBackup(x);
 assert.equal(fs.readdirSync(x.base).some(name=>name.startsWith('.trial-')),false);
 const job=y.stage('restore',x),{ready}=job;
 await assert.rejects(prepareReplacement({...job,password:secret()}),{status:400});
 assert.deepEqual(fs.readdirSync(job.dir),[]);
 assert.deepEqual(await prepareReplacement(job),{workspaceName:'合成旧站',accounts:2,records:2,files:2,projects:1});
 assert.equal(x.accounts.authenticate(x.login.sessionToken).id,x.owner);
 assert.equal(y.accounts.authenticate(y.login.sessionToken).id,y.owner);
 y.store.close();
 await verifyWorkspaceSwap(y.root,job);
 assert.equal(workspaceBridge(ready),workspaceBridge(x.root));
 assert.equal(fs.readFileSync(path.join(ready,'release-trust.json'),'utf8'),'target');
 assert.deepEqual(fs.readFileSync(path.join(ready,'drive',file.id)),media);
 const store=new LocalStore(path.join(ready,'data'));
 try{
  const accounts=createAgencyAccounts({store});
  assert.deepEqual(fs.readFileSync(store.filePath(key)),media);
  assert.equal(accounts.authenticate(x.login.sessionToken),null);
  await assert.rejects(accounts.activate({token:invite.activationToken,password:secret()}),{status:400});
  assert.equal((await accounts.login(x.credentials)).actor.id,x.owner);
  await assert.rejects(accounts.login(y.credentials),{status:401});
  assert.throws(()=>targetStamp(ready,'restore',x.owner),{status:409});
 }finally{store.close()}
});

test('复验拒绝准备后改变的目标文件、数据库、临时站点及锁文件',async t=>{
 const x=await fixture(t);
 const file=path.join(x.root,'drive',randomUUID());
 fs.writeFileSync(file,'first');
 const job=x.stage('reset'),verify=()=>verifyWorkspaceSwap(x.root,job);
 await prepareReplacement(job);
 const marker=path.join(job.ready,'.running');
 fs.writeFileSync(marker,'0');
 await assert.rejects(verify(),{status:409});
 fs.unlinkSync(marker);
 fs.writeFileSync(file,'other');
 await assert.rejects(verify(),{status:409});
 fs.writeFileSync(file,'first');
 await verify();
 x.db.exec("UPDATE agency_brand SET revision=1");
 await assert.rejects(verify(),{status:409});
 x.db.exec("UPDATE agency_brand SET revision=0");
 await verify();
 fs.writeFileSync(path.join(job.ready,'bridge.secret'),secret());
 await assert.rejects(verify(),{status:409});
});

test('早期开通的 admin 和升级时补建的编号表可从停机备份还原，原发布凭据不会带入未设信任的新站',async t=>{
 const x=await fixture(t,'合成旧工作室'),y=await fixture(t);
 x.db.exec("UPDATE agency_accounts SET username='admin'; DELETE FROM agency_account_audit; DELETE FROM agency_first_owner_setup; DROP TABLE ledger_sequences");
 x.store.close();
 // A subsequent opening adds ledger_sequences using LocalStore's compatibility SQL.
 const migrated=new LocalStore(path.join(x.root,'data'));
 migrated.close();
 fs.writeFileSync(path.join(x.root,'release-trust.json'),'old');
 fs.unlinkSync(path.join(x.root,'.running'));
 backup(x);
 const reset=y.stage('reset');
 await prepareReplacement(reset);
 // Reopen the reset data directory as the server does before the next request.
 const fresh=new LocalStore(path.join(reset.ready,'data'));
 try{
  const drive=createDrive({root:reset.ready,store:fresh,extraReferences:()=>[]});
  createWebsite({store:fresh,drive});
 }finally{fresh.close()}
 const job=y.stage('restore',x,reset.ready);
 assert.equal((await prepareReplacement(job)).workspaceName,'合成旧工作室');
 await verifyWorkspaceSwap(reset.ready,job);
 assert.equal(fs.existsSync(path.join(job.ready,'release-trust.json')),false);
 const store=new LocalStore(path.join(job.ready,'data'));
 try{
  const accounts=createAgencyAccounts({store});
  const owner=await accounts.login({...x.credentials,username:'admin'});
  assert.equal(owner.actor.isWorkspaceOwner,true);
 }finally{store.close()}
});

test('密码正确但缺附件、含未知 SQL 或不受信任程序的备份拒绝启用，清除临时明文',async t=>{
 const x=await fixture(t),y=await fixture(t);
 const job=y.stage('restore',x);
 async function reject(){
  await onlineBackup(x);
  await assert.rejects(prepareReplacement(job),error=>error.status===400&&!error.message.includes(x.base));
  assert.deepEqual(fs.readdirSync(job.dir),[]);
  assert.equal(targetStamp(y.root,'restore',y.owner),job.stamp);
  fs.unlinkSync(x.archive);
 }
 x.insert({kind:'project',id:'p1',attachments:[{id:randomUUID()}]});
 await reject();
 x.db.exec("DELETE FROM ledger_records WHERE id='p1'; CREATE VIEW unknown AS SELECT 1");
 await reject();
 x.db.exec('DROP VIEW unknown');
 const program=path.join(x.root,'program.mjs');
 fs.writeFileSync(program,'// synthetic');
 await reject();
 fs.unlinkSync(program);
 x.db.exec("UPDATE agency_accounts SET password_hash='invalid'");
 await reject();
});

test('企业报告随加密整站备份恢复，新站与重置后的空账套不会继承旧资料',async t=>{
 const x=await fixture(t,'合成档案'),y=await fixture(t);
 const contactId='contact-1',name='合成北山服务有限公司';
 x.insert({kind:'contact',id:contactId,name,role:'客户'});
 const library=(store,root)=>companyReports({store,safe:cloudSecretStorage(workspaceBridge(root)),source:()=>'local',
  authorize:async()=>{},connection:()=>'mock',ask:async()=>({overview:'资料有缺口',focus:['待补证据'],steps:['核实原件']})});
 const source=library(x.store,x.root);
 library(y.store,y.root);
 const {reportId}=source.offer({scene:'risk',asOf:now,companies:[{name}],sections:[]},x.owner);
 const {report}=await source.handle({action:'generate',contactId,reportId,confirmed:true},x.owner);
 await onlineBackup(x);
 await verifyPortableBackup(x);
 const job=y.stage('restore',x);
 await prepareReplacement(job);
 const copy=new LocalStore(path.join(job.ready,'data'));
 try{
  const {report:restored}=await library(copy,job.ready).handle({action:'read',contactId,id:report.id},x.owner);
  assert.deepEqual(restored,report);
 }finally{copy.close()}
 const reset=x.stage('reset',x);
 await prepareReplacement(reset);
 const empty=new LocalStore(path.join(reset.ready,'data'));
 try{
  library(empty,reset.ready);
  assert.equal(empty.sqlite.prepare('SELECT count(*) AS n FROM workspace_company_reports').get().n,0);
 }finally{empty.close()}
});
