import { common } from '@kit.AbilityKit';
import { fileIo, fileUri, picker } from '@kit.CoreFileKit';
import { Attachment, CloudClient } from './CloudClient';
import { appController as app } from './AppController';
import { DRIVE_LIMIT, DRIVE_UPLOAD_FILTER, DriveItem, DriveState, driveGrant, driveState, isDriveId, isDriveName } from '../core/Drive';
import { DataRecord, LedgerError, text } from '../core/LedgerCore';

const DRIVE_API: string = '/ledger/api/drive/';
export type DriveAction = 'folder' | 'rename-folder' | 'remove-folder' | 'move' | 'trash' | 'restore' | 'restore-name' | 'private' | 'share' | 'revoke';

export function canUseDrive(): boolean {
  return !!app.scope && !app.offline && driveGrant(app.client.session.permissionKey);
}
export async function loadDrive(client: CloudClient): Promise<DriveState> {
  return driveState(await client.workspaceGet(DRIVE_API + 'state'));
}
export async function changeDrive(client: CloudClient, action: DriveAction, input: DataRecord): Promise<DataRecord> {
  return client.workspacePost(DRIVE_API + action,input);
}
export async function adoptDriveFile(client: CloudClient, item: DriveItem): Promise<Attachment> {
  if (!isDriveId(item.id) || item.trash) throw new LedgerError('原件已移除，请刷新后重新选择。');
  const saved = await client.workspacePost(DRIVE_API + 'adopt',{'id':item.id});
  const id = text(saved,'id');
  if (!isDriveId(id) || text(saved,'name') !== item.name || Number(saved['size']) !== item.size) {
    throw new LedgerError('原件已经改变，请重新选择。');
  }
  return {id:id,name:item.name,size:item.size};
}
export function sharedDriveLink(reply: DataRecord, origin: string): string {
  const url = text(reply,'url');
  const prefix = origin + '/ledger/share/d/';
  if (!origin || !url.startsWith(prefix) || !/^[a-zA-Z0-9_-]{43}$/.test(url.slice(prefix.length))) {
    throw new LedgerError('分享地址与当前工作室不一致。请核对工作台地址。');
  }
  return url;
}
export async function uploadDriveFile(context: common.UIAbilityContext, client: CloudClient, folderId: string,
    projectId: string, internal: boolean, active: () => boolean): Promise<boolean> {
  const document = new picker.DocumentViewPicker(context);
  const uris = await document.select({maxSelectNumber:1,fileSuffixFilters:[DRIVE_UPLOAD_FILTER]});
  if (!uris.length || !active()) return false;
  const name = new fileUri.FileUri(uris[0]).name;
  if (!isDriveName(name)) throw new LedgerError('文件名无效。');
  const source = await fileIo.open(uris[0],fileIo.OpenMode.READ_ONLY);
  let bytes: ArrayBuffer;
  try {
    const size = (await fileIo.stat(source.fd)).size;
    if (!Number.isSafeInteger(size) || size < 1 || size > DRIVE_LIMIT) throw new LedgerError('手机端单个文件支持 24 MB 以内。');
    bytes = new ArrayBuffer(size);
    const result = new Uint8Array(bytes);
    let position = 0;
    while (position < size) {
      if (!active()) return false;
      const buffer = new ArrayBuffer(Math.min(1024 * 1024,size - position));
      const read = await fileIo.read(source.fd,buffer,{offset:position,length:buffer.byteLength});
      if (read <= 0) throw new LedgerError('原件读取中断，请重新选择。');
      result.set(new Uint8Array(buffer,0,read),position);
      position += read;
    }
  } finally { await fileIo.close(source); }
  if (!active()) return false;
  const query = '?name=' + encodeURIComponent(name) + '&private=' + (internal ? '1' : '0') + '&folderId=' + encodeURIComponent(folderId) +
    '&projectId=' + encodeURIComponent(projectId);
  await client.workspaceUploadBytes(DRIVE_API + 'upload' + query,bytes);
  return true;
}
export async function readDriveText(client: CloudClient, file: DriveItem): Promise<DataRecord> {
  if (!isDriveId(file.id) || file.trash) throw new LedgerError('原件已移除，请刷新后重试。');
  return client.workspaceGet(DRIVE_API + 'text/' + file.id);
}
export async function saveDriveFile(context: common.UIAbilityContext, client: CloudClient, file: DriveItem,
    active: () => boolean): Promise<boolean> {
  if (!isDriveId(file.id) || !isDriveName(file.name) || file.trash) throw new LedgerError('原件已移除，请刷新后重试。');
  if (file.size > DRIVE_LIMIT) throw new LedgerError('手机端单个文件支持 24 MB 以内。');
  const document = new picker.DocumentViewPicker(context);
  const uris = await document.save({newFileNames:[file.name]});
  if (!uris.length || !active()) return false;
  const bytes = await client.workspaceDownload(DRIVE_API + 'file/' + file.id + '?download=1');
  if (!active()) return false;
  if (bytes.byteLength !== file.size) throw new LedgerError('原件大小已变化，请刷新后重试。');
  const destination = fileIo.openSync(uris[0],fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC);
  try {
    let position = 0;
    while (position < bytes.byteLength) {
      const chunk = bytes.slice(position,Math.min(position + 1024 * 1024,bytes.byteLength));
      const written = fileIo.writeSync(destination.fd,chunk);
      if (written <= 0) throw new LedgerError('原件写入未完成。');
      position += written;
    }
  } finally { fileIo.closeSync(destination); }
  return true;
}
