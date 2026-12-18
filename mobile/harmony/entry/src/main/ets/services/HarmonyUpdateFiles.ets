import { common } from '@kit.AbilityKit';
import { fileIo, picker } from '@kit.CoreFileKit';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { util } from '@kit.ArkTS';
import { HarmonyRelease, HARMONY_DOWNLOAD_WINDOW, harmonyDownloadPath } from '../core/HarmonyUpdates';
import { LedgerError } from '../core/LedgerCore';

export async function saveHarmonyRelease(context: common.UIAbilityContext, item: HarmonyRelease,
  read: (path: string) => Promise<ArrayBuffer>, verify: () => Promise<void>,
  active: () => boolean, updateProgress: (done: number, total: number) => void): Promise<boolean> {
  if (!active()) throw new LedgerError('请重新登录后再下载安装包。');
  const cache = context.cacheDir + '/biin-harmony-package-' + util.generateRandomUUID();
  const digest = cryptoFramework.createMd('SHA256');
  try {
    const temporary = fileIo.openSync(cache, fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC);
    try {
      let offset = 0;
      while (offset < item.size) {
        if (!active()) throw new LedgerError('工作台已切换或锁定，下载已取消。');
        const bytes = await read(harmonyDownloadPath(item, offset));
        if (!active()) throw new LedgerError('工作台已切换或锁定，下载已取消。');
        if (bytes.byteLength !== Math.min(HARMONY_DOWNLOAD_WINDOW, item.size - offset)) {
          throw new LedgerError('安装包下载不完整，请重试。');
        }
        const part: cryptoFramework.DataBlob = { data: new Uint8Array(bytes) };
        digest.updateSync(part);
        let written = 0;
        while (written < bytes.byteLength) {
          const count = fileIo.writeSync(temporary.fd, written === 0 ? bytes : bytes.slice(written));
          if (count <= 0) throw new LedgerError('本机存储空间不足，请清理后再试。');
          written += count;
        }
        offset += written;
        updateProgress(offset, item.size);
      }
    } finally {
      fileIo.closeSync(temporary);
    }

    let actual = '';
    for (const byte of digest.digestSync().data) actual += byte.toString(16).padStart(2, '0');
    if (actual !== item.sha256 || fileIo.statSync(cache).size !== item.size) {
      throw new LedgerError('安装包 SHA-256 或大小核验失败，文件没有保存。');
    }
    if (!active()) throw new LedgerError('工作台已切换或锁定，下载已取消。');
    const dialog = new picker.DocumentViewPicker(context);
    const uris = await dialog.save({ newFileNames: [item.name] });
    if (!uris.length) return false;
    await verify();
    if (!active()) throw new LedgerError('工作台已切换或锁定，文件没有保存。');

    const chosen = fileIo.openSync(uris[0], fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC);
    let copied = false;
    try {
      await fileIo.copyFile(cache, chosen.fd);
      if (fileIo.statSync(chosen.fd).size !== item.size) throw new LedgerError('安装包未完整保存，请重试。');
      copied = true;
    } finally {
      if (!copied) {
        try { fileIo.truncateSync(chosen.fd, 0); } catch (_) {}
      }
      fileIo.closeSync(chosen);
    }
    return true;
  } finally {
    try { fileIo.unlinkSync(cache); } catch (_) {}
  }
}
