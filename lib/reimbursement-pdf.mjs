import {amountCents} from './reimbursements.mjs';

const dateText = String.raw`\d{4}(?:年\d{1,2}月\d{1,2}日|[-/.]\d{1,2}[-/.]\d{1,2})`;
const yuanText = String.raw`[-−]?[ \t]*(?:¥[ \t]*[-−]?[ \t]*)?(?:\d{1,3}(?:,\d{3})+|\d{1,11})(?:\.\d{1,2})?(?![\d.,])`;
const headings = [
    ['rail_invoice', /^\s*电子发票[ \t]*\([ \t]*铁路电子客票[ \t]*\)(?=[ \t]|$)/gm],
    ['invoice', /^\s*电子发票[ \t]*\([ \t]*(?:增值税)?(?:专用|普通)发票[ \t]*\)(?=[ \t]|$)/gm],
];

const unique = values => {
    const candidates = new Set(values.filter(Boolean));
    return candidates.size === 1 ? candidates.values().next().value : '';
};
const pick = (text, pattern) => unique(Array.from(text.matchAll(pattern), match => match[1].trim()));
const dateByLabel = (text, label) => pick(text, new RegExp(label + ':[ \\t]*(' + dateText + ')', 'g'));
function printedTotal(text, label) {
    const pattern = new RegExp(label + '[ \\t]*(' + yuanText + ')(?=[ \\t]*(?:元[ \\t]*)?$|[ \\t]{2,})', 'gm');
    const values = [...new Set(Array.from(text.matchAll(pattern), match => readMoney(match[1])).filter(value => value !== null))];
    return {totalAmount:values.length === 1 ? values[0] : null, amountConflict:values.length > 1};
}

function readMoney(text) {
    const number = text.replace(/[¥,\s]/g, '').replace('−', '-');
    if (!/^-?\d{1,11}(?:\.\d{1,2})?$/.test(number)) return null;
    const cents = amountCents(number.replace(/^-/, ''));
    return Number.isFinite(cents) ? (number.startsWith('-') ? -1 : 1) * cents / 100 : null;
}

function railFields(page) {
    const departure = pick(page, new RegExp('^[ \\t]*(' + dateText + ')[ \\t]+\\d{1,2}:\\d{2}[ \\t]*(?:开|出发|发车)', 'gm'));
    const serviceDate = dateByLabel(page, '(?:乘车日期|乘车时间|出发日期|出发时间|开车时间)') || departure;
    const trips = Array.from(page.matchAll(/^[ \t]*([\p{L}\p{N}·() -]{1,32}?)[ \t]{2,}([A-Z]\d{1,6}|\d{3,5})[ \t]{2,}([\p{L}\p{N}·() -]{1,32}?)[ \t]*$/gmu),
        match => JSON.stringify({from:match[1].trim().replace(/站$/, ''),to:match[3].trim().replace(/站$/, ''),train:match[2]}));
    const travel = unique(trips);
    return {
        ...printedTotal(page, '^[ \\t]*票[ \\t]*价(?:[ \\t]*\\(小写\\))?(?:[ \\t]*:|[ \\t]{2,})(?:\\r?\\n)?'),
        serviceDate,
        travel:travel ? JSON.parse(travel) : undefined,
        paymentState:/^[ \t]*(?:已退票|已退款|实退金额|红字电子发票)/m.test(page)?'refunded':'unknown',
    };
}

function vatFields(page) {
    const lines = page.split(/\r?\n/);
    const header = lines.findIndex(line => /项目名称|货物或应税劳务、服务名称/.test(line) && /金额|金\s+额/.test(line));
    const items = [];
    if (header >= 0) {
        for (const line of lines.slice(header + 1)) {
            if (/^\s*(?:合\s*计|价\s*税\s*合\s*计)/.test(line)) break;
            const [name, ...columns] = line.trim().split(/[ \t]{2,}/);
            if (/\p{Script=Han}/u.test(name) && columns.some(column => /\d/.test(column))) items.push(name);
        }
    }
    const totals = Array.from(page.matchAll(/^[ \t]*合[ \t]*计[ \t]+([^\r\n]+)/gm), match => match[1].trim());
    const subtotal = unique(totals).split(/[ \t]{2,}/);
    return {
        ...printedTotal(page, '价[ \\t]*税[ \\t]*合[ \\t]*计[^\\r\\n]*(?:\\r?\\n[ \\t]*)?\\(小写\\)[ \\t]*[:]?'),
        netAmount:subtotal.length === 2 ? readMoney(subtotal[0]) : null,
        taxAmount:subtotal.length === 2 ? readMoney(subtotal[1]) : null,
        seller:{name:pick(page, /(?:^|[ \t]{2,})销[ \t]*(?:售[ \t]*方?[ \t]*)?名称:[ \t]*(\S(?:.*?\S)?)(?=[ \t]{2,}|$)/gm)},
        serviceDate:dateByLabel(page, '(?:入住日期|入住时间|住宿日期|服务发生日期)'),
        summary:[...new Set(items)].slice(0, 5).join('、').slice(0, 200),
    };
}

// Read explicitly printed, single-page invoice labels only. Photos, mixed pages,
// and unfamiliar templates continue through the existing visual recognizer.
export function parseReimbursementPdfText(text) {
    const page = text.normalize('NFKC').replace(/\f[ \t\r\n]*$/, '');
    if (!page.trim() || page.includes('\f')) return null;
    const found = headings.flatMap(([type, pattern]) => Array.from(page.matchAll(pattern), match => [type, match[0].trim()]));
    if (found.length !== 1) return null;
    const numbers = new Set(Array.from(page.matchAll(/发\s*票\s*号\s*码[ \t]*:[ \t]*(\d{20})(?!\d)/g), match => match[1]));
    if (numbers.size > 1) return null;
    const [voucherType, documentTitle] = found[0];
    return {
        kind:'invoice', voucherType, documentTitle,
        invoiceNumber:numbers.values().next().value || '',
        issueDate:dateByLabel(page, '开[ \\t]*票[ \\t]*日[ \\t]*期'), currency:'CNY',
        ...(voucherType === 'rail_invoice' ? railFields(page) : vatFields(page)),
        confidence:{invoiceNumber:1,issueDate:1,serviceDate:1,travel:1,seller:1,summary:1,totalAmount:1,taxAmount:1},
    };
}
