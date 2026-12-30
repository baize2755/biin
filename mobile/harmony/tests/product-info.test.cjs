const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require(path.join(path.dirname(process.env.TSC_PATH), 'typescript.js'));
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const page = read('entry/src/main/ets/pages/ProductInfo.ets');
const privacy = require(path.join(process.env.CORE_BUILD_DIR, 'ProductPrivacy.js'));

test('登录页和我的均可直接查看本机关于与政策，无需联网和管理员权限', () => {
  const index = read('entry/src/main/ets/pages/Index.ets');
  assert.match(index, /loginView\(\) \{[^]*?this\.productLinks\(\)[^]*?entryRow\(record:/);
  assert.match(index, /title: '帮助与反馈'[^]*?this\.productLinks\(\)[^]*?securitySettings\(\) \{/);
  const links = index.slice(index.indexOf('  productLinks() {'), index.indexOf('  loginView() {'));
  assert.match(links, /关于柏应[^]*?url: 'pages\/ProductInfo'[^]*?隐私政策[^]*?url: 'pages\/ProductInfo', params: \{ privacy: true \}/);
  assert.doesNotMatch(links, /permissions|enabled\(|locked|offline/);
  assert.doesNotMatch(page, /Web\(|\.workspaceGet\(|\.workspacePost\(|AppController|https?:\/\//);
  assert.match(page, /PageGuide\(\{ glass: true, signIn: true, topic: 'privacy'/);
  assert.match(page, /this\.identity\(\)\s*if \(this\.privacy\)/);
  for (const theme of ['base', 'dark']) {
    const colors = JSON.parse(read('entry/src/main/resources/' + theme + '/element/color.json')).color;
    for (const [,name] of page.matchAll(/app\.color\.(\w+)/g)) {
      assert.ok(colors.some(color => color.name === name), name);
    }
  }
});

test('鸿蒙主体、地址、厂商、权限和保留范围对应鸿蒙客户端', () => {
  assert.equal(privacy.DEVELOPER_NAME, '杭州推拉摇移文化传媒有限公司');
  assert.equal(privacy.PRIVACY_EMAIL, 'liutong@foomym.com');
  const sections = privacy.PRIVACY_SECTIONS;
  assert.equal(sections.length, new Set(sections.map(section => section.title)).size);
  const policy = sections.map(section => [section.title, ...section.paragraphs].join('\n')).join('\n');
  for (const word of ['自己的服务器', '中台及其备份存放在中国境内', '72 小时', '草稿', '蓝牙', '星闪', '指纹',
    '大致位置', '身份证', '豆包', '企查查', 'LPAPI', '华为应用内支付', '撤回同意', '注销', '未成年人']) {
    assert.ok(policy.includes(word), word);
  }
  assert.doesNotMatch(policy, /安卓版|微信支付|支付宝|App Store/);
});

test('读取实际安装包版本和包名，读不到时仍能在本机打开隐私页，点击后才写邮箱', async () => {
  const source = page.slice(0, page.indexOf('  @Builder')).replace('struct ProductInfo', 'export class ProductInfo')
    .replace(/^[ \t]*(?:@\w+(?:\([^\n]*?\))?\s*)+/gm, '') + '\n}';
  const compiled = ts.transpileModule(source, {fileName: 'ProductInfo.ts', reportDiagnostics: true,
    compilerOptions: {target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS}});
  assert.equal(compiled.diagnostics.length, 0);
  const run = vm.runInThisContext('(function(exports,require,Scroller){\n' + compiled.outputText + '\n})');
  for (const showPrivacy of [false, true]) {
    const writes = [], messages = [], mod = {};
    const deps = {
      '@kit.AbilityKit': {bundleManager: {BundleFlag: {}, getBundleInfoForSelfSync() {
        if (showPrivacy) throw Error('metadata unavailable');
        return {versionName: '1.2.3', name: 'synthetic.example'};
      }}},
      '@kit.BasicServicesKit': {pasteboard: {
        createData: (_, text) => text,
        getSystemPasteboard: () => ({setData: async data => { writes.push(data); }})
      }},
      '../core/ProductPrivacy': privacy
    };
    run(mod, name => { assert.ok(Object.hasOwn(deps, name), name); return deps[name]; }, class {});
    const model = new mod.ProductInfo();
    model.getUIContext = () => ({
      getRouter: () => ({getParams: () => showPrivacy ? {privacy: true} : undefined}),
      getPromptAction: () => ({showToast: ({message}) => messages.push(message)})
    });
    model.aboutToAppear();
    assert.equal(model.privacy, showPrivacy);
    assert.equal(model.version, showPrivacy ? '' : '1.2.3');
    assert.equal(model.bundle, showPrivacy ? '' : 'synthetic.example');
    assert.deepEqual(writes, []);
    await model.copyEmail();
    assert.deepEqual(writes, [privacy.PRIVACY_EMAIL]);
    assert.match(messages[0], /已复制/);
  }
});
