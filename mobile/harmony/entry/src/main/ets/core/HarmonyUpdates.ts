import { DataRecord, LedgerError } from './LedgerCore';

export const HARMONY_RELEASE_STATUS = '/ledger/api/updates/harmony/status';
const HARMONY_RELEASE_DOWNLOAD = '/ledger/api/updates/harmony/download';
export const HARMONY_DOWNLOAD_WINDOW = 8 * 1024 * 1024;
const HARMONY_PACKAGE_LIMIT = 512 * 1024 * 1024;
const RELEASE_ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const RELEASE_VERSION = /^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})$/;

export interface HarmonyRelease {
  id: string;
  version: string;
  notes: string;
  name: string;
  sha256: string;
  url: string;
  size: number;
}

export interface HarmonyReleaseStatus {
  connected: boolean;
  trusted: boolean;
  origin: string;
  fingerprint: string;
  latest?: HarmonyRelease;
}

export function isHarmonyVersion(value: string): boolean {
  return RELEASE_VERSION.test(value);
}

export function isAppGalleryRelease(value: string): boolean {
  return /^https:\/\/appgallery\.huawei\.com\/(?:#\/)?app\/C\d{5,20}\/?$/.test(value);
}

function newerRelease(candidate: string, previous: string): boolean {
  const first: string[] = candidate.split('.');
  const second: string[] = previous.split('.');
  for (let index = 0; index < 3; index++) {
    const difference = Number(first[index]) - Number(second[index]);
    if (difference !== 0) return difference > 0;
  }
  return false;
}

function readHarmonyRelease(row: DataRecord): HarmonyRelease {
  const id = row['id'];
  const version = row['version'];
  const notes = row['notes'];
  const name = row['name'];
  const sha256 = row['sha256'];
  const url = row['url'];
  const size = row['size'];
  if (typeof id !== 'string' || !RELEASE_ID.test(id) || typeof version !== 'string' || !isHarmonyVersion(version) ||
      typeof notes !== 'string' || !notes.trim() || notes.length > 850 ||
      typeof name !== 'string' || typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256) ||
      typeof url !== 'string' || typeof size !== 'number' || !Number.isSafeInteger(size)) {
    throw new LedgerError('鸿蒙发布信息不完整，请联系工作室管理员。');
  }
  if (url) {
    if (size !== 0 || !isAppGalleryRelease(url)) throw new LedgerError('发布入口需要使用官方 AppGallery 应用地址。');
  } else if (size < 1 || size > HARMONY_PACKAGE_LIMIT || !/^Baice-harmony-[\d.]+\.(hap|app)$/.test(name) ||
      !name.startsWith('Baice-harmony-' + version + '.')) {
    throw new LedgerError('鸿蒙安装包名称或大小不符合要求。');
  }
  return { id, version, notes, name, sha256, url, size };
}

export function readHarmonyReleaseStatus(value: DataRecord, installed: string): HarmonyReleaseStatus {
  if (!isHarmonyVersion(installed) || typeof value['connected'] !== 'boolean' || typeof value['trusted'] !== 'boolean') {
    throw new LedgerError('无法核对当前安装版本或柏应发布状态。');
  }
  const connected = value['connected'] === true;
  const trusted = connected && value['trusted'] === true;
  const origin = value['origin'];
  const fingerprint = value['fingerprint'];
  const status: HarmonyReleaseStatus = { connected, trusted, origin: '', fingerprint: '' };
  if (!connected) return status;
  if (typeof origin !== 'string' || !origin || origin.length > 270 ||
      typeof fingerprint !== 'string' || !/^[A-F0-9]{64}$/.test(fingerprint) || !Array.isArray(value['items'])) {
    throw new LedgerError('无法核对柏应发布源，请联系工作室管理员。');
  }
  status.origin = origin;
  status.fingerprint = fingerprint;
  if (!trusted) return status;
  for (const entry of value['items'] as DataRecord[]) {
    if (!entry || typeof entry !== 'object' || entry['platform'] !== 'harmony') continue;
    const item = readHarmonyRelease(entry);
    const current = status.latest?.version || installed;
    if (newerRelease(item.version, current)) status.latest = item;
  }
  return status;
}

export function harmonyDownloadPath(item: HarmonyRelease, offset: number): string {
  if (item.url || !RELEASE_ID.test(item.id) || !Number.isSafeInteger(offset) || offset < 0 ||
      offset >= item.size || offset % HARMONY_DOWNLOAD_WINDOW !== 0) throw new LedgerError('无效的鸿蒙安装包下载位置。');
  return HARMONY_RELEASE_DOWNLOAD + '?id=' + item.id + '&offset=' + offset.toString();
}

export function sameHarmonyRelease(expected: HarmonyRelease, actual: HarmonyRelease | undefined): boolean {
  return !!actual && actual.id === expected.id && actual.version === expected.version && actual.size === expected.size &&
    actual.sha256 === expected.sha256 && actual.name === expected.name && actual.url === expected.url;
}
