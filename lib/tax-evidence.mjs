// Read-only planning. Invoice collection, CIT deductibility and input VAT are
// separate decisions. A missing document never creates a deductible amount.
import {calculate, cents, monthEnd, monthOf, typeInfo} from './ledger.mjs';
import {vatChoices} from './vat-choice.mjs';
import {amountCents, invoiceKey, validEvidenceDate, REIMBURSEMENT} from './reimbursements.mjs';
import {adoptedAdvanceExpenseIds, ADVANCE_SETTLED} from './reimbursement-advances.mjs';

const text = (s, max = 100) => String(s || '').trim().slice(0, max);
const quarterStart = month => month.slice(0,5) + String(1+3*Math.floor((Number(month.slice(-2))-1)/3)).padStart(2,'0');
const isCost = r => r.kind === 'entry' && typeInfo(r.type)?.[4] === 'cost';
const fixedAsset = r => ['asset_buy','asset_ap'].includes(r.type);
const reviewable = r => r.kind === REIMBURSEMENT && ['approved','paid',ADVANCE_SETTLED].includes(r.status);
const sum = (rows, key) => rows.reduce((n, row) => n + row[key], 0);

// The accounting books close monthly. A quarterly simulation must net the
// entire quarter before carrying a surplus to the next, including prior quarters.
function scenarioDue(taxes, cycle) {
  if (!taxes.length) return null;
  if (cycle === 'month') return taxes.at(-1).due;
  if (cycle !== 'quarter') return null;
  let quarter = '', net = -taxes[0].openingCarry;
  for (const t of taxes) {
    const next = quarterStart(t.month);
    if (quarter !== next) net = Math.min(0,net);
    quarter = next;
    net += t.output - t.input;
  }
  return Math.max(0,net);
}

export function taxEvidence(records,{month,vatType,vatCycle,vatSince='',today,calc}) {
  const isMonth = value => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
  if (!isMonth(month) || (vatSince && !isMonth(vatSince)) || !validEvidenceDate(today))
    throw Error('请核对税务提醒日期与所属期。');
  const year = Number(month.slice(0,4)), qStart = quarterStart(month)+'-01';
  const periodStart = vatCycle === 'quarter' ? qStart : month+'-01';
  const end = monthEnd(month), asOf = today < end ? today : end;
  const general = vatType === 'general';
  // A per-invoice selection is posted at month end by confirmVat(), even
  // when the accountant has already recorded it on an earlier day.
  const future = r => (r.kind === 'entry' || r.kind === 'adjustment') &&
    r.date > asOf && r.date <= end && !r.vatSourceId;
  if (!calc || calc.month !== month || records.some(future))
    calc = calculate(records.filter(r => !future(r)), month);
  const start = calc.settings.startDate;
  const inBooks = d => validEvidenceDate(d) && d >= start && d <= asOf;
  const inYear = d => d.startsWith(String(year)+'-');
  const byId = new Map(records.map(r => [r.id, r]));
  const adopted = adoptedAdvanceExpenseIds(records);
  const covered = new Set();
  const rows = [];
  // Reuse the same duplicate, confirmation, tax review and balance checks as
  // the per-invoice screen. A later linked claim also blocks a second claim.
  const choices = general ? vatChoices(records,month,calc) : null;
  const candidates = new Map(choices?.pending.map(x => [x.source.id,x]));
  const issues = new Map(choices?.review.map(x => [x.source.id,x.issue]));
  const checked = new Set(choices?.checked.map(x => x.source.id));
  const manualThrough = choices?.manual.reduce((last,r) => r.date > last ? r.date : last, '') || '';
  const locked = records.some(r => r.kind === 'close' && r.locked && r.month >= month);
  const party = r => text(r.merchant || byId.get(r.contactId)?.name || '未填往来方');

  function inspect(entry,bill,line) {
    const date = line?.date || entry.date;
    if (!inBooks(date)) return;
    const amountFen = cents(line?.amount ?? entry.amount);
    if (!Number.isSafeInteger(amountFen) || amountFen <= 0) return;
    const asset = fixedAsset(entry);
    const missingProof = line ? line.receiptStatus === '待补票' : entry.evidence === '待补';
    const missing = inYear(date) && missingProof && !asset;
    const item = candidates.get(entry.id);
    let reason = '', pending = false;
    if (missingProof && inYear(date)) {
      if (asset) reason = '请核对固定资产购置凭证，原值不作本年一次性成本。';
      else if (line) reason = '请在报销原明细补票，另核对税前扣除资格。';
      else reason = '请向实际供应商催收发票或补齐适用的其他凭证。';
    } else if (general && !checked.has(entry.id)) {
      if (item) {
        if (vatSince && [date,entry.date,line?.invoiceDate,entry.invoiceDate].some(d => d && monthOf(d) < vatSince))
          reason = '业务或开票早于纳税身份或周期变更，请单独核实进项资格和抵扣期间。';
        else if (item.derived || amountCents(entry.vat) !== item.tax) reason = '请核实原票税额，不按税率反推可抵扣额。';
        else if (manualThrough >= date) reason = '已有未逐票关联的手工抵扣或调整，先核对是否重复。';
        else if (line?.invoiceDate > asOf || entry.invoiceDate > asOf) reason = '请核对开票日期和抵扣所属期。';
        else if (entry.category === '餐饮') reason = '请复核餐饮用途，不直接计入抵扣。';
        else if (locked) reason = '所属期已锁定，请在可申报期间核对。';
        else {
          pending = true;
          reason = item.fromCost ? '报销已核对可抵扣，请复核同月成本重分类。' : '待确认进项，请核对用途与抵扣所属期。';
        }
      } else if (issues.has(entry.id)) reason = issues.get(entry.id);
      else if (line?.vatReview === '待确认' && inYear(date)) reason = '已收票，请在报销单核对进项资格。';
      else if (line?.vatReview === '可抵扣' && !line.entryId && inYear(date))
        reason = '历史汇总核销，请核实原核销凭证与进项。';
    }
    if (inYear(date) && line?.incomeTaxReview === '不可扣除')
      reason += '所得税标记不可扣除，请核对是否需纳税调增。';
    if (!reason && inYear(date) && !line && entry.evidence !== '无需发票' && !invoiceKey(entry.invoice))
      reason = '未登记票号，请核实是否已有合规凭证。';
    if (!reason) return;
    rows.push({id:entry.id, billId:bill?.id || '', date, amountFen,
      title:text(line?.purpose || entry.memo || typeInfo(entry.type)?.[1] || '项目报销'),
      party:text(line?.merchant) || party(entry), taxFen:pending ? item.tax : null,
      reason, missing, pending});
  }

  for (const bill of records.filter(reviewable)) {
    for (const line of bill.lines || []) {
      // An adopted aggregate write-off has no single entry per line. Its
      // report now owns the proof, including subsequent supplements.
      if (!line.entryId && bill.advanceSettlement?.expenseIds?.length) {
        inspect({id:line.id,contactId:bill.contactId},bill,line);
      } else if (line.entryId && !covered.has(line.entryId)) {
        const entry = byId.get(line.entryId);
        if (!entry || !isCost(entry)) continue;
        covered.add(entry.id);
        inspect(entry,bill,line);
      }
    }
  }
  for (const r of records) {
    if (!inBooks(r.date)) continue;
    if (isCost(r)) {
      if (!covered.has(r.id) && !adopted.has(r.id)) inspect(r);
    } else if (inYear(r.date) && r.kind === 'labor' && r.evidence === '待补') {
      rows.push({id:r.id,billId:'',title:'个人劳务',party:text(r.name),date:r.date,amountFen:cents(r.gross),
        taxFen:null,reason:'请核对劳务合同、付款及代扣凭证，按实际情形补证。',missing:true,pending:false});
    } else if (inYear(r.date) && r.kind === 'adjustment' && r.financeRequest &&
        r.lines?.length === 2 && r.lines[0].account === '1405' && r.lines[1].account === '2241') {
      // The initiator's partner-paid purchase is an adjustment. The other
      // party's loan, and the two parties' cash transfers, are never costs.
      rows.push({id:r.id,billId:'',title:text(r.memo),party:party(r),date:r.date,amountFen:cents(r.lines[0].debit),
        taxFen:null,reason:'伙伴代垫，请核对采购主体、发票抬头和原件归属。',missing:false,pending:false});
    }
  }
  const vatRows = rows.filter(r => r.pending);
  // If pending entries do not reconcile as a set, avoid assigning a pooled
  // balance to individual invoices arbitrarily.
  const fromPool = vatRows.filter(r => !candidates.get(r.id).fromCost);
  if (sum(fromPool,'taxFen') > calc.balance.pendingVat) {
    for (const r of fromPool) Object.assign(r,{pending:false,taxFen:null,reason:'待认证余额不足，请先对照汇总抵扣与调整凭证。'});
  }
  rows.sort((a,b) => Number(b.missing)-Number(a.missing) || Number(b.pending)-Number(a.pending) || a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const missing = rows.filter(r => r.missing), quarterMissing = missing.filter(r => r.date >= qStart);
  const pending = rows.filter(r => r.pending), pendingFen = sum(pending,'taxFen');
  // Never re-net an earlier VAT regime with the current one. Once a monthly
  // closing carry has reached zero, the old credit cannot affect a later period.
  const taxes = vatSince ? calc.taxes.filter(t => t.month >= vatSince) : calc.taxes;
  const periodMonth = monthOf(periodStart);
  const mixedPeriod = general && !!vatSince && vatSince > periodMonth;
  const priorCarry = general && !!vatSince && taxes[0]?.openingCarry > 0 &&
    !taxes.some(t => t.month < periodMonth && t.carry === 0);
  const dueFen = general && !mixedPeriod && !priorCarry && monthOf(asOf) === month && start <= asOf && calc.balance.pendingVat >= 0
    ? scenarioDue(taxes,vatCycle) : null;
  const possibleSavingFen = dueFen == null || locked ? null : Math.min(dueFen,pendingFen);
  let note = '待补金额仅含本年已入账、明确待补凭证的成本费用，按含税发生额统计，不等于可扣除额。';
  if (mixedPeriod) note += '所属期跨越或早于纳税身份或周期变更，请核实分段申报范围，暂不测算增值税和差额。';
  else if (priorCarry) note += '变更前的留抵可能影响本期，请先核实结转，暂不测算增值税和差额。';
  else if (general) note += '待确认进项含以前期间有明确票面税额的可核对项目。差额为本期全部符合条件并确认时的上限，请以正式申报结果为准。';
  else note += vatType === 'small' ? '小规模纳税人按简易计税核对，不按进项抵扣试算。' : '请先核实增值税纳税人身份。';
  if (general && vatSince) note += '自 '+vatSince+' 起按新身份或周期核对，变更前进项请单独复核。';
  if (start > String(year)+'-01-01') note += '启用前业务请另核对原账。';
  if (locked) note += '已锁定期间不试算新增抵扣。';
  return {year,asOf,periodStart,missingCount:missing.length,missingFen:sum(missing,'amountFen'),
    quarterMissingCount:quarterMissing.length,quarterMissingFen:sum(quarterMissing,'amountFen'),
    pendingCount:pending.length,pendingFen,dueFen,possibleSavingFen,rows,note};
}
