import { DataRecord, LedgerError, parseCents, text } from './LedgerCore';
import { amountText, checkedAmount, cloudCents, objectRecord, recordList, updateRecord } from './Collaboration';

export const AGREEMENTS_API = '/ledger/api/opc/partnerships';
export const ASSESSMENT_API = '/ledger/api/opc/assessment';
export const BUDGET_API = '/ledger/api/opc/budget';
export const SHARE_RISK = '按项目份额共担开支和亏损，预计利润可能为负。份额只适用于本项目，不涉及公司股权。';

function overviewLines(value: string): string[] {
  const lines = value.split('\n').map((row: string): string => row.trim()).filter((row: string): boolean => row.length > 0);
  if (lines.length > 12 || lines.some((row: string) => row.length > 250)) {
    throw new LedgerError('每类最多填写 12 行，每行不超过 250 字。');
  }
  return lines;
}

export function overviewRequest(projectId: string, version: number, fields: DataRecord): DataRecord {
  if (!projectId || !Number.isSafeInteger(version) || version < 1) {
    throw new LedgerError('请先读取项目总览。');
  }
  const summary = text(fields, 'summary').trim();
  if (!summary || summary.length > 1500) {
    throw new LedgerError('请填写项目思路，最多 1500 字。');
  }
  const overview: DataRecord = { summary: summary, roles: overviewLines(text(fields, 'roles')),
    steps: overviewLines(text(fields, 'steps')), risks: overviewLines(text(fields, 'risks')) };
  return { action: 'edit', projectId: projectId, version: version, overview: overview };
}

export function percent(bps: number): string {
  if (!Number.isInteger(bps) || bps < 0 || bps > 10000) return '待核对';
  return String(bps / 100) + '%';
}

export function projectAmounts(row: DataRecord): DataRecord {
  return { projectId: text(row, 'id'), title: text(row, 'name'), revenue: text(row, 'contract'),
    budget: text(row, 'budget'), brief: '', poolBps: 2000 };
}

export function starterStages(): DataRecord[] {
  const stages: DataRecord[] = [{ name: '前期', bps: 2000 }, { name: '制作', bps: 5000 }, { name: '后期', bps: 3000 }];
  return stages;
}

// Deterministic largest remainder allocation for editable cost categories.
export function splitWeights(total: number, weights: number[]): number[] {
  if (!Number.isSafeInteger(total) || total < 0 || total > 100000000000 || !weights.length ||
      weights.some((value: number) => !Number.isInteger(value) || value < 0 || value > 10000)) {
    throw new LedgerError('请核对预算与分项比例。');
  }
  const sum = weights.reduce((acc: number, value: number): number => acc + value, 0);
  const denominator = sum || weights.length;
  const numerators = weights.map((value: number): number => (sum ? value : 1) * total);
  const result = numerators.map((value: number): number => Math.floor(value / denominator));
  const order = weights.map((_value: number, index: number): number => index);
  order.sort((left: number, right: number): number =>
    (numerators[right] % denominator) - (numerators[left] % denominator) || left - right);
  const rest = total - result.reduce((acc: number, value: number): number => acc + value, 0);
  for (let index = 0; index < rest; index++) {
    result[order[index]]++;
  }
  return result;
}

export function changeStage(rows: DataRecord[], index: number, bps: number): DataRecord[] {
  if (!rows.length || !Number.isInteger(bps) || bps < 0 || bps > 10000 || index < -1 || index >= rows.length || rows.length > 12) {
    throw new LedgerError('请核对预算比例。');
  }
  if (rows.length === 1) return [updateRecord(rows[0], 'bps', 10000)];
  const other = rows.filter((_row: DataRecord, position: number): boolean => position !== index);
  const chosen = Math.max(1, Math.min(10000 - other.length, bps));
  const residual = index < 0 ? 10000 : 10000 - chosen;
  const allocation = splitWeights(residual - other.length, other.map((row: DataRecord): number =>
    Math.max(0, Number(row['bps']) - 1))).map((value: number): number => value + 1);
  if (index >= 0) allocation.splice(index, 0, chosen);
  return rows.map((row: DataRecord, position: number): DataRecord => updateRecord(row, 'bps', allocation[position]));
}

export function stageAmounts(total: string, stages: DataRecord[]): string[] {
  try {
    const values = splitWeights(checkedAmount(total), stages.map((row: DataRecord): number => Number(row['bps'])));
    return values.map((value: number): string => amountText(value));
  } catch (_) {
    return stages.map((): string => '待核对');
  }
}

export function checkedStages(rows: DataRecord[]): DataRecord[] {
  if (!rows.length || rows.length > 12) throw new LedgerError('请保留 1 至 12 项预算。');
  const seen: string[] = [];
  let total = 0;
  const clean: DataRecord[] = [];
  for (const row of rows) {
    const name = text(row, 'name').trim();
    const bps = cloudCents(row['bps']);
    if (!name || name.length > 24 || seen.includes(name) || !Number.isInteger(bps) || bps < 1 || bps > 10000) {
      throw new LedgerError('请核对每项费用的名称和占比，名称不可重复，最多 24 字。');
    }
    seen.push(name);
    total += bps;
    const part: DataRecord = { name: name, bps: bps };
    clean.push(part);
  }
  if (total !== 10000) throw new LedgerError('费用占比合计应为 100%。');
  return clean;
}

export function budgetRequest(draft: DataRecord): DataRecord {
  if (!text(draft, 'projectId')) throw new LedgerError('请先选择已立项的项目。');
  return { projectId: text(draft, 'projectId'), brief: text(draft, 'brief').trim(),
    revenueCents: checkedAmount(text(draft, 'revenue'), true),
    budgetCents: checkedAmount(text(draft, 'budget') || '0', true), confirmed: true };
}

export function profitPreview(draft: DataRecord, bps: number): string {
  try {
    const revenue = checkedAmount(text(draft, 'revenue'), true);
    const cost = checkedAmount(text(draft, 'budget'));
    return amountText(Math.round((revenue - cost) * bps / 10000));
  } catch (_) {
    return '待核对';
  }
}

export function invitationRequest(draft: DataRecord, stages: DataRecord[], invitees: string[], me: string): DataRecord {
  const title = text(draft, 'title').trim();
  const pool = cloudCents(draft['poolBps']);
  const proposal = budgetRequest(draft);
  if (!title || title.length > 120 || !proposal['budgetCents']) throw new LedgerError('请填写共享项目名和大于 0 的预算。');
  if (!Number.isInteger(pool) || pool < 1 || pool > 10000) throw new LedgerError('开放比例应在 0.01% 到 100% 之间。');
  if (!me || !invitees.length || invitees.length > 20 || invitees.some((code: string, index: number) =>
    !/^[1-9]\d{5}$/.test(code) || code === me || invitees.indexOf(code) !== index)) {
    throw new LedgerError('请按先后顺序选择 1 至 20 家不同的伙伴。');
  }
  return { action: 'create', projectId: proposal['projectId'], title: title, invitees: invitees.slice(),
    poolBps: pool, budgetCents: proposal['budgetCents'], revenueCents: proposal['revenueCents'],
    stages: checkedStages(stages), riskAccepted: true };
}

export function claimRequest(row: DataRecord, me: string, bps: number): DataRecord {
  const remaining = cloudCents(row['remainingBps']);
  if (!me || text(row, 'current') !== me || text(row, 'status') !== 'inviting' ||
    !Number.isInteger(remaining) || remaining > 10000 || !Number.isInteger(bps) || bps < 1 || bps > remaining) {
    throw new LedgerError('当前顺序或认领比例已变化，请刷新后核对。');
  }
  return { action: 'claim', bps: bps, riskAccepted: true };
}

export function costRequest(draft: DataRecord, available: number): DataRecord {
  const amount = checkedAmount(text(draft, 'amount'));
  const tax = checkedAmount(text(draft, 'tax') || '0', true);
  const invoice = text(draft, 'invoice');
  const expenseId = text(draft, 'expenseId');
  if (!['received', 'pending', 'none'].includes(invoice) || tax > amount) {
    throw new LedgerError('请核对票据状态，税额不能超过支出。');
  }
  if (expenseId) return { action: 'invoice', expenseId: expenseId, invoice: invoice, taxCents: tax };
  const title = text(draft, 'title').trim();
  const ref = text(draft, 'ref').trim();
  if (!title || title.length > 120 || ref.length > 120) throw new LedgerError('请核对费用名称和业务编号，最多各 120 字。');
  if (!Number.isSafeInteger(available) || amount > available) throw new LedgerError('超出剩余共担预算，请核对支出。');
  return { action: 'expense', title: title, amountCents: amount, invoice: invoice, taxCents: tax, ref: ref };
}

export function partnershipState(row: DataRecord, me: string): string {
  const status = text(row, 'status');
  if (status === 'inviting') return text(row, 'current') === me ? '待我认领' : '按序邀请中';
  if (status === 'settled') return '已清分';
  if (status === 'cancelled') return '已取消';
  if (status !== 'active') return '状态待核对';
  if (text(row, 'owner') === me && recordList(row['expenses']).some((cost: DataRecord) =>
    recordList(cost['parts']).some((part: DataRecord) => text(part, 'state') === 'paid'))) return '待核实到账';
  const due = cloudCents(objectRecord(row['my'])['dueCents']);
  if (due > 0) return '待付款 ' + amountText(due);
  return '合伙中';
}

export function shareInput(input: string, max: number): number {
  try {
    const bps = parseCents(input);
    return bps <= max ? bps : 0;
  } catch (_) {
    return 0;
  }
}

export function saveBudgetRequest(draft: DataRecord, version: number, stages: DataRecord[], summary: string): DataRecord {
  if (!Number.isSafeInteger(version) || version < 0) throw new LedgerError('请先读取最新预算。');
  const proposal = budgetRequest(draft);
  if (!proposal['budgetCents']) throw new LedgerError('保存前请核对预算总额。');
  return { action: 'save', projectId: proposal['projectId'], version: version, budgetCents: proposal['budgetCents'],
    revenueCents: proposal['revenueCents'], stages: checkedStages(stages), summary: summary };
}

export const SHARED_COST_TYPES: string[] = ['expense_bank', 'employee_expense', 'vendor_bank', 'vendor_ap',
  'settle_prepay', 'producer_expense'];

export function eligibleEntries(records: DataRecord[], item: DataRecord): DataRecord[] {
  if (!text(item, 'projectId')) return [];
  const linked = recordList(item['expenses']).map((cost: DataRecord) => text(cost, 'ref'));
  return records.filter((row: DataRecord) => text(row, 'kind') === 'entry' &&
    text(row, 'projectId') === text(item, 'projectId') && SHARED_COST_TYPES.includes(text(row, 'type')) &&
    !linked.includes('entry-' + text(row, 'id')));
}

export function linkedReview(records: DataRecord[], projectId: string, expense: DataRecord): string {
  const ref = text(expense, 'ref');
  if (!ref.startsWith('entry-')) return '未关联本地费用流水，请另行核实。';
  const target = ref.slice(6);
  const entry = records.find((row: DataRecord) => text(row, 'kind') === 'entry' && text(row, 'id') === target &&
    SHARED_COST_TYPES.includes(text(row, 'type')) && projectId && text(row, 'projectId') === projectId);
  if (!entry) return '找不到本项目的关联费用流水。';
  let line: DataRecord = {};
  for (const record of records) {
    if (text(record, 'kind') !== 'projectReimbursement' || text(record, 'status') === 'draft' ||
        text(record, 'projectId') !== projectId) continue;
    const match = recordList(record['lines']).find((row: DataRecord) => text(row, 'entryId') === target);
    if (match) line = match;
  }
  const invoice = text(line, 'invoiceNumber') || text(entry, 'invoice');
  const tax = text(line, 'invoiceTax') || text(entry, 'vat');
  const checks: string[] = [text(entry, 'date') + ' ' + text(entry, 'doc') + ' · ' + text(entry, 'amount') + ' 元'];
  if (invoice) checks.push('票号 ' + invoice);
  if (tax) checks.push('票面税额 ' + tax + ' 元');
  if (text(entry, 'evidence') === '待补' || (text(line, 'entryId') && text(line, 'receiptStatus') !== '已取得发票')) {
    checks.push('本地凭证待补');
  }
  if (text(expense, 'invoice') === 'received' && !invoice) checks.push('已标收票，缺本地票号');
  if (text(expense, 'invoice') === 'none' && (invoice || entry['deductible'])) checks.push('请复核无需开票标记');
  if (!tax && (expense['taxCents'] || entry['deductible'])) checks.push('本地缺票面税额');
  try {
    if (checkedAmount(text(entry, 'amount')) !== expense['amountCents']) checks.push('流水金额与分摊总额不一致');
    if (tax && checkedAmount(tax, true) !== expense['taxCents']) checks.push('票面税额有差异');
  } catch (_) {
    checks.push('请核对流水金额与税额');
  }
  return checks.join(' · ');
}

export function payoutPreview(net: string, item: DataRecord): DataRecord[] {
  if (item['financeOpen'] === true) {
    return [];
  }
  const shares = recordList(item['shares']);
  if (!shares.length || recordList(item['expenses']).some((expense: DataRecord) => text(expense, 'invoice') === 'pending' ||
    recordList(expense['parts']).some((part: DataRecord) => text(part, 'state') !== 'verified'))) return [];
  try {
    const weights = shares.map((share: DataRecord): number => cloudCents(share['bps']));
    if (weights.reduce((sum: number, bps: number): number => sum + bps, 0) !== 10000) return [];
    const payout = splitWeights(checkedAmount(net, true), weights);
    return shares.map((share: DataRecord, i: number): DataRecord => {
      const preview: DataRecord = { 'code': text(share, 'code'), 'payout': payout[i], 'profit': payout[i] - cloudCents(share['paidCents']) };
      return preview;
    });
  } catch (_) {
    return [];
  }
}

// A partial response must not turn a missing liability into a zero balance.
export function checkedAgreements(response: DataRecord, me: string): DataRecord[] {
  const rows = recordList(response['items']);
  if (!me || !Array.isArray(response['items']) || rows.length !== (response['items'] as Object[]).length) {
    throw new LedgerError('合伙数据不完整，请核对工作台与中台版本。');
  }
  for (const row of rows) {
    const mine = objectRecord(row['my']);
    const status = text(row, 'status');
    if (!text(row, 'id') || text(mine, 'code') !== me || !Number.isSafeInteger(row['version']) ||
      !['inviting', 'active', 'cancelled', 'settled'].includes(status) || !Array.isArray(row['expenses'])) {
      throw new LedgerError('本次返回的合伙身份或状态有误，请刷新。');
    }
    const totals: Record<string, number> = { 'due': 0, 'paid': 0, 'verified': 0 };
    let total = 0;
    for (const expense of recordList(row['expenses'])) {
      const parts = recordList(expense['parts']).filter((part: DataRecord) => text(part, 'code') === me);
      if (parts.length !== 1 || !Number.isSafeInteger(parts[0]['amountCents']) || !Number.isSafeInteger(expense['amountCents']) ||
          !Object.keys(totals).includes(text(parts[0], 'state'))) throw new LedgerError('请重新核对分摊明细。');
      total += Number(expense['amountCents']);
      totals[text(parts[0], 'state')] += Number(parts[0]['amountCents']);
    }
    if (row['expenseCents'] !== total || mine['dueCents'] !== totals['due'] || mine['pendingCents'] !== totals['paid'] ||
      mine['paidCents'] !== totals['verified'] || (status === 'settled' && (totals['due'] || totals['paid'] ||
        Number(mine['payoutCents']) - totals['verified'] !== mine['profitCents']))) {
      throw new LedgerError('分摊明细与汇总不一致，请刷新后核对。');
    }
  }
  return rows;
}
