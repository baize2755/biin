import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {once} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {createOpcNetwork} from '../cloud/opc-network.mjs';
import {assessProject} from '../cloud/project-assessment.mjs';
import {projectBudgets} from '../cloud/project-budget.mjs';
import {hubServer,openHub} from '../network/hub.mjs';

const actor={id:'admin-id',isWorkspaceOwner:true,roles:['admin'],source:'local'};
const projectId='test-only-project-id';
const answer={
  budget:{budgetCents:500000,summary:'含两天外景和剪辑',stages:[{name:'拍摄',bps:7000},{name:'剪辑',bps:3000}]},
  overview:{summary:'户外拍摄与短片交付',roles:['摄影','剪辑'],steps:['拍摄两天','完成粗剪'],risks:['天气影响进度']}
};
function fixture(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(`CREATE TABLE agency_crm_opportunities(project_id TEXT,stage TEXT,data TEXT);
    CREATE TABLE agency_crm_quotes(id TEXT,opportunity_id TEXT,status TEXT,data TEXT);
    CREATE TABLE agency_crm_leads(id TEXT,data TEXT)`);
  const project={id:projectId,kind:'project',categoryId:'tvc',status:'制作中',budget:4200,contract:0,
    contactId:'client-id',name:'示例企业新品广告',note:'字幕双语。微信：private-contact，电话 138 0013 8000'};
  const records=[project,{kind:'contact',id:'client-id',name:'示例企业'},
    {kind:'projectPlan',projectId,anchors:{shootStart:'2097-09-12',shootEnd:'2097-09-13',plannedDelivery:'2097-10-01'},
      tasks:[{phase:'shoot',startDate:'2097-09-12',name:'敏感排期标题'}]},
    {kind:'projectAddon',projectId,id:'a',name:'增加双语版',status:'进行中',quotedAmount:1200},
    {kind:'projectAddon',projectId,id:'b',name:'增加封面',status:'待确认',quotedAmount:200},
    {kind:'projectAddon',projectId,id:'c',name:'已取消内容',status:'已取消',quotedAmount:9900},
    {kind:'project',id:'other-id',name:'其他项目',contract:80000}];
  const store={sqlite:db,snapshot:()=>({records})};
  const budget=projectBudgets(store);
  const run=overrides=>assessProject({actor,store,projectId,ask:async()=>answer,...overrides});
  return {records,project,db,store,budget,run};
}

test('只发送脱敏后的本项目摘要。赢单报价与合同、已确认增项和未确认增项分开，重评按最新数据计算',async t=>{
  const {project,records,db,budget,run}=fixture(t);
  db.prepare("INSERT INTO agency_crm_opportunities VALUES(?,'won',?)").run(projectId,JSON.stringify({
    id:'opp-id',clientId:'client-id',approvedQuoteId:'approved-id',leadId:'lead-id',brief:{objective:'双语投放',notes:'李示例 见 https://private.test/doc'}
  }));
  db.prepare("INSERT INTO agency_crm_quotes VALUES('approved-id','opp-id','approved',?)").run(JSON.stringify({amountCents:1200000,items:['敏感报价']}));
  db.prepare("INSERT INTO agency_crm_leads VALUES('lead-id',?)").run(JSON.stringify({
    title:'竖屏广告',notes:'两地投放 a@private.test',person:'李示例',materials:['附件名']
  }));
  const prompts=[];
  const ask=async spec=>{prompts.push(spec);return answer};
  const initial=structuredClone(records);
  const result=await run({ask});
  assert.deepEqual(records,initial);
  assert.deepEqual(await budget({action:'read',projectId}),{version:0});
  assert.equal(prompts.length,1);
  assert.equal(prompts[0].responseFormat.json_schema.strict,true);
  assert.match(prompts[0].text,/双语投放/);
  assert.match(prompts[0].text,/竖屏广告/);
  assert.doesNotMatch(prompts[0].text,/示例企业|其他项目|李示例|138|private|敏感|附件名|已取消内容|-id/);
  assert.equal(JSON.parse(prompts[0].text).pendingAddonCents,20000);
  assert.equal(result.budget.revenueCents,1320000);
  assert.equal(result.budget.budgetCents,420000);
  assert.deepEqual(result.overview,answer.overview);
  assert.equal(result.planner,null);
  project.contract=13000;
  project.budget=8200;
  records.push({kind:'contract',id:'contract',role:'乙方',addonId:'a',projectId,status:'已签署',amount:1250});
  const next=await run({ask});
  assert.equal(next.budget.revenueCents,1425000);
  assert.equal(next.budget.budgetCents,820000);
  assert.equal(JSON.parse(prompts[1].text).signedAddonCents,125000);
  project.contactId='new-client';
  await run({ask});
  assert.doesNotMatch(prompts[2].text,/竖屏广告|双语投放/);
  assert.equal(JSON.parse(prompts[2].text).approvedQuoteCents,0);
});

test('人工预算可作参考，自动估算随项目变更刷新。未接入或中台暂不可用仍给出角色与执行方案',async t=>{
  const {project,run,budget,db}=fixture(t);
  project.budget=0;
  const save=await budget({action:'save',projectId,version:0,...answer.budget,budgetCents:460000,revenueCents:900000});
  const opc={planningState:async()=>{throw Error('私有连接信息')}};
  const edited=await run({opc});
  assert.equal(edited.budget.budgetCents,460000);
  assert.equal(edited.planner,null);
  assert.deepEqual(edited.overview.roles,answer.overview.roles);
  assert.deepEqual(await budget({action:'read',projectId}),save);
  db.prepare('UPDATE project_budget_drafts SET data=? WHERE project_id=?').run(JSON.stringify({...save,auto:true}),projectId);
  assert.equal((await run({opc})).budget.budgetCents,500000);
});

test('后台评估拒绝越权、项目移除、取消、畸形回复与模型伪造的报价和委托',async t=>{
  const {project,run}=fixture(t);
  let calls=0;
  const ask=async()=>{calls++;return answer};
  for(const override of [{source:'external'},{isWorkspaceOwner:false},{permissions:['sales.read']},{roles:['finance']}]){
    await assert.rejects(run({actor:{...actor,...override},ask}),{status:403});
  }
  await assert.rejects(run({projectId:'missing',ask}),{status:404});
  await assert.rejects(run({signal:AbortSignal.abort(),ask}),{name:'AbortError'});
  assert.equal(calls,0);
  for(const invalid of [null,{...answer,orders:[{price:1}]},
    {...answer,budget:{...answer.budget,stages:[{name:'非法',bps:50}]}},
    {...answer,budget:{...answer.budget,budgetCents:-20}},
    {...answer,overview:{...answer.overview,roles:[]}}]){
    await assert.rejects(run({ask:async()=>invalid}),{status:422});
  }
  await assert.rejects(run({ask:async()=>{throw Error('模型原始报错')}}),error=>error.status===422&&!error.message.includes('原始'));
  await assert.rejects(run({ask:async()=>{project.status='已归档';return answer}}),{status:404});
});

test('自动组队使用真实签名读取公开报价，不推送排期、不认领或发单，排除待接伙伴并扣除占用额度',async t=>{
  const {project,run}=fixture(t);
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'biin-assess-'));
  const traffic=[];
  const server=hubServer({process:(op,msg)=>{traffic.push({op,data:msg.data});return hub.process(op,msg)}}).listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const hub=openHub(path.join(root,'hub'),{origin});
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));hub.close();fs.rmSync(root,{recursive:true,force:true})});
  async function workspace(name,id,priceCents){
    const dir=path.join(root,name);
    fs.mkdirSync(dir);
    const store={snapshot:()=>({records:[project]})};
    const opc=createOpcNetwork({root:dir,store,bridgeToken:randomBytes(32).toString('hex')});
    const call=(route,body)=>opc.handle({method:'POST',path:'/opc/'+route,actor,body});
    const {me}=await call('join',{name,invitation:hub.invite()});
    const profile=await call('profile',{...me,services:[{id,name:id==='editor'?'剪辑师':'摄影指导',group:'制作',unit:'天',priceCents}]});
    return {call,opc,me:profile.me,connection:()=>fs.readFileSync(path.join(dir,'opc-connection.bin'))};
  }
  const client=await workspace('客户侧','producer',30000);
  const camera=await workspace('伙伴摄影','dop',100000);
  const editor=await workspace('伙伴剪辑','editor',80000);
  const {opc}=client;
  await assert.rejects(opc.planningState({roles:['admin']},projectId),{status:403});
  let prompt;
  traffic.length=0;
  const file=client.connection();
  const {planner}=await run({opc,ask:async spec=>{prompt=spec.text;return answer}});
  assert.deepEqual(traffic,[{op:'state',data:{}}]);
  assert.deepEqual(client.connection(),file);
  assert.doesNotMatch(prompt,/伙伴摄影|伙伴剪辑|客户侧/);
  assert.deepEqual(planner.input.files,[]);
  assert.equal(planner.input.start,'2097-09-12');
  assert.equal(planner.input.end,'2097-10-01');
  assert.equal(planner.result.amountCents,280000);
  assert.equal(planner.result.orders.length,2);
  assert.equal(hub.db.prepare('SELECT COUNT(*) AS n FROM orders').get().n,0);
  const {orders}=await client.call('order',{to:camera.me.code,title:'拍摄',scope:'外景拍摄',projectView:{name:'广告',timeline:null},projectId,
    lines:[{id:'dop',qty:1}],amountCents:100000,profileVersion:camera.me.version,due:'2097-09-20',payDue:'2097-09-21',requestId:randomUUID()});
  assert.equal(orders.length,1);
  const revised=await run({opc});
  assert.deepEqual(revised.planner.input.codes,[editor.me.code]);
  assert.equal(revised.planner.input.capCents,320000);
  assert.equal(revised.planner.result.amountCents,80000);
  hub.revoke(client.me.code);
  assert.equal((await run({opc})).planner,null);
});
