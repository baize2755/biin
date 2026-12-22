import { DataRecord, LedgerError, text, validDate } from './LedgerCore';
import { amountText, checkedAmount, cloudCents, objectRecord, recordList, stringList } from './Collaboration';

export const JOINT_FINANCE_API = '/ledger/api/opc/finance';
export const FINANCE_STAGES: Record<string, string> = {
  'expense': '已垫付', 'prepay': '供应商预付', 'progress': '中期款', 'full': '全款'
};
export const FINANCE_INVOICES: Record<string, string> = {
  'pending': '待补票', 'received': '已收票', 'none': '无需开票'
};
export const FINANCE_STATES: Record<string, string> = {
  'pending': '待审批', 'approved': '已通过', 'returned': '已退回', 'rejected': '已拒绝'
};

export function financeBooks(response: DataRecord): DataRecord[] {
  const me = text(response, 'code');
  const books = recordList(response['books']);
  if (!/^[1-9]\d{5}$/.test(me) || !Array.isArray(response['books']) ||
    books.length !== (response['books'] as Object[]).length) {
    throw new LedgerError('资金资料不完整，请核对工作台与中台版本。');
  }
  for (const book of books) {
    const mine = objectRecord(book['my']);
    if (!text(book, 'id') || !text(book, 'owner') || text(mine, 'code') !== me ||
      !Number.isSafeInteger(book['version']) || !['partnership', 'order'].includes(text(book, 'kind')) ||
      !['active', 'settled'].includes(text(book, 'status')) ||
      !['lines', 'transfers', 'balances', 'postings'].every((name: string): boolean => Array.isArray(book[name]))) {
      throw new LedgerError('未确认资金范围或工作室身份，请刷新。');
    }
    for (const row of [mine].concat(recordList(book['balances']))) {
      if (!text(row, 'code') || (text(book, 'owner') !== me && text(row, 'code') !== me) ||
        !['dueCents', 'receiveCents', 'pendingCents'].every((key: string): boolean => cloudCents(row[key]) >= 0)) {
        throw new LedgerError('收付金额或参与人需要核对。');
      }
    }
  }
  return books;
}

export function jointBook(book: DataRecord): boolean {
  return text(book, 'kind') === 'partnership';
}

export function financeOwner(book: DataRecord): boolean {
  return !!text(book, 'owner') && text(book, 'owner') === text(objectRecord(book['my']), 'code');
}

export function canFinanceCall(book: DataRecord): boolean {
  return jointBook(book) && text(book, 'status') === 'active' && !!text(objectRecord(book['bank']), 'account') &&
    (financeOwner(book) || stringList(book['delegates']).includes(text(objectRecord(book['my']), 'code')));
}

export function canFinanceClaim(book: DataRecord): boolean {
  return text(book, 'status') === 'active' && (jointBook(book) || (!financeOwner(book) && cloudCents(book['limitCents']) > 0));
}

export function financeHeadline(book: DataRecord): string {
  if (!jointBook(book)) {
    return financeOwner(book) ? '约定委托费' : '约定服务费';
  }
  return text(book, 'status') === 'settled' ? '我的清分利润' : '我的预计利润';
}

export function headlineAmount(book: DataRecord): string {
  if (!jointBook(book)) {
    return amountText(book['revenueCents']);
  }
  return amountText(objectRecord(book['my'])[text(book, 'status') === 'settled' ? 'profitCents' : 'expectedProfitCents']);
}

// The owner's summary can contain both incoming and outgoing transfers.
// Only the counterparty row, in that party's own direction, determines a remittance.
export function payableRows(book: DataRecord): DataRecord[] {
  const owner = financeOwner(book);
  if (!owner && !text(objectRecord(book['bank']), 'account')) {
    return [];
  }
  return recordList(book['balances']).filter((row: DataRecord): boolean => {
    const code = text(row, 'code');
    return code !== text(book, 'owner') && cloudCents(row[owner ? 'receiveCents' : 'dueCents']) > 0 &&
      !recordList(book['transfers']).some((item: DataRecord): boolean => text(item, 'state') === 'pending' &&
        [text(item, 'from'), text(item, 'to')].includes(code));
  });
}

export function transferRequest(book: DataRecord, rowCode: string, receipt: string, amount: string = ''): DataRecord {
  const row = payableRows(book).find((item: DataRecord): boolean => text(item, 'code') === rowCode);
  if (!row || !receipt.trim() || receipt.trim().length > 80) {
    throw new LedgerError('请核对对方、应付净额及银行回单号。');
  }
  const cap = cloudCents(row[financeOwner(book) ? 'receiveCents' : 'dueCents']);
  const paid = amount === '' ? cap : checkedAmount(amount);
  if (!(paid > 0 && paid <= cap)) {
    throw new LedgerError('实付金额须大于零，且不得超过应付净额。');
  }
  return { action: 'pay', code: financeOwner(book) ? rowCode : text(book, 'owner'),
    amountCents: paid, ref: receipt.trim() };
}

function required(draft: DataRecord, key: string, label: string, limit: number): string {
  const value = text(draft, key).trim();
  if (!value || value.length > limit) {
    throw new LedgerError('请填写' + label + '，最多 ' + String(limit) + ' 字。');
  }
  return value;
}

export function financeSettings(book: DataRecord, draft: DataRecord, delegates: string[]): DataRecord {
  if (!financeOwner(book)) {
    throw new LedgerError('仅发起方可以调整规则。');
  }
  if (!jointBook(book)) {
    const cap = checkedAmount(text(draft, 'limit') || '0', true);
    return { action: 'settings', limitCents: cap, categories: cap > 0 ? required(draft, 'categories', '允许报销范围', 300) : '' };
  }
  const account = text(draft, 'account').replace(/\s/g, '');
  if (!/^[0-9]{8,32}$/.test(account)) {
    throw new LedgerError('请核对发起方的对公银行账号，保留前导零。');
  }
  const bank: DataRecord = { name: required(draft, 'name', '开户名称', 120),
    bank: required(draft, 'bank', '开户行', 120), account: account };
  return { action: 'settings', bank: bank, delegates: delegates };
}

export function invoiceFields(draft: DataRecord, amount: number): DataRecord {
  const state = text(draft, 'invoice');
  const tax = state === 'none' ? 0 : checkedAmount(text(draft, 'tax') || '0', true);
  if (!['pending', 'received', 'none'].includes(state) || tax > amount || (state === 'none' && tax > 0)) {
    throw new LedgerError('请核对票据状态与含税总额，税额只填已含部分。');
  }
  return { invoice: state, taxCents: tax, invoiceTitle: state === 'received' ? required(draft, 'invoiceTitle', '发票抬头', 120) : '' };
}

export function expenseRequest(book: DataRecord, draft: DataRecord, file: DataRecord): DataRecord {
  const kind = text(draft, 'kind');
  const stage = text(draft, 'stage');
  if (kind === 'call' ? !canFinanceCall(book) || !['prepay', 'progress', 'full'].includes(stage) :
    kind !== 'claim' || !canFinanceClaim(book) || stage !== 'expense') {
    throw new LedgerError('请核对付款授权、收款账户或报销额度。');
  }
  const amount = checkedAmount(text(draft, 'amount'));
  const request = invoiceFields(draft, amount);
  request['action'] = 'submit';
  request['kind'] = kind;
  request['stage'] = stage;
  request['amountCents'] = amount;
  request['title'] = required(draft, 'title', '费用名称', 100);
  request['reason'] = required(draft, 'reason', '付款用途', 500);
  request['supplier'] = required(draft, 'supplier', '供应商', 100);
  request['ref'] = required(draft, 'ref', '业务编号', 80);
  request['evidence'] = required(draft, 'evidence', '材料说明', 1000);
  if (text(file, 'name')) {
    request['file'] = file;
  }
  return request;
}

// Do not expand this allow-list to account, supplier, tax, receipt or attachment fields.
export function explainRequest(id: string, submission: DataRecord): DataRecord {
  return { action: 'explain', id: id, kind: submission['kind'], stage: submission['stage'],
    amountCents: submission['amountCents'], title: submission['title'], reason: submission['reason'] };
}

export function postingRequest(posting: DataRecord, draft: DataRecord): DataRecord {
  if (text(posting, 'state') !== 'ready' || !validDate(text(draft, 'date')) || !text(draft, 'contactId')) {
    throw new LedgerError('请核对记账状态、日期和往来方。');
  }
  return { action: 'post', postingId: text(posting, 'id'), date: text(draft, 'date'),
    contactId: text(draft, 'contactId'), entryId: text(draft, 'entryId'), confirmed: true };
}

export function financeFileName(name: string): string {
  if (!name || name.length > 120 || /[\\/:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(name) ||
    !/\.(?:pdf|png|jpe?g)$/i.test(name) || name.startsWith('.')) {
    throw new LedgerError('请选择文件名清晰的 PDF、PNG 或 JPG。');
  }
  return name;
}
