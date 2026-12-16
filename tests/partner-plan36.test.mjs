import test from 'node:test';
import assert from 'node:assert/strict';
import {planProject} from '../cloud/project-planner.mjs';
import {assignmentFormat,normalizeAssignments,ASSIGNMENT_VERSION,rejectDuplicateKeys} from '../lib/partner-plan.mjs';
const actor={source:'local',roles:['admin']};
const start='2027-01-21',end='2027-01-25';
const body={name:'夏日气泡水品牌片',categoryId:'tvc',start,end,capCents:0,codes:['121212','131313'],code:'111111',origin:'http://127.0.0.1:9000',allowAI:true};
const members=body.codes.map((code,index)=>({code,version:3,available:true,name:index?'北双':'春野视觉',services:[
 {id:index?'camera':'animation',name:index?'现场摄影':'三维动画',unit:'天',priceCents:(index+1)*150000,scope:'完成指定工作'}
]}));
const run=(ask,extra={})=>planProject({actor,body,ask,opc:{handle:async()=>({members,me:{code:body.code},connected:true,origin:body.origin})},...extra});
const item=code=>({title:'执行委托',reason:'能力匹配',scope:'按期交付',start,end,lines:[{id:code+'-S01',qty:1}]});
const ok=()=>({schemaVersion:ASSIGNMENT_VERSION,summary:'制作方案',steps:['拍摄'],gaps:[],assignments:{P02:[item('P02')],P01:[item('P01')]}});
test('夏日气泡水 · 按选中伙伴建独立字段，响应倒序也按所属伙伴绑定，价格在本地重算',async()=>{
 const result=await run(async ({text,responseFormat})=>{
  const ctx=JSON.parse(text);assert.deepEqual(assignmentFormat(ctx),responseFormat);
  assert.doesNotMatch(text,/春野视觉|北双|121212|131313/);
  const shape=responseFormat.json_schema.schema.properties.assignments;
  assert.deepEqual(shape.required,['P01','P02']);
  assert.deepEqual(shape.properties.P02.items.properties.lines.items.properties.id.enum,['P02-S01']);
  assert(!Object.hasOwn(shape.properties.P01.items.properties,'code'));
  return ok()
 });
 assert.equal(result.source,'豆包');assert.equal(result.amountCents,450000);
 assert.deepEqual(result.orders.map(x=>[x.code,x.lines[0].id]),[['121212','animation'],['131313','camera']]);
});
test('重复伙伴或串用服务时仅自动重整一次，不沿用错配结果',async()=>{
 for(const wrong of [x=>x.assignments.P02.push(item('P02')),x=>x.assignments.P02[0].lines[0].id='P01-S01',x=>x.assignments.P02[0].code='P01',x=>x.assignments.P03=[],x=>x.assignments.P02[0].lines[0].qty=1.2]){
  let calls=0;
  const result=await run(async({system})=>{const a=ok();if(!calls++)wrong(a);else assert.match(system,/上一次方案/);return a});
  assert.equal(result.source,'豆包');assert.equal(calls,2);
  let n=0;
  const blocked=await run(async()=>{n++;const a=ok();wrong(a);return a});
  assert.equal(n,2);assert.equal(blocked.source,'本地规则');assert.match(blocked.aiError,/尝试修正/);
 }
});
test('合法空分工保留工种缺口，鉴权失败不重复请求，不误报为代号错误',async()=>{
 const plan=await run(()=>({...ok(),gaps:['自备摄影'],assignments:{P01:[],P02:[]}}));
 assert.equal(plan.source,'豆包');assert.equal(plan.orders.length,0);
 let calls=0;
 const bad=await run(()=>{calls++;throw Object.assign(Error('HTTP 401'),{arkSafe:true})});
 assert.equal(calls,1);assert.equal(bad.aiError,'HTTP 401')
});
test('只在成功读取并生成时打分析标签，未读文件、未知代号和重复 JSON 键不通过',async()=>{
 const tagged=[];
 const plan=await run(()=>ok(),{body:{...body,projectId:'p',files:['one','two']},store:{snapshot:()=>({records:[{id:'p',kind:'project'}]})},
  drive:{readProjectMaterial:(p,id)=>({id,name:id,bytes:Buffer.from('分镜')})},readMaterial:f=>({text:f.id==='one'?'分镜':''}),
  analyzed:(_,ref)=>tagged.push(ref.id)});
 assert.equal(plan.source,'豆包');assert.deepEqual(tagged,['one']);
 assert.throws(()=>rejectDuplicateKeys('{"assignments":{"P01":[],"\\u005001":[]}}'),/重复字段/);
 assert.doesNotThrow(()=>rejectDuplicateKeys(JSON.stringify(ok())));
 assert.throws(()=>normalizeAssignments(ok(),{partners:[{code:'P01',services:[]}]}),/已选伙伴/)
});