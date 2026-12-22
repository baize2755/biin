import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { fileIo, fileUri, picker } from '@kit.CoreFileKit';
import { DataRecord, LedgerError, text } from '../core/LedgerCore';
import { financeFileName } from '../core/JointFinance';

const SIZE_LIMIT = 4 * 1024 * 1024;

function validateBytes(name: string, bytes: Uint8Array): void {
  const header: number[] = /\.pdf$/i.test(name) ? [37, 80, 68, 70, 45] :
    /\.png$/i.test(name) ? [137, 80, 78, 71, 13, 10, 26, 10] : [255, 216, 255];
  if (bytes.length > SIZE_LIMIT || !header.every((v: number, i: number): boolean => bytes[i] === v)) {
    throw new LedgerError('凭证格式或大小不符，请选择 4 MB 以内的 JPG、PNG 或 PDF。');
  }
}

export async function chooseFinanceFile(context: common.UIAbilityContext, valid: () => boolean): Promise<DataRecord> {
  const dialog = new picker.DocumentViewPicker(context);
  const selected = await dialog.select({ maxSelectNumber: 1, fileSuffixFilters: ['付款依据|.jpg,.jpeg,.png,.pdf'] });
  if (!selected.length || !valid()) {
    return {};
  }
  const name = financeFileName(new fileUri.FileUri(selected[0]).name);
  const source = await fileIo.open(selected[0], fileIo.OpenMode.READ_ONLY);
  try {
    const size = (await fileIo.stat(source.fd)).size;
    if (!size || size > SIZE_LIMIT) {
      throw new LedgerError('请选择 4 MB 以内的非空文件。');
    }
    const buffer: ArrayBuffer = new ArrayBuffer(size);
    const read = await fileIo.read(source.fd, buffer);
    if (!valid()) {
      return {};
    }
    if (read !== size || (await fileIo.stat(source.fd)).size !== size) {
      throw new LedgerError('未能完整读取文件，请重新选择。');
    }
    const bytes = new Uint8Array(buffer);
    validateBytes(name, bytes);
    return { name: name, content: new util.Base64Helper().encodeToStringSync(bytes) };
  } finally {
    await fileIo.close(source);
  }
}

export async function saveFinanceFile(context: common.UIAbilityContext, file: DataRecord, valid: () => boolean): Promise<boolean> {
  const name = financeFileName(text(file, 'name'));
  const content = text(file, 'content');
  if (!content || content.length > Math.ceil(SIZE_LIMIT / 3) * 4 || !valid()) {
    throw new LedgerError('凭证不可用，请重新核对。');
  }
  const bytes = new util.Base64Helper().decodeSync(content);
  validateBytes(name, bytes);
  const dialog = new picker.DocumentViewPicker(context);
  const target = await dialog.save({ newFileNames: [name] });
  if (!target.length || !valid()) {
    return false;
  }
  const output = await fileIo.open(target[0], fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC);
  try {
    const buffer: ArrayBuffer = new ArrayBuffer(bytes.length);
    new Uint8Array(buffer).set(bytes);
    if ((await fileIo.write(output.fd, buffer)) !== buffer.byteLength) {
      throw new LedgerError('未能完整保存文件，请重新下载。');
    }
  } finally {
    await fileIo.close(output);
  }
  return true;
}
