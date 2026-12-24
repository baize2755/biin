// Standalone, installed alongside a pinned verifier. Never import the application here.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { isIP } from 'node:net';
import { HUB_VERSION, HUB_FILES, MAX_HUB_PACKAGE, verifyHubPackage, compareHubVersions, hubOriginAliases } from './hub-update.mjs';

const base = '/opt/biin-net', queue = '/var/lib/biin-net-updates', data = '/var/lib/biin-net';
const backups = '/var/backups/biin-net-updates', config = '/etc/biin-net';
const hub = 'biin-net.service', edge = 'biin-net-edge.service';
const exec = (program, ...args) => execFileSync('/usr/bin/' + program, args, {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 65536,
  env: { PATH: '/usr/sbin:/usr/bin:/sbin:/bin', LC_ALL: 'C' },
}).trim();
function check(ok) {
  if (!ok) throw new Error('中台更新环境检查未通过。');
}
const stat = file => fs.lstatSync(file, { throwIfNoEntry: false });
const plain = s => s?.isFile() && s.nlink === 1;
function trusted(file, owner, dir = false) {
  const s = stat(file);
  check((dir ? s?.isDirectory() : plain(s)) && s.uid === owner && !(s.mode & 0o022) && fs.realpathSync(file) === file);
  return s;
}
function flushDir(dir) {
  const fd = fs.openSync(dir, 'r');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}
function atomic(file, value, mode = 0o600) {
  const tmp = file + '.' + randomUUID();
  fs.writeFileSync(tmp, JSON.stringify(value) + '\n', { flag: 'wx', mode: 0o600, flush: true });
  fs.chmodSync(tmp, mode);
  fs.renameSync(tmp, file);
  flushDir(path.dirname(file));
}

// The writer may keep an open descriptor after the rename. Only the exact bounded
// bytes that pass signature verification in memory are ever used for staging.
function readUpload(file, uid) {
  const before = stat(file);
  check(plain(before) && before.uid === uid && before.size > 0 && before.size <= MAX_HUB_PACKAGE);
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const s = fs.fstatSync(fd);
    check(plain(s) && s.uid === uid && s.ino === before.ino && s.size === before.size);
    const bytes = Buffer.alloc(s.size);
    let offset = 0;
    while (offset < s.size) {
      const n = fs.readSync(fd, bytes, offset, s.size - offset, offset);
      check(n > 0);
      offset += n;
    }
    return bytes;
  } finally { fs.closeSync(fd); }
}

// No links, sockets, mount traversal or untrusted writable program files. Walk
// private state only after both standard services have stopped.
function sizeOfTree(root, owner, program) {
  const dev = trusted(root, owner, true).dev;
  function walk(file) {
    const s = fs.lstatSync(file);
    check(s.dev === dev && (s.isDirectory() || plain(s)));
    if (program) check(s.uid === owner && !(s.mode & 0o7022));
    if (!s.isDirectory()) return s.size + 4096;
    let size = 4096;
    for (const name of fs.readdirSync(file)) size += walk(path.join(file, name));
    return size;
  }
  return walk(root);
}
function space(dir, bytes) {
  const { bavail, bsize } = fs.statfsSync(dir);
  check(bavail * bsize > bytes + 64 * 1024 * 1024);
}
function stageProgram(app, staged, files, owner) {
  space(path.dirname(staged), sizeOfTree(app, owner, true) + MAX_HUB_PACKAGE);
  exec('cp', '-a', '--', app, staged);
  check(files.length === HUB_FILES.length);
  for (const [i, file] of files.entries()) {
    check(file.path === HUB_FILES[i]);
    const target = path.join(staged, file.path);
    check(target.startsWith(staged + '/') && fs.realpathSync(path.dirname(target)) === path.dirname(target));
    if (stat(target)) trusted(target, owner);
    fs.writeFileSync(target, file.bytes, { flush: true });
    fs.chmodSync(target, 0o644);
  }
  exec('sync', '-f', staged);
}
function snapshot(dir, archive, uid) {
  space(path.dirname(archive), sizeOfTree(dir, uid, false));
  const db = trusted(dir + '/data/baoying.sqlite3', uid);
  check(db.size > 0);
  const args = ['--numeric-owner', '--acls', '--xattrs', '--file', archive, '-C', path.dirname(dir), path.basename(dir)];
  exec('tar', '--create', ...args);
  fs.chmodSync(archive, 0o600);
  exec('tar', '--compare', ...args);
  exec('sync', '-f', archive);
}

// Node has no RENAME_EXCHANGE binding. Do not emulate it with two renames,
// which could leave systemd with a missing WorkingDirectory after power loss.
export function exchange(app, staged) {
  exec('python3', '-I', '-S', '-c', `
import ctypes, os, sys
libc = ctypes.CDLL(None, use_errno=True)
if libc.renameat2(-100, os.fsencode(sys.argv[1]), -100, os.fsencode(sys.argv[2]), 2):
    raise OSError(ctypes.get_errno(), 'exchange')
`, app, staged);
  flushDir(path.dirname(app));
  flushDir(path.dirname(staged));
}

const systemctl = (...args) => exec('systemctl', ...args);
const prop = (unit, key) => systemctl('show', unit, '--property=' + key, '--value');
function origins() {
  const revision = fs.readlinkSync(config + '/current');
  check(path.dirname(revision) === config && /^revision\.[a-zA-Z0-9]+$/.test(path.basename(revision)));
  trusted(revision, 0, true);
  const read = name => {
    const file = revision + '/' + name;
    trusted(file, 0);
    return fs.readFileSync(file, 'utf8').trim();
  };
  const signed = new URL(read('origin')), admin = new URL(read('admin-origin'));
  const common = read('common').split('\n');
  for (const value of ['BAOYING_ORIGIN=' + signed.origin, 'BAOYING_ADMIN_ORIGIN=' + admin.origin,
    'BAOYING_DATA_DIR=' + data + '/data', 'BAOYING_PORT=8790', 'BAOYING_PRIVATE_ADMIN=1',
    'BIIN_TLS_ROLE=hub', 'BIIN_UPSTREAM_PORT=8790', 'BIIN_TLS_LISTEN=0.0.0.0']) {
    check(common.includes(value) && common.filter(line => line.startsWith(value.split('=')[0] + '=')).length === 1);
  }
  for (const url of [signed, admin]) {
    check(url.protocol === 'https:' && url.href === url.origin + '/' && !isIP(url.hostname)
      && url.hostname.includes('.') && !url.hostname.endsWith('.localhost') && url.hostname.length <= 253
      && url.hostname.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)));
  }
  const port = Number(signed.port || 443);
  check(signed.hostname !== admin.hostname && signed.port === admin.port &&
    (port === 443 || port >= 1024) && ![8787, 8790].includes(port));
  const names = common.filter(line => /^\s*BIIN_PUBLIC_ORIGIN_ALIASES\s*=/.test(line));
  check(names.length <= 1 && (!names.length || names[0].startsWith('BIIN_PUBLIC_ORIGIN_ALIASES=')));
  const aliases = hubOriginAliases(signed.origin, names[0]?.slice('BIIN_PUBLIC_ORIGIN_ALIASES='.length));
  return { signed, admin, aliases };
}
function standardServices(beforeInstall = false) {
  trusted(base + '/.biin-350', 0);
  check(fs.readFileSync(base + '/.biin-350', 'utf8').trim() === 'biin-net');
  for (const file of ['start', 'front.mjs']) trusted(base + '/' + file, 0);
  for (const unit of [hub, edge]) {
    const name = unit.slice(0, -8), file = '/etc/systemd/system/' + unit;
    const dropIn = !beforeInstall && unit === hub ? file + '.d/biin-updates.conf' : '';
    trusted(file, 0);
    if (dropIn) trusted(dropIn, 0);
    const start = unit === hub ? base + '/start hub' : base + '/node ' + base + '/front.mjs';
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    check(prop(unit, 'FragmentPath') === file && prop(unit, 'DropInPaths') === dropIn &&
      prop(unit, 'User') === name && prop(unit, 'Group') === name &&
      prop(unit, 'ProtectSystem') === 'strict' && prop(unit, 'NoNewPrivileges') === 'yes' &&
      lines.includes('ExecStart=' + start) && lines.includes('EnvironmentFile=' + config + '/current/common'));
  }
  origins();
}
function healthy(version) {
  const { signed, admin, aliases } = origins();
  systemctl('is-active', '--quiet', hub);
  systemctl('is-active', '--quiet', edge);
  const curl = (...args) => exec('curl', '-q', '--noproxy', '*', '-s', '--connect-timeout', '2', '--max-time', '4', ...args);
  const result = JSON.parse(curl('-f', 'http://127.0.0.1:8790/health'));
  check(result.ok === true && result.hubVersion === version);
  const probe = (url, route, ...args) => {
    const port = url.port || '443';
    return curl('--resolve', url.hostname + ':' + port + ':127.0.0.1', '-o', '/dev/null', '-w', '%{http_code}',
      ...args, url.origin + route);
  };
  // Scope probes to this host, including the separately managed legacy TLS proxy.
  for (const alias of aliases) {
    const url = new URL(alias);
    const headers = curl('--resolve', url.hostname + ':' + (url.port || '443') + ':127.0.0.1',
      '-D', '-', '-o', '/dev/null', '-w', '%{http_code}', '-H', 'Content-Type: application/json',
      '--data', '{}', alias + '/v1/join').toLowerCase().split(/\r?\n/);
    check(headers.at(-1) === '401' && headers.includes('x-biin-signing-origin: ' + alias));
    check(probe(url, '/admin/') === '404');
  }
  check(probe(admin, '/admin/') === '200' && probe(admin, '/admin/state') === '401' &&
    probe(signed, '/admin/') === '404' && ['400', '401', '403'].includes(
      probe(signed, '/v1/releases/list', '-H', 'Content-Type: application/json', '--data', '{}')));
}
const services = {
  validate: standardServices,
  healthy,
  stop(unit) {
    systemctl('stop', unit);
    check(prop(unit, 'ActiveState') === 'inactive' && prop(unit, 'MainPID') === '0');
  },
  start(unit) { systemctl('start', unit); },
  ready(version) {
    for (let i = 0; i < 30; i++) {
      try { healthy(version); return; } catch { exec('sleep', '1'); }
    }
    throw new Error('健康检查失败。');
  },
};

// Dependencies are injected only in isolated tests. The installed entry point
// accepts no path, command or environment overrides from the web application.
export function runOnce({ base, queue, data, backups, runtime, owner, uid, services }) {
  const app = base + '/app', vault = base + '/.ota', key = base + '/updater/public.pem';
  const inbox = queue + '/inbox', ready = inbox + '/ready.biinhub', state = queue + '/private';
  const pending = state + '/pending', journal = state + '/transaction.json', current = state + '/current.json';
  const heartbeat = queue + '/heartbeat', blocked = state + '/blocked';
  const get = file => JSON.parse(fs.readFileSync(file, 'utf8'));
  const pulse = () => atomic(heartbeat, Date.now(), 0o644);
  for (const dir of [base, queue, state, vault, backups, runtime]) trusted(dir, owner, true);
  for (const dir of [state, vault, backups]) check(!(stat(dir).mode & 0o077));
  trusted(base + '/updater', owner, true);
  const box = stat(inbox);
  check(box?.isDirectory() && box.uid === owner && (box.mode & 0o777) === 0o770);
  trusted(key, owner);
  if (stat(blocked)) {
    fs.rmSync(heartbeat, { force: true });
    return;
  }
  let tx = { version: '', sha256: '' };
  function report(status, message) {
    atomic(queue + '/status.json', { status, version: tx.version, sha256: tx.sha256, message, updatedAt: new Date().toISOString() }, 0o644);
  }
  function stop() {
    services.stop(edge);
    services.stop(hub);
  }
  function start(version) {
    // A persistent interrupted transaction blocks normal boot. Only this
    // systemd invocation can temporarily permit a start for health probes.
    atomic(runtime + '/testing', true);
    services.start(hub);
    services.start(edge);
    services.ready(version);
  }
  function finish(version, status, message) {
    atomic(current, version);
    report(status, message);
    fs.unlinkSync(journal);
    flushDir(state);
  }
  function restore(reason = '上次升级意外中断。') {
    try {
      tx = get(journal);
      check(/^[a-f0-9-]{36}$/.test(tx.id) && /^[a-f0-9]{64}$/.test(tx.sha256));
      const staged = vault + '/' + tx.id + '/app';
      services.validate();
      const isOld = dir => String(fs.lstatSync(dir, { bigint: true }).ino) === tx.oldInode;
      trusted(app, owner, true);
      trusted(staged, owner, true);
      check(isOld(app) !== isOld(staged));
      if (isOld(staged)) {
        stop();
        exchange(app, staged);
      }
      start(tx.from);
      finish(tx.from, 'rolledBack', reason + '已恢复原程序，管理域名和协作服务检查均已通过。');
    } catch {
      fs.rmSync(heartbeat, { force: true });
      atomic(blocked, true);
      report('failed', '恢复检查未通过，已暂停自动升级。请联系部署人员检查中台服务和备份。');
    }
  }
  if (stat(journal)) {
    // The journal precedes removal of the claimed upload. Never apply it a
    // second time if power failed between these two durable operations.
    if (stat(pending)) fs.unlinkSync(pending);
    restore();
    if (!stat(blocked)) pulse();
    return;
  }
  pulse();
  if (!stat(pending)) {
    if (!stat(ready)) return;
    fs.renameSync(ready, pending);
    flushDir(state);
    flushDir(inbox);
  }
  let message = '升级包校验未通过，请确认签名和版本。';
  try {
    const from = stat(current) ? get(current) : HUB_VERSION;
    check(compareHubVersions(from, HUB_VERSION) >= 0);
    const pkg = verifyHubPackage(readUpload(pending, uid), fs.readFileSync(key), from);
    tx = { id: randomUUID(), version: pkg.version, sha256: pkg.sha256, from };
    report('running', '升级包已复验，正在检查中台和备份空间。');
    message = '中台环境检查未通过，请检查服务、域名、证书和磁盘空间。';
    services.validate();
    services.healthy(from);
    tx.oldInode = String(fs.lstatSync(app, { bigint: true }).ino);
    const work = vault + '/' + tx.id, backup = backups + '/' + tx.id;
    fs.mkdirSync(work, { mode: 0o700 });
    fs.mkdirSync(backup, { mode: 0o700 });
    const staged = work + '/app';
    stageProgram(app, staged, pkg.files, owner);
    // Prove this filesystem supports atomic exchange before stopping services.
    fs.mkdirSync(work + '/a');
    fs.mkdirSync(work + '/b');
    exchange(work + '/a', work + '/b');
    fs.rmdirSync(work + '/a');
    fs.rmdirSync(work + '/b');
    atomic(backup + '/transaction.json', tx);
    atomic(journal, tx);
    fs.unlinkSync(pending);
    flushDir(state);
    message = '服务未能正常停止。';
    stop();
    message = '备份未完成，请检查数据目录和磁盘空间。';
    snapshot(data, backup + '/biin-net.tar', uid);
    message = '程序切换未完成。';
    exchange(app, staged);
    message = '新版启动或健康检查未通过。';
    start(tx.version);
    finish(tx.version, 'success', '升级成功。中台、管理域名和协作服务检查均已通过。');
  } catch {
    if (stat(journal)) restore(message);
    else if (!tx.id || !stat(current) || get(current) !== tx.version) report('failed', message);
  } finally {
    // Never recurse into an inbox object supplied by the service account.
    if (stat(pending)?.isDirectory()) fs.renameSync(pending, state + '/rejected-' + randomUUID());
    else if (stat(pending)) fs.unlinkSync(pending);
    if (!stat(blocked)) pulse();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.umask(0o077);
    check(process.platform === 'linux' && process.getuid() === 0 &&
      process.argv[1] === base + '/updater/hub-updater.mjs');
    if (process.argv.length === 3 && process.argv[2] === '--preflight') {
      standardServices(true);
      healthy(HUB_VERSION);
      process.exit(0);
    }
    check(process.argv.length === 2);
    const uid = Number(exec('id', '-u', 'biin-net'));
    check(uid > 0 && stat(queue + '/inbox')?.gid === Number(exec('id', '-g', 'biin-net')));
    runOnce({ base, queue, data, backups, runtime: '/run/biin-net-updater', owner: 0, uid, services });
  } catch {
    process.stderr.write('中台升级器检查失败，请检查安装目录权限和事务记录。\n');
    process.exitCode = 1;
  }
}
