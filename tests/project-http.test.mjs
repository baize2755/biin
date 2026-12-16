import {test} from 'node:test';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import {once} from 'node:events';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import http from 'node:http';
test('project HTTP inherits authorization, CSRF, same-origin policy and immutable confirmed versions',async()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'project-http-'));let modelCalls=0;const ai=http.createServer(async(req,res)=>{const token=req.headers.authorization==='Bearer test-project-admin',cookie=req.headers.cookie==='session=test';let body='';for await(const b of req)body+=b;res.setHeader('content-type','application/json');if(!token&&!cookie){res.writeHead(401);return res.end('{"error":"unauthorized"}');}if(cookie&&req.method==='POST'&&req.headers['x-csrf-token']!=='test-csrf'){res.writeHead(403);return res.end('{"error":"csrf"}');}if(req.url.endsWith('/project-status'))return res.end(JSON.stringify({configured:true,required_provider:'doubao',source:'xiaobai',budgeted:true,connection_id:'test-only'}));if(req.url.endsWith('/projects')){modelCalls++;const b=JSON.parse(body);assert.equal(b.documentType,'timeline');assert.equal(b.images[0].mime,'image/png');return res.end(JSON.stringify({provider:'doubao',source:'xiaobai',model:'doubao-test-only',result:{tasks:[{title:'拍摄',phase:'shoot',startDate:'2026-11-27',endDate:'2026-11-28',source:'Test-only page'}]}}));}res.end(JSON.stringify({id:'test-admin',role:'admin'}));});ai.listen(0,'127.0.0.1');await once(ai,'listening');const child=spawn(process.execPath,['cloud/server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,LEDGER_DATA_DIR:dir,LEDGER_BRIDGE_TOKEN:'t'.repeat(48),AI_INTERNAL_URL:'http://127.0.0.1:'+ai.address().port,LEDGER_PORT:'0'},stdio:['ignore','pipe','pipe']});let stderr='';child.stderr.on('data',b=>stderr+=b);try{const port=await new Promise((resolve,reject)=>{let ready='';const timer=setTimeout(()=>reject(Error(stderr)),8000);child.stdout.on('data',b=>{ready+=b;const m=ready.match(/port=(\d+)/);if(m){clearTimeout(timer);resolve(Number(m[1]));}});});const base='http://127.0.0.1:'+port,headers={'Authorization':'Bearer test-project-admin','Content-Type':'application/json'};const post=async(route,b,h=headers)=>{const r=await fetch(base+route,{method:'POST',headers:h,body:JSON.stringify(b)});return {status:r.status,body:await r.json()};};assert.equal((await fetch(base+'/api/projects/status')).status,401);assert.equal((await post('/api/projects/command',{}, {...headers,Origin:'https://attacker.example'})).status,403);assert.equal((await post('/api/projects/command',{}, {'Cookie':'session=test','Content-Type':'application/json'})).status,403);let saved=await post('/api/data',{revision:0,ops:[{action:'save',record:{id:'p',kind:'project',code:'pending',name:'测试项目',budget:0,contract:0,rate:6,status:'制作中'}}]});assert.equal(saved.status,200);const f=new FormData();f.append('file',new File([Buffer.from('89504e470d0a1a0aTEST','hex')],'test.png',{type:'image/png'}));const upload=await(await fetch(base+'/api/files',{method:'POST',headers:{Authorization:headers.Authorization},body:f})).json();const draft=await post('/api/projects/recognize',{projectId:'p',fileId:upload.id,documentType:'timeline'});assert.equal(draft.status,200,JSON.stringify(draft.body));let overview=await fetch(base+'/api/projects/overview?projectId=p',{headers}).then(r=>r.json());assert.equal(overview.plan.tasks.length,0);const b={importId:draft.body.importId,revision:overview.revision,confirmed:true};const result=await post('/api/projects/confirm',b);assert.equal(result.status,200,JSON.stringify(result.body));assert.equal(result.body.plan.tasks[0].title,'拍摄');assert.equal((await post('/api/projects/confirm',b)).body.alreadyApplied,true);assert.equal((await post('/api/data',{revision:result.body.revision,ops:[{action:'save',record:{...result.body.documents[0],title:'overwrite'}}]})).status,400);assert.equal(modelCalls,1);}finally{child.kill('SIGTERM');await once(child,'exit');await new Promise(r=>ai.close(r));fs.rmSync(dir,{recursive:true,force:true});}});

test('multipart upload queues cloud recognition before model completes and accepts review from another connection', {timeout:12000}, async () => {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'project-job-http-'));
 const secret='bridge-test-'.repeat(4);
 let releaseModel;
 const modelGate=new Promise(resolve=>{releaseModel=resolve;});
 let modelCalls=0;
 const ai=http.createServer(async(req,res)=>{
   const isWorker=req.headers['x-ledger-bridge']===secret;
   res.setHeader('content-type','application/json');
   if(req.url.endsWith('/auth')){
     const actor=req.headers.authorization?.split(' ')[1];
     if(!['owner','another'].includes(actor)){res.statusCode=401;return res.end('{}');}
     return res.end(JSON.stringify({id:actor,role:'admin'}));
   }
   if(!isWorker||req.headers.authorization||req.headers.cookie){res.statusCode=403;return res.end('{}');}
   if(req.url.endsWith('/project-status'))return res.end(JSON.stringify({
     configured:true,required_provider:'doubao',source:'xiaobai',budgeted:true,connection_id:'test'
   }));
   if(req.url.endsWith('/projects')){
     let text='';for await(const chunk of req)text+=chunk;
     const request=JSON.parse(text);
     if(request.documentType!=='timeline'||!request.images.length){res.statusCode=400;return res.end('{}');}
     modelCalls++;
     await modelGate;
     return res.end(JSON.stringify({provider:'doubao',source:'xiaobai',model:'test-doubao',result:{
       warnings:'计划日期待核对',tasks:[{title:'开拍',phase:'shoot',startDate:'2026-11-27',endDate:'2026-11-28'}]
     }}));
   }
   res.statusCode=404;res.end('{}');
 });
 ai.listen(0,'127.0.0.1');await once(ai,'listening');
 const child=spawn(process.execPath,['cloud/server.mjs'],{
   cwd:new URL('..',import.meta.url),
   env:{...process.env,LEDGER_DATA_DIR:dir,LEDGER_BRIDGE_TOKEN:secret,LEDGER_PORT:'0',
     AI_INTERNAL_URL:'http://127.0.0.1:'+ai.address().port},stdio:['ignore','pipe','pipe']
 });
 let diagnostics='';
 child.stderr.on('data',chunk=>{diagnostics+=chunk;});
 try {
   const port=await new Promise((resolve,reject)=>{
     let output='';
     const timer=setTimeout(()=>reject(Error(diagnostics||'server did not start')),5000);
     child.stdout.on('data',chunk=>{
       output+=chunk;
       const ready=output.match(/port=(\d+)/);
       if(ready){clearTimeout(timer);resolve(Number(ready[1]));}
     });
   });
   const base='http://127.0.0.1:'+port;
   const req=(route,opts={})=>fetch(base+route,{
     ...opts,signal:AbortSignal.timeout(3000),headers:{Authorization:'Bearer owner',...opts.headers}
   });
   const post=(route,body)=>req(route,{
     method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
   });
   const seeded=await post('/api/data',{revision:0,ops:[{action:'save',record:{
     id:'p',kind:'project',code:'pending',name:'队列测试',contract:0,budget:0,rate:6,status:'制作中'
   }}]});
   assert.equal(seeded.status,200);
   const form=new FormData();
   form.append('file',new File([Buffer.from('89504e470d0a1a0a','hex')],'制片排期.png',{type:'image/png'}));
   const uploaded=await req('/api/projects/jobs?projectId=p&documentType=timeline',{method:'POST',body:form});
   const {job,file}=await uploaded.json();
   assert.equal(uploaded.status,202);
   assert.equal(job.fileId,file.id);
   assert.equal(job.state,'queued');
   const repeat=await post('/api/projects/jobs',{projectId:'p',fileId:file.id,documentType:'timeline'}).then(r=>r.json());
   assert.equal(repeat.job.id,job.id);
   const other=await req('/api/projects/jobs?projectId=p',{headers:{Authorization:'Bearer another'}}).then(r=>r.json());
   assert.deepEqual(other.jobs,[]);
   const current=await req('/api/projects/overview?projectId=p&compact=1').then(r=>r.json());
   assert.equal(current.plan.tasks.length,0);
   releaseModel();
   let ready;
   for(let attempt=0;attempt<60;attempt++){
     const result=await req('/api/projects/jobs?projectId=p',{headers:{Connection:'close'}}).then(r=>r.json());
     if(result.jobs[0]?.state==='ready'){ready=result.jobs[0];break;}
     assert.notEqual(result.jobs[0]?.state,'failed',JSON.stringify(result.jobs));
     await new Promise(resolve=>setTimeout(resolve,30));
   }
   assert.equal(ready?.completed,1);
   assert.equal(modelCalls,1);
   const preview=await req('/api/projects/preview?compact=1&importId='+job.id).then(r=>r.json());
   assert.equal(preview.editable.tasks[0].title,'开拍');
   assert.ok(preview.reconciliation.warnings.includes('计划日期待核对'));
   assert.equal(preview.payload,undefined);
   const confirmation=await post('/api/projects/confirm',{importId:job.id,revision:preview.revision,confirmed:true,compact:true});
   const saved=await confirmation.json();
   assert.equal(confirmation.status,200,JSON.stringify(saved));
   assert.equal(saved.plan.tasks[0].title,'开拍');
   assert.equal(saved.documents[0].payload,undefined);
   const detail=await req('/api/projects/document?projectId=p&documentId='+saved.documents[0].id).then(r=>r.json());
   assert.equal(detail.payload.tasks[0].startDate,'2026-11-27');
   assert.deepEqual(await req('/api/projects/jobs?projectId=p').then(r=>r.json()),{jobs:[]});
 } finally {
   releaseModel();
   child.kill('SIGTERM');await once(child,'exit');
   await new Promise(resolve=>ai.close(resolve));
   fs.rmSync(dir,{recursive:true,force:true});
 }
});
