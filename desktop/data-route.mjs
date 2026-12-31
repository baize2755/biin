import { vatChoiceErrors } from '../lib/vat-choice.mjs';
import { openingTransition } from '../lib/opening.mjs';
import { MAX_PROJECT_RECORD_CHARS, MAX_PROJECT_RECORD_BYTES } from '../lib/project-lifecycle.mjs';
import { projectSequence, projectCode } from '../lib/identifiers.mjs';
import { nextContractCode } from '../lib/contracts.mjs';
import { templateUsage } from '../lib/contracts.mjs';
import { env } from './store.mjs';
import { validateRecord, calculate, recordDates, DEFAULTS, monthEnd } from '../lib/ledger.mjs';
import { REIMBURSEMENT, reimbursedEntryIds, visibleReimbursementRecord } from '../lib/reimbursements.mjs';
import { protectedAdvanceRecords, validateAdvanceCapacity } from '../lib/reimbursement-advances.mjs';
import { validateBusinessLinks } from '../lib/business-links.mjs';
import { PROJECT_ADDON, validateAddonRecord } from '../lib/project-addons.mjs';
const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const kinds = ['opening', PROJECT_ADDON, 'businessLink', REIMBURSEMENT, 'projectPlan', 'projectDocument', 'workReminder', 'contractTemplate', 'contract', 'contractEvent', 'settings', 'project', 'contact', 'employee', 'entry', 'payroll', 'labor', 'asset', 'adjustment', 'taxPeriod', 'close'];
async function getRecords(owner) { const r = await env.DB.prepare('SELECT id,kind,data FROM ledger_records WHERE owner=? ORDER BY id').bind(owner).all(); return r.results.map((x) => ({ ...JSON.parse(x.data), id: x.id, kind: x.kind })); }
function ownerOf(request) { return request.headers.get('oai-authenticated-user-id'); }
function onlyWorkflowState(change) {
    const before = change.old, after = change.record;
    if (change.action !== 'update' || !before || !['project', 'contract'].includes(after.kind))
        return false;
    return [...new Set([...Object.keys(before), ...Object.keys(after)])].every(key => ['status', 'statusChangedAt'].includes(key) || JSON.stringify(before[key]) === JSON.stringify(after[key]));
}
function onlyAddonAttribution(change) {
    const { old, record } = change;
    return change.action === 'update' && record.kind === 'entry' && [...new Set([...Object.keys(old), ...Object.keys(record)])].every(key => key === 'addonId' || JSON.stringify(old[key]) === JSON.stringify(record[key]));
}
function onlyReimbursementProof(change, command) {
    const { old, record } = change;
    if (command !== 'supplement' || change.action !== 'update' || !['employee_expense', 'producer_expense'].includes(old?.type) || !old.reimbursementId || old.deductible)
        return false;
    const evidence = new Set(['invoice', 'vat', 'evidence', 'attachments']);
    return [...new Set([...Object.keys(old), ...Object.keys(record)])].every(key => evidence.has(key) || JSON.stringify(old[key]) === JSON.stringify(record[key]));
}
function externalAdoptionWrites(adoption, owner, token) {
    const guard = ' EXISTS(SELECT 1 FROM ledger_meta WHERE owner=? AND token=?)';
    const writes = adoption.uploads.map(file => env.DB.prepare('INSERT INTO ledger_uploads(id,owner,name,mime,size,object_key,at) SELECT ?,?,?,?,?,?,? WHERE' + guard)
        .bind(file.id, owner, file.name, file.mime, file.size, file.objectKey, new Date(adoption.now).toISOString(), owner, token));
    writes.push(env.DB.prepare('UPDATE ledger_external_invites SET resolved_at=?,resolved_by=?,bill_id=?,payload=NULL WHERE id=? AND' + guard)
        .bind(adoption.now, adoption.actorId, adoption.billId, adoption.id, owner, token));
    writes.push(env.DB.prepare('DELETE FROM ledger_external_files WHERE invite_id=? AND' + guard).bind(adoption.id, owner, token));
    return writes;
}
function auditRecord(value) {
    if (!value?.includes('"externalBankEnvelope"'))
        return value;
    return JSON.stringify(visibleReimbursementRecord(JSON.parse(value)));
}
export async function GET(request) {
    const owner = ownerOf(request);
    if (!owner)
        return json({ error: '请使用你的 ChatGPT 账号登录后打开正式账套。' }, 401);
    if (!env.DB)
        return json({ error: '数据服务未就绪，请稍后重试。' }, 503);
    const u = new URL(request.url);
    if (u.searchParams.get('audit')) {
        const a = await env.DB.prepare('SELECT at,action,record_id AS recordId,before,after FROM ledger_audit WHERE owner=? ORDER BY at DESC LIMIT 200').bind(owner).all();
        return json({ audit: a.results.map(row => ({ ...row, before: auditRecord(row.before), after: auditRecord(row.after) })) });
    }
    const cursor = u.searchParams.get('cursor') || '';
    const a = await env.DB.prepare('SELECT id,kind,data FROM ledger_records WHERE owner=? AND id>? ORDER BY id LIMIT 501').bind(owner, cursor).all();
    const meta = await env.DB.prepare('SELECT revision FROM ledger_meta WHERE owner=?').bind(owner).first();
    const rows = [];
    let pageBytes = 0;
    const encoder = new TextEncoder();
    for (const row of a.results.slice(0, 500)) {
        const size = encoder.encode(row.data).byteLength;
        if (rows.length && pageBytes + size > 2800000)
            break;
        rows.push(row);
        pageBytes += size;
    }
    const more = a.results.length > rows.length;
    return json({ records: rows.map((x) => visibleReimbursementRecord({ ...JSON.parse(x.data), id: x.id, kind: x.kind })), revision: meta?.revision || 0, next: more ? rows[rows.length - 1].id : null });
}
export async function POST(request, reimbursementCommand = '', adoption, screeningCommand = '') {
    const owner = ownerOf(request);
    if (!owner)
        return json({ error: '登录后才能保存正式账套。' }, 401);
    const origin = request.headers.get('origin');
    if (origin && origin !== new URL(request.url).origin)
        return json({ error: '不允许跨站写入' }, 403);
    if (!env.DB)
        return json({ error: '数据库尚未就绪' }, 503);
    try {
        const text = await request.text();
        if (text.length > 4000000)
            return json({ error: '单批数据过大，请分批导入。' }, 413);
        const body = JSON.parse(text);
        const ops = body.ops;
        if (!Array.isArray(ops) || ops.length < 1 || ops.length > 100)
            return json({ error: '每次保存1—100条记录，请分批处理。' }, 400);
        if (!Number.isInteger(body.revision))
            return json({ error: '缺少数据版本，请刷新。' }, 400);
        const before = await getRecords(owner);
        const mm = await env.DB.prepare('SELECT revision FROM ledger_meta WHERE owner=?').bind(owner).first();
        if ((mm?.revision || 0) !== body.revision)
            return json({ error: '账套已在其他页面更新，请刷新后再保存。' }, 409);
        let next = before.map(x => ({ ...x }));
        const managedEntries = reimbursedEntryIds(before);
        const linkedAdvances = protectedAdvanceRecords(before);
        const changes = [];
        const ids = new Set();
        const sequence = await env.DB.prepare('SELECT project FROM ledger_sequences WHERE owner=?').bind(owner).first();
        let projectNumber = projectSequence(before, Number(sequence?.project || 0));
        for (const op of ops) {
            const r = op.record;
            if (!r?.id || ids.has(r.id) || !kinds.includes(r.kind))
                return json({ error: '记录类型或编号无效 / 批次存在重复' }, 400);
            ids.add(r.id);
            const old = next.find(x => x.id === r.id);
            if (!reimbursementCommand && (r.kind === REIMBURSEMENT || managedEntries.has(r.id) || linkedAdvances.has(r.id) || r.reimbursementId || old?.reimbursementId))
                return json({ error: '该记录由项目报销单管理，请进入报销单处理。迁移时请使用完整备份。' }, 409);
            if (r.kind === 'contractTemplate' && op.action === 'save' && !screeningCommand) {
                if (r.screening && !old?.screening)
                    return json({ error: '请通过来稿审查创建筛查记录。' }, 409);
                if (old?.screening) {
                    // Old clients may omit review metadata during edits. Preserve the immutable original.
                    if (!r.attachments?.some((a) => a.id === (old.originalFileId || old.fileId)))
                        return json({ error: '修订不能移除来稿原件。' }, 409);
                    r.screening = old.screening;
                    if (old.originalFileId)
                        r.originalFileId = old.originalFileId;
                }
            }
            if (old?.kind === 'projectDocument')
                return json({ error: '已确认项目资料与原件不可覆盖或删除，请新增版本或恢复引用。' }, 400);
            if (old?.kind === 'contractEvent' && ['version', 'signed'].includes(old.eventType))
                return json({ error: '已保存的合同版本与签署原件不可覆盖，请新增版本。' }, 400);
            if (old && old.kind !== r.kind)
                return json({ error: '不能改变记录类型。' }, 400);
            if (op.action === 'delete') {
                if (r.kind === 'settings')
                    return json({ error: '公司设置不能删除，请在设置中修改。' }, 400);
                if (!old)
                    return json({ error: '记录已不存在，请刷新。' }, 409);
                if (!body.reason?.trim())
                    return json({ error: '删除或解锁需填写原因。' }, 400);
                next = next.filter(x => x.id !== r.id);
                changes.push({ old, record: r, action: 'delete' });
            }
            else if (op.action === 'save') {
                const clean = JSON.parse(JSON.stringify(r));
                if (!old && r.kind === 'project')
                    clean.code = projectCode(++projectNumber);
                if (!old && r.kind === 'contract')
                    clean.code = nextContractCode(next);
                if (old && ['project', 'contract'].includes(r.kind) && clean.code !== old.code)
                    return json({ error: '内部编号不可修改' }, 400);
                const encoded = JSON.stringify(clean);
                const projectRecord = ['projectPlan', 'projectDocument'].includes(r.kind);
                if (encoded.length > (projectRecord ? MAX_PROJECT_RECORD_CHARS : r.kind === 'opening' ? 320000 : r.kind === REIMBURSEMENT ? 260000 : ['contractTemplate', 'contractEvent', 'contract'].includes(r.kind) ? 180000 : 32000) || (projectRecord && new TextEncoder().encode(encoded).byteLength > MAX_PROJECT_RECORD_BYTES))
                    return json({ error: '单条记录内容过长' }, 400);
                next = next.filter(x => x.id !== r.id);
                next.push(clean);
                changes.push({ old, record: clean, action: old ? 'update' : 'create' });
            }
            else
                return json({ error: '未知操作' }, 400);
        }
        for (const c of changes) {
            if (c.action === 'delete' && c.old?.kind === 'contractTemplate') {
                const count = templateUsage(c.old, next).length;
                if (count)
                    return json({ error: '该模板已被' + count + '份合同引用，请使用归档；历史合同和原件会继续保留。' }, 400);
            }
            if (c.action !== 'delete' && c.record.kind === 'contract') {
                const t = next.find(x => x.kind === 'contractTemplate' && x.id === c.record.templateId);
                if (t?.screening && !t.screening.confirmedAt && c.old?.templateId !== t.id)
                    return json({ error: '请先在模板库核对来稿条款和待填项。' }, 409);
                if (t?.archived && c.old?.templateId !== t.id)
                    return json({ error: '该模板已归档，请选择常用模板，或先在模板库恢复。' }, 400);
            }
        }
        for (const change of changes) {
            const record = change.record;
            if (change.action === 'delete' || record.kind !== 'contractEvent' || record.eventType !== 'invoice' || !record.invoiceEntryId)
                continue;
            const source = next.find(row => row.kind === 'entry' && row.id === record.invoiceEntryId);
            if (source)
                record.attachments = Array.isArray(source.attachments) ? source.attachments : [];
        }
        for (const c of changes)
            if (c.action !== 'delete') {
                const r = c.record;
                for (const f of r.attachments || []) {
                    const u = await env.DB.prepare('SELECT id FROM ledger_uploads WHERE owner=? AND id=?').bind(owner, f.id).first();
                    if (!u)
                        return json({ error: '附件原件未保存在本机，请使用完整备份恢复。' }, 400);
                }
                if (r.kind === 'contractTemplate') {
                    const f = await env.DB.prepare('SELECT id,mime FROM ledger_uploads WHERE owner=? AND id=?').bind(owner, r.fileId).first();
                    if (!f || f.mime !== 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
                        return json({ error: '合同模板DOCX原件不存在，请重新上传。' }, 400);
                }
            }
        for (const c of changes)
            if (c.action !== 'delete') {
                const errors = validateRecord(c.record, next);
                if (errors.length)
                    return json({ error: errors.join('；') }, 400);
                if (c.record.kind === 'settings' && c.record.id !== 'settings')
                    return json({ error: '设置记录编号必须为settings' }, 400);
                if (c.record.kind === 'taxPeriod' && c.record.id !== 'tax-' + c.record.month)
                    return json({ error: '税算所属期编号无效' }, 400);
                if (c.record.kind === 'close') {
                    const month = c.record.month;
                    if (c.record.id !== 'close-' + month)
                        return json({ error: '月结编号无效' }, 400);
                    if (c.record.locked) {
                        const s = next.find(x => x.kind === 'settings');
                        if (!s?.taxConfirmed)
                            return json({ error: '先核实税务参数再月结。' }, 400);
                        const t = next.find(x => x.kind === 'taxPeriod' && x.month === month);
                        if (!t?.confirmed)
                            return json({ error: '先完成本月税算核对再月结。' }, 400);
                        const calc = calculate(next, month);
                        if (calc.issues.some((i) => i.level === 'error'))
                            return json({ error: '请先处理月末检查中的错误。' }, 400);
                    }
                }
            }
        for (const c of changes)
            if (c.old?.kind === PROJECT_ADDON && c.action === 'update' && c.old.projectId !== c.record.projectId)
                return json({ error: '已建立的增项归属固定在原主项目。' }, 400);
        const openingErrors = openingTransition(before, next, changes, body.reason);
        if (openingErrors.length)
            return json({ error: openingErrors.slice(0, 5).join('；') }, 400);
        const linkErrors = validateBusinessLinks(next);
        if (linkErrors.length)
            return json({ error: linkErrors.join('；') }, 400);
        for (const r of next) {
            if (r.addonId || r.baseContractId) {
                const invalid = validateAddonRecord(r, next);
                if (invalid.length)
                    return json({ error: invalid.join('；') }, 400);
            }
            if ([REIMBURSEMENT, 'projectPlan', 'projectDocument', 'contract', 'contractEvent', 'contractTemplate'].includes(r.kind) || r.contractId || r.invoiceEntryId) {
                const errors = validateRecord(r, next);
                if (errors.length)
                    return json({ error: errors.join('；') }, 400);
            }
            if (r.projectId && !next.some(x => x.id === r.projectId && x.kind === 'project'))
                return json({ error: '项目仍被业务引用，不能删除。' }, 400);
            if (r.contactId && !next.some(x => x.id === r.contactId && x.kind === 'contact'))
                return json({ error: '往来对象仍被引用，不能删除。' }, 400);
            if (r.employeeId && !next.some(x => x.id === r.employeeId && x.kind === 'employee'))
                return json({ error: '员工仍有工资记录，不能删除。' }, 400);
            if (r.purchaseId && !next.some(x => x.id === r.purchaseId))
                return json({ error: '资产仍关联该购置记录，不能删除。' }, 400);
        }
        const vatErrors = vatChoiceErrors(before, next, changes);
        if (vatErrors.length)
            return json({ error: vatErrors.join('，') }, 400);
        const advanceErrors = validateAdvanceCapacity(next);
        if (advanceErrors.length)
            return json({ error: advanceErrors.join('；') }, 400);
        if (changes.some(c => c.record.kind === 'settings')) {
            const old = before.find(x => x.kind === 'settings');
            const cur = next.find(x => x.kind === 'settings');
            if (old && before.some(x => ['entry', 'payroll', 'labor', 'adjustment'].includes(x.kind)) && old.startDate !== cur?.startDate)
                return json({ error: '已有业务不能改变启用日。' }, 400);
        }
        const locked = before.filter(x => x.kind === 'close' && x.locked);
        for (const lock of locked) {
            const unlocking = changes.some(c => c.record.id === lock.id && (c.action === 'delete' || !c.record.locked));
            if (unlocking) {
                if (!body.reason?.trim())
                    return json({ error: '反结账必须说明原因' }, 400);
                if (changes.length !== 1)
                    return json({ error: '请先单独反结账，再修改业务' }, 400);
                continue;
            }
            const a = calculate(before, lock.month).journals, b = calculate(next, lock.month).journals;
            if (JSON.stringify(a) !== JSON.stringify(b))
                return json({ error: lock.month + '已月结，此修改会影响已结账数据；请先反结账并记录原因。' }, 423);
            for (const c of changes)
                if (!onlyWorkflowState(c) && !onlyAddonAttribution(c) && !onlyReimbursementProof(c, reimbursementCommand) && [...recordDates(c.old), ...recordDates(c.record)].some(d => d <= monthEnd(lock.month)))
                    return json({ error: lock.month + '及之前已锁定，请先反结账。' }, 423);
        }
        // Reject financial impossibilities, while allowing warnings that need human review.
        const latest = next.flatMap(recordDates).sort().at(-1) || DEFAULTS.startDate;
        const calc = calculate(next, latest.slice(0, 7));
        if (calc.people.payroll.some((r) => r.net < 0) || calc.people.labor.some((r) => r.net < 0))
            return json({ error: '实发金额不能为负，请检查个人扣除或个税覆盖值。' }, 400);
        const token = crypto.randomUUID(), now = new Date().toISOString(), rev = body.revision + 1;
        const stmts = [env.DB.prepare('INSERT OR IGNORE INTO ledger_meta(owner,revision,token) VALUES(?,0,\'\')').bind(owner), env.DB.prepare('UPDATE ledger_meta SET revision=?,token=? WHERE owner=? AND revision=?').bind(rev, token, owner, body.revision)];
        for (const c of changes) {
            const r = c.record;
            if (c.action === 'delete')
                stmts.push(env.DB.prepare('DELETE FROM ledger_records WHERE owner=? AND id=? AND EXISTS(SELECT 1 FROM ledger_meta WHERE owner=? AND token=?)').bind(owner, r.id, owner, token));
            else
                stmts.push(env.DB.prepare('INSERT INTO ledger_records(owner,id,kind,data,updated) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM ledger_meta WHERE owner=? AND token=?) ON CONFLICT(owner,id) DO UPDATE SET kind=excluded.kind,data=excluded.data,updated=excluded.updated').bind(owner, r.id, r.kind, JSON.stringify(r), now, owner, token));
            stmts.push(env.DB.prepare('INSERT INTO ledger_audit(id,owner,at,action,record_id,before,after) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM ledger_meta WHERE owner=? AND token=?)').bind(crypto.randomUUID(), owner, now, c.action + (body.reason ? '：' + body.reason : ''), r.id, c.old ? JSON.stringify(c.old) : null, c.action === 'delete' ? null : JSON.stringify(r), owner, token));
        }
        stmts.push(env.DB.prepare('INSERT INTO ledger_sequences(owner,project) SELECT ?,? WHERE EXISTS(SELECT 1 FROM ledger_meta WHERE owner=? AND token=?) ON CONFLICT(owner) DO UPDATE SET project=MAX(project,excluded.project)').bind(owner, projectNumber, owner, token));
        if (adoption && reimbursementCommand === 'external-adopt')
            stmts.push(...externalAdoptionWrites(adoption, owner, token));
        const results = await env.DB.batch(stmts);
        if (!results[1].meta.changes)
            return json({ error: '发生同时修改，未保存任何数据，请刷新重试。' }, 409);
        return json({ ok: true, revision: rev, records: changes.filter(c => c.action !== 'delete').map(c => visibleReimbursementRecord(c.record)) });
    }
    catch (e) {
        console.error('ledger write', e.message);
        return json({ error: '保存失败：' + (e.message || '未知错误') }, 400);
    }
}
