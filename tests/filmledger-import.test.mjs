import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {LocalStore,OWNER} from '../desktop/store.mjs';
import {makeBackup,restoreBackup,inspectBackup} from '../desktop/backup.mjs';
import {writeZip,sha256} from '../desktop/archive.mjs';
import {assertImportTarget,inspectFilmledger,importFilmledger} from '../desktop/filmledger-import.mjs';
import {DEFAULTS,demoRecords,calculate} from '../lib/ledger.mjs';

const at='2026-12-01T09:00:00.000Z';
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'biin-import-ledger-'));
 const root=path.join(dir,'new'),store=new LocalStore(path.join(root,'data')),db=store.sqlite;
 const file=path.join(dir,'old.flbackup');
 t.after(()=>{store.close();fs.rmSync(dir,{recursive:true,force:true})});
 const setup=(extra={})=>{
  const record={...DEFAULTS,kind:'settings',id:'settings',name:'新工作台',workspaceName:'新工作台',startDate:'2026-12-01',...extra};
  db.prepare('INSERT INTO ledger_records VALUES(?,?,?,?,?)').run(OWNER,record.id,record.kind,JSON.stringify(record),at);
  db.prepare('INSERT INTO ledger_meta VALUES(?,?,?)').run(OWNER,1,randomUUID());
  db.prepare('INSERT INTO ledger_audit VALUES(?,?,?,?,?,?,?)').run(randomUUID(),OWNER,at,'create','settings',null,JSON.stringify(record));
 };
 const commit=(revision=store.revision())=>importFilmledger(store,file,{root,revision});
 const before=()=>{
  const folder=path.join(root,'auto-backups');
  return fs.readdirSync(folder).filter(n=>n.startsWith('before-filmledger-')).map(n=>path.join(folder,n));
 };
 return {dir,root,store,db,file,setup,commit,before};
}

function legacy(file,edit=()=>{},manifestEdit=()=>{}){
 const owner='old-studio',records=demoRecords(),bytes=[Buffer.from('%PDF-synthetic-proof'),Buffer.from('synthetic text')];
 const uploads=bytes.map((buf,index)=>{
  const id=randomUUID();
  return {owner,id,object_key:owner+'/'+id,name:index?'资料.txt':'原始凭据.pdf',mime:index?'text/plain':'application/pdf',size:buf.length,at};
 });
 const entry=records.find(r=>r.kind==='entry');
 entry.attachments=[{id:uploads[0].id,size:bytes[0].length,name:uploads[0].name,sha256:sha256(bytes[0])}];
 const audit=[{id:randomUUID(),owner,record_id:'deleted',action:'delete',at,before:JSON.stringify({kind:'project',id:'deleted',code:'P123'}),after:null}];
 records[0].workspaceName='原来的工作室';
 const data={app:'filmledger-cloud',schema:1,createdAt:at,version:'1.3.0',records,uploads,audit};
 edit(data);
 const contents=[{name:'data.json',bytes:Buffer.from(JSON.stringify(data))},...uploads.map((u,i)=>({name:'attachments/'+u.id,bytes:bytes[i]}))];
 const manifest={format:'filmledger-full-backup',version:1,files:contents.map(({name,bytes})=>({name,size:bytes.length,sha256:sha256(bytes)}))};
 manifestEdit(manifest,contents);
 writeZip(file,[...contents,{name:'manifest.json',bytes:Buffer.from(JSON.stringify(manifest))}]);
 return {data,bytes};
}

test('跨服务器导入保留原启用月、金额与来源凭证，目标名称、主账号和开通审计不变，编号不复用',t=>{
 const {file,db,setup,commit,before,store,dir}=fixture(t);
 const {data,bytes}=legacy(file);
 const original=sha256(fs.readFileSync(file));
 setup();
 db.exec("CREATE TABLE agency_accounts (id TEXT PRIMARY KEY); INSERT INTO agency_accounts VALUES('original-owner')");
 const blank=store.snapshot();
 const summary=inspectFilmledger(file);
 assert.deepEqual(summary,{records:23,files:2,projects:1,entries:12,contacts:5,contracts:0,audit:1,date:at,settings:true});
 assert.deepEqual(store.snapshot(),blank);
 assert.deepEqual(commit(),{...summary,revision:2});
 const after=store.snapshot(),target=after.records.find(r=>r.kind==='settings');
 assert.equal(store.revision(),2);
 assert.equal(db.prepare('SELECT id FROM agency_accounts').get().id,'original-owner');
 assert.deepEqual(target,{...data.records[0],workspaceName:'新工作台'});
 assert.deepEqual(calculate(after.records,'2026-11').balance,calculate(data.records,'2026-11').balance);
 assert.equal(db.prepare('SELECT project FROM ledger_sequences WHERE owner=?').get(OWNER).project,123);
 assert.equal(after.audit.length,3);
 assert.ok(after.audit.some(a=>a.id===blank.audit[0].id));
 assert.ok(after.audit.some(a=>a.id===data.audit[0].id&&a.owner===OWNER));
 assert.ok(after.audit.some(a=>a.action==='import-filmledger'));
 assert.equal(after.uploads.length,2);
 data.uploads.forEach((f,i)=>{
  const row=after.uploads.find(r=>r.id===f.id);
  assert.equal(row.owner,OWNER);
  assert.equal(row.object_key,OWNER+'/'+f.id);
  const original=store.filePath(row.object_key);
  assert.equal(fs.lstatSync(original).nlink,1);
  assert.deepEqual(fs.readFileSync(original),bytes[i]);
 });
 assert.equal(sha256(fs.readFileSync(file)),original);
 assert.throws(()=>commit(),{status:409});
 assert.deepEqual(store.snapshot(),after);
 assert.equal(before().length,1);
 const rollback=new LocalStore(path.join(dir,'rollback'));
 try{
  restoreBackup(rollback,before()[0]);
  assert.deepEqual(rollback.snapshot().records,blank.records);
  assert.equal(rollback.snapshot().uploads.length,0);
 }finally{rollback.close()}
 // The resulting ledger must still be independently restorable via the legacy format.
 const again=path.join(dir,'after.flbackup');
 makeBackup(store,again,{verify:true});
 const proof=inspectBackup(again);
 try{assert.deepEqual(proof.data.records,after.records)}finally{proof.zip.close()}
});

test('当前原生导出可导入空白账套，来源只有往来对象时保留初始化设置',t=>{
 const {file,store,setup,commit}=fixture(t);
 const contact={kind:'contact',id:'person-1',name:'合成往来单位'};
 makeBackup({snapshot:()=>({records:[contact],uploads:[],audit:[]})},file,{verify:true});
 setup();
 const previous=store.snapshot().records[0];
 assert.equal(commit().contacts,1);
 assert.deepEqual(store.snapshot().records.sort((a,b)=>a.id.localeCompare(b.id)),[contact,previous]);
});

test('有记录、已删除业务历史、独立业务表、非默认设置及无版本更新的新增原件都阻止导入',t=>{
 const {file,store,db,setup,commit}=fixture(t);
 legacy(file);
 assertImportTarget(store);
 db.exec('CREATE TABLE drive_files(id TEXT); CREATE TABLE agency_crm_leads(id TEXT); CREATE TABLE ledger_external_invites(id TEXT)');
 for(const table of ['drive_files','agency_crm_leads','ledger_external_invites']){
  db.prepare('INSERT INTO '+table+' VALUES(?)').run('synthetic-id');
  assert.throws(()=>commit(),{status:409});
  db.exec('DELETE FROM '+table);
 }
 db.prepare('INSERT INTO ledger_audit VALUES(?,?,?,?,?,?,?)').run('history',OWNER,at,'delete','old','{}',null);
 assert.throws(()=>commit(),{status:409});
 db.exec('DELETE FROM ledger_audit');
 db.prepare('INSERT INTO ledger_uploads VALUES(?,?,?,?,?,?,?)').run('other',OWNER,'private','text/plain',0,'other',at);
 assert.throws(()=>commit(),{status:409});
 db.exec('DELETE FROM ledger_uploads');
 setup({taxId:'synthetic-id'});
 const before=store.snapshot();
 assert.throws(()=>commit(),{status:409});
 assert.deepEqual(store.snapshot(),before);
});

test('预览后版本变化、保护备份创建失败时不写入，不遗留临时附件',t=>{
 const {file,store,root,setup,commit}=fixture(t);
 legacy(file);
 setup();
 const before=store.snapshot();
 assert.throws(()=>commit(0),{status:409});
 const blocked=path.join(root,'auto-backups');
 fs.writeFileSync(blocked,'保留');
 assert.throws(()=>commit(),{status:409});
 assert.equal(fs.readFileSync(blocked,'utf8'),'保留');
 assert.deepEqual(store.snapshot(),before);
 assert.deepEqual(fs.readdirSync(store.attachments),[]);
 assert.equal(store.sqlite.isTransaction,false);
});

test('发布第二份附件时发生冲突，已放入的第一份也撤回，原附件和账号设置不变',t=>{
 const {file,store,setup,commit,before}=fixture(t);
 const {data}=legacy(file);
 setup();
 const prior=store.snapshot(),collision=data.uploads[1].id;
 const existing=path.join(store.attachments,collision);
 fs.writeFileSync(existing,'keep');
 assert.throws(()=>commit(),{status:409});
 assert.deepEqual(store.snapshot(),prior);
 assert.equal(store.revision(),1);
 assert.equal(store.sqlite.isTransaction,false);
 assert.equal(fs.readFileSync(existing,'utf8'),'keep');
 assert.deepEqual(fs.readdirSync(store.attachments),[collision]);
 assert.equal(before().length,1);
});

test('混合来源、错误摘要、未登记文件、错误附件、损坏的审计和外部关联在预览时阻断且错误去敏',t=>{
 const {store,file}=fixture(t);
 const bad=[
  d=>{d.app='other'},
  d=>{d.schema=2},
  d=>{d.audit[0].owner='other-owner'},
  d=>{d.audit.push({...d.audit[0]})},
  d=>{d.audit[0].after='not JSON'},
  d=>{d.uploads[0].object_key='../'+d.uploads[0].id},
  d=>{d.uploads[0].mime='text/html'},
  d=>{d.uploads[0].size++},
  d=>{d.uploads[0].id='../../example'},
  d=>{d.records[1].attachments=[{id:randomUUID()}]},
  d=>{d.records.find(r=>r.kind==='entry').attachments[0].sha256='f'.repeat(64)},
  d=>{d.records.push({...d.records[1]})},
  d=>{d.records=d.records.filter(r=>r.kind!=='settings')},
  d=>{d.records.find(r=>r.kind==='entry').amount=-1},
  d=>{d.records.find(r=>r.kind==='entry').contactId='missing'},
  d=>{d.records.find(r=>r.kind==='entry').opcOrderId='order'},
  d=>{d.records.find(r=>r.kind==='project').crmOpportunityId='old-link'},
  d=>{d.records[1].driveFileId='file'},
  d=>{d.records[1].externalBankEnvelope='enc'},
  d=>{d.records[1].id='__proto__'},
  d=>{d.records.push({id:'f',kind:'contractTemplate',fileId:d.uploads[0].id,sha256:'f'.repeat(64)})},
  d=>{d.records.push({id:'tx',kind:'projectReimbursement',lines:[{attachments:[{id:randomUUID()}]}]})}
 ];
 const safe=e=>e.status===400&&!/原始凭据|新工作台|old-studio|synthetic|\.pdf|\.txt/.test(e.message);
 for(const [i,edit] of bad.entries()){
  const name=file+'.'+i;
  legacy(name,edit);
  assert.throws(()=>inspectFilmledger(name),safe,'case '+i);
 }
 const altered=[
  m=>{m.files[0].sha256='f'.repeat(64)},
  m=>{m.files[1].size++},
  m=>{m.files.push({...m.files[0]})},
  (m,entries)=>{entries.push({name:'other',bytes:Buffer.from('synthetic')})},
  (m,entries)=>{entries[0].name='../file'}
 ];
 for(const [i,change] of altered.entries()){
  const name=file+'.manifest'+i;
  legacy(name,undefined,change);
  assert.throws(()=>inspectFilmledger(name),safe);
 }
 assert.deepEqual(store.snapshot(),{records:[],uploads:[],audit:[]});
});

test('ZIP 内部目录、文件头和原件数据同时受检，尾部附加内容、截断和 CRC 错误均拒绝',t=>{
 const {file}=fixture(t);
 legacy(file);
 const good=fs.readFileSync(file);
 for(const [i,corrupt] of [
  b=>Buffer.concat([b,Buffer.from('extra')]),
  b=>b.subarray(0,b.length-2),
  b=>{b[30]^=1;return b},
  b=>{b.writeUInt16LE(8,8);return b},
  b=>{b[b.indexOf('%PDF-synthetic-proof')]^=1;return b},
  b=>{b[b.readUInt32LE(b.length-6)+24]^=1;return b}
 ].entries()){
  const name=file+'.corrupt'+i;
  fs.writeFileSync(name,corrupt(Buffer.from(good)));
  assert.throws(()=>inspectFilmledger(name),{status:400});
 }
});

test('片场账本旧版归档合同共享 Word 模板，历史版本仅有模板指纹，操作审计含删除原因和旧还原记录',t=>{
 const {dir,file,store,setup,commit}=fixture(t);
 setup();
 const source=new LocalStore(path.join(dir,'old'));
 const original=fs.readFileSync(new URL('../assets/sample-contract.docx',import.meta.url));
 const key=randomUUID(),digest=sha256(original),day='2026-11-02',attachment={id:key,name:'样例.docx'};
 try{
  source.sqlite.prepare('INSERT INTO ledger_uploads VALUES(?,?,?,?,?,?,?)').run(key,OWNER,attachment.name,
   'application/vnd.openxmlformats-officedocument.wordprocessingml.document',original.length,OWNER+'/'+key,day);
  fs.writeFileSync(source.filePath(OWNER+'/'+key),original);
  const template={id:'tpl',kind:'contractTemplate',role:'乙方',name:'归档样例',archived:true,fileId:key,sha256:digest,fields:[]};
  const rows=[
   template,{...template,id:'tpl2',name:'共用原件',attachments:[attachment]},
   {id:'p',kind:'project',name:'旧项目',code:'P006',contract:100,rate:6,budget:20},
   {id:'c',kind:'contact',name:'样例甲方'},
   {id:'agreement',kind:'contract',code:'HT-20261101-001',name:'原合同',role:'乙方',status:'已签署',
    contactId:'c',projectId:'p',templateId:'tpl',amount:100,milestones:[]},
   {id:'historic',kind:'contractEvent',eventType:'version',contractId:'agreement',date:day,
    templateHash:digest,attachments:[attachment]}
  ];
  for(const r of rows)source.sqlite.prepare('INSERT INTO ledger_records VALUES(?,?,?,?,?)').run(OWNER,r.id,r.kind,JSON.stringify(r),day);
  const audit=source.sqlite.prepare('INSERT INTO ledger_audit VALUES(?,?,?,?,?,?,?)');
  audit.run(randomUUID(),OWNER,at,'delete：模板整理','old-template',JSON.stringify({...template,id:'old-template'}),null);
  audit.run(randomUUID(),OWNER,at,'restore-full-backup','full-backup',null,JSON.stringify({from:'sample.flbackup',records:6,files:1}));
  makeBackup(source,file,{verify:true});
 }finally{source.close()}
 const result=commit();
 assert.equal(result.contracts,1);
 assert.equal(result.audit,2);
 assert.equal(result.files,1);
 const snapshot=store.snapshot();
 const historic=snapshot.records.find(r=>r.id==='historic');
 assert.equal(historic.templateHash,digest);
 assert.equal(historic.templateId,undefined);
 assert.equal(snapshot.records.filter(r=>r.archived&&r.fileId===key).length,2);
 assert.deepEqual(fs.readFileSync(store.filePath(OWNER+'/'+key)),original);
});

test('只有公司名称的旧设置也受保护，缺少财税参数且无法还原的初始化记录不允许覆盖',t=>{
 const {file,store,db,setup,commit}=fixture(t);
 legacy(file);
 setup({name:'原有公司资料',workspaceName:''});
 const before=store.snapshot();
 assert.throws(()=>commit(),{status:409});
 assert.deepEqual(store.snapshot(),before);
 db.prepare("UPDATE ledger_records SET data=? WHERE id='settings'").run(JSON.stringify({name:'初始名',workspaceName:'初始名',startDate:'2026-12-01'}));
 assert.throws(()=>commit(),/保护备份无法还原/);
 assert.equal(store.revision(),1);
 assert.deepEqual(fs.readdirSync(store.attachments),[]);
});

test('旧版手动删除的空结果可原样迁入，其他操作不能借用空串，也不能导入跨公司资金关联',t=>{
 const {file,store,commit}=fixture(t);
 const deletion={record_id:randomUUID(),action:'manualDelete',before:'{}',after:''};
 const {data}=legacy(file,d=>Object.assign(d.audit[0],deletion));
 assert.equal(commit().audit,1);
 const archived=store.snapshot().audit.find(a=>a.id===data.audit[0].id);
 assert.deepEqual({...archived},{...data.audit[0],owner:OWNER});
 const bad=[
  {action:'create'},{record_id:'plain-id'},{before:'[]'},{before:null},{before:'{"kind":"entry"}'},
  {after:' '},{after:'null'},{id:'finlink_'+'a'.repeat(64)},{record_id:'fin_'+'b'.repeat(64),after:null}
 ];
 for(const [i,override] of bad.entries()){
  const other=file+'.bad'+i;
  legacy(other,d=>Object.assign(d.audit[0],deletion,override));
  assert.throws(()=>inspectFilmledger(other),{status:400});
 }
});

test('报销历史允许保留与回执匹配的密文，拒绝错配、嵌套、截断和无关记录',t=>{
 const {file,store,commit}=fixture(t);
 const bill={kind:'projectReimbursement',id:'external-'+randomUUID(),externalReceipt:'BXW-AB0123456789ABCD',
  externalBankEnvelope:Buffer.alloc(180,175).toString('base64url')};
 const snapshot=JSON.stringify(bill);
 function historic(data){
  Object.assign(data.audit[0],{record_id:bill.id,before:snapshot,after:null});
 }
 const {data}=legacy(file,d=>{
  historic(d);
  d.audit[0].before=snapshot.replace('externalBankEnvelope','externalBankEnvel\\u006fpe');
 });
 const preview=inspectFilmledger(file);
 assert.equal(preview.encryptedBills,1);
 assert.ok(!JSON.stringify(preview).includes(bill.externalBankEnvelope));
 assert.equal(commit().encryptedBills,1);
 const record=store.snapshot().audit.find(a=>a.id===data.audit[0].id);
 assert.equal(record.before,snapshot);
 assert.deepEqual(JSON.parse(record.before),bill);
 const bad=[
  d=>{d.audit[0].record_id='external-'+randomUUID()},
  d=>{d.audit[0].before=JSON.stringify({...bill,kind:'entry'})},
  d=>{d.audit[0].before=JSON.stringify({...bill,externalReceipt:'unknown'})},
  d=>{d.audit[0].before=JSON.stringify({...bill,externalBankEnvelope:'short'})},
  d=>{d.audit[0].before=JSON.stringify({...bill,externalBankEnvelope:bill.externalBankEnvelope+'='})},
  d=>{d.audit[0].before=JSON.stringify({...bill,externalBankEnvelope:bill.externalBankEnvelope+'A'})},
  d=>{d.audit[0].before=JSON.stringify({...bill,externalBankEnvelope:bill.externalBankEnvelope+'AB'})},
  d=>{d.audit[0].before=JSON.stringify({nested:bill})},
  d=>{d.records[0].nested=bill},
  d=>{d.audit[0].after=JSON.stringify({...bill,externalReceipt:'BXW-FFFFFFFFFFFFFFFF'})},
  d=>{d.audit[0].after=JSON.stringify({...bill,externalBankEnvelope:Buffer.alloc(180).toString('base64url')})},
  d=>{const id='external-'+randomUUID();d.audit.push({...d.audit[0],id:randomUUID(),record_id:id,before:JSON.stringify({...bill,id})})}
 ];
 for(const [i,edit] of bad.entries()){
  const other=file+'.bad'+i;
  legacy(other,d=>{historic(d);edit(d)});
  assert.throws(()=>inspectFilmledger(other),e=>e.status===400&&!e.message.includes(bill.externalBankEnvelope),'case '+i);
 }
});
