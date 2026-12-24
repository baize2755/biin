// Synthetic applications, keys and state only. Real signatures, bounded I/O, tar
// and directory exchange run under a temp directory. No system service is used.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { generateKeyPairSync, createHash } from 'node:crypto';
import { HUB_VERSION, HUB_FILES, MAX_HUB_PACKAGE, buildHubPackage } from '../network/hub-update.mjs';

const nextPatch = delta => HUB_VERSION.replace(/\d+$/, patch => String(Number(patch) + delta));
const installer = new URL('../deploy/cloud/install-hub-updater.sh', import.meta.url);
const runner = new URL('../deploy/cloud/hub-updater.mjs', import.meta.url);
const verifier = new URL('../network/hub-update.mjs', import.meta.url);
const linux = { skip: process.platform !== 'linux' };
const hub = 'biin-net.service', edge = 'biin-net-edge.service';
const keys = () => generateKeyPairSync('ed25519', {
  publicKeyEncoding: { format: 'pem', type: 'spki' },
  privateKeyEncoding: { format: 'pem', type: 'pkcs8' },
});
const read = file => fs.readFileSync(file, 'utf8');
const json = file => JSON.parse(read(file));
const mode = file => fs.lstatSync(file).mode & 0o777;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
function write(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o755 });
  fs.writeFileSync(file, value, { mode: 0o600 });
}
function scratch(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-updater-test-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
}
async function fixture(t) {
  const home = scratch(t), base = home + '/base', app = base + '/app', runtime = home + '/runtime';
  const data = home + '/biin-net', backup = home + '/backup', queue = home + '/queue';
  const ready = queue + '/inbox/ready.biinhub', pub = base + '/updater/public.pem';
  const db = data + '/data/baoying.sqlite3', signing = data + '/data/releases/signing.fixture';
  const rootKey = keys(), calls = [];
  for (const dir of [runtime, base + '/.ota', queue + '/inbox', queue + '/private', backup]) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  fs.chmodSync(queue + '/inbox', 0o770);
  write(pub, rootKey.publicKey);
  fs.copyFileSync(runner, base + '/updater/hub-updater.mjs');
  fs.copyFileSync(verifier, base + '/updater/hub-update.mjs');
  const { runOnce } = await import(pathToFileURL(base + '/updater/hub-updater.mjs'));
  write(db, 'synthetic state');
  write(signing, 'synthetic signing material');
  write(app + '/outside.txt', 'preserved');
  function make(dir, version) {
    for (const file of HUB_FILES) {
      write(dir + '/' + file, file === 'network/hub-update.mjs'
        ? "export const HUB_VERSION='" + version + "';\nthrow new Error('Never import the supplied verifier');"
        : 'fixture ' + version);
    }
  }
  make(app, HUB_VERSION);
  const upload = (version = nextPatch(1), key = rootKey.privateKey) => {
    make(home + '/source', version);
    const bytes = buildHubPackage(home + '/source', key, '模拟更新');
    write(ready, bytes);
    return bytes;
  };
  const services = {
    validate() { calls.push('validate'); },
    healthy(version) { calls.push('healthy ' + version); },
    stop(unit) { calls.push('stop ' + unit); },
    start(unit) { calls.push('start ' + unit); },
    ready(version) { calls.push('ready ' + version); },
  };
  const options = { base, queue, data, backups: backup, runtime, owner: process.getuid(), uid: process.getuid(), services };
  const run = () => runOnce(options);
  const status = () => json(queue + '/status.json');
  return { home, app, base, backup, queue, data, runtime, ready, db, signing, pub, services, calls, options, upload, run, status };
}

test('one-shot worker checks the signed version, snapshots stopped state and atomically switches only the app', linux, async t => {
  const f = await fixture(t);
  const before = digest(read(f.base + '/updater/hub-update.mjs'));
  f.run();
  assert.equal(mode(f.queue + '/heartbeat'), 0o644);
  assert.deepEqual(f.calls, []);
  const bytes = f.upload();
  f.run();
  assert.deepEqual(f.calls, ['validate', 'healthy ' + HUB_VERSION, 'stop ' + edge, 'stop ' + hub,
    'start ' + hub, 'start ' + edge, 'ready ' + nextPatch(1)]);
  assert.equal(f.status().status, 'success');
  assert.equal(f.status().sha256, digest(bytes));
  assert.equal(f.status().version, nextPatch(1));
  assert.ok(Number.isFinite(Date.parse(f.status().updatedAt)));
  assert.equal(mode(f.queue + '/status.json'), 0o644);
  assert.equal(fs.existsSync(f.ready), false);
  assert.equal(fs.existsSync(f.queue + '/private/transaction.json'), false);
  assert.equal(read(f.app + '/network/control.html'), 'fixture ' + nextPatch(1));
  assert.equal(read(f.app + '/outside.txt'), 'preserved');
  assert.equal(mode(f.app + '/network/control.html'), 0o644);
  assert.equal(digest(read(f.base + '/updater/hub-update.mjs')), before);
  const [id] = fs.readdirSync(f.backup);
  const archive = f.backup + '/' + id + '/biin-net.tar';
  assert.equal(mode(archive), 0o600);
  assert.equal(mode(path.dirname(archive)), 0o700);
  assert.equal(read(f.base + '/.ota/' + id + '/app/network/control.html'), 'fixture ' + HUB_VERSION);
  for (const file of [f.db, f.signing]) {
    const relative = path.relative(f.home, file);
    assert.equal(execFileSync('/usr/bin/tar', ['-xOf', archive, relative], { encoding: 'utf8' }), read(file));
  }
  assert.doesNotMatch(read(f.queue + '/status.json'), /synthetic|fixture|BEGIN|\/tmp/);
  f.calls.length = 0;
  write(f.ready, bytes);
  f.run();
  assert.equal(f.status().status, 'failed');
  assert.deepEqual(f.calls, []);
  f.upload(nextPatch(2));
  f.run();
  assert.equal(f.status().status, 'success');
  assert.equal(f.calls[1], 'healthy ' + nextPatch(1));
});

test('reject alternate key, tampering, linked, special and oversized inbox files before stopping anything', linux, async t => {
  const f = await fixture(t);
  const attempt = () => {
    f.run();
    assert.equal(f.status().status, 'failed');
    assert.equal(fs.existsSync(f.ready), false);
    assert.deepEqual(f.calls, []);
  };
  f.upload(nextPatch(1), keys().privateKey);
  attempt();
  const bytes = f.upload();
  bytes[bytes.length - 1] ^= 1;
  write(f.ready, bytes);
  attempt();
  fs.symlinkSync(f.db, f.ready);
  attempt();
  fs.linkSync(f.db, f.ready);
  attempt();
  fs.mkdirSync(f.ready);
  attempt();
  execFileSync('mkfifo', [f.ready]);
  attempt();
  write(f.ready, 'x');
  fs.truncateSync(f.ready, MAX_HUB_PACKAGE + 1);
  attempt();
  assert.equal(read(f.db), 'synthetic state');
  assert.equal(fs.readdirSync(f.backup).length, 0);
});

test('untrusted app file or failed preflight aborts without stopping services', linux, async t => {
  const f = await fixture(t);
  fs.symlinkSync(f.db, f.app + '/unexpected');
  f.upload();
  f.run();
  assert.equal(f.status().status, 'failed');
  fs.unlinkSync(f.app + '/unexpected');
  f.services.healthy = () => { throw Error('TLS rejected'); };
  f.upload();
  f.run();
  assert.equal(f.status().status, 'failed');
  assert.ok(!f.calls.some(call => call.startsWith('stop')));
  assert.equal(read(f.db), 'synthetic state');
});

test('aborted backup restarts old program, no inspection through data links', linux, async t => {
  const f = await fixture(t);
  fs.symlinkSync(f.pub, f.data + '/outside-link');
  f.upload();
  f.run();
  assert.equal(f.status().status, 'rolledBack');
  assert.equal(f.calls.at(-1), 'ready ' + HUB_VERSION);
  assert.equal(read(f.app + '/network/control.html'), 'fixture ' + HUB_VERSION);
  assert.ok(!fs.existsSync(f.backup + '/' + fs.readdirSync(f.backup)[0] + '/biin-net.tar'));
});

test('failed post-switch probe restores old program, keeps both copies and live data', linux, async t => {
  const f = await fixture(t);
  const { ready } = f.services;
  f.services.ready = version => {
    if (version !== HUB_VERSION) {
      write(f.db, 'state after switch');
      throw Error('new program not healthy');
    }
    ready(version);
  };
  f.upload();
  f.run();
  assert.equal(f.status().status, 'rolledBack');
  assert.deepEqual(f.calls.slice(-5), ['stop ' + edge, 'stop ' + hub, 'start ' + hub, 'start ' + edge, 'ready ' + HUB_VERSION]);
  assert.equal(read(f.app + '/network/control.html'), 'fixture ' + HUB_VERSION);
  assert.equal(read(f.db), 'state after switch');
  assert.equal(read(f.base + '/.ota/' + fs.readdirSync(f.backup)[0] + '/app/network/control.html'), 'fixture ' + nextPatch(1));
  assert.equal(json(f.queue + '/private/current.json'), HUB_VERSION);
});

test('restarting after an abrupt exit before or after switch recovers without reapplying the interrupted upload', linux, async t => {
  for (const when of ['stop', 'start']) {
    const f = await fixture(t);
    f.upload();
    // Child exits without finally/cleanup, like a killed updater. No command
    // other than the filesystem tools can be reached by these injected methods.
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import { runOnce } from '${pathToFileURL(f.base + '/updater/hub-updater.mjs').href}';
      const options = JSON.parse(process.argv[1]);
      options.services = {validate(){},healthy(){},stop(){},start(){},ready(){}};
      options.services[process.argv[2]] = () => process.exit(77);
      runOnce(options);
    `, JSON.stringify(f.options), when]);
    assert.equal(child.status, 77, String(child.stderr));
    assert.equal(f.status().status, 'running');
    assert.ok(fs.existsSync(f.queue + '/private/transaction.json'));
    f.run();
    assert.equal(f.status().status, 'rolledBack');
    assert.equal(read(f.app + '/network/control.html'), 'fixture ' + HUB_VERSION);
    assert.equal(f.calls.at(-1), 'ready ' + HUB_VERSION);
    f.run();
    assert.equal(f.status().status, 'rolledBack');
  }
});

test('unhealthy rollback preserves journal, disables heartbeat and blocks subsequent requests', linux, async t => {
  const f = await fixture(t);
  f.services.ready = () => { throw Error('unhealthy'); };
  f.upload();
  f.run();
  assert.equal(f.status().status, 'failed');
  assert.ok(fs.existsSync(f.queue + '/private/transaction.json'));
  assert.ok(!fs.existsSync(f.queue + '/heartbeat'));
  f.calls.length = 0;
  f.upload(nextPatch(2));
  f.run();
  assert.deepEqual(f.calls, []);
  assert.ok(!fs.existsSync(f.queue + '/heartbeat'));
});

// Mirror the fixed paths only in disposable source copies. Production does not
// have a test mode, a service override, or a way to execute an uploaded command.
test('first install verifies both domains, rejects keys and existing installs, enables only the updater timer', linux, t => {
  const home = scratch(t), release = home + '/release', scripts = release + '/deploy/cloud';
  const base = home + '/opt/biin-net', units = home + '/etc/systemd/system', cfg = home + '/etc/biin-net';
  const rev = cfg + '/revision.test', pub = home + '/public.pem', mocks = home + '/mocks', log = home + '/calls';
  const script = scripts + '/install-hub-updater.sh', queue = home + '/var/lib/biin-net-updates';
  for (const dir of [home + '/run/systemd/system', home + '/var/lib', home + '/var/backups', rev, units, base]) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o755 });
  }
  const redirect = text => text.replace(/\/(etc\/systemd\/system|etc\/biin-net|opt\/biin-net|var\/lib|var\/backups|run\/systemd|run\/biin-)/g, home + '/$1');
  const source = redirect(read(installer))
    .replace('export PATH=', 'export PATH=' + mocks + ':')
    .replace('$EUID == 0', '$EUID -ge 0')
    .replace('while [[ $p != / ]]', 'while [[ $p == "' + home + '"/* ]]')
    .replace('"$p") == 0', '"$p") == "$EUID"')
    .replaceAll('-o root -g biin-net ', '')
    .replace('[[ $node =~ ^/(usr|opt)/[a-zA-Z0-9./_+-]+$', '[[ $node == "' + process.execPath + '"');
  assert.ok(source.includes('exec 9>' + home + '/run/biin-deploy.lock'));
  assert.ok(source.includes('units=' + units) && source.includes('base=' + base) && source.includes('queue=' + queue));
  write(script, source);
  const worker = redirect(read(runner))
    .replace('process.getuid() === 0', 'process.getuid() >= 0')
    .replace('s.uid === owner', 's.uid === process.getuid()')
    .replace("execFileSync('/usr/bin/' + program", "execFileSync('" + mocks + "/' + program");
  assert.ok(!worker.includes("execFileSync('/usr/bin/'"));
  write(scripts + '/hub-updater.mjs', worker);
  const mock = (name, content) => {
    write(mocks + '/' + name, '#!/bin/bash\nset -eu\necho "' + name + ' $*" >>' + log + '\n' + content + '\n');
    fs.chmodSync(mocks + '/' + name, 0o700);
  };
  mock('id', 'if [[ $2 == biin-net ]]; then echo 2001; else echo 2002; fi');
  mock('systemctl', `
    [[ $1 == show ]] || exit 0
    case "$3" in
      -p) echo not-found ;;
      --property=FragmentPath) echo "${units}/$2" ;;
      --property=DropInPaths) ;;
      --property=Group|--property=User) basename "$2" .service ;;
      --property=ProtectSystem) echo strict ;;
      --property=NoNewPrivileges) echo yes ;;
      *) exit 2 ;;
    esac`);
  mock('curl', `
    case "$*" in
      *127.0.0.1:8790/health) echo '{"ok":true,"hubVersion":"${HUB_VERSION}"}' ;;
      *hub.example.org:9443/admin/) echo 404 ;;
      *hub.example.org/admin/) echo 404 ;;
      *hub.example.org/v1/join)
        test ! -e "${home}/old-redirect" || { echo 308; exit 0; }
        printf 'x-biin-signing-origin: https://hub.example.org\r\n\r\n401' ;;
      *hub.example.org:9443/v1/releases/list) echo 401 ;;
      *admin.example.org:9443/admin/state) echo 401 ;;
      *admin.example.org:9443/admin/) test ! -e "${home}/bad-cert" && echo 200 ;;
      *) exit 2 ;;
    esac`);
  fs.symlinkSync(process.execPath, base + '/node');
  fs.symlinkSync(rev, cfg + '/current');
  for (const file of ['start', 'front.mjs', '.biin-350']) write(base + '/' + file, 'biin-net');
  for (const dir of [release, base + '/app']) {
    write(dir + '/network/hub-update.mjs', read(verifier));
    write(dir + '/network/hub-upgrade-api.mjs', '// synthetic adapter');
  }
  for (const unit of [hub, edge]) {
    const cmd = unit === hub ? base + '/start hub' : base + '/node ' + base + '/front.mjs';
    write(units + '/' + unit, 'ExecStart=' + cmd + '\nEnvironmentFile=' + cfg + '/current/common\n');
  }
  const sign = 'https://hub.example.org:9443', admin = 'https://admin.example.org:9443';
  write(rev + '/origin', sign);
  write(rev + '/admin-origin', admin);
  write(rev + '/common', ['BAOYING_ORIGIN=' + sign, 'BAOYING_ADMIN_ORIGIN=' + admin,
    'BAOYING_DATA_DIR=' + home + '/var/lib/biin-net/data', 'BAOYING_PORT=8790', 'BAOYING_PRIVATE_ADMIN=1',
    'BIIN_TLS_ROLE=hub', 'BIIN_UPSTREAM_PORT=8790', 'BIIN_TLS_LISTEN=0.0.0.0'].join('\n'));
  const execute = () => spawnSync('bash', [script, pub], { encoding: 'utf8' });
  const pair = keys();
  write(pub, pair.privateKey);
  assert.notEqual(execute().status, 0);
  assert.ok(!fs.existsSync(base + '/updater'));
  write(pub, pair.publicKey);
  write(home + '/bad-cert', 'reject');
  assert.notEqual(execute().status, 0);
  assert.ok(!fs.existsSync(base + '/updater'));
  assert.ok(!fs.existsSync(queue));
  fs.unlinkSync(home + '/bad-cert');
  fs.appendFileSync(rev + '/common', '\nBIIN_PUBLIC_ORIGIN_ALIASES=https://hub.example.org\n');
  write(home + '/old-redirect', 'reject');
  assert.notEqual(execute().status, 0);
  assert.ok(!fs.existsSync(base + '/updater'));
  fs.unlinkSync(home + '/old-redirect');
  const result = execute();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(mode(queue), 0o750);
  assert.equal(mode(queue + '/inbox'), 0o770);
  assert.equal(mode(queue + '/private'), 0o700);
  assert.equal(read(base + '/updater/public.pem'), pair.publicKey);
  assert.equal(mode(base + '/updater/public.pem'), 0o644);
  assert.equal(mode(base + '/updater/hub-updater.mjs'), 0o600);
  assert.match(read(units + '/biin-net-updater.service'), /flock -n -E 0 .*biin-deploy.lock/);
  assert.match(read(units + '/biin-net-updater.timer'), /OnUnitInactiveSec=20s/);
  assert.match(read(units + '/' + hub + '.d/biin-updates.conf'), /ReadWritePaths=.*updates\/inbox/);
  assert.match(read(log), /systemctl enable --now biin-net-updater.timer/);
  assert.doesNotMatch(read(log), /systemctl (?:stop|restart|start) /);
  assert.match(read(log), /--resolve hub.example.org:9443:127.0.0.1/);
  assert.match(read(log), /--resolve hub.example.org:443:127.0.0.1/);
  assert.match(read(log), /--resolve admin.example.org:9443:127.0.0.1/);
  write(pub, keys().publicKey);
  assert.notEqual(execute().status, 0);
  assert.equal(read(base + '/updater/public.pem'), pair.publicKey);
});

test('console preview and confirmation hand off to the worker, then read its completion report', linux, async t => {
  const { createHubUpgrade } = await import('../network/hub-upgrade-api.mjs');
  const f = await fixture(t);
  const api = createHubUpgrade({ queue: f.queue, keyFile: f.pub });
  const state = () => api.handle({ req: { method: 'GET' }, action: 'status', sessionKey: 'test' });
  assert.equal((await state()).enabled, false);
  f.run();
  assert.equal((await state()).enabled, true);
  const bytes = f.upload();
  fs.unlinkSync(f.ready);
  const events = [];
  const session = { sessionKey: 'test', authorize() {}, record: event => events.push(event) };
  const req = {
    method: 'POST', headers: { 'content-type': 'application/octet-stream' },
    async *[Symbol.asyncIterator]() { yield bytes; },
  };
  const preview = await api.handle({ ...session, req, action: 'upload' });
  assert.equal(preview.status, 'staged');
  f.run();
  assert.deepEqual(f.calls, []);
  await api.handle({ ...session, req, action: 'apply', readJson: async () => ({ sha256: preview.sha256 }) });
  assert.equal((await state()).status, 'queued');
  f.run();
  const done = await state();
  assert.equal(done.status, 'success');
  assert.equal(done.sha256, digest(bytes));
  assert.deepEqual(events, ['hub.update.upload', 'hub.update.apply']);
});
