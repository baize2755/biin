const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

async function waitForWorkspace(origin, child) {
  let startError;
  const onError = error => { startError = error; };
  child?.once('error', onError);
  try {
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      if (startError) throw startError;
      if (child && (child.exitCode !== null || child.signalCode !== null)) {
        throw Error('测试工作台提前退出');
      }
      try {
        const response = await fetch(origin + '/health', { signal: AbortSignal.timeout(1000) });
        await response.body?.cancel();
        if (response.ok) return;
      } catch {
        // Wait for the disposable workspace to start listening.
      }
      await delay(100);
    }
    throw Error('等待测试工作台启动超时');
  } finally {
    child?.off('error', onError);
  }
}

async function issueFirstOwner(origin, { bridgeToken, dataDirectory, expectedStatus = 201 }) {
  bridgeToken ??= (await readFile(join(dataDirectory, 'bridge.secret'), 'utf8')).trim();
  const response = await fetch(origin + '/ledger/internal/setup/reissue', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + bridgeToken, 'Content-Type': 'application/json' },
    body: '{}',
    signal: AbortSignal.timeout(5000)
  });
  if (response.status !== expectedStatus) {
    await response.body?.cancel();
    throw Error('测试工作台首次开通凭证签发返回 HTTP ' + response.status);
  }
  const { token } = await response.json();
  if (expectedStatus === 201 && (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token))) {
    throw Error('测试工作台未返回有效的首次开通凭证');
  }
  return token;
}

async function firstOwnerPage(port, dataDirectory, child) {
  const origin = 'http://127.0.0.1:' + port;
  await waitForWorkspace(origin, child);
  const token = await issueFirstOwner(origin, { dataDirectory });
  return origin + '/ledger/access/#setup=' + token;
}

module.exports = { waitForWorkspace, issueFirstOwner, firstOwnerPage };
