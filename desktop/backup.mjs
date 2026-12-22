import {validateAdvanceCapacity} from '../lib/reimbursement-advances.mjs';
import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
import {writeZip,readZip,sha256} from './archive.mjs';import {OWNER} from './store.mjs';import {validateRecord,calculate,recordDates,DEFAULTS} from '../lib/ledger.mjs';
export function makeBackup(store,destination,{reason='manual',progress,verify=false}={}){
 const snap=store.snapshot(),data=Buffer.from(JSON.stringify({app:'filmledger-offline',version:'1.3.0',schema:1,createdAt:new Date().toISOString(),reason,...snap}));
 const files=[],total=data.length+snap.uploads.reduce((sum,row)=>sum+Number(row.size),0);
 let done=0;
 function advance(phase,bytes=0){
  done+=bytes;
  progress?.({phase,done,total:total*(verify?2:1),records:snap.records.length,files:snap.uploads.length});
 }
 function* contents(){
  advance('pack');
  files.push({name:'data.json',size:data.length,sha256:sha256(data)});
  yield {name:'data.json',bytes:data};
  advance('pack',data.length);
  for(const f of snap.uploads){
   if(f.object_key!==OWNER+'/'+f.id)throw Error('附件编号不一致。');
   const file=store.filePath(f.object_key);
   if(!fs.lstatSync(path.dirname(file)).isDirectory())throw Error('附件目录无效。');
   const stat=fs.lstatSync(file,{throwIfNoEntry:false});
   if(!stat?.isFile()||stat.nlink!==1||stat.size!==Number(f.size))throw Error('附件原件缺失或大小不符，无法生成完整备份。');
   const bytes=fs.readFileSync(file),name='attachments/'+f.id;
   if(bytes.length!==stat.size)throw Error('备份期间附件发生变化，请重试。');
   files.push({name,size:bytes.length,sha256:sha256(bytes)});
   yield {name,bytes};
   advance('pack',bytes.length);
  }
  yield {name:'manifest.json',bytes:Buffer.from(JSON.stringify({format:'filmledger-full-backup',version:1,files}))};
 }
 fs.mkdirSync(path.dirname(destination),{recursive:true});
 const temp=destination+'.'+crypto.randomUUID()+'.tmp';
 try{
  writeZip(temp,contents());
  if(verify){
   advance('verify');
   const zip=readZip(temp);
   try{
    const manifest=JSON.parse(zip.entries.get('manifest.json').read().toString());
    if(JSON.stringify(manifest.files)!==JSON.stringify(files))throw Error('备份清单未通过校验。');
    for(const row of files){
     const bytes=zip.entries.get(row.name).read();
     if(sha256(bytes)!==row.sha256)throw Error('备份未通过校验。');
     advance('verify',bytes.length);
    }
   }finally{zip.close()}
  }
  fs.renameSync(temp,destination);
 }finally{if(fs.existsSync(temp))fs.unlinkSync(temp)}
 return {path:destination,records:snap.records.length,files:snap.uploads.length,size:fs.statSync(destination).size};
}
export function inspectBackup(file){const zip=readZip(file);try{const mf=zip.entries.get('manifest.json');if(!mf)throw Error('缺少备份清单');const manifest=JSON.parse(mf.read().toString());if(manifest.format!=='filmledger-full-backup'||manifest.version!==1||!Array.isArray(manifest.files))throw Error('备份格式不支持');const allowed=new Set(['manifest.json']);for(const f of manifest.files){if(!(f.name==='data.json'||/^attachments\/[a-f0-9-]{36}$/.test(f.name))||allowed.has(f.name))throw Error('备份文件路径不合法');allowed.add(f.name);const entry=zip.entries.get(f.name);if(!entry||entry.size!==f.size||sha256(entry.read())!==f.sha256)throw Error('文件损坏或校验不符：'+f.name);}if(zip.entries.size!==allowed.size)throw Error('备份包含未登记的文件');const data=JSON.parse(zip.entries.get('data.json').read().toString());if(data.app!=='filmledger-offline'||data.schema!==1||!Array.isArray(data.records)||!Array.isArray(data.uploads)||!Array.isArray(data.audit))throw Error('账套格式不支持');const ids=new Set();for(const r of data.records){if(ids.has(r.id))throw Error('账务记录重复');ids.add(r.id);const errors=validateRecord(r,data.records);if(errors.length)throw Error('备份业务校验失败：'+(r.doc||r.name||r.kind)+' '+errors.join('；'));}const advanceErrors=validateAdvanceCapacity(data.records);if(advanceErrors.length)throw Error('备份备用金校验失败：'+advanceErrors.join('；'));const attachmentIds=new Set();for(const f of data.uploads){if(!/^[a-f0-9-]{36}$/.test(f.id)||f.object_key!==OWNER+'/'+f.id||attachmentIds.has(f.id)||!allowed.has('attachments/'+f.id)||Number(f.size)!==zip.entries.get('attachments/'+f.id).size||!['application/pdf','image/jpeg','image/png','image/webp','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/msword','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','text/plain','text/markdown','text/csv'].includes(f.mime))throw Error('附件登记信息不合法');attachmentIds.add(f.id);}for(const r of data.records){if(r.kind==='contractTemplate'){if(!attachmentIds.has(r.fileId))throw Error('合同模板原件缺失');if(sha256(zip.entries.get('attachments/'+r.fileId).read())!==r.sha256)throw Error('合同模板原件哈希不匹配');}}for(const r of data.records)for(const f of r.attachments||[])if(!attachmentIds.has(f.id))throw Error('业务关联附件缺失：'+f.name);const latest=data.records.flatMap(recordDates).sort().at(-1)||DEFAULTS.startDate;calculate(data.records,latest.slice(0,7));return {data,zip,records:data.records.length,files:data.uploads.length,date:data.createdAt};}catch(e){zip.close();throw e;}}
export function restoreBackup(store,file){const inspected=inspectBackup(file),{data,zip}=inspected,stage=path.join(store.directory,'restore-stage-'+crypto.randomUUID()),revision=store.revision()+1;fs.mkdirSync(stage);const moved=[];try{for(const f of data.uploads)fs.writeFileSync(path.join(stage,f.id),zip.entries.get('attachments/'+f.id).read(),{mode:0o600});store.sqlite.exec('BEGIN IMMEDIATE');try{for(const table of ['ledger_records','ledger_uploads','ledger_audit','ledger_meta'])store.sqlite.prepare('DELETE FROM '+table+' WHERE owner=?').run(OWNER);for(const r of data.records)store.sqlite.prepare('INSERT INTO ledger_records(owner,id,kind,data,updated) VALUES(?,?,?,?,?)').run(OWNER,r.id,r.kind,JSON.stringify(r),new Date().toISOString());for(const f of data.uploads)store.sqlite.prepare('INSERT INTO ledger_uploads(id,owner,name,mime,size,object_key,at) VALUES(?,?,?,?,?,?,?)').run(f.id,OWNER,String(f.name).slice(0,200),f.mime,f.size,OWNER+'/'+f.id,f.at);for(const a of data.audit)store.sqlite.prepare('INSERT INTO ledger_audit(id,owner,at,action,record_id,before,after) VALUES(?,?,?,?,?,?,?)').run(a.id,OWNER,a.at,a.action,a.record_id,a.before,a.after);store.sqlite.prepare('INSERT INTO ledger_meta(owner,revision,token) VALUES(?,?,?)').run(OWNER,revision,crypto.randomUUID());store.sqlite.prepare('INSERT INTO ledger_audit(id,owner,at,action,record_id,before,after) VALUES(?,?,?,?,?,?,?)').run(crypto.randomUUID(),OWNER,new Date().toISOString(),'restore-full-backup','full-backup',null,JSON.stringify({from:file,records:data.records.length,files:data.uploads.length}));for(const f of data.uploads){const target=store.filePath(OWNER+'/'+f.id);if(fs.existsSync(target)){if(sha256(fs.readFileSync(target))!==sha256(fs.readFileSync(path.join(stage,f.id))))throw Error('同一附件编号内容不同，已取消恢复');}else{fs.renameSync(path.join(stage,f.id),target);moved.push(target);}}store.sqlite.exec('COMMIT');}catch(e){store.sqlite.exec('ROLLBACK');for(const f of moved)if(fs.existsSync(f))fs.unlinkSync(f);throw e;}store.checkpoint();return {revision,records:data.records.length,files:data.uploads.length};}finally{zip.close();fs.rmSync(stage,{recursive:true,force:true});}}
export function dailyBackup(store,root,force=false){const date=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'}),folder=path.join(root,'auto-backups');fs.mkdirSync(folder,{recursive:true});const name='daily-'+date+'.flbackup',file=path.join(folder,name);if(force||!fs.existsSync(file))makeBackup(store,file,{reason:'automatic-daily'});const days=fs.readdirSync(folder).filter(x=>/^daily-\d{4}-\d{2}-\d{2}\.flbackup$/.test(x)).sort().reverse();for(const old of days.slice(30))fs.unlinkSync(path.join(folder,old));return file;}
