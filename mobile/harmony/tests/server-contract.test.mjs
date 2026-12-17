import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import https from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createEdge } from '../../../deploy/cloud/front.mjs';
import { WorkspaceApi, WorkspaceError } from '../entry/src/main/ets/model/Workspace.ts';

const repository = fileURLToPath(new URL('../../../', import.meta.url));
const hostname = 'harmony-fixture.example.test';
const origin = 'https://' + hostname;

function requestEdge(port, ca, { url, origin: requestOrigin, cookie, body }) {
  const target = new URL(url);
  assert.equal(target.origin, origin);
  const headers = { Host: target.host, Accept: 'application/json' };
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) {
    headers.Origin = requestOrigin;
    headers['Content-Type'] = 'application/json';
  }
  return new Promise((resolve, reject) => {
    const request = https.request({
      hostname: '127.0.0.1',
      servername: target.hostname,
      port,
      path: target.pathname + target.search,
      method: body === undefined ? 'GET' : 'POST',
      headers,
      ca,
      rejectUnauthorized: true,
      agent: false,
      signal: AbortSignal.timeout(5000)
    }, async response => {
      try {
        response.setEncoding('utf8');
        let text = '';
        for await (const chunk of response) text += chunk;
        resolve({ status: response.statusCode, body: text, setCookies: response.headers['set-cookie'] ?? [] });
      } catch (error) {
        reject(error);
      }
    });
    request.on('error', reject);
    request.end(body);
  });
}

test('Harmony workspace model signs in, reads project and schedule, and revokes its real HTTPS session', { timeout: 25000 }, async t => {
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
  const exchange = (route, { body, cookie } = {}) => requestEdge(edgePort, ca, {
    url: origin + route,
    origin,
    body: body === undefined ? undefined : JSON.stringify(body),
    cookie
  });
  const data = async (route, options) => {
    const response = await exchange(route, options);
    assert.equal(response.status, 200, response.body);
    return JSON.parse(response.body);
  };

  await assert.rejects(
    requestEdge(edgePort, undefined, { url: origin + '/ledger/auth/me' }),
    { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' }
  );
  assert.equal((await exchange('/ledger/auth/me')).status, 401);
  const owner = { username: 'harmony_owner', password: 'Test8A' + randomBytes(16).toString('hex') };
  const activation = await exchange('/ledger/auth/activate', {
    body: { ...owner, token, month: '2026-12', brand: '鸿蒙联调工作室' }
  });
  assert.equal(activation.status, 200, activation.body);
  const setupCookie = activation.setCookies[0].split(';')[0];
  const current = await data('/ledger/api/data', { cookie: setupCookie });
  const project = { id: 'harmony-fixture', kind: 'project', name: '联调项目', contract: 1000, budget: 200, rate: 6, status: '制作中' };
  const saved = await data('/ledger/api/data', {
    cookie: setupCookie,
    body: { revision: current.revision, ops: [{ action: 'save', record: project }] }
  });
  const projectOverview = '/ledger/api/projects/overview?projectId=' + project.id;
  const before = await data(projectOverview, { cookie: setupCookie });
  const input = { title: '拍摄', phase: 'shoot', startDate: '2026-12-18', endDate: '2026-12-19' };
  const schedule = await data('/ledger/api/projects/command', {
    cookie: setupCookie,
    body: { projectId: project.id, revision: before.revision, mutationId: randomUUID(), action: 'saveTask', input }
  });

  let nativeCookie = '';
  const api = new WorkspaceApi(origin, {
    async send(request) {
      const response = await requestEdge(edgePort, ca, request);
      if (request.url === origin + '/ledger/auth/login' && response.status === 200) {
        nativeCookie = response.setCookies[0]?.split(';')[0] ?? '';
      }
      return response;
    }
  });
  assert.deepEqual(await api.login(owner.username, owner.password), { displayName: '工作室管理员' });
  assert.ok(nativeCookie && nativeCookie !== setupCookie);
  assert.deepEqual(await api.projects(), [{
    id: project.id, code: saved.records[0].code, name: project.name, status: project.status
  }]);
  assert.deepEqual(await api.schedule(project.id), {
    available: true,
    tasks: [{ ...input, id: schedule.plan.tasks[0].id }]
  });
  await api.logout();
  await assert.rejects(api.projects(), error => error instanceof WorkspaceError && error.status === 401);
  assert.equal((await exchange('/ledger/auth/me', { cookie: nativeCookie })).status, 401);
  assert.equal((await exchange('/ledger/auth/me', { cookie: setupCookie })).status, 200);
});
