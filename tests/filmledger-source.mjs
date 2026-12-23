// An isolated file produced by the same implementation used by the old cloud export.
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {LocalStore,OWNER} from '../desktop/store.mjs';
import {makeBackup} from '../desktop/backup.mjs';
import {demoRecords} from '../lib/ledger.mjs';

export function filmledgerSource(dir,count=1,bytes=2048){
 const store=new LocalStore(path.join(dir,'source','data'));
 const now=new Date().toISOString(),records=demoRecords();
 const holding=records.find(item=>item.kind==='entry');
 holding.attachments=[];
 const file=path.join(dir,'片场账本_云端完整备份_示例.flbackup');
 try{
  for(let i=0;i<count;i++){
   const id=randomUUID(),name='样例凭证-'+i+'.txt',key=OWNER+'/'+id;
   const content=Buffer.alloc(bytes,65+i);
   fs.writeFileSync(store.filePath(key),content,{mode:0o600});
   store.sqlite.prepare('INSERT INTO ledger_uploads VALUES(?,?,?,?,?,?,?)').run(id,OWNER,name,'text/plain',bytes,key,now);
   holding.attachments.push({id,name,size:bytes,mime:'text/plain'});
  }
  for(const r of records){
   const value=JSON.stringify(r);
   store.sqlite.prepare('INSERT INTO ledger_records VALUES(?,?,?,?,?)').run(OWNER,r.id,r.kind,value,now);
   store.sqlite.prepare('INSERT INTO ledger_audit VALUES(?,?,?,?,?,?,?)').run(randomUUID(),OWNER,now,'create',r.id,null,value);
  }
  makeBackup(store,file,{reason:'cloud'});
  return {file,records};
 }finally{store.close()}
}
