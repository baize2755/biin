import {test} from 'node:test';
import assert from 'node:assert/strict';
import {arkChat} from '../desktop/ark-chat.mjs';
import {manageWorkspaceAI,workspaceRequest,bindWorkspaceActor,initWorkspaceAI,askWorkspaceAI,dialogue,workspaceProjects} from '../cloud/workspace-ai.mjs';
import {cloudSecretStorage} from '../cloud/secrets.mjs';
import {workspaceAIStatus} from '../cloud/workspace-ai.mjs';
import {personalEnv,browserEnv} from '../tools/personal-env.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const key=crypto.randomBytes(24).toString('hex');
process.env.ARK_API_KEY=key;
const ok=(text='OK')=>Response.json({choices:[{finish_reason:'stop',message:{content:text}}]});
const check=fetcher=>manageWorkspaceAI({action:'test'},fetcher);
test('所有工作台模型请求只用 Plan，验证、文本与图片共用单一 Key',async()=>{
 let calls=0;
 const mock=async(url,o)=>{
  ++calls;
  assert.equal(url,'https://ark.cn-beijing.volces.com/api/plan/v3/chat/completions');
  assert.equal(o.method,'POST');assert.equal(o.redirect,'error');assert.equal(o.headers.Authorization,'Bearer '+key);
  const payload=JSON.parse(o.body);
  assert.equal(payload.model,'ark-code-latest');assert.equal(payload.stream,false);
  assert(!o.body.includes(key));
  if(calls===1)return ok();
  assert.equal(payload.messages.at(-1).content[1].image_url.url,'data:image/png;base64,AQID');
  return ok('{"value":42}');
 };
 const status=await check(mock);assert.equal(status.tested,true);assert.equal(status.configured,true);
 assert(!JSON.stringify(status).includes(key));
 const output=await askWorkspaceAI({system:'测试',text:'报价',images:[{mime:'image/png',bytes:Buffer.from([1,2,3])}],fetcher:mock});
 assert.equal(output.value,42);assert.equal(calls,2);
});
test('禁用按量路径，旧配置不可启用，浏览器无环境密钥',async()=>{
 let calls=0;
 await assert.rejects(arkChat({mode:'ark',key,model:'test',messages:[],fetcher:async()=>{calls++}}),{status:409});
 assert.equal(calls,0);
 assert.equal(browserEnv().ARK_API_KEY,undefined);
 const old=process.env.ARK_API_KEY;
 delete process.env.ARK_API_KEY;process.env.BAICE_ARK_KEY=key;process.env.BAICE_ARK_MODEL='example';
 try{assert(!workspaceAIStatus().configured)}finally{process.env.ARK_API_KEY=old;delete process.env.BAICE_ARK_KEY;delete process.env.BAICE_ARK_MODEL}
});
test('拒绝客户端路由、正文混入凭据与响应回显',async()=>{
 for(const body of [{action:'test',key},{action:'test',baseURL:'https://example.org'},{action:'save',key,model:'fake'}]){
  await assert.rejects(manageWorkspaceAI(body),{status:400});
 }
 await assert.rejects(dialogue({text:key}),{status:400});
 await assert.rejects(check(async()=>ok(key)),e=>e.status===422&&!e.message.includes(key));
});
test('401 不重试，不返回上游原文，区分账号问题和鉴权问题',async()=>{
 for(const code of ['AuthenticationError','InvalidAccountStatus']){
  let n=0;
  await assert.rejects(check(async()=>{n++;return Response.json({error:{code,message:key}},{status:401})}),
   e=>e.message.includes('401')&&!e.message.includes(key)&&e.message.includes(code==='AuthenticationError'?'鉴权':'账号'));
  assert.equal(n,1);
 }
});
test('429/503 短暂失败重试，上限 3 次；不跨通道',async()=>{
 let n=0;
 const fail=status=>Response.json({error:{message:'failed'}},{status,headers:{'retry-after':'0'}});
 const r=await check(async url=>{assert(url.includes('/api/plan/v3/'));n++;return n===3?ok():fail(n===1?429:503)});
 assert.equal(n,3);assert(r.tested);n=0;
 await assert.rejects(check(async()=>{n++;return fail(500)}),{status:502});assert.equal(n,3);
 n=0;await assert.rejects(check(async()=>{n++;return fail(429)}),{status:429});assert.equal(n,3);
});
test('超时与格式错误不重复消费，禁止并发提交',async()=>{
 let n=0;
 const t=setTimeout(()=>{},1000);
 try{
 await assert.rejects(arkChat({mode:'agent_plan',key,messages:[],timeout:20,fetcher:async(_u,o)=>{
  n++;return new Promise((_,reject)=>{o.signal.addEventListener('abort',()=>reject(Error('stop')),{once:true})})
 }}),{status:504});assert.equal(n,1);
 }finally{clearTimeout(t)}
 await assert.rejects(check(async()=>ok('unexpected')),{status:422});
 const first=check(async()=>ok());await assert.rejects(check(async()=>ok()),{status:429});await first;
});
test('.env 仅解析允许的键，不执行其他配置，多工作台不导入标准业务设置',async()=>{
 const d=fs.mkdtempSync(path.join(os.tmpdir(),'personal-check-'));
 fs.writeFileSync(path.join(d,'.env'),'ARK_API_KEY='+key+'\nNEVER_LOAD_THIS=other\nBAICE_ARK_KEY=test\nBAICE_ARK_MODEL=vision\n');
 try{
  delete process.env.ARK_API_KEY;
  assert.equal(await personalEnv(d,true),key);
  assert.equal(process.env.NEVER_LOAD_THIS,undefined);assert(!process.env.BAICE_ARK_KEY);
  assert.equal(process.env.ARK_API_KEY,undefined);
 }finally{process.env.ARK_API_KEY=key;fs.unlinkSync(path.join(d,'.env'));fs.rmdirSync(d)}
});

test('加密保存、失败保留旧连接、重启仍可用，不能跨用户或任务借用',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'plan-scope-'));
 const safe=cloudSecretStorage(crypto.randomBytes(32).toString('hex'));
 const verify=id=>id==='owner';
 const owner=fn=>workspaceRequest(()=>{bindWorkspaceActor({id:'owner',username:'admin',source:'local',roles:['admin']});return fn()});
 delete process.env.ARK_API_KEY;initWorkspaceAI(dir,safe,verify);
 await owner(async()=>{
  assert.equal(workspaceAIStatus().configured,false);
  const status=await manageWorkspaceAI({action:'save',key},async()=>ok());
  assert(status.configured);assert(!JSON.stringify(status).includes(key));
  assert(!fs.readFileSync(path.join(dir,'workspace-plan.json'),'utf8').includes(key));
  await assert.rejects(manageWorkspaceAI({action:'save',key:key+'2'},async()=>Response.json({error:{message:'not authorized'}},{status:401})),/401/);
 });
 initWorkspaceAI(dir,safe,verify);
 await owner(async()=>{
  assert(workspaceAIStatus().configured);
  await check(async(url,opts)=>{assert.equal(opts.headers.Authorization,'Bearer '+key);return ok()});
  assert.throws(()=>workspaceProjects().runAsOwner('outsider',()=>{}),{status:403});
 });
 await workspaceRequest(async()=>{
  bindWorkspaceActor({id:'other',username:'worker',roles:['admin'],source:'local'});
  assert.equal(workspaceAIStatus().configured,false);
  await assert.rejects(check(async()=>ok()),{status:403});
  await assert.rejects(manageWorkspaceAI({action:'clear',confirmed:true}),{status:403});
 });
 await owner(async()=>{await manageWorkspaceAI({action:'clear',confirmed:true});assert(!workspaceAIStatus().configured)});
 fs.unlinkSync(path.join(dir,'workspace-plan.json'));fs.rmdirSync(dir);
});
