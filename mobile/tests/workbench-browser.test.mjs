// Real OPC HTTPS with a loopback edge, disposable studio and synthetic records.
// Run with Node 24, OpenSSL and Playwright Chromium, or BIIN_TEST_CHROMIUM_PATH.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID, X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { hubServer, openHub } from '../../network/hub.mjs';
import { TYPES } from '../../lib/ledger.mjs';

const root = path.resolve(import.meta.dirname, '../..');
// Both the edge and its explicitly pinned synthetic hub must stay on loopback.
const hostname = 'localhost';
const address = '127.0.0.1';
const routes = {
  overview: 'overview', projects: 'projects', entries: 'entries', reimbursements: 'entries', 'quick-entry': 'overview', leads: 'crm',
  'opc-network': 'network', crm: 'crm', contracts: 'contracts', drive: 'drive',
  calendar: 'calendar', website: 'website', accounts: 'accounts', contacts: 'contacts',
  invoices: 'invoices', people: 'people', assets: 'assets', reports: 'reports',
  tax: 'tax', settings: 'settings', guide: 'guide', updates: 'settings',
  'ai-settings': 'settings', 'ai-tasks': 'overview', planner: 'projects',
  finance: 'network', partnerships: 'network', 'company-settings': 'settings', 'company-query': 'settings'
};

async function closed(server) {
  if (!server?.listening) return;
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}

async function freePort() {
  const socket = http.createServer();
  socket.listen(0, address);
  await once(socket, 'listening');
  const port = socket.address().port;
  await closed(socket);
  return port;
}

async function startStudio(t, network) {
  const temporary = mkdtempSync(path.join(os.tmpdir(), 'biin-mobile-browser-'));
  let child, browser, hub, hubHttp;
  t.after(async () => {
    await browser?.close();
    await closed(hubHttp);
    hub?.close();
    if (child && child.exitCode === null && child.signalCode === null) {
      const exit = once(child, 'exit');
      child.kill();
      await exit;
    }
    rmSync(temporary, { recursive: true, force: true });
  });
  const certificate = spawnSync('openssl', [
    'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1',
    '-nodes', '-days', '1', '-subj', '/CN=' + hostname, '-addext', 'subjectAltName=DNS:' + hostname,
    '-addext', 'extendedKeyUsage=serverAuth', '-keyout', 'tls.key', '-out', 'tls.crt'
  ], { cwd: temporary, encoding: 'utf8' });
  assert.equal(certificate.status, 0, certificate.stderr);
  const ca = readFileSync(path.join(temporary, 'tls.crt'));
  const publicKey = new X509Certificate(ca).publicKey.export({ type: 'spki', format: 'der' });
  const spki = createHash('sha256').update(publicKey).digest('base64');
  const hubOrigin = network?.hubOrigin ?? 'http://' + address + ':' + await freePort();
  assert.equal(new URL(hubOrigin).hostname, address);
  if (!network) {
    hub = openHub(path.join(temporary, 'network'), { origin: hubOrigin });
    hubHttp = hubServer(hub).listen(Number(new URL(hubOrigin).port), address);
    await once(hubHttp, 'listening');
  }
  const port = await freePort();
  const origin = 'https://' + hostname + ':' + port;
  child = spawn(process.execPath, ['--input-type=module', '--eval', [
    "import { once } from 'node:events';",
    "const { createEdge } = await import('./deploy/cloud/front.mjs');",
    "const { server } = await import('./cloud/server.mjs');",
    "if (!server.listening) await once(server, 'listening');",
    "process.chdir(process.env.BIIN_TEST_FIXTURE_DIR);",
    "const { server: edge } = createEdge({ BAICE_PUBLIC_ORIGIN: process.env.BAICE_PUBLIC_ORIGIN, BIIN_UPSTREAM_PORT: server.address().port });",
    "edge.listen(Number(process.env.BIIN_TEST_EDGE_PORT), '127.0.0.1');",
    "await once(edge, 'listening');",
    "const issue = await fetch('http://127.0.0.1:' + server.address().port + '/ledger/internal/setup/reissue',",
    "{ method: 'POST', headers: { Authorization: 'Bearer ' + process.env.LEDGER_BRIDGE_TOKEN }, body: '{}' });",
    "if (issue.status !== 201) throw Error('Local setup issuance failed');",
    "process.send({ token: (await issue.json()).token });"
  ].join(' ')], {
    cwd: root,
    env: {
      ...Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(?:PATH|SystemRoot|WINDIR|TEMP|TMP|TMPDIR)$/i.test(key))),
      BAICE_STANDALONE: '1', BAICE_PUBLIC_ORIGIN: origin, LEDGER_HOST: address, LEDGER_PORT: '0',
      BIIN_ENROLLMENT_ORIGIN: hubOrigin,
      LEDGER_DATA_DIR: path.join(temporary, 'workspace'), LEDGER_BRIDGE_TOKEN: randomBytes(32).toString('hex'),
      BIIN_TEST_FIXTURE_DIR: temporary, BIIN_TEST_EDGE_PORT: String(port)
    },
    stdio: ['ignore', 'ignore', 'ignore', 'ipc']
  });
  const [{ token }] = await Promise.race([
    once(child, 'message', { signal: AbortSignal.timeout(12000) }),
    once(child, 'exit').then(([code]) => { throw new Error('OPC fixture startup failed: ' + code); })
  ]);

  const executablePath = process.env.BIIN_TEST_CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  browser = await chromium.launch({ executablePath, headless: true, args: [
    '--no-proxy-server', '--host-resolver-rules=MAP ' + hostname + ' ' + address,
    '--ignore-certificate-errors-spki-list=' + spki
  ] });
  const bridgeScript = readFileSync(path.join(root, 'mobile/shared/workspace.js'), 'utf8');
  async function newPage(viewport) {
    const context = await browser.newContext({ viewport, isMobile: true, hasTouch: true, serviceWorkers: 'block', acceptDownloads: true });
    await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    return { page, context, errors };
  }

  async function request(route, { cookie, body, contentType = 'application/json' } = {}) {
    const headers = { Host: hostname + ':' + port, Accept: 'application/json' };
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) {
      headers.Origin = origin;
      headers['Content-Type'] = contentType;
    }
    const bytes = body === undefined ? undefined : contentType === 'application/json' ? JSON.stringify(body) : body;
    return await new Promise((resolve, reject) => {
      const req = https.request({
        hostname: address, servername: hostname, port, path: route, ca, rejectUnauthorized: true,
        method: body === undefined ? 'GET' : 'POST', headers, agent: false, signal: AbortSignal.timeout(8000)
      }, async res => {
        try {
          const chunks = [];
          for await (const chunk of res) chunks.push(chunk);
          resolve({ status: res.statusCode, headers: res.headers, bytes: Buffer.concat(chunks) });
        } catch (error) { reject(error); }
      });
      req.once('error', reject);
      req.end(bytes);
    });
  }

  async function json(route, options, status = 200) {
    const response = await request(route, options);
    assert.equal(response.status, status, route);
    return JSON.parse(response.bytes.toString('utf8'));
  }

  return { origin, hubOrigin, token, bridgeScript, request, json, newPage, invite: network?.invite ?? (() => hub.invite()) };
}

function authCookie(response) {
  assert.equal(response.status, 200);
  const line = response.headers['set-cookie'][0];
  assert.match(line, /^baice_[a-f0-9]{14}=[A-Za-z0-9_-]{43}; Path=\/ledger; HttpOnly; SameSite=Lax; Max-Age=\d+; Secure$/);
  return line.split(';')[0];
}

function credentials(username) {
  return { username, password: 'Fixture83' + randomBytes(16).toString('hex') };
}

async function setupOwner(studio, owner, brand) {
  const exchange = await studio.request('/ledger/auth/setup', { body: { token: studio.token } });
  assert.equal(exchange.status, 200);
  const setupCookie = exchange.headers['set-cookie'][0].split(';')[0];
  assert.ok(setupCookie.startsWith('baice_setup_'));
  return authCookie(await studio.request('/ledger/auth/setup/complete', {
    cookie: setupCookie, body: { ...owner, brand, month: '2026-10' }
  }));
}

async function signedIn(studio, viewport, account) {
  const fixture = await studio.newPage(viewport);
  const { page } = fixture;
  await page.goto(studio.origin + '/ledger/');
  await page.locator('input[name="username"]').fill(account.username);
  await page.locator('input[name="password"]').fill(account.password);
  await page.locator('#go').click();
  await page.locator('.app-shell.baice-native').waitFor();
  await page.evaluate(studio.bridgeScript);
  return fixture;
}

async function open(page, id) {
  assert.equal(await page.evaluate(id => window.BiinMobile.open(id), id), 1, id);
  await page.waitForFunction(id => window.BiinMobile.ready(id) === 1, id);
  assert.equal(new URL(page.url()).hash, '#' + (id.startsWith('network-') ? 'network' : routes[id]), id);
}

async function noOverflow(page) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
}

test('shared mobile workbench on Chromium with the real isolated OPC HTTPS service', { timeout: 150000 }, async t => {
  const studio = await startStudio(t);
  const phone = { width: 360, height: 740 };
  const tablet = { width: 760, height: 920 };
  const owner = credentials('fixture-owner');
  const brand = '合成运营工作室';
  const ownerCookie = await setupOwner(studio, owner, brand);
  const restricted = credentials('fixture-sales');
  const invited = await studio.json('/ledger/api/accounts', {
    cookie: ownerCookie,
    body: { action: 'invite', username: restricted.username, displayName: '合成销售', roles: ['sales'], clientIds: [], supplierIds: [], overrides: {} }
  });
  const salesCookie = authCookie(await studio.request('/ledger/auth/activate', {
    body: { token: invited.activationToken, password: restricted.password }
  }));
  const downstream = options => ({ cookie: ownerCookie, ...options });
  const data = () => studio.json('/ledger/api/data', downstream());
  const project = { id: 'fixture-project', kind: 'project', name: '合成拍摄项目', code: 'P001', status: '制作中',
    contactId: 'fixture-customer', rate: 6, budget: 420, contract: 1000 };
  const addon = { id: 'fixture-addon', kind: 'projectAddon', projectId: project.id, name: '合成增项', status: '进行中',
    requestedOn: '2026-12-01', quotedAmount: '876.35', note: '隔离测试' };
  const agreement = { id: 'fixture-contract', kind: 'contract', projectId: project.id, name: '合成增补合同', code: 'HT-FIXTURE',
    status: '已签署', signDate: '2026-12-02', contactId: project.contactId, role: '乙方', amount: 650.15, rate: 6, milestones: [] };
  await studio.json('/ledger/api/data', downstream({ body: { revision: (await data()).revision, ops: [
    { id: project.contactId, kind: 'contact', name: '合成客户', role: '客户' },
    { id: 'fixture-staff', kind: 'contact', name: '合成垫付人', role: '制片 / 员工' },
    project, addon, agreement
  ].map(record => ({ action: 'save', record })) } }));
  const reimbursement = await studio.json('/ledger/api/reimbursements/command', downstream({ body: {
    id: 'fixture-reimbursement', action: 'save', expectedVersion: 0, projectId: project.id, addonId: addon.id,
    contactId: 'fixture-staff', lines: [{ id: 'fixture-cost', date: '2026-12-03', category: '停车', amount: '30.50',
      purpose: '合成停车费', merchant: '合成停车场', receiptStatus: '待补票', attachments: [] }]
  } }));

  await t.test('anonymous workbench cannot be opened, and normal user login uses the secure existing session', async () => {
    const { page, context, errors } = await studio.newPage(phone);
    try {
      await page.goto(studio.origin + '/ledger/');
      await page.locator('input[name="username"]').waitFor();
      assert.equal(new URL(page.url()).pathname, '/ledger/access/');
      await page.evaluate(studio.bridgeScript);
      assert.equal(await page.evaluate(() => window.BiinMobile), undefined);
      assert.equal((await studio.request('/ledger/api/data')).status, 401);
      await page.locator('input[name="username"]').fill(owner.username);
      await page.locator('input[name="password"]').fill(owner.password);
      await page.locator('#go').click();
      await page.locator('.bw-home').waitFor();
      const cookie = (await context.cookies(studio.origin + '/ledger/')).find(item => /^baice_[a-f0-9]{14}$/.test(item.name));
      assert.equal(cookie?.httpOnly && cookie?.secure, true);
      assert.equal(cookie.path, '/ledger');
      await noOverflow(page);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });

  await t.test('all built-in destinations render on phone and tablet, with no mutation from shortcuts', async () => {
    for (const viewport of [phone, tablet]) {
      const { context, errors } = await signedIn(studio, viewport, owner);
      try {
        for (const id of Object.keys(routes)) {
          const page = await context.newPage();
          page.setDefaultTimeout(10000);
          page.on('pageerror', error => errors.push(error.message));
          const writes = [];
          try {
            await page.goto(studio.origin + '/ledger/');
            await page.locator('.app-shell.baice-native').waitFor();
            await page.evaluate(studio.bridgeScript);
            page.on('request', request => {
              const url = new URL(request.url());
              if (url.origin !== studio.origin || request.method() === 'GET') return;
              // The only allowed POST reads are routed through the authenticated OPC bridge.
              const action = request.postDataJSON()?.action;
              const read = {
                '/ledger/api/opc/providers': 'status',
                '/ledger/api/opc/enroll': 'catalog',
                '/ledger/api/opc/budget': 'read',
                '/ledger/api/opc/partnerships': 'list', '/ledger/api/opc/finance': 'list'
              }[url.pathname];
              if (!read || action !== read || request.method() !== 'POST') writes.push(url.pathname);
            });
            await open(page, id);
            if (id === 'drive') {
              await page.evaluate(() => history.replaceState(null, '', '#contracts'));
              assert.equal(await page.evaluate(() => window.BiinMobile.ready('contracts')), 0);
            }
            await noOverflow(page);
            assert.deepEqual(writes, [], id);
          } finally { await page.close(); }
        }
      } finally { await context.close(); }
      assert.deepEqual(errors, []);
    }
  });

  await t.test('company query, credentials and service sources remain explicit, with no automatic charge', async () => {
    const { page, context, errors } = await signedIn(studio, phone, owner);
    try {
      const calls = [];
      page.on('request', req => {
        if (req.method() === 'POST') calls.push([new URL(req.url()).pathname, req.postDataJSON()?.action]);
      });
      await open(page, 'company-settings');
      const service = page.locator('details#company-services[open]');
      await service.getByRole('button', { name: '管理企查查', exact: true }).waitFor();
      assert.equal(await service.locator('.qcc-service select').count(), 0);
      assert.deepEqual(await service.locator('.qcc-source').allTextContents(), ['未连接', '未连接']);
      for (const provider of ['豆包', '企查查']) {
        await service.getByRole('button', { name: '管理' + provider, exact: true }).click();
        assert.equal(await service.getByLabel(provider + '使用来源').inputValue(), 'local');
      }
      await service.getByRole('button', { name: '配置自有企查查' }).click();
      const key = service.locator('input[type="password"][name="key"]');
      const secret = service.locator('input[type="password"][name="secret"]');
      await key.fill('fixture-key-' + randomBytes(8).toString('hex'));
      await secret.fill('fixture-secret-' + randomBytes(8).toString('hex'));
      await secret.blur();
      assert.equal(await page.evaluate(() => window.BiinMobile.open('partnerships')), 0);
      await service.getByRole('button', { name: '取消', exact: true }).click();
      await open(page, 'company-query');
      const dialog = page.getByRole('dialog', { name: '企业查询' });
      const scenario = dialog.getByLabel('查询用途');
      for (const option of ['search', 'fuzzy', 'identity', 'verify', 'risk', 'report']) {
        await scenario.selectOption(option);
        if (option === 'fuzzy') {
          await dialog.getByLabel('企业搜索词').fill('示例品牌');
          await dialog.getByLabel('企业搜索词').press('Enter');
          assert.equal(await dialog.locator('button[type="submit"]').innerText(), '确认查询');
          assert.match(await dialog.locator('.qcc-price').innerText(), /按页计费/);
          await noOverflow(page);
        }
        assert.doesNotMatch(await dialog.innerText(), /\b(?:410|886|2001|2003|2006)\b/);
        assert.equal(await dialog.locator('button[type="submit"]').isDisabled(), true);
      }
      assert.equal(await page.evaluate(() => window.BiinMobile.open('projects')), 0);
      await noOverflow(page);
      await dialog.getByRole('button', { name: '关闭企业查询' }).click();
      await dialog.waitFor({ state: 'hidden' });
      assert.equal((await native(page, 'contacts')).canReport, true);
      await native(page, 'contactReport', {id:project.contactId, confirmed:true}, 409);
      await native(page, 'contactReport', {id:project.contactId});
      assert.equal(await scenario.inputValue(), 'report');
      assert.equal(await dialog.getByRole('textbox', { name:'企业全称', exact:true }).inputValue(), '合成客户');
      assert.equal(await dialog.locator('input[type=checkbox]:checked').count(), 0);
      assert.equal(await dialog.locator('button[type=submit]').isDisabled(), true);
      await native(page, 'contactReport', {id:project.contactId}, 409);
      await dialog.getByRole('button', { name: '关闭企业查询' }).click();
      await dialog.waitFor({ state:'hidden' });
      // Simulate configured service metadata only. No keys or company requests leave this test.
      await page.route('**/ledger/api/opc/providers', route => route.fulfill({json:{
        qcc:{source:'local',configured:true}, doubao:{source:'local',configured:false}
      }}));
      await page.route('**/ledger/api/opc/company', route => route.abort());
      await open(page, 'contacts');
      await native(page, 'contactReport', {id:project.contactId});
      const consent = dialog.locator('input[type=checkbox]');
      await consent.waitFor();
      assert.equal(await scenario.inputValue(), 'report');
      assert.equal(await dialog.getByRole('textbox', { name:'企业全称', exact:true }).inputValue(), '合成客户');
      assert.equal(await consent.isChecked(), false);
      assert.equal(await dialog.locator('button[type=submit]').isDisabled(), true);
      await dialog.getByRole('button', { name: '关闭企业查询' }).click();
      await dialog.waitFor({ state:'hidden' });
      assert.ok(calls.length > 0 && calls.every(([path, action]) =>
        path === '/ledger/api/opc/providers' && action === 'status'));
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });

  await t.test('lead form keeps unsaved values on blocked bridge navigation and then persists through the actual CRM', async () => {
    const { page, context, errors } = await signedIn(studio, phone, owner);
    try {
      await open(page, 'leads');
      await page.getByRole('heading', { name: '线索池', exact: true }).waitFor();
      await page.getByRole('button', { name: '记线索', exact: true }).click();
      const editor = page.getByRole('dialog', { name: '记一条线索', exact: true });
      const title = editor.locator('input[name="title"]');
      const name = '合成移动线索';
      await title.fill(name);
      assert.equal(await page.evaluate(() => window.BiinMobile.canLeave()), false);
      assert.equal(await page.evaluate(() => window.BiinMobile.open('projects')), 0);
      assert.equal(new URL(page.url()).hash, '#crm');
      assert.equal(await title.inputValue(), name);
      assert.equal((await studio.json('/ledger/api/crm', downstream())).leads.length, 0);
      await editor.getByRole('button', { name: '保存', exact: true }).click();
      await editor.waitFor({ state: 'hidden' });
      assert.ok((await studio.json('/ledger/api/crm', downstream())).leads.some(lead => lead.title === name));
      assert.equal(await page.evaluate(() => window.BiinMobile.canLeave()), true);
      await open(page, 'projects');
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });

  await t.test('project add-on uses the underlying contract amount and updates the same authorized ledger', async () => {
    const { page, context, errors } = await signedIn(studio, tablet, owner);
    try {
      await open(page, 'projects');
      const card = page.locator('button.project-card').filter({ hasText: project.name });
      await card.waitFor();
      assert.match(await card.locator('.project-contract-value b').innerText(), /1,876\.35/);
      await card.click();
      const detail = page.getByRole('dialog', { name: project.name });
      await detail.getByText(addon.name, { exact: true }).waitFor();
      await detail.getByRole('button', { name: '关联已有合同', exact: true }).click();
      await detail.locator('.addon33-picker select').first().selectOption(agreement.id);
      await detail.getByRole('button', { name: '确认关联', exact: true }).click();
      await detail.locator('.addon-contract').filter({ hasText: agreement.name }).waitFor();
      assert.match(await detail.locator('.addon-amount-breakdown b').innerText(), /1,650\.15/);
      const records = (await data()).records;
      assert.equal(records.find(row => row.id === project.id).contract, project.contract);
      assert.equal(records.find(row => row.id === agreement.id).addonId, addon.id);
      assert.equal(records.some(row => row.kind === 'entry'), false);
      await detail.getByRole('button', { name: '关闭项目详情' }).click();
      await open(page, 'contracts');
      await page.locator('.contract-center').getByText(agreement.name, { exact: true }).waitFor();
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });

  await t.test('reimbursement opens the real seeded document, exposes original lines and guards modal navigation', async () => {
    const { page, context, errors } = await signedIn(studio, phone, owner);
    try {
      await open(page, 'reimbursements');
      const list = page.getByRole('dialog', { name: '项目报销单', exact: true });
      await list.locator('.reimburse-row').filter({ hasText: reimbursement.bill.code }).click();
      const detail = page.getByRole('dialog', { name: '报销单详情', exact: true });
      await detail.getByText(/合成停车费/).waitFor();
      await detail.getByText(/30\.50/).first().waitFor();
      assert.equal(await page.evaluate(() => window.BiinMobile.open('drive')), 0);
      assert.equal(new URL(page.url()).hash, '#entries');
      await detail.getByRole('button', { name: '返回', exact: true }).click();
      await list.getByRole('button', { name: '关闭项目报销单', exact: true }).click();
      await open(page, 'drive');
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });

  await t.test('receipt quick entry keeps its original in the live workspace without posting an entry automatically', async () => {
    const { page, context, errors } = await signedIn(studio, phone, owner);
    try {
      await open(page, 'quick-entry');
      const editor = page.getByRole('dialog', { name: '记一笔业务', exact: true });
      await editor.getByLabel('业务场景', { exact: true }).selectOption('vendor_ap');
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64');
      const name = '合成票据.png';
      const uploaded = page.waitForResponse(response => new URL(response.url()).pathname === '/ledger/api/files' && response.request().method() === 'POST');
      await editor.locator('input[type=file][accept^="application/pdf"]').setInputFiles({ name, mimeType: 'image/png', buffer: png });
      const response = await uploaded;
      assert.equal(response.status(), 200);
      const { id } = await response.json();
      await editor.getByRole('link', { name, exact: true }).waitFor();
      const original = await studio.request('/ledger/api/files/' + id, downstream());
      assert.equal(original.status, 200);
      assert.deepEqual(original.bytes, png);
      assert.equal(await page.evaluate(() => window.BiinMobile.canLeave()), false);
      assert.equal((await data()).records.some(row => row.kind === 'entry'), false);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });

  await t.test('drive uploads through the live UI, previews text and downloads the exact original', async () => {
    const { page, context, errors } = await signedIn(studio, phone, owner);
    try {
      await open(page, 'drive');
      const drive = page.locator('.drv:not(.drv-mini)');
      const name = '合成分镜.txt';
      const content = Buffer.from('合成可验证云盘资料');
      await drive.locator('input[type=file]').setInputFiles({ name, mimeType: 'text/plain', buffer: content });
      const inspector = drive.locator('.drv-side');
      await inspector.locator('.drv-preview pre').filter({ hasText: content.toString() }).waitFor();
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        inspector.getByRole('link', { name: '下载原件', exact: true }).click()
      ]);
      assert.equal(download.suggestedFilename(), name);
      assert.deepEqual(readFileSync(await download.path()), content);
      assert.ok((await studio.json('/ledger/api/drive/state', downstream())).files.some(file => file.name === name));
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });

  await t.test('AI queue opens without running AI; confirmed invite reaches the independent synthetic network', async () => {
    const { page, context, errors } = await signedIn(studio, phone, owner);
    try {
      const writes = [];
      page.on('request', request => { if (request.method() === 'POST') writes.push(new URL(request.url()).pathname); });
      await open(page, 'ai-tasks');
      const queue = page.getByRole('dialog', { name: 'AI 任务队列', exact: true });
      await queue.waitFor();
      assert.equal(await page.evaluate(() => window.BiinMobile.canLeave()), false);
      assert.deepEqual(writes, []);
      await queue.getByRole('button', { name: '关闭任务队列', exact: true }).click();
      await queue.waitFor({ state: 'hidden' });
      assert.equal(await page.evaluate(() => window.BiinMobile.canLeave()), true);
      const initial = await native(page, 'network');
      assert.equal(initial.canJoin, true);
      assert.equal(initial.connected, false);
      const trial = {name:brand, invitation:'https://hub.example.org/#join='+'a'.repeat(43)};
      await native(page, 'joinNetwork', trial, 409);
      const bad = await native(page, 'joinNetwork', {...trial, invitation:studio.invite(), confirmed:true}, 400);
      assert.ok(!bad.error.includes('#join='));
      assert.deepEqual(writes, []);
      const [catalog] = await Promise.all([
        page.waitForResponse(r => new URL(r.url()).pathname === '/ledger/api/opc/enroll'
          && r.request().method() === 'POST' && r.request().postDataJSON()?.action === 'catalog'),
        open(page, 'opc-network')
      ]);
      assert.equal(catalog.status(), 200);
      assert.equal((await catalog.json()).mode, 'invite');
      assert.deepEqual(writes, ['/ledger/api/opc/enroll']);
      await page.getByLabel('邀请链接', { exact: true }).fill(studio.invite());
      await page.getByRole('button', { name: '确认加入', exact: true }).click();
      await page.getByRole('navigation', { name: '协作工具' }).waitFor();
      const state = await studio.json('/ledger/api/opc/state', downstream());
      assert.equal(state.connected, true);
      assert.match(String(state.me.code), /^[1-9]\d{5}$/);
      assert.equal(state.me.name, brand);
      const snapshot = await native(page, 'network');
      assert.equal(snapshot.myCode, state.me.code);
      assert.equal(snapshot.canJoin, false);
      assert.equal(snapshot.connected, true);
      assert.equal(snapshot.myName, brand);
      const detail=await native(page,'networkAction',{route:'state'});
      assert.equal(detail.raw.me.code,state.me.code);
      assert.ok(Array.isArray(detail.raw.projects));
      const picker = '**/api/opc/project-options';
      await page.route(picker, route => route.fulfill({status:404, json:{}}), {times:1});
      const oldStudio = (await native(page,'networkAction',{route:'state'})).raw;
      assert.deepEqual(oldStudio.projects.map(x=>x.id).sort(),detail.raw.projects.map(x=>x.id).sort());
      assert.ok(oldStudio.projects.every(x=>Object.keys(x).every(key=>['id','name','status'].includes(key))));
      await page.route(picker, route => route.fulfill({status:403, json:{}}), {times:1});
      await native(page,'networkAction',{route:'state'},403);
      const networkInput={route:'partnerships',body:{action:'list'},expectedCode:state.me.code};
      await native(page,'networkAction',{...networkInput,expectedCode:'unknown'},409);
      await native(page,'networkAction',{...networkInput,expectedRevision:'stale'},409);
      await native(page,'networkAction',{...networkInput,route:'invite'},409);
      await native(page,'networkAction',{...networkInput,route:'../accounts',confirmed:true},400);
      assert.ok((await native(page,'networkAction',networkInput)).raw);
      assert.ok(Array.isArray((await native(page,'pitchMembers')).pitchMembers));
      await native(page, 'joinNetwork', {...trial, confirmed:true}, 409);
      for (const name of ['find', 'profile', 'settings', 'jobs']) await open(page, 'network-' + name);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });

  await t.test('joining requires a confirmed public invitation and returns only role-appropriate orders', async () => {
    const { page, context, errors } = await signedIn(studio, phone, owner);
    try {
      const trial = {name:'合成接入方', city:'广州', invitation:'https://network.example.test/#join=' + 'y'.repeat(43)};
      const state = {connected:false, members:[], orders:[]};
      const sender = {from:'100001',to:'100002',toName:'伙伴'};
      const recipient = {from:'100002',to:'100001',fromName:'伙伴'};
      const network = {
        connected:true, me:{name:trial.name,code:'100001'}, origin:'https://network.example.test',
        invitation:trial.invitation, members:[{name:'伙伴',code:'100002',city:'广州',available:true}],
        orders:[
          {...recipient, status:'invited'}, {...recipient, status:'invited', quote:{}},
          {...sender, status:'invited', quote:{}}, {...sender, status:'accepted'},
          {...recipient, status:'revision'}, {...sender, status:'delivered'}, {...sender, status:'approved'},
          {...recipient, status:'paid'}, {...recipient, status:'settled'},
          {...sender, status:'accepted', change:{by:'100002'}},
          {...sender, status:'accepted', pendingCost:{}, projectView:{allowCost:true}},
          {from:'100004',to:'100003',status:'paid'}
        ].map((order,i) => ({...order,id:'order-'+i,title:'合成委托'+i,secret:'private-only',amountCents:4000}))
      };
      const posted = [];
      await page.route('**/ledger/api/opc/state', route => route.fulfill({json:state}));
      await page.route('**/ledger/api/opc/join', route => {
        posted.push(route.request().postDataJSON());
        return posted.length === 1 ? route.fulfill({status:409,json:{error:trial.invitation}}) :
          route.fulfill({json:network});
      });
      const input = {...trial,confirmed:true};
      await native(page, 'joinNetwork', input, 409);
      assert.equal((await native(page, 'network')).canJoin, true);
      await native(page, 'joinNetwork', {...input, invitation:trial.invitation.replace('network.example.test','127.0.0.1')}, 400);
      await native(page, 'joinNetwork', {...input, extra:true}, 400);
      assert.deepEqual(posted, []);
      assert.ok(!JSON.stringify(await native(page, 'joinNetwork', input, 409)).includes('#join='));
      await native(page, 'joinNetwork', input, 409);
      assert.deepEqual(posted, [trial]);
      await native(page, 'network');
      const result = await native(page, 'joinNetwork', input);
      assert.equal(result.myName, trial.name);
      assert.deepEqual(result.items.map(item => item.note === 'pending'),
        [true,false,true,false,true,true,true,true,false,true,true]);
      assert.equal(result.items[8].done,true);
      assert.equal(result.members[0].status,'可接洽');
      assert.doesNotMatch(JSON.stringify(result),/private-only|#join=|order-11/);
      await native(page, 'joinNetwork', input, 409);
      assert.deepEqual(posted, [trial,trial]);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });

  await t.test('the signed member can open project partnerships without creating an agreement or calling AI', async () => {
    const { page, context, errors } = await signedIn(studio, phone, owner);
    try {
      const calls = [];
      page.on('request', req => {
        if (req.method() === 'POST') calls.push([new URL(req.url()).pathname, req.postDataJSON()?.action]);
      });
      const [list] = await Promise.all([
        page.waitForResponse(r => new URL(r.url()).pathname === '/ledger/api/opc/partnerships'),
        open(page, 'partnerships')
      ]);
      await page.locator('[data-biin-panel="partnerships"]').waitFor();
      assert.equal(list.status(), 200);
      assert.deepEqual((await list.json()).items, []);
      assert.ok(calls.every(([path, action]) => (path === '/ledger/api/opc/partnerships' && action === 'list')
        || (path === '/ledger/api/opc/budget' && action === 'read')));
      await noOverflow(page);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });

  await t.test('tax shortcut shares settings with HarmonyOS and never starts a paid analysis on navigation', async () => {
    const { page, context, errors } = await signedIn(studio, phone, owner);
    const analysis = [];
    try {
      page.on('request', req => {
        if (req.method() === 'POST' && req.postData()?.includes('"analyze"')) analysis.push(req.url());
      });
      await open(page, 'tax');
      const desk = page.getByRole('region', { name: '智能税务提醒' });
      const button = name => desk.getByRole('button', { name, exact: true });
      for (const [type, cycle, caption] of [['general', 'month', '一般纳税人 · 增值税按月'], ['small', 'quarter', '小规模纳税人 · 增值税按季']]) {
        await button('提醒设置').click();
        await desk.getByLabel('增值税纳税人身份').selectOption(type);
        await noOverflow(page);
        await button('保存提醒设置').click();
        await desk.getByText(caption, { exact: true }).waitFor();
        await button('提醒设置').waitFor();
        const dashboard = await studio.json('/ledger/api/mobile/tax-reminders', downstream());
        assert.equal(dashboard.profile.vatType, type);
        assert.equal(dashboard.profile.vatCycle, cycle);
        assert.ok(dashboard.events.some(event => event.id.startsWith('vat-' + type + '-' + cycle + '-')));
        await button('催票清单').click();
        await desk.getByText(/年待补凭证 · \d+ 笔/).waitFor();
        const dateHeading = await desk.getByRole('heading', { name: /^截至 .* 的账内业务$/ }).innerText();
        const month = dateHeading.match(/\d{4}-\d{2}/)[0];
        const review = await studio.json('/ledger/api/mobile/tax-reminders?month=' + month, downstream());
        const periodType = month < dashboard.month ? 'general' : type;
        assert.equal(review.periodProfile.vatType, periodType);
        assert.equal(await desk.getByText(/^待确认进项 · \d+ 笔$/).count(), periodType === 'general' ? 1 : 0);
        await noOverflow(page);
        await button('AI 分析').click();
        await noOverflow(page);
      }
      assert.deepEqual(analysis, []);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });

  await t.test('sales can open authorized CRM, while financial and collaboration services refuse restricted direct access', async () => {
    const { page, context, errors } = await signedIn(studio, phone, restricted);
    try {
      await open(page, 'leads');
      assert.equal(await page.getByText('合成移动线索', { exact: true }).count(), 0);
      assert.equal(await page.evaluate(() => window.BiinMobile.open('https://outside.example.test')), 0);
      for (const [path, action] of [['partnerships', 'list'], ['finance','list'], ['providers', 'status'], ['budget', 'read']]) {
        assert.equal((await studio.request('/ledger/api/opc/' + path, {
          cookie: salesCookie, body: { action, projectId: project.id }
        })).status, 403);
      }
      assert.equal(await page.evaluate(() => window.BiinMobile.open('drive')), 0);
      assert.equal(new URL(page.url()).hash, '#crm');
      assert.equal(await page.evaluate(() => window.BiinMobile.ready('drive')), 0);
      for (const route of ['/ledger/api/drive/state', '/ledger/api/opc/state', '/ledger/api/reimbursements', '/ledger/api/mobile/tax-reminders']) {
        assert.equal((await studio.request(route, { cookie: salesCookie })).status, 403, route);
      }
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
});

test('mobile partnership across three independent OPC workspaces', { timeout: 120000 }, async t => {
  const phone = { width: 360, height: 740 };
  const tablet = { width: 768, height: 1024 };
  async function provision(name, network) {
    const studio = await startStudio(t, network);
    const user = credentials('owner-mobile');
    const cookie = await setupOwner(studio, user, name);
    const json = (path, body) => studio.json('/ledger/api/' + path, { body, cookie });
    const join = async () => (await json('opc/join', { name, invitation: studio.invite() })).me.code;
    const list = async () => (await json('opc/partnerships', { action: 'list' })).items;
    const tasks = async () => (await json('opc/partners')).partnershipTasks;
    return { studio, json, list, join, user, tasks };
  }
  const creator = await provision('合成制片工作室');
  const project = { id: 'local-project', kind: 'project', name: '本地项目全称', code: 'P001',
    contract: 30000, budget: 10000, rate: 6, status: '制作中' };
  await creator.json('data', { revision: (await creator.json('data')).revision,
    ops: [{ action: 'save', record: project }] });
  const owner = await signedIn(creator.studio, phone, creator.user);
  const panel = page => page.locator('[data-biin-panel="partnerships"]');
  const button = (page, name) => panel(page).getByRole('button', { name, exact: true });
  const row = (page, name) => ['工作台项目', '按顺序添加伙伴', '发票状态'].includes(name)
    ? panel(page).getByRole('combobox', { name, exact: true }) : panel(page).getByLabel(name, { exact: true });
  const calls = [];
  owner.page.on('request', request => {
    if (request.method() === 'POST') calls.push([new URL(request.url()).pathname, request.postDataJSON()?.action]);
  });
  await open(owner.page, 'partnerships');
  await row(owner.page, '工作台项目').selectOption(project.id);
  await row(owner.page, '预计项目收入（元）').fill('30000');
  await row(owner.page, '共担预算上限（元）').fill('10000');
  const first = row(owner.page, '前期筹备预算占比');
  await first.fill('2500');
  assert.equal(await first.inputValue(), '2500');
  await button(owner.page, '增加分项').click();
  await row(owner.page, '费用分项 4').fill('实景搭建');
  const sliders = panel(owner.page).getByRole('slider');
  assert.equal(await sliders.count(), 4);
  assert.equal(await sliders.evaluateAll(rows => rows.reduce((sum, row) => sum + Number(row.value), 0)), 10000);
  await noOverflow(owner.page);
  assert.deepEqual(calls.toSorted(), [['/ledger/api/opc/budget', 'read'], ['/ledger/api/opc/enroll', 'catalog']]);
  await button(owner.page, '保存项目预算').click();
  await panel(owner.page).getByText(/已保存项目预算 V1/).waitFor();
  const saved = await creator.json('opc/budget', { action: 'read', projectId: project.id });
  assert.equal(saved.stages.at(-1).name, '实景搭建');
  assert.equal(saved.budgetCents, 1000000);
  assert.equal(saved.revenueCents, 3000000);
  assert.deepEqual(owner.errors, []);
  await owner.context.close();

  const b = await provision('合成北双', creator.studio);
  const c = await provision('合成大清', creator.studio);
  await creator.join();
  const bCode = await b.join(), cCode = await c.join();
  const aPage = await signedIn(creator.studio, phone, creator.user);
  const title = '合成短片合伙';
  const click = async (page, label, action) => {
    const [response] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname === '/ledger/api/opc/partnerships'
        && r.request().postDataJSON()?.action === action),
      button(page, label).first().click()
    ]);
    assert.equal(response.status(), 200, action);
    const { items: [updated] } = await response.json();
    await panel(page).getByText(new RegExp('· V' + updated.version + '$')).waitFor();
    return updated;
  };
  const agree = page => panel(page).getByRole('checkbox').check();
  const start = async (person, cap, share, expected, fromHome) => {
    const { page } = person;
    if (fromHome) {
      const task = page.locator('.bw-order-task').filter({ hasText: title });
      await task.filter({ hasText: '请选择项目份额' }).click();
    } else {
      await open(page, 'partnerships');
      await panel(page).getByRole('button', { name: new RegExp(title) }).click();
    }
    const slider = row(page, '认领项目份额');
    assert.equal(await slider.getAttribute('max'), String(cap * 100));
    await slider.fill(String(share * 100));
    const label = '确认认领 ' + share + '%';
    assert.ok(await button(page, label).isDisabled());
    await agree(page);
    const item = await click(page, label, 'claim');
    assert.equal(item.my.expectedProfitCents, expected);
    assert.equal(item.shares.length, 1);
    assert.equal(item.projectId, '');
    await noOverflow(page);
  };
  const pay = async ({page}, amount) => {
    const item = await click(page, '更新列表', 'list');
    assert.equal(item.my.dueCents, amount);
    assert.equal(item.expenses[0].parts.length, 1);
    await button(page, '登记已支付').click();
    const result = await click(page, '确认登记已支付', 'pay');
    assert.equal(result.my.pendingCents, amount);
  };
  const {page} = aPage;
  await open(page, 'partnerships');
  await button(page, '新建合伙').click();
  await row(page, '工作台项目').selectOption(project.id);
  await row(page, '费用分项 4').waitFor();
  assert.equal(await row(page, '费用分项 4').inputValue(), '实景搭建');
  await button(page, '下一步 · 邀请合伙人').click();
  await row(page, '对外项目名称').fill(title);
  await row(page, '开放项目份额').fill('2000');
  const partners = row(page, '按顺序添加伙伴');
  await partners.selectOption(cCode);
  await partners.selectOption(bCode);
  await button(page, '提前 合成北双').click();
  assert.ok(await button(page, '发起项目合伙').isDisabled());
  await agree(page);
  const offer = await click(page, '发起项目合伙', 'create');
  assert.equal(offer.current, bCode);
  const pick = [{ id: offer.id, title, label: '请选择项目份额' }];
  assert.deepEqual(await b.tasks(), pick);
  assert.deepEqual(await c.tasks(), []);
  assert.deepEqual(await c.list(), []);
  const bPage = await signedIn(b.studio, tablet, b.user);
  await start(bPage, 20, 11, 220000, true);
  assert.deepEqual(await b.tasks(), []);
  assert.deepEqual(await c.tasks(), pick);
  const cPage = await signedIn(c.studio, phone, c.user);
  await start(cPage, 9, 5, 100000, false);
  assert.deepEqual(await c.tasks(), []);
  const active = await click(page, '更新列表', 'list');
  assert.equal(active.remainingBps, 400);
  assert.deepEqual(active.shares.map(s => s.bps), [8400, 1100, 500]);
  await panel(page).getByText('录入共同开支', { exact: true }).click();
  await row(page, '对外费用名称').fill('合成场租');
  await row(page, '含税总额（元）').fill('10000');
  await row(page, '发票状态').selectOption('received');
  await row(page, '已含税额（元）').fill('500');
  await button(page, '核对分摊').click();
  const expense = await click(page, '确认分摊', 'expense');
  assert.deepEqual(expense.shares.map(s => s.dueCents), [840000, 110000, 50000]);
  assert.equal(expense.expenses[0].taxCents, 50000);
  assert.deepEqual(await b.tasks(), [{ id: offer.id, title, label: '共担待支付 ¥1100.00' }]);
  assert.deepEqual(await c.tasks(), [{ id: offer.id, title, label: '共担待支付 ¥500.00' }]);
  await pay(bPage, 110000);
  await pay(cPage, 50000);
  assert.deepEqual(await b.tasks(), []);
  assert.deepEqual(await c.tasks(), []);
  assert.match((await creator.tasks())[0].label, /核实分摊款/);
  await click(page, '更新列表', 'list');
  for (const label of ['核实我方支付', '核实收款', '核实收款']) {
    await button(page, label).first().click();
    await click(page, '确认' + label, 'verify');
  }
  await panel(page).getByText('结算与清分', { exact: true }).click();
  await row(page, '实际净回款（元）').fill('30000');
  assert.ok(await button(page, '确认清分并锁定').isDisabled());
  await agree(page);
  const result = await click(page, '确认清分并锁定', 'settle');
  assert.equal(result.status, 'settled');
  assert.deepEqual(result.shares.map(s => s.profitCents), [1680000, 220000, 100000]);
  assert.deepEqual(result.shares.map(s => s.payoutCents), [2520000, 330000, 150000]);
  assert.equal((await click(bPage.page, '更新列表', 'list')).my.profitCents, 220000);
  assert.equal((await click(cPage.page, '更新列表', 'list')).my.profitCents, 100000);
  for (const [browser, profit] of [[aPage, '16,800.00'], [bPage, '2,200.00'], [cPage, '1,000.00']]) {
    const { page, errors, context } = browser;
    await noOverflow(page);
    await open(page, 'tax');
    const tax = page.getByRole('region', { name: '项目合伙对账' });
    await tax.getByRole('button', { name: /合伙对账/ }).click();
    await tax.locator('summary').filter({ hasText: title }).click();
    const settlement = await tax.locator('.txd-profit-overview').innerText();
    assert.ok(settlement.includes('结算利润') && settlement.includes(profit));
    const expenseText = await tax.locator('.txd-profit-expense').innerText();
    assert.ok(expenseText.includes('500.00') && expenseText.includes('已收票'));
    assert.equal(expenseText.includes('未关联本地流水'), browser === aPage);
    await noOverflow(page);
    assert.deepEqual(errors, []);
    await context.close();
  }
  for (const party of [creator, b, c]) {
    assert.deepEqual(await party.tasks(), []);
    assert.equal((await party.json('data')).records.some(r => r.kind === 'entry'), false);
  }
});

async function native(page, action, args = {}, expected = 200) {
  const response = await page.evaluate(async ({ action, args }) => {
    const id = crypto.randomUUID();
    const bridge = window.BiinMobile;
    if(action==='leadIntake'&&args.chunked===true&&args.content){
      const data=args.content;
      for(let i=0;i<data.length;i+=65536)assertPart(bridge.contractPart(id,i,data.slice(i,i+65536)));
      function assertPart(v){if(v!==1)throw Error('upload chunk rejected')}
      args.contentLength=data.length;
      delete args.content;
    }
    if (bridge.request(id, action, args) !== 1) throw Error('native request did not start');
    for (let i = 0; i < 400; i++) {
      const result = bridge.take(id);
      if (result) {
        if (bridge.take(id)) throw Error('reply must only be readable once');
        return JSON.parse(result);
      }
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw Error('native request timeout');
  }, { action, args });
  assert.equal(response.status, expected, action + ': ' + response.error);
  assert.equal(response.ok, expected === 200);
  assert.ok(Number.isSafeInteger(response.revision));
  for (const item of response.items) {
    for (const key of ['id', 'title', 'subtitle', 'detail', 'status', 'amount', 'date', 'end', 'kind',
      'ref', 'fromTime', 'toTime', 'note']) assert.equal(typeof item[key], 'string', action + '.' + key);
    assert.ok(item.id);
    assert.equal(typeof item.done, 'boolean');
    assert.ok(Array.isArray(item.fields));
  }
  return response;
}

test('native mobile screens use the current HTTPS workspace and revision-checked writes', { timeout: 80000 }, async t => {
  const studio = await startStudio(t);
  const owner = credentials('native-owner');
  const cookie = await setupOwner(studio, owner, '合成原生测试工作室');
  const api = (route, body) => studio.json('/ledger/api/' + route, { cookie, body });
  const phone = { width: 390, height: 844 };
  const month = '2026-12';
  const { page, errors } = await signedIn(studio, phone, owner);
  const contact = { id: 'native-client', kind: 'contact', name: '海边工作室', role: '客户' };
  const project = { id: 'native-project', kind: 'project', name: '短片制作', code: 'P-030', status: '制作中',
    contactId: contact.id, rate: 6, budget: 7400, contract: 18000.12 };
  const contract = { id: 'native-contract', kind: 'contract', projectId: project.id, name: '拍摄合同',
    code: 'HT-030', status: '已签署', signDate: '2026-12-02', contactId: contact.id, role: '乙方',
    amount: 18000.12, rate: 6, milestones: [] };
  const entry = { id: 'native-entry', kind: 'entry', doc: 'YW-030', type: 'receive_advance', projectId: project.id,
    contactId: contact.id, date: '2026-12-02', amount: 5200.36, memo: '预付拍摄款' };
  await api('data', { revision: (await api('data')).revision, ops: [
    project, contact, contract, entry, { id: 'native-staff', kind: 'contact', role: '制片 / 员工', name: '林制片' }
  ].map(record => ({ action: 'save', record })) });
  await api('reimbursements/command', { action: 'save', id: 'native-reimbursement', expectedVersion: 0,
    projectId: project.id, contactId: 'native-staff', lines: [
      { id: 'native-cost', date: '2026-12-03', category: '交通', amount: '20.50',
        purpose: '取设备', merchant: '合成出行', receiptStatus: '待补票', attachments: [] }
    ] });
  const reads = [];
  page.on('request', req => {
    if (req.method() !== 'GET') reads.push(new URL(req.url()).pathname);
  });

  await t.test('financial amounts, project detail, contracts, contacts, bills and files stay in their scopes', async () => {
    const identity = await native(page, 'cacheIdentity');
    assert.match(identity.cacheScope,/^[a-f0-9]{64}$/);
    assert.equal(JSON.stringify(identity).includes(owner.username),false);
    assert.deepEqual(identity.items,[]);
    const overview = await native(page, 'overview', { month });
    assert.equal(overview.cacheScope,identity.cacheScope);
    assert.equal((await native(page, 'calendar')).cacheScope,identity.cacheScope);
    assert.deepEqual(overview.metrics.slice(0,2),[
      {label:'本月客户实收',value:'¥5,200.36'},{label:'本月供应商实付',value:'¥0.00'}
    ]);
    assert.equal(overview.canWrite,true);
    assert.equal(overview.canRecord,true);
    assert.equal(overview.recentEntries[0].amount,'¥5,200.36');
    assert.equal(overview.recentEntries[0].note,'');
    assert.match(overview.accountKey,/^[a-f0-9]{64}$/);
    assert.ok(overview.projects.some(item=>item.title===project.name));
    assert.equal(overview.ai,false);
    assert.equal(overview.metrics.find(metric => metric.label === '期末银行账面').value, '¥5,200.36');
    assert.equal((await native(page, 'projects')).items[0].title, project.name);
    const detail = await native(page, 'project', { id: project.id });
    assert.ok(detail.metrics.some(metric => metric.value === '¥7,400.00'));
    assert.equal((await native(page, 'contracts')).items[0].amount, '¥18,000.12');
    const entries = await native(page, 'entries', { month });
    assert.equal(entries.canWrite, true);
    assert.equal(detail.canFinance, true);
    assert.equal(entries.items[0].amount, '¥5,200.36');
    assert.equal(entries.items[0].title, TYPES.find(([key]) => key === entry.type)[1]);
    assert.equal((await native(page, 'entries', { month: '2026-11' })).items.length, 0);
    assert.equal((await native(page, 'reimbursements')).items[0].amount, '¥20.50');
    assert.ok((await native(page, 'contacts')).items.some(item => item.title === contact.name));
    assert.equal((await native(page, 'drive')).items.length, 0);
    await native(page, 'entries', { month: '2026-13' }, 400);
    assert.deepEqual(reads, []);
    const dossier = await native(page,'companyDossier',{id:contact.id});
    assert.equal(dossier.raw.name,contact.name);
    assert.deepEqual(dossier.raw.history,[]);
    await native(page,'companyDossier',{kind:'query',id:contact.id},409);
    assert.deepEqual(reads.splice(0).sort(),['/ledger/api/opc/company','/ledger/api/opc/providers']);
    const contracts=await native(page,'contractReview',{action:'status'});
    assert.equal(contracts.raw.ready,false);
    await native(page,'contractReview',{action:'start',confirmed:false},409);
    assert.deepEqual(reads.splice(0),['/ledger/api/mobile/contract-review']);
    assert.deepEqual(await page.evaluate(()=>{
      const b=window.BiinMobile, id=crypto.randomUUID(), other=crypto.randomUUID(), part='A'.repeat(131072);
      const result=[b.contractPart(id,1,'AAA='),b.contractPart(id,0,part+'A'),b.contractPart(id,0,part),
        b.contractPart(other,0,part),b.contractPart(id,0,part)];
      for(let i=1;i<128;i++) if(!b.contractPart(id,i*part.length,part)) throw Error('part rejected');
      result.push(b.contractPart(id,16777216,'AAAA'));
      b.cancel(id);
      result.push(b.request(id,'contractReview',{action:'start',chunked:true,contentLength:16777216,confirmed:true}));
      return result;
    }),[0,0,1,0,0,0,0]);
  });

  await t.test('lead retries stay unique and the mounted workbench refreshes after a native save', async () => {
    await open(page, 'leads');
    const list = await native(page, 'leads');
    assert.ok(list.canWrite);
    const lead = { title: '电话询价「访谈」', company: '示例客户', notes: '确认脚本\n次日回电',
      requestId: randomUUID(), followUpDate: '2026-12-28', revision: list.revision };
    await native(page, 'createLead', lead);
    await page.getByText(lead.title, { exact: true }).first().waitFor();
    const refreshed = await native(page, 'leads');
    assert.equal(refreshed.items[0].note, lead.notes);
    await native(page, 'createLead', { ...lead, revision: refreshed.revision }, 409);
    assert.equal((await api('crm')).leads.length, 1);
    const id=refreshed.items[0].id;
    const state=await native(page,'leadDetail',{id});
    assert.ok(state.canWrite && state.canPitch && state.categories.length);
    assert.equal(state.lead.timeline[0].note,lead.title);
    const touch={id,kind:'touch_lead',revision:state.revision,note:'收到投标邀请',phase:'proposal',next:'确认范围',followUpDate:lead.followUpDate};
    await native(page,'leadChange',{...touch,kind:'save_client'},400);
    await native(page,'leadChange',touch);
    await native(page,'leadChange',touch,409);
    const latest=await native(page,'leadDetail',{id});
    assert.equal(latest.lead.phase,'proposal');
    assert.ok(latest.lead.timeline.some(item=>item.note.includes(touch.note)));
    const query={audience:'local',leadId:id};
    const start=await native(page,'pitches',{...query,kind:'list'});
    assert.equal(start.pitch.forms[0].kind,'create');
    const created=await native(page,'pitches',{...query,kind:'create',expectedCode:'local',requestId:randomUUID(),
      values:{title:'广告设计提案',budgetCents:'10000',confirmed:'true'},invitees:[],loss:'shared'});
    assert.equal(created.pitch.item.title,'广告设计提案');
    const offer=await native(page,'pitches',{...query,kind:'task',expectedCode:'local',requestId:randomUUID(),
      id:created.pitch.item.id,version:created.pitch.item.version,type:'vendor',
      values:{label:'方案',fee:'8000',vendor:'外部策划',scope:'交付完整提案'}});
    assert.equal(offer.pitch.item.display.tasks[0].title.includes('方案'),true);
  });

  await t.test('native lead saves refresh an already mounted overview and its daily brief', async () => {
    await open(page, 'overview');
    const footer = page.locator('.bw-home .bw-footer');
    await footer.getByText(/待跟进线索 1/).waitFor();
    const list = await native(page, 'leads');
    const brief = page.waitForResponse(r => r.url().endsWith('/ledger/api/mobile/brief') && r.request().method() === 'GET' && r.ok());
    await native(page, 'createLead', { title: '待核对的拍摄需求', company: '演示团队', notes: '确认内容',
      requestId: randomUUID(), followUpDate: '2026-12-29', revision: list.revision });
    await footer.getByText(/待跟进线索 2/).waitFor();
    await brief;
  });

  await t.test('calendar writes preserve the personal revision and cross-device tax marking is reversible', async () => {
    const current = await native(page, 'calendar');
    const event = { revision: current.revision, title: '合成外景沟通', note: '收音',
      start: '2026-12-17', end: '2026-12-17', fromTime: '09:30', toTime: '11:00', busy: true };
    await native(page, 'createEvent', event);
    await native(page, 'createEvent', event, 409);
    const updated = await native(page, 'calendar');
    assert.ok(updated.items.some(row => row.kind === 'personal' && row.fromTime === '09:30' && row.note === event.note));
    assert.ok(updated.items.some(row => row.kind === 'follow' && row.date === '2026-12-28'));
    const overlap = { ...event, revision: updated.revision, title: '同一时段试装', fromTime: '10:30', toTime: '11:30' };
    const warning = await native(page, 'createEvent', overlap, 412);
    assert.match(warning.error, /合成外景沟通/);
    assert.equal((await api('calendar/state')).personalVersion, updated.revision);
    await native(page, 'createEvent', { ...overlap, confirmOverlap: true });
    const confirmed = await native(page, 'calendar');
    assert.ok(confirmed.items.some(row => row.title === overlap.title));
    await native(page, 'createEvent', { ...event, revision: confirmed.revision, fromTime: '11:30', toTime: '12:30' });
    const calendar = await native(page, 'calendar');
    const own = calendar.items.find(item => item.title === event.title && item.fromTime === '11:30');
    assert.ok(own.editable && own.busy && own.reserve && own.ref);
    const edit = {...event, id: own.ref, revision: calendar.revision, title: '会后拍摄', done: false,
      fromTime: '11:30', toTime: '12:00'};
    await native(page, 'changeEvent', {...edit, id:''}, 400);
    await native(page, 'changeEvent', {...edit, fromTime:'11:20'}, 412);
    await native(page, 'changeEvent', edit); // the event does not conflict with itself
    await native(page, 'changeEvent', edit, 409);
    const changed = await native(page, 'calendar');
    assert.equal(changed.items.find(row => row.ref === own.ref).title, edit.title);
    await native(page, 'changeEvent', {...edit, done:true, revision:changed.revision});
    const finished = await native(page, 'calendar');
    const completed = finished.items.find(row => row.ref === own.ref);
    assert.ok(completed.done && !completed.busy && completed.reserve);
    const deletion = {id:own.ref, revision:finished.revision, remove:true};
    await native(page, 'changeEvent', deletion, 400);
    await native(page, 'changeEvent', {...deletion, confirmed:true});
    assert.ok(!(await native(page, 'calendar')).items.some(row => row.ref === own.ref));
    const beforeTask = await native(page, 'calendar');
    assert.ok(beforeTask.studioActions && beforeTask.participants.length);
    await api('calendar/task',{revision:beforeTask.taskRevision, projectId:project.id, title:'确认场地',
      phase:'preproduction', start:'2026-12-14', end:'2026-12-14'});
    const taskState = await native(page, 'calendar');
    const task = taskState.items.find(row => row.kind === 'task' && row.title === '确认场地');
    const change = {id:task.id, revision:taskState.taskRevision, start:'2026-12-15', end:'2026-12-16',
      tentative:true, assigneeId:taskState.participants[0].id};
    await native(page, 'scheduleEvent', {...change, assigneeId:'invalid-member'}, 409);
    await native(page, 'scheduleEvent', {...change, end:'2026-12-17'}, 412);
    await native(page, 'scheduleEvent', change);
    await native(page, 'scheduleEvent', change, 409);
    const scheduled = (await native(page,'calendar')).items.find(row => row.id === task.id);
    assert.equal(scheduled.date, change.start);
    assert.equal(scheduled.end, change.end);
    assert.equal(scheduled.assigneeId, change.assigneeId);
    assert.equal(scheduled.tentative, true);
    const life = await native(page,'lifecycle',{id:project.id});
    const node = life.items.find(item=>item.id===task.id);
    assert.ok(life.canWrite && node.editable && node.tentative && node.ref);
    const completion = {id:node.ref, projectId:project.id, revision:life.taskRevision, done:true,
      actualDate:change.end, requestId:crypto.randomUUID(), confirmed:true};
    await native(page,'taskCompletion',{...completion, confirmed:false},400);
    await native(page,'taskCompletion',completion);
    await native(page,'taskCompletion',completion,409);
    const completedLife = await native(page,'lifecycle',{id:project.id});
    assert.ok(completedLife.items.some(item=>item.ref===node.ref && item.done && !item.editable));
    await native(page,'taskCompletion',{...completion, revision:completedLife.taskRevision,
      done:false, actualDate:'', requestId:crypto.randomUUID()});
    const editing = await native(page,'lifecycle',{id:project.id});
    const taskEdit = {projectId:project.id, revision:editing.taskRevision, id:node.ref, phase:'shoot', title:'确认主拍场地',
      location:'一号厅', requestId:randomUUID(), start:change.start, end:change.end};
    await native(page,'saveTask',{...taskEdit,start:'2026-02-30'},400);
    await native(page,'saveTask',{...taskEdit,id:'missing'},409);
    await native(page,'saveTask',taskEdit);
    await native(page,'saveTask',taskEdit,409);
    const taskUpdated = (await native(page,'lifecycle',{id:project.id})).items.find(item=>item.ref===node.ref);
    assert.equal(taskUpdated.title,taskEdit.title);
    assert.equal(taskUpdated.location,taskEdit.location);
    assert.ok(taskUpdated.tentative && taskUpdated.assigneeId===change.assigneeId);
    const tax = await api('mobile/tax-reminders');
    assert.ok(!(await native(page, 'tax', { month: tax.month })).metrics.some(m => m.label === '待确认进项税额'));
    await api('mobile/tax-reminders', { action: 'configure', revision: tax.revision, profile: {
      vatType: 'general', vatCycle: 'month', citCycle: 'quarter', pit: true, stamp: false, ad: false, leadDays: 7
    } });
    const due = await native(page, 'tax', { month });
    assert.ok((await native(page, 'tax', { month: tax.month })).metrics.some(m => m.label === '待确认进项税额'));
    assert.equal(due.canWrite, true);
    const mark = { id: due.items[0].id, done: true, month, revision: due.revision };
    await native(page, 'markTax', mark);
    await native(page, 'markTax', mark, 409);
    const marked = await native(page, 'tax', { month });
    assert.ok(marked.items.find(row => row.id === mark.id).done);
    assert.ok((await native(page, 'calendar')).items.some(row => row.ref === mark.id && row.done));
    await native(page, 'markTax', { ...mark, revision: marked.revision, done: false });
    assert.equal((await api('mobile/tax-reminders')).events.find(row => row.id === mark.id).done, false);
    const original = await native(page, 'tax', { month });
    assert.equal(original.taxCalendar.enabled, true);
    assert.equal(original.taxCalendar.configured, true);
    assert.equal(original.taxCalendar.options.length, 9);
    const select = { month, revision: original.revision, enabled: true, kinds: ['vat'] };
    await native(page, 'taxCalendar', { ...select, kinds: [] }, 400);
    await native(page, 'taxCalendar', { ...select, kinds: ['vat', 'vat'] }, 400);
    await native(page, 'taxCalendar', select);
    await native(page, 'taxCalendar', select, 409);
    const filtered = await native(page, 'tax', { month });
    assert.deepEqual(filtered.taxCalendar.kinds, ['vat']);
    const shown = (await native(page, 'calendar')).items.filter(row => row.kind === 'tax');
    assert.ok(shown.length > 0 && shown.every(row => row.ref.startsWith('vat-')));
    const inbox = (await native(page, 'overview', { month })).items.filter(row => row.kind === 'tax');
    assert.ok(inbox.every(item => item.ref.startsWith('vat-') && item.status.includes('税务') && item.date));
    await native(page, 'taxCalendar', { ...select, enabled: false, revision: filtered.revision });
    const disabled = await native(page, 'tax', { month });
    assert.equal(disabled.taxCalendar.enabled, false);
    assert.deepEqual(disabled.taxCalendar.kinds, ['vat']);
    assert.ok(disabled.items.some(row => row.id === mark.id));
    assert.ok(!(await native(page, 'calendar')).items.some(row => row.kind === 'tax'));
    assert.ok(!(await native(page, 'overview', { month })).items.some(row => row.kind === 'tax'));
    await native(page, 'taxCalendar', { ...select, revision: disabled.revision });
    assert.ok((await native(page, 'calendar')).items.some(row => row.kind === 'tax'));
    assert.ok(reads.includes('/ledger/api/opc/pitches'));
    assert.ok(reads.every(route => ['/ledger/api/calendar/personal', '/ledger/api/calendar/task',
      '/ledger/api/opc/pitches', '/ledger/api/projects/command', '/ledger/api/crm',
      '/ledger/api/mobile/tax-reminders'].includes(route)));
  });

  await t.test('native project forms keep hidden fields, allocate codes once and scope contract lists', async () => {
    const first = await native(page, 'projectForm', {id:''});
    assert.ok(first.projectForm.contacts.some(c => c.id === contact.id && c.name === contact.name));
    assert.equal(first.projectForm.code, '');
    const draft = {id:'', revision:first.revision, requestId:randomUUID(), name:'合成产品手册设计',
      contactId:contact.id, contract:'6300.08', budget:'1500.50', rate:'6', status:'已归档', code:'P9999'};
    for (const change of [{name:'  '},{contactId:'missing'},{contract:'63.999'},{budget:'-1'},{rate:'101'}])
      await native(page, 'saveProject', {...draft,...change}, 400);
    const saved = await native(page, 'saveProject', draft);
    await native(page, 'saveProject', draft, 409);
    const actual = (await api('data')).records.filter(r => r.name === draft.name);
    assert.equal(actual.length, 1);
    assert.equal(actual[0].id, saved.projectId);
    assert.match(actual[0].code,/^P[0-9]+$/);
    assert.notEqual(actual[0].code, draft.code);
    assert.equal(actual[0].status, '制作中');
    assert.equal(Number(actual[0].contract), 6300.08);
    const empty = await native(page,'lifecycle',{id:saved.projectId});
    assert.ok(empty.canWrite);
    const addTask = {id:'',projectId:saved.projectId,title:'排版与校对',location:'',start:'2026-12-15',end:'',
      requestId:randomUUID(),revision:empty.taskRevision,phase:'custom'};
    await native(page,'saveTask',addTask,412);
    await native(page,'saveTask',{...addTask,start:''});
    const after = await native(page,'lifecycle',{id:saved.projectId});
    assert.ok(after.items.some(r => r.title===addTask.title && r.date===''));
    const linked = await native(page, 'projectContracts', {id:project.id});
    assert.deepEqual(linked.items.map(r => r.id),[contract.id]);
    assert.deepEqual((await native(page, 'projectContracts', {id:saved.projectId})).items, []);
    await native(page, 'projectContracts', {id:''}, 400);
    await native(page, 'projectContracts', {id:contact.id}, 404);
    const hidden = {...actual[0], note:'仅在工作台显示'};
    await api('data', {revision:after.taskRevision, ops:[{action:'save', record:hidden}]});
    const edit = await native(page, 'projectForm', {id:saved.projectId});
    assert.equal(edit.projectForm.note, undefined);
    assert.equal(edit.projectForm.contract, draft.contract);
    const changes = {...draft,id:saved.projectId,revision:edit.revision,requestId:randomUUID(),
      name:'合成手册排版',note:'未允许修改备注'};
    await native(page, 'saveProject', {...changes,contract:''}, 400);
    await native(page, 'saveProject', changes);
    await native(page, 'saveProject', {...changes,name:'过期修改'}, 409);
    const changed = (await api('data')).records.find(r => r.id === saved.projectId);
    assert.deepEqual(changed, {...hidden,name:changes.name});
  });

  await t.test('private lead materials travel through the session and only confirmed follow-ups append a timeline entry',async()=>{
    const active=await native(page,'leads');
    assert.ok(active.canIntake&&active.categories.length);
    const lead=active.items.find(x=>x.title==='电话询价「访谈」');
    const status=await native(page,'leadIntake',{action:'status'});
    assert.equal(status.intake.intakeVersion,2);
    const text='客户：示例客户\n联系人：小顾\n微信号：sample_studio\n项目：电话询价「访谈」\n阶段：已提交\n下一步：确认样张\n下次联系：2027-02-21';
    const upload={action:'upload',confirmed:true,name:'样张.txt',content:Buffer.from(text).toString('base64')};
    await native(page,'leadIntake',{...upload,confirmed:false},409);
    await native(page,'leadIntake',{...upload,name:'未知.exe'},400);
    const file=(await native(page,'leadIntake',{...upload,chunked:true})).intake.file;
    assert.equal(file.name,upload.name);
    assert.equal((await native(page,'leadIntake',{action:'documentText',id:file.id})).text,text);
    await native(page,'leadIntake',{action:'documentText',id:'bad-id'},400);
    assert.equal((await native(page,'leadIntake',{action:'preview',id:file.id,size:file.size,offset:0})).base64,upload.content);
    const request={action:'recognize',materialIds:[file.id],text:'',allowAI:false};
    await native(page,'leadIntake',request,409);
    const {intake}=await native(page,'leadIntake',{...request,confirmed:true});
    assert.equal(intake.draft.contact,'sample_studio');
    assert.equal(intake.matches[0].id,lead.id);
    assert.equal(intake.follow.followUpDate,'2027-02-21');
    assert.equal(intake.revision,active.revision);
    const touch={...intake.follow,kind:'touch_lead',id:lead.id,materialIds:request.materialIds,
      person:intake.draft.person,contact:intake.draft.contact,requestId:randomUUID(),revision:active.revision};
    await native(page,'leadChange',touch);
    const state=await native(page,'leadDetail',{id:lead.id});
    assert.equal(state.lead.contact,'sample_studio');
    assert.equal(state.lead.history[0].materials[0].id,file.id);
    assert.equal(state.lead.materials.length,0);
    assert.ok(state.lead.timeline.some(row=>row.materials?.[0].name===upload.name));
    await native(page,'leadChange',{...touch,revision:state.revision},409);
    const lost=await native(page,'leadIntake',{action:'recognize',confirmed:true,allowAI:false,materialIds:[],text:'客户：无关客户\n下次联系：2027-02-30'});
    assert.equal(lost.intake.follow.followUpDate,'');
    assert.equal(lost.intake.matches.length,0);
  });

  await t.test('restricted sales, unknown actions, canceled jobs, sign-out and pending forms fail safely', async () => {
    const reader = credentials('calendar-reader');
    const invite = await api('accounts', { action: 'invite', username: reader.username,
      displayName: '只读排期', roles: ['admin'], clientIds: [], supplierIds: [], overrides: { 'project.write': 'deny' } });
    authCookie(await studio.request('/ledger/auth/activate', { body: { token: invite.activationToken, password: reader.password } }));
    const viewer = await signedIn(studio, phone, reader);
    const readOnly = await native(viewer.page, 'calendar');
    assert.equal(readOnly.canWrite, false);
    assert.equal(readOnly.cacheScope,'');
    assert.equal((await native(viewer.page,'cacheIdentity')).cacheScope,'');
    await native(viewer.page, 'createEvent', { revision: readOnly.revision, title: '无权排期' }, 403);
    assert.ok(readOnly.items.every(row => !row.editable));
    assert.equal(readOnly.participants, undefined);
    await native(viewer.page, 'scheduleEvent', {revision:1}, 403);
    await native(viewer.page, 'saveTask', {revision:1}, 403);
    await native(viewer.page, 'changeEvent', {revision:readOnly.revision, remove:true, confirmed:true}, 403);
    await viewer.context.close();
    const sales = credentials('native-sales');
    const invitation = await api('accounts', { action: 'invite', username: sales.username,
      displayName: '测试销售', roles: ['sales'], clientIds: [], supplierIds: [], overrides: {} });
    authCookie(await studio.request('/ledger/auth/activate', { body: { token: invitation.activationToken, password: sales.password } }));
    const other = await signedIn(studio, phone, sales);
    const restricted=await native(other.page, 'overview', { month });
    assert.deepEqual(restricted.metrics, []);
    assert.equal(restricted.canAsk,false);
    assert.equal(restricted.agenda,undefined);
    assert.equal(restricted.recentEntries,undefined);
    await native(other.page, 'network', {}, 403);
    await native(other.page,'networkAction',{route:'state'},403);
    await native(other.page,'pitches',{kind:'list',audience:'local'},403);
    await native(other.page,'pitchMembers',{},403);
    await native(other.page, 'joinNetwork', {confirmed:true}, 403);
    await native(other.page, 'contactReport', {id:contact.id}, 403);
    await native(other.page, 'companyDossier', {id:contact.id}, 403);
    await native(other.page,'contractReview',{action:'status'},403);
    assert.equal((await native(other.page,'leads')).canIntake,false);
    await native(other.page,'leadIntake',{action:'status'},403);
    await native(other.page,'leadIntake',{action:'preview',id:randomUUID(),size:123,offset:0},403);
    await native(other.page,'leadIntake',{action:'documentText',id:randomUUID()},403);
    await native(other.page,'leadIntake',{action:'recognize',confirmed:true,allowAI:false,text:'无权限',materialIds:[]},403);
    assert.notEqual(restricted.accountKey,(await native(page,'overview',{month})).accountKey);
    await native(other.page,'brief',{},403);
    await native(other.page,'projectForm',{id:project.id},403);
    await native(other.page,'saveProject',{id:project.id,revision:0},403);
    await native(other.page,'projectContracts',{id:project.id},403);
    await native(other.page,'projectAction',{operation:'contracts',id:project.id},403);
    assert.equal((await native(other.page, 'leads')).items.length, 0);
    for (const action of ['entries', 'tax', 'contracts', 'reimbursements', 'drive', 'calendar']) {
      await native(other.page, action, { month }, 403);
    }
    await native(other.page, 'taxCalendar', { month, revision: 0, enabled: false, kinds: [] }, 403);
    await native(other.page, 'markTax', { month, revision: 0, id: 'unknown', done: true }, 403);
    assert.equal(await page.evaluate(() => {
      const id = crypto.randomUUID();
      const bridge = window.BiinMobile;
      if (bridge.request(id, 'analyze', {}) || bridge.request(id, '../api/data', {})) return false;
      if (!bridge.request(id, 'projects', {}) || bridge.request(id, 'projects', {})) return false;
      bridge.cancel(id);
      return bridge.take(id) === '';
    }), true);
    await open(page, 'quick-entry');
    await native(page, 'createEvent', { title: '禁止覆盖草稿', revision: 1 }, 409);
    await other.context.clearCookies();
    await native(other.page, 'leads', {}, 401);
    await native(other.page, 'cacheIdentity', {}, 401);
    assert.deepEqual(errors, []);
  });
});

test('native project actions keep the right project and drafts without posting', {timeout:65000}, async t=>{
  const studio=await startStudio(t);
  const owner=credentials('project-owner');
  const cookie=await setupOwner(studio,owner,'春晓测试工作室');
  const api=(route,body)=>studio.json('/ledger/api/'+route,{cookie,body});
  const phone={width:390,height:844};
  const rows=['甲','乙'].flatMap((name,i)=>[
    {id:'c'+i,kind:'contact',name:name+'方客户',role:'客户'},
    {id:'p'+i,kind:'project',name:name+'方短片',code:'P-02'+i,status:'制作中',contactId:'c'+i,rate:6,budget:7400,contract:18000.12},
    {id:'ct'+i,kind:'contract',name:name+'方合同',projectId:'p'+i,code:'HT-02'+i,status:'已签署',
      signDate:'2026-12-02',contactId:'c'+i,role:'乙方',amount:18000.12,rate:6,milestones:[]}
  ]);
  await api('data',{revision:(await api('data')).revision,ops:rows.map(record=>({action:'save',record}))});
  const revision=(await api('data')).revision;
  const {page,errors}=await signedIn(studio,phone,owner);
  await page.locator('.bw-home').waitFor();
  const op=(operation,id='p1',status=200)=>native(page,'projectAction',{operation,id},status);
  const close=()=>page.getByRole('button',{name:'关闭录入窗口'}).click();
  const fields=page.locator('.drawer-overlay,.modal-overlay');
  const selected=()=>fields.locator('select').evaluateAll(xs=>xs.map(x=>x.value));
  assert.equal((await native(page,'projects')).canCreate,true);
  const detail=await native(page,'project',{id:'p0'});
  for(const field of ['canEdit','canRecord','canContracts','canLifecycle'])assert.equal(detail[field],true,field);
  assert.match((await native(page,'guide',{topic:'project'})).summary,/全周期/);
  await native(page,'guide',{topic:'project',extra:'ignored'},400);
  await native(page,'guide',{topic:'entry',generate:true},403);
  await op('delete','p1',400);
  await native(page,'projectAction',{operation:'entry',id:'p1',amount:123},400);
  await op('entry');
  const values=await selected();
  assert.ok(values.includes('p1')&&values.includes('c1'),JSON.stringify(values));
  await op('create','',409);
  await close();
  await op('edit');
  await fields.locator('input[value="乙方短片"]').waitFor();
  await close();
  await op('create','');
  await page.getByRole('button',{name:'关闭录入窗口'}).waitFor();
  assert.equal(await fields.locator('input[value="乙方短片"]').count(),0);
  await close();
  for(const id of ['p0','p1','p1']){
    await op('contracts',id);
    await page.waitForFunction(id=>document.querySelector('[aria-label="按项目筛选合同"]')?.value===id,id);
    await page.locator('.contract-table').getByText(id==='p0'?'甲方合同':'乙方合同',{exact:true}).first().waitFor();
    await page.locator('[aria-label="按项目筛选合同"]').selectOption('');
    await page.locator('[aria-label="搜索合同"]').fill('上一个项目的筛选');
  }
  await op('lifecycle');
  await page.locator('.lc-workspace').waitFor();
  await op('entry','p1',409);
  await page.getByRole('button',{name:'返回项目',exact:true}).click();
  await open(page,'ai-settings');
  const field=page.locator('#wa34-api');
  await field.fill('synthetic-unsent');
  await field.blur();
  await op('entry','p1',409);
  assert.equal(await field.inputValue(),'synthetic-unsent');
  assert.equal((await api('data')).revision,revision);
  assert.deepEqual(errors,[]);
  const member=credentials('project-reader');
  const invite=await api('accounts',{action:'invite',username:member.username,displayName:'只读财务',roles:['admin'],
    clientIds:[],supplierIds:[],overrides:{'finance.write':'deny'}});
  authCookie(await studio.request('/ledger/auth/activate',{body:{token:invite.activationToken,password:member.password}}));
  const reader=await signedIn(studio,phone,member);
  assert.equal((await native(reader.page,'projects')).canCreate,false);
  const limited=await native(reader.page,'project',{id:'p0'});
  assert.equal(limited.canEdit,false);
  assert.equal(limited.canRecord,false);
  for(const operation of ['create','edit','entry'])await native(reader.page,'projectAction',{operation,id:'p0'},403);
  await native(reader.page,'guide',{topic:'project',generate:true},403);
  assert.deepEqual(reader.errors,[]);
  await reader.context.close();
});

test('native pitch across three studios keeps private leads local and separates service fees from shared loss', {timeout:70000}, async t => {
  async function participant(name, network) {
    const studio = await startStudio(t, network);
    const user = credentials('owner-mobile');
    const cookie = await setupOwner(studio, user, name);
    const api = (path, body) => studio.json('/ledger/api/' + path, { body, cookie });
    const {me} = await api('opc/join', { name, invitation:studio.invite() });
    const {page,context} = await signedIn(studio,{width:375,height:812},user);
    t.after(() => context.close());
    const pitch = async args => (await native(page,'pitches',{audience:'network', ...args})).pitch;
    return {studio,api,page,pitch,code:me.code};
  }
  const a = await participant('合成主创');
  const b = await participant('合成伙伴甲', a.studio);
  const c = await participant('合成伙伴乙', a.studio);
  const list = await native(a.page,'leads');
  await native(a.page,'createLead',{title:'内部客户专用代称',company:'测试客户',notes:'私有报价资料',
    requestId:randomUUID(),followUpDate:'2027-01-02',revision:list.revision});
  const leadId = (await native(a.page,'leads')).items[0].id;
  const command = {kind:'create',leadId,expectedCode:a.code,requestId:randomUUID(),
    values:{title:'主视觉公开提案',people:b.code+' 10\n'+c.code+' 30',budgetCents:'10000',confirmed:'true',loss:'shared'}};
  let {item} = await a.pitch(command);
  assert.equal((await a.pitch(command)).item.id,item.id);
  const invited = await b.pitch({kind:'detail',id:item.id});
  assert.doesNotMatch(JSON.stringify(invited),/内部客户专用代称|私有报价资料/);
  assert.equal(invited.item.source,'');
  assert.deepEqual(invited.item.rounds[0].caps,[600000,100000,300000]);
  const step = async (user,kind,values={},extra={}) => {
    const options = {kind,expectedCode:user.code,requestId:randomUUID(),id:item.id,version:item.version,values,...extra};
    item = (await user.pitch(options)).item;
  };
  await step(b,'approveTerms',{confirmed:'true'});
  await step(c,'approveTerms',{confirmed:'true'});
  await step(a,'task',{label:'策划提案',scope:'交付方案',vendor:'外部策划',fee:'8000'},{type:'vendor'});
  const first = item.tasks[0].id;
  await step(a,'task',{label:'演示短片',scope:'交付试片',vendor:c.code,fee:'2000'},{type:'member'});
  const second = item.tasks[1].id;
  await step(c,'accept',{},{task:second});
  await step(a,'deliver',{note:'已收到方案'},{task:first});
  await step(a,'approve',{note:'已验收'},{task:first});
  await step(c,'deliver',{note:'演示短片初版'},{task:second});
  await step(a,'approve',{note:'验收通过'},{task:second});
  await step(a,'stage',{stage:'lost',note:'客户已确认未中选'});
  assert.equal(item.stage,'lost');
  assert.deepEqual(item.people.map(x=>x.share),[600000,100000,300000]);
  const member = (await c.pitch({kind:'detail',id:item.id})).item;
  assert.equal(member.mine.service,200000);
  assert.equal(member.mine.due,300000);
  for (const studio of [a,b,c]) assert.ok(!(await studio.api('data')).records.some(row=>row.kind==='entry'));
});
