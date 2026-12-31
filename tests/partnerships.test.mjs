import assert from 'node:assert/strict';
import {test} from 'node:test';
import {once} from 'node:events';
import {generateKeyPairSync, randomBytes, randomUUID, sign} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createOpcNetwork} from '../cloud/opc-network.mjs';
import {hubServer, openHub} from '../network/hub.mjs';
import {readInvite, signedBytes} from '../network/protocol.mjs';
import {cleanPartnership} from '../network/partnerships.mjs';
import {splitCents, splitExpense} from '../lib/partnership-money.mjs';

const origin = 'http://127.0.0.1:18411';
const fixture = t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'biin-partnership-'));
  let hub = openHub(dir, {origin});
  t.after(() => {hub.close(); fs.rmSync(dir, {recursive: true, force: true});});
  function studio(name) {
    const keys = generateKeyPairSync('ed25519');
    const publicKey = keys.publicKey.export({format: 'der', type: 'spki'}).toString('base64url');
    function signed(op, data) {
      const packet = {publicKey, time: Date.now(), nonce: randomUUID(), data};
      const signature = sign(null, signedBytes(origin, op, packet), keys.privateKey).toString('base64url');
      return hub.process(op, {...packet, signature});
    }
    const code = signed('join', {name, ticket: readInvite(hub.invite()).ticket}).me.code;
    const request = data => signed('partnerships', {requestId: randomUUID(), ...data}).items;
    const list = () => request({action: 'list'});
    const step = ({id, version}, action, fields) => request({id, version, action, ...fields})[0];
    return {signed, code, request, list, step};
  }
  const a = studio('甲方'), b = studio('北双'), c = studio('大清'), d = studio('无关工作室');
  const create = {action: 'create', projectId: 'LOCAL-ONLY', title: '短片', invitees: [b.code, c.code],
    poolBps: 2000, revenueCents: 3000000, budgetCents: 1000000, riskAccepted: true,
    stages: [{name: '现场', bps: 7000}, {name: '声音', bps: 3000}]};
  function activate(fields) {
    const p = a.request({...create, ...fields})[0];
    const q = b.step(p, 'claim', {riskAccepted: true, bps: 1100});
    return c.step(q, 'claim', {riskAccepted: true, bps: 500});
  }
  return {a, b, c, d, create, activate, hub, restart: () => { hub.close(); hub = openHub(dir); }};
};

test('项目合伙 · 仅按签名顺序流转，剩余份额自动返还，数据按参与人隔离', t => {
  const {a, b, c, d, create, hub} = fixture(t);
  const packet = {...create, requestId: randomUUID(), customer: '不应上传'};
  const p = a.request(packet)[0];
  assert.equal(p.current, b.code);
  assert.deepEqual(a.request(packet), [p]);
  assert.throws(() => a.request({...packet, revenueCents: 1}), {status: 409});
  assert.throws(() => a.request(create), {status: 409});
  assert.deepEqual(c.list(), []);
  assert.deepEqual(d.list(), []);
  assert.equal(b.list()[0].my.bps, 0);
  assert.equal(b.list()[0].projectId, '');
  assert.deepEqual(b.list()[0].invitees, []);
  assert.throws(() => c.step(p, 'claim', {bps: 100, riskAccepted: true}), {status: 404});
  assert.throws(() => a.step(p, 'expense', {title: '提早开支', amountCents: 1}), {status: 409});
  assert.throws(() => b.step(p, 'claim', {bps: 1100}), {status: 400});
  assert.throws(() => b.step(p, 'claim', {bps: 2001, riskAccepted: true}), {status: 409});
  const q = b.step(p, 'claim', {bps: 1100, riskAccepted: true});
  assert.equal(q.current, '');
  assert.equal(q.my.expectedProfitCents, 220000);
  assert.equal(c.list()[0].remainingBps, 900);
  assert.equal(c.list()[0].current, c.code);
  assert.throws(() => a.step(p, 'skip'), {status: 409});
  assert.throws(() => b.step(q, 'claim', {bps: 100, riskAccepted: true}), {status: 409});
  assert.throws(() => c.step(q, 'claim', {bps: 901, riskAccepted: true}), {status: 409});
  const final = c.step(q, 'claim', {bps: 500, riskAccepted: true});
  assert.equal(final.status, 'active');
  assert.equal(final.remainingBps, 400);
  assert.deepEqual(final.shares, [final.my]);
  assert.equal(final.my.expectedProfitCents, 100000);
  const [ownerView] = a.list();
  assert.deepEqual(ownerView.shares.map(row => row.bps), [8400, 1100, 500]);
  assert.deepEqual(ownerView.shares.map(row => row.expectedProfitCents), [1680000, 220000, 100000]);
  assert.throws(() => a.step(final, 'cancel'), {status: 409});
  assert.throws(() => d.step(final, 'settle', {actualRevenueCents: 1}), {status: 404});
  assert.equal(hub.db.prepare('SELECT data FROM partnerships').get().data.includes('不应上传'), false);
  assert.deepEqual(a.signed('state', {}).orders, []);
});

test('项目合伙 · 1 万元费用、待支付、发票和净回款清分可跨重启复核，不重复扣除出资', t => {
  const {a, b, c, d, activate, restart} = fixture(t);
  let p = activate();
  const expense = {amountCents: 1000000, title: '租赁', ref: '本地业务凭证', taxCents: 60000, requestId: randomUUID()};
  assert.throws(() => c.step(p, 'expense', expense), {status: 409});
  const old = p;
  p = a.step(p, 'expense', expense);
  assert.deepEqual(a.step(old, 'expense', expense), p);
  assert.throws(() => a.step(p, 'expense', {...expense, requestId: randomUUID()}), {status: 409});
  assert.deepEqual(p.shares.map(s => s.dueCents), [840000, 110000, 50000]);
  assert.deepEqual(p.expenses[0].parts.map(row => row.amountCents), [840000, 110000, 50000]);
  assert.equal(b.list()[0].expenses[0].ref, '');
  assert.deepEqual(c.list()[0].expenses[0].parts.map(row => row.code), [c.code]);
  assert.equal(b.list()[0].my.dueCents, 110000);
  const expenseId = p.expenses[0].id;
  const verify = who => ({expenseId, code: who.code});
  const payment = {expenseId};
  const settlement = {actualRevenueCents: 3000000};
  const invoice = {expenseId, taxCents: 50000, invoice: 'received'};
  assert.throws(() => a.step(p, 'verify', verify(b)), {status: 409});
  assert.throws(() => b.step(p, 'verify', verify(b)), {status: 409});
  assert.throws(() => b.step(p, 'invoice', invoice), {status: 409});
  assert.throws(() => a.step(p, 'invoice', {...invoice, taxCents: 1000001}), {status: 400});
  assert.throws(() => d.step(p, 'pay', payment), {status: 404});
  p = a.step(p, 'verify', verify(a));
  p = b.step(p, 'pay', {...payment, code: c.code});
  assert.equal(p.my.pendingCents, 110000);
  assert.equal(p.my.paidCents, 0);
  assert.equal(c.list()[0].my.dueCents, 50000);
  assert.throws(() => b.step(p, 'pay', payment), {status: 409});
  p = a.step(p, 'verify', verify(b));
  assert.throws(() => a.step(p, 'settle', settlement), {status: 409});
  p = c.step(p, 'pay', payment);
  p = a.step(p, 'verify', verify(c));
  assert.throws(() => a.step(p, 'settle', settlement), {status: 409});
  p = a.step(p, 'invoice', invoice);
  assert.throws(() => b.step(p, 'settle', settlement), {status: 409});
  p = a.step(p, 'settle', settlement);
  assert.equal(p.status, 'settled');
  assert.deepEqual(p.shares.map(s => s.paidCents), [840000, 110000, 50000]);
  assert.deepEqual(p.shares.map(s => s.payoutCents), [2520000, 330000, 150000]);
  assert.deepEqual(p.shares.map(s => s.profitCents), [1680000, 220000, 100000]);
  assert.throws(() => a.step(p, 'settle', settlement), {status: 409});
  assert.throws(() => a.step(p, 'invoice', invoice), {status: 409});
  restart();
  assert.deepEqual(a.list(), [p]);
  assert.equal(b.list()[0].my.profitCents, 220000);
  assert.equal(c.list()[0].my.payoutCents, 150000);
  assert.deepEqual(d.list(), []);
});

test('项目合伙 · 跳过、拒绝与取消各自保留边界，开放份额用完即关闭轮次', t => {
  const {a, b, c, create} = fixture(t);
  const p = a.request(create)[0];
  assert.throws(() => b.step(p, 'skip'), {status: 409});
  const skipped = a.step(p, 'skip');
  assert.deepEqual(b.list(), []);
  assert.equal(skipped.current, c.code);
  c.step(skipped, 'decline');
  assert.deepEqual(c.list(), []);
  assert.equal(a.list()[0].status, 'cancelled');
  const q = a.request(create)[0];
  b.step(q, 'decline');
  const current = c.list()[0];
  assert.equal(current.remainingBps, 2000);
  a.step(current, 'cancel');
  assert.deepEqual(c.list(), []);
  const r = a.request(create)[0];
  const active = b.step(r, 'claim', {riskAccepted: true, bps: 2000});
  assert.equal(active.status, 'active');
  assert.equal(active.remainingBps, 0);
  assert.deepEqual(c.list(), []);
  assert.equal(a.list()[0].my.bps, 8000);
});

test('项目合伙 · 预算、成员授权、发单、接单、暂停和撤权都在服务端校验', t => {
  const {a, b, c, create, hub} = fixture(t);
  for (const fields of [{riskAccepted: false}, {budgetCents: 0}, {poolBps: 10001}, {poolBps: 0.5},
      {invitees: [a.code]}, {invitees: [b.code, b.code]}, {invitees: []},
      {stages: [{name: 'A', bps: 2}]}, {stages: [{name: 'A', bps: 4000}, {name: 'A', bps: 6000}]}])
    assert.throws(() => a.request({...create, ...fields}), {status: 400});
  hub.db.prepare('INSERT INTO by_permissions(code,can_order) VALUES(?,0)').run(a.code);
  assert.throws(() => a.request(create), {status: 403});
  hub.db.prepare('UPDATE by_permissions SET can_order=1 WHERE code=?').run(a.code);
  hub.db.prepare('INSERT INTO by_permissions(code,can_receive) VALUES(?,0)').run(b.code);
  assert.throws(() => a.request(create), {status: 409});
  hub.db.prepare('UPDATE by_permissions SET can_receive=1 WHERE code=?').run(b.code);
  const p = a.request(create)[0];
  hub.db.prepare('UPDATE by_permissions SET can_receive=0 WHERE code=?').run(b.code);
  assert.throws(() => b.step(p, 'claim', {riskAccepted: true, bps: 1000}), {status: 403});
  hub.db.prepare('UPDATE by_permissions SET suspended=1 WHERE code=?').run(b.code);
  assert.throws(() => b.list(), {status: 403});
  const pending = a.step(p, 'skip');
  hub.revoke(c.code);
  assert.throws(() => c.list(), {status: 401});
  assert.equal(a.step(pending, 'skip').status, 'cancelled');
});

test('项目合伙 · 同笔业务禁止重复分摊，亏损不产生负数返款', t => {
  const {a, b, create} = fixture(t);
  const sent = a.request({...create, invitees: [b.code], revenueCents: 0})[0];
  let p = b.step(sent, 'claim', {bps: 1100, riskAccepted: true});
  assert.equal(p.my.expectedProfitCents, -110000);
  const expense = {amountCents: 100000, title: '勘景', ref: 'JOB-1', invoice: 'none'};
  p = a.step(p, 'expense', expense);
  assert.throws(() => a.step(p, 'expense', expense), /已分摊/);
  assert.throws(() => a.step(p, 'expense', {...expense, amountCents: 900001, ref: 'JOB-2'}), /超出/);
  const expenseId = p.expenses[0].id;
  p = a.step(p, 'verify', {expenseId, code: a.code});
  p = b.step(p, 'pay', {expenseId});
  p = a.step(p, 'verify', {expenseId, code: b.code});
  p = a.step(p, 'settle', {actualRevenueCents: 0});
  assert.deepEqual(p.shares.map(s => s.profitCents), [-89000, -11000]);
  assert.deepEqual(p.shares.map(s => s.payoutCents), [0, 0]);
});

test('项目合伙 · 只发送约定字段，拒绝缺失请求号、非法数值和发票状态', () => {
  const command = {action: 'expense', id: 'P', version: 3, title: '租车', amountCents: 100, requestId: 'order123'};
  assert.deepEqual(cleanPartnership({...command, code: '100000', apiKey: 'placeholder', notes: 'private'}),
    {...command, invoice: 'pending', ref: '', taxCents: 0});
  assert.deepEqual(cleanPartnership({action: 'list', code: '100000'}), {action: 'list'});
  for (const fields of [{requestId: undefined}, {amountCents: 1.25}, {amountCents: 0}, {amountCents: '100'},
      {taxCents: 101}, {invoice: 'paid'}, {amountCents: 100000000001}, {version: 0}])
    assert.throws(() => cleanPartnership({...command, ...fields}), {status: 400});
});

test('项目合伙 · 极小额与最大额尾差合计守恒，多次一分钱也不能超过本人上限', () => {
  const sum = values => values.reduce((a,b) => a+b, 0);
  for (const pattern of [[8400,1100,500], [0,10000], [3334,3333,3333], [9999,1], [4000,2500,1300,2200]]) {
    const shares = pattern.map(bps => ({bps}));
    for (const budget of [1,2,3,99,101,10001,100000000000]) {
      const caps = splitCents(budget, shares);
      assert.equal(sum(caps), budget);
      let spent = 0;
      const committed = shares.map(() => 0);
      for (let i = 0; spent < budget; i++) {
        const amount = i < 200 ? 1 : budget - spent;
        const values = splitExpense(amount, spent, budget, shares, committed);
        assert.equal(sum(values), amount);
        spent += amount;
        for (const [index,cents] of values.entries()) {
          assert.ok(Number.isSafeInteger(cents) && cents >= 0);
          committed[index] += cents;
          assert.ok(committed[index] <= caps[index]);
        }
      }
      assert.deepEqual(committed, caps);
    }
  }
});

test('三家 OPC 经签名 HTTP 协作 · 独立项目和真实权限，竞态认领仅一次，付款待办跨工作室可见', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'biin-partnership-http-'));
  let hub;
  const server = hubServer({process: (op, payload) => hub.process(op, payload)});
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    hub?.close();
    fs.rmSync(dir, {recursive: true, force: true});
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  hub = openHub(path.join(dir, 'hub'), {origin: 'http://127.0.0.1:' + server.address().port});
  const project = {kind: 'project', id: 'OPC-ONLY', name: '保密项目', contactId: '不共享客户编号'};
  async function workspace(name, records) {
    const root = path.join(dir, name);
    fs.mkdirSync(root);
    const {initializeStore}=await import('../desktop/store.mjs');
    const storage=initializeStore(path.join(root,'data'));
    const {sqlite}=storage;
    t.after(()=>storage.close());
    sqlite.exec('CREATE TABLE agency_crm_leads(id PRIMARY KEY,data);CREATE TABLE agency_crm_opportunities(id PRIMARY KEY,data,project_id,stage)');
    sqlite.prepare('INSERT INTO agency_crm_leads VALUES(?,?)').run('l-secret',JSON.stringify({title:'不能上传',notes:'内部',status:'open'}));
    const opc = createOpcNetwork({root, store: {sqlite,snapshot: () => ({records})}, bridgeToken: randomBytes(32).toString('hex')});
    const post = (route, body, roles = ['admin']) => opc.handle({
      path: '/opc/' + route, method: 'POST', actor: {source: 'local', roles}, body
    });
    const {me} = await post('join', {name, invitation: hub.invite()});
    const request = async (body, roles) => (await post('partnerships', {requestId: randomUUID(), ...body}, roles)).items;
    const pitch=body=>post('pitches',{requestId:randomUUID(),audience:'network',expectedCode:me.code,...body});
    return {code: me.code, request,pitch, list: () => request({action: 'list'})};
  }
  const cost = {kind:'entry', type:'vendor_ap', id:'LOCAL-COST', projectId:project.id,
    amount:'10000.00', invoice:'NO-UPLOAD', doc:'LOCAL-DOC', vat:600};
  const owned = [project,cost];
  const a = await workspace('本地', owned), b = await workspace('北双', []), c = await workspace('大清', []);
  const command={kind:'create',leadId:'l-secret',values:{title:'匿名主视觉比稿',people:b.code+' 10\n'+c.code+' 30',budgetCents:'10000',confirmed:'true',loss:'shared'}};
  await assert.rejects(a.pitch({...command,expectedCode:c.code}),/工作室已变化/);
  const {item}=await a.pitch(command);
  assert.doesNotMatch(hub.db.prepare('SELECT data FROM agency_pitches').get().data,/l-secret|不能上传|内部/);
  assert.equal(item.source,'l-secret');
  assert.equal((await c.pitch({kind:'list'})).items[0].source,'');
  assert.equal((await b.pitch({kind:'detail',id:item.id})).item.forms[0].kind,'approveTerms');
  const req={kind:'approveTerms',id:item.id,version:item.version,confirmed:true};
  const confirmed=await b.pitch(req);
  await assert.rejects(c.pitch(req),/变化/);
  assert.equal((await c.pitch({...req,version:confirmed.item.version})).item.agreement,'active');
  const proposal = {action: 'create', projectId: project.id, title: '合拍', invitees: [b.code,c.code],
    budgetCents: 1000000, revenueCents: 3000000, poolBps: 2000, riskAccepted: true, raw: project};
  await assert.rejects(a.request(proposal, ['editor']), {status: 403});
  await assert.rejects(a.request({...proposal, projectId: 'unknown'}), {status: 400});
  const [p] = await a.request(proposal);
  assert.equal(p.projectId, project.id);
  const stored = hub.db.prepare('SELECT data FROM partnerships').get().data;
  assert.doesNotMatch(stored, /OPC-ONLY|保密项目|不共享客户编号/);
  assert.match(JSON.parse(stored).projectId, /^[a-f0-9]{64}$/);
  assert.deepEqual(await c.list(), []);
  const [invitation] = await b.list();
  assert.equal(invitation.projectId, '');
  const claim = {action: 'claim', id: p.id, version: p.version, bps: 1100, riskAccepted: true};
  const race = await Promise.allSettled([b.request(claim), b.request(claim)]);
  assert.equal(race.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(race.find(r => r.status === 'rejected').reason.status, 409);
  const [q] = await c.list();
  assert.equal(q.remainingBps, 900);
  const [active] = await c.request({...claim, version: q.version, bps: 500});
  assert.equal(active.status, 'active');
  const charge = {action:'expense', id:p.id, version:active.version, title:'灯光', amountCents:1000000,
    invoice:'received', taxCents:60000, ref:'entry-'+cost.id};
  await assert.rejects(a.request({...charge, ref:'ledger:forged'}), {status:400});
  await assert.rejects(a.request({...charge, amountCents:999999}), {status:409});
  await assert.rejects(a.request({...charge, ref:'entry-missing'}), {status:409});
  const [posted] = await a.request(charge);
  assert.equal(posted.expenses[0].ref,charge.ref);
  const raw = hub.db.prepare('SELECT data FROM partnerships').get().data;
  assert.doesNotMatch(raw,/OPC-ONLY|LOCAL-COST|NO-UPLOAD|LOCAL-DOC/);
  assert.match(JSON.parse(raw).expenses[0].ref,/^ledger:[a-f0-9]{64}$/);
  assert.equal((await c.list())[0].expenses[0].ref,'');
  const due = await Promise.all([a,b,c].map(async w => (await w.list())[0].my.dueCents));
  assert.deepEqual(due, [840000,110000,50000]);
  const expenseId = posted.expenses[0].id;
  let current = posted;
  for (const w of [a,b,c]) {
    if (w!==a) [current] = await w.request({action:'pay', version:current.version, id:p.id, expenseId});
    [current] = await a.request({action:'verify', version:current.version, id:p.id, expenseId, code:w.code});
  }
  const settle = {action:'settle', id:p.id, version:current.version, actualRevenueCents:3000000};
  cost.amount='9999.99';
  await assert.rejects(a.request(settle), /流水金额与分摊总额不一致/);
  owned.pop();
  await assert.rejects(a.request(settle), /找不到本项目的关联费用流水/);
  owned.push({...cost,amount:'10000.00'});
  const [settled] = await a.request(settle);
  assert.equal(settled.my.profitCents,1680000);
  assert.equal((await c.list())[0].my.profitCents,100000);
});

// All commands cross the real signed endpoint and the same transactional boundary
// as formal partnerships. Money is in integer cents.
function opportunity(t,loss='shared') {
  const f=fixture(t);
  const {a,b,c}=f;
  const base={action:'pitch',kind:'create',title:'主视觉竞稿',source:'alias',requestId:randomUUID(),
    loss,confirmed:true,budgetCents:1000000,invitees:[{code:b.code,bps:1000},{code:c.code,bps:3000}]};
  const submit=(by,fields)=>by.signed('partnerships',{action:'pitch',requestId:randomUUID(),...fields});
  let item=submit(a,base).item;
  const current=()=>item;
  const step=(by,kind,fields={})=>{
    item=submit(by,{id:item.id,version:item.version,kind,...fields}).item;
    return item;
  };
  const view=by=>submit(by,{kind:'detail',id:item.id}).item;
  const accept=()=>{step(b,'approveTerms',{confirmed:true});step(c,'approveTerms',{confirmed:true})};
  const proposal={type:'vendor',label:'策划',scope:'提案大纲',vendor:'策划组',fee:800000};
  const demo={type:'member',label:'试片',scope:'10 秒试片',vendor:c.code,fee:200000};
  return {...f,current,submit,view,step,base,accept,proposal,demo};
}
test('比稿 · 双重身份、独立共担与服务款、落选、垫付和退款',t=>{
  const {a,b,c,d,base,current,step,view,submit,accept,proposal,demo,restart}=opportunity(t);
  assert.deepEqual(current(),submit(a,base).item);
  assert.throws(()=>submit(a,{...base,title:'更换内容'}),{status:409});
  assert.throws(()=>view(d),{status:404});
  assert.equal(view(b).source,'');
  assert.deepEqual(view(c).rounds[0].caps,[600000,100000,300000]);
  assert.throws(()=>step(a,'task',proposal),/确认/);
  assert.throws(()=>step(b,'approveTerms'),/约定/);
  const old=current();
  accept();
  assert.throws(()=>step(a,'task',{...proposal,version:old.version}),/变化/);
  const first=step(a,'task',proposal).tasks[0].id;
  const second=step(a,'task',demo).tasks[1].id;
  assert.equal(view(a).remaining,0);
  assert.throws(()=>step(a,'task',demo),/预算不足/);
  assert.throws(()=>step(b,'accept',{task:second}),{status:409});
  step(c,'accept',{task:second});
  step(a,'pay',{task:first,note:'预付凭据',amount:50000});
  assert.equal(view(b).prepaid,50000);
  assert.equal(view(b).spent,0);
  step(a,'deliver',{task:first,note:'收到策划文件'});
  step(a,'approve',{task:first,note:'已验收'});
  step(c,'deliver',{task:second,note:'试片一'});
  assert.throws(()=>step(c,'approve',{task:second,note:'自行验收'}),/发起方/);
  step(a,'revise',{task:second,note:'缺片头'});
  step(c,'deliver',{task:second,note:'试片二'});
  step(a,'approve',{task:second,note:'验收通过'});
  assert.deepEqual(view(b).people.map(m=>m.share),[600000,100000,300000]);
  assert.equal(view(c).mine.service,200000);
  assert.equal(view(c).mine.due,300000);
  step(a,'pay',{task:first,note:'尾款凭据',amount:750000});
  const rec=step(a,'pay',{task:second,note:'付款确认',amount:200000}).entries.at(-1);
  assert.equal(view(c).paid,800000);
  assert.throws(()=>step(a,'receipt',{entry:rec.id,note:'代签'}),{status:403});
  step(c,'receipt',{entry:rec.id,note:'收到'});
  step(a,'stage',{stage:'lost',note:'落选确认'});
  assert.deepEqual(view(a).people.map(m=>m.due),[-400000,100000,300000]);
  assert.equal(view(a).outstanding,0);
  const transfer=step(b,'transfer',{to:a.code,amount:100000,note:'补给发起方'}).entries.at(-1);
  step(a,'receipt',{entry:transfer.id,note:'确认'});
  assert.throws(()=>step(b,'transfer',{to:a.code,amount:1,note:'重复'}),/差额/);
  assert.throws(()=>step(a,'stage',{stage:'won',note:'重写'}),/重写/);
  assert.throws(()=>step(a,'link',{project:'anything'}),/中选/);
  step(a,'refund',{task:first,amount:100000,note:'部分退款'});
  restart();
  assert.deepEqual(view(c).people.map(m=>m.share),[540000,90000,270000]);
  assert.deepEqual(view(a).people.map(m=>m.due),[-260000,-10000,270000]);
});
test('比稿 · 发起方兜底、拒绝后换约、另议增量、仅供应商隔离、争议冻结',t=>{
  const {a,b,c,d,base,step,view,submit,accept,proposal}=opportunity(t,'owner');
  step(b,'declineTerms',{note:'请核对费用'});
  assert.equal(view(c).todo,'');
  assert.equal(view(a).todo,'调整约定');
  assert.throws(()=>step(c,'approveTerms',{confirmed:true}),/邀请/);
  const terms={budgetCents:1000000,loss:'owner',confirmed:true,invitees:base.invitees};
  step(a,'terms',terms);
  accept();
  const time=step(a,'task',{...proposal,type:'time',hours:240,fee:200000});
  assert.equal(time.estimated,200000);
  assert.equal(time.reserved,0);
  step(a,'comment',{note:'伙伴可见备注'});
  const id=step(a,'task',{...proposal,vendor:d.code,type:'member'}).tasks.at(-1).id;
  const supplier=view(d);
  assert.equal(supplier.tasks.length,1);
  assert.equal(supplier.spent,undefined);
  assert.deepEqual(supplier.rounds,[]);
  assert.doesNotMatch(JSON.stringify(supplier),/伙伴可见备注|策划组/);
  step(d,'accept',{task:id});
  assert.throws(()=>step(a,'terms',terms),/在途/);
  step(d,'deliver',{task:id,note:'初稿'});
  step(a,'approve',{task:id,note:'核对通过'});
  step(c,'dispute',{note:'有疑问'});
  assert.throws(()=>step(b,'resolve',{note:'代为解除'}),/提出/);
  assert.throws(()=>step(a,'stage',{stage:'lost',note:'关闭'}),/异议/);
  step(c,'resolve',{note:'已核对'});
  step(a,'terms',{...terms,budgetCents:100});
  assert.throws(()=>step(a,'task',{...proposal,fee:50}),/确认/);
  accept();
  assert.equal(view(a).rounds.length,2);
  step(a,'stage',{stage:'lost',note:'未采用'});
  assert.deepEqual(view(c).people.slice(0,3).map(m=>m.share),[800000,0,0]);
  assert.equal(view(d).mine.service,800000);
  assert.equal(view(a).estimated,200000);
  assert.equal(submit(d,{kind:'list',source:'alias'}).items.length,0);
});
test('比稿 · 中选唯一绑定、整数分、待确认期间和本地资料隔离',t=>{
  const {a,b,c,accept,view,step,proposal,submit,base}=opportunity(t);
  assert.throws(()=>submit(a,{...base,source:'other',requestId:randomUUID(),due:'2026-02-30'}),/日期/);
  accept();
  assert.throws(()=>step(a,'task',{...proposal,fee:0.6}),/金额/);
  const task=step(a,'task',{...proposal,fee:7,personal:'禁止透传'}).tasks[0];
  assert.equal(task.personal,undefined);
  step(a,'deliver',{task:task.id,note:'交稿'});
  step(a,'approve',{task:task.id,note:'验收'});
  assert.equal(view(b).people.reduce((s,v)=>s+v.share,0),7);
  step(a,'stage',{stage:'won',note:'中选'});
  step(a,'link',{project:'opaque-project'});
  assert.equal(view(c).project,'');
  assert.throws(()=>step(a,'link',{project:'second'}),/仅中选/);
});

test('线索队列 · 跨页按本人待办和可见期限排序，筛选不能推断合伙人的私有日期',t=>{
  const {a,b,c,d,submit,step,base,proposal,accept,current,restart}=opportunity(t);
  const list=(actor,board={},offset=0)=>submit(actor,{kind:'list',offset,board});
  const id=current().id;
  for(let i=0;i<42;i++)submit(a,{...base,requestId:randomUUID(),source:'other'+i,title:'海报'+i,
    due:'2027-04-01',invitees:[]});
  assert.equal(list(b,{view:'todo'}).items[0].id,id);
  accept();
  step(a,'stage',{stage:'proposal',assignee:b.code,note:'约定交稿',due:'2027-02-01'});
  step(a,'task',{...proposal,type:'member',vendor:d.code,due:'2027-03-03'});
  const first=list(a),second=list(a,{},40);
  assert.ok(first.more&&!second.more);
  assert.equal(first.items[0].id,id);
  assert.equal(new Set([...first.items,...second.items].map(i=>i.id)).size,43);
  assert.equal(list(b,{view:'todo'}).items.length,0);
  assert.equal(list(b,{view:'mine'}).items[0].id,id);
  assert.equal(list(c,{view:'mine'}).items.length,0);
  assert.equal(list(c,{view:'owner'}).items.length,0);
  assert.equal(list(a,{stage:'proposal'}).items.length,1);
  assert.equal(list(b,{through:'2027-02-01'}).items[0].id,id);
  assert.equal(list(d,{through:'2027-02-01'}).items.length,0);
  assert.equal(list(d,{view:'todo'}).items[0].due,'2027-03-03');
  assert.throws(()=>list(d,{through:'2027-02-31'}),/日期/);
  assert.throws(()=>list(d,{view:'other'}),/选项/);
  restart();
  assert.equal(list(a,{view:'owner',stage:'proposal'}).items[0].id,id);
});

test('线索队列 · 尚未全员接受就取消，待确认和邀请同时消失',t=>{
  const {a,b,submit,step,view}=opportunity(t);
  step(a,'stage',{stage:'cancelled',note:'需求撤回'});
  assert.equal(view(b).agreement,'cancelled');
  assert.equal(view(b).todo,'');
  assert.equal(submit(b,{kind:'list',board:{view:'todo'}}).items.length,0);
  assert.throws(()=>step(b,'approveTerms',{confirmed:true}),/邀请/);
});
