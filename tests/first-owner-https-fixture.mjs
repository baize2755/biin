import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes, X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const codeRoot = fileURLToPath(new URL('..', import.meta.url));
const loopback = '127.0.0.1';

export const setupPath = '/ledger/auth/setup';
export const reissuePath = '/ledger/internal/setup/reissue';
export const firstOwnerForm = {
    username: 'qa-first-owner',
    password: 'QA-only-First-Owner-2948',
    brand: '隔离验收工作室',
    month: '2026-04',
};

async function freePort() {
    const reservation = net.createServer().listen(0, loopback);
    await once(reservation, 'listening');
    const port = reservation.address().port;
    await new Promise(resolve => reservation.close(resolve));
    return port;
}

function request(port, route, { method = 'GET', ca, headers = {}, body, raw: binary } = {}) {
    return new Promise((resolve, reject) => {
        const payload = body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body);
        const req = (ca ? https : http).request({
            host: loopback,
            port,
            path: route,
            method,
            ca,
            agent: false,
            timeout: 3500,
            headers: {
                ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
                ...headers,
            },
        }, response => {
            const parts = [];
            response.on('error', reject);
            response.on('data', part => parts.push(part));
            response.on('end', () => {
                try {
                    const raw = Buffer.concat(parts).toString('utf8');
                    const data = binary ? Buffer.concat(parts) : response.headers['content-type']?.includes('application/json') ? JSON.parse(raw) : raw;
                    resolve({ status: response.statusCode, headers: response.headers, data });
                } catch (error) { reject(error); }
            });
        });
        req.on('error', reject);
        req.on('timeout', () => req.destroy(new Error('Local setup request timed out')));
        req.end(payload);
    });
}

function child(script, directory, env, preload = []) {
    const job = spawn(process.execPath, [...preload, path.join(codeRoot, script)], {
        cwd: directory,
        env: { ...process.env, ...env },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
    });
    const output = [];
    job.stdout.on('data', data => output.push(data));
    job.stderr.on('data', data => output.push(data));
    job.on('error', () => {});
    return { job, output };
}

async function stop({ job }) {
    if (job.exitCode !== null || job.signalCode !== null || !job.pid) return;
    const stopped = once(job, 'exit');
    job.kill('SIGTERM');
    const deadline = setTimeout(() => job.kill('SIGKILL'), 3000).unref();
    try { await stopped; }
    finally { clearTimeout(deadline); }
}

async function untilReady(callback, jobs) {
    for (let attempt = 0; attempt < 120; attempt += 1) {
        if (jobs.some(({ job }) => !job.pid || job.exitCode !== null)) throw Error('Temporary setup process exited early');
        try {
            if ((await callback()).status === 200) return;
        } catch { /* A loopback listener may still be starting. */ }
        await delay(50);
    }
    throw Error('Temporary setup process did not become ready');
}

export async function firstOwnerFixture(t, { managed = false, mockServerMove = false, mockStudioModel = false } = {}) {
    const scratch = process.env.BIIN_TEST_SCRATCH || codeRoot;
    const directory = fs.mkdtempSync(path.join(scratch, '.test-biin-first-owner-'));
    const jobs = [];
    t.after(async () => {
        await Promise.all(jobs.map(stop));
        fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    });

    const generated = spawnSync('openssl', [
        'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes',
        '-days', '2', '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1',
        '-addext', 'basicConstraints=critical,CA:FALSE', '-addext', 'extendedKeyUsage=serverAuth',
        '-keyout', 'tls.key', '-out', 'tls.crt',
    ], { cwd: directory, stdio: 'ignore', windowsHide: true });
    if (generated.error?.code === 'ENOENT') {
        t.skip('OpenSSL 1.1.1+ is required for the isolated HTTPS fixture');
        return;
    }
    assert.equal(generated.status, 0, 'Generate the temporary HTTPS certificate');
    const ca = fs.readFileSync(path.join(directory, 'tls.crt'));
    const spki = createHash('sha256').update(new X509Certificate(ca).publicKey.export({ type: 'spki', format: 'der' })).digest('base64');
    const bridge = randomBytes(48).toString('base64url');
    const edgePort = await freePort();
    let ledgerPort = await freePort();
    while (edgePort === ledgerPort) ledgerPort = await freePort();
    const origin = `https://${loopback}:${edgePort}`;
    const dataRoot = path.join(directory, 'ledger');
    const env = {
        BAICE_STANDALONE: '1',
        BAICE_PUBLIC_ORIGIN: origin,
        BAICE_PERSONAL_LOCAL: '0',
        BIIN_INSTALLED_LOCAL: '0',
        LEDGER_DATA_DIR: dataRoot,
        LEDGER_HOST: loopback,
        LEDGER_PORT: String(ledgerPort),
        LEDGER_BRIDGE_TOKEN: bridge,
        AI_INTERNAL_URL: 'http://127.0.0.1:0',
    };
    const directRequest = (route, options = {}) => request(ledgerPort, route, options);
    const publicRequest = (route, { method = 'GET', headers = {}, body, raw } = {}) =>
        request(edgePort, route, { method, ca, raw, headers: { ...(method === 'POST' ? { Origin: origin } : {}), ...headers }, body });

    if (managed) {
        fs.mkdirSync(dataRoot, { mode: 0o700 });
        fs.writeFileSync(path.join(dataRoot, 'bridge.secret'), bridge, { mode: 0o600, flag: 'wx' });
    }
    const preload = mockServerMove ? ['--import', new URL('./server-move-fixture.mjs', import.meta.url).href] : [];
    if (mockStudioModel) preload.push('--import',new URL('./studio-model-fixture.mjs',import.meta.url).href);
    const launch = () => child(managed ? 'start.mjs' : 'cloud/server.mjs', directory, env, preload);
    jobs.push(launch());
    await untilReady(() => directRequest('/health'), jobs);
    jobs.push(child('deploy/cloud/front.mjs', directory, {
        ...env, BIIN_TLS_ROLE: 'workspace', BIIN_UPSTREAM_PORT: String(ledgerPort), BIIN_TLS_LISTEN: loopback,
    }));
    await untilReady(() => publicRequest('/ledger/health'), jobs);
    const bearer = { Authorization: `Bearer ${bridge}` };
    return {
        async restart() {
            await stop(jobs[0]);
            jobs[0] = launch();
            await untilReady(() => directRequest('/health'), jobs);
        },
        origin,
        spki,
        dataRoot,
        bearer,
        direct: directRequest,
        public: publicRequest,
        async issue() {
            const result = await directRequest(reissuePath, { method: 'POST', headers: bearer, body: {} });
            assert.equal(result.status, 201, 'Private setup issuance must return Created');
            assert.ok(typeof result.data.token === 'string' && result.data.token.length >= 24, 'Private setup token was issued');
            assert.ok(Number.isFinite(Date.parse(result.data.expiresAt)), 'Private setup expiry was issued');
            assert.match(result.headers['cache-control'] || '', /no-store/i);
            return result.data.token;
        },
        logs: () => jobs.map(({ output }) => Buffer.concat(output).toString('utf8')).join('\n'),
    };
}
