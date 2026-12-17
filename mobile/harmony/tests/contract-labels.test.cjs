const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const ts = require(path.join(path.dirname(process.env.TSC_PATH), 'typescript.js'));
const labels = require(path.join(process.env.CORE_BUILD_DIR, 'ContractLabels.js'));

const ID = 'b1ded7e0-cd68-4cec-97af-09b16e29a128';
const project = {id:'p001', kind:'project', name:'第23届城市纪录片创作周品牌形象片'};
const contract = {id:ID, kind:'contract', projectId:project.id, code:'HT-20261120-0007',
  name:'第23届城市纪录片创作周主视觉短片拍摄及后期制作服务合同', bodyNumber:'DOC-2026-00078'};

function measure(value, size, bold) {
  const ems = Array.from(value).reduce((width, char) => {
    if (/\s/.test(char)) return width + 0.25;
    return width + (/^[A-Z0-9]$/.test(char) ? 0.63 : /^[\x20-\x7E]$/.test(char) ? 0.47 : 1);
  }, 0);
  return ems * size * (bold ? 1.02 : 1);
}

test('合同标签解析实际项目、保留两个完整编号，扫码绑定稳定记录而非可改的名称', () => {
  const content = labels.readContractLabel([contract,project], ID);
  assert.equal(content.number, 'DOC-2026-00078');
  assert.equal(content.ledgerNumber, 'HT-20261120-0007');
  assert.equal(content.title, contract.name);
  assert.equal(content.project, project.name);
  const revised = {...contract,name:'改名后',bodyNumber:'文号不同'};
  assert.equal(labels.readContractLabel([revised,project], ID).qrText, content.qrText);
  assert.equal(labels.contractForLabel([revised,project], labels.parseContractLabel(content.qrText)), revised);
  assert.equal(labels.contractForLabel([project], labels.parseContractLabel(content.qrText)), undefined);
});

test('合同正文未编号或正文与台账编号相同时，打印一次完整台账编号', () => {
  for (const bodyNumber of ['', contract.code]) {
    const content = labels.readContractLabel([{...contract,bodyNumber},project], ID);
    assert.equal(content.number, contract.code);
    assert.equal(content.ledgerNumber, '');
  }
  assert.throws(() => labels.readContractLabel([contract], ID), /关联项目/);
  assert.throws(() => labels.readContractLabel([{...contract,bodyNumber:'',code:''},project], ID), /保存合同名称和编号/);
});

test('扫码只接受完整的归档标识，结果范围是当前账本的合同', () => {
  for (const raw of ['https://example.test/PCZB:'+ID, 'PCZB:', 'PCZB:'+ID+'/next', 'PCZB:a'.padEnd(170,'a')]) {
    assert.equal(labels.parseContractLabel(raw), '');
  }
  assert.equal(labels.contractForLabel([project], 'p001'), undefined);
  assert.equal(labels.parseContractLabel(' PCZB:old_ledger-ID_0001 '), 'old_ledger-ID_0001');
});

test('40 × 30 mm 保留完整长合同名和项目名，字块不碰二维码并留有边距', () => {
  const content = labels.readContractLabel([contract,project], ID);
  const layout = labels.makeContractLabel(content, measure);
  assert.equal(layout.width, 40);
  assert.equal(layout.height, 30);
  assert.equal(layout.text.map(row => row.text).join(''), contract.name + '项目  ' + project.name +
    '合同编号' + contract.bodyNumber + '台账编号' + contract.code);
  assert.ok(layout.qrSize >= 15);
  assert.ok(layout.qrX + layout.qrSize <= 38);
  assert.ok(layout.qrY + layout.qrSize <= 28);
  for (const row of layout.text) {
    assert.ok(row.x > 1 && row.y > 1 && row.x+row.width < 39 && row.y+row.height < 29);
    assert.ok(row.y+row.height <= layout.qrY-2 || row.x+row.width <= layout.qrX-2);
    assert.ok(measure(row.text,row.fontHeight,row.bold) < row.width);
  }
  assert.throws(() => labels.makeContractLabel({...content,title:'长合同'.repeat(101)}, measure), /无法清晰排下完整内容/);
});

function printerHarness() {
  const draw = [], output = [], transports = [];
  const device = {id:'printer-01',name:'测试标签机'};
  let releases = 0;
  let opened = false;
  const api = {
    setUIAbilityContext(){},setDebug(){},enableUSBModule(){},
    enableBLEModule(value){transports.push(['ble',value]);},enableSLEModule(value){transports.push(['sle',value]);},
    isPrinterOpened(){return opened;},getPrinterInfo(){return {deviceName:device.name};},
    readyEnvironment(callback){callback();},
    scanPrinters(options){options.onScan([{deviceId:device.id,deviceName:device.name}]);options.onScanFinish();},
    stopScan(){},openPrinter(options){opened = true; options.onConnect(true);},
    closePrinter(callback){opened = false; callback?.();},
    startDraw(options){draw.push(['start',options]);return true;},
    drawQRCode(options){draw.push(['qr',options]);return true;},
    drawText(options){draw.push(['text',options]);return true;},
    endDraw(){return {async release(){releases++;}};},
    async printImageData(options){output.push(options);options.onSuccess();}
  };
  const access = {GrantStatus:{PERMISSION_GRANTED:0},createAtManager(){return {requestPermissionsFromUser:async () => ({authResults:[0]})};}};
  const modules = {
    '@kit.AbilityKit':{abilityAccessCtrl:access},
    'dz-lpapi':{LPAPI:{getInstance:()=>api},DzLPAPIAlignment:{START:0,CENTER:1},DzLPAPIEccLevel:{Middle:1},
      DzLPAPIFontStyle:{REGULAR:0,BOLD:1},DzLPAPIWrapMode:{NONE:0}},
    '../core/ContractLabels':labels
  };
  const source = fs.readFileSync(path.join(root,'entry/src/main/ets/services/LabelPrinter.ets'),'utf8');
  const compiled = ts.transpileModule(source,{fileName:'LabelPrinter.ts',reportDiagnostics:true,
    compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}});
  assert.equal(compiled.diagnostics.length,0);
  const module = {exports:{}};
  const run = vm.runInThisContext('(function(exports,require,module){\n'+compiled.outputText+'\n})');
  run(module.exports, id => modules[id], module);
  const printer = new module.exports.LabelPrinter();
  printer.attach({});
  return {printer,api,device,access,draw,output,transports,releases:()=>releases};
}

test('德佟连接、预览和打印使用相同 QR 与文字，打印画布是 40 × 30 mm', async () => {
  const h = printerHarness();
  const layout = labels.makeContractLabel(labels.readContractLabel([contract,project],ID),measure);
  let found = [];
  await h.printer.discover({},'ble',devices => { found = devices; });
  assert.deepEqual(found,[h.device]);
  assert.deepEqual(h.transports,[['ble',true],['sle',false]]);
  assert.equal(await h.printer.connect(h.device), h.device.name);
  const preview = h.printer.preview(layout);
  await preview.release();
  assert.equal((await h.printer.print(layout,2,()=>true)).completed, 2);
  assert.equal(h.output.length,2);
  assert.equal(h.releases(),2);
  const starts = h.draw.filter(row=>row[0]==='start').map(row=>row[1]);
  assert.deepEqual(starts.map(o=>[o.labelWidth,o.labelHeight,o.printMode]),[[40,30,false],[40,30,true]]);
  assert.deepEqual(h.draw.filter(row=>row[0]==='qr').map(row=>row[1].text),[layout.qrText,layout.qrText]);
  assert.deepEqual(h.draw.filter(row=>row[0]==='text').map(row=>row[1].text),layout.text.concat(layout.text).map(row=>row.text));
});

test('退出可停止后续份数，打印出错不自动重发', async () => {
  const h = printerHarness();
  const layout = labels.makeContractLabel(labels.readContractLabel([contract,project],ID),measure);
  await h.printer.connect(h.device);
  assert.equal((await h.printer.print(layout,4,()=>h.output.length===0)).completed,1);
  assert.equal(h.output.length,1);
  h.api.printImageData = async options => {h.output.push(options);options.onFail('请检查纸仓');};
  const failed = await h.printer.print(layout,3,()=>true);
  assert.equal(failed.completed,0);
  assert.match(failed.message,/请检查纸仓/);
  assert.equal(h.output.length,2);
  assert.equal(h.releases(),2);
});
