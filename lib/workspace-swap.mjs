import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { ownerOnly } from '../cloud/windows-private.mjs';

const writeOptions = { flag: 'wx', mode: 0o600, flush: true };
const stat = name => fs.lstatSync(name, { bigint: true, throwIfNoEntry: false });
const marker = dir => path.join(dir, '.running');
function check(ok) {
  if (!ok) throw Error('无法确认工作台切换状态。已停止操作并保留原数据，请核对工作台目录。');
}
function validateId(id) {
  check(typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id));
}
function sibling(root, prefix) {
  const base = path.resolve(root);
  const key = createHash('sha256').update(base).digest('hex').slice(0, 24);
  return path.join(path.dirname(base), prefix + key);
}
export function swapDirectory(root, id) {
  validateId(id);
  return sibling(root, '.biin-swap-') + '-' + id;
}
export function cleanupWorkspaceSwap(root, id) {
  const stage = swapDirectory(root, id);
  // Only a generated, workspace-specific staging directory is disposable.
  // The previous and rejected workspaces always live in the separate history.
  try {
    if (stat(stage)?.isDirectory()) fs.rmSync(stage, { recursive: true, force: true });
  } catch { console.error('工作台切换的临时目录未能清理，请核对磁盘权限。'); }
}
const history = root => sibling(root, '.biin-history-');
const previous = (root, id) => path.join(history(root), 'previous-' + id);
const journal = root => path.join(history(root), 'state.json');

function syncDirectory(dir) {
  if (process.platform === 'win32') return;
  const fd = fs.openSync(dir, 'r');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}
function move(from, to) {
  check(!stat(to));
  fs.renameSync(from, to);
  syncDirectory(path.dirname(to));
  syncDirectory(path.dirname(from));
}
function identity(dir) {
  const info = stat(dir);
  if (!info) return null;
  check(info.isDirectory());
  return String(info.dev) + ':' + info.ino;
}
function file(name, limit) {
  const info = stat(name);
  check(info?.isFile() && info.nlink === 1n && info.size > 0 && info.size <= limit);
  return fs.readFileSync(name, 'utf8');
}
export function workspaceBridge(root) {
  const token = file(path.join(root, 'bridge.secret'), 4096).trim();
  check(token.length >= 32 && !token.includes('\0'));
  return token;
}
function checkWorkspace(dir, id) {
  check(id && identity(dir) === id && identity(path.join(dir, 'data')));
  const db = stat(path.join(dir, 'data', 'filmledger.sqlite3'));
  check(db?.isFile() && db.nlink === 1n && db.size > 0);
  workspaceBridge(dir);
  return [id, db.dev, db.ino].join(':');
}
export function ownedWorkspace(root) {
  assertWorkspaceOwner(root);
  return checkWorkspace(root, identity(root));
}
export function assertWorkspaceOwner(root) {
  check(file(marker(root), 32) === String(process.pid));
}
function privateDirectory(dir) {
  if (process.platform !== 'win32') fs.chmodSync(dir, 0o700);
  ownerOnly(dir, true);
}
function prepareHistory(root) {
  const dir = history(root);
  if (!identity(dir)) {
    fs.mkdirSync(dir, { mode: 0o700 });
    syncDirectory(path.dirname(dir));
  }
  privateDirectory(dir);
}
function validateRequest({ id, mode }) {
  validateId(id);
  check(mode === 'reset' || mode === 'restore');
}
export function swapResult(request, status) {
  validateRequest(request);
  return { id: request.id, mode: request.mode, status, at: Date.now() };
}
function readState(root) {
  if (!identity(history(root)) || !stat(journal(root))) return null;
  const state = JSON.parse(file(journal(root), 4096));
  validateRequest(state);
  check(['pending', 'completed', 'failed'].includes(state.status) && Number.isSafeInteger(state.at));
  return state;
}
function saveState(root, record) {
  // A pending record reaches disk before the first rename. Never persist credentials,
  // an account ID, a revision stamp or a path supplied by the requesting worker.
  const temp = path.join(history(root), randomUUID() + '.tmp');
  fs.writeFileSync(temp, JSON.stringify(record), writeOptions);
  fs.renameSync(temp, journal(root));
  syncDirectory(history(root));
}
function removeMarker(dir, pid) {
  // A stale PID in a private rescue copy cannot invalidate a committed switch.
  try {
    if (file(marker(dir), 32) === String(pid)) fs.unlinkSync(marker(dir));
  } catch {}
}

// Called only after the serving worker has fully exited. Verification rechecks
// the account and revision against the stopped database, not a browser snapshot.
export async function beginWorkspaceSwap(root, request, verify) {
  const pending = swapResult(request, 'pending');
  const stage = swapDirectory(root, pending.id);
  const ready = path.join(stage, 'ready');
  const archive = previous(root, pending.id);
  const staging = identity(stage);
  check(staging);
  const old = identity(root), next = identity(ready);
  check(old && next && old !== next);
  check(readState(root)?.status !== 'pending' && !stat(archive) && !stat(marker(ready)));
  const original = ownedWorkspace(root);
  const candidate = checkWorkspace(ready, next);
  check(await verify(root, request) !== false);
  check(identity(stage) === staging);
  check(ownedWorkspace(root) === original && checkWorkspace(ready, next) === candidate);
  prepareHistory(root);
  privateDirectory(ready);
  ownerOnly(path.join(ready, 'bridge.secret'));
  saveState(root, { ...pending, old, next, original, candidate, pid: process.pid });
  fs.writeFileSync(marker(ready), String(process.pid), writeOptions);
  syncDirectory(ready);
  move(root, archive);
  move(ready, root);
  assertWorkspaceOwner(root);
  check(checkWorkspace(root, next) === candidate);
}

export function commitWorkspaceSwap(root, request) {
  const state = readState(root);
  check(state?.status === 'pending' && state.pid === process.pid && state.id === request.id);
  assertWorkspaceOwner(root);
  check(checkWorkspace(root, state.next) === state.candidate);
  check(checkWorkspace(previous(root, state.id), state.old) === state.original);
  const result = swapResult(state, 'completed');
  saveState(root, result);
  removeMarker(previous(root, state.id), process.pid);
  cleanupWorkspaceSwap(root, state.id);
  return result;
}

// Run before mkdir(root), including on normal machine restarts. Directory IDs
// distinguish all crash points, including a second crash during rollback.
export function recoverWorkspaceSwap(root, request = null) {
  const state = readState(root);
  if (!state) return null;
  if (state.status !== 'pending') {
    check(identity(root));
    cleanupWorkspaceSwap(root, state.id);
    const { id, mode, status, at } = state;
    return { id, mode, status, at };
  }
  const { id, pid, old, next } = state;
  check(Number.isInteger(pid) && pid > 0 && old && next && old !== next);
  if (request) {
    check(request.id === id && pid === process.pid);
  } else {
    let stopped = false;
    try { process.kill(pid, 0); } catch (e) { stopped = e.code === 'ESRCH'; }
    if (!stopped) throw Error('工作台正在切换中，请稍后再试。');
  }
  const archive = previous(root, id);
  const active = identity(root);
  const parked = identity(archive);
  check((active === old && !parked) || (parked === old && (!active || active === next)));
  check(checkWorkspace(parked ? archive : root, old) === state.original);
  for (const dir of [root, archive]) {
    if (stat(marker(dir))) check(file(marker(dir), 32) === String(pid));
  }
  if (active === next) {
    const rejected = path.join(history(root), 'rejected-' + id);
    move(root, rejected);
    removeMarker(rejected, pid);
  }
  if (parked) move(archive, root);
  check(checkWorkspace(root, old) === state.original);
  const result = swapResult(state, 'failed');
  saveState(root, result);
  cleanupWorkspaceSwap(root, id);
  return result;
}
