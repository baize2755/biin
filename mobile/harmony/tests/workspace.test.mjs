import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeWorkspaceOrigin, workspaceCookie, WorkspaceError } from '../entry/src/main/ets/model/Workspace.ts';
import { opcCookieExpiry, readOpcIdentity } from '../entry/src/main/ets/core/OpcSession.ts';

const origin = 'https://studio.example.com';
const session = 'baice_a1b2c3d4e5f678=synthetic_session_only';
const cookie = session + '; Path=/ledger; HttpOnly; SameSite=Lax; Max-Age=600; Secure';

function identity(roles, permissions, source = 'local', isWorkspaceOwner) {
  return JSON.stringify({ authenticated: true, actor: { id: 'sample', username: 'sample_user', source, roles, permissions, isWorkspaceOwner } });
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

test('expires local unlock at the server-specified lifetime', () => {
  assert.equal(opcCookieExpiry([cookie], session, 1_000_000), 1600);
  assert.equal(opcCookieExpiry([cookie.replace('Max-Age=600', 'Max-Age=0')], session, 1_000_000), 0);
  assert.equal(opcCookieExpiry([cookie + '; max-age=20'], session, 1_000_000), 0);
  assert.equal(opcCookieExpiry([cookie, cookie], session, 1_000_000), 0);
});

test('permits restoring financial snapshots only for matching unscoped finance permissions', () => {
  const finance = readOpcIdentity(identity(['admin'], ['finance.read', 'project.read']));
  assert.equal(finance.accountId, 'sample');
  assert.equal(finance.offlineAllowed, true);
  assert.equal(readOpcIdentity(identity(['admin'], ['project.read', 'finance.read'])).permissionKey, finance.permissionKey);
  for (const roles of [['employee'], ['contractor'], ['admin', 'employee']]) {
    const scoped = readOpcIdentity(identity(roles, ['finance.read', 'project.read']));
    assert.equal(scoped.offlineAllowed, false);
    assert.notEqual(scoped.permissionKey, finance.permissionKey);
  }
  const reduced = readOpcIdentity(identity(['admin'], ['project.read']));
  assert.equal(reduced.offlineAllowed, false);
  assert.notEqual(reduced.permissionKey, finance.permissionKey);
  assert.equal(readOpcIdentity(identity(['admin'], ['finance.read'], 'xiaobai')), undefined);
});

test('recognizes workspace ownership only when the verified OPC identity explicitly declares it', () => {
  const roles = ['admin'];
  const permissions = ['finance.read'];
  const owner = readOpcIdentity(identity(roles, permissions, 'local', true));
  assert.equal(owner.isWorkspaceOwner, true);
  for (const flag of [undefined, false, 'true']) {
    const nonOwner = readOpcIdentity(identity(roles, permissions, 'local', flag));
    assert.equal(nonOwner.isWorkspaceOwner, false);
    assert.equal(nonOwner.permissionKey, owner.permissionKey);
  }
});
