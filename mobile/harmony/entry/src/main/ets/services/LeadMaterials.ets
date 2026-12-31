import { common } from '@kit.AbilityKit';
import { fileIo, fileUri, picker } from '@kit.CoreFileKit';
import { photoAccessHelper } from '@kit.MediaLibraryKit';
import { LedgerError } from '../core/LedgerCore';
import { LeadMaterial, leadMaterialFits } from '../core/Leads';
import { CloudClient } from './CloudClient';

export interface LeadSelection {
  uri: string;
  name: string;
  size: number;
}

interface UploadedMaterial extends LeadMaterial {
  private: boolean;
  trash?: boolean;
}

export async function selectLeadMaterials(context: common.UIAbilityContext, capacity: number,
  photos: boolean): Promise<LeadSelection[]> {
  let uris: string[] = [];
  if (photos) {
    const view = new photoAccessHelper.PhotoViewPicker();
    const choice = await view.select({
      MIMEType: photoAccessHelper.PhotoViewMIMETypes.IMAGE_TYPE, maxSelectNumber: capacity
    });
    uris = choice.photoUris;
  } else {
    const view = new picker.DocumentViewPicker(context);
    uris = await view.select({
      maxSelectNumber: capacity,
      fileSuffixFilters: ['客户材料|.jpg,.jpeg,.png,.webp,.pdf,.doc,.docx,.xlsx,.pptx,.txt,.md,.csv']
    });
  }
  const result: LeadSelection[] = [];
  for (const uri of uris) {
    const file = await fileIo.open(uri, fileIo.OpenMode.READ_ONLY);
    try {
      const size = (await fileIo.stat(file.fd)).size;
      const name = new fileUri.FileUri(uri).name;
      if (!name || !leadMaterialFits(name, size)) {
        throw new LedgerError('请选择 8 MB 以内的 JPG、PNG、WebP、PDF、Word、Excel、PPTX 或文本材料。', 400);
      }
      result.push({ uri, name, size });
    } finally {
      await fileIo.close(file);
    }
  }
  return result;
}

export async function readPrivateMaterial(selection: LeadSelection, current: () => boolean): Promise<ArrayBuffer | undefined> {
  if (!current()) return undefined;
  const buffer: ArrayBuffer = new ArrayBuffer(selection.size);
  const bytes = new Uint8Array(buffer);
  const file = await fileIo.open(selection.uri, fileIo.OpenMode.READ_ONLY);
  try {
    if ((await fileIo.stat(file.fd)).size !== selection.size) throw new LedgerError('文件已变化，请重新选择。', 409);
    let offset = 0;
    while (offset < selection.size) {
      if (!current()) return undefined;
      const chunk = new ArrayBuffer(Math.min(256 * 1024, selection.size - offset));
      const count = await fileIo.read(file.fd, chunk, { offset: offset, length: chunk.byteLength });
      if (count <= 0) throw new LedgerError('没有完整读取材料，请重新选择。', 400);
      bytes.set(new Uint8Array(chunk, 0, count), offset);
      offset += count;
    }
    if ((await fileIo.stat(file.fd)).size !== selection.size) throw new LedgerError('文件已变化，请重新选择。', 409);
  } finally {
    await fileIo.close(file);
  }
  return current() ? buffer : undefined;
}

export async function uploadLeadMaterial(client: CloudClient, selection: LeadSelection,
  current: () => boolean): Promise<LeadMaterial | undefined> {
  const buffer = await readPrivateMaterial(selection, current);
  if (!buffer || !current()) return undefined;
  const reply = await client.workspaceUploadBytes('/ledger/api/drive/upload?private=1&name=' +
    encodeURIComponent(selection.name), buffer);
  const material = reply as Object as UploadedMaterial;
  if (!material || !/^[a-f0-9-]{36}$/.test(material.id) || material.private !== true || material.trash === true ||
      typeof material.name !== 'string' || typeof material.mime !== 'string' || material.size !== selection.size) {
    throw new LedgerError('尚未确认材料已归入工作盘内部区，请核对后重试。');
  }
  return { id: material.id, name: material.name, mime: material.mime, size: material.size };
}
