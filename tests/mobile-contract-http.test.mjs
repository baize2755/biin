import {inspectDocx} from '../desktop/docx.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {spawn} from 'node:child_process';import {once} from 'node:events';
test('real cloud HTTP supports native contacts, templates, contract editing, payment/invoice and previews end to end',async()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'native-contract-http-'));let contactCalls=0;
 const identity=http.createServer((req,res)=>{const ok=req.headers.authorization==='Bearer test-admin';res.setHeader('Content-Type','application/json');if(!ok){res.statusCode=401;return res.end('{"error":"unauthorized"}');}if(req.url.endsWith('/contacts')){contactCalls++;return res.end(JSON.stringify({ok:true,fields:{name:'自然文字客户',bankAccount:'00001234'},warnings:[]}));}res.end(JSON.stringify({id:'admin',role:'admin'}));});identity.listen(0,'127.0.0.1');await once(identity,'listening');
 const child=spawn(process.execPath,['cloud/server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,LEDGER_DATA_DIR:temp,LEDGER_BRIDGE_TOKEN:'t'.repeat(48),AI_INTERNAL_URL:'http://127.0.0.1:'+identity.address().port,LEDGER_PORT:'0'},stdio:['ignore','pipe','pipe']});let ready='',stderr='';child.stderr.on('data',b=>stderr+=b);
 try{
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error(stderr||'startup timeout')),8000);child.on('exit',()=>{clearTimeout(timer);reject(Error(stderr))});child.stdout.on('data',b=>{ready+=b;if(ready.includes('ready')){clearTimeout(timer);resolve()}})});
 const base='http://127.0.0.1:'+Number(ready.match(/port=(\d+)/)[1]),headers={Authorization:'Bearer test-admin'};
 async function json(p,body){const r=await fetch(base+p,{headers:{...headers,'Content-Type':'application/json'},...(body===undefined?{}:{method:'POST',body:JSON.stringify(body)})});const b=await r.json();assert.equal(r.status,200,JSON.stringify(b));return b;}
 async function save(record){const {revision}=await json('/api/data');return (await json('/api/data',{revision,ops:[{action:'save',record}]})).records[0];}
 assert.equal((await json('/api/mobile')).nativeContracts,true);
 const parsed=await json('/api/contacts/recognize',{text:'这是客户，账号00001234'});assert.equal(parsed.fields.bankAccount,'00001234');await json('/api/contacts/recognize',{text:'这是客户，账号00001234'});assert.equal(contactCalls,1);assert.equal((await json('/api/data')).records.length,0);
 const form=new FormData();form.append('file',new File([fs.readFileSync(new URL('../assets/sample-contract.docx',import.meta.url))],'原始模板.docx',{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}));
 let response=await fetch(base+'/api/contracts/upload-template',{method:'POST',headers,body:form});assert.equal(response.status,200);const uploaded=await response.json();const template=uploaded.record;assert.equal((await json('/api/contracts/check-fields',{arg:template,native:true})).ok,true);await save(template);assert.ok((await json('/api/contracts/template-info',{arg:template.id,native:true})).paragraphs.length);
 await save({id:'party',kind:'contact',name:'测试客户',role:'客户',bankAccount:parsed.fields.bankAccount});const project=await save({id:'project',kind:'project',code:'',name:'拍摄',contract:1060,budget:0,rate:6});assert.equal(project.code,'P001');
 const values=Object.fromEntries(template.fields.map(f=>[f.id,f.original]));let contract=await save({id:'contract',kind:'contract',code:'',name:'完整合同',role:'乙方',status:'草稿',projectId:'project',contactId:'party',amount:1060,rate:6,depositRate:20,signDate:'2026-11-09',bodyNumber:'客户-00001',templateId:template.id,values,milestones:[{name:'首款',amount:212,dueDate:'2026-11-10',done:false}]});assert.match(contract.code,/^HT-/);contract=await save({...contract,status:'履约中',note:'原生编辑'});assert.equal(contract.note,'原生编辑');
 await save({id:'payment',kind:'entry',date:'2026-11-09',doc:'YW-001',type:'receive_advance',projectId:'project',contactId:'party',amount:212,evidence:'无需发票'});
 await save({id:'allocation',kind:'contractEvent',contractId:'contract',eventType:'payment',entryId:'payment',date:'2026-11-09',amount:212,note:'首款关联'});await save({id:'invoice',kind:'contractEvent',contractId:'contract',eventType:'invoice',date:'2026-11-09',number:'0000123456',amount:1060,status:'有效',color:'蓝字'});
 const generated=await json('/api/contracts/generate',{arg:'contract',native:true});assert.equal(generated.archived,true);assert.equal(generated.download.base64,undefined);let snapshot=await json('/api/data');assert.equal(snapshot.records.filter(r=>r.kind==='entry').length,1);const version=snapshot.records.find(r=>r.eventType==='version');assert.ok(version.attachments.length);const attachment=version.attachments[0];assert.equal((await json('/api/files/'+attachment.id+'/info')).previewKind,'docx');assert.equal((await fetch(base+'/api/files/'+attachment.id+'/info')).status,401);
 response=await fetch(base+'/api/files/'+attachment.id,{headers});assert.equal(response.status,200);assert.ok((await response.arrayBuffer()).byteLength>1000);
 const web=await json('/api/contracts/generate',{arg:'contract'});assert.ok(web.download.base64.length>1000);
 // The editor prepares a paragraph without writing and commits the new Word only on Save.
 const info=await json('/api/contracts/template-info',{arg:template.id});
 const p=info.paragraphs.find(p=>p.text.trim()&&!template.fields.some(f=>f.part===p.part&&f.paragraph===p.index));
 const change={part:p.part,index:p.index,before:p.text,after:'修订内容 · '+p.text+'（核对）'};
 const snapshotBefore=await json('/api/data');
 const draft=await json('/api/contracts/edit-text',{arg:{template,change}});
 assert.equal((await json('/api/data')).revision,snapshotBefore.revision);
 assert.equal(draft.info.paragraphs.find(row=>row.index===p.index&&row.part===p.part).text,change.after);
 const request={arg:{template:draft.record,baseline:template}};
 const saved=(await json('/api/contracts/save-text',request)).record;
 assert.notEqual(saved.fileId,template.fileId);assert.equal(saved.originalFileId,template.fileId);
 const revision=(await json('/api/data')).revision;
 assert.equal((await json('/api/contracts/save-text',request)).record.fileId,saved.fileId);
 assert.equal((await json('/api/data')).revision,revision,'duplicate save must not duplicate the file or audit');
 const conflict=await fetch(base+'/api/contracts/save-text',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({arg:{template:{...draft.record,name:'过期修改'},baseline:template}})});
 assert.equal(conflict.status,409);
 const dl=async id=>{const r=await fetch(base+'/api/files/'+id,{headers});assert.equal(r.status,200);const bytes=Buffer.from(await r.arrayBuffer());assert.equal(+r.headers.get('content-length'),bytes.length);return bytes};
 assert.equal(inspectDocx(await dl(template.fileId)).sha256,template.sha256);
 assert.equal(inspectDocx(await dl(saved.fileId)).sha256,saved.sha256);
 assert.equal((await json('/api/contracts/template-info',{arg:template.id})).paragraphs.find(row=>row.index===p.index&&row.part===p.part).text,change.after);
 const nextVersion=await json('/api/contracts/generate',{arg:'contract'});const generatedDoc=inspectDocx(Buffer.from(nextVersion.download.base64,'base64'));
 assert.equal(generatedDoc.paragraphs.find(row=>row.index===p.index&&row.part===p.part).text,change.after);
 assert.equal(inspectDocx(await dl(attachment.id)).paragraphs.find(row=>row.index===p.index&&row.part===p.part).text,p.text);
 assert.equal((await fetch(base+'/api/files/'+saved.fileId)).status,401);
 await save({id:'party',kind:'contact',name:'测试客户',role:'客户',email:'crew+invoice@example.com'});
 assert.equal((await json('/api/data')).records.find(r=>r.id==='party').email,'crew+invoice@example.com');
 const signed=new FormData();signed.append('file',new File([Buffer.from('%PDF-1.7\n%%EOF')],'签署原件.pdf',{type:'application/pdf'}));response=await fetch(base+'/api/contracts/signed?id=contract',{method:'POST',headers,body:signed});assert.equal(response.status,200);assert.equal((await response.json()).ok,true);snapshot=await json('/api/data');assert.equal(snapshot.records.filter(r=>r.eventType==='signed').length,1);assert.equal(snapshot.records.filter(r=>r.kind==='entry').length,1);
 }finally{if(child.exitCode===null&&child.signalCode===null){child.kill('SIGTERM');await once(child,'exit').catch(()=>{})}identity.closeAllConnections();await new Promise(r=>identity.close(r));fs.rmSync(temp,{recursive:true,force:true});}
});
