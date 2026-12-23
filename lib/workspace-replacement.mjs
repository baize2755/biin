// Run in a worker, or in the supervisor after the serving worker exits.
// Never open an archived workspace with the application's startup path.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,createHmac,randomBytes,randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {LocalStore,OWNER,ledgerSnapshot} from '../desktop/store.mjs';
import {assertImportTarget} from '../desktop/filmledger-import.mjs';
import {createAgencyAccounts,effectiveAgencyPermissions,AGENCY_ROLE_PRESETS,AGENCY_PERMISSION_CATALOG} from '../cloud/agency-accounts.mjs';
import {DEFAULTS} from './ledger.mjs';
import {DB,entry,inventory,readArchive,safeData,verify} from './safecopy.mjs';
import {transient} from './online-backup.mjs';
import {swapDirectory,workspaceBridge} from './workspace-swap.mjs';

const write={flag:'wx',mode:0o600,flush:true};
const trust='release-trust.json';
const used='此工作台已有业务、其他账号或自定义设置。为避免覆盖，请先准备空白工作台。';
const changed='工作台或临时文件已变化，请重新备份并检查。';
const invalid='备份不完整或与当前工作台版本不兼容，请在原工作台核对后重新备份。';
const badFiles='文件或附件与登记信息不一致，请在原工作台补齐原件后重新备份。';
const noOwner='无法确认有效的工作台主账号，请核对主账号及权限。';
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const hashFormat=/^scrypt\$v1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{86}$/;
const permissions=new Set(AGENCY_PERMISSION_CATALOG.map(item=>item.id));
const roles=new Set(AGENCY_ROLE_PRESETS.map(item=>item.id));
class ReplacementError extends Error {
 constructor(message,status){super(message);this.status=status}
}
function check(ok,message=invalid,status=400){
 if(!ok)throw new ReplacementError(message,status);
}
function failure(error,message=invalid,status=400){
 if(error instanceof ReplacementError)throw error;
 if(error?.code==='ENOSPC'||error?.errcode===13)throw new ReplacementError('工作台可用空间不足，请腾出空间后再试。',409);
 throw new ReplacementError(message,status);
}

function readDatabase(root,run){
 const db=new DatabaseSync(path.join(root,DB),{readOnly:true,allowExtension:false});
 try{
  db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; PRAGMA busy_timeout=5000; BEGIN');
  check(db.prepare('PRAGMA user_version').get().user_version===1);
  return run(db);
 }finally{db.close()}
}
function schema(db){
 return db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all();
}
function nameOf(db){
 const raw=db.prepare("SELECT data FROM ledger_records WHERE owner=? AND id='settings' AND kind='settings'").get(OWNER);
 const settings=raw&&JSON.parse(raw.data);
 const name=settings?.workspaceName||settings?.name||'独立工作台';
 check(typeof name==='string'&&name.trim()&&name.length<=256&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(name));
 return name;
}
function account(row){
 const grants=JSON.parse(row.roles),overrides=JSON.parse(row.overrides);
 const projects=JSON.parse(row.assigned_projects);
 check(/^[a-z0-9][a-z0-9._-]{2,63}$/.test(row.username)&&typeof row.id==='string'&&row.id.length>0&&
  typeof row.display_name==='string'&&row.display_name.trim()&&Number.isSafeInteger(row.auth_generation)&&
  Array.isArray(grants)&&grants.length&&grants.every(role=>roles.has(role))&&
  overrides&&typeof overrides==='object'&&!Array.isArray(overrides)&&
  Object.entries(overrides).every(([key,value])=>permissions.has(key)&&['allow','deny'].includes(value))&&
  Array.isArray(JSON.parse(row.supplier_ids))&&Array.isArray(JSON.parse(row.client_ids))&&
  (Array.isArray(projects)||projects==='all'&&grants.includes('employee'))&&
  (row.status!=='active'&&row.password_hash===null||hashFormat.test(row.password_hash)));
 return {roles:grants,overrides};
}
function ownerAccount(db,expected){
 // Same first-run marker and legacy fallback as agency-accounts.isWorkspaceOwner.
 const first=db.prepare("SELECT account_id FROM agency_account_audit WHERE actor_id='system-first-run' AND action='invite' ORDER BY at LIMIT 1").get();
 const row=first?db.prepare('SELECT * FROM agency_accounts WHERE id=?').get(first.account_id):
  db.prepare("SELECT * FROM agency_accounts WHERE username='admin'").get();
 check(row?.status==='active'&&(expected===undefined||row.id===expected),noOwner,409);
 const info=account(row),grants=effectiveAgencyPermissions(info);
 check(info.roles.includes('admin')&&['accounts.manage','settings.manage','finance.read','procurement.approve']
  .every(grant=>grants.includes(grant)),noOwner,409);
 return row;
}

// Hash logical rows under one pinned snapshot. A WAL checkpoint, an owner
// password recheck, or normal session expiry must not invalidate a backup.
const volatile=new Set(['agency_account_attempts','agency_account_sessions','agency_account_audit','agency_account_activations']);
const calendarData="NOT (key='orders' AND data='null')";
const blank=new Map([
 ['ledger_records',null],['ledger_audit',null],['ledger_sequences',null],['ledger_meta',null],
 ['agency_first_owner_setup',null],
 ['agency_crm_state','revision<>0'],
 ['agency_brand','revision<>0 OR logo IS NOT NULL'],
 ['agency_website','revision<>0 OR draft IS NOT NULL OR token IS NOT NULL OR published_at IS NOT NULL OR html IS NOT NULL OR manifest IS NOT NULL'],
 ['agency_calendar',calendarData]
]);
// rememberCalendarOrders refreshes this cache even when no orders changed.
// Recognize only the exact serialization written by cloud/calendar.mjs.
// Any unexpected field, duplicate key or malformed value keeps its raw bytes.
function orderSnapshot(raw){
 if(typeof raw!=='string')return raw;
 try{
  const {orders,meCode,at}=JSON.parse(raw);
  if(Array.isArray(orders)&&typeof meCode==='string'&&meCode&&typeof at==='string'&&
     new Date(at).toISOString()===at&&JSON.stringify({orders,meCode,at})===raw){
   return {orders,meCode};
  }
 }catch{/* Not the recognized cache format. */}
 return raw;
}
function hashTables(db,tables,hash,restore){
 if(restore){
  try{assertImportTarget({sqlite:db,snapshot:()=>ledgerSnapshot(db)})}catch{check(false,used,409)}
  check(db.prepare('SELECT count(*) AS n FROM agency_accounts').get().n===1,used,409);
 }
 // Visiting the calendar, drive or assistant for the first time can create
 // empty tables, a disconnected orders cache, or the tag migration marker.
 // Real calendar items and derived tags still participate in the stamp.
 const calendar=tables.some(row=>row.type==='table'&&row.name==='agency_calendar')&&
  db.prepare('SELECT 1 FROM agency_calendar WHERE '+calendarData+' LIMIT 1').get();
 const stable=tables.filter(row=>row.tbl_name!=='drive_migrations'&&(row.tbl_name!=='agency_calendar'||calendar));
 hash.update(JSON.stringify(stable));
 for(const {type,name} of stable){
  if(type!=='table'||volatile.has(name))continue;
  check(/^[a-zA-Z0-9_]+$/.test(name));
  if(restore&&name!=='agency_accounts'&&blank.get(name)!==null){
   const where=blank.get(name);
   check(!db.prepare('SELECT 1 FROM '+name+(where?' WHERE '+where:'')+' LIMIT 1').get(),used,409);
  }
  hash.update(JSON.stringify(name));
  // INSERT OR REPLACE moves the cache past personal events in rowid order.
  const isCalendar=name==='agency_calendar';
  const query=db.prepare('SELECT * FROM '+name+(isCalendar?' WHERE '+calendarData+' ORDER BY key,rowid':' ORDER BY rowid'));
  query.setReturnArrays(true);
  for(const row of query.iterate()){
   if(!restore&&isCalendar&&row[0]==='orders')row[1]=orderSnapshot(row[1]);
   hash.update(JSON.stringify(row,(_,value)=>value instanceof Uint8Array?{blob:createHash('sha256').update(value).digest('hex')}:value));
  }
 }
}
function tree(root,rows,hash,digests){
 // Stream immutable originals in bounded memory, including files without a
 // recorded checksum. Recheck the descriptor against the enumerated inode.
 const buffer=Buffer.allocUnsafe(1024*1024);
 for(const {name,dir,size,mark} of rows){
  hash.update(JSON.stringify([name,dir,size]));
  if(dir)continue;
  const fd=fs.openSync(path.join(root,name),fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
  const digest=createHash('sha256');
  try{
   let count=0,n;
   while((n=fs.readSync(fd,buffer,0,buffer.length,null))>0){digest.update(buffer.subarray(0,n));count+=n}
   const s=fs.fstatSync(fd,{bigint:true});
   check(count===size&&s.nlink===1n&&[s.dev,s.ino,s.mtimeNs,s.ctimeNs].join('-')===mark,changed,409);
  }finally{fs.closeSync(fd)}
  const hex=digest.digest('hex');
  if(digests?.has(name)){
   check(digests.get(name)===hex,badFiles);
   digests.delete(name);
  }
  hash.update(hex);
 }
 check(!digests?.size,badFiles);
 return hash.digest('hex');
}
const directories=new Set(['data','data/attachments','drive','assistant-tasks']);
function target(root,mode,owner){
 try{
  check(typeof owner==='string'&&owner&&(mode==='restore'||mode==='reset'),noOwner,409);
  check(entry(root)?.isDirectory());
  const files=inventory(root,transient).filter(item=>item.name!==DB&&!(item.dir&&item.name==='assistant-tasks'));
  workspaceBridge(root);
  if(mode==='restore')check(files.every(item=>item.dir?directories.has(item.name):
   item.name==='bridge.secret'||item.name===trust),used,409);
  const hash=createHash('sha256').update(JSON.stringify([mode,owner]));
  const info=readDatabase(root,db=>{
   const user=ownerAccount(db,owner),tables=schema(db);
   hashTables(db,tables,hash,mode==='restore');
   const revision=db.prepare('SELECT revision FROM ledger_meta WHERE owner=?').get(OWNER)?.revision||0;
   return {user,tables,workspaceName:nameOf(db),revision};
  });
  return {...info,stamp:tree(root,files,hash)};
 }catch(error){failure(error,'无法核对当前工作台，请检查数据目录和主账号。',409)}
}
export function targetStamp(root,mode,owner){return target(root,mode,owner).stamp}

function reset(ready,{user,workspaceName,revision}){
 fs.writeFileSync(path.join(ready,'bridge.secret'),randomBytes(48).toString('base64url'),write);
 const store=new LocalStore(path.join(ready,'data')),db=store.sqlite;
 try{
  createAgencyAccounts({store});
  const at=Date.now(),time=new Date(at).toISOString();
  const settings=JSON.stringify({...DEFAULTS,id:'settings',kind:'settings',workspaceName,name:workspaceName,startDate:time.slice(0,7)+'-01'});
  db.exec('BEGIN IMMEDIATE');
  db.prepare('INSERT INTO ledger_meta(owner,revision,token) VALUES(?,?,?)').run(OWNER,revision+1,randomUUID());
  db.prepare('INSERT INTO ledger_records(owner,id,kind,data,updated) VALUES(?,?,?,?,?)').run(OWNER,'settings','settings',settings,time);
  db.prepare("INSERT INTO ledger_audit(id,owner,at,action,record_id,before,after) VALUES(?,?,?,'create','settings',NULL,?)")
    .run(randomUUID(),OWNER,time,settings);
  db.prepare("INSERT INTO agency_accounts(id,username,display_name,roles,overrides,supplier_ids,client_ids,status,password_hash,created_at,updated_at) "+
    "VALUES(?,?,?,'[\"admin\"]','{}','[]','[]','active',?,?,?)").run(user.id,user.username,user.display_name,user.password_hash,time,time);
  const audit=db.prepare('INSERT INTO agency_account_audit(id,actor_id,account_id,action,at) VALUES(?,?,?,?,?)');
  audit.run(randomUUID(),'system-first-run',user.id,'invite',time);
  audit.run(randomUUID(),user.id,user.id,'activate',time);
  db.prepare('INSERT INTO agency_first_owner_setup(id,completed_at) VALUES(1,?)').run(at);
  db.exec('COMMIT');
  ownerAccount(db,user.id);
  assertImportTarget(store);
 }finally{
  if(db.isTransaction)db.exec('ROLLBACK');
  store.close();
 }
 return {workspaceName,records:1,projects:0,accounts:1,files:0};
}

// Only these two tables are created on first use, and may be absent on
// a freshly provisioned receiver. All other SQL must match the local build.
const lazy=new Map([
 ['agency_calendar','CREATE TABLE agency_calendar (key TEXT PRIMARY KEY, data TEXT NOT NULL)'],
 ['drive_migrations','CREATE TABLE drive_migrations(name TEXT PRIMARY KEY,appliedAt TEXT NOT NULL)']
]);
// LocalStore originally added ledger_sequences at startup. SQLite retains
// different whitespace and column type casing than a fresh schema.sql.
const normalize=sql=>sql?.replace(/\s+/g,' ').replace(/ *([(),]) */g,'$1')
 .replace(/\b(TEXT|INTEGER)\b/g,type=>type.toLowerCase());
function checkSchema(db,local){
 const allowed=new Map(local.map(row=>[row.name,row]));
 const tables=new Set();
 for(const {type,name,tbl_name,sql} of schema(db)){
  check(type==='table'||type==='index');
  if(type==='table'){
   check(name===tbl_name&&/^CREATE TABLE /i.test(sql));
   tables.add(name);
  }
  const ref=allowed.get(name);
  if(ref)check(ref.type===type&&ref.tbl_name===tbl_name&&normalize(ref.sql)===normalize(sql));
  else if(type==='table')check(lazy.has(name)&&normalize(sql)===normalize(lazy.get(name)));
  else check(sql===null&&lazy.has(tbl_name)&&name==='sqlite_autoindex_'+tbl_name+'_1');
 }
 for(const name of ['ledger_meta','ledger_records','ledger_audit','ledger_sequences','ledger_uploads',
  'agency_accounts','agency_account_audit','agency_account_sessions','agency_account_attempts',
  'agency_account_activations','agency_first_owner_setup'])check(tables.has(name));
 check(!db.prepare('PRAGMA foreign_key_check').get());
 return tables;
}
function inspectSource(db,local,digests){
 const tables=checkSchema(db,local);
 ownerAccount(db);
 let accounts=0,records=0,projects=0,files=0;
 for(const row of db.prepare('SELECT * FROM agency_accounts').iterate()){account(row);accounts++}
 const uploads=new Map();
 for(const row of db.prepare('SELECT id,owner,object_key,size FROM ledger_uploads').iterate()){
  check(row.owner===OWNER&&uuid.test(row.id)&&row.object_key===OWNER+'/'+row.id,badFiles);
  uploads.set(row.id,row.size);
  files++;
 }
 if(tables.has('drive_files')){
  for(const {id,digest} of db.prepare('SELECT id,digest FROM drive_files').iterate()){
   check(uuid.test(id),badFiles);
   digests.set('drive/'+id,digest);
   files++;
  }
 }
 function attachment(id,sha,size){
  check(uploads.has(id)&&(size==null||uploads.get(id)===size),badFiles);
  if(sha!==undefined){
   const file='data/attachments/'+id;
   check(!digests.has(file)||digests.get(file)===sha,badFiles);
   digests.set(file,sha);
  }
 }
 function references(list){
  if(list===undefined)return;
  check(Array.isArray(list),badFiles);
  for(const f of list)attachment(f?.id,f?.sha256,f?.size);
 }
 for(const {owner,id,kind,data} of db.prepare('SELECT owner,id,kind,data FROM ledger_records').iterate()){
  const record=JSON.parse(data);
  check(owner===OWNER&&record?.id===id&&record.kind===kind&&(id==='settings')===(kind==='settings'));
  references(record.attachments);
  if(kind==='project')projects++;
  if(kind==='contractTemplate'){
   attachment(record.fileId,record.sha256);
   if(record.originalFileId)attachment(record.originalFileId);
  }
  if(kind==='projectDocument')attachment(record.attachments?.[0]?.id,record.sha256);
  if(kind==='contractEvent'&&record.outputHash)attachment(record.attachments?.[0]?.id,record.outputHash);
  if(kind==='projectReimbursement'){
   for(const line of record.lines||[])references(line.attachments);
   references(record.payment?.attachments);
  }
  records++;
 }
 return {workspaceName:nameOf(db),records,projects,accounts,files};
}

const config=new Set([DB,'bridge.secret','opc-connection.bin','opc-budget.bin','workspace-plan.json',
 'workspace-providers.bin','doubao-secure.json','reminder-rules.json','reimbursement-bank.key']);
function checkLayout(ready){
 for(const {name,dir,size} of inventory(ready)){
  if(dir){check(directories.has(name)||name==='auto-backups');continue}
  // Never install a publisher key from a backup. A cold SQLite read can
  // leave an empty WAL and the cache of its index, neither is authoritative.
  if(name===trust||name===DB+'-shm'||(size===0&&name===DB+'-wal')){
   fs.unlinkSync(path.join(ready,name));
   continue;
  }
  if(config.has(name)){
   if(name==='reimbursement-bank.key')check(size===32);
   continue;
  }
  if(/^auto-backups\/[^/]+\.flbackup$/.test(name))continue;
  const parts=name.split('/'),base=parts.pop(),parent=parts.join('/');
  check((parent==='data/attachments'||parent==='drive')&&uuid.test(base)||
   parent==='assistant-tasks'&&base.endsWith('.task')&&uuid.test(base.slice(0,-5)));
 }
 check(entry(path.join(ready,DB))?.isFile()&&entry(path.join(ready,'data','attachments'))?.isDirectory());
 check(/^[\x21-\x7e]+$/.test(workspaceBridge(ready)));
}
function unpack(ready,{archive,password},local,digests){
 try{verify({archive,password})}catch{check(false,'请核对备份密码，并确认选中了完整的 .baice 备份。')}
 readArchive(archive,password,ready);
 checkLayout(ready);
 // Authenticate and inspect schema before letting safecopy revoke sessions,
 // reset setup tokens or invalidate outstanding external invitations.
 const summary=readDatabase(ready,db=>inspectSource(db,local,digests));
 safeData(ready,true);
 const db=new DatabaseSync(path.join(ready,DB),{allowExtension:false});
 try{
  db.exec('PRAGMA trusted_schema=OFF; DELETE FROM agency_account_attempts; PRAGMA wal_checkpoint(TRUNCATE)');
 }finally{db.close()}
 return summary;
}

// A backup marked as protection for a destructive operation must actually
// pass the same isolated restore path as a browser upload on a new host.
export async function verifyPortableBackup({root,archive,password}){
 let trial;
 try{
  inventory(root,transient);
  const tables=readDatabase(root,schema),digests=new Map();
  trial=fs.mkdtempSync(path.join(path.dirname(archive),'.trial-'));
  unpack(trial,{archive,password},tables,digests);
  tree(trial,inventory(trial),createHash('sha256'),digests);
 }catch(error){failure(error)}
 finally{if(trial)fs.rmSync(trial,{recursive:true,force:true,maxRetries:2})}
}
function seal(root,ready,{id,mode,owner,stamp},digests){
 check(entry(ready)?.isDirectory()&&!entry(path.join(ready,'.running')),changed,409);
 const mac=createHmac('sha256',workspaceBridge(root)).update(JSON.stringify([id,mode,owner,stamp]));
 return tree(ready,inventory(ready),mac,digests);
}
export async function prepareReplacement(request){
 const {root,id,mode,owner,stamp}=request;
 let trial;
 try{
  const current=target(root,mode,owner);
  check(current.stamp===stamp,mode==='reset'?
   '备份后工作台资料有更新，本次未清空数据。请暂停修改，点「重新备份」后再重置。':changed,409);
  const folder=swapDirectory(root,id),ready=path.join(folder,'ready'),manifest=path.join(folder,'ready.sha256');
  check(entry(folder)?.isDirectory()&&!entry(ready)&&!entry(manifest),changed,409);
  trial=fs.mkdtempSync(path.join(folder,'checking-'));
  const digests=new Map();
  const summary=mode==='reset'?reset(trial,current):unpack(trial,request,current.tables,digests);
  const local=path.join(root,trust);
  if(entry(local))fs.copyFileSync(local,path.join(trial,trust),fs.constants.COPYFILE_EXCL);
  const digest=seal(root,trial,request,digests);
  fs.writeFileSync(manifest,digest,write);
  fs.renameSync(trial,ready);
  trial=null;
  return summary;
 }catch(error){failure(error)}
 finally{if(trial)fs.rmSync(trial,{recursive:true,force:true,maxRetries:2})}
}
export async function verifyWorkspaceSwap(root,request){
 const {id,mode,owner,stamp}=request;
 try{
  check(targetStamp(root,mode,owner)===stamp,changed,409);
  const folder=swapDirectory(root,id),manifest=path.join(folder,'ready.sha256');
  check(entry(folder)?.isDirectory(),changed,409);
  const info=entry(manifest);
  check(info?.isFile()&&info.nlink===1&&info.size===64,changed,409);
  const digest=seal(root,path.join(folder,'ready'),request);
  check(digest===fs.readFileSync(manifest,'utf8'),changed,409);
  return true;
 }catch(error){failure(error,changed,409)}
}
