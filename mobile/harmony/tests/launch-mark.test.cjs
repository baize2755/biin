const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const main = path.join(__dirname, '..', 'entry', 'src', 'main');
const read = name => fs.readFileSync(path.join(main, name), 'utf8');

test('手机启动图独立于桌面图标，尺寸与 ArkUI 过渡一致，圆角可透出两种底色', () => {
  const { module: mod } = JSON.parse(read('module.json5'));
  const ability = mod.abilities.find(a => a.name === mod.mainElement);
  assert.equal(ability.icon, '$media:layered_image');
  assert.equal(ability.startWindowIcon, '$media:launch_mark');
  assert.equal(ability.startWindowBackground, '$color:start_window_background');
  const png = fs.readFileSync(path.join(main, 'resources/base/media/launch_mark.png'));
  const edge = png.readUInt32BE(16);
  assert.equal(edge, 216);
  assert.equal(edge, png.readUInt32BE(20));
  assert.equal(png[25], 6, 'RGBA');
  const mark = read('ets/components/LaunchMark.ets');
  assert.match(mark, new RegExp('LAUNCH_EDGE_PX: number = ' + edge + ';'));
  for (const theme of ['base', 'dark']) {
    const colors = JSON.parse(read('resources/' + theme + '/element/color.json')).color;
    const get = key => colors.find(color => color.name === key).value;
    assert.equal(get('start_window_background'), get('canvas'));
  }
});

test('启动光效等待本机偏好，隐私遮罩保持静态，动画不接管登录或触摸', () => {
  const index = read('ets/pages/Index.ets');
  const mark = read('ets/components/LaunchMark.ets');
  assert.match(index, /motionEnabled: this\.ready && this\.visible && this\.resuming && !this\.reducedMotion/);
  assert.match(index, /motionEnabled: this\.ready && !this\.reducedMotion/);
  assert.match(index, /px2vp\(LAUNCH_EDGE_PX\)/);
  assert.match(mark, /if \(this\.motionEnabled\)/);
  assert.match(mark, /!this\.swept/);
  assert.match(mark, /hitTestBehavior\(HitTestMode\.None\)/);
  assert.doesNotMatch(mark, /setTimeout|setInterval|onFinish|iterations|\.unlock\(/);
});
