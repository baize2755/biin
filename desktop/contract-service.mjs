import {isDeepStrictEqual} from 'node:util';
import {editParagraph,editedInfo,writeRevisedDocx} from './template-text.mjs';
import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
import {OWNER} from './store.mjs';import {sharedTemplate,inspectDocx,detectBlanks,validateAnchors,fillDocx} from './docx.mjs';import {AISettings} from './doubao.mjs';import {sha256} from './archive.mjs';
// Data writes use the existing revision, validation, audit and month-lock path.
const DOCX='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export function contractServices({register,store,root,dialog,window:win,safeStorage,saveBytes,saveRecord,autoBackup,contractAI}){
 const ai=contractAI||new AISettings(root,safeStorage);const rows=()=>store.snapshot().records;const get=(id,kind)=>{const r=rows().find(r=>r.id===id&&r.kind===kind);if(!r)throw Error('记录不存在，请刷新');return r};
 const fileBytes=id=>{if(!/^[a-f0-9-]{36}$/.test(id||''))throw Error('原件编号无效');const r=store.sqlite.prepare('SELECT * FROM ledger_uploads WHERE owner=? AND id=?').get(OWNER,id);if(!r)throw Error('模板原件不在本机，请从完整备份恢复');return fs.readFileSync(store.filePath(r.object_key))};
 function putFile(bytes,name,mime){const id=crypto.randomUUID(),at=new Date().toISOString(),key=OWNER+'/'+id;const file=store.filePath(key);fs.writeFileSync(file,bytes,{mode:0o600,flag:'wx'});try{store.sqlite.prepare('INSERT INTO ledger_uploads(id,owner,name,mime,size,object_key,at) VALUES(?,?,?,?,?,?,?)').run(id,OWNER,String(name).slice(0,190),mime,bytes.length,key,at)}catch(e){fs.unlinkSync(file);throw e}autoBackup();return {id,name,mime,size:bytes.length,at};}
 async function selectTemplate(){const d=await dialog.showOpenDialog(win(),{title:'选择原始Word合同模板（保留原件）',properties:['openFile'],filters:[{name:'Word模板',extensions:['docx']}]});if(d.canceled)return {canceled:true};const file=d.filePaths[0];if(fs.statSync(file).size>20*1024*1024)throw Error('合同模板不超过20MB');const bytes=fs.readFileSync(file),info=inspectDocx(bytes),f=putFile(bytes,path.basename(file),DOCX);return {record:{id:crypto.randomUUID(),kind:'contractTemplate',name:path.basename(file,'.docx'),role:'乙方',fileId:f.id,sha256:info.sha256,fields:detectBlanks(info),attachments:[f],createdAt:new Date().toISOString()},info};}
 register('contracts:upload-template',selectTemplate);
 register('contracts:template-info',id=>{const t=get(id,'contractTemplate');const b=fileBytes(t.fileId),info=inspectDocx(b);if(info.sha256!==t.sha256)throw Error('模板原件校验值不一致');return info});
 function sourceOf(template) {
  if (!template || template.kind !== 'contractTemplate') throw Error('请选择要配置的合同模板');
  const bytes=fileBytes(template.fileId), info=inspectDocx(bytes);
  if (info.sha256!==template.sha256) throw Error('模板原件校验失败，请重新打开模板');
  return {bytes,info};
 }
 register('contracts:edit-text', ({template,change}) => editParagraph(sourceOf(template).info,template,change));
 register('contracts:save-text', async ({template,baseline}) => {
  const existing=rows().find(r=>r.id===template.id);
  const fingerprint=sha256(Buffer.from(JSON.stringify({template,baseline})));
  if (existing?.textRevisionKey===fingerprint) return {ok:true,record:existing};
  if (!isDeepStrictEqual(existing||null,baseline??null) || (existing && existing.fileId!==template.fileId)) {
   throw Object.assign(Error('模板已在另一处修改，请重新打开并核对条款'),{status:409});
  }
  const {info,bytes}=sourceOf(template);
  const edits=template.textEdits;
  if (!Array.isArray(edits)||!edits.length) throw Error('没有待保存的条款修改');
  const expected=editedInfo(info,edits);
  const dir=fs.mkdtempSync(path.join(root,'template-revision-'));
  let uploaded;
  try {
   const temp=path.join(dir,'revised.docx');
   writeRevisedDocx(bytes,edits,template.fields,temp);
   const out=fs.readFileSync(temp), check=inspectDocx(out);
   if (!isDeepStrictEqual(expected.paragraphs,check.paragraphs)) throw Error('修订版 Word 的段落核对未通过');
   validateAnchors(check,template.fields);
   const name=(template.name||'合同模板').replace(/[<>:"/\\|?*]/g,'_').slice(0,100)+'_修订.docx';
   uploaded=putFile(out,name,DOCX);
   const {textEdits,...clean}=template;
   const record={...clean,fileId:uploaded.id,sha256:check.sha256,originalFileId:existing?.originalFileId||template.fileId,
    attachments:[...(template.attachments||[]),uploaded],textRevisionKey:fingerprint};
   await saveRecord(record);
   return {ok:true,record};
  } catch(error) {
   if(uploaded && !rows().some(r=>r.fileId===uploaded.id)){
    store.sqlite.prepare('DELETE FROM ledger_uploads WHERE owner=? AND id=?').run(OWNER,uploaded.id);
    fs.rmSync(store.filePath(OWNER+'/'+uploaded.id),{force:true});
   }
   throw error;
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
 });
 register('contracts:check-fields',data=>{const b=fileBytes(data.fileId);const info=inspectDocx(b);if(info.sha256!==data.sha256)throw Error('模板原件已变化');validateAnchors(info,data.fields);return {ok:true}});
 register('contracts:analyze',async data=>{const bytes=fileBytes(data.fileId),info=inspectDocx(bytes);if(info.sha256!==data.sha256)throw Error('模板校验失败');return ai.fields(editedInfo(info,data.textEdits))});
 register('contracts:ai-status',()=>ai.status());register('contracts:ai-save',data=>ai.save(data));
 register('contracts:ai-import',async()=>{const d=await dialog.showOpenDialog(win(),{title:'选择你原来的小柏配置config.json或cloud-doubao.zip',properties:['openFile'],filters:[{name:'小柏配置或小型云端包',extensions:['json','zip']}]});if(d.canceled)return {canceled:true};return ai.import(d.filePaths[0])});
 register('contracts:ai-test',()=>ai.test());
 register('contracts:generate',async id=>{
  const c=get(id,'contract'),t=get(c.templateId,'contractTemplate'),bytes=fileBytes(t.fileId);if(sha256(bytes)!==t.sha256)throw Error('模板原件校验失败');const dir=fs.mkdtempSync(path.join(root,'contract-export-')),temp=path.join(dir,'filled.docx');
  try{const result=fillDocx(bytes,t.fields,c.values||{},temp),out=fs.readFileSync(temp),name=(c.name||'合同').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,100)+'_填写版_'+new Date().toISOString().slice(0,10)+'.docx',f=putFile(out,name,DOCX);const event={id:crypto.randomUUID(),kind:'contractEvent',contractId:c.id,eventType:'version',date:new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'}),note:'按原模板填充 '+result.changed+' 处',templateId:t.id,templateHash:t.sha256,outputHash:result.sha256,values:c.values,fieldSnapshot:t.fields,attachments:[f]};await saveRecord(event);const saved=await saveBytes(out,name,[{name:'Word合同',extensions:['docx']}]);return {...saved,archived:true,changed:result.changed};}finally{fs.rmSync(dir,{recursive:true,force:true})}
 });
 register('contracts:signed',async id=>{const c=get(id,'contract'),d=await dialog.showOpenDialog(win(),{title:'归档已签署的原件（不执行电子签名）',properties:['openFile'],filters:[{name:'签署原件',extensions:['pdf','docx','jpg','jpeg','png']}]});if(d.canceled)return {canceled:true};const file=d.filePaths[0];if(fs.statSync(file).size>20*1024*1024)throw Error('签署原件不超过20MB');const bytes=fs.readFileSync(file),ext=path.extname(file).toLowerCase();if(ext==='.docx')inspectDocx(bytes);else if(ext==='.pdf'&&!bytes.subarray(0,5).equals(Buffer.from('%PDF-')))throw Error('不是有效PDF');else if(ext==='.png'&&bytes.readUInt32BE(0)!==0x89504e47)throw Error('不是有效PNG');else if(['.jpg','.jpeg'].includes(ext)&&bytes.readUInt16BE(0)!==0xffd8)throw Error('不是有效JPEG');const f=putFile(bytes,path.basename(file),ext==='.docx'?DOCX:ext==='.pdf'?'application/pdf':ext==='.png'?'image/png':'image/jpeg');const eventId=crypto.randomUUID();await saveRecord({id:eventId,kind:'contractEvent',contractId:c.id,eventType:'signed',date:new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'}),note:'签署原件归档',outputHash:sha256(bytes),attachments:[f]});return {ok:true,eventId};});
 return {putFile};
}

// Download outside the ledger write queue. The manifest contains only hub
// metadata. No local file or customer information travels back to the hub.
export async function syncContractTemplates({opc,store,exclusive,saveOps,authorize}){
 const reject=(message,status=409)=>{throw Object.assign(Error(message),{status})};
 const identity=opc.providerIdentity();
 if(!identity)reject('请先在「协作网络」连接柏应中台，再同步合同模板。',403);
 const read=body=>opc.callProvider({action:'templates',...body},identity);
 const {items}=await read({});
 if(!Array.isArray(items)||items.length>500)reject('中台模板列表格式有误，请核对中台版本。');
 const received=new Set();
 for(const entry of items){
  if(!entry||typeof entry.id!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(entry.id)||received.has(entry.id)||
     !Number.isSafeInteger(entry.revision)||entry.revision<1||!Number.isInteger(entry.size)||entry.size<1||entry.size>4194304||
     !/^[a-f0-9]{64}$/.test(entry.fingerprint)||!/^[a-f0-9]{64}$/.test(entry.sha256))reject('中台模板清单校验失败，请稍后重试。');
  received.add(entry.id);
 }
 const downloaded=()=>new Set(store.snapshot().records.filter(r=>r.kind==='contractTemplate').map(r=>r.librarySource?.fingerprint));
 const existing=downloaded(),pending=items.filter(item=>!existing.has(item.fingerprint)),batch=[];
 let total=0;
 for(const {id,revision,size,fingerprint,sha256:expected} of pending){
  if(batch.length>=10||total+size>16*1024*1024)break;
  const {item}=await read({id,revision,fingerprint});
  let parsed;
  try{parsed=sharedTemplate(item)}catch{reject('中台模板原件或待填项校验失败，请联系运营方检查。',422)}
  if(item.id!==id||item.revision!==revision||parsed.bytes.length!==size||parsed.fingerprint!==fingerprint||parsed.info.sha256!==expected)
   reject('中台模板已变化，请重新同步。');
  total+=size;
  batch.push({...parsed,revision});
 }
 return exclusive(async()=>{
  await authorize();
  if(opc.providerIdentity()!==identity)reject('工作台连接已变化，请重新同步。',403);
  const saved=downloaded(),ops=[],files=[];
  try{
   for(const {template,bytes,fingerprint,revision} of batch){
    if(saved.has(fingerprint))continue;
    const id=crypto.randomUUID(),key=OWNER+'/'+id,at=new Date().toISOString(),file=store.filePath(key);
    const name=template.name.replace(/[<>:"/\\|?*]/g,'_')+'.docx';
    const upload={id,name,mime:DOCX,size:bytes.length,at};
    fs.writeFileSync(file,bytes,{mode:0o600,flag:'wx',flush:true});
    files.push({id,file});
    store.sqlite.prepare('INSERT INTO ledger_uploads(id,owner,name,mime,size,object_key,at) VALUES(?,?,?,?,?,?,?)').run(id,OWNER,name,DOCX,bytes.length,key,at);
    ops.push({action:'save',record:{
      id:crypto.randomUUID(),kind:'contractTemplate',name:template.name+' · 中台 v'+revision,role:template.role,fileId:id,
      fields:template.fields,sha256:template.sha256,attachments:[upload],createdAt:at,
      librarySource:{id:template.id,revision,fingerprint}
    }});
   }
   if(ops.length)await saveOps(ops,store.revision(),'同步柏应中台合同模板');
  }catch(error){
   // Even if post-commit notifications fail, never remove a committed original.
   const used=new Set(store.snapshot().records.filter(r=>r.kind==='contractTemplate').map(r=>r.fileId));
   for(const {id,file} of files)if(!used.has(id)){
    store.sqlite.prepare('DELETE FROM ledger_uploads WHERE id=? AND owner=?').run(id,OWNER);
    fs.rmSync(file,{force:true});
   }
   if(error.status)throw error;
   reject('合同模板未能保存，请检查工作台磁盘空间并重试。',422);
  }
  return {added:ops.length,total:items.length,remaining:pending.length-batch.length};
 });
}
