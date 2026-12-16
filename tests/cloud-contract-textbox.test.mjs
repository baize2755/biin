import test from 'node:test';import assert from 'node:assert/strict';
import http from 'node:http';import {spawn} from 'node:child_process';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {once} from 'node:events';
import {writeZip,sha256} from '../desktop/archive.mjs';
import {inspectDocx,unzipBytes} from '../desktop/docx.mjs';

test('真实云端HTTP：含文本框合同上传、字段检查、原件下载、保存及填写版生成完整通过',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'filmledger-cloud-contract-')),token='controlled-test-bearer';
 const auth=http.createServer(async(req,res)=>{res.setHeader('Content-Type','application/json');if(req.headers.authorization!=='Bearer '+token){res.statusCode=401;return res.end('{"error":"not authorized"}');}if(req.url==='/api/integrations/ledger/contract-status')return res.end(JSON.stringify({configured:true,model:'shared-test-model',source:'xiaobai',budgeted:true}));if(req.url==='/api/integrations/ledger/contracts'){let data='';for await(const c of req)data+=c;const p=JSON.parse(data).paragraphs.find(p=>p.text.includes('{{客户}}'));return res.end(JSON.stringify({result:{fields:[{part:p.part,paragraph:p.index,original:'{{客户}}',label:'甲方',binding:'partyA.name'}]},model:'shared-test-model'}));}if(req.url!=='/api/integrations/ledger/auth'){res.statusCode=404;return res.end('{}');}res.end('{"id":"local-test","role":"companion"}');});
 auth.listen(0,'127.0.0.1');await once(auth,'listening');
 const child=spawn(process.execPath,['cloud/server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,LEDGER_DATA_DIR:root,LEDGER_BRIDGE_TOKEN:'controlled-test-bridge-'.repeat(3),LEDGER_HOST:'127.0.0.1',LEDGER_PORT:'0',AI_INTERNAL_URL:'http://127.0.0.1:'+auth.address().port},stdio:['ignore','pipe','pipe']});
 let log='';child.stderr.on('data',b=>{log+=b;});
 try{
  const port=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('cloud start timeout '+log)),15000);child.on('exit',c=>{clearTimeout(timer);reject(Error('cloud exit '+c+' '+log));});child.stdout.on('data',b=>{const m=String(b).match(/port=(\d+)/);if(m){clearTimeout(timer);resolve(m[1]);}});});
  const origin='http://127.0.0.1:'+port,post=async(route,data)=>{const r=await fetch(origin+route,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(data)});const b=await r.json();assert.ok(r.ok,JSON.stringify(b));return b;};
  const paragraph=t=>'<w:p><w:r><w:t>'+t+'</w:t></w:r></w:p>',text=paragraph('甲方：{{客户}}');
  const xml=`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><w:body><w:p><w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wps:wsp><wps:txbx><w:txbxContent>${text}</w:txbxContent></wps:txbx></wps:wsp></w:drawing></mc:Choice><mc:Fallback><w:pict><v:shape><v:textbox><w:txbxContent>${text}</w:txbxContent></v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>${paragraph('合同条款保留')}</w:body></w:document>`;
  const source=path.join(root,'fixture.docx');writeZip(source,[{name:'[Content_Types].xml',bytes:Buffer.from('<Types/>')},{name:'word/document.xml',bytes:Buffer.from(xml)}]);const bytes=fs.readFileSync(source);
  const form=new FormData();form.set('file',new File([bytes],'文本框合同.docx',{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}));
  const unauthorized=await fetch(origin+'/api/contracts/upload-template',{method:'POST',body:form});assert.equal(unauthorized.status,401);
  const response=await fetch(origin+'/api/contracts/upload-template',{method:'POST',headers:{Authorization:'Bearer '+token},body:form}),uploaded=await response.json();assert.equal(response.status,200,JSON.stringify(uploaded));
  assert.equal(uploaded.record.fields.length,1);assert.equal(uploaded.record.sha256,sha256(bytes));assert.equal(uploaded.info.paragraphs.filter(p=>p.text==='甲方：{{客户}}').length,1);
  const status=await post('/api/contracts/ai-status',{});assert.equal(status.managed,true);assert.equal(status.source,'xiaobai');
  const recognized=await post('/api/contracts/analyze',{arg:{fileId:uploaded.record.fileId,sha256:uploaded.record.sha256}});assert.equal(recognized.fields[0].binding,'partyA.name');assert.equal(recognized.model,'shared-test-model');
  await post('/api/contracts/check-fields',{arg:{fileId:uploaded.record.fileId,sha256:uploaded.record.sha256,fields:uploaded.record.fields}});
  const download=await fetch(origin+'/api/files/'+uploaded.record.fileId,{headers:{Authorization:'Bearer '+token}});assert.equal(download.status,200);assert.equal(sha256(Buffer.from(await download.arrayBuffer())),sha256(bytes));
  const current=async()=>{const r=await fetch(origin+'/api/data',{headers:{Authorization:'Bearer '+token}});assert.ok(r.ok);return r.json();};
  const contact={id:'party-test',kind:'contact',name:'测试客户'},project={id:'project-test',kind:'project',name:'测试项目',code:'P001',contract:1000,budget:0,rate:6};
  const contract={id:'contract-test',kind:'contract',code:'HT-TEST',name:'文本框合同',role:'乙方',status:'草稿',contactId:contact.id,projectId:project.id,templateId:uploaded.record.id,amount:1000,milestones:[],values:{[uploaded.record.fields[0].id]:'测试甲测试公司'}};
  const snapshot=await current();await post('/api/data',{revision:snapshot.revision,ops:[uploaded.record,contact,project,contract].map(record=>({action:'save',record}))});
  const result=await post('/api/contracts/generate',{arg:contract.id});assert.equal(result.changed,1);assert.equal(result.archived,true);
  const filled=Buffer.from(result.download.base64,'base64'),parts=unzipBytes(filled);assert.equal((parts.get('word/document.xml').toString().match(/测试甲测试公司/g)||[]).length,2);assert.ok(inspectDocx(filled).paragraphs.some(p=>p.text==='甲方：测试甲测试公司'));
  assert.ok(inspectDocx(filled).paragraphs.some(p=>p.text==='合同条款保留'));
  const after=await current();assert.equal(after.records.filter(r=>r.kind==='contractEvent'&&r.eventType==='version').length,1);assert.equal(after.records.filter(r=>r.kind==='entry').length,0);
 }finally{child.kill('SIGTERM');if(child.exitCode===null)await once(child,'exit');await new Promise(resolve=>auth.close(resolve));fs.rmSync(root,{recursive:true,force:true});}
});
