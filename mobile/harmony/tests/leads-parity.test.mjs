import assert from 'node:assert/strict';
import test from 'node:test';
import { leadChoices, leadFollow, leadIncomingText, canAttachLeadMaterials, leadBudgetCents, leadDate, leadMaterialFits, leadSuggestion, LEAD_MATERIAL_LIMIT,
  readLeadOverview, readLeadResult } from '../entry/src/main/ets/core/Leads.ts';

test('native lead budget keeps whole cents and distinguishes zero from empty', () => {
  assert.equal(leadBudgetCents(''), null);
  assert.equal(leadBudgetCents('0.00'), 0);
  assert.equal(leadBudgetCents('12345.67'), 1234567);
  assert.equal(leadBudgetCents(' 18000.2 '), 1800020);
  assert.equal(leadBudgetCents('10000000000'), 1000000000000);
  for (const value of ['-1', '10.001', '1e3', '10000000000.01']) {
    assert.throws(() => leadBudgetCents(value), /金额/);
  }
});

test('native CRM projection preserves lead history, material references and person scope', () => {
  const lead = {
    id: 'lead-quoted', title: '展会快剪', categoryId: 'event_video', status: 'converted',
    opportunityId: 'opportunity-one', expectedCents: 1250000,
    history: [{ id: 'touch-one', date: '2026-12-18', followUpDate: '2026-12-23', note: '客户确认两个版本' }],
    materials: [{ id: 'brief-one', name: '需求.txt', mime: 'text/plain', size: 24 }]
  };
  const commerce = {
    ok: true, revision: 17, permissions: ['sales.read', 'sales.write'],
    leads: [lead], clients: [{ id: 'valid', name: '样例客户' }, { id: 'missing', name: '失效', ledgerMissing: true }],
    people: [{ id: 'contact-one', clientId: 'valid', name: '样例联系人' }],
    opportunities: [{ id: 'opportunity-one' }]
  };
  const state = readLeadOverview(JSON.stringify(commerce));
  assert.equal(state.revision, 17);
  assert.equal(state.canWrite, true);
  assert.deepEqual(state.leads[0].history, lead.history);
  assert.deepEqual(state.leads[0].materials, lead.materials);
  assert.equal(state.leads[0].opportunityId, 'opportunity-one');
  assert.equal(state.leads[0].categoryId, 'event_video');
  assert.deepEqual(state.clients, [{ id: 'valid', name: '样例客户' }]);
  assert.deepEqual(state.people, [{ id: 'contact-one', clientId: 'valid', name: '样例联系人', phone: '' }]);
  assert.equal('opportunities' in state, false);
  assert.equal(readLeadOverview(JSON.stringify({ ...commerce, permissions: ['sales.read'] })).canWrite, false);
});

test('native lead writes require an explicit CRM confirmation and revision', () => {
  assert.deepEqual(readLeadResult(JSON.stringify({ ok: true, id: 'lead-one', revision: 18 })), { id: 'lead-one', revision: 18 });
  assert.throws(() => readLeadResult(JSON.stringify({ ok: true, id: 'lead-one' })), /确认线索/);
  assert.throws(() => readLeadResult('<login>'), /确认线索/);
});

test('native follow-up dates roll over on the OPC business day', () => {
  assert.equal(leadDate(new Date('2026-01-03T15:59:59Z')), '2026-01-03');
  assert.equal(leadDate(new Date('2026-01-03T16:00:00Z')), '2026-01-04');
});

test('lead material selection mirrors the private Drive permissions and supported file limits', () => {
  const rights = ['accounts.manage', 'settings.manage', 'finance.read', 'procurement.approve', 'sales.read', 'sales.write'];
  assert.equal(canAttachLeadMaterials(JSON.stringify([['admin'], rights])), true);
  assert.equal(canAttachLeadMaterials(JSON.stringify([['admin'], rights.slice(0, -1)])), false);
  assert.equal(canAttachLeadMaterials(JSON.stringify([['sales'], rights])), false);
  assert.equal(canAttachLeadMaterials('{}'), false);
  assert.equal(leadMaterialFits('客户 Brief.PPTX', LEAD_MATERIAL_LIMIT), true);
  assert.equal(leadMaterialFits('聊天截图.webp', 2048), true);
  assert.equal(leadMaterialFits('伪装文档.pdf.zip', 1), false);
  assert.equal(leadMaterialFits('零字节.pdf', 0), false);
  assert.equal(leadMaterialFits('过大截图.jpg', LEAD_MATERIAL_LIMIT + 1), false);
});

test('new lead suggestions retain legitimate zero budgets and bound server-supplied draft fields', () => {
  const result = leadSuggestion({ title: '拍'.repeat(200), company: '示例客户', expectedCents: 0 });
  assert.equal(result.title.length, 160);
  assert.equal(result.company, '示例客户');
  assert.equal(result.expectedCents, 0);
  assert.equal(leadSuggestion({ expectedCents: 3.5 }).expectedCents, null);
  assert.equal(leadSuggestion({ expectedCents: -5 }).expectedCents, null);
  assert.equal(leadSuggestion(undefined).title, '');
});

test('only offer reviewed matches that are still visible in this studio', () => {
  const full = { id: 'live', title: '春季品牌提案', person: '顾老师', company: '虚构星原', phase: 'proposal', status: 'open' };
  const rows = [full, {...full, id:'converted', status:'converted'}, {...full, id:'final', phase:'lost'}];
  const clients = [{id:'client',name:'示例品牌'}];
  const incoming = ['live','converted','final','foreign','live'].map(id => ({
    id,type:'lead',title:'不可信的旧标题',reason:'客户名称相同'
  }));
  const matches = [...incoming, {type:'client',id:'client'}, {type:'client',id:'removed'}];
  const choices = leadChoices({intakeVersion:2,matches},rows,clients);
  assert.deepEqual(choices.map(x => [x.id,x.title]),[['live',full.title],['client',clients[0].name]]);
  assert.deepEqual(leadChoices({matches},rows,clients),[]);
  assert.deepEqual(leadChoices({intakeVersion:2,matches},[],[]),[]);
});

test('follow-up suggestions cannot choose terminal stages or invalid dates and paste never truncates', () => {
  assert.equal(leadFollow({phase:'won',followUpDate:'2027-02-29'}).followUpDate,'');
  for(const phase of ['won','lost','other']) assert.equal(leadFollow({phase}).phase,'');
  assert.deepEqual(leadFollow({phase:'waiting',followUpDate:'2028-02-29',next:' 看样稿 ',note:' 已当面确认 '}),
    {phase:'waiting',followUpDate:'2028-02-29',next:'看样稿',note:'已当面确认'});
  assert.equal(leadIncomingText('第一份\n',' 第二份 '),'第一份\n第二份');
  assert.throws(()=>leadIncomingText('第一份','x'.repeat(16000)),/16000/);
});
