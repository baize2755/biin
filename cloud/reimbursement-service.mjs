import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {OWNER} from '../desktop/store.mjs';
import {REIMBURSEMENT, MAX_REIMBURSEMENT_LINES, MAX_LINE_FILES, VAT_REVIEW, INCOME_TAX_REVIEW,
    validReimbursementId, validEvidenceDate, invoiceKey, amountCents, reimbursementTotal, reimbursedEntryIds,
    possibleReimbursementDuplicates, reimbursementCsv, visibleReimbursementRecord} from '../lib/reimbursements.mjs';
import {ADVANCE_SETTLED, MAX_ADVANCE_SELECTION, correctionsReferencingBill, planReimbursementAdvance,
    reimbursementAdvanceChoices} from '../lib/reimbursement-advances.mjs';

const fail = (message,status=400) => Object.assign(new Error(message),{status});
const today = now => new Date(now).toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
const save = record => ({action:'save',record});
const money = value => (value/100).toFixed(2);
const stampId = value => createHash('sha256').update(value).digest('hex');
const asText = (value,max,label) => {
    if (value === undefined || value === null) return '';
    if (typeof value !== 'string' || value.trim().length > max) throw fail(label+'格式无效或过长');
    return value.trim();
};

function numberText(value, label, optional = false, allowZero = false) {
    if ((value===undefined || value===null || value==='') && optional) return '';
    const n = amountCents(value);
    if (!Number.isFinite(n) || n < (allowZero ? 0 : 1)) throw fail(label+'请填写有效金额，最多两位小数');
    return money(n);
}

function selectedIds(value,label) {
    if (!Array.isArray(value) || value.length>MAX_ADVANCE_SELECTION || new Set(value).size!==value.length ||
        value.some(id=>typeof id!=='string' || !id || id.length>180)) throw fail(label+'选择无效，请刷新后重选');
    return value;
}

function advanceReceipt(bill,records) {
    const settlement = bill.advanceSettlement;
    if (!settlement) return undefined;
    const byId = new Map(records.map(row=>[row.id,row]));
    const description = id => {
        const row = byId.get(id);
        return {id,doc:row?.doc || id,date:row?.date || ''};
    };
    return {allocations:settlement.allocations.map(row=>({...description(row.advanceId),amount:row.amount})),
        expenses:settlement.expenseIds.map(description),correction:settlement.correctionId ? description(settlement.correctionId) : undefined};
}

export function createReimbursementService({store,saveOps,bank,clock=Date.now}) {
    const fingerprints=new Map();
    const record = (records,id) => records.find(r => r.kind===REIMBURSEMENT && r.id===id);
    const requireBill = (records,id) => {
        const bill = validReimbursementId(id) && record(records,id);
        if (!bill) throw fail('报销单不存在，请刷新',404);
        return bill;
    };
    const reviewer = actor => actor.role==='admin';
    const laterThanExpenses = (bill,date) => bill.lines.every(line => date>=line.date);
    const amountEqual = (bill,value) => amountCents(value)===reimbursementTotal(bill.lines);
    const relevantPayment = (bill,entry) => entry.kind==='entry' && entry.type==='repay_employee' && entry.contactId===bill.contactId &&
        (!entry.projectId || entry.projectId===bill.projectId) && (!entry.addonId || entry.addonId===bill.addonId) && amountEqual(bill,entry.amount) && laterThanExpenses(bill,entry.date);

    function paymentCandidates(bill,records) {
        if (bill.status !== 'approved') return [];
        const used = reimbursedEntryIds(records);
        return records.filter(entry => relevantPayment(bill,entry) && !used.has(entry.id) && validEvidenceDate(entry.date) && entry.date<=today(clock()))
            .sort((a,b) => b.date.localeCompare(a.date)).map(({id,doc,date,amount}) => ({id,doc,date,amount}));
    }

    function view(bill, records, actor) {
        return {bill:visibleReimbursementRecord(bill),canReview:reviewer(actor),duplicates:bill.status==='draft'?possibleReimbursementDuplicates(bill,records):[],
            ...(reviewer(actor) && bill.externalReceipt ? {bankAccount:bank.summary(bill.externalBankEnvelope,bill.externalReceipt)} : {}),
            ...(reviewer(actor) && ['draft','approved'].includes(bill.status) ?
                {advanceOptions:reimbursementAdvanceChoices(bill,records,today(clock()))} : {}),
            advanceReceipt:advanceReceipt(bill,records),
            payments:paymentCandidates(bill,records),revision:store.revision()};
    }

    function detail(id,actor) {
        if (!id) return {canReview:reviewer(actor),maxLines:MAX_REIMBURSEMENT_LINES};
        const {records} = store.snapshot();
        return view(requireBill(records,id),records,actor);
    }

    function bankAccount(id,actor) {
        if (!reviewer(actor)) throw fail('请使用管理账号查看收款账户。',403);
        const bill=requireBill(store.snapshot().records,id);
        return {account:bank.read(bill.externalBankEnvelope,bill.externalReceipt)};
    }

    async function proof(id,use) {
        if (!/^[a-f0-9-]{36}$/.test(id || '') || !['invoice','evidence'].includes(use)) throw fail('附件编号或用途无效');
        const file = store.sqlite.prepare('SELECT id,name,mime,size,object_key FROM ledger_uploads WHERE owner=? AND id=?').get(OWNER,id);
        if (!file || !file.size || !['application/pdf','image/jpeg','image/png','image/webp'].includes(file.mime)) throw fail('找不到有效的 PDF 或图片原件，请重新上传');
        const path = store.filePath(file.object_key);
        const stat = fs.statSync(path,{throwIfNoEntry:false});
        if (!stat || stat.size!==file.size) throw fail('附件原件缺失，请核对上传结果');
        const key = id+':'+file.size+':'+stat.mtimeMs+':'+stat.ino;
        let sha256 = fingerprints.get(key);
        if (!sha256) {
            const hash = createHash('sha256');
            for await (const chunk of fs.createReadStream(path)) hash.update(chunk);
            sha256 = hash.digest('hex');
            if (fingerprints.size>=512) fingerprints.delete(fingerprints.keys().next().value);
            fingerprints.set(key,sha256);
        }
        return {id,name:file.name,size:file.size,mime:file.mime,sha256,use};
    }

    async function draftLine(source) {
        if (!source || !validReimbursementId(source.id) || !Array.isArray(source.attachments) || source.attachments.length>MAX_LINE_FILES) throw fail('明细编号或附件数量不正确');
        const attachments = [];
        for (const file of source.attachments) attachments.push(await proof(file?.id,file?.use));
        return {id:source.id,date:asText(source.date,10,'发生日'),category:asText(source.category,30,'支出类别'),
            purpose:asText(source.purpose,400,'用途'),merchant:asText(source.merchant,200,'原收款商家'),amount:numberText(source.amount,'明细金额',true),
            attachments,receiptStatus:asText(source.receiptStatus,12,'票据状态') || '待补票',invoiceNumber:invoiceKey(asText(source.invoiceNumber,75,'发票号码')),
            invoiceDate:asText(source.invoiceDate,10,'开票日'),invoiceTax:numberText(source.invoiceTax,'票面税额',true,true),vatReview:'待确认',incomeTaxReview:'待确认',taxNote:''};
    }

    function invoiceFields(line) {
        const received = line.receiptStatus==='已取得发票';
        const vat = received && amountCents(line.invoiceTax)<=amountCents(line.amount) ? line.invoiceTax : '';
        return {invoice:received ? line.invoiceNumber : '',vat,attachments:line.attachments,evidence:received ? '齐全' : '待补'};
    }

    function requireAcknowledgement(duplicates,input) {
        const note = asText(input.duplicateNote,500,'重复核对说明');
        if (duplicates.length && !note) throw fail(duplicates.slice(0,3).map(d=>d.message).join('；')+'。核对后可填写原因继续。',409);
        return duplicates.length ? note : '';
    }

    function postLines(bill,type,records,day,ops) {
        return bill.lines.map((line,index) => {
            if (line.date>day) throw fail(`第 ${index+1} 条费用发生日尚未到达`);
            const entryId='reim-exp-'+stampId(bill.id+':'+line.id).slice(0,32);
            if (records.some(r=>r.id===entryId)) throw fail('该明细已有入账记录，请刷新核对',409);
            ops.push(save({id:entryId,kind:'entry',type,doc:bill.code+'-'+String(index+1).padStart(2,'0'),
                projectId:bill.projectId,...(bill.addonId?{addonId:bill.addonId}:{}),contactId:bill.contactId,
                date:line.date,amount:line.amount,category:line.category,memo:line.category+' · '+line.purpose+' · '+line.merchant,
                merchant:line.merchant,rate:0,deductible:false,reimbursementId:bill.id,reimbursementLineId:line.id,...invoiceFields(line)}));
            return {...line,entryId};
        });
    }

    function settleAdvance(bill,input,records,actor,at,day,ops) {
        if (!bill || !['draft','approved'].includes(bill.status) || input.confirmed!==true)
            throw fail('请核对未付款的报销单与预支，再确认备用金核销');
        if (!reimbursementTotal(bill.lines)) throw fail('请先补全费用明细和金额');
        if (bill.lines.some(line=>line.date>day)) throw fail('请核对费用发生日');
        const advanceIds=selectedIds(input.advanceIds,'预支备用金');
        const expenseIds=selectedIds(input.expenseIds ?? [],'原核销');
        if (!advanceIds.length) throw fail('请至少选择一笔预支备用金');
        const {allocations}=planReimbursementAdvance(bill,records,day,advanceIds,expenseIds);
        let lines=bill.lines, approval=bill.approval, correctionId='';
        if (bill.status==='draft') {
            const related=new Set(expenseIds);
            const duplicateNote=requireAcknowledgement(possibleReimbursementDuplicates(bill,records.filter(row=>!related.has(row.id))),input);
            if (!expenseIds.length) lines=postLines(bill,'producer_expense',records,day,ops);
            approval={at,by:actor.id,duplicateNote};
        } else {
            if (bill.lines.some(line=>records.find(row=>row.id===line.entryId)?.deductible))
                throw fail('原垫付流水含已登记的抵扣，请先由财务核对原凭证。');
            const credit=expenseIds.length ? '1405' : '1221';
            const candidates=reimbursementAdvanceChoices(bill,records,day).corrections;
            const selected=asText(input.correctionId,180,'已有调整凭证');
            const known=correctionsReferencingBill(bill,records);
            if (known.length>1 || (known.length===1 && (selected==='new' ||
                !candidates.some(row=>row.id===known[0].id && row.credit===credit) ||
                (selected && known[0].id!==selected))))
                throw fail('本单已有调整凭证，但金额、方向或凭证关联需要财务核对。请先核对原凭证。',409);
            if (selected && selected!=='new') {
                if (!candidates.some(row=>row.id===selected && row.credit===credit))
                    throw fail('请选择对应本单、金额一致且未被使用的调整凭证。',409);
                correctionId=selected;
            } else {
                if (candidates.length && selected!=='new')
                    throw fail('发现相同金额的调整凭证，请核对是沿用已有凭证还是生成更正。',409);
                correctionId='reim-adj-'+stampId(bill.id).slice(0,32);
                if (records.some(row=>row.id===correctionId)) throw fail('更正凭证已存在，请刷新后核对。',409);
                const amount=money(reimbursementTotal(lines));
                ops.push(save({id:correctionId,kind:'adjustment',date:day,doc:bill.code+'-备用金更正',
                    memo:expenseIds.length ? '冲回重复登记的员工垫付 · '+bill.code : '原员工垫付改用备用金核销 · '+bill.code,
                    projectId:bill.projectId,contactId:bill.contactId,...(bill.addonId?{addonId:bill.addonId}:{}),reimbursementId:bill.id,
                    lines:[{account:'2241',debit:amount,credit:'0.00'},{account:credit,debit:'0.00',credit:amount}]}));
            }
        }
        return {...bill,lines,approval,status:ADVANCE_SETTLED,
            advanceSettlement:{allocations,expenseIds,...(correctionId ? {correctionId} : {}),at,by:actor.id}};
    }

    async function command(input, actor) {
        const {action,id,expectedVersion} = input;
        if (!validReimbursementId(id) || !Number.isSafeInteger(expectedVersion) || expectedVersion<0) throw fail('报销单编号或版本无效');
        if (['approve','repay','tax','settle-advance','preview-advance'].includes(action) && !reviewer(actor))
            throw fail('请用管理账户执行审核、备用金核销、还款或税务确认',403);
        const {records} = store.snapshot(), revision=store.revision(), old=record(records,id);
        const now = clock(), at = new Date(now).toISOString();
        if ((action==='approve' && old && old.status!=='draft') || (action==='repay' && old?.status==='paid') ||
            (action==='settle-advance' && old?.status===ADVANCE_SETTLED)) return view(old,records,actor);
        if ((old?.version ?? 0)!==expectedVersion) throw fail('这张报销单已在另一端更新，请刷新后核对',409);
        let bill, ops=[], reason;
        switch (action) {
        case 'save': {
            if (old && old.status!=='draft') throw fail('已入账报销单请在原明细补票或做财务确认',409);
            if (!Array.isArray(input.lines) || input.lines.length<1 || input.lines.length>MAX_REIMBURSEMENT_LINES) throw fail('一张报销单可登记 1–50 条明细');
            const lines=[];
            for (const item of input.lines) lines.push(await draftLine(item));
            const date = today(now).replaceAll('-','');
            bill = {id,kind:REIMBURSEMENT,code:old?.code || 'BX-'+date+'-'+stampId(id).slice(0,10).toUpperCase(),
                projectId:asText(input.projectId,100,'项目'),...(input.addonId ? {addonId:asText(input.addonId,100,'项目增项')} : {}),contactId:asText(input.contactId,100,'垫付人'),status:'draft',lines,createdAt:old?.createdAt ?? at,
                ...(old?.externalReceipt ? {externalReceipt:old.externalReceipt} : {}),
                ...(old?.externalBankEnvelope ? {externalBankEnvelope:old.externalBankEnvelope} : {})};
            reason='保存项目报销草稿';
            break;
        }
        case 'approve': {
            if (!old || old.status!=='draft' || input.confirmed!==true) throw fail('请保存草稿并核对每条明细后审核');
            const duplicates = possibleReimbursementDuplicates(old,records);
            const duplicateNote = requireAcknowledgement(duplicates,input);
            const lines=postLines(old,'employee_expense',records,today(now),ops);
            bill={...old,lines,status:'approved',approval:{at,by:actor.id,duplicateNote}};
            reason='审核报销单并登记员工垫付';
            break;
        }
        case 'preview-advance': {
            if (!old || !['draft','approved'].includes(old.status)) throw fail('报销单状态已更新，请刷新后核对');
            const expenseIds=selectedIds(input.expenseIds ?? [],'原核销');
            const advanceIds=selectedIds(input.advanceIds ?? [],'预支备用金');
            const plan=planReimbursementAdvance(old,records,today(now),advanceIds,expenseIds);
            return {preview:{...advanceReceipt({...old,advanceSettlement:plan},records),remaining:plan.remaining,revision},revision};
        }
        case 'settle-advance':
            if (input.expectedRevision!==revision) throw fail('账套在核对后有更新，请返回报销单刷新后重新核对。',409);
            bill=settleAdvance(old,input,records,actor,at,today(now),ops);
            reason='报销单核销备用金';
            break;
        case 'repay': {
            if (!old || old.status!=='approved' || input.confirmed!==true) throw fail('请核对实际付款后在已入账报销单登记');
            const bankRef = asText(input.bankRef,100,'银行回单号');
            const bankProof = input.fileId ? await proof(input.fileId,'evidence') : null;
            const used = reimbursedEntryIds(records);
            let entry;
            if (input.entryId) {
                entry = records.find(r => r.id===input.entryId);
                if (!entry || !relevantPayment(old,entry) || used.has(entry.id)) throw fail('该流水不可关联。请选择同垫付人、同金额且尚未关联的归还垫付款流水',409);
            } else {
                const date=asText(input.date,10,'实际还款日');
                if (!validEvidenceDate(date) || date>today(now) || !laterThanExpenses(old,date)) throw fail('实际还款日应在费用发生后且今天或更早');
                if (!bankProof) throw fail('请上传银行回单，或关联已登记的归还垫付款流水');
                if (!amountEqual(old,input.amount)) throw fail('本次还款应与整单金额一致，请核对实际打款');
                if (records.some(r => relevantPayment(old,r) && r.date===date && !used.has(r.id))) throw fail('当日有同垫付人、同金额的还款流水，请优先关联原流水',409);
                const entryId='reim-pay-'+stampId(id).slice(0,32);
                if (records.some(r=>r.id===entryId)) throw fail('该报销单已有还款流水，请刷新核对',409);
                entry={id:entryId,kind:'entry',type:'repay_employee',doc:old.code+'-还款',projectId:old.projectId,...(old.addonId?{addonId:old.addonId}:{}),contactId:old.contactId,
                    date,amount:money(reimbursementTotal(old.lines)),memo:'归还项目垫付款 '+old.code,evidence:'齐全',attachments:[bankProof],bankRef,reimbursementId:id};
                ops.push(save(entry));
            }
            if (!validEvidenceDate(entry.date) || entry.date>today(now)) throw fail('请选择已经发生的还款流水');
            const linkedProofs=[...(Array.isArray(entry.attachments)?entry.attachments:[]),...(bankProof?[bankProof]:[])];
            for (const other of records.filter(r=>r.kind===REIMBURSEMENT && r.payment)) {
                if (bankRef && other.payment.bankRef===bankRef) throw fail('该银行回单号已在 '+other.code+' 使用',409);
                if (linkedProofs.some(file=>(other.attachments||[]).some(f=>f.id===file.id || (file.sha256 && f.sha256===file.sha256)))) throw fail('该银行回单已在 '+other.code+' 使用',409);
            }
            const attachments=[...new Map(linkedProofs.map(f=>[f.id,f])).values()];
            bill={...old,status:'paid',attachments,payment:{entryId:entry.id,doc:entry.doc,date:entry.date,amount:entry.amount,
                bankRef:bankRef || entry.bankRef || '',at,by:actor.id}};
            reason=input.entryId?'关联已有归还垫付款流水':'按银行回单登记整单还款';
            break;
        }
        case 'supplement': {
            const line=old?.lines.find(item=>item.id===input.lineId);
            if (!old || old.status==='draft' || !line) throw fail('请在已入账的原费用明细补票');
            if (line.receiptStatus==='已取得发票') throw fail('这条费用已补票，请查看原明细与附件',409);
            const invoice=await proof(input.fileId,'invoice');
            const attachments=line.attachments.filter(file=>file.id!==invoice.id).concat(invoice);
            const updated={...line,attachments,invoiceNumber:invoiceKey(asText(input.invoiceNumber,75,'发票号码')),
                invoiceTax:numberText(input.invoiceTax,'票面税额',true,true),invoiceDate:asText(input.invoiceDate,10,'开票日'),
                receiptStatus:'已取得发票',supplement:{at,by:actor.id}};
            bill={...old,lines:old.lines.map(item=>item.id===line.id?updated:item)};
            const note=requireAcknowledgement(possibleReimbursementDuplicates(bill,records,line.id),input);
            if (note) updated.supplement.duplicateNote=note;
            const entry=records.find(r=>r.id===line.entryId);
            // Existing aggregate write-offs keep their original evidence. The new invoice remains on its report line.
            if (!old.advanceSettlement || !old.advanceSettlement.expenseIds.length) {
                if (!entry) throw fail('原费用流水缺失，无法补票',409);
                ops.push(save({...entry,...invoiceFields(updated)}));
            }
            reason='补票并关联原费用流水';
            break;
        }
        case 'tax': {
            const line=old?.lines.find(item=>item.id===input.lineId);
            if (!old || old.status==='draft' || !line || !VAT_REVIEW.includes(input.vatReview) || !INCOME_TAX_REVIEW.includes(input.incomeTaxReview)) throw fail('请选择有效的财务核对结论');
            const updated={...line,vatReview:input.vatReview,incomeTaxReview:input.incomeTaxReview,taxNote:asText(input.taxNote,500,'财务备注'),taxReviewedAt:at,taxReviewedBy:actor.id};
            bill={...old,lines:old.lines.map(item=>item.id===line.id?updated:item)};
            reason='确认报销明细税务处理';
            break;
        }
        case 'discard': {
            if (!old || old.status!=='draft') throw fail('只能删除未入账的报销草稿');
            const result=await saveOps([{action:'delete',record:old}],revision,'删除报销草稿','discard');
            return {ok:true,deleted:id,revision:result.revision};
        }
        default: throw fail('报销操作无效');
        }
        bill={...bill,version:expectedVersion+1,updatedAt:at};
        const result=await saveOps([save(bill),...ops],revision,reason+' · '+bill.code,action);
        return {...view(bill,store.snapshot().records,actor),revision:result.revision};
    }

    async function adoptExternal({id,receipt,projectId,contactId,newContact,lines,uploads,externalBankEnvelope},actor) {
        if (!reviewer(actor)) throw fail('请使用管理账户处理外部报销。',403);
        const now=clock(), at=new Date(now).toISOString(), billId='external-'+id;
        const revision=store.revision();
        const bill={id:billId,kind:REIMBURSEMENT,code:'BX-'+today(now).replaceAll('-','')+'-'+stampId(billId).slice(0,10).toUpperCase(),
            projectId,contactId,status:'draft',version:1,createdAt:at,updatedAt:at,externalReceipt:receipt,
            ...(externalBankEnvelope ? {externalBankEnvelope} : {}),
            lines:lines.map(line=>({...line,vatReview:'待确认',incomeTaxReview:'待确认',taxNote:''}))};
        const ops=newContact?[save(newContact),save(bill)]:[save(bill)];
        await saveOps(ops,revision,'接收外部项目报销 · '+receipt,'external-adopt',{id,billId,actorId:actor.id,now,uploads});
        return {id:billId};
    }

    function exportCsv(id) {
        const {records} = store.snapshot();
        return reimbursementCsv(requireBill(records,id),records);
    }

    return {detail,bankAccount,command,adoptExternal,exportCsv};
}
