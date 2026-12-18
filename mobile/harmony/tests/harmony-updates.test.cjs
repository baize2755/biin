const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { HARMONY_DOWNLOAD_WINDOW, harmonyDownloadPath, isAppGalleryRelease, readHarmonyReleaseStatus,
  sameHarmonyRelease } = require(path.join(process.env.CORE_BUILD_DIR, 'HarmonyUpdates.js'));

const id = 'a1200000-1234-4567-8910-123456789012';
const size = HARMONY_DOWNLOAD_WINDOW + 250;
const sha256 = 'a'.repeat(64);
const status = { connected: true, trusted: true, origin: 'https://publisher.example.test', fingerprint: 'A'.repeat(64), items: [] };
const hap = { id, platform: 'harmony', name: 'Baice-harmony-0.10.0.hap', version: '0.10.0', notes: '测试发布', sha256, size, url: '' };

test('鸿蒙更新只选择可信发布中心中高于当前版本的鸿蒙包', () => {
  const mixed = [{ ...hap, platform: 'workspace', version: '99.0.0' }, { ...hap, version: '0.9.0', name: 'Baice-harmony-0.9.0.app' }, hap];
  const result = readHarmonyReleaseStatus({ ...status, items: mixed }, '0.8.0');
  assert.equal(result.latest.version, '0.10.0');
  assert.equal(readHarmonyReleaseStatus({ ...status, items: [hap] }, '0.10.0').latest, undefined);
  assert.equal(readHarmonyReleaseStatus({ ...status, trusted: false, items: [hap] }, '0.2.0').latest, undefined);
  assert.throws(() => readHarmonyReleaseStatus({ ...status, fingerprint: 'fake', items: [hap] }, '0.2.0'));
});

test('鸿蒙应用市场地址和下载窗口均有独立的严格校验', () => {
  const store = { ...hap, url: 'https://appgallery.huawei.com/#/app/C123456', size: 0 };
  assert.equal(isAppGalleryRelease(store.url), true);
  for (const invalid of ['https://appgallery.huawei.com.example.test/app/C123456',
    'https://appgallery.huawei.com/app/C123456?redirect=other', 'http://appgallery.huawei.com/app/C123456',
    'https://user@appgallery.huawei.com/app/C123456', 'https://appgallery.huawei.com/']) {
    assert.equal(isAppGalleryRelease(invalid), false);
  }
  assert.equal(readHarmonyReleaseStatus({ ...status, items: [store] }, '0.2.0').latest.url, store.url);
  assert.throws(() => harmonyDownloadPath(store, 0));
  assert.throws(() => harmonyDownloadPath(hap, -1));
  assert.throws(() => harmonyDownloadPath(hap, size));
  assert.throws(() => harmonyDownloadPath(hap, 1));
  assert.equal(harmonyDownloadPath(hap, HARMONY_DOWNLOAD_WINDOW),
    '/ledger/api/updates/harmony/download?id=' + id + '&offset=' + HARMONY_DOWNLOAD_WINDOW);
  assert.equal(sameHarmonyRelease(hap, { ...hap, sha256: 'c'.repeat(64) }), false);
  assert.equal(sameHarmonyRelease(hap, hap), true);
});

test('鸿蒙原生文件服务只向系统选择器交付完整且重新确认的安装包', async () => {
  const compiler = require(path.join(path.dirname(process.env.TSC_PATH), 'typescript.js'));
  const serviceSource = fs.readFileSync(path.join(__dirname, '../entry/src/main/ets/services/HarmonyUpdateFiles.ets'), 'utf8');
  const compilerOptions = { module: compiler.ModuleKind.CommonJS, target: compiler.ScriptTarget.ES2020 };
  const compiled = compiler.transpileModule(serviceSource, { compilerOptions }).outputText;
  const files = new Map();
  const fileIo = {
    OpenMode: { CREATE: 1, READ_WRITE: 2, TRUNC: 4 },
    openSync(name) { files.set(name, Buffer.alloc(0)); return { fd: name }; },
    writeSync(name, bytes) { const next = Buffer.from(bytes); files.set(name, Buffer.concat([files.get(name), next])); return next.length; },
    closeSync() {},
    statSync(name) { return { size: files.get(name).length }; },
    unlinkSync(name) { files.delete(name); },
    async copyFile(from, to) { files.set(to, Buffer.from(files.get(from))); },
    truncateSync(name, size) { files.set(name, files.get(name).subarray(0, size)); },
  };
  let pickerCalls = 0;
  let verificationCalls = 0;
  const kits = {
    '@kit.ArkTS': { util: { generateRandomUUID: () => id } },
    '@kit.CoreFileKit': { fileIo, picker: { DocumentViewPicker: class {
      async save() { pickerCalls++; return ['selected.hap']; }
    } } },
    '@kit.CryptoArchitectureKit': { cryptoFramework: {
      createMd() {
        const digest = createHash('sha256');
        return { updateSync(blob) { digest.update(blob.data); }, digestSync() { return { data: digest.digest() }; } };
      },
    } },
  };
  const resolve = key => kits[key] ?? require(path.join(process.env.CORE_BUILD_DIR, path.basename(key) + '.js'));
  const service = { exports: {} };
  vm.runInThisContext('(function(require,module,exports){' + compiled + '\n})')(resolve, service, service.exports);
  const fixture = Buffer.from('synthetic harmony package');
  const release = { ...hap, size: fixture.length, sha256: createHash('sha256').update(fixture).digest('hex') };
  const verify = async () => { verificationCalls++; };
  const save = (item, beforeSave = verify) => service.exports.saveHarmonyRelease({ cacheDir: '/cache' }, item,
    async () => Uint8Array.from(fixture).buffer, beforeSave, () => true, () => {});

  await assert.rejects(save({ ...release, sha256 }), /SHA-256/);
  assert.equal(pickerCalls, 0);
  assert.equal(files.size, 0);
  await assert.rejects(save(release, async () => { throw new Error('release withdrawn'); }), /withdrawn/);
  assert.equal(files.size, 0);
  assert.equal(await save(release), true);
  assert.equal(pickerCalls, 2);
  assert.equal(verificationCalls, 1);
  assert.deepEqual([...files.entries()], [['selected.hap', fixture]]);
});
