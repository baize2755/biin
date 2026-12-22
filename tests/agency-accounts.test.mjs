import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createAgencyAccounts, effectiveAgencyPermissions } from '../cloud/agency-accounts.mjs';
import { LocalStore, OWNER } from '../desktop/store.mjs';

const codeRoot = fileURLToPath(new URL('..', import.meta.url));
const xiaoBaiAdmin = { Authorization: 'Bearer qa-xiaobai-admin' };
const xiaoBaiDevice = { Authorization: 'Bearer qa-xiaobai-device' };
const sessionName = 'baicework_session';
const samplePassword = 'QA-only-BAICE-Password-2468';
const secondPassword = 'QA-only-Second-Password-9753';

async function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'baicework-accounts-qa-'));
  const upstreamCalls = [];
  const identity = http.createServer((req, res) => {
    req.resume();
    const authorized = req.headers.authorization;
    const usedCookie = req.headers.cookie === 'session=xiaobai-qa';
    const id = authorized === xiaoBaiAdmin.Authorization || usedCookie ? 'qa-xiaobai-admin' :
      authorized === xiaoBaiDevice.Authorization ? 'qa-xiaobai-device' : null;
    const role = id === 'qa-xiaobai-admin' ? 'admin' : 'companion';
    upstreamCalls.push({ route: req.url, method: req.method, id });
    const status = req.url !== '/api/integrations/ledger/auth' ? 404 : !id ? 401 :
      usedCookie && req.method !== 'GET' && req.headers['x-csrf-token'] !== 'qa-csrf' ? 403 : 200;
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(status === 200 ? { id, role } : { error: 'Loopback QA upstream rejected' }));
  });
  let daemon, origin;
  async function stop() {
    if (daemon && daemon.exitCode === null && daemon.signalCode === null) {
      const exited = once(daemon, 'exit');
      daemon.kill('SIGTERM');
      await exited;
    }
  }
  t.after(async () => {
    await stop();
    identity.closeAllConnections();
    if (identity.listening) await new Promise(resolve => identity.close(resolve));
    fs.rmSync(directory, { force: true, recursive: true });
  });
  identity.listen(0, '127.0.0.1');
  await once(identity, 'listening');

  async function start() {
    daemon = spawn(process.execPath, ['cloud/server.mjs'], {
      cwd: codeRoot,
      env: {
        ...process.env,
        LEDGER_DATA_DIR: directory,
        LEDGER_HOST: '127.0.0.1',
        LEDGER_PORT: '0',
        LEDGER_BRIDGE_TOKEN: 'only-a-local-test-fixture-'.repeat(2),
        AI_INTERNAL_URL: `http://127.0.0.1:${identity.address().port}`,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    origin = await new Promise((resolve, reject) => {
      let stdout = '', stderr = '';
      const abort = AbortSignal.timeout(9000);
      daemon.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-3000); });
      daemon.stdout.on('data', chunk => {
        stdout = (stdout + chunk).slice(-3000);
        const ready = stdout.match(/ready port=(\d+)/);
        if (ready) resolve(`http://127.0.0.1:${ready[1]}`);
      });
      daemon.once('error', reject);
      daemon.once('exit', code => reject(Error(`Temporary QA child exited (${code}): ${stderr}`)));
      abort.addEventListener('abort', () => reject(Error(`Temporary QA child not ready: ${stderr}`)), { once: true });
    });
  }

  async function request(route, { body, headers = {}, method = body === undefined ? 'GET' : 'POST' } = {}) {
    const form = body instanceof FormData;
    const res = await fetch(origin + route, {
      method,
      redirect: 'manual',
      signal: AbortSignal.timeout(6000),
      headers: {
        ...(method === 'POST' ? { Origin: origin } : {}),
        ...(body === undefined || form ? {} : { 'Content-Type': 'application/json' }),
        ...headers,
      },
      body: body === undefined || form ? body : JSON.stringify(body),
    });
    const type = res.headers.get('content-type') || '';
    const value = type.includes('application/json') ? await res.json() : await res.text();
    return { value, status: res.status, headers: res.headers };
  }

  await start();
  return {
    request,
    upstreamCalls,
    async restart() { await stop(); await start(); },
  };
}

function verify(response, status = 200) {
  const statuses = Array.isArray(status) ? status : [status];
  const description = typeof response.value === 'object' ?
    String(response.value?.error || response.value?.message || '').slice(0, 180) : String(response.value).slice(0, 120);
  assert.ok(statuses.includes(response.status), `Expected HTTP ${statuses.join('/')} but got ${response.status}. ${description}`);
  return response.value;
}

function cookie(response) {
  const header = response.headers.getSetCookie().find(value => value.startsWith(`${sessionName}=`));
  assert.ok(header, 'Expected a session cookie');
  assert.match(header, /(?:^|;\s*)HttpOnly(?:;|$)/i);
  assert.match(header, /(?:^|;\s*)SameSite=Lax(?:;|$)/i);
  assert.match(header, /(?:^|;\s*)Path=\/ledger(?:;|$)/i);
  return { Cookie: header.split(';')[0] };
}

async function activate(app, token, password = samplePassword) {
  const response = await app.request('/auth/activate', { body: { token, password } });
  const state = verify(response);
  assert.equal(state.authenticated, true);
  assert.ok(state.actor?.id);
  assert.ok(!('sessionToken' in state));
  assert.ok(!JSON.stringify(state).includes(password));
  return { headers: cookie(response), actor: state.actor };
}

async function invite(app, identity, details) {
  const invitation = verify(await app.request('/api/accounts', { headers: identity, body: { action: 'invite', ...details } }));
  assert.ok(invitation.account?.id);
  assert.equal(typeof invitation.activationToken, 'string');
  assert.ok(invitation.activationToken.length >= 24);
  return invitation;
}

const organization = (id, name, role) => ({ id, kind: 'contact', name, role });
const project = (id, name, contactId) => ({ id, kind: 'project', name, contactId, code: 'pending', contract: 0, budget: 0, rate: 6, status: '制作中' });
const clientA = organization('qa-client-a', '测试客户甲', '客户');
const clientB = organization('qa-client-b', '测试客户乙', '客户');
const vendorA = organization('qa-vendor-a', '测试供应商甲', '供应商');
const vendorB = organization('qa-vendor-b', '测试供应商乙', '供应商');
const projectA = project('qa-project-a', '客户甲广告片', clientA.id);
const projectB = project('qa-project-b', '客户乙广告片', clientB.id);

async function seed(app) {
  return verify(await app.request('/api/data', { headers: xiaoBaiAdmin, body: {
    revision: 0, ops: [clientA, clientB, vendorA, vendorB, projectA, projectB].map(record => ({ action: 'save', record })),
  } }));
}

const actorOptions = (username, roles, supplierIds = [], clientIds = [], overrides = {}) => ({
  username, displayName: username, roles, supplierIds, clientIds, overrides,
});

async function login(app, username, password = samplePassword) {
  const response = await app.request('/auth/login', { body: { username, password } });
  const body = verify(response);
  assert.equal(body.authenticated, true);
  assert.ok(!('sessionToken' in body));
  assert.ok(!JSON.stringify(body).includes(password));
  return { headers: cookie(response), actor: body.actor };
}

async function loggedOut(app, headers) {
  const body = verify(await app.request('/auth/me', { headers }), [200, 401]);
  assert.notEqual(body.authenticated, true);
  assert.ok(!body.actor);
}

async function administration(app, headers, body, status = 200) {
  return verify(await app.request('/api/accounts', { headers, body }), status);
}

test('过期激活和登录会话不能使用，账库中不保存原始令牌或明文密码', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'baicework-account-expiry-qa-'));
  const store = new LocalStore(directory);
  t.after(() => { store.close(); fs.rmSync(directory, { force: true, recursive: true }); });
  let epoch = Date.parse('2026-12-01T04:00:00Z');
  const service = createAgencyAccounts({ store, now: () => epoch, activationTtlMs: 2000, sessionTtlMs: 3000 });
  const bootstrap = { id: 'qa-bootstrap-owner', source: 'bootstrap', role: 'admin' };
  const invalid = action => assert.throws(action, error => error.status === 400);
  invalid(() => service.command(bootstrap, { action: 'invite', ...actorOptions('no-binding', ['supplier']) }));
  invalid(() => service.command(bootstrap, { action: 'invite', ...actorOptions('unsafe-role', ['client'], [], [], { 'finance.read': 'allow' }) }));
  const permissions = effectiveAgencyPermissions({
    roles: ['sales','producer','supplier'], supplierIds: [vendorA.id], overrides: { 'project.read': 'deny' },
  });
  assert.ok(permissions.includes('sales.read') && permissions.includes('project.write') && permissions.includes('portal.supplier'));
  assert.ok(!permissions.includes('project.read'));

  const expired = service.command(bootstrap, { action: 'invite', ...actorOptions('qa-expired', ['sales']) });
  epoch += 2001;
  await assert.rejects(service.activate({ token: expired.activationToken, password: samplePassword }), error => error.status === 400);
  const replacement = service.command(bootstrap, { action: 'reset', id: expired.account.id });
  const inviteEntry = store.sqlite.prepare('SELECT token_hash FROM agency_account_activations WHERE account_id=?').get(expired.account.id);
  assert.match(inviteEntry.token_hash, /^[a-f0-9]{64}$/);
  assert.ok(inviteEntry.token_hash !== replacement.activationToken);
  const active = await service.activate({ token: replacement.activationToken, password: samplePassword });
  assert.equal(service.authenticate(active.sessionToken)?.id, expired.account.id);
  const storedAccount = store.sqlite.prepare('SELECT password_hash FROM agency_accounts WHERE id=?').get(expired.account.id);
  const storedSession = store.sqlite.prepare('SELECT token_hash FROM agency_account_sessions WHERE account_id=?').get(expired.account.id);
  assert.ok(storedAccount.password_hash.startsWith('scrypt$') && !storedAccount.password_hash.includes(samplePassword));
  assert.match(storedSession.token_hash, /^[a-f0-9]{64}$/);
  assert.ok(storedSession.token_hash !== active.sessionToken);
  epoch += 3001;
  assert.equal(service.authenticate(active.sessionToken), null);
});

test('旧版待开通所有者保留账号身份，普通邀请和已经开通账号的重置仍然有效', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'baicework-account-upgrade-qa-'));
  const store = new LocalStore(directory);
  t.after(() => { store.close(); fs.rmSync(directory, { force: true, recursive: true }); });
  const previous = createAgencyAccounts({ store });
  const bootstrap = { id: 'system-first-run', source: 'bootstrap', role: 'admin' };
  const reserved = previous.command(bootstrap, { action: 'invite', ...actorOptions('admin', ['admin']) });
  store.sqlite.exec('DROP TABLE agency_first_owner_setup');
  const service = createAgencyAccounts({ store });

  const oldActivation = { token: reserved.activationToken, password: samplePassword };
  await assert.rejects(service.activate(oldActivation), { status: 400 });
  const link = service.issueSetup();
  const legacyInvitation = store.sqlite.prepare('SELECT 1 FROM agency_account_activations WHERE account_id=?');
  assert.equal(legacyInvitation.get(reserved.account.id), undefined);
  const setup = service.exchangeSetup(link.token);
  const owner = await service.completeSetup({
    username: 'qa-first-owner', password: samplePassword, brand: '测试工作室', month: '2026-12',
  }, { token: setup.token });
  assert.equal(owner.actor.id, reserved.account.id);
  assert.equal(owner.actor.username, 'qa-first-owner');
  assert.equal(owner.actor.isWorkspaceOwner, true);

  const invite = service.command(owner.actor, { action: 'invite', ...actorOptions('qa-member', ['sales']) });
  const member = await service.activate({ token: invite.activationToken, password: samplePassword });
  assert.equal(member.actor.id, invite.account.id);
  assert.equal(member.actor.isWorkspaceOwner, false);
  const reset = service.command(owner.actor, { action: 'reset', id: owner.actor.id });
  assert.throws(() => service.issueSetup(), { status: 409 });
  const restored = await service.activate({ token: reset.activationToken, password: secondPassword });
  assert.equal(restored.actor.id, owner.actor.id);
  assert.equal(restored.actor.isWorkspaceOwner, true);
});

test('首位所有者的账套配置写入失败会整体回滚，还可用原开通会话重试', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'baicework-account-setup-rollback-qa-'));
  const store = new LocalStore(directory);
  t.after(() => { store.close(); fs.rmSync(directory, { force: true, recursive: true }); });
  const service = createAgencyAccounts({ store });
  const setup = service.exchangeSetup(service.issueSetup().token);
  const fields = { username: 'qa-first-owner', password: samplePassword, brand: '联调工作室', month: '2026-12' };
  const failure = new Error('QA initializer failed after writing settings');
  function writeSettings({ brand, month }) {
    const record = { id: 'settings', kind: 'settings', workspaceName: brand, startDate: month + '-01' };
    store.sqlite.prepare('INSERT INTO ledger_records(owner,id,kind,data,updated) VALUES(?,?,?,?,?)')
      .run(OWNER, record.id, record.kind, JSON.stringify(record), fields.month + '-01T00:00:00.000Z');
    store.sqlite.prepare('INSERT INTO ledger_meta(owner,revision) VALUES(?,1)').run(OWNER);
  }

  await assert.rejects(service.completeSetup(fields, {
    token: setup.token,
    initializeWorkspace(settings) { writeSettings(settings); throw failure; },
  }), failure);
  assert.deepEqual(store.snapshot().records, []);
  assert.equal(store.revision(), 0);
  assert.equal(store.sqlite.prepare('SELECT 1 FROM agency_accounts LIMIT 1').get(), undefined);
  assert.equal(store.sqlite.prepare('SELECT 1 FROM agency_account_sessions LIMIT 1').get(), undefined);
  assert.deepEqual(service.setupSession(setup.token), { expiresAt: setup.expiresAt });

  const owner = await service.completeSetup(fields, { token: setup.token, initializeWorkspace: writeSettings });
  assert.equal(service.authenticate(owner.sessionToken)?.id, owner.actor.id);
  assert.equal(service.setupSession(setup.token), null);
  assert.equal(store.revision(), 1);
  assert.deepEqual(store.snapshot().records, [{
    id: 'settings', kind: 'settings', workspaceName: fields.brand, startDate: fields.month + '-01',
  }]);
});

test('邀请管理员设置密码，角色和组织绑定持久化，退出、重置和撤销都失效旧会话', async t => {
  const app = await fixture(t);
  await seed(app);
  await loggedOut(app, {});
  await administration(app, {}, undefined, 401);
  await administration(app, xiaoBaiDevice, undefined, 403);
  const options = actorOptions('qa-local-admin', ['admin','supplier','client'], [vendorA.id], [clientA.id]);
  const first = await invite(app, xiaoBaiAdmin, options);
  assert.ok(first.activationExpiresAt);
  assert.ok(!JSON.stringify(first.account).includes(first.activationToken));
  const active = await activate(app, first.activationToken);
  assert.equal(active.actor.id, first.account.id);
  assert.deepEqual(new Set(active.actor.roles), new Set(options.roles));
  assert.deepEqual(active.actor.supplierIds, [vendorA.id]);
  assert.deepEqual(active.actor.clientIds, [clientA.id]);
  verify(await app.request('/auth/activate', { body: { token: first.activationToken, password: secondPassword } }), [400, 401, 409, 410]);
  verify(await app.request('/auth/login', { body: { username: options.username, password: 'wrong-qa-passcode' } }), [400, 401, 403]);

  const signedIn = await login(app, options.username);
  assert.equal(signedIn.actor.id, active.actor.id);
  assert.notEqual(signedIn.headers.Cookie, active.headers.Cookie);
  const state = await administration(app, signedIn.headers);
  assert.ok(state.accounts.some(row => row.id === signedIn.actor.id));
  assert.ok(!JSON.stringify(state).includes(first.activationToken));
  assert.ok(!JSON.stringify(state).includes(samplePassword));
  await app.restart();
  const afterRestart = verify(await app.request('/auth/me', { headers: signedIn.headers }));
  assert.equal(afterRestart.authenticated, true);
  assert.deepEqual(afterRestart.actor.supplierIds, [vendorA.id]);
  assert.deepEqual(afterRestart.actor.clientIds, [clientA.id]);

  const subordinate = await invite(app, signedIn.headers, actorOptions('qa-local-vendor', ['supplier'], [vendorA.id]));
  const old = await activate(app, subordinate.activationToken);
  const anotherLogin = await login(app, 'qa-local-vendor');
  const out = await app.request('/auth/logout', { headers: old.headers, body: {} });
  verify(out, [200, 204]);
  assert.ok(out.headers.getSetCookie().some(value => value.startsWith(`${sessionName}=`) && /Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(value)));
  await loggedOut(app, old.headers);
  assert.equal(verify(await app.request('/auth/me', { headers: anotherLogin.headers })).authenticated, true);
  await administration(app, signedIn.headers, { action: 'revoke_sessions', id: subordinate.account.id });
  await loggedOut(app, anotherLogin.headers);
  const beforeReset = await login(app, 'qa-local-vendor');
  const reset = await administration(app, signedIn.headers, { action: 'reset', id: subordinate.account.id });
  assert.ok(reset.activationToken);
  await loggedOut(app, beforeReset.headers);
  verify(await app.request('/auth/login', { body: { username: 'qa-local-vendor', password: samplePassword } }), [400, 401, 403]);
  const updated = await activate(app, reset.activationToken, secondPassword);
  assert.equal(updated.actor.id, subordinate.account.id);
  await administration(app, signedIn.headers, { action: 'disable', id: subordinate.account.id });
  await loggedOut(app, updated.headers);
});

const operations = (app, body, headers = xiaoBaiAdmin, status) => app.request('/api/crm/operations', { headers, body }).then(r => verify(r, status));
const crm = (app, body, headers = xiaoBaiAdmin, status) => app.request('/api/crm', { headers, body }).then(r => verify(r, status));
const portal = (app, kind, headers, body, status) => app.request(body === undefined ? `/api/crm/portal?kind=${kind}` : '/api/crm/portal', {
  headers, body: body === undefined ? undefined : { kind, ...body },
}).then(r => verify(r, status));

async function makeOrder(app, projectId, supplierId, title, publish = true) {
  const bid = await operations(app, { action: 'save_bid', projectId, supplierId, title, amount: '245.75', notes: '内部备注，不给供应商' });
  const order = await operations(app, { action: 'create_order', bidId: bid.id, notes: '采购内部预算备注' });
  if (publish) await operations(app, { action: 'publish_to_portal', resource: 'order', id: order.id });
  return order.id;
}

async function makeDelivery(app, projectId, title, publish = true) {
  const delivery = await operations(app, { action: 'publish_delivery', projectId, title, link: 'https://assets.example.test/draft', notes: '内部反馈不对外公开' });
  if (publish) await operations(app, { action: 'publish_to_portal', resource: 'delivery', id: delivery.id });
  return delivery.id;
}

test('商务、制作、供应商多角色互不串权，明确拒绝覆盖角色分配', async t => {
  const app = await fixture(t);
  await seed(app);
  const linkedClient = await crm(app, { action: 'save_client', contactId: clientA.id });
  const managerOpportunity = await crm(app, { action: 'save_opportunity', title: '其他员工的商机', clientId: linkedClient.id });
  const ownOptions = actorOptions('qa-multiple-roles', ['sales','producer','supplier'], [vendorA.id]);
  const invitation = await invite(app, xiaoBaiAdmin, ownOptions);
  const member = await activate(app, invitation.activationToken);
  assert.deepEqual(new Set(member.actor.roles), new Set(ownOptions.roles));
  for (const key of ['sales.read','project.read','portal.supplier']) assert.ok(member.actor.permissions.includes(key), key);
  assert.ok(!member.actor.permissions.includes('accounts.manage'));
  const ownOpportunity = await crm(app, { action: 'save_opportunity', title: '本人经手商机', clientId: linkedClient.id }, member.headers);
  const ownView = await crm(app, undefined, member.headers);
  assert.ok(ownView.opportunities.some(item => item.id === ownOpportunity.id));
  assert.ok(!ownView.opportunities.some(item => item.id === managerOpportunity.id));
  await crm(app, { action: 'save_opportunity', id: managerOpportunity.id, title: '不属于当前账户', clientId: linkedClient.id }, member.headers, [403, 404]);
  await crm(app, { action: 'mark_won', id: ownOpportunity.id }, member.headers, 403);
  await administration(app, member.headers, undefined, 403);

  const vendorOrder = await makeOrder(app, projectA.id, vendorA.id, '多角色账户可确认本机构');
  const otherOrder = await makeOrder(app, projectB.id, vendorB.id, '不属于该供应商的采购内容');
  assert.deepEqual((await portal(app, 'supplier', member.headers)).items.map(row => row.id), [vendorOrder]);
  await portal(app, 'supplier', member.headers, { action: 'acknowledge', id: otherOrder }, [403, 404]);
  await portal(app, 'client', member.headers, undefined, 403);
  await operations(app, { action: 'advance_order', id: vendorOrder, status: 'signed' }, member.headers, 403);

  await administration(app, xiaoBaiAdmin, { action: 'update', id: member.actor.id, ...ownOptions, overrides: { 'portal.supplier': 'deny' } });
  await loggedOut(app, member.headers);
  const changed = await login(app, ownOptions.username);
  assert.ok(changed.actor.permissions.includes('sales.read'));
  assert.ok(changed.actor.permissions.includes('project.read'));
  assert.ok(!changed.actor.permissions.includes('portal.supplier'));
  await portal(app, 'supplier', changed.headers, undefined, 403);
  assert.deepEqual((await crm(app, undefined, changed.headers)).opportunities.map(row => row.id), [ownOpportunity.id]);
});

test('客户与供应商只能处理显式发布给绑定公司的单据，撤回和权限均由服务端执行', async t => {
  const app = await fixture(t);
  await seed(app);
  const supplierInvitation = await invite(app, xiaoBaiAdmin, actorOptions('qa-supplier-a', ['supplier'], [vendorA.id]));
  const customerInvitation = await invite(app, xiaoBaiAdmin, actorOptions('qa-customer-a', ['client'], [], [clientA.id]));
  const vendor = await activate(app, supplierInvitation.activationToken);
  const customer = await activate(app, customerInvitation.activationToken);
  const orderA = await makeOrder(app, projectA.id, vendorA.id, '给供应商甲的采购');
  const orderB = await makeOrder(app, projectB.id, vendorB.id, '给供应商乙的采购');
  const unpublishedOrder = await makeOrder(app, projectA.id, vendorA.id, '未发布采购', false);
  const deliveryA = await makeDelivery(app, projectA.id, '给客户甲的交付');
  const deliveryB = await makeDelivery(app, projectB.id, '给客户乙的交付');
  const unpublishedDelivery = await makeDelivery(app, projectA.id, '未发布交付', false);
  const beforeLedger = verify(await app.request('/api/data', { headers: xiaoBaiAdmin }));

  const orders = await portal(app, 'supplier', vendor.headers);
  assert.deepEqual(orders.organizations.map(org => org.id), [vendorA.id]);
  assert.deepEqual(orders.items.map(row => row.id), [orderA]);
  assert.deepEqual(Object.keys(orders.items[0]).sort(), [
    'acknowledgedByMe','amount','createdAt','due','id','organizationId','supplierAcknowledgedAt','title',
  ].sort());
  assert.equal(orders.items[0].acknowledgedByMe, false);
  await portal(app, 'supplier', vendor.headers, { action: 'acknowledge', id: orderB }, [403, 404]);
  await portal(app, 'supplier', vendor.headers, { action: 'acknowledge', id: unpublishedOrder }, [403, 404]);
  await portal(app, 'supplier', vendor.headers, { action: 'acknowledge', id: orderA });
  await portal(app, 'supplier', vendor.headers, { action: 'acknowledge', id: orderA });
  assert.equal((await portal(app, 'supplier', vendor.headers)).items[0].acknowledgedByMe, true);

  const deliveries = await portal(app, 'client', customer.headers);
  assert.deepEqual(deliveries.organizations.map(org => org.id), [clientA.id]);
  assert.deepEqual(deliveries.items.map(row => row.id), [deliveryA]);
  assert.ok(!JSON.stringify(deliveries).includes('内部反馈'));
  await portal(app, 'client', customer.headers, { action: 'accept', id: deliveryB }, [403, 404]);
  await portal(app, 'client', customer.headers, { action: 'accept', id: unpublishedDelivery }, [403, 404]);
  await portal(app, 'client', customer.headers, { action: 'accept', id: deliveryA, feedback: '确认交付' });
  assert.equal((await portal(app, 'client', customer.headers)).items[0].status, 'accepted');
  await portal(app, 'supplier', customer.headers, undefined, 403);
  await portal(app, 'client', vendor.headers, undefined, 403);
  await operations(app, { action: 'revoke_portal_document', resource: 'order', id: orderA });
  assert.deepEqual((await portal(app, 'supplier', vendor.headers)).items, []);
  await portal(app, 'supplier', vendor.headers, { action: 'acknowledge', id: orderA }, [403, 404]);

  const view = await operations(app);
  assert.equal(view.audit.filter(row => row.entityId === orderA && row.action === 'portal_acknowledge').length, 1);
  assert.equal(view.audit.filter(row => row.entityId === deliveryA && row.action === 'portal_review').length, 1);
  assert.deepEqual(verify(await app.request('/api/data', { headers: xiaoBaiAdmin })), beforeLedger);
});

test('本地权限覆盖直接旧接口且不污染已有小柏管理端和配套端认证', async t => {
  const app = await fixture(t);
  const seeded = await seed(app);
  const expense = {
    id: 'qa-admin-only-expense', kind: 'entry', doc: 'QA-CASH-VOUCHER', type: 'bank_fee', date: '2026-12-01',
    amount: 23, projectId: projectA.id, contactId: clientA.id, evidence: '无需发票', memo: '不应返回销售或供方的账务备注',
  };
  // Keep the existing device path eligible to write the old ledger, as in the assistant integration.
  verify(await app.request('/api/data', { headers: xiaoBaiDevice, body: { revision: seeded.revision, ops: [{ action: 'save', record: expense }] } }));
  const file = new FormData();
  file.append('file', new File(['%PDF-1.4\nOnly finance can see this.\n%%EOF'], '财务凭证.pdf', { type: 'application/pdf' }));
  const savedFile = verify(await app.request('/api/files', { headers: xiaoBaiAdmin, body: file }));
  assert.ok(savedFile.id);

  for (const [headers, role] of [[xiaoBaiAdmin, 'admin'], [xiaoBaiDevice, 'companion'], [{ Cookie: 'session=xiaobai-qa' }, 'admin']]) {
    const oldSession = verify(await app.request('/auth/me', { headers }));
    assert.equal(oldSession.actor.source, 'xiaobai');
    assert.equal(oldSession.actor.role, role);
    assert.equal(verify(await app.request('/api/mobile', { headers })).nativeContracts, true);
    assert.ok(verify(await app.request('/api/data', { headers })).records.some(row => row.id === expense.id));
  }

  const salesState = await invite(app, xiaoBaiAdmin, actorOptions('qa-native-sales', ['sales']));
  const supplierState = await invite(app, xiaoBaiAdmin, actorOptions('qa-native-supplier', ['supplier'], [vendorA.id]));
  const financeState = await invite(app, xiaoBaiAdmin, actorOptions('qa-native-finance', ['finance']));
  const sales = await activate(app, salesState.activationToken);
  const supplier = await activate(app, supplierState.activationToken);
  const finance = await activate(app, financeState.activationToken);
  const salesData = verify(await app.request('/api/data', { headers: sales.headers }));
  assert.ok(salesData.records.every(row => ['project','contact'].includes(row.kind)));
  assert.ok(!JSON.stringify(salesData).includes(expense.memo));
  assert.ok(salesData.records.filter(row => row.kind === 'project').every(row => !('budget' in row) && !('contract' in row)));
  const directProject = verify(await app.request(`/api/projects/overview?projectId=${projectA.id}`, { headers: sales.headers }));
  assert.equal(directProject.project.id, projectA.id);
  assert.ok(!Object.hasOwn(directProject,'finance'));
  assert.ok(!JSON.stringify(directProject).includes(expense.memo));
  const financeData = verify(await app.request('/api/data', { headers: finance.headers }));
  assert.ok(financeData.records.some(row => row.id === expense.id));
  assert.match(verify(await app.request(`/api/files/${savedFile.id}`, { headers: finance.headers })), /Only finance can/);

  for (const route of ['/api/data?audit=1','/api/business','/api/mobile','/api/backup',`/api/files/${savedFile.id}`]) {
    verify(await app.request(route, { headers: sales.headers }), [403, 404]);
    verify(await app.request(route, { headers: supplier.headers }), [403, 404]);
  }
  verify(await app.request('/api/data', { headers: supplier.headers }), [403, 404]);
  verify(await app.request(`/api/projects/overview?projectId=${projectA.id}`, { headers: supplier.headers }), [403, 404]);
  verify(await app.request('/api/data', {
    headers: sales.headers, body: { revision: financeData.revision, ops: [{ action: 'save', record: { ...expense, amount: 42 } }] },
  }), [403, 404]);
  verify(await app.request('/api/data', {
    headers: finance.headers, body: { revision: financeData.revision, ops: [{ action: 'save', record: { id: 'settings', kind: 'settings' } }] },
  }), [403, 404]);

  const upstreamCount = app.upstreamCalls.length;
  verify(await app.request('/api/data', { headers: { ...xiaoBaiAdmin, ...supplier.headers } }), [403, 404]);
  assert.equal(app.upstreamCalls.length, upstreamCount, '本地账号会话按自己的权限处理，不会回退到其它来源的身份');
  assert.equal(verify(await app.request('/api/data', { headers: xiaoBaiAdmin })).records.find(row => row.id === expense.id).amount, 23);
});


test('项目员工仅见分配项目；外包只读、增删改、进度与商务字段独立授权', async t=>{
 const app=await fixture(t);
 await seed(app);
 const admin=xiaoBaiAdmin;
 const account='qa-assigned';
 const data=verify(await app.request('/api/accounts',{headers:admin}));
 assert.ok(data.projects.some(p=>p.id===projectA.id));
 const base={...actorOptions(account,['contractor']),assignedProjects:[projectA.id]};
 for(const patch of [{assignedProjects:'all'},{assignedProjects:[]},{assignedProjects:['not-real']},
   {roles:['employee','finance']},{overrides:{'finance.read':'allow'}},{overrides:{'accounts.manage':'allow'}},
   {overrides:{'project.write':'allow'}},{overrides:{'project.progress':'allow','project.schedule':'deny'}}]){
  await administration(app,admin,{action:'invite',...base,...patch},400);
 }
 const invitee=await invite(app,admin,base);
 let {headers}=await activate(app,invitee.activationToken);
 const show=(projectId,expected=200)=>app.request('/api/projects/overview?projectId='+projectId,{headers}).then(r=>verify(r,expected));
 const change=async patch=>{
  const old=headers;
  await administration(app,admin,{action:'update',id:invitee.account.id,...base,...patch});
  await loggedOut(app,old);
  headers=(await login(app,account)).headers;
 };
 const cmd=(revision,action,input,expected=200,projectId=projectA.id)=>app.request('/api/projects/command',{
  headers,body:{projectId,revision,mutationId:globalThis.crypto.randomUUID(),action,input}
 }).then(r=>verify(r,expected));
 const list=verify(await app.request('/api/data',{headers})).records;
 assert.deepEqual(list.map(r=>r.id),[projectA.id]);
 assert(!list[0].contactId && !('contract' in list[0]) && !('budget' in list[0]));
 for(const api of ['/api/data?audit=1','/api/accounts','/api/crm','/api/projects/position?id='+projectA.id,'/api/opc/state','/api/drive/state','/api/backup','/api/calendar/state']){
  verify(await app.request(api,{headers}),403);
 }
 let detail=await show(projectA.id);
 assert.deepEqual(detail.plan.tasks,[]);
 for(const k of ['budgetCents','clientName','finance','contacts','contracts','documents','entries'])assert(!(k in detail));
 await show(projectB.id,403);await show('not-a-valid-project',403);
 const tsk={title:'摄影棚拍摄',phase:'shoot',startDate:'2026-12-16',endDate:'2026-12-16',location:'棚 A'};
 await cmd(detail.revision,'saveTask',tsk,403);
 await change({overrides:{'project.createTask':'allow','project.budgetTotal':'allow','project.clientName':'allow'}});
 await cmd(detail.revision,'saveTask',tsk,403,projectB.id);
 await cmd(detail.revision,'saveTask',{...tsk,done:true},403);
 detail=await cmd(detail.revision,'saveTask',tsk);
 assert.equal(detail.plan.tasks.length,1);assert.equal(detail.budgetCents,0);assert.equal(detail.clientName,clientA.name);
 assert(!JSON.stringify(detail).includes(clientB.name));
 const id=detail.plan.tasks[0].id;
 await cmd(detail.revision,'saveTask',{id,...tsk},403);
 await change({roles:['employee'],assignedProjects:'all',overrides:{}});
 assert.equal((await show(projectB.id)).project.id,projectB.id);
 await cmd(detail.revision,'updateProgress',{id,done:true,actualDate:'2026-12-16',title:'不该被接受'},403);
 detail=await cmd(detail.revision,'updateProgress',{id,done:true,actualDate:'2026-12-16'});
 assert.equal(detail.plan.tasks[0].done,true);assert(!('budgetCents' in detail));
 await cmd(detail.revision,'archiveTask',{id},403);
 await change({overrides:{'project.editTask':'allow'}});
 await cmd(detail.revision,'saveTask',{id,title:'未授权完成',done:false},403);
 await cmd(detail.revision,'saveTask',{id:'unknown',title:'未授权新增'},403);
 detail=await cmd(detail.revision,'saveTask',{id,title:'拍摄调整'});
 assert.equal(detail.plan.tasks[0].done,true);
 assert.equal(detail.plan.tasks[0].title,'拍摄调整');
 await change({overrides:{'project.schedule':'deny'}});
 assert(!('plan' in (await show(projectA.id))));
 await show(projectB.id,403);
 await change({overrides:{'project.archiveTask':'allow'}});
 await cmd(detail.revision,'saveBudget',{},403);
 detail=await cmd(detail.revision,'archiveTask',{id});
 assert.deepEqual(detail.plan.tasks,[]);
 await app.restart();
 assert.equal((await show(projectA.id)).project.name,projectA.name);
 await show(projectB.id,403);
});
