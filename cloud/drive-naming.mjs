import {randomUUID} from 'node:crypto';
import {setImmediate as tick} from 'node:timers/promises';
import {askWorkspaceAI,workspaceAIStatus,workspaceRequest,bindWorkspaceActor} from './workspace-ai.mjs';
import {eligible,prepareName,askNames,composeName,analyzedTags} from './drive-topics.mjs';

const active=j=>j.status==='running'||j.status==='queued';
const owner=a=>!!a&&a.source==='local'&&(a.isWorkspaceOwner??(a.username==='admin'))&&a.roles?.includes('admin')&&typeof a.id==='string'&&!!a.id;
const fail=(text,status=400)=>{throw Object.assign(Error(text),{status})};
const inContext=(actor,action,signal)=>workspaceRequest(()=>{bindWorkspaceActor(actor);return action()},signal);
const week=7*86400000;
const CHUNK=500;
const requested=s=>typeof s==='string'&&s.length>0&&s.length<=220;
const idsOf=items=>items.map(x=>({id:x.id,revision:x.revision,internal:x.private===true}));
const zeros=()=>({renamed:0,tagged:0,skipped:0,failed:0,processed:0});
const summary=j=>'已处理 '+j.processed+'/'+j.total+' 份，已命名 '+j.renamed+' 份，已标记 '+j.tagged+' 份'+(j.skipped?'，跳过 '+j.skipped+' 份':'')+(j.failed?'，失败 '+j.failed+' 份':'');
const reasons={
 protected:'敏感或业务保护',legacy:'业务原件',internal:'仅内部',manual:'手动命名',auto:'已自动命名',
 pending:'正在整理',shared:'归属其他项目或跨项目共用',unavailable:'文件不可用'
};
function report(queued,excluded){
 const parts=Object.entries(reasons).filter(([key])=>excluded[key]).map(([key,label])=>label+' '+excluded[key]+' 份');
 if(!parts.length&&!queued)return '所选范围没有文件。请切换到全部云盘，或先上传文件。';
 let text=(queued?'已提交 '+queued+' 份，后台整理中。':'未新增任务。')+(parts.length?'已跳过 '+parts.join('、')+'。':'');
 if(!queued){
  if(excluded.auto)text+='可勾选重新整理已自动命名的文件。';
  else if(excluded.internal)text+='可使用本地规则并包含仅内部的普通文件。';
  else if(excluded.pending)text+='请查看整理记录。';
  else if(excluded.manual)text+='手动名称受保护，可在网页版单选文件重新整理。';
  else if(excluded.shared)text+='请改选全部云盘。';
  else if(excluded.legacy||excluded.protected)text+='业务原件和敏感资料保留原名。'
 }
 return text
}
function describe(e){
 if(e?.status===504||e?.name==='TimeoutError')return '豆包响应超时，已按本地规则整理。';
 if(e?.status===429)return '豆包正在处理其他任务或已限流，已按本地规则整理。';
 if(e?.arkSafe&&/\b401\b/.test(e.message))return '豆包鉴权未通过，已按本地规则整理。';
 return '豆包未返回可用的整理结果，已按本地规则整理。';
}
function recount(j){
 Object.assign(j,zeros());
 for(const item of j.items){
  j.processed++;
  if(item.status!=='tagged')j[item.status]++;
  if(item.tags?.length)j.tagged++;
 }
}
function header(j){
 const {owner,items,automatic,...row}=j;
 return {...row,kind:'naming',progress:summary(j)}
}
// Only explicit owner actions and newly uploaded, eligible cloud files enqueue
// work. Nothing from a stored business record is replayed on boot.
export function createDriveNaming({drive,store,safe,ask=askWorkspaceAI,status=workspaceAIStatus,parse,clock=Date.now,delay=850}){
 const db=store.sqlite,history=new Map(),queue=[],controllers=new Map(),auto=new Map(),prefs=new Map();
 let loaded=false,closed=false,working=false;
 db.exec('CREATE TABLE IF NOT EXISTS drive_naming_settings(owner TEXT PRIMARY KEY,enabled INTEGER NOT NULL);'+
  'CREATE TABLE IF NOT EXISTS drive_naming_jobs(id TEXT PRIMARY KEY,updated INTEGER NOT NULL,payload BLOB NOT NULL)');
 function persist(j){
  j.updatedAt=clock();
  // Do not persist extracted text, model inputs, credentials, or file paths.
  const buffer=safe.encryptString(JSON.stringify(j));
  db.prepare('INSERT OR REPLACE INTO drive_naming_jobs VALUES(?,?,?)').run(j.id,j.updatedAt,buffer);
  history.set(j.id,j)
 }
 function forget(id){
  db.prepare('DELETE FROM drive_naming_jobs WHERE id=?').run(id);
  history.delete(id)
 }
 function prune(){
  let finished=0;
  for(const j of [...history.values()].sort((a,b)=>b.updatedAt-a.updatedAt)){
   if(!active(j)&&(clock()-j.updatedAt>=week||++finished>20))forget(j.id)
  }
 }
 function init(){
  if(closed)fail('工作台正在关闭。',409);
  if(loaded)return;
  for(const row of db.prepare('SELECT * FROM drive_naming_settings').all())prefs.set(row.owner,!!row.enabled);
  for(const row of db.prepare('SELECT * FROM drive_naming_jobs').all()){
   try{
    const j=JSON.parse(safe.decryptString(row.payload));
    if(j.id!==row.id||!Array.isArray(j.items))continue;
    if(active(j)){j.status='failed';j.error='上次整理被中断，已完成的文件仍然保留，可重新整理其余文件。';j.seen=false;persist(j)}
    else history.set(j.id,j)
   }catch{/* An unreadable job must not make the rest of the drive unavailable. */}
  }
  loaded=true;prune()
 }
 function auth(actor){
  if(!owner(actor))fail('仅工作室主账号可整理文件。',403);
  const current=inContext(actor,status);
  if(!current.available)fail('当前账号不可整理文件。',403);
  init();return current
 }
 function rows(actor){return [...history.values()].filter(j=>j.owner===actor.id).sort((a,b)=>b.createdAt-a.createdAt)}
 function list(actor){
  if(!owner(actor))return [];
  auth(actor);prune();return rows(actor).map(header)
 }
 function response(actor,result={}){
  const current=auth(actor);prune();
  return {available:true,localFirst:true,configured:current.configured,enabled:!!prefs.get(actor.id),jobs:rows(actor).slice(0,20).map(j=>({...header(j),items:j.items})),...result}
 }
 function stop(j,reason){
  if(!active(j))return;
  controllers.get(j.id)?.abort();
  const index=queue.findIndex(x=>x.id===j.id);if(index>=0)queue.splice(index,1);
  j.status='cancelled';j.seen=true;j.error=reason||'已停止，已整理的文件可逐个恢复原名。';persist(j)
 }
 function clearAuto(id){
  const batch=auto.get(id);
  if(batch){clearTimeout(batch.timer);auto.delete(id)}
 }
 function stopAll(){
  if(closed)return;
  for(const j of history.values())if(active(j)&&j.mode==='ai')stop(j,'豆包连接已停用，未完成的整理已停止。')
 }
 function shutdown(){
  closed=true;
  for(const id of auto.keys())clearAuto(id);
  for(const ctrl of controllers.values())ctrl.abort();
  queue.splice(0)
 }
 function enqueue(actor,files,title,{automatic=false,mode='local',excluded}={}){
  const pending=new Set(queue.flatMap(q=>q.files.map(f=>f.id)));
  const candidates=files.filter(f=>{
   if(!eligible(f,mode==='local')){if(excluded)excluded.protected++;return false}
   if(pending.has(f.id)){if(excluded)excluded.pending++;return false}
   return true
  });
  if(!candidates.length)return 0;
  if(Math.ceil(candidates.length/CHUNK)+queue.length>20)fail('请等待当前整理完成，或分批选择文件。单轮最多 10,000 份。',429);
  for(let i=0;i<candidates.length;i+=CHUNK){
   const part=candidates.slice(i,i+CHUNK),id=randomUUID();
   const batchTitle=title+(candidates.length>CHUNK?' · 第 '+(i/CHUNK+1)+' 批':'');
   const j={id,owner:actor.id,title:batchTitle,status:'queued',createdAt:clock(),total:part.length,...zeros(),automatic,mode,items:[],seen:false,source:''};
   persist(j);
   queue.push({id,actor:{source:'local',id:actor.id,username:actor.username,isWorkspaceOwner:true,roles:['admin']},files:idsOf(part)})
  }
  setImmediate(drain);return candidates.length
 }
 function added(id,actor){
  if(closed||!owner(actor))return;
  try{
   init();if(!prefs.get(actor.id))return;
   const f=drive.namingSource(id);
   if(!eligible(f)||f.autoNamed||f.manualName)return;
   let row=auto.get(actor.id);
   if(!row){
    row={files:new Map()};auto.set(actor.id,row);
    row.timer=setTimeout(()=>{
     auto.delete(actor.id);
     if(closed||!prefs.get(actor.id)||!row.files.size)return;
     try{auth(actor);enqueue(actor,[...row.files.values()],'新上传文件整理',{automatic:true})}catch{/* uploading must remain independent */}
    },delay);
   }
   row.files.set(id,f)
  }catch{/* a naming issue must not roll back an upload */}
 }
 function purged(id){
  if(closed)return;
  init();
  for(const group of auto.values())group.files.delete(id);
  for(const j of history.values()){
   const q=queue.find(x=>x.id===j.id),size=j.items.length;
   if(q)for(const f of q.files)if(f.id===id)f.purged=true;
   j.items=j.items.filter(i=>i.id!==id);
   if(j.items.length===size)continue;
   j.total-=size-j.items.length;recount(j);
   if(j.total)persist(j);else{stop(j);forget(j.id)}
  }
 }
 drive.onUploaded(added);drive.onPurged?.(purged);
 function handle(actor,body={}){
  auth(actor);
  const {action,id}=body;
  if(action==='status')return response(actor);
  if(action==='settings'){
   if(typeof body.enabled!=='boolean')fail('请选择是否自动整理新上传文件。');
   db.prepare('INSERT OR REPLACE INTO drive_naming_settings VALUES(?,?)').run(actor.id,+body.enabled);
   prefs.set(actor.id,body.enabled);
   if(!body.enabled){
    clearAuto(actor.id);for(const j of rows(actor))if(j.automatic&&active(j))stop(j)
   }
   return response(actor)
  }
  if(action==='start'){
   if(['ids','projectId','folderId','all'].filter(k=>Object.hasOwn(body,k)).length!==1)fail('请选择一个整理范围。');
   const {mode='local',includeAuto=false,includePrivate=false}=body;
   if(!['local','ai'].includes(mode)||typeof includeAuto!=='boolean'||typeof includePrivate!=='boolean'||mode==='ai'&&includePrivate)fail('仅内部文件只能按本地规则整理。');
   let scope,title;
   if(Array.isArray(body.ids)){
    if(!body.ids.length||body.ids.length>CHUNK||!body.ids.every(requested))fail('请选择 1 至 500 份文件。');
    scope={ids:new Set(body.ids)};title='整理选中文件'
   }else if(requested(body.projectId)){scope={projectId:body.projectId};title='整理项目资料'}
   else if(requested(body.folderId)){scope={folderId:body.folderId};title='整理文件夹'}
   else if(body.all===true){scope={};title='整理工作云盘'}
   else fail('请选择已有项目或文件夹。');
   const excluded=Object.fromEntries(Object.keys(reasons).map(k=>[k,0]));
   excluded.legacy=drive.namingLegacyCount(scope);
   const one=scope.ids?.size===1;
   const files=drive.listForNaming(one?body.ids[0]:undefined,{scope,includePrivate,excluded}).filter(f=>{
    if(f.manualName&&!one){excluded.manual++;return false}
    if(f.autoNamed&&!includeAuto&&!scope.ids){excluded.auto++;return false}
    return true
   });
   if(scope.ids)excluded.unavailable+=Math.max(0,scope.ids.size-files.length-Object.values(excluded).reduce((a,b)=>a+b,0));
   const queued=enqueue(actor,files,title,{mode,excluded});
   return response(actor,{queued,excluded,message:report(queued,excluded)})
  }
  const j=history.get(id);
  if(!j||j.owner!==actor.id)fail('该整理任务不存在或已过期。',404);
  if(action==='detail')return {...header(j),input:{},result:{items:j.items}};
  if(action==='seen'){if(!j.seen&&!active(j)){j.seen=true;persist(j)}}
  else if(action==='cancel')stop(j);
  else if(action==='remove'){stop(j);forget(id)}
  else fail('不支持此操作。');
  return response(actor)
 }

 function current(ref){
  if(!ref||ref.purged||closed)return false;
  const file=drive.namingSource(ref.id,ref.internal);
  return file?.revision===ref.revision&&eligible(file,ref.internal)?file:null;
 }
 async function organize(batch,j,controller){
  const {actor,files}=batch;
  const live=()=>!closed&&!controller.signal.aborted&&active(j)&&history.get(j.id)===j;
  const ownerState=()=>{
   const s=status();
   if(!s.available)fail('本工作室主账号权限已变更。',403);
   return s
  };
  const record=(ref,fields)=>{
   if(!live())return;
   if(ref.purged){j.total--;return}
   j.items.push({id:ref.id,before:'',after:'',source:'',tags:[],tagSource:'',status:'skipped',note:'',...fields})
  };
  let pauseReason='';
  for(let i=0;i<files.length&&live();i+=6){
   const chunk=files.slice(i,i+6),work=[];
   for(const ref of chunk){
    if(!live())return;
    const f=current(ref);
    const prepared=f?await prepareName(f,drive,parse,ref.internal):null;
    if(prepared)work.push({ref,prepared});
    else record(ref,{note:f?'文件中含敏感内容，已跳过。':'文件或权限已变化，已跳过。'});
    await tick()
   }
   if(!live())return;
   const connected=ownerState().configured;
   const online=j.mode==='ai'&&connected&&!pauseReason?work.filter(x=>x.prepared.model&&current(x.ref)).map(x=>x.prepared):[];
   let suggestions=new Map(),issue=pauseReason;
   if(online.length){
    try{
     suggestions=await askNames(online,ask);
    }catch(e){
     issue=describe(e);
     // Avoid repeatedly hitting a failing endpoint for a long backlog.
     if(e?.arkSafe||[429,502,503,504].includes(e?.status))pauseReason=issue
    }
   }
   if(!live())return;
   ownerState();
   for(const {ref,prepared} of work){
    if(!live())return;
    if(!current(ref)){record(ref,{note:'整理时文件或授权已变化，未覆盖新版本。'});continue}
    const f=prepared.f,answer=suggestions.get(f.id),out=composeName(prepared,answer);
    const ai=out.source==='豆包'||out.tagSource.startsWith('豆包');
    const note=ai?(prepared.read?'已参考文件摘录。':'依据目录、类型和原名整理。'):
      f.private?'仅内部文件，只使用本地名称和目录信息。':
      j.mode==='local'?(prepared.read?'本地提取文字，未发送给豆包。':'仅使用原名、类型和目录信息。'):
      f.allowContent===false?'项目资料未授权，已使用本地规则。':!connected?'未连接豆包，已使用本地规则。':
      !prepared.model?'线索有限，已保留基础描述。':issue||'模型结果未通过核对，已使用本地规则。';
    try{
     const item=drive.applyName(f.id,f.revision,out.name,actor,out.source,out.tags,out.tagSource,ref.internal);
     if(ai)j.source='豆包';else if(!j.source)j.source='本地规则';
     record(ref,{status:item.name===f.name?'tagged':'renamed',before:f.name,after:item.name,source:out.source,tagSource:out.tagSource,tags:out.tags,note})
    }catch(e){
     const changed=e?.status===409||e?.status===404;
     record(ref,{status:changed?'skipped':'failed',note:changed?'名称、授权或附件已变更，未覆盖。':'无法保存整理结果，请稍后重试。'})
    }
    await tick()
   }
   if(live()){recount(j);persist(j)}
  }
  if(!live())return;
  recount(j);
  if(!j.total){forget(j.id);return}
  j.status=j.failed?'failed':'done';j.seen=false;
  if(j.failed)j.error='有 '+j.failed+' 份未写入。请在工作云盘核对或重新选择。';
  persist(j)
 }
 async function drain(){
  if(closed||working)return;
  working=true;
  try{
   while(queue.length&&!closed){
    const batch=queue[0],j=history.get(batch.id);
    if(!j||!active(j)){queue.shift();continue}
    const ctrl=new AbortController();controllers.set(j.id,ctrl);
    try{
     j.status='running';persist(j);
     await inContext(batch.actor,()=>organize(batch,j,ctrl),ctrl.signal)
    }catch(e){
     if(!closed&&active(j)){
      recount(j);j.status='failed';j.error=e?.status===403?'工作室主账号权限已变化，整理已停止。':'整理中断。已保存的文件可在工作云盘查看。';j.seen=false;
      try{persist(j)}catch{/* unreadable disk */}
     }
    }finally{
     controllers.delete(j.id);
     if(queue[0]===batch)queue.shift()
    }
   }
  }finally{working=false}
 }
 function onAnalyzed(actor,entry){
  // Internal business completion hook only, never exported over HTTP.
  if(closed||!entry||!requested(entry.id))return false;
  const who=typeof actor==='string'?{id:actor}:actor;
  if(!who?.id)return false;
  try{
   const result=analyzedTags(entry);
   if(!result)return false;
   return !!drive.applyAutoTags(entry.id,result.tags,result.tagSource,who,entry.kind)
  }catch{return false}
 }
 return {busy:()=>!!(queue.length||controllers.size||auto.size),list,handle,onAnalyzed,stopAll,shutdown}
}
