import {freeTestStudio} from './free-services-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {createOpcNetwork} from '../cloud/opc-network.mjs';
import {openHub,hubServer} from '../network/hub.mjs';
import {cloudSecretStorage} from '../cloud/secrets.mjs';
import {projectBudgets} from '../cloud/project-budget.mjs';
import {workspaceServices} from '../cloud/workspace-services.mjs';
import {workspaceRequest,bindWorkspaceActor,initWorkspaceAI,dialogue,workspaceAIStatus,manageWorkspaceAI} from '../cloud/workspace-ai.mjs';
const key=()=>randomBytes(24).toString('hex');
const stages=[{name:'媒体投放',bps:8000},{name:'创意',bps:2000}];
const budget={projectId:'p1',revenueCents:3000000,budgetCents:1000000,confirmed:true};
const proposal={summary:'核对投放渠道价格',stages,budgetCents:1234000};
function records(t){
  const sqlite=new DatabaseSync(':memory:');
  t.after(()=>sqlite.close());
  sqlite.exec('CREATE TABLE agency_crm_opportunities(project_id TEXT,stage TEXT,data TEXT);CREATE TABLE agency_crm_leads(id TEXT,data TEXT)');
  sqlite.prepare('INSERT INTO agency_crm_opportunities VALUES(?,?,?)').run('p1','won',JSON.stringify({leadId:'L1',clientId:'private',brief:{audience:'内部客户',address:'不共享地址'}}));
  sqlite.prepare('INSERT INTO agency_crm_leads VALUES(?,?)').run('L1',JSON.stringify({title:'系列视频',notes:'交付物分成两批 13800138000',person:'不共享联系人',materials:'不共享材料'}));
  return {sqlite,snapshot:()=>({records:[{kind:'project',id:'p1',name:'一期视频',contactId:'不共享客户'}]})};
}
test('立项后仅携带已关联需求与预算，固定用户上限，建议不写账，保存需匹配跨端版本',async t=>{
  const store=records(t);
  let calls=0;
  const run=projectBudgets(store,async ({text})=>{
    calls++;
    assert.match(text,/交付物分成两批/);
    assert.match(text,/内部客户/);
    assert.doesNotMatch(text,/不共享|13800138000|private/);
    return proposal;
  });
  await assert.rejects(run({...budget,confirmed:false}));
  await assert.rejects(run({...budget,projectId:'unknown'}),{status:404});
  assert.equal(calls,0);
  const draft=await run(budget);
  assert.equal(draft.budgetCents,budget.budgetCents);
  assert.equal((await run({...budget,budgetCents:0})).budgetCents,proposal.budgetCents);
  assert.deepEqual(await run({...budget,action:'read'}),{version:0});
  const input={...budget,...draft,action:'save',version:0};
  assert.equal((await run(input)).version,1);
  await assert.rejects(run(input),{status:409});
  assert.equal((await projectBudgets(store)({...budget,action:'read'})).version,1);
  for(const rows of [[{name:'一',bps:9900}],[{name:'一',bps:2000},{name:'一',bps:8000}],[],[{name:'一',bps:-1}]]){
    await assert.rejects(projectBudgets(store,async()=>({...proposal,stages:rows}))(budget),{status:422});
  }
});
async function fixture(t,{chat,query}={}){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'biin-services-'));
  const target={};
  const server=hubServer(target).listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const hub=openHub(path.join(dir,'hub'),{origin,query,chat});
  Object.assign(target,hub);
  t.after(async()=>{server.closeAllConnections();await new Promise(done=>server.close(done));hub.close();fs.rmSync(dir,{recursive:true,force:true})});
  async function studio(name,localQuery){
    const root=path.join(dir,name);
    fs.mkdirSync(root);
    const bridgeToken=key(),safe=cloudSecretStorage(bridgeToken);
    const opc=createOpcNetwork({root,store:{snapshot:()=>({records:[]})},bridgeToken});
    const {me}=await opc.handle({method:'POST',path:'/opc/join',actor:{source:'local',roles:['admin']},body:{name,invitation:hub.invite()}});
    freeTestStudio(hub,me.code);
    const settings={root,store:records(t),safe,opc,query:localQuery};
    return {code:me.code,root,opc,safe,services:workspaceServices(settings),settings};
  }
  const admin=body=>hub.providers.admin(body,'owner');
  return {origin,hub,studio,admin};
}
const subject={scene:'search',keyword:'测试企业',confirmed:true};
const source=(provider,origin='hub')=>({action:'source',provider,source:origin,confirmed:true});
test('中台代理 · 自有来源默认独立，按成员与场景授权，缓存复用、并发限额、撤权和解除接入',async t=>{
  const hubKey=key(),localKey=key(),secret=key();
  let called=0,localCalls=0;
  const {studio,admin,hub,origin}=await fixture(t,{query:async input=>{called++;assert.equal(input.key,hubKey);return {companies:[],scene:input.scene}}});
  const a=await studio('工作室甲',async input=>{localCalls++;assert.equal(input.key,localKey);return {companies:[],scene:input.scene}});
  const b=await studio('工作室乙');
  const response=await fetch(origin+'/admin/providers',{method:'POST',headers:{'content-type':'application/json',origin},body:'{"action":"status"}'});
  assert.equal(response.status,401);
  const status=admin({action:'save',provider:'qcc',key:hubKey,secret});
  assert.ok(!JSON.stringify(status).includes(hubKey));
  assert.ok(!Buffer.from(hub.db.prepare('SELECT sealed FROM by_providers').get().sealed).includes(hubKey));
  await a.services.manage({action:'save',key:localKey,secret});
  assert.ok(!fs.readFileSync(path.join(a.root,'workspace-providers.bin')).includes(localKey));
  await assert.rejects(a.services.company({...subject,expectedSource:'hub'}),{status:409});
  assert.equal(localCalls,0);
  await a.services.company(subject);
  assert.equal(localCalls,1);
  const limits={action:'grant',code:a.code,qcc:1,doubao:0,scenes:['search'],revision:0};
  admin(limits);
  assert.throws(()=>admin(limits),{status:409});
  await assert.rejects(b.services.manage(source('qcc')),{status:403});
  await a.services.manage(source('qcc'));
  await assert.rejects(a.services.company({...subject,scene:'risk'}),{status:403});
  await assert.rejects(a.services.company({...subject,confirmed:false}));
  await Promise.all([a.services.company(subject),a.services.company(subject)]);
  assert.equal(called,1);
  assert.equal((await a.services.company(subject)).cached,true);
  await assert.rejects(a.services.company({...subject,keyword:'另一家企业'}),{status:429});
  assert.equal((await a.services.manage({action:'grants'})).grants.usedQcc,1);
  admin({...limits,qcc:0,revision:1});
  await assert.rejects(a.services.company(subject),{status:403});
  assert.equal(called,1);
  assert.equal(localCalls,1);
  const restarted=workspaceServices(a.settings);
  assert.equal((await restarted.manage({action:'status'})).qcc.source,'hub');
  await restarted.manage(source('qcc','local'));
  await restarted.company(subject);
  assert.equal(localCalls,2);
  hub.revoke(a.code);
  await assert.rejects(a.services.manage({action:'grants'}),{status:403});
  const data=JSON.stringify(hub.db.prepare('SELECT * FROM events').all());
  for(const term of [localKey,secret,hubKey,subject.keyword])assert.ok(!data.includes(term));
});
test('中台豆包 · 主账号主动选用，复用原工作台助手和项目预算，拒绝远程图片、撤权后不消耗自有额度',async t=>{
  const hubKey=key(),userKey=key();
  const {studio,admin}=await fixture(t,{chat:async request=>{
    assert.equal(request.key,hubKey);
    assert.equal(request.retries,0);
    assert.ok(!JSON.stringify(request).includes(userKey));
    return {text:request.messages.length===2?JSON.stringify(proposal):'已收到'};
  }});
  const a=await studio('工作室丙');
  const {services,opc}=a;
  initWorkspaceAI(a.root,a.safe,id=>id==='owner',services);
  const owner=(fn,id='owner')=>workspaceRequest(()=>{
    bindWorkspaceActor({id,source:'local',roles:['admin'],isWorkspaceOwner:true});return fn();
  });
  const mock=async()=>Response.json({choices:[{finish_reason:'stop',message:{content:'OK'}}]});
  await owner(()=>manageWorkspaceAI({action:'save',key:userKey},mock));
  admin({action:'save',provider:'doubao',key:hubKey});
  const limits={action:'grant',code:a.code,doubao:2,qcc:0,scenes:[],revision:0};
  admin(limits);
  assert.equal(owner(workspaceAIStatus).origin,'workspace');
  await owner(()=>services.manage(source('doubao')));
  assert.equal(owner(workspaceAIStatus).origin,'hub');
  await assert.rejects(owner(()=>dialogue({text:'不可调用'}),'member'),{status:403});
  await assert.rejects(opc.callProvider({provider:'doubao',action:'use',input:{messages:[{role:'user',content:[{type:'image_url',image_url:{url:'https://example.invalid'}}]}]}},opc.providerIdentity()),{status:400});
  assert.equal((await owner(()=>dialogue({text:'收到吗'}))).text,'已收到');
  assert.deepEqual((await owner(()=>services.budget(budget))).stages,stages);
  await assert.rejects(owner(()=>dialogue({text:'超额'})),{status:429});
  admin({...limits,doubao:0,revision:1});
  await assert.rejects(owner(()=>dialogue({text:'已撤销'})),{status:403});
  await owner(()=>services.manage(source('doubao','local')));
  assert.equal((await owner(()=>dialogue({text:'恢复自有'},mock))).text,'OK');
});
test('中台撤回后不再向工作室转交进行中的查询结果',async t=>{
  let release,notify;
  const start=new Promise(resolve=>{notify=resolve});
  const wait=new Promise(resolve=>{release=resolve});
  const {studio,admin}=await fixture(t,{query:async()=>{notify();await wait;return {companies:[]}}});
  const {code,services}=await studio('工作室丁');
  admin({action:'save',provider:'qcc',key:key(),secret:key()});
  admin({action:'grant',code,qcc:4,doubao:0,scenes:['search'],revision:0});
  await services.manage(source('qcc'));
  const task=services.company(subject);
  await start;
  admin({action:'clear',provider:'qcc'});
  release();
  await assert.rejects(task,{status:403});
});

test('886 中台代理须单独授权，按页限额，撤权立即阻止读取已查过的候选',async t=>{
  const calls=[];
  const {studio,admin,hub}=await fixture(t,{query:async input=>{
    calls.push(input);
    return {companies:[{name:'合成候选'+input.pageIndex}],pageIndex:input.pageIndex};
  }});
  const {code,services}=await studio('合成企业查询工作室');
  const request={scene:'fuzzy',keyword:'合成搜索词',expectedSource:'hub',confirmed:true};
  const limits={action:'grant',code,qcc:2,doubao:0,scenes:['search'],revision:0};
  admin({action:'save',provider:'qcc',key:key(),secret:key()});
  admin(limits);
  await services.manage(source('qcc'));
  await assert.rejects(services.company(request),{status:403});
  assert.equal(calls.length,0);
  admin({...limits,revision:1,scenes:['fuzzy']});
  await assert.rejects(services.company(subject),{status:403});
  await assert.rejects(services.company({...request,pageIndex:0}),{status:400});
  await assert.rejects(services.company({...request,confirmed:false}),{status:400});
  assert.equal((await services.manage({action:'grants'})).grants.usedQcc,0);
  const a=await services.company({...request,notes:'private',companyName:'private'});
  assert.equal(a.pageIndex,1);
  assert.equal((await services.company({...request,pageIndex:2})).pageIndex,2);
  assert.equal((await services.company(request)).cached,true);
  await assert.rejects(services.company({...request,pageIndex:3}),{status:429});
  assert.equal((await services.manage({action:'grants'})).grants.usedQcc,2);
  admin({...limits,revision:2});
  await assert.rejects(services.company(request),{status:403});
  assert.deepEqual(calls.map(c=>c.pageIndex),[1,2]);
  assert.ok(!JSON.stringify(calls).includes('private'));
  assert.ok(!JSON.stringify(hub.db.prepare('SELECT * FROM events').all()).includes(request.keyword));
});

test('企查查参考价按来源独立保存，允许免费项，拒绝无效单价，不发起查询或回显凭据',async t=>{
  const {studio}=await fixture(t);
  let calls=0;
  const a=await studio('试算工作室',()=>{calls++});
  const keyValue=key();
  await a.services.manage({action:'save',key:keyValue,secret:key()});
  const prices={local:{search:0.08,fuzzy:0,identity:0.0123},hub:{search:0.1,risk:1.28}};
  const response=await a.services.manage({action:'prices',prices});
  assert.deepEqual(response.qcc.prices,prices);
  assert.ok(!JSON.stringify(response).includes(keyValue));
  for(const invalid of [{local:{fuzzy:-1}},{local:{fuzzy:1.01234}},{local:{fuzzy:'3'}},{hub:{report:2}},{fake:{search:1}}])
    await assert.rejects(a.services.manage({action:'prices',prices:invalid}),{status:400});
  const {qcc}=await workspaceServices(a.settings).manage({action:'status'});
  assert.deepEqual(qcc.prices,prices);
  assert.equal(qcc.configured,true);
  assert.equal(calls,0);
});

test('已授权的企查查和豆包默认使用中台，不预扣额度。明确选择自有后跨重启保留，不跟随新成员身份', async t=>{
 const {studio,admin}=await fixture(t,{query:async()=>{throw Error('不应调用')}});
 const a=await studio('默认来源合成工作室');
 const {code,services}=a;
 initWorkspaceAI(a.root,a.safe,id=>id==='owner',services);
 admin({action:'save',provider:'doubao',key:key()});
 admin({action:'save',provider:'qcc',key:key(),secret:key()});
 const limit={action:'grant',code,qcc:3,doubao:2,scenes:['report'],revision:0};
 admin(limit);
 const status=await services.manage({action:'status'});
 assert.equal(status.qcc.source,'hub');
 assert.equal(status.doubao.source,'hub');
 assert.equal(status.grants.usedQcc,0);
 assert.equal(status.grants.usedDoubao,0);
 await services.manage(source('qcc','local'));
 const fresh=workspaceServices(a.settings);
 const preference=await fresh.manage({action:'grants'});
 assert.equal(preference.qcc.source,'local');
 assert.equal(preference.doubao.source,'hub');
 admin({...limit,doubao:0,revision:1});
 const revoked=await fresh.manage({action:'status'});
 assert.equal(revoked.doubao.source,'hub');
 assert.equal(revoked.grants.doubao,0);
 const b=await studio('保留自有密钥');
 admin({...limit,code:b.code});
 await b.services.manage({action:'save',key:key(),secret:key()});
 const old=await b.services.manage({action:'status'});
 assert.equal(old.qcc.source,'local');
 await b.services.manage(source('qcc','hub'));
 assert.equal((await b.services.manage({action:'status'})).qcc.source,'hub');
});

test('中台返回慢时以最新的手动选择为准，授权读取失败时不掩盖当前来源',async t=>{
 const {studio}=await fixture(t,{});
 const a=await studio('合成慢响应');
 let release,offline=false,queries=0;
 const waiting=new Promise(resolve=>{release=resolve});
 const opc={providerIdentity:()=>a.code,callProvider:async body=>{
  assert.equal(body.action,'grants');
  queries++;
  if(offline)throw Object.assign(Error('offline'),{status:422});
  await waiting;
  return {grants:{qcc:10,doubao:0,scenes:['risk']}};
 }};
 const api=workspaceServices({...a.settings,opc});
 const first=api.manage({action:'status'}),second=api.manage({action:'status'});
 await api.manage(source('qcc','local'));
 release();
 for(const reply of await Promise.all([first,second]))assert.equal(reply.qcc.source,'local');
 assert.equal(queries,1);
 await api.manage(source('qcc','hub'));
 offline=true;
 const offlineState=await api.manage({action:'status'});
 assert.equal(offlineState.qcc.source,'hub');
 assert.equal(offlineState.grants,undefined);
 await assert.rejects(api.manage({action:'grants'}),{status:422});
});

test('原号恢复后凭新授权继续两项服务，旧版遗留的不同身份必须由主账号核对',async t=>{
 const calls=[];
 const {studio,admin,hub,origin}=await fixture(t,{
  chat:async()=>{calls.push('doubao');return {text:'OK'}},
  query:async input=>{calls.push('qcc');return {scene:input.scene,companies:[]}}
 });
 const a=await studio('合成恢复工作室');
 const services=workspaceServices({...a.settings,canReport:id=>id==='owner'});
 initWorkspaceAI(a.root,a.safe,id=>id==='owner',services);
 const {code,opc}=a;
 const handle=(name,body)=>opc.handle({actor:{source:'local',roles:['admin']},method:body?'POST':'GET',path:'/opc/'+name,body});
 admin({action:'save',provider:'doubao',key:key()});
 admin({action:'save',provider:'qcc',key:key(),secret:key()});
 const grant=(qcc=8,doubao=8)=>admin({action:'grant',code,qcc,doubao,scenes:['search'],
  revision:admin({action:'status'}).grants.find(g=>g.code===code)?.revision??0});
 grant();
 await services.defaults('owner');
 const old=opc.providerIdentity();
 assert.equal(services.sourceId(),old);
 hub.revoke(code);
 const prior=await handle('connection');
 await handle('restore',{revision:prior.revision,confirm:true,invitation:hub.invite({restore:code})});
 assert.notEqual(opc.providerIdentity(),old);
 const state=()=>services.manage({action:'status'},'owner');
 assert.match((await state()).qcc.problem,/尚未授权/);
 assert.equal(services.sourceId(),old);
 grant();
 const result=await state();
 assert.equal(result.qcc.problem,undefined);
 assert.equal(result.recovery,undefined);
 assert.equal(services.sourceId(),opc.providerIdentity());
 assert.deepEqual(calls,[]);
 const chat=()=>services.chat({messages:[{role:'user',content:'合成'}]});
 await services.company(subject);
 assert.equal((await chat()).text,'OK');
 assert.deepEqual(calls,['qcc','doubao']);
 const file=path.join(a.root,'workspace-providers.bin');
 const data=JSON.parse(a.safe.decryptString(fs.readFileSync(file)));
 data.qccHub=data.doubaoHub=key();
 fs.writeFileSync(file,a.safe.encryptString(JSON.stringify(data)));
 const {recovery}=await state();
 assert.equal(recovery.origin,origin);
 assert.equal(recovery.code,code);
 assert.deepEqual(recovery.providers,['qcc','doubao']);
 assert.match(services.aiProblem(),/恢复授权/);
 await assert.rejects(chat(),{status:403});
 const body={action:'reconnect',confirmed:true,providers:recovery.providers,revision:recovery.revision};
 await assert.rejects(services.manage(body,'other'),{status:403});
 await assert.rejects(services.manage({...body,confirmed:false},'owner'),{status:403});
 await assert.rejects(services.manage({...body,revision:key()},'owner'),{status:403});
 grant(0,8);
 await assert.rejects(services.manage(body,'owner'),{status:409});
 assert.equal(services.sourceId(),data.doubaoHub);
 grant();
 const updated=await services.manage(body,'owner');
 assert.equal(updated.recovery,undefined);
 assert.equal(services.sourceId(),opc.providerIdentity());
 await assert.rejects(services.manage(body,'owner'),{status:409});
 assert.deepEqual(calls,['qcc','doubao']);
 await services.company({...subject,keyword:'恢复后核验'});
 await chat();
 assert.deepEqual(calls,['qcc','doubao','qcc','doubao']);
});

test('断网时相同工作室短时间不重复自动探测，主动检查仍可立即发起',async t=>{
 const {studio}=await fixture(t);
 const a=await studio('合成断网');
 let n=0;
 const api=workspaceServices({...a.settings,canReport:()=>true,opc:{
  providerIdentity:()=>a.code,callProvider:async()=>{n++;throw Error('offline')}
 }});
 await api.defaults('owner');
 await api.defaults('owner');
 assert.equal(n,1);
 await assert.rejects(api.manage({action:'grants'},'owner'));
 assert.equal(n,2);
});
