import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

const validId=x=>typeof x==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(x);
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const live=j=>['queued','running'].includes(j.status);
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status})};
const week=7*86400000;
function message(e){
 if(e?.arkSafe||e?.receiptSafe||(Number.isInteger(e?.status)&&e.status>=400&&e.status<500))
  return String(e.message).replace(/ark-[\da-z-]{16,}/gi,'[已隐藏]').slice(0,300);
 return '工作台未能完成处理。请检查文件及工作台连接后重试。'
}
// Each workbench keeps its own encrypted short-lived snapshots. Jobs run only
// from interactive requests, never replay model calls on restart.
export function createAssistantTasks({root,safe,run,clock=Date.now,checkFile,saveAssessment,canAssess=()=>false}){
 const directory=path.join(root,'assistant-tasks');
 const jobs=new Map(),waiting=[],workers=new Map();
 let closed=false,loaded=false;
 function persist(job){
  const data=safe.encryptString(JSON.stringify(job));
  const dest=path.join(directory,job.id+'.task'),tmp=path.join(directory,randomUUID()+'.part');
  try{
   fs.writeFileSync(tmp,data,{flag:'wx',mode:0o600,flush:true});
   fs.renameSync(tmp,dest);
  }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
  jobs.set(job.id,job)
 }
 function set(job,change){
  const update={...job,...change,updatedAt:clock()};
  persist(update);return update
 }
 function init(){
  if(loaded)return;
  fs.mkdirSync(directory,{recursive:true,mode:0o700});
  for(const file of fs.readdirSync(directory)){
   const id=file.slice(0,-5);
   if(!validId(id)||!file.endsWith('.task'))continue;
   let row;
   try{row=JSON.parse(safe.decryptString(fs.readFileSync(path.join(directory,file))))}catch{continue}
   if(row?.id!==id||!row.owner)continue;
   if(live(row))set(row,{status:'failed',seen:false,error:'工作台服务已重启，上次处理已中断。为避免重复消耗额度，请打开草稿后重试。'});
   else jobs.set(id,row);
  }
  loaded=true
 }
 function remove(id){
  if(!jobs.has(id))return;
  fs.rmSync(path.join(directory,id+'.task'),{force:true});
  jobs.delete(id);workers.get(id)?.abort();
  const i=waiting.findIndex(q=>q.id===id);if(i>=0)waiting.splice(i,1);
 }
 function prune(){
  for(const j of jobs.values())if(!live(j)&&clock()-j.updatedAt>=week)remove(j.id)
 }
 function drain(){
  if(closed)return;
  while(workers.size<2){
   const kinds=new Set([...workers.values()].map(c=>c.kind));
   const index=waiting.findIndex(x=>!kinds.has(x.kind));if(index===-1)break;
   const {id,actor,kind}=waiting.splice(index,1)[0],j=jobs.get(id);
   if(j?.status!=='queued')continue;
   const ctrl=new AbortController();ctrl.kind=kind;workers.set(id,ctrl);
   async function processJob(){
    set(j,{status:'running',startedAt:clock()});
    const result=await run(kind,structuredClone(j.input),actor,ctrl.signal,id);
    const current=jobs.get(id);
    if(closed||ctrl.signal.aborted||current?.status!=='running')return;
    // Re-check cancellation and ownership before publishing a result. No await
    // between this guard and the atomic SQLite write.
    if(kind==='assessment')saveAssessment(current,result,actor);
    const fallback=kind==='planner'&&result?.source!=='豆包';
    set(current,{source:result?.source,status:fallback?'failed':'done',result,seen:false,error:fallback?(result.aiError||'未得到可用的豆包方案，已保留本地参考。'):''});
   }
   processJob().catch(e=>{
    const current=jobs.get(id);
    if(!closed&&!ctrl.signal.aborted&&current&&live(current)){
     try{set(current,{status:'failed',seen:false,error:message(e)})}
     catch{jobs.set(id,{...current,status:'failed',error:'无法保存处理结果，请检查工作台磁盘空间。'})}
    }
   }).finally(()=>{workers.delete(id);drain()})
  }
 }
 function stop(job,reason='本次任务已停止。已提交给模型的请求可能消耗额度。'){
  if(!live(job))return;
  set(job,{status:'cancelled',error:reason,seen:true});workers.get(job.id)?.abort();
  const i=waiting.findIndex(q=>q.id===job.id);if(i>=0)waiting.splice(i,1)
 }
 // Only immutable inputs and saved draft files are references. A model reply
 // cannot create an attachment link. Files are checked again on draft edits.
 function filesFor(kind,input,draft){
  const list=x=>Array.isArray(x)?x:[];
  const found=new Map();
  function take(id,usage){if(typeof id==='string'&&id&&!found.has(id))found.set(id,usage)}
  if(kind==='receipt'){
   take(input.fileId,'票据识别');
   for(const a of list(draft?.record?.attachments))take(a?.id,'记账草稿');
  }else{
   for(const id of list(input.files))take(id,'组队分析资料');
   for(const a of list(draft?.shared))take(a?.id,'委托共用附件');
   for(const order of list(draft?.orders))for(const a of list(order?.files))take(a?.id,'随单文件');
  }
  return found
 }
 function validateFiles(kind,input,draft,previous){
  if(!checkFile)return;
  const old=previous?filesFor(kind,input,previous):new Map();
  for(const [fileId,usage] of filesFor(kind,input,draft)){
   if(old.get(fileId)!==usage)checkFile(fileId,kind,usage)
  }
 }
 function fileReferences(){
  init();prune();
  const refs=[];
  for(const j of jobs.values()){
   for(const [fileId,usage] of filesFor(j.kind,j.input,j.draft)){
    refs.push({fileId,kind:'assistant',id:j.id,title:j.title||usage,detail:usage+' · 到顶部「AI 任务」完成或移除草稿'})
   }
  }
  return refs
 }
 function handle(actor,body,internal=false){
  if(closed)fail('工作台正在停止。',409);
  if(!actor?.id||actor.source!=='local'||!(actor.isWorkspaceOwner??(actor.username==='admin'))||!actor.roles?.includes('admin'))fail('仅主账号可读取识别任务。',403);
  init();prune();
  const {action,id,kind,input,draft}=body;
  const owned=()=>[...jobs.values()].filter(j=>j.owner===actor.id);
  if(action==='list'){
   const assessments=canAssess(actor);
   return {tasks:owned().filter(j=>j.kind!=='assessment'||assessments).sort((a,b)=>b.createdAt-a.createdAt).map(({owner,input,result,draft,...rest})=>({...rest,position:rest.status==='queued'?waiting.filter(x=>x.kind===rest.kind).findIndex(x=>x.id===rest.id)+1:0}))};
  }
  if(action==='saved'){
   if(typeof body.recordId!=='string'||!body.recordId)fail('缺少业务编号。');
   for(const x of owned())if(x.kind==='receipt'&&x.input.recordId===body.recordId)remove(x.id);
   return {ok:true};
  }
  if(!validId(id))fail('任务编号无效。');
  const job=jobs.get(id);
  if(job&&(job.owner!==actor.id||job.kind==='assessment'&&!canAssess(actor)))fail('此任务不可用。',404);
  if(action==='start'){
   if(job){
    if(job.kind!==kind||JSON.stringify(input)!==JSON.stringify(job.input))fail('任务内容发生变化，请重新提交。',409);
    return {id}
   }
   if(!object(input)||!(['planner','receipt'].includes(kind)||internal&&kind==='assessment')||!object(draft??{}))fail('请检查任务内容。');
   if(Buffer.byteLength(JSON.stringify(input))>128*1024)fail('本次资料过多，请分批处理。',413);
   if(kind==='planner'&&(input.mode!=='draft'||input.allowAI!==true))fail('后台仅支持生成草稿。');
   if(kind==='receipt'&&(input.kind!=='entry'||!validId(input.fileId)||!input.recordId||draft?.initial?.id!==input.recordId||draft?.initial?.kind!=='entry'))fail('请核对业务附件和草稿。');
   const rows=owned();
   if(rows.filter(live).length>=15)fail('队列已满，请等一项任务完成再试。',429);
   if(rows.length>=80)fail('已保存 80 份草稿，请先移除不再需要的任务。',409);
   validateFiles(kind,input,draft);
   persist({id,kind,...(kind==='assessment'?{projectId:input.projectId}:{}),title:String(body.title||'').trim().slice(0,145),owner:actor.id,input,draft,status:'queued',seen:false,createdAt:clock(),updatedAt:clock()});
   waiting.push({id,actor,kind});setImmediate(drain);
   return {id}
  }
  if(action==='remove'){remove(id);return {ok:true}}
  if(!job)fail('任务已处理、已移除或已到期。',404);
  if(action==='detail'){const {owner,...detail}=job;return detail}
  if(action==='seen'){if(!live(job)&&!job.seen)set(job,{seen:true})}
  else if(action==='draft'){
   if(!object(draft)||job.kind==='receipt'&&(draft.initial?.id!==job.input.recordId||draft.initial?.kind!=='entry'))fail('草稿不完整。');
   validateFiles(job.kind,job.input,draft,job.draft);
   set(job,{draft})
  }else if(action==='cancel')stop(job);
  else fail('不支持该操作。');
  return {ok:true}
 }
 function stopAll(){
  if(!loaded)return;
  for(const job of jobs.values())if(live(job))stop(job,'已停用豆包连接。请重新连接后重试。');
 }
 function shutdown(){closed=true;for(const w of workers.values())w.abort()}
 function startAssessment(actor,title,input){
  if(!canAssess(actor))fail('没有项目评估权限。',403);
  const id=randomUUID();
  return handle(actor,{action:'start',kind:'assessment',id,title,input},true);
 }
 return {busy:()=>!!(workers.size||waiting.length),handle:(actor,body)=>handle(actor,body),startAssessment,stopAll,shutdown,fileReferences};
}
