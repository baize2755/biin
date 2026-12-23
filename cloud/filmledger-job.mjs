// Untrusted archives and expensive file checks stay off the HTTP event loop.
// The trial uses a disposable workspace with no users, services or network jobs.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {parentPort,workerData} from 'node:worker_threads';
import {LocalStore,OWNER} from '../desktop/store.mjs';
import {importFilmledger} from '../desktop/filmledger-import.mjs';

const {file,root,revision,digest,initialSettings}=workerData;
const trial=!root;
const directory=trial?path.join(path.dirname(file),'trial'):root;
async function run(){
 const hash=createHash('sha256');
 for await(const part of fs.createReadStream(file))hash.update(part);
 const actual=hash.digest('hex');
 if(actual!==digest)throw Object.assign(Error('临时文件发生变化，请重新选择原备份。'),{status:409});
 const store=new LocalStore(path.join(directory,'data'));
 try{
  if(trial&&initialSettings){
   store.sqlite.prepare('INSERT INTO ledger_records(owner,id,kind,data,updated) VALUES(?,?,?,?,?)')
    .run(OWNER,'settings','settings',JSON.stringify(initialSettings),new Date().toISOString());
  }
  const result=importFilmledger(store,file,{root:directory,revision:trial?0:revision});
  if(trial){
   const snapshot=store.snapshot();
   const retained=initialSettings&&!result.settings?1:0;
   if(snapshot.records.length!==result.records+retained||snapshot.uploads.length!==result.files||
      snapshot.audit.length!==result.audit+1||store.revision()!==1)throw Error();
   for(const item of snapshot.uploads){
    const stat=fs.lstatSync(store.filePath(item.object_key));
    if(!stat.isFile()||stat.size!==Number(item.size))throw Error();
   }
  }
  return result;
 }finally{
  // A checkpoint failure after COMMIT must not be mistaken for an uncommitted import.
  try{store.close()}catch{try{store.sqlite.close()}catch{}}
 }
}
try{
 const result=await run();
 if(trial)fs.rmSync(directory,{recursive:true,force:true,maxRetries:2});
 parentPort.postMessage({result});
}catch(err){
 const known=[400,409,413,422].includes(err.status);
 const message=known?err.message:err.code==='ENOSPC'?'空间不足，请清理磁盘后重新选择备份。':
  trial?'试导入未通过。请确认文件完整，并选择片场账本导出的原始备份。':'导入结果暂时无法确认，请刷新工作台核对记录，切勿重复导入。';
 parentPort.postMessage({error:message,status:known?err.status:409});
}
