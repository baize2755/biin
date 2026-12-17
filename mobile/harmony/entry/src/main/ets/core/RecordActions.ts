import { DataRecord, Draft, LedgerError, canonical, text } from './LedgerCore';

export function requireUnchanged(record: DataRecord, current: DataRecord | undefined): void {
  if (!current) throw new LedgerError('记录已不存在，请刷新后核对', 409);
  if (canonical(record) !== canonical(current)) throw new LedgerError('记录已在其他终端修改，请关闭后刷新再删除', 409);
}

export function deletionBlocker(record: DataRecord, records: DataRecord[], drafts: Draft[]): string {
  const id = text(record, 'id'); const kind = text(record, 'kind');
  if (!['entry', 'project', 'contractTemplate', 'contractEvent'].includes(kind)) return '此记录不支持在这里删除';
  if (kind === 'contractEvent' && !['invoice', 'payment', 'note'].includes(text(record, 'eventType'))) return '合同版本与签署原件只新增，不允许覆盖或删除';
  if (kind === 'contractTemplate' && records.some((r: DataRecord) => (text(r, 'kind') === 'contract' && text(r, 'templateId') === id) || (text(r, 'kind') === 'contractEvent' && text(r, 'eventType') === 'version' && (text(r, 'templateId') === id || (!text(r, 'templateId') && !!text(record, 'sha256') && text(r, 'templateHash') === text(record, 'sha256')))))) return '模板已被合同或历史版本使用，请改为归档';
  for (const draft of drafts) {
    let candidate: DataRecord;
    try { candidate = JSON.parse(draft.recordJSON) as DataRecord; } catch (_) { return '存在待处理草稿，请先同步并核对'; }
    if (draft.id === id || text(candidate, 'projectId') === id || text(candidate, 'entryId') === id ||
      text(candidate, 'invoiceEntryId') === id || text(candidate, 'purchaseId') === id || text(candidate, 'contractId') === id || text(candidate, 'templateId') === id) return '本记录有待同步草稿或引用，请先到“我的”处理';
  }
  for (const other of records) {
    if (text(other, 'id') === id) continue;
    if (kind === 'project' && text(other, 'projectId') === id) return '项目仍关联流水、合同或其他业务，请先处理关联记录';
    if (kind === 'entry' && ['entryId', 'invoiceEntryId', 'purchaseId'].some((key: string) => text(other, key) === id)) return '流水已关联合同收付款、发票或资产，请先解除关联';
  }
  return '';
}
