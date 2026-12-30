import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync, randomBytes, sign, X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright';
import { createEdge } from '../deploy/cloud/front.mjs';
import { hubServer, openHub } from '../network/hub.mjs';
import { readInvite, signedBytes } from '../network/protocol.mjs';

const loopback = '127.0.0.1';
const adminHost = 'ops.biin.test';
const networkHost = 'network.biin.test';
const foreignHost = 'other.biin.test';
const username = 'qa-hub-owner';
const password = 'BIIN-Browser-Test-4861';

async function listen(server, port = 0) {
    server.listen(port, loopback);
    await once(server, 'listening');
    return server.address().port;
}

async function close(server) {
    if (!server?.listening) return;
    server.closeAllConnections?.();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}

function withHubEnv(env, start) {
    const prior = Object.fromEntries(Object.keys(env).map(name => [name, process.env[name]]));
    Object.assign(process.env, env);
    try {
        return start();
    } finally {
        for (const [name, value] of Object.entries(prior)) {
            if (value === undefined) delete process.env[name];
            else process.env[name] = value;
        }
    }
}

function httpsStatus(port, ca, name, route, { host = name, origin, method = 'GET', json } = {}) {
    return new Promise((resolve, reject) => {
        const payload = json === undefined ? undefined : JSON.stringify(json);
        const req = https.request({
            host: loopback,
            servername: name,
            port,
            path: route,
            ca,
            agent: false,
            method,
            signal: AbortSignal.timeout(5000),
            headers: {
                Host: host + ':' + port,
                ...(origin ? { Origin: origin } : {}),
                ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
            },
        }, res => {
            res.on('error', reject);
            const chunks = [];
            res.on('data', chunk => chunks.push(chunk));
            res.on('end', () => resolve({ status: res.statusCode, location: res.headers.location, body: Buffer.concat(chunks).toString('utf8') }));
        });
        req.on('error', reject);
        req.end(payload);
    });
}

function controlSession(page) {
    return page.evaluate(async () => (await fetch('/admin/session')).json());
}

function adminStateStatus(page) {
    return page.evaluate(async () => (await fetch('/admin/state')).status);
}

test('Chromium · 柏应中台 HTTPS 私密开通、刷新、退出和再次登录，协作域不提供管理入口', { timeout: 60000 }, async t => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'biin-hub-browser-'));
    let edge, upstream, hub, browser;
    t.after(async () => {
        try {
            await browser?.close();
            await Promise.all([close(edge), close(upstream)]);
            hub?.close();
        } finally {
            fs.rmSync(directory, { recursive: true, force: true });
        }
    });

    const generated = spawnSync('openssl', [
        'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes',
        '-days', '2', '-subj', '/CN=' + adminHost,
        '-addext', 'subjectAltName=' + [adminHost, networkHost, foreignHost].map(name => 'DNS:' + name).join(','),
        '-addext', 'basicConstraints=critical,CA:FALSE', '-addext', 'extendedKeyUsage=serverAuth',
        '-keyout', 'tls.key', '-out', 'tls.crt',
    ], { cwd: directory, stdio: 'ignore', windowsHide: true });
    assert.ifError(generated.error);
    assert.equal(generated.status, 0, 'OpenSSL must create the temporary certificate');
    const certificate = fs.readFileSync(path.join(directory, 'tls.crt'));
    const publicKey = new X509Certificate(certificate).publicKey.export({ type: 'spki', format: 'der' });
    const spki = createHash('sha256').update(publicKey).digest('base64');

    const reservation = net.createServer();
    const edgePort = await listen(reservation);
    await close(reservation);
    const adminOrigin = `https://${adminHost}:${edgePort}`;
    const networkOrigin = `https://${networkHost}:${edgePort}`;
    upstream = hubServer(new Proxy({}, { get: (_, name) => hub[name] }));
    const upstreamPort = await listen(upstream);
    const env = {
        BAOYING_ORIGIN: networkOrigin,
        BAOYING_ADMIN_ORIGIN: adminOrigin,
        BAOYING_PRIVATE_ADMIN: '1',
        BAOYING_PORT: String(upstreamPort),
    };
    hub = withHubEnv(env, () => openHub(path.join(directory, 'state'), { origin: networkOrigin }));
    const previousDirectory = process.cwd();
    try {
        process.chdir(directory);
        ({ server: edge } = createEdge({ ...env, BIIN_TLS_ROLE: 'hub', BIIN_UPSTREAM_PORT: String(upstreamPort) }));
    } finally {
        process.chdir(previousDirectory);
    }
    await listen(edge, edgePort);

    const inspect = (name, route, options) => httpsStatus(edgePort, certificate, name, route, options);
    const root = await inspect(adminHost, '/');
    assert.equal(root.status, 302);
    assert.equal(root.location, '/admin/');
    assert.equal((await inspect(networkHost, '/admin/')).status, 404);
    assert.equal((await inspect(networkHost, '/admin/setup/exchange', { method: 'POST', json: {} })).status, 404);
    assert.equal((await inspect(adminHost, '/v1/state', { method: 'POST', json: {} })).status, 404);
    assert.equal((await inspect(networkHost, '/admin/', { host: adminHost })).status, 421);
    assert.equal((await inspect(foreignHost, '/admin/')).status, 421);
    assert.equal((await inspect(adminHost, '/admin/setup/exchange', {
        method: 'POST', origin: networkOrigin, json: {},
    })).status, 403);
    async function partner(name) {
        const { publicKey, privateKey } = generateKeyPairSync('ed25519');
        const envelope = (op, data = {}) => {
            const request = {
                publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64url'),
                nonce: randomBytes(16).toString('base64url'), time: Date.now(), data,
            };
            return { ...request, signature: sign(null, signedBytes(networkOrigin, op, request), privateKey).toString('base64url') };
        };
        const invite = readInvite(hub.invite());
        assert.equal(invite.origin, networkOrigin);
        const result = await postSigned(networkHost, 'join', envelope('join', { ticket: invite.ticket, name }));
        assert.equal(result.status, 200);
        return { envelope, code: JSON.parse(result.body).me.code };
    }
    const postSigned = (host, op, json) => inspect(host, '/v1/' + op, { method: 'POST', json });
    const first = await partner('验收工作室甲'), second = await partner('验收工作室乙');
    assert.notEqual(first.code, second.code);
    for (const member of [first, second]) {
        const state = await postSigned(networkHost, 'state', member.envelope('state'));
        assert.equal(state.status, 200);
        assert.equal(JSON.parse(state.body).me.code, member.code);
        assert.equal((await postSigned(networkHost, 'invite', member.envelope('invite'))).status, 403);
    }
    // A properly signed request still belongs only on the signed API host.
    assert.equal((await postSigned(adminHost, 'state', first.envelope('state'))).status, 404);
    const listing = await postSigned(networkHost, 'releases/list', first.envelope('releases/list'));
    assert.equal(listing.status, 200);
    const profile = JSON.parse((await postSigned(networkHost, 'state', second.envelope('state'))).body).me;
    const supplier = await postSigned(networkHost, 'profile', second.envelope('profile', {
        ...profile, services: [{ id: 'film', name: '测试制作', unit: '项', group: '制作', priceCents: 100000 }],
    }));
    assert.equal(supplier.status, 200);
    const order = await postSigned(networkHost, 'order', first.envelope('order', {
        to: second.code, title: '隔离验收委托', scope: '仅合成资料', amountCents: 100000,
        lines: [{ id: 'film', qty: 1 }], profileVersion: JSON.parse(supplier.body).me.version,
        requestId: 'ac3ed80d-68d0-41c8-a369-038d2a7df117',
        due: '2027-02-01', payDue: '2027-03-01',
    }));
    assert.equal(order.status, 200);
    const { id, version } = JSON.parse(order.body).orders[0];
    const accepted = await postSigned(networkHost, 'action', second.envelope('action', {
        id, version, action: 'accept', requestId: 'c0f922e3-e320-4bf0-a10e-a8088838b373',
    }));
    assert.equal(accepted.status, 200);
    assert.equal(JSON.parse(accepted.body).orders[0].status, 'accepted');
    hub.revoke(second.code);
    assert.equal((await postSigned(networkHost, 'state', second.envelope('state'))).status, 401);
    assert.equal((await postSigned(networkHost, 'state', first.envelope('state'))).status, 200);

    const executablePath = process.env.BROWSER_EXECUTABLE || (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
    browser = await chromium.launch({
        headless: true,
        ...(executablePath ? { executablePath } : {}),
        args: [
            '--no-proxy-server',
            '--host-resolver-rules=MAP ' + adminHost + ' ' + loopback + ', MAP ' + networkHost + ' ' + loopback,
            '--ignore-certificate-errors-spki-list=' + spki,
        ],
    });
    const context = await browser.newContext();
    const page = await context.newPage();
    const button = name => page.getByRole('button', { name, exact: true });
    const heading = name => page.getByRole('heading', { name, exact: true });
    const field = name => page.getByLabel(name, { exact: true });
    const seen = [];
    page.on('request', request => seen.push(request));

    const panel = page.locator('#by-dialog');
    const help = async (name, draft, escape = false) => {
        const scope = await panel.isVisible() ? panel : page.locator('#console');
        const star = scope.getByRole('button', { name: '小星星操作提示' });
        const oldValue = draft && await draft.inputValue();
        if (draft) await draft.focus();
        const previous = seen.length;
        const box = await star.boundingBox();
        assert.ok(box?.width >= 44 && box.height >= 44);
        await star.click();
        const guide = page.getByRole('dialog', { name: name + ' · 操作提示', exact: true });
        await guide.waitFor({ timeout: 2500 });
        assert.ok(await guide.getByRole('heading', { name: '怎么做' }).isVisible());
        assert.ok(await guide.getByRole('heading', { name: '注意事项' }).isVisible());
        assert.equal(await guide.locator('button').count(), 1);
        const copy = await guide.innerText();
        if (oldValue) assert.ok(!copy.includes(oldValue), 'The local guide must not include any form data');
        assert.ok(await guide.evaluate(el => el.scrollWidth <= el.clientWidth &&
            document.documentElement.scrollWidth <= innerWidth), 'No horizontal overflow on ' + name);
        if (escape) await page.keyboard.press('Escape');
        else await guide.getByRole('button', { name: '关闭提示' }).click();
        await guide.waitFor({ state: 'detached' });
        if (draft) {
            assert.ok(await draft.inputValue() === oldValue, 'The draft must survive the hint');
            assert.ok(await draft.evaluate(el => document.activeElement === el), 'Focus returns to the draft');
        }
        assert.equal(seen.length, previous, 'Opening a local hint must not send requests');
        return copy;
    };

    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto(adminOrigin);
    await heading('开通柏应中台').waitFor();
    await field('管理员开通链接').waitFor();
    assert.ok(await button('验证开通链接').isVisible());
    await help('管理员开通链接');
    assert.equal(await adminStateStatus(page), 401);
    assert.equal((await context.cookies()).length, 0);

    const setupLink = new URL(hub.issueSetup());
    assert.equal(setupLink.origin, adminOrigin);
    assert.equal(setupLink.pathname, '/admin/');
    const token = new URLSearchParams(setupLink.hash.slice(1)).get('setup');
    assert.ok(token?.length === 43, 'The private setup URL contains a temporary token');
    await field('管理员开通链接').fill(networkOrigin + '/admin/' + setupLink.hash);
    await button('验证开通链接').click();
    await page.getByRole('alert').filter({ hasText: '请粘贴此柏应中台签发的完整管理员开通链接。' }).waitFor();
    assert.ok(!(await field('管理员开通链接').inputValue()), 'A rejected pasted link is cleared from the input');
    try {
        await page.goto(setupLink.href);
    } catch {
        throw Error('Chromium could not open the private setup URL');
    }
    await button('开通并登录').waitFor();
    assert.ok(!new URL(page.url()).hash, 'Successful exchange removes the fragment');
    const setupCookie = (await context.cookies()).find(cookie => cookie.name.startsWith('__Host-by_setup_'));
    assert.ok(setupCookie?.httpOnly && setupCookie.secure && setupCookie.sameSite === 'Strict');
    assert.equal(setupCookie.domain, adminHost);
    assert.equal(setupCookie.path, '/');
    assert.ok(setupCookie.expires > Date.now() / 1000 && setupCookie.expires <= Date.now() / 1000 + 1801);
    assert.equal(await adminStateStatus(page), 401, 'The setup session grants no administrative access');

    await page.reload();
    await button('开通并登录').waitFor();
    const pending = await controlSession(page);
    assert.equal(pending.admin, null);
    assert.equal(pending.setup?.firstOwner, true);
    const webStorage = await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
    assert.ok(!webStorage.includes(token), 'Browser storage must not retain the setup token');

    await field('运营账号').fill(username);
    await field('设置密码').fill(password);
    await field('再次输入密码').fill(password);
    await help('开通柏应中台', field('再次输入密码'), true);
    await button('开通并登录').click();
    await heading('运营概览').waitFor();
    const installed = await controlSession(page);
    assert.deepEqual(installed.admin, { username, role: 'owner' });
    assert.equal(await adminStateStatus(page), 200);
    const adminCookies = await context.cookies();
    assert.ok(!adminCookies.some(cookie => cookie.name === setupCookie.name), 'Completion clears the setup cookie');
    const adminCookie = adminCookies.find(cookie => cookie.name.startsWith('__Host-by_ops_'));
    assert.ok(adminCookie?.httpOnly && adminCookie.secure && adminCookie.sameSite === 'Strict');
    assert.equal(adminCookie.domain, adminHost);
    assert.equal((await context.cookies(networkOrigin)).length, 0, 'Browser admin cookies stay off the network origin');
    assert.throws(() => hub.issueSetup(), { status: 409 });

    await button('退出').click();
    await heading('管理员登录').waitFor();
    assert.equal(await adminStateStatus(page), 401);
    await field('运营账号').fill(username);
    await field('密码').fill(password);
    await help('管理员登录', field('密码'));
    await button('进入中台').click();
    await heading('运营概览').waitFor();
    assert.deepEqual((await controlSession(page)).admin, installed.admin);

    await context.setOffline(true);
    await help('运营概览');
    await context.setOffline(false);
    await button('工作室').click();
    await help('工作室');
    await button('分配柏应号').click();
    const note = panel.locator('[name=note]');
    await note.fill('仅此测试使用的邀请草稿');
    await help('分配柏应号', note, true);
    await button('×').click();
    await button('管理').click();
    await help('工作室权限');
    await button('暂停接入').click();
    await help('暂停接入');
    await button('×').click();
    await button('协作单').click();
    await help('协作单');
    await button('详情').click();
    await help('协作单详情');
    await button('×').click();
    await button('服务与计费').click();
    await button('配置企查查').waitFor();
    await help('服务与计费');
    await page.locator('[data-grant="' + first.code + '"]').click();
    assert.match(await help('管理服务授权'), /尚未配置/);
    await button('×').click();
    await page.locator('[data-grant="' + second.code + '"]').click();
    assert.match(await help('管理服务授权'), /工作室已解除/);
    await button('×').click();
    await button('配置企查查').click();
    const credential = panel.locator('[name=key]');
    await credential.fill('synthetic-example-only');
    await help('配置中台企查查', credential, true);
    await button('×').click();
    await page.setViewportSize({ width: 390, height: 844 });
    await button('版本发布').click();
    const notes = page.locator('.brp-form [name=notes]');
    await notes.fill('合成版本说明');
    await help('版本发布', notes);
    await button('操作记录').click();
    await help('操作记录');
    await button('运营账号').click();
    await help('运营账号');
    await button('新增运营账号').click();
    await help('新增运营账号');
    assert.ok(!seen.some(request => new URL(request.url()).pathname === '/admin/command'));
    await panel.locator('[name=username]').fill('demo-observer');
    const loaded = page.waitForResponse(r => r.url().endsWith('/admin/state'));
    await button('生成激活链接').click();
    await loaded;
    await help('运营账号激活链接');
    const invitation = await panel.locator('[aria-label="一次性链接"]').inputValue();
    await button('×').click();
    await button('退出').click();
    await heading('管理员登录').waitFor();
    try { await page.goto(invitation); } catch { throw Error('Could not open the test activation link'); }
    await button('激活并登录').waitFor();
    await help('开通运营账号');
    await field('设置密码').fill(password);
    await field('再次输入密码').fill(password);
    await button('激活并登录').click();
    await heading('运营概览').waitFor();
    await button('工作室').click();
    const readOnly = await help('工作室');
    assert.match(readOnly, /只读/);
    assert.doesNotMatch(readOnly, /分配柏应号/);
    assert.equal(await button('分配柏应号').count(), 0);

    const exchanges = [];
    for (const request of seen) {
        const url = new URL(request.url());
        assert.ok(!(url.origin + url.pathname + url.search).includes(token), 'The setup token stays off HTTP request URLs');
        const referrer = (await request.allHeaders()).referer || '';
        assert.ok(!referrer.includes(token), 'The setup token stays off browser referrers');
        if (request.postData()?.includes(token)) exchanges.push([request.method(), url.pathname]);
    }
    assert.deepEqual(exchanges, [['POST', '/admin/setup/exchange']]);
});
