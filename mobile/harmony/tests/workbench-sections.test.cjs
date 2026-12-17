const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const output = process.env.CORE_BUILD_DIR || path.join(__dirname, '../.test-build');
const { getWorkspaceSection, workspaceBackScript, workspaceUrl, workspaceReadyScript } = require(path.join(output, 'ContractWorkspace.js'));

const origin = 'https://workspace.example.test:8443';
const shell = '#root .app-shell.baice-native';

test('native shortcuts can select only the known pages on the active workspace', () => {
  const hashes = new Map([
    ['opc-network', 'network'], ['crm', 'crm'], ['leads', 'crm'], ['contracts', 'contracts'],
    ['drive', 'drive'], ['calendar', 'calendar'], ['website', 'website'], ['accounts', 'accounts'],
    ['projects', 'projects'], ['planner', 'projects'], ['ai-tasks', 'overview'],
    ['entries', 'entries'], ['contacts', 'contacts'], ['invoices', 'invoices'],
    ['people', 'people'], ['assets', 'assets'], ['reports', 'reports'], ['tax', 'tax'],
    ['settings', 'settings'], ['updates', 'settings'], ['ai-settings', 'settings'], ['guide', 'guide']
  ]);

  for (const [section, hash] of hashes) {
    assert.equal(workspaceUrl(origin, section), origin + '/ledger/#' + hash);
    assert.notEqual(getWorkspaceSection(section).title, '完整工作台');
  }
  for (const unrecognized of ['', 'toString', '__proto__', 'https://other.example.test/', '../portal/', 'contracts?key=wrong']) {
    assert.equal(workspaceUrl(origin, unrecognized), origin + '/ledger/');
  }
  assert.throws(() => workspaceUrl('https://workspace.example.test/ledger/', 'contracts'));
});

function sectionReadiness(section, hash, nodes, options = {}) {
  const authenticated = options.authenticated !== false;
  const root = {
    children: [{}],
    querySelector: selector => nodes[selector] || null,
    querySelectorAll: selector => options.rootMatches?.[selector] || []
  };
  const document = {
    getElementById: id => id === 'root' ? root : null,
    querySelectorAll: () => [],
    querySelector: selector => selector === shell ? (authenticated ? {} : null) : nodes[selector] || null
  };
  const window = {
    location: { hash }, __nativeCodeObserver: {},
    getComputedStyle: element => ({ visibility: element.visibility || 'visible' })
  };
  const script = workspaceReadyScript(section);
  return () => vm.runInNewContext(script, { document, window, Date: { now: options.now || Date.now } });
}

function runSection(section, hash, nodes, authenticated = true) {
  return sectionReadiness(section, hash, nodes, { authenticated })();
}

test('a named shortcut stays pending until the authenticated destination is rendered', () => {
  const drive = { '.drv:not(.drv-mini)': {} };
  assert.equal(runSection('drive', '#drive', drive, false), 0);
  assert.equal(runSection('drive', '#overview', drive), 0);
  assert.equal(runSection('drive', '#drive', {}), 0);
  assert.equal(runSection('drive', '#drive', drive), 1);
});

test('the lead shortcut selects the exact lead tab without triggering a write', () => {
  let selected = false;
  let clicks = 0;
  const tab = {
    textContent: ' 线索池 ',
    getAttribute: key => key === 'aria-current' && selected ? 'page' : null,
    click: () => { clicks += 1; selected = true; }
  };
  const nodes = {
    '.acrm': {},
    '.acrm-nav': {
      querySelectorAll: () => [{ textContent: '从材料识别', click: () => assert.fail('Do not start recognition') }, tab]
    }
  };

  assert.equal(runSection('leads', '#crm', nodes, false), 0);
  assert.equal(runSection('leads', '#overview', nodes), 0);
  assert.equal(clicks, 0);
  assert.equal(runSection('leads', '#crm', nodes), 0);
  assert.equal(clicks, 1);
  assert.equal(runSection('leads', '#crm', nodes), 0);
  nodes['.acrm input[aria-label="搜索线索"]'] = {};
  assert.equal(runSection('leads', '#crm', nodes), 1);
  assert.equal(clicks, 1);
});

test('the updates shortcut only opens the status panel', () => {
  let opened = false;
  let scrolled = 0;
  let rendered = false;
  const panel = {
    get open() { return opened; },
    set open(value) { opened = value; },
    scrollIntoView: () => { scrolled += 1; },
    querySelector: selector => selector === '.up32-in' && rendered ? {} : null
  };
  const nodes = { 'details.w31-entry.up32': panel };

  assert.equal(runSection('updates', '#settings', nodes, false), 0);
  assert.equal(runSection('updates', '#settings', {}), 0);
  assert.equal(opened, false);
  assert.equal(runSection('updates', '#settings', nodes), 0);
  assert.equal(opened, true);
  assert.equal(scrolled, 1);
  assert.equal(runSection('updates', '#settings', nodes), 0);
  rendered = true;
  assert.equal(runSection('updates', '#settings', nodes), 1);
  assert.equal(scrolled, 1);
});

test('planner opens only the visible exact project-overview button and respects a closed dialog', () => {
  let activationCount = 0;
  let displayed = false;
  const unrelated = { textContent: '开始智能组队', click: () => assert.fail('Do not start AI work') };
  const planner = {
    textContent: ' 项目总览 · 智能组队 ',
    getClientRects: () => displayed ? [{}] : [],
    click: () => { activationCount += 1; }
  };
  const nodes = {};
  const rootMatches = { 'main .section-toolbar button.button.primary': [unrelated, planner] };
  const script = sectionReadiness('planner', '#projects', nodes, { rootMatches });
  assert.equal(script(), 0);
  assert.equal(activationCount, 0);
  displayed = true;
  planner.visibility = 'hidden';
  assert.equal(script(), 0);
  assert.equal(activationCount, 0);
  planner.visibility = 'visible';
  assert.equal(script(), 0);
  assert.equal(activationCount, 0);
  assert.equal(script(), 0);
  assert.equal(script(), 0);
  assert.equal(activationCount, 1);
  const dialog = 'dialog.gv[open][aria-label="项目总览"]';
  nodes[dialog] = {};
  assert.equal(script(), 1);
  delete nodes[dialog];
  assert.equal(script(), 1);
  assert.equal(activationCount, 1);
});

test('AI task shortcut requires authenticated overview, the exact button and the task dialog', () => {
  let activationCount = 0;
  const selector = '.topbar button[aria-label="AI 任务"]';
  const nodes = {
    [selector]: {
      disabled: true,
      getClientRects: () => [{}],
      click: () => { activationCount += 1; }
    }
  };
  assert.equal(sectionReadiness('ai-tasks', '#overview', nodes, { authenticated: false })(), 0);
  assert.equal(sectionReadiness('ai-tasks', '#settings', nodes)(), 0);
  const script = sectionReadiness('ai-tasks', '#overview', nodes);
  assert.equal(script(), 0);
  assert.equal(activationCount, 0);
  nodes[selector].disabled = false;
  assert.equal(script(), 0);
  assert.equal(activationCount, 0);
  assert.equal(script(), 0);
  assert.equal(script(), 0);
  nodes['dialog.at-dialog[open][aria-label="AI 任务队列"]'] = {};
  assert.equal(script(), 1);
  delete nodes['dialog.at-dialog[open][aria-label="AI 任务队列"]'];
  assert.equal(script(), 1);
  assert.equal(activationCount, 1);
});

test('the dialog activation tolerates a mounting race with only one retry', () => {
  let now = 1000;
  let clicks = 0;
  const nodes = {
    '.topbar button[aria-label="AI 任务"]': { getClientRects: () => [{}], click: () => { clicks += 1; } }
  };
  const script = sectionReadiness('ai-tasks', '#overview', nodes, { now: () => now });
  assert.equal(script(), 0);
  assert.equal(clicks, 0);
  assert.equal(script(), 0);
  assert.equal(clicks, 1);
  now += 699;
  assert.equal(script(), 0);
  assert.equal(clicks, 1);
  now += 1;
  assert.equal(script(), 0);
  assert.equal(clicks, 2);
  now += 1000;
  assert.equal(script(), 0);
  assert.equal(clicks, 2);
});

test('AI settings only disclose the existing assistant panel and leave it closed after dismissal', () => {
  let disclosed = false;
  let openingCount = 0;
  const panel = {
    get open() { return disclosed; },
    set open(value) { disclosed = value; openingCount += 1; },
    scrollIntoView: () => {},
    querySelector: selector => selector === '.wa33-body' && disclosed ? {} : null
  };
  const nodes = { 'details#assistant-settings': panel };
  const script = sectionReadiness('ai-settings', '#settings', nodes);
  assert.equal(sectionReadiness('ai-settings', '#settings', nodes, { authenticated: false })(), 0);
  assert.equal(openingCount, 0);
  assert.equal(script(), 0);
  assert.equal(script(), 1);
  disclosed = false;
  assert.equal(script(), 1);
  assert.equal(disclosed, false);
  assert.equal(openingCount, 1);
});

test('native back defers to the named dialog cancel contract and never closes another editor', () => {
  const script = workspaceBackScript();
  const Event = class {
    constructor(type, options) { this.type = type; this.cancelable = options.cancelable; }
  };
  const run = panels => vm.runInNewContext(script, {
    document: { querySelectorAll: () => panels },
    window: { getComputedStyle: () => ({ visibility: 'visible' }) },
    Event
  });
  let requested = 0;
  const planner = {
    getClientRects: () => [{}],
    matches: selector => selector.includes('dialog.gv[open][aria-label="项目总览"]'),
    requestClose: () => { requested += 1; }
  };
  const editor = {
    getClientRects: () => [{}], matches: () => false,
    requestClose: () => assert.fail('Do not close an unrelated editor')
  };
  assert.equal(run([]), 0);
  assert.equal(run([editor]), 2);
  assert.equal(run([planner, editor]), 2);
  assert.equal(requested, 0);
  assert.equal(run([planner]), 1);
  assert.equal(requested, 1);

  const queue = {
    getClientRects: () => [{}],
    matches: selector => selector.includes('dialog.at-dialog[open][aria-label="AI 任务队列"]'),
    dispatchEvent: event => {
      assert.equal(event.type, 'cancel');
      assert.equal(event.cancelable, true);
      return false;
    },
    close: () => assert.fail('Do not bypass the canonical cancel handler')
  };
  assert.equal(run([queue]), 1);
  queue.dispatchEvent = () => true;
  assert.equal(run([queue]), 2);
});
