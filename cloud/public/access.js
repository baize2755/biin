'use strict';
// Preserve only an opaque share ticket over sign-in. Never store shared text or files.
const leadTicket = new URLSearchParams(location.hash.slice(1)).get('lead-share');
if (leadTicket && /^(?:invalid|[0-9a-f-]{36})$/.test(leadTicket)) {
 try { sessionStorage.setItem('biin-lead-ticket',leadTicket); } catch {}
}
const q = selector => document.querySelector(selector);
for (let i = 0; i < 66; i++) {
 const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
 line.setAttribute('d', 'M -40 ' + (220 + i * 3.75) + ' C 150 ' + (120 + i * 6.2) + ' 170 ' + (503 - i * 6.8) + ' 327 ' + (195 + i * 3.4) + ' S 495 ' + (148 + i * 6.2) + ' 668 ' + (164 + i * 2.8));
 line.setAttribute('fill', 'none');
 line.setAttribute('stroke', 'url(#a)');
 line.setAttribute('stroke-width', '1');
 line.setAttribute('opacity', String(.22 + i * .008));
 q('#ribbon').append(line);
}
const form = q('form');
const go = q('#go');
const fields = form.elements;
const error = q('[role=alert]');
const checking = q('#checking');
const firstUse = q('#first-use');
const showPassword = q('#show');
const loginTitle = document.title;
let firstOwner = false;

// The signed-out help uses only bundled copy and a mode flag.
const helpControl = document.getElementById('access-help');
const helpPanel = document.getElementById('access-notes');
let helpReturnFocus = null;
helpControl.addEventListener('pointerdown', () => {
 helpReturnFocus = document.activeElement instanceof HTMLInputElement ? document.activeElement : null;
});
helpControl.addEventListener('click', event => {
 if (!event.detail) helpReturnFocus = null;
 if (!helpPanel.open) helpPanel.showModal();
});
document.getElementById('access-help-close').addEventListener('click', () => helpPanel.close());
helpPanel.addEventListener('close', () => {
 helpReturnFocus?.focus({ preventScroll: true });
 helpReturnFocus = null;
});
function setHelpMode(setup) {
 document.getElementById('access-notes-title').textContent = setup ? '首次开通提示' : '登录提示';
 document.getElementById('access-login-tips').hidden = setup;
 document.getElementById('access-setup-tips').hidden = !setup;
}

function goToWorkspace(actor) {
 location.replace(actor?.permissions?.some(key => key.endsWith('.read') || key === 'accounts.manage') ? '/ledger/' : '/ledger/portal/');
}

async function authRequest(route, body) {
 const controller = new AbortController();
 const timeout = setTimeout(() => controller.abort(), 12000);
 try {
  const submission = body === undefined ? {} : {
   method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  };
  const response = await fetch('../auth/' + route, {
   ...submission, cache: 'no-store', credentials: 'same-origin', redirect: 'error', signal: controller.signal
  });
  return { status: response.status, ok: response.ok, data: await response.json().catch(() => null) };
 } catch (_) {
  return { status: 0, ok: false, data: null };
 } finally {
  clearTimeout(timeout);
 }
}

function showForm(setup) {
 firstOwner = setup;
 setHelpMode(setup);
 document.title = setup ? '首次开通工作室' : loginTitle;
 q('h1').textContent = setup ? '首次开通工作室' : '登录工作室';
 go.textContent = setup ? '创建工作台' : '登录';
 q('#setup').hidden = !setup;
 q('#confirm').hidden = !setup;
 q('#hint').hidden = !setup;
 q('#member-entry').hidden = setup;
 q('#back-to-login').hidden = !setup;
 firstUse.hidden = setup;
 q('#user span').textContent = setup ? '管理员账号' : '登录账号';
 q('#pass span').textContent = setup ? '设置管理员密码' : '工作台密码';
 fields.brand.required = setup;
 fields.month.required = setup;
 fields.confirmPassword.required = setup;
 fields.password.autocomplete = setup ? 'new-password' : 'current-password';
 if (setup) {
  fields.username.maxLength = 64;
  const today = new Date();
  fields.month.value = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0');
  fields.brand.focus();
 } else {
  fields.username.removeAttribute('maxlength');
  fields.password.value = '';
  fields.confirmPassword.value = '';
  fields.password.type = 'password';
  showPassword.textContent = '显示';
 }
}

function scrubAddress(hash) {
 if (location.hash === hash && (hash || location.search)) {
  history.replaceState(null, '', location.pathname);
 }
}

function rejectedLink(exchange) {
 return Boolean(exchange && exchange.status >= 400 && exchange.status < 500 && exchange.status !== 429);
}

function explainLink(exchange, missingSession) {
 firstUse.open = true;
 if (!exchange) return '开通链接不完整，请向部署管理员领取完整的一次性链接。';
 if (missingSession) return '浏览器未取得开通会话。请确认允许此工作台使用 Cookie，再向部署管理员领取新链接。';
 if (rejectedLink(exchange)) return '开通链接已失效或已使用。请联系部署管理员重新领取。已开通的工作台可直接登录。';
 if (exchange.status === 429) return '开通请求过于频繁。请稍后刷新此页或重新打开完整链接。';
 return '暂时无法核验开通链接。请检查网络后刷新此页或重新打开完整链接。';
}

async function initialize() {
 const hash = location.hash;
 const fragments = new URLSearchParams(hash.slice(1));
 const candidates = fragments.getAll('setup');
 const token = candidates.length === 1 && /^[A-Za-z0-9_-]{43}$/.test(candidates[0]) ? candidates[0] : '';
 const loginOnly = !candidates.length && new URLSearchParams(location.search).get('mode') === 'login';
 checking.textContent = candidates.length ? '正在核验开通链接…' : '正在检查登录状态…';
 checking.hidden = false;
 if (!token && !loginOnly) scrubAddress(hash);
 const exchange = token ? await authRequest('setup', { token }) : null;

 // Confirm the browser kept the cookie. This also recovers a completed exchange
 // when the original response was interrupted or its link was already used.
 const setup = loginOnly ? null : await authRequest('setup');
 const active = setup?.ok && setup.data?.active === true;
 const missingSession = exchange?.ok && exchange.data?.active === true && setup?.ok && setup.data?.active === false;
 if (active || missingSession || rejectedLink(exchange)) scrubAddress(hash);
 if (active) {
  showForm(true);
 } else if (candidates.length) {
  error.textContent = explainLink(exchange, missingSession);
 } else {
  const current = await authRequest('me');
  if (current.ok && current.data?.actor) {
   goToWorkspace(current.data.actor);
   return;
  }
 }
 if (!active && !candidates.length && location.origin === 'https://biin.work' && !q('#biin-trial')) {
  const link = document.createElement('a');
  link.id = 'biin-trial';
  link.href = '/ledger/experience/';
  link.textContent = '免费体验协作网络 · 查看入网方案 ↗';
  link.rel = 'noreferrer';
  firstUse.before(link);
 }
 checking.hidden = true;
 go.disabled = false;
}

// Pasting a full link in the current tab may change only its fragment.
window.addEventListener('hashchange', () => {
 if (new URLSearchParams(location.hash.slice(1)).has('setup')) location.reload();
});

showPassword.onclick = () => {
 const plain = fields.password.type === 'password';
 fields.password.type = plain ? 'text' : 'password';
 showPassword.textContent = plain ? '隐藏' : '显示';
};

form.onsubmit = async event => {
 event.preventDefault();
 if (go.disabled) return;
 go.disabled = true;
 error.textContent = '';
 try {
  const body = { username: fields.username.value.trim(), password: fields.password.value };
  if (!firstOwner) {
   const login = await authRequest('login', body);
   if (login.ok && login.data?.actor) goToWorkspace(login.data.actor);
   else error.textContent = login.data?.error || '无法登录，请核对账号或网络后重试。';
   return;
  }

  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/.test(body.username)) {
   error.textContent = '账号限 3–64 位字母、数字、点、下划线或短横线，开头须为字母或数字。';
   return;
  }
  if (!/[A-Za-z]/.test(body.password) || !/[0-9]/.test(body.password) || body.password.length < 12 || body.password.length > 128) {
   error.textContent = '密码须为 12–128 位，包含英文字母和数字。';
   return;
  }
  if (body.password !== fields.confirmPassword.value) {
   error.textContent = '两次输入的密码不一致。';
   return;
  }
  const brand = fields.brand.value.trim();
  const month = fields.month.value;
  if (!brand || !/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) {
   error.textContent = '请填写工作室名称并选择账套启用月份。';
   return;
  }

  const complete = await authRequest('setup/complete', { ...body, brand, month });
  if (complete.ok && complete.data?.actor) {
   goToWorkspace(complete.data.actor);
   return;
  }
  if (complete.status === 410) {
   showForm(false);
   firstUse.open = true;
   error.textContent = '开通会话已失效。请向部署管理员重新领取链接。已开通的工作台可直接登录。';
   return;
  }
  if ([400, 401, 403, 409].includes(complete.status)) {
   error.textContent = '无法完成开通，请核对管理员账号、工作室名称和启用月份后重试。';
   return;
  }
  if (complete.status === 429) {
   error.textContent = '操作过于频繁，请稍后重试。';
   return;
  }
  const current = await authRequest('me');
  if (current.ok && current.data?.actor) goToWorkspace(current.data.actor);
  else error.textContent = '暂时无法完成开通。请检查网络后重试。';
 } finally {
  go.disabled = false;
 }
};

void initialize();
