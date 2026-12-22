import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { issueFirstOwner } from './first-owner-fixture.cjs';
import { firstOwnerForm } from './first-owner-https-fixture.mjs';

const stages = [{name:'外景拍摄',bps:7000},{name:'剪辑调色',bps:3000}];
const project = (name) => ({kind:'project',id:randomUUID(),name,code:'pending',categoryId:'tvc',
  contactId:'',rate:6,budget:0,contract:0,status:'制作中'});

// Exercise the real session, CRM, ledger, assistant queue and persistence together.
// The first reply stays pending until after the client has seen the saved project.
async function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'biin-assessment-'));
  const originalEnv = process.env;
  const bridgeToken = randomBytes(32).toString('hex');
  const gate = Promise.withResolvers();
  let service, origin;
  t.after(async () => {
    gate.resolve();
    try { await service?.shutdownForUpdate(); }
    finally {
      process.env = originalEnv;
      fs.rmSync(root, {recursive:true,force:true,maxRetries:5});
    }
  });
  process.env = {...originalEnv,LEDGER_DATA_DIR:root,LEDGER_HOST:'127.0.0.1',LEDGER_PORT:'0',
    LEDGER_BRIDGE_TOKEN:bridgeToken,BAICE_PUBLIC_ORIGIN:'',BAICE_STANDALONE:'1',
    BIIN_INSTALLED_LOCAL:'0',AI_INTERNAL_URL:'http://127.0.0.1:0',ARK_API_KEY:randomBytes(24).toString('hex')};
  const requests = [], unexpected = [];
  const local = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (origin && new URL(url).origin === origin) return local(url, options);
    if (url !== 'https://ark.cn-beijing.volces.com/api/plan/v3/chat/completions') {
      unexpected.push(new URL(url).hostname);
      throw Error('Unexpected upstream blocked');
    }
    const index = requests.push(JSON.parse(options.body));
    if (index === 1) await gate.promise;
    const result = {
      budget:{summary:'按单日外景拍摄估算',budgetCents:900000,stages},
      overview:{summary:'外景制作方案 ' + index,steps:['确认脚本','拍摄与剪辑'],roles:['摄影师','剪辑师'],risks:['天气变化']}
    };
    return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(result)}}]});
  });
  service = await import('../cloud/server.mjs');
  if (!service.server.listening) await once(service.server, 'listening');
  origin = 'http://127.0.0.1:' + service.server.address().port;
  let owner;
  async function http(route, body, cookie = owner, status = 200) {
    const response = await local(origin + '/ledger/' + route, {
      method:body ? 'POST' : 'GET',redirect:'error',signal:AbortSignal.timeout(5000),
      headers:{Origin:origin,'Content-Type':'application/json',...(cookie ? {Cookie:cookie} : {})},
      body:body && JSON.stringify(body)
    });
    const data = await response.json();
    assert.equal(response.status,status,route + ' ' + response.status + ' ' + (data.error || ''));
    return {data,cookie:response.headers.getSetCookie()[0]?.split(';')[0]};
  }
  const token = await issueFirstOwner(origin,{bridgeToken});
  const setup = await http('auth/setup',{token});
  owner = (await http('auth/setup/complete',firstOwnerForm,setup.cookie)).cookie;
  const api = async (route,...args) => (await http('api/' + route,...args)).data;
  async function crm(command) {
    const {revision} = await api('crm');
    return api('crm',{revision,...command});
  }
  async function save(record,cookie) {
    const {revision} = await api('data',undefined,cookie);
    return api('data',{revision,ops:[{action:'save',record}]},cookie);
  }
  const tasks = async () => (await api('assistant/tasks')).tasks.filter(t=>t.kind==='assessment');
  const assessment = (projectId,action='read') => api('opc/assessment',{action,projectId});
  async function completed(id) {
    const until = Date.now() + 6000;
    while (Date.now() < until) {
      const view = await assessment(id);
      if (view.status === 'done') return view;
      assert.ok(['queued','running'].includes(view.status),view.error || view.status);
      await delay(30);
    }
    assert.fail('等待评估结果超时');
  }
  return {api,crm,save,http,tasks,assessment,completed,requests,unexpected,release:gate.resolve};
}

test('立项与赢单从真实 HTTP 请求自动进入主账号队列，去重、隔离并按最新项目重评', {timeout:30000}, async t => {
  const {api,crm,save,http,tasks,assessment,completed,requests,unexpected,release} = await fixture(t);
  const first = project('春日短片');
  await save(first);
  const pending = await tasks();
  assert.equal(pending.length,1);
  assert.ok(['queued','running'].includes(pending[0].status));
  assert.equal(pending[0].projectId,first.id);
  await api('assistant/tasks',{action:'start',kind:'assessment',id:randomUUID(),input:{projectId:first.id}},undefined,400);
  const saved = (await api('data')).records.find(r=>r.id===first.id);
  assert.equal(saved.name,first.name);
  await assessment(first.id,'start');
  assert.equal((await tasks()).length,1,'运行中的评估与重复点击应合并');
  release();
  const a = await completed(first.id);
  assert.equal(a.taskId,pending[0].id);
  assert.equal(a.result.overview.summary,'外景制作方案 1');
  assert.deepEqual(a.result.budget.stages,stages);
  assert.equal(a.result.planner,null);
  const budget = await api('opc/budget',{action:'read',projectId:first.id});
  assert.equal(budget.auto,true);
  assert.deepEqual(budget.stages,stages);
  assert.equal(budget.budgetCents,900000);
  assert.equal((await api('data')).records.find(r=>r.id===first.id).budget,0,'AI 仅写入草稿');

  const manual = await api('opc/budget',{action:'save',projectId:first.id,version:budget.version,
    budgetCents:800000,revenueCents:1200000,stages:[{name:'自定上限',bps:10000}]});
  const edited = await api('opc/assessment',{action:'edit',projectId:first.id,version:a.version,
    overview:{...a.result.overview,summary:'保留一轮人工审片'}});
  await save({...saved,name:'秋季广告片'});
  assert.equal((await tasks()).length,1,'普通修改不自动消耗额度');
  await assessment(first.id,'start');
  const b = await completed(first.id);
  assert.notEqual(b.taskId,a.taskId);
  assert.equal(b.result.overview.summary,'外景制作方案 2');
  assert.equal(b.overview.summary,'保留一轮人工审片');
  assert.deepEqual(await api('opc/budget',{action:'read',projectId:first.id}),manual);
  await api('opc/assessment',{action:'edit',projectId:first.id,version:edited.version,
    overview:{...a.result.overview,summary:'旧版本不应覆盖新版'}},undefined,409);
  assert.match(JSON.stringify(requests[1].messages),/秋季广告片/);
  assert.equal(requests.length,2);

  const lead = await crm({action:'save_lead',title:'夏日饮品系列',categoryId:'tvc',company:'模拟客户',
    person:'保密联系人',notes:'两条竖版交付 13800138000',expectedCents:2200000});
  const opp = await crm({action:'convert_lead',id:lead.id,company:'模拟客户'});
  const quote = await crm({action:'save_quote',opportunityId:opp.id,title:'系列片报价',
    items:[{service:'视频拍摄',quantity:2,unit:'天',unitPriceCents:1100000}]});
  await crm({action:'submit_quote',id:quote.id});
  await crm({action:'approve_quote',id:quote.id});
  assert.equal(requests.length,2);
  const won = {action:'mark_won',id:opp.id};
  const {projectId} = await crm(won);
  const c = await completed(projectId);
  assert.equal(c.result.budget.revenueCents,2200000);
  assert.equal(c.result.overview.summary,'外景制作方案 3');
  const prompt = JSON.stringify(requests[2].messages);
  assert.match(prompt,/两条竖版交付/);
  assert.doesNotMatch(prompt,/保密联系人|13800138000/);
  assert.equal((await crm(won)).projectId,projectId);
  assert.equal((await tasks()).filter(row=>row.projectId===projectId).length,1);
  assert.equal((await assessment(first.id)).taskId,b.taskId);

  const imported=project('仅供导入核对的旧项目');
  await api('data',{revision:(await api('data')).revision,importing:true,ops:[{action:'save',record:imported}]});
  assert.equal((await assessment(imported.id)).status,'idle');
  assert.equal((await tasks()).length,3);
  const invitation = await api('accounts',{action:'invite',username:'qa-other',displayName:'副管理员',roles:['admin']});
  const other = await http('auth/activate',{token:invitation.activationToken,password:randomBytes(20).toString('hex')+'Q1'});
  assert.equal(other.data.actor.isWorkspaceOwner,false);
  for (const action of ['read','start']) {
    await api('opc/assessment',{projectId,action},other.cookie,403);
    await api('opc/assessment',{projectId,action},null,401);
  }
  await save(project('其他管理员的项目'),other.cookie);
  await api('assistant/config',{action:'clear',confirmed:true});
  const withoutAI = project('未连接豆包时的项目');
  await save(withoutAI);
  assert.equal((await assessment(withoutAI.id)).status,'unconfigured');
  assert.equal((await tasks()).length,3);
  assert.equal(requests.length,3);
  assert.deepEqual(unexpected,[]);
  for (const request of requests) {
    assert.equal(request.model,'ark-code-latest');
    assert.equal(request.response_format?.json_schema?.name,'biin_project_assessment_v1');
  }
});
