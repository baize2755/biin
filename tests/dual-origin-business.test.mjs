import {freeTestStudio} from './free-services-fixture.mjs';
// Real loopback HTTP, synthetic studios and local provider doubles. The two
// origins are selected by the same Host and HTTPS headers as the proxy.
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { permitted } from '../deploy/cloud/front.mjs';
import { signRecord, validateRecord } from '../lib/update-format.mjs';
import { hubServer, openHub } from '../network/hub.mjs';
import { digest, readInvite, signedBytes } from '../network/protocol.mjs';

const old = 'https://members.example.test';
const main = old + ':9443';
const other = origin => origin === main ? old : main;
const secret = () => randomBytes(32).toString('hex');

async function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dual-business-'));
  const env = process.env;
  process.env = { ...env, BIIN_PUBLIC_ORIGIN_ALIASES: old, BAOYING_PRIVATE_ADMIN: '1', BAOYING_PORT: '8790' };
  delete process.env.BAOYING_ADMIN_ORIGIN;
  const qccKey = secret(), qccSecret = secret(), aiKey = secret(), calls = [];
  const hub = openHub(dir, {
    origin: main,
    query: async input => {
      assert.equal(input.key, qccKey);
      assert.equal(input.secret, qccSecret);
      calls.push('qcc');
      return { scene: input.scene, companies: [{ name: input.keyword }] };
    },
    chat: async input => {
      assert.equal(input.key, aiKey);
      calls.push('doubao');
      return { text: '收到测试请求' };
    }
  });
  const server = hubServer(hub).listen(0, '127.0.0.1');
  t.after(async () => {
    process.env = env;
    await new Promise(done => server.close(done));
    hub.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await once(server, 'listening');
  async function send(origin, op, packet) {
    const headers = { host: new URL(origin).host, 'content-type': 'application/json',
      'x-forwarded-proto': 'https', 'x-real-ip': '192.0.2.5' };
    const route = '/v1/' + op;
    assert.equal(permitted({ headers, method: 'POST', url: route }, new URL(origin), true), 0);
    const req = http.request({ host: '127.0.0.1', port: server.address().port, path: route, method: 'POST', headers, agent: false });
    const response = once(req, 'response');
    req.end(JSON.stringify(packet));
    const [res] = await response;
    let raw = '';
    for await (const part of res) raw += part;
    return { status: res.statusCode, body: JSON.parse(raw) };
  }
  function studio(origin) {
    const keys = generateKeyPairSync('ed25519');
    const publicKey = keys.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
    return async (op, data = {}, expected = 200) => {
      const packet = { data, publicKey, nonce: secret(), time: Date.now() };
      packet.signature = sign(null, signedBytes(origin, op, packet), keys.privateKey).toString('base64url');
      // Reject the other port before consuming the invitation, nonce or quota.
      assert.equal((await send(other(origin), op, packet)).status, 401, op + ' wrong origin');
      const { status, body } = await send(origin, op, packet);
      assert.equal(status, expected, op + ' ' + (body.error || ''));
      return body;
    };
  }
  const admin = data => hub.providers.admin(data, 'test-owner');
  admin({ action: 'save', provider: 'qcc', key: qccKey, secret: qccSecret });
  admin({ action: 'save', provider: 'doubao', key: aiKey });
  return { dir, hub, studio, admin, calls };
}

for (const origin of [old, main]) {
  test('同域跨端口业务互通与签名隔离 · 发起方 ' + (origin === old ? 443 : 9443), async t => {
    const { dir, hub, studio, admin, calls } = await fixture(t);
    const buyer = studio(origin), supplier = studio(other(origin)), outsider = studio(origin);
    const join = (who, name, url) => who('join', { name, ticket: readInvite(url).ticket });
    const a = (await join(buyer, '发起工作室', hub.invite({ admin: true }))).me;
    const invite = await buyer('invite');
    assert.equal(readInvite(invite.invitation).origin, main);
    const b = (await join(supplier, '接单工作室', invite.invitation)).me;
    await join(outsider, '无关工作室', hub.invite());

    const services = [{ id: 'cam', name: '摄影', unit: '天', group: '制作', priceCents: 100000 }];
    const profile = (await supplier('profile', { ...b, available: true, services })).me;
    assert.equal((await buyer('state')).members.find(m => m.code === b.code).services[0].priceCents, 100000);
    const order = { to: b.code, title: '广告片', scope: '交付样片', lines: [{ id: 'cam', qty: 1 }], amountCents: 100000,
      due: '2029-03-01', payDue: '2029-03-05', profileVersion: profile.version, requestId: randomUUID(),
      projectView: { name: '对外项目', timeline: null, allowCost: true } };
    let [current] = (await buyer('order', order)).orders;
    const id = current.id;
    const action = async (who, name, extra) => {
      const data = { id, action: name, version: current.version, requestId: randomUUID(), ...extra };
      current = (await who('action', data)).orders[0];
    };
    await action(supplier, 'accept');
    const requestId = randomUUID(), base64 = Buffer.from('合成报价单').toString('base64');
    current = (await supplier('cost', { id, version: current.version, requestId, confirmed: true, mode: 'included',
      rows: [{ name: '租赁', amountCents: 5500 }], totalCents: 5500, source: { name: '报价.txt', base64 }, shareOriginal: true })).orders[0];
    assert.equal((await buyer('costFile', { id, requestId })).base64, base64);
    await outsider('costFile', { id, requestId }, 404);
    await action(buyer, 'costApprove', { totalCents: 5500 });

    const book = result => result.books.find(item => item.id === id);
    const settings = book(await buyer('finance', { action: 'list' }));
    const limit = book(await buyer('finance', { action: 'settings', id, version: settings.version,
      requestId: randomUUID(), categories: '交通', limitCents: 1000 }));
    const file = { name: '费用凭证.pdf', content: Buffer.from('%PDF-1.4\nfixture\n%%EOF').toString('base64') };
    const claim = book(await supplier('finance', { action: 'submit', id, version: limit.version,
      requestId: randomUUID(), kind: 'claim', title: '交通', reason: '取景', supplier: '交通公司', ref: '测试单号',
      amountCents: 800, evidence: '测试凭证', file }));
    const lineId = claim.lines[0].id;
    assert.deepEqual(await buyer('finance', { id, action: 'file', lineId }), file);
    await outsider('finance', { id, action: 'file', lineId }, 404);
    const reviewed = book(await buyer('finance', { id, action: 'review', decision: 'approve', lineId,
      version: claim.version, requestId: randomUUID() }));
    assert.equal(reviewed.lines[0].state, 'approved');
    await action(supplier, 'deliver', { url: 'https://files.example.test/delivery' });
    await action(buyer, 'approve');
    await action(buyer, 'pay', { amountCents: 100000, ref: '模拟支付' });
    await action(supplier, 'receipt');
    assert.equal(current.status, 'settled');
    assert.deepEqual((await outsider('state')).orders, []);

    const [proposal] = (await buyer('partnerships', { action: 'create', requestId: randomUUID(), projectId: 'project',
      invitees: [b.code], title: '合拍', poolBps: 2000, revenueCents: 200000, budgetCents: 100000, riskAccepted: true })).items;
    const [pact] = (await supplier('partnerships', { action: 'claim', id: proposal.id, version: proposal.version,
      bps: 2000, requestId: randomUUID(), riskAccepted: true })).items;
    assert.equal(pact.status, 'active');
    assert.deepEqual((await outsider('partnerships', { action: 'list' })).items, []);

    freeTestStudio(hub,a.code);
    admin({ action: 'grant', code: a.code, qcc: 1, doubao: 1, scenes: ['search'], revision: 0 });
    const lookup = { action: 'use', provider: 'qcc', input: { scene: 'search', keyword: '测试企业', confirmed: true } };
    const prompt = { action: 'use', provider: 'doubao', input: { messages: [{ role: 'user', content: '测试' }] } };
    await supplier('providers', lookup, 403);
    await supplier('providers', prompt, 403);
    assert.equal((await buyer('providers', lookup)).companies[0].name, '测试企业');
    assert.equal((await buyer('providers', prompt)).text, '收到测试请求');
    const { grants } = await buyer('providers', { action: 'grants' });
    assert.equal(grants.usedQcc, 1);
    assert.equal(grants.usedDoubao, 1);
    await buyer('providers', prompt, 429);
    assert.deepEqual(calls, ['qcc', 'doubao']);

    const folder = path.join(dir, 'releases'), bytes = Buffer.from('synthetic');
    fs.mkdirSync(folder);
    const { privateKey } = generateKeyPairSync('ed25519');
    fs.writeFileSync(path.join(folder, 'release-signing.pem'), privateKey.export({ type: 'pkcs8', format: 'pem' }));
    const row = signRecord({ origin: main, id: randomUUID(), platform: 'android', name: 'demo.apk', version: '1.0.0',
      notes: '测试版本', at: new Date().toISOString(), size: bytes.length, sha256: digest(bytes), url: '' }, privateKey);
    fs.writeFileSync(path.join(folder, row.id), bytes);
    fs.writeFileSync(path.join(folder, 'catalog.json'), JSON.stringify([row]));
    const list = await buyer('releases/list', { catalog: 2 });
    validateRecord(list.items[0], list.publicKey, origin);
    const download = await buyer('releases/file', { id: row.id, offset: 0 });
    assert.deepEqual(Buffer.from(download.base64, 'base64'), bytes);
    assert.equal((await buyer('disconnect', { confirm: true })).connected, false);
    await buyer('providers', { action: 'grants' }, 401);
    await buyer('releases/list', {}, 401);
    await buyer('state', {}, 401);
  });
}
