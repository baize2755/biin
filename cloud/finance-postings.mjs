// Confirm locally against an authenticated, freshly read book. A funding notice,
// a share, or a promise to pay can never post a journal or imply input VAT.
import {createHash} from 'node:crypto';
import {OWNER} from '../desktop/store.mjs';
import {amountCents, validEvidenceDate} from '../lib/reimbursements.mjs';
import {ACCOUNTS} from '../lib/ledger.mjs';

const hash = parts => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const fail = (message,status=409) => { throw Object.assign(new Error(message), {status}) };
const money = n => (n / 100).toFixed(2);
const normalize = name => String(name || '').normalize('NFKC').replace(/\s/g,'').toUpperCase();
const generated = id => /^fin_[a-f0-9]{64}$/.test(id);
const linkId = id => 'finlink_' + id;
const postedId = id => 'fin_' + id;

export function financeEntryLinked(store, entryId) {
  if (generated(entryId)) return true;
  return !!store.sqlite.prepare("SELECT 1 FROM ledger_audit WHERE owner=? AND record_id=? AND id GLOB 'finlink_*' LIMIT 1")
    .get(OWNER,entryId);
}

// Inter-company settlements deliberately use the existing adjustment voucher.
// This preserves partner-specific balances even when running an older ledger.
function proposals({book,code,origin},company) {
  const output = [];
  const owner = book.owner === code;
  function add(event,phase,type,label,note,pair,block='',parentId='') {
    const id = hash([origin,code,book.kind,book.id,event.id,phase]);
    const title = label + ' · ' + (event.title || event.ref);
    const hint = (pair ? '借' + ACCOUNTS[pair[0]] + '，贷' + ACCOUNTS[pair[1]] + '。' : '') + note;
    if (!Number.isSafeInteger(event.amountCents) || event.amountCents < 1 || event.amountCents > 1e12)
      fail('金额超出账套单据上限，请由财务核对。');
    output.push({id,title,hint,type,amountCents:event.amountCents,entryId:'',state:'ready',
      pair,block,parentId,reference:event.vendorRef || event.ref});
    return id;
  }
  for (const line of book.lines) {
    if (line.state !== 'approved' || !line.paid) continue;
    const invoice = line.invoice === 'received' && normalize(line.invoiceTitle);
    const ours = !!invoice && normalize(company) === invoice;
    const check = invoice && !ours ? '发票抬头与本账套公司不符。请核对实际采购人、合同及票据，暂不生成我方成本。' : '';
    const proof = '核对实际采购、验收和抬头，按含税额暂记成本。凭证及进项另行核实。';
    if (line.kind === 'call') {
      if (!owner) continue;
      if (line.stage === 'prepay') {
        const prior = add(line,'payment','prepay_vendor','供应商预付款','请选择实际供应商。付款只记预付，尚未计入成本。');
        if (line.recognized)
          add(line,'recognition','settle_prepay','验收结转预付款','冲减同一供应商预付，无需重复记付款。'+proof,null,check,prior);
      } else if (line.recognized) {
        add(line,'payment','vendor_bank','支付供应商款',proof,null,check);
      }
    } else if (line.kind === 'claim') {
      if (line.by === code) {
        if (owner || ours) {
          add(line,'outlay','expense_bank','已垫付项目费用',
            '可关联已审核的本项目报销费用行。新建仅适用于本公司直接付款。'+proof,null,check);
        } else {
          add(line,'outlay','adjustment','为项目方代垫',
            '选择项目发起方，仅用于受托代付。自购或存在服务对价的，请先核实合同与发票。',['1221','1002']);
        }
      } else if (owner) {
        add(line,'outlay','adjustment','确认伙伴代垫',
          '选择垫付伙伴。仅适用于我方是实际采购人的情形。'+proof,['1405','2241'],check);
      }
    }
  }
  for (const tx of book.transfers) {
    if (tx.state !== 'verified' || ![tx.from,tx.to].includes(code)) continue;
    const sent = tx.from === code;
    const pair = owner ? (sent ? ['2241','1002'] : ['1002','2241']) :
      (sent ? ['1221','1002'] : ['1002','1221']);
    add(tx,'transfer','adjustment',sent?'对公转出':'对公到账',
      '选择对方工作室核对回单。仅处理代垫与项目往来，服务价款、购销或实缴出资请按实另行核算。',pair);
  }
  return output;
}

function matches(record,plan,projectId,records) {
  if (record?.projectId !== projectId || !record.contactId || record.opcOrderId) return false;
  const n = plan.amountCents;
  if (plan.pair) {
    if (record.kind !== 'adjustment' || record.lines?.length !== 2) return false;
    return plan.pair.every((account,i) => record.lines.some(row => row.account === account &&
      amountCents(row[i ? 'credit' : 'debit']) === n && Number(row[i ? 'debit' : 'credit'] || 0) === 0));
  }
  if (record.kind !== 'entry' || amountCents(record.amount) !== n) return false;
  if (record.type === plan.type) return true;
  if (plan.type !== 'expense_bank') return false;
  if (record.type === 'vendor_bank') return true;
  if (!['employee_expense','producer_expense'].includes(record.type)) return false;
  return records.some(bill => bill.kind === 'projectReimbursement' && bill.status !== 'draft' &&
    bill.id === record.reimbursementId && bill.projectId === projectId &&
    bill.lines.some(line => line.entryId === record.id && amountCents(line.amount) === n));
}

function index({records,audit}) {
  const sources = new Map(), linked = new Set(), requests = new Map();
  for (const row of audit) {
    const link = row.id.startsWith('finlink_');
    if (!link && !(generated(row.record_id) && row.before === null && row.after)) continue;
    const id = link ? row.id.slice(8) : row.record_id.slice(4);
    const meta = JSON.parse(row.after);
    sources.set(id,{...meta,entryId:row.record_id});
    linked.add(row.record_id);
    if (meta.financeRequest) requests.set(meta.financeRequest,id);
  }
  return {records,byId:new Map(records.map(item=>[item.id,item])),sources,linked,requests};
}

function prepare(input,local) {
  const {book,code,origin} = input;
  if (!book.projectId || local.byId.get(book.projectId)?.kind !== 'project') return [];
  if (!origin || !code || book.my.code !== code) fail('协作工作室已变化。',403);
  const plans = proposals(input, local.byId.get('settings')?.name);
  for (const plan of plans) {
    const source = local.sources.get(plan.id);
    const entry = local.byId.get(source?.entryId || postedId(plan.id));
    if (plan.parentId && plans.find(p=>p.id===plan.parentId)?.state !== 'posted')
      plan.block = '先在本账套核对并登记原供应商预付款。';
    if (source || entry) {
      plan.entryId = source?.entryId || entry.id;
      if (!source || !entry || source.contactId !== entry.contactId || source.date !== entry.date ||
          !matches(entry,plan,book.projectId,local.records))
        plan.block = '关联流水已变更或删除，请复核原始凭证，避免重复入账。';
      else plan.state = 'posted';
    }
    if (plan.block) {
      plan.state = 'check';
      plan.hint = plan.block;
    }
  }
  return plans;
}

export function financePostings(input) {
  if (!input.book.projectId) return [];
  const local = index(input.snapshot || input.store.snapshot());
  return prepare(input,local).map(({id,title,hint,type,amountCents,entryId,state}) =>
    ({id,title,hint,type,amountCents,entryId,state}));
}

export async function postFinance(input) {
  const {book,code,origin,store,body,actor,saveOps} = input;
  if (actor?.source !== 'local' || !actor.roles?.includes('admin') ||
      (Array.isArray(actor.permissions) && !actor.permissions.includes('finance.write')))
    fail('当前账号没有协作入账权限。',403);
  if (body.action !== 'post' || body.confirmed !== true || body.id !== book.id ||
      body.version !== book.version || !/^[A-Za-z0-9_-]{8,80}$/.test(body.requestId || ''))
    fail('请刷新协作单并确认本次入账。');
  const revision = store.revision();
  const local = index(store.snapshot());
  const plans = prepare(input,local);
  const plan = plans.find(p=>p.id === body.postingId);
  if (!plan) fail('请先关联本工作室项目并核对待入账事项。');
  const {date,contactId,entryId} = body;
  const today = new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
  if (!validEvidenceDate(date) || date > today || local.byId.get(contactId)?.kind !== 'contact')
    fail('请核对本地记账日期与实际往来对象。',400);
  const financeRequest = hash([origin,code,body.requestId]);
  const previous = local.requests.get(financeRequest);
  if (previous && previous !== plan.id) fail('该操作编号已使用，请刷新核对。');
  if (plan.state === 'check') fail(plan.hint);
  if (plan.state === 'posted') {
    const prior = local.byId.get(plan.entryId);
    if (prior.contactId === contactId && prior.date === date && prior.id === (entryId || postedId(plan.id))) return;
    fail('此事项已经入账，请核对原单据。');
  }
  let prepayment;
  if (plan.parentId) {
    const original = local.byId.get(plans.find(p=>p.id===plan.parentId).entryId);
    if (original.contactId !== contactId || original.date > date) fail('结转时请选择原预付供应商，日期不能早于预付。');
    const links = local.records.filter(r=>r.kind === 'businessLink');
    if (links.some(r=> r.entryId === entryId && r.rootId !== original.id))
      fail('所选结转流水已归入其他业务，请核对原预付款。');
    if (links.some(r=>r.rootId === original.id && r.entryId !== entryId &&
        ['settle_prepay','refund_vendor'].includes(local.byId.get(r.entryId)?.type)))
      fail('该预付款已有关联结转或退款，请核实余额并关联已有凭证。');
    if (!entryId) {
      const outstanding = local.records.reduce((n,r)=>{
        if (r.kind !== 'entry' || r.contactId !== original.contactId || r.projectId !== original.projectId) return n;
        if (r.type === 'prepay_vendor') return n+amountCents(r.amount);
        if (['settle_prepay','refund_vendor'].includes(r.type)) return n-amountCents(r.amount);
        return n;
      },0);
      if (!Number.isSafeInteger(outstanding) || outstanding < plan.amountCents)
        fail('该供应商在本项目的预付款余额不足，请核实退款或关联已结转的流水。');
      prepayment = original;
    }
  }
  const {projectId} = book;
  const eligible = entry => entry?.contactId === contactId && entry.date === date &&
    matches(entry,plan,projectId,local.records);
  if (entryId) {
    const entry = local.byId.get(entryId);
    if (!eligible(entry)) fail('请核对已有流水的项目、业务、日期、对象及金额。');
    if (generated(entryId) || local.linked.has(entryId) || book.legacyEntryIds?.includes(entryId))
      fail('该流水已关联其他协作费用。');
    // The existing voucher can be a protected reimbursement or in a closed month.
    // Add an immutable audit cross-reference only. Full ledger backups retain it.
    const db = store.sqlite;
    db.exec('BEGIN IMMEDIATE');
    try {
      if (store.revision() !== revision || financeEntryLinked(store,entryId)) fail('账套已更新，请刷新。');
      db.prepare('INSERT INTO ledger_audit(id,owner,at,action,record_id,before,after) VALUES(?,?,?,?,?,NULL,?)')
        .run(linkId(plan.id),OWNER,new Date().toISOString(),'协作资金关联已有流水',entryId,
          JSON.stringify({contactId,date,projectId,financeRequest,postingId:plan.id}));
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return;
  }
  if (local.records.some(r=>eligible(r) && !local.linked.has(r.id)))
    fail('已有同日、同金额和对象的相符流水，请优先核对并关联原单。');
  const amount = money(plan.amountCents);
  const record = {id:postedId(plan.id),doc:'XF-'+plan.id.slice(0,18),date,projectId,contactId,
    memo:plan.title+' · '+plan.reference,financeRequest};
  if (plan.pair) {
    record.kind = 'adjustment';
    record.lines = [{account:plan.pair[0],debit:amount,credit:''},{account:plan.pair[1],debit:'',credit:amount}];
  } else {
    Object.assign(record,{kind:'entry',type:plan.type,amount,rate:0,vat:'',deductible:false,evidence:'待补'});
  }
  const ops = [{action:'save',record}];
  if (prepayment) {
    // Keep the advance and its settlement in the same business case.
    if (prepayment.addonId) record.addonId = prepayment.addonId;
    if (prepayment.contractId) record.contractId = prepayment.contractId;
    ops.push({action:'save',record:{id:'link-'+record.id,kind:'businessLink',rootId:prepayment.id,entryId:record.id}});
  }
  await saveOps(ops,revision,'协作资金确认入账');
}
