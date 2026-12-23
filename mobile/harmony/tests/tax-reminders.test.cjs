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
