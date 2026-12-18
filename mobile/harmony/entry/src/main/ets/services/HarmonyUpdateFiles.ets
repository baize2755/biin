import { common } from '@kit.AbilityKit';
import { fileIo, picker } from '@kit.CoreFileKit';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { util } from '@kit.ArkTS';
import { HarmonyRelease, HARMONY_DOWNLOAD_WINDOW, harmonyDownloadPath } from '../core/HarmonyUpdates';
import { LedgerError } from '../core/LedgerCore';

async function saveVerifiedCopy(cache: string, destination: string, size: number): Promise<void> {
  let file: fileIo.File;
  try {
    file = fileIo.openSync(destination, fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC);
  } catch (_) {
    throw new LedgerError('无法写入所选位置，请选择可写目录。');
  }

  let failure = '';
  try {
    await fileIo.copyFile(cache, file.fd);
  } catch (_) {
    failure = '安装包写入失败，请核对所选位置的权限和可用空间。';
  }
  if (!failure) {
    try {
      if (fileIo.statSync(file.fd).size !== size) failure = '安装包未完整保存，请重试。';
    } catch (_) {
      failure = '无法核对已写入的安装包，请选其他目录重试。';
    }
  }
  if (failure) {
    try { fileIo.truncateSync(file.fd, 0); }
    catch (_) { failure += ' 所选位置可能留有不完整的文件。'; }
  }
  try { fileIo.closeSync(file); }
  catch (_) {
    if (!failure) failure = '安装包已写入，但系统未确认保存完成。请在所选位置核对文件后再使用。';
  }
  if (failure) throw new LedgerError(failure);
}

export async function saveHarmonyRelease(context: common.UIAbilityContext, item: HarmonyRelease,
  read: (path: string) => Promise<ArrayBuffer>, verify: () => Promise<void>,
  active: () => boolean, updateProgress: (done: number, total: number) => void): Promise<boolean> {
  if (!active()) throw new LedgerError('请重新登录后再下载安装包。');
  const cache = context.cacheDir + '/biin-harmony-package-' + util.generateRandomUUID();
  const digest = cryptoFramework.createMd('SHA256');
  try {
    let temporary: fileIo.File;
    try {
      temporary = fileIo.openSync(cache, fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC);
    } catch (_) {
      throw new LedgerError('无法建立安装包暂存文件，请检查本机存储空间。');
    }
    let downloaded = false;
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
          let count: number;
          try { count = fileIo.writeSync(temporary.fd, written === 0 ? bytes : bytes.slice(written)); }
          catch (_) { throw new LedgerError('下载安装包时写入本机失败，请检查存储空间。'); }
          if (count <= 0) throw new LedgerError('下载安装包时写入本机失败，请检查存储空间。');
          written += count;
        }
        offset += written;
        updateProgress(offset, item.size);
      }
      downloaded = true;
    } finally {
      try { fileIo.closeSync(temporary); }
      catch (_) {
        if (downloaded) throw new LedgerError('无法关闭安装包暂存文件，请重试。');
      }
    }

    let actual = '';
    for (const byte of digest.digestSync().data) actual += byte.toString(16).padStart(2, '0');
    if (actual !== item.sha256) {
      throw new LedgerError('安装包 SHA-256 核验失败，文件没有保存。');
    }
    let size: number;
    try { size = fileIo.statSync(cache).size; }
    catch (_) { throw new LedgerError('无法核对安装包暂存文件，请重试。'); }
    if (size !== item.size) {
      throw new LedgerError('安装包 SHA-256 或大小核验失败，文件没有保存。');
    }
    if (!active()) throw new LedgerError('工作台已切换或锁定，下载已取消。');
    const dialog = new picker.DocumentViewPicker(context);
    const uris = await dialog.save({ newFileNames: [item.name] });
    if (!uris.length) return false;
    await verify();
    if (!active()) throw new LedgerError('工作台已切换或锁定，文件没有保存。');

    await saveVerifiedCopy(cache, uris[0], item.size);
    return true;
  } finally {
    try { fileIo.unlinkSync(cache); } catch (_) {}
  }
}
