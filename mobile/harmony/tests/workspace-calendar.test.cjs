const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');

const calendar = require(path.join(process.env.CORE_BUILD_DIR, 'WorkspaceCalendar.js'));

test('workspace calendar preserves Monday weeks, leap days and safe month navigation', () => {
  assert.deepEqual(calendar.workspaceCalendarWeek('2026-01-01'), [
    '2025-12-29', '2025-12-30', '2025-12-31', '2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04'
  ]);
  assert.equal(calendar.workspaceCalendarMove('2024-01-31', 'month', 1), '2024-02-29');
  assert.equal(calendar.workspaceCalendarMove('2026-03-31', 'list', -1), '2026-02-28');
  assert.equal(calendar.workspaceCalendarMove('2000-01-01', 'week', -1), '2000-01-01');
  assert.equal(calendar.workspaceCalendarMove('2099-12-12', 'month', 1), '2099-12-12');
  assert.equal(calendar.workspaceCalendarMonth('2026-11-23')[0].days[0].date, '2026-10-26');
});

test('workspace calendar includes spans and server milestones with an unambiguous event kind', () => {
  const rows = [
    { id:'span', kind:'task', title:'拍摄', phase:'shoot', start:'2026-11-27', end:'2026-12-03', busy:true },
    { id:'node', kind:'milestone', title:'验收', start:'2026-12-02', end:'2026-12-02', editable:false },
    { id:'unscheduled', kind:'task', title:'待排期', editable:true },
    { id:'invalid', kind:'constructor', title:'无效事件', start:'2026-12-02' }
  ];
  const data = calendar.workspaceCalendarData({ events:rows, personalVersion:8, warning:'委托档期暂缓更新' });
  assert.equal(data.personalVersion, 8);
  assert.deepEqual(data.events.map(event => event.id), ['span', 'node', 'unscheduled']);
  assert.deepEqual(calendar.workspaceCalendarEvents(data.events, '2026-12-02').map(event => event.id), ['span', 'node']);
  assert.equal(calendar.workspaceCalendarRange(data.events[0]), '11月27日 周五 — 12月3日 周四');
  assert.equal(calendar.workspaceCalendarSource(data.events[0]), '拍摄');
  assert.equal(calendar.workspaceCalendarRange(data.events[2]), '日期待定');
  assert.throws(() => calendar.workspaceCalendarData({ events:rows, personalVersion:'8' }), { status:422 });
});

test('workspace calendar only flags overlapping reserved time, with adjacent slots distinct', () => {
  const slot = { start:'2026-09-01', end:'2026-09-01', busy:true };
  assert.equal(calendar.workspaceCalendarConflict([
    { ...slot, fromTime:'09:00', toTime:'10:00' }, { ...slot, fromTime:'10:00', toTime:'11:00' }
  ]), false);
  assert.equal(calendar.workspaceCalendarConflict([
    { ...slot, fromTime:'09:00', toTime:'10:30' }, { ...slot, fromTime:'10:00', toTime:'11:00' }
  ]), true);
  assert.equal(calendar.workspaceCalendarConflict([{ ...slot, busy:false }, slot]), false);
  assert.equal(calendar.workspaceCalendarConflict([{ ...slot, fromTime:'08:00', toTime:'09:00' }, slot]), true);
});

test('personal schedule mutation retains the server ref, reserve flag and CAS version', () => {
  const day = '2026-12-02';
  const form = calendar.personalScheduleForm(day, {
    id:'calendar-row', ref:'personal-event', title:' 外景踏勘 ', start:day, end:day,
    reserve:true, busy:false, done:true, fromTime:'09:00', toTime:'09:45', note:' 自带设备 '
  });
  const command = calendar.personalScheduleCommand(form, 7);
  assert.deepEqual(command, {
    id:'personal-event', title:'外景踏勘', start:day, end:day, fromTime:'09:00', toTime:'09:45',
    note:'自带设备', busy:true, done:true, personalVersion:7
  });
  assert.deepEqual(calendar.personalScheduleCommand(form, 7, true), { id:'personal-event', remove:true, personalVersion:7 });
  assert.throws(() => calendar.personalScheduleCommand({ ...form, end:'2026-12-03' }, 7), { status:400 });
  assert.throws(() => calendar.personalScheduleCommand({ ...form, fromTime:'09:55' }, 7), { status:400 });
  assert.throws(() => calendar.personalScheduleCommand({ ...form, title:' ' }, 7), { status:400 });
  assert.throws(() => calendar.personalScheduleCommand({ ...form, fromTime:'09:0' }, 7), { status:400 });
  assert.throws(() => calendar.personalScheduleCommand(form, -1), { status:409 });
});

function calendarController() {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const ts = require(path.join(path.dirname(process.env.TSC_PATH), 'typescript.js'));
  const filename = path.join(__dirname, '../entry/src/main/ets/components/WorkspaceCalendar.ets');
  const source = fs.readFileSync(filename, 'utf8').split('  @Builder')[0] + '\n}';
  const body = source.replace(/^[ \t]*(?:@\w+(?:\('[^']*'\))?\s*)+/gm, '').replace('export struct', 'export class');
  const compiled = ts.transpileModule(body, { reportDiagnostics:true,
    compilerOptions:{ target:ts.ScriptTarget.ES2020, module:ts.ModuleKind.CommonJS } });
  assert.deepEqual((compiled.diagnostics || []).filter(item => item.category === ts.DiagnosticCategory.Error), []);
  const emitted = { exports:{} };
  const app = { scope:'studio-a', offline:false, client:{ session:{ permissionKey:'[["admin"],["project.write"]]' } } };
  app.sessionViews = new (require(path.join(process.env.CORE_BUILD_DIR, 'SessionViews.js')).SessionViews)();
  app.sessionViews.reset(app.scope);
  const resolve = id => {
    if (id === '../services/AppController') return { appController:app };
    if (id.startsWith('../core/')) return require(path.join(process.env.CORE_BUILD_DIR, path.basename(id) + '.js'));
    return {};
  };
  vm.runInThisContext('(function(exports, require, module) {' + compiled.outputText + '\n})')(emitted.exports, resolve, emitted);
  const view = new emitted.exports.WorkspaceCalendar();
  view.locked = false;
  view.live = true;
  view.sourceScope = app.scope;
  return { view, app };
}

test('the native calendar discards a response when the account scope changes', async () => {
  const { view, app } = calendarController();
  let resolve;
  app.client.workspaceGet = () => new Promise(done => { resolve = done; });
  const request = view.loadCalendar();
  app.scope = 'studio-b';
  resolve({ events:[{ id:'private', title:'上一账套私人日程', kind:'personal' }], personalVersion:1 });
  await request;
  assert.deepEqual(view.rows, []);
  assert.equal(view.loaded, false);
});

test('editing from stale details retains the original revision and preserves the form on conflict', async () => {
  const { view, app } = calendarController();
  const calls = [];
  view.loaded = true;
  view.personalVersion = 4;
  view.openEvent({ id:'calendar-row', ref:'personal-event', kind:'personal', title:'原始日程',
    start:'2026-09-05', end:'2026-09-05', editable:true });
  view.personalVersion = 5;
  app.client.workspacePost = async (route, payload) => {
    calls.push([route, payload]);
    throw Object.assign(new Error('个人日程已更新'), { status:409 });
  };
  view.editPersonal(view.detail);
  view.draft.title = '待核对的改动';
  await view.savePersonal();
  assert.equal(calls[0][0], '/ledger/api/calendar/personal');
  assert.equal(calls[0][1].personalVersion, 4);
  assert.equal(view.draft.title, '待核对的改动');
  assert.equal(view.sheetOpen, true);
  assert.match(view.editorError, /云端日程已更新/);
});

test('关闭税务显示立即移除旧日历条目和详情，保留个人日程，延迟刷新不可重新显示', async () => {
  const { view, app } = calendarController();
  const tax = { kind:'tax', id:'tax:vat', title:'核对税费', ref:'vat', start:'2026-12-15', editable:false, busy:false };
  const personal = { kind:'personal', id:'personal', title:'拍摄', ref:'personal', start:'2026-12-15', editable:true };
  const data = { events:[tax, { ...tax, id:'different' }, { ...tax, ref:'' }, personal], personalVersion:4 };
  app.client.workspaceGet = async () => data;
  await view.loadCalendar();
  assert.deepEqual(view.rows, [tax, personal]);
  view.openEvent(tax);
  let finish;
  app.client.workspaceGet = () => new Promise(resolve => { finish = resolve; });
  const old = view.loadCalendar();
  app.client.workspaceGet = async () => { throw Object.assign(new Error('网络中断'), { status: 0 }); };
  await view.taxCalendarChanged();
  finish(data);
  await old;
  assert.deepEqual(view.rows, [personal]);
  assert.equal(view.sheetOpen, false);
  assert.equal(view.personalVersion, 4);
});

function newCalendar(view, app, compact = false) {
  const next = new view.constructor();
  Object.assign(next, { live:true, locked:false, sourceScope:app.scope, compact });
  return next;
}

function eventReply(title, personalVersion = 4) {
  return { events:[{ id:'event', kind:'personal', title, ref:'personal', editable:true }],
    personalVersion, aliases:{ private:'not part of the schedule' } };
}

test('首页与工作日历共用只读快照，延迟回包替换同 ID 的日程及详情', async () => {
  const { view, app } = calendarController();
  view.compact = true;
  app.client.workspaceGet = async () => eventReply('早班');
  await view.loadCalendar();
  view.aboutToDisappear();
  let finish;
  app.client.workspaceGet = () => new Promise(resolve => { finish = resolve; });
  const full = newCalendar(view, app);
  const request = full.loadCalendar();
  assert.equal(full.loading, true);
  assert.equal(full.rows[0].title, '早班');
  assert.equal(full.mayWrite(), false);
  assert.equal(app.sessionViews.read(app.scope, 'calendar').aliases, undefined);
  full.openEvent(full.rows[0]);
  finish(eventReply('晚班', 5));
  await request;
  assert.equal(full.rows[0].title, '晚班');
  assert.equal(full.detail.title, '晚班');
  assert.equal(full.viewedVersion, 5);
  assert.equal(full.mayWrite(), true);
  const home = newCalendar(view, app, true);
  app.client.workspaceGet = async () => { throw new Error('timeout'); };
  await home.loadCalendar();
  assert.equal(home.rows[0].title, '晚班');
  assert.match(home.error, /上次/);
  assert.equal(home.mayWrite(), false);
});

test('同一权限内会话重建、服务器拒绝和税务设置变化不会复活旧日程', async () => {
  const { view, app } = calendarController();
  app.client.workspaceGet = async () => eventReply('上次');
  await view.loadCalendar();
  const updated = newCalendar(view, app);
  updated.taxCalendarEpoch++;
  app.client.workspaceGet = async () => { throw new Error('offline'); };
  await updated.loadCalendar();
  assert.equal(updated.loaded, false);
  app.client.workspaceGet = async () => { throw Object.assign(new Error('forbidden'), { status:403 }); };
  await view.loadCalendar();
  assert.equal(view.loaded, false);
  assert.equal(app.sessionViews.read(app.scope, 'calendar'), undefined);
  let finish;
  app.client.workspaceGet = () => new Promise(resolve => { finish = resolve; });
  const request = view.loadCalendar();
  app.sessionViews.reset(app.scope);
  finish(eventReply('已失效'));
  await request;
  assert.equal(view.loaded, false);
  assert.equal(app.sessionViews.read(app.scope, 'calendar'), undefined);
});

test('过时响应不可覆盖最新日历，成功保存后刷新失败也不能还原旧日程', async () => {
  const { view, app } = calendarController();
  let finish;
  app.client.workspaceGet = () => new Promise(resolve => { finish = resolve; });
  const request = view.loadCalendar();
  const next = newCalendar(view, app);
  app.client.workspaceGet = async () => eventReply('最新', 6);
  await next.loadCalendar();
  finish(eventReply('旧版'));
  await request;
  assert.equal(view.loaded, false);
  assert.equal(app.sessionViews.read(app.scope, 'calendar').personalVersion, 6);
  app.client.workspacePost = async () => ({ ok:true });
  app.client.workspaceGet = async () => { throw new Error('timeout'); };
  await next.commitPersonal({}, true);
  assert.equal(app.sessionViews.read(app.scope, 'calendar'), undefined);
});
