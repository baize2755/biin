import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const script = fs.readFileSync(new URL('../deploy/cloud/renew-tls.sh', import.meta.url), 'utf8');
function fixture(t, role) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'biin-tls-check-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const base = path.join(dir, 'app');
    const bin = path.join(dir, 'bin');
    const conf = path.join(dir, 'acme');
    const work = path.join(dir, 'work');
    const logs = path.join(dir, 'logs');
    const active = path.join(dir, 'current');
    const trace = path.join(dir, 'commands');
    const lineage = path.join(conf, 'renewal', 'biin.conf');
    const origin = role === 'hub' ? 'https://network.example.test:9443' : 'https://work.example.test:8443';
    const put = (file, data, mode = 0o600) => {
        fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
        fs.writeFileSync(file, data, { mode });
    };
    for (const d of [work, logs]) fs.mkdirSync(d, { mode: 0o700 });
    const mock = (name, body) => put(path.join(bin, name), '#!/bin/bash\nset -eu\n' + body, 0o700);
    put(path.join(base, '.biin-350'), role === 'hub' ? 'biin-net' : 'biin-opc');
    put(path.join(base, 'preflight.mjs'), 'fixture');
    put(path.join(base, 'node'), `#!/bin/bash
set -eu
if [[ $# == 2 ]]; then
 printf '%s domain %s %s\\n' '${origin}' '${new URL(origin).hostname}' '${new URL(origin).port}'
elif [[ $2 == admin ]]; then
 printf 'admin-preflight\\n' >> "$TRACE"
 if [[ \${BAD_SAN:-} == 1 && $# -gt 4 ]]; then exit 1; fi
 printf '%s domain ops.example.test 9443\\n' "$4"
else
 printf '%s\\n' "\${CERT_FINGERPRINT:-bb}"
fi
`, 0o700);
    put(path.join(base, 'setup.sh'), `printf 'setup %s %s\\n' "$1" "$2" >> "$TRACE"
exit "${'${APPLY_STATUS:-0}'}"
`);
    put(path.join(active, 'origin'), origin);
    if (role === 'hub') put(path.join(active, 'admin-origin'), 'https://ops.example.test:9443');
    for (const name of ['tls.crt', 'tls.key']) put(path.join(active, name), 'active');
    for (const name of ['fullchain.pem', 'privkey.pem']) put(path.join(conf, 'live/biin', name), 'renewed');
    put(lineage, 'authenticator = dns-fixture\n');
    mock('certbot', 'printf "certbot %s\\n" "$*" >> "$TRACE"\nexit "${CERTBOT_STATUS:-0}"');
    mock('openssl', `case "$1" in
 verify) printf 'verify %s\\n' "$4" >> "$TRACE";;
 x509)
  if [[ $* == *fingerprint* ]]; then printf 'SHA256 Fingerprint=AA\\n'
  elif [[ $3 == '${active}/tls.crt' ]]; then printf 'notAfter=Mar 01 00:00:00 2027 GMT\\n'
  else printf 'notAfter=%s\\n' "\${CERT_END:-Jun 01 00:00:00 2027 GMT}"; fi;;
 *) exit 9;;
esac`);
    const target = path.join(dir, 'renew-tls.sh');
    put(target, script.replace('export PATH=', `export PATH=${bin}:`)
        .replace('[[ $EUID == 0 ]]', '[[ $EUID -ge 0 ]]')
        .replace("'0 700'", '"$EUID 700"')
        .replace('previous=/etc/$instance/current', 'previous=' + active)
        .replace('base=/opt/$instance', 'base=' + base)
        .replace('/run/$instance-certbot-renew.lock', dir + '/renew.lock'));
    function run(mode, env = {}) {
        fs.writeFileSync(trace, '');
        const result = spawnSync('bash', [target, mode, role, conf, work, logs, 'biin', '--outside-mainland'], {
            env: { ...process.env, TRACE: trace, ...env }, encoding: 'utf8',
        });
        return { ...result, trace: fs.readFileSync(trace, 'utf8') };
    }
    return { run, lineage, origin };
}

test('续期演练不切换正式证书，工作台相同证书不重启，新证书只调用本服务 switch', { skip: process.platform !== 'linux' }, t => {
    const { run, origin } = fixture(t, 'workspace');
    const check = run('check');
    assert.equal(check.status, 0, check.stderr);
    assert.doesNotMatch(check.trace, /certbot|setup/);
    const dry = run('dry-run');
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.trace, /--cert-name biin --dry-run/);
    assert.doesNotMatch(dry.trace, /setup/);
    const current = run('renew', { CERT_FINGERPRINT: 'aa' });
    assert.equal(current.status, 0, current.stderr);
    assert.doesNotMatch(current.trace, /setup/);
    const updated = run('renew');
    assert.equal(updated.status, 0, updated.stderr);
    assert.ok(updated.trace.includes('setup switch ' + origin));
    assert.doesNotMatch(updated.trace, /hub-renew/);
});

test('中台续期校验双域名，申请或应用失败可观察且不会忽略失败，既有签名根保持不变', { skip: process.platform !== 'linux' }, t => {
    const { run, lineage, origin } = fixture(t, 'hub');
    for (const env of [{ BAD_SAN: '1' }, { CERTBOT_STATUS: '1' }, { CERT_END: 'Feb 01 00:00:00 2027 GMT' }]) {
        const result = run('renew', env);
        assert.notEqual(result.status, 0);
        assert.doesNotMatch(result.trace, /setup/);
    }
    const apply = run('renew', { APPLY_STATUS: '1' });
    assert.notEqual(apply.status, 0);
    assert.ok(apply.trace.includes('setup hub-renew ' + origin));
    const retry = run('renew');
    assert.equal(retry.status, 0, retry.stderr);
    assert.ok(retry.trace.includes('setup hub-renew ' + origin));
    fs.appendFileSync(lineage, 'post_hook = unexpected\n');
    const hook = run('renew');
    assert.notEqual(hook.status, 0);
    assert.doesNotMatch(hook.trace, /certbot|setup/);
    fs.writeFileSync(lineage, 'authenticator = standalone\n');
    const standalone = run('renew');
    assert.notEqual(standalone.status, 0);
    assert.doesNotMatch(standalone.trace, /certbot|setup/);
});
