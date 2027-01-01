(function () {
  'use strict';

  if (window.top !== window || window.location.protocol !== 'https:' ||
      !['/ledger/', '/ledger/index.html'].includes(window.location.pathname) || window.BiinMobile) return;

  const routes = {
    overview: { hash: 'overview', label: '工作台' },
    projects: { hash: 'projects', label: '项目管理' },
    entries: { hash: 'entries', label: '收支与报销' },
    reimbursements: { hash: 'entries', label: '收支与报销' },
    'quick-entry': { hash: 'overview', label: '工作台' },
    'network-pitches': { hash: 'network', label: '协作网络', selector: '.op-net' },
    'network-jobs': { hash: 'network', label: '协作网络', selector: '.op-net' },
    'network-find': { hash: 'network', label: '协作网络', selector: '.op-net' },
    'network-profile': { hash: 'network', label: '协作网络', selector: '.op-net' },
    'network-settings': { hash: 'network', label: '协作网络', selector: '.op-net' },
    'opc-network': { hash: 'network', label: '协作网络', selector: '.op-net' },
    finance: { hash: 'network', label: '协作网络', selector: '.op-net' },
    partnerships: { hash: 'network', label: '协作网络', selector: '.op-net' },
    'company-query': { hash: 'settings', label: '公司与设置', selector: 'details#company-services' },
    'company-settings': { hash: 'settings', label: '公司与设置', selector: 'details#company-services' },
    crm: { hash: 'crm', label: '商务与客户', selector: '.acrm' },
    leads: { hash: 'crm', label: '商务与客户', selector: '.acrm' },
    contracts: { hash: 'contracts', label: '合同中心', selector: '.contract-center' },
    drive: { hash: 'drive', label: '工作云盘', selector: '.drv:not(.drv-mini)' },
    calendar: { hash: 'calendar', label: '全局日历', selector: '.ac-calendar:not(.ac-mini)' },
    website: { hash: 'website', selector: '.wb-web:not(.wb-empty)' },
    accounts: { hash: 'accounts', label: '账号与权限', selector: '.aacc' },
    planner: { hash: 'projects', label: '项目管理' },
    'ai-tasks': { hash: 'overview', label: '工作台' },
    contacts: { hash: 'contacts', label: '合作方' },
    invoices: { hash: 'invoices', label: '发票与凭证' },
    people: { hash: 'people', label: '工资与劳务' },
    assets: { hash: 'assets', label: '固定资产' },
    reports: { hash: 'reports', label: '财务报表' },
    tax: { hash: 'tax', label: '税务与月结', selector: '.txd' },
    settings: { hash: 'settings', label: '公司与设置', selector: '.settings-actions' },
    updates: { hash: 'settings', label: '公司与设置', selector: 'details.w31-entry.up32' },
    'ai-settings': { hash: 'settings', label: '公司与设置', selector: 'details#assistant-settings' },
    guide: { hash: 'guide', label: '使用指南', selector: '.og34' }
  };
  const dialogs = {
    planner: 'dialog.gv[open][aria-label="项目总览"]',
    'ai-tasks': 'dialog.at-dialog[open][aria-label="AI 任务队列"]',
    reimbursements: '.reimburse-dialog[aria-modal="true"][aria-label="项目报销单"]',
    'quick-entry': '.record-drawer[aria-modal="true"][aria-label="记一笔业务"]'
  };

  let pending;

  function workspace() {
    return document.querySelector('#root .app-shell.baice-native');
  }

  function routeFor(id) {
    return typeof id === 'string' && Object.prototype.hasOwnProperty.call(routes, id) ? routes[id] : undefined;
  }

  function visible(element) {
    return Boolean(element && !element.hidden && element.getClientRects().length &&
      window.getComputedStyle(element).visibility === 'visible');
  }

  function canLeave() {
    const modal = 'dialog[open], [role="dialog"][aria-modal="true"], .drawer-overlay, .modal-overlay, .contract-overlay';
    if (Array.from(document.querySelectorAll(modal)).some(visible)) return false;

    const websiteState = document.querySelector('.wb-web .wb-title [aria-live="polite"]');
    if (visible(websiteState) && /^(未保存|处理中…)$/.test(websiteState.textContent.trim())) return false;

    // An unfinished key change must not be discarded or copied out of the secure form.
    if (Array.from(document.querySelectorAll('#company-services input[type="password"]')).some(input => input.value)) return false;
    const editor = document.activeElement;
    return !editor || !editor.matches('[contenteditable]:not([contenteditable="false"]), .wa34-connect input, #company-services input, [data-biin-panel="partnerships"] :is(input, textarea, select)');
  }

  function sidebarButton(shell, label) {
    return shell.querySelector('#workspace-navigation button[aria-label="' + label + '"]');
  }

  function atRoute(shell, route) {
    if (window.location.hash !== '#' + route.hash) return false;
    if (route.label) return sidebarButton(shell, route.label)?.getAttribute('aria-current') === 'page';
    return shell.querySelector('.topbar .breadcrumb b')?.textContent.trim() === '门户网站';
  }

  function textButton(root, selector, label) {
    return Array.from(root.querySelectorAll(selector)).find(button => button.textContent.trim() === label &&
      !button.disabled && visible(button));
  }

  function open(id) {
    const route = routeFor(id);
    const shell = workspace();
    if (!route || !shell || !canLeave()) return 0;

    if (atRoute(shell, route)) {
      pending = { id, step: undefined, done: false };
      return 1;
    }

    // FilmApp reads the initial hash only on mount. Its allowed navigation buttons
    // update both React's route and the hash, and preserve the page's leave guards.
    const button = route.label ? sidebarButton(shell, route.label) :
      sidebarButton(shell, routes.settings.label) || sidebarButton(shell, routes['opc-network'].label);
    if (!button || button.disabled) return 0;

    pending = { id, step: undefined, done: false };
    button.click();
    return 1;
  }

  function activate(name, button) {
    if (pending.done || !button || button.disabled || !visible(button) || !canLeave()) return;
    if (pending.step?.name !== name) pending.step = { name, attempts: 0, lastAttempt: 0 };

    const now = Date.now();
    if (pending.step.attempts >= 2 || now - pending.step.lastAttempt < 700) return;
    pending.step.attempts++;
    pending.step.lastAttempt = now;
    button.click();
  }

  function openWebsite(shell) {
    if (window.location.hash === '#settings') {
      activate('website', shell.querySelector('button.ws34-site[aria-label="门户网站"]'));
    } else if (window.location.hash === '#network') {
      const profile = textButton(shell, '.op-tabs button', '我的主页');
      if (profile?.getAttribute('aria-pressed') !== 'true') activate('website-profile', profile);
      else activate('website-link', textButton(shell, '.op-net .op-page button', '制作门户网站'));
    }
  }

  function openDialog(id, shell) {
    let button;
    if (id === 'planner') button = textButton(shell, 'main .section-toolbar button.button.primary', '项目总览 · 智能组队');
    if (id === 'ai-tasks') button = shell.querySelector('.topbar button.at-open[aria-label="AI 任务"]');
    if (id === 'reimbursements') {
      button = textButton(shell, 'main .case-mode button, main .section-toolbar button', '项目报销单');
    }
    if (id === 'quick-entry') button = textButton(shell, '.bw-home .bw-actions button', '记收支');
    activate(id, button);
  }

  function finish(requested) {
    if (requested) pending.done = true;
    return 1;
  }

  function ready(id) {
    const route = routeFor(id);
    const shell = workspace();
    if (!route || !shell) return 0;

    const requested = pending?.id === id;
    if (!atRoute(shell, route)) {
      if (requested && id === 'website' && !pending.done) openWebsite(shell);
      return 0;
    }
    const section = route.selector ? shell.querySelector(route.selector) : shell;
    if (!section || shell.querySelector('.content > .loading')) return 0;

    if (Object.hasOwn(networkRoutes, id)) {
      const label = networkRoutes[id];
      const control = id === 'network-settings' ? section.querySelector('button.op-settings[aria-label="连接管理"]') :
        Array.from(section.querySelectorAll('.op-tabs button[aria-pressed]')).find(button =>
          button.textContent.trim().replace(/[0-9]+$/, '') === label);
      if (!control || !visible(control)) return 0;
      if (control.getAttribute('aria-pressed') === 'true' && !(requested && !pending.done &&
          ((id === 'network-jobs' && !section.querySelector('.op-job-tools')) ||
           (id === 'network-find' && !section.querySelector('input[placeholder="搜六位号、名称、城市或服务"]'))))) return finish(requested);
      if (requested) activate(id, control);
      return 0;
    }
    // Only navigate. Never invoke a paid lookup, save a key or submit a partnership.
    if (id === 'finance') {
      const panel = document.querySelector('[data-biin-panel="finance"]');
      if (visible(panel)) return finish(requested);
      if (requested && !pending.done) activate(id, section.querySelector('button[data-biin-open="finance"]'));
      return 0;
    }
    if (id === 'partnerships') {
      const panel = section.querySelector('[data-biin-panel="partnerships"]');
      if (visible(panel)) {
        if (requested && !pending.done) panel.scrollIntoView({ block: 'start' });
        return finish(requested);
      }
      if (requested) activate(id, section.querySelector('button[data-biin-open="partnerships"]'));
      return 0;
    }
    if (id === 'company-settings' || id === 'company-query') {
      if (!section.open && requested && !pending.done && canLeave()) {
        section.open = true;
        section.scrollIntoView({ block: 'start' });
      }
      if (!section.open) return 0;
      const query = section.querySelector('button[data-biin-open="company-query"]');
      if (id === 'company-settings') return visible(query) ? finish(requested) : 0;
      if (visible(document.querySelector('dialog[open][data-biin-panel="company-query"]'))) return finish(requested);
      if (requested) activate(id, query);
      return 0;
    }
    if (id === 'leads') {
      const tab = textButton(section, '.acrm-nav button', '线索池');
      if (!tab) return 0;
      if (tab.getAttribute('aria-current') === 'page' && section.querySelector('input[aria-label="搜索线索"]')) return finish(requested);
      if (requested && tab.getAttribute('aria-current') !== 'page') activate(id, tab);
      return 0;
    }
    if (id === 'updates' || id === 'ai-settings') {
      if (section.open && section.querySelector(id === 'updates' ? '.up32-in' : '.wa33-body')) return finish(requested);
      if (requested && !pending.done && !section.open && canLeave()) {
        section.open = true;
        section.scrollIntoView({ block: 'start' });
      }
      return 0;
    }
    if (Object.prototype.hasOwnProperty.call(dialogs, id)) {
      if (visible(document.querySelector(dialogs[id]))) return finish(requested);
      if (requested) openDialog(id, shell);
      return 0;
    }
    return finish(requested);
  }

  // Display names mirror lib/ledger.mjs. Native views never infer cash direction from a positive amount.
  const entryTitles = {
    sale_ar: '验收开票（未收款）',
    sale_bank: '验收开票并收款',
    receive_ar: '收到客户款（冲应收）',
    receive_advance: '收到客户预付款',
    advance_sale: '预收款验收开票',
    early_invoice: '提前开票（未验收）',
    advance_vat: '预收款提前开票税额',
    early_revenue: '先开票后确认收入',
    defer_sale: '验收未到纳税时点',
    defer_vat: '待转销项转正',
    discount: '销售折让红字冲销',
    refund_client: '退还客户款',
    refund_advance: '退还客户预付款',
    vendor_ap: '制作分包挂账',
    vendor_bank: '制作分包直接付款',
    pay_vendor: '支付供应商款',
    prepay_vendor: '预付供应商',
    settle_prepay: '预付款结算制作成本',
    refund_vendor: '供应商退预付款',
    producer_advance: '制片预支备用金',
    producer_expense: '制片报销核销备用金',
    producer_return: '制片退回备用金',
    employee_expense: '员工垫付项目费用',
    repay_employee: '归还员工垫付款',
    expense_bank: '项目报销即时付款',
    mgmt_ap: '管理费用挂账',
    mgmt_bank: '管理费用直接付款',
    commission: '真实中介佣金挂账',
    deduct_vat: '进项勾选抵扣',
    transfer_vat: '进项税额转出',
    pay_vat: '缴纳增值税',
    pay_surcharge: '缴纳附加等税费',
    pay_cit: '缴纳企业所得税',
    pay_pit: '缴纳代扣个人所得税',
    pay_social: '缴纳社保公积金',
    social_employer: '零工资时单位社保计提',
    social_personal: '代垫个人社保',
    social_repay: '收回代垫个人社保',
    asset_buy: '购置固定资产',
    asset_ap: '购置固定资产（未付款）',
    owner_loan: '股东借款给公司',
    owner_repay: '归还股东借款',
    capital: '股东实缴出资',
    bank_fee: '银行手续费',
    bank_interest: '银行存款利息'
  };

  // The native clients share the signed-in document's HttpOnly session. Neither
  // cookies nor complete ledger records cross the WebKit / WebView boundary.
  const requests = new Map();
  const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
  const writes = new Set(['createLead', 'leadChange', 'createEvent', 'changeEvent', 'scheduleEvent', 'taskCompletion', 'saveTask', 'saveProject', 'markTax', 'taxCalendar']);
  const ledgerKinds = { projects: 'project', entries: 'entry', contacts: 'contact',
    reimbursements: 'projectReimbursement', contracts: 'contract' };
  const titles = { leadIntake:'客户材料', contractReview:'审查来稿合同', companyDossier:'信息报告', networkAction:'协作网络', leadDetail:'线索详情', pitches:'线索协作', pitchMembers:'选择伙伴', insight:'经营问答', studioAction:'工作台', billing: '服务点与订单', enroll: '开通协作网络', cacheIdentity: '核对工作室', thumbnail: '附件预览', network: '协作网络', joinNetwork: '加入协作网络', projectAction: '项目操作', guide: '操作提示', overview: '总览', brief: 'AI 简报', weather: '天气', projects: '项目', calendar: '日历', entries: '流水',
    contacts: '往来', contactReport: '综合调查报告', leads: '销售线索', tax: '税务提醒', contracts: '合同管理',
    reimbursements: '项目报销', drive: '工作云盘', project: '项目详情', lifecycle: '全周期管理',
    projectForm:'项目资料', projectContracts:'关联合同' };
  let documentActor, projectOpening = false;

  function failure(status, message) {
    return Object.assign(new Error(message), { status });
  }

  function reply(values) {
    return { ok: true, status: 200, error: '', title: '', subtitle: '', revision: 0,
      canWrite: false, metrics: [], items: [], ...values };
  }

  function row(values) {
    const result = { done: values.done === true, fields: values.fields || [] };
    for (const key of ['id', 'title', 'subtitle', 'detail', 'status', 'amount', 'date', 'end',
      'kind', 'ref', 'fromTime', 'toTime', 'note']) {
      result[key] = typeof values[key] === 'string' ? values[key] : '';
    }
    if (values.previewIds?.length) {
      result.previewId = values.previewIds[0];
      result.previewIds = values.previewIds;
    }
    return result;
  }

  // A list carries only the reference to its cover. Resolve the protected preview
  // separately when the row becomes visible. Never use the original as fallback.
  function covers(record) {
    if (!Array.isArray(record.attachments)) return [];
    return [...new Set(record.attachments.filter(file => typeof file?.id === 'string' && uuid.test(file.id) &&
      (!file.name || /[.](pdf|png|jpe?g|webp|docx)$/i.test(file.name) ||
        /^(application\/pdf|image\/(png|jpeg|webp))$/.test(file.mime))).map(file => file.id))];
  }

  function fields(pairs) {
    return pairs.filter(([, value]) => value !== undefined && value !== null && value !== '')
      .map(([label, value]) => ({ label, value: String(value) }));
  }

  const currency = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function yuan(amount) {
    if (amount == null || amount === '' || !Number.isFinite(Number(amount))) return '';
    return '¥' + currency.format(Number(amount));
  }
  const fen = amount => Number.isSafeInteger(amount) ? yuan(amount / 100) : '';
  const joined = (...parts) => parts.filter(Boolean).join(' · ');
  const byDate = (a, b) => b.date.localeCompare(a.date);
  const beijing = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
  });
  function localDate(value) {
    if (!value) return '';
    const date = new Date(value);
    return Number.isFinite(date.valueOf()) ? beijing.format(date) : '';
  }

  async function call(signal, path, body, binary = false) {
    const send = window.filmledger?.workspaceFetch || window.fetch.bind(window);
    const response = await send('/ledger/api/' + path, {
      method: body ? 'POST' : 'GET', credentials: 'same-origin', mode: 'same-origin',
      cache: 'no-store', redirect: 'error', signal,
      ...(binary ? {headers:{'Content-Type':'application/octet-stream'},body} :
        typeof FormData!=='undefined' && body instanceof FormData ? {body} : body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    });
    if (response.status === 401) throw failure(401, '登录已过期，请重新登录。');
    if (response.status === 403) throw failure(403, '当前账号没有此项权限。');
    if (response.status === 404) throw failure(404, '请核对工作台版本或确认记录是否仍然存在。');
    if (response.status >= 500) throw failure(response.status, '工作台暂时不可用，请稍后刷新。');
    const data = await response.json();
    if (!response.ok) throw failure(response.status, data.error || '操作未完成，请刷新后核对。');
    return data;
  }

  // Pages of a ledger must describe one revision, including for scoped staff.
  async function scanLedger(signal, visit) {
    let cursor = '', revision;
    do {
      const page = await call(signal, 'data' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''));
      if (!Number.isSafeInteger(page.revision) || (revision !== undefined && revision !== page.revision)) {
        throw failure(409, '账套已更新，请刷新后查看。');
      }
      revision = page.revision;
      for (const record of page.records) visit(record);
      if (page.next && page.next === cursor) throw failure(409, '分页位置已变化，请刷新。');
      cursor = page.next;
    } while (cursor);
    return revision;
  }

  async function ledger(signal, action, month, projectId) {
    const kind = ledgerKinds[action];
    const records = [];
    const names = new Map();
    const signed = new Map();
    let projectTitle;
    const revision = await scanLedger(signal, record => {
      if (projectId && record.kind === 'project' && record.id === projectId) projectTitle = record.name;
      if (record.kind === 'contact' || record.kind === 'project') names.set(record.id, record.name);
      if (kind === 'contract' && record.kind === 'contractEvent' && record.eventType === 'signed') {
        const previewIds = covers(record);
        const date = record.createdAt || record.date || '';
        if (previewIds.length && (!signed.has(record.contractId) || signed.get(record.contractId).date < date)) {
          signed.set(record.contractId, { date, previewIds });
        }
      }
      if (record.kind === kind && (!projectId || record.projectId === projectId) && (kind !== 'entry' || record.date?.slice(0, 7) === month)) records.push(record);
    });
    if (projectId && !projectTitle) throw failure(404, '未找到这个项目，请返回项目列表刷新。');

    const items = records.map(record => {
      const project = names.get(record.projectId);
      const contact = names.get(record.contactId);
      const base = { id: record.id, kind, status: record.status };
      switch (kind) {
        case 'project':
          return row({ ...base, title: record.name, subtitle: joined(record.code, contact),
            date: record.dueDate || record.completionDate, fields: fields([['客户', contact], ['编号', record.code]]) });
        case 'entry':
          return row({ ...base, previewIds: covers(record), title: entryTitles[record.type] || '业务流水', subtitle: joined(contact, project),
            amount: yuan(record.amount), date: record.date, note: record.memo, status: record.evidence,
            fields: fields([['业务单号', record.doc], ['项目', project], ['往来方', contact],
              ['发票号码', record.invoice], ['票面税额', yuan(record.vat)]]) });
        case 'contact':
          return row({ ...base, title: record.name, subtitle: record.role, note: record.notes,
            fields: fields([['联系人', record.person], ['电话', record.phone], ['邮箱', record.email],
              ['地址', record.address]]) });
        case 'contract':
          return row({ ...base, previewIds: signed.get(record.id)?.previewIds || covers(record),
            title: record.name, subtitle: joined(project, contact), date: record.signDate,
            amount: yuan(record.amount), fields: fields([['合同编号', record.code], ['我方角色', record.role],
              ['所属项目', project], ['合作方', contact], ['签署日期', record.signDate]]) });
        case 'projectReimbursement': {
          const lines = record.lines || [];
          const complete = lines.length && lines.every(line => line.amount);
          const total = complete ? lines.reduce((sum, line) => sum + Math.round(Number(line.amount) * 100), 0) : null;
          const statuses = { draft: '草稿', approved: '已入账 · 待还款', paid: '已还款', advance_settled: '已用备用金核销' };
          return row({ ...base, title: project || record.code, subtitle: joined(contact, lines.length + ' 笔'),
            status: statuses[record.status] || '待核对', date: localDate(record.createdAt), amount: fen(total),
            fields: fields([['报销单号', record.code], ['垫付人', contact], ...lines.map((line, index) =>
              [(index + 1) + ' ' + (line.category || '明细'), joined(line.date, line.purpose, yuan(line.amount), line.receiptStatus)])]) });
        }
      }
    });
    if (['entry', 'contract', 'projectReimbursement'].includes(kind)) items.sort(byDate);
    else items.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
    return { items, revision, subtitle: kind === 'entry' ? month : '', ...(projectId && {title:projectTitle}) };
  }

  // Only the editable projection crosses the native bridge. On save, re-read the complete
  // record at the original revision so status, attachments and other workbench fields survive.
  async function projectForm(signal, input, save) {
    const {id, requestId} = input;
    if (typeof id !== 'string' || id.length > 256 ||
        (save && (typeof requestId !== 'string' || !uuid.test(requestId)))) throw failure(400, '请重新打开项目。');
    const contacts = [];
    let original, rate = '6', duplicate = false;
    const revision = await scanLedger(signal, record => {
      if (id && record.kind === 'project' && record.id === id) original = record;
      if (!id && save && record.id === requestId) duplicate = true;
      if (record.kind === 'settings' && record.rate != null) rate = String(record.rate);
      if (record.kind === 'contact') contacts.push({id:record.id,name:record.name});
    });
    if (save && (revision !== input.revision || duplicate || !canLeave()))
      throw failure(409, '账套已更新，请刷新核对后再修改项目。');
    if (id && !original) throw failure(404, '未找到这个项目，请刷新项目列表。');
    if (!save) return {revision, projectForm:{id, code:original?.code || '', name:original?.name || '',
      contactId:original?.contactId || '', contract:String(original?.contract ?? ''), budget:String(original?.budget ?? ''),
      rate:String(original?.rate ?? rate), contacts:contacts.sort((a,b) => a.name.localeCompare(b.name,'zh-CN'))}};
    if (typeof input.name !== 'string' || !input.name.trim() || input.name.trim().length > 160)
      throw failure(400, '请填写项目名称，最多 160 个字。');
    if (typeof input.contactId !== 'string' || (input.contactId && !contacts.some(c => c.id === input.contactId)))
      throw failure(400, '请重新选择客户或代理。');
    const record = {...(original || {kind:'project', id:requestId, code:'', status:'制作中'}),
      name:input.name.trim(), contactId:input.contactId};
    for (const key of ['contract','budget','rate']) {
      if (typeof input[key] !== 'string') throw failure(400, '请核对项目金额和税率。');
      const value = input[key].trim();
      // Avoid turning a cleared amount on an existing contract into an implicit zero.
      if (!value && original && Number(original[key])) throw failure(400, '清空原金额或税率时，请明确填写 0。');
      if (original && value === String(original[key])) continue;
      if (key === 'rate') {
        if (!/^\d{1,3}(\.\d{1,4})?$/.test(value) || Number(value)>100)
          throw failure(400,'请按合同填写税率，范围 0–100，最多四位小数。');
      } else if (value && (!/^(0|[1-9]\d{0,10})(\.\d{1,2})?$/.test(value) || Number(value)>1e10))
        throw failure(400,'金额须为非负数，最多两位小数，最高 100 亿元。');
      record[key]=Number(value);
    }
    const result = await call(signal, 'data', {revision, ops:[{action:'save',record}]});
    if (!result.ok || !result.records?.some(r => r.id === record.id && r.kind === 'project'))
      throw failure(409, '未取得保存确认，请先刷新核对。');
    return {projectId:record.id,revision:result.revision};
  }

  // Match CAL_PHASES and timeOverlap in lib/calendar.mjs in this standalone client asset.
  const phases = { creative: '创意脚本', preproduction: '前期筹备', shoot: '拍摄', edit: '剪辑',
    finish: '后期制作', delivery: '交付', custom: '其他制作' };
  const phaseName = key => Object.hasOwn(phases, key) ? phases[key] : key;

  function occupied(slot, event) {
    if (!event.busy || !event.start || event.start > slot.end || event.end < slot.start) return false;
    if (slot.fromTime && event.fromTime && slot.start === slot.end && event.start === event.end) {
      return slot.fromTime < event.toTime && event.fromTime < slot.toTime;
    }
    return true;
  }

  async function projectDetail(signal, id, lifecycle) {
    const data = await call(signal, 'projects/overview?compact=1&projectId=' + encodeURIComponent(id));
    const { project, finance } = data;
    if (project.id !== id) throw failure(409, '项目已变化，请刷新。');
    const client = data.clientName || data.contacts?.find(c => c.id === project.contactId)?.name;
    const metrics = fields([['含税报价及合同', fen(finance?.quoteGrossCents)],
      ['项目预算', fen(finance?.budgetCents ?? data.budgetCents)], ['实际成本', fen(finance?.actualCents)],
      ['预计成本', fen(finance?.forecastCents)]]);
    const items = (data.plan?.tasks || []).filter(t => !t.archived).map(t => {
      const done = !!(t.done || t.actualDate);
      return row({ id: t.id, title: t.title, kind: 'task', subtitle: phaseName(t.phase), date: t.startDate || t.endDate,
        end: t.endDate || t.startDate, status: done ? '已完成' : '待完成', done,
        fields: fields([['地点', t.location], ['实际完成', t.actualDate]]) });
    });
    const result = { title: project.name, subtitle: joined(project.code, project.status, client), metrics, items };
    if (!lifecycle) return result;
    const active = !['已归档','已完工'].includes(project.status);
    const state = lifecycle.schedule && active ? await call(signal, 'calendar/state') : null;
    if (state && state.revision !== data.revision) throw failure(409, '项目排期已变化，请刷新。');
    const canWrite = !!state && Number.isSafeInteger(state.revision) && state.revision >= 0;
    const tasks = new Map((state?.events || []).filter(e => e.kind === 'task' && e.projectId === id).map(e => [e.ref,e]));
    const people = new Map((state?.participants || []).map(p => [p.id,p.name]));
    const planned = new Map((data.plan?.tasks || []).map(t => [t.id,t]));
    result.items = items.map(item => {
      const event = tasks.get(item.id);
      const assigneeId = event?.assigneeId || '';
      const assignee = people.get(assigneeId) || '';
      return {...item, ref:item.id, id:event?.id || item.id, phase:planned.get(item.id)?.phase || 'custom',
        location:planned.get(item.id)?.location || '',
        editable:canWrite && event?.editable === true, tentative:event?.tentative === true, assigneeId,
        detail:assignee, fields:[...item.fields,...fields([['负责人',assignee]])]};
    });
    for (const n of data.nodes || []) {
      if (n.status === 'cancelled') continue;
      const done = n.status === 'done';
      result.items.push(row({id:n.id, kind:'milestone', title:n.title, subtitle:'履约节点', date:n.dueDate, done,
        status:done ? '已完成' : n.dueDate ? '待办理' : '待定日期'}));
    }
    return {...result, canWrite, taskRevision:canWrite ? state.revision : -1,
      participants:canWrite ? [...people].map(([id,name]) => ({id,name})) : []};
  }

  const leadStages = { brief:'需求沟通', proposal:'准备方案', submitted:'已提交', waiting:'待反馈',
      paused:'暂停', won:'已中选', lost:'未中选', converted:'已转商机', archived:'已归档' };
  // Use the same CRM visibility and timeline ordering as the desktop lead desk.
  function leadRecord(data, id, canPitch, mayWrite) {
    const record = data.leads.find(item => item.id === id);
    if (!record) throw failure(404, '线索不存在或已不可见，请刷新。');
    const {title,company,person,contact,source,notes,expectedCents,owner,status,phase,next,followUpDate,
      createdAt,updatedAt,categoryId,opportunityId,history = [],changes = []} = record;
    const opportunity = opportunityId && data.opportunities?.find(o=>o.id === opportunityId);
    const events = new Map();
    const add = (row, caption, note) => events.set(row.id, {id:row.id, stamp:row.createdAt||row.date||'',
      title:caption, note:note||'',...(row!==record && row.materials?.length ? {materials:row.materials} : {})});
    add(record, '登记线索 · '+owner, title);
    for (const item of history) add(item, (leadStages[item.phase]||'联系')+' · '+item.actorName,
      joined(item.note, joined(item.company,item.person,item.contact), item.next, item.followUpDate));
    for (const item of [...changes, ...(opportunity?.changes||[])]) add(item,item.summary+' · '+item.actorName,item.note);
    if (opportunity) {
      add({id:opportunityId,date:opportunity.updatedAt||updatedAt},
        opportunity.projectId?'已赢单立项':opportunity.stage==='lost'?'未中选':'跟进商机',opportunity.title);
      for (const item of data.activities||[]) if (item.opportunityId===opportunityId && !events.has(item.id))
        add(item, '商机跟进 · '+(item.actorName||owner), item.note);
      for (const q of data.quotes||[]) if(q.opportunityId===opportunityId)
        add({id:q.id,date:q.updatedAt}, '报价 V'+q.version+' · '+(q.status==='approved'?'已批准':q.status==='submitted'?'待审批':'草稿'),q.title);
    }
    const canWrite = mayWrite && data.permissions?.includes('sales.write') === true && Number.isSafeInteger(data.revision);
    return {canWrite, canMaintain:canWrite, canPitch, revision:data.revision, categories:data.categories||[],
      clients:canWrite ? (data.clients||[]).map(({id,name,ledgerMissing})=>({id,name,ledgerMissing})) : [],
      team:canWrite ? (data.people||[]).map(({id,clientId,name,phone})=>({id,clientId,name,phone})) : [],
      opportunity:opportunity ? {id:opportunityId,title:opportunity.title,stage:opportunity.stage,projectId:opportunity.projectId} : undefined,
      lead:{id,title,company,person,contact,source,notes,expectedCents,owner,status,phase,next,followUpDate,
        createdAt,updatedAt,categoryId,opportunityId,history,changes,
        materials:(record.materials||[]).map(({id,name,mime,size})=>({id,name,mime,size})),
        timeline:[...events.values()].sort((a,b)=>b.stamp.localeCompare(a.stamp))}};
  }

  function leads(data) {
    const stages=leadStages;
    const opportunities=new Map((data.opportunities||[]).map(o=>[o.id,o.stage]));
    const phase=lead=>{
      if(lead.status==='archived')return 'archived';
      if(lead.status==='converted'){
        const next=opportunities.get(lead.opportunityId);
        return ['won','lost'].includes(next)?next:'converted';
      }
      return lead.phase||'brief';
    };
    return { revision: data.revision, categories:data.categories||[], canWrite: data.permissions?.includes('sales.write') === true,
      items: data.leads.map(lead => row({ id: lead.id, title: lead.title, kind: 'lead',
        subtitle: joined(lead.company, lead.person), date: lead.followUpDate,
        status: stages[phase(lead)]||'跟进中', ref: phase(lead), detail: joined(lead.next,lead.owner),
        amount: fen(lead.expectedCents), note: lead.notes,
        fields: fields([['客户', lead.company], ['联系人', lead.person], ['联系方式', lead.contact],
          ['来源', lead.source], ['下次跟进', lead.followUpDate], ['最近沟通', lead.history?.[0]?.note]]) })) };
  }

  function calendar(data, canWrite, schedule = false) {
    const people = new Map((data.participants || []).map(item => [item.id, item.name]));
    const assignee = event => event.kind === 'task' && people.get(event.assigneeId) || '';
    const kinds = { personal: '个人日程', task: '项目排期', follow: '商务跟进', order: '委托',
      milestone: '履约节点', tax: '税务提醒' };
    return { revision: data.personalVersion, canWrite, subtitle: data.warning || '',
      items: data.events.map(event => ({busy:event.busy === true, reserve:event.reserve !== false,
        phase:event.phase || '', editable:canWrite && event.editable === true,
        ...(schedule && event.kind === 'task' ? {assigneeId:event.assigneeId || '', tentative:event.tentative === true} : {}),
        ...row({ id: event.id, ref: event.ref, kind: event.kind,
        title: event.title, subtitle: joined(kinds[event.kind], event.projectName, assignee(event)), detail: event.detail,
        note: event.note, done: event.done, date: event.start, end: event.end,
        fromTime: event.fromTime, toTime: event.toTime, status: event.done ? '已完成' : event.tentative ? '暂占' : event.busy ? '占用档期' : '',
        fields: fields([['阶段', phaseName(event.phase)], ['项目', event.projectName], ['伙伴', event.partner],
          ['负责人', assignee(event)], ['档期状态', event.kind === 'task' && !event.done ? event.tentative ? '暂占' : '已确认' : '']]) }) })) };
  }

  const taxKinds = { vat: '增值税及附加', cit: '企业所得税预缴', pit: '个税扣缴', stamp: '印花税',
    ad: '文化事业建设费', input: '进项票催收', yearend: '年末凭证盘点', annual: '年度汇算', evidence: '汇算前复核凭证' };
  const taxStatus = { done: '已登记', overdue: '已过参考日', today: '今天', soon: '临近', later: '待办' };

  function validSelection(kinds) {
    return Array.isArray(kinds) && kinds.length <= Object.keys(taxKinds).length &&
      new Set(kinds).size === kinds.length && kinds.every(key => typeof key === 'string' && Object.hasOwn(taxKinds, key));
  }

  function tax(data) {
    const calendar = data.calendar;
    const available = data.canConfigure === true && typeof calendar?.enabled === 'boolean' && validSelection(calendar.kinds);
    const taxCalendar = available ? { enabled: calendar.enabled, configured: !!data.profile?.vatType && data.profile.vatType !== 'unknown',
      kinds: calendar.kinds, options: Object.entries(taxKinds).map(([value, label]) => ({ value, label })) } : undefined;
    const evidence = data.evidence;
    return { revision: data.revision, canWrite: data.canConfigure, taxCalendar, subtitle: data.month + ' · 凭证核对',
      metrics: fields([['年内待补凭证', fen(evidence.missingFen)],
        ['待确认进项税额', data.periodProfile?.vatType === 'general' ? fen(evidence.pendingFen) : '']]),
      items: [...data.events].sort((a,b)=>Number(a.done)-Number(b.done)||a.dueDate.localeCompare(b.dueDate)).map(event => row({ id: event.id, ref: event.id, kind: 'tax', title: event.title,
        subtitle: joined(event.period, event.source), detail: event.detail, status: taxStatus[event.status],
        date: event.dueDate, done: event.done, fields: fields([['所属期', event.period], ['日期来源', event.source]]) })) };
  }

  function drive(data) {
    const folders = new Map(data.folders.map(folder => [folder.id, folder.name]));
    return { items: data.files.filter(file => !file.trash).map(file => row({
      id: file.id, title: file.name, kind: 'file', subtitle: folders.get(file.folderId) || '工作云盘',
      date: localDate(file.at), status: file.private ? '内部资料' : '',
      fields: fields([['文件格式', file.mime], ['文件大小', file.size + ' 字节']])
    })).sort(byDate) };
  }

  async function cityScope(actorId) {
    if (!window.crypto?.subtle) return '';
    const bytes = new TextEncoder().encode(JSON.stringify([window.location.origin, actorId]));
    const digest = await window.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  }

  function briefFields(value) {
    return { date: value?.date || beijing.format(new Date()), greeting: value?.greeting || '你好',
      summary: value?.summary || '今日简报暂不可用，稍后刷新试试。', ai: value?.ai === true,
      canAsk: value?.canAsk === true };
  }

  // Keep the app's network snapshot narrow. Never expose invite tokens, raw notes,
  // private files, profiles, or counterparties' orders through the native bridge.
  const codePattern = /^[1-9]\d{5}$/;
  const networkRoutes = { 'network-pitches':'线索', 'network-jobs':'协作单', 'network-find':'找伙伴',
    'network-profile':'我的主页', 'network-settings':'连接管理' };
  let joinAllowed = false, joining = false, memberConnected = false;

  // A native detail view uses an explicit allowlist. No arbitrary URL, storage
  // access or replay across a membership change. State is never cached offline.
  let networkBusy = false;
  async function nativeNetwork(signal,input,canFinance) {
    const {route,body={},expectedCode,confirmed} = input;
    if (!['state','profile','invite','disconnect','join','restore','replace','forget','order','action','bind',
      'partnerships','finance','cost','disclosure','connection','budget','assessment'].includes(route) || !body || typeof body!=='object' || Array.isArray(body))
      throw failure(400,'请核对协作操作。');
    if (route==='connection') return {raw:await call(signal,'opc/connection')};
    if (route==='state') {
      const data=await call(signal,'opc/state');
      const snapshot=networkReply(data,canFinance);
      if (!signal.aborted) { joinAllowed=snapshot.canJoin; memberConnected=snapshot.connected; }
      let projects = [];
      if (canFinance && data.connected) {
        try { projects = await call(signal,'opc/project-options'); }
        catch (error) {
          // Earlier workspaces have no compact project picker endpoint.
          if (error.status !== 404) throw error;
          const page = await ledger(signal,'projects');
          projects = page.items.map(({id,title,status}) => ({id,name:title,status}));
        }
      }
      return {raw:{...data,projects}};
    }
    if ((route==='finance' || route==='disclosure') && !canFinance) throw failure(403);
    const read=route==='disclosure' || (['budget','assessment'].includes(route) && body.action==='read') || (['partnerships','finance'].includes(route) && body.action==='list');
    if (!read && (networkBusy || joining || !canLeave() || confirmed!==true)) throw failure(409,'请先核对本次协作操作。');
    if (['join','replace','restore'].includes(route)) {
      joinFields({invitation:body.invitation,name:route==='restore'?'恢复':body.name,city:body.city||''});
      if (route==='join' && !joinAllowed) throw failure(409,'请刷新后核对邀请。');
    }
    if (['forget','disconnect','restore','replace'].includes(route) && (!body.revision || body.confirm!==true))
      throw failure(409,'请刷新后核对柏应号。');
    if (route==='disclosure') {
      if (typeof body.projectId!=='string' || !body.projectId) throw failure(400);
      return {raw:await call(signal,'opc/disclosure?projectId='+encodeURIComponent(body.projectId))};
    }
    if (!read) networkBusy=true;
    try {
      const data={...body};
      if (!['join','restore','replace','forget'].includes(route)) {
        const connection=await call(signal,'opc/connection');
        if (!codePattern.test(expectedCode) || expectedCode!==connection?.code || !connection.revision ||
            (input.expectedRevision && input.expectedRevision!==connection.revision))
          throw failure(409,'协作身份已变化，请刷新核对。');
        if (!['budget','assessment'].includes(route)) data.expectedMembership={code:expectedCode,revision:connection.revision};
      }
      if (signal.aborted || (!read && !canLeave())) throw failure(409);
      const raw=await call(signal,'opc/'+route,data);
      if (!read && !signal.aborted) {
        window.dispatchEvent(new CustomEvent('biin-mobile-saved',{detail:'networkAction'}));
        if (route==='join') joinAllowed=false;
      }
      return {raw};
    } finally { if (!read) networkBusy=false; }
  }

  function networkOrder(order, code) {
    if (!order || !order.id || order.from === order.to ||
        (order.from !== code && order.to !== code)) return null;
    const received = order.to === code;
    const other = received ? order.from : order.to;
    if (!codePattern.test(other)) return null;
    const state = order.status;
    const done = ['cancelled', 'declined', 'settled'].includes(state);
    const working = ['accepted', 'revision', 'delivered'].includes(state);
    let phase = '状态待核对', next = '请打开工作台核对', pending = false;
    if (done) {
      phase = { cancelled:'已撤回', declined:'已谢绝', settled:'已结清' }[state];
      next = '查看协作记录';
    } else if (state === 'invited') {
      phase = order.quote ? '待确认报价' : '待接单';
      pending = order.quote ? !received : received;
      next = order.quote ? (received ? '等对方确认报价' : '核对伙伴的新报价') :
        (received ? '查看邀请，决定是否接单' : '等伙伴回复邀请');
    } else if (working && order.change) {
      phase = '待确认变更';
      pending = order.change.by === other;
      next = pending ? '核对变更内容' : '等对方确认变更';
    } else if (working && !received && order.pendingCost && order.projectView?.allowCost === true) {
      phase = '待核对成本'; next = '核对制作成本'; pending = true;
    } else if (state === 'delivered') {
      phase = '待验收'; pending = !received;
      next = received ? '等对方验收成果' : '查看成果，核对后验收';
    } else if (working) {
      phase = state === 'revision' ? '待修改' : '待交付'; pending = received;
      next = received ? (state === 'revision' ? '修改后重新交付' : '准备交付成果') : '等伙伴提交成果';
    } else if (state === 'approved') {
      phase = order.paidCents > 0 ? '部分已付' : '待付款'; pending = !received;
      next = received ? '等对方付款' : '核对实际付款后再登记';
    } else if (state === 'paid') {
      phase = '待确认到账'; pending = received;
      next = received ? '核对银行到账后再确认' : '等伙伴确认到账';
    }
    return row({ id:order.id, kind:received ? 'received' : 'sent', ref:other, title:order.title,
      subtitle:(received ? order.fromName : order.toName) || other, status:phase, detail:next,
      amount:fen(order.amountCents), note:pending ? 'pending' : '', done,
      date:done ? '' : ['approved','paid'].includes(state) ? order.payDue : order.due });
  }

  function networkReply(data, canFinance) {
    const linked = data?.connected, person = data?.me, caps = data?.capabilities;
    const code = person?.code;
    if (typeof linked !== 'boolean' || !Array.isArray(data.members) || !Array.isArray(data.orders) ||
        (linked && (!codePattern.test(code) || !data.origin || data.revoked))) {
      throw failure(409, '协作资料不完整，请刷新核对。');
    }
    const label = text => typeof text === 'string' ? text : '';
    // The full workspace verifies the original number before restoring it.
    // Expose only a flag to native apps, never the previous origin or credentials.
    const needsRecovery = !linked && (data.revoked === true || !!data.previous);
    return { connected:linked, revoked:data.revoked === true, needsRecovery, canJoin:!linked && !needsRecovery, canFinance,
      canInvite:linked && data.canInvite === true, canOrder:linked && caps?.order !== false,
      canPublish:linked && caps?.publish !== false, canReceive:linked && caps?.receive !== false,
      myCode:linked ? code : '', myName:linked ? label(person.name) : '',
      myCity:linked ? label(person.city) : '', myHeadline:linked ? label(person.headline) : '',
      myContact:linked ? label(person.contact) : '', myIdentity:linked ? label(person.identityType) : '',
      items:linked ? data.orders.map(order => networkOrder(order, code)).filter(Boolean) : [],
      members:linked ? data.members.filter(m => m && codePattern.test(m.code) && m.code !== code)
        .map(m => row({ id:m.code, title:m.name, subtitle:m.city, detail:m.headline, kind:label(m.identityType), note:label(m.contact),
          status:m.available === true ? '可接洽' : '暂停接单' })) : [] };
  }

  const purchaseBlock = value => ['billing_off','free','no_access','fee_unset','no_channel','no_plan'].includes(value) ? value : '';

  function cancelInput(input, body) {
    const platform=input.originalPlatform ?? input.orderPlatform ?? input.platform;
    if (input.confirmed!==true || !['android','web'].includes(platform) ||
        !['wechat','alipay'].includes(input.channel) || !/^[a-f0-9]{32}$/.test(input.orderId)) throw failure(400);
    Object.assign(body,{platform,confirmed:true,orderId:input.orderId,channel:input.channel});
    if (platform==='web' && input.channel==='wechat' && input.wechatH5===true) body.wechatH5=true;
  }

  // Only reconciliation can refer to another channel's platform. The hub checks ownership
  // and the stored order platform. A web order can never be launched by the SDK.
  function useOriginalPlatform(input, body) {
    if (input.orderPlatform == null || input.orderPlatform === input.platform) return;
    if (input.platform !== 'android' || input.orderPlatform !== 'web' || input.channel !== 'wechat' ||
        !/^[a-f0-9]{32}$/.test(input.orderId)) throw failure(400);
    body.platform = 'web';
    if (input.wechatH5 === true) body.wechatH5 = true;
  }

  function paymentWindow(order) {
    if (!['wechat','alipay'].includes(order.channel)) return {};
    const expiresInMs = Number.isSafeInteger(order.expiresInMs) ? order.expiresInMs :
      Number.isSafeInteger(order.expiresAt) ? Math.max(0,order.expiresAt - Date.now()) : undefined;
    return {expired:order.expired === true || expiresInMs === 0, expiresInMs,
      wechatH5:order.channel === 'wechat' && order.platform === 'web' && order.wechatH5 === true};
  }

  function bindOriginalOrder(input, body) {
    if (input.resumeOrderId === undefined) return;
    if (input.platform !== 'android' || typeof input.resumeOrderId !== 'string' ||
        !/^[a-f0-9]{32}$/.test(input.resumeOrderId)) throw failure(400);
    body.resumeOrderId = input.resumeOrderId;
  }

  function paymentHint(error) {
    if (error.status !== 424) return '';
    // Never pass arbitrary upstream messages, receipt payloads or merchant data through the bridge.
    const code = /\[WX-(SIGN|KEY|BIND|AUTH|PARAM|ORDER|NET|REVIEW)\]/.exec(error.message)?.[1];
    const hints = {
      SIGN:'请联系运营方核对商户签名和证书。',
      KEY:'未能核验微信响应，请联系运营方核对微信支付公钥。',
      BIND:'请联系运营方核对应用与微信支付商户号的绑定。',
      AUTH:'请联系运营方核对微信支付产品权限。',
      PARAM:'请联系运营方核对微信下单参数。',
      ORDER:'请先核对原订单。',
      NET:'微信支付连接暂时异常，请稍后核对订单。',
      REVIEW:'请联系运营方核对原订单。'
    };
    return code ? hints[code] + '已付款请勿重复支付。 [WX-' + code + ']' : '';
  }

  // All enrollment writes use the existing authenticated, same-origin session.
  // A payment SDK response is never authority to grant access.
  async function enrollment(signal, input, admin) {
    const { action, platform, identityType } = input;
    const invalid = () => failure(400, '请重新核对开通信息。');
    if (!['ios', 'android'].includes(platform)) throw invalid();
    if (action === 'delivered') {
      // Only reconcile a local unfinished StoreKit transaction after this workspace
      // has actually connected. Never return another application's payment payload.
      if (!admin || platform !== 'ios' || !memberConnected) throw failure(403);
      const { application } = await call(signal, 'opc/enroll', { action:'catalog', platform });
      const order = application?.order;
      if (application?.status !== 'joined' || order?.platform !== 'ios' || order.channel !== 'apple') return {};
      const { id, channel, planId, amountCents, productId, appAccountToken } = order;
      return { enrollmentOrder:{id, channel, planId, amountCents, platform, productId, appAccountToken, sandbox:order.payload?.sandbox === true} };
    }
    if (action !== 'support') {
      if (!admin) throw failure(403);
      if (!joinAllowed || joining || signal.aborted || !canLeave()) throw failure(409);
    }
    const body = { action, platform };
    const text = value => typeof value === 'string' ? value : '';
    const store = platform === 'ios' ? ['apple'] : ['wechat', 'alipay'];
    switch (action) {
      case 'recognize':
      case 'apply': {
        if (input.consent !== true || !['personal', 'company'].includes(identityType) ||
            !text(input.image).startsWith('data:image/jpeg;base64,') || input.image.length > 2097175) throw invalid();
        Object.assign(body, { identityType, consent: true, image: input.image });
        if (action === 'apply') {
          const name = text(input.name).trim(), city = text(input.city).trim(), legalName = text(input.legalName).trim();
          if (!name || !legalName || name.length > 50 || city.length > 40 || legalName.length > 100) throw invalid();
          Object.assign(body, { name, city, legalName });
        }
        break;
      }
      case 'order':
        if (!text(input.planId) || !Number.isSafeInteger(input.revision) || !store.includes(input.channel)) throw invalid();
        Object.assign(body, { planId:input.planId, revision:input.revision, channel:input.channel });
        bindOriginalOrder(input, body);
        break;
      case 'cancel': cancelInput(input,body); break;
      case 'verify':
        if (!text(input.orderId)) throw invalid();
        useOriginalPlatform(input, body);
        body.orderId = input.orderId;
        body.proof = {};
        if (platform === 'ios') {
          if (!/^\d{1,30}$/.test(text(input.proof?.transactionId))) throw invalid();
          body.proof.transactionId = input.proof.transactionId;
        }
        break;
      case 'catalog': case 'support': case 'withdraw': case 'activate': break;
      default: throw invalid();
    }
    const write = !['catalog', 'support'].includes(action);
    if (write) joining = true;
    try {
      const data = await call(signal, 'opc/enroll', body);
      if (signal.aborted) throw failure(408);
      const support = value => ({ email:text(value?.email), feishu:text(value?.feishu) });
      const order = source => {
        const result = { id:text(source.id), channel:text(source.channel), planId:text(source.planId),
          ...paymentWindow(source), amountCents:source.amountCents, sandbox:source.payload?.sandbox === true, platform:text(source.platform), productId:text(source.productId), appAccountToken:text(source.appAccountToken) };
        if (action === 'order' && store.includes(source.channel)) {
          const keys = source.channel === 'apple' ? ['productId','appAccountToken'] : source.channel === 'alipay' ?
            ['orderInfo'] : ['appId','partnerId','prepayId','packageValue','nonceStr','timeStamp','sign'];
          result.payload = Object.fromEntries(keys.map(k => [k, text(source.payload?.[k])]));
        }
        return result;
      };
      switch (action) {
        case 'support': return { support:support(data) };
        case 'activate':
          if (data.connected !== true) throw failure(409);
          joinAllowed = false;
          return { connected:true };
        case 'cancel': case 'verify': return { paid:data.paid === true, closed:data.closed === true };
        case 'order': return { enrollmentOrder:order(data.order) };
        case 'recognize': return { recognizedName:text(data.name) };
        default: {
          if (!['invite','free','paid'].includes(data.mode) || !Number.isSafeInteger(data.revision)) throw failure(409);
          const application = data.application;
          const plans = (data.plans || []).filter(p => text(p?.id) && text(p.title) && Number.isInteger(p.months) &&
            p.months > 0 && Number.isSafeInteger(p.amountCents) && p.amountCents > 0)
            .map(p => ({ id:p.id, title:p.title, months:p.months, priceCents:p.priceCents, amountCents:p.amountCents,
              productId:text(p.productId) }));
          return { enrollment:{ mode:data.mode, revision:data.revision, ocr:data.ocr === true, plans, support:support(data.support), purchaseBlock:purchaseBlock(data.purchaseBlock),
            channels:store.filter(channel => data.channels?.includes(channel)),
            application:application ? { status:text(application.status), identityType:text(application.identityType),
              name:text(application.name), city:text(application.city), reason:text(application.reason),
              order:application.order ? order(application.order) : undefined } : undefined } };
        }
      }
    } finally {
      if (write) joining = false;
    }
  }

  // Project only the owning workspace's on-screen fields. Never cache these replies,
  // move merchant secrets into the bridge or infer settlement from a client callback.
  let billingWrite = false;
  async function billing(signal, input, owner) {
    if (!owner) throw failure(403);
    const { action, platform, revision, confirmed, orderId, channel, planId, requestId, page = 0 } = input;
    const invalid = () => failure(400);
    const string = x => typeof x === 'string' ? x : '';
    const positive = x => Number.isSafeInteger(x) && x > 0;
    const channels = platform === 'ios' ? ['apple'] : platform === 'android' ? ['wechat', 'alipay'] : [];
    if (!channels.length) throw invalid();
    const body = { action, platform };
    const write = action !== 'status';
    if (write) {
      if (!/^[1-9][0-9]{5}$/.test(string(input.expectedCode))) throw invalid();
      body.expectedCode = input.expectedCode;
    }
    if (write && (billingWrite || joining || !canLeave() || signal.aborted)) throw failure(409);
    switch (action) {
      case 'status':
        if (!Number.isSafeInteger(page) || page < 0) throw invalid();
        body.page = page;
        break;
      case 'order':
      case 'accept':
        if (confirmed !== true || !Number.isSafeInteger(revision)) throw invalid();
        Object.assign(body, { revision, confirmed });
        if (action === 'order') {
          if (!channels.includes(channel) || !string(planId) || !uuid.test(string(requestId))) throw invalid();
          Object.assign(body, { planId, channel, requestId });
          bindOriginalOrder(input, body);
        }
        break;
      case 'cancel': cancelInput(input,body); break;
      case 'verify':
        if (!/^[a-f0-9]{32}$/.test(string(orderId))) throw invalid();
        useOriginalPlatform(input, body);
        body.orderId = orderId;
        if (platform === 'ios') {
          if (!/^\d{1,30}$/.test(string(input.proof?.transactionId))) throw invalid();
          body.proof = {transactionId:input.proof.transactionId};
        }
        break;
      case 'invoice': {
        const {title, taxId, email} = input;
        if (confirmed !== true || platform !== 'android' || !string(orderId) || !string(title).trim() ||
            !string(email).trim() || typeof taxId !== 'string' || (taxId && !/^[0-9A-Z]{18}$/.test(taxId))) throw invalid();
        Object.assign(body, {orderId,title,taxId,email,confirmed});
        break;
      }
      default: throw invalid();
    }
    function order(x, includePayload = false) {
      const result = {id:string(x.id), channel:string(x.channel), platform:string(x.platform), planId:string(x.planId),
        ...paymentWindow(x), productId:string(x.productId), amountCents:x.amountCents, points:x.points, revision:x.revision,
        appAccountToken:string(x.appAccountToken || x.payload?.appAccountToken), sandbox:x.sandbox === true || x.payload?.sandbox === true};
      if (includePayload) {
        if (result.platform !== platform || result.channel !== channel || result.planId !== planId ||
            !/^[a-f0-9]{32}$/.test(result.id) || !positive(result.amountCents) || !positive(result.points)) throw failure(409);
        const keys = channel === 'apple' ? ['productId','appAccountToken'] : channel === 'alipay' ? ['orderInfo'] :
          ['appId','partnerId','prepayId','packageValue','nonceStr','timeStamp','sign'];
        result.payload = Object.fromEntries(keys.map(k => [k,string(x.payload?.[k])]));
      }
      return result;
    }
    if (write) billingWrite = true;
    try {
      const data = await call(signal, 'opc/billing', body);
      if (signal.aborted) throw failure(408);
      if (action === 'cancel' || action === 'verify') return {paid:data.paid === true, closed:data.closed === true};
      if (action === 'order') return {billingOrder:order(data.order, true)};
      if (!Number.isSafeInteger(data.revision) || !Number.isSafeInteger(data.balance) ||
          !Number.isSafeInteger(data.held) || typeof data.free !== 'boolean' || typeof data.accepted !== 'boolean' ||
          !/^[1-9][0-9]{5}$/.test(string(data.code))) throw failure(409);
      const names = {doubao:'豆包',search:'工商信息',fuzzy:'模糊搜索',identity:'客户身份识别',verify:'企业核验',risk:'风险排查'};
      const rates = Object.entries(names).map(([key,label]) => {
        const cost = data.rates?.[key];
        if (cost === 0 || (data.free && positive(cost))) return {label,value:'免费'};
        return {label,value:positive(cost) ? cost + (key === 'fuzzy' ? ' 点 / 页' : ' 点 / 次') : '暂不可用'};
      });
      const paidAccess = data.paidAccess === true && data.enabled === true && !data.free &&
        Object.keys(names).some(key => positive(data.rates?.[key]));
      const orders = data.orders.map(row => ({ ...order(row), title:string(row.title), kind:string(row.kind),
        date:localDate(row.created), amount:fen(row.amountCents), status:string(row.status),
        invoiceStatus:string(row.invoice?.status), invoiceNumber:string(row.invoice?.number), invoiceNote:string(row.invoice?.note) }));
      const ledger = data.ledger.filter(item => Number.isSafeInteger(item?.delta)).map(item =>
        ({id:string(item.id), date:localDate(item.created), description:string(item.description), delta:item.delta}));
      return {billing:{ code:data.code, paidAccess, enabled:data.enabled === true, free:data.free, accepted:data.accepted, balance:data.balance, held:data.held,
        revision:data.revision, channels:channels.filter(c => data.channels?.includes(c)), rates, orders, ledger, purchaseBlock:purchaseBlock(data.purchaseBlock),
        plans:data.plans.filter(x => string(x?.id) && positive(x.points) && positive(x.amountCents))
          .map(x => ({id:x.id, title:string(x.title), points:x.points, amountCents:x.amountCents, productId:string(x.productId)})),
        pending:data.pending ? order(data.pending) : undefined, hasMore:data.hasMore === true }};
    } finally {
      if (write) billingWrite = false;
    }
  }

  function joinFields(input) {
    const value = key => typeof input[key] === 'string' ? input[key].trim() : '';
    const invitation = value('invitation'), name = value('name'), city = value('city');
    const match = invitation.match(/^(https:\/\/[^\s/?#@]+)\/#join=[A-Za-z0-9_-]{43}$/);
    let origin;
    try { origin = match && new URL(match[1]); } catch {}
    if (!origin || origin.origin !== match[1] || invitation.length > 600 || !name || name.length > 50 ||
        city.length > 40 || /[\r\n]/.test(name + city) || !origin.hostname.includes('.') ||
        /(^|\.)localhost$|\.local$|^[\d.]+$|:/.test(origin.hostname) ||
        Object.keys(input).some(k => !['invitation', 'name', 'city', 'confirmed'].includes(k))) {
      throw failure(400, '请核对完整的公网 HTTPS 邀请和公开资料。');
    }
    return { invitation, name, city };
  }

  // A slow or unsupported optional list must not take down the overview.
  async function recentEntries(signal, month) {
    const local = new AbortController();
    const stop = () => local.abort();
    signal.addEventListener('abort', stop);
    const timeout = setTimeout(stop, 4000);
    try {
      const { items } = await ledger(local.signal, 'entries', month);
      return items.slice(0, 4).map(item => row({ id:item.id, title:item.title, kind:'entry',
        subtitle:item.subtitle, amount:item.amount, date:item.date, status:item.status }));
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener('abort', stop);
    }
  }


  // Navigate to a fresh, unconfirmed draft only. The query, consent and price review
  // stay entirely in the original workspace dialog, including the final submit.
  // Never request a paid report during navigation. Only return display fields
  // to native views, not service settings, grant details or credentials.
  let searchingCompany=false;
  async function companyDossier(signal,input) {
    const {id,kind='open'}=input;
    if (typeof id!=='string'||!id||!['open','read','query','generate'].includes(kind)) throw failure(400);
    const paid=kind==='query'||kind==='generate';
    if (paid && (searchingCompany || !canLeave() || input.confirmed!==true)) throw failure(409,'请核对企业全称与服务费用。');
    if (paid) searchingCompany=true;
    try {
      const {items}=await ledger(signal,'contacts');
      const name=items.find(r=>r.id===id)?.title.trim();
      if (!name || name.length<2 || name.length>160) throw failure(400,'请先核对往来方全称。');
      const history=kind==='open' ? await call(signal,'opc/company',{action:'history',contactId:id}) : null;
      const info=kind==='read' ? {} : await call(signal,'opc/providers',{action:'status'})
        .catch(error=>{if(kind!=='open'||[401,403].includes(error.status))throw error;return {};});
      const ai=info.doubao?.source||'', via=info.qcc?.source||'';
      const fee=(key,service,source)=>{
        if(source==='hub'){
          const billing=info.billing, cost=billing?.rates?.[key];
          if (!Number.isSafeInteger(cost)) return '请核对服务授权与价格';
          if (cost===0 || billing.free) return '工作室免扣点';
          return cost+' 点 / 次 · 可用 '+billing.balance+' 点';
        }
        const price=service?.prices?.local?.[key];
        return Number.isFinite(price)?'参考价 ¥'+price+' / 次':'按自有服务套餐计费';
      };
      const cost=fee('risk',info.qcc,via), aiCost=fee('doubao',info.doubao,ai);
      const allow=via==='hub'? !info.qcc.problem && info.billing?.rates?.risk!=null : via==='local'&&info.qcc?.configured===true;
      const raw={name,via,ai,cost,aiCost,allow,history:history?.items||[]};
      if (kind==='open') return {raw};
      if (paid && (input.name!==name || signal.aborted || !canLeave())) throw failure(409,'请重新核对企业全称。');
      let report, evidence;
      if (kind==='query') {
        if(!allow || input.via!==via || input.cost!==cost) throw failure(409,'服务来源或价格已变化，请重新打开。');
        evidence=await call(signal,'opc/company',{scene:'report',keyword:name,companyName:name,expectedSource:via,confirmed:true});
        if (evidence.scene!=='report' || !evidence.summary) throw failure(409,'查询结果待核对，请勿重复查询。');
        if (evidence.matches?.some(m=>m.id===id) && ['hub','local'].includes(ai)) raw.reportId=evidence.reportId;
      } else {
        if (typeof input.reportId!=='string'||!input.reportId) throw failure(400);
        if (kind==='generate' && (!ai || input.ai!==ai || input.aiCost!==aiCost)) throw failure(409,'请重新核对豆包来源和价格。');
        ({report}=await call(signal,'opc/company',kind==='read'?{action:'read',contactId:id,id:input.reportId}
          :{action:'generate',contactId:id,reportId:input.reportId,expectedAiSource:ai,confirmed:true}));
        if(report?.contactId!==id) throw failure(409,'报告归属已变化，请刷新。');
        evidence=report.evidence;
        raw.analysis=report.analysis;
        raw.name=report.name;
      }
      raw.summary=evidence.summary;
      raw.asOf=evidence.asOf;
      raw.sections=(evidence.sections||[]).map(s=>({title:s.title,
        lines:[...(s.fields||[]),...(s.records||[]).flat()].filter(f=>f?.label && f.value).map(f=>f.label+' · '+f.value)}))
        .filter(s=>s.lines.length);
      return {raw};
    } finally { if (paid) searchingCompany=false; }
  }

  async function reportDraft(signal, id) {
    const { items } = await ledger(signal, 'contacts');
    const name = items.find(item => item.id === id)?.title?.trim();
    if (!name || name.length < 2 || name.length > 160) throw failure(400, '请先核对往来方全称。');
    const key = 'company-query';
    const selector = 'dialog[open][data-biin-panel="company-query"]';
    const invalid = () => failure(409, '请检查工作台版本或关闭当前表单后重试。');
    if (signal.aborted || document.querySelector(selector) || !open(key)) throw invalid();
    const request = pending;
    for (let i = 0; i < 50; i++) {
      if (signal.aborted || pending !== request) throw invalid();
      if (ready(key)) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const dialog = document.querySelector(selector);
    const choice = dialog?.querySelector('.qcc-purpose select');
    const unconfirmed = () => dialog?.querySelector('form button.qcc-query[type="submit"]')?.disabled === true &&
      !dialog.querySelector('form input[type="checkbox"]:checked');
    if (signal.aborted || pending !== request || !request.done || !request.step?.attempts ||
        !visible(dialog) || !choice || choice.disabled || choice.value !== 'search' ||
        !unconfirmed() || choice.querySelector('option[value="report"]')?.textContent !== '综合调查报告' ||
        Array.from(dialog.querySelectorAll('input:not([type="checkbox"])')).some(input => input.value)) throw invalid();
    choice.value = 'report';
    choice.dispatchEvent(new Event('change', { bubbles:true }));
    await new Promise(resolve => setTimeout(resolve, 0));
    const field = dialog.querySelector('form fieldset input[placeholder="按营业执照填写，请勿输入品牌或简称"]');
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    if (!setValue || !visible(field) || field.matches(':disabled') || field.value || !unconfirmed() ||
        signal.aborted || choice.value !== 'report' || document.querySelector(selector) !== dialog) throw invalid();
    setValue.call(field, name);
    field.dispatchEvent(new Event('input', { bubbles:true }));
    if (field.value !== name || !unconfirmed()) throw invalid();
    return {};
  }

  // Cold starts use the small same-origin session response. No account
  // identifier, grants, credential or unfiltered record leaves the document.
  const retained = new Set(['overview', 'projects', 'project', 'entries', 'calendar', 'contracts']);
  function checkActor(actor) {
    if (actor?.source !== 'local' || typeof actor.id !== 'string' || !actor.id ||
        (documentActor && documentActor !== actor.id)) throw failure(401, '账号已变化，请重新登录。');
    documentActor = actor.id;
  }

  async function localViewScope(actor) {
    const grants = [actor.roles, actor.permissions, actor.clientIds, actor.supplierIds];
    if (actor.isWorkspaceOwner !== true || !grants.every(list => Array.isArray(list) &&
        list.every(item => typeof item === 'string')) || !actor.roles.includes('admin') ||
        actor.roles.some(role => role === 'employee' || role === 'contractor') ||
        !['finance.read', 'settings.manage', 'accounts.manage', 'procurement.approve']
          .every(right => actor.permissions.includes(right)) ||
        !window.location.origin.startsWith('https://')) return '';
    try {
      return await cityScope(['biin-native-view-v1',actor.id,actor.userId,actor.username,
        actor.isWorkspaceOwner,...grants.map(list => [...list].sort())]);
    } catch { return ''; }
  }

  async function cacheIdentity(signal) {
    const send = window.filmledger?.workspaceFetch || window.fetch.bind(window);
    const response = await send('/ledger/auth/me', {
      method:'GET', credentials:'same-origin', mode:'same-origin', cache:'no-store', redirect:'error', signal
    });
    if (!response.ok) throw failure(response.status, '暂时无法核对工作室。');
    const value = await response.json();
    checkActor(value.authenticated === true && value.actor);
    return { cacheScope:await localViewScope(value.actor) };
  }

  async function loadNative(signal, action, input) {
    const { month, revision } = input;
    if (['overview', 'entries', 'tax', 'markTax', 'taxCalendar'].includes(action) && !/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) {
      throw failure(400, '请选择有效月份。');
    }
    if (writes.has(action) && (!Number.isSafeInteger(revision) || !canLeave())) {
      throw failure(409, '请先完成工作台中打开的表单，再刷新并重试。');
    }
    const info = await call(signal, 'info');
    const actor = info.identity;
    if (!info.localAccount || !actor?.id || (documentActor && documentActor !== actor.id)) {
      throw failure(401, '账号已变化，请重新登录。');
    }
    documentActor = actor.id;
    const result = await readAction(signal, action, input, actor);
    if (!retained.has(action)) return result;
    const cacheScope = actor.source === 'local' ? await localViewScope(actor) : '';
    return { ...result, cacheScope };
  }

  // Native controls select and review the material. The page transports a
  // bounded file through the current logged-in studio, never a remote URL.
  async function leadIntake(signal,input) {
    const allowed=/\.(?:jpe?g|png|webp|txt|md|csv|pdf|docx?|xlsx|pptx)$/i;
    const invalid=()=>failure(400,'请重新选择聊天记录、截图或文档。');
    if (input.action==='status') {
      const s=await call(signal,'leads/status');
      return {intake:{intakeVersion:s.intakeVersion||1,aiReady:s.aiReady===true}};
    }
    if(input.action==='documentText'){
      if(!uuid.test(input.id))throw invalid();
      const form=new FormData();
      form.append('id',input.id);
      const data=await call(signal,'leads/read-text',form);
      return {text:data.text+(data.truncated?'\n（仅显示前 48,000 字）':'')};
    }
    if(input.action==='preview') {
      const {id,offset,size}=input;
      if(!uuid.test(id)||!Number.isSafeInteger(offset)||!Number.isSafeInteger(size)||
        offset<0||offset>=size||size>8388608)throw invalid();
      const end=Math.min(size,offset+393216)-1;
      const send=window.filmledger?.workspaceFetch||window.fetch.bind(window);
      const response=await send('/ledger/api/drive/file/'+id,{mode:'same-origin',credentials:'same-origin',
        cache:'no-store',redirect:'error',signal,headers:{Range:'bytes='+offset+'-'+end}});
      if(response.status!==206||response.headers.get('Content-Range')!=='bytes '+offset+'-'+end+'/'+size)
        throw failure(response.status===401?401:409,'材料已变化，请刷新线索。');
      const part=new Uint8Array(await response.arrayBuffer());
      if(part.length!==end-offset+1)throw invalid();
      let data='';
      for(let i=0;i<part.length;i+=16384)data+=String.fromCharCode(...part.subarray(i,i+16384));
      return {base64:btoa(data)};
    }
    if(input.confirmed!==true||!canLeave())throw failure(409,'请先确认工作室和要处理的材料。');
    if(input.action==='upload'){
      const {content,name}=input;
      if(typeof name!=='string'||!allowed.test(name)||name.length>160||/[\/\\\x00-\x1f]/.test(name)||
          typeof content!=='string'||!content.length||content.length>11184812)throw invalid();
      let decoded;
      try{decoded=atob(content)}catch{throw invalid()}
      if(!decoded.length||decoded.length>8388608)throw invalid();
      const bytes=new Uint8Array(decoded.length);
      for(let at=0;at<decoded.length;at++)bytes[at]=decoded.charCodeAt(at);
      const file=await call(signal,'drive/upload?private=1&name='+encodeURIComponent(name),bytes,true);
      if(file.private!==true||!uuid.test(file.id)||file.size!==bytes.length)
        throw failure(409,'云盘未确认内部材料，请先核对。');
      const {id,mime,size}=file;
      return {intake:{file:{id,name:file.name,mime,size}}};
    }
    if(input.action!=='recognize'||typeof input.allowAI!=='boolean'||!Array.isArray(input.materialIds)||
        input.materialIds.length>8||typeof input.text!=='string'||input.text.length>16000||
        (!input.materialIds.length&&!input.text.trim()))throw invalid();
    const form=new FormData();
    for(const id of input.materialIds){if(!uuid.test(id))throw invalid();form.append('id',id)}
    form.append('text',input.text);
    form.append('allowAI',String(input.allowAI));
    return {intake:await call(signal,'leads/recognize',form)};
  }

  async function readAction(signal, action, input, actor) {
    const { month, revision } = input;
    const has = permission => actor.permissions.includes(permission);
    const admin = Array.isArray(actor.roles) && actor.roles.includes('admin') &&
      ['settings.manage', 'accounts.manage', 'finance.read', 'procurement.approve'].every(has);
    const canFinance = admin && has('finance.write') && has('project.read');
    const canReport = admin && actor.isWorkspaceOwner === true;
    const projectsEnabled = workspace()?.dataset.biinProjects === '1';
    const currentStudio = workspace()?.dataset.biinStudio === '1';
    const canPitch = currentStudio && canFinance && has('sales.approve') && has('sales.read');
    const canReview = currentStudio && canFinance && canReport;
    const finance = has('finance.read');
    const record = projectsEnabled && finance && has('finance.write');
    const edit = record;
    const lifecycle = projectsEnabled && (has('project.read') || finance);
    if (Object.hasOwn(ledgerKinds, action)) {
      const allowed = has('finance.read') || (action === 'projects' && has('project.read'));
      if (!allowed) throw failure(403, '当前账号没有此项权限。');
      const page = await ledger(signal, action, month);
      if (action === 'projects') return { ...page, canCreate: edit, canFinance };
      if (action === 'entries') return { ...page, canWrite: has('finance.write') };
      if (action === 'contacts') return { ...page, canReport };
      if (action === 'contracts') return { ...page, canReview };
      return page;
    }
    switch (action) {
      case 'thumbnail': {
        if (!finance) throw failure(403, '当前账号没有此项权限。');
        if (typeof input.id !== 'string' || !uuid.test(input.id)) throw failure(400, '附件不可用。');
        const data = await call(signal, 'files/' + input.id + '/thumbnail');
        if (data.previewKind === 'image' && ['image/jpeg', 'image/png', 'image/webp'].includes(data.mime) &&
            typeof data.base64 === 'string' && data.base64.length <= 512 * 1024 &&
            /^[A-Za-z0-9+/]+={0,2}$/.test(data.base64)) {
          return { previewKind: 'image', mime: data.mime, base64: data.base64 };
        }
        if (data.previewKind === 'text' && typeof data.text === 'string' && data.text.trim()) {
          return { previewKind: 'text', text: data.text.trim().slice(0, 220) };
        }
        throw failure(404, '暂无预览。');
      }
      case 'leadIntake':
        if(!admin||!has('sales.read')||(input.action!=='preview'&&!has('sales.write')))throw failure(403,'请用有权限的工作室管理员账号处理客户材料。');
        return leadIntake(signal,input);
      case 'contractReview': {
        if (!canReview) throw failure(403,'请使用工作室主账号审查来稿。');
        const verb=input.action;
        if (!['status','start','detail','read','stop','confirm'].includes(verb)) throw failure(400);
        if (['start','confirm'].includes(verb) && (input.confirmed!==true || !canLeave()))
          throw failure(409,'请先核对合同和操作内容。');
        if (verb==='start' && (typeof input.content!=='string' || !input.content || input.content.length>16777216))
          throw failure(400,'请重新选择不超过 12 MB 的 DOCX 或文字版 PDF。');
        const raw=await call(signal,'mobile/contract-review',input);
        if ((verb==='read' && raw.done) || verb==='confirm') window.dispatchEvent(new CustomEvent('biin-mobile-saved',{detail:action}));
        return {raw};
      }
      case 'companyDossier':
        if (!canReport) throw failure(403,'仅工作室主账号可查询。');
        return companyDossier(signal,input);
      case 'contactReport': {
        if (!canReport) throw failure(403, '仅工作室主账号可打开综合调查报告。');
        if (projectOpening || !canLeave() || typeof input.id !== 'string' || !input.id ||
            input.id.length > 256 || Object.keys(input).length !== 1) throw failure(409, '请从往来方详情重新打开。');
        projectOpening = true;
        try { return await reportDraft(signal, input.id); }
        finally { projectOpening = false; }
      }
      case 'billing': return billing(signal, input, canReport);
      case 'enroll': return enrollment(signal, input, admin);
      case 'networkAction':
        if (!admin) throw failure(403,'请由工作室管理员操作协作网络。');
        return nativeNetwork(signal,input,canFinance);
      case 'network': {
        if (!admin) throw failure(403, '请由工作室管理员查看协作网络。');
        joinAllowed = memberConnected = false;
        const result = networkReply(await call(signal, 'opc/state'), canFinance);
        result.canPitch = canPitch;
        if (!signal.aborted) {
          joinAllowed = result.canJoin;
          memberConnected = result.connected;
        }
        return result;
      }
      case 'joinNetwork': {
        if (!admin) throw failure(403, '请由工作室管理员加入协作网络。');
        if (!joinAllowed || joining || input.confirmed !== true || !canLeave() || signal.aborted)
          throw failure(409, '请先刷新协作状态并核对邀请。');
        const fields = joinFields(input);
        joining = true;
        joinAllowed = false;
        try {
          const result = networkReply(await call(signal, 'opc/join', fields), canFinance);
          if (!result.connected || signal.aborted) throw failure(409, '请刷新核对加入结果。');
          return result;
        } finally { joining = false; }
      }
      case 'overview': {
        if (!has('finance.read') && !has('sales.read') && !has('project.read')) {
          throw failure(403, '当前账号没有查看经营概况的权限。');
        }
        // Older hosts lack the daily brief. A missing optional panel never hides the books.
        const optional = error => {
          if (error.status === 401 || signal.aborted) throw error;
          return null;
        };
        const [brief, crm, data, recent] = await Promise.all([
          call(signal, 'mobile/brief').catch(optional),
          has('sales.read') && (has('sales.write') || !has('finance.read'))
            ? call(signal, 'crm').catch(optional) : null,
          finance ? call(signal, 'mobile/overview?month=' + month) : null,
          finance ? recentEntries(signal, month).catch(optional) : null
        ]);
        const home = { ...briefFields(brief), canRecord:record,
          accountKey: await cityScope(actor.id),
          ...(Array.isArray(brief?.agenda) ? { agenda: calendar({ events: brief.agenda }, false).items } : {}),
          projects: brief?.projects?.map(p => row({id:p.id, kind:'project',
            title:p.name, subtitle:p.code, status:p.status})),
          categories:crm?.categories||[], canIntake:!!crm&&admin&&has('sales.write'),
          canWrite: has('sales.write') && crm?.permissions?.includes('sales.write') === true &&
            Number.isSafeInteger(crm?.revision), revision: crm?.revision ?? 0 };
        if (!data) {
          if (crm) return { ...home, subtitle: '待跟进线索',
            items: leads(crm).items.filter(item => item.status === '跟进中') };
          if (has('project.read')) return { ...home, ...await ledger(signal, 'projects'), subtitle: '获授权的项目' };
          throw failure(503, '商务信息暂时不可用，请刷新。');
        }
        const m = data.metrics;
        return { ...home, subtitle: data.month, ...(recent && {recentEntries:recent}),
          metrics: [['本月客户实收',m.customerReceived], ['本月供应商实付',m.supplierPaid],
            ['期末应收',m.receivable], ['本月确认收入',m.revenue],
            ['本月项目毛利',m.grossProfit], ['期末银行账面',m.bank]]
            .map(([label, amount]) => ({ label, value: fen(amount) || '待核对' })),
          items: data.items.map(item => row({ id: item.id, title: item.title, subtitle: item.detail,
            ref: item.target, kind: item.kind, date: item.kind === 'tax' ? item.day || item.date : '',
            status: item.kind === 'tax' ? joined('税务', taxStatus[item.status]) : item.kind === 'receivable' ? '待收款' : '待核对' })) };
      }
      case 'brief': return briefFields(await call(signal, 'mobile/brief', {}));
      case 'weather': {
        const city = typeof input.city === 'string' ? input.city.trim() : '';
        const report = await call(signal, 'mobile/weather' + (city ? '?city=' + encodeURIComponent(city) : ''));
        if (!city) return { cities: report.cities, places: report.places };
        const { temperature, label, condition, asOf } = report;
        return { city: report.city, temperature, label, condition, asOf };
      }
      case 'guide': {
        const {topic, generate} = input;
        if (typeof topic !== 'string' || !/^[a-zA-Z]{2,28}$/.test(topic) ||
            ![true, false, undefined].includes(generate) ||
            Object.keys(input).some(k => !['topic', 'generate'].includes(k))) {
          throw failure(400, '请从当前页面打开操作提示。');
        }
        const guide = await (generate ? call(signal, 'mobile/guide', {topic}) :
          call(signal, 'mobile/guide?topic=' + topic));
        return {summary: guide.summary, canAsk: guide.canAsk === true, ai: guide.ai === true};
      }
      case 'insight': {
        if (!currentStudio) throw failure(409,'当前工作台未启用问答，可继续使用本页提示。');
        const {action}=input;
        const allowed={
          ask:['text','id','previous','analyze','context'],read:['id','offset'],stop:['id'],forget:[],
          resume:['ids'],settings:[],configure:['enabled','financial','modules','origin','revision']
        };
        if(typeof action!=='string'||!Object.hasOwn(allowed,action)||
          Object.keys(input).some(k=>k!=='action'&&!allowed[action].includes(k))||
          JSON.stringify(input).length>6400)throw failure(400,'请从小星星提问。');
        if(action==='configure'&&!canReport)throw failure(403,'请由工作台主账号管理智能分析。');
        const insight=await call(signal,'mobile/insights',input);
        const accountKey=action==='ask'?await cityScope(actor.id):undefined;
        return {insight,accountKey};
      }
      case 'studioAction': {
        const {operation,id=''}=input;
        const financeView=['sourceEntries','sourceReports','sourceTax'].includes(operation);
        const permitted={sourceEntries:finance,sourceReports:finance,sourceTax:finance,sourceProject:has('project.read'),
          opportunities:has('sales.read'),schedule:admin && has('project.read') && has('project.write'),lead:has('sales.read'),timeline:has('sales.read'),review:canReview,pitch:canPitch,projectPitch:canPitch,
          sharedPitch:canPitch,localPitch:canPitch,day:admin&&has('project.read'),proof:finance};
        if (!currentStudio) throw failure(409,'请先升级工作台。');
        if(typeof operation!=='string'||!Object.hasOwn(permitted,operation)||typeof id!=='string'||id.length>160||
           (!id&&operation!=='review'&&!financeView)||Object.keys(input).some(k=>!['id','operation'].includes(k)&&!(financeView&&k==='month'))||
           financeView&&(typeof input.month!=='string'||!/^20\d\d-(0[1-9]|1[012])$/.test(input.month))||
           operation==='sourceReports'&&id||operation==='opportunities'&&id!=='opportunities')
          throw failure(400,'请重新打开工作台。');
        if(!permitted[operation])throw failure(403,'当前账号无权办理此业务。');
        if (!canLeave() || projectOpening) throw failure(409,'请先完成或关闭工作台中的表单。');
        projectOpening=true;
        try{
          if(id&&['lead','timeline','pitch'].includes(operation)){
            const seen=(await call(signal,'crm')).leads?.some(l=>l.id===id);
            if(!seen)throw failure(404,'线索已变化，请刷新。');
          }else if(operation==='day'){
            if(!/^20\d\d-\d\d-\d\d$/.test(id)||!Number.isFinite(Date.parse(id))||new Date(id).toISOString().slice(0,10)!==id)
              throw failure(400,'请先核对日历日期。');
          }else if(operation==='proof'){
            if(!/^20\d\d-(0[1-9]|1[012])$/.test(id))throw failure(400,'请先核对催票月份。');
          }else if(operation==='localPitch'||operation==='sharedPitch'){
            // The pitch detail endpoint checks actor and membership again on open.
            if(!/^[A-Za-z0-9_-]+$/.test(id))throw failure(400,'请先刷新线索。');
          }else if(operation==='schedule'){
            const target = (await call(signal,'calendar/state')).events?.find(e => e.id===id && e.kind==='task');
            if(!target?.editable || !target.start) throw failure(409,'节点已变化，请先刷新日历。');
          }else if(id&&!['sourceTax','opportunities'].includes(operation))await projectDetail(signal,id);
          if(signal.aborted||!canLeave())throw failure(409,'请先完成当前操作。');
          const detail={operation,id,actor:actor.id,...(financeView?{period:input.month}:{})};
          if(window.dispatchEvent(new CustomEvent('biin-open-studio-action',{detail,cancelable:true})))
            throw failure(409,'工作台状态有变化，请刷新后再打开。');
          return {};
        }finally{projectOpening=false}
      }
      case 'lifecycle': {
        if (!lifecycle) throw failure(403, '当前账号无权查看项目排期。');
        if (typeof input.id !== 'string' || !input.id || input.id.length > 256) throw failure(400, '请重新选择项目。');
        return projectDetail(signal, input.id, {schedule:currentStudio && admin && has('project.read') && has('project.write')});
      }
      case 'saveTask': {
        if (!currentStudio || !admin || !has('project.read') || !has('project.write')) throw failure(403, '当前账号没有排期权限。');
        const {projectId,id,phase,start,end,title,location,requestId} = input;
        const validDay = day => !day || (/^20\d\d-\d\d-\d\d$/.test(day) && Number.isFinite(Date.parse(day)) &&
          new Date(day).toISOString().slice(0,10) === day);
        if (![projectId,id,phase,start,end,title,location,requestId].every(v => typeof v === 'string') ||
            !projectId || projectId.length > 256 || !uuid.test(requestId) || !Object.hasOwn(phases,phase) ||
            !title.trim() || title.length > 240 || location.length > 240 || !validDay(start) || !validDay(end) ||
            (start && end && start > end)) throw failure(400, '请核对任务名称、阶段和日期。');
        const data = await call(signal, 'projects/overview?compact=1&projectId=' + encodeURIComponent(projectId));
        const task = id && data.plan?.tasks?.find(t => !t.archived && t.id === id);
        if (data.project.id !== projectId || data.revision !== revision || ['已归档','已完工'].includes(data.project.status) ||
            (id && (!task || task.done || task.actualDate))) throw failure(409,'任务状态已变化，请刷新项目。');
        const range = {start:start || end, end:end || start};
        const changed = !task || (task.startDate || task.endDate || '') !== range.start ||
          (task.endDate || task.startDate || '') !== range.end;
        if (changed && range.start && input.confirmOverlap !== true) {
          const state = await call(signal, 'calendar/state');
          if (state.revision !== revision) throw failure(409, '项目排期已变化，请刷新。');
          const clash = state.events.find(e => !(id && e.kind === 'task' && e.ref === id && e.projectId === projectId) && occupied(range,e));
          if (clash) throw failure(412, '与「' + clash.title + '」时间重叠，请核对档期。');
        }
        const saved = await call(signal,'projects/command',{projectId,revision,mutationId:requestId,action:'saveTask',compact:true,
          input:{...(id && {id}), title:title.trim(), phase, location:location.trim(), remind:task?.remind === true,
            ...(changed && {startDate:range.start,endDate:range.end})}});
        if (saved.ok && saved.project?.id === projectId) return {};
        break;
      }
      case 'taskCompletion': {
        if (!currentStudio || !admin || !has('project.read') || !has('project.write')) throw failure(403, '当前账号没有排期权限。');
        if (typeof input.projectId !== 'string' || !input.projectId || input.projectId.length > 256 ||
            typeof input.id !== 'string' || !input.id || typeof input.done !== 'boolean' || input.confirmed !== true ||
            typeof input.requestId !== 'string' || !uuid.test(input.requestId) || typeof input.actualDate !== 'string' ||
            (input.done ? !/^20\d\d-\d\d-\d\d$/.test(input.actualDate) : input.actualDate !== ''))
          throw failure(400, '请确认节点及实际完成日期。');
        const data = await call(signal, 'projects/overview?compact=1&projectId=' + encodeURIComponent(input.projectId));
        const task = data.plan?.tasks?.find(t => !t.archived && t.id === input.id);
        if (data.project.id !== input.projectId || data.revision !== revision || !task ||
            ['已归档','已完工'].includes(data.project.status) || !!(task.done || task.actualDate) === input.done)
          throw failure(409, '节点或项目已变化，请刷新核对。');
        const saved = await call(signal, 'projects/command', {projectId:data.project.id, revision, mutationId:input.requestId,
          action:'saveTask', compact:true, input:{id:task.id, done:input.done, actualDate:input.actualDate, remind:task.remind === true}});
        if (saved.ok && saved.project?.id === data.project.id) return {};
        break;
      }
      case 'projectContracts':
        if (!projectsEnabled || !finance) throw failure(403, '当前账号无权查看项目合同。');
        if (typeof input.id !== 'string' || !input.id || input.id.length > 256) throw failure(400, '请先选择项目。');
        return ledger(signal, 'contracts', '', input.id);
      case 'projectForm':
      case 'saveProject':
        if (!edit) throw failure(403, '当前账号无权修改项目资料。');
        return projectForm(signal, input, action === 'saveProject');
      case 'project': return { ...await projectDetail(signal, input.id), canEdit: edit,canPitch,canReview,
        canFinance, canRecord: record, canContracts: projectsEnabled && finance, canLifecycle: lifecycle };
      case 'projectAction': {
        const {operation, id} = input;
        const allowed = {create: edit, edit, entry: record, contracts: projectsEnabled && finance, lifecycle};
        if (typeof operation !== 'string' || !Object.hasOwn(allowed, operation) ||
            (operation !== 'create' && (typeof id !== 'string' || !id.trim() || id.length > 256)) ||
            Object.keys(input).some(key => !['operation','id'].includes(key))) {
          throw failure(400, '请从项目重新打开。');
        }
        if (!projectsEnabled) throw failure(409, '请先升级工作台。');
        if (!allowed[operation]) throw failure(403, '当前账号无权办理这项业务。');
        if (!canLeave() || projectOpening) throw failure(409, '请先完成或关闭工作台中的表单。');
        projectOpening = true;
        try {
          // Revalidate the server scope. Never copy a native record into a web editor.
          if (operation !== 'create') await projectDetail(signal, id);
          const detail = {operation, id: operation === 'create' ? '' : id, actor: actor.id};
          if (signal.aborted || !canLeave()) throw failure(409, '请先完成当前操作。');
          const opened = !window.dispatchEvent(new CustomEvent('biin-open-project-action', {detail, cancelable:true}));
          if (!opened) throw failure(409, '项目或工作台状态已变化，请刷新后再打开。');
          return {};
        } finally { projectOpening = false; }
      }
      case 'leadDetail':
        if (!has('sales.read')) throw failure(403);
        return {...leadRecord(await call(signal,'crm'), input.id, canPitch, has('sales.write')),canIntake:admin&&has('sales.write')};
      case 'leadChange': {
        if (!has('sales.read') || !has('sales.write')) throw failure(403);
        const {kind,id} = input;
        if (!['touch_lead','archive_lead','convert_lead','save_lead'].includes(kind) ||
            typeof id!=='string' || !id.trim()) throw failure(400,'请重新选择线索。');
        const body={action:kind,id,revision};
        if(input.materialIds!==undefined&&['touch_lead','save_lead'].includes(kind)){
          if(!admin)throw failure(403);
          body.materialIds=input.materialIds;
        }
        for (const key of ['requestId','title','categoryId','company','person','contact','source','notes',
          'followUpDate','expectedCents','archived','note','phase','next','clientId','personId','createPerson','stage'])
          if (Object.hasOwn(input,key)) body[key]=input[key];
        const saved=await call(signal,'crm',body);
        if (!saved.ok || !saved.id) throw failure(409,'请刷新线索并核对保存结果。');
        return {revision:saved.revision,...(kind==='convert_lead'?{opportunityId:saved.id}:{})};
      }
      case 'pitchMembers': {
        if (!canPitch) throw failure(403);
        const data=await call(signal,'opc/state');
        return {pitchMembers:(data.members||[]).map(({code,name})=>({code,name}))};
      }
      case 'pitches': {
        if (!canPitch) throw failure(403,'请核对管理员、商务审批和财务写入权限。');
        const read=['list','detail','sources'].includes(input.kind);
        if (!read && (!canLeave() || !uuid.test(input.requestId))) throw failure(409,'请先完成当前操作并刷新线索。');
        const pitch=await call(signal,'opc/pitches',input);
        if (!read) window.dispatchEvent(new CustomEvent('biin-mobile-saved',{detail:'pitches'}));
        return {pitch};
      }
      case 'leads': return {...leads(await call(signal, 'crm')), canIntake:admin&&has('sales.write')&&has('sales.read'),canPitch,studioActions:currentStudio};
      case 'calendar': {
        const state = await call(signal, 'calendar/state');
        const schedule = currentStudio && admin && has('project.read') && has('project.write');
        return {...calendar(state, has('project.write'), schedule), studioActions:schedule,
          ...(schedule && Number.isSafeInteger(state.revision) && state.revision >= 0 ?
            {taskRevision:state.revision, participants:(state.participants || []).map(({id,name}) => ({id,name}))} : {})};
      }
      case 'scheduleEvent': {
        if (!currentStudio || !admin || !has('project.read') || !has('project.write')) throw failure(403, '当前账号没有排期权限。');
        if (typeof input.id !== 'string' || !input.id || typeof input.tentative !== 'boolean' ||
            typeof input.start !== 'string' || typeof input.end !== 'string' || input.start > input.end)
          throw failure(400, '请核对项目及排期日期。');
        const state = await call(signal, 'calendar/state');
        const task = state.events.find(e => e.kind === 'task' && e.id === input.id);
        if (state.revision !== revision || !task?.editable || !task.ref || !task.projectId)
          throw failure(409, '项目排期已变化，请刷新日历。');
        if (input.assigneeId !== undefined && input.assigneeId !== '' &&
            !(state.participants || []).some(p => p.id === input.assigneeId)) throw failure(409, '负责人已变化，请刷新日历。');
        const range = {start:input.start, end:input.end};
        if (input.confirmOverlap !== true && (task.start !== range.start || task.end !== range.end)) {
          const clash = state.events.find(e => e !== task && occupied(range, e));
          if (clash) throw failure(412, '与「' + clash.title + '」时间重叠，请核对档期。');
        }
        // Rebind the task to its current project, never accept project IDs or bulk shifts from the UI.
        const saved = await call(signal, 'calendar/task', {revision, id:task.ref, projectId:task.projectId,
          ...range, scope:'one', tentative:input.tentative, assigneeId:input.assigneeId});
        if (saved.ok) return {};
        break;
      }
      case 'tax': return tax(await call(signal, 'mobile/tax-reminders?month=' + month));
      case 'drive': return drive(await call(signal, 'drive/state'));
      case 'createLead': {
        if(!has('sales.read')||!has('sales.write')||(!admin&&input.materialIds!==undefined))throw failure(403);
        if (!uuid.test(input.requestId)) throw failure(400, '保存编号无效，请重新打开线索。');
        const saved = await call(signal, 'crm', { action: 'save_lead', revision, requestId: input.requestId,
          title: input.title, company: input.company, person: input.person, contact: input.contact,
          expectedCents:input.expectedCents, categoryId:input.categoryId, source:input.source, materialIds:input.materialIds,
          notes: input.notes, followUpDate: input.followUpDate });
        if (saved.ok && saved.id) return {};
        break;
      }
      case 'createEvent':
      case 'changeEvent': {
        if (!has('project.write')) throw failure(403, '当前账号没有排期权限。');
        const change = action === 'changeEvent';
        const remove = change && input.remove === true;
        if (change && (typeof input.id !== 'string' || !uuid.test(input.id) ||
            (remove ? input.confirmed !== true : typeof input.done !== 'boolean' || typeof input.busy !== 'boolean'))) {
          throw failure(400, '请重新选择个人日程并确认操作。');
        }
        const done = change && input.done === true;
        const check = !remove && !done && input.busy === true && input.confirmOverlap !== true;
        if (change || check) {
          const current = await call(signal, 'calendar/state');
          if (current.personalVersion !== revision) throw failure(409, '个人日程已更新，请刷新后重试。');
          const target = change && current.events.find(e => e.kind === 'personal' && e.ref === input.id && e.editable);
          if (change && !target) throw failure(409, '原个人日程已变化，请刷新核对。');
          const clashes = check ? current.events.filter(event => event !== target && occupied(input, event)) : [];
          if (clashes.length) throw failure(412, '与「' + clashes[0].title + '」' +
            (clashes.length > 1 ? '等 ' + clashes.length + ' 项安排' : '') + '时间重叠，请核对档期。');
        }
        const saved = await call(signal, 'calendar/personal', remove ?
          { personalVersion: revision, id: input.id, remove: true } :
          { personalVersion: revision, ...(change ? { id: input.id } : {}), title: input.title,
            start: input.start, end: input.end, fromTime: input.fromTime, toTime: input.toTime,
            note: input.note, busy: input.busy === true, done });
        if (saved.ok) return {};
        break;
      }
      case 'taxCalendar': {
        if (!finance || !has('finance.write') || !has('settings.manage')) throw failure(403, '需要设置和财务写入权限。');
        const { enabled, kinds } = input;
        if (Object.keys(input).some(k => !['month', 'revision', 'enabled', 'kinds'].includes(k)) ||
            typeof enabled !== 'boolean' || !validSelection(kinds) || (enabled && !kinds.length)) {
          throw failure(400, '请核对要加入日历的税务事项。');
        }
        const saved = await call(signal, 'mobile/tax-reminders', { action: 'calendar', revision, month,
          calendar: { enabled, kinds } });
        if (saved.calendar?.enabled === enabled && validSelection(saved.calendar.kinds) &&
            saved.calendar.kinds.length === kinds.length && kinds.every(k => saved.calendar.kinds.includes(k)) &&
            Number.isSafeInteger(saved.revision) && saved.revision >= revision) return {};
        break;
      }
      case 'markTax': {
        const saved = await call(signal, 'mobile/tax-reminders', { action: 'mark', revision, month,
          id: input.id, done: input.done });
        if (saved.events?.some(event => event.id === input.id && event.done === input.done)) return {};
        // An old reminder may drop out of the rolling calendar after undo.
        if (input.done === false && saved.revision > revision && saved.profile?.done &&
            !Object.hasOwn(saved.profile.done, input.id) && !saved.events?.some(event => event.id === input.id)) return {};
        break;
      }
    }
    throw failure(409, '未取得保存确认，请先刷新核对。');
  }

  async function runRequest(job, action, input) {
    const { signal } = job.controller;
    const timeout = setTimeout(() => job.controller.abort(), ['companyDossier','leadIntake'].includes(action)?108000:['billing','enroll'].includes(action) ? 56000 : 28000);
    try {
      if (action !== 'cacheIdentity') {
        for (let i = 0; i < 80 && !workspace() && !signal.aborted; i++) {
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        if (!workspace() || signal.aborted) throw failure(503, '工作台仍在加载，请刷新。');
      }
      const result = action === 'cacheIdentity' ? await cacheIdentity(signal) : await loadNative(signal, action, input);
      if (signal.aborted) throw failure(408, '请求已超时，请刷新核对。');
      if (writes.has(action)) window.dispatchEvent(new CustomEvent('biin-mobile-saved', { detail: action }));
      job.result = JSON.stringify(reply({ title: titles[action] || '', ...result }));
    } catch (error) {
      if (action === 'billing') {
        const status = error.status || 503;
        if (input.action === 'status' && status === 409 && error.message === '请先接入协作网络。') {
          job.result = JSON.stringify(reply({ok:false, status, needsNetwork:true,
            error:'请先接入协作网络或恢复原有柏应号，再查看工作室的服务点与订单。'}));
          return;
        }
        const message = status === 401 ? '请重新登录工作台。' : status === 403 ? '请使用工作室主账号，核对协作网络授权。' :
          status === 404 ? '请确认工作台与中台已升级并支持服务点。' : status === 400 ? '请核对资料与订单后重试。' :
          status === 409 ? '请刷新服务点与订单，确认工作室、价格与未完成订单。' :
          '暂时无法核对，请检查协作网络连接。已付款请勿重复支付。';
        job.result = JSON.stringify(reply({ok:false, status, error:paymentHint(error) || message}));
        return;
      }
      if (action === 'enroll') {
        const status = error.status || 503;
        const message = status === 404 ? '当前工作台尚未开放自助开通，请联系管理员。' :
          status === 401 ? '请重新登录工作台。' : status === 403 ? '请核对管理员权限。' :
          input.action === 'recognize' ? '暂未识别，请手动填写证件上的姓名或企业全称。' :
          input.action === 'apply' && status === 400 ? '请核对姓名、公开名称和证件照片。' :
          '未能确认最新状态，请刷新核对。已付款请勿重复支付。';
        job.result = JSON.stringify(reply({ ok:false, status, error:paymentHint(error) || message }));
        return;
      }
      if (action === 'joinNetwork' || action === 'network') {
        const status = error.status || 503;
        const message = status === 401 ? '登录已过期，请重新登录。' :
          status === 403 ? '请核对管理员权限或联系运营方。' :
          action === 'network' ? '暂时无法读取协作状态，请刷新。' :
          status === 400 ? '请核对公开名称与完整的公网 HTTPS 邀请。' :
          '暂未确认是否加入，请刷新核对后再操作。';
        job.result = JSON.stringify(reply({ ok:false, status, error:message }));
        return;
      }
      const message = writes.has(action) ? '未取得保存确认，请先刷新核对。' : '读取失败，请检查网络后刷新。';
      job.result = JSON.stringify(reply({ ok: false, status: error.status || 503,
        error: error.status ? error.message : message }));
    } finally {
      clearTimeout(timeout);
    }
  }

  // Bound base64 transport to one document in this session. Never persist parts.
  let upload;
  function dropParts() {
    if (upload) clearTimeout(upload.expiry);
    upload=undefined;
  }
  function contractPart(id,offset,chunk) {
    if (!uuid.test(id) || requests.has(id) || !Number.isSafeInteger(offset) || offset<0 ||
        typeof chunk!=='string' || !chunk.length || chunk.length>131072 ||
        offset+chunk.length>16777216 || !/^[A-Za-z0-9+/]+={0,2}$/.test(chunk) ||
        upload && upload.id!==id) return 0;
    if (!upload && offset===0) upload={id,size:0,parts:[]};
    if (!upload || upload.size!==offset || upload.parts.length>=512) return 0;
    upload.parts.push(chunk);
    upload.size+=chunk.length;
    clearTimeout(upload.expiry);
    upload.expiry=setTimeout(dropParts,30000);
    return 1;
  }
  function request(id, action, input) {
    if (!uuid.test(id) || requests.has(id) || requests.size >= 12 || !input || typeof input !== 'object' ||
        (!Object.hasOwn(titles, action) && !writes.has(action))) return 0;
    if (input.chunked===true) {
      const documentStart=action==='contractReview'&&input.action==='start';
      const intakeUpload=action==='leadIntake'&&input.action==='upload';
      if ((!documentStart&&!intakeUpload)||input.confirmed!==true||
          upload?.id!==id || input.contentLength!==upload.size || input.content!==undefined) {
        if (upload?.id===id) dropParts();
        return 0;
      }
      const {chunked,contentLength,...rest}=input;
      input={...rest,content:upload.parts.join('')};
      dropParts();
    }
    const job = { controller: new AbortController(), result: '', cleanup: setTimeout(() => cancel(id), ['companyDossier','leadIntake'].includes(action)?120000:['billing','enroll'].includes(action) ? 70000 : 45000) };
    requests.set(id, job);
    runRequest(job, action, input);
    return 1;
  }

  function take(id) {
    const job = requests.get(id);
    if (!job?.result) return '';
    const result = job.result;
    cancel(id);
    return result;
  }

  function cancel(id) {
    if (upload?.id===id) dropParts();
    const job = requests.get(id);
    if (!job) return;
    clearTimeout(job.cleanup);
    job.controller.abort();
    requests.delete(id);
  }

  window.addEventListener('pagehide', () => {
    dropParts();
    for (const id of requests.keys()) cancel(id);
  });

  window.BiinMobile = Object.freeze({ open, ready, canLeave, request, take, cancel, contractPart });
})();
