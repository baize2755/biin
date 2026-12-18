import { readFile, lstat } from 'node:fs/promises';
import { request } from 'node:http';
import { homedir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

function configuration() {
  const { values } = parseArgs({ options: {
    'data-dir': { type: 'string' },
    port: { type: 'string' },
    origin: { type: 'string' }
  } });
  const portText = values.port ?? (process.env.LEDGER_PORT || '8787');
  const port = Number(portText);
  if (!/^\d{1,5}$/.test(portText) || port < 1024 || port > 65535) throw Error();

  const loopback = 'http://127.0.0.1:' + port;
  const address = values.origin ?? (process.env.BAICE_PUBLIC_ORIGIN || loopback);
  const url = new URL(address);
  if (address !== url.origin || (url.protocol !== 'https:' && url.origin !== loopback)) throw Error();

  const data = values['data-dir'] ?? (process.env.LEDGER_DATA_DIR || path.join(homedir(), 'BaiceData'));
  if (!data.trim()) throw Error();
  return { port, origin: url.origin, data };
}

async function bridgeSecret(data) {
  const file = path.resolve(data, 'bridge.secret');
  const entry = await lstat(file);
  if (!entry.isFile() || entry.size > 256) throw Error();
  const secret = (await readFile(file, 'utf8')).trim();
  if (!/^[\x21-\x7e]{32,256}$/.test(secret)) throw Error();
  return secret;
}

export async function reissue(port, secret, origin) {
  const body = JSON.stringify({ origin });
  // A fresh agent avoids using a globally configured HTTP proxy. Never follow redirects.
  const response = await new Promise((resolve, reject) => {
    const outgoing = request({
      hostname: '127.0.0.1', port, path: '/ledger/internal/setup/reissue', method: 'POST',
      agent: false, signal: AbortSignal.timeout(10000), headers: {
        Authorization: 'Bearer ' + secret,
        'Content-Type': 'application/json',
        'Content-Length': String(Buffer.byteLength(body)),
        Accept: 'application/json'
      }
    }, resolve);
    outgoing.once('error', reject);
    outgoing.end(body);
  });
  if (response.statusCode !== 201) {
    response.destroy();
    return { status: response.statusCode };
  }

  let size = 0;
  const chunks = [];
  for await (const chunk of response) {
    size += chunk.length;
    if (size > 4096) throw Error();
    chunks.push(chunk);
  }
  const result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!result || typeof result.token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(result.token) ||
      typeof result.expiresAt !== 'string' || !Number.isFinite(Date.parse(result.expiresAt))) throw Error();
  return { status: 201, token: result.token, expiresAt: new Date(result.expiresAt).toISOString() };
}

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

async function main() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return fail('请在私密交互终端获取一次性开通链接。');

  let config;
  try { config = configuration(); }
  catch { return fail('请核对 --origin、--port 和 --data-dir 参数。'); }

  let secret;
  try { secret = await bridgeSecret(config.data); }
  catch { return fail('无法读取工作台本机凭据，请核对运行中的工作台及数据目录。'); }

  let reply;
  try { reply = await reissue(config.port, secret, config.origin); }
  catch { return fail('未能确认签发结果，请核对工作台状态。'); }

  if (reply.status === 409) return fail('当前工作台无法重新签发首次开通链接。已开通的工作台可正常登录。');
  if (reply.status !== 201) return fail('工作台未签发开通链接，请核对工作台根地址、服务版本和运行状态。');

  console.log(config.origin + '/ledger/access/#setup=' + reply.token);
  console.log('有效期至 ' + reply.expiresAt + '。请私下使用，旧开通链接已失效。');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
