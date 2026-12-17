import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createEdge } from '../../../deploy/cloud/front.mjs';
import ts from 'typescript';

const repository = fileURLToPath(new URL('../../../', import.meta.url));
const hostname = 'harmony-fixture.example.test';
const origin = 'https://' + hostname;
const nativeSource = fileURLToPath(new URL('../entry/src/main/ets/', import.meta.url));

function loadCloudClient(http) {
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
  return load(path.join(nativeSource, 'services/CloudClient.ets')).CloudClient;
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
          const headers = { ...options.header };
          let body = options.extraData;
          if (options.multiFormDataList) {
            assert.equal(headers['Content-Type'], 'multipart/form-data');
            const form = new FormData();
            for (const file of options.multiFormDataList) {
              form.append(file.name, new Blob([readFileSync(file.filePath)], { type: file.contentType }), file.remoteFileName);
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

  workspace = spawn(process.execPath, ['--input-type=module', '--eval', `
    import { once } from 'node:events';
    const { server, initialActivation } = await import('./cloud/server.mjs');
    if (!server.listening) await once(server, 'listening');
    process.send({ port: server.address().port, token: initialActivation });
  `], {
    cwd: repository,
    env: {
      SystemRoot: process.env.SystemRoot,
      BAICE_STANDALONE: '1',
      BAICE_PUBLIC_ORIGIN: origin,
      LEDGER_HOST: '127.0.0.1',
      LEDGER_PORT: '0',
      LEDGER_DATA_DIR: path.join(directory, 'workspace'),
      LEDGER_BRIDGE_TOKEN: randomBytes(32).toString('hex')
    },
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    windowsHide: true
  });
  let startupError = '';
  workspace.stderr.on('data', chunk => { startupError = (startupError + chunk).slice(-1500); });
  const [{ port: upstreamPort, token }] = await Promise.race([
    once(workspace, 'message', { signal: AbortSignal.timeout(8000) }),
    once(workspace, 'exit').then(([code]) => { throw new Error(`工作台提前退出（${code}）\n${startupError}`); })
  ]);
  assert.ok(token, '新建测试工作台应生成首位管理员激活口令');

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
  const exchange = (route, { body, cookie, headers = {} } = {}) => requestEdge(edgePort, ca, {
    url: origin + route,
    method: body === undefined ? 'GET' : 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: {
      ...headers,
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body === undefined ? {} : { Origin: origin, 'Content-Type': 'application/json' })
    }
  });

  await assert.rejects(
    requestEdge(edgePort, undefined, { url: origin + '/ledger/auth/me' }),
    { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' }
  );
  assert.equal((await exchange('/ledger/auth/me')).status, 401);
  const owner = { username: 'harmony_owner', password: 'Test8A' + randomBytes(16).toString('hex') };
  const activation = await exchange('/ledger/auth/activate', {
    body: { ...owner, token, month: '2026-12', brand: '鸿蒙联调工作室' }
  });
  assert.equal(activation.status, 200, activation.body.toString('utf8'));
  const setupCookie = activation.headers['set-cookie'][0].split(';')[0];

  const CloudClient = loadCloudClient(nativeNetworkKit(edgePort, ca));
  const api = new CloudClient(origin);
  const nativeSession = await api.login(owner.username, owner.password);
  assert.equal(nativeSession.origin, origin);
  assert.equal(nativeSession.username, owner.username);
  assert.equal(nativeSession.offlineAllowed, true);
  assert.ok(nativeSession.cookie && nativeSession.cookie !== setupCookie);
  assert.equal((await api.status()).account_id, nativeSession.accountId);

  const initial = await api.page('');
  const project = { id: 'harmony-fixture', kind: 'project', name: '联调项目', contract: 1000, budget: 200, rate: 6, status: '制作中' };
  const contact = { id: 'harmony-staff', kind: 'contact', name: '联调垫付人', role: '制片 / 员工' };
  const projectRevision = await api.save(initial.revision, project);
  await api.save(projectRevision, contact);
  const listed = await api.page('');
  assert.deepEqual(listed.records.filter(row => row.kind === 'project'), [{ ...project, code: 'P001' }]);
  assert.equal(listed.next, null);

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

  const nativeCookie = nativeSession.cookie;
  await api.logout();
  await assert.rejects(api.page(''), { status: 401 });
  assert.equal((await exchange('/ledger/auth/me', { cookie: nativeCookie })).status, 401);
  assert.equal((await exchange('/ledger/auth/me', { cookie: setupCookie })).status, 200);
});
