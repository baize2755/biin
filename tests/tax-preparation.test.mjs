import test from 'node:test';
import assert from 'node:assert/strict';
import {calculate,DEFAULTS,validateRecord} from '../lib/ledger.mjs';
import {parseFen,reconciliations,mergeReview,referenceDeadline,adServiceFee,taxReview,reviewSheets,taxWorkbook} from '../lib/tax-preparation.mjs';

const settings={kind:'settings',id:'settings',...DEFAULTS,name:'某广告公司',city:'杭州',startDate:'2026-01-01'};
function entry(id,type,amount,extra={}) {
 return {kind:'entry',id,doc:id,type,amount,date:'2026-03-02',contactId:'v',rate:6,evidence:'齐全',...extra};
}
function run(records=[],month='2026-03'){
 const all=[settings,...records];return taxReview(all,calculate(all,month),month);
}
test('账实核对用人民币分，空值和零不同，保留负差额',()=>{
 assert.equal(parseFen('0.10'),10);assert.equal(parseFen('-0.01'),-1);
 assert.equal(parseFen(' '),null);assert.throws(()=>parseFen('0.001'));assert.throws(()=>parseFen('1e5'));
 const lines=reconciliations({output:100,input:23,bank:0},{output:'0.99',input:'',bank:'0'});
 assert.equal(lines[0].diff,-1);assert.equal(lines[1].diff,null);assert.equal(lines.at(-1).diff,0);
});
test('更新外部金额撤销旧确认，保留已有计税参数，新增核对草稿符合数据层校验',()=>{
 const t={id:'tax-2026-03',kind:'taxPeriod',month:'2026-03',confirmed:true,adjustment:25,otherTaxes:1,deskReview:{input:'50.00'}};
 const a=mergeReview([t],t.month,{input:'50',note:'已复核'}),b=mergeReview([t],t.month,{input:'51'});
 assert.equal(a.confirmed,true);assert.equal(b.confirmed,false);assert.equal(a.adjustment,25);assert.equal(b.otherTaxes,1);
 assert.equal(t.confirmed,true);
 const added=mergeReview([],t.month,{due:'0.05'});assert.deepEqual(validateRecord(added,[settings,added]),[]);
 assert.equal(added.deskReview.due,'0.05');assert.throws(()=>mergeReview([],t.month,{bank:'1.333'}));
});
test('只使用已核实的 2026 年参考期限，区分所属期与申报月',()=>{
 assert.equal(referenceDeadline('2025-12'),'2026-01-20');assert.equal(referenceDeadline('2026-01'),'2026-02-24');
 assert.equal(referenceDeadline('2026-11'),'2026-12-15');assert.equal(referenceDeadline('2026-12'),'');
});
test('广告计费先减符合条件的发布费，未核实的减征率不默认套用',()=>{
 assert.equal(adServiceFee({gross:'100000',eligible:'10000',reduction:''}),null);
 assert.deepEqual(adServiceFee({gross:'100000',eligible:'10000',reduction:'50'}),{net:9000000,raw:270000,estimate:135000});
 assert.throws(()=>adServiceFee({gross:1,eligible:2,reduction:0}));
 assert.throws(()=>adServiceFee({gross:100,eligible:0,reduction:60}));
});
test('预收、回款、待认证和实缴不重复计算销项、净进项或收入',()=>{
 const d=run([entry('1','receive_advance',10600),entry('2','advance_sale',10600,{invoice:'001'}),entry('3','sale_ar',10600,{invoice:'002'}),
 entry('4','receive_ar',10600),entry('5','mgmt_bank',5300,{invoice:'003',deductible:true}),entry('6','deduct_vat',200),entry('7','transfer_vat',50),entry('8','pay_vat',300)]);
 assert.equal(d.totals.output,120000);assert.equal(d.totals.input,15000);assert.equal(d.totals.due,105000);
 assert.equal(d.items[2].pending,30000);assert.equal(d.payments.length,1);assert.equal(d.quarterToDate.qTurnover,2000000);assert.equal(d.tax.sales,2000000);
 assert.equal(d.issues.some(i=>i.title.includes('汇总与业务')),false);
});
test('跨期勾选形成留抵，销售红字冲减',()=>{
 const d=run([entry('1','mgmt_ap',10600,{date:'2026-01-12',deductible:true}),entry('2','deduct_vat',600,{date:'2026-02-13'}),
 entry('3','sale_ar',10600),entry('4','discount',1060)]);
 assert.equal(d.tax.openingCarry,60000);assert.equal(d.tax.output,54000);assert.equal(d.tax.due,0);assert.equal(d.tax.carry,6000);
 assert.equal(d.items[1].output,-6000);assert.equal(d.items[1].gross,-106000);
});
test('跨期同票与报销联查，单据自带的自动流水仅算一次，不与销项混查',()=>{
 const line={id:'L1',entryId:'1',date:'2026-03-01',invoiceNumber:' ００１ ',receiptStatus:'已取得发票',invoiceTax:'2',amount:'106',category:'餐饮',vatReview:'可抵扣',incomeTaxReview:'待确认'};
 const bill={kind:'projectReimbursement',id:'bx',code:'BX-1',status:'approved',lines:[line]};
 const own=entry('1','employee_expense',106,{invoice:'001',reimbursementId:'bx'}),sale=entry('2','sale_bank',106,{invoice:'001'});
 const a=run([bill,own,sale]);
 assert.equal(a.receipts.length,1);assert.equal(a.issues.some(i=>i.title.startsWith('同一')),false);
 assert(a.issues.some(i=>i.title==='餐饮进项需复核'));assert(a.issues.some(i=>i.title==='核实报销进项入账'));
 const b=run([bill,own,sale,entry('prev','mgmt_bank',106,{invoice:'001',date:'2026-02-01'})]);
 assert.equal(b.issues.filter(i=>i.title==='同一采购票号出现 2 次').length,1);
});
test('工资按实付日汇总，未发放的工资不混入扣缴明细，任职信息不出现在底稿',()=>{
 const e={kind:'employee',id:'staff',name:'敏感姓名',document:'NO_PERSONAL_DOC',joinDate:'2026-01-01'};
 const payroll={kind:'payroll',id:'w1',month:'2026-02',employeeId:e.id,payDate:'2026-03-12',gross:20000,actualPit:15};
 const d=run([e,payroll,{...payroll,id:'w2',month:'2026-03',payDate:''}]);
 assert.equal(d.totals.pit,1500);assert.equal(d.staff.length,1);
 const txt=Buffer.from(taxWorkbook(d)).toString();
 assert(!txt.includes('NO_PERSONAL_DOC'));assert(!txt.includes('敏感姓名'));
});
test('手工税费分录产生复核差额，账本总额保持不变',()=>{
 const d=run([{id:'adj',kind:'adjustment',date:'2026-03-01',doc:'A',lines:[{account:'2221o',credit:18},{account:'1122',debit:18}]}]);
 assert.equal(d.tax.output,1800);assert.equal(d.items.length,0);
 assert(d.issues.some(i=>i.title==='税务汇总与业务明细存在差额'));
});
test('季度边界合理，启用前禁止导出',()=>{
 const d=run([entry('3','sale_bank',10600),entry('4','sale_bank',5300,{date:'2026-04-15'})],'2026-06');
 assert.equal(d.quarterToDate.qTurnover,500000);assert.equal(d.ytd.revenue,1500000);assert.equal(d.quarterToDate.complete,true);
 assert.equal(run([],'2026-05').quarterToDate.complete,false);
 const early=run([],'2025-12');assert.equal(early.monthActive,false);assert.throws(()=>taxWorkbook(early));
});
test('XLSX 九表结构、发票号精度、公式文本与特殊字符安全保留',()=>{
 const d=run([entry('1','sale_bank',106,{invoice:'00123456789012345678'})]);
 const sheets=reviewSheets(d,{note:'=1+1 & <test>'});
 assert.equal(sheets.length,9);
 const bytes=Buffer.from(taxWorkbook(d,{note:'=1+1 & <test>'}));
 assert.equal(bytes.readUInt32LE(0),0x04034b50);assert.equal(bytes.readUInt32LE(bytes.length-22),0x06054b50);
 assert.equal(bytes.readUInt16LE(bytes.length-12),14);
 const content=bytes.toString();
 assert(content.includes('00123456789012345678'));assert(content.includes('=1+1 &amp; &lt;test&gt;'));assert(!content.includes('<f>'));
 assert.throws(()=>taxWorkbook(d,{input:'1.9999'}));
});