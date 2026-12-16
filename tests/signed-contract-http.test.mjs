import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import {COMPANY,invoiceAvailableCents} from '../lib/contracts.mjs';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64');

test('signed uploads queue verification, update pending contracts only with both parties, and keep linked invoice evidence', {timeout:15000},async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'filmledger-signed-http-'));
 const bridge='test-bridge-'.repeat(6);
 const marks=[
  {party:'甲方',partyName:'测试客户有限公司',kind:'seal',visibility:'clear',location:'signature_block',evidence:'甲方签署栏内的圆章'},
  {party:'乙方',partyName:COMPANY.name,kind:'seal',visibility:'clear',location:'signature_block',evidence:'乙方签署栏内的圆章'}
 ];
 let oneParty=false, unblock;
 let modelGate=Promise.resolve();
 const ai=http.createServer(async(req,res)=>{
  const reply=(value,status=200)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(value));};
  if(req.url.endsWith('/auth'))return req.headers.authorization==='Bearer signed-test-owner'?reply({id:'owner',role:'admin'}):reply({},401);
  if(req.headers['x-ledger-bridge']!==bridge)return reply({},401);
  if(req.url.endsWith('/project-status'))return reply({configured:true,required_provider:'doubao',connection_id:'test'});
  let text='';for await(const chunk of req)text+=chunk;
  const body=JSON.parse(text);
  if(body.documentType!=='signature'||body.images.length!==1||body.schemaVersion!==2)return reply({error:'signature schema mismatch'},400);
  await modelGate;
  return reply({provider:'doubao',source:'xiaobai',model:'test-doubao',result:{marks:oneParty?marks.slice(0,1):marks}});
 });
 ai.listen(0,'127.0.0.1');await once(ai,'listening');
 const child=spawn(process.execPath,['cloud/server.mjs'],{
  cwd:new URL('..',import.meta.url),env:{...process.env,LEDGER_DATA_DIR:dir,LEDGER_BRIDGE_TOKEN:bridge,LEDGER_PORT:'0',
  AI_INTERNAL_URL:'http://127.0.0.1:'+ai.address().port},stdio:['ignore','pipe','pipe']
 });
 let stderr='';child.stderr.on('data',chunk=>{stderr+=chunk;});
 try{
  const port=await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error(stderr||'server not ready')),5000);
   let stdout='';child.stdout.on('data',chunk=>{stdout+=chunk;const match=stdout.match(/port=(\d+)/);
    if(match){clearTimeout(timer);resolve(Number(match[1]));}});
  });
  const req=async(route,opts={})=>{
   const result=await fetch('http://127.0.0.1:'+port+route,{...opts,
    headers:{Authorization:'Bearer signed-test-owner',...opts.headers}});
   const body=await result.json();assert.ok(result.ok,JSON.stringify(body));return body;
  };
  const json=(route,value)=>req(route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)});
  const save=(revision,...records)=>json('/api/data',{revision,ops:records.map(record=>({action:'save',record}))});
  const p={id:'p',kind:'project',code:'P001',name:'签章联调',budget:0,contract:1000,rate:6,status:'制作中'};
  const contact={id:'customer',kind:'contact',name:'测试客户有限公司',role:'客户'};
  const first={id:randomUUID(),kind:'contract',projectId:p.id,contactId:contact.id,name:'测试合同一',code:'C1',amount:1000,role:'乙方',status:'待签署'};
  const second={...first,id:randomUUID(),name:'测试合同二',code:'C2'};
  const third={...first,id:randomUUID(),name:'测试合同三',code:'C3'};
  await save(0,p,contact,first,second,third);
  const upload=async id=>{
   const form=new FormData();form.append('file',new File([png],'签署页.png',{type:'image/png'}));
   return req('/api/contracts/signed?id='+id,{method:'POST',body:form});
  };
  const ready=async(id,jobId)=>{
   for(let attempt=0;attempt<80;attempt++){
    const {jobs}=await req('/api/contracts/signature-jobs?contractId='+id);
    const job=jobs.find(row=>row.id===jobId);
    assert.notEqual(job?.state,'failed',job?.error);
    if(job?.state==='ready')return job;
    await wait(25);
   }
   assert.fail('签章核验未结束');
  };
  const submitted=await upload(first.id);
  assert.equal(submitted.signatureJob.state,'queued');
  const verified=await ready(first.id,submitted.signatureJob.id);
  assert.equal(verified.verification.statusUpdated,true);
  assert.deepEqual(verified.verification.matched,['甲方','乙方']);
  let snap=await req('/api/data');
  const signed=snap.records.find(row=>row.id===first.id);
  assert.equal(signed.status,'已签署');
  assert.equal(signed.signDate,undefined);
  assert.deepEqual((await req('/api/projects/jobs?projectId=p')).jobs,[]);

  oneParty=true;
  const partial=await upload(second.id);
  assert.equal((await ready(second.id,partial.signatureJob.id)).verification.verified,false);
  snap=await req('/api/data');
  assert.equal(snap.records.find(row=>row.id===second.id).status,'待签署');

  oneParty=false;
  modelGate=new Promise(resolve=>{unblock=resolve;});
  const racing=await upload(third.id);
  snap=await req('/api/data');
  await save(snap.revision,{...snap.records.find(row=>row.id===third.id),status:'履约中'});
  unblock();
  assert.equal((await ready(third.id,racing.signatureJob.id)).verification.statusUpdated,false);
  snap=await req('/api/data');
  assert.equal(snap.records.find(row=>row.id===third.id).status,'履约中');

  const form=new FormData();form.append('file',new File([png],'入账凭证.png',{type:'image/png'}));
  const attachment=await req('/api/files',{method:'POST',body:form});
  const invoice={id:'invoice',kind:'entry',projectId:'p',contactId:'customer',date:'2026-11-11',doc:'R001',
   type:'sale_bank',amount:100,rate:6,invoice:'000012345678',attachments:[attachment]};
  await save(snap.revision,invoice);
  snap=await req('/api/data');
  const event={id:'invoice-allocation',kind:'contractEvent',eventType:'invoice',contractId:second.id,
   date:invoice.date,number:invoice.invoice,amount:'35.50',color:'蓝字',status:'有效',invoiceEntryId:invoice.id};
  await save(snap.revision,event);
  snap=await req('/api/data');
  assert.equal(invoiceAvailableCents(invoice,snap.records),6450);
  const linked={...event,id:'invoice-balance',contractId:first.id,amount:'64.50',attachments:[]};
  await save(snap.revision,linked);
  snap=await req('/api/data');
  assert.equal(snap.records.find(row=>row.id===linked.id).attachments[0].id,attachment.id);
  assert.equal(snap.records.filter(row=>row.kind==='entry').length,1);
 }finally{
  unblock?.();
  child.kill('SIGTERM');await once(child,'exit');
  await new Promise(resolve=>ai.close(resolve));
  fs.rmSync(dir,{recursive:true,force:true});
 }
});
