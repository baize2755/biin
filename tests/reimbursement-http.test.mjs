import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculate} from '../lib/ledger.mjs';
import {useServer} from './reimbursement-fixture.mjs';

const command='/api/reimbursements/command';
const draft=(id,lines)=>({id,action:'save',expectedVersion:0,projectId:'project',contactId:'advancer',lines});
const line=(id,category,amount,extra={})=>({id,date:'2026-10-22',category,amount,purpose:category+'费用',merchant:category+'商家',
    receiptStatus:'待补票',attachments:[],...extra});

test('住宿 600、道具 320、停车 30，双端只入账三条成本一笔还款，月结后原明细补票', {timeout:20000}, async()=>useServer(async h=>{
    const {request,post,ok,records,put,upload,web,phone}=h;
    assert.equal((await request('/api/reimbursements',{headers:{}})).status,401);
    const invoices=await Promise.all([upload('酒店发票.png',6),upload('道具发票.png',3)]);
    const readInvoice=[];
    for(const file of invoices)readInvoice.push((await ok(await post('/api/receipts/recognize',{kind:'entry',entryType:'employee_expense',fileId:file.id}))).documents[0]);
    assert.equal(h.modelCalls(),2);
    assert.deepEqual(readInvoice.map(doc=>doc.fields.amount),[600,320]);
    assert.equal(readInvoice[0].fields.invoice,'00000000000000000006');
    assert.equal(readInvoice[1].fields.vat,6);
    const parking=await upload('停车订单.png',4,phone);
    const lines=[...readInvoice.map((doc,index)=>line('invoice-line-'+index,index?'道具':'住宿',doc.fields.amount,{
        receiptStatus:'已取得发票',invoiceNumber:doc.fields.invoice,invoiceDate:doc.issueDate,invoiceTax:doc.fields.vat,
        attachments:[{id:invoices[index].id,use:'invoice'}]})),line('parking-line','停车','30',{attachments:[{id:parking.id,use:'evidence'}]})];
    const id='example-reimbursement';
    const saved=await ok(await post(command,draft(id,lines),phone));
    assert.equal(saved.bill.lines.length,3);
    assert.equal(saved.bill.lines[0].date,'2026-10-22');
    assert.equal(saved.bill.lines[0].invoiceDate,'2026-11-07');
    assert.equal(calculate((await records()).records,'2026-11').projects[0].cost,0);
    assert.equal((await post(command,{action:'approve',id,expectedVersion:1,confirmed:true},{Authorization:'Bearer companion'})).status,403);
    const approval={action:'approve',id,expectedVersion:1,confirmed:true};
    const confirmed=await Promise.all([post(command,approval,web).then(ok),post(command,approval,phone).then(ok)]);
    assert.deepEqual(confirmed[0].bill.lines.map(l=>l.entryId),confirmed[1].bill.lines.map(l=>l.entryId));
    const before=await records();let result=calculate(before.records,'2026-11');
    assert.equal(result.projects[0].cost,95000);
    assert.equal(result.contacts[0].otherAp,95000);
    assert.equal(result.balance.pendingVat,0);
    const costEntries=before.records.filter(r=>r.type==='employee_expense');
    assert.deepEqual(costEntries.map(r=>Number(r.amount)).sort((a,b)=>a-b),[30,320,600]);
    const blocked=await post('/api/data',{revision:before.revision,ops:[{action:'save',record:{...costEntries[0],amount:99}}]});
    assert.equal(blocked.status,409);

    await put({id:'tax-2026-10',kind:'taxPeriod',month:'2026-10',confirmed:true,adjustment:0});
    await put({id:'close-2026-10',kind:'close',month:'2026-10',locked:true});
    const bank=await upload('950元银行回单.png',8);
    const paid=await ok(await post(command,{action:'repay',id,expectedVersion:2,confirmed:true,date:'2026-11-10',amount:'950',fileId:bank.id,bankRef:'TEST-950'},web));
    assert.equal(paid.bill.status,'paid');
    assert.equal(paid.bill.lines[2].receiptStatus,'待补票');
    const repeat=await ok(await post(command,{action:'repay',id,expectedVersion:2,confirmed:true,date:'2026-11-10',amount:'950',fileId:bank.id},phone));
    assert.equal(repeat.bill.payment.entryId,paid.bill.payment.entryId);
    const paidRecords=(await records()).records;
    result=calculate(paidRecords,'2026-11');
    assert.equal(result.projects[0].cost,95000);
    assert.equal(result.contacts[0].otherAp || 0,0);
    assert.equal(paidRecords.filter(r=>r.type==='repay_employee').length,1);
    assert.equal(result.journals.filter(j=>j.source===paid.bill.payment.entryId && j.lines.some(l=>l.account==='1002'&&l.amount===-95000)).length,1);

    const supplement=await upload('停车补开发票.png',9);
    const added=await ok(await post(command,{action:'supplement',id,expectedVersion:3,lineId:'parking-line',fileId:supplement.id,
        invoiceNumber:'00000000000000000009',invoiceDate:'2026-11-14',invoiceTax:'0.90'},phone));
    const updated=added.bill.lines[2];
    assert.equal(updated.amount,'30.00');assert.equal(updated.date,'2026-10-22');assert.equal(updated.entryId,paid.bill.lines[2].entryId);
    assert.equal(updated.receiptStatus,'已取得发票');assert.deepEqual(updated.attachments.map(f=>f.id),[parking.id,supplement.id]);
    const reviewed=await ok(await post(command,{action:'tax',id,expectedVersion:4,lineId:'parking-line',vatReview:'不可抵扣',incomeTaxReview:'可扣除',taxNote:'示例财务确认'},web));
    assert.equal(reviewed.bill.lines[2].vatReview,'不可抵扣');assert.equal(reviewed.bill.lines[2].incomeTaxReview,'可扣除');
    assert.deepEqual(calculate((await records()).records,'2026-11').journals,result.journals);
    const exported=await ok(await request(`/api/reimbursements/export?id=${id}`,{headers:phone}));
    assert.match(exported.name,/\.csv$/);assert.equal(exported.text.trim().split('\r\n').length,4);
    assert.equal(exported.text.match(/"950\.00"/g).length,1);assert.match(exported.text,/00000000000000000009/);
    const restoredView=await ok(await request(`/api/reimbursements?id=${id}`,{headers:phone}));
    assert.deepEqual(restoredView.bill,reviewed.bill);
    const audit=await ok(await request('/api/data?audit=1'));
    assert.ok(audit.audit.some(row=>row.action.includes('补票')&&row.recordId===id));
}));

test('已有还款关联一次，重复原件提示，跨端过期版本无部分写入', {timeout:20000}, async()=>useServer(async h=>{
    const {request,post,ok,records,put,upload,phone}=h;
    const existing={id:'bank-already',kind:'entry',type:'repay_employee',contactId:'advancer',date:'2026-11-10',amount:'100',doc:'PAY-001',evidence:'齐全'};
    await put(existing);
    const attachment=await upload('原付款凭证.png',2);
    const first=draft('first-reimbursement',[line('first-reim-row','停车','100',{attachments:[{id:attachment.id,use:'evidence'}]})]);
    await ok(await post(command,first));
    assert.equal((await post(command,first,phone)).status,409);
    const approved=await ok(await post(command,{action:'approve',id:first.id,expectedVersion:1,confirmed:true}));
    assert.deepEqual(approved.payments.map(p=>p.id),[existing.id]);
    const duplicateBank=await upload('另一个回单文件.png',5);
    assert.equal((await post(command,{action:'repay',id:first.id,expectedVersion:2,date:existing.date,amount:'100',fileId:duplicateBank.id,confirmed:true})).status,409);
    const paid=await ok(await post(command,{action:'repay',id:first.id,expectedVersion:2,entryId:existing.id,confirmed:true}));
    assert.equal(paid.bill.payment.entryId,existing.id);
    assert.deepEqual((await records()).records.find(r=>r.id===existing.id),existing);

    const duplicate=await upload('同一原件改名.png',2,phone);
    const other=draft('second-reimbursement',[line('second-reim-row','停车','100',{merchant:'另一个名字',attachments:[{id:duplicate.id,use:'evidence'}]})]);
    const result=await ok(await post(command,other,phone));
    assert.match(result.duplicates[0].message,/凭证原件相同/);
    assert.equal((await post(command,{action:'approve',id:other.id,expectedVersion:1,confirmed:true})).status,409);
    const repaired=await ok(await post(command,{...other,expectedVersion:1,lines:[line('second-reim-row','交通','100',{purpose:'=2+2',merchant:'独立交通商家'})]}));
    assert.deepEqual(repaired.duplicates,[]);
    const approvedOther=await ok(await post(command,{action:'approve',id:other.id,expectedVersion:2,confirmed:true}));
    assert.deepEqual(approvedOther.payments,[]);
    assert.equal((await post(command,{action:'repay',id:other.id,expectedVersion:3,entryId:existing.id,confirmed:true})).status,409);
    assert.equal((await records()).records.filter(r=>r.type==='repay_employee').length,1);
    const csv=await ok(await request('/api/reimbursements/export?id='+other.id));
    assert.match(csv.text,/"'=2\+2"/);
}));
