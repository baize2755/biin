'use strict';
(() => {
  const el = (id) => document.getElementById(id);
  const portalUrl = new URL('../api/crm/portal', location.href);
  const ledgerUrl = new URL('../', location.href);
  const authUrl = (action) => new URL(`../auth/${action}`, location.href);
  const cash = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' });
  const clock = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Shanghai' });
  const internal = new Set([
    'accounts.manage', 'sales.read', 'sales.write', 'sales.approve', 'project.read', 'project.write',
    'procurement.read', 'procurement.write', 'procurement.approve', 'delivery.read', 'delivery.write',
    'delivery.approve', 'finance.read', 'finance.write', 'settings.manage',
  ]);
  const config = {
    supplier: { title: '供应商门户', sub: '查看发给当前供应商的采购单，确认已收到。', rows: '采购单' },
    client: { title: '客户门户', sub: '查看当前客户获分享的交付版本，提交修改意见或确认验收。', rows: '交付版本' },
  };
  const reviewLabels = { toReview: '待审核', needsChanges: '已提交修改意见', accepted: '已验收' };
  let token = '';
  let actor = null;
  let access = { company: false, client: false, supplier: false };
  let screen = 'home';
  let activeData = null;
  let selected = '';
  let filter = 'all';
  let activeAction = null;
  let requestId = 0;
  let formBusy = false;
  let dialogBusy = false;

  function node(tag, value, className) {
    const item = document.createElement(tag);
    if (value !== undefined && value !== null) item.textContent = String(value);
    if (className) item.className = className;
    return item;
  }
  function button(label, action, className = 'button') {
    const item = node('button', label, className);
    item.type = 'button';
    item.addEventListener('click', action);
    return item;
  }
  function link(label, href, className = 'button') {
    const item = node('a', label, className);
    item.href = href;
    return item;
  }
  function setStatus(id, value, bad = false) {
    const paragraph = el(id);
    paragraph.textContent = value;
    paragraph.classList.toggle('error', bad);
  }
  function status(value, bad = false) { setStatus('workspace-status', value, bad); }
  function displayTime(value) {
    return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? clock.format(new Date(value)) : '';
  }
  function permissionsOf(value) {
    return new Set(Array.isArray(value?.permissions) ? value.permissions : []);
  }
  function safeHref(value) {
    try {
      const url = new URL(value);
      return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
    } catch { return null; }
  }
  function serverError(response, body) {
    const message = typeof body?.error === 'string' ? body.error.slice(0, 260) : '暂时无法完成操作，请稍后重试。';
    return Object.assign(new Error(message), { status: response.status });
  }
  async function call(url, payload) {
    // The server verifies request Origin for writes. Browser fetch supplies it and the HttpOnly cookie.
    const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      ...(payload === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw serverError(response, body);
    if (!body || typeof body !== 'object') throw new Error('未收到有效响应，请稍后重试。');
    return body;
  }
  function empty(title, detail) {
    const box = node('section', null, 'empty');
    box.append(node('span', '·', 'empty-mark'), node('h2', title), node('p', detail));
    return box;
  }
  function clearDraft() {
    el('password').value = '';
    el('new-password').value = '';
    el('confirm-password').value = '';
  }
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
   document.getElementById('access-notes-title').textContent = setup ? '账号激活提示' : '登录提示';
   document.getElementById('access-login-tips').hidden = setup;
   document.getElementById('access-setup-tips').hidden = !setup;
  }

  function showGate(mode = 'login', message = '', isError = false) {
    requestId++;
    actor = null;
    activeData = null;
    access = { company: false, client: false, supplier: false };
    screen = 'home';
    activeAction = null;
    clearDraft();
    const dialog = el('action-dialog');
    if (dialog.open) dialog.close();
    el('workspace').hidden = true;
    el('workspace-results').replaceChildren();
    el('workspace-toolbar').replaceChildren();
    el('nav').replaceChildren();
    el('profile-name').textContent = '';
    el('startup').hidden = true;
    const activate = mode === 'activate';
    setHelpMode(activate);
    if (!activate) token = '';
    el('gate-eyebrow').textContent = activate ? '账号激活' : '账号登录';
    el('gate-title').textContent = activate ? '激活你的柏策work账号' : '登录柏策work';
    el('gate-copy').textContent = activate ? '设置登录密码后，即可进入管理员分配的工作空间。' : '使用管理员分配的账号登录。登录后只显示你可以访问的工作空间。';
    el('gate-footnote').textContent = activate ? '如果激活链接已失效，请联系管理员重新生成。' : '没有账号或忘记密码？请联系给你分配权限的管理员。';
    el('login-form').hidden = activate;
    el('activation-form').hidden = !activate;
    el('legacy-workspace').hidden = true;
    setStatus('gate-status', message, isError);
    el('gate').hidden = false;
  }
  function startSession(data) {
    if (data?.authenticated !== true || data.actor?.source !== 'local') throw new Error('没有可用的本地登录会话，请重新登录。');
    requestId++;
    actor = data.actor;
    token = '';
    clearDraft();
    el('username').value = '';
    const permissions = permissionsOf(actor);
    access = { company: [...permissions].some(p => internal.has(p)), client: permissions.has('portal.client'), supplier: permissions.has('portal.supplier') };
    el('profile-name').textContent = actor.displayName || actor.name || actor.username || '当前账号';
    if (helpPanel.open) helpPanel.close();
    el('gate').hidden = true;
    el('startup').hidden = true;
    el('workspace').hidden = false;
    const oneExternal = !access.company && Number(access.client) + Number(access.supplier) === 1;
    selectScreen(oneExternal ? access.client ? 'client' : 'supplier' : 'home');
  }
  function renderNav() {
    const navigation = el('nav');
    const home = button('空间概览', () => selectScreen('home'), 'nav-link');
    if (screen === 'home') home.setAttribute('aria-current', 'page');
    navigation.replaceChildren(home);
    if (access.company) navigation.append(link('公司工作台 ↗', ledgerUrl, 'nav-link'));
    for (const kind of ['client', 'supplier']) {
      if (!access[kind]) continue;
      const control = button(config[kind].title, () => selectScreen(kind), 'nav-link');
      if (screen === kind) control.setAttribute('aria-current', 'page');
      navigation.append(control);
    }
  }
  function tile(title, description, control) {
    const article = node('article', null, 'space-card');
    article.append(node('h2', title), node('p', description), control);
    return article;
  }
  function selectScreen(next) {
    if (!actor || (next !== 'home' && !access[next])) return;
    requestId++;
    screen = next;
    activeData = null;
    activeAction = null;
    selected = '';
    filter = 'all';
    const dialog = el('action-dialog');
    if (dialog.open) dialog.close();
    renderNav();
    status('');
    el('workspace-toolbar').hidden = true;
    el('workspace-toolbar').replaceChildren();
    el('workspace-results').replaceChildren();
    el('refresh').hidden = next === 'home';
    if (next !== 'home') {
      el('workspace-kicker').textContent = '项目协作';
      el('workspace-title').textContent = config[next].title;
      el('workspace-description').textContent = config[next].sub;
      void loadPortal(next);
      return;
    }
    el('workspace-kicker').textContent = '已登录';
    el('workspace-title').textContent = '选择工作空间';
    el('workspace-description').textContent = '用当前账号查看你可以进入的工作台和协作门户。';
    const cards = node('section', null, 'space-cards');
    if (access.company) cards.append(tile('公司工作台', '管理公司项目和工作流。进入后仍需相应的业务权限。', link('进入公司工作台 ↗', ledgerUrl, 'button primary')));
    for (const kind of ['client', 'supplier']) if (access[kind]) cards.append(tile(config[kind].title, config[kind].sub, button(`进入${config[kind].title}`, () => selectScreen(kind))));
    el('workspace-results').append(cards.childNodes.length ? cards : empty('还未分配工作空间', '请联系管理员，为当前账号分配内部权限或合作方组织。'));
  }
  async function loadPortal(kind, keepNotice = '') {
    if (!actor || !access[kind] || screen !== kind || !config[kind]) return false;
    const current = ++requestId;
    activeData = null;
    el('refresh').disabled = true;
    el('workspace-results').replaceChildren();
    el('workspace-toolbar').hidden = true;
    status(`正在读取${config[kind].rows}…`);
    try {
      const url = new URL(portalUrl);
      url.searchParams.set('kind', kind);
      const data = await call(url);
      if (current !== requestId) return false;
      if (data.kind !== kind || !Array.isArray(data.organizations) || !Array.isArray(data.items)) throw new Error('门户暂未返回可读的项目数据。');
      activeData = data;
      const orgs = currentOrganizations();
      selected = orgs.some(org => org.id === selected) ? selected : (orgs[0]?.id || '');
      status(keepNotice);
      renderRecords(kind);
      return true;
    } catch (error) {
      if (current !== requestId) return false;
      if (error.status === 401) showGate('login', '登录已过期，请重新登录。', true);
      else status(error.message || '加载失败，请刷新后重试。', true);
      return false;
    } finally { if (current === requestId) el('refresh').disabled = false; }
  }
  function currentOrganizations() {
    return (activeData?.organizations || []).filter(org => typeof org?.id === 'string' && org.id && typeof org.name === 'string');
  }
  function currentItems() {
    return (activeData?.items || []).filter(item => typeof item?.id === 'string' && item.id && item.organizationId === selected);
  }
  function todo(kind, record) {
    return kind === 'supplier' ? !record.supplierAcknowledgedAt && !record.acknowledgedByMe : record.status === 'toReview';
  }
  function renderRecords(kind) {
    if (screen !== kind || !actor || !activeData) return;
    const toolbar = el('workspace-toolbar');
    const results = el('workspace-results');
    toolbar.replaceChildren();
    results.replaceChildren();
    const organizations = currentOrganizations();
    if (!organizations.length) {
      toolbar.hidden = true;
      results.append(empty('尚未绑定合作方组织', '账号已开通该门户。请联系项目对接人，请管理员关联对应公司。'));
      return;
    }
    const orgLabel = node('label', null, 'picker');
    orgLabel.append(node('span', kind === 'supplier' ? '供应商组织' : '客户组织'));
    const orgSelect = node('select');
    for (const org of organizations) {
      const option = node('option', org.name || '未命名组织');
      option.value = org.id;
      orgSelect.append(option);
    }
    orgSelect.value = selected;
    orgSelect.addEventListener('change', () => {
      selected = orgSelect.value;
      filter = 'all';
      status('');
      renderRecords(kind);
      el('workspace-toolbar').querySelector('select')?.focus();
    });
    orgLabel.append(orgSelect);
    toolbar.append(orgLabel);
    const records = currentItems();
    const pending = records.filter(row => todo(kind, row)).length;
    const toggle = node('div', null, 'filter');
    const choice = [['all', `全部 ${records.length}`], ['todo', `待处理 ${pending}`], ['done', `已反馈 ${records.length - pending}`]];
    for (const [key, text] of choice) {
      const control = button(text, () => {
        filter = key;
        renderRecords(kind);
        el('workspace-toolbar').querySelector('[aria-pressed="true"]')?.focus();
      }, 'filter-button');
      control.setAttribute('aria-pressed', String(filter === key));
      toggle.append(control);
    }
    toolbar.append(toggle);
    toolbar.hidden = false;
    const matching = records.filter(row => filter === 'all' || (filter === 'todo') === todo(kind, row));
    if (!matching.length) {
      results.append(empty(records.length ? '没有符合筛选条件的事项' : `暂无获分享的${config[kind].rows}`, records.length ? '可以切换筛选来查看其他事项。' : '项目团队向当前组织发布后，会显示在这里。'));
      return;
    }
    const list = node('div', null, 'document-list');
    for (const record of matching) list.append(kind === 'supplier' ? supplierCard(record) : clientCard(record));
    results.append(list);
  }
  function fields(values) {
    const definition = node('dl', null, 'document-fields');
    for (const [label, value] of values) {
      const row = node('div');
      row.append(node('dt', label), node('dd', value || '—'));
      definition.append(row);
    }
    return definition;
  }
  function card(title, category, state, tone) {
    const article = node('article', null, 'document');
    const head = node('header', null, 'document-head');
    const name = node('div');
    name.append(node('p', category), node('h2', title || '未命名协作事项'));
    head.append(name, node('span', state, `badge ${tone}`));
    article.append(head);
    return article;
  }
  function supplierCard(record) {
    const pending = todo('supplier', record);
    const article = card(record.title, '采购单', pending ? '待确认' : '已确认收到', pending ? 'is-open' : 'is-done');
    article.append(fields([
      ['采购金额', typeof record.amount === 'number' && Number.isFinite(record.amount) ? cash.format(record.amount) : ''],
      ['约定交付日', record.due],
      [pending ? '登记时间' : '确认时间', displayTime(pending ? record.createdAt : record.supplierAcknowledgedAt)],
    ]));
    if (pending && activeData.permissions?.canAcknowledge === true) {
      const actions = node('footer', null, 'document-actions');
      actions.append(button('确认收到采购单', () => showAction('supplier', 'acknowledge', record), 'button primary'));
      article.append(actions);
    }
    return article;
  }
  function clientCard(record) {
    const pending = todo('client', record);
    const article = card(record.title, Number.isInteger(record.version) ? `交付版本 · V${record.version}` : '交付版本', reviewLabels[record.status] || '暂无审核状态', pending ? 'is-open' : record.status === 'accepted' ? 'is-done' : 'is-muted');
    article.append(fields([['登记时间', displayTime(record.createdAt)]]));
    if (typeof record.feedback === 'string' && record.feedback) {
      const wrap = node('div', null, 'feedback');
      wrap.append(node('strong', '审核意见'), node('p', record.feedback));
      article.append(wrap);
    }
    const actions = node('footer', null, 'document-actions');
    const preview = safeHref(record.link);
    if (preview) {
      const item = link('打开交付预览 ↗', preview);
      item.target = '_blank';
      item.rel = 'noopener noreferrer';
      item.referrerPolicy = 'no-referrer';
      actions.append(item);
    }
    if (pending && activeData.permissions?.canReview === true) actions.append(
      button('提交修改意见', () => showAction('client', 'request_changes', record)),
      button('确认验收', () => showAction('client', 'accept', record), 'button primary'),
    );
    if (actions.childNodes.length) article.append(actions);
    return article;
  }
  function showAction(kind, action, record) {
    if (screen !== kind || dialogBusy || !todo(kind, record)) return;
    activeAction = { kind, action, id: record.id };
    const supplier = kind === 'supplier';
    const changes = action === 'request_changes';
    const title = supplier ? '确认收到采购单' : changes ? '提交修改意见' : '确认验收此版本';
    el('dialog-title').textContent = title;
    el('dialog-summary').textContent = supplier ? `${record.title}。这只是收到采购单的回执，不代表签署合同或完成履约。` : `${record.title}${Number.isInteger(record.version) ? ` · V${record.version}` : ''}`;
    el('dialog-submit').textContent = title;
    el('dialog-feedback-field').hidden = supplier;
    const feedback = el('dialog-feedback');
    feedback.required = changes;
    feedback.value = '';
    feedback.placeholder = changes ? '请描述需要调整的地方' : '可补充验收说明';
    el('dialog-feedback-label').textContent = changes ? '修改意见（必填）' : '验收说明（可选）';
    setStatus('dialog-status', '');
    el('action-dialog').showModal();
  }
  function closeAction() {
    if (dialogBusy) return;
    activeAction = null;
    el('dialog-feedback').value = '';
    const dialog = el('action-dialog');
    if (dialog.open) dialog.close();
  }
  function readActivation() {
    const params = new URLSearchParams(location.hash.slice(1));
    const value = params.get('activation') || params.get('token');
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    return typeof value === 'string' && /^[A-Za-z0-9_+=./-]{24,512}$/.test(value) ? value : '';
  }
  async function boot() {
    const initial = ++requestId;
    token = readActivation();
    if (token) { showGate('activate'); return; }
    try {
      const result = await call(authUrl('me'));
      if (initial !== requestId) return;
      if (result.authenticated === true && result.actor?.source === 'local') startSession(result);
      else {
        showGate();
        if (result.authenticated === true && result.actor?.source === 'xiaobai' && [...permissionsOf(result.actor)].some(p => internal.has(p))) el('legacy-workspace').hidden = false;
      }
    } catch (error) {
      if (initial !== requestId) return;
      if (error.status === 401) showGate();
      else showGate('login', '暂时无法检查登录状态。可以重新登录，或稍后刷新。', true);
    }
  }

  el('login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (formBusy) return;
    const username = el('username').value.trim();
    if (!username) { setStatus('gate-status', '请输入登录账号。', true); return; }
    formBusy = true;
    el('login-button').disabled = true;
    setStatus('gate-status', '正在登录…');
    try { startSession(await call(authUrl('login'), { username, password: el('password').value })); }
    catch (error) {
      el('password').value = '';
      setStatus('gate-status', error.status === 401 ? '账号或密码不正确。' : error.message || '登录失败，请重试。', true);
      el('password').focus();
    } finally { el('login-button').disabled = false; formBusy = false; }
  });
  el('activation-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (formBusy || !token) return;
    const password = el('new-password').value;
    if (password !== el('confirm-password').value) { setStatus('gate-status', '两次输入的密码不一致。', true); el('confirm-password').focus(); return; }
    formBusy = true;
    el('activation-button').disabled = true;
    el('back-to-login').disabled = true;
    setStatus('gate-status', '正在激活账号…');
    try { startSession(await call(authUrl('activate'), { token, password })); }
    catch (error) { setStatus('gate-status', error.message || '激活失败，请检查链接和密码。', true); }
    finally { el('activation-button').disabled = false; el('back-to-login').disabled = false; formBusy = false; }
  });
  el('back-to-login').addEventListener('click', () => showGate());
  el('refresh').addEventListener('click', () => { if (screen !== 'home') void loadPortal(screen); });
  el('logout').addEventListener('click', async () => {
    const control = el('logout');
    control.disabled = true;
    status('正在退出…');
    try { await call(authUrl('logout'), {}); showGate('login', '已退出登录。'); }
    catch (error) {
      if (error.status === 401) showGate('login', '已退出登录。');
      else status(error.message || '暂时无法退出，请重试。', true);
    } finally { control.disabled = false; }
  });
  el('action-dialog').addEventListener('cancel', (event) => { event.preventDefault(); closeAction(); });
  el('dialog-cancel').addEventListener('click', closeAction);
  el('action-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!activeAction || dialogBusy || !actor) return;
    const action = activeAction;
    const feedback = el('dialog-feedback').value.trim();
    if (action.action === 'request_changes' && !feedback) { setStatus('dialog-status', '请填写修改意见。', true); el('dialog-feedback').focus(); return; }
    dialogBusy = true;
    el('dialog-submit').disabled = true;
    el('dialog-cancel').disabled = true;
    setStatus('dialog-status', '正在提交…');
    try {
      const result = await call(portalUrl, { ...action, ...(feedback ? { feedback } : {}) });
      if (result.ok !== true) throw new Error('未收到提交确认，请刷新列表核对。');
      dialogBusy = false;
      closeAction();
      const notice = action.action === 'acknowledge' ? '已确认收到采购单。' : action.action === 'request_changes' ? '修改意见已提交。' : '此版本已验收。';
      await loadPortal(action.kind, notice);
    } catch (error) {
      if (error.status === 401) showGate('login', '登录已过期，请重新登录。', true);
      else setStatus('dialog-status', error.message || '提交失败，请重试。', true);
    } finally { dialogBusy = false; el('dialog-submit').disabled = false; el('dialog-cancel').disabled = false; }
  });
  window.addEventListener('hashchange', () => {
    const next = readActivation();
    if (next) { token = next; showGate('activate'); }
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      el('workspace').hidden = true;
      el('gate').hidden = true;
      el('startup').hidden = false;
      void boot();
    }
  });
  void boot();
})();
