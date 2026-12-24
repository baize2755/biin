const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require(path.join(path.dirname(process.env.TSC_PATH), 'typescript.js'));
const core = name => require(path.join(process.env.CORE_BUILD_DIR, name + '.js'));
const guide = core('NetworkGuide');
const source = fs.readFileSync(path.join(__dirname, '../entry/src/main/ets/pages/OpcNetwork.ets'), 'utf8');
const me = '123456', partner = '234567';
const received = { from: partner, to: me, id: 'a', projectId: 'p', due: '2026-10-12', status: 'invited', version: 2 };
const sent = { from: me, to: partner, id: 'b', projectId: 'q', due: '2026-09-01', payDue: '2026-10-01', status: 'approved' };
function state(orders = [received, sent]) {
  return { connected: true, origin: 'https://desk.example', me: { code: me }, orders, capabilities: {},
    members: [{ code: partner, available: true, version: 2,
      services: [{ id: 's', name: '剪辑', priceCents: 10000, unit: '套' }] }] };
}

// Run the actual page controller with an in-memory workspace. No network or device access.
const result = ts.transpileModule(source.split('  @Builder')[0]
  .replace(/^[ \t]*(?:@\w+(?:\([^\n]*?\))?\s*)+/gm, '')
  .replace('struct OpcNetwork', 'export class OpcNetwork') + '\n}', {
    reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS }
  });
assert.equal(result.diagnostics.length, 0);
function controller(response = state()) {
  const posts = [], exports = {}, routes = [];
  const app = { scope: 'ws', snapshot: { records: [{ kind: 'project', id: 'p', code: 'P', name: '内部项目' }] },
    client: { workspaceGet: async () => response,
      workspacePost: async (route, body) => { posts.push({ route, body }); return state(); } },
    async refresh() {} };
  const deps = { '@kit.ArkUI': { router: { pushUrl: async route => routes.push(route) } }, '../services/AppController': { appController: app }, '@kit.ArkTS': { util: { generateRandomUUID: () => 'uuid' } } };
  const dep = id => id.startsWith('../core/') ? core(path.basename(id)) : deps[id] || {};
  new Function('exports', 'require', 'Scroller', 'Edge', result.outputText)(
    exports, dep, class { scrollEdge() {} }, { Top: 0 });
  const page = Object.assign(new exports.OpcNetwork(), { network: guide.readNetworkDesk(response), locked: false,
    scope: app.scope, records: app.snapshot.records });
  return { page, app, posts, routes };
}

test('仅预览协作站点，确认公开资料前不传输邀请，重复点击只发一次', async () => {
  const ticket = 'x'.repeat(43), link = 'https://desk.example:8443/#join=' + ticket;
  assert.equal(guide.inviteSite('  ' + link), 'https://desk.example:8443');
  assert.equal(guide.localInvite(guide.inviteSite('http://127.0.0.1:8790/#join=' + ticket)), true);
  for (const bad of ['http://desk.example', 'https://a:99999', 'https://a/b', 'https://a@b', 'https://a?q=x']) {
    assert.equal(guide.inviteSite(bad + '/#join=' + ticket), '');
  }
  const { page, posts } = controller({ connected: false, members: [], orders: [] });
  page.invitation = 'https://desk.example';
  page.previewInvitation();
  assert.equal(page.screen, 'dashboard');
  page.invitation = link;
  page.previewInvitation();
  assert.equal(page.screen, 'join');
  page.join();
  assert.equal(posts.length, 0);
  page.joinName = '  工作室  ';
  page.join();
  page.join();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(posts, [{ route: '/ledger/api/opc/join', body: { invitation: link, name: '工作室', city: '' } }]);
  assert.equal(page.invitation, '');
  assert.equal(page.screen, 'dashboard');
});

test('锁定时清除邀请、接入资料与委托，不能被晚到的响应恢复', async () => {
  const { page } = controller();
  const pending = page.load();
  Object.assign(page, { locked: true, issued: 'ticket', invitation: 'ticket', joinName: '工作室', orderId: 'a' });
  page.lockChanged();
  await pending;
  assert.equal(page.network, undefined);
  assert.equal(page.issued + page.invitation + page.joinName + page.orderId, '');
  assert.deepEqual(page.records, []);
});

test('按双方身份、版本及项目选择下一单，付款用约定付款日，待办与详情阶段一致', () => {
  const rows = guide.readNetworkDesk(state([received, sent, { ...received, status: 'settled', version: 1 },
    { ...sent, id: 'c', from: '456789' }, { ...sent, id: 'd', to: me }])).orders;
  assert.deepEqual(rows, [received, sent]);
  assert.equal(guide.nextOrder(rows, me, ''), sent);
  assert.equal(guide.nextOrder(rows, me, 'p'), received);
  assert.equal(guide.orderDue(sent), sent.payDue);
  assert.equal(guide.nextOrder(rows, me, 'z'), undefined);
  assert.deepEqual(guide.readNetworkDesk({ ...state(), revoked: true }).orders, []);
  assert.equal(guide.stepLabel(sent, me, true), '待我登记付款');
  assert.equal(guide.stepLabel(sent, partner, true), '等对方付款');
  assert.equal(guide.stepLabel({ ...received, quote: {} }, me, true), '等对方确认报价');
  assert.match(guide.stepHint(sent, me, true), /先完成实际付款/);
  assert.deepEqual(['invited', 'revision', 'delivered', 'settled', 'cancelled'].map(status =>
    guide.orderStage({ status })), [1, 2, 3, 4, 0]);
});

test('收发入口和深链只打开预览，刷新不重新进入已退出的协作单', async () => {
  const { page, posts } = controller();
  page.chooseInbox();
  assert.equal(page.recipient, false);
  page.nextDetails();
  assert.equal(page.screen, 'order');
  assert.equal(page.primaryAction(), 'pay');
  await page.back();
  await page.load();
  assert.equal(page.screen, 'dashboard');
  page.projectId = 'p';
  page.resetList();
  assert.deepEqual(page.shownOrders(true), [received]);
  assert.deepEqual(page.shownOrders(false), []);
  page.orderId = 'a';
  await page.load();
  assert.equal(page.screen, 'order');
  assert.equal(page.primaryAction(), 'accept');
  assert.deepEqual(page.otherActions(), ['quote', 'decline', 'bind']);
  page.network.capabilities.receive = false;
  assert.equal(page.primaryAction(), '');
  assert.deepEqual(page.otherActions(), ['decline', 'bind']);
  page.beginAction('accept');
  assert.equal(page.screen, 'order');
  assert.equal(posts.length, 0);
});

test('委托逐步核对权限、项目、服务、交付、共享，返回保留草稿且不会自动发送', async () => {
  const { page, posts } = controller();
  page.choosePartner(partner);
  page.network.capabilities.order = false;
  page.startOrder();
  assert.equal(page.screen, 'partner');
  page.network.capabilities.order = true;
  page.partner().available = false;
  assert.equal(page.canOrder(), false);
  page.partner().available = true;
  page.startOrder();
  page.moveToStep(2);
  assert.match(page.error, /项目/);
  page.setField('projectId', 'p');
  page.moveToStep(2);
  assert.match(page.error, /服务/);
  page.setQuantity('s', '2');
  page.moveToStep(2);
  assert.equal(page.composeStep, 2);
  page.moveToStep(3);
  assert.match(page.error, /工作范围/);
  page.setField('title', '成片');
  page.setField('scope', '按约定完成');
  page.moveToStep(3);
  assert.equal(page.composeStep, 3);
  page.reviewOrder();
  assert.equal(page.screen, 'review');
  assert.equal(page.reviewed, false);
  assert.equal(page.reviewedPacket.amountCents, 20000);
  assert.equal(page.reviewedPacket.projectView.details, undefined);
  assert.equal(page.reviewedPacket.projectView.name, '成片');
  assert.equal(page.reviewedPacket.projectView.allowCost, false);
  page.reviewed = true;
  await page.back();
  await page.back();
  assert.equal(page.composeStep, 2);
  assert.equal(page.reviewed, false);
  assert.equal(page.quantity('s'), 2);
  assert.equal(page.requestId, 'uuid');
  assert.equal(posts.length, 0);
  assert.ok(source.includes("this.primary('确认发送委托', (): boolean => this.reviewed"));
});


test('只有明确核对过的本单才允许发送，连点不重复提交，回执定位到发出的单', async () => {
  const { page, posts, app } = controller();
  page.projectId = 'p';
  page.choosePartner(partner);
  page.startOrder();
  page.setQuantity('s', '1');
  page.moveToStep(2);
  page.setField('title', '成片');
  page.setField('scope', '交付原件');
  page.setField('publicName', '共享标题');
  page.moveToStep(3);
  page.reviewOrder();
  await page.sendReviewedOrder();
  assert.equal(posts.length, 0);
  page.reviewed = true;
  page.network.capabilities.order = false;
  await page.sendReviewedOrder();
  assert.equal(posts.length, 0);
  page.network.capabilities.order = true;
  app.client.workspacePost = async (route, body) => {
    posts.push({ route, body });
    return state([{ ...sent, status: 'invited', projectId: 'p', id: me + '-' + body.requestId }]);
  };
  await Promise.all([page.sendReviewedOrder(), page.sendReviewedOrder()]);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].route, '/ledger/api/opc/order');
  assert.equal(posts[0].body.projectView.name, '共享标题');
  assert.equal(page.orderId, me + '-uuid');
  assert.equal(page.screen, 'order');
  assert.equal(page.recipient, false);
  assert.equal(page.message, '委托已发出');
});

test('原号断开或失效时引导管理连接，禁止提交普通邀请，回到协作页重读状态', async () => {
  for (const previous of [{ previous: { code: me, origin: 'https://opaque.example', revision: 'opaque' } }, { revoked: true }]) {
    const { page, app, posts, routes } = controller({ connected: false, ...previous, orders: [], members: [] });
    assert.equal(page.network.previousCode, previous.previous?.code || '');
    assert.equal(page.needsRecovery(), true);
    page.invitation = 'https://desk.example/#join=' + 'x'.repeat(43);
    page.joinName = '工作室';
    page.issued = 'secret';
    page.previewInvitation();
    assert.equal(page.screen, 'dashboard');
    page.screen = 'join';
    page.join();
    page.screen = 'dashboard';
    await Promise.all([page.manageConnection(), page.manageConnection()]);
    assert.equal(page.invitation + page.issued, '');
    assert.deepEqual(routes, [{ url: 'pages/Workbench', params: { section: 'opc-network' } }]);
    app.client.workspaceGet = async path => { assert.equal(path, '/ledger/api/opc/state'); return state(); };
    page.onPageShow();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(page.network.connected, true);
    assert.equal(page.needsRecovery(), false);
    assert.deepEqual(posts, []);
  }
});

test('网络失联时停止展示旧协作单，允许查看同工作台管理页，锁定和切换账套均拦截', async () => {
  const { page, app, posts, routes } = controller();
  app.client.workspaceGet = async () => { throw new Error('网络中断'); };
  await page.load();
  assert.equal(page.network, undefined);
  assert.match(source, /管理连接/);
  page.locked = true;
  await page.manageConnection();
  page.locked = false;
  app.scope = 'other';
  await page.manageConnection();
  assert.deepEqual(routes, []);
  app.scope = 'ws';
  await page.manageConnection();
  assert.deepEqual(routes, [{ url: 'pages/Workbench', params: { section: 'opc-network' } }]);
  assert.deepEqual(posts, []);
});
