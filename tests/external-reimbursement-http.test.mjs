import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {useServer,png} from './reimbursement-fixture.mjs';
import {calculate} from '../lib/ledger.mjs';
import {LocalStore,OWNER} from '../desktop/store.mjs';
import {createExternalReimbursements} from '../cloud/external-reimbursements.mjs';

const admin='/api/reimbursements/external', page='/external-reimbursement/';
const bankRoute='/api/reimbursements/bank-account';
const visitor=fragment=>({'X-Reimbursement-Link':fragment,'X-Submission-Nonce':randomBytes(16).toString('hex')});
const person={type:'个人',name:'外部制片甲',phone:'13800000001',email:'production@example.test'};
const account={holderName:'测试收款甲',bankName:'样例银行测试支行',accountNumber:'00123456789012345678'};
const payment={...account,consent:true};
const lines=[
    {date:'2026-10-22',category:'住宿',merchant:'测试旅馆',purpose:'当晚住宿',amount:'600',receiptStatus:'已取得发票',
        attachments:[{part:'file-0',use:'invoice'}]},
    {date:'2026-10-23',category:'道具',merchant:'测试道具铺',purpose:'拍摄道具',amount:'320',receiptStatus:'待补票',attachments:[]},
    {date:'2026-10-24',category:'停车',merchant:'测试停车场',purpose:'剧组停车',amount:'30',receiptStatus:'待补票',
        attachments:[{part:'file-1',use:'evidence'}]},
];
function uploadForm({contact=person,bank=payment,expenses=lines,first=png}={}){
    const form=new FormData();
    form.append('submission',JSON.stringify({contact,payment:bank,lines:expenses,projectId:'other-project',contactId:'advancer',status:'approved'}));
    if(expenses[0].attachments?.length)form.append('file-0',new File([first,Uint8Array.of(6)],'住宿发票.png',{type:'image/png'}));
    if(expenses[2]?.attachments?.length)form.append('file-1',new File([png,Uint8Array.of(4)],'停车订单.png',{type:'image/png'}));
    return form;
}
const taxNotReviewed=line=>line.vatReview==='待确认' && line.incomeTaxReview==='待确认';

test('外链只收指定项目的一单，移动会话在审核前收不到任何账务写入', {timeout:15000}, async()=>useServer(async h=>{
    const companion={Authorization:'Bearer companion'};
    const before=await h.records();
    await h.put({id:'other-project',kind:'project',code:'pending',name:'私有项目乙',contract:0,budget:50,rate:6,status:'制作中'});
    const afterProjects=await h.records();
    assert.equal((await h.request(admin,{headers:{}})).status,401);
    assert.equal((await h.request(admin,{headers:companion})).status,403);
    assert.equal((await h.post(admin,{action:'create',projectId:'project',hours:24},companion)).status,403);
    const create=await h.ok(await h.post(admin,{action:'create',projectId:'project',hours:24,label:'本次摄制'}));
    assert.match(create.fragment,/^[A-Za-z0-9_-]{43}$/);
    const guest=visitor(create.fragment);
    const html=await h.request(page,{headers:{}});
    assert.equal(html.status,200);
    assert.equal(html.headers.get('cache-control'),'no-store');
    assert.equal(html.headers.get('referrer-policy'),'no-referrer');
    assert.match(html.headers.get('content-security-policy'),/frame-ancestors 'none'/);
    assert.doesNotMatch(await html.text(),/bridge\.js|account-session|api\/data|私有项目乙/);
    const ctx=await h.ok(await h.request(page+'context',{method:'POST',headers:guest}));
    assert.deepEqual(Object.keys(ctx).sort(),['categories','expiresAt','label','limits','today']);
    assert.equal(ctx.label,'本次摄制');
    for(const route of ['/api/info','/api/data?audit=1','/api/reimbursements','/api/backup',admin]){
        assert.equal((await h.request(route,{headers:guest})).status,401);
    }
    assert.equal((await h.post('/api/receipts/recognize',{fileId:'unsupported'},guest)).status,401);
    for(const bank of [null,{...payment,consent:false},{...payment,accountNumber:'仅有姓名'}]){
        assert.equal((await h.request(page+'submit',{method:'POST',headers:guest,body:uploadForm({bank})})).status,400);
    }
    const invalid=await h.request(page+'submit',{method:'POST',headers:guest,body:uploadForm({first:Buffer.from('not an image')})});
    assert.equal(invalid.status,415);
    assert.equal((await h.request(page+'context',{method:'POST',headers:guest})).status,200);
    const send=()=>h.request(page+'submit',{method:'POST',headers:guest,body:uploadForm()});
    const receipts=await Promise.all([send(),send()]);
    assert.ok(receipts.every(result=>[200,429].includes(result.status)));
    const sent=await h.ok(receipts.find(result=>result.ok));
    assert.deepEqual(Object.keys(sent).sort(),['ok','receipt']);
    assert.match(sent.receipt,/^BXW-[0-9A-F]{16}$/);
    assert.deepEqual(await h.ok(await send()),sent);
    assert.equal((await h.request(page+'submit',{method:'POST',headers:visitor(create.fragment),body:uploadForm()})).status,410);
    assert.equal((await h.request(page+'context',{method:'POST',headers:guest})).status,410);
    assert.deepEqual(await h.records(),afterProjects);
    assert.equal(h.modelCalls(),0);

    const db=new DatabaseSync(path.join(h.dir,'data','filmledger.sqlite3'),{readOnly:true});
    try{
        assert.equal(db.prepare('SELECT count(*) AS count FROM ledger_external_files').get().count,2);
        assert.equal(db.prepare('SELECT count(*) AS count FROM ledger_uploads').get().count,0);
        const row=db.prepare('SELECT digest,payload FROM ledger_external_invites').get();
        assert.equal(row.digest.length,64);assert.notEqual(row.digest,create.fragment);
        assert.doesNotMatch(row.payload,/other-project|advancer|approved/);
        assert.ok(JSON.parse(row.payload).bankEnvelope);
        assert.ok(!row.payload.includes(account.accountNumber)&&!row.payload.includes(account.bankName));
        const keyFile=path.join(h.dir,'reimbursement-bank.key');
        if(process.platform==='win32'){
            const acl=JSON.parse(execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
              '$a=[System.IO.File]::GetAccessControl($env:FILE_TO_CHECK); $id=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value; @{protected=$a.AreAccessRulesProtected; rules=$a.Access.Count; ownerOnly=($a.Access[0].IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value -eq $id)}|ConvertTo-Json -Compress'],
              {env:{...process.env,FILE_TO_CHECK:keyFile},windowsHide:true,encoding:'utf8'}));
            assert.deepEqual(acl,{protected:true,rules:1,ownerOnly:true});
        }else assert.equal(fs.statSync(keyFile).mode&0o777,0o600);
    }finally{db.close();}
    const inbox=await h.ok(await h.request(admin));
    assert.equal(inbox.items.length,1);
    assert.equal(inbox.items[0].total,'950.00');
    assert.doesNotMatch(JSON.stringify(inbox),new RegExp(create.fragment));
    const receiptPath=admin+'?id='+create.item.id;
    const pending=await h.ok(await h.request(receiptPath));
    assert.deepEqual(pending.contact,person);
    assert.equal(pending.item.projectId,'project');
    assert.deepEqual(pending.bankAccount,{holderName:account.holderName,bankName:account.bankName,lastFour:'5678'});
    assert.ok(!JSON.stringify(pending).includes(account.accountNumber)&&!pending.bankEnvelope);
    assert.equal((await h.post(bankRoute,{intakeId:create.item.id},guest)).status,401);
    assert.equal((await h.post(bankRoute,{intakeId:create.item.id},companion)).status,403);
    assert.deepEqual((await h.ok(await h.post(bankRoute,{intakeId:create.item.id}))).account,account);
    const fileId=pending.lines[0].attachments[0].id;
    const fileRoute=admin+'/file?id='+create.item.id+'&fileId='+fileId;
    assert.equal((await h.request(fileRoute,{headers:guest})).status,401);
    assert.equal((await h.request(fileRoute,{headers:companion})).status,403);
    assert.equal((await h.request('/api/files/'+fileId)).status,404);
    const attachment=await h.request(fileRoute);
    assert.match(attachment.headers.get('content-disposition'),/^attachment;/);
    assert.deepEqual(Buffer.from(await attachment.arrayBuffer()),Buffer.concat([png,Buffer.from([6])]));

    const choice={id:create.item.id,action:'adopt',contactChoice:'new',contactName:'外部制片甲'};
    assert.equal((await h.post(admin,choice,guest)).status,401);
    assert.equal((await h.post(admin,{...choice,contactName:'垫付人甲'})).status,409);
    assert.deepEqual(await h.records(),afterProjects);
    const drafts=await Promise.all([h.post(admin,choice).then(h.ok),h.post(admin,choice).then(h.ok)]);
    assert.deepEqual(drafts[0],drafts[1]);
    const id=drafts[0].id;
    const draft=await h.ok(await h.request('/api/reimbursements?id='+id,{headers:h.phone}));
    assert.equal(draft.bill.externalReceipt,sent.receipt);
    assert.equal(draft.bill.status,'draft');
    assert.deepEqual(draft.bill.lines.map(line=>line.amount),['600.00','320.00','30.00']);
    assert.ok(draft.bill.lines.every(taxNotReviewed));
    assert.deepEqual((await h.ok(await h.post(bankRoute,{billId:id},h.phone))).account,account);
    assert.equal((await h.post(bankRoute,{billId:id},companion)).status,403);
    assert.equal((await h.ok(await h.request('/api/reimbursements?id='+id,{headers:companion}))).bankAccount,undefined);
    const draftRecords=await h.records();
    assert.doesNotMatch(JSON.stringify(draftRecords),/externalBankEnvelope|00123456789012345678|样例银行测试支行/);
    assert.doesNotMatch(JSON.stringify(await h.ok(await h.request('/api/data?audit=1'))),/externalBankEnvelope|00123456789012345678/);
    assert.equal(draftRecords.records.filter(row=>row.kind==='contact').length,before.records.filter(row=>row.kind==='contact').length+1);
    assert.equal(draftRecords.records.find(row=>row.id===draft.bill.contactId).contactPhone,person.phone);
    assert.equal(draftRecords.records.filter(row=>row.type==='employee_expense').length,0);
    assert.equal((await h.request(fileRoute)).status,404);
    const proof=await h.ok(await h.post('/api/receipts/recognize',{kind:'entry',entryType:'employee_expense',fileId}));
    assert.equal(proof.documents[0].fields.amount,600);
    const edited=await h.ok(await h.post('/api/reimbursements/command',{action:'save',id,expectedVersion:1,
        projectId:draft.bill.projectId,contactId:draft.bill.contactId,lines:draft.bill.lines}));
    assert.deepEqual(edited.bankAccount,pending.bankAccount);
    const approval=await h.ok(await h.post('/api/reimbursements/command',{action:'approve',id,expectedVersion:2,confirmed:true}));
    assert.equal(approval.bill.status,'approved');
    assert.equal(approval.bill.lines[2].receiptStatus,'待补票');
    assert.equal(calculate((await h.records()).records,'2026-11').projects.find(project=>project.id==='project').cost,95000);
    const bank=await h.upload('银行回单.png',8);
    await h.ok(await h.post('/api/reimbursements/command',{action:'repay',id,expectedVersion:3,confirmed:true,date:'2026-11-10',amount:'950.00',fileId:bank.id}));
    const settled=(await h.records()).records;
    assert.equal(settled.filter(row=>row.type==='repay_employee').length,1);
    assert.equal(calculate(settled,'2026-11').contacts.find(contact=>contact.id===draft.bill.contactId).otherAp||0,0);
    assert.deepEqual((await h.ok(await h.post(bankRoute,{billId:id}))).account,account);
    assert.equal((await h.request('/api/backup')).status,200);
}));

test('发票识别按邀请隔离并按附件缓存，回传字段可手工核对', {timeout:15000}, async()=>useServer(async h=>{
    const create=await h.ok(await h.post(admin,{action:'create',projectId:'project',hours:24}));
    const headers=visitor(create.fragment);
    const recognize=async (marker,auth=headers)=>{
        const form=new FormData();form.append('file',new File([png,Uint8Array.of(marker)],'测试发票.png',{type:'image/png'}));
        return h.request(page+'recognize',{method:'POST',body:form,headers:auth});
    };
    assert.equal((await recognize(6,visitor('x'.repeat(43)))).status,410);
    assert.equal(h.modelCalls(),0);
    const result=await h.ok(await recognize(6));
    assert.equal(result.use,'invoice');
    assert.deepEqual(result.fields,{amount:'600.00',invoiceTax:'6.00',invoiceDate:'2026-11-07',date:'2026-11-07',
        invoiceNumber:'00000000000000000006',merchant:'测试商家 6',purpose:'摄制组住宿',category:'住宿'});
    assert.deepEqual(await h.ok(await recognize(6)),result);
    assert.equal(h.modelCalls(),1);
    assert.deepEqual((await h.ok(await recognize(5))).fields,{});
    assert.equal((await recognize(7)).status,503);
    assert.equal((await recognize(7)).status,429);
    assert.equal(h.modelCalls(),3);
    const dbPath=path.join(h.dir,'data','filmledger.sqlite3');
    const legacy=new DatabaseSync(dbPath);
    const digest=createHash('sha256').update(Buffer.concat([png,Buffer.from([1])])).digest('hex');
    try{legacy.prepare('INSERT INTO ledger_external_ocr VALUES (?,?,?,?,?)')
        .run(create.item.id,digest,2,Date.now(),JSON.stringify({fields:{},notice:'旧版未读到发票'}));}
    finally{legacy.close();}
    const train=await h.ok(await recognize(1));
    assert.equal(train.use,'invoice');
    assert.equal(train.fields.amount,'299.00');
    assert.equal(train.fields.date,'2026-11-22');
    assert.equal(train.fields.invoiceDate,'2026-11-25');
    assert.equal(train.fields.invoiceNumber,'00123456789012345678');
    assert.equal(train.fields.invoiceTax,undefined);
    const parking=await h.ok(await recognize(2));
    assert.equal(parking.use,'evidence');
    assert.deepEqual(parking.fields,{amount:'30.00',date:'2026-11-20',merchant:'样例停车场',purpose:'剧组停车费',category:'停车'});
    assert.equal((await h.ok(await recognize(4))).fields.amount,'70.00');
    await h.ok(await h.request(page+'submit',{method:'POST',headers,body:uploadForm()}));
    assert.equal((await recognize(6)).status,410);
    const db=new DatabaseSync(path.join(h.dir,'data','filmledger.sqlite3'),{readOnly:true});
    try{assert.equal(db.prepare('SELECT count(*) AS n FROM ledger_external_ocr').get().n,0);}
    finally{db.close();}
}));

test('工作台报销识别使用同一协议，保留原件且不写账', {timeout:15000}, async()=>useServer(async h=>{
    const file=await h.upload('停车收据.png',2);
    const before=await h.records();
    const input={kind:'reimbursement',fileId:file.id};
    const first=await h.ok(await h.post('/api/receipts/recognize',input));
    assert.equal(first.use,'evidence');
    assert.equal(first.fields.amount,'30.00');
    assert.equal(first.fields.invoiceTax,undefined);
    assert.deepEqual(await h.ok(await h.post('/api/receipts/recognize',input)),first);
    assert.equal(h.modelCalls(),1);
    assert.deepEqual(await h.records(),before);
}));

test('独立链接与原件分区，撤回和不采纳防止再次提交', {timeout:15000}, async()=>useServer(async h=>{
    const first=await h.ok(await h.post(admin,{action:'create',projectId:'project',hours:24,label:'第一张邀请'}));
    const second=await h.ok(await h.post(admin,{action:'create',projectId:'project',hours:168,label:'第二张邀请'}));
    const guest1=visitor(first.fragment),guest2=visitor(second.fragment);
    assert.equal((await h.ok(await h.request(page+'context',{method:'POST',headers:guest2}))).label,'第二张邀请');
    await h.ok(await h.request(page+'submit',{method:'POST',headers:guest1,body:uploadForm()}));
    await h.ok(await h.request(page+'submit',{method:'POST',headers:guest2,body:uploadForm()}));
    const one=await h.ok(await h.request(admin+'?id='+first.item.id));
    assert.equal((await h.request(admin+'/file?id='+second.item.id+'&fileId='+one.lines[0].attachments[0].id)).status,404);
    await h.ok(await h.post(admin,{action:'discard',id:first.item.id}));
    assert.equal((await h.request(admin+'?id='+first.item.id)).status,409);
    assert.equal((await h.request(page+'context',{method:'POST',headers:guest1})).status,410);
    assert.equal((await h.request(page+'submit',{method:'POST',headers:visitor(first.fragment),body:uploadForm()})).status,410);
    await h.ok(await h.post(admin,{action:'adopt',id:second.item.id,contactChoice:'existing',contactId:'advancer'}));
    assert.equal((await h.records()).records.filter(row=>row.kind==='contact').length,1);
    const third=await h.ok(await h.post(admin,{action:'create',projectId:'project',hours:72}));
    const guest3=visitor(third.fragment);
    assert.equal((await h.request(page+'context',{method:'POST',headers:{...guest3,Origin:'https://example.test'}})).status,403);
    await h.ok(await h.post(admin,{action:'revoke',id:third.item.id}));
    assert.equal((await h.request(page+'context',{method:'POST',headers:guest3})).status,410);
    assert.equal((await h.request(page+'submit',{method:'POST',headers:guest3,body:uploadForm()})).status,410);
}));

test('过期判断在服务端完成，重启保留活动链接状态',()=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'external-expiry-'));
    let now=Date.UTC(2026,10,24),store=new LocalStore(dir);
    try{
        store.sqlite.prepare("INSERT INTO ledger_records(owner,id,kind,data,updated) VALUES(?,?,'project','{}','today')").run(OWNER,'project');
        const actor={role:'admin',id:'admin'},clock=()=>now;
        let service=createExternalReimbursements({store,clock});
        const sent=service.create({projectId:'project',hours:24},actor);
        store.close();
        store=new LocalStore(dir);service=createExternalReimbursements({store,clock});
        assert.equal(service.context(sent.fragment).label,'项目费用报销');
        now+=24*3600000;
        assert.throws(()=>service.context(sent.fragment),error=>error.status===410);
        assert.equal(service.list(actor).items[0].status,'expired');
    }finally{store.close();fs.rmSync(dir,{recursive:true,force:true});}
});
