import assert from 'node:assert/strict';
import {test} from 'node:test';
import {reimbursementVoucher} from '../lib/reimbursement-vouchers.mjs';
import {parseReimbursementPdfText} from '../lib/reimbursement-pdf.mjs';
import {railway,parkingReceipt,transferProof} from './reimbursement-fixture.mjs';

const classify=(...documents)=>reimbursementVoucher({documents},'2026-11-25');

const railText=[
    '             电子发票（铁路电子客票）',
    '发票号码:00000000000000012345                               开票日期:2026年11月25日',
    '       甲地站                 D18              乙地站',
    '2026年11月22日   17:10开      13车003号',
    '票价:￥299.00',
    '电子客票号:示例行程号',
].join('\n');

const vatText=[
    ' 电子发票（增值税专用发票）        发票号码：00000000000000054321',
    '                                   开票日期：2026年11月24日',
    '购 名称：样例公司                销 名称：样例住宿供应商',
    '项目名称            规格型号         金 额       税率/征收率   税 额',
    '*生产生活服务*住宿费      双床房         317.12      6%            19.03',
    '       合       计                       ¥317.12                  ¥19.03',
    '价税合计（大写）            示例大写金额             （小写）¥336.15',
].join('\n');

test('铁路原始 PDF 版式按票价和开行日填写，独立保留开票日',()=>{
    const doc=parseReimbursementPdfText(railText+'\n\f');
    assert.deepEqual(classify(doc).fields,{
        merchant:'铁路客运',category:'交通',purpose:'铁路客运 · 甲地 → 乙地 · D18',
        date:'2026-11-22',invoiceDate:'2026-11-25',invoiceNumber:'00000000000000012345',amount:'299.00',
    });
    assert.equal(parseReimbursementPdfText(railText.replace('票价:￥299.00','票价:\n   ￥299.00')).totalAmount,299);
    assert.equal(parseReimbursementPdfText(railText.replace('票价:￥299.00','票价: 2026-11-23')).totalAmount,null);
    const conflict=parseReimbursementPdfText(railText+'\n票价:￥699.00');
    assert.equal(conflict.totalAmount,null);
    assert.equal(conflict.amountConflict,true);
    assert.equal(classify(parseReimbursementPdfText(railText+'\n已退款')).fields.amount,undefined);
});

test('住宿发票用服务名称归类，用价税合计小写填写金额',()=>{
    const doc=parseReimbursementPdfText(vatText);
    assert.deepEqual(classify(doc).fields,{
        merchant:'样例住宿供应商',purpose:'住宿费',category:'住宿',date:'2026-11-24',
        invoiceNumber:'00000000000000054321',invoiceDate:'2026-11-24',amount:'336.15',invoiceTax:'19.03',
    });
    assert.equal(classify(parseReimbursementPdfText(vatText.replace('336.15','336.16'))).fields.amount,'336.16');
    assert.equal(classify(parseReimbursementPdfText(vatText.replace('336.15','436.15'))).fields.amount,undefined);
    assert.equal(parseReimbursementPdfText(vatText+'\f'+railText),null);
    assert.equal(parseReimbursementPdfText(vatText+'\n'+railText),null);
});

test('铁路发票识别出真实行程发生日、开票日与全票号',()=>{
    const result=classify(railway);
    assert.equal(result.use,'invoice');
    assert.deepEqual(result.fields,{
        merchant:'铁路客运',purpose:'铁路客运 · 杭州 → 北京 · D18',category:'交通',date:'2026-11-22',
        invoiceDate:'2026-11-25',invoiceNumber:'00123456789012345678',amount:'299.00',
    });
    assert.equal(classify({...railway,invoiceNumber:'P0001684202026'}).fields.invoiceNumber,undefined);
    assert.equal(classify({...railway,serviceDate:''}).fields.date,undefined);
});

test('纸质收据、付款记录和普通行程单填写费用，保留待补票',()=>{
    assert.equal(classify(parkingReceipt).use,'evidence');
    assert.equal(classify(parkingReceipt).fields.merchant,'样例停车场');
    assert.equal(classify(parkingReceipt).fields.invoiceTax,undefined);
    assert.equal(classify(transferProof).label,'付款凭证');
    assert.equal(classify(transferProof).fields.amount,'70.00');
    const ticket=classify({...railway,documentTitle:'铁路购票信息单',invoiceNumber:'P0001684202026'});
    assert.equal(ticket.use,'evidence');
    assert.equal(ticket.fields.amount,'299.00');
    assert.equal(ticket.fields.invoiceNumber,undefined);
    assert.equal(ticket.fields.invoiceDate,undefined);
});

test('未实付、退款、币种不符和混合文档都不会自动填错金额',()=>{
    const order={...transferProof,kind:'receipt',voucherType:'order',documentTitle:'订单详情'};
    assert.equal(classify(order).fields.amount,'70.00');
    for(const paymentState of ['unpaid','unknown','refunded']){
        const draft=classify({...order,paymentState});
        assert.equal(draft.use,'evidence');
        assert.equal(draft.fields.amount,undefined);
    }
    assert.equal(classify({...parkingReceipt,currency:'USD'}).fields.amount,undefined);
    assert.equal(classify({...railway,totalAmount:-299}).fields.amount,undefined);
    assert.equal(classify({...railway,confidence:{totalAmount:.5}}).fields.amount,undefined);
    assert.deepEqual(classify(parkingReceipt,railway).fields,{});
    assert.equal(classify({kind:'other',documentTitle:'电子发票开票申请',totalAmount:100}).use,null);
    assert.deepEqual(classify({kind:'other',documentTitle:'制片合同',totalAmount:10000,confidence:{totalAmount:.99}}).fields,{});
    assert.throws(()=>classify('未解析的文本'),/有效的票据条目/);
});
