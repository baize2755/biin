import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {Worker} from 'node:worker_threads';
import {assertImportTarget} from '../desktop/filmledger-import.mjs';
import {ownerOnly} from './windows-private.mjs';

export const chunkSize=4*1024*1024;
const reject=(message,status=409)=>{throw Object.assign(Error(message),{status})};
const interrupted='处理已中断，请刷新工作台核对结果，切勿重复提交。';
const expired='本次检查已失效，请重新选择备份。';
function capacity(directory,size){
 const {bavail,bsize}=fs.statfsSync(directory);
 if(bavail*bsize<size+64*1024*1024)reject('工作台磁盘空间不足，暂时无法安全导入。请释放空间后再试。');
}
function execute(workerData){
 return new Promise((resolve,reject)=>{
  const worker=new Worker(new URL('./filmledger-job.mjs',import.meta.url),{
   workerData,resourceLimits:{maxOldGenerationSizeMb:512}
  });
  let answer;
  worker.once('message',m=>{answer=m});
  worker.once('error',()=>{answer=null});
  worker.once('exit',code=>{
   if(!code&&answer?.result)return resolve(answer.result);
   reject(Object.assign(Error(answer?.error||interrupted),{status:answer?.status||409}));
  });
 });
}
function remove(folder){
 try{fs.rmSync(folder,{recursive:true,force:true,maxRetries:2})}
 catch{setTimeout(()=>remove(folder),60000).unref()}
}

// One disposable upload per workspace. The owner, login session and generated
// id are all required. Never accept a client filename, server name or path.
export function createFilmledgerImport({root,store,exclusive,available,afterImport,ttl=900000,now=Date.now}){
 const parent=path.dirname(root);
 const prefix='.biin-import-'+createHash('sha256').update(root).digest('hex').slice(0,24)+'-';
 let job,working=false,expiry;
 if(fs.existsSync(path.join(root,'.running')))try{
  for(const name of fs.readdirSync(parent)){
   if(!name.startsWith(prefix)||!/^[a-zA-Z0-9]{6}$/.test(name.slice(prefix.length)))continue;
   const folder=path.join(parent,name);
   if(fs.lstatSync(folder,{throwIfNoEntry:false})?.isDirectory())remove(folder);
  }
 }catch{/* A workspace may be writable even when its parent cannot be listed. */}
 function drop(){
  clearTimeout(expiry);
  if(job)remove(job.folder);
  job=undefined;
 }
 function renew(){
  clearTimeout(expiry);
  job.expires=now()+ttl;
  expiry=setTimeout(drop,ttl);
  expiry.unref();
 }
 function start(identity,size){
  if(!Number.isSafeInteger(size)||size<22||size>0xffffffff)reject('文件为空或超出片场账本备份格式的容量。请选择原始 .flbackup 文件。',400);
  if(job&&job.identity!==identity)reject('主账号正在另一处导入。请在原窗口取消，或等待临时文件过期。');
  assertImportTarget(store);
  drop();
  let folder;
  try{
   capacity(parent,2*size);
   folder=fs.mkdtempSync(path.join(parent,prefix));
   ownerOnly(folder,true);
   const file=path.join(folder,'ledger.flbackup');
   fs.writeFileSync(file,'',{mode:0o600,flag:'wx'});
   job={id:randomUUID(),identity,folder,file,size,offset:0,hash:createHash('sha256'),revision:store.revision()};
   renew();
   return {id:job.id,chunkSize};
  }catch(e){
   if(folder)remove(folder);
   if(e.status===409)throw e;
   reject('无法准备导入空间，请维护人员检查工作台磁盘空间和目录权限。');
  }
 }
 function append(offset,bytes){
  if(job.digest||offset!==String(job.offset)||!Buffer.isBuffer(bytes)||!bytes.length||
     bytes.length>chunkSize||job.offset+bytes.length>job.size)reject('上传进度不一致，请重新选择原文件。');
  if(!job.offset&&bytes.length>=4&&bytes.readUInt32LE()!==0x04034b50){
   drop();
   reject('无法识别文件。请选择片场账本导出的 .flbackup 备份。',400);
  }
  try{
   fs.appendFileSync(job.file,bytes);
   job.hash.update(bytes);
   job.offset+=bytes.length;
   renew();
   return {offset:job.offset};
  }catch{
   drop();
   reject('工作台未能保存临时文件，请检查磁盘空间。');
  }
 }
 function checkTarget(){
  if(!available())reject('请等备份、整站迁移或升级完成，再导入账套。');
  if(job.revision!==store.revision())reject('检查期间工作台已有更新，请重新检查备份。');
  assertImportTarget(store);
 }
 async function handle({owner,session,input,bytes,authenticate,reauthenticate}){
  if(!owner||!session)reject('请重新登录主账号。',401);
  const identity=createHash('sha256').update(JSON.stringify([owner,session])).digest('hex');
  if(working){
   if(working==='preview'&&job?.identity===identity&&input.id===job.id&&input.action==='cancel'){
    job.abandoned=true;
    return {ok:true};
   }
   reject('正在处理备份，请等待当前操作结束。');
  }
  if(job?.expires<=now())drop();
  const {id,action}=input;
  if(action==='start'){
   if(!available())reject('请先完成其他维护操作。');
   return start(identity,input.size);
  }
  if(!job||job.id!==id||job.identity!==identity)reject(expired);
  if(action==='cancel'){drop();return {ok:true}}
  if(action==='chunk')return append(input.offset,bytes);
  if(!['preview','confirm'].includes(action))reject('操作不支持。',400);
  if(job.offset!==job.size)reject('备份还没传完，请重新选择完整文件。');
  if(action==='confirm'&&(!job.summary||input.confirm!==true))reject('请先检查备份并确认导入。');
  if(action==='preview'&&job.summary)return {...job.summary,expiresSeconds:Math.ceil((job.expires-now())/1000)};
  const current=job;
  working=action;
  clearTimeout(expiry);expiry=undefined;
  try{
   checkTarget();
   const {file,size,revision}=current;
   if(action==='preview'){
    current.digest=current.hash.digest('hex');
    capacity(parent,size);
    // Trial runs with the actual initial settings, including the opening month.
    // Do not copy account, session, server or other service data to the trial.
    const initialSettings=store.snapshot().records[0];
    const {revision:ignored,...summary}=await execute({file,digest:current.digest,initialSettings});
    if(current.abandoned)reject(expired);
    authenticate();
    checkTarget();
    current.summary=summary;
    renew();
    return {...summary,expiresSeconds:Math.floor(ttl/1000)};
   }
   // Password retries do not consume a successful trial. A write attempt does.
   try{
    await reauthenticate(input.currentPassword);
   }catch(e){
    if(current.expires>now()){
     expiry=setTimeout(drop,current.expires-now());expiry.unref();
    }
    throw e;
   }
   return await exclusive(async()=>{
    authenticate();
    if(current.expires<=now())reject(expired);
    checkTarget();
    capacity(root,size);
    const result=await execute({file,root,digest:current.digest,revision});
    afterImport();
    return {ok:true,...result};
   });
  }finally{
   working=false;
   if(!expiry)drop();
  }
 }
 return {handle,busy:()=>!!working,shutdown:drop};
}
