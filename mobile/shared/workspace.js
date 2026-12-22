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

  window.BiinMobile = Object.freeze({ open, ready, canLeave });
})();
