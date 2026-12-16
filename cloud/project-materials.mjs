// A project has an always-available cloud shelf. The curated package is a separate
// many-to-many relation. Never change the original file, its ACL or its location.
import fs from 'node:fs';
import {workspaceAIStatus} from './workspace-ai.mjs';
import {OWNER} from '../desktop/store.mjs';
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status})};
const stages=['需求','前期','中期','后期','交付','商务','其他'];
const iso=()=>new Date().toISOString();
const validStage=key=>{if(!stages.includes(key))fail('请选择资料阶段。');return key};
function validTags(tags){
 if(!Array.isArray(tags)||tags.length>12)fail('每份资料最多设置 12 个标签。');
 return [...new Set(tags.map(value=>{
  if(typeof value!=='string'||value.trim().length>20||!value.trim()||/[#,，;；\x00-\x1f]/.test(value))fail('每个标签限 1 到 20 字，请勿包含分隔符。');
  return value.trim().normalize('NFC')
 }))];
}
const json=(s,otherwise={})=>{try{return JSON.parse(s)??otherwise}catch{return otherwise}};
const isAIFile=f=>f.size<=8*1024*1024&&/\.(txt|md|csv|docx?|pdf|xlsx|pptx|jpg|jpeg|webp|png)$/i.test(f.name);
export function projectDrive({db,find,fmt,forced,get,all,run}){
 db.exec(
  'CREATE TABLE IF NOT EXISTS drive_project_materials(projectId TEXT NOT NULL,fileId TEXT NOT NULL,stage TEXT NOT NULL,tags TEXT NOT NULL,ai INTEGER NOT NULL,source TEXT NOT NULL,added TEXT NOT NULL,updated TEXT NOT NULL,PRIMARY KEY(projectId,fileId));'+
  'CREATE INDEX IF NOT EXISTS drive_pm_file ON drive_project_materials(fileId);'+
  'CREATE TABLE IF NOT EXISTS drive_material_events(seq INTEGER PRIMARY KEY,projectId TEXT NOT NULL,fileId TEXT NOT NULL,at TEXT NOT NULL,byId TEXT NOT NULL,action TEXT NOT NULL,info TEXT NOT NULL);'+
  'CREATE INDEX IF NOT EXISTS drive_pm_seq ON drive_material_events(projectId,fileId,seq);'+
  'CREATE TABLE IF NOT EXISTS drive_no_ai(fileId TEXT PRIMARY KEY);'
 );
 function projectTitle(r){
  const row=json(r.data);
  return {id:r.id,name:String(row.name||row.code||'未命名项目'),code:String(row.code||''),stages};
 }
 function project(id){
  const row=typeof id==='string'&&get("SELECT id,data FROM ledger_records WHERE owner=? AND kind='project' AND id=?",OWNER,id);
  if(!row)fail('请选择已保存的项目。',404);
  return projectTitle(row)
 }
 function fallbackStage(f){
  if(f.legacy||forced.test(f.name))return '商务';
  if(/brief|需求|客户|参考|沟通|聊天/i.test(f.name))return '需求';
  if(/交付|终版|定稿|验收|母版|成片|final/i.test(f.name))return '交付';
  if(/剪辑|调色|混音|小样|合成|配音|字幕|后期|初剪|粗剪|精剪|视效|音乐/.test(f.name))return '后期';
  if(/现场|花絮|素材|场记|拍摄|原片|样片/.test(f.name))return '中期';
  if(/排期|脚本|策划|方案|通告|勘景|分镜|文案|创意|前期|导演|timeline/i.test(f.name))return '前期';
  return '其他'
 }
 function listIndex(files){
  // Generate folders from the canonical project rows. Names and project codes
  // follow local renames, and even an empty project is visible immediately.
  const projectFolders=all("SELECT id,data FROM ledger_records WHERE owner=? AND kind='project' ORDER BY updated DESC,id",OWNER).map(projectTitle);
  const projects=new Set(projectFolders.map(x=>x.id));
  const rows=all('SELECT projectId,fileId,stage,tags,ai FROM drive_project_materials');
  const links=rows.filter(x=>projects.has(x.projectId)).map(x=>({...x,ai:!!x.ai,tags:json(x.tags,[])}));
  const briefs=[];
  if(get("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('agency_crm_leads','agency_crm_opportunities')").n===2){
   // Bring the won opportunity's original lead files into the picker. Users
   // must select them explicitly before they are part of a project package.
   const opps=all("SELECT project_id AS projectId,data FROM agency_crm_opportunities WHERE project_id <> ''");
   const lead=db.prepare('SELECT data FROM agency_crm_leads WHERE id=?');
   for(const row of opps){
    const leadId=json(row.data).leadId;
    if(typeof leadId!=='string'||!projects.has(row.projectId))continue;
    const materials=json(lead.get(leadId)?.data).materials;
    if(Array.isArray(materials))for(const m of materials)if(typeof m?.id==='string')briefs.push({projectId:row.projectId,fileId:m.id})
   }
  }
  for(const f of files)f.defaultStage=fallbackStage(f);
  return {projectFolders,links,briefs,stages}
 }
 function reason(f,stage,blocked){
  if(f.trash)return '已移入回收站';
  if(f.legacy)return '关联业务凭证不参与 AI';
  if(blocked||stage==='商务'||forced.test(f.name))return '商务或敏感资料不参与 AI';
  if(!isAIFile(f))return 'AI 支持单份 8 MB 内的常用文档与图片';
  return ''
 }
 function revision(projectId){return get('SELECT COALESCE(MAX(seq),0) AS n FROM drive_material_events WHERE projectId=?',projectId).n}
 function pack(projectId){
  const p=project(projectId);
  const files=all('SELECT m.*,f.name,f.mime,f.size,f.at,f.folderId,f.projectId AS originId,f.private,f.trash,l.name AS legacyName,l.mime AS legacyMime,l.size AS legacySize,l.at AS legacyAt,x.fileId AS blocked '+
   'FROM drive_project_materials m LEFT JOIN drive_files f ON f.id=m.fileId LEFT JOIN ledger_uploads l ON l.id=m.fileId AND l.owner=? LEFT JOIN drive_no_ai x ON x.fileId=m.fileId WHERE m.projectId=? ORDER BY m.updated DESC,m.fileId',OWNER,projectId)
  .filter(row=>row.name||row.legacyName)
  .map(r=>{
   const f=fmt(r.name?{...r,id:r.fileId,projectId:r.originId}:{id:r.fileId,legacy:true,name:r.legacyName,size:r.legacySize,mime:r.legacyMime,at:r.legacyAt});
   const aiReason=reason(f,r.stage,r.blocked);
   return {...f,stage:r.stage,tags:json(r.tags,[]),ai:!!r.ai&&!aiReason,aiEligible:!aiReason,aiReason,source:json(r.source),added:r.added,updated:r.updated}
  });
  return {project:p,files,stages,revision:revision(projectId)}
 }
 function aiRead(projectId,fileId){
  project(projectId);
  const row=typeof fileId==='string'&&get('SELECT stage,tags FROM drive_project_materials WHERE projectId=? AND fileId=? AND ai=1',projectId,fileId);
  if(!row)fail('仅可读取此项目已允许 AI 参考的资料。',403);
  const {info,file}=find(fileId);
  const blocked=reason(info,row.stage,get('SELECT 1 FROM drive_no_ai WHERE fileId=?',fileId));
  if(blocked)fail(blocked,403);
  return {id:fileId,name:info.name,mime:info.mime,stage:row.stage,tags:json(row.tags,[]),bytes:fs.readFileSync(file)}
 }
 function event(projectId,fileId,actor,action,info){
  run('INSERT INTO drive_material_events(projectId,fileId,at,byId,action,info) VALUES(?,?,?,?,?,?)',projectId,fileId,iso(),String(actor?.id||'本地管理员').slice(0,128),action,JSON.stringify({...info,byName:String(actor?.displayName||actor?.name||actor?.username||'本地管理员').slice(0,80)}))
 }
 function history(projectId,fileId){
  project(projectId);
  if(!fileId)fail('未选择项目资料。');
  return {events:all('SELECT seq,at,byId,action,info FROM drive_material_events WHERE projectId=? AND fileId=? ORDER BY seq DESC LIMIT 60',projectId,fileId).map(e=>({...e,info:json(e.info)}))}
 }
 function source(f,projectId,upload){
  const parent=f.projectId&&get("SELECT data,id FROM ledger_records WHERE owner=? AND id=? AND kind='project'",OWNER,f.projectId);
  return {name:f.name,origin:upload?'项目上传':f.legacy?'业务附件':'工作云盘',folder:(f.folderId&&get('SELECT name FROM drive_folders WHERE id=?',f.folderId)?.name)||'',project:parent&&parent.id!==projectId?projectTitle(parent).name:'',at:f.at}
 }
 function addFile(projectId,info,attrs,actor,upload=false){
  const stage=attrs.stage?validStage(attrs.stage):fallbackStage(info);
  const tags=validTags(attrs.tags??[]),at=iso(),s=source(info,projectId,upload);
  const auto=!!((upload||attrs.autoBrief===true)&&['需求','前期'].includes(stage)&&!info.private&&!info.legacy&&
    !get('SELECT 1 FROM drive_material_events WHERE projectId=? AND fileId=? LIMIT 1',projectId,info.id)&&
    !reason(info,stage,get('SELECT 1 FROM drive_no_ai WHERE fileId=?',info.id))&&workspaceAIStatus().configured);
  run('INSERT INTO drive_project_materials(projectId,fileId,stage,tags,ai,source,added,updated) VALUES(?,?,?,?,?,?,?,?)',projectId,info.id,stage,JSON.stringify(tags),+auto,JSON.stringify(s),at,at);
  event(projectId,info.id,actor,upload?'项目上传':'加入资料包',{stage,tags,source:s,ai:auto})
 }
 function change(x,actor){
  const {projectId,ids,action}=x;
  project(projectId);
  if(!Array.isArray(ids)||!ids.length||ids.length>5000||ids.some(id=>typeof id!=='string'||!/^[0-9a-f-]{36}$/.test(id)))fail('请选择 1 至 5,000 份云盘资料。');
  if(!['add','remove','edit','ai','label'].includes(action))fail('操作不受支持。');
  if(revision(projectId)!==x.revision)fail('资料包已更新，请刷新后重试。',409);
  let count=0;
  for(const id of new Set(ids)){
   const old=get('SELECT * FROM drive_project_materials WHERE projectId=? AND fileId=?',projectId,id);
   if(action==='add'){
    if(old)continue;
    addFile(projectId,find(id).info,x,actor);
   }else if(!old)fail('资料不属于当前项目。',404);
   else if(action==='remove'){
    run('DELETE FROM drive_project_materials WHERE projectId=? AND fileId=?',projectId,id);
    event(projectId,id,actor,'移出资料包',{stage:old.stage,tags:json(old.tags,[]),source:json(old.source)})
   }else{
    const {info}=find(id);
    const before=json(old.tags,[]);
    const stage=action!=='ai'&&x.stage?validStage(x.stage):old.stage;
    const tags=action==='edit'?validTags(x.tags):action==='label'?validTags([...new Set([...before,...validTags(x.tags??[])])]):before;
    const blocked=reason(info,stage,get('SELECT 1 FROM drive_no_ai WHERE fileId=?',id));
    if(action==='ai'&&(typeof x.ai!=='boolean'||(x.ai&&blocked)))fail(blocked||'请指定资料用途。',403);
    const ai=action==='ai'?x.ai:!blocked&&!!old.ai;
    run('UPDATE drive_project_materials SET stage=?,tags=?,ai=?,updated=? WHERE projectId=? AND fileId=?',stage,JSON.stringify(tags),+ai,iso(),projectId,id);
    event(projectId,id,actor,action==='ai'?(ai?'允许 AI 参考':'停用 AI 参考'):'整理资料',{stage,tags,ai})
   }
   count++
  }
  return {count,revision:revision(projectId)}
 }
 function locked(info){
  if(forced.test(info.name))run('INSERT OR IGNORE INTO drive_no_ai(fileId) VALUES(?)',info.id)
 }
 function touch(info,action,actor){
  locked(info);
  const invalidate=info.trash||action==='private'||forced.test(info.name);
  const note={trash:'移入回收站',restore:'从回收站恢复',move:'云盘名称或位置变更',private:'改为仅内部'}[action];
  for(const row of all('SELECT projectId,ai FROM drive_project_materials WHERE fileId=?',info.id)){
   if(invalidate&&row.ai)run('UPDATE drive_project_materials SET ai=0 WHERE projectId=? AND fileId=?',row.projectId,info.id);
   event(row.projectId,info.id,actor,note,{name:info.name,ai:!invalidate&&!!row.ai})
  }
 }
 return {fallbackStage,listIndex,pack,aiRead,history,change,locked,touch,addFile,validStage}
}
