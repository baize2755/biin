import { DataRecord, text } from './LedgerCore';
import { recordArray } from './ContractForms';

export const DRIVE_LIMIT: number = 24 * 1024 * 1024;
export const DRIVE_VOUCHER_LIMIT: number = 8 * 1024 * 1024;
const BUSINESS_TYPES: string[] = ['jpg','jpeg','png','webp','pdf','doc','docx','xlsx','txt','md','csv'];
const VOUCHER_TYPES: string[] = ['jpg','jpeg','png','webp','pdf'];
export const DRIVE_UPLOAD_FILTER: string = '常用资料|.jpg,.jpeg,.png,.webp,.gif,.avif,.mp4,.mov,.webm,.m4v,.mp3,.wav,.m4a,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.md,.csv,.srt,.zip,.psd,.tif,.tiff,.ai';

export interface DriveItem {
  id: string;
  name: string;
  originalName: string;
  tags: string[];
  mime: string;
  size: number;
  at: string;
  folderId: string;
  projectId: string;
  internal: boolean;
  legacy: boolean;
  trash: boolean;
}
export interface DriveFolder { id: string; name: string; }
export interface DriveShare { id: string; fileId: string; expiresAt: string; revoked: string; }
interface DriveProjectFile { projectId: string; fileId: string; }
export interface DriveState {
  origin: string;
  files: DriveItem[];
  folders: DriveFolder[];
  projects: DriveFolder[];
  projectFiles: DriveProjectFile[];
  shares: DriveShare[];
}

export function isDriveId(id: string): boolean { return /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id); }
export function isDriveName(name: string): boolean {
  return !!name && name.length <= 180 && !/[\\/\u0000-\u001f\u007f]/.test(name) && name !== '.' && name !== '..';
}
export function driveExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}
export function driveFileLabel(file: DriveItem): string {
  const size = file.size >= 1024 * 1024 ? (file.size / (1024 * 1024)).toFixed(1) + ' MB' :
    (file.size / 1024).toFixed(1) + ' KB';
  return size + (file.internal ? ' · 仅内部' : '') + (file.at ? ' · ' + file.at.slice(0,10) : '');
}
export function driveGrant(permissionKey: string): boolean {
  try {
    const grants = JSON.parse(permissionKey) as string[][];
    return Array.isArray(grants) && Array.isArray(grants[0]) && Array.isArray(grants[1]) &&
      grants[0].includes('admin') && ['accounts.manage','settings.manage','finance.read','procurement.approve']
        .every((permission: string) => grants[1].includes(permission));
  } catch (_) { return false; }
}
function driveFolders(rows: DataRecord[]): DriveFolder[] {
  return rows.map((row: DataRecord): DriveFolder => ({id:text(row,'id'),name:text(row,'name')}))
    .filter((folder: DriveFolder): boolean => !!folder.id && !!folder.name);
}
export function driveState(data: DataRecord = {}): DriveState {
  const files = recordArray(data,'files').map((row: DataRecord): DriveItem => ({
    id:text(row,'id'), name:text(row,'name'), originalName:text(row,'originalName'),
    tags:Array.isArray(row['autoTags']) ? (row['autoTags'] as string[]).filter((tag: string): boolean => typeof tag === 'string') : [],
    mime:text(row,'mime'), size:Number(row['size']), at:text(row,'at'),
    folderId:text(row,'folderId'), projectId:text(row,'projectId'), internal:row['private'] === true,
    legacy:row['legacy'] === true, trash:row['trash'] === true
  })).filter((item: DriveItem): boolean => isDriveId(item.id) && isDriveName(item.name) &&
    Number.isSafeInteger(item.size) && item.size > 0);
  const shares = recordArray(data,'shares').map((row: DataRecord): DriveShare => ({
    id:text(row,'id'),fileId:text(row,'fileId'),expiresAt:text(row,'expiresAt'),revoked:text(row,'revoked')
  })).filter((share: DriveShare): boolean => isDriveId(share.id) && isDriveId(share.fileId));
  const projectFiles = recordArray(data,'links').concat(recordArray(data,'briefs'))
    .map((row: DataRecord): DriveProjectFile => ({projectId:text(row,'projectId'),fileId:text(row,'fileId')}));
  return {origin:text(data,'origin'),files:files,folders:driveFolders(recordArray(data,'folders')),projects:driveFolders(recordArray(data,'projectFolders')),
    projectFiles:projectFiles,shares:shares};
}
export function pickerAccepts(file: DriveItem, voucherOnly: boolean, adopt: boolean, publicOnly: boolean,
    voucherLimit: number = DRIVE_VOUCHER_LIMIT): boolean {
  if (file.trash || (publicOnly && file.internal)) return false;
  const extension = driveExtension(file.name);
  if (voucherOnly) return file.size <= Math.min(DRIVE_LIMIT,voucherLimit) && VOUCHER_TYPES.includes(extension) &&
    ['application/pdf','image/jpeg','image/png','image/webp'].includes(file.mime);
  return !adopt || (file.size <= DRIVE_LIMIT && BUSINESS_TYPES.includes(extension));
}
export function activeDriveShares(shares: DriveShare[], now: number): DriveShare[] {
  return shares.filter((share: DriveShare): boolean => !share.revoked && Date.parse(share.expiresAt) > now);
}
export function filterDrive(state: DriveState, filter: string, folderId: string, projectId: string, query: string): DriveItem[] {
  const keyword = query.trim().toLowerCase();
  const shared = new Set<string>(activeDriveShares(state.shares,Date.now()).map((share: DriveShare): string => share.fileId));
  const projectFiles = new Set<string>(state.projectFiles
    .filter((row: DriveProjectFile): boolean => row.projectId === projectId)
    .map((row: DriveProjectFile): string => row.fileId));
  return state.files.filter((file: DriveItem): boolean => file.trash === (filter === 'trash') &&
    (filter !== 'internal' || file.internal) && (filter !== 'shared' || shared.has(file.id)) &&
    (!folderId || file.folderId === folderId) && (!projectId || file.projectId === projectId || projectFiles.has(file.id)) &&
    (!keyword || [file.name,file.originalName].concat(file.tags).some((value: string): boolean => value.toLowerCase().includes(keyword))));
}
export function sameDriveItem(a: DriveItem, b: DriveItem): boolean {
  return a.id === b.id && a.name === b.name && a.size === b.size && a.mime === b.mime &&
    a.internal === b.internal && a.trash === b.trash;
}
