import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const signed = 'https://network.example.org:9443';
const admin = 'https://admin.example.org:9443';

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'biin-hub-upgrade-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const base = path.join(home, 'opt/biin-net');
  const data = path.join(home, 'var/lib/biin-net');
  const cfg = path.join(home, 'etc/biin-net');
  const units = path.join(home, 'etc/systemd/system');
  const backups = path.join(home, 'var/backups');
  const scripts = path.join(home, 'release/deploy/cloud');
  const mocks = path.join(home, 'commands');
  const revision = path.join(cfg, 'revision.old');
  const sql = path.join(data, 'data/baoying.sqlite3');
  const tool = path.join(scripts, 'upgrade-hub-admin.sh');
  const maintenance = '--maintenance-confirmed';

  function write(file, content, mode = 0o600) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content, { mode });
  }

  function mock(command, body) {
    write(path.join(mocks, command), `#!/bin/bash\nset -eu\n${body}\n`, 0o700);
  }

  // Redirect fixed system paths only in the copy under test. The installed tool
  // takes no option or environment override for privileged paths.
  const source = fs.readFileSync(new URL('../deploy/cloud/upgrade-hub-admin.sh', import.meta.url), 'utf8')
    .replace('export PATH=', `export PATH=${mocks}:`)
    .replace('[[ $EUID == 0 ]]', '[[ $EUID -ge 0 ]]')
    .replace('== \'0 700\'', '== "$EUID 700"')
    .replace('/run/systemd/system', `${home}/run/systemd/system`)
    .replace('/run/biin-deploy.lock', `${home}/run/biin-deploy.lock`)
    .replace('base=/opt/biin-net', `base=${base}`)
    .replace('data=/var/lib/biin-net', `data=${data}`)
    .replace('cfg=/etc/biin-net', `cfg=${cfg}`)
    .replace('units=/etc/systemd/system', `units=${units}`)
    .replace('backup_parent=/var/backups', `backup_parent=${backups}`);
  write(tool, source);
  fs.mkdirSync(path.join(home, 'run/systemd/system'), { recursive: true });
  fs.mkdirSync(backups, { recursive: true });
  write(path.join(base, '.biin-350'), 'biin-net\n');
  write(path.join(base, 'app/lib/ledger.mjs'), "export const VERSION = '3.5.0';\n");
  write(path.join(base, 'app/network/control.html'), 'previous program');
  for (const name of ['front.mjs', 'preflight.mjs', 'setup.sh']) write(path.join(base, name), 'previous program');
  fs.symlinkSync(process.execPath, path.join(base, 'node'));
  write(path.join(revision, 'origin'), `${signed}\n`);
  write(path.join(revision, 'common'), `BAOYING_ORIGIN=${signed}\nBAOYING_DATA_DIR=${data}/data\nBAOYING_PORT=8790\n`);
  write(path.join(revision, 'tls.crt'), 'old certificate');
  write(path.join(revision, 'tls.key'), 'old key');
  fs.symlinkSync(revision, path.join(cfg, 'current'));
  write(path.join(home, 'new.crt'), 'new certificate');
  write(path.join(home, 'new.key'), 'new key');
  write(path.join(data, 'data/releases/release-marker'), 'original release bytes');
  const db = new DatabaseSync(sql);
  db.exec(`CREATE TABLE config(key TEXT PRIMARY KEY,value TEXT);
    CREATE TABLE by_admins(username TEXT PRIMARY KEY);
    INSERT INTO by_admins VALUES ('original-owner');`);
  db.prepare('INSERT INTO config VALUES (?, ?)').run('origin', signed);
  db.close();

  for (const svc of ['biin-net.service', 'biin-net-edge.service']) {
    const start = svc === 'biin-net.service' ? `${base}/start hub` : `${base}/node ${base}/front.mjs`;
    write(path.join(units, svc), `EnvironmentFile=${cfg}/current/common\nExecStart=${start}\n`);
    write(path.join(home, svc), 'active');
  }

  const release = path.join(home, 'release');
  for (const f of ['start.mjs', 'network/operate.mjs', 'network/control.mjs', 'tools/placeholder', 'desktop/placeholder', 'cloud/windows-private.mjs']) {
    write(path.join(release, f), '// prebuilt fixture\n');
  }
  write(path.join(release, 'lib/ledger.mjs'), "export const VERSION = '3.5.0';\n");
  write(path.join(release, 'network/control.html'), 'new program');
  write(path.join(scripts, 'front.mjs'), '// mock edge\n');
  write(path.join(scripts, 'preflight.mjs'), `
    const url = new URL(process.argv[2]);
    if (process.argv[3]) console.log('fingerprint placeholder');
    else console.log(url.origin, 'domain', url.hostname, Number(url.port || 443));
  `);
  write(path.join(scripts, 'setup.sh'), `#!/bin/bash
set -eu
[[ $1 == hub-renew && $2 == ${signed} && $3 == --admin-origin && $4 == ${admin} ]]
[[ $(cat '${home}/biin-net.service') == inactive && $(cat '${home}/biin-net-edge.service') == inactive ]]
[[ /proc/$$/fd/9 -ef '${home}/run/biin-deploy.lock' ]]
flock -n 9
cp -a '${revision}' '${cfg}/revision.new'
printf '%s\\n' "$4" >'${cfg}/revision.new/admin-origin'
printf '%s' 'new certificate' >'${cfg}/revision.new/tls.crt'
ln -sfn '${cfg}/revision.new' '${cfg}/current'
ln -sfn '${revision}' '${cfg}/previous'
if [[ \${BIIN_FAIL_RENEW:-0} == 1 ]]; then exit 91; fi
systemctl start biin-net.service biin-net-edge.service
`);

  mock('systemctl', `
cmd=$1; shift
if [[ $cmd == is-active ]]; then shift; fi
for svc in "$@"; do
 case "$svc" in biin-net.service|biin-net-edge.service) ;; *) exit 2 ;; esac
 case "$cmd" in
  show)
   case "$3" in
    FragmentPath) printf '%s/%s\\n' '${units}' "$svc" ;;
    User) printf '%s\\n' "\${svc%.service}" ;;
    DropInPaths) printf '\\n' ;;
    ActiveState) cat '${home}'/"$svc" ;;
   esac
   break ;;
  is-active) [[ $(cat '${home}'/"$svc") == active ]] ;;
  start|stop)
   printf '%s %s\\n' "$cmd" "$svc" >>'${home}/trace'
   if [[ $cmd == start ]]; then printf active; else printf inactive; fi >'${home}'/"$svc" ;;
 esac
done
`);
  mock('ss', "printf '%s\\n' 'LISTEN 0 512 127.0.0.1:8790 0.0.0.0:*'");
  mock('openssl', 'exit 0');
  mock('sleep', 'exit 0');
  mock('curl', `
case "\${!#}" in
 'http://127.0.0.1:8790/health') printf '%s\\n' '{"ok":true}' ;;
 'http://127.0.0.1:8790/admin/') [[ ! -e '${cfg}/current/admin-origin' ]] ;;
 '${signed}/admin/') printf 404 ;;
 '${signed}/v1/releases/list') printf 401 ;;
 '${admin}/admin/') [[ -f '${cfg}/current/admin-origin' ]] && printf 200 ;;
 '${admin}/admin/state') printf 401 ;;
 *) exit 3 ;;
esac
`);

  function run(action, { adminOrigin = admin, confirmed = true, failRenew = false } = {}) {
    const args = action === 'rollback' ? [] : [
      '--admin-origin', adminOrigin, '--cert', path.join(home, 'new.crt'), '--key', path.join(home, 'new.key'), '--icp-confirmed'
    ];
    if (action !== 'check' && confirmed) args.push(maintenance);
    const result = spawnSync('bash', [tool, action, ...args], {
      encoding: 'utf8', timeout: 15_000, env: { ...process.env, BIIN_FAIL_RENEW: failRenew ? '1' : '0' }
    });
    assert.ifError(result.error);
    return result;
  }

  return { base, backups, cfg, data, home, revision, run, sql };
}

test('existing Hub upgrade requires consent and retains data through HTTPS activation and rollback', (t) => {
  const f = fixture(t);
  assert.notEqual(f.run('apply', { confirmed: false }).status, 0);
  assert.notEqual(f.run('check', { adminOrigin: 'https://admin.example.org:4334' }).status, 0);
  const check = f.run('check');
  assert.equal(check.status, 0, check.stderr);
  assert.equal(fs.existsSync(path.join(f.home, 'trace')), false);
  assert.deepEqual(fs.readdirSync(f.backups), []);

  const apply = f.run('apply');
  assert.equal(apply.status, 0, apply.stdout + apply.stderr);
  assert.equal(fs.readFileSync(path.join(f.cfg, 'current/admin-origin'), 'utf8').trim(), admin);
  assert.equal(fs.readFileSync(path.join(f.base, 'app/network/control.html'), 'utf8'), 'new program');
  assert.equal(fs.readFileSync(path.join(f.data, 'data/releases/release-marker'), 'utf8'), 'original release bytes');
  const saved = fs.readlinkSync(path.join(f.base, '.hub-admin-backup'));
  assert.equal(fs.statSync(saved).mode & 0o777, 0o700);
  const snapshot = new DatabaseSync(path.join(saved, 'state/data/baoying.sqlite3'), { readOnly: true });
  assert.equal(snapshot.prepare('SELECT username FROM by_admins').get().username, 'original-owner');
  snapshot.close();

  const db = new DatabaseSync(f.sql);
  db.prepare('INSERT INTO by_admins VALUES (?)').run('added-after-upgrade');
  db.close();
  const rollback = f.run('rollback');
  assert.equal(rollback.status, 0, rollback.stdout + rollback.stderr);
  assert.equal(fs.readlinkSync(path.join(f.cfg, 'current')), f.revision);
  assert.equal(fs.existsSync(path.join(f.base, '.hub-admin-backup')), false);
  assert.equal(fs.readFileSync(path.join(f.base, 'app/network/control.html'), 'utf8'), 'previous program');
  const after = new DatabaseSync(f.sql, { readOnly: true });
  assert.equal(after.prepare('SELECT count(*) AS count FROM by_admins').get().count, 2);
  assert.equal(after.prepare('SELECT value FROM config WHERE key = ?').get('origin').value, signed);
  after.close();
});

test('failed renew after configuration cutover restores the original program and service configuration', (t) => {
  const f = fixture(t);
  const apply = f.run('apply', { failRenew: true });
  assert.equal(apply.status, 91, apply.stdout + apply.stderr);
  assert.match(apply.stderr, /已恢复执行前的服务/);
  assert.equal(fs.readlinkSync(path.join(f.cfg, 'current')), f.revision);
  assert.equal(fs.existsSync(path.join(f.cfg, 'previous')), false);
  assert.equal(fs.existsSync(path.join(f.base, '.hub-admin-backup')), false);
  assert.equal(fs.readFileSync(path.join(f.base, 'app/network/control.html'), 'utf8'), 'previous program');
  assert.equal(fs.readFileSync(path.join(f.home, 'biin-net.service'), 'utf8'), 'active');
  assert.equal(fs.readFileSync(path.join(f.home, 'biin-net-edge.service'), 'utf8'), 'active');
  assert.equal(fs.readdirSync(f.backups).length, 1);
});
