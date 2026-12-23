// Import only an independently verified ledger. Never run the replacement restore
// path here: users, sharing grants, secret storage and the current brand stay local.
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {OWNER} from './store.mjs';
import {readZip,sha256} from './archive.mjs';
import {inspectBackup,makeBackup} from './backup.mjs';
import {calculate,DEFAULTS,recordDates,validateRecord} from '../lib/ledger.mjs';
import {projectSequence} from '../lib/identifiers.mjs';
import {validateAdvanceCapacity} from '../lib/reimbursement-advances.mjs';
import {legacyEmptyDelete,receiptCheck} from '../lib/filmledger-portable.mjs';
import {vatChoiceErrors} from '../lib/vat-choice.mjs';

class ImportProblem extends Error{
 constructor(message,status){super(message);this.status=status}
}
const reject=(message,status=400)=>{throw new ImportProblem(message,status)};
const damaged='文件不完整或校验失败，请从片场账本重新导出完整备份。';
const format='无法识别此版本。请选择片场账本导出的原始 .flbackup 完整备份。';
const used='此工作台已有业务或已修改公司资料。为避免覆盖，请改用刚开通的空白工作台。';
const external='备份有关联的协作、客户管理、云盘或加密资料，单独导入账本可能丢失关联，请改用整套工作台迁移。';
const invalid='账本数据或关联记录未通过校验，请回到原账本核对后重新导出。';
const fileError='凭证或合同原件与登记信息不符，请在原账本补齐附件后重新导出。';
const text=(v,max)=>typeof v==='string'&&v.length>0&&v.length<=max&&!v.includes('\0');
const date=v=>text(v,64)&&Number.isFinite(Date.parse(v));
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const id=v=>text(v,100)&&/^[\w-]+$/.test(v)&&!Object.hasOwn(Object.prototype,v);
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v);
const docx='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const types=new Set(['application/pdf','image/jpeg','image/png','image/webp',docx,'application/msword',
 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','text/plain','text/markdown','text/csv']);
const decoder=new TextDecoder('utf-8',{fatal:true});
function parse(bytes,scope){
 // Only top-level bill keys can be suppressed by the record and history APIs.
 let sealed=0;
 const result=JSON.parse(typeof bytes==='string'?bytes:decoder.decode(bytes),(key,value)=>{
  if(key==='externalBankEnvelope')sealed++;
  if(key==='__proto__'||key==='constructor'||key==='prototype'||(typeof value==='number'&&!Number.isFinite(value)))reject(invalid);
  return value;
 });
 if(sealed){
  const rows=scope==='data'&&Array.isArray(result?.records)?result.records:scope==='history'?[result]:[];
  if(rows.filter(r=>object(r)&&Object.hasOwn(r,'externalBankEnvelope')).length!==sealed)reject(external);
 }
 return result;
}

// Eligibility is checked again inside the write transaction, including tables
// that can acquire new data without advancing the ledger revision.
export function assertImportTarget(store){
 const db=store.sqlite;
 if(db.prepare("SELECT 1 FROM ledger_records WHERE owner<>? OR id<>'settings' OR kind<>'settings' LIMIT 1").get(OWNER)||
    db.prepare('SELECT 1 FROM ledger_uploads LIMIT 1').get()||
    db.prepare("SELECT 1 FROM ledger_audit WHERE owner<>? OR record_id<>'settings' OR action<>'create' OR before IS NOT NULL LIMIT 1").get(OWNER)||
    db.prepare('SELECT 1 FROM ledger_sequences WHERE project>0 LIMIT 1').get())reject(used,409);
 const tables=new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row=>row.name));
 for(const table of ['drive_files','drive_adoptions','drive_shares','drive_project_materials','ledger_external_invites',
  'agency_crm_leads','agency_crm_clients','agency_crm_opportunities','agency_crm_audit','project_assessments',
  'project_budget_drafts','project_recognition_jobs','bwork_ops_bids','bwork_ops_orders','bwork_ops_deliveries','bwork_ops_shares']){
  if(tables.has(table)&&db.prepare('SELECT 1 FROM '+table+' LIMIT 1').get())reject(used,409);
 }
 if(tables.has('agency_calendar')&&db.prepare("SELECT 1 FROM agency_calendar WHERE key='personal' AND json_array_length(data,'$.items')>0").get())reject(used,409);
 const local=store.snapshot().records[0];
 if(local){
  const fields=new Set(['workspaceName','name','startDate','id','kind']);
  // CompleteSetup writes the same brand into both fields. A separate legal
  // company name or different tax values represent user edits, even in an
  // older database without audit rows.
  if(!text(local.workspaceName||local.name,256)||local.name&&local.name!==local.workspaceName&&local.name!==DEFAULTS.name||
     Object.keys(local).some(k=>!fields.has(k)&&(!Object.hasOwn(DEFAULTS,k)||local[k]!==DEFAULTS[k])))reject(used,409);
 }
}

// Filenames, business details and parser messages may be private. Only fixed
// explanations generated here cross the worker boundary.
function failure(error){
 if(error instanceof ImportProblem)throw error;
 if(error?.code==='ENOSPC'||error?.errcode===13)reject('可用空间不足，请先腾出空间再试。',409);
 if(['EIO','EPERM','ENOENT','EACCES','EROFS'].includes(error?.code))reject('无法读写备份文件，请检查存储空间及文件是否完整。',409);
 reject(damaged);
}

function checkMetadata(data,files,receipts){
 let origin;
 function owner(value){
  if(!text(value,256)||/[\s/\\\u0000-\u001f\u007f]/.test(value)||/^\.+$/.test(value)||origin!==undefined&&value!==origin)
   reject('备份的账套归属不一致，请只导入同一工作室的完整备份。');
  origin=value;
 }
 const uploads=new Map();
 for(const row of data.uploads){
  if(!uuid(row?.id)||uploads.has(row.id)||!types.has(row.mime)||!text(row.name,200)||!date(row.at)||
     !Number.isSafeInteger(row.size)||row.size!==files.get('attachments/'+row.id)?.size||
     typeof row.object_key!=='string'||!row.object_key.endsWith('/'+row.id))reject(fileError);
  // Preserve identifiers used by records. Source object keys are never paths.
  owner(row.object_key.slice(0,-37));
  if(row.owner!==undefined)owner(row.owner);
  uploads.set(row.id,row);
 }
 if(uploads.size+1!==files.size)reject(fileError);
 const auditIds=new Set();
 let sequence=0;
 for(const a of data.audit){
  if(!id(a?.id)||auditIds.has(a.id)||!date(a.at)||!text(a.action,8192)||!id(a.record_id))reject('操作记录不完整或重复，请在原账本核对后重新导出。');
  if(a.owner!==undefined)owner(a.owner);
  if(a.id.startsWith('finlink_')||/^fin_[a-f0-9]{64}$/.test(a.record_id))reject(external);
  auditIds.add(a.id);
  if(legacyEmptyDelete(a))continue;
  for(const side of ['before','after']){
   const s=a[side];
   if(s===null)continue;
   if(!text(s,4_000_000))reject(invalid);
   const history=parse(s,'history');
   if(!object(history))reject(invalid);
   if(!receipts.accept(history,a.record_id))reject(external);
   // The read API recognizes the literal key to redact the encrypted value.
   // Normalize escaped property names without changing any ciphertext.
   if(Object.hasOwn(history,'externalBankEnvelope')&&!s.includes('"externalBankEnvelope"'))a[side]=JSON.stringify(history);
   sequence=projectSequence([history],sequence);
  }
 }
 return {uploads,sequence};
}

function checkRecords(data,files,uploads,receipts){
 const byId=new Map();
 for(const r of data.records){
  if(!id(r?.id)||!text(r.kind,50)||byId.has(r.id))reject('业务记录编号无效或重复，请在原账本核对后重新导出。');
  if(r.opcOrderId||r.crmOpportunityId||r.driveId||r.driveFileId||!receipts.accept(r,r.id)||/^fin_[a-f0-9]{64}$/.test(r.id))reject(external);
  if((r.kind==='settings')!==(r.id==='settings')||r.kind==='taxPeriod'&&r.id!=='tax-'+r.month||
     r.kind==='close'&&r.id!=='close-'+r.month)reject(invalid);
  byId.set(r.id,r);
 }
 if(!data.records.some(r=>r.kind!=='settings'))reject('备份里没有可导入的业务，请确认是否选对了账套。');
 if(!byId.has('settings')&&data.records.some(r=>['entry','labor','payroll','asset','adjustment','taxPeriod','close','opening'].includes(r.kind)))
  reject('缺少原账本的启用时间及财税设置，无法安全核对余额，请在原账本保存公司设置后重新导出。');
 function file(id,digest){
  if(!uploads.has(id)||digest!==undefined&&files.get('attachments/'+id).sha256!==digest)reject(fileError);
 }
 function references(list){
  if(list===undefined)return;
  if(!Array.isArray(list))reject(fileError);
  for(const f of list){
   file(f?.id,f?.sha256);
   if(f.size!=null&&f.size!==uploads.get(f.id).size)reject(fileError);
  }
 }
 for(const r of data.records){
  references(r.attachments);
  if(r.kind==='contractTemplate'){
   file(r.fileId,r.sha256);
   if(uploads.get(r.fileId).mime!==docx)reject(fileError);
   if(r.originalFileId)file(r.originalFileId);
  }
  if(r.kind==='projectDocument')file(r.attachments?.[0]?.id,r.sha256);
  if(r.kind==='contractEvent'){
   if(r.outputHash)file(r.attachments?.[0]?.id,r.outputHash);
   // Early versions stored only a template fingerprint. Never force them
   // to point to the current template, which may have since been revised.
   if(r.templateId&&byId.get(r.templateId)?.kind!=='contractTemplate')reject(fileError);
  }
  if(r.kind==='projectReimbursement'){
   for(const line of r.lines||[])references(line.attachments);
   references(r.payment?.attachments);
  }
  if(r.reimbursementId&&byId.get(r.reimbursementId)?.kind!=='projectReimbursement')reject(invalid);
  if(validateRecord(r,data.records).length)reject(invalid);
 }
 if(validateAdvanceCapacity(data.records).length||vatChoiceErrors([],data.records,[]).length)reject(invalid);
 const dates=data.records.flatMap(recordDates);
 if(dates.some(day=>!/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(day)))reject(invalid);
 const latest=dates.sort().at(-1)||byId.get('settings')?.startDate||DEFAULTS.startDate;
 const {people}=calculate(data.records,latest.slice(0,7));
 if([...people.payroll,...people.labor].some(r=>!Number.isSafeInteger(r.net)||r.net<0))reject(invalid);
}

function readLedger(file,stage){
 let zip;
 try{
  const stat=fs.lstatSync(file);
  if(!stat.isFile()||stat.nlink!==1)reject(format);
  zip=readZip(file,{strict:true});
  const mf=zip.entries.get('manifest.json');
  if(!mf||mf.size>32*1024*1024)reject(format);
  const manifest=parse(mf.read());
  if(manifest?.format!=='filmledger-full-backup'||manifest.version!==1||!Array.isArray(manifest.files))reject(format);
  const files=new Map();
  for(const row of manifest.files){
   const name=row?.name;
   if(typeof name!=='string'||(name!=='data.json'&&(!name.startsWith('attachments/')||!uuid(name.slice(12))))||
      files.has(name)||!Number.isSafeInteger(row.size)||zip.entries.get(name)?.size!==row.size||
      !/^[a-f0-9]{64}$/.test(row.sha256))reject(damaged);
   files.set(name,row);
  }
  if(!files.has('data.json')||zip.entries.size!==files.size+1)reject(damaged);
  function verified(name){
   const bytes=zip.entries.get(name).read();
   if(sha256(bytes)!==files.get(name).sha256)reject(damaged);
   return bytes;
  }
  const data=parse(verified('data.json'),'data');
  if(!['filmledger-offline','filmledger-cloud'].includes(data?.app)||data.schema!==1||!date(data.createdAt)||
     !Array.isArray(data.records)||!Array.isArray(data.audit)||!Array.isArray(data.uploads))reject(format);
  const receipts=receiptCheck();
  const {uploads,sequence}=checkMetadata(data,files,receipts);
  checkRecords(data,files,uploads,receipts);
  // At most one attachment needs to be resident at a time. Never extract ZIP
  // names, or use the filename or storage prefix supplied in the backup.
  for(const id of uploads.keys()){
   const bytes=verified('attachments/'+id);
   if(stage)fs.writeFileSync(path.join(stage,id),bytes,{mode:0o600,flag:'wx',flush:true});
  }
  const count=kind=>data.records.filter(r=>r.kind===kind).length;
  const summary={records:data.records.length,files:data.uploads.length,projects:count('project'),entries:count('entry'),
   contacts:count('contact'),contracts:count('contract'),audit:data.audit.length,settings:count('settings')===1,
   date:new Date(data.createdAt).toISOString()};
  if(receipts.size)summary.encryptedBills=receipts.size;
  return {data,summary,sequence:projectSequence(data.records,sequence)};
 }catch(e){failure(e)}finally{zip?.close()}
}

export function inspectFilmledger(file){return readLedger(file).summary}

function apply(store,stage,{data,sequence,summary},revision){
 const db=store.sqlite,now=new Date().toISOString();
 const settings=store.snapshot().records[0];
 if(settings&&!summary.settings){
  // A backup with only contacts/projects can predate an explicit settings
  // record. Ensure the target's start date still permits those project dates.
  const combined=[settings,...data.records];
  if(data.records.some(r=>validateRecord(r,combined).length))reject('备份缺少设置，项目日期与新账套启用月不符，请在原账本保存公司设置后重新导出。',409);
 }
 const record=db.prepare('INSERT INTO ledger_records(owner,id,kind,data,updated) VALUES(?,?,?,?,?)');
 const update=db.prepare("UPDATE ledger_records SET data=?,updated=? WHERE owner=? AND id='settings' AND kind='settings'");
 for(const r of data.records){
  if(r.kind==='settings'&&settings){
   const merged={...r,workspaceName:settings.workspaceName||settings.name};
   update.run(JSON.stringify(merged),now,OWNER);
  }else record.run(OWNER,r.id,r.kind,JSON.stringify(r),now);
 }
 const audit=db.prepare('INSERT INTO ledger_audit(id,owner,at,action,record_id,before,after) VALUES(?,?,?,?,?,?,?)');
 for(const row of data.audit)audit.run(row.id,OWNER,row.at,row.action,row.record_id,row.before,row.after);
 audit.run(randomUUID(),OWNER,now,'import-filmledger','filmledger',null,JSON.stringify(summary));
 db.prepare('INSERT INTO ledger_sequences(owner,project) VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET project=MAX(project,excluded.project)').run(OWNER,sequence);
 db.prepare('INSERT INTO ledger_meta(owner,revision,token) VALUES(?,?,?) ON CONFLICT(owner) DO UPDATE SET revision=excluded.revision,token=excluded.token')
  .run(OWNER,revision+1,randomUUID());
 const upload=db.prepare('INSERT INTO ledger_uploads(id,owner,name,mime,size,object_key,at) VALUES(?,?,?,?,?,?,?)');
 for(const f of data.uploads)upload.run(f.id,OWNER,f.name,f.mime,f.size,OWNER+'/'+f.id,f.at);
 const moved=[];
 try{
  for(const f of data.uploads){
   const src=path.join(stage,f.id),dst=store.filePath(OWNER+'/'+f.id);
   // A link publishes the already flushed bytes atomically and cannot replace
   // an unregistered original, a symlink or another concurrent import's file.
   fs.linkSync(src,dst);
   moved.push(dst);
   fs.unlinkSync(src);
  }
  if(moved.length&&process.platform!=='win32'){
   const fd=fs.openSync(store.attachments,'r');
   try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
  }
  db.exec('COMMIT');
 }catch(error){
  for(const target of moved)try{fs.unlinkSync(target)}catch{}
  if(error.code==='EEXIST')reject('检测到同名原件，已取消导入。请使用全新的工作台。',409);
  throw error;
 }
 return {...summary,revision:revision+1};
}

export function importFilmledger(store,file,{root,revision}){
 let stage;
 const recheck=()=>{
  if(store.revision()!==revision)reject('检查后工作台发生了变化，请重新选择备份并检查。',409);
  assertImportTarget(store);
 };
 try{
  recheck();
  if(!fs.lstatSync(store.attachments).isDirectory())reject('附件目录不可用，请先检查工作台存储。',409);
  stage=fs.mkdtempSync(path.join(store.attachments,'.filmledger-'));
  const source=readLedger(file,stage);
  const db=store.sqlite;
  db.exec('BEGIN IMMEDIATE');
  try{
   recheck();
   const dest=path.join(root,'auto-backups');
   fs.mkdirSync(dest,{recursive:true,mode:0o700});
   if(!fs.lstatSync(dest).isDirectory())reject('无法创建保护备份，已停止导入。',409);
   const before=path.join(dest,'before-filmledger-'+Date.now()+'-'+randomUUID()+'.flbackup');
   makeBackup(store,before,{reason:'before-filmledger',verify:true});
   // Also verify that the existing recovery path accepts this snapshot.
   try{inspectBackup(before).zip.close()}catch{reject('导入前的保护备份无法还原，已停止导入。请检查工作台初始设置。',409)}
   recheck();
   return apply(store,stage,source,revision);
  }catch(error){
   if(db.isTransaction)db.exec('ROLLBACK');
   throw error;
  }
 }catch(error){
  if(error instanceof ImportProblem)throw error;
  if(error?.code==='ENOSPC'||error?.errcode===13)failure(error);
  reject('导入未完成，请检查可用空间及目标是否为空，再重新选择备份。',409);
 }finally{
  if(stage)try{fs.rmSync(stage,{recursive:true,force:true,maxRetries:2})}catch{}
 }
}
