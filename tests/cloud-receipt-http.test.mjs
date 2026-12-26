import {VERSION} from '../lib/ledger.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
test('实际云端HTTP继承账号认证与同源检查，识别失败保留附件且不写账',async()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'ledger-http-'));
 const identity=http.createServer((req,res)=>{const ok=req.headers.authorization==='Bearer test-admin'||req.headers.cookie==='session=test';res.writeHead(ok?200:401,{'Content-Type':'application/json'});res.end(JSON.stringify(ok?(req.url.endsWith('receipt-status')?{configured:false,model:'vision-test',connection_id:'test-only'}:{id:'admin',role:'admin'}):{error:'unauthorized'}));});
 identity.listen(0,'127.0.0.1');await once(identity,'listening');
 const child=spawn(process.execPath,['cloud/server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,LEDGER_DATA_DIR:temp,LEDGER_BRIDGE_TOKEN:'t'.repeat(48),AI_INTERNAL_URL:'http://127.0.0.1:'+identity.address().port,LEDGER_PORT:'0'},stdio:['ignore','pipe','pipe']});
 let stderr='';child.stderr.on('data',b=>stderr+=b);let ready='';
 try{
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('cloud start timeout '+stderr)),8000);child.on('exit',()=>{clearTimeout(timer);reject(Error(stderr))});child.stdout.on('data',b=>{ready+=b;if(ready.includes('ready')){clearTimeout(timer);resolve();}})});
  // Discover the ephemeral port inside the process through its startup message.
  const port=Number(ready.match(/port=(\d+)/)?.[1]);assert.ok(port>0);
  const base='http://127.0.0.1:'+port,headers={Authorization:'Bearer test-admin'};
  assert.equal((await fetch(base+'/health').then(r=>r.json())).version,VERSION);
  assert.equal((await fetch(base+'/api/receipts/status')).status,401);
  assert.equal((await fetch(base+'/api/receipts/recognize',{method:'POST',headers:{...headers,Origin:'https://other.example','Content-Type':'application/json'},body:'{}'})).status,403);
  const status=await fetch(base+'/api/receipts/status',{headers}).then(r=>r.json());assert.equal(status.configured,false);assert.equal(status.key,undefined);
  const form=new FormData();form.append('file',new File([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==','base64')],'票据.png',{type:'image/png'}));
  const upload=await fetch(base+'/api/files',{method:'POST',headers,body:form});assert.equal(upload.status,200);const attachment=await upload.json();
  const preview=base+'/api/files/'+attachment.id+'/thumbnail';
  assert.equal((await fetch(preview)).status,401);
  const thumb=await fetch(preview,{headers});
  assert.equal(thumb.status,200);
  assert.match(thumb.headers.get('cache-control'),/no-store/);
  assert.equal((await thumb.json()).mime,'image/jpeg');
  const recognize=await fetch(base+'/api/receipts/recognize',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({kind:'entry',fileId:attachment.id})});assert.equal(recognize.status,409);
  const download=await fetch(base+'/api/files/'+attachment.id,{headers});assert.equal(download.status,200);assert.equal(download.headers.get('Content-Type'),'image/png');assert.equal((await download.arrayBuffer()).byteLength,attachment.size);
  assert.equal((await fetch(base+'/api/info',{headers}).then(r=>r.json())).records,0);
  assert.equal((await fetch(base+'/api/receipts/status',{headers:{Cookie:'session=test'}})).status,200);
 }finally{if(child.exitCode===null&&child.signalCode===null){child.kill('SIGTERM');await once(child,'exit').catch(()=>{});}await new Promise(r=>identity.close(r));fs.rmSync(temp,{recursive:true,force:true});}
});
