import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createEdge } from '../../../deploy/cloud/front.mjs';
import { hubServer, openHub } from '../../../network/hub.mjs';
import { readInvite, signedBytes } from '../../../network/protocol.mjs';
import { issueFirstOwner } from '../../../tests/first-owner-fixture.cjs';
import ts from 'typescript';

const repository = fileURLToPath(new URL('../../../', import.meta.url));
// This isolated HTTPS client connects to a loopback test hub. Public installations must reject that hub.
const hostname = 'localhost';
const origin = 'https://' + hostname;
const clientOrigin = 'https://harmony-fixture.example.test';
const nativeSource = fileURLToPath(new URL('../entry/src/main/ets/', import.meta.url));

function loadNativeModules(http) {
  const modules = new Map();
  function load(file) {
    if (modules.has(file)) return modules.get(file);

    const compiled = ts.transpileModule(readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
    }).outputText;
    const module = { exports: {} };
    const require = specifier => {
      if (specifier === '@kit.NetworkKit') return { http };
      if (specifier.startsWith('@kit.')) return {};

      const modulePath = path.resolve(path.dirname(file), specifier);
      const source = [modulePath + '.ts', modulePath + '.ets'].find(existsSync);
      assert.ok(source, '找不到客户端模块 ' + specifier);
      return load(source);
    };
    const execute = vm.runInThisContext('(function(require,module,exports){' + compiled + '\n})', { filename: file });
    execute(require, module, module.exports);
    modules.set(file, module.exports);
    return module.exports;
  }
  return {
    CloudClient: load(path.join(nativeSource, 'services/CloudClient.ets')).CloudClient,
    addonForms: load(path.join(nativeSource, 'core/ProjectAddons.ts')),
    finance: load(path.join(nativeSource, 'core/JointFinance.ts')),
    partnerships: load(path.join(nativeSource, 'core/Partnership.ts')),
    enterprise: load(path.join(nativeSource, 'core/EnterpriseChecks.ts')),
    tax: load(path.join(nativeSource, 'core/TaxReminders.ts')),
    pageGuide: load(path.join(nativeSource, 'core/PageGuide.ts')),
    collaboration: load(path.join(nativeSource, 'core/Collaboration.ts')),
    workspaceHome: load(path.join(nativeSource, 'core/WorkspaceHome.ts')),
    scheduleForms: load(path.join(nativeSource, 'core/ProjectWorkspace.ts'))
  };
}

function requestEdge(port, ca, { url, method = 'GET', headers = {}, body }) {
  const target = new URL(url);
  assert.equal(target.origin, origin);
  return new Promise((resolve, reject) => {
    const request = https.request({
      hostname: '127.0.0.1',
      servername: target.hostname,
      port,
      path: target.pathname + target.search,
      method,
      headers: { Host: target.host, ...headers },
      ca,
      rejectUnauthorized: true,
      agent: false,
      signal: AbortSignal.timeout(5000)
    }, async response => {
      try {
        const chunks = [];
        for await (const chunk of response) chunks.push(chunk);
        resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) });
      } catch (error) {
        reject(error);
      }
    });
    request.on('error', reject);
    request.end(body);
  });
}

function nativeNetworkKit(port, ca) {
  return {
    RequestMethod: { GET: 'GET', POST: 'POST' },
    HttpDataType: { STRING: 'STRING', ARRAY_BUFFER: 'ARRAY_BUFFER' },
    createHttp() {
      return {
        async request(url, options) {
          assert.equal(options.maxRedirects, 0);
          // NetworkKit maps the app's synthetic DNS name to the isolated TLS edge.
          const target = new URL(url);
          assert.equal(target.origin, clientOrigin);
          url = origin + target.pathname + target.search;
          const headers = { ...options.header };
          if (headers.Origin) {
            assert.equal(headers.Origin, clientOrigin);
            headers.Origin = origin;
          }
          let body = options.extraData;
          if (body instanceof ArrayBuffer) body = Buffer.from(body);
          if (options.multiFormDataList) {
            assert.equal(headers['Content-Type'], 'multipart/form-data');
            const form = new FormData();
            for (const file of options.multiFormDataList) {
              assert.ok(file.contentType, 'API 26 MultiFormData requires a content type on every part');
              if (file.filePath) {
                form.append(file.name, new Blob([readFileSync(file.filePath)], { type: file.contentType }), file.remoteFileName);
              } else {
                form.append(file.name, file.data);
              }
            }
            const payload = new Response(form);
            headers['Content-Type'] = payload.headers.get('content-type');
            body = Buffer.from(await payload.arrayBuffer());
          }
          const response = await requestEdge(port, ca, { url, method: options.method, headers, body });
          return {
            responseCode: response.status,
            result: options.expectDataType === 'ARRAY_BUFFER' ? Uint8Array.from(response.body).buffer : response.body.toString('utf8'),
            header: response.headers
          };
        },
        destroy() {}
      };
    }
  };
}

test('Harmony CloudClient exercises project, attachments, contracts, reimbursement and session over standalone HTTPS', { timeout: 25000 }, async t => {
  const directory = mkdtempSync(path.join(tmpdir(), 'biin-harmony-contract-'));
  let workspace;
  let edge;
  t.after(async () => {
    try {
      if (edge?.listening) await new Promise(resolve => edge.close(resolve));
      if (workspace?.exitCode === null && workspace.signalCode === null) {
        const stopped = once(workspace, 'exit');
        workspace.kill('SIGTERM');
        await stopped;
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  const certificate = spawnSync('openssl', [
    'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1',
    '-nodes', '-days', '1', '-subj', '/CN=' + hostname,
    '-addext', 'subjectAltName=DNS:' + hostname, '-addext', 'extendedKeyUsage=serverAuth',
    '-keyout', 'tls.key', '-out', 'tls.crt'
  ], { cwd: directory, encoding: 'utf8', windowsHide: true });
  if (certificate.error?.code === 'ENOENT') return t.skip('需要 OpenSSL 生成临时 HTTPS 测试证书。');
  assert.ifError(certificate.error);
  assert.equal(certificate.status, 0, certificate.stderr);
  const ca = readFileSync(path.join(directory, 'tls.crt'));
  const bridgeToken = randomBytes(32).toString('hex');

  workspace = spawn(process.execPath, ['--input-type=module', '--eval', `
    import { once } from 'node:events';
    const { server } = await import('./cloud/server.mjs');
    if (!server.listening) await once(server, 'listening');
    process.send({ port: server.address().port });
  `], {
    cwd: repository,
    env: {
      SystemRoot: process.env.SystemRoot,
      BAICE_STANDALONE: '1',
      BAICE_PUBLIC_ORIGIN: origin,
      LEDGER_HOST: '127.0.0.1',
      LEDGER_PORT: '0',
      LEDGER_DATA_DIR: path.join(directory, 'workspace'),
      LEDGER_BRIDGE_TOKEN: bridgeToken
    },
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    windowsHide: true
  });
  let startupError = '';
  workspace.stderr.on('data', chunk => { startupError = (startupError + chunk).slice(-1500); });
  const [{ port: upstreamPort }] = await Promise.race([
    once(workspace, 'message', { signal: AbortSignal.timeout(8000) }),
    once(workspace, 'exit').then(([code]) => { throw new Error(`工作台提前退出（${code}）\n${startupError}`); })
  ]);
  const token = await issueFirstOwner('http://127.0.0.1:' + upstreamPort, { bridgeToken });

  const previousDirectory = process.cwd();
  try {
    process.chdir(directory);
    edge = createEdge({ BAICE_PUBLIC_ORIGIN: origin, BIIN_UPSTREAM_PORT: upstreamPort }).server;
  } finally {
    process.chdir(previousDirectory);
  }
  edge.listen(0, '127.0.0.1');
  await once(edge, 'listening');
  const edgePort = edge.address().port;
  const exchange = async (route, { body, cookie, headers = {} } = {}) => {
    const multipart = body instanceof FormData ? new Response(body) : undefined;
    return requestEdge(edgePort, ca, {
      url: origin + route,
      method: body === undefined ? 'GET' : 'POST',
      body: multipart ? Buffer.from(await multipart.arrayBuffer()) : JSON.stringify(body),
      headers: {
        ...headers,
        ...(cookie ? { Cookie: cookie } : {}),
        ...(body === undefined ? {} : { Origin: origin, 'Content-Type': multipart?.headers.get('content-type') ?? 'application/json' })
      }
    });
  };
  const json = async (route, options, status = 200) => {
    const response = await exchange(route, options);
    assert.equal(response.status, status, response.body.toString('utf8'));
    return JSON.parse(response.body);
  };

  await assert.rejects(
    requestEdge(edgePort, undefined, { url: origin + '/ledger/auth/me' }),
    { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' }
  );
  assert.equal((await exchange('/ledger/auth/me')).status, 401);
  const owner = { username: 'harmony_owner', password: 'Test8A' + randomBytes(16).toString('hex') };
  const startSetup = await exchange('/ledger/auth/setup', { body: { token } });
  assert.equal(startSetup.status, 200);
  const setupCookie = startSetup.headers['set-cookie']?.find(line => /^baice_setup_[a-f0-9]{14}=[A-Za-z0-9_-]+;/.test(line));
  assert.ok(setupCookie, 'HTTPS 开通交换应设置短期会话 Cookie');
  const activation = await exchange('/ledger/auth/setup/complete', {
    cookie: setupCookie.split(';')[0],
    body: { ...owner, month: '2026-12', brand: '鸿蒙联调工作室' }
  });
  assert.equal(activation.status, 200, activation.body.toString('utf8'));
  const loginCookie = activation.headers['set-cookie']?.find(line => /^baice_[a-f0-9]{14}=[A-Za-z0-9_-]+;/.test(line));
  assert.ok(loginCookie, '首次开通完成后应签发管理员登录 Cookie');
  const ownerCookie = loginCookie.split(';')[0];

  const { CloudClient, addonForms, collaboration, scheduleForms, workspaceHome, partnerships, finance, enterprise, tax, pageGuide } = loadNativeModules(nativeNetworkKit(edgePort, ca));
  const api = new CloudClient(clientOrigin);
  const nativeSession = await api.login(owner.username, owner.password);
  assert.equal(nativeSession.origin, clientOrigin);
  assert.equal(nativeSession.username, owner.username);
  assert.equal(nativeSession.isWorkspaceOwner, true);
  assert.equal(nativeSession.offlineAllowed, true);
  assert.ok(nativeSession.cookie && nativeSession.cookie !== ownerCookie);
  assert.equal((await api.status()).account_id, nativeSession.accountId);

  const initial = await api.page('');
  const project = { id: 'harmony-fixture', kind: 'project', name: '联调项目', contract: 1000, budget: 200, rate: 6, status: '制作中' };
  const contact = { id: 'harmony-staff', kind: 'contact', name: '联调垫付人', role: '制片 / 员工' };
  const projectRevision = await api.save(initial.revision, project);
  await api.save(projectRevision, contact);
  const listed = await api.page('');
  assert.deepEqual(listed.records.filter(row => row.kind === 'project'), [{ ...project, code: 'P001' }]);
  assert.equal(listed.next, null);

  await t.test('小星星仅接受已登录的固定页面主题，未配置 AI 只读提示，禁止提交业务字段', async () => {
    const endpoint = pageGuide.GUIDE_API;
    const route = endpoint + '?topic=projectForm';
    assert.equal((await exchange(route)).status, 401);
    const response = pageGuide.readGuide(await api.workspaceGet(route));
    assert.equal(response.canAsk, false);
    assert.equal(response.ai, false);
    assert.ok(response.summary.includes('项目'));
    assert.ok(!response.summary.includes(project.name));
    await assert.rejects(api.workspaceGet(endpoint + '?topic=unlisted'), { status: 400 });
    await assert.rejects(api.workspaceGet(route + '&name=ignored'), { status: 400 });
    await assert.rejects(api.workspacePost(endpoint, { topic: 'entry', project: project.name }), { status: 400 });
    await assert.rejects(api.workspacePost(endpoint, { topic: 'entry' }), { status: 403 });
    assert.deepEqual(await api.page(''), listed);
  });

  await t.test('主账号未连接豆包时仍可立项、查看预算，不创建空评估或触发额外调用', async () => {
    const read = { action: 'read', projectId: project.id };
    assert.deepEqual(await api.workspacePost(partnerships.ASSESSMENT_API, read), { status: 'unconfigured', version: 0 });
    await assert.rejects(api.workspacePost(partnerships.ASSESSMENT_API, { ...read, action: 'start' }), { status: 409 });
    assert.deepEqual(await api.workspacePost(partnerships.BUDGET_API, read), { version: 0 });
    assert.ok(!(await api.workspaceGet('/ledger/api/assistant/tasks')).tasks.some(t => t.kind === 'assessment'));
  });

  const overview = await api.projectAction('overview', { projectId: project.id });
  const input = { title: '拍摄', phase: 'shoot', startDate: '2026-12-18', endDate: '2026-12-19' };
  const savedSchedule = await api.projectAction('command', {
    projectId: project.id, revision: overview.revision, mutationId: randomUUID(), action: 'saveTask', input
  });
  const currentSchedule = await api.projectAction('overview', { projectId: project.id });
  assert.equal(currentSchedule.plan.tasks[0].id, savedSchedule.plan.tasks[0].id);
  assert.equal(currentSchedule.plan.tasks[0].startDate, input.startDate);

  const fileContent = '合成拍摄资料';
  const filePath = path.join(directory, 'fixture.txt');
  writeFileSync(filePath, fileContent);
  const attachment = await api.upload(filePath, 'fixture.txt', 'text/plain');
  const preview = await api.attachmentInfo(attachment.id);
  assert.equal(preview.previewKind, 'text');
  assert.equal(preview.text, fileContent);
  assert.equal((await exchange('/ledger/api/files/' + attachment.id)).status, 401);

  const template = await api.uploadContract(path.join(repository, 'assets/sample-contract.docx'), '样例模板.docx', 'upload-template');
  assert.equal((await api.contractAction('check-fields', template.record)).ok, true);

  const draft = await api.reimbursementCommand({
    id: 'harmony-reimbursement', action: 'save', expectedVersion: 0, projectId: project.id, contactId: contact.id,
    lines: [{ id: 'parking-line', date: '2026-12-18', category: '停车', amount: '30', purpose: '合成拍摄', merchant: '联调停车场', receiptStatus: '待补票', attachments: [] }]
  });
  assert.equal(draft.bill.status, 'draft');
  assert.equal((await api.reimbursement(draft.bill.id)).bill.lines[0].amount, '30.00');
  const csv = await api.exportReimbursement(draft.bill.id);
  assert.match(csv.name, /\.csv$/);
  assert.match(csv.text, /联调停车场/);
  assert.ok(!(await api.page('')).records.some(row => row.kind === 'entry'));

  const invite = await api.externalCommand({ action: 'create', projectId: project.id, hours: 24, label: '联调报销' });
  assert.equal(invite.item.status, 'active');
  assert.match(invite.fragment, /^[A-Za-z0-9_-]{43}$/);
  const context = await exchange('/ledger/external-reimbursement/context', {
    headers: { 'X-Reimbursement-Link': invite.fragment },
    body: {}
  });
  assert.equal(context.status, 200);
  assert.equal(JSON.parse(context.body).label, '联调报销');
  const revoked = await api.externalCommand({ action: 'revoke', id: invite.item.id });
  assert.equal(revoked.ok, true);
  assert.equal((await exchange('/ledger/external-reimbursement/context', {
    headers: { 'X-Reimbursement-Link': invite.fragment },
    body: {}
  })).status, 410);

  const opc = await exchange('/ledger/api/opc/state', { cookie: nativeSession.cookie });
  assert.equal(opc.status, 200);
  assert.equal(JSON.parse(opc.body).connected, false);
  assert.equal((await exchange('/ledger/api/opc/state')).status, 401);

  await t.test('原生日历使用服务端个人日程版本，并与 OPC 读取结果一致', async () => {
    const statePath = '/ledger/api/calendar/state';
    const personalPath = '/ledger/api/calendar/personal';
    assert.equal((await exchange(statePath)).status, 401);
    const state = await api.workspaceGet(statePath);
    assert.ok(state.events.some(event => event.kind === 'task' && event.ref === savedSchedule.plan.tasks[0].id));
    const schedule = {
      title: '制片筹备沟通', start: '2026-12-18', end: '2026-12-18',
      fromTime: '09:30', toTime: '10:30', note: '合成外景筹备', busy: true, done: false
    };
    await api.workspacePost(personalPath, { ...schedule, personalVersion: state.personalVersion });
    const synced = await json(statePath, { cookie: ownerCookie });
    const event = synced.events.find(row => row.kind === 'personal' && row.title === schedule.title);
    assert.ok(event?.ref);
    assert.deepEqual([event.fromTime, event.toTime, event.note, event.busy, event.reserve],
      [schedule.fromTime, schedule.toTime, schedule.note, true, true]);
    await assert.rejects(api.workspacePost(personalPath, { ...schedule, personalVersion: state.personalVersion }), { status: 409 });
    await api.workspacePost(personalPath, { ...schedule, id: event.ref, done: true, personalVersion: synced.personalVersion });
    const updated = await api.workspaceGet(statePath);
    assert.deepEqual(updated.events.filter(row => row.ref === event.ref).map(row => [row.done, row.busy, row.reserve]), [[true, false, true]]);
    await api.workspacePost(personalPath, { id: event.ref, remove: true, personalVersion: updated.personalVersion });
    assert.ok(!(await api.workspaceGet(statePath)).events.some(row => row.ref === event.ref));
  });

  await t.test('原生云盘上传、原件下载与报销附件留档共用 OPC 存储', async () => {
    const original = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO9hfXcAAAAASUVORK5CYII=', 'base64');
    const content = Uint8Array.from(original).buffer;
    const name = 'native-drive-fixture.png';
    const query = new URLSearchParams({ name, projectId: project.id, private: '1' });
    const uploaded = await api.workspaceUploadBytes('/ledger/api/drive/upload?' + query, content);
    const state = await json('/ledger/api/drive/state', { cookie: ownerCookie });
    assert.ok(state.files.some(file => file.id === uploaded.id && file.name === name && file.projectId === project.id));
    const filePath = '/ledger/api/drive/file/' + uploaded.id;
    assert.equal((await exchange(filePath)).status, 401);
    assert.deepEqual(Buffer.from(await api.workspaceDownload(filePath)), original);

    const recognize = id => api.workspacePost('/ledger/api/receipts/recognize', { kind: 'entry', fileId: id });
    await assert.rejects(recognize(uploaded.id), { status: 404 });
    const adopted = await api.workspacePost('/ledger/api/drive/adopt', { id: uploaded.id });
    assert.notEqual(adopted.id, uploaded.id);
    assert.equal(adopted.name, name);
    assert.equal(adopted.size, original.byteLength);
    const retained = await exchange('/ledger/api/files/' + adopted.id, { cookie: ownerCookie });
    assert.equal(retained.status, 200);
    assert.deepEqual(retained.body, original);
    await assert.rejects(recognize(adopted.id), { status: 409 });
    assert.deepEqual(Buffer.from(await api.workspaceDownload(filePath)), original);
  });

  await t.test('没有连接柏应网络时，鸿蒙更新网关只显示空目录并拒绝下载', async () => {
    const statusPath = '/ledger/api/updates/harmony/status';
    const downloadPath = '/ledger/api/updates/harmony/download?id=' + randomUUID();
    assert.equal((await exchange(statusPath)).status, 401);
    assert.deepEqual(await api.workspaceGet(statusPath), { connected: false, trusted: false, items: [] });
    await assert.rejects(api.workspaceDownload(downloadPath), { status: 409 });
    assert.equal((await exchange(statusPath, { cookie: ownerCookie, body: {} })).status, 404);
  });

  await t.test('原生 AI 队列沿用工作台权限，模型未连接时不会新建或重试任务', async () => {
    const queue = '/ledger/api/assistant/tasks';
    assert.equal((await exchange(queue)).status, 401);
    const status = await api.workspaceGet('/ledger/api/assistant/status');
    assert.equal(status.mode, 'agent_plan');
    assert.equal(status.available, true);
    assert.equal(status.configured, false);
    assert.deepEqual(await api.workspaceGet(queue), { tasks: [] });
    const deferred = { id: randomUUID(), action: 'start', kind: 'planner', input: { mode: 'draft', allowAI: true }, draft: {} };
    await assert.rejects(api.workspacePost(queue, deferred), { status: 409 });
    await assert.rejects(api.workspacePost(queue, { ...deferred, id: randomUUID() }), { status: 409 });
    assert.deepEqual(await api.workspaceGet(queue), { tasks: [] });
    await assert.rejects(api.workspaceGet('/ledger/'), { status: 400 });
  });

  await t.test('移动端保存、跟进并转换线索，OPC 端批准报价及重试赢单均不会重复立项或入账', async () => {
    const crmUrl = '/ledger/api/crm';
    const readOpc = () => json(crmUrl, { cookie: ownerCookie });
    const commandOpc = async (body, status = 200) => json(crmUrl, {
      cookie: ownerCookie,
      body: { revision: (await readOpc()).revision, ...body }
    }, status);
    assert.equal((await exchange(crmUrl)).status, 401);

    const before = await api.leads();
    assert.equal(before.canWrite, true);
    const materialIds = [];
    for (const [name, contents] of [
      ['synthetic-brief.txt', '补充说明：在杭州完成外景拍摄，须先现场勘景。'],
      ['synthetic-delivery.txt', '成片请带独立字幕文件及竖版封面。']
    ]) {
      const material = await api.workspaceUploadBytes('/ledger/api/drive/upload?private=1&name=' + name,
        Uint8Array.from(Buffer.from(contents)).buffer);
      assert.equal(material.private, true);
      materialIds.push(material.id);
    }
    const recognized = await api.workspaceForm('/ledger/api/leads/recognize', [
      { name: 'text', value: '客户：示例松茂饮品\n联系人：陈制片\n邮箱：producer@example.test\n项目名称：松茂品牌新品短片\n需求：品牌 TVC 主片和竖版\n预算：12 万元\n来源：微信' },
      { name: 'allowAI', value: 'false' },
      ...materialIds.map(id => ({ name: 'id', value: id }))
    ]);
    assert.equal(recognized.source, '本地');
    assert.equal(recognized.draft.expectedCents, 12_000_000);
    assert.equal(recognized.draft.categoryId, 'tvc');
    assert.match(recognized.draft.notes, /现场勘景/);
    assert.match(recognized.draft.notes, /独立字幕文件/);
    assert.equal((await api.leads()).revision, before.revision);
    assert.equal((await readOpc()).leads.length, before.leads.length);

    const draft = { ...recognized.draft, materialIds, followUpDate: '2027-01-18' };
    const requestId = randomUUID();
    const saved = await api.saveLead(before.revision, draft, requestId);
    const firstRead = await readOpc();
    const persistedLead = firstRead.leads.find(row => row.id === saved.id);
    assert.equal(persistedLead.title, draft.title);
    assert.deepEqual(persistedLead.materials.map(row => row.id), materialIds);
    assert.ok(!(await api.page('')).records.some(row => row.name === draft.company));
    await assert.rejects(api.saveLead(firstRead.revision, draft, requestId), { status: 409 });
    assert.equal((await readOpc()).revision, firstRead.revision);

    const note = '已确认主片 30 秒，等待竖版参数';
    assert.equal((await api.workspaceGet('/ledger/api/leads/status')).intakeVersion, 2);
    assert.ok(before.categories.some(row => row.id === 'tvc'));
    const followFile = await api.workspaceUploadBytes('/ledger/api/drive/upload?private=1&name=follow.txt',
      Uint8Array.from(Buffer.from('客户：示例松茂饮品\n联系人：金老师\n阶段：已提交\n下一步：确认样片\n下次联系：2027年1月19日')).buffer);
    const followForm = [{ name: 'id', value: followFile.id }];
    assert.match((await api.workspaceForm('/ledger/api/leads/read-text', followForm)).text, /金老师/);
    const suggestion = await api.workspaceForm('/ledger/api/leads/recognize', followForm);
    assert.equal(suggestion.matches[0].id,saved.id);
    assert.equal(suggestion.follow.followUpDate,'2027-01-19');
    assert.equal(suggestion.follow.phase,'submitted');
    assert.equal(suggestion.follow.next,'确认样片');
    const details = { requestId:randomUUID(), company:draft.company, person:'金老师',
      contact:'follow@example.test', materialIds:[followFile.id] };
    const followed = await api.touchLead(firstRead.revision, saved.id, note, suggestion.follow.followUpDate,
      suggestion.follow.phase,suggestion.follow.next,details);
    await assert.rejects(api.touchLead(followed.revision, saved.id, note, '2027-01-19','submitted','确认样片',details),
      { status:409 });
    await assert.rejects(api.touchLead(firstRead.revision, saved.id, '旧页面重复沟通', '2027-01-20'), { status: 409 });
    const liveLead = (await api.leads()).leads.find(row => row.id === saved.id);
    assert.equal(liveLead.followUpDate, '2027-01-19');
    assert.deepEqual(liveLead.history.map(row => row.note), [note]);
    assert.equal(liveLead.person,draft.person);
    assert.equal(liveLead.history[0].person,'金老师');
    assert.equal(liveLead.history[0].contact,details.contact);
    assert.equal(liveLead.timeline.find(row => row.note === note).materials[0].id,followFile.id);
    assert.deepEqual(liveLead.materials.map(row => row.id),materialIds);

    const conversion = {
      id: saved.id, title: draft.title, categoryId: draft.categoryId, clientId: '', company: draft.company,
      personId: '', createPerson: true, stage: 'brief', followUpDate: '2027-01-19'
    };
    const archived = await api.archiveLead(followed.revision, saved.id, true);
    assert.equal((await readOpc()).leads.find(row => row.id === saved.id).status, 'archived');
    await assert.rejects(api.convertLead(archived.revision, conversion), { status: 409 });
    const restored = await api.archiveLead(archived.revision, saved.id, false);
    const converted = await api.convertLead(restored.revision, conversion);
    const convertedState = await readOpc();
    assert.equal(convertedState.leads.find(row => row.id === saved.id).status, 'converted');
    const opportunity = convertedState.opportunities.find(row => row.id === converted.id);
    assert.equal(opportunity.leadId, saved.id);
    assert.equal(opportunity.expectedCents, 12_000_000);
    assert.equal(opportunity.categoryId, 'tvc');
    assert.equal(convertedState.people.find(row => row.id === opportunity.personId).email, 'producer@example.test');
    assert.deepEqual(convertedState.activities.filter(row => row.opportunityId === converted.id).map(row => row.note), [note]);
    await assert.rejects(api.convertLead(convertedState.revision, conversion), { status: 409 });
    assert.equal((await readOpc()).revision, convertedState.revision);
    const convertedLedger = (await api.page('')).records;
    assert.equal(convertedLedger.filter(row => row.kind === 'contact' && row.name === draft.company).length, 1);
    assert.ok(!convertedLedger.some(row => row.crmOpportunityId === converted.id || row.kind === 'entry'));

    await commandOpc({ action: 'mark_won', id: converted.id }, 409);
    const quote = await commandOpc({
      action: 'save_quote', opportunityId: converted.id, title: '新品短片制作报价',
      items: [
        { service: '双机位摄影', unit: '天', quantity: 2, unitPriceCents: 225_000 },
        { service: '高码率交付', unit: '项', quantity: 1, unitPriceCents: 120_050 }
      ]
    });
    await commandOpc({ action: 'submit_quote', id: quote.id });
    await commandOpc({ action: 'approve_quote', id: quote.id });
    const approved = (await readOpc()).quotes.find(row => row.id === quote.id);
    assert.equal(approved.status, 'approved');
    assert.equal(approved.amountCents, 570_050);

    const won = await commandOpc({ action: 'mark_won', id: converted.id });
    const retry = await commandOpc({ action: 'mark_won', id: converted.id, revision: convertedState.revision });
    assert.equal(retry.projectId, won.projectId);
    assert.equal(retry.revision, won.revision);
    const ledger = (await api.page('')).records;
    const linkedProjects = ledger.filter(row => row.crmOpportunityId === converted.id);
    assert.equal(linkedProjects.length, 1);
    assert.equal(linkedProjects[0].id, won.projectId);
    assert.equal(linkedProjects[0].contract, 0);
    assert.equal(linkedProjects[0].budget, 0);
    assert.ok(!ledger.some(row => row.kind === 'entry' || row.kind === 'contract'));
  });

  await t.test('移动端增项从待确认到暂估再到签约，OPC 同步含税参考额且保留账套原额', async () => {
    const save = async record => api.save((await api.page('')).revision, record);
    const counterparty = { id: 'harmony-addon-customer', kind: 'contact', name: '示例增项客户', role: '客户' };
    await save(counterparty);
    const requestedOn = '2026-12-01';
    const main = {
      id: 'harmony-main-contract', kind: 'contract', projectId: project.id, contactId: counterparty.id,
      name: '原摄影制作合同', amount: '1000.00', role: '乙方', status: '已签署', signDate: requestedOn
    };
    await save(main);
    const initialAddonSnapshot = await api.page('');
    const addon = addonForms.makeAddon({
      id: 'harmony-addon', projectId: project.id, name: '补拍采访', requestedOn,
      status: '待确认', quotedAmount: '1876.35', note: '补拍一场采访并追加字幕'
    }, initialAddonSnapshot.records);
    const addonRevision = await api.save(initialAddonSnapshot.revision, addon);

    const amounts = async (totals, source, cents) => {
      const position = await api.projectPosition(project.id);
      const overview = await api.projectAction('overview', { projectId: project.id });
      assert.equal(overview.finance.quoteGrossCents, totals.totalCents);
      assert.equal(overview.finance.provisionalAddonCents, totals.provisionalCents);
      assert.deepEqual(position.contractAmounts, {
        baseCents: 100_000, ...totals, addons: [{ id: addon.id, source, cents }]
      });
      const records = (await api.page('')).records;
      assert.deepEqual(addonForms.addonContractAmounts(records, project.id, position.asOf), position.contractAmounts);
      const opcPosition = await json('/ledger/api/projects/position?id=' + encodeURIComponent(project.id), { cookie: ownerCookie });
      assert.deepEqual(opcPosition.contractAmounts, position.contractAmounts);
      return position.addons.find(row => row.id === addon.id);
    };
    assert.equal((await amounts({
      signedCents: 0, provisionalCents: 0, pendingCents: 187_635, totalCents: 100_000
    }, 'pending', 0)).quotedCents, 187_635);

    const accepted = addonForms.makeAddon({ ...addon, status: '进行中' }, (await api.page('')).records);
    await save(accepted);
    await assert.rejects(api.save(addonRevision, { ...accepted, quotedAmount: '9999.99' }), { status: 409 });
    const provision = { signedCents: 0, provisionalCents: 187_635, pendingCents: 0, totalCents: 287_635 };
    assert.equal((await amounts(provision, 'provisional', 187_635)).signedCents, 0);

    const supplement = {
      ...main, id: 'harmony-supplement', code: '', name: '追加采访合同', amount: '1650.15',
      status: '待签署', signDate: ''
    };
    await save(supplement);
    const beforeLink = await api.page('');
    const linked = addonForms.linkAddonContract(beforeLink.records, addon.id, supplement.id, main.id);
    await api.save(beforeLink.revision, linked);
    assert.equal((await amounts(provision, 'provisional', 187_635)).contractCount, 1);
    const signed = { ...linked, status: '已签署', signDate: requestedOn };
    await save(signed);
    await save(signed);
    const finalAmount = { signedCents: 165_015, provisionalCents: 0, pendingCents: 0, totalCents: 265_015 };
    assert.deepEqual(await amounts(finalAmount, 'signed', 165_015), {
      id: addon.id, quotedCents: 187_635, hasQuote: true, signedCents: 165_015,
      receivedCents: 0, costCents: 0, contractCount: 1, signedCount: 1
    });

    const mobile = await api.page('');
    const opcLedger = await json('/ledger/api/data', { cookie: ownerCookie });
    assert.deepEqual(opcLedger.records, mobile.records);
    assert.equal(mobile.records.find(row => row.id === project.id).contract, 1000);
    assert.equal(mobile.records.find(row => row.id === project.id).budget, 200);
    assert.equal(mobile.records.find(row => row.id === main.id).amount, '1000.00');
    assert.equal(mobile.records.filter(row => row.id === supplement.id).length, 1);
    assert.equal(mobile.records.find(row => row.id === supplement.id).baseContractId, main.id);
    assert.ok(!mobile.records.some(row => row.kind === 'entry'));
  });

  await t.test('外包通过移动端新增、编辑及完成排期，工作台读取一致且拒绝越权', async () => {
    const username = 'harmony_contractor';
    const password = 'Test8A' + randomBytes(16).toString('hex');
    const { activationToken } = await json('/ledger/api/accounts', {
      cookie: ownerCookie,
      body: { action: 'invite', username, displayName: '合成摄影师', roles: ['contractor'], assignedProjects: [project.id],
        overrides: { 'project.createTask': 'allow', 'project.editTask': 'allow', 'project.progress': 'allow' } }
    });
    assert.ok(activationToken);
    await json('/ledger/auth/activate', { body: { token: activationToken, password } });

    const staff = new CloudClient(clientOrigin);
    const staffSession = await staff.login(username, password);
    assert.equal(staffSession.isWorkspaceOwner, false);
    assert.equal(staffSession.offlineAllowed, false);
    await assert.rejects(staff.workspaceGet('/ledger/api/calendar/state'), { status: 403 });
    await assert.rejects(staff.workspaceGet('/ledger/api/mobile/overview?month=2026-12'), { status: 403 });
    await assert.rejects(staff.workspaceGet('/ledger/api/opc/disclosure?projectId=' + project.id), { status: 403 });
    await assert.rejects(staff.workspaceGet('/ledger/api/assistant/tasks'), { status: 403 });
    assert.deepEqual(await staff.workspaceGet('/ledger/api/updates/harmony/status'), { connected: false, trusted: false, items: [] });
    await assert.rejects(staff.workspaceGet('/ledger/api/updates/status'), { status: 403 });
    assert.deepEqual((await staff.page('')).records.map(row => row.id), [project.id]);
    const otherProject = (await api.page('')).records.find(row => row.kind === 'project' && row.id !== project.id);
    assert.ok(otherProject);
    await assert.rejects(staff.projectAction('overview', { projectId: otherProject.id }), { status: 403 });

    const assigned = await staff.projectAction('overview', { projectId: project.id });
    assert.equal(assigned.scope, 'assigned');
    assert.equal(assigned.finance, undefined);
    const command = (revision, action, input) => staff.projectAction('command', {
      projectId: project.id, revision, mutationId: randomUUID(), action, input, compact: true
    });
    const form = { title: '摄影补拍', phase: 'shoot', startDate: '2026-12-20', endDate: '2026-12-20',
      location: '合成影棚', done: false, remind: false };
    await assert.rejects(command(assigned.revision, 'saveTask', form), { status: 403 });
    const created = await command(assigned.revision, 'saveTask', scheduleForms.assignedTaskInput(form));
    const task = created.plan.tasks.find(row => row.title === form.title);
    assert.ok(task?.id);
    const completed = await command(created.revision, 'updateProgress', { id: task.id, done: true, actualDate: '2026-12-20' });
    const edited = await command(completed.revision, 'saveTask', scheduleForms.assignedTaskInput({
      ...form, id: task.id, location: '合成外景地'
    }));
    await assert.rejects(command(edited.revision, 'archiveTask', { id: task.id }), { status: 403 });
    const opc = await json('/ledger/api/projects/overview?projectId=' + project.id, { cookie: ownerCookie });
    const persisted = opc.plan.tasks.find(row => row.id === task.id);
    assert.equal(persisted.done, true);
    assert.equal(persisted.actualDate, '2026-12-20');
    assert.equal(persisted.location, '合成外景地');
    await staff.logout();
  });

  await t.test('经营概况使用 OPC 含税和核算月规则，并返回应收与月结待办', async () => {
    const route = '/ledger/api/mobile/overview?month=2026-12';
    assert.equal((await exchange(route)).status, 401);
    assert.equal((await api.workspaceGet('/ledger/api/opc/partners')).connected, false);
    const customer = { id: 'native-fixture-customer', kind: 'contact', name: '合成收入往来方', role: '客户' };
    let revision = await api.save((await api.page('')).revision, customer);
    const revenue = [
      { id: 'fixture-ar', date: '2026-12-10', type: 'sale_ar', amount: 106, rate: 6 },
      { id: 'fixture-cash', date: '2026-12-12', type: 'sale_bank', amount: 212, rate: 6 },
      { id: 'fixture-collected', date: '2026-12-13', type: 'receive_ar', amount: 53, rate: 0 }
    ];
    for (const entry of revenue) {
      revision = await api.save(revision, {
        ...entry, kind: 'entry', doc: entry.id, projectId: project.id, contactId: customer.id, evidence: '齐全'
      });
    }
    const overview = await api.workspaceGet(route);
    assert.equal(overview.month, '2026-12');
    assert.deepEqual(overview.metrics, { customerReceived: 26500, supplierPaid: 0, receivable: 5300, revenue: 30000, grossProfit: 30000, bank: 26500 });
    assert.ok(overview.items.some(item => item.kind === 'receivable' && item.target === project.id && item.title === project.name));
    assert.ok(overview.items.some(item => item.kind === 'issue' && item.title.includes('税务参数尚未核实')));
    assert.deepEqual((await api.workspaceGet('/ledger/api/mobile/overview?month=2026-11')).metrics,
      { customerReceived: 0, supplierPaid: 0, receivable: 0, revenue: 0, grossProfit: 0, bank: 0 });
    await assert.rejects(api.workspaceGet('/ledger/api/mobile/overview?month=2026-13'), { status: 400 });
    assert.equal((await exchange(route, { cookie: ownerCookie, body: {} })).status, 405);
  });

  await t.test('原生协作按伙伴报价版本与稳定操作编号确认委托，并同步首页待办', async subtest => {
    const listener = http.createServer();
    let hub;
    subtest.after(async () => {
      if (listener.listening) await new Promise(resolve => listener.close(resolve));
      hub?.close();
    });
    listener.listen(0, '127.0.0.1');
    await once(listener, 'listening');
    const hubOrigin = 'http://127.0.0.1:' + listener.address().port;
    hub = openHub(path.join(directory, 'harmony-network'), { origin: hubOrigin });
    listener.on('request', hubServer(hub).listeners('request')[0]);

    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const peer = (operation, data = {}) => {
      const envelope = {
        publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64url'),
        time: Date.now(), nonce: randomBytes(20).toString('base64url'), data
      };
      envelope.signature = sign(null, signedBytes(hubOrigin, operation, envelope), privateKey).toString('base64url');
      return hub.process(operation, envelope);
    };

    const service = { id: 'native-camera', group: '制作', name: '拍摄', unit: '天', priceCents: 300000 };
    const { me } = peer('join', { ticket: readInvite(hub.invite()).ticket, name: '合成摄制伙伴', city: '杭州' });
    peer('profile', { ...me, available: true, services: [service] });
    const join = await api.workspacePost('/ledger/api/opc/join', { invitation: hub.invite(), name: '鸿蒙联调工作室', city: '北京' });
    const partner = join.members.find(row => row.code === me.code);
    assert.ok(partner);

    const order = collaboration.orderSubmission({
      ...collaboration.newOrderDraft('2026-12-20', project.id),
      title: '合成摄制委托', scope: '拍摄并交付一套素材', due: '2026-12-21', payDue: '2026-12-27'
    }, partner, [{ id: service.id, qty: 2 }], randomUUID(), []);
    const orderPath = '/ledger/api/opc/order';
    await assert.rejects(api.workspacePost(orderPath, { ...order, profileVersion: partner.version - 1 }), { status: 409 });
    const sent = await api.workspacePost(orderPath, order);
    const invitation = sent.orders.find(row => row.title === order.title);
    assert.equal(invitation.amountCents, 600000);
    assert.equal((await api.workspacePost(orderPath, order)).orders.filter(row => row.id === invitation.id).length, 1);
    assert.ok(!invitation.projectView?.details?.budget, 'financial data is not disclosed by default');
    const previewPath = '/ledger/api/opc/disclosure?projectId=' + project.id;
    assert.equal((await exchange(previewPath)).status, 401);
    const disclosure = await api.workspaceGet(previewPath);
    const budget = disclosure.fields.find(field => field.key === 'budget');
    assert.equal(budget.value, 20000);
    assert.equal(budget.amount, true);
    const sharing = {
      id: invitation.id, version: invitation.version, action: 'share', requestId: randomUUID(),
      projectView: { name: invitation.title, timeline: null, fields: ['budget'], details: { budget: budget.value, month: disclosure.month } }
    };
    const actions = '/ledger/api/opc/action';
    await assert.rejects(api.workspacePost(actions, sharing), { status: 400 });
    await assert.rejects(api.workspacePost(actions, {
      ...sharing, projectView: { ...sharing.projectView, confirmed: true, details: { ...sharing.projectView.details, budget: budget.value + 1 } }
    }), { status: 409 });
    const shared = await api.workspacePost(actions, { ...sharing, projectView: { ...sharing.projectView, confirmed: true } });
    const disclosedOrder = shared.orders.find(row => row.id === invitation.id);
    assert.deepEqual(disclosedOrder.projectView.details, sharing.projectView.details);

    const react = (action, revision, detail = {}) => peer('action', {
      id: invitation.id, version: revision, action, requestId: randomUUID(), ...detail
    }).orders.find(row => row.id === invitation.id);
    const accepted = react('accept', disclosedOrder.version);
    const delivered = react('deliver', accepted.version, { url: 'https://delivery.example.test/native', note: '合成交付素材' });
    const dashboard = () => api.workspaceGet('/ledger/api/opc/partners');
    const awaitingReview = workspaceHome.workspaceTodos((await api.page('')).records, {}, await dashboard(), {});
    assert.equal(awaitingReview[0].target, invitation.id);
    assert.match(awaitingReview[0].detail, /验收成果/);

    const actionPath = '/ledger/api/opc/action';
    const approval = { id: invitation.id, action: 'approve', version: delivered.version, requestId: randomUUID() };
    await assert.rejects(api.workspacePost(actionPath, { ...approval, version: accepted.version }), { status: 409 });
    await api.workspacePost(actionPath, approval);
    await api.workspacePost(actionPath, approval);
    const updated = (await json('/ledger/api/opc/state', { cookie: ownerCookie })).orders.find(row => row.id === invitation.id);
    assert.equal(updated.status, 'approved');
    assert.equal(updated.events.filter(event => event.action === 'approve').length, 1);
    const awaitingPayment = workspaceHome.workspaceTodos((await api.page('')).records, {}, await dashboard(), {});
    assert.match(awaitingPayment[0].detail, /登记付款/);
    assert.equal(awaitingPayment[0].day, '2026-12-27');

    const ledger = await api.page('');
    assert.ok(!ledger.records.some(record => record.opcOrderId === invitation.id));
    const payee = { id: 'harmony-native-order-payee', kind: 'contact', name: partner.name, role: '供应商' };
    const contactRevision = await api.save(ledger.revision, payee);
    const payable = {
      id: 'harmony-native-order-payable', kind: 'entry', type: 'vendor_ap', date: '2026-12-21', doc: 'OPC-FIXTURE-1',
      amount: '6000.00', rate: 6, contactId: payee.id, projectId: project.id, opcOrderId: invitation.id, evidence: '齐全'
    };
    const bookedRevision = await api.save(contactRevision, payable);
    await assert.rejects(api.save(bookedRevision, { ...payable, id: payable.id + '-duplicate', doc: 'OPC-FIXTURE-2' }), { status: 400 });
    const checked = await json('/ledger/api/data', { cookie: ownerCookie });
    assert.equal(checked.records.filter(record => record.opcOrderId === invitation.id).length, 1);

    await subtest.test('鸿蒙 HTTPS 委托报销由承接方申请，发起方核对原件、审批、登记差额并在本方入账', async () => {
      const url = finance.JOINT_FINANCE_API;
      const find = payload => finance.financeBooks(payload).find(b => b.id === invitation.id);
      const send = async (book, data) => find(await api.workspacePost(url, {
        id: book.id, version: book.version, requestId: randomUUID(), ...data
      }));
      const participant = () => peer('finance', {action:'list'}).books.find(b => b.id === invitation.id);
      const supplier = data => peer('finance',{id:invitation.id,version:participant().version,requestId:randomUUID(),...data});
      const book = find(await api.workspacePost(url, {action:'list'}));
      assert.equal(book.projectId,project.id);
      assert.equal(finance.canFinanceClaim(participant()),false);
      await send(book,finance.financeSettings(book,{limit:'1200',categories:'拍摄交通'},[]));
      const file = {name:'proof.pdf',content:Buffer.from('%PDF-1.4 fixture').toString('base64')};
      const packet = finance.expenseRequest(participant(), {kind:'claim',title:'交通费用',stage:'expense',
        supplier:'合成供应商',reason:'现场接送',amount:'825.10',ref:'SYN-PAY-1',evidence:'已付的车辆使用费',
        invoice:'pending'},file);
      supplier(packet);
      const pending = find(await api.workspacePost(url,{action:'list'}));
      assert.ok(workspaceHome.workspaceTodos([],{},await dashboard(),{}).some(x =>
        x.target===invitation.id && x.destination==='jointFinance'));
      const lineId=pending.lines[0].id;
      assert.equal(pending.lines[0].state,'pending');
      assert.deepEqual(await api.workspacePost(url,{action:'file',id:pending.id,lineId}),file);
      const approved=await send(pending,{action:'review',lineId,decision:'approve'});
      assert.equal(approved.my.dueCents,82510);
      const paid=await send(approved,finance.transferRequest(approved,partner.code,'SYN-WIRE-1'));
      assert.equal(finance.payableRows(paid).length,0);
      supplier({action:'verify',transferId:paid.transfers[0].id,accept:true});
      const verified=find(await api.workspacePost(url,{action:'list'}));
      assert.equal(verified.my.dueCents,0);
      assert.equal((await api.page('')).revision,bookedRevision,'汇款不能自动入账');
      const posting=verified.postings.find(row=>row.state==='ready' && row.amountCents===82510);
      assert.ok(posting);
      const posted=await send(verified,{projectId:verified.projectId,...finance.postingRequest(posting,{contactId:payee.id,date:'2026-12-21'})});
      assert.equal(posted.postings.find(r=>r.id===posting.id).state,'posted');
      assert.equal((await api.page('')).revision,bookedRevision+1);
    });

    await subtest.test('鸿蒙原生预算、企业授权与项目合伙经 HTTPS 工作台和签名中台完成 84/11/5 结算', async () => {
      const beforePartnership = (await api.page('')).revision;
      const config = await api.workspacePost(enterprise.SERVICES_API, {action:'status'});
      assert.equal(config.qcc.configured, false);
      assert.equal(config.qcc.source, 'local');
      assert.equal(Object.hasOwn(config.qcc,'key'), false);
      await assert.rejects(api.workspacePost(enterprise.COMPANY_API,
        enterprise.companyRequest('search','合成示例有限公司','')), {status:409});
      await assert.rejects(api.workspacePost(enterprise.COMPANY_API,
        {...enterprise.companyRequest('fuzzy','合成示例','',1),expectedSource:'local'}), {status:409});
      await assert.rejects(api.workspacePost(enterprise.SERVICES_API,
        enterprise.sourceRequest('qcc','hub')), {status:403});
      const draft = {...partnerships.projectAmounts(project), title:'合成共享项目',
        revenue:'30000', budget:'10000', brief:'仅用于分析，不能发给伙伴'};
      const stages = partnerships.changeStage(partnerships.starterStages(), 0, 3000);
      const save = partnerships.saveBudgetRequest(draft, 0, stages, '合成预算');
      const saved = await api.workspacePost(partnerships.BUDGET_API, save);
      assert.equal(saved.version, 1);
      assert.deepEqual((await api.workspacePost(partnerships.BUDGET_API,
        {action:'read', projectId:project.id})).stages, stages);
      await assert.rejects(api.workspacePost(partnerships.BUDGET_API, save), {status:409});
      const keys = generateKeyPairSync('ed25519');
      function peerB(operation, data) {
        const envelope={publicKey:keys.publicKey.export({type:'spki',format:'der'}).toString('base64url'),
          time:Date.now(), nonce:randomBytes(20).toString('base64url'), data};
        envelope.signature=sign(null,signedBytes(hubOrigin,operation,envelope),keys.privateKey).toString('base64url');
        return hub.process(operation,envelope);
      }
      const other = peerB('join', {ticket:readInvite(hub.invite()).ticket, name:'合成后期伙伴', city:'上海'}).me;
      const route = partnerships.AGREEMENTS_API;
      const initial = partnerships.invitationRequest(draft, stages, [partner.code, other.code], join.me.code);
      const packet = {...initial,requestId:randomUUID()};
      const entry = partnerships.checkedAgreements(await api.workspacePost(route,packet), join.me.code)[0];
      assert.equal(entry.projectId,project.id);
      assert.equal(entry.current,partner.code);
      assert.equal((await api.workspacePost(route,packet)).items.length,1);
      assert.equal(peerB('partnerships',{action:'list'}).items.length,0);
      const first = peer('partnerships',{action:'list'}).items[0];
      assert.equal(first.projectId,'');
      assert.ok(!JSON.stringify(first).includes(draft.brief));
      const act = (row, command) => ({id:row.id,version:row.version,requestId:randomUUID(), ...command});
      peer('partnerships',act(first,partnerships.claimRequest(first,partner.code,1100)));
      const next = peerB('partnerships',{action:'list'}).items[0];
      assert.equal(next.remainingBps,900);
      assert.throws(() => partnerships.claimRequest(next,other.code,901));
      peerB('partnerships',act(next,partnerships.claimRequest(next,other.code,500)));
      const current = async () => partnerships.checkedAgreements(await api.workspacePost(route,{action:'list'}),join.me.code)[0];
      const own = await current();
      assert.equal(own.my.bps,8400);
      assert.equal(own.my.expectedProfitCents,1680000);
      const cost=partnerships.costRequest({title:'合成支出',amount:'10000',invoice:'pending',tax:'600',ref:'SYNTHETIC-1'},own.budgetCents);
      const funded=(await api.workspacePost(route,act(own,cost))).items[0];
      const reminder=workspaceHome.workspaceTodos([],{},await dashboard(),{}).find(row=>row.destination==='partnership');
      assert.equal(reminder.target,own.id);
      assert.match(reminder.detail,/待支付.*8400/);
      const expenseId=funded.expenses[0].id;
      assert.deepEqual(funded.expenses[0].parts.map(p=>p.amountCents),[840000,110000,50000]);
      for (const participant of [peer,peerB]) {
        const row=participant('partnerships',{action:'list'}).items[0];
        assert.equal(row.expenses[0].parts.length,1);
        assert.equal(row.expenses[0].ref,'');
        participant('partnerships',act(row,{action:'pay',expenseId}));
      }
      for(const code of [join.me.code,partner.code,other.code]){
        await api.workspacePost(route,act(await current(),{action:'verify',expenseId,code}));
      }
      await assert.rejects(api.workspacePost(route,act(await current(),{action:'settle',actualRevenueCents:3000000})),{status:409});
      await api.workspacePost(route,act(await current(),partnerships.costRequest({expenseId,amount:'10000',invoice:'received',tax:'600'},0)));
      const settled=(await api.workspacePost(route,act(await current(),{action:'settle',actualRevenueCents:3000000}))).items[0];
      assert.equal(settled.status,'settled');
      assert.equal(partnerships.checkedAgreements({items:[settled]},join.me.code).length,1);
      assert.throws(()=>partnerships.checkedAgreements({items:[settled]},partner.code));
      assert.throws(()=>partnerships.checkedAgreements({items:[{...settled,expenseCents:0}]},join.me.code));
      assert.deepEqual(settled.shares.map(row=>row.profitCents),[1680000,220000,100000]);
      assert.deepEqual(settled.shares.map(row=>row.payoutCents),[2520000,330000,150000]);
      assert.equal((await api.page('')).revision,beforePartnership);
    });
  });

  await t.test('鸿蒙提醒对接独立账套，保留修订检查，日历按税务事项定位且不能占档', async () => {
    const get = async month => tax.checkedDashboard(await api.workspaceGet(tax.taxPath(month)));
    const post = async (...args) => tax.checkedDashboard(await api.workspacePost(tax.TAX_API, tax.taxRequest(...args)));
    assert.equal((await exchange(tax.TAX_API)).status, 401);
    const current = await get('2026-12');
    assert.equal(current.canConfigure, true);
    assert.equal(current.canAnalyze, false);
    const draft = { ...tax.taxDraft(current), vatType: 'general', vatCycle: 'month', leadDays: '10',
      calendar: { enabled: true, kinds: ['vat'] } };
    const updated = await post(current, 'configure', '', '', draft);
    assert.equal(updated.profile.leadDays, 10);
    assert.equal(updated.month, '2026-12');
    await assert.rejects(post(current, 'configure', '', '', draft), { status: 409 });
    const event = tax.taxEvents(updated, false).find(e => e.id.startsWith('vat-general-month-'));
    assert.ok(event);
    const chosen = await post(updated, 'date', event.id, updated.today);
    const calendar = await api.workspaceGet('/ledger/api/calendar/state');
    const row = calendar.events.find(e => e.kind === 'tax' && e.ref === event.id);
    assert.deepEqual([row.start, row.editable, row.busy], [updated.today, false, false]);
    const taxTodos = async () => workspaceHome.workspaceTodos([], {}, {},
      await api.workspaceGet('/ledger/api/mobile/overview?month=2026-12')).filter(item => item.destination === 'tax');
    assert.ok(calendar.events.filter(e => e.kind === 'tax').every(e => e.ref.startsWith('vat-')));
    assert.equal(chosen.events.find(e => e.id === event.id).calendarSelected, true);
    assert.equal((await taxTodos()).filter(item => item.day === chosen.today && item.target === event.id).length, 1);
    const hidden = await post(chosen, 'calendar', '', '', { calendar: { enabled: false, kinds: ['vat'] } });
    assert.deepEqual(hidden.profile, chosen.profile);
    assert.deepEqual(await taxTodos(), []);
    assert.equal((await api.workspaceGet('/ledger/api/calendar/state')).events.some(e => e.kind === 'tax'), false);
    assert.equal(hidden.events.find(e => e.id === event.id).calendarSelected, false);
    await assert.rejects(post(chosen, 'calendar', '', '', draft), { status: 409 });
    const restored = await post(hidden, 'calendar', '', '', draft);
    assert.ok((await taxTodos()).some(item => item.target === event.id));
    const marked = await post(restored, 'mark', event.id);
    assert.ok(tax.taxEvents(marked, true).some(e => e.id === event.id));
    assert.equal((await taxTodos()).some(item => item.target === event.id), false);
    const cleared = await post(marked, 'date', event.id, '');
    assert.equal(cleared.profile.dates[event.id], undefined);
    const reopened = await post(cleared, 'mark', event.id);
    assert.equal(tax.taxEvents(reopened, false).find(e => e.id === event.id).dueDate, event.dueDate);
    const currentMonth = current.today.slice(0, 7);
    const small = await post(await get(currentMonth), 'configure', '', '', { ...draft, vatType: 'small', vatCycle: 'quarter' });
    assert.equal(small.evidence.possibleSavingFen, null);
    assert.equal(small.events.some(e => e.id.startsWith('input-') && e.id.slice(-7) >= currentMonth), false);
    assert.ok(small.events.some(e => e.id.startsWith('vat-small-quarter-')));
    assert.equal(tax.taxPeriodProfile(small).vatType, 'small');
    const previous = await get('2025-12');
    assert.equal(previous.profile.vatType, 'small');
    assert.equal(tax.taxPeriodProfile(previous).vatType, currentMonth > '2025-12' ? 'general' : 'small');
    assert.deepEqual((await json(tax.TAX_API, { cookie: ownerCookie })).profile, small.profile);
  });

  const nativeCookie = nativeSession.cookie;
  await api.logout();
  await assert.rejects(api.page(''), { status: 401 });
  assert.equal((await exchange('/ledger/auth/me', { cookie: nativeCookie })).status, 401);
  assert.equal((await exchange('/ledger/auth/me', { cookie: ownerCookie })).status, 200);
});
