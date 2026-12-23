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

async function checkLocalTips(page, field, title, copy) {
    const panel = page.locator('#access-notes');
    const trigger = page.getByRole('button', {name: '查看本页指引'});
    const box = await trigger.boundingBox();
    assert.ok(box && box.width >= 44 && box.height >= 44);
    await page.locator(field).focus();
    const before = page.url();
    // Count JS value reads and form serialization, without putting any field data into the test output.
    await page.evaluate(() => {
        const inputs = Array.from(document.querySelectorAll('input'));
        const values = inputs.map(node => node.value);
        const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
        let reads = 0;
        const onData = () => { reads++; };
        document.addEventListener('formdata', onData, true);
        Object.defineProperty(HTMLInputElement.prototype, 'value', {
            ...descriptor,
            get() { reads++; return descriptor.get.call(this); }
        });
        window.finishHelpCheck = () => {
            Object.defineProperty(HTMLInputElement.prototype, 'value', descriptor);
            document.removeEventListener('formdata', onData, true);
            delete window.finishHelpCheck;
            return { reads, retained: inputs.every((node, index) => node.value === values[index]) };
        };
    });
    const requests = [];
    const record = request => requests.push(request.method());
    page.on('request', record);
    await page.context().setOffline(true);
    try {
        await trigger.click();
        await panel.waitFor({state:'visible'});
        assert.equal(await panel.getByRole('heading', { name: title }).count(), 1);
        assert.match(await panel.innerText(), copy);
        assert.equal(await panel.locator('input,textarea,a,form').count(), 0);
        assert.equal(await panel.getByRole('button').count(), 1);
        assert.ok(await page.evaluate(() => {
            const notes = document.getElementById('access-notes');
            const rect = notes.getBoundingClientRect();
            return document.activeElement.id === 'access-help-close' &&
                document.documentElement.scrollWidth <= innerWidth &&
                notes.scrollWidth <= notes.clientWidth && rect.left >= 0 && rect.right <= innerWidth &&
                rect.top >= 0 && rect.bottom <= innerHeight;
        }));
        await page.keyboard.press('Escape');
        await panel.waitFor({state:'hidden'});
        await page.waitForFunction(selector => document.activeElement === document.querySelector(selector), field);
        await trigger.focus();
        await page.keyboard.press('Enter');
        await panel.waitFor({state:'visible'});
        await panel.getByRole('button', {name:'关闭'}).click();
        await panel.waitFor({state:'hidden'});
        await page.waitForFunction(() => document.activeElement.id === 'access-help');
        assert.ok(page.url() === before, 'Help must not navigate away or change the address');
        assert.deepEqual(requests, []);
    } finally {
        page.off('request', record);
        await page.context().setOffline(false);
        assert.deepEqual(await page.evaluate(() => window.finishHelpCheck()), {reads:0, retained:true});
    }
}

test('Chromium · 登录前的小星星只展示对应本机提示，不读取或提交表单', {timeout:60000}, async t => {
    const app = await firstOwnerFixture(t);
    if (!app) return;
    const executablePath = process.env.BROWSER_EXECUTABLE || (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
    const browser = await chromium.launch({
        headless:true,
        ...(executablePath ? {executablePath} : {}),
        args:['--ignore-certificate-errors-spki-list=' + app.spki],
    });
    t.after(() => browser.close());
    async function openPage(width, height, colorScheme) {
        const context = await browser.newContext({viewport:{width,height}, colorScheme, reducedMotion:'reduce'});
        return context.newPage();
    }

    await t.test('工作室登录 · 窄屏键盘与焦点恢复', async () => {
        const page = await openPage(320, 670, 'light');
        await page.goto(app.origin + accessPath + '?mode=login');
        await page.locator('#go:enabled').waitFor();
        await page.locator('#password').fill(firstOwnerForm.password);
        await checkLocalTips(page, '#password', '登录提示', /激活链接/);
        assert.equal(await page.locator('#password').getAttribute('type'), 'password');
        assert.equal(await page.locator('#first-use').getAttribute('open'), null);
    });

    const owner = await openPage(390, 845, 'dark');
    await t.test('首次开通 · 关闭指引后原表单可直接提交', async () => {
        await openSetup(owner, app.origin, await app.issue());
        await owner.getByRole('heading', { name: setupHeading, exact:true }).waitFor();
        await setupFields(owner);
        await checkLocalTips(owner, 'input[name="brand"]', '首次开通提示', /最早需要记账的月份/);
        await owner.locator('#go').click();
        await owner.waitForURL(url => url.origin === app.origin && url.pathname === '/ledger/');
        assert.equal((await workspaceSession(owner)).actor?.isWorkspaceOwner, true);
    });

    const portal = app.origin + '/ledger/portal/';
    const username = 'fixture-local-tips';
    const password = 'Only-for-test-7362';
    await t.test('成员激活 · 横屏使用提示后激活合成账号', async () => {
        const cookie = (await owner.context().cookies()).filter(item => item.path === '/ledger')
            .map(item => item.name + '=' + item.value).join('; ');
        const invite = await app.public('/ledger/api/accounts', {method:'POST', headers:{Cookie:cookie}, body:{
            action:'invite', username, displayName:'指引测试成员', roles:['sales']
        }});
        assert.equal(invite.status, 200);
        const page = await openPage(760, 360, 'light');
        try {
            await page.goto(portal + '#activation=' + encodeURIComponent(invite.data.activationToken));
        } catch {
            throw Error('Could not open the temporary member activation page');
        }
        await page.locator('#activation-form').waitFor();
        assert.equal(new URL(page.url()).hash, '');
        await page.locator('#new-password').fill(password);
        await page.locator('#confirm-password').fill(password);
        await checkLocalTips(page, '#new-password', '账号激活提示', /只供本人使用/);
        await page.locator('#activation-button').click();
        await page.locator('#workspace').waitFor();
        assert.equal(await page.locator('#access-help').isVisible(), false);
    });

    await t.test('成员登录 · 窄屏深色指引不影响登录', async () => {
        const page = await openPage(320, 680, 'dark');
        await page.goto(portal);
        await page.locator('#login-form').waitFor();
        await page.locator('#username').fill(username);
        await page.locator('#password').fill(password);
        await checkLocalTips(page, '#password', '登录提示', /管理员分配/);
        await page.locator('#login-button').click();
        await page.locator('#workspace').waitFor();
    });
});
