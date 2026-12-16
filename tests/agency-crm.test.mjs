import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const accounts = {
  admin: { id: 'qa-crm-admin', role: 'admin' },
  companion: { id: 'qa-crm-staff', role: 'companion' },
  other: { id: 'qa-crm-other', role: 'companion' },
};

async function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'baicework-crm-qa-'));
  const auth = http.createServer((req, res) => {
    req.resume();
    const bearer = req.headers.authorization?.match(/^Bearer qa-crm-(admin|companion|other)$/)?.[1];
    const cookie = req.headers.cookie === 'session=qa-crm-admin';
    const account = bearer ? accounts[bearer] : cookie ? accounts.admin : null;
    let status = 200, body = account;
    if (req.url !== '/api/integrations/ledger/auth') {
      status = 404; body = { error: 'unexpected mock route' };
    } else if (!account) {
      status = 401; body = { error: 'fixture sign-in required' };
    } else if (cookie && req.method === 'POST' && req.headers['x-csrf-token'] !== 'qa-crm-csrf') {
      status = 403; body = { error: 'fixture CSRF required' };
    }
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  let child;
  t.after(async () => {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill('SIGTERM');
      await exited;
    }
    auth.closeAllConnections();
    if (auth.listening) await new Promise(resolve => auth.close(resolve));
    fs.rmSync(directory, { force: true, recursive: true });
  });
  auth.listen(0, '127.0.0.1');
  await once(auth, 'listening');
  child = spawn(process.execPath, ['cloud/server.mjs'], {
    cwd: root,
    env: {
      ...process.env,
      LEDGER_DATA_DIR: directory,
      LEDGER_HOST: '127.0.0.1',
      LEDGER_PORT: '0',
      LEDGER_BRIDGE_TOKEN: 'qa-fixture-not-a-real-secret-'.repeat(2),
      AI_INTERNAL_URL: `http://127.0.0.1:${auth.address().port}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const abort = AbortSignal.timeout(8000);
  const port = await new Promise((resolve, reject) => {
    let stdout = '', stderr = '';
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-3000); });
    child.stdout.on('data', chunk => {
      stdout = (stdout + chunk).slice(-2000);
      const ready = stdout.match(/ready port=(\d+)/);
      if (ready) resolve(Number(ready[1]));
    });
    child.once('error', reject);
    child.once('exit', code => reject(Error(`CRM fixture server exited (${code}): ${stderr}`)));
    abort.addEventListener('abort', () => reject(Error(`CRM fixture server did not start: ${stderr}`)), { once: true });
  });
  const base = `http://127.0.0.1:${port}`;
  async function request(route, { actor = 'admin', method = 'GET', body, headers = {} } = {}) {
    const response = await fetch(base + route, {
      method,
      signal: AbortSignal.timeout(5000),
      headers: {
        ...(actor ? { Authorization: `Bearer qa-crm-${actor}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, body: await response.json() };
  }
  function expect(result, status = 200) {
    const expected = Array.isArray(status) ? status : [status];
    assert.ok(expected.includes(result.status), `Expected ${expected.join('/')} but received ${result.status}: ${JSON.stringify(result.body)}`);
    return result.body;
  }
  return {
    base, request, expect,
    async read(actor = 'admin') { return expect(await request('/api/crm', { actor })); },
    async command(input, actor = 'admin', status = 200) {
      const current = await request('/api/crm', { actor });
      const outcome = expect(await request('/api/crm', {
        actor, method: 'POST', body: { revision: current.body.revision, ...input },
      }), status);
      if (status === 200) assert.equal(outcome.ok, true);
      return outcome;
    },
    async ledger(input) { return expect(await request('/api/data', input)); },
  };
}

const item = (service, quantity, unitPriceCents) => ({ service, quantity, unit: '项', unitPriceCents });
const byId = (rows, id) => rows.find(row => row.id === id);

async function addQuote(api, opportunityId, actor = 'admin', items = [item('创意与拍摄', 2, 125001)]) {
  return api.command({ action: 'save_quote', opportunityId, title: '制作报价', items, notes: '含约定制作范围' }, actor);
}

async function approveQuote(api, id) {
  await api.command({ action: 'submit_quote', id });
  await api.command({ action: 'approve_quote', id });
}

test('CRM 接受原有登录与同源授权，项目人员只能处理授权范围内的商机', async t => {
  const api = await fixture(t);
  api.expect(await api.request('/api/crm', { actor: null }), 401);
  api.expect(await api.request('/api/crm', { actor: 'unknown' }), 401);
  api.expect(await api.request('/api/crm', {
    method: 'POST', headers: { Origin: 'https://not-the-fixture.example' }, body: { action: 'save_client', name: '不允许跨站写' },
  }), 403);
  api.expect(await api.request('/api/crm', {
    actor: null, method: 'POST', headers: { Cookie: 'session=qa-crm-admin' }, body: { action: 'save_client', name: '缺少 CSRF' },
  }), 403);
  const allowed = api.expect(await api.request('/api/crm', {
    actor: null, method: 'POST', headers: { Cookie: 'session=qa-crm-admin', 'X-CSRF-Token': 'qa-crm-csrf', Origin: api.base },
    body: { action: 'save_client', name: '广告客户甲' },
  }));
  assert.ok(allowed.id);
  const beforeActivity = await api.ledger();
  assert.equal(beforeActivity.records.filter(row => row.kind === 'contact' && row.name === '广告客户甲').length, 1);
  assert.equal(beforeActivity.records.length, 1);
  await api.command({ action: 'save_client', name: '非管理员不可新建' }, 'companion', 403);
  const first = await api.command({ action: 'save_opportunity', title: '项目人员甲的商机', clientId: allowed.id }, 'companion');
  const second = await api.command({ action: 'save_opportunity', title: '项目人员乙的商机', clientId: allowed.id }, 'other');
  assert.deepEqual((await api.read('companion')).opportunities.map(row => row.id), [first.id]);
  assert.deepEqual((await api.read('other')).opportunities.map(row => row.id), [second.id]);
  assert.equal((await api.read()).opportunities.length, 2);
  await api.command({ action: 'save_opportunity', id: first.id, title: '另一成员不能修改', clientId: allowed.id }, 'other', [403, 404]);
  const quote = await addQuote(api, first.id, 'companion');
  assert.equal(byId((await api.read('companion')).quotes, quote.id).status, 'draft');
  assert.ok(!byId((await api.read('other')).quotes, quote.id));
  await api.command({ action: 'approve_quote', id: quote.id }, 'companion', 403);
  await api.command({ action: 'mark_won', id: first.id }, 'companion', 403);
  assert.deepEqual(await api.ledger(), beforeActivity, '共用正式往来对象，商机和报价草稿不写项目或会计记录');
});

test('报价金额用整数分，版本可追溯，赢单后直接打开同一个旧账项目', async t => {
  const api = await fixture(t);
  const { id: clientId } = await api.command({ action: 'save_client', name: '雪山汽水品牌公司', notes: '品牌视频年度供应商比稿' });
  const { id: brandId } = await api.command({ action: 'save_brand', clientId, name: '雪山汽水' });
  const { id: departmentId } = await api.command({ action: 'save_department', clientId, name: '市场营销部' });
  const { id: personId } = await api.command({ action: 'save_person', clientId, name: '测试市场负责人' });
  const { id } = await api.command({
    action: 'save_opportunity', title: '新品上市广告片', clientId, brandId, departmentId, personId,
    stage: 'brief', owner: '项目经理', followUpDate: '2026-12-19', expectedCents: 550001, closeDate: '2026-12-22', probability: 70,
  });
  const opportunity = byId((await api.read()).opportunities, id);
  assert.equal(opportunity.clientId, clientId);
  assert.equal(opportunity.brandId, brandId);
  assert.equal(opportunity.departmentId, departmentId);
  assert.equal(opportunity.personId, personId);
  assert.equal(opportunity.expectedCents, 550001);
  await api.command({ action: 'save_brief', id, brief: {
    objective: '让新品主张被记住', audience: '城市年轻家庭', deliverables: '主片及短版', channels: '社交平台',
    timing: '新品发布前完成', budgetNotes: '报价按两版交付计算', notes: '避免历史素材误用',
  } });
  assert.equal(byId((await api.read()).opportunities, id).brief?.deliverables, '主片及短版');

  const initial = await api.ledger();
  const first = await addQuote(api, id, 'admin', [item('剪辑', 3, 33333), item('混音', 2, 8888)]);
  const original = byId((await api.read()).quotes, first.id);
  assert.equal(original.version, 1);
  assert.equal(original.amountCents, 117775);
  assert.equal(original.items[0].amountCents, 99999);
  await api.command({ action: 'mark_won', id }, 'admin', [400, 409]);
  await approveQuote(api, first.id);
  await api.command({ action: 'save_quote', id: first.id, opportunityId: id, title: '已经审批的版本不应被覆盖', items: [item('其他', 1, 100)] }, 'admin', [400, 409]);
  const second = await api.command({ action: 'revise_quote', id: first.id });
  const newDraft = byId((await api.read()).quotes, second.id);
  assert.equal(newDraft.version, 2);
  assert.equal(newDraft.status, 'draft');
  await api.command({ action: 'mark_won', id }, 'admin', [400, 409]);
  await api.command({ action: 'save_quote', id: second.id, opportunityId: id, title: '制作报价修订', items: [item('全案制作', 1, 180001)] });
  await approveQuote(api, second.id);
  const approved = await api.read();
  assert.equal(byId(approved.quotes, first.id).amountCents, original.amountCents);
  assert.equal(byId(approved.quotes, second.id).amountCents, 180001);
  assert.deepEqual(await api.ledger(), initial);

  const won = await api.command({ action: 'mark_won', id });
  assert.ok(won.projectId);
  const closed = byId((await api.read()).opportunities, id);
  assert.equal(closed.stage, 'won');
  assert.equal(closed.projectId, won.projectId);
  const ledger = await api.ledger();
  const realProject = byId(ledger.records.filter(row => row.kind === 'project'), won.projectId);
  assert.equal(realProject.name, opportunity.title);
  assert.match(realProject.code, /\d/);
  assert.equal(realProject.contract, 0, '批准报价不等于签约金额');
  assert.equal(realProject.budget, 0, '批准报价不替财务设定成本预算');
  assert.equal(ledger.records.filter(row => row.kind === 'project').length, 1);
  assert.deepEqual(ledger.records.filter(row => ['entry','payroll','labor','adjustment','contract'].includes(row.kind)), []);
  const legacyProject = api.expect(await api.request(`/api/projects/overview?projectId=${encodeURIComponent(won.projectId)}`));
  assert.equal(legacyProject.project.id, won.projectId);
  assert.equal(legacyProject.project.code, realProject.code);
  const repeat = await api.command({ action: 'mark_won', id, revision: approved.revision });
  assert.equal(repeat.projectId, won.projectId);
  assert.equal((await api.ledger()).records.filter(row => row.kind === 'project').length, 1);
});

test('CRM 可以安全关联已有同客户项目，不能误接另一客户的原账项目', async t => {
  const api = await fixture(t);
  const contact = { id: 'old-client-a', kind: 'contact', name: '原账客户一', role: '客户' };
  const other = { id: 'old-client-b', kind: 'contact', name: '原账客户二', role: '客户' };
  const project = { id: 'old-project-a', kind: 'project', code: 'pending', name: '旧片场项目', contactId: contact.id, budget: 8800, contract: 10000, rate: 6, status: '制作中' };
  const otherProject = { ...project, id: 'old-project-b', name: '另一客户旧项目', contactId: other.id };
  await api.ledger({ method: 'POST', body: { revision: 0, ops: [contact, other, project, otherProject].map(record => ({ action: 'save', record })) } });
  const legacyBefore = await api.ledger();
  const client = await api.command({ action: 'save_client', contactId: contact.id, name: contact.name });
  const { id } = await api.command({ action: 'save_opportunity', title: '原客户继续合作', clientId: client.id });
  const quote = await addQuote(api, id);
  await approveQuote(api, quote.id);

  await api.command({ action: 'mark_won', id, projectId: otherProject.id }, 'admin', [400, 409]);
  const match = await api.command({ action: 'mark_won', id, projectId: project.id });
  assert.equal(match.projectId, project.id);
  assert.equal(byId((await api.read()).opportunities, id).projectId, project.id);
  assert.deepEqual(await api.ledger(), legacyBefore, '关联已有只确定关系，不改旧项目和旧账版本');
  const conflictingRepeat = await api.command({ action: 'mark_won', id, projectId: otherProject.id }, 'admin', 409);
  assert.ok(conflictingRepeat.error);
  assert.deepEqual(await api.ledger(), legacyBefore);
});

test('拒绝过期 CRM 更新，输单原因留档且不创建财务项目', async t => {
  const api = await fixture(t);
  const { id: clientId } = await api.command({ action: 'save_client', name: '测试输单客户' });
  const beforeOpportunity = await api.ledger();
  const { id } = await api.command({ action: 'save_opportunity', title: '过期报价商机', clientId });
  const stale = (await api.read()).revision;
  await api.command({ action: 'save_opportunity', id, title: '当前报价商机', clientId });
  await api.command({ action: 'save_opportunity', id, title: '不应覆盖当前名称', clientId, revision: stale }, 'admin', 409);
  assert.equal(byId((await api.read()).opportunities, id).title, '当前报价商机');
  await api.command({ action: 'mark_lost', id, lossReason: ' ' }, 'admin', [400, 409]);
  await api.command({ action: 'mark_lost', id, lossReason: '客户暂停投放计划' });
  const lost = byId((await api.read()).opportunities, id);
  assert.equal(lost.stage, 'lost');
  assert.equal(lost.lossReason, '客户暂停投放计划');
  assert.ok(!lost.projectId);
  assert.deepEqual(await api.ledger(), beforeOpportunity);
});

test('同一正式项目的供应商报价、采购和版本化交付不会自动入账', async t => {
  const api = await fixture(t);
  const vendor = { id: 'qa-real-vendor', kind: 'contact', name: '现有摄影供应商', role: '供应商' };
  await api.ledger({ method: 'POST', body: { revision: 0, ops: [{ action: 'save', record: vendor }] } });
  const client = await api.command({ action: 'save_client', name: '制作合作测试客户' });
  const { id } = await api.command({ action: 'save_opportunity', title: '旺季品牌制作项目', clientId: client.id });
  const clientQuote = await addQuote(api, id);
  await approveQuote(api, clientQuote.id);
  const { projectId } = await api.command({ action: 'mark_won', id });
  const ledgerBefore = await api.ledger();
  assert.ok(byId(ledgerBefore.records, projectId));

  const route = '/api/crm/operations';
  const ops = async (body, actor = 'admin', status = 200) => api.expect(await api.request(route, { actor, method: 'POST', body }), status);
  api.expect(await api.request(route, { actor: null }), 401);
  await ops({ action: 'save_bid', projectId, supplierId: 'not-a-vendor', title: '无效供应商', amount: '3.10' }, 'companion', 400);
  const bid = await ops({ action: 'save_bid', projectId, supplierId: vendor.id, title: '主摄影报价', amount: '3500.27' }, 'companion');
  const order = await ops({ action: 'create_order', bidId: bid.id, title: '摄影采购', due: '2026-12-22' }, 'companion');
  assert.equal((await ops({ action: 'create_order', bidId: bid.id }, 'companion')).id, order.id);
  await ops({ action: 'advance_order', id: order.id, status: 'signed' }, 'companion', 403);
  await ops({ action: 'advance_order', id: order.id, status: 'received' }, 'admin', 409);
  await ops({ action: 'advance_order', id: order.id, status: 'signed' });
  await ops({ action: 'advance_order', id: order.id, status: 'received' });

  const first = await ops({ action: 'publish_delivery', projectId, title: '主片初版', link: 'https://assets.example.test/first' }, 'companion');
  await ops({ action: 'review_delivery', id: first.id, status: 'accepted' }, 'companion', 403);
  await ops({ action: 'review_delivery', id: first.id, status: 'needsChanges', feedback: '缩短开头两个镜头' });
  const second = await ops({ action: 'publish_delivery', projectId, packageId: first.packageId, title: '主片修订版', link: 'https://assets.example.test/final' }, 'companion');
  assert.equal(second.version, 2);
  await ops({ action: 'review_delivery', id: first.id, status: 'accepted' }, 'admin', 409);
  await ops({ action: 'review_delivery', id: second.id, status: 'accepted', feedback: '同意交付' });

  const dashboard = api.expect(await api.request(route));
  const bidRow = byId(dashboard.bids, bid.id);
  const orderRow = byId(dashboard.purchaseOrders, order.id);
  assert.equal(bidRow.status, 'selected');
  assert.equal(orderRow.status, 'received');
  assert.equal(orderRow.amount, 3500.27);
  assert.equal(orderRow.projectId, projectId);
  assert.equal(orderRow.supplierId, vendor.id);
  assert.equal(orderRow.bidId, bid.id);
  assert.equal(byId(dashboard.deliveries, first.id).status, 'needsChanges');
  assert.equal(byId(dashboard.deliveries, second.id).status, 'accepted');
  assert.equal(dashboard.audit.find(row => row.entityId === second.id && row.action === 'review').actorId, accounts.admin.id);
  assert.deepEqual(await api.ledger(), ledgerBefore, '采购承诺和验收不替代人为确认发生的应收、应付和资金记录');
});
