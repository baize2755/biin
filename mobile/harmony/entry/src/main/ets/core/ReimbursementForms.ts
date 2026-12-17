import { DataRecord, formatMoney, parseCents, text } from './LedgerCore';
import { copyRecord, recordArray } from './ContractForms';

export const REIMBURSEMENT_KIND: string = 'projectReimbursement';
export const ADVANCE_SETTLED: string = 'advance_settled';
export const REIMBURSEMENT_CATEGORIES: string[] = ['住宿','道具','交通','停车','餐饮','场地','器材','制片杂费','其他'];
export const VAT_REVIEW: string[] = ['待确认','可抵扣','不可抵扣'];
export const INCOME_TAX_REVIEW: string[] = ['待确认','可扣除','不可扣除'];
export const RECEIPT_STATES: string[] = ['待补票','已取得发票'];
export const MAX_LINES: number = 50;
export const MAX_LINE_FILES: number = 8;
export interface ReimbursementParams { id: string; }

export function blankExpense(id: string): DataRecord {
  return {'id':id,'date':'','category':'','purpose':'','merchant':'','amount':'','attachments':[],
    'receiptStatus':'待补票','invoiceNumber':'','invoiceTax':'','invoiceDate':'','vatReview':'待确认','incomeTaxReview':'待确认','taxNote':''};
}

export function expensePlaceholder(line: DataRecord): boolean {
  return !['date','category','purpose','merchant','amount','invoiceNumber','invoiceTax','invoiceDate'].some((key:string) => !!text(line,key)) &&
    text(line,'receiptStatus')==='待补票' && !recordArray(line,'attachments').length;
}

export function billTotal(bill: DataRecord): number {
  let total: number = 0;
  for (const line of recordArray(bill,'lines')) {
    try { total += parseCents(text(line,'amount'),true); } catch (_) {}
  }
  return total;
}

export function billAmount(bill: DataRecord): string { return '¥ ' + formatMoney(billTotal(bill)); }

export function billStatus(bill: DataRecord): string {
  const value = text(bill,'status');
  if (value===ADVANCE_SETTLED) return '已用备用金核销';
  return value === 'paid' ? '已还款' : value === 'approved' ? '待还款' : '草稿';
}

export function billIdForEntry(records: DataRecord[], entry: DataRecord): string {
  const linked = text(entry,'reimbursementId');
  if (linked) return linked;
  const id = text(entry,'id');
  if (!id) return '';
  const bill = records.find((item:DataRecord) => text(item,'kind')===REIMBURSEMENT_KIND && !!item['payment'] && text(item['payment'] as DataRecord,'entryId')===id);
  return bill ? text(bill,'id') : '';
}

export function applyVoucher(line: DataRecord, reply: DataRecord, supplement: boolean = false): DataRecord {
  const row=copyRecord(line);
  const fields=reply['fields'] as DataRecord;
  if (!fields) return row;
  const invoice=text(reply,'use')==='invoice';
  const keys: string[]=supplement?[]:['amount','category','purpose','merchant','date'];
  if (invoice) keys.push('invoiceNumber','invoiceDate','invoiceTax');
  for (const key of keys) {
    const value=text(fields,key);
    if (value && !text(row,key)) row[key]=value;
  }
  if (invoice && !supplement && text(row,'invoiceNumber')) row['receiptStatus']='已取得发票';
  return row;
}

export function expenseReview(line: DataRecord): string {
  const missing: string[]=[];
  if(!text(line,'amount')) missing.push('金额');
  if(!text(line,'date')) missing.push('日期');
  if(!text(line,'category')) missing.push('类别');
  if(!text(line,'merchant')) missing.push('商家');
  if(!text(line,'purpose')) missing.push('用途');
  return missing.length?'待补'+missing.join('、'):[text(line,'date'),text(line,'purpose')].filter((v:string)=>!!v).join(' · ');
}

export function draftTotalLabel(bill:DataRecord):string{
  const lines=recordArray(bill,'lines').filter((line:DataRecord)=>!expensePlaceholder(line));
  const missing=lines.filter((line:DataRecord)=>!text(line,'amount')).length;
  return lines.length+' 条 · '+(missing?'已填小计 ':'合计 ')+billAmount(bill)+(missing?' · '+missing+' 条待填金额':'');
}
