import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {Worker} from 'node:worker_threads';
import {swapDirectory} from '../lib/workspace-swap.mjs';
import {ownerOnly} from './windows-private.mjs';
import {chunkSize} from './filmledger-import.mjs';

const fail=(message,status=409)=>{throw Object.assign(Error(message),{status})};
const fingerprint=value=>createHash('sha256').update(value).digest('hex');
const expired='本次检查已失效，请重新选择备份。';
const timeout=30*60000;
function run(workerData){
 return new Promise((resolve,reject)=>{
  const worker=new Worker(new URL('./workspace-change-job.mjs',import.meta.url),{workerData});
  let reply;
  worker.once('message',data=>{reply=data});
  worker.once('error',()=>{reply=null});
  worker.once('exit',code=>{
   if(!code&&reply?.result)return resolve(reply.result);
   reject(Object.assign(Error(reply?.error||'核对工作台时中断，请检查可用空间并重试。'),{status:409}));
  });
 });
}
function remove(dir){
 try{fs.rmSync(dir,{recursive:true,force:true,maxRetries:2})}
 catch{setTimeout(()=>remove(dir),60000).unref()}
}

// The source hold is persisted outside the archived tree. It survives restarts
// and is never copied to the receiving site.
export function sourceHold(root){
 const file=path.join(path.dirname(root),'.biin-paused-'+fingerprint(root).slice(0,24));
 function syncParent(){
  if(process.platform==='win32')return;
  const fd=fs.openSync(path.dirname(file),'r');
  try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
 }
 let held=!!fs.lstatSync(file,{throwIfNoEntry:false});
 return {
  active:()=>held,
  pause(){
   try{
    if(!held)fs.writeFileSync(file,'paused\n',{flag:'wx',mode:0o600,flush:true});
    held=true;syncParent();
   }catch{
    held=fs.existsSync(file);
    fail('未能确认旧站的暂停状态，请刷新页面并检查数据目录权限。');
   }
  },
  resume(){
   if(!held)fail('工作台没有暂停。');
   try{fs.rmSync(file,{force:true});syncParent();held=false}
   catch{fail('无法解除暂停，旧站仍受保护。请检查数据目录权限。')}
  }
 };
}

// Only the server can choose the staging directory and the swap request.
// A preview is private to one login session. The parent validates the sealed
// tree and the old database again after all connections have closed.
export function createWorkspaceChange({root,enabled,pending,available,protect,commit}){
 const parent=path.dirname(root);
 let job,timer,working=false;
 if(enabled&&!pending){
  const sample=randomUUID(),prefix=path.basename(swapDirectory(root,sample)).slice(0,-sample.length);
  try{
   for(const name of fs.readdirSync(parent)){
    if(!name.startsWith(prefix)||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(name.slice(prefix.length)))continue;
    const dir=path.join(parent,name);
    if(fs.lstatSync(dir,{throwIfNoEntry:false})?.isDirectory())remove(dir);
   }
  }catch{/* A non-listable parent does not imply that creating a job is impossible. */}
 }
 function drop(){
  clearTimeout(timer);
  if(job)remove(job.folder);
  job=undefined;
 }
 function renew(expires=Date.now()+timeout){
  clearTimeout(timer);
  job.expires=expires;
  timer=setTimeout(drop,Math.max(0,expires-Date.now()));
  timer.unref();
 }
 function idle(){
  if(!available())fail('请等其他维护任务结束再操作。');
 }
 function stage(identity,size=0){
  const id=randomUUID(),folder=swapDirectory(root,id);
  try{
   const {bavail,bsize}=fs.statfsSync(parent);
   if(bavail*bsize<2*size+64*1024*1024)fail('工作台磁盘空间不足，请释放空间再试。');
   fs.mkdirSync(folder,{mode:0o700});
   job={identity,folder,id,size,offset:0,archive:path.join(folder,'incoming.baice')};
   ownerOnly(folder,true);
   if(size)fs.writeFileSync(job.archive,'',{flag:'wx',mode:0o600});
  }catch(e){
   drop();
   if(e.status)throw e;
   fail('无法准备临时目录，请检查工作台磁盘空间和权限。');
  }
 }
 function append(offset,bytes){
  if(job.summary||offset!==String(job.offset)||!Buffer.isBuffer(bytes)||!bytes.length||
    bytes.length>chunkSize||job.offset+bytes.length>job.size)fail('上传进度不一致，请重新选择原文件。');
  if(!job.offset&&bytes.subarray(0,8).toString()!=='BAICEB01'){
   drop();fail('请选择整站备份 .baice。片场账本文件请走「导入片场账本」。',400);
  }
  try{fs.appendFileSync(job.archive,bytes)}
  catch{drop();fail('临时文件未保存，请检查磁盘空间。')}
  job.offset+=bytes.length;renew();
  return {offset:job.offset};
 }
 async function handle({input,bytes,owner,session,authenticate,reauthenticate}){
  if(!enabled)fail('请先让 ChatGPT Work 更新工作台启动服务，再使用整站导入和重置。');
  if(!owner||!session)fail('请重新登录主账号。',401);
  if(working==='preview'&&job&&job.id===input.id&&job.identity===fingerprint(JSON.stringify([owner,session]))&&input.action==='cancel'){
   job.cancelled=true;
   return {ok:true};
  }
  if(working)fail('请等当前工作台检查结束。');
  if(job?.expires<=Date.now())drop();
  const identity=fingerprint(JSON.stringify([owner,session]));
  const {action,id,currentPassword}=input;
  if(job&&identity!==job.identity)fail('另一处登录正在操作，请在原窗口取消或等候半小时。');
  if(action==='cancel'&&job&&id===job.id){drop();return {ok:true}}
  idle();
  if(action==='chunk'&&job&&job.id===id)return append(input.offset,bytes);
  if(!['start','reset'].includes(action)&&(!job||id!==job.id))fail(expired);
  const mode=action==='reset'?'reset':'restore';
  working=action||true;
  clearTimeout(timer);timer=undefined;
  try{
   if(action==='start'){
    const size=input.size;
    if(!Number.isSafeInteger(size)||size<64)fail('请选择完整的 .baice 文件。',400);
    drop();
    const stamp=await run({check:true,root,mode,owner});
    authenticate();idle();
    stage(identity,size);
    job.stamp=stamp;renew();
    return {id:job.id,chunkSize};
   }
   if(action==='preview'){
    if(job.offset!==job.size)fail('文件未传完，请重新选择。');
    if(!job.summary){
     const {password}=input;
     if(typeof password!=='string'||!password||password.length>512)fail('请填写备份密码。',400);
     job.summary=await run({root,id,mode,owner,archive:job.archive,password,stamp:job.stamp});
     if(job.cancelled)fail(expired);
     authenticate();idle();
    }
    renew();
    return {id,summary:job.summary,expiresSeconds:timeout/1000};
   }
   if(!['reset','restore'].includes(action)||input.confirm!==true)fail('请先核对并确认操作。',400);
   if(mode==='restore'&&!job?.summary)fail('请先检查整站备份。');
   if(mode==='reset'){
    if(job)fail('请先取消正在进行的整站导入。');
    protect(owner,input.backupId,identity);
   }
   try{await reauthenticate(currentPassword,mode)}
   catch(error){if(job)renew(job.expires);throw error}
   authenticate();idle();
   if(mode==='reset'){
    const stamp=protect(owner,input.backupId,identity);
    stage(identity);job.stamp=stamp;
    await run({root,id:job.id,mode,owner,stamp});
    protect(owner,input.backupId,identity);
   }
   const current=job;
   if(current.expires<=Date.now())fail(expired);
   const stamp=await run({check:true,root,mode,owner});
   if(current.stamp!==stamp)fail(mode==='reset'?'备份后工作台有变化，请重新备份再重置。':'目标工作台已有变化，请重新检查。');
   authenticate();idle();
   if(mode==='reset')protect(owner,input.backupId,identity);
   else if(current.expires<=Date.now())fail(expired);
   const request={type:'workspace-swap',mode,owner,stamp,id:current.id};
   commit(request);
   job=undefined; // parent owns the stage, including rollback and cleanup
   return {id:request.id,accepted:true};
  }finally{
   working=false;
   if(!timer)drop();
  }
 }
 return {handle,busy:()=>working,shutdown:drop};
}
