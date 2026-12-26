// Behavioral contract tests with system services replaced by fakes.
// These execute the service logic, not the ArkTS compiler or a HarmonyOS SDK.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const ts = require(path.join(path.dirname(process.env.TSC_PATH || path.join(root, 'node_modules/typescript/lib/tsc.js')), 'typescript.js'));
const output = process.env.CORE_BUILD_DIR || path.join(root, '.test-build');
const core = require(path.join(output, 'LedgerCore.js'));
const origin = 'https://workspace.example.test';
const cookieName = 'baice_0123456789abcd';
const loginToken = 'A'.repeat(43);
const loginCookie = cookieName + '=' + loginToken;
const existingCookie = cookieName + '=' + 'X'.repeat(43);
const cookieAttributes = '; Path=/ledger; Secure; HttpOnly; SameSite=Lax; Max-Age=3600';
const adminActor = {
  id: 'owner-id', source: 'local', username: 'owner', displayName: '工作室管理员',
  roles: ['admin'], permissions: ['finance.read', 'finance.write']
};

class Session {
  cookie = ''; csrf = ''; username = ''; accountId = ''; expiresAt = 0;
  origin = ''; permissionKey = ''; offlineAllowed = false;
}
class LocalPolicy { biometric = false; reducedMotion = false; }
class NativeStore {}
class SecureVault {}
const storeModule = { Session, LocalPolicy, NativeStore, SecureVault };

function loadService(name, mocks, appStorage) {
  const file = path.join(root, 'entry/src/main/ets/services', name + '.ets');
  const result = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    fileName: name + '.ts', reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS }
  });
  const errors = (result.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, errors.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('\n'));
  const module = { exports: {} };
  const req = id => {
    if (Object.hasOwn(mocks, id)) return mocks[id];
    if (id === '../model/Workspace') return require(path.join(root, 'entry/src/main/ets/model/Workspace.ts'));
    if (id.startsWith('../core/')) return require(path.join(output, path.basename(id) + '.js'));
    if (id === './NativeStore') return storeModule;
    throw new Error('Unexpected dependency in isolated test: ' + id);
  };
  const run = vm.runInThisContext('(function(exports, require, module, AppStorage) {\n' + result.outputText + '\n})', { filename: file });
  run(module.exports, req, module, appStorage);
  return module.exports;
}

function clientHarness(responses, address = origin) {
  const queue = responses.slice();
  const calls = [];
  let destroyed = 0;
  const http = {
    RequestMethod: { GET: 'GET', POST: 'POST' }, HttpDataType: { STRING: 0 },
    createHttp() {
      return {
        async request(url, options) {
          calls.push({ url, options: structuredClone(options) });
          const response = queue.shift();
          assert.ok(response, 'Unexpected extra network request');
          if (response instanceof Error) throw response;
          return response;
        },
        destroy() { destroyed++; }
      };
    }
  };
  const module = loadService('CloudClient', { '@kit.NetworkKit': { http } });
  const client = new module.CloudClient(address);
  client.session.cookie = existingCookie;
  client.session.origin = address;
  client.session.expiresAt = Math.floor(Date.now() / 1000) + 3600;
  return { client, calls, destroyed: () => destroyed };
}
function loginHarness(responses) {
  const harness = clientHarness(responses);
  harness.client.session = new Session();
  return harness;
}

const reply = (value, responseCode = 200, cookies = '') => ({ result: JSON.stringify(value), responseCode, cookies });

function insetsHarness(){
 const values=new Map(),listeners=new Map(),removed=[];let density=3;let fail=false;let cutoutFails=false;
 const rect=(width=0,height=0)=>({left:0,top:0,width,height});
 const area=(top=0,bottom=0,left=0,right=0)=>({visible:true,topRect:rect(0,top),bottomRect:rect(0,bottom),leftRect:rect(left),rightRect:rect(right)});
 const areas=new Map([[0,area(120)],[1,area(135)],[4,area(0,72)]]);
 const main={getWindowAvoidArea(type){if(fail||(cutoutFails&&type===1))throw new Error('transition');return areas.get(type);},getUIContext(){return{px2vp:px=>px/density};},
  on(type,callback){assert.equal(listeners.has(type),false);listeners.set(type,callback);},off(type,callback){assert.equal(listeners.get(type),callback);listeners.delete(type);removed.push(type);}};
 const {WindowInsets}=loadService('WindowInsets',{'@kit.ArkUI':{window:{AvoidAreaType:{TYPE_SYSTEM:0,TYPE_CUTOUT:1,TYPE_KEYBOARD:3,TYPE_NAVIGATION_INDICATOR:4}}}},{setOrCreate:(k,v)=>values.set(k,v)});
 const service=new WindowInsets();return{service,main,areas,area,values,listeners,removed,setDensity:v=>{density=v;},setFail:v=>{fail=v;},setCutoutFail:v=>{cutoutFails=v;}};
}
test('safe area uses physical-to-vp conversion and does not add overlapping status bar and cutout heights',()=>{
 const h=insetsHarness();h.service.attach(h.main);assert.equal(h.values.get('safeTop'),45);assert.equal(h.values.get('safeBottom'),24);
 assert.equal(h.values.get('safeLeft'),0);assert.equal(h.listeners.size,2);
});
test('a live status bar event overrides a stale queried area',()=>{
 const h=insetsHarness();h.service.attach(h.main);h.listeners.get('avoidAreaChange')({type:0,area:h.area(180)});assert.equal(h.values.get('safeTop'),60);
 // A keyboard event must not move the title bar or tab bar.
 h.listeners.get('avoidAreaChange')({type:3,area:h.area(0,900)});assert.equal(h.values.get('safeBottom'),24);
});
test('rotation and density changes move cutout avoidance to the appropriate edge',()=>{
 const h=insetsHarness();h.service.attach(h.main);h.areas.set(0,h.area());h.areas.set(1,h.area(0,0,90));h.listeners.get('windowSizeChange')({width:2400,height:1080});
 assert.equal(h.values.get('safeTop'),0);assert.equal(h.values.get('safeLeft'),30);
 h.setDensity(2);h.service.refresh();assert.equal(h.values.get('safeLeft'),45);
});
test('temporary window errors retain the last usable geometry and cleanup removes only owned listeners',()=>{
 const h=insetsHarness();h.service.attach(h.main);h.setFail(true);h.service.refresh();assert.equal(h.values.get('safeTop'),45);
 h.setFail(false);h.service.attach(h.main);assert.equal(h.listeners.size,2);assert.equal(h.removed.length,2);
 h.service.dispose();assert.equal(h.listeners.size,0);h.service.dispose();assert.equal(h.removed.length,4);
});
test('a device without a readable cutout area still avoids the status and navigation bars',()=>{
 const h=insetsHarness();h.setCutoutFail(true);h.service.attach(h.main);assert.equal(h.values.get('safeTop'),40);assert.equal(h.values.get('safeBottom'),24);
});

test('cloud save preserves revision, record metadata and account headers on the wire', async () => {
  const h = clientHarness([reply({ ok: true, revision: 8 })]);
  const record = { id: 'entry-1', kind: 'entry', amount: '106.00', attachments: [{ id: 'a1', name: '票据.pdf', custom: true }], future: { version: 3 } };
  assert.equal(await h.client.save(7, record), 8);
  assert.deepEqual(JSON.parse(h.calls[0].options.extraData), { revision: 7, ops: [{ action: 'save', record }] });
  assert.equal(h.calls[0].url, origin + '/ledger/api/data');
  assert.equal(h.calls[0].options.header.Cookie, existingCookie);
  assert.equal(h.calls[0].options.header.Origin, origin);
  assert.equal(h.calls[0].options.header['X-CSRF-Token'], undefined);
  assert.equal(h.calls[0].options.maxRedirects, 0);
  assert.equal(h.destroyed(), 1);
});

test('cloud rejection keeps conflict status instead of turning it into a network error', async () => {
  const h = clientHarness([reply({ error: '版本冲突' }, 409)]);
  await assert.rejects(() => h.client.save(7, { id: 'e1' }), e => e instanceof core.LedgerError && e.status === 409 && e.message === '版本冲突');
  assert.equal(h.destroyed(), 1);
});

test('attachment upload keeps the original filename, MIME type and multipart field', async () => {
  const attachment = { id: 'a1', name: '发票.pdf', size: 120 };
  const h = clientHarness([reply(attachment)]);
  assert.deepEqual(await h.client.upload('/cache/voucher', '发票.pdf', 'application/pdf'), attachment);
  assert.deepEqual(h.calls[0].options.multiFormDataList, [{ name: 'file', contentType: 'application/pdf', remoteFileName: '发票.pdf', filePath: '/cache/voucher' }]);
  assert.equal(h.calls[0].options.extraData, undefined);
  assert.equal(h.calls[0].options.header['Content-Type'], 'multipart/form-data');
});

test('AI recognition requests allow the workspace model deadline without lengthening normal requests', async () => {
  const h = clientHarness(Array.from({ length: 7 }, () => reply({})));
  await h.client.workspacePost('/ledger/api/opc/company',{action:'generate'});
  await h.client.recognizeContactText('合成往来方');
  await h.client.recognize('12345678-1234-1234-1234-123456789012');
  await h.client.reimbursementReceipt('sample');
  await h.client.contractAction('analyze', {});
  await h.client.projectAction('recognize', {});
  await h.client.page('');
  assert.deepEqual(h.calls.map(call => call.options.readTimeout), [210000, 210000, 210000, 210000, 210000, 300000, 20000]);
});

function authReply(actor = adminActor) {
  return reply({ authenticated: true, actor });
}

function loginReply(header = loginCookie + cookieAttributes, headerName = 'set-cookie') {
  const response = authReply();
  if (header !== null) response.header = { [headerName]: header };
  return response;
}

test('login exchanges a workbench-only session for the selected HTTPS origin', async () => {
  const h = loginHarness([loginReply(), authReply()]);
  const session = await h.client.login(' owner ', 'test-password');
  assert.deepEqual(JSON.parse(h.calls[0].options.extraData), { username: 'owner', password: 'test-password' });
  assert.equal(h.calls[0].url, origin + '/ledger/auth/login');
  assert.equal(h.calls[0].options.header.Cookie, undefined);
  assert.equal(h.calls[0].options.header.Origin, origin);
  assert.equal(h.calls[1].url, origin + '/ledger/auth/me');
  assert.equal(h.calls[1].options.header.Cookie, loginCookie);
  assert.equal(h.calls[1].options.header['X-CSRF-Token'], undefined);
  assert.equal(session.accountId, adminActor.id);
  assert.equal(session.origin, origin);
  assert.equal(session.offlineAllowed, true);
  assert.equal(session.permissionKey, JSON.stringify([adminActor.roles, adminActor.permissions]));
  assert.ok(session.expiresAt > Math.floor(Date.now() / 1000));
});

for (const headerName of ['set-cookie', 'Set-Cookie', 'SET-COOKIE']) {
  test('login reads ' + headerName + ' even when native cookies is empty', async () => {
    const h = loginHarness([loginReply(loginCookie + cookieAttributes, headerName), authReply()]);
    assert.equal((await h.client.login('owner', 'test-password')).cookie, loginCookie);
    assert.equal(h.calls[1].options.header.Cookie, loginCookie);
    assert.equal(h.destroyed(), 2);
  });
}

test('login reads multiple Set-Cookie values without forwarding attributes or other cookies', async () => {
  const other = 'other=one; Path=/; Expires=Wed, 01 Jan 2031 00:00:00 GMT';
  const h = loginHarness([loginReply([other, loginCookie + cookieAttributes]), authReply()]);
  await h.client.login('owner', 'test-password');
  assert.equal(h.calls[1].options.header.Cookie, loginCookie);
});

const cookieJarRow = [
  '#HttpOnly_workspace.example.test', 'FALSE', '/ledger', 'TRUE', '9999999999', cookieName, loginToken
].join('\t');

test('login prefers the validated raw response header over the native cookie jar', async () => {
  const current = cookieName + '=' + 'C'.repeat(43);
  const response = loginReply(current + cookieAttributes);
  response.cookies = cookieJarRow;
  const h = loginHarness([response, authReply()]);
  assert.equal((await h.client.login('owner', 'test-password')).cookie, current);
});

test('login refuses cookie jar entries without the workbench wire attributes', async () => {
  const response = loginReply(null);
  response.cookies = cookieJarRow;
  const h = loginHarness([response]);
  await assert.rejects(h.client.login('owner', 'test-password'), error => error instanceof core.LedgerError);
  assert.equal(h.calls.length, 1);
  assert.equal(h.client.session.cookie, '');
});

for (const [name, header] of [
  ['an explicit domain', loginCookie + cookieAttributes + '; Domain=workspace.example.test'],
  ['a parent domain', loginCookie + cookieAttributes + '; Domain=.example.test'],
  ['a root path', loginCookie + cookieAttributes.replace('Path=/ledger', 'Path=/')],
  ['a different path', loginCookie + cookieAttributes.replace('Path=/ledger', 'Path=/ledger/else')],
  ['an insecure cookie', loginCookie + cookieAttributes.replace('; Secure', '')],
  ['a script-readable cookie', loginCookie + cookieAttributes.replace('; HttpOnly', '')],
  ['an expired cookie', loginCookie + cookieAttributes.replace('3600', '0')],
  ['a missing lifetime', loginCookie + cookieAttributes.replace('; Max-Age=3600', '')],
  ['an invalid lifetime', loginCookie + cookieAttributes.replace('3600', 'NaN')],
  ['ambiguous lifetimes', loginCookie + cookieAttributes + '; Max-Age=86400'],
  ['an unrelated cookie', 'other=' + loginToken + cookieAttributes],
  ['an undersized token', cookieName + '=short' + cookieAttributes],
  ['a token with injected cookie data', loginCookie + '=other' + cookieAttributes],
  ['ambiguous workspace sessions', [loginCookie + cookieAttributes, existingCookie + cookieAttributes]]
]) {
  test('login rejects ' + name + ' before sending it back', async () => {
    const h = loginHarness([loginReply(header)]);
    await assert.rejects(h.client.login('owner', 'test-password'), error => error instanceof core.LedgerError);
    assert.equal(h.calls.length, 1);
    assert.equal(h.client.session.cookie, '');
  });
}

test('a missing cookies field gives a precise session error instead of a TypeError or HTTPS diagnosis', async () => {
  const response = loginReply(null);
  delete response.cookies;
  const h = loginHarness([response]);
  await assert.rejects(h.client.login('owner', 'test-password'),
    error => error instanceof core.LedgerError && error.status === 422 && /会话/.test(error.message));
});

test('a redirect login response is rejected without a follow-up account request', async () => {
  const h = loginHarness([reply({ error: 'redirect' }, 302)]);
  await assert.rejects(h.client.login('owner', 'test-password'), error => error.status === 302);
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].options.maxRedirects, 0);
});

test('a cookie never authenticates a login unless the workbench confirms it', async () => {
  const h = loginHarness([loginReply(), reply({ authenticated: false }), reply({ ok: true })]);
  await assert.rejects(h.client.login('owner', 'test-password'), error => error.status === 422);
  assert.equal(h.calls[2].url, origin + '/ledger/auth/logout');
  assert.equal(h.client.session.cookie, '');
  assert.equal(h.client.session.accountId, '');
});

test('a rejected workbench identity clears the candidate cookie and preserves the HTTP failure', async () => {
  const h = loginHarness([loginReply(), reply({ error: '会话已撤销' }, 401)]);
  await assert.rejects(h.client.login('owner', 'test-password'), error => error.status === 401 && error.message === '会话已撤销');
  assert.equal(h.client.session.cookie, '');
});

test('a non-workbench login response cannot start a local authenticated session', async () => {
  const response = loginReply();
  response.result = JSON.stringify({ authenticated: true, actor: { ...adminActor, source: 'xiaobai' } });
  const h = loginHarness([response, reply({ ok: true })]);
  await assert.rejects(h.client.login('owner', 'test-password'), error => error.status === 422);
  assert.deepEqual(h.calls.map(call => call.url), [origin + '/ledger/auth/login', origin + '/ledger/auth/logout']);
  assert.equal(h.client.session.cookie, '');
});

test('a restored session for another workspace cannot open a request', async () => {
  const h = clientHarness([]);
  h.client.session.origin = 'https://second-workspace.example.test';
  await assert.rejects(h.client.page(''), { status: 401 });
  assert.equal(h.calls.length, 0);
  assert.equal(h.client.session.cookie, '');
});

test('logout sends the workbench cookie only to its selected origin and clears local state', async () => {
  const h = clientHarness([reply({ ok: true })]);
  await h.client.logout();
  assert.equal(h.calls[0].url, origin + '/ledger/auth/logout');
  assert.equal(h.calls[0].options.header.Cookie, existingCookie);
  assert.equal(h.calls[0].options.header.Origin, origin);
  assert.equal(h.client.session.cookie, '');
});

function controllerHarness(authenticate = async () => true) {
  class FakeClient {
    session = new Session();
    constructor(address = '') { this.origin = address; }
    async status() { return { authenticated: true }; }
  }
  const state = new Map();
  const module = loadService('AppController', {
    '@kit.ArkWeb': { webview: { WebCookieManager: { clearAllCookiesSync() {} } } },
    './AttachmentFiles': { AttachmentFiles: class { clear(){} initialize(){} } },
    './CloudClient': { CloudClient: FakeClient },
    './HarmonyServices': { authenticate }
  }, { setOrCreate: (k, v) => state.set(k, v), get: k => state.get(k) });
  const controller = new module.AppController();
  controller.connectWorkspace(origin);
  return { controller, state };
}

const permissionKey = JSON.stringify([adminActor.roles, adminActor.permissions]);
const controllerScope = JSON.stringify([origin, 'owner', permissionKey]);

function unlockedFixture({ offlineAllowed = true } = {}) {
  return {
    ...new Session(), accountId: 'owner', cookie: existingCookie, expiresAt: 9999999999,
    origin, permissionKey, offlineAllowed
  };
}

test('delete requests use the existing audited data endpoint with revision, reason and authenticated session',async()=>{
 const h=clientHarness([reply({ok:true,revision:9})]);const record={id:'e1',kind:'entry',doc:'HM-1'};
 assert.equal(await h.client.remove(8,record,'误录重复业务'),9);
 const call=h.calls[0];assert.equal(call.url,'https://workspace.example.test/ledger/api/data');
 assert.deepEqual(JSON.parse(call.options.extraData),{revision:8,ops:[{action:'delete',record}],reason:'误录重复业务'});
 assert.equal(call.options.header.Origin, origin);
 assert.equal(call.options.header.Cookie, existingCookie);
});
test('server deletion rejection is not swallowed or retried',async()=>{
 const h=clientHarness([reply({error:'已月结，不能删除'},423)]);
 await assert.rejects(()=>h.client.remove(8,{id:'e1',kind:'entry'},'误录'),e=>e.status===423&&/月结/.test(e.message));assert.equal(h.calls.length,1);
});
function deletionHarness({changed=false,referenced=false,network=false}={}){
 const {controller:c,state}=controllerHarness();const original={id:'p1',kind:'project',name:'项目',code:'P1'};
 const remote=changed?{...original,name:'已在电脑更新'}:original;
 let rows=referenced?[remote,{id:'e1',kind:'entry',projectId:'p1'}]:[remote];let revision=4;const calls=[];const snapshots=[];
 c.client.session=unlockedFixture();c.scope=controllerScope;c.snapshot={records:rows,revision,fetchedAt:1};c.store.list=async()=>[];
 c.store.saveSnapshot=async(scope,snapshot)=>snapshots.push({scope,snapshot});
 c.client.page=async()=>({records:structuredClone(rows),revision,next:null});
 c.client.remove=async(rev,record,reason)=>{calls.push({rev,record,reason});if(network)throw new core.LedgerError('网络暂不可达');rows=[];revision++;return revision;};
 return{c,state,original,calls,snapshots};
}
test('confirmed deletion refreshes the real snapshot without making a local draft',async()=>{
 const h=deletionHarness();assert.match(await h.c.remove(h.original,'误录'),/已删除/);assert.equal(h.calls.length,1);assert.equal(h.calls[0].rev,4);assert.equal(h.c.snapshot.records.length,0);assert.equal(h.c.snapshot.revision,5);assert.equal(h.snapshots.length,1);
});
test('fresh concurrent changes and references block the network mutation',async()=>{
 for(const options of [{changed:true},{referenced:true}]){const h=deletionHarness(options);await assert.rejects(()=>h.c.remove(h.original,'误录'),/其他终端|关联/);assert.equal(h.calls.length,0);}
});
test('an ambiguous delete reply keeps local data and asks for refresh instead of queuing a replay',async()=>{
 const h=deletionHarness({network:true});await assert.rejects(()=>h.c.remove(h.original,'误录'),/结果未确认/);assert.equal(h.calls.length,1);assert.equal(h.c.snapshot.records.length,1);assert.equal(h.snapshots.length,0);
});
test('a delayed pre-delete refresh cannot resurrect the deleted record',async()=>{
 const h=deletionHarness();let replyPage;
 h.c.client.page=async()=>await new Promise(resolve=>{replyPage=resolve;});const refresh=h.c.refresh();
 await new Promise(setImmediate);
 h.c.snapshot={records:[],revision:5,fetchedAt:10};replyPage({records:[h.original],revision:4,next:null});await refresh;
 assert.equal(h.c.snapshot.records.length,0);assert.equal(h.c.snapshot.revision,5);assert.equal(h.snapshots.length,0);
});

test('failed controller login locks the workspace and preserves the original error', async () => {
  const { controller } = controllerHarness();
  const error = new core.LedgerError('拒绝登录', 401);
  controller.client.login = async () => { controller.client.session = new Session(); throw error; };
  await assert.rejects(() => controller.login('owner', 'test-password'), e => e === error && e.status === 401);
  assert.equal(controller.client.session.cookie, '');
  assert.equal(controller.scope, '');
  assert.equal(controller.workspaceOrigin, origin);
});

test('expired server session is rejected on unlock without exposing a cached account', async () => {
  const { controller, state } = controllerHarness();
  const error = new core.LedgerError('登录过期', 401);
  controller.vault.read = async () => JSON.stringify(unlockedFixture());
  controller.client.status = async () => { throw error; };
  await assert.rejects(() => controller.unlock(), e => e === error && e.status === 401);
  assert.equal(controller.client.session.cookie, '');
  assert.equal(controller.scope, '');
  assert.notEqual(state.get('locked'), false);
});

test('temporary network failure on unlock still opens only the matching encrypted snapshot', async () => {
  const { controller, state } = controllerHarness();
  const snapshot = { records: [{ id: 'p1', kind: 'project' }], revision: 9, fetchedAt: Date.now() - 86400000 };
  controller.vault.read = async () => JSON.stringify(unlockedFixture());
  controller.client.status = async () => { throw new core.LedgerError('暂时断网'); };
  controller.store.snapshot = async scope => { assert.equal(scope, controllerScope); return snapshot; };
  controller.store.saveSnapshot = async (scope, stored) => {
    assert.equal(scope, controllerScope);
    assert.strictEqual(stored, snapshot);
  };
  await controller.unlock();
  assert.strictEqual(controller.snapshot, snapshot);
  assert.equal(state.get('locked'), false);
});

test('certificate problems and online-only accounts never unlock offline snapshots', async () => {
  for (const [offlineAllowed, error] of [
    [true, new core.LedgerError('证书校验失败', 495)],
    [false, new core.LedgerError('暂时断网')]
  ]) {
    const { controller, state } = controllerHarness();
    controller.vault.read = async () => JSON.stringify(unlockedFixture({ offlineAllowed }));
    controller.client.status = async () => { throw error; };
    controller.store.snapshot = async () => assert.fail('Offline cache must stay locked');
    await assert.rejects(controller.unlock(), value => value === error);
    assert.equal(controller.scope, '');
    assert.equal(state.get('locked'), true);
  }
});

function shareHarness(failure) {
  const shows = [];
  class SharedData { constructor(record) { this.record = record; } }
  class ShareController {
    constructor(data) { assert.ok(data instanceof SharedData, 'ShareController requires Share Kit SharedData'); this.data = data; }
    async show(context, options) { shows.push({ context, options, data: this.data }); if (failure) throw failure; }
  }
  const module = loadService('HarmonyServices', {
    '@kit.UserAuthenticationKit': {}, '@kit.CryptoArchitectureKit': {}, '@kit.CoreFileKit': {},
    '@kit.ArkTS': {},
    '@kit.ArkData': { uniformTypeDescriptor: { UniformDataType: { TEXT: 'general.text' } } },
    '@kit.ShareKit': { systemShare: { SharedData, ShareController, SharePreviewMode: { DETAIL: 1 }, SelectionMode: { SINGLE: 0 } } }
  });
  return { module, shows };
}

test('project sharing sends Share Kit data with only the supplied summary', async () => {
  const { module, shows } = shareHarness();
  const context = { test: 'context' };
  await module.shareText(context, '项目一\n合同含税额：¥106.00');
  assert.equal(shows.length, 1);
  assert.strictEqual(shows[0].context, context);
  assert.deepEqual(shows[0].data.record, { utd: 'general.text', content: '项目一\n合同含税额：¥106.00', title: '柏应工作台 · 项目摘要' });
  assert.deepEqual(shows[0].options, { previewMode: 1, selectionMode: 0 });
});

test('share-panel cancellation remains an error for the page to handle', async () => {
  const failure = new Error('share cancelled');
  const { module } = shareHarness(failure);
  await assert.rejects(() => module.shareText({}, '项目摘要'), e => e === failure);
});

test('workbench preparation validates the account and awaits the private HttpOnly cookie before navigation', async () => {
  const events = [];
  let complete;
  const cookie = cookieName + '=' + 'W'.repeat(43);
  const client = { origin, session: { origin, cookie }, async status() { events.push('status'); return { authenticated: true }; } };
  const module = loadService('WorkbenchSession', {
    '@kit.ArkWeb': { webview: {
      WebviewController: { initializeWebEngine() { events.push('engine'); } },
      WebCookieManager: { async configCookie(url, value, incognito, includeHttpOnly) {
        assert.equal(url, 'https://workspace.example.test/ledger/');
        assert.equal(value, cookie + '; Path=/ledger; Secure; HttpOnly; SameSite=Lax');
        assert.equal(incognito, true); assert.equal(includeHttpOnly, true);
        events.push('cookie-start'); await new Promise(resolve => { complete = resolve; }); events.push('cookie-ready');
      } }
    } }
  });
  let ready = false;
  const pending = module.prepareWorkbenchSession(client, () => true).then(() => { ready = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ['status', 'engine', 'cookie-start']); assert.equal(ready, false);
  complete(); await pending; assert.equal(ready, true); assert.equal(events.at(-1), 'cookie-ready');
});

test('an expired account cannot inject any cookie into the web engine', async () => {
  const error = new core.LedgerError('登录过期', 401);
  const module = loadService('WorkbenchSession', { '@kit.ArkWeb': { webview: {
    WebviewController: { initializeWebEngine() { assert.fail('Must not initialize an expired session'); } },
    WebCookieManager: { configCookie() { assert.fail('Must not inject an expired session'); } }
  } } });
  await assert.rejects(() => module.prepareWorkbenchSession({ origin, async status() { throw error; } }, () => true), e => e === error);
});

test('web cookie API failures remain failures instead of reporting a ready workbench', async () => {
  const error = new Error('Cookie engine unavailable');
  const module = loadService('WorkbenchSession', { '@kit.ArkWeb': { webview: {
    WebviewController: { initializeWebEngine() {} },
    WebCookieManager: { async configCookie() { throw error; } }
  } } });
  const client = { origin, session: { origin, cookie: loginCookie }, async status() {} };
  await assert.rejects(() => module.prepareWorkbenchSession(client, () => true), e => e === error);
});

test('closing a workbench during cookie installation clears only the stale incognito session before the next write', async () => {
  const events = [];
  let active = true;
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const secondOrigin = 'https://second-workspace.example.test';
  const module = loadService('WorkbenchSession', { '@kit.ArkWeb': { webview: {
    WebviewController: { initializeWebEngine() {} },
    WebCookieManager: {
      async configCookie(url) {
        events.push(url);
        if (url === origin + '/ledger/') {
          entered.resolve();
          await release.promise;
        }
      },
      clearAllCookiesSync(incognito) {
        assert.equal(incognito, true);
        events.push('cleared');
      }
    }
  } } });
  const firstClient = { origin, session: { cookie: loginCookie }, async status() {} };
  const secondClient = { origin: secondOrigin, session: { cookie: existingCookie }, async status() {} };
  const firstWrite = module.prepareWorkbenchSession(firstClient, () => active);
  const rejected = assert.rejects(firstWrite, /会话已变更/);
  await entered.promise;
  const secondWrite = module.prepareWorkbenchSession(secondClient, () => true);
  active = false;
  release.resolve();
  await Promise.all([rejected, secondWrite]);
  assert.deepEqual(events, [origin + '/ledger/', 'cleared', secondOrigin + '/ledger/']);
});

function downloadHarness(saveResult = ['file://chosen/report.pdf'], limitMessage) {
  const handlers = {}; const operations = []; const state = { scope: 'scope-1', client: { origin } };
  class WebDownloadDelegate {
    onBeforeDownload(fn) { handlers.before = fn; }
    onDownloadUpdated(fn) { handlers.updated = fn; }
    onDownloadFinish(fn) { handlers.finish = fn; }
    onDownloadFailed(fn) { handlers.failed = fn; }
  }
  class DocumentViewPicker { async save(options) { operations.push(['save-dialog', options]); return saveResult; } }
  const fileIo = {
    OpenMode: { READ_WRITE: 1, CREATE: 2, TRUNC: 4 },
    openSync(uri, flags) { operations.push(['open', uri, flags]); return { fd: 10 }; },
    copyFileSync(src, dest) { operations.push(['copy', src, dest]); },
    closeSync(file) { operations.push(['close', file.fd]); },
    unlinkSync(file) { operations.push(['unlink', file]); }
  };
  const module = loadService('WorkbenchDownloads', {
    '@kit.ArkWeb': { webview: { WebDownloadDelegate } },
    '@kit.CoreFileKit': { picker: { DocumentViewPicker }, fileIo },
    './AppController': { appController: state }
  });
  const messages = [];
  const service = new module.WorkbenchDownloads({ cacheDir: '/cache' }, state.scope, origin,
    message => messages.push(message), limitMessage);
  const item = (url = 'blob:' + origin + '/01234567-89ab-cdef-0123-456789abcdef') => ({
    guid: 'download-1', canceled: false, started: '',
    getUrl() { return url; }, getTotalBytes() { return 128; }, getReceivedBytes() { return 128; },
    getGuid() { return this.guid; }, getSuggestedFileName() { return '../../报告.pdf'; },
    getLastErrorCode() { return 99; }, start(file) { this.started = file; }, cancel() { this.canceled = true; }
  });
  return { service, handlers, operations, messages, item, state };
}

test('same-origin blob reports download to a temporary file and export only to the user-selected destination', async () => {
  const h = downloadHarness(); const item = h.item(); h.handlers.before(item);
  assert.ok(item.started.startsWith('/cache/ledger-download-'));
  assert.ok(!item.started.slice('/cache/'.length).includes('/'));
  h.handlers.finish(item); await new Promise(resolve => setImmediate(resolve));
  assert.ok(h.operations.some(o => o[0] === 'copy' && o[2] === 10));
  assert.ok(h.operations.some(o => o[0] === 'unlink'));
  assert.match(h.messages.at(-1), /已保存/);
});

test('canceling the destination picker exports nothing and removes the temporary file', async () => {
  const h = downloadHarness([]); const item = h.item(); h.handlers.before(item); h.handlers.finish(item);
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(!h.operations.some(o => o[0] === 'copy'));
  assert.ok(h.operations.some(o => o[0] === 'unlink'));
});

test('oversized Drive originals direct the operator to the browser for declared and streamed sizes', () => {
  const limitMessage = '在浏览器中打开云盘';
  const driveOriginal = origin + '/ledger/api/drive/file/01234567-89ab-cdef-0123-456789abcdef?download=1';
  const h = downloadHarness(undefined, limitMessage);
  const limit = 64 * 1024 * 1024;
  const declared = h.item(driveOriginal);
  declared.getTotalBytes = () => limit + 1;
  h.handlers.before(declared);
  assert.equal(declared.canceled, true);
  assert.equal(declared.started, '');
  assert.equal(h.messages.at(-1), limitMessage);

  const streamed = h.item(driveOriginal);
  streamed.getTotalBytes = () => -1;
  h.handlers.before(streamed);
  assert.ok(streamed.started);
  streamed.getReceivedBytes = () => limit;
  h.handlers.updated(streamed);
  assert.equal(streamed.canceled, false);
  streamed.getReceivedBytes = () => limit + 1;
  h.handlers.updated(streamed);
  h.handlers.finish(streamed);
  assert.equal(streamed.canceled, true);
  assert.equal(h.messages.at(-1), limitMessage);
  assert.deepEqual(h.operations, [['unlink', streamed.started]]);
});

test('a completed download still enforces the file cap without a final progress callback', () => {
  const limitMessage = '在浏览器中打开云盘';
  const overLimit = 64 * 1024 * 1024 + 1;
  for (const finalBytes of [{ received: overLimit, total: -1 }, { received: 128, total: overLimit }]) {
    const h = downloadHarness(undefined, limitMessage);
    const item = h.item();
    item.getTotalBytes = () => -1;
    h.handlers.before(item);
    assert.ok(item.started);
    item.getReceivedBytes = () => finalBytes.received;
    item.getTotalBytes = () => finalBytes.total;

    h.handlers.finish(item);
    assert.equal(h.messages.at(-1), limitMessage);
    assert.deepEqual(h.operations, [['unlink', item.started]]);
  }
});

test('downloads refuse external URLs and a changed account scope', () => {
  const h = downloadHarness(); const external = h.item('https://evil.test/file'); h.handlers.before(external);
  assert.equal(external.canceled, true); assert.equal(external.started, '');
  h.state.client.origin = 'https://second-workspace.example.test';
  const changedOrigin = h.item(); h.handlers.before(changedOrigin);
  assert.equal(changedOrigin.canceled, true); assert.equal(changedOrigin.started, '');
  h.state.client.origin = origin;
  h.state.scope = 'other'; const item = h.item(); h.handlers.before(item);
  assert.equal(item.canceled, true); assert.equal(item.started, '');
});

test('leaving the workbench cancels active downloads instead of leaving a background export', () => {
  const h = downloadHarness(); const item = h.item(); h.handlers.before(item); h.service.dispose();
  assert.equal(item.canceled, true); assert.ok(h.operations.some(o => o[0] === 'unlink'));
});

function pdfHarness(uris = ['file://chosen/page.pdf']) {
  const writes = []; const state = { scope: 'scope-1', client: { origin } };
  class DocumentViewPicker { async save() { return uris; } }
  const module = loadService('WorkbenchPdf', {
    '@kit.CoreFileKit': { picker: { DocumentViewPicker }, fileIo: {
      OpenMode: { READ_WRITE: 1, CREATE: 2, TRUNC: 4 },
      openSync(uri) { writes.push(['open', uri]); return { fd: 10 }; },
      writeSync(fd, data) { writes.push(['write', fd, Array.from(new Uint8Array(data))]); return data.byteLength; },
      closeSync() { writes.push(['close']); }
    } }, './AppController': { appController: state }
  });
  const controller = {
    getUrl: () => origin + '/ledger/#network',
    async createPdf(options) {
      assert.equal(options.width, 8.27); assert.equal(options.height, 11.69);
      return { pdfArrayBuffer: () => new Uint8Array([0, 37, 80, 68, 70, 0]).subarray(1, 5) };
    }
  };
  return { module, controller, writes, state };
}
test('native PDF export uses A4 inches and writes only the returned byte range after destination selection', async () => {
  const h = pdfHarness();
  await h.module.exportWorkbenchPdf(h.controller, {}, h.state.scope);
  assert.deepEqual(h.writes.find(row => row[0] === 'write')[2], [37, 80, 68, 70]);
  assert.equal(h.writes.at(-1)[0], 'close');
});
test('canceling a PDF destination creates no exported file', async () => {
  const h = pdfHarness([]); assert.equal(await h.module.exportWorkbenchPdf(h.controller, {}, h.state.scope), '已取消导出');
  assert.equal(h.writes.length, 0);
});
test('a locked or changed account cannot start exporting a page', async () => {
  const h = pdfHarness(); h.state.scope = '';
  await assert.rejects(() => h.module.exportWorkbenchPdf(h.controller, {}, 'scope-1'), /打开当前工作台页面/);
  assert.equal(h.writes.length, 0);
});
test('an external browser page cannot be exported as the current workspace PDF', async () => {
  const h = pdfHarness();
  h.controller.getUrl = () => 'https://second-workspace.example.test/ledger/';
  h.controller.createPdf = async () => assert.fail('External content must not be exported');
  await assert.rejects(h.module.exportWorkbenchPdf(h.controller, {}, h.state.scope), /打开当前工作台页面/);
  assert.equal(h.writes.length, 0);
});

function attachmentHarness() {
  const directory=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'ledger-original-'));
  const connections=[];
  const io={listFileSync:fs.readdirSync,accessSync:fs.existsSync,unlinkSync:fs.unlinkSync,
    OpenMode:{CREATE:1,READ_WRITE:2,TRUNC:4},openSync:p=>({fd:fs.openSync(p,'w+')}),closeSync:f=>fs.closeSync(f.fd),
    statSync:file=>typeof file==='number'?fs.fstatSync(file):fs.statSync(file),
    writeSync:(fd,data)=>fs.writeSync(fd,Buffer.from(data),0,Math.min(7,data.byteLength))};
  const network={RequestMethod:{GET:'GET'},createHttp:()=>{
    const h={handlers:{},on(event,fn){this.handlers[event]=fn},destroy(){this.destroyed=true},
      requestInStream(url,options){this.url=url;this.options=options;return new Promise((resolve,reject)=>{this.status=resolve;this.fail=reject})}};
    connections.push(h);return h;
  }};
  const {AttachmentFiles}=loadService('AttachmentFiles',{'@kit.NetworkKit':{http:network},'@kit.CoreFileKit':{fileIo:io},
    '@kit.ArkTS':{util:{generateRandomUUID:require('node:crypto').randomUUID}}});
  const files=new AttachmentFiles();files.initialize(directory);
  const id=require('node:crypto').randomUUID();
  return {directory,files,id,connections,clean(){files.clear();fs.rmSync(directory,{recursive:true,force:true})}};
}
const packet=b=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);
test('PDF preview and save share one exact streamed original, report real bytes and reuse cache',async()=>{
 const h=attachmentHarness(),progress=[];try{
 const watch=(n,total)=>progress.push([n,total]),app=h.files.open('account',origin,existingCookie,h.id,'合同.pdf',watch);
 const save=h.files.open('account',origin,existingCookie,h.id,'合同.pdf',()=>{});assert.equal(app,save);
 const c=h.connections[0],data=Buffer.from('%PDF-1.7\n合同原字节\n%%EOF');
 c.handlers.headersReceive({'Content-Length':String(data.length)});
 c.handlers.dataReceive(packet(data.subarray(0,10)));c.status(200);
 c.handlers.dataReceive(packet(data.subarray(10)));c.handlers.dataEnd();
 assert.deepEqual(fs.readFileSync(await save.ready),data);assert.equal(await app.ready,app.path);
 assert.deepEqual(progress.at(-1),[data.length,data.length]);assert.equal(c.options.maxRedirects,0);assert.equal(c.url,origin+'/ledger/api/files/'+h.id);
 h.files.release(app,watch);assert.equal(h.files.open('account',origin,existingCookie,h.id,'合同.pdf',()=>{}),app);assert.equal(h.connections.length,1);
 h.files.clear();assert.equal(fs.existsSync(app.path),false);
 }finally{h.clean()}
});
test('truncated originals and HTTP error pages are discarded; retries start clean and login changes cancel stale downloads',async()=>{
 const h=attachmentHarness();try{
 for(const [code,len] of [[200,99],[403,2]]){
 const f=h.files.open('a',origin,existingCookie,h.id,'合同.pdf',()=>{}),c=h.connections.at(-1);
 c.handlers.headersReceive({'content-length':len});c.handlers.dataReceive(packet(Buffer.from('xx')));c.handlers.dataEnd();c.status(code);
 await assert.rejects(f.ready);assert.equal(fs.existsSync(f.path),false);
 }
 const f=h.files.open('a',origin,existingCookie,h.id,'合同.pdf',()=>{});
 const replacement=h.files.open('b',origin,loginCookie,h.id,'合同.pdf',()=>{});
 await assert.rejects(f.ready,/取消/);h.files.clear();await assert.rejects(replacement.ready,/取消/);
 }finally{h.clean()}
});

test('锁定清空日程缓存，同一账号重新解锁也拒收锁定前的回包', () => {
  const { controller } = controllerHarness();
  const views = controller.sessionViews;
  views.reset(controllerScope);
  const ticket = views.begin(controllerScope, 'calendar');
  views.save(controllerScope, 'calendar', ticket, {events:[{title:'私密日程'}]});
  controller.lock();
  assert.equal(views.read(controllerScope, 'calendar'), undefined);
  views.reset(controllerScope);
  views.save(controllerScope, 'calendar', ticket, {events:[{title:'旧日程'}]});
  assert.equal(views.read(controllerScope, 'calendar'), undefined);
});

test('offline-eligible resume bounds the session probe without shortening ordinary requests', async () => {
  const h = clientHarness([authReply(), authReply()]);
  await h.client.status(true);
  await h.client.status();
  assert.deepEqual(h.calls.map(c => [c.options.connectTimeout, c.options.readTimeout]), [[4000,5000],[12000,20000]]);
});

function retainedDisk() {
  return { session: JSON.stringify({...unlockedFixture(), isWorkspaceOwner:true}), snapshots:new Map(), views:'', reads:[] };
}
function coldBoot(disk) {
  const {controller:c,state}=controllerHarness();
  c.vault.read = async () => disk.session;
  c.vault.write = async (_, value) => { disk.session = value; };
  c.vault.remove = async () => { disk.session = ''; };
  c.store.snapshot = async scope => { disk.reads.push(scope); return structuredClone(disk.snapshots.get(scope)); };
  c.store.saveSnapshot = async (scope,data) => disk.snapshots.set(scope, structuredClone(data));
  c.store.clearSnapshot = async scope => disk.snapshots.delete(scope);
  c.store.recentViews = async scope => scope === disk.viewsScope ? disk.views : '';
  c.store.saveViews = async (scope,value) => { disk.viewsScope=scope;disk.views=value; };
  c.store.clearViews = async () => { disk.views=''; };
  c.client.logout = async () => {};
  c.client.page = async () => ({records:[{id:'today'}], revision:2, next:null});
  return {c,state};
}
const lastLedger = () => ({records:[{id:'last'}],revision:46,fetchedAt:Date.now()-86400000});
function storeDay(c) {
  c.sessionViews.save(c.scope,'calendar',c.sessionViews.begin(c.scope,'calendar'),{
    events:[{id:'p',kind:'personal',start:'2026-12-26',end:'2026-12-26',title:'拍摄'}],
    personalVersion:4,warning:'',taxEpoch:0
  });
}

test('cold boot unblocks on the authorized previous ledger before full fetch, without draining drafts', async t => {
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-25T07:00:00+08:00')});
  const disk=retainedDisk();
  const first=coldBoot(disk).c;
  first.client.page=async()=>lastLedger();
  await first.unlock();
  storeDay(first);
  await first.viewWrites;
  assert.match(disk.views,/拍摄/);
  first.lock();
  t.mock.timers.tick(86400000);
  const {c,state}=coldBoot(disk);
  const response=Promise.withResolvers();
  const identity=Promise.withResolvers();
  c.client.status=()=>identity.promise;
  c.client.page=()=>response.promise;
  let syncs=0;
  c.engine.sync=async()=>{syncs++;};
  const opened=c.unlock();
  await new Promise(setImmediate);
  assert.equal(c.scope,'');
  assert.equal(disk.reads.length,1);
  identity.resolve();
  await new Promise(setImmediate);
  assert.equal(state.get('locked'),false);
  await opened;
  assert.equal(c.snapshot.records[0].id,'last');
  assert.equal(c.showingSaved,true);
  assert.equal(c.refreshingSaved,true);
  assert.equal(c.sessionViews.read(c.scope,'calendar').events[0].title,'拍摄');
  response.resolve({records:[{id:'today'}],revision:2,next:null});
  await new Promise(setImmediate);
  assert.equal(c.snapshot.records[0].id,'today');
  assert.equal(c.showingSaved,false);
  assert.equal(c.refreshingSaved,false);
  assert.equal(disk.snapshots.get(controllerScope).revision,2);
  assert.equal(syncs,0);
});

test('known rejection at login or during refresh invalidates even the next offline boot', async () => {
  for(const stage of ['status','page']){
    const disk=retainedDisk();
    disk.snapshots.set(controllerScope,lastLedger());
    const {c,state}=coldBoot(disk);
    c.client[stage]=async()=>{throw new core.LedgerError('已撤销',401);};
    if(stage==='status') await assert.rejects(c.unlock(),/已撤销/);
    else await c.unlock();
    await new Promise(setImmediate);
    assert.equal(state.get('locked'),true);
    assert.equal(disk.session,'');
    assert.equal(disk.snapshots.size,0);
    const next=coldBoot(disk).c;
    next.client.status=async()=>{throw new core.LedgerError('断网');};
    await assert.rejects(next.unlock(),/请登录/);
  }
});

test('a changed grant bypasses saved data even if account id and role names match', async () => {
  const disk=retainedDisk();
  disk.snapshots.set(controllerScope,lastLedger());
  const {c}=coldBoot(disk);
  c.client.status=async()=>{c.client.session.isWorkspaceOwner=false;};
  await c.unlock();
  assert.equal(disk.reads.length,0);
  assert.equal(c.snapshot.records[0].id,'today');
  assert.equal(JSON.parse(disk.session).isWorkspaceOwner,false);
  storeDay(c);
  await c.viewWrites;
  assert.equal(disk.views,'');
});

test('unusable snapshots never replace online data or unlock offline',async()=>{
  for(const data of [{fetchedAt:Date.now()-72*3600000},{fetchedAt:Date.now()+60000},
    {records:[null]},{records:[{id:'a'},{id:'a'}]},{revision:-2}]){
    const disk=retainedDisk();
    disk.snapshots.set(controllerScope,{...lastLedger(),...data});
    const offline=coldBoot(disk).c;
    offline.client.status=async()=>{throw new core.LedgerError('断网');};
    await assert.rejects(offline.unlock(),/本机没有/);
    const online=coldBoot(disk).c;
    await online.unlock();
    assert.equal(online.snapshot.records[0].id,'today');
  }
  const disk=retainedDisk();
  disk.session=JSON.stringify({...unlockedFixture(),expiresAt:1});
  await assert.rejects(coldBoot(disk).c.unlock(),/已失效/);
  assert.equal(disk.reads.length,0);
});

test('sign out waits for outstanding cache saves and drops a late fetch without clearing drafts',async()=>{
  const disk=retainedDisk();
  disk.snapshots.set(controllerScope,lastLedger());
  const {c}=coldBoot(disk);
  const page=Promise.withResolvers();
  const pending=Promise.withResolvers();
  c.client.page=()=>page.promise;
  await c.unlock();
  c.store.saveViews=async(_,json)=>{await pending.promise;disk.views=json;};
  storeDay(c);
  const done=c.logout();
  await new Promise(setImmediate);
  pending.resolve();
  await done;
  page.resolve({records:[{id:'late'}],revision:79,next:null});
  await new Promise(setImmediate);
  assert.equal(c.scope,'');
  assert.equal(c.snapshot.records.length,0);
  assert.equal(disk.session,'');
  assert.equal(disk.views,'');
  assert.equal(disk.snapshots.size,0);
});

test('a failed cache write still displays online records and retires stale local rows',async()=>{
  const disk=retainedDisk();
  disk.snapshots.set(controllerScope,lastLedger());
  const {c}=coldBoot(disk);
  c.store.saveSnapshot=async()=>{throw new Error('disk full');};
  await c.unlock();
  await new Promise(setImmediate);
  assert.equal(c.snapshot.records[0].id,'today');
  assert.equal(c.showingSaved,false);
  assert.equal(disk.snapshots.size,0);
});

test('denied application unlock reads neither the session secret nor cached business data', async () => {
  const {controller:c,state}=controllerHarness(async()=>false);
  c.policy.biometric=true;
  let reads=0;
  c.vault.read=c.store.snapshot=c.store.recentViews=async()=>{reads++;return '';};
  await assert.rejects(c.unlock(),/未完成解锁/);
  assert.equal(reads,0);
  assert.equal(c.scope,'');
  assert.equal(state.get('locked'),true);
});

test('lock protects a delayed successful refresh and preserves the last authorized offline copy',async()=>{
  const disk=retainedDisk();
  disk.snapshots.set(controllerScope,lastLedger());
  const {c}=coldBoot(disk);
  const page=Promise.withResolvers();
  c.client.page=()=>page.promise;
  await c.unlock();
  c.lock();
  page.resolve({records:[{id:'late'}],revision:79,next:null});
  await new Promise(setImmediate);
  assert.equal(c.scope,'');
  assert.equal(c.snapshot.records.length,0);
  assert.equal(disk.snapshots.get(controllerScope).revision,46);
  const next=coldBoot(disk).c;
  next.client.status=async()=>{throw new core.LedgerError('断网');};
  await next.unlock();
  assert.equal(next.snapshot.records[0].id,'last');
  assert.equal(next.offline,true);
});
