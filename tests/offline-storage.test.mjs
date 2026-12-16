import {test} from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {initializeStore,OWNER} from '../desktop/store.mjs';import {makeBackup,inspectBackup,restoreBackup,dailyBackup} from '../desktop/backup.mjs';import {writeZip} from '../desktop/archive.mjs';import * as api from '../desktop/data-route.mjs';import * as files from '../desktop/files-route.mjs';import {demoRecords,calculate} from '../lib/ledger.mjs';
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'filmledger-offline-test-'));
const request=(body)=>new Request('https://filmledger.local/api/data',{method:'POST',headers:{'oai-authenticated-user-id':OWNER,'Content-Type':'application/json'},body:JSON.stringify(body)});
test('真实SQLite落盘：关闭重开、全零启用、保留案例账目和银行余额',async()=>{const dir=temp();let store=initializeStore(dir);assert.equal(store.snapshot().records.length,0);const response=await api.POST(request({revision:0,ops:demoRecords().map(record=>({action:'save',record}))}));assert.equal(response.status,200,await response.text());store.close();store=initializeStore(dir);assert.equal(calculate(store.snapshot().records).balance.bank,4808000);assert.equal(store.revision(),1);assert.ok(fs.statSync(path.join(dir,'filmledger.sqlite3')).size>1000);store.close();fs.rmSync(dir,{recursive:true});});
test('附件保存在磁盘，完整备份可在另一个数据目录恢复账务与附件',async()=>{const dir=temp(),other=temp();let store=initializeStore(dir);let response=await api.POST(request({revision:0,ops:demoRecords().map(record=>({action:'save',record}))}));assert.equal(response.status,200);const form=new FormData();const bytes=Buffer.from('%PDF-1.4\n本机附件测试\n%%EOF');form.append('file',new File([bytes],'摄影服务凭证.pdf',{type:'application/pdf'}));response=await files.POST(new Request('https://filmledger.local/api/files',{method:'POST',headers:{'oai-authenticated-user-id':OWNER},body:form}));assert.equal(response.status,200);const attachment=await response.json();const entry=store.snapshot().records.find(r=>r.kind==='entry');response=await api.POST(request({revision:1,ops:[{action:'save',record:{...entry,attachments:[attachment]}}]}));assert.equal(response.status,200);const backup=path.join(dir,'full.flbackup');const out=makeBackup(store,backup);assert.equal(out.files,1);const inspect=inspectBackup(backup);assert.equal(inspect.records,demoRecords().length);inspect.zip.close();store.close();store=initializeStore(other);const restored=restoreBackup(store,backup);assert.equal(restored.files,1);assert.equal(calculate(store.snapshot().records).balance.bank,4808000);assert.deepEqual(fs.readFileSync(store.filePath(OWNER+'/'+attachment.id)),bytes);store.close();store=initializeStore(other);assert.equal(store.snapshot().uploads[0].name,'摄影服务凭证.pdf');store.close();fs.rmSync(dir,{recursive:true});fs.rmSync(other,{recursive:true});});
test('损坏和路径穿越备份被拒绝，原账套不改变',async()=>{const dir=temp();const store=initializeStore(dir);await api.POST(request({revision:0,ops:[{action:'save',record:{kind:'contact',id:'existing',name:'原有客户'}}]}));const bad=path.join(dir,'bad.flbackup');writeZip(bad,[{name:'../evil',bytes:Buffer.from('bad')},{name:'manifest.json',bytes:Buffer.from('{}')}]);assert.throws(()=>inspectBackup(bad),/路径|格式/);assert.equal(store.snapshot().records[0].name,'原有客户');const backup=path.join(dir,'good.flbackup');makeBackup(store,backup);const b=fs.readFileSync(backup);b[80]^=1;fs.writeFileSync(backup,b);assert.throws(()=>restoreBackup(store,backup));assert.equal(store.snapshot().records[0].name,'原有客户');store.close();fs.rmSync(dir,{recursive:true});});
test('恢复前快照可撤销覆盖；恢复后版本递增，旧页面不能覆盖新账套',async()=>{const dir=temp();const store=initializeStore(dir);await api.POST(request({revision:0,ops:[{action:'save',record:{kind:'contact',id:'a',name:'客户甲'}}]}));const a=path.join(dir,'a.flbackup');makeBackup(store,a);await api.POST(request({revision:1,ops:[{action:'save',record:{kind:'contact',id:'b',name:'客户乙'}}]}));const b=path.join(dir,'before.flbackup');makeBackup(store,b);restoreBackup(store,a);assert.equal(store.snapshot().records.length,1);const res=await api.POST(request({revision:2,ops:[{action:'save',record:{kind:'contact',id:'c',name:'错误覆盖'}}]}));assert.equal(res.status,409);restoreBackup(store,b);assert.equal(store.snapshot().records.length,2);store.close();fs.rmSync(dir,{recursive:true});});
test('自动快照可更新当天记录，保留最近30天，不删除恢复前快照',async()=>{const dir=temp(),store=initializeStore(path.join(dir,'data'));await api.POST(request({revision:0,ops:[{action:'save',record:{kind:'contact',id:'a',name:'客户甲'}}]}));const file=dailyBackup(store,dir,true);await api.POST(request({revision:1,ops:[{action:'save',record:{kind:'contact',id:'b',name:'客户乙'}}]}));dailyBackup(store,dir,true);const i=inspectBackup(file);assert.equal(i.records,2);i.zip.close();const folder=path.join(dir,'auto-backups');fs.writeFileSync(path.join(folder,'before-restore-1.flbackup'),'keep');for(let d=1;d<=31;d++)fs.writeFileSync(path.join(folder,'daily-2025-01-'+String(d).padStart(2,'0')+'.flbackup'),'old');dailyBackup(store,dir,true);assert.equal(fs.readdirSync(folder).filter(x=>x.startsWith('daily-')).length,30);assert.ok(fs.existsSync(path.join(folder,'before-restore-1.flbackup')));store.close();fs.rmSync(dir,{recursive:true});});
test('附件路径限制，不能通过文件名访问数据目录以外',()=>{const dir=temp(),store=initializeStore(dir);assert.throws(()=>store.filePath('../../secret'));assert.throws(()=>store.filePath(OWNER+'/../../secret'));store.close();fs.rmSync(dir,{recursive:true});});

test('XLSX project source is accepted by full backup inspection and restores unchanged',async()=>{
 const dir=temp();
 const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
 let source=initializeStore(path.join(dir,'source')),restored;
 try{
   const xlsx=path.join(dir,'quote.xlsx');
   writeZip(xlsx,[{name:'xl/workbook.xml',bytes:Buffer.from('<workbook/>')}]);
   const original=fs.readFileSync(xlsx),form=new FormData();
   form.append('file',new File([original],'报价.xlsx',{type:mime}));
   const upload=await files.POST(new Request('http://local/api/files',{
     method:'POST',headers:{'oai-authenticated-user-id':OWNER},body:form
   }));
   assert.equal(upload.status,200);
   const attachment=await upload.json();
   const file=path.join(dir,'backup.flbackup');
   makeBackup(source,file);
   const inspected=inspectBackup(file);
   assert.equal(inspected.files,1);inspected.zip.close();
   source.close();source=null;
   restored=initializeStore(path.join(dir,'restored'));
   restoreBackup(restored,file);
   const saved=restored.snapshot().uploads.find(row=>row.id===attachment.id);
   assert.equal(saved.mime,mime);
   assert.deepEqual(fs.readFileSync(restored.filePath(saved.object_key)),original);
 }finally{
   source?.close();restored?.close();fs.rmSync(dir,{recursive:true,force:true});
 }
});
