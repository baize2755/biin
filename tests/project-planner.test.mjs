import assert from 'node:assert/strict';
import test from 'node:test';
import {planProject} from '../cloud/project-planner.mjs';
import {clean} from '../network/protocol.mjs';
const actor={source:'local',roles:['admin']};
const body={name:'春日广告',categoryId:'tvc',codes:['121212','131313'],start:'2027-04-03',end:'2027-04-10',capCents:500000,code:'111111',origin:'http://127.0.0.1:9999'};
const svc=(id,name,priceCents,add={})=>({id,name,priceCents,scope:'工作前确认',group:'拍摄',unit:'天',...add});
const partners=[
 {name:'工作室甲',code:'121212',version:2,available:true,services:[svc('dop','摄影指导',300000,{tier:'标准'}),svc('tier-2','摄影指导 · 深度',500000,{parentId:'dop',tier:'深度'})]},
 {name:'工作室乙',code:'131313',version:4,available:true,services:[svc('editor','剪辑师',100000),svc('extra','群众演员',0)]},
 {name:'无关成员',code:'141414',version:1,available:true,services:[svc('director','品牌导演',30000)]}
];
function invoke(patch={},other={}){
 const opc={handle:async req=>{assert.equal(req.path,'/opc/state');assert.equal(req.method,'GET');return {members:partners,connected:true,me:{code:body.code},origin:body.origin}}};
 return planProject({body:{...body,...patch},opc,actor,store:{snapshot:()=>({records:[{kind:'project',id:'p'}]})},...other});
}
const response={summary:'工作方案',steps:['确定拍摄计划'],gaps:['另找导演'],orders:[{code:'P01',title:'主摄影',start:'2027-01-01',end:'2030-01-01',scope:'完成主摄影',lines:[{id:'S01',qty:1},{id:'S02',qty:2}]},{code:'P03',lines:[{id:'S01',qty:1}]}]};
test('规划只访问选定伙伴，按档位原价计费，给出缺口与预算约束',async()=>{
 const d=await invoke({},{ask:()=>assert.fail('无授权')});
 assert.equal(d.source,'本地规则');assert.deepEqual(d.partners.map(p=>p.code),body.codes);assert.equal(d.amountCents,400000);
 assert.equal(d.orders.length,2);assert.deepEqual(d.orders[0].lines,[{id:'dop',qty:1}]);assert.ok(d.gaps.some(g=>g.includes('创意导演')));
 const l=await invoke({capCents:120000});assert.equal(l.orders.length,1);assert.equal(l.orders[0].code,'131313');
 const x=await invoke({codes:['131313']});assert.ok(x.orders.every(o=>o.code==='131313'));
});
test('越权、失效连接和错误的项目资料被拒绝',async()=>{
 await assert.rejects(invoke({},{actor:{roles:['admin']}}),/管理员/);
 await assert.rejects(invoke({origin:'bad'}),/身份/);
 await assert.rejects(invoke({codes:['909090']}),/不可用/);
 await assert.rejects(invoke({codes:['121212','121212']}),/重复/);
 await assert.rejects(invoke({projectId:'unseen',files:['f']}),/可用项目/);
 await assert.rejects(invoke({projectId:'p',files:['f']},{drive:{readProjectMaterial:()=>null}}),/权限/);
});
test('经授权的方舟请求不携带工作室号码，模型不决定价格、身份或付款条件',async()=>{
 let model=false;
 const p=await invoke({allowAI:true,projectId:'p',files:['f']},{
  drive:{readProjectMaterial:(project,id)=>{assert.equal(project,'p');return {id,name:'客户姓名.txt',bytes:Buffer.from('只做一版竖屏')}}},
  readMaterial:({bytes})=>({text:bytes.toString()}),
  ask:({text,responseFormat})=>{assert.equal(responseFormat.json_schema.strict,true);model=true;assert.doesNotMatch(text,/工作室甲|工作室乙|无关成员|121212|131313|141414|客户姓名/);assert.match(text,/只做一版竖屏/);return {summary:'拍摄',steps:['拍摄'],gaps:[],schemaVersion:'baice.assignment.v2',assignments:{P01:[{title:'摄影',reason:'专业',scope:'拍摄一天',start:body.start,end:body.end,lines:[{id:'P01-S01',qty:1}]}],P02:[]}}}
 });
 assert.ok(model);assert.equal(p.source,'豆包');assert.equal(p.orders.length,1);assert.equal(p.amountCents,300000);assert.equal(p.orders[0].start,body.start);
 assert.equal(p.schemaVersion,'baice.plan.v1');assert.equal(p.orders[0].code,'121212');
 const o=p.orders[0],cmd=clean('order',{requestId:'a123456789012',profileVersion:2,to:o.code,title:o.title,scope:o.scope,lines:o.lines,amountCents:p.amountCents,workStart:o.start,workEnd:o.end,due:o.end,payDue:o.end,projectView:{name:'低调',brief:'',files:[],timeline:null,allowCost:true}});
 assert.equal(cmd.lines[0].id,'dop');assert.equal(cmd.amountCents,300000);
});
test('不可用或伪造的模型结果只降级到本地方案',async()=>{
 const a=await invoke({allowAI:true},{ask:async()=>{throw Error('private config')}});assert.equal(a.source,'本地规则');assert.doesNotMatch(JSON.stringify(a),/private config/);
 const b=await invoke({allowAI:true},{ask:async()=>({...response,orders:[response.orders[1]]})});assert.equal(b.source,'本地规则');assert.match(b.aiError,/结构或版本/);
 const c=await invoke({allowAI:true},{ask:async()=>({...response,schemaVersion:'baice.plan.v1'})});assert.equal(c.source,'本地规则');assert.ok(c.aiError);
});
test('个人 AI 复制前需同意，回填核验代号、报价与内容一致性',async()=>{
 await assert.rejects(invoke({mode:'export'}),/确认/);
 const {prompt,key}=await invoke({mode:'export',allowCopy:true});
 assert.doesNotMatch(prompt,/工作室甲|121212|131313|141414|工作室乙/);assert.match(prompt,/P01/);
 const paste={mode:'import',allowCopy:true,key,reply:JSON.stringify(response)};
 const a=await invoke(paste);assert.equal(a.source,'个人 AI 导入');assert.equal(a.orders[0].code,'121212');
 await assert.rejects(invoke({...paste,codes:['131313','121212']}),/重新生成/);
 await assert.rejects(invoke({...paste,reply:'{"orders":[]}' }),/JSON/);
});
