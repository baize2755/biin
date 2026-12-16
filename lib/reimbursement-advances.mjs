import {addonFor} from './project-addons.mjs';
import {REIMBURSEMENT, amountCents, reimbursementTotal, validEvidenceDate} from './reimbursements.mjs';

export const ADVANCE_SETTLED = 'advance_settled';
export const ADVANCE_SETTLED_LABEL = '已用备用金核销';
export const MAX_ADVANCE_SELECTION = 50;
const money = cents => (cents / 100).toFixed(2);
const positiveCents = value => Math.max(0, amountCents(value) || 0);
const chronological = (a,b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id);
const rootsFor = records => new Map(records.filter(row=>row.kind==='businessLink').map(row=>[row.entryId,row.rootId]));
const contractsFor = records => new Map(records.filter(row=>row.kind==='contract').map(row=>[row.id,row]));
const expenseAmounts = ids => new Set(ids || []);
const inScope = (row,bill,contracts) => row.projectId===bill.projectId && row.contactId===bill.contactId &&
    addonFor(row,contracts)===(bill.addonId || '');
const scopeEntries = (bill,records,asOf,contracts) => records.filter(row=>row.kind==='entry' && inScope(row,bill,contracts) &&
    (!asOf || row.date<=asOf)).sort(chronological);

export function adoptedAdvanceExpenseIds(records) {
    return new Set(records.flatMap(row=>row.kind===REIMBURSEMENT ? row.advanceSettlement?.expenseIds || [] : []));
}

export function correctedEmployeeExpenseIds(records,asOf) {
    const dates = new Map(records.filter(row=>row.kind==='adjustment').map(row=>[row.id,row.date]));
    return new Set(records.flatMap(row=>row.kind===REIMBURSEMENT && row.advanceSettlement?.correctionId &&
        (!asOf || dates.get(row.advanceSettlement.correctionId)<=asOf) ? row.lines.map(line=>line.entryId) : []));
}

export function protectedAdvanceRecords(records) {
    return new Set(records.flatMap(row=>{
        const settlement = row.kind===REIMBURSEMENT && row.advanceSettlement;
        return settlement ? [...settlement.allocations.map(allocation=>allocation.advanceId),...settlement.expenseIds,
            ...(settlement.correctionId ? [settlement.correctionId] : [])] : [];
    }));
}

function consume(amount,accounts) {
    for (const account of accounts) {
        const used = Math.min(amount, Math.max(0,account.available));
        account.available -= used;
        amount -= used;
        if (!amount) break;
    }
    return amount;
}

function advanceBalances(bill,records,asOf='',released=new Set()) {
    const contracts = contractsFor(records), roots = rootsFor(records);
    const entries = scopeEntries(bill,records,asOf,contracts);
    const accounts = entries.filter(row=>row.type==='producer_advance').map(row=>({
        row, rootId:roots.get(row.id) || row.id, available:positiveCents(row.amount)
    }));
    const byId = new Map(accounts.map(account=>[account.row.id,account]));
    const byRoot = new Map();
    for (const account of accounts) {
        if (!byRoot.has(account.rootId)) byRoot.set(account.rootId,[]);
        byRoot.get(account.rootId).push(account);
    }
    const usedExpenses = adoptedAdvanceExpenseIds(records);
    for (const report of records) {
        if (report.kind!==REIMBURSEMENT || !report.advanceSettlement || !inScope(report,bill,contracts)) continue;
        for (const allocation of report.advanceSettlement.allocations) {
            const account = byId.get(allocation.advanceId);
            if (account) account.available -= positiveCents(allocation.amount);
        }
    }
    let unassigned = 0;
    for (const row of entries) {
        if (!['producer_expense','producer_return'].includes(row.type) || row.reimbursementId ||
            usedExpenses.has(row.id) || released.has(row.id)) continue;
        const sameCase = byRoot.get(roots.get(row.id) || row.id) || [];
        unassigned += consume(positiveCents(row.amount),sameCase);
    }
    const deficit = consume(unassigned,accounts) + accounts.reduce((sum,account)=>sum+Math.max(0,-account.available),0);
    return {accounts,entries,roots,byRoot,deficit};
}

function correctionAmounts(record) {
    const sums = new Map();
    for (const line of record.lines || []) {
        const debit = amountCents(line.debit || 0), credit = amountCents(line.credit || 0);
        if (!Number.isFinite(debit) || !Number.isFinite(credit) || (debit && credit)) return new Map();
        sums.set(line.account,(sums.get(line.account) || 0)+debit-credit);
    }
    return new Map([...sums].filter(([,value])=>value));
}

export function reimbursementCorrectionMatches(record,bill,credit,asOf) {
    if (record?.kind!=='adjustment' || record.projectId!==bill.projectId || record.contactId!==bill.contactId ||
        (record.addonId && record.addonId!==bill.addonId) || !validEvidenceDate(record.date) ||
        (asOf && record.date>asOf) || bill.lines.some(line=>line.date>record.date)) return false;
    const sums = correctionAmounts(record), total = reimbursementTotal(bill.lines);
    return total>0 && sums.size===2 && sums.get('2241')===total && sums.get(credit)===-total;
}

export function correctionsReferencingBill(bill,records) {
    return records.filter(row=>{
        if (row.kind!=='adjustment' || row.projectId!==bill.projectId || row.contactId!==bill.contactId ||
            ![row.doc,row.memo].some(value=>String(value || '').includes(bill.code))) return false;
        const sums=correctionAmounts(row);
        return (sums.get('2241') || 0)>0 && ['1405','1221'].some(account=>(sums.get(account) || 0)<0);
    });
}

function usableExpense(row) {
    return row.type==='producer_expense' && !row.reimbursementId && positiveCents(row.amount)>0;
}

export function reimbursementAdvanceChoices(bill,records,asOf,expenseIds=[]) {
    const usedExpenses = adoptedAdvanceExpenseIds(records);
    const available = advanceBalances(bill,records,asOf,expenseAmounts(expenseIds));
    const correctionsInUse = new Set(records.flatMap(row=>row.advanceSettlement?.correctionId || []));
    return {
        advances:available.accounts.map(({row,available,rootId})=>({id:row.id,doc:row.doc,date:row.date,amount:row.amount,
            remaining:money(Math.max(0,available)),rootId})),
        expenses:available.entries.filter(row=>usableExpense(row) && !usedExpenses.has(row.id)).map(row=>({
            id:row.id,doc:row.doc,date:row.date,amount:row.amount,memo:row.memo || '',rootId:available.roots.get(row.id) || row.id
        })),
        corrections:bill.status==='approved' ? records.flatMap(row=>{
            if (correctionsInUse.has(row.id)) return [];
            for (const credit of ['1405','1221'])
                if (reimbursementCorrectionMatches(row,bill,credit,asOf))
                    return [{id:row.id,doc:row.doc,date:row.date,memo:row.memo || '',credit}];
            return [];
        }) : []
    };
}

export function planReimbursementAdvance(bill,records,asOf,advanceIds,expenseIds) {
    const choices = reimbursementAdvanceChoices(bill,records,asOf);
    const expenseById = new Map(choices.expenses.map(row=>[row.id,row]));
    const sources = expenseIds.map(id=>expenseById.get(id));
    const total = reimbursementTotal(bill.lines);
    if (sources.some(row=>!row)) throw Error('原核销流水已变更、已关联或属于其他项目，请刷新后核对。');
    if (sources.length && sources.reduce((sum,row)=>sum+positiveCents(row.amount),0)!==total)
        throw Error('所选原核销金额应与整张报销单相同。');
    const {accounts,byRoot,deficit} = advanceBalances(bill,records,asOf,expenseAmounts(expenseIds));
    const selected = accounts.filter(account=>advanceIds.includes(account.row.id));
    if (selected.length!==advanceIds.length)
        throw Error('请选择同项目、同一往来方及同一增项的预支备用金。');
    if (deficit) throw Error('该项目已有超额核销或退回，请先核对备用金流水。');
    const initial = new Map(selected.map(account=>[account.row.id,account.available]));
    let remaining = total;
    for (const source of sources) {
        const originalCase = byRoot.get(source.rootId);
        if (!originalCase) continue;
        const originalBalance = originalCase.reduce((sum,account)=>sum+Math.max(0,account.available),0);
        const amount = Math.min(positiveCents(source.amount),originalBalance);
        if (consume(amount,selected.filter(account=>account.rootId===source.rootId)))
            throw Error('请包含原核销所在业务的预支，再选择其他预支补足。');
        remaining -= amount;
    }
    if (consume(remaining,selected)) throw Error('所选预支余额不足，请补选其他预支。');
    return {
        allocations:selected.filter(account=>initial.get(account.row.id)>account.available)
            .map(account=>({advanceId:account.row.id,amount:money(initial.get(account.row.id)-account.available)})),
        expenseIds,
        remaining:money(selected.reduce((sum,account)=>sum+account.available,0))
    };
}

export function validateAdvanceCapacity(records) {
    const visited = new Set();
    for (const bill of records) {
        if (bill.kind!==REIMBURSEMENT || bill.status!==ADVANCE_SETTLED) continue;
        const key = JSON.stringify([bill.projectId,bill.contactId,bill.addonId || '']);
        if (visited.has(key)) continue;
        visited.add(key);
        if (advanceBalances(bill,records).deficit)
            return ['备用金调整后将超过预支金额。请核对已关联的报销单、核销及退回流水。'];
    }
    return [];
}

export function validateReimbursementAdvance(bill,records,entryTypes) {
    const settlement = bill.advanceSettlement;
    if (bill.status!==ADVANCE_SETTLED) return settlement ? ['当前报销单状态不能核销备用金'] : [];
    const {allocations,expenseIds,correctionId,at,by} = settlement || {};
    if (!Array.isArray(allocations) || !allocations.length || allocations.length>MAX_ADVANCE_SELECTION ||
        !Array.isArray(expenseIds) || expenseIds.length>MAX_ADVANCE_SELECTION ||
        new Set(expenseIds).size!==expenseIds.length || new Set(allocations.map(row=>row?.advanceId)).size!==allocations.length ||
        typeof by!=='string' || !by || typeof at!=='string' || !Number.isFinite(Date.parse(at)) || bill.payment)
        return ['备用金核销信息不完整'];
    const contracts = contractsFor(records), byId = new Map(records.map(row=>[row.id,row]));
    const total = reimbursementTotal(bill.lines);
    const previousEntries = entryTypes.every(type=>type==='employee_expense');
    const expectedType = previousEntries ? 'employee_expense' : expenseIds.length ? '' : 'producer_expense';
    if (!entryTypes.every(type=>type===expectedType)) return ['报销明细与备用金入账方式不符'];
    for (const allocation of allocations) {
        const advance = byId.get(allocation?.advanceId), amount = positiveCents(allocation?.amount);
        if (advance?.kind!=='entry' || advance.type!=='producer_advance' || !inScope(advance,bill,contracts) ||
            !amount || amount>positiveCents(advance.amount)) return ['预支备用金归属或核销金额不符'];
    }
    if (allocations.reduce((sum,row)=>sum+positiveCents(row.amount),0)!==total)
        return ['备用金分摊合计与报销单金额不符'];
    const otherSettlements = records.filter(row=>row.kind===REIMBURSEMENT && row.id!==bill.id && row.advanceSettlement)
        .map(row=>row.advanceSettlement);
    let attachedTotal = 0;
    for (const id of expenseIds) {
        const entry = byId.get(id);
        if (entry?.kind!=='entry' || !usableExpense(entry) || !inScope(entry,bill,contracts) ||
            otherSettlements.some(other=>other.expenseIds.includes(id))) return ['原核销流水不符或已关联其他报销单'];
        attachedTotal += positiveCents(entry.amount);
    }
    if (expenseIds.length && attachedTotal!==total) return ['原核销合计与报销单金额不符'];
    if (previousEntries) {
        if (!reimbursementCorrectionMatches(byId.get(correctionId),bill,expenseIds.length ? '1405':'1221') ||
            otherSettlements.some(other=>other.correctionId===correctionId)) return ['原垫付入账缺少对应的更正凭证'];
    } else if (correctionId) return ['原单未登记员工垫付，无需更正凭证'];
    return [];
}
