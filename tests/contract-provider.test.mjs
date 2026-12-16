import test from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {createContractProvider,cloudContractAI} from '../cloud/contract-provider.mjs';
import {AISettings} from '../desktop/doubao.mjs';import {cloudSecretStorage} from '../cloud/secrets.mjs';
const info={paragraphs:[{part:'word/document.xml',index:0,text:'甲方：{{公司}}'}]},state={configured:true,model:'existing-text-model',mode:'agent_plan',source:'xiaobai',budgeted:true,connection_id:'test'};
test('合同桥只转发账号认证与CSRF，不向小柏索取或复制模型Key',async()=>{
 const calls=[],bridge=createContractProvider('http://internal-ai',{fetchImpl:async(url,init)=>{calls.push({url,init});return Response.json(url.endsWith('contract-status')?state:{result:{fields:[]}});}});
 const headers={authorization:'Bearer paired-actor',cookie:'session=controlled','x-csrf-token':'nonce','x-model-key':'must-not-forward'};
 assert.deepEqual(await bridge.status(headers),state);await bridge.analyze(info,headers);
 assert.equal(calls[1].init.headers.Authorization,'Bearer paired-actor');assert.equal(calls[1].init.headers.Cookie,headers.cookie);assert.equal(calls[1].init.headers['X-CSRF-Token'],'nonce');assert.equal(calls[1].init.headers['x-model-key'],undefined);
 assert.deepEqual(JSON.parse(calls[1].init.body),info);assert.ok(calls[1].url.endsWith('/api/integrations/ledger/contracts'));
});
test('没有独立合同Key时默认复用小柏，逐字校验返回字段，不创建本地凭据文件',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'contract-shared-'));
 try{const local=new AISettings(root,cloudSecretStorage('test-bridge-token'.repeat(3)));let calls=0;const api={status:async()=>state,analyze:async()=>{calls++;return {result:{fields:[{paragraph:0,original:'{{公司}}',binding:'partyA.name',label:'甲方'}]},model:state.model};}};
 const ai=cloudContractAI(local,api);assert.equal((await ai.status()).managed,true);const r=await ai.fields(info);assert.equal(calls,1);assert.equal(r.fields.length,1);assert.equal(r.fields[0].start,3);assert.equal(r.fields[0].binding,'partyA.name');assert.equal(r.source,'xiaobai');assert.equal(fs.existsSync(local.file),false);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('统一配置检查只读取状态，不调用付费模型',async()=>{
 let called=0;const local={file:'/does-not-exist-contract-fixture'},api={status:async()=>state,analyze:async()=>{called++;}};
 const result=await cloudContractAI(local,api).test();assert.equal(result.checked,'configuration');assert.equal(called,0);
 await assert.rejects(()=>cloudContractAI(local,{status:async()=>({...state,configured:false})}).test(),/小柏尚未配置/);
});
test('已有独立合同配置原样沿用，不静默切换凭据或覆盖加密文件',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'contract-existing-'));
 try{const local=new AISettings(root,cloudSecretStorage('test-bridge-token'.repeat(3)));local.save({mode:'ark',model:'legacy-model',key:'test-only-existing-key'});const before=fs.readFileSync(local.file);let remote=0,localCalled=0;local.fields=async()=>{localCalled++;return {model:'legacy-model'};};local.test=async()=>({ok:true,model:'legacy-model'});
 const ai=cloudContractAI(local,{status:async()=>{remote++;return state;},analyze:async()=>{remote++;}});
 assert.equal((await ai.status()).source,'legacy');assert.equal((await ai.fields(info)).model,'legacy-model');assert.equal((await ai.test()).ok,true);assert.equal(localCalled,1);assert.equal(remote,0);assert.deepEqual(fs.readFileSync(local.file),before);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('独立凭据无法解密时保持明确错误，不回退到另一份付费Key',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'contract-bad-secret-'));
 try{const local=new AISettings(root,cloudSecretStorage('test-bridge-token'.repeat(3)));fs.writeFileSync(local.file,'{"encrypted":"bad","mode":"ark","model":"existing"}');let remote=0;const ai=cloudContractAI(local,{status:async()=>{remote++;},analyze:async()=>{remote++;}});
 assert.equal((await ai.status()).configured,false);await assert.rejects(()=>ai.fields(info),/无法解密/);assert.equal(remote,0);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('模型返回的虚构合同字段不能进入可填写模板',async()=>{
 const ai=cloudContractAI({file:'/missing-contract-credential'}, {analyze:async()=>({result:{fields:[{paragraph:0,original:'合同里没有这个名字'}]}})});await assert.rejects(()=>ai.fields(info),/逐字对应/);
});
test('模型配置、预算与账号错误按类型返回，超时不自动重试',async()=>{
 for(const code of [401,403,409,429]){let calls=0;const api=createContractProvider('http://ai',{fetchImpl:async()=>{calls++;return Response.json({error:'controlled-error'},{status:code});}});await assert.rejects(()=>api.analyze(info,{}),e=>e.status===code);assert.equal(calls,1);}
 let calls=0;const api=createContractProvider('http://ai',{fetchImpl:async()=>{calls++;throw Error('timeout');}});await assert.rejects(()=>api.analyze(info),e=>e.status===503);assert.equal(calls,1);
});
test('旧小柏接口不支持合同时提示完整升级，不显示已连接',async()=>{
 const api=createContractProvider('http://ai',{fetchImpl:async()=>Response.json({configured:true,model:'not-supported'})});await assert.rejects(()=>api.status({}),e=>e.status===409&&e.message.includes('完整升级包'));
});
