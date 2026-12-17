import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeWorkspaceOrigin, workspaceCookie, WorkspaceApi, WorkspaceError
} from '../entry/src/main/ets/model/Workspace.ts';

const origin = 'https://studio.example.com';
const session = 'baice_a1b2c3d4e5f678=synthetic_session_only';
const cookie = session + '; Path=/ledger; HttpOnly; SameSite=Lax; Max-Age=600; Secure';
const identity = {
  authenticated: true,
  actor: { source: 'local', displayName: '测试成员', permissions: ['project.read'] }
};

function reply(data, status = 200, setCookies = []) {
  return { status, body: JSON.stringify(data), setCookies };
}

function fixture(...responses) {
  const requests = [];
  const transport = {
    async send(request) {
      requests.push(request);
      const response = responses.shift();
      if (!response) throw new Error('Unexpected network request');
      return response;
    }
  };
  return { client: new WorkspaceApi(origin, transport), requests };
}

async function signIn(client) {
  assert.deepEqual(await client.login(' test-member ', 'synthetic-password'), { displayName: '测试成员' });
}

test('requires a canonical HTTPS domain root and normalizes the default port', () => {
  assert.equal(normalizeWorkspaceOrigin(' HTTPS://Studio.Example.com:443/ '), origin);
  assert.equal(normalizeWorkspaceOrigin(origin + ':8443'), origin + ':8443');
  for (const address of [
    'studio.example.com', 'http://studio.example.com', origin + '/ledger/',
    origin + '?key=ignored', origin + '#setup=unchecked', 'https://user@studio.example.com',
    'https://127.0.0.1', 'https://127.0.0.0x1', 'https://[::1]', origin + ':0', origin + ':65536',
    'https://studio..example.com', 'https://-studio.example.com', 'https://studio.example.com\\help'
  ]) assert.throws(() => normalizeWorkspaceOrigin(address), WorkspaceError);
});

test('accepts only one secure, HTTP-only scoped BIIN session', () => {
  assert.equal(workspaceCookie(['unrelated=value; Secure', cookie]), session);
  for (const headers of [
    [session], [cookie, cookie], [cookie.replace('; Secure', '')],
    [cookie.replace('Path=/ledger', 'Path=/')], [cookie.replace('; HttpOnly', '')],
    [cookie + '; Domain=example.com'], ['__Host-xb_session=legacy_session_value; Path=/; HttpOnly; Secure']
  ]) assert.throws(() => workspaceCookie(headers), WorkspaceError);
});

test('confirms local identity and projects only the project summary across pages', async () => {
  const { client, requests } = fixture(
    reply(identity, 200, [cookie]), reply(identity),
    reply({
      revision: 12, next: 'page:one',
      records: [
        { id: 'a', kind: 'project', code: 'P001', name: '样例项目', status: '制作中', contract: 200 },
        { id: 'b', kind: 'entry', amount: 200 }
      ]
    }),
    reply({ revision: 12, next: null, records: [{ id: 'c', kind: 'project', code: 'P002', name: '样例二' }] })
  );
  await signIn(client);
  assert.deepEqual(await client.projects(), [
    { id: 'a', code: 'P001', name: '样例项目', status: '制作中' },
    { id: 'c', code: 'P002', name: '样例二', status: '' }
  ]);
  assert.deepEqual(requests.map(({ url, cookie }) => [url, cookie]), [
    [origin + '/ledger/auth/login', ''], [origin + '/ledger/auth/me', session],
    [origin + '/ledger/api/data', session], [origin + '/ledger/api/data?cursor=page%3Aone', session]
  ]);
  assert.equal(requests[0].origin, origin);
  assert.deepEqual(JSON.parse(requests[0].body), { username: 'test-member', password: 'synthetic-password' });
  assert.ok(requests.slice(1).every(request => request.body === undefined));
});

test('fails a mixed-revision project read instead of returning an inconsistent list', async () => {
  const { client, requests } = fixture(
    reply(identity, 200, [cookie]), reply(identity),
    reply({ revision: 12, next: 'x', records: [] }),
    reply({ revision: 13, next: null, records: [] })
  );
  await signIn(client);
  await assert.rejects(client.projects(), { status: 409 });
  assert.equal(requests.length, 4);
});

test('rejects a stalled pagination cursor', async () => {
  const { client, requests } = fixture(
    reply(identity, 200, [cookie]), reply(identity),
    reply({ revision: 12, next: 'x', records: [] }),
    reply({ revision: 12, next: 'x', records: [] })
  );
  await signIn(client);
  await assert.rejects(client.projects(), WorkspaceError);
  assert.equal(requests.length, 4);
});

test('distinguishes denied schedule visibility from an empty schedule', async () => {
  const { client, requests } = fixture(
    reply(identity, 200, [cookie]), reply(identity),
    reply({ ok: true, project: { id: 'id&other=x' } }),
    reply({ ok: true, project: { id: 'empty' }, plan: { tasks: [] } })
  );
  await signIn(client);
  assert.deepEqual(await client.schedule('id&other=x'), { available: false, tasks: [] });
  assert.equal(requests[2].url, origin + '/ledger/api/projects/overview?projectId=id%26other%3Dx&compact=1');
  assert.deepEqual(await client.schedule('empty'), { available: true, tasks: [] });
});

test('keeps only active schedule item fields and sorts dated items first', async () => {
  const { client } = fixture(
    reply(identity, 200, [cookie]), reply(identity),
    reply({
      ok: true, project: { id: 'p-1' }, finance: { actualCents: 900 },
      plan: { tasks: [
        { id: 'later', title: '剪辑', phase: 'edit', startDate: '2027-01-04', location: '私密地址' },
        { id: 'undated', title: '彩排', phase: 'custom' },
        { id: 'earlier', title: '拍摄', phase: 'shoot', endDate: '2027-01-02' },
        { id: 'archived', title: '旧排期', archived: true }
      ] }
    })
  );
  await signIn(client);
  assert.deepEqual(await client.schedule('p-1'), {
    available: true,
    tasks: [
      { id: 'earlier', title: '拍摄', phase: 'shoot', startDate: '', endDate: '2027-01-02' },
      { id: 'later', title: '剪辑', phase: 'edit', startDate: '2027-01-04', endDate: '' },
      { id: 'undated', title: '彩排', phase: 'custom', startDate: '', endDate: '' }
    ]
  });
});

test('rejects redirects and keeps server-provided content out of login errors', async () => {
  const { client, requests } = fixture(reply({ redirect: 'https://example.net' }, 307));
  await assert.rejects(client.login('t', 'pass'), error =>
    error.status === 307 && !error.message.includes('example.net'));
  assert.equal(requests.length, 1);
  await assert.rejects(client.projects(), { status: 401 });
  assert.equal(requests.length, 1);
});

test('revokes an authenticated session without project permission', async () => {
  const { client, requests } = fixture(
    reply(identity, 200, [cookie]),
    reply({ authenticated: true, actor: { source: 'local', permissions: ['portal.supplier'] } }),
    reply({ ok: true })
  );
  await assert.rejects(client.login('supplier', 'test'), { status: 403 });
  assert.equal(requests[2].url, origin + '/ledger/auth/logout');
  assert.equal(requests[2].cookie, session);
  await assert.rejects(client.projects(), { status: 401 });
  assert.equal(requests.length, 3);
});

test('clears the local session when logout fails or the server expires it', async () => {
  const failure = fixture(reply(identity, 200, [cookie]), reply(identity), reply({}, 502));
  await signIn(failure.client);
  await assert.rejects(failure.client.logout(), { status: 502 });
  await assert.rejects(failure.client.projects(), { status: 401 });
  assert.equal(failure.requests.length, 3);

  const expiry = fixture(reply(identity, 200, [cookie]), reply(identity), reply({}, 401));
  await signIn(expiry.client);
  await assert.rejects(expiry.client.projects(), { status: 401 });
  await assert.rejects(expiry.client.projects(), { status: 401 });
  assert.equal(expiry.requests.length, 3);
});
