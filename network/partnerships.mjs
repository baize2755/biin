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
