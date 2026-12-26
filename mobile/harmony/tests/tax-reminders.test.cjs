const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require(path.join(path.dirname(process.env.TSC_PATH), 'typescript.js'));
const core = name => require(path.join(process.env.CORE_BUILD_DIR, name + '.js'));
const tax = core('TaxReminders');
const calendar = core('WorkspaceCalendar');
const source = name => fs.readFileSync(path.join(__dirname, '../entry/src/main/ets', name + '.ets'), 'utf8');

function dashboard() {
  return {
    today: '2026-12-28', month: '2026-12', revision: 15, canAnalyze: true, canConfigure: true,
    profile: {
      vatType: 'general', vatCycle: 'month', citCycle: 'quarter', pit: true, stamp: false, ad: false, leadDays: 7,
      dates: { 'yearend-2026-12': '2026-12-30' }, done: {}, since: '2026-11-01'
    },
    events: [
      { id: 'input-2026-12', title: '核对进项', status: 'today', days: 0, done: false, dueDate: '2026-12-28' },
      { id: 'yearend-2026-12', title: '年末凭证清点', status: 'soon', days: 2, done: false, dueDate: '2026-12-30' },
      { id: 'vat-general-month-2026-11', title: '申报缴款', status: 'done', done: true, dueDate: '2026-12-15' }
    ],
    evidence: { rows: [{ party: '合成供应商', amountFen: 180002, missing: true, pending: false }] }
  };
}

test('移动提醒只提交核定选择，保留服务器日期和登记历史，限制日期与月份', () => {
  const data = dashboard();
  const draft = { ...tax.taxDraft(data), leadDays: '30', done: {}, notes: '不应上传' };
  const request = tax.taxRequest(data, 'configure', '', '', draft);
  assert.deepEqual(request, {
    action: 'configure', revision: 15, month: '2026-12',
    profile: { vatType: 'general', vatCycle: 'month', citCycle: 'quarter', pit: true, stamp: false, ad: false, leadDays: 30 }
  });
  for (const days of ['0', '31', '3.5', '0x4', '']) {
    assert.throws(() => tax.taxRequest(data, 'configure', '', '', { ...draft, leadDays: days }), { status: 400 });
  }
  const id = data.events[0].id;
  assert.throws(() => tax.taxRequest(data, 'date', id, '2026-02-29'), { status: 400 });
  assert.equal(tax.taxRequest(data, 'date', id, '2028-02-29').dueDate, '2028-02-29');
  assert.equal(tax.taxRequest(data, 'date', id, '').dueDate, '');
  assert.throws(() => tax.taxRequest(data, 'mark', 'unavailable'), { status: 409 });
  assert.throws(() => tax.taxPath('2026-12&month=2025-11'), { status: 400 });
  assert.equal(tax.taxPath('2025-12'), tax.TAX_API + '?month=2025-12');
});

test('摘要区分临近、过期、已登记与未设置，日历保留税务事件定位', () => {
  const data = dashboard();
  assert.match(tax.taxTeaser(data), /核对进项 · 今天/);
  assert.equal(tax.taxStatus(data.events[1]), '还剩 2 天');
  assert.equal(tax.taxStatus({ status: 'overdue' }), '已过参考日');
  assert.equal(tax.taxEvents(data, true).length, 1);
  assert.equal(tax.taxRequest(data, 'mark', data.events[2].id).done, false);
  data.profile.vatType = 'unknown';
  assert.match(tax.taxTeaser(data), /设置纳税身份/);
  assert.throws(() => tax.taxRequest(data, 'analyze'), { status: 403 });
  const event = { id: 'tax:x', ref: 'x', kind: 'tax', title: '年末催票', busy: false, editable: false };
  const [actual] = calendar.workspaceCalendarData({ events: [event], personalVersion: 3 }).events;
  assert.deepEqual(actual, event);
  assert.equal(calendar.workspaceCalendarSource(actual), '税务');
  const view = source('components/WorkspaceCalendar');
  assert.ok(view.includes("const eventId = text(this.detail, 'ref')") && view.includes('this.onTax?.(eventId)'));
});

test('只读财务用户无法修改或调用模型，分析请求不携带票据原文或公司名称', () => {
  const data = dashboard();
  assert.deepEqual(tax.taxRequest(data, 'analyze'), { action: 'analyze', month: data.month });
  data.canAnalyze = false;
  assert.throws(() => tax.taxRequest(data, 'analyze'), { status: 403 });
  data.canConfigure = false;
  for (const action of ['mark', 'date', 'configure', 'analyze']) {
    assert.throws(() => tax.taxRequest(data, action, data.events[0].id), { status: 403 });
  }
  assert.throws(() => tax.checkedDashboard({ ...data, revision: -1 }), { status: 422 });
  assert.throws(() => tax.checkedDashboard({ ...data, evidence: {} }), { status: 422 });
});

function controller(app) {
  const code = source('pages/TaxReminders').split('  @Builder')[0]
    .replace(/^[ \t]*(?:@\w+(?:\([^\n]*?\))?\s*)+/gm, '')
    .replace('struct TaxReminders', 'export class TaxReminders') + '\n}';
  const result = ts.transpileModule(code, { reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } });
  assert.deepEqual(result.diagnostics, []);
  const dep = id => id === '../services/AppController' ? { appController: app } :
    id.startsWith('../core/') ? core(path.basename(id)) : {};
  const exports = {};
  new Function('require', 'exports', 'Scroller', 'Edge', result.outputText)(dep, exports, class { scrollEdge() {} }, { Top: 0 });
  const page = new exports.TaxReminders();
  page.locked = false;
  page.scope = app.scope;
  return page;
}

test('税务身份变动后历史月份沿用原设置和办结记录，切换月份清理不适用的进项筛选', async () => {
  const historical = dashboard();
  historical.month = '2026-11';
  historical.periodProfile = tax.taxDraft(historical);
  historical.profile.vatType = 'small';
  historical.profile.vatCycle = 'quarter';
  const current = { ...historical, month: '2026-12', periodProfile: tax.taxDraft(historical) };
  const app = { scope: 'isolated', client: { workspaceGet: async path => path.endsWith('2026-11') ? historical : current } };
  const page = controller(app);
  await page.refresh('2026-11');
  assert.equal(page.general(), true);
  assert.equal(tax.taxDraft(page.data).vatType, 'small');
  assert.equal(tax.taxRequest(page.data, 'analyze').month, '2026-11');
  assert.equal(tax.taxRequest(page.data, 'mark', historical.events[2].id).done, false);
  page.filter = 'pending';
  await page.refresh('2026-12');
  assert.equal(page.general(), false);
  assert.equal(page.filter, '');
  assert.equal(tax.taxPeriodProfile(dashboard()).vatType, 'general');
});

test('日历深链置顶目标，切换小规模默认按季，写入冲突不丢草稿', async () => {
  const app = { scope: 'isolated', client: { workspaceGet: async () => dashboard() } };
  const page = controller(app);
  page.requestedEvent = 'yearend-2026-12';
  await page.refresh();
  assert.equal(page.events()[0].id, 'yearend-2026-12');
  assert.equal(page.expanded, page.events()[0].id);
  assert.equal(page.invoices().length, 1);
  page.filter = 'pending';
  assert.equal(page.invoices().length, 0);
  page.edit(true);
  page.update('vatType', 'small');
  assert.equal(page.draft.vatCycle, 'quarter');
  app.client.workspacePost = async () => { throw Object.assign(new Error('过期'), { status: 409 }); };
  await page.submit('configure');
  assert.equal(page.editing, true);
  assert.equal(page.draft.vatType, 'small');
  assert.equal(page.data.profile.vatType, 'general');
  assert.match(page.notice, /刷新/);
});

test('切换至 AI 页不发请求，显式调用一次，锁屏后延迟的结果不能回填', async () => {
  const app = { scope: 'isolated', client: { workspaceGet: async () => dashboard() } };
  const page = controller(app);
  const posted = [];
  let finish;
  app.client.workspacePost = async (url, body) => {
    posted.push({ url, body });
    return new Promise(resolve => { finish = resolve; });
  };
  await page.refresh();
  page.change(2);
  assert.equal(posted.length, 0);
  const running = page.submit('analyze');
  await page.submit('analyze');
  assert.deepEqual(posted, [{ url: tax.TAX_API, body: { action: 'analyze', month: '2026-12' } }]);
  page.locked = true;
  page.visibilityChanged();
  finish({ analysis: '不应展示' });
  await running;
  assert.equal(page.analysis, '');
  assert.deepEqual(page.data, {});
});

test('税务页顶部拆开当前身份和周期，历史属期不改写页头，待核对身份按权限引导', () => {
  const page = controller({ scope: 'isolated' });
  page.data = dashboard();
  assert.deepEqual([page.identityLabel(), page.cycleLabel()], ['一般纳税人', '增值税按月申报']);
  page.data.periodProfile = tax.taxDraft(page.data);
  page.data.profile.vatType = 'small';
  page.data.profile.vatCycle = 'quarter';
  assert.deepEqual([page.identityLabel(), page.cycleLabel()], ['小规模纳税人', '增值税按季申报']);
  assert.equal(page.general(), true);
  assert.equal(tax.taxIdentity(tax.taxPeriodProfile(page.data)), '一般纳税人 · 增值税按月');
  page.data.profile.vatType = 'unknown';
  assert.equal(page.identityLabel(), '纳税人身份待核对');
  assert.match(page.cycleLabel(), /提醒设置/);
  page.data.canConfigure = false;
  assert.match(page.cycleLabel(), /管理员/);
  page.data.profile.vatType = 'general';
  delete page.data.profile.vatCycle;
  assert.doesNotMatch(page.cycleLabel(), /按月|按季/);
});

test('税务日程区分两组总数，整行展开仅改变阅读状态，忙碌或锁屏阻止操作', () => {
  const page = controller({ scope: 'isolated' });
  page.data = dashboard();
  page.data.canConfigure = false;
  const first = page.data.events[0];
  first.period = '2026-12';
  first.source = '内部催票节点';
  const original = JSON.stringify(page.data);
  assert.equal(page.groupLabel(false), '待办 2');
  assert.equal(page.groupLabel(true), '已登记 1');
  assert.equal(page.eventTone(first), 'danger');
  assert.equal(page.eventTone(page.data.events[1]), 'warning');
  assert.equal(page.eventTone({ status: 'overdue' }), 'danger');
  assert.equal(page.eventTone({ status: 'overdue', done: true }), 'success');
  assert.equal(page.eventTone({ status: 'later' }), 'neutral');
  assert.equal(page.eventLabel(first), '核对进项，2026-12-28，今天，2026-12 · 内部催票节点，查看事项');
  page.toggleEvent(first);
  assert.equal(page.expanded, first.id);
  assert.match(page.eventLabel(first), /收起事项$/);
  page.toggleEvent(first);
  assert.equal(page.expanded, '');
  page.pinned = first.id;
  page.limit = 16;
  page.toggleEvent(first);
  page.busy = '保存中';
  page.toggleEvent(first);
  page.switchGroup();
  assert.deepEqual([page.expanded, page.completed], [first.id, false]);
  page.busy = '';
  page.switchGroup();
  assert.deepEqual([page.completed, page.limit, page.expanded, page.pinned], [true, 6, '', '']);
  assert.equal(page.events()[0].id, page.data.events[2].id);
  page.locked = true;
  page.toggleEvent(page.data.events[2]);
  page.switchGroup();
  assert.deepEqual([page.completed, page.expanded], [true, '']);
  assert.equal(JSON.stringify(page.data), original);
});

test('税务页三栏等分、短线选中态与透底设置入口，事项整行展开且写操作保留权限校验', () => {
  const view = source('pages/TaxReminders');
  const header = view.slice(view.indexOf('  profileHeader() {'), view.indexOf('  @Builder\n  eventCard('));
  assert.match(header, /this\.data\['canConfigure'\] === true[\s\S]+sys\.symbol\.gearshape[\s\S]+this\.edit\(true\)/);
  assert.match(header, /ForEach\(SECTIONS,[\s\S]+this\.sectionChoice\(label, \(\): boolean => this\.section === index/);
  assert.match(header, /\.width\(24\)\.height\(3\)/);
  assert.match(header, /\.layoutWeight\(1\)\.constraintSize\(\{ minHeight: 48 \}\)/);
  assert.match(header, /\.accessibilitySelected\(isSelected\(\)\)/);
  assert.doesNotMatch(header, /accent_container|contract_action/);
  const card = view.slice(view.indexOf('  eventCard(event:'), view.indexOf('  timeline() {'));
  assert.match(card, /sys\.symbol\.chevron_down[\s\S]+sys\.symbol\.chevron_right/);
  assert.match(card, /\.accessibilityText\(this\.eventLabel\(event\)\)[\s\S]+this\.toggleEvent\(event\)/);
  assert.doesNotMatch(card, /Button\(.*查看事项/);
  assert.match(card, /this\.data\['canConfigure'\] === true[\s\S]+this\.confirmEvent\(event, 'mark'\)/);
  assert.match(view, /'今天 ' \+ text\(this\.data, 'today'\)/);
  assert.match(view, /内部催票节点不代表法定期限/);
});

test('鸿蒙日历选择与服务端九种类别一致，旧服务和只读账号不显示写入选项', async () => {
  const { taxCalendarLabels } = await import('../../../lib/tax-profile.mjs');
  assert.deepEqual(Object.fromEntries(tax.TAX_CALENDAR_CHOICES.map(c => [c.key, c.label])), taxCalendarLabels);
  const data = dashboard();
  const calendar = { enabled: true, kinds: ['vat', 'input'] };
  const old = tax.taxDraft(data);
  assert.equal(old.calendar, undefined);
  assert.equal(tax.taxRequest(data, 'configure', '', '', old).calendar, undefined);
  assert.throws(() => tax.taxRequest(data, 'calendar', '', '', { calendar }), { status: 409 });
  data.calendar = calendar;
  data.canConfigure = false;
  assert.equal(tax.taxDraft(data).calendar, undefined);
  assert.throws(() => tax.taxRequest(data, 'calendar', '', '', { calendar }), { status: 403 });
  data.canConfigure = true;
  for (const kinds of [[], ['unsupported'], [2]]) {
    assert.throws(() => tax.taxRequest(data, 'calendar', '', '', { calendar: { enabled: true, kinds } }), { status: 400 });
  }
  data.profile.vatType = 'unknown';
  const draft = { ...tax.taxDraft(data), vatType: 'general', calendar: { enabled: true, kinds: ['input'] } };
  assert.throws(() => tax.taxRequest(data, 'calendar', '', '', draft), { status: 400 });
  assert.equal(tax.taxSettingsAction(data, draft), 'configure');
  const request = tax.taxRequest(data, 'configure', '', '', draft);
  assert.equal(Object.keys(request.profile).length, 7);
  assert.equal(request.profile.calendar, undefined);
  assert.deepEqual(request.calendar, draft.calendar);
});

test('日历开关只保存显示范围，关闭保留勾选，失败不丢草稿，锁屏丢弃迟到响应', async () => {
  const data = { ...dashboard(), calendar: { enabled: true, kinds: ['vat', 'input'] } };
  const invalidated = [];
  const expected = ['calendar', 'brief', 'taxSummary'].map(key => ['first', key]);
  const app = { scope: 'first', client: { workspaceGet: async () => data },
    sessionViews: { forget(scope, key) { invalidated.push([scope, key]); } } };
  const page = controller(app);
  await page.refresh();
  page.edit(true);
  page.updateCalendar(true, 'vat', false);
  page.updateCalendar(true, 'stamp', true);
  page.updateCalendar(true, 'stamp', true);
  page.updateCalendar(false);
  page.updateCalendar(true, 'pit', true);
  assert.deepEqual(page.calendarKinds(), ['stamp', 'input']);
  assert.deepEqual(data.calendar.kinds, ['vat', 'input']);
  const action = tax.taxSettingsAction(page.data, page.draft);
  assert.equal(action, 'calendar');
  app.client.workspacePost = async () => { throw Object.assign(new Error('冲突'), { status: 409 }); };
  await page.submit(action);
  assert.equal(page.editing, true);
  assert.equal(page.taxCalendarEpoch, 0);
  assert.deepEqual(invalidated, []);
  assert.deepEqual(page.draft.calendar, { enabled: false, kinds: ['stamp', 'input'] });
  const calls = [];
  app.client.workspacePost = async (path, body) => {
    calls.push([path, body]);
    return { ...data, revision: 16, calendar: body.calendar };
  };
  await page.submit(action);
  assert.deepEqual(calls, [[tax.TAX_API, { action: 'calendar', month: data.month, revision: 15,
    calendar: { enabled: false, kinds: ['stamp', 'input'] } }]]);
  assert.equal(page.editing, false);
  assert.equal(page.taxCalendarEpoch, 1);
  assert.deepEqual(invalidated, expected);
  page.edit(true);
  page.updateCalendar(true);
  assert.deepEqual(page.calendarKinds(), ['stamp', 'input']);
  let finish;
  app.client.workspacePost = async () => new Promise(resolve => { finish = resolve; });
  const running = page.submit('calendar');
  page.locked = true;
  page.visibilityChanged();
  finish(data);
  await running;
  assert.deepEqual(page.data, {});
  assert.deepEqual(page.draft, {});
  assert.equal(page.taxCalendarEpoch, 1);
  assert.deepEqual(invalidated, expected);
});

test('类别可全选或清空，空白启用时预选全部，关闭时保留已选范围且保存前不修改服务器', async () => {
  const data = { ...dashboard(), calendar: { enabled: false, kinds: [] } };
  const page = controller({ scope: 'new', client: { workspaceGet: async () => data } });
  await page.refresh();
  page.edit(true);
  page.updateCalendar(true);
  assert.equal(page.calendarExpanded, true);
  assert.equal(page.calendarKinds().length, 9);
  page.selectCalendarGroup();
  assert.deepEqual(page.calendarKinds(), []);
  assert.throws(() => tax.taxRequest(page.data, 'calendar', '', '', page.draft), { status: 400 });
  page.selectCalendarGroup();
  page.updateCalendar(true, 'pit', false);
  page.updateCalendar(false);
  page.selectCalendarGroup();
  assert.equal(page.calendarKinds().length, 8);
  assert.deepEqual(page.data.calendar, { enabled: false, kinds: [] });
  page.updateCalendar(true);
  assert.equal(page.calendarKinds().includes('pit'), false);
  page.edit(false);
  assert.deepEqual(page.draft, {});
});

test('首页税务摘要刷新时保留上次提示，更新设置后旧提示不重现，缓存不含发票明细', async () => {
  const app = {scope:'test',sessionViews:new (core('SessionViews').SessionViews)(),client:{}};
  app.sessionViews.reset(app.scope);
  const code = source('components/TaxSummary').split('  build()')[0]
    .replace(/^[ \t]*(?:@\w+(?:\([^\n]*?\))?\s*)+/gm, '')
    .replace('struct TaxSummary', 'class TaxSummary') + '\n}';
  const result = ts.transpileModule(code, { reportDiagnostics:true,
    compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS} });
  assert.deepEqual(result.diagnostics, []);
  const dep = id => id === '../services/AppController' ? {appController:app} :
    id.startsWith('../core/') ? core(path.basename(id)) : {};
  const exports = {};
  new Function('require', 'exports', result.outputText)(dep,exports);
  const page = new exports.TaxSummary();
  Object.assign(page,{locked:false,visible:true,mounted:true,active:true});
  app.client.workspaceGet = async () => ({...dashboard(),today:core('ProjectDisplay').chinaToday()});
  await page.refresh();
  assert.equal(page.count,2);
  assert.deepEqual(Object.keys(app.sessionViews.read('test','taxSummary')).sort(),['count','day','label','taxEpoch','urgent']);
  let finish;
  app.client.workspaceGet = () => new Promise(resolve => {finish=resolve;});
  const loading = page.refresh();
  assert.match(page.label,/核对进项/);
  assert.equal(page.urgent,true);
  page.taxCalendarEpoch++;
  app.client.workspaceGet = async () => {throw new Error('offline');};
  await page.refresh();
  finish(dashboard());
  await loading;
  assert.equal(page.count,0);
  assert.doesNotMatch(page.label,/核对进项/);
});
