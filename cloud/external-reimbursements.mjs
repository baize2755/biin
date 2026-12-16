import fs from 'node:fs';
import path from 'node:path';
import {createHash, randomBytes, randomUUID} from 'node:crypto';
import {OWNER} from '../desktop/store.mjs';
import {amountCents, invoiceKey, validInvoiceNumber, validEvidenceDate, REIMBURSEMENT_CATEGORIES,
    reimbursementTotal} from '../lib/reimbursements.mjs';
import {paymentDetails} from './reimbursement-bank.mjs';

const MB = 1024 * 1024;
const DAY = 24 * 60 * 60 * 1000;
const limits = {lines:30, files:24, perLine:6, fileBytes:8*MB, totalBytes:24*MB};
export const externalBodyLimit = limits.totalBytes + 256*1024;
export const externalRecognitionBodyLimit = limits.fileBytes + 32*1024;
const retryDelay = 60000;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const noncePattern = /^[a-f0-9]{32}$/;
const filePattern = /^[a-f0-9-]{36}$/;
const partPattern = /^file-[0-9]{1,2}$/;
const sha = value => createHash('sha256').update(value).digest('hex');
const fail = (message,status=400) => Object.assign(Error(message),{status});
const unavailable = () => fail('报销链接不可用，请联系发给你链接的人。',410);
const timestamp = time => new Date(time).toISOString();
const localDate = time => new Date(time).toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
const yuan = cents => (cents/100).toFixed(2);
const adminOnly = actor => {
    if (actor.role!=='admin') throw fail('请使用管理账号处理外部报销。',403);
};
function field(value,label,max,required=false) {
    const clean=typeof value==='string' ? value.trim() : '';
    if ((value!=null && typeof value!=='string') || (required && !clean) || clean.length>max ||
        /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(clean)) throw fail('请检查'+label+'。');
    return clean;
}

function voucherMime(name,bytes) {
    const extension=path.extname(name).toLowerCase();
    if (extension==='.pdf' && bytes.subarray(0,5).equals(Buffer.from('%PDF-'))) return 'application/pdf';
    if (['.jpg','.jpeg'].includes(extension) && bytes.subarray(0,3).equals(Buffer.from([0xff,0xd8,0xff]))) return 'image/jpeg';
    if (extension==='.png' && bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'image/png';
    if (extension==='.webp' && bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP' &&
        ['VP8 ','VP8L','VP8X'].includes(bytes.toString('ascii',12,16))) return 'image/webp';
    throw fail('只接收有效的 PDF、JPG、PNG 或 WebP 凭证。',415);
}

function cleanContact(value) {
    if (!['个人','单位'].includes(value?.type)) throw fail('请选择垫付人类型。');
    const name=field(value.name,'垫付人姓名或单位全称',100,true);
    const phone=field(value.phone,'联系电话',32);
    const email=field(value.email,'电子邮箱',254);
    if (phone && !/^[+\d()\-\s]{5,32}$/.test(phone)) throw fail('请检查联系电话。');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail('请检查电子邮箱。');
    return {type:value.type,name,phone,email};
}

async function submission(form,now) {
    const json=form.get('submission');
    let data;
    try {
        if (typeof json!=='string' || json.length>75000) throw Error();
        data=JSON.parse(json);
    } catch { throw fail('报销信息格式有误，请重新提交。'); }
    const contact=cleanContact(data?.contact);
    const account=paymentDetails(data?.payment,now);
    if (!Array.isArray(data?.lines) || data.lines.length<1 || data.lines.length>limits.lines) throw fail('请填写 1 至 30 条费用。');
    const files=[],lines=[],usedParts=new Set();
    let totalBytes=0;
    const today=localDate(now);
    for (const [index,row] of data.lines.entries()) {
        const label='第 '+(index+1)+' 条费用的';
        const date=field(row?.date,label+'发生日',10,true);
        const amount=amountCents(row.amount);
        if (!validEvidenceDate(date) || date>today) throw fail(label+'发生日应为今天或之前。');
        if (!REIMBURSEMENT_CATEGORIES.includes(row.category) || !(amount>0)) throw fail('请填写'+label+'类别和有效金额。');
        const merchant=field(row.merchant,label+'原收款商家',200,true);
        const purpose=field(row.purpose,label+'用途',300,true);
        const receiptStatus=field(row.receiptStatus,label+'票据状态',12,true);
        if (!['待补票','已取得发票'].includes(receiptStatus)) throw fail('请选择'+label+'票据状态。');
        const invoiceNumber=invoiceKey(field(row.invoiceNumber,label+'发票号码',75));
        const invoiceDate=field(row.invoiceDate,label+'开票日',10);
        const tax=field(row.invoiceTax,label+'票面税额',20);
        if (invoiceNumber && !validInvoiceNumber(invoiceNumber)) throw fail('请检查'+label+'发票号码。');
        if (invoiceDate && (!validEvidenceDate(invoiceDate) || invoiceDate>today)) throw fail('请检查'+label+'开票日。');
        if (tax && !Number.isFinite(amountCents(tax))) throw fail('请检查'+label+'票面税额，最多两位小数。');
        if (!Array.isArray(row.attachments) || row.attachments.length>limits.perLine) throw fail(label+'附件最多可选 6 份。');
        const attachments=[];
        for (const proof of row.attachments) {
            if (typeof proof?.part!=='string' || !partPattern.test(proof.part) || usedParts.has(proof.part) ||
                !['invoice','evidence'].includes(proof.use)) throw fail(label+'附件字段不正确。');
            const entries=form.getAll(proof.part), file=entries[0];
            if (entries.length!==1 || !(file instanceof File) || file.size<8 || file.size>limits.fileBytes) throw fail('每份凭证应有内容，且不超过 8 MB。');
            totalBytes+=file.size;
            if (files.length>=limits.files || totalBytes>limits.totalBytes) throw fail('单份报销最多 24 个附件，合计最多 24 MB。',413);
            const name=field(file.name.replace(/^.*[/\\]/,'').replace(/[\r\n]/g,' '),'附件文件名',180,true);
            const bytes=Buffer.from(await file.arrayBuffer()), mime=voucherMime(name,bytes), id=randomUUID();
            const descriptor={id,name,mime,size:bytes.length,sha256:sha(bytes),use:proof.use};
            files.push({...descriptor,bytes});
            attachments.push(descriptor);
            usedParts.add(proof.part);
        }
        if (receiptStatus==='已取得发票' && !attachments.some(file=>file.use==='invoice')) throw fail('请上传'+label+'发票原件，或选择待补票。');
        lines.push({id:randomUUID(),date,merchant,purpose,category:row.category,amount:yuan(amount),receiptStatus,invoiceNumber,invoiceDate,
            invoiceTax:tax ? yuan(amountCents(tax)) : '',attachments});
    }
    if (reimbursementTotal(lines)>1000000000000) throw fail('报销合计超出金额上限。');
    if (form.getAll('submission').length!==1 || [...form.keys()].some(key=>key!=='submission' && !usedParts.has(key))) throw fail('报销单包含未关联的附件。');
    return {payload:{contact,lines},account,files,totalBytes};
}

export function createExternalReimbursements({store,reimbursements,bank,recognizeFile,clock=Date.now}) {
    const db=store.sqlite;
    db.exec(
        'CREATE TABLE IF NOT EXISTS ledger_external_invites ('+
        'id TEXT PRIMARY KEY, digest TEXT UNIQUE NOT NULL, project_id TEXT NOT NULL, label TEXT NOT NULL, '+
        'created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, revoked_at INTEGER, '+
        'received_at INTEGER, nonce_digest TEXT, receipt TEXT, payload TEXT, '+
        'resolved_at INTEGER, resolved_by TEXT, bill_id TEXT); '+
        'CREATE TABLE IF NOT EXISTS ledger_external_files ('+
        'id TEXT PRIMARY KEY, invite_id TEXT NOT NULL REFERENCES ledger_external_invites(id) ON DELETE CASCADE, '+
        'name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, bytes BLOB NOT NULL); '+
        'CREATE INDEX IF NOT EXISTS ledger_external_files_invite ON ledger_external_files(invite_id); '+
        'CREATE TABLE IF NOT EXISTS ledger_external_ocr ('+
        'invite_id TEXT NOT NULL REFERENCES ledger_external_invites(id) ON DELETE CASCADE, '+
        'digest TEXT NOT NULL, attempts INTEGER NOT NULL, started_at INTEGER NOT NULL, result TEXT, '+
        'PRIMARY KEY (invite_id,digest));'
    );
    const lookup=db.prepare('SELECT * FROM ledger_external_invites WHERE digest=?');
    const find=db.prepare('SELECT * FROM ledger_external_invites WHERE id=?');
    const projectExists=db.prepare("SELECT 1 FROM ledger_records WHERE owner=? AND id=? AND kind='project'");
    const inFlight=new Set();
    const recognizing=new Set();
    const clearOCR=db.prepare('DELETE FROM ledger_external_ocr WHERE invite_id=?');
    const state = (row,now) => row.revoked_at ? 'revoked' : row.received_at ?
        (row.bill_id ? 'adopted' : row.resolved_at ? 'discarded' : 'received') :
        row.expires_at<=now ? 'expired' : 'active';
    function present(row) {
        return {id:row.id,projectId:row.project_id,label:row.label,status:state(row,clock()),expiresAt:timestamp(row.expires_at),
            receivedAt:row.received_at?timestamp(row.received_at):'',receipt:row.receipt||'',billId:row.bill_id||''};
    }
    function link(token) {
        if (typeof token!=='string' || !tokenPattern.test(token)) throw unavailable();
        const row=lookup.get(sha(token));
        if (!row || row.revoked_at || row.expires_at<=clock()) throw unavailable();
        return row;
    }
    function assertOpen(row) {
        if (!row || state(row,clock())!=='active' || !projectExists.get(OWNER,row.project_id)) throw unavailable();
    }
    function context(token) {
        const row=link(token);
        assertOpen(row);
        return {label:row.label,expiresAt:timestamp(row.expires_at),today:localDate(clock()),categories:REIMBURSEMENT_CATEGORIES,limits};
    }
    async function recognize(token,readForm) {
        const row=link(token);
        assertOpen(row);
        if (recognizing.has(row.id) || recognizing.size>=2) throw fail('豆包正在读票，请稍候再试。',429);
        recognizing.add(row.id);
        try {
            const form=await readForm(), file=form.get('file');
            if ([...form.keys()].length!==1 || !(file instanceof File) || file.size<8 || file.size>limits.fileBytes) {
                throw fail('请选择一份 8 MB 以内的票据。',413);
            }
            const bytes=Buffer.from(await file.arrayBuffer());
            const mime=voucherMime(file.name,bytes), digest='voucher-v3:'+sha(bytes);
            assertOpen(find.get(row.id));
            const previous=db.prepare('SELECT * FROM ledger_external_ocr WHERE invite_id=? AND digest=?').get(row.id,digest);
            if (previous?.result) return JSON.parse(previous.result);
            if (previous?.attempts>=2) throw fail('这份票据已试过两次，可保留附件并手填。',429);
            const now=clock();
            if (previous && now-previous.started_at<retryDelay) throw fail('请在一分钟后重试这份票据，或直接手填。',429);
            const used=db.prepare("SELECT count(*) AS files, coalesce(sum(attempts),0) AS attempts FROM ledger_external_ocr WHERE invite_id=? AND digest GLOB 'voucher-v3:*'").get(row.id);
            if (used.attempts>=30 || (!previous && used.files>=limits.files)) throw fail('此链接的识别次数已用完，仍可上传凭证并手填。',429);
            db.prepare('INSERT INTO ledger_external_ocr(invite_id,digest,attempts,started_at) VALUES(?,?,1,?) '+
                'ON CONFLICT(invite_id,digest) DO UPDATE SET attempts=attempts+1,started_at=excluded.started_at').run(row.id,digest,now);
            const result=await recognizeFile(bytes,mime,localDate(now));
            assertOpen(find.get(row.id));
            db.prepare('UPDATE ledger_external_ocr SET result=? WHERE invite_id=? AND digest=?').run(JSON.stringify(result),row.id,digest);
            return result;
        } finally { recognizing.delete(row.id); }
    }
    async function submit(token,nonce,readForm) {
        if (typeof nonce!=='string' || !noncePattern.test(nonce)) throw fail('请重新打开报销表单。');
        const row=link(token);
        const nonceDigest=sha(nonce);
        if (row.received_at && row.nonce_digest===nonceDigest) return {ok:true,receipt:row.receipt};
        assertOpen(row);
        if (inFlight.has(row.id) || inFlight.size>=3) throw fail('当前正在提交，请稍等片刻再试。',429);
        inFlight.add(row.id);
        try {
            const {payload,account,files,totalBytes}=await submission(await readForm(),clock());
            db.exec('BEGIN IMMEDIATE');
            try {
                assertOpen(find.get(row.id));
                const count=db.prepare('SELECT count(*) AS n FROM ledger_external_invites WHERE received_at IS NOT NULL AND resolved_at IS NULL').get().n;
                const size=db.prepare('SELECT coalesce(sum(size),0) AS n FROM ledger_external_files').get().n;
                if (count>=200 || size+totalBytes>256*MB) throw fail('收件箱暂满，请联系发给你链接的人。',503);
                const receipt='BXW-'+randomBytes(8).toString('hex').toUpperCase();
                payload.bankEnvelope=bank.seal(account,receipt);
                db.prepare('UPDATE ledger_external_invites SET received_at=?,nonce_digest=?,receipt=?,payload=? WHERE id=?')
                    .run(clock(),nonceDigest,receipt,JSON.stringify(payload),row.id);
                const write=db.prepare('INSERT INTO ledger_external_files(id,invite_id,name,mime,size,bytes) VALUES(?,?,?,?,?,?)');
                for (const file of files) write.run(file.id,row.id,file.name,file.mime,file.size,file.bytes);
                clearOCR.run(row.id);
                db.exec('COMMIT');
                return {ok:true,receipt};
            } catch (error) { db.exec('ROLLBACK');throw error; }
        } finally { inFlight.delete(row.id); }
    }
    function list(actor) {
        adminOnly(actor);
        const now=clock();
        const outstanding=db.prepare('SELECT * FROM ledger_external_invites WHERE (received_at IS NOT NULL AND resolved_at IS NULL) OR (received_at IS NULL AND revoked_at IS NULL AND expires_at>?) ORDER BY created_at DESC').all(now);
        const recent=db.prepare('SELECT * FROM ledger_external_invites WHERE NOT ((received_at IS NOT NULL AND resolved_at IS NULL) OR (received_at IS NULL AND revoked_at IS NULL AND expires_at>?)) ORDER BY created_at DESC LIMIT 40').all(now);
        return {items:outstanding.concat(recent).map(row=>{
            const summary=present(row);
            if (summary.status!=='received') return summary;
            const {contact,lines}=JSON.parse(row.payload);
            return {...summary,contactName:contact.name,lineCount:lines.length,total:yuan(reimbursementTotal(lines))};
        })};
    }
    function create(input,actor) {
        adminOnly(actor);
        const now=clock(), hours=input.hours;
        const projectId=field(input.projectId,'项目',100,true);
        if (!projectExists.get(OWNER,projectId)) throw fail('请选择已有项目。');
        if (![24,72,168].includes(hours)) throw fail('请选择链接有效期。');
        const open=db.prepare('SELECT count(*) AS n FROM ledger_external_invites WHERE expires_at>? AND revoked_at IS NULL AND received_at IS NULL').get(now).n;
        if (open>=100) throw fail('有效链接较多，请先撤销不再使用的链接。',409);
        const label=field(input.label,'对外项目简称',50) || '项目费用报销';
        const id=randomUUID(), secret=randomBytes(32).toString('base64url');
        db.prepare('INSERT INTO ledger_external_invites(id,digest,project_id,label,created_at,expires_at) VALUES(?,?,?,?,?,?)')
            .run(id,sha(secret),projectId,label,now,now+hours*3600000);
        return {item:present(find.get(id)),fragment:secret};
    }
    function get(id) {
        const row=filePattern.test(id||'') && find.get(id);
        if (!row) throw fail('外部报销记录不存在。',404);
        return row;
    }
    function received(id,actor) {
        adminOnly(actor);
        const row=get(id);
        if (state(row,clock())!=='received') throw fail('此报销已处理，请刷新收件箱。',409);
        return row;
    }
    function detail(id,actor) {
        const row=received(id,actor);
        const {contact,lines,bankEnvelope}=JSON.parse(row.payload);
        return {item:present(row),contact,lines,bankAccount:bank.summary(bankEnvelope,row.receipt)};
    }
    function bankAccount(id,actor) {
        const row=received(id,actor);
        return {account:bank.read(JSON.parse(row.payload).bankEnvelope,row.receipt)};
    }
    function file(id,fileId,actor) {
        adminOnly(actor);
        const row=get(id);
        const result=filePattern.test(fileId||'') && db.prepare('SELECT name,mime,bytes FROM ledger_external_files WHERE id=? AND invite_id=?').get(fileId,row.id);
        if (!result || state(row,clock())!=='received') throw fail('该凭证不存在或已转入报销草稿。',404);
        return result;
    }
    function revoke(id,actor) {
        adminOnly(actor);
        const row=get(id);
        if (row.received_at) throw fail('此链接已提交，请从收件箱处理。',409);
        if (!row.revoked_at) db.prepare('UPDATE ledger_external_invites SET revoked_at=? WHERE id=?').run(clock(),row.id);
        clearOCR.run(row.id);
        return {ok:true};
    }
    function discard(id,actor) {
        adminOnly(actor);
        const row=get(id);
        if (state(row,clock())!=='received') throw fail('此报销已处理，请刷新收件箱。',409);
        db.exec('BEGIN IMMEDIATE');
        try {
            db.prepare('DELETE FROM ledger_external_files WHERE invite_id=?').run(row.id);
            db.prepare('UPDATE ledger_external_invites SET resolved_at=?,resolved_by=?,payload=NULL WHERE id=?').run(clock(),actor.id,row.id);
            db.exec('COMMIT');
        } catch (error) { db.exec('ROLLBACK');throw error; }
        return {ok:true};
    }
    async function adopt(input,actor) {
        adminOnly(actor);
        const row=get(input.id);
        if (row.bill_id) {
            const bill=db.prepare("SELECT 1 FROM ledger_records WHERE owner=? AND id=? AND kind='projectReimbursement'").get(OWNER,row.bill_id);
            if (!bill) throw fail('关联的报销草稿已删除。',409);
            return {id:row.bill_id};
        }
        const {contact,lines,bankEnvelope}=JSON.parse(received(row.id,actor).payload);
        if (!projectExists.get(OWNER,row.project_id)) throw fail('原项目已删除，请先核实所属项目。',409);
        const records=store.snapshot().records;
        let contactId, newContact;
        if (input.contactChoice==='existing') {
            contactId=field(input.contactId,'账本往来方',100,true);
            if (!records.some(r=>r.kind==='contact' && r.id===contactId)) throw fail('请选择账本内已存在的往来方。');
        } else if (input.contactChoice==='new') {
            const name=field(input.contactName,'建档名称',100,true);
            if (records.some(r=>r.kind==='contact' && r.name.trim()===name)) throw fail('有同名往来方，请核对并选择已有对象，或使用可区分的建档名称。',409);
            contactId=randomUUID();
            newContact={id:contactId,kind:'contact',name,role:'制片 / 员工',
                contactPhone:contact.phone,email:contact.email,note:'外部报销建档 · '+row.receipt};
        } else throw fail('请核对垫付人，再选关联已有或新建往来方。');
        const staged=[], uploads=[];
        const load=db.prepare('SELECT mime,size,bytes FROM ledger_external_files WHERE id=? AND invite_id=?');
        const registered=db.prepare('SELECT 1 FROM ledger_uploads WHERE id=?');
        try {
            for (const line of lines) {
                // The outside form accepts an invoice attachment before its number is reviewed.
                line.receiptStatus=line.receiptStatus==='已取得发票' && line.invoiceNumber ? '已取得发票' : '待补票';
                for (const proof of line.attachments) {
                    const stored=load.get(proof.id,row.id);
                    if (!stored || stored.size!==proof.size || stored.mime!==proof.mime || sha(stored.bytes)!==proof.sha256 || registered.get(proof.id)) {
                        throw fail('附件原件未通过核验，请核对收件箱。',409);
                    }
                    const objectKey=OWNER+'/'+proof.id;
                    await store.bucket().put(objectKey,new Blob([stored.bytes]).stream());
                    staged.push(proof.id);
                    uploads.push({...proof,objectKey});
                }
            }
            return await reimbursements.adoptExternal({id:row.id,projectId:row.project_id,contactId,newContact,lines,uploads,
                receipt:row.receipt,externalBankEnvelope:bankEnvelope},actor);
        } finally {
            for (const id of staged) {
                if (!registered.get(id)) fs.rmSync(store.filePath(OWNER+'/'+id),{force:true});
            }
        }
    }
    function cleanup() {
        db.prepare('DELETE FROM ledger_external_ocr WHERE invite_id IN '+
            '(SELECT id FROM ledger_external_invites WHERE expires_at<=? OR revoked_at IS NOT NULL)').run(clock());
        db.prepare('DELETE FROM ledger_external_invites WHERE (received_at IS NULL AND expires_at<?) OR resolved_at<?')
            .run(clock()-30*DAY,clock()-90*DAY);
    }
    function invalidateOutstanding() {
        db.prepare('UPDATE ledger_external_invites SET revoked_at=? WHERE received_at IS NULL AND revoked_at IS NULL').run(clock());
        db.exec('DELETE FROM ledger_external_ocr');
    }
    return {context,recognize,submit,list,create,detail,bankAccount,file,revoke,adopt,discard,cleanup,invalidateOutstanding};
}
