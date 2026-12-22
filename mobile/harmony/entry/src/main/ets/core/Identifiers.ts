import { DataRecord, text, localDate, LedgerError } from './LedgerCore';

export function generatedIdentifier(kind: string, id: string, day: string = localDate()): string {
  if (!/^[\w-]{1,100}$/.test(id)) throw new LedgerError('记录编号无效');
  const prefix = kind === 'project' ? 'XM' : kind === 'contract' ? 'HT' : 'HM';
  // Full UUID entropy; the code is created once, independently of business date.
  return prefix + '-' + day.replace(/-/g, '') + '-' + id.replace(/-/g, '').toUpperCase();
}

export function immutableIdentifier(original: DataRecord, field: string, value: string): string {
  const old = text(original, field);
  return old || value.trim();
}
