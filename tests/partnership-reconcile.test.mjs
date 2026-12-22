import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertPartnershipExpense, partnershipReconciliation} from '../lib/partnership-reconcile.mjs';

const expense = {
  id:'e1', title:'共同费用', amountCents:1000000, ref:'entry-x', invoice:'received', taxCents:60000,
  parts:[{code:'160001',state:'verified',amountCents:840000},{code:'160002',state:'verified',amountCents:160000}]
};
const item = {
  id:'p1', title:'合拍项目', projectId:'project', owner:'160001', status:'settled', expenseCents:1000000,
  my:{code:'160001',bps:8400,paidCents:840000,pendingCents:0,dueCents:0,payoutCents:2520000,profitCents:1680000,expectedProfitCents:1680000},
  expenses:[expense]
};
const project = {id:'project',kind:'project'};
const entry = {id:'x',kind:'entry',type:'vendor_ap',amount:'10000.00',vat:'600.00',invoice:'INV-12',date:'2026-03-04',doc:'F-12',projectId:'project'};
const review = (records, exp=expense) => partnershipReconciliation(records,[{...item,expenses:[exp]}])[0].rows[0];

test('合伙对账 · 关联费用必须是本项目已保存的相同金额费用，手工录入不可伪造关联', () => {
  assert.doesNotThrow(()=>assertPartnershipExpense([project,entry],project.id,expense));
  for (const records of [[entry],[project],[project,{...entry,projectId:'another'}],[project,{...entry,kind:'labor'}],
    [project,{...entry,type:'sale_bank'}],[project,{...entry,type:'pay_vendor'}],[project,{...entry,amount:'9999.99'}],
    [project,{...entry,amount:'10000.001'}]]) {
    assert.throws(()=>assertPartnershipExpense(records,project.id,expense),{status:409});
  }
  for (const ref of ['', 'manual-match', 'x']) {
    assert.doesNotThrow(()=>assertPartnershipExpense([project,entry],project.id,{...expense,ref}));
    assert.deepEqual(review([project,entry],{...expense,ref}).notes,['未关联本地流水']);
  }
  const wrong = review([project,{...entry,projectId:'other'}]);
  assert.match(wrong.notes.join(), /找不到/);
  assert.equal(wrong.invoiceNo,'');
  assert.equal(wrong.doc,'');
});

test('合伙对账 · 收票与分摊按全额核对，提示含税额差异，关联报销凭证只取本项目', () => {
  const records = [project,entry];
  const before = structuredClone(records);
  const row = review(records);
  assert.deepEqual(row.notes,[]);
  assert.equal(row.mine,840000);
  assert.equal(row.localGross,1000000);
  assert.equal(row.localTax,60000);
  assert.equal(row.invoiceNo,'INV-12');
  assert.deepEqual(before, records);
  const mismatch = review([project,{...entry,invoice:'',amount:'9000',vat:'0',evidence:'待补'}]);
  assert.deepEqual(mismatch.notes,['流水金额与分摊总额不一致','本地凭证待补','已标收票，缺本地票号','票面税额有差异']);
  const bill = {kind:'projectReimbursement',status:'posted',projectId:project.id,
    lines:[{entryId:'x',receiptStatus:'已取得发票',invoiceNumber:'RECEIPT-12',invoiceTax:600}]};
  const posted = [project,{...entry,type:'employee_expense',invoice:'',vat:''}];
  assert.deepEqual(review([...posted,bill]).notes,[]);
  assert.equal(review([...posted,bill]).invoiceNo,'RECEIPT-12');
  assert.equal(review([...posted,{...bill,projectId:'other'}]).invoiceNo,'');
  assert.equal(review([...posted,{...bill,status:'draft'}]).localTax,null);
  assert.deepEqual(review(records,{...expense,invoice:'none'}).notes,['请复核无需开票标记']);
});

test('合伙对账 · 只列执行中与已清分，受邀方不碰对方票据，未清分与零利润不同', () => {
  const partner = {...item, status:'active',
    my:{...item.my,code:'160002',bps:1600,paidCents:160000,payoutCents:0,profitCents:0,expectedProfitCents:320000}};
  const [view] = partnershipReconciliation([project,entry],
    [{...item,status:'inviting'},partner,{...item,status:'cancelled'}]);
  assert.equal(view.owner,false);
  assert.equal(view.payout,null);
  assert.equal(view.profit,null);
  assert.equal(view.expected,320000);
  assert.equal(view.rows[0].mine,160000);
  assert.equal(view.rows[0].invoiceNo,'');
  assert.equal(view.rows[0].localTax,null);
  assert.equal(JSON.stringify(view).includes('F-12'),false);
  assert.throws(()=>partnershipReconciliation([project,entry],[{...item,expenseCents:1}]));
  assert.throws(()=>partnershipReconciliation([project,entry],[{...item,my:{...item.my,profitCents:1}}]));
  assert.throws(()=>partnershipReconciliation([project,entry],
    [{...partner,my:{...partner.my,paidCents:0,pendingCents:160000}}]));
  const [loss] = partnershipReconciliation([project,entry],
    [{...item,my:{...item.my,payoutCents:0,profitCents:-840000}}]);
  assert.equal(loss.payout,0);
  assert.equal(loss.profit,-840000);
});
