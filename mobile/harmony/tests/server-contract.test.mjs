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
import { issueFirstOwner } from '../../../tests/first-owner-fixture.cjs';
import ts from 'typescript';

const repository = fileURLToPath(new URL('../../../', import.meta.url));
const hostname = 'harmony-fixture.example.test';
const origin = 'https://' + hostname;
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

  const { CloudClient, addonForms, scheduleForms } = loadNativeModules(nativeNetworkKit(edgePort, ca));
  const api = new CloudClient(origin);
  const nativeSession = await api.login(owner.username, owner.password);
  assert.equal(nativeSession.origin, origin);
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
    const material = new FormData();
    material.set('text', '客户：示例松茂饮品\n联系人：陈制片\n邮箱：producer@example.test\n项目名称：松茂品牌新品短片\n需求：品牌 TVC 主片和竖版\n预算：12 万元\n来源：微信');
    material.set('allowAI', 'false');
    const recognized = await json('/ledger/api/leads/recognize', { cookie: nativeSession.cookie, body: material });
    assert.equal(recognized.source, '本地');
    assert.equal(recognized.draft.expectedCents, 12_000_000);
    assert.equal(recognized.draft.categoryId, 'tvc');
    assert.equal((await api.leads()).revision, before.revision);
    assert.equal((await readOpc()).leads.length, before.leads.length);

    const draft = { ...recognized.draft, followUpDate: '2027-01-18' };
    const requestId = randomUUID();
    const saved = await api.saveLead(before.revision, draft, requestId);
    const firstRead = await readOpc();
    assert.equal(firstRead.leads.find(row => row.id === saved.id).title, draft.title);
    assert.ok(!(await api.page('')).records.some(row => row.name === draft.company));
    await assert.rejects(api.saveLead(firstRead.revision, draft, requestId), { status: 409 });
    assert.equal((await readOpc()).revision, firstRead.revision);

    const note = '已确认主片 30 秒，等待竖版参数';
    const followed = await api.touchLead(firstRead.revision, saved.id, note, '2027-01-19');
    await assert.rejects(api.touchLead(firstRead.revision, saved.id, '旧页面重复沟通', '2027-01-20'), { status: 409 });
    const liveLead = (await api.leads()).leads.find(row => row.id === saved.id);
    assert.equal(liveLead.followUpDate, '2027-01-19');
    assert.deepEqual(liveLead.history.map(row => row.note), [note]);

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

    const staff = new CloudClient(origin);
    const staffSession = await staff.login(username, password);
    assert.equal(staffSession.isWorkspaceOwner, false);
    assert.equal(staffSession.offlineAllowed, false);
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

  const nativeCookie = nativeSession.cookie;
  await api.logout();
  await assert.rejects(api.page(''), { status: 401 });
  assert.equal((await exchange('/ledger/auth/me', { cookie: nativeCookie })).status, 401);
  assert.equal((await exchange('/ledger/auth/me', { cookie: ownerCookie })).status, 200);
});
