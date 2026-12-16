import {normalizeReceiptResult} from './receipts.mjs';
import {invoiceKey, validInvoiceNumber} from './reimbursements.mjs';

const types = {
    rail_invoice:['invoice','铁路电子客票'],
    invoice:['invoice','发票'],
    rail_ticket:['evidence','铁路行程凭证'],
    receipt:['evidence','收据 / 小票'],
    payment_proof:['evidence','付款凭证'],
    order:['evidence','订单'],
    other:[null,'类型待确认'],
};
const categoryPatterns = [
    ['住宿', /住宿|客房|酒店房费|房晚|宾馆房费/],
    ['道具', /道具|美术材料/],
    ['停车', /停车/],
    ['交通', /客运|出租车|网约车|车票|机票|铁路|燃油|过路费|通行费|地铁/],
    ['餐饮', /餐饮|工作餐|餐费|餐馆/],
    ['场地', /场地|影棚/],
    ['器材', /器材|摄影设备|灯光设备/],
];
const invoiceFields = new Set(['invoiceNumber','invoiceDate','invoiceTax']);
const clean = (value, limit=200) => typeof value==='string'
    ? value.normalize('NFKC').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,limit)
    : '';
const confident = (doc,key) => doc.confidence[key]>=.8;
const expensePurpose = summary => clean(summary).replace(/(^|、)\s*\*[^*\r\n]{1,35}\*\s*/g,'$1').trim();

function classify(raw) {
    const title=clean(raw.documentTitle||raw.invoiceType,100);
    const type=clean(raw.voucherType,30).toLowerCase();
    const kind=clean(raw.kind,20).toLowerCase();
    const railTitle=/铁路电子客票|铁路客运|火车票|购票信息单/.test(title);
    // The official title takes precedence when the model has called it a receipt.
    if (/电子发票\s*\(?\s*铁路电子客票/.test(title)) return 'rail_invoice';
    if (title==='铁路电子客票'&&kind==='invoice'&&typeof raw.invoiceNumber==='string'&&/^\d{20}$/.test(invoiceKey(raw.invoiceNumber))) return 'rail_invoice';
    if (railTitle && !/发票/.test(title)) return 'rail_ticket';
    if (/开票申请|发票查验|发票样例|待开票/.test(title)) return title.includes('订单')?'order':'other';
    if (/^(?:电子|增值税|数电|普通|专用)*发票/.test(title)) return 'invoice';
    if (type==='rail_invoice' && kind==='invoice' && !title) return 'rail_invoice';
    if (Object.hasOwn(types,type) && type!=='other' && type!=='rail_invoice') return type;
    if (kind==='invoice'||kind==='发票') return 'invoice';
    if (kind==='receipt'||kind==='收据'||/收据|小票/.test(title)) return 'receipt';
    if (/(付款|支付|收款).{0,4}(凭证|成功|记录)|交易明细|银行.{0,4}回单/.test(title)) return 'payment_proof';
    if (/订单/.test(title)) return 'order';
    return 'other';
}

function trainPurpose(raw,doc) {
    const from=clean(raw.travel?.from,40), to=clean(raw.travel?.to,40), train=clean(raw.travel?.train,10).toUpperCase();
    const trip=confident(doc,'travel') ? [from&&to?from+' → '+to:'', /^[A-Z]?\d{1,6}$/.test(train)?train:''].filter(Boolean) : [];
    return ['铁路客运',...trip].join(' · ');
}

export function reimbursementVoucher(result,today) {
    if (!Array.isArray(result?.documents)||!result.documents.length||result.documents.length>12||
        result.documents.some(doc=>!doc||Array.isArray(doc)||typeof doc!=='object')) throw Error('豆包未返回有效的票据条目');
    const entries=result.documents.map(raw=>{
        const type=classify(raw), [use]=types[type];
        let number=typeof raw.invoiceNumber==='string'&&use==='invoice'?invoiceKey(raw.invoiceNumber):'';
        if (type==='rail_invoice'&&!/^\d{20}$/.test(number)) number='';
        const rail=type==='rail_invoice'||type==='rail_ticket';
        const currency=clean(raw.currency,12);
        return {raw,type,use,rail,document:{...raw,invoiceNumber:number,kind:use==='invoice'?'invoice':use==='evidence'?'receipt':'other',
            currency:rail && ['', '¥'].includes(currency)?'CNY':currency}};
    });
    const [{raw,type,use,rail,document}]=entries;
    const number=document.invoiceNumber;
    if (entries.length>1 && !(validInvoiceNumber(number) && entries.every(row=>row.use==='invoice'&&row.document.invoiceNumber===number))) {
        return {use:null,label:'同一附件有多张票据',fields:{},notice:'请拆开上传，让每份票据对应一条明细。'};
    }
    const label=types[type][1], fields={};
    if (!use) return {use,label,fields,notice:'豆包暂未确认票据类型。可在附件处调整，并按凭证填写。'};
    // Preserve the recognized type even when none of the expense fields are legible.
    const normalized=normalizeReceiptResult({documents:entries.map(row=>({...row.document,invoiceType:label,
        summary:row.document.summary||label}))});
    const [doc]=normalized.documents;
    const numberConfirmed=validInvoiceNumber(number)&&confident(doc,'invoiceNumber');
    const merchant=use==='invoice'
        ? (confident(doc,'seller')&&clean(doc.seller.name)) || (confident(doc,'payee')&&clean(doc.payee.name))
        : (confident(doc,'payee')&&clean(doc.payee.name)) || (confident(doc,'seller')&&clean(doc.seller.name));
    if (merchant||rail) fields.merchant=merchant||'铁路客运';
    if (rail) {
        fields.category='交通';
        fields.purpose=trainPurpose(raw,doc);
    } else if (confident(doc,'summary')&&expensePurpose(raw.summary)) {
        fields.purpose=expensePurpose(raw.summary);
        const categories=categoryPatterns.filter(([,pattern])=>pattern.test(fields.purpose));
        if (categories.length===1) fields.category=categories[0][0];
    }

    const usableDate = key => confident(doc,key)&&doc[key]&&doc[key]<=today ? doc[key] : '';
    const issueDate=usableDate('issueDate');
    const happened=usableDate('serviceDate')||(rail?'':usableDate('paymentDate')||usableDate('documentDate'));
    if (happened||(!rail&&use==='invoice'&&issueDate)) fields.date=happened||issueDate;
    if (use==='invoice') {
        if (numberConfirmed) fields.invoiceNumber=number;
        if (issueDate) fields.invoiceDate=issueDate;
    }

    const state=clean(raw.paymentState,20).toLowerCase();
    const yuan=['CNY','RMB','人民币','¥'].includes(doc.currency);
    if (yuan && !doc.inconsistent && !doc.redInvoice && !['unpaid','refunded'].includes(state) && (type!=='order'||state==='paid')) {
        if (doc.totalAmount>0&&confident(doc,'totalAmount')) fields.amount=doc.totalAmount.toFixed(2);
        if (use==='invoice'&&doc.taxAmount!==null&&confident(doc,'taxAmount')) fields.invoiceTax=doc.taxAmount.toFixed(2);
    }
    const notice=Object.keys(fields).length
        ? (fields.date && !happened ? '已预填。费用发生日暂按开票日，请核对。' : '已预填可读信息，请按原件核对。')
        : '已识别票据类型。请按原件补填费用明细。';
    return {use,label,fields,notice};
}

// User overrides can classify an attachment, but never turn receipt data into tax fields.
export function voucherFieldsForUse(fields,use) {
    return use==='invoice' ? fields : Object.fromEntries(Object.entries(fields).filter(([key])=>!invoiceFields.has(key)));
}
