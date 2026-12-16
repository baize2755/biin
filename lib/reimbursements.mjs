import {ADVANCE_SETTLED, ADVANCE_SETTLED_LABEL, validateReimbursementAdvance} from './reimbursement-advances.mjs';

export const REIMBURSEMENT = 'projectReimbursement';
export function visibleReimbursementRecord(record) {
    if (!record || !Object.hasOwn(record,'externalBankEnvelope')) return record;
    const {externalBankEnvelope,...visible}=record;
    return visible;
}
export const MAX_REIMBURSEMENT_LINES = 50;
export const MAX_LINE_FILES = 8;
export const REIMBURSEMENT_CATEGORIES = ['住宿','道具','交通','停车','餐饮','场地','器材','制片杂费','其他'];
export const VAT_REVIEW = ['待确认','可抵扣','不可抵扣'];
export const INCOME_TAX_REVIEW = ['待确认','可扣除','不可扣除'];
export const RECEIPT_STATUS = ['待补票','已取得发票'];

export const validReimbursementId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(id);
export const validInvoiceNumber = value => typeof value === 'string' && /^[A-Za-z0-9-]{4,64}$/.test(value);
export const validEvidenceDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
export const invoiceKey = value => String(value ?? '').normalize('NFKC').replace(/\s/g,'').toUpperCase();
const merchantKey = value => String(value ?? '').normalize('NFKC').replace(/\s/g,'').toLowerCase();

export function amountCents(value) {
    if (!['string','number'].includes(typeof value) || !/^\d{1,11}(?:\.\d{1,2})?$/.test(String(value))) return NaN;
    const cents = Math.round(Number(value) * 100);
    return cents <= 1000000000000 ? cents : NaN;
}

export function reimbursementTotal(lines) {
    return lines.reduce((sum,line) => sum + (amountCents(line.amount) || 0), 0);
}

export function reimbursedEntryIds(records) {
    const ids = new Set();
    for (const bill of records.filter(row => row.kind === REIMBURSEMENT)) {
        for (const line of bill.lines || []) if (line.entryId) ids.add(line.entryId);
        if (bill.payment?.entryId) ids.add(bill.payment.entryId);
    }
    return ids;
}

export function validateReimbursement(bill, records) {
    if (!validReimbursementId(bill.id) || !/^BX-\d{8}-[A-F0-9]{10}$/.test(bill.code || '') ||
        !Number.isSafeInteger(bill.version) || bill.version < 1 || !['draft','approved','paid',ADVANCE_SETTLED].includes(bill.status)) return ['报销单编号、版本或状态无效'];
    if (!bill.projectId || !bill.contactId) return ['请选择项目和垫付人'];
    if (!Array.isArray(bill.lines) || !bill.lines.length || bill.lines.length > MAX_REIMBURSEMENT_LINES) return ['一张报销单可登记 1–50 条明细'];
    const posted = bill.status !== 'draft';
    const entries = new Map(records.filter(r => r.kind === 'entry').map(r => [r.id,r]));
    const lineIds = new Set();
    const entryTypes = [];
    for (const [index, line] of bill.lines.entries()) {
        const prefix = `第 ${index+1} 条明细`;
        if (!line || !validReimbursementId(line.id) || lineIds.has(line.id)) return [prefix+'的编号无效或重复'];
        lineIds.add(line.id);
        const {date, category, purpose, merchant, amount, invoiceNumber, invoiceTax, invoiceDate, attachments} = line;
        if (typeof date !== 'string' || (date && !validEvidenceDate(date))) return [prefix+'的费用发生日无效'];
        if (typeof category !== 'string' || (category && !REIMBURSEMENT_CATEGORIES.includes(category))) return [prefix+'的费用类别无效'];
        if (typeof purpose !== 'string' || purpose.length > 400 || typeof merchant !== 'string' || merchant.length > 200) return [prefix+'的用途或原收款商家过长'];
        if (typeof amount !== 'string' || (amount && !(amountCents(amount) > 0))) return [prefix+'的金额无效，请按元填写，最多两位小数'];
        if (!RECEIPT_STATUS.includes(line.receiptStatus) || !VAT_REVIEW.includes(line.vatReview) || !INCOME_TAX_REVIEW.includes(line.incomeTaxReview)) return [prefix+'的票据或税务状态无效'];
        const maxAttachments = posted && line.supplement ? MAX_LINE_FILES+1 : MAX_LINE_FILES;
        if (!Array.isArray(attachments) || attachments.length > maxAttachments || new Set(attachments.map(f => f?.id)).size !== attachments.length ||
            attachments.some(f => !/^[a-f0-9-]{36}$/.test(f?.id || '') || !['invoice','evidence'].includes(f.use))) return [prefix+'的附件无法确认'];
        if (typeof invoiceNumber !== 'string' || (invoiceNumber && !validInvoiceNumber(invoiceNumber)) || typeof invoiceDate !== 'string' || (invoiceDate && !validEvidenceDate(invoiceDate))) return [prefix+'的票号或开票日期无效'];
        if (typeof invoiceTax !== 'string' || (invoiceTax && !Number.isFinite(amountCents(invoiceTax)))) return [prefix+'的票面税额无效'];
        if (line.receiptStatus === '已取得发票' && (!invoiceNumber || !attachments.some(f => f.use === 'invoice'))) return [prefix+'请补齐发票号码与发票原件，或标记为待补票'];
        if (!posted) {
            if (line.entryId) return ['草稿尚未入账，不能关联费用流水'];
            continue;
        }
        if (!date || !category || !purpose.trim() || !merchant.trim() || !amount) return [prefix+'需要填写发生日、类别、用途、原收款商家和金额'];
        if (bill.status===ADVANCE_SETTLED && !line.entryId) {
            entryTypes.push('');
            continue;
        }
        const entry = entries.get(line.entryId);
        if (!entry || !(entry.type==='employee_expense' || (bill.status===ADVANCE_SETTLED && entry.type==='producer_expense')) ||
            entry.reimbursementId !== bill.id || entry.reimbursementLineId !== line.id ||
            entry.projectId !== bill.projectId || (entry.addonId||'') !== (bill.addonId||'') || entry.contactId !== bill.contactId || entry.date !== date || amountCents(entry.amount) !== amountCents(amount)) return [prefix+'与已入账的垫付流水不一致'];
        entryTypes.push(entry.type);
    }
    if (reimbursementTotal(bill.lines) > 1000000000000) return ['整张报销单金额超出单笔还款上限'];
    const advanceErrors = validateReimbursementAdvance(bill,records,entryTypes);
    if (advanceErrors.length) return advanceErrors;
    if (bill.status === 'paid') {
        const p = bill.payment;
        const entry = p && entries.get(p.entryId);
        if (!entry || entry.type !== 'repay_employee' || entry.contactId !== bill.contactId ||
            (entry.projectId && entry.projectId !== bill.projectId) || (entry.addonId&&entry.addonId!==bill.addonId) || entry.date !== p.date ||
            amountCents(entry.amount) !== reimbursementTotal(bill.lines) || p.amount !== entry.amount ||
            bill.lines.some(line => line.date > entry.date)) return ['还款流水与报销单的垫付人、金额、项目或日期不符'];
        if (records.some(other => other.id !== bill.id && other.kind === REIMBURSEMENT && other.payment?.entryId === entry.id)) return ['还款流水已关联另一张报销单'];
    } else if (bill.payment) return ['报销单当前状态不能关联还款'];
    return [];
}

export function possibleReimbursementDuplicates(bill, records, onlyLineId = '') {
    const results = [];
    const sources = records.filter(r => r.kind === REIMBURSEMENT && r.id !== bill.id).concat(bill);
    const manualEntries = records.filter(r => r.kind === 'entry' && !r.reimbursementId);
    for (const [index, line] of bill.lines.entries()) {
        if (onlyLineId && line.id !== onlyLineId) continue;
        const invoice = invoiceKey(line.invoiceNumber);
        const amount = amountCents(line.amount);
        const proofs = line.attachments || [];
        const matches = other => proofs.some(f => (other.attachments || []).some(g => f.id === g.id || (f.sha256 && f.sha256 === g.sha256)));
        for (const otherBill of sources) {
            for (const [otherIndex, other] of otherBill.lines.entries()) {
                if (otherBill.id === bill.id && (other.id === line.id || (!onlyLineId && otherIndex < index))) continue;
                const otherInvoice = invoiceKey(other.invoiceNumber);
                let reason = '';
                if (invoice && invoice === otherInvoice) reason = '发票号码相同';
                else if (matches(other) && !(invoice && otherInvoice && invoice !== otherInvoice)) reason = '凭证原件相同';
                else if (bill.contactId === otherBill.contactId && bill.projectId === otherBill.projectId && line.date && line.date === other.date &&
                    amount > 0 && amount === amountCents(other.amount) && merchantKey(line.merchant) && merchantKey(line.merchant) === merchantKey(other.merchant)) reason = '费用日期、商家和金额相同';
                if (reason) results.push({lineId:line.id, otherId:otherBill.id, message:`第 ${index+1} 条与 ${otherBill.code || '本单'} 第 ${otherIndex+1} 条${reason}`});
            }
        }
        for (const other of manualEntries) {
            const repeatInvoice = invoice && invoice === invoiceKey(other.invoice);
            const repeatedExpense = other.type === 'employee_expense' && other.contactId === bill.contactId && other.projectId === bill.projectId &&
                line.date && line.date === other.date && amount > 0 && amount === amountCents(other.amount);
            if (repeatInvoice || matches(other) || repeatedExpense) results.push({lineId:line.id,otherId:other.id,
                message:`第 ${index+1} 条与流水 ${other.doc || other.id}${repeatInvoice ? '发票号码相同' : repeatedExpense ? '垫付人、项目、发生日和金额相同' : '使用相同原件'}`});
        }
    }
    return results.slice(0,40);
}

export function reimbursementCsv(bill, records) {
    const project = records.find(r => r.id === bill.projectId);
    const person = records.find(r => r.id === bill.contactId);
    const entry = records.find(r => r.id === bill.payment?.entryId);
    const expenseDocs = new Map(records.filter(r => r.kind === 'entry').map(r => [r.id,r.doc]));
    const settlement = bill.advanceSettlement;
    const allocations = settlement?.allocations.map(row=>`${expenseDocs.get(row.advanceId) || row.advanceId} ¥${row.amount}`).join('、');
    const sources = settlement?.expenseIds.map(id=>expenseDocs.get(id) || id).join('、');
    const correction = settlement?.correctionId && records.find(r=>r.id===settlement.correctionId)?.doc;
    const header = ['报销单号','项目编号','项目名称','垫付人','报销状态','明细序号','费用发生日','类别','用途','原收款商家','明细金额（元）','票据状态','发票号码','开票日','票面税额（元）','补票时间','进项抵扣判断','企业所得税税前扣除','财务核对备注','附件名称','费用流水编号','实际还款日','还款流水编号','银行回单号','整单还款金额（仅首行，元）','外部报销回执','已核销备用金（仅首行，元）','关联预支及分摊金额（仅首行）','沿用的核销流水（仅首行）','更正凭证（仅首行）'];
    const rows = bill.lines.map((line,index) => [bill.code,project?.code,project?.name,person?.name,
        {draft:'草稿',approved:'已入账 · 待还款',paid:'已还款',[ADVANCE_SETTLED]:ADVANCE_SETTLED_LABEL}[bill.status],index+1,line.date,line.category,line.purpose,line.merchant,line.amount,
        line.receiptStatus,line.invoiceNumber,line.invoiceDate,line.invoiceTax,line.supplement?.at,line.vatReview,line.incomeTaxReview,line.taxNote,
        line.attachments.map(f => f.name).join('、'),expenseDocs.get(line.entryId),bill.payment?.date,entry?.doc,bill.payment?.bankRef,
        index === 0 ? bill.payment?.amount : '',bill.externalReceipt,
        index===0 && settlement ? (reimbursementTotal(bill.lines)/100).toFixed(2) : '',
        index===0 ? allocations : '',index===0 ? sources : '',index===0 ? correction : '']);
    const quote = value => {
        let s = String(value ?? '');
        if (/^[\s\uFEFF]*[=+@-]/.test(s) || /^[\t\r\n]/.test(s)) s = "'"+s;
        return '"'+s.replaceAll('"','""')+'"';
    };
    return {name:bill.code+'_项目报销明细.csv',text:'\uFEFF'+[header,...rows].map(row => row.map(quote).join(',')).join('\r\n')};
}
