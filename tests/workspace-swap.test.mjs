import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { VERSION } from '../lib/ledger.mjs';
import {
  beginWorkspaceSwap, commitWorkspaceSwap, recoverWorkspaceSwap, swapDirectory, workspaceBridge
} from '../lib/workspace-swap.mjs';

const write = fs.writeFileSync;
const read = name => fs.readFileSync(name, 'utf8');
const db = dir => path.join(dir, 'data', 'filmledger.sqlite3');
const lock = dir => path.join(dir, '.running');
const bridge = dir => path.join(dir, 'bridge.secret');
const code = file => new URL('../' + file, import.meta.url).href;

function fixture(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'biin-swap-test-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const request = { id: randomUUID(), mode: 'restore', owner: 'test-account', stamp: 'test-stamp' };
  const root = path.join(base, 'workspace');
  const stage = swapDirectory(root, request.id), ready = path.join(stage, 'ready');
  for (const [dir, name] of [[root, 'old'], [ready, 'new']]) {
    fs.mkdirSync(path.dirname(db(dir)), { recursive: true, mode: 0o700 });
    // Opaque stand-ins, since database validation is a separate stopped-worker hook.
    write(db(dir), name);
    write(bridge(dir), name.repeat(16));
  }
  write(lock(root), String(process.pid));
  const history = () => path.join(base, fs.readdirSync(base).find(f => f.startsWith('.biin-history-')));
  return { base, root, stage, ready, request, history };
}

test('swap verifies the stopped store, keeps a private rescue copy and persists a minimal result', async t => {
  const { root, request, stage, history } = fixture(t);
  assert.notEqual(stage, swapDirectory(root + '-other', request.id));
  let verified = false;
  await beginWorkspaceSwap(root, request, async (dir, input) => {
    assert.equal(read(db(dir)), 'old');
    assert.deepEqual(input, request);
    verified = true;
  });
  assert.ok(verified);
  const state = path.join(history(), 'state.json');
  assert.doesNotMatch(read(state), /test-account|test-stamp|bridge|workspace/);
  assert.throws(() => recoverWorkspaceSwap(root), /切换中/);
  assert.equal(read(lock(root)), String(process.pid));
  const result = commitWorkspaceSwap(root, request);
  assert.deepEqual(result, { id: request.id, mode: 'restore', status: 'completed', at: result.at });
  assert.deepEqual(recoverWorkspaceSwap(root), result);
  assert.equal(read(db(root)), 'new');
  assert.equal(workspaceBridge(root), 'new'.repeat(16));
  const old = path.join(history(), 'previous-' + request.id);
  assert.equal(read(db(old)), 'old');
  assert.equal(fs.existsSync(lock(old)), false);
  assert.equal(fs.existsSync(stage), false);
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(history()).mode & 0o077, 0);
    assert.equal(fs.statSync(state).mode & 0o077, 0);
  }
});

test('invalid requests, failed verification and changed ownership never replace the live workspace', async t => {
  const { root, request, ready } = fixture(t);
  for (const id of ['../workspace', '', randomUUID() + '/data', null]) {
    assert.throws(() => swapDirectory(root, id));
  }
  await assert.rejects(beginWorkspaceSwap(root, { ...request, mode: 'invalid' }, () => true));
  await assert.rejects(beginWorkspaceSwap(root, request, () => { throw Error('stale'); }), /stale/);
  await assert.rejects(beginWorkspaceSwap(root, request, () => false));
  write(lock(ready), String(process.pid));
  await assert.rejects(beginWorkspaceSwap(root, request, () => true));
  fs.unlinkSync(lock(ready));
  write(bridge(ready), 'short');
  await assert.rejects(beginWorkspaceSwap(root, request, () => true));
  fs.unlinkSync(bridge(ready));
  fs.linkSync(bridge(root), bridge(ready));
  await assert.rejects(beginWorkspaceSwap(root, request, () => true));
  fs.unlinkSync(bridge(ready));
  write(bridge(ready), 'new'.repeat(16));
  await assert.rejects(beginWorkspaceSwap(root, request, () => write(lock(root), '1')));
  assert.equal(read(db(root)), 'old');
  assert.equal(read(db(ready)), 'new');
  assert.equal(recoverWorkspaceSwap(root), null);
});

test('ambiguous recovery fails closed when another directory appears at the live path', async t => {
  const { root, request, history } = fixture(t);
  await beginWorkspaceSwap(root, request, () => true);
  fs.renameSync(root, root + '-moved');
  fs.mkdirSync(root);
  assert.throws(() => recoverWorkspaceSwap(root, request));
  assert.equal(read(db(path.join(history(), 'previous-' + request.id))), 'old');
  assert.deepEqual(fs.readdirSync(root), []);
});

test('rollback refuses to restart a different database in the parked workspace', async t => {
  const { root, request, history } = fixture(t);
  await beginWorkspaceSwap(root, request, () => true);
  const original = db(path.join(history(), 'previous-' + request.id));
  fs.renameSync(original, original + '.moved');
  write(original, 'different');
  assert.throws(() => commitWorkspaceSwap(root, request));
  assert.throws(() => recoverWorkspaceSwap(root, request));
  assert.equal(read(original + '.moved'), 'old');
  assert.equal(read(db(root)), 'new');
});

function execute(base, script, env = {}) {
  write(path.join(base, 'run.mjs'), script);
  const job = spawnSync(process.execPath, ['run.mjs'], {
    cwd: base, env: { ...process.env, ...env }, timeout: 15000, encoding: 'utf8'
  });
  assert.ifError(job.error);
  assert.equal(job.status, 0, job.stderr);
}

// Stop a disposable parent process at each rename boundary. The next process
// must identify the original workspace even if rollback was also interrupted.
for (const cutoff of ['pending', 'parked', 'promoted', 'rejected', 'restored', 'committed']) {
  test('restart recovers workspace at journal boundary ' + cutoff, t => {
    const { base, root, request, stage } = fixture(t);
    execute(base, `
      import fs from 'node:fs';
      import {beginWorkspaceSwap,commitWorkspaceSwap,recoverWorkspaceSwap} from '${code('lib/workspace-swap.mjs')}';
      const root=${JSON.stringify(root)}, job=${JSON.stringify(request)}, stop=${JSON.stringify(cutoff)};
      fs.writeFileSync(${JSON.stringify(lock(root))}, String(process.pid));
      const rename=fs.renameSync;
      fs.renameSync=(from,to)=>{
        rename(from,to);
        if (to.endsWith('state.json') && stop==='pending') process.exit(0);
        if (to.endsWith('previous-'+job.id) && stop==='parked') process.exit(0);
        if (to.endsWith('rejected-'+job.id) && stop==='rejected') process.exit(0);
        if (to===root && from.endsWith('ready') && stop==='promoted') process.exit(0);
        if (to===root && from.endsWith('previous-'+job.id) && stop==='restored') process.exit(0);
      };
      await beginWorkspaceSwap(root,job,()=>true);
      if(stop==='committed')commitWorkspaceSwap(root,job);
      else { recoverWorkspaceSwap(root,job); process.exitCode=2; }
    `);
    if (['parked', 'rejected'].includes(cutoff)) assert.equal(fs.existsSync(root), false);
    const result = recoverWorkspaceSwap(root);
    const committed = cutoff === 'committed';
    assert.equal(result.status, committed ? 'completed' : 'failed');
    assert.equal(read(db(root)), committed ? 'new' : 'old');
    assert.equal(fs.existsSync(stage), false);
    assert.deepEqual(recoverWorkspaceSwap(root), result);
  });
}

// Use the actual launcher, supervisor and Worker boundary with a synthetic
// program. No sockets, real credentials or operating-system keychains.
function launchFixture({ base, root, request }, scenario) {
  const env = {
    LEDGER_DATA_DIR: root, LEDGER_PORT: '18787', BAICE_PUBLIC_ORIGIN: '', BIIN_INSTALLED_LOCAL: '1'
  };
  for (const dir of ['tools', 'lib', 'cloud']) fs.mkdirSync(path.join(base, dir));
  fs.copyFileSync(new URL('../start.mjs', import.meta.url), path.join(base, 'start.mjs'));
  for (const file of ['tools/workspace-manager.mjs', 'cloud/windows-private.mjs', 'lib/workspace-swap.mjs']) {
    write(path.join(base, file), `export * from '${code(file)}';`);
  }
  write(path.join(base, 'tools/personal-env.mjs'), 'export const personalEnv=()=>null, browserEnv=()=>({});');
  write(path.join(base, 'lib/ledger.mjs'), `export const VERSION='${VERSION}';`);
  write(path.join(base, 'lib/workspace-replacement.mjs'), `
    import fs from 'node:fs';
    import assert from 'node:assert/strict';
    export function verifyWorkspaceSwap(dir,job){
      assert.equal(dir,process.env.LEDGER_DATA_DIR);
      assert.deepEqual(job,${JSON.stringify(request)});
      assert.equal(fs.readFileSync('events','utf8'),'boot-old stop-old ');
      fs.appendFileSync('events','verify ');
      if ('${scenario}'==='stale') throw Error('changed after confirmation');
    }
  `);
  write(path.join(base, 'cloud/server.mjs'), `
    import fs from 'node:fs';
    import assert from 'node:assert/strict';
    import path from 'node:path';
    import {workerData,parentPort} from 'node:worker_threads';
    const root=process.env.LEDGER_DATA_DIR;
    const name=fs.readFileSync(path.join(root,'data','filmledger.sqlite3'),'utf8');
    const first=!fs.existsSync('events');
    const record=s=>fs.appendFileSync('events',s+' ');
    assert.equal(workerData.workspaceSwapEnabled,true);
    assert.equal(process.env.LEDGER_BRIDGE_TOKEN,name.repeat(16));
    assert.equal(fs.readFileSync(path.join(root,'.running'),'utf8'),String(process.pid));
    record('boot-'+name);
    if(first){
      setTimeout(()=>parentPort.postMessage({type:'workspace-swap',...${JSON.stringify(request)}}),20);
    }else if(workerData.workspaceSwapPending){
      assert.equal(name,'new');
      if('${scenario}'==='boot-error')throw Error('candidate rejected');
      while('${scenario}'==='quit'&&!fs.existsSync('quitting'))await new Promise(resolve=>setTimeout(resolve,10));
      parentPort.on('message',m=>{
        if(m.type==='workspace-swap-ready')record('done-'+m.workspaceSwap.status);
      });
    }else{
      setTimeout(()=>record('done-'+workerData.workspaceSwap.status),20);
    }
    export const server={listening:true};
    export async function shutdownForUpdate(){
      record('stop-'+name);
      if(first&&'${scenario}'==='shutdown-error')throw Error('shutdown interrupted');
    }
  `);
  const runner = `
    import fs from 'node:fs';
    await import('./start.mjs');
    const timer=setInterval(()=>{
      const events=fs.readFileSync('events','utf8');
      if(events.includes('done-') || ('${scenario}'==='quit' && events.includes('boot-new'))){
        clearInterval(timer);
        process.emit('SIGTERM');
        fs.writeFileSync('quitting','');
      }
    },10);
  `;
  fs.unlinkSync(lock(root));
  execute(base, runner, env);
  return read(path.join(base, 'events')).trim();
}

for (const [scenario, events] of [
  ['ok', 'boot-old stop-old verify boot-new done-completed stop-new'],
  ['stale', 'boot-old stop-old verify boot-old done-failed stop-old'],
  ['shutdown-error', 'boot-old stop-old boot-old done-failed stop-old'],
  ['boot-error', 'boot-old stop-old verify boot-new boot-old done-failed stop-old'],
  ['quit', 'boot-old stop-old verify boot-new stop-new']
]) {
  test('supervisor reloads the correct bridge and stops workers before cutover or rollback: ' + scenario, t => {
    const data = fixture(t);
    data.request.mode = 'reset';
    assert.equal(launchFixture(data, scenario), events);
    assert.equal(read(db(data.root)), scenario === 'ok' ? 'new' : 'old');
    assert.equal(fs.existsSync(lock(data.root)), false);
    assert.equal(fs.existsSync(data.stage), false);
    if (scenario === 'boot-error') {
      const rejected = path.join(data.history(), 'rejected-' + data.request.id);
      assert.equal(read(db(rejected)), 'new');
      assert.equal(fs.existsSync(lock(rejected)), false);
    }
  });
}
