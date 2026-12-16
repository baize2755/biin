import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setImmediate as tick} from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createAssistantTasks} from '../cloud/assistant-tasks.mjs';
import {cloudSecretStorage} from '../cloud/secrets.mjs';
import {validatePlanResponse,plannerFormat,PLAN_SCHEMA_VERSION} from '../lib/plan-schema.mjs';
import {arkChat} from '../desktop/ark-chat.mjs';
const actor={source:'local',id:'one',username:'admin',roles:['admin']};
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'queue-fixture-'));
 t.after(()=>fs.rmSync(root,{force:true,recursive:true}));
 let time=Date.now();
 const jobs=[];
 const opts={root,safe:cloudSecretStorage(randomUUID()),clock:()=>time,run:(kind,input,owner,signal)=>new Promise((resolve,reject)=>{
  jobs.push({resolve,reject,kind,input,owner,signal});
  signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true})
 })};
 let service=createAssistantTasks(opts);
 const call=(action,id,options={})=>service.handle(actor,{action,id,...options});
 return {jobs,root,call,refs:()=>service.fileReferences(),detail:id=>call('detail',id),advance:()=>time+=8*86400000,
  other:()=>service.handle({...actor,id:'two'},{action:'list'}),
  restart(){service.shutdown();service=createAssistantTasks(opts)},
  start:(kind='planner')=>{
   const id=randomUUID(),recordId=randomUUID();
   const data=kind==='planner'?{kind,input:{mode:'draft',allowAI:true},draft:{newId:'private data'}}:
    {kind,input:{kind:'entry',recordId,fileId:randomUUID()},draft:{initial:{id:recordId,kind:'entry'}}};
   call('start',id,data);call('start',id,data);return id
  }}
}
test('任务按类型串行、跨类型并行，幂等且可取消，草稿与结果互不覆盖',async t=>{
 const q=fixture(t),a=q.start(),b=q.start(),c=q.start('receipt'),d=q.start('receipt');
 await tick();assert.equal(q.jobs.length,2);assert.equal(q.detail(b).status,'queued');
 q.call('draft',a,{draft:{memo:'手改内容'}});q.call('cancel',d);
 assert.equal(q.detail(d).status,'cancelled');
 q.jobs[0].resolve({source:'豆包'});await tick();
 assert.equal(q.detail(a).draft.memo,'手改内容');assert.equal(q.detail(a).status,'done');
 assert.equal(q.jobs.length,3);assert.equal(q.detail(b).status,'running');
 q.call('remove',b);assert(q.jobs[2].signal.aborted);await tick();
 assert.throws(()=>q.detail(b),{status:404});
 q.call('saved',null,{recordId:q.detail(c).input.recordId});await tick();
 assert.equal(q.jobs.length,3);assert.throws(()=>q.detail(c),{status:404});
});
test('落盘加密，账号隔离，重启不重复推理，七日过期清理',async t=>{
 const q=fixture(t),a=q.start(),b=q.start();
 await tick();
 assert(!fs.readFileSync(path.join(q.root,'assistant-tasks',a+'.task')).includes('private data'));
 assert(!('draft' in q.call('list').tasks[0]));assert.equal(q.other().tasks.length,0);
 q.jobs[0].resolve({source:'豆包',ok:1});await tick();
 q.restart();assert.equal(q.detail(a).result.ok,1);
 assert.equal(q.detail(b).status,'failed');assert.match(q.detail(b).error,/中断/);
 assert.equal(q.jobs.length,2);q.advance();assert.equal(q.call('list').tasks.length,0);
});
test('本地方案不冒充豆包，隐藏原始内部错误',async t=>{
 const q=fixture(t),a=q.start(),b=q.start();await tick();
 q.jobs[0].resolve({source:'本地规则',aiError:'请求超时'});await tick();
 assert.equal(q.detail(a).status,'failed');assert.equal(q.detail(a).error,'请求超时');
 assert.equal(q.detail(a).result.source,'本地规则');
 q.jobs[1].reject(Error('private secret'));await tick();assert.doesNotMatch(q.detail(b).error,/private/);
});
const wire={schemaVersion:PLAN_SCHEMA_VERSION,summary:'按天拍摄',steps:['拍摄'],gaps:[],orders:[
 {code:'P01',title:'跟拍',reason:'时间合适',scope:'活动跟拍一天',start:'2027-03-10',end:'2027-03-10',lines:[{id:'S01',qty:1}]}
]};
const ctx={start:'2027-03-09',end:'2027-03-13',partners:[{code:'P01',services:[{id:'S01',group:'S01',unitCents:340000}]}]};
test('方案格式与当前候选及服务报价强制核对，错误不映射到其他栏位',()=>{
 assert.equal(validatePlanResponse(wire,ctx),wire);
 for(const f of [x=>delete x.schemaVersion,x=>x.schemaVersion='V0',x=>x.gaps='',x=>x.orders[0].code='P02',x=>x.orders[0].lines[0].price=12,x=>x.orders[0].lines[0].qty='2',x=>x.orders[0].end='2027-03-14',x=>x.orders[0].lines[0].id='S02',x=>x.orders[0].lines.push(x.orders[0].lines[0])]){
  const bad=structuredClone(wire);f(bad);assert.throws(()=>validatePlanResponse(bad,ctx),{status:422})
 }
});
test('方舟仅在明确拒绝结构化参数时兼容同一 Plan 地址，禁止切换计费通道',async()=>{
 let n=0;
 const result=await arkChat({key:randomUUID(),messages:[{role:'user',content:'JSON'}],responseFormat:plannerFormat,fetcher:async(url,opts)=>{
  n++;assert.equal(url,'https://ark.cn-beijing.volces.com/api/plan/v3/chat/completions');
  const body=JSON.parse(opts.body);assert.equal(body.thinking.type,'disabled');
  if(n===1){assert.deepEqual(body.response_format,plannerFormat);return Response.json({error:{message:'unsupported format json_schema'}},{status:400})}
  assert.equal(body.response_format.type,'json_object');
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(wire)}}]})
 }});
 assert.equal(n,2);assert.deepEqual(JSON.parse(result.text),wire)
});

test('组合方案和票据草稿的引用在移除前受保护',async t=>{
 const q=fixture(t),a=q.start(),b=q.start('receipt');
 q.call('draft',a,{draft:{shared:[{id:'fileone'}],orders:[{files:[{id:'filetwo'}]}]}});
 const ids=q.refs().map(x=>x.fileId);
 assert.ok(ids.includes('fileone')&&ids.includes('filetwo')&&ids.includes(q.detail(b).input.fileId));
 q.call('remove',a);q.call('remove',b);assert.equal(q.refs().length,0);await tick()
});
