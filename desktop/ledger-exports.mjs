// The job id only identifies one snapshot. Every lookup and download requires a fresh authenticated actor.
import {Worker} from 'node:worker_threads';
import {createHash,randomUUID} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pipeline} from 'node:stream/promises';
import {ownerOnly} from '../cloud/windows-private.mjs';

const reject=(message,status=409)=>{throw Object.assign(Error(message),{status})};
function identity(actor){
 if(!actor?.id||!(typeof actor.id==='string'||Number.isSafeInteger(actor.id)))reject('请先登录。',401);
 if(actor.source==='local'){
  if(!actor.permissions?.includes('finance.read')||!actor.permissions?.includes('settings.manage'))reject('无备份权限。',403);
 }else if(actor.role!=='admin')reject('仅管理员可以导出账套。',403);
 return JSON.stringify([actor.source||'xiaobai',actor.id]);
}
function run(directory,destination,update){
 const worker=new Worker(new URL('./ledger-export-worker.mjs',import.meta.url),{workerData:{directory,destination}});
 let result;
 const finished=new Promise(resolve=>{
  worker.on('message',data=>{
   const {type,...values}=data;
   if(type==='progress')update(values);
   else result={state:type,...values};
  });
  worker.on('error',()=>{result=null});
  worker.once('exit',code=>resolve(!code&&result?result:{state:'failed',message:'导出未完成，请检查磁盘空间后重试。'}));
 });
 return {worker,finished};
}

const remove=folder=>{if(folder)fs.rmSync(folder,{recursive:true,force:true,maxRetries:2})};
export function createLedgerExports({directory,ttl=15*60*1000,desktop=false}){
 const jobs=new Map();
 const tempPrefix='biin-ledger-'+createHash('sha256').update(directory).digest('hex').slice(0,20)+'-';
 let closed=false,active;
 // Clean up after an abrupt exit, never following links or deleting another live server's directory.
 if(!desktop){
  try{
   for(const name of fs.readdirSync(os.tmpdir())){
    if(!name.startsWith(tempPrefix))continue;
    const match=/^([1-9]\d{0,9})-[a-zA-Z0-9]{6}$/.exec(name.slice(tempPrefix.length));
    if(!match)continue;
    const folder=path.join(os.tmpdir(),name),stat=fs.lstatSync(folder);
    if(!stat.isDirectory()||(process.getuid&&stat.uid!==process.getuid()))continue;
    try{process.kill(Number(match[1]),0)}catch(error){if(error.code==='ESRCH')remove(folder)}
   }
  }catch{/* Missing or inaccessible temp storage is reported when export starts. */}
 }
 function retire(job){
  if(!job)return;
  if(jobs.get(job.key)===job)jobs.delete(job.key);
  clearTimeout(job.timer);
  job.retired=true;
  if(!job.readers&&job.folder){
   try{remove(job.folder)}catch{job.timer=setTimeout(()=>retire(job),30000);job.timer.unref()}
  }
 }
 function current(key){
  const job=jobs.get(key);
  if(job?.status.expiresAt<=Date.now()){retire(job);return}
  return job;
 }
 function launch(key,output){
  if(closed)reject('工作台正在关闭。',503);
  if(active)reject('正在准备备份，请稍后重试。');
  if(jobs.size>=4&&!current(key))reject('临时备份已满，请稍后重试。',429);
  const job={key,readers:0,status:{id:randomUUID(),state:'running',phase:'snapshot',startedAt:Date.now()}};
  try{
   if(!desktop){
    job.folder=fs.mkdtempSync(path.join(os.tmpdir(),tempPrefix+process.pid+'-'));
    ownerOnly(job.folder,true);
    output=path.join(job.folder,'ledger.flbackup');
   }
   job.file=output;
   const {worker,finished}=run(directory,output,values=>{
    const elapsed=Date.now()-job.status.startedAt;
    const {done,total}=values;
    const etaSeconds=done>0&&elapsed>=500?Math.max(1,Math.ceil((total-done)*elapsed/done/1000)):null;
    job.status={...job.status,...values,percent:Math.min(99,Math.floor(done*100/total)),etaSeconds};
   });
   job.worker=worker;
   job.finished=finished.then(result=>{
    active=null;
    const expiresAt=Date.now()+ttl;
    job.status={id:job.status.id,startedAt:job.status.startedAt,expiresAt,...result};
    if(desktop&&result.state==='ready')job.status.path=output;
    if(closed)retire(job);
    else{job.timer=setTimeout(()=>retire(job),ttl);job.timer.unref()}
   });
  }catch{retire(job);reject('无法开始导出，请检查存储权限。',503)}
  retire(jobs.get(key));
  active=job;
  jobs.set(key,job);
  return job;
 }
 async function stream(job,res){
  if(!job||job.status.state!=='ready'||job.retired)reject('备份尚未就绪或已过期，请重新导出。',404);
  job.readers++;
  try{
   const name='工作台_账务备份_'+new Date(job.status.startedAt).toISOString().slice(0,10)+'.flbackup';
   res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':job.status.size,
    'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(name),'Cache-Control':'private, no-store',
    'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'});
   await pipeline(fs.createReadStream(job.file),res);
  }catch{res.destroy()}
  finally{job.readers--;if(job.retired)retire(job)}
 }
 return {
  status(actor){return current(identity(actor))?.status??{state:'idle'}},
  start(actor,output){
   const key=identity(actor);
   if(active?.key===key)return active.status;
   if(desktop){
    if(!output||path.extname(output).toLowerCase()!=='.flbackup')reject('请选择 .flbackup 文件。');
    const parent=fs.realpathSync(path.dirname(output)),root=fs.realpathSync(directory);
    const rel=path.relative(root,parent);
    if(!(rel==='..'||rel.startsWith('..'+path.sep)||path.isAbsolute(rel)))reject('请将备份保存在账套目录之外。');
    output=path.join(parent,path.basename(output));
   }
   return launch(key,output).status;
  },
  download(actor,res,id){
   const job=current(identity(actor));
   if(desktop||!job||job.status.id!==id)reject('备份不存在或已过期。',404);
   return stream(job,res);
  },
  async legacy(actor,res){
   // Legacy callers expect a fresh archive immediately. Do not replace a pending browser download.
   identity(actor);
   if(desktop)reject('请使用本机保存窗口。');
   const job=launch(Symbol());
   try{
    await job.finished;
    if(job.status.state!=='ready')reject(job.status.message,409);
    if(!res.destroyed)await stream(job,res);
   }finally{retire(job)}
  },
  async shutdown(){
   closed=true;
   if(active){
    if(!desktop)await active.worker.terminate();
    await active?.finished;
   }
   for(const job of jobs.values())retire(job);
  }
 };
}
