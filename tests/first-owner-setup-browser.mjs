import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import test from 'node:test';
import { chromium } from 'playwright';
import { firstOwnerFixture, firstOwnerForm, setupPath } from './first-owner-https-fixture.mjs';

const accessPath = '/ledger/access/';
const setupHeading = '首次开通工作室';
const loginHeading = '登录工作室';

async function openSetup(page, origin, token) {
    try {
        await page.goto(origin + accessPath + '#setup=' + token);
    } catch {
        throw Error('Chromium could not open the temporary setup link');
    }
}

async function setupFields(page) {
    for (const [name, value] of Object.entries({ ...firstOwnerForm, confirmPassword: firstOwnerForm.password })) {
        await page.locator(`input[name="${name}"]`).fill(value);
    }
}

async function workspaceSession(page) {
    await page.waitForFunction(() => typeof window.filmledger?.accounts?.session === 'function');
    return page.evaluate(() => window.filmledger.accounts.session());
}

test('Chromium · 首次开通刷新可继续，撤销后切回登录，开通后可再次登录', { timeout: 60000 }, async t => {
    const app = await firstOwnerFixture(t);
    if (!app) return;
    const executablePath = process.env.BROWSER_EXECUTABLE || (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
    const browser = await chromium.launch({
        headless: true,
        ...(executablePath ? { executablePath } : {}),
        args: ['--ignore-certificate-errors-spki-list=' + app.spki],
    });
    t.after(() => browser.close());
    const staleContext = await browser.newContext();
    const freshContext = await browser.newContext();
    const stale = await staleContext.newPage();
    const fresh = await freshContext.newPage();
    const requests = [];
    fresh.on('request', request => requests.push(request));

    await stale.goto(app.origin + accessPath);
    await stale.getByRole('heading', { name: loginHeading, exact: true }).waitFor();
    await stale.waitForFunction(() => !document.querySelector('#go').disabled);

    const staleToken = await app.issue();
    await openSetup(stale, app.origin, staleToken);
    await stale.getByRole('heading', { name: setupHeading, exact: true }).waitFor();
    assert.equal(new URL(stale.url()).hash, '');
    const liveToken = await app.issue();
    await setupFields(stale);
    await stale.getByRole('button', { name: '创建工作台', exact: true }).click();
    await stale.getByRole('alert').filter({ hasText: /过期|失效|重新/ }).waitFor();
    await stale.getByRole('heading', { name: loginHeading, exact: true }).waitFor();

    const invalid = randomBytes(32).toString('base64url');
    await openSetup(fresh, app.origin, invalid);
    await fresh.getByRole('alert').filter({ hasText: /失效|已使用/ }).waitFor();
    assert.equal(new URL(fresh.url()).hash, '');

    const exchangeUrl = app.origin + setupPath;
    const temporaryUnavailable = async route => {
        if (route.request().method() !== 'POST') return route.continue();
        return route.fulfill({ status: 503, json: { error: 'Temporary test response' } });
    };
    await fresh.route(exchangeUrl, temporaryUnavailable);
    await openSetup(fresh, app.origin, liveToken);
    await fresh.getByRole('alert').filter({ hasText: /暂时无法核验.*刷新/ }).waitFor();
    assert.ok(new URL(fresh.url()).hash === '#setup=' + liveToken, 'A temporary exchange failure preserves the original setup link');
    assert.ok(!(await freshContext.cookies()).some(value => value.path === setupPath), 'The intercepted request never establishes setup');

    await fresh.unroute(exchangeUrl, temporaryUnavailable);
    await fresh.reload();
    await fresh.getByRole('heading', { name: setupHeading, exact: true }).waitFor();
    assert.equal(new URL(fresh.url()).hash, '');
    assert.equal(new URL(fresh.url()).search, '');
    const siteStorage = await fresh.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }));
    assert.ok(!siteStorage.includes(liveToken), 'The raw setup token is absent from browser storage');
    const cookies = await freshContext.cookies();
    const setupCookie = cookies.find(value => value.path === setupPath);
    assert.ok(setupCookie?.httpOnly && setupCookie.secure && setupCookie.sameSite === 'Strict');
    assert.ok(!cookies.some(value => value.path === '/ledger'), 'The browser has no normal login cookie before setup');

    await fresh.getByRole('link', { name: '返回登录', exact: true }).click();
    await fresh.getByRole('heading', { name: loginHeading, exact: true }).waitFor();
    assert.equal(new URL(fresh.url()).search, '?mode=login');
    await fresh.reload();
    await fresh.getByRole('heading', { name: loginHeading, exact: true }).waitFor();
    await fresh.goto(app.origin + accessPath);
    await fresh.getByRole('heading', { name: setupHeading, exact: true }).waitFor();

    await fresh.reload();
    await fresh.getByRole('heading', { name: setupHeading, exact: true }).waitFor();
    assert.equal(new URL(fresh.url()).hash, '');
    await setupFields(fresh);
    await fresh.getByRole('button', { name: '创建工作台', exact: true }).click();
    await fresh.waitForURL(url => url.origin === app.origin && url.pathname === '/ledger/');
    const who = await workspaceSession(fresh);
    assert.equal(who.actor?.username, firstOwnerForm.username);
    assert.equal(who.actor?.isWorkspaceOwner, true);
    assert.ok(!(await freshContext.cookies()).some(value => value.path === setupPath), 'Completion clears the setup cookie');

    const loginContext = await browser.newContext();
    const loginPage = await loginContext.newPage();
    await loginPage.goto(app.origin + accessPath);
    await loginPage.getByRole('heading', { name: loginHeading, exact: true }).waitFor();
    await loginPage.locator('input[name="username"]').fill(firstOwnerForm.username);
    await loginPage.locator('input[name="password"]').fill(firstOwnerForm.password);
    await loginPage.getByRole('button', { name: '登录', exact: true }).click();
    await loginPage.waitForURL(url => url.origin === app.origin && url.pathname === '/ledger/');
    const confirmed = await workspaceSession(loginPage);
    assert.equal(confirmed.actor?.id, who.actor.id);

    const tokenRequests = [];
    for (const request of requests) {
        const url = new URL(request.url());
        const urlOnWire = url.origin + url.pathname + url.search;
        assert.ok(![liveToken, invalid].some(token => urlOnWire.includes(token)), 'The setup token never appears in the HTTP request URL');
        const referrer = (await request.allHeaders().catch(() => ({}))).referer || '';
        assert.ok(![liveToken, invalid].some(token => referrer.includes(token)), 'The setup token never appears in a browser referrer');
        if (request.postData()?.includes(liveToken)) {
            tokenRequests.push([request.method(), url.pathname, (await request.response())?.status()]);
        }
    }
    assert.deepEqual(tokenRequests, [['POST', setupPath, 503], ['POST', setupPath, 200]],
        'The same raw token reaches the backend only on the successful retry');
    assert.ok(![staleToken, liveToken, invalid].some(secret => app.logs().includes(secret)), 'The ephemeral setup tokens are absent from server logs');
});
