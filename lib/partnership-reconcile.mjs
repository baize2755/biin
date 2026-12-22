// Local-only reconciliation. Never match another studio's vendor bill by amount or
// name, infer a deductible VAT share, or write a journal entry from a network event.
export const partnershipCostTypes = [
  'expense_bank', 'employee_expense', 'vendor_bank', 'vendor_ap', 'settle_prepay', 'producer_expense'
];
const text = value => String(value ?? '').trim();
function toCents(value) {
  const raw = text(value);
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(raw)) return null;
  const [yuan, fraction = ''] = raw.split('.');
  return Number(yuan) * 100 + Number(fraction.padEnd(2, '0'));
}

function ledgerIndex(records) {
  const projects = new Set(), entries = new Map(), receipts = new Map();
  for (const record of records) {
    if (record.kind === 'project') projects.add(record.id);
    if (record.kind === 'entry') entries.set(record.id, record);
    if (record.kind !== 'projectReimbursement' || record.status === 'draft') continue;
    for (const line of record.lines || []) {
      if (line.entryId) receipts.set(line.entryId, {...line, projectId: record.projectId});
    }
  }
  return {projects, entries, receipts};
}

function match(index, projectId, expense) {
  if (!text(expense.ref).startsWith('entry-')) return {issue: '', entry: null};
  if (!projectId || !index.projects.has(projectId)) return {issue: '关联项目不存在', entry: null};
  const entry = index.entries.get(text(expense.ref).slice(6));
  if (!entry || !entry.id || entry.projectId !== projectId || !partnershipCostTypes.includes(entry.type))
    return {issue: '找不到本项目的关联费用流水', entry: null};
  const amount = toCents(entry.amount);
  if (!amount || amount !== expense.amountCents) return {issue: '流水金额与分摊总额不一致', entry};
  return {issue: '', entry};
}

// Explicit links are binding. An unlinked, manually entered shared cost still needs
// local review, but it cannot fabricate a link to a different project or entry.
export function assertPartnershipExpense(records, projectId, expense) {
  if (!text(expense.ref).startsWith('entry-')) return;
  const {issue} = match(ledgerIndex(records), projectId, expense);
  if (issue) throw Object.assign(new Error(issue + '，请先在合伙对账中核实。'), {status: 409});
}

function checkExpense(index, item, expense, owner) {
  const notes = [];
  const mine = expense.parts.find(part => part.code === item.my.code);
  if (!mine || !Number.isSafeInteger(mine.amountCents) || mine.amountCents < 0 ||
      !['verified', 'due', 'paid'].includes(mine.state)) throw new Error('请刷新合伙付款记录。');
  const row = {
    id: expense.id, ...(expense.financeId?{managed:true}:{}), title: expense.title, gross: expense.amountCents, tax: expense.taxCents,
    invoice: expense.invoice, mine: mine.amountCents, state: mine.state, notes,
    doc: '', date: '', invoiceNo: '', localGross: null, localTax: null
  };
  if (expense.invoice === 'pending') notes.push('共同费用待补票');
  if (!owner) return row;
  const {entry, issue} = match(index, item.projectId, expense);
  if (issue) notes.push(issue);
  if (!entry) {
    if (!issue && !expense.financeId) notes.push('未关联本地流水');
    if (expense.financeId) row.doc = '资金与收益 · 详见各方本账';
    return row;
  }
  const receipt = index.receipts.get(entry.id);
  const line = receipt?.projectId === item.projectId ? receipt : null;
  row.doc = text(entry.doc);
  row.date = text(entry.date);
  row.localGross = toCents(entry.amount);
  row.invoiceNo = text(line?.invoiceNumber) || text(entry.invoice);
  row.localTax = toCents(line?.invoiceTax) ?? toCents(entry.vat);
  if (entry.evidence === '待补' || (line && line.receiptStatus !== '已取得发票')) notes.push('本地凭证待补');
  if (expense.invoice === 'received' && !row.invoiceNo) notes.push('已标收票，缺本地票号');
  if (expense.invoice === 'none' && (row.invoiceNo || entry.deductible)) notes.push('请复核无需开票标记');
  if (row.localTax !== null && row.localTax !== row.tax) notes.push('票面税额有差异');
  if (row.localTax === null && (row.tax || entry.deductible)) notes.push('本地缺票面税额');
  return row;
}

function validate(item) {
  const {my, expenses} = item;
  if (typeof item.id !== 'string' || typeof item.title !== 'string' || !my ||
      typeof item.owner !== 'string' || typeof my.code !== 'string' ||
      ![my.bps, my.paidCents, my.dueCents, my.pendingCents, my.payoutCents, item.expenseCents]
        .every(c => Number.isSafeInteger(c) && c >= 0) || my.bps > 10000 ||
      !Number.isSafeInteger(my.profitCents) || !Number.isSafeInteger(my.expectedProfitCents) ||
      !Array.isArray(expenses) || expenses.some(e => typeof e.id !== 'string' || typeof e.title !== 'string' ||
        !Number.isSafeInteger(e.amountCents) || e.amountCents < 1 ||
        !Number.isSafeInteger(e.taxCents) || e.taxCents < 0 || e.taxCents > e.amountCents ||
        !['received','none','pending'].includes(e.invoice) || !Array.isArray(e.parts))) {
    throw new Error('请核对合伙服务版本。');
  }
}

export function partnershipReconciliation(records, items) {
  const index = ledgerIndex(records);
  return items.filter(item => ['active', 'settled'].includes(item.status)).map(item => {
    validate(item);
    const owner = item.owner === item.my.code;
    const rows = item.expenses.map(expense => checkExpense(index, item, expense, owner));
    const settled = item.status === 'settled', my = item.my;
    const gross = rows.reduce((sum, r) => sum + r.gross, 0);
    const funding = {due:0, paid:0, verified:0};
    for (const row of rows) funding[row.state] += row.mine;
    const funded = funding.due + funding.paid + funding.verified;
    if (gross !== item.expenseCents || funding.due !== my.dueCents ||
        funding.paid !== my.pendingCents || funding.verified !== my.paidCents ||
        (settled && (my.dueCents || my.pendingCents || my.payoutCents - my.paidCents !== my.profitCents)))
      throw new Error('清分明细与汇总存在差异，请重新核实。');
    return {
      id: item.id, title: item.title, owner, settled, rows, bps: my.bps, funded,
      due: my.dueCents, pending: my.pendingCents, paid: my.paidCents,
      expected: my.expectedProfitCents, payout: settled ? my.payoutCents : null,
      profit: settled ? my.profitCents : null,
      checks: rows.filter(row => row.notes.length).length
    };
  });
}
