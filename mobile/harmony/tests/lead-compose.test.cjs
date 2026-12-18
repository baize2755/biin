const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ts = require(path.join(path.dirname(process.env.TSC_PATH), 'typescript.js'));
const application = path.resolve(__dirname, '../entry/src/main/ets/pages/Leads.ets');
const source = readFileSync(application, 'utf8');
const start = source.indexOf('struct Leads {');
const controller = source.slice(start, source.indexOf('\n  @Builder', start))
  .replace('struct Leads', 'class Leads')
  .replace(/@(?:StorageLink|Watch)\('[^']+'\) /g, '').replace(/@State /g, '') + '\n}';
const compiled = ts.transpileModule(controller, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS }, reportDiagnostics: true
});
assert.deepEqual(compiled.diagnostics, []);
const make = new Function('app', 'router', 'Scroller', 'Edge', '$r', 'canAttachLeadMaterials', 'util',
  compiled.outputText + '\nreturn new Leads();');

function fixture(create = false) {
  const scope = 'workspace-a';
  const rights = JSON.stringify([['admin'], ['sales.read', 'sales.write']]);
  const app = { scope, client: {
    session: { permissionKey: rights },
    leads: async () => ({ leads: [], clients: [], people: [], canWrite: true, revision: 4 }),
    workspaceGet: async () => ({ aiReady: true })
  } };
  let backs = 0;
  let confirms = 0;
  let reply = 0;
  const router = { getParams: () => ({ create }), back: () => { backs += 1; } };
  const led = make(app, router, class Scroller { scrollEdge() {} }, { Top: 0 }, value => value,
    () => true, { generateRandomUUID: () => 'lead-draft-id' });
  led.locked = false;
  led.getUIContext = () => ({
    getPromptAction: () => ({ showDialog: async () => { confirms += 1; return { index: reply }; } })
  });
  return { led, app, confirm: () => { reply = 1; }, backs: () => backs, confirms: () => confirms };
}

test('home shortcut opens the material path and returns to its caller from a clean draft', async () => {
  const { led, backs, confirms } = fixture(true);
  await led.onPageShow();
  assert.equal(led.mode, 'new');
  assert.equal(led.leadStep, 'materials');
  await led.goBack();
  assert.equal(backs(), 1);
  assert.equal(confirms(), 0);
});

test('manual back retains entered values and only asks before leaving the draft', async () => {
  const { led, backs, confirms, confirm } = fixture(true);
  await led.onPageShow();
  led.openFormFields();
  led.title = '示例品牌短片';
  led.company = '示例公司';
  await led.goBack();
  assert.equal(led.leadStep, 'materials');
  assert.equal(led.title, '示例品牌短片');
  assert.equal(led.company, '示例公司');
  assert.equal(confirms(), 0);

  await led.goBack();
  assert.equal(confirms(), 1);
  assert.equal(backs(), 0);
  confirm();
  await led.goBack();
  assert.equal(confirms(), 2);
  assert.equal(backs(), 1);
});

test('returning from materials opened from the form keeps inputs and selected material', async () => {
  const { led, confirms } = fixture(true);
  await led.onPageShow();
  led.openFormFields();
  led.title = '示例需求';
  led.openMaterialStep(true);
  led.materialText = '合成测试文字';
  led.materials = [{ id: 'material-one', name: '测试材料.txt', mime: 'text/plain', size: 16 }];
  await led.goBack();
  assert.equal(led.leadStep, 'fields');
  assert.equal(led.title, '示例需求');
  assert.equal(led.materialText, '合成测试文字');
  assert.equal(led.materials[0].id, 'material-one');
  assert.equal(confirms(), 0);
});
