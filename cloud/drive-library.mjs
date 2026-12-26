import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {OWNER} from '../desktop/store.mjs';
import {driveReferences} from './drive-refs.mjs';

const MB=1024*1024;
const idOK=id=>typeof id==='string'&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id);
const parse=(s,def={})=>{try{return JSON.parse(s)??def}catch{return def}};
const normalize=(s,max)=>typeof s==='string'?s.normalize('NFC').replace(/[\0-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,max):'';
const iso=()=>new Date().toISOString();
const unique=xs=>[...new Set(xs)];
const key=s=>s.normalize('NFC').toLowerCase();

export function driveLibrary({db,store,get,all,run,find,fmt,legacy,dir,materials,extraReferences,hash,ext,validName,forced,txn,fail,missing}){
 db.exec(
  'CREATE TABLE IF NOT EXISTS drive_adoptions(fileId TEXT NOT NULL,uploadId TEXT PRIMARY KEY);'+
  'CREATE INDEX IF NOT EXISTS by_drive_adoption ON drive_adoptions(fileId);'+
  'CREATE TABLE IF NOT EXISTS drive_names(fileId TEXT PRIMARY KEY,originalName TEXT NOT NULL,mode TEXT NOT NULL,source TEXT NOT NULL,revision TEXT NOT NULL);'+
  'CREATE TABLE IF NOT EXISTS drive_auto_tags(fileId TEXT NOT NULL,category TEXT NOT NULL,tags TEXT NOT NULL,source TEXT NOT NULL,at TEXT NOT NULL,PRIMARY KEY(fileId,category));'
 );
 const realDir=fs.realpathSync.native(dir);
 function checkDirectory(){
  const s=fs.lstatSync(dir);
  if(!s.isDirectory()||s.isSymbolicLink()||fs.realpathSync.native(dir)!==realDir)fail('云盘目录已变更，请检查存储设置。',409);
 }
 const uploadListeners=new Set(),purgeListeners=new Set();
 function listen(list,listener){list.add(listener);return ()=>list.delete(listener)}
 function notify(list,...args){
  for(const fn of list)try{Promise.resolve(fn(...args)).catch(()=>{})}catch{}
 }
 function references(ids){return driveReferences({db,ids,extra:extraReferences})}
 function assertUnreferenced(id){
  const refs=references([id]).get(id)||[];
  if(refs.length)throw Object.assign(Error('此文件仍由「'+refs[0].title+'」'+(refs.length>1?'等 '+refs.length+' 处':'')+'引用，请先解除引用。'),{status:409,references:refs});
 }
 function fileRefs(id){
  if(!idOK(id)||!(get('SELECT 1 FROM drive_files WHERE id=?',id)||legacy(id)))missing();
  return {references:references([id]).get(id)||[]}
 }
 function enhance(file,names,tagMap){
  const name=names?names.get(file.id):get('SELECT * FROM drive_names WHERE fileId=?',file.id);
  const rows=tagMap?tagMap.get(file.id)||[]:all('SELECT * FROM drive_auto_tags WHERE fileId=? ORDER BY at DESC',file.id);
  const autoTags=unique(rows.flatMap(x=>parse(x.tags,[])));
  const tagSource=unique(rows.map(x=>x.source)).join('、');
  return {...file,originalName:name?.originalName||file.name,autoNamed:name?.mode==='auto',manualName:name?.mode==='manual',
   namedBy:name?.source||'',autoTags,tagSource};
 }
 const copyCache=new Map();
 // Older versions retained an immutable copy in the ledger but no origin ID.
 // File identity cannot be inferred even from the same bytes. Report matches
 // separately, never use this heuristic to block the user's delete request.
 function legacyCopies(files,refs,uploads){
  const candidates=new Map();
  for(const item of files){
   if(item.legacy||item.size>24*MB)continue;
   const k=item.size+'|'+item.originalName;
   if(!candidates.has(k))candidates.set(k,[]);
   candidates.get(k).push(item);
  }
  let remaining=48*MB;
  for(const row of uploads){
   if(row.adopted||!refs.has(row.id)||!idOK(row.id))continue;
   const matches=candidates.get(row.size+'|'+row.name);
   if(!matches?.length||!row.object_key)continue;
   try{
    const target=store.filePath(row.object_key),st=fs.lstatSync(target);
    if(!st.isFile()||st.isSymbolicLink()||st.size!==row.size||fs.lstatSync(store.attachments).isSymbolicLink())continue;
    const stamp=[st.ino,st.size,st.ctimeMs,st.mtimeMs].join(':');
    let cached=copyCache.get(row.id);
    if(cached?.stamp!==stamp){
     if(st.size>remaining)continue;
     remaining-=st.size;
     cached={stamp,digest:hash(fs.readFileSync(target))};copyCache.set(row.id,cached)
    }
    for(const f of matches)if(get('SELECT digest FROM drive_files WHERE id=?',f.id)?.digest===cached.digest){
     f.copies??=[];f.copies.push(...refs.get(row.id))
    }
   }catch{/* A missing historical copy is not evidence of an active reference. */}
  }
 }
 function maps(){
  const names=new Map(all('SELECT * FROM drive_names').map(n=>[n.fileId,n])),tags=new Map();
  for(const row of all('SELECT * FROM drive_auto_tags ORDER BY at DESC')){
   if(!tags.has(row.fileId))tags.set(row.fileId,[]);
   tags.get(row.fileId).push(row)
  }
  return {names,tags}
 }
 function describeAll(files,uploads){
  const {names,tags}=maps(),refs=references();
  const result=files.map(f=>({...enhance(f,names,tags),references:refs.get(f.id)||[]}));
  legacyCopies(result,refs,uploads);
  return result
 }
 function tag(fileId,tags,tagSource,category){
  const values=unique((Array.isArray(tags)?tags:[]).map(t=>normalize(t,20)).filter(t=>t&&/[\p{L}\d]/u.test(t)&&!/[#<>，,;；:/\\]/.test(t))).slice(0,12);
  if(!values.length)return;
  const source=normalize(tagSource,40)||'豆包';
  run('INSERT OR REPLACE INTO drive_auto_tags(fileId,category,tags,source,at) VALUES(?,?,?,?,?)',fileId,category,JSON.stringify(values),source,iso());
 }
 // Called only by successful recognition flows. Global suggestions live
 // outside project-specific labels, so no user's own category is replaced.
 function applyAutoTags(id,tags,tagSource,actor,kind){
  if(!idOK(id))return null;
  const file=get('SELECT * FROM drive_files WHERE id=?',id)||legacy(id);
  if(!file||file.trash)return null;
  const src=normalize(tagSource,40)||'豆包';
  db.exec('SAVEPOINT tag_drive_item');
  try{
   tag(id,tags,src,'business:'+(kind||src));
   if(file.legacy){
    const parent=get('SELECT a.fileId FROM drive_adoptions a JOIN drive_files f ON a.fileId=f.id AND f.trash=0 WHERE uploadId=?',id);
    if(parent)tag(parent.fileId,tags,src,'business:'+(kind||src));
   }
   db.exec('RELEASE tag_drive_item');
  }catch(e){db.exec('ROLLBACK TO tag_drive_item; RELEASE tag_drive_item');throw e}
  return enhance(fmt(file))
 }
 function clearTags(id){
  if(!idOK(id))missing();
  const file=get('SELECT * FROM drive_files WHERE id=?',id)||legacy(id);
  if(!file||file.trash)missing();
  run('DELETE FROM drive_auto_tags WHERE fileId=?',id);
  return enhance(fmt(file))
 }
 function markName(item,mode,source=''){
  run('INSERT INTO drive_names(fileId,originalName,mode,source,revision) VALUES(?,?,?,?,?) ON CONFLICT(fileId) DO UPDATE SET mode=excluded.mode,source=excluded.source,revision=excluded.revision',
   item.id,item.name,mode,normalize(source,40),randomUUID())
 }
 function uniqueName(item,proposed){
  const name=validName(proposed);
  if(ext(name)!==ext(item.name))fail('请保留原文件扩展名。');
  const suffix=path.extname(item.name),base=name.slice(0,-suffix.length).trim();
  if(!base)fail('文件名称不能为空。');
  const used=new Set(all('SELECT name FROM drive_files WHERE id<>? AND projectId=? AND folderId=? AND trash=0',item.id,item.projectId,item.folderId).map(f=>key(f.name)));
  let value=base+suffix,n=1;
  while(used.has(key(value))){
   const end=' ('+(++n)+')'+suffix;
   value=base.slice(0,180-end.length).replace(/[\ud800-\udbff]$/,'').trimEnd()+end
  }
  return validName(value)
 }
 function restoreName(item,actor){
  const original=get('SELECT originalName FROM drive_names WHERE fileId=?',item.id)?.originalName;
  if(!original)fail('该文件没有可以还原的名称。',409);
  const name=uniqueName(item,original);
  markName(item,'manual');
  run('UPDATE drive_files SET name=? WHERE id=?',name,item.id);
  const value=enhance(fmt({...item,name}));materials.touch(value,'move',actor);
  return value
 }

 function listForNaming(id,{includePrivate=false,scope={},excluded}={}){
  checkDirectory();
  const rows=all('SELECT f.*,n.revision AS nameRev,EXISTS (SELECT 1 FROM drive_no_ai WHERE fileId=f.id) AS blocked '+
   'FROM drive_files f LEFT JOIN drive_names n ON n.fileId=f.id WHERE f.trash=0'+(id?' AND f.id=?':''),...(id?[id]:[]));
  const skip=key=>{if(excluded)excluded[key]++};
  if(!rows.length)return [];
  const refs=references(id?[id]:undefined);
  const {names,tags}=id?{}:maps();
  const files=rows.map(r=>enhance(fmt(r),names,tags));
  // A background batch checks every revision before reading and writing.
  // Query only this file and its own project when validating one item.
  const byFile=new Map();
  const links=all("SELECT m.fileId,m.projectId,m.stage,m.tags,m.ai FROM drive_project_materials m "+
   "JOIN ledger_records p ON p.owner=? AND p.kind='project' AND p.id=m.projectId"+(id?' WHERE m.fileId=?':''),OWNER,...(id?[id]:[]));
  for(const m of links){
   if(!byFile.has(m.fileId))byFile.set(m.fileId,[]);
   byFile.get(m.fileId).push({...m,tags:parse(m.tags,[]),ai:!!m.ai})
  }
  const projects=new Map(),folders=new Map();
  if(!id){
   for(const p of all("SELECT id,data FROM ledger_records WHERE owner=? AND kind='project'",OWNER))projects.set(p.id,parse(p.data));
   for(const f of all('SELECT id,name FROM drive_folders'))folders.set(f.id,f.name)
  }
  const out=[];
  for(const [i,file] of files.entries()){
   const r=rows[i],members=byFile.get(file.id)||[],frefs=refs.get(file.id)||[];
   const projectId=file.projectId||(members.length===1?members[0].projectId:'');
   if(scope.ids&&!scope.ids.has(file.id)||scope.folderId&&scope.folderId!==file.folderId)continue;
   if(scope.projectId&&scope.projectId!==projectId){
    if(members.some(m=>m.projectId===scope.projectId))skip('shared');
    continue
   }
   // Ordinary internal items are opt-in, metadata-only. Never broaden access
   // to a business original, an analysed document, or an adopted copy.
   if(!idOK(file.id)||r.blocked||forced.test(file.name)||forced.test(file.originalName)||members.some(m=>m.stage==='商务')||
      frefs.some(x=>['assistant','order','entry','contract','reimbursement','ledger','schedule'].includes(x.kind))||
      file.private&&(frefs.some(x=>x.kind!=='project')||
       get("SELECT 1 FROM drive_auto_tags WHERE fileId=? AND category<>'naming'",file.id)||
       get('SELECT 1 FROM drive_adoptions WHERE fileId=?',file.id))){
    skip('protected');continue
   }
   if(file.private&&!includePrivate){skip('internal');continue}
   const filePath=path.join(dir,file.id);
   const st=fs.lstatSync(filePath,{throwIfNoEntry:false});
   if(!st?.isFile()||st.isSymbolicLink()||st.size!==file.size){skip('unavailable');continue}
   const p=id&&projectId?parse(get("SELECT data FROM ledger_records WHERE owner=? AND kind='project' AND id=?",OWNER,projectId)?.data):projects.get(projectId);
   const m=members.find(m=>m.projectId===projectId);
   const folderName=(id&&file.folderId?get('SELECT name FROM drive_folders WHERE id=?',file.folderId)?.name:folders.get(file.folderId))||'';
   file.defaultStage=materials.fallbackStage({...file,name:file.originalName||file.name});
   if(forced.test(folderName)||forced.test(p?.name||'')||m?.tags?.some(x=>forced.test(x))){skip('protected');continue}
   const source={...file,projectId,projectName:p?.name||'',projectCode:p?.code||'',folderName,stage:m?.stage||file.defaultStage,tags:m?.tags||[],allowContent:!file.private&&members.every(x=>x.ai)};
   const revision=hash(JSON.stringify([source,r.projectId,r.nameRev,r.digest,st.ino,st.ctimeMs,st.mtimeMs]));
   out.push({...source,revision})
  }
  return out
 }
 function namingSource(id,includePrivate=false){return idOK(id)?listForNaming(id,{includePrivate})[0]||null:null}
 function current(id,revision,includePrivate=false){
  const found=namingSource(id,includePrivate);
  if(!found||found.revision!==revision)fail('文件、权限或引用状态已变化，请重新选择。',409);
  return found
 }
 function readForNaming(id,revision){
  const item=current(id,revision);
  let bytes=null;
  if(item.size<=8*MB&&item.allowContent){
   bytes=fs.readFileSync(find(id,'public').file);
   if(hash(bytes)!==get('SELECT digest FROM drive_files WHERE id=?',id)?.digest)fail('云盘原件校验失败。',409)
  }
  return {...item,bytes}
 }
 function applyName(id,revision,name,actor,source='豆包',tags=[],tagSource=source,includePrivate=false){
  return txn(()=>{
   current(id,revision,includePrivate&&source==='本地规则'&&tagSource==='本地规则');
   const item=get('SELECT * FROM drive_files WHERE id=?',id);
   const target=name===item.name?item.name:uniqueName(item,name);
   if(forced.test(target))fail('涉及商务或敏感信息的文件请在云盘手工核对名称。',409);
   if(target!==item.name){
    markName(item,'auto',source);
    run('UPDATE drive_files SET name=? WHERE id=?',target,id);
    materials.touch(fmt({...item,name:target}),'move',actor)
   }else if(!get('SELECT 1 FROM drive_names WHERE fileId=?',id))markName(item,'auto',source);
   tag(id,tags,tagSource,'naming');
   return enhance(fmt({...item,name:target}))
  })
 }
 // The public API never consumes a path or content hash as authority to
 // delete. Only the unique ID of a currently trashed drive object is valid.
 // A constrained marker lets a restart finish the SQL cleanup if a power loss
 // occurred just after unlink and before the DB commit. Startup never unlinks.
 db.exec('CREATE TABLE IF NOT EXISTS drive_purge_intent(fileId TEXT PRIMARY KEY)');
 function eraseRows(id){
  for(const table of ['drive_no_ai','drive_names','drive_auto_tags','drive_adoptions','drive_project_materials','drive_purge_intent'])
   run('DELETE FROM '+table+' WHERE fileId=?',id);
  run('DELETE FROM drive_order_shares WHERE shareId IN (SELECT id FROM drive_shares WHERE fileId=?)',id);
  run('DELETE FROM drive_shares WHERE fileId=?',id);
  run("UPDATE drive_material_events SET info='{}' WHERE fileId=?",id);
  run('DELETE FROM drive_files WHERE id=? AND trash=1',id)
 }
 for(const {fileId:id} of all('SELECT fileId FROM drive_purge_intent')){
  if(!idOK(id))continue;
  txn(()=>{
   const item=get('SELECT * FROM drive_files WHERE id=? AND trash=1',id);
   if(item&&!fs.lstatSync(path.join(dir,id),{throwIfNoEntry:false}))eraseRows(id);
   else run('DELETE FROM drive_purge_intent WHERE fileId=?',id)
  });
 }
 function purge({id,confirmed}){
  if(!idOK(id))missing();
  if(confirmed!==true)fail('请明确确认永久删除。');
  const physical=path.join(dir,id);
  function inspect(){
   checkDirectory();
   const item=get('SELECT * FROM drive_files WHERE id=?',id);
   if(!item)missing();
   if(!item.trash)fail('只能永久删除回收站内的文件。',409);
   assertUnreferenced(id);
   const st=fs.lstatSync(physical,{throwIfNoEntry:false});
   if(!st?.isFile()||st.isSymbolicLink()||st.size!==item.size||fs.realpathSync.native(physical)!==path.join(realDir,id))
    fail('云盘原件不存在或已变更，请检查文件后再试。',409);
  }
  txn(()=>{inspect();run('INSERT OR REPLACE INTO drive_purge_intent(fileId) VALUES(?)',id)});
  try{
   txn(()=>{
    inspect();
    eraseRows(id);
    // Last fallible step before commit. On access-denied the entire metadata
    // change rolls back, leaving the file in the bin for a future retry.
    fs.unlinkSync(physical);
   })
  }catch(e){
   if(e?.status)throw e;
   fail('未完成永久删除。请检查文件占用及存储权限。',409)
  }
  notify(purgeListeners,id);
  return {ok:true}
 }
 return {enhance,describeAll,fileRefs,assertUnreferenced,restoreName,markName,purge,clearTags,checkDirectory,
  uploaded:(id,actor)=>notify(uploadListeners,id,actor),
  api:{listForNaming,namingSource,readForNaming,applyName,applyAutoTags,
    onUploaded:listener=>listen(uploadListeners,listener),onPurged:listener=>listen(purgeListeners,listener)}}
}
