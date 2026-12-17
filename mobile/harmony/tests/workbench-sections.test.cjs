const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const output = process.env.CORE_BUILD_DIR || path.join(__dirname, '../.test-build');
const { getWorkspaceSection, workspaceUrl, workspaceReadyScript } = require(path.join(output, 'ContractWorkspace.js'));

const origin = 'https://workspace.example.test:8443';
const shell = '#root .app-shell.baice-native';

test('native shortcuts can select only the known pages on the active workspace', () => {
  const hashes = new Map([
    ['opc-network', 'network'], ['crm', 'crm'], ['leads', 'crm'], ['contracts', 'contracts'],
    ['drive', 'drive'], ['calendar', 'calendar'], ['website', 'website'], ['accounts', 'accounts'],
    ['projects', 'projects'], ['entries', 'entries'], ['contacts', 'contacts'], ['invoices', 'invoices'],
    ['people', 'people'], ['assets', 'assets'], ['reports', 'reports'], ['tax', 'tax'],
    ['settings', 'settings'], ['updates', 'settings'], ['guide', 'guide']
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

function runSection(section, hash, nodes, authenticated = true) {
  const document = {
    getElementById: id => id === 'root' ? { children: [{}] } : null,
    querySelectorAll: () => [],
    querySelector: selector => selector === shell ? (authenticated ? {} : null) : nodes[selector] || null
  };
  const window = { location: { hash }, __nativeCodeObserver: {} };
  return vm.runInNewContext(workspaceReadyScript(section), { document, window });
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
