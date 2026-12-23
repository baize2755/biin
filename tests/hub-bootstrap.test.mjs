// The bootstrap has no production path override. Redirect fixed locations in a
// disposable copy, simulate only the service manager and the external probes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { HUB_FILES, HUB_VERSION } from '../network/hub-update.mjs';

const bootstrap = new URL('../deploy/cloud/bootstrap-hub.sh', import.meta.url);
const linux = { skip: process.platform !== 'linux' };
const hub = 'biin-net.service', edge = 'biin-net-edge.service';
const read = file => fs.readFileSync(file, 'utf8');
const sign = 'https://hub.example.org:9443', admin = 'https://admin.example.org:9443';
function write(file, bytes, mode = 0o600) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o755 });
  fs.writeFileSync(file, bytes, { mode });
}
function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'biin-bootstrap-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const release = home + '/release', scripts = release + '/deploy/cloud';
  const base = home + '/opt/biin-net', app = base + '/app', data = home + '/var/lib/biin-net';
  const units = home + '/etc/systemd/system', cfg = home + '/etc/biin-net', revision = cfg + '/revision.old';
  const backup = home + '/var/backups', tool = scripts + '/bootstrap-hub.sh', mocks = home + '/mocks';
  const trace = home + '/trace', dbFile = data + '/data/baoying.sqlite3';
  const mock = (cmd, body) => write(mocks + '/' + cmd, '#!/bin/bash\nset -eu\n' + body + '\n', 0o700);
  for (const dir of [home + '/run/systemd/system', backup, data + '/data', units, revision, app]) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  write(base + '/.biin-350', 'biin-net\n');
  fs.symlinkSync(process.execPath, base + '/node');
  for (const name of ['front.mjs', 'preflight.mjs', 'setup.sh', 'start']) write(base + '/' + name, '// base fixture\n', 0o755);
  for (const file of HUB_FILES) {
    if (!['network/hub-update.mjs', 'network/hub-upgrade-api.mjs'].includes(file)) write(app + '/' + file, '// old ' + file + '\n');
    const source = file === 'network/hub-update.mjs'
      ? read(new URL('../network/hub-update.mjs', import.meta.url))
      : '// new ' + file + '\n';
    write(release + '/' + file, source);
  }
  write(app + '/lib/ledger.mjs', "export const VERSION = '3.6.0';\n");
  write(app + '/untouched', 'keep this file');
  write(release + '/untouched', 'must not replace the old file');
  write(release + '/extra.mjs', 'throw Error()');
  write(revision + '/origin', sign + '\n');
  write(revision + '/admin-origin', admin + '\n');
  write(revision + '/common', ['BAOYING_ORIGIN=' + sign, 'BAOYING_ADMIN_ORIGIN=' + admin,
    'BAOYING_DATA_DIR=' + data + '/data', 'BAOYING_PORT=8790', 'BAOYING_PRIVATE_ADMIN=1',
    'BIIN_TLS_ROLE=hub', 'BIIN_UPSTREAM_PORT=8790', 'BIIN_TLS_LISTEN=0.0.0.0', ''].join('\n'));
  write(revision + '/tls.crt', 'certificate fixture');
  write(revision + '/tls.key', 'tls fixture');
  fs.symlinkSync(revision, cfg + '/current');
  write(data + '/data/releases/key.fixture', 'signed release fixture');
  const db = new DatabaseSync(dbFile);
  db.exec('CREATE TABLE config(key TEXT PRIMARY KEY, value TEXT)');
  db.prepare('INSERT INTO config VALUES (?,?)').run('origin', sign);
  db.close();
  for (const unit of [hub, edge]) {
    const exec = unit === hub ? base + '/start hub' : base + '/node ' + base + '/front.mjs';
    const user = unit.slice(0, -8);
    write(units + '/' + unit, ['[Service]', 'User=' + user, 'Group=' + user,
      'EnvironmentFile=' + cfg + '/current/common', 'ProtectSystem=strict', 'NoNewPrivileges=true',
      'ExecStart=' + exec, 'WorkingDirectory=' + (unit === hub ? app : cfg + '/current'), ''].join('\n'));
    write(home + '/' + unit, 'active');
  }
  write(trace, '');
  mock('systemctl', `
    action=$1; shift
    if [[ $action == daemon-reload ]]; then echo reload >>"${trace}"; exit 0; fi
    if [[ $action == show ]]; then
      unit=$1; prop=$2
      if [[ $prop == -p ]]; then prop=$3; else prop=\${prop#--property=}; fi
      case "$prop" in
        User|Group) basename "$unit" .service ;;
        DropInPaths) if [[ -f "${home}/custom" ]]; then echo custom.conf; fi ;;
        FragmentPath) echo "${units}/$unit" ;;
        ActiveState) cat "${home}/$unit" ;;
        MainPID) echo 0 ;;
        ProtectSystem) echo strict ;;
        NoNewPrivileges) echo yes ;;
        LoadState) echo loaded ;;
        *) exit 3 ;;
      esac
      exit 0
    fi
    if [[ $action == is-active && $1 == --quiet ]]; then shift; fi
    for unit in "$@"; do
      case "$unit" in biin-net.service|biin-net-edge.service) ;; *) exit 4 ;; esac
      case "$action" in
        is-active) [[ $(cat "${home}/$unit") == active ]] ;;
        start|stop)
          echo "$action $unit" >>"${trace}"
          if [[ $action == start && $unit == biin-net.service && -f "${home}/run/systemd/system/biin-net.service.d/biin-bind.conf" ]]; then
            grep -Fxq "Environment=BAOYING_BIND_LOCAL=1" "${home}/run/systemd/system/biin-net.service.d/biin-bind.conf"
            echo bind >>"${trace}"
            rm -f "${home}/local"
          fi
          if [[ $action == start ]]; then printf active; else printf inactive; fi >"${home}/$unit" ;;
        *) exit 5 ;;
      esac
    done`);
  mock('sleep', 'exit 0');
  mock('curl', `
    if [[ -f "${app}/network/hub-update.mjs" ]]; then echo '{"ok":true,"hubVersion":"${HUB_VERSION}"}'
    else echo '{"ok":true}'; fi`);
  write(scripts + '/check-hub-invites.mjs', `
    import fs from 'node:fs';
    const config = process.argv[2] === '--config-only';
    fs.appendFileSync('${trace}', config ? 'config\\n' : 'online\\n');
    if (config && fs.existsSync('${home}/binding-changed') && fs.readFileSync('${home}/${hub}', 'utf8') === 'inactive') process.exit(0);
    if (config && fs.existsSync('${home}/local')) process.exit(2);
    if (!config && fs.existsSync('${home}/bad-probe') && fs.existsSync('${app}/network/hub-update.mjs')) process.exit(1);
  `);
  const source = read(bootstrap)
    .replace('export PATH=', 'export PATH=' + mocks + ':')
    .replace('$EUID == 0', '$EUID -ge 0')
    .replace('for i in {1..25}', 'for i in {1..2}')
    .replaceAll('$(stat -c \'%u\' "$base") == 0', '$(stat -c \'%u\' "$base") == "$EUID"')
    .replaceAll('-user root', '-uid "$EUID"')
    .replace(/\/(etc\/systemd\/system|etc\/biin-net|opt\/biin-net|var\/lib|var\/backups|run\/systemd|run\/biin-)/g, home + '/$1')
    .replace('-C / "', '-C "' + home + '" "').replaceAll('#/}', '#' + home + '/}');
  assert.ok(source.includes('base=' + base) && source.includes('cfg=' + cfg) && source.includes('units=' + units));
  assert.ok(source.includes('data=' + data) && source.includes('exec 9>' + home + '/run/biin-deploy.lock'));
  assert.ok(source.includes('-C "' + home + '"') && !source.includes('-C / '));
  write(tool, source);
  const run = (...args) => {
    const result = spawnSync('bash', [tool, ...args], {
      encoding: 'utf8', timeout: 20000, cwd: home, env: { HOME: home, PATH: '/usr/bin:/bin' },
    });
    assert.ifError(result.error);
    return result;
  };
  const calls = () => read(trace).trim().split('\n').filter(Boolean);
  const work = () => base + '/' + fs.readdirSync(base).find(name => name.startsWith('.bootstrap.'));
  const verifyState = () => {
    assert.equal(fs.readlinkSync(cfg + '/current'), revision);
    assert.equal(read(revision + '/tls.key'), 'tls fixture');
    assert.equal(read(data + '/data/releases/key.fixture'), 'signed release fixture');
    assert.equal(read(home + '/' + hub), 'active');
    assert.equal(read(home + '/' + edge), 'active');
    assert.equal(fs.existsSync(home + '/run/systemd/system/biin-net.service.d'), false);
    assert.ok(!read(revision + '/common').includes('BAOYING_BIND_LOCAL'));
    const db = new DatabaseSync(dbFile, { readOnly: true });
    try { assert.equal(db.prepare("SELECT value FROM config WHERE key='origin'").get().value, sign); }
    finally { db.close(); }
  };
  return { home, app, release, cfg, units, backup, data, base, calls, run, work, verifyState };
}

test('first hub bootstrap preserves a verified cold archive, overlays only program files and leaves the two domains intact', linux, t => {
  const f = fixture(t);
  const result = f.run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.deepEqual(f.calls(), ['config', 'stop ' + edge, 'stop ' + hub, 'config', 'start ' + hub, 'start ' + edge, 'online']);
  for (const file of HUB_FILES) assert.equal(read(f.app + '/' + file), read(f.release + '/' + file));
  assert.equal(read(f.app + '/untouched'), 'keep this file');
  assert.equal(fs.existsSync(f.app + '/extra.mjs'), false);
  assert.equal(read(f.work() + '/previous/network/control.html'), '// old network/control.html\n');
  const saved = fs.readdirSync(f.backup);
  assert.equal(saved.length, 1);
  const archive = f.backup + '/' + saved[0] + '/hub.tar';
  assert.equal(fs.statSync(path.dirname(archive)).mode & 0o777, 0o700);
  const contents = spawnSync('tar', ['-tf', archive], { encoding: 'utf8' });
  assert.equal(contents.status, 0, contents.stderr);
  for (const file of ['opt/biin-net/app/network/control.html', 'var/lib/biin-net/data/baoying.sqlite3',
    'var/lib/biin-net/data/releases/key.fixture', 'etc/biin-net/revision.old/tls.key',
    'etc/systemd/system/' + hub, 'etc/systemd/system/' + edge]) {
    assert.ok(contents.stdout.split('\n').includes(file), file);
  }
  f.verifyState();
  const before = f.calls();
  assert.notEqual(f.run().status, 0);
  assert.deepEqual(f.calls(), before);
});

test('failed public endpoint verification restores old app and retains failed program and backup', linux, t => {
  const f = fixture(t);
  write(f.home + '/bad-probe', 'reject');
  const result = f.run();
  assert.notEqual(result.status, 0);
  assert.equal(read(f.app + '/network/control.html'), '// old network/control.html\n');
  assert.equal(fs.existsSync(f.app + '/network/hub-update.mjs'), false);
  assert.equal(read(f.work() + '/failed/network/control.html'), '// new network/control.html\n');
  assert.equal(fs.readdirSync(f.backup).length, 1);
  assert.deepEqual(f.calls().slice(-4), ['stop ' + edge, 'stop ' + hub, 'start ' + hub, 'start ' + edge]);
  f.verifyState();
});

test('only an explicit first local binding allows one temporary override, followed by clean restart and fresh probe', linux, t => {
  const f = fixture(t);
  assert.notEqual(f.run('--bind-local').status, 0);
  write(f.home + '/local', 'first binding required');
  assert.notEqual(f.run().status, 0);
  assert.deepEqual(f.calls(), ['config', 'config']);
  assert.deepEqual(fs.readdirSync(f.backup), []);
  const result = f.run('--bind-local');
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(f.calls().filter(call => call === 'bind').length, 1);
  assert.equal(f.calls().filter(call => call === 'online').length, 2);
  assert.equal(f.calls().filter(call => call === 'reload').length, 2);
  assert.deepEqual(f.calls().slice(-5), ['stop ' + edge, 'stop ' + hub, 'start ' + hub, 'start ' + edge, 'online']);
  f.verifyState();
});

test('custom units, links in installed app or unexpected flags never reach a service stop', linux, t => {
  const f = fixture(t);
  assert.notEqual(f.run('--unsupported').status, 0);
  write(f.home + '/custom', 'unexpected unit override');
  assert.notEqual(f.run().status, 0);
  fs.unlinkSync(f.home + '/custom');
  fs.symlinkSync(f.data + '/data/baoying.sqlite3', f.app + '/bad-link');
  assert.notEqual(f.run().status, 0);
  fs.unlinkSync(f.app + '/bad-link');
  fs.unlinkSync(f.cfg + '/current/admin-origin');
  assert.notEqual(f.run().status, 0);
  assert.deepEqual(f.calls(), []);
  assert.deepEqual(fs.readdirSync(f.backup), []);
  f.verifyState();
});

test('a changed binding result after the cold backup aborts before installing a temporary override', linux, t => {
  const f = fixture(t);
  write(f.home + '/local', 'binding required initially');
  write(f.home + '/binding-changed', 'new deployment state');
  const result = f.run('--bind-local');
  assert.notEqual(result.status, 0);
  assert.deepEqual(f.calls(), ['config', 'stop ' + edge, 'stop ' + hub, 'config', 'start ' + hub, 'start ' + edge]);
  assert.equal(read(f.app + '/network/control.html'), '// old network/control.html\n');
  f.verifyState();
});
