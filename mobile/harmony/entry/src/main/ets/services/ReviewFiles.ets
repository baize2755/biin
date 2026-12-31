import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { fileIo, fileUri, picker } from '@kit.CoreFileKit';
import { LedgerError } from '../core/LedgerCore';
import { LeadSelection, readPrivateMaterial } from './LeadMaterials';

// Defer reading the document until the user has confirmed the provider and scope.
export async function pickIncoming(context: common.UIAbilityContext): Promise<LeadSelection | undefined> {
  const files = await new picker.DocumentViewPicker(context).select({
    maxSelectNumber: 1, fileSuffixFilters: ['来稿|.docx,.pdf']
  });
  if (!files.length) return undefined;
  const uri = files[0];
  const name = new fileUri.FileUri(uri).name;
  const file = await fileIo.open(uri, fileIo.OpenMode.READ_ONLY);
  try {
    const size = (await fileIo.stat(file.fd)).size;
    if (!/\.(docx|pdf)$/i.test(name) || !size || size > 12 * 1024 * 1024) {
      throw new LedgerError('请选 12 MB 以内的 DOCX 或文字版 PDF。');
    }
    const selected: LeadSelection = { name: name, uri: uri, size: size };
    return selected;
  } finally {
    await fileIo.close(file);
  }
}

export async function incomingBody(file: LeadSelection, current: () => boolean): Promise<string> {
  const bytes = await readPrivateMaterial(file, current);
  if (!bytes || !current()) return '';
  return await new util.Base64Helper().encodeToString(new Uint8Array(bytes));
}
