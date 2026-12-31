// Invocations run in the signed hub's BEGIN IMMEDIATE transaction. Only approved
// project terms travel between studios. Local ledgers, invoice images and credentials
// stay with the studio. A recorded payment is never a command to move money.
import {randomUUID} from 'node:crypto';
import {digest, fail, list, memberCode, number, obj, str} from './protocol.mjs';
import {splitCents, splitExpense} from '../lib/partnership-money.mjs';

const schema = `
  CREATE TABLE IF NOT EXISTS partnerships (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES members(code),
    project_id TEXT NOT NULL, status TEXT NOT NULL, version INTEGER NOT NULL,
    data TEXT NOT NULL, updated TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS by_partnership_project
    ON partnerships(owner,project_id) WHERE status != 'cancelled';
  CREATE TABLE IF NOT EXISTS partnership_readers (
    code TEXT NOT NULL REFERENCES members(code),
    id TEXT NOT NULL REFERENCES partnerships(id), PRIMARY KEY(code,id)
  );
  CREATE INDEX IF NOT EXISTS by_reader_partnership ON partnership_readers(id);
`;
const must = ok => { if (!ok) fail('合伙安排已变化或尚不能执行此操作，请刷新后核对。', 409); };
const requireRisk = accepted => {
  if (accepted !== true) fail('请先确认项目收益不保证，按份额共担支出和亏损。');
  return true;
};
function invoiceStatus(value) {
  if (!['pending', 'received', 'none'].includes(value)) fail('请核对发票状态。');
  return value;
}
function stages(raw) {
  const result = list(raw ?? [], 24).map(row => ({
    name: str(obj(row).name, '预算分项', 40), bps: number(row.bps, '费用比例', 0, 10000)
  }));
  if (result.length && (new Set(result.map(v => v.name)).size !== result.length ||
      result.reduce((sum, row) => sum + row.bps, 0) !== 10000))
    fail('预算分项不能重名，合计须为 100%。');
  return result;
}

// Explicit allow-list for both the sending OPC and receiving hub.
export function cleanPartnership(raw) {
  const x = obj(raw);
  const action = str(x.action, '合伙操作', 16);
  if (action === 'list') return {action};
  const requestId = str(x.requestId, '操作编号', 80);
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(requestId)) fail('请重新生成操作编号。');
  if (action === 'create') {
    const invitees = list(x.invitees, 20, 1).map(memberCode);
    if (new Set(invitees).size !== invitees.length) fail('请勿重复邀请同一伙伴。');
    return {action, requestId, projectId: str(x.projectId, '项目编号', 120),
      title: str(x.title, '合伙项目标题', 120), invitees, poolBps: number(x.poolBps, '开放份额', 1, 10000),
      revenueCents: number(x.revenueCents, '预期净回款'), budgetCents: number(x.budgetCents, '共担预算', 1),
      stages: stages(x.stages), riskAccepted: requireRisk(x.riskAccepted)};
  }
  const command = {action, requestId, id: str(x.id, '合伙编号', 64), version: number(x.version, '合伙版本', 1)};
  switch (action) {
    case 'claim':
      return {...command, bps: number(x.bps, '认领份额', 1, 10000), riskAccepted: requireRisk(x.riskAccepted)};
    case 'decline': case 'skip': case 'cancel':
      return command;
    case 'expense':
      return {...command, title: str(x.title, '费用名称', 120), amountCents: number(x.amountCents, '费用金额', 1),
        invoice: invoiceStatus(x.invoice ?? 'pending'), taxCents: number(x.taxCents ?? 0, '已含税额', 0, x.amountCents),
        ref: str(x.ref ?? '', '关联业务号', 120, false)};
    case 'pay':
      return {...command, expenseId: str(x.expenseId, '费用编号', 64)};
    case 'verify':
      return {...command, expenseId: str(x.expenseId, '费用编号', 64), code: memberCode(x.code)};
    case 'invoice':
      return {...command, expenseId: str(x.expenseId, '费用编号', 64),
        invoice: invoiceStatus(x.invoice), taxCents: number(x.taxCents, '已含税额')};
    case 'settle':
      return {...command, actualRevenueCents: number(x.actualRevenueCents, '实际净回款')};
    default: fail('没有该合伙操作。', 404);
  }
}

function member(db, code) {
  return db.prepare(`SELECT m.profile, p.can_order, p.can_receive FROM members m
    LEFT JOIN by_permissions p ON m.code=p.code
    WHERE m.code=? AND m.revoked=0 AND COALESCE(p.suspended,0)=0`).get(code);
}
function canReceive(db, code) {
  const row = member(db, code);
  return row && row.can_receive !== 0 && JSON.parse(row.profile).available !== false;
}

function newRound(db, owner, x, at) {
  if (x.invitees.includes(owner)) fail('请选择本工作室以外的伙伴。');
  if (!x.invitees.every(code => canReceive(db, code))) fail('有伙伴暂时无法接收合伙邀请。', 409);
  if (db.prepare("SELECT 1 FROM partnerships WHERE owner=? AND project_id=? AND status!='cancelled'")
      .get(owner, x.projectId)) fail('此项目已有合伙安排，请勿重复发起。', 409);
  const {projectId, title, invitees, poolBps, revenueCents, budgetCents, stages} = x;
  return {id: randomUUID(), owner, projectId, title, invitees, poolBps, revenueCents, budgetCents, stages,
    status: 'inviting', current: invitees[0], remainingBps: poolBps, version: 1, createdAt: at,
    shares: [{code: owner, bps: 10000, acceptedAt: at}], expenses: [], expenseCents: 0, actualRevenueCents: 0};
}

function advance(db, p, code, x, at) {
  const owner = p.owner === code;
  if (x.action === 'cancel') {
    must(owner && p.status === 'inviting');
    p.current = '';
    p.status = 'cancelled';
    return;
  }
  if (['claim', 'decline', 'skip'].includes(x.action)) {
    must(p.status === 'inviting' && (x.action === 'skip' ? owner : p.current === code));
    if (x.action === 'claim') {
      if (!canReceive(db, code) || !member(db, p.owner)) fail('暂不能认领该项目。', 403);
      if (x.bps > p.remainingBps) fail('认领份额超过剩余可选份额。', 409);
      p.shares.push({code, bps: x.bps, acceptedAt: at});
      p.remainingBps -= x.bps;
      p.shares[0].bps -= x.bps;
    }
    const next = p.invitees.slice(p.invitees.indexOf(p.current) + 1).find(c => canReceive(db, c));
    p.current = p.remainingBps && next ? next : '';
    if (!p.current) p.status = p.shares.length > 1 ? 'active' : 'cancelled';
    return;
  }
  must(p.status === 'active');
  if (x.action === 'expense') {
    must(owner);
    if (p.financeReservedCents) fail('请先在资金与收益完成尚未结算的供应商款项。', 409);
    if (p.expenseCents + x.amountCents > p.budgetCents) fail('超出约定共担预算，不能追加待支付款。', 409);
    if (x.ref && p.expenses.some(e => e.ref === x.ref)) fail('该关联业务已分摊。', 409);
    const committed = p.shares.map((_, i) => p.expenses.reduce((sum, e) => sum + e.parts[i].amountCents, 0));
    const amounts = splitExpense(x.amountCents, p.expenseCents, p.budgetCents, p.shares, committed);
    const parts = p.shares.map(({code}, i) => ({
      code, amountCents: amounts[i], state: amounts[i] ? 'due' : 'verified'
    }));
    const {title, amountCents, taxCents, invoice, ref} = x;
    p.expenses.push({id: randomUUID(), title, amountCents, taxCents, invoice, ref, parts, createdAt: at});
    p.expenseCents += amountCents;
    return;
  }
  if (x.action === 'settle') {
    must(owner);
    if (p.financeOpen) fail('请先在资金与收益处理报销、预付款、票据与到账差额。', 409);
    if (p.expenses.some(e => e.invoice === 'pending' || e.parts.some(row => row.state !== 'verified')))
      fail('请先核实全部分摊款和发票状态。', 409);
    p.status = 'settled';
    p.actualRevenueCents = x.actualRevenueCents;
    p.settledAt = at;
    return;
  }
  const expense = p.expenses.find(e => e.id === x.expenseId);
  must(expense);
  if (expense.financeId) fail('请在资金与收益核对实际支付和凭证。', 409);
  if (x.action === 'invoice') {
    must(owner);
    expense.taxCents = number(x.taxCents, '已含税额', 0, expense.amountCents);
    expense.invoice = x.invoice;
    return;
  }
  if (x.action === 'pay') {
    const part = expense.parts.find(row => row.code === code);
    must(part?.state === 'due');
    part.state = 'paid';
    part.paidAt = at;
    return;
  }
  must(owner && x.action === 'verify');
  const part = expense.parts.find(row => row.code === x.code);
  must(part?.state === 'paid' || (part?.state === 'due' && code === x.code));
  part.state = 'verified';
  part.verifiedAt = at;
}

function view(p, code) {
  const owner = p.owner === code;
  const expected = splitCents(p.revenueCents, p.shares);
  const caps = splitCents(p.budgetCents, p.shares);
  // Gross proceeds are split exactly once. Paid funding is refunded as part of
  // this amount. Subtracting costs again from the payout would double-charge it.
  const actual = splitCents(p.actualRevenueCents, p.shares);
  const shares = p.shares.map((s, i) => {
    const row = {...s, expectedProfitCents: expected[i] - caps[i], budgetCents: caps[i],
      profitCents: 0, payoutCents: actual[i], dueCents: 0, pendingCents: 0, paidCents: 0};
    for (const e of p.expenses) {
      const {state, amountCents} = e.parts[i];
      if (state === 'due') row.dueCents += amountCents;
      if (state === 'paid') row.pendingCents += amountCents;
      if (state === 'verified') row.paidCents += amountCents;
    }
    if (p.status === 'settled') row.profitCents = row.payoutCents - row.paidCents;
    return row;
  });
  const my = shares.find(row => row.code === code) || {
    code, bps: 0, expectedProfitCents: 0, budgetCents: 0, profitCents: 0, payoutCents: 0,
    dueCents: 0, pendingCents: 0, paidCents: 0
  };
  return {...p, projectId: owner ? p.projectId : '', invitees: owner ? p.invitees : [],
    current: owner || code === p.current ? p.current : '', my, shares: owner ? shares : [my],
    expenses: owner ? p.expenses : p.expenses.map(e => ({
      ...e, ref: '', parts: e.parts.filter(row => row.code === code)
    }))};
}

function snapshot(db, code) {
  const rows = db.prepare(`SELECT p.data FROM partnership_readers r
    JOIN partnerships p ON p.id=r.id WHERE r.code=? ORDER BY p.updated DESC, p.rowid DESC`).all(code);
  return {items: rows.map(row => view(JSON.parse(row.data), code))};
}

export function partnership(db, code, raw, inTerm = () => true) {
  const x = cleanPartnership(raw);
  const actor = member(db, memberCode(code));
  if (!actor) fail('当前工作室无权使用合伙服务。', 403);
  db.exec(schema);
  if (x.action === 'list') return snapshot(db, code);
  const fingerprint = digest(JSON.stringify(['partnerships', x]));
  const prior = db.prepare('SELECT fingerprint FROM receipts WHERE code=? AND id=?').get(code, x.requestId);
  if (prior) {
    if (prior.fingerprint !== fingerprint) fail('同一操作编号的内容发生变化，请刷新。', 409);
    return snapshot(db, code);
  }
  if (['create','claim'].includes(x.action) && !inTerm(code)) fail('协作周期已结束，已有项目可继续履约。',403);
  if (x.action==='create' && !x.invitees.every(inTerm)) fail('有伙伴的协作周期已结束。',409);
  const at = new Date().toISOString();
  let p;
  if (x.action === 'create') {
    if (actor.can_order === 0) fail('当前工作室的发单权限已暂停。', 403);
    p = newRound(db, code, x, at);
    db.prepare('INSERT INTO partnerships(id,owner,project_id,status,version,data,updated) VALUES(?,?,?,?,?,?,?)')
      .run(p.id, code, p.projectId, p.status, p.version, JSON.stringify(p), at);
  } else {
    const row = db.prepare(`SELECT p.data FROM partnerships p JOIN partnership_readers r ON p.id=r.id
        WHERE p.id=? AND r.code=?`).get(x.id, code);
    if (!row) fail('没有可见的合伙项目。', 404);
    p = JSON.parse(row.data);
    must(p.version === x.version);
    advance(db, p, code, x, at);
    p.version++;
    must(db.prepare('UPDATE partnerships SET data=?,status=?,version=?,updated=? WHERE id=? AND version=?')
      .run(JSON.stringify(p), p.status, p.version, at, p.id, x.version).changes);
  }
  if (['create', 'claim', 'decline', 'skip', 'cancel'].includes(x.action)) {
    db.prepare('DELETE FROM partnership_readers WHERE id=?').run(p.id);
    const reader = db.prepare('INSERT INTO partnership_readers(code,id) VALUES (?,?)');
    for (const share of p.shares) reader.run(share.code, p.id);
    if (p.current) reader.run(p.current, p.id);
  }
  db.prepare('INSERT INTO receipts(code,id,fingerprint) VALUES(?,?,?)').run(code, x.requestId, fingerprint);
  db.prepare('INSERT INTO events(member,name,at,details) VALUES(?,?,?,?)')
    .run(code, 'partnership-' + x.action, at, JSON.stringify({id: p.id, version: p.version}));
  return snapshot(db, code);
}

// Pre-award agreements share the authenticated partnership transport, so the
// pinned hub file manifest and existing gateways remain valid. A nested command
// fails closed on older hubs. Never turn a pitch into a ledger posting.
const pitchSchema = `
 CREATE TABLE IF NOT EXISTS agency_pitches (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL, source TEXT NOT NULL, project TEXT,
  version INTEGER NOT NULL, updated TEXT NOT NULL, data TEXT NOT NULL,
  UNIQUE(owner,source), UNIQUE(owner,project)
 );
 CREATE TABLE IF NOT EXISTS agency_pitch_readers (
  code TEXT NOT NULL, id TEXT NOT NULL REFERENCES agency_pitches(id), PRIMARY KEY(code,id)
 );
 CREATE INDEX IF NOT EXISTS by_pitch_readers ON agency_pitch_readers(id);
 CREATE TABLE IF NOT EXISTS agency_pitch_board (
  code TEXT NOT NULL, id TEXT NOT NULL, revision INTEGER NOT NULL,
  priority INTEGER NOT NULL, deadline TEXT NOT NULL, stage TEXT NOT NULL, assignee TEXT NOT NULL,
  PRIMARY KEY(code,id), FOREIGN KEY(code,id) REFERENCES agency_pitch_readers(code,id) ON DELETE CASCADE
 );
 CREATE INDEX IF NOT EXISTS by_pitch_board ON agency_pitch_board(code,priority,deadline,id);
 CREATE INDEX IF NOT EXISTS by_pitch_board_id ON agency_pitch_board(id);
 CREATE TABLE IF NOT EXISTS agency_pitch_ops (
  code TEXT NOT NULL, request TEXT NOT NULL, fingerprint TEXT NOT NULL,
  id TEXT NOT NULL REFERENCES agency_pitches(id), PRIMARY KEY(code,request)
 );
`;
const pitchStages = ['brief','proposal','submitted','waiting','paused','won','lost','cancelled'];
const terminal = stage => ['won','lost','cancelled'].includes(stage);
const pitchAssert = (ok, message='安排已变化，请刷新线索后重试。', status=409) => {
  if (!ok) fail(message, status);
};
const oneOf = (value, values) => {
  if (!values.includes(value)) fail('请核对线索选项。');
  return value;
};
const when = input => {
  if (!input) return '';
  if (typeof input !== 'string' || !/^(?:19|20|21)\d\d-\d\d-\d\d$/.test(input) ||
      !Number.isFinite(Date.parse(input)) || new Date(input).toISOString().slice(0,10)!==input) fail('请核对日期。');
  return input;
};
const confirm = x => {
  if (x.confirmed !== true) fail('请确认约定、共担上限和未中选时的处理方式。');
  return true;
};
const tiny = (value,label='说明',max=160) => str(value??'',label,max,false);
const money = v => number(v,'金额（分）',1);
const refId = v => str(v,'记录编号',100);
export function cleanPitch(raw) {
  const x=obj(raw), kind=str(x.kind,'线索操作',20);
  const q={action:'pitch',kind};
  if (kind==='list') {
    const query={...q,offset:number(x.offset??0,'分页',0,1_000_000),source:tiny(x.source,'来源',100)};
    if(x.board!==undefined){
      const b=obj(x.board);
      query.board={stage:oneOf(b.stage??'',['',...pitchStages]),view:oneOf(b.view??'',['','todo','mine','owner']),through:when(b.through)};
    }
    return query;
  }
  if (kind==='detail') return {...q,id:refId(x.id)};
  const requestId=str(x.requestId,'操作编号',80);
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(requestId)) fail('请重新生成操作编号。');
  q.requestId=requestId;
  if (kind!=='create') Object.assign(q,{id:refId(x.id),version:number(x.version,'版本',1)});
  const note=()=>str(x.note,'说明',500);
  switch(kind) {
    case 'create':
      Object.assign(q,{source:refId(x.source),title:str(x.title,'对外标题',100),
        due:when(x.due),next:tiny(x.next,'下一步',100)});
      // falls through
    case 'terms': {
      const invitees=list(x.invitees??[],12).map(s=>({code:memberCode(obj(s).code),bps:number(s.bps,'承担比例',1,9999)}));
      if(new Set(invitees.map(s=>s.code)).size!==invitees.length||invitees.reduce((a,b)=>a+b.bps,0)>=10000)
        fail('伙伴不可重复，发起方需保留份额。');
      return {...q,invitees,budgetCents:money(x.budgetCents),loss:oneOf(x.loss,['shared','owner']),confirmed:confirm(x)};
    }
    case 'approveTerms': return {...q,confirmed:confirm(x)};
    case 'declineTerms': case 'comment': case 'dispute': case 'resolve':
      return {...q,note:note()};
    case 'stage':
      return {...q,stage:oneOf(x.stage,pitchStages),next:tiny(x.next,'下一步',100),due:when(x.due),
        note:note(),assignee:x.assignee?memberCode(x.assignee):''};
    case 'link': return {...q,project:refId(x.project)};
    case 'task': {
      const type=oneOf(x.type,['time','staff','vendor','member']);
      return {...q,type,label:str(x.label,'任务',100),fee:money(x.fee),due:when(x.due),
        vendor:type==='member'?memberCode(x.vendor):str(x.vendor,'承接人或外采代称',60),
        hours:type==='time'?number(x.hours,'投入分钟',1,60000):0,scope:str(x.scope,'交付内容与验收标准',300)};
    }
    case 'accept': case 'reject': case 'deliver': case 'revise': case 'approve': case 'void':
      return {...q,task:refId(x.task),note:kind==='accept'?tiny(x.note):note()};
    case 'pay': case 'refund':
      return {...q,task:refId(x.task),amount:money(x.amount),note:note()};
    case 'transfer':
      return {...q,to:memberCode(x.to),amount:money(x.amount),note:note()};
    case 'receipt': case 'deny':
      return {...q,entry:refId(x.entry),note:note()};
    default: fail('没有该线索操作。',404);
  }
}

const sum = (rows,field) => rows.reduce((n,row)=>n+row[field],0);
const closedTask = t => ['void','rejected','approved','estimated'].includes(t.state);
const realTask = t => !['void','rejected','estimated'].includes(t.state);
function balances(p) {
  const accounts=new Map();
  const account=code=>{
    if(!accounts.has(code))accounts.set(code,{code,share:0,paid:0,sent:0,received:0,due:0,service:0,collected:0});
    return accounts.get(code);
  };
  const parts=[];
  for (const r of p.rounds) {
    const tasks=p.tasks.filter(t=>t.round===r.id);
    const cash=tasks.filter(realTask);
    const reserved=cash.reduce((v,t)=>v+t.fee-t.refunded,0);
    const estimated=sum(tasks.filter(t=>t.type==='time'&&t.state==='estimated'),'fee');
    const spent=cash.filter(t=>t.state==='approved').reduce((v,t)=>v+t.fee-t.refunded,0);
    const paid=sum(cash,'paid');
    const solo=['lost','cancelled'].includes(p.stage)&&r.loss==='owner';
    const shares=r.shares.map(s=>({...s,bps:solo?(s.code===p.owner?10000:0):s.bps}));
    shares.forEach(s=>account(s.code));
    const caps=splitCents(r.budgetCents,shares);
    const amounts=shares.map(()=>0);
    let cost=0;
    const lines=[];
    for (const t of cash.filter(t=>t.state==='approved').sort((a,b)=>a.acceptOrder-b.acceptOrder)){
      const value=t.fee-t.refunded;
      const line=value?splitExpense(value,cost,r.budgetCents,shares,amounts):shares.map(()=>0);
      cost+=value;
      line.forEach((c,i)=>{amounts[i]+=c});
      lines.push({id:t.id,cents:line});
      if(t.type==='member')account(t.vendor).service+=value;
    }
    shares.forEach((s,i)=>{account(s.code).share+=amounts[i]});
    parts.push({...r,spent,paid,reserved,estimated,caps,amounts,lines,solo,remaining:r.budgetCents-reserved});
  }
  for (const e of p.entries.filter(e=>e.state==='confirmed')) {
    if (e.kind==='transfer'){
      account(e.from).sent+=e.amount;
      account(e.to).received+=e.amount;
    } else {
      const n=e.kind==='refund'?-e.amount:e.amount;
      account(e.from).paid+=n;
      if (e.to)account(e.to).collected+=n;
    }
  }
  const people=Array.from(accounts.values());
  for (const a of people)a.due=a.share-a.paid-a.sent+a.received;
  const spent=sum(parts,'spent'),paid=sum(parts,'paid');
  const approvedPaid=sum(p.tasks.filter(t=>t.state==='approved'),'paid');
  return {parts,people,spent,paid,reserved:sum(parts,'reserved'),estimated:sum(parts,'estimated'),
    outstanding:spent-approvedPaid,prepaid:paid-approvedPaid,remaining:parts.at(-1).remaining};
}
function pitchAudience(p,code) {
  const owner=p.owner===code;
  const last=p.rounds.at(-1);
  const invited=last.shares.find(s=>s.code===code);
  const partner=owner||p.rounds.some(r=>r.state==='active'&&r.shares.some(s=>s.code===code));
  const open=partner||!!invited;
  const visibleTask=t=>partner||t.type==='member'&&t.vendor===code;
  const tasks=p.tasks.filter(visibleTask);
  const entries=p.entries.filter(e=>partner||e.to===code);
  const todo=last.state==='pending'&&invited?.state==='pending'?'确认约定':
    entries.some(e=>e.to===code&&e.state==='pending')?'确认收付':
    tasks.some(t=>t.vendor===code&&t.state==='invited')?'确认任务':
    tasks.some(t=>t.vendor===code&&['accepted','revision'].includes(t.state))?'交付任务':
    owner&&tasks.some(t=>t.state==='delivered')?'核对交付':
    owner&&last.state==='declined'&&!terminal(p.stage)?'调整约定':p.issue&&partner?'核对异议':'';
  const due=open?p.due:tasks.find(t=>!closedTask(t))?.due||'';
  return {owner,last,invited,partner,open,tasks,entries,todo,due,assignee:open?p.assignee:''};
}

function pitchView(p,code,short=false) {
  const {owner,last,invited,partner,open,tasks,entries,todo,due,assignee}=pitchAudience(p,code);
  const totals=balances(p);
  const me=totals.people.find(a=>a.code===code);
  const base={id:p.id,version:p.version,title:p.title,stage:p.stage,updated:p.updated,owner:p.owner,code,
    source:owner?p.source:'',project:owner?p.project:'',partner,inviteState:invited?.state||'',todo,
    due,assignee,next:open?p.next:'',
    mine:me||null,agreement:last.state,issue:partner?p.issue:null,
    ...(partner?{spent:totals.spent,reserved:totals.reserved,paid:totals.paid,remaining:totals.remaining,estimated:totals.estimated,
      outstanding:totals.outstanding,prepaid:totals.prepaid}:{})};
  if(short)return base;
  // A supplier-only participant must never see other purchases, costs or private remarks.
  const log=p.log.filter(a=>partner||a.task&&tasks.some(t=>t.id===a.task)||a.code===code&&a.kind.endsWith('Terms'));
  const parts=partner?totals.parts:invited?[totals.parts.at(-1)]:[];
  return {...base,rounds:parts,people:partner?totals.people:[],tasks,entries,log,
    archived:owner?p.archived:[]};
}

function newTerms(p,x,ctx) {
  const previous=p.rounds.at(-1);
  const used=previous&&p.tasks.some(t=>t.round===previous.id);
  if (previous) {
    pitchAssert(p.tasks.every(closedTask)&&!p.entries.some(e=>e.state==='pending'),'请先结清在途任务和收付确认。');
    // A revised invitation cannot backdate a change of shares. After performance,
    // any supplement is an additional tranche, and previous acceptances survive.
    if(!used)p.archived.push(p.rounds.pop());
  }
  pitchAssert(p.rounds.length<24&&p.archived.length<80,'本线索已达到约定轮次上限。');
  pitchAssert(!x.invitees.some(i=>i.code===p.owner),'发起方的比例会自动计算。');
  pitchAssert(x.invitees.every(s=>ctx.receive(s.code)),'有伙伴暂时无法接收邀请。');
  const old=p.rounds.flatMap(r=>r.shares.map(s=>s.code));
  const current=x.invitees.map(s=>s.code);
  // A new participant must not acquire read access to previously shared costs.
  if (old.length) pitchAssert(current.every(c=>old.includes(c))&&old.every(c=>c===p.owner||current.includes(c)),
    '已有投入的补充约定须保留原参与方，请另开线索邀请新伙伴。');
  if(!current.includes(p.assignee))p.assignee=p.owner;
  p.rounds.push({id:randomUUID(),at:ctx.at,loss:x.loss,budgetCents:x.budgetCents,
    state:x.invitees.length?'pending':'active',shares:[
      {code:p.owner,bps:10000-sum(x.invitees,'bps'),state:'accepted',at:ctx.at},
      ...x.invitees.map(s=>({...s,state:'pending',at:''}))
    ]});
}
function createPitch(x,ctx) {
  const {code,at}=ctx;
  pitchAssert(ctx.order(),'当前无法发起线索协作。',403);
  const p={id:randomUUID(),source:x.source,owner:code,version:1,title:x.title,project:'',
    stage:'brief',due:x.due,next:x.next,assignee:code,created:at,updated:at,
    rounds:[],archived:[],tasks:[],entries:[],log:[{kind:'create',code,at,note:x.next,due:x.due}]};
  newTerms(p,x,ctx);
  return p;
}
function recordPayment(p,e) {
  if(e.kind==='transfer')return;
  const task=p.tasks.find(t=>t.id===e.task);
  if(e.kind==='refund'){
    task.paid-=e.amount;
    if(task.state==='approved')task.refunded+=e.amount;
  }else task.paid+=e.amount;
  pitchAssert(task.paid>=0&&task.paid<=task.fee-task.refunded,'请核对任务收付金额。');
}
function changePitch(p,x,ctx) {
  const {code,at}=ctx;
  const owner=code===p.owner;
  const r=p.rounds.at(-1);
  const who=r.shares.find(s=>s.code===code);
  const party=p.rounds.some(a=>a.state==='active'&&a.shares.some(s=>s.code===code));
  const task=x.task?p.tasks.find(t=>t.id===x.task):null;
  const pending=what=>p.entries.some(e=>e.state==='pending'&&what(e));
  const free=!terminal(p.stage);
  const log={kind:x.kind,at,code,note:x.note||''};
  if (x.task) {
    pitchAssert(task&&task.type!=='time'&&(party||task.type==='member'&&task.vendor===code),'没有可处理的服务任务。',403);
    log.task=task.id;
  }
  pitchAssert(!p.issue||['resolve','comment','deny','declineTerms'].includes(x.kind),'请先解决共担异议。');
  switch(x.kind){
    case 'terms':
      pitchAssert(owner&&free&&ctx.order(),'当前不能调整约定。');
      newTerms(p,x,ctx);
      break;
    case 'approveTerms': case 'declineTerms':
      pitchAssert(free&&r.state==='pending'&&who?.state==='pending','请核对收到的邀请。');
      if(x.kind==='approveTerms'){
        pitchAssert(ctx.receive(code)&&ctx.order(),'请核对线索发起方和接单权限。',403);
        who.state='accepted';
        if(r.shares.every(s=>s.state==='accepted')){
          pitchAssert(r.shares.slice(1).every(s=>ctx.receive(s.code)),'有伙伴的接单权限已变化。');
          r.state='active';
        }
      }else{
        who.state='declined';
        r.state='declined';
      }
      who.at=at;
      break;
    case 'comment': pitchAssert(party,'请先确认参与。',403); break;
    case 'dispute':
      pitchAssert(party&&!p.issue);
      p.issue={code,note:x.note,at};
      break;
    case 'resolve':
      pitchAssert(p.issue?.code===code,'由提出异议方核对后解除。',403);
      p.issue=null; break;
    case 'stage': {
      pitchAssert(owner&&free,'已确认结果不能重写。');
      if(terminal(x.stage)){
        pitchAssert(!pending(()=>true)&&p.tasks.every(closedTask),'请先验收或取消在途任务并核对收付。');
        pitchAssert(r.state==='active'||x.stage==='cancelled','请先完成共担确认，或取消线索。');
      }
      pitchAssert(!x.assignee||r.shares.some(s=>s.code===x.assignee&&s.state==='accepted'),'请选择已接受的伙伴。');
      if(x.stage==='cancelled'&&r.state==='pending'){
        r.state='cancelled';
        for(const s of r.shares)if(s.state==='pending')s.state='cancelled';
      }
      p.stage=x.stage;
      p.due=terminal(p.stage)?'':x.due;
      p.next=terminal(p.stage)?'':x.next;
      p.assignee=x.assignee||p.owner;
      Object.assign(log,{stage:p.stage,due:p.due,next:p.next,assignee:p.assignee});
      break;
    }
    case 'link':
      pitchAssert(owner&&p.stage==='won'&&!p.project,'仅中选线索可关联一次已立项的商机。');
      p.project=x.project;break;
    case 'task': {
      pitchAssert(owner&&free&&p.stage!=='paused'&&r.state==='active'&&ctx.order(),'请先完成各方确认，并核对发单权限。');
      pitchAssert(p.tasks.length<120,'本线索任务已达上限。');
      if(x.type==='member') pitchAssert(x.vendor!==p.owner&&ctx.receive(x.vendor),'请另选可接单的工作室。');
      if(x.type!=='time') pitchAssert(x.fee<=balances(p).remaining,'本轮共担预算不足，请先确认补充约定。');
      const {label,scope,vendor,type,fee,hours,due}=x;
      const id=randomUUID();
      p.tasks.push({id,round:r.id,label,scope,vendor,type,fee,hours,due,paid:0,refunded:0,
        state:type==='time'?'estimated':type==='member'?'invited':'accepted',at});
      log.task=id;
      break;
    }
    case 'accept': case 'reject':
      pitchAssert(free&&task.type==='member'&&task.vendor===code&&task.state==='invited');
      if(x.kind==='accept')pitchAssert(ctx.receive(code)&&ctx.order(),'请先核对接单权限。',403);
      task.state=x.kind==='accept'?'accepted':'rejected';
      break;
    case 'deliver':
      pitchAssert(free&&['accepted','revision'].includes(task.state)&&
        (task.type==='member'?code===task.vendor:owner),'请由承接方提交成果，线下服务由发起方登记。',403);
      task.state='delivered'; task.delivery=x.note;break;
    case 'approve': case 'revise':
      pitchAssert(owner&&free&&task.state==='delivered'&&!pending(e=>e.task===task.id),'仅发起方可核对已交付且无待确认款的任务。');
      task.state=x.kind==='approve'?'approved':'revision';
      if(task.state==='approved'){task.proof=x.note;task.acceptOrder=p.version}
      break;
    case 'void':
      pitchAssert(free&&!closedTask(task)&&!task.paid&&!pending(e=>e.task===task.id),'请先退回预付款，已验收的任务只能登记退款。');
      if(task.type==='member'&&task.state!=='invited'){
        pitchAssert(owner||code===task.vendor);
        if(!task.cancelBy)task.cancelBy=code;
        else {pitchAssert(task.cancelBy!==code,'等待对方同意取消。');task.state='void'}
      }else{pitchAssert(owner);task.state='void'}
      break;
    case 'pay': case 'refund': case 'transfer': {
      pitchAssert(party,'请核对共担方。',403);
      const transfer=x.kind==='transfer';
      const e={id:randomUUID(),kind:x.kind,from:code,to:transfer?x.to:task.type==='member'?task.vendor:'',
        amount:x.amount,task:x.task||'',note:x.note,at,state:'pending'};
      pitchAssert(code!==e.to,'不可向自己登记付款。');
      if (transfer){
        const totals=balances(p);
        const from=totals.people.find(a=>a.code===code),to=totals.people.find(a=>a.code===x.to);
        pitchAssert(!pending(()=>true)&&!totals.prepaid&&to&&p.rounds.some(a=>a.state==='active'&&a.shares.some(s=>s.code===x.to))&&
          e.amount<=from.due&&e.amount<=-to.due,'补款需对应已确认的垫付差额，且不存在待核对款项。');
      } else {
        pitchAssert(realTask(task)&&task.state!=='invited'&&!pending(a=>a.task===task.id||a.kind==='transfer'),'请先完成任务接单和收付核对。');
        if(x.kind==='refund'){
          const related=p.entries.filter(a=>a.from===code&&a.task===task.id&&a.state==='confirmed');
          const net=related.reduce((n,a)=>n+(a.kind==='pay'?a.amount:-a.amount),0);
          pitchAssert(e.amount<=net,'退款不得超过本人已垫付款。');
        }else pitchAssert(e.amount<=task.fee-task.refunded-task.paid,'超过未付金额。');
      }
      if(!e.to){e.state='confirmed';recordPayment(p,e)}
      p.entries.push(e);log.entry=e.id;
      break;
    }
    case 'receipt': case 'deny': {
      const e=p.entries.find(a=>a.id===x.entry);
      pitchAssert(e&&e.to===code&&e.state==='pending','请由对方核对收付。',403);
      e.state=x.kind==='receipt'?'confirmed':'denied';
      if(e.state==='confirmed')recordPayment(p,e);
      e.response=x.note;e.confirmedAt=at;log.entry=e.id;
      if(e.task)log.task=e.task;
      break;
    }
    default: fail('请核对操作。');
  }
  p.log.push(log);
  p.version++;
  p.updated=at;
}


// Board order and filtering must use only what this reader can see. For
// example, a supplier gets their own service due date, never the private
// deadline of the bidding group. No amounts or free text are indexed.
function indexPitch(write,p,code) {
  const {todo,due,assignee}=pitchAudience(p,code);
  write.run(code,p.id,p.version,todo?0:terminal(p.stage)?2:1,due||'9999-12-31',p.stage,assignee);
}
const boardWriter=db=>db.prepare('INSERT OR REPLACE INTO agency_pitch_board(code,id,revision,priority,deadline,stage,assignee) VALUES(?,?,?,?,?,?,?)');

function listBoard(db,code,x) {
  // Upgrade a restored or earlier dataset lazily. Only stale summaries are
  // rebuilt. Reading a queue is never sufficient to gain access to a pitch.
  const missing=db.prepare(`SELECT p.id,p.version,p.data FROM agency_pitch_readers a JOIN agency_pitches p ON p.id=a.id
    LEFT JOIN agency_pitch_board b ON b.code=a.code AND b.id=a.id
    WHERE a.code=? AND (b.id IS NULL OR b.revision<>p.version) LIMIT 40`);
  const write=boardWriter(db);
  for(let stale=missing.all(code);stale.length;stale=missing.all(code)){
    for(const row of stale){
      const item=JSON.parse(row.data);
      pitchAssert(item.id===row.id&&item.version===row.version,'协作版本不一致，请核对线索记录。');
      indexPitch(write,item,code);
    }
  }
  const {view,stage,through}=x.board;
  const where=['a.code=?','b.revision=p.version'],args=[code];
  if(x.source){where.push('p.owner=? AND p.source=?');args.push(code,x.source)}
  if(stage){where.push('b.stage=?');args.push(stage)}
  if(through){where.push('b.deadline<=?');args.push(through)}
  if(view==='mine'){where.push('b.assignee=?');args.push(code)}
  if(view==='owner'){where.push('p.owner=?');args.push(code)}
  if(view==='todo')where.push('b.priority=0');
  const rows=db.prepare(`SELECT p.data FROM agency_pitch_board b
    JOIN agency_pitch_readers a ON a.code=b.code AND a.id=b.id JOIN agency_pitches p ON p.id=a.id
    WHERE ${where.join(' AND ')}
    ORDER BY b.priority,b.deadline,p.updated DESC,b.id LIMIT 41 OFFSET ?`).all(...args,x.offset);
  return {code,board:true,more:rows.length>40,items:rows.slice(0,40).map(a=>pitchView(JSON.parse(a.data),code,true))};
}

// Caller holds the hub's transaction, or the studio's local write transaction.
// The local-only flag is never derived from the signed envelope.
export function pitch(db, actorCode, raw, inTerm=()=>true, local=false) {
  const code=local?'local':memberCode(actorCode);
  const x=cleanPitch(raw);
  db.exec(pitchSchema);
  const find=id=>db.prepare('SELECT p.data FROM agency_pitches p JOIN agency_pitch_readers a ON a.id=p.id WHERE a.code=? AND a.id=?').get(code,id);
  const read=id=>{
    const row=find(id);
    pitchAssert(row,'未找到可访问的协作线索。',404);
    return JSON.parse(row.data);
  };
  const snapshot=p=>({code,item:pitchView(p,code)});
  if(x.kind==='detail')return snapshot(read(x.id));
  if(x.kind==='list'){
    if(x.board)return listBoard(db,code,x);
    const rows=db.prepare('SELECT p.data FROM agency_pitches p JOIN agency_pitch_readers a ON a.id=p.id WHERE a.code=? '+
      "AND (?='' OR (p.owner=? AND p.source=?)) ORDER BY p.updated DESC,p.id LIMIT 41 OFFSET ?")
      .all(code,x.source,code,x.source,x.offset);
    return {code,more:rows.length>40,items:rows.slice(0,40).map(a=>pitchView(JSON.parse(a.data),code,true))};
  }
  const fingerprint=digest(JSON.stringify(x));
  const prior=db.prepare('SELECT id,fingerprint FROM agency_pitch_ops WHERE code=? AND request=?').get(code,x.requestId);
  if(prior){
    pitchAssert(prior.fingerprint===fingerprint,'操作编号已使用，请刷新。');
    return snapshot(read(prior.id));
  }
  const at=new Date().toISOString();
  const p=x.kind==='create'?null:read(x.id);
  const owner=p?.owner||code;
  const ctx={at,code,receive:c=>!local&&inTerm(c)&&canReceive(db,c),order:()=>{
    if(local)return true;
    const row=member(db,owner);
    return !!row&&inTerm(owner)&&row.can_order!==0;
  }};
  let data=p;
  if (!data) {
    pitchAssert(!db.prepare('SELECT id FROM agency_pitches WHERE owner=? AND source=?').get(owner,x.source),'该线索已有投入记录，请刷新查看。');
    data=createPitch(x,ctx);
    db.prepare('INSERT INTO agency_pitches(id,owner,source,version,updated,data) VALUES(?,?,?,?,?,?)')
      .run(data.id,owner,x.source,1,at,JSON.stringify(data));
  }else{
    pitchAssert(p.version===x.version);
    if(x.kind==='link')pitchAssert(!db.prepare('SELECT 1 FROM agency_pitches WHERE owner=? AND project=?').get(code,x.project),'该项目已有关联线索。');
    changePitch(p,x,ctx);
    pitchAssert(db.prepare('UPDATE agency_pitches SET project=?,version=?,updated=?,data=? WHERE id=? AND version=?')
      .run(p.project||null,p.version,at,JSON.stringify(p),p.id,x.version).changes);
  }
  db.prepare('DELETE FROM agency_pitch_board WHERE id=?').run(data.id);
  if(['create','terms','task'].includes(x.kind)){
    const viewers=new Set([owner,...data.rounds.flatMap(r=>r.shares.map(s=>s.code)),
      ...data.tasks.filter(t=>t.type==='member').map(t=>t.vendor)]);
    db.prepare('DELETE FROM agency_pitch_readers WHERE id=?').run(data.id);
    const ins=db.prepare('INSERT INTO agency_pitch_readers(code,id) VALUES(?,?)');
    for (const who of viewers)ins.run(who,data.id);
  }
  const write=boardWriter(db);
  for(const reader of db.prepare('SELECT code FROM agency_pitch_readers WHERE id=?').all(data.id))
    indexPitch(write,data,reader.code);
  db.prepare('INSERT INTO agency_pitch_ops(code,request,fingerprint,id) VALUES(?,?,?,?)').run(code,x.requestId,fingerprint,data.id);
  if(!local)db.prepare('INSERT INTO events(member,name,at,details) VALUES(?,?,?,?)')
    .run(code,'pitch-'+x.kind,at,JSON.stringify({id:data.id,version:data.version}));
  return snapshot(data);
}
