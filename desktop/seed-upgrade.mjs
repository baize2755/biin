import fs from 'node:fs';import path from 'node:path';
import {COMPANY} from '../lib/contracts.mjs';import {inspectDocx,detectBlanks} from './docx.mjs';import {makeBackup} from './backup.mjs';
export async function seedUpgrade(store,desktopDir,saveRecord,putFile,root){
 const marker=path.join(root,'upgrade-v1.2.json');if(fs.existsSync(marker))return;
 if(store.snapshot().records.length)makeBackup(store,path.join(root,'auto-backups','before-upgrade-1.2-'+Date.now()+'.flbackup'),{reason:'before-upgrade-1.2'});
 const old=store.snapshot().records.find(r=>r.kind==='settings');if(old){const next={...old};for(const [key,v] of Object.entries(COMPANY))if(!next[key]||key==='name'&&['我的制作公司','我的公司'].includes(next[key]))next[key]=v;if(JSON.stringify(next)!==JSON.stringify(old))await saveRecord(next);}
 const file=path.join(desktopDir,'../assets/sample-contract.docx'),bytes=fs.readFileSync(file),info=inspectDocx(bytes),attachment=putFile(bytes,'柏策work_全虚构合同测试样例.docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document');
 const fieldFile=path.join(desktopDir,'../assets/sample-contract-fields.json');const fields=fs.existsSync(fieldFile)?JSON.parse(fs.readFileSync(fieldFile,'utf8')).fields:detectBlanks(info);
 await saveRecord({id:'template-sample-contract',kind:'contractTemplate',name:'柏策work · 虚构合同练习模板',role:'乙方',fileId:attachment.id,sha256:info.sha256,attachments:[attachment],fields,createdAt:new Date().toISOString(),recognition:'虚构测试资料，字段已重新校验。不得用于商业合同。'});
 fs.writeFileSync(marker,JSON.stringify({version:'1.2.0',at:new Date().toISOString()}),{mode:0o600});
}
