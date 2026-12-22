// Running a read-only transaction avoids schema changes and keeps all three tables on one WAL snapshot.
import {parentPort,workerData} from 'node:worker_threads';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import {ledgerSnapshot,LocalStore} from './store.mjs';
import {makeBackup} from './backup.mjs';

const {directory,destination}=workerData;
function snapshot(){
 const source=path.join(directory,'filmledger.sqlite3');
 if(!fs.lstatSync(source).isFile())throw Error();
 const db=new DatabaseSync(source,{readOnly:true,allowExtension:false});
 try{
  db.exec('PRAGMA busy_timeout=5000; PRAGMA trusted_schema=OFF; BEGIN');
  const rows=ledgerSnapshot(db);
  db.exec('COMMIT');
  return rows;
 }finally{db.close()}
}

try{
 const store={snapshot,filePath:LocalStore.prototype.filePath,attachments:path.join(directory,'attachments')};
 let last=0,phase='';
 const progress=data=>{
  const now=Date.now();
  if(data.phase===phase&&now-last<150)return;
  phase=data.phase;last=now;
  parentPort.postMessage({type:'progress',...data});
 };
 const {records,files,size}=makeBackup(store,destination,{progress,verify:true});
 parentPort.postMessage({type:'ready',records,files,size});
}catch(error){
 const message=error.code==='ENOSPC'?'磁盘空间不足，请清理后重试。':
  error.message.includes('ZIP32')?'超出账务备份容量，请使用整套备份。':'导出未完成，请检查附件原件与磁盘空间后重试。';
 parentPort.postMessage({type:'failed',message});
}
