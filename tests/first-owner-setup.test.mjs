import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { firstOwnerFixture, firstOwnerForm, reissuePath, setupPath } from './first-owner-https-fixture.mjs';

const completePath = setupPath + '/complete';
const accessPath = '/ledger/access/';
const sessionPath = '/ledger/auth/me';

function post(body, headers) {
    return { method: 'POST', body, headers };
}

function rejected(response, description) {
    assert.ok(response.status >= 400 && response.status < 500, description + ' (HTTP ' + response.status + ')');
    assert.ok(!(response.headers['set-cookie'] || []).some(value => /httponly/i.test(value) && !/max-age=0(?:;|$)/i.test(value)),
        description + ' does not create a session');
}

function findCookie(response, path) {
    return (response.headers['set-cookie'] || []).find(value => value.split(/;\s*/).includes('Path=' + path));
}

function checkCookie(header, path, sameSite) {
    const attributes = (header || '').split(/;\s*/).slice(1).map(value => value.toLowerCase());
    assert.ok(attributes.includes('path=' + path));
    assert.ok(attributes.includes('httponly'));
    assert.ok(attributes.includes('secure'));
    assert.ok(attributes.includes('samesite=' + sameSite));
    assert.ok(!attributes.some(value => value.startsWith('domain=')));
    return header.split(';')[0];
}

function checkActive(response, expected) {
    assert.equal(response.status, 200);
    assert.equal(response.data.active, expected);
}

function expireSetup(app, kind) {
    const db = new DatabaseSync(path.join(app.dataRoot, 'data', 'filmledger.sqlite3'), { timeout: 3000 });
    try {
        const time = Date.now() - 1000;
        const expired = kind === 'link'
            ? db.prepare('UPDATE agency_first_owner_setup SET link_expires_at=? WHERE id=1').run(time)
            : db.prepare('UPDATE agency_first_owner_setup SET session_expires_at=? WHERE id=1').run(time);
        assert.equal(expired.changes, 1);
    } finally {
        db.close();
    }
}

test('首位管理员开通链接和浏览器会话独立过期，重发撤销未兑换链接', { timeout: 35000 }, async t => {
    const app = await firstOwnerFixture(t);
    if (!app) return;
    const link = await app.issue();
    expireSetup(app, 'link');
    const expiredLink = await app.public(setupPath, post({ token: link }));
    assert.equal(expiredLink.status, 410);
    rejected(expiredLink, 'An expired raw token cannot be exchanged');

    const superseded = await app.issue();
    const raw = await app.issue();
    const replaced = await app.public(setupPath, post({ token: superseded }));
    assert.equal(replaced.status, 410, 'Issuing a replacement invalidates an unused setup link');
    rejected(replaced, 'The superseded raw token cannot be exchanged');

    const wrongOrigin = await app.direct(reissuePath, post({ origin: 'https://different.example.test' }, app.bearer));
    assert.equal(wrongOrigin.status, 400, 'An operator origin that disagrees with the deployment is refused');
    assert.ok(!Object.hasOwn(wrongOrigin.data, 'token'), 'A rejected request must not return a replacement token');
    const exchanged = await app.public(setupPath, post({ token: raw }));
    checkActive(exchanged, true);
    const cookie = checkCookie(findCookie(exchanged, setupPath), setupPath, 'strict');
    expireSetup(app, 'session');
    checkActive(await app.public(setupPath, { headers: { Cookie: cookie } }), false);
    const expired = await app.public(completePath, post(firstOwnerForm, { Cookie: cookie }));
    assert.equal(expired.status, 410);
    rejected(expired, 'An expired setup cookie cannot complete setup');
    for (const secret of [link, superseded, raw, cookie.split('=')[1]]) {
        assert.ok(!app.logs().includes(secret), 'Synthetic setup secrets are absent from service logs');
    }
});

test('首位管理员 HTTPS 开通隔离权限，重发撤销旧状态且并发只创建一次', { timeout: 35000 }, async t => {
    const app = await firstOwnerFixture(t);
    if (!app) return;
    const internal = post({}, app.bearer);

    await t.test('开通签发只允许准确的本机管理入口', async () => {
        assert.equal((await app.public(reissuePath, internal)).status, 404, 'The public TLS edge rejects private setup issuance');
        assert.equal((await app.direct(reissuePath, post({}))).status, 401, 'Private setup issuance requires the bridge credential');
        assert.equal((await app.direct(reissuePath, { ...internal, headers: { ...app.bearer, Host: new URL(app.origin).host } })).status, 404, 'Private setup issuance requires the loopback Host');
        assert.equal((await app.direct(reissuePath, { ...internal, headers: { ...app.bearer, Origin: app.origin } })).status, 404, 'The private command rejects an Origin header');
        assert.equal((await app.direct(reissuePath, { ...internal, headers: { ...app.bearer, 'X-Forwarded-Proto': 'https' } })).status, 404, 'The private command rejects forwarded requests');
        assert.equal((await app.direct(reissuePath, { ...internal, headers: { ...app.bearer, Forwarded: 'proto=https' } })).status, 404, 'The private command rejects the Forwarded header');
        assert.equal((await app.direct(reissuePath, { headers: app.bearer })).status, 405, 'Private issuance requires POST');
        const publicPage = await app.public(accessPath);
        assert.equal(publicPage.status, 200);
        assert.match(publicPage.headers['referrer-policy'] || '', /no-referrer/i);
        checkActive(await app.public(setupPath), false);
    });

    let original, originalCookie, replacement, replacementCookie, signedIn;
    await t.test('已交换的开通会话不授予业务权限，重发使旧令牌和旧 Cookie 一同失效', async () => {
        original = await app.issue();
        rejected(await app.public(setupPath, post({ token: original }, { Origin: 'https://different.example.test' })), 'Cross-origin setup exchange is refused');
        rejected(await app.public(completePath, post({ ...firstOwnerForm, token: original })), 'A raw token cannot replace the verified setup cookie');
        rejected(await app.public('/ledger/auth/activate', post({ ...firstOwnerForm, token: original })), 'The first-owner token cannot be used as an ordinary invitation');
        const exchanged = await app.public(setupPath, post({ token: original }));
        checkActive(exchanged, true);
        assert.ok(!JSON.stringify(exchanged.data).includes(original), 'Exchange does not return the raw setup token');
        originalCookie = checkCookie(findCookie(exchanged, setupPath), setupPath, 'strict');
        assert.equal((await app.public(setupPath, post({ token: original }))).status, 410, 'Each raw setup token is exchanged at most once');
        checkActive(await app.public(setupPath, { headers: { Cookie: originalCookie } }), true);
        rejected(await app.public(completePath, post(firstOwnerForm, { Cookie: originalCookie, Origin: 'https://different.example.test' })), 'Cross-origin setup completion is refused');
        assert.equal((await app.public(sessionPath, { headers: { Cookie: originalCookie } })).status, 401);
        assert.equal((await app.public('/ledger/api/accounts', { headers: { Cookie: originalCookie } })).status, 401);

        replacement = await app.issue();
        assert.ok(replacement !== original, 'Reissuing setup produces a distinct token');
        rejected(await app.public(setupPath, post({ token: original })), 'The superseded raw token cannot be exchanged');
        checkActive(await app.public(setupPath, { headers: { Cookie: originalCookie } }), false);
        rejected(await app.public(completePath, post(firstOwnerForm, { Cookie: originalCookie })), 'The superseded cookie cannot complete setup');

        const renewed = await app.public(setupPath, post({ token: replacement }));
        checkActive(renewed, true);
        replacementCookie = checkCookie(findCookie(renewed, setupPath), setupPath, 'strict');
        assert.ok(replacementCookie !== originalCookie, 'Replacement creates a distinct setup cookie');
    });

    await t.test('并发提交只产生一个正式账号，重放被拒绝，普通登录仍可用', async () => {
        const forms = [firstOwnerForm, { ...firstOwnerForm,
            username: 'qa-concurrent-owner', brand: '另一份隔离工作室', month: '2026-06',
        }];
        const submit = form => app.public(completePath, post(form, { Cookie: replacementCookie }));
        const attempts = await Promise.all(forms.map(submit));
        assert.equal(attempts.filter(result => result.status === 200).length, 1, 'Exactly one setup completion wins');
        rejected(attempts.find(result => result.status !== 200), 'The other concurrent completion fails');
        const winnerIndex = attempts.findIndex(result => result.status === 200);
        const complete = attempts[winnerIndex];
        const winner = forms[winnerIndex];
        assert.equal(complete.data.actor?.username, winner.username);
        assert.equal(complete.data.actor?.isWorkspaceOwner, true);
        assert.ok(complete.data.actor?.permissions.includes('accounts.manage'));
        signedIn = checkCookie(findCookie(complete, '/ledger'), '/ledger', 'lax');
        assert.equal((await app.public(sessionPath, { headers: { Cookie: signedIn } })).status, 200);
        checkActive(await app.public(setupPath, { headers: { Cookie: replacementCookie } }), false);
        rejected(await submit(forms[1 - winnerIndex]), 'A consumed setup cookie cannot be replayed');
        rejected(await app.public(setupPath, post({ token: replacement })), 'A consumed raw token cannot be replayed');
        assert.equal((await app.direct(reissuePath, internal)).status, 409, 'Setup cannot be reissued after an owner exists');

        const signedOut = await app.public('/ledger/auth/logout', post({}, { Cookie: signedIn }));
        assert.equal(signedOut.status, 200);
        assert.equal((await app.public(sessionPath, { headers: { Cookie: signedIn } })).status, 401);
        const login = await app.public('/ledger/auth/login', post({
            username: winner.username, password: winner.password,
        }));
        assert.equal(login.status, 200);
        assert.equal(login.data.actor?.username, winner.username);
        signedIn = checkCookie(findCookie(login, '/ledger'), '/ledger', 'lax');
        const accounts = await app.public('/ledger/api/accounts', { headers: { Cookie: signedIn } });
        assert.equal(accounts.status, 200);
        assert.deepEqual(accounts.data.accounts.map(account => account.username), [winner.username]);
        const ledger = await app.public('/ledger/api/data', { headers: { Cookie: signedIn } });
        assert.equal(ledger.status, 200);
        const settings = ledger.data.records.filter(record => record.kind === 'settings');
        assert.equal(settings.length, 1, 'The winning completion initializes a single set of ledger settings');
        assert.equal(settings[0].workspaceName, winner.brand);
        assert.equal(settings[0].startDate, winner.month + '-01');
    });

    await t.test('普通成员邀请不经过首位管理员通道，也不改变管理员', async () => {
        const invite = await app.public('/ledger/api/accounts', post({
            action: 'invite', username: 'qa-setup-member', displayName: '验收成员', roles: ['sales'],
        }, { Cookie: signedIn }));
        assert.equal(invite.status, 200);
        const member = invite.data.activationToken;
        assert.ok(typeof member === 'string' && member.length >= 24, 'Ordinary account invitation was issued');
        rejected(await app.public(setupPath, post({ token: member })), 'Ordinary invitations cannot create the first owner');
        const activation = await app.public('/ledger/auth/activate', post({ token: member, password: 'QA-only-Sales-4786' }));
        assert.equal(activation.status, 200);
        assert.equal(activation.data.actor?.username, 'qa-setup-member');
        assert.equal(activation.data.actor?.isWorkspaceOwner, false);
        assert.ok(!activation.data.actor?.permissions.includes('accounts.manage'));
    });

    for (const secret of [original, replacement, originalCookie?.split('=')[1], replacementCookie?.split('=')[1]]) {
        if (secret) assert.ok(!app.logs().includes(secret), 'Synthetic setup secrets are absent from service logs');
    }
});
