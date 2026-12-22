const HTTPS_ORIGIN = /^https:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?$/;

export function workbenchUrl(origin: string): string {
  if (!HTTPS_ORIGIN.test(origin)) throw new Error('工作台地址不可用，请重新连接');
  return origin + '/ledger/';
}

// The origin comes from the active CloudClient. Require a full authority match before
// inspecting paths, so a sibling hostname, alternate port or userinfo cannot match.
function workbenchPath(origin: string, url: string): string {
  if (!HTTPS_ORIGIN.test(origin) || /[\\\x00-\x20\x7f]/.test(url)) return '';
  if (url === origin || url.startsWith(origin + '#') || url.startsWith(origin + '?')) return '/';
  if (!url.startsWith(origin + '/')) return '';
  const path = url.slice(origin.length).split(/[?#]/)[0];
  try {
    const decoded = decodeURIComponent(path);
    if (/[\\\x00-\x20\x7f%]/.test(decoded) || decoded.startsWith('//') ||
        decoded.split('/').some(part => part === '.' || part === '..')) return '';
    return decoded;
  } catch (_) { return ''; }
}

function ledgerPath(path: string): boolean {
  return path.startsWith('/ledger/') && !/^\/ledger\/+(?:internal|admin)(?:\/|$)/i.test(path);
}

function workspaceBlob(origin: string, url: string): boolean {
  if (!url.startsWith('blob:')) return false;
  const path = workbenchPath(origin, url.slice(5));
  return /^\/[0-9a-f-]{36}$/i.test(path);
}

export function allowedWorkbenchUrl(origin: string, url: string): boolean {
  if (url === 'about:blank' || workspaceBlob(origin, url)) return true;
  const path = workbenchPath(origin, url);
  return path === '/' || path === '/ledger' || path === '/account-session.js' || ledgerPath(path);
}

export function allowedDownloadUrl(origin: string, url: string): boolean {
  return workspaceBlob(origin, url) || (ledgerPath(workbenchPath(origin, url)) && !isWorkbenchLogin(origin, url));
}

export function isWorkbenchLogin(origin: string, url: string): boolean {
  const path = workbenchPath(origin, url);
  return path === '/ledger/access' || path === '/ledger/access/' || path === '/ledger/access/index.html';
}

export function workbenchCookie(value: string): string {
  if (!/^baice_[a-f0-9]{14}=[A-Za-z0-9_-]{16,256}$/.test(value)) throw new Error('登录会话不可用，请返回工作台重新登录');
  return value + '; Path=/ledger; Secure; HttpOnly; SameSite=Lax';
}
export function safeDownloadName(value: string): string {
  const name: string = value.replace(/[\\/:*?"<>|\u0000-\u001F]/g, '_').replace(/^\.+/, '').trim().slice(0, 120);
  return name || '柏应工作台附件';
}
export function webLoadError(code: number): string {
  if (code === 401 || code === 403) return '工作台未取得有效登录，请返回账本重新登录后再打开';
  if (code === 404) return '工作台页面或资源不存在，请检查云端 /ledger/ 路由';
  if (code >= 500) return '工作台服务暂不可用，可稍后重试';
  return '工作台加载失败（' + code + '），请检查网络后重试';
}
