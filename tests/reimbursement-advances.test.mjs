import test from 'node:test';
import assert from 'node:assert/strict';
import {calculate} from '../lib/ledger.mjs';
import {useServer} from './reimbursement-fixture.mjs';

const rootId='advance-first', secondId='advance-second', expenseId='previous-expense';
const date='2026-11-23', now=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
const command='/api/reimbursements/command';
const entry=(id,type,amount,day=date,extra={})=>({id,kind:'entry',doc:id,type,amount,date:day,
    projectId:'project',contactId:'advancer',evidence:'齐全',rate:'0',...extra});
const grouping=id=>({id:'link-'+id,kind:'businessLink',rootId,entryId:id});
const monthBalances=records=>calculate(records,now().slice(0,7)).balances;

async function prepare(ctx,{previous=false,approved=false}={}){
    const {put,post,ok,upload,phone}=ctx;
    const first=entry(rootId,'producer_advance','3000.00','2026-11-20');
    const second=entry(secondId,'producer_advance','2000.00','2026-11-21');
    await put(first,second,grouping(secondId));
    if (previous) await put(entry(expenseId,'producer_expense','3680.00'),grouping(expenseId));
    const file=await upload('住宿原件.png',6);
    const lines=[
        ['hotel-test-line','住宿','住宿费用','1200.00'],
        ['prop-test-line','道具','道具费用','2300.00'],
        ['parking-test-line','停车','停车费用','180.00']
    ].map(([id,category,purpose,amount],index)=>({id,date,category,purpose,merchant:'测试商家 '+index,amount,
        attachments:index===0?[{id:file.id,use:'invoice'}]:[],
        receiptStatus:index===0?'已取得发票':'待补票',invoiceNumber:index===0?'0000123456':'',invoiceTax:index===0?'12.00':'',invoiceDate:index===0?date:''}));
    const {bill}=await ok(await post(command,{action:'save',id:'test-advance-bill',expectedVersion:0,projectId:'project',contactId:'advancer',lines},phone));
    if (!approved) return bill;
    return (await ok(await post(command,{action:'approve',id:bill.id,expectedVersion:bill.version,confirmed:true}))).bill;
}

function input(bill,action,extra={}){
    return {action,id:bill.id,expectedVersion:bill.version,advanceIds:[secondId,rootId],expenseIds:[],...extra};
}
async function preview(ctx,bill,extra={}){
    return (await ctx.ok(await ctx.post(command,input(bill,'preview-advance',extra),ctx.phone))).preview;
}
async function commit(ctx,bill,review,extra={}){
    return ctx.post(command,input(bill,'settle-advance',{expectedRevision:review.revision,confirmed:true,...extra}),ctx.phone);
}
async function auditResult(ctx,bill,review){
    assert.equal(bill.status,'advance_settled');
    assert.equal(bill.payment,undefined);
    assert.deepEqual(bill.advanceSettlement.allocations,[{advanceId:rootId,amount:'3000.00'},{advanceId:secondId,amount:'680.00'}]);
    assert.deepEqual(review.allocations.map(row=>row.amount),['3000.00','680.00']);
    assert.equal(review.remaining,'1320.00');
    assert.equal(bill.lines.length,3);
    assert.equal(bill.lines[0].attachments[0].name,'住宿原件.png');
    assert.equal(bill.lines[2].receiptStatus,'待补票');
    const {group}=await ctx.ok(await ctx.request('/api/business?id='+rootId));
    assert.equal(group.remaining,132000);
    assert.equal(group.measures.find(row=>row.label==='已核销').value,368000);
    assert.equal(group.advanceBills[0].id,bill.id);
    const status=await ctx.ok(await ctx.request('/api/business?id='+bill.id));
    assert.equal(status.group.state,'已用备用金核销');
    assert.equal(status.group.remaining,0);
    const position=await ctx.ok(await ctx.request('/api/projects/position?id=project'));
    const byKey=Object.fromEntries(position.metrics.map(row=>[row.key,row.value]));
    assert.equal(byKey.cost,368000);
    assert.equal(byKey.employee,0);
    assert.equal(byKey.paid,500000);
    const {records}=await ctx.records();
    const balances=monthBalances(records);
    assert.equal(balances['1221'],132000);
    assert.equal(balances['2241']??0,0);
    assert.equal(records.filter(row=>row.type==='repay_employee').length,0);
    return records;
}

test('新报销单多笔预支核销，保留原票，防重复提交和超额退回',async()=>{
    await useServer(async ctx=>{
        const {put,request,post,ok,records}=ctx;
        const bill=await prepare(ctx);
        await put({id:'other-person',kind:'contact',name:'另一制片人',role:'制片'},
            entry('other-advance','producer_advance','10000.00',date,{contactId:'other-person'}));
        const detail=await ok(await request('/api/reimbursements?id='+bill.id));
        assert.deepEqual(detail.advanceOptions.advances.map(row=>row.id),[rootId,secondId]);
        const companion={Authorization:'Bearer companion'};
        assert.equal((await ok(await request('/api/reimbursements?id='+bill.id,{headers:companion}))).advanceOptions,undefined);
        assert.equal((await post(command,input(bill,'preview-advance'),companion)).status,403);
        assert.equal((await post(command,input(bill,'preview-advance',{advanceIds:[rootId]}))).status,400);
        assert.equal((await post(command,input(bill,'preview-advance',{advanceIds:['other-advance']}))).status,400);
        assert.equal((await post(command,input(bill,'preview-advance',{advanceIds:[rootId,rootId]}))).status,400);
        const unrelated=await records();
        await ok(await post('/api/data',{revision:unrelated.revision,reason:'清理本测试预支',
            ops:[{action:'delete',record:unrelated.records.find(row=>row.id==='other-advance')}]}));

        const stale=await preview(ctx,bill);
        await put({id:'irrelevant-contact',kind:'contact',name:'本批无关',role:'其他'});
        assert.equal((await commit(ctx,bill,stale)).status,409);
        const review=await preview(ctx,bill);
        const saved=(await ok(await commit(ctx,bill,review))).bill;
        assert.equal((await ok(await commit(ctx,bill,review))).bill.version,saved.version);
        const data=await auditResult(ctx,saved,review);
        assert.equal(data.filter(row=>row.type==='producer_expense').length,3);
        assert.equal(data.filter(row=>row.type==='employee_expense').length,0);
        const snap=await records();
        assert.equal((await post('/api/data',{revision:snap.revision,reason:'原记录受关联保护',
            ops:[{action:'delete',record:data.find(row=>row.id===rootId)}]})).status,409);
        assert.equal((await post('/api/data',{revision:snap.revision,ops:[{action:'save',record:entry('too-much','producer_return','1320.01')}]})).status,400);
        await put(entry('actual-return','producer_return','1320.00'),grouping('actual-return'));
        assert.equal((await ok(await request('/api/business?id='+rootId))).group.remaining,0);
    });
});

test('已审核旧单关联已有核销，以当期更正凭证消除重复入账，保持已月结分录',async()=>{
    await useServer(async ctx=>{
        const bill=await prepare(ctx,{approved:true,previous:true});
        const {put,post,ok,records,request,upload}=ctx;
        await put({kind:'entry',id:'extra-capital',type:'capital',doc:'CAP-002',date:'2026-10-02',
            amount:'6000.00',contactId:'advancer',evidence:'齐全'});
        await put({kind:'taxPeriod',id:'tax-2026-11',month:'2026-11',adjustment:0,confirmed:true},
            {kind:'close',id:'close-2026-11',month:'2026-11',locked:true});
        const original=(await records()).records;
        const initial=calculate(original,'2026-11').journals;
        const selection={expenseIds:[expenseId]};
        const review=await preview(ctx,bill,selection);
        const {bill:saved,advanceReceipt}=await ok(await commit(ctx,bill,review,selection));
        const data=await auditResult(ctx,saved,review);
        assert.deepEqual(calculate(data,'2026-11').journals,initial);
        assert.equal(data.filter(row=>row.type==='producer_expense').length,1);
        assert.equal(data.filter(row=>row.kind==='adjustment').length,1);
        assert.ok(advanceReceipt.correction.doc.includes(bill.code));
        assert.equal(advanceReceipt.expenses[0].id,expenseId);
        assert.equal((await post(command,input(saved,'repay',{confirmed:true}))).status,400);
        const pdf=await upload('停车补票.png',9);
        const out=await ok(await post(command,input(saved,'supplement',{lineId:saved.lines[2].id,fileId:pdf.id,invoiceNumber:'0000999123',invoiceTax:'1.25',invoiceDate:date})));
        assert.equal(out.bill.lines[2].receiptStatus,'已取得发票');
        const csv=await ok(await request('/api/reimbursements/export?id='+bill.id));
        assert.ok(csv.text.includes('0000999123')&&csv.text.includes('已用备用金核销')&&csv.text.includes(expenseId));
    });
});

test('已做手工更正的报销单沿用原调整凭证，禁止隐式重复冲回',async()=>{
    await useServer(async ctx=>{
        const bill=await prepare(ctx,{approved:true,previous:true});
        const correction={id:'manual-adjustment',kind:'adjustment',doc:'FIN-01',date:now(),projectId:'project',contactId:'advancer',
            memo:'更正重复垫付 '+bill.code,lines:[{account:'2241',debit:'3680.00',credit:'0.00'},{account:'1405',debit:'0.00',credit:'3680.00'}]};
        const selection={expenseIds:[expenseId]};
        await ctx.put({...correction,lines:[{account:'2241',debit:'1000.00',credit:'0.00'},{account:'1405',debit:'0.00',credit:'1000.00'}]});
        assert.equal((await commit(ctx,bill,await preview(ctx,bill,selection),selection)).status,409);
        await ctx.put(correction);
        const review=await preview(ctx,bill,selection);
        assert.equal((await commit(ctx,bill,review,selection)).status,409);
        const saved=(await ctx.ok(await commit(ctx,bill,review,{...selection,correctionId:correction.id}))).bill;
        const data=await auditResult(ctx,saved,review);
        assert.equal(data.filter(row=>row.kind==='adjustment').length,1);
        assert.equal(saved.advanceSettlement.correctionId,correction.id);
    });
});

test('已审核但尚未登记核销时改用预支，沿用已入账的项目费用',async()=>{
    await useServer(async ctx=>{
        const bill=await prepare(ctx,{approved:true});
        const review=await preview(ctx,bill);
        const saved=(await ctx.ok(await commit(ctx,bill,review))).bill;
        const data=await auditResult(ctx,saved,review);
        assert.equal(data.filter(row=>row.type==='producer_expense').length,0);
        assert.equal(data.filter(row=>row.kind==='adjustment')[0].lines[1].account,'1221');
    });
});
