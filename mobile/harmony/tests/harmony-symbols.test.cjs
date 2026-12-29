const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const root = path.resolve(__dirname, '..');
const ui = path.join(root, 'entry/src/main/ets');
const sources = fs.readdirSync(ui, { recursive: true })
  .filter(name => /^(?:components|pages|widget)[\\/].+\.ets$/.test(name))
  .map(name => [name, fs.readFileSync(path.join(ui, name), 'utf8')]);

test('功能入口引用表内原生 Symbol，保留品牌和业务内容图片', () => {
  assert.ok(sources.length > 0, '未读取到鸿蒙页面');
  const table = fs.readFileSync(path.join(root, 'SYMBOLS.md'), 'utf8')
    .split(/\r?\n/).filter(line => line.startsWith('|')).join('\n');
  const names = new Set(Array.from(table.matchAll(/`([a-zA-Z0-9_]+)`/g), match => match[1]));
  for (const [name, source] of sources) {
    for (const [, symbol] of source.matchAll(/\$r\(['"]sys\.symbol\.([^'"]+)['"]\)/g)) {
      assert.ok(names.has(symbol), name + ' 使用未核对的系统符号 ' + symbol);
    }
    const media = Array.from(source.matchAll(/\$r\(['"]app\.media\.([^'"]+)['"]\)/g), match => match[1]);
    assert.deepEqual([...new Set(media.filter(image => image !== 'app_icon' && image !== 'biin_links'))], [], name + ' 仍有自制功能图标');
    assert.doesNotMatch(source, /\b(?:Text|Button)\(\s*['"][‹›⌃▾＋−✕✦✧](?:['"]|\s)/, name);
  }
});

test('共用操作图标使用主题色，读屏由外层按钮描述动作', () => {
  const read = file => fs.readFileSync(path.join(ui, 'components', file + '.ets'), 'utf8');
  const back = read('LedgerUI').split('export struct LedgerHeading')[0];
  assert.match(back, /SymbolGlyph\(\$r\('sys\.symbol\.arrow_left'\)\)/);
  assert.match(back, /\.accessibilityText\(this\.label\)/);
  assert.match(back, /\.width\(44\)\.height\(44\)/);
  const guide = read('PageGuide');
  assert.match(guide, /\.fontColor\(\[\$r\('app\.color\.home_star'\)\]\)/);
  assert.match(guide, /\.accessibilityText\([^\n]+查看本页指引/);
});
