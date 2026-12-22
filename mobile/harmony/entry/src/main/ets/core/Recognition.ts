import { DataRecord, text, validDate, parseCents, rateNumber } from './LedgerCore';
import { ENTRY_TYPES, EntryType } from './BusinessCatalog';

export interface RecognitionMerge { values: Record<string, string>; applied: string[]; conflicts: string[]; warnings: string[]; }
export const RECOGNITION_FIELDS: string[] = ['date', 'amount', 'vat', 'rate', 'invoice', 'memo'];
export const RECOGNITION_LABELS: Record<string, string> = { 'date': '业务日期', 'amount': '金额', 'vat': '票面税额', 'rate': '税率', 'invoice': '发票号码', 'memo': '摘要' };

export function recognitionForEntry(result: DataRecord, typeKey: string): DataRecord {
  const projected: DataRecord = JSON.parse(JSON.stringify(result)) as DataRecord;
  const type: EntryType | undefined = ENTRY_TYPES.find((item: EntryType) => item.key === typeKey);
  const review: string[] = Array.isArray(projected['needs_review']) ? (projected['needs_review'] as string[]).slice() : [];
  const warnings: string[] = Array.isArray(projected['warnings']) ? (projected['warnings'] as string[]).slice() : [];
  if (!type) {
    projected['amount'] = ''; review.push('amount');
    warnings.push('先选择业务场景，再核对采用金额；尚未把票面总额写入业务金额。');
  } else if (type.mode === 'tax') {
    const vat: string = text(projected, 'vat');
    projected['amount'] = '';
    if (!review.includes('vat') && vat) {
      try { parseCents(vat); projected['amount'] = vat; }
      catch (_) { review.push('amount'); }
    } else { review.push('amount'); }
    // A total-amount confidence flag does not govern a tax-amount candidate.
    if (projected['amount']) projected['needs_review'] = review.filter((key: string) => key !== 'amount');
    warnings.push('当前为税额业务，业务金额按本次税额核对，不采用整票价税合计。');
  }
  if (!projected['amount'] || !type || type.mode !== 'tax') projected['needs_review'] = review;
  projected['warnings'] = warnings;
  return projected;
}

export function recognizedDocuments(result: DataRecord): DataRecord[] {
  return Array.isArray(result['documents']) ? result['documents'] as DataRecord[] : [];
}
export function selectRecognizedDocument(result: DataRecord, index: number): DataRecord {
  const docs: DataRecord[] = recognizedDocuments(result);
  if (!Number.isInteger(index) || index < 0 || index >= docs.length) throw new Error('请选择有效的票据');
  const doc: DataRecord = docs[index];
  const output: DataRecord = {};
  const currency: string = ['CNY', 'RMB', '人民币'].includes(text(doc, 'currency')) ? 'CNY' : text(doc, 'currency');
  const kind: string = text(doc, 'kind');
  const red: boolean = doc['redInvoice'] === true || Number(doc['totalAmount']) < 0 || Number(doc['netAmount']) < 0 || Number(doc['taxAmount']) < 0;
  output['currency'] = currency; output['document_type'] = kind; output['red_invoice'] = red;
  output['multiple_documents'] = false;
  output['auto_fill_allowed'] = currency === 'CNY' && !red && doc['inconsistent'] !== true && ['invoice', 'receipt'].includes(kind);
  const mapping: Record<string, string> = { 'date': kind === 'receipt' ? 'paymentDate' : 'issueDate', 'amount': 'totalAmount', 'vat': 'taxAmount', 'rate': 'taxRate', 'invoice': 'invoiceNumber', 'memo': 'summary' };
  const confidence: DataRecord = doc['confidence'] ? doc['confidence'] as DataRecord : {};
  const review: string[] = [];
  for (const key of RECOGNITION_FIELDS) {
    const source: string = mapping[key];
    const raw: string = text(doc, source);
    output[key] = (kind !== 'invoice' && (key === 'vat' || key === 'rate')) ? '' : raw;
    if (!output[key] || Number((key === 'date' ? confidence['date'] : confidence[source]) || confidence[source] || 0) < 0.8) review.push(key);
  }
  for (const party of ['seller', 'buyer', 'payer', 'payee']) {
    const details: DataRecord = doc[party] ? doc[party] as DataRecord : {};
    output[party] = text(details, 'name'); output[party + '_details'] = details;
  }
  output['needs_review'] = review;
  output['warnings'] = Array.isArray(doc['warnings']) ? doc['warnings'] as string[] : [];
  output['attachment_id'] = result['attachment_id'] || '';
  output['documents'] = [doc];
  return output;
}
export function receiptCounterparty(result: DataRecord, typeKey: string): DataRecord {
  const type: EntryType | undefined = ENTRY_TYPES.find((item: EntryType) => item.key === typeKey);
  if (!type) return {};
  let role: string = type.mode === 'sale' || type.group === '客户收入' ? 'buyer' : type.mode === 'cost' ? 'seller' : '';
  if (['deduct_vat', 'transfer_vat'].includes(typeKey)) role = 'seller';
  if (['advance_vat', 'defer_vat'].includes(typeKey)) role = 'buyer';
  if (text(result, 'document_type') === 'receipt') {
    role = ['sale_bank', 'receive_ar', 'receive_advance', 'bank_interest', 'capital', 'owner_loan', 'refund_vendor', 'producer_return', 'social_repay'].includes(typeKey) ? 'payer' : 'payee';
  }
  if (!role) return {};
  let details: DataRecord = result[role + '_details'] ? result[role + '_details'] as DataRecord : {};
  const docs: DataRecord[] = recognizedDocuments(result);
  if (!text(details, 'name') && docs.length === 1 && docs[0][role]) details = docs[0][role] as DataRecord;
  const party: DataRecord = JSON.parse(JSON.stringify(details)) as DataRecord;
  if (!text(party, 'name')) party['name'] = text(result, role);
  return party;
}
export function matchReceiptContact(result: DataRecord, typeKey: string, records: DataRecord[]): string {
  const party: DataRecord = receiptCounterparty(result, typeKey);
  const taxId: string = text(party, 'taxId').replace(/\s/g, '').toUpperCase();
  const name: string = text(party, 'name').trim();
  const contacts: DataRecord[] = records.filter((record: DataRecord) => text(record, 'kind') === 'contact');
  if (taxId) {
    const matches: DataRecord[] = contacts.filter((record: DataRecord) => text(record, 'taxId').replace(/\s/g, '').toUpperCase() === taxId);
    if (matches.length === 1) return text(matches[0], 'id');
    if (matches.length > 1) return '';
  }
  const named: DataRecord[] = contacts.filter((record: DataRecord) => !!name && text(record, 'name').trim() === name);
  if (named.length !== 1) return '';
  const existingTax: string = text(named[0], 'taxId').replace(/\s/g, '').toUpperCase();
  return taxId && existingTax && taxId !== existingTax ? '' : text(named[0], 'id');
}
export function undoRecognition(current: Record<string, string>, before: Record<string, string>, applied: Record<string, string>, dirty: string[]): Record<string, string> {
  const values: Record<string, string> = JSON.parse(JSON.stringify(current)) as Record<string, string>;
  for (const key of Object.keys(applied)) {
    if (!dirty.includes(key) && values[key] === applied[key]) values[key] = before[key] || '';
  }
  return values;
}
// Extracted text is untrusted data. Never infer a posting type, deductible status or project.
export function mergeRecognition(current: Record<string, string>, result: DataRecord, dirty: string[]): RecognitionMerge {
  const values: Record<string, string> = JSON.parse(JSON.stringify(current)) as Record<string, string>;
  const applied: string[] = []; const conflicts: string[] = [];
  const warnings = Array.isArray(result['warnings']) ? (result['warnings'] as string[]).slice() : [];
  if (result['auto_fill_allowed'] !== true || result['multiple_documents'] === true || result['red_invoice'] === true || text(result, 'currency') !== 'CNY') {
    warnings.push('多份票据、红字或外币凭证请在完整工作台分别核对，未自动填入');
    return { values: values, applied: applied, conflicts: conflicts, warnings: warnings };
  }
  const review = Array.isArray(result['needs_review']) ? result['needs_review'] as string[] : [];
  for (const key of ['date', 'amount', 'vat', 'rate', 'invoice', 'memo']) {
    const value = text(result, key).trim(); if (!value || review.includes(key)) continue;
    let valid = true;
    try {
      if (key === 'date') valid = validDate(value);
      if (key === 'amount') parseCents(value);
      if (key === 'vat') parseCents(value, true);
      if (key === 'rate') rateNumber(value);
      if (key === 'invoice') valid = /^\d{8,30}$/.test(value);
    } catch (_) { valid = false; }
    if (!valid) continue;
    if (dirty.includes(key) || (values[key] && key !== 'date' && values[key] !== value)) { if (values[key] !== value) conflicts.push(key); continue; }
    values[key] = value; applied.push(key);
  }
  if (review.length) warnings.push('待核对字段：' + review.join('、'));
  if (conflicts.length) warnings.push('已有填写内容已保留，冲突字段：' + conflicts.join('、'));
  return { values: values, applied: applied, conflicts: conflicts, warnings: warnings };
}
