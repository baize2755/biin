// An isolated file produced by the same implementation used by the old cloud export.
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {LocalStore,OWNER} from '../desktop/store.mjs';
import {makeBackup} from '../desktop/backup.mjs';
import {demoRecords} from '../lib/ledger.mjs';
import {createReimbursementBank,paymentDetails} from '../cloud/reimbursement-bank.mjs';

function externalDraft(store,records,now){
 const {projectId,contactId}=records.find(r=>r.type==='producer_advance');
 const externalReceipt='BXW-0123456789ABCDEF';
 const account=paymentDetails({holderName:'测试垫付人',bankName:'样例银行',accountNumber:'0000000012345678',consent:true},Date.parse(now));
 const bank=createReimbursementBank(store.directory);
 const line={id:randomUUID(),date:'2026-11-06',category:'交通',purpose:'样例外景',merchant:'测试车队',amount:'15.00',
  attachments:[],receiptStatus:'待补票',invoiceNumber:'',invoiceDate:'',invoiceTax:'',vatReview:'待确认',incomeTaxReview:'待确认'};
 return {id:'external-'+randomUUID(),kind:'projectReimbursement',code:'BX-20261106-0123456789',projectId,contactId,
  externalReceipt,externalBankEnvelope:bank.seal(account,externalReceipt),status:'draft',version:1,lines:[line]};
}

export function filmledgerSource(dir,count=1,bytes=2048,{legacyRecords=false}={}){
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
  const audit=store.sqlite.prepare('INSERT INTO ledger_audit VALUES(?,?,?,?,?,?,?)');
  if(legacyRecords){
   const bill=externalDraft(store,records,now);
   audit.run(randomUUID(),OWNER,now,'create',bill.id,null,JSON.stringify(bill));
   const updated={...bill,version:2,lines:[{...bill.lines[0],purpose:'样例外景交通'}]};
   audit.run(randomUUID(),OWNER,now,'save',bill.id,JSON.stringify(bill),JSON.stringify(updated));
   audit.run(randomUUID(),OWNER,now,'manualDelete',randomUUID(),'{}','');
   records.push(updated);
  }
  for(const r of records){
   const value=JSON.stringify(r);
   store.sqlite.prepare('INSERT INTO ledger_records VALUES(?,?,?,?,?)').run(OWNER,r.id,r.kind,value,now);
   if(r.kind!=='projectReimbursement')audit.run(randomUUID(),OWNER,now,'create',r.id,null,value);
  }
  makeBackup(store,file,{reason:'cloud'});
  return {file,records};
 }finally{store.close()}
}
