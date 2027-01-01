// Generate every response with the packaged bridge and a strictly in-memory studio.
import assert from 'node:assert/strict';
import { randomUUID, webcrypto } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import vm from 'node:vm';

const [bridgePath, date, outputPath] = process.argv.slice(2);
const month = date.slice(0, 7);
const offset = days => new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
const project = { kind: 'project', id: 'mock-p1', name: '山海之间 · 春季品牌片', code: 'P-026',
  status: '制作中', contactId: 'mock-c1', dueDate: offset(7), contract:98000, budget:62000, rate:6 };
const client = { kind: 'contact', id: 'mock-c1', name: '云岚文化', role: '客户', person: '林然' };
const related = { contactId: client.id, projectId: project.id };
const invoiceFile = randomUUID(), signedFile = randomUUID();
const records = [
  client, project,
  { kind: 'project', id: 'mock-p2', name: '麦田计划 · 新品发布会', code: 'P-027', status: '筹备中', dueDate: offset(9) },
  { kind: 'project', id: 'mock-p3', name: '野岸咖啡 · 城市系列', code: 'P-025', status: '后期制作', dueDate: offset(3) },
  { ...related, kind: 'entry', id: 'e1', type: 'bank_fee', date, doc: 'Y-026', amount: '28.00', memo: '银行转账手续费' },
  { ...related, kind: 'contract', id: 'ct1', name: '春季品牌片拍摄合同', code: 'HT-026', role: '乙方',
    amount: '98000', signDate: offset(-7) },
  { ...related, kind: 'projectReimbursement', id: 'r1', code: 'BX-026', createdAt: date, status: 'draft',
    lines: [{ amount: '860', purpose: '外景交通', category: '交通费', date }] }
];
const samples = {
  info: { localAccount: true, identity: { id: 'sim-user', source:'local', clientIds:[], supplierIds:[], roles: ['admin'], isWorkspaceOwner:true,
    permissions: ['finance.read', 'finance.write', 'project.read', 'project.write', 'sales.read', 'sales.write',
      'settings.manage','accounts.manage','procurement.approve'] } },
  'opc/state': {
    connected:true, origin:'https://hub.example.org', me:{code:'100001',name:'溪谷工作室',city:'广州'},
    members:[{code:'100002',name:'松影影业',available:true,city:'宁波',headline:'商业摄影'}],
    orders:[
      {id:'mock-n1',from:'100002',to:'100001',fromName:'松影影业',title:'潮汐 · 航拍',status:'invited',
        amountCents:500000,due:offset(4)},
      {id:'mock-n2',from:'100001',to:'100002',toName:'松影影业',title:'日出剪辑',status:'accepted',
        amountCents:320000,due:offset(8)}
    ]
  },
  data: { revision: 41, records },
  'projects/overview': {
    revision: 41, project, clientName: client.name,
    finance: { quoteGrossCents: 9800000, budgetCents: 6200000, actualCents: 4235000, forecastCents: 5870000 },
    plan: { tasks: [
      { id: 't0', title: '分镜脚本确认', phase: 'preproduction', actualDate: offset(-1), startDate: offset(-1), done: true },
      { id: 't1', title: '外景勘察与机位确认', phase: 'preproduction', startDate: date, endDate: date, location: '滨江公园' },
      { id: 't2', title: '主视觉拍摄', phase: 'shoot', startDate: offset(1), endDate: offset(2), location: '影棚 A' }
    ] }
  },
  'mobile/overview': {
    month, metrics: { customerReceived: 26189000, supplierPaid: 15174529,
      revenue: 16800000, grossProfit: 6846000, receivable: 4200000, bank: 28163000 },
    items: [
      { id: 'ar-mock-p1', title: project.name, kind: 'receivable', detail: '应收余额 ¥42,000.00', target: project.id },
      { id: 'issue-1', title: '外景交通费待补凭证', kind: 'issue', detail: '月结核对 · ' + month }
    ]
  },
  'calendar/state': {
    revision:41, personalVersion: 11, events: [
      { id: 'a1', editable: true, title: '外景勘察与机位确认', projectId:project.id, ref:'t1', kind: 'task', phase: 'preproduction', projectName: project.name,
        start: date, end: date, detail: '与摄影指导核对路线和光线', busy: true, fromTime: '09:30', toTime: '11:00' },
      { id: 'a2', ref: '11111111-1111-4444-8888-000000000002', editable: true, title: '客户提案沟通', kind: 'personal', start: date, end: date,
        fromTime: '14:00', toTime: '15:30', note: '确认第二版创意方向及拍摄档期', busy: true },
      { id: 'a3', title: '跟进新品发布会报价', kind: 'follow', start: date, end: date,
        fromTime: '16:00', toTime: '16:30', busy: false }
    ]
  },
  'mobile/tax-reminders': {
    month, revision: 41, canConfigure: true, profile: { vatType: 'general' },
    calendar: { enabled: true, kinds: ['vat', 'yearend'] }, periodProfile: { vatType: 'general' },
    evidence: { missingFen: 186000, pendingFen: 11200 },
    events: [{ id: 'tax1', title: '年度成本凭证盘点', period: month, source: '内部提醒', status: 'today', dueDate: date, done: false }]
  },
  crm: { revision: 51, permissions: ['sales.write'], leads: [
    { id: 'l1', title: '新品视频拍摄', company: client.name, person: client.person,
      followUpDate: offset(1), status: 'open', expectedCents: 8500000 }
  ] },
  'drive/state': {
    files: [{ id: 'f1', name: '分镜草图.pdf', folderId: 'd1', at: date, mime: 'application/pdf', size: 173802 }],
    folders: [{ id: 'd1', name: '制作资料' }]
  }
};

samples['mobile/brief'] = {
  date, greeting: '早上好', summary: '今天有 3 项安排，第一项从 09:30 开始。', ai: false, canAsk: true,
  agenda: samples['calendar/state'].events,
  projects: records.filter(item => item.kind === 'project').map(({ id, name, code, status }) => ({ id, name, code, status }))
};
samples['mobile/weather'] = { city: '杭州', temperature: 18, label: '多云', condition: 'cloudy', asOf: date + 'T01:00:00Z' };

const openings = [];
const window = {
  crypto: webcrypto,
  location: { origin: 'https://studio.example.org', protocol: 'https:', pathname: '/ledger/' },
  addEventListener() {},
  dispatchEvent(event) {
    if (event.type !== 'biin-open-project-action') return true;
    openings.push({ ...event.detail });
    return false;
  },
  async fetch(url, options) {
    if (url === '/ledger/auth/me') {
      assert.equal(options.cache, 'no-store');
      assert.equal(options.credentials, 'same-origin');
      return Response.json({ authenticated: true, actor: samples.info.identity });
    }
    assert.ok(url.startsWith('/ledger/api/'));
    const route = url.slice('/ledger/api/'.length).split('?')[0];
    if (route.startsWith('files/')) {
      assert.equal(options.method, 'GET');
      assert.equal(options.cache, 'no-store');
      assert.equal(options.credentials, 'same-origin');
      if (route === 'files/' + signedFile + '/thumbnail') {
        return Response.json({ previewKind: 'text', text: '合同摘要', privateField: 'excluded' });
      }
      assert.equal(route, 'files/' + invoiceFile + '/thumbnail');
      return Response.json({ previewKind: 'image', mime: 'image/png', base64: 'AQIDAA==', privateField: 'excluded' });
    }
    if (route === 'mobile/guide') {
      const ai = options.method === 'POST';
      if (ai) assert.deepEqual(JSON.parse(options.body), {topic: 'leadForm'});
      else assert.ok(url.endsWith('?topic=leadForm'));
      return Response.json({ summary: '核对拍摄主题和交付时间。', canAsk: true, ai });
    }
    if (options.method === 'POST') {
      if (route === 'opc/billing') {
        assert.equal(options.cache, 'no-store');
        assert.equal(options.credentials, 'same-origin');
        const input = JSON.parse(options.body);
        if (input.action !== 'status') assert.equal(input.expectedCode,'100001');
        const id = 'a'.repeat(32);
        const plan = {id:'credit',points:1000,amountCents:1800,title:'1000 服务点',productId:'biin.studio.credits'};
        const order = {...plan,id,planId:plan.id,platform:input.platform,channel:input.channel,revision:8,
          appAccountToken:'abababab-abab-abab-abab-abababababab',private:'secret',
          payload:{appAccountToken:'abababab-abab-abab-abab-abababababab',productId:plan.productId,signature:'secret'}};
        if (input.action === 'invoice') {
          assert.equal(input.platform,'android');
          assert.equal(input.confirmed,true);
          assert.equal(input.taxId,'');
          assert.equal(input.private,undefined);
        }
        if (input.action === 'verify') {
          assert.equal(input.paid,undefined);
          if (input.platform === 'ios') assert.deepEqual(input.proof,{transactionId:'100'});
          else assert.equal(input.proof,undefined);
          if (input.platform === 'web') return Response.json({paid:false,closed:true});
          if (input.orderId === 'c'.repeat(32)) return Response.json({error:'sensitive [WX-KEY]'}, {status:424});
          if (input.orderId === 'd'.repeat(32)) return Response.json({error:'sensitive [WX-UNKNOWN]'}, {status:424});
          return Response.json({paid:false});
        }
        if (input.action === 'order') {
          assert.equal(input.confirmed,true);
          assert.equal(input.amountCents,undefined);
          if (input.platform === 'android') assert.equal(input.resumeOrderId,id);
          return Response.json({order});
        }
        const freeOnly = input.page === 4;
        if (input.page === 6) return Response.json({error:'请先接入协作网络。'}, {status:409});
        return Response.json({code:'100001',paidAccess:!freeOnly,enabled:true,free:false,revision:8,accepted:false,balance:1256,held:24,
          ...(input.page === 5 ? {purchaseBlock:'fee_unset',pending:{...order,platform:'web',channel:'wechat',expired:true}} : {}),
          rates:{doubao:0,verify:freeOnly ? null : 120},channels:['wechat','alipay','apple','huawei'],plans:[plan],hasMore:false,
          orders:[{...order,channel:'wechat',platform:'android',status:'paid',kind:'credits',created:Date.parse(date),
            invoice:{status:'none',private:'secret'}}],ledger:[{id:'row',delta:-10,description:'豆包助手',created:Date.parse(date)}]});
      }
      if (route === 'opc/enroll') {
        assert.equal(options.cache, 'no-store');
        assert.equal(options.credentials, 'same-origin');
        const input = JSON.parse(options.body);
        const contact = { email:'support@example.org', feishu:'https://example.feishu.cn/help' };
        if (input.action === 'support') return Response.json(contact);
        if (input.action === 'verify') {
          assert.deepEqual(input.proof, input.platform === 'ios' ? { transactionId:'100' } : {});
          if (input.platform === 'web') return Response.json({paid:false,closed:true});
          return Response.json({paid:false, private:'ignored'});
        }
        if (input.action === 'activate') return Response.json({connected:true, private:'ignored'});
        if (input.action === 'recognize') {
          assert.deepEqual(Object.keys(input).sort(), ['action','consent','identityType','image','platform']);
          return Response.json({name:'测试名称', image:input.image});
        }
        return Response.json({mode:'paid',revision:1,ocr:true,support:contact,channels:['apple','wechat','alipay'],
          plans:[{id:'annual',title:'年度',months:12,priceCents:24900,amountCents:19900,productId:'biin.year'}],
          application:{status:'review',legalName:'private',image:'sensitive',name:'合成工作室'}});
      }
      if (route === 'mobile/brief') return Response.json({ ...samples[route], ai: true,
        summary: '上午先去勘景，下午留好提案和报价沟通的时间。' });
      if (route === 'mobile/tax-reminders') {
        const data = JSON.parse(options.body);
        if (data.action === 'calendar') {
          assert.deepEqual(Object.keys(data).sort(), ['action', 'calendar', 'month', 'revision']);
          return Response.json({ revision: data.revision + 1, calendar: data.calendar });
        }
        return Response.json({ events: [{ id: 'tax1', done: data.done }] });
      }
      assert.ok(['crm', 'calendar/personal'].includes(route));
      return Response.json({ ok: true, id: 'sample' });
    }
    if (route === 'mobile/weather' && !url.includes('?')) {
      return Response.json({ cities: ['杭州', '上海'], places: [
        { city: '杭州', lat: 30.27, lon: 120.16 }, { city: '上海', lat: 31.23, lon: 121.47 }
      ] });
    }
    assert.ok(Object.hasOwn(samples, route), route);
    return Response.json(samples[route]);
  }
};
window.top = window;
const document = {
  querySelector: selector => selector.includes('app-shell') ? {dataset: {biinProjects: '1'}} : null,
  querySelectorAll: () => [], activeElement: null
};
vm.runInNewContext(readFileSync(bridgePath, 'utf8'), { window, document, crypto: webcrypto, TextEncoder, AbortController, setTimeout, clearTimeout, CustomEvent });

const bridge = window.BiinMobile;
async function request(action, payload = {}, status = 200) {
  const id = randomUUID();
  assert.equal(bridge.request(id, action, payload), 1, action);
  try {
    let reply = '';
    for (let i = 0; i < 100 && !reply; i++) {
      await delay(5);
      reply = bridge.take(id);
    }
    assert.ok(reply, action);
    const response = JSON.parse(reply);
    assert.equal(response.status, status, action + ' ' + response.error);
    assert.equal(response.ok, status === 200);
    return response;
  } finally {
    bridge.cancel(id);
  }
}

const responses = { cacheIdentity:await request('cacheIdentity') };
for (const action of ['overview', 'network', 'projects', 'project', 'calendar', 'entries', 'contacts', 'leads',
  'tax', 'contracts', 'drive', 'reimbursements']) {
  responses[action] = await request(action, { month, id: project.id });
}
const previousShell = document.querySelector;
document.querySelector = selector => selector.includes('app-shell') ? {dataset:{biinProjects:'1',biinStudio:'1'}} : null;
responses.projectForm = await request('projectForm', {id:project.id});
responses.newProject = await request('projectForm', {id:''});
responses.projectContracts = await request('projectContracts', {id:project.id});
assert.equal(responses.projectForm.projectForm.name, project.name);
assert.equal(responses.projectContracts.items.length, 1);
assert.equal(responses.projectContracts.items[0].id, 'ct1');
responses.lifecycle = await request('lifecycle', {id: project.id});
document.querySelector = previousShell;
assert.ok(responses.lifecycle.canWrite && responses.lifecycle.items.some(row => row.editable));
assert.match(responses.cacheIdentity.cacheScope, /^[0-9a-f]{64}$/);
for (const id of ['overview','calendar','projects','project','entries','contracts']) {
  assert.equal(responses[id].cacheScope, responses.cacheIdentity.cacheScope);
}
assert.equal(responses.projects.canCreate, true);
assert.equal(responses.network.items[0].note, 'pending');
assert.equal(responses.network.items[1].note, '');
const linked = samples['opc/state'];
for (const old of [{ previous: { origin: 'https://former.example.org' } }, { revoked: true }]) {
  samples['opc/state'] = { connected: false, members: [], orders: [], ...old };
  const state = await request('network');
  assert.equal(state.needsRecovery, true);
  assert.equal(state.canJoin, false);
  assert.ok(!JSON.stringify(state).includes('former.example.org'));
  await request('joinNetwork', { confirmed: true }, 409);
}
const bill = (action, fields = {}, status = 200) => request('billing', {platform:'ios', expectedCode:'100001', action, ...fields}, status);
responses.billing = await bill('status',{platform:'android'});
assert.equal(responses.billing.cacheScope,undefined);
assert.equal(responses.billing.billing.paidAccess,true);
assert.equal(responses.billing.billing.rates[0].value,'免费');
const only = (await bill('status',{page:4})).billing;
assert.equal(only.paidAccess,false);
assert.equal(only.rates[0].value,'免费');
assert.equal(only.rates[1].value,'暂不可用');
assert.equal(responses.billing.billing.ledger[0].delta,-10);
assert.equal(JSON.stringify(responses.billing).includes('secret'),false);
assert.deepEqual(responses.billing.billing.channels,['wechat','alipay']);
assert.deepEqual((await bill('status')).billing.channels,['apple']);
const selection = {revision:8,planId:'credit',requestId:randomUUID(),confirmed:true,channel:'apple',amountCents:1};
await bill('order',{...selection,expectedCode:''},400);
await bill('order',{...selection,confirmed:false},400);
await bill('order',{...selection,channel:'wechat'},400);
await bill('order',{...selection,platform:'android'},400);
const issued = await bill('order',selection);
assert.equal(issued.billingOrder.amountCents,1800);
assert.equal(JSON.stringify(issued).includes('secret'),false);
const check = {orderId:issued.billingOrder.id,paid:true,proof:{transactionId:'100',ignored:true}};
assert.equal((await bill('verify',check)).paid,false);
assert.equal((await bill('verify',{...check,platform:'android'})).paid,false);
const webCheck = {orderId:issued.billingOrder.id,platform:'android',orderPlatform:'web',channel:'wechat'};
const expired = (await bill('status',{platform:'android',page:5})).billing;
assert.equal(expired.purchaseBlock,'fee_unset');
assert.equal(expired.pending.expired,true);
assert.equal(expired.pending.platform,'web');
assert.equal(expired.pending.payload,undefined);
responses.billingDisconnected = await bill('status',{platform:'android',page:6},409);
assert.equal(responses.billingDisconnected.needsNetwork,true);
assert.equal((await bill('verify',webCheck)).closed,true);
await bill('verify',{...webCheck,channel:'alipay'},400);
await bill('verify',{...webCheck,platform:'ios'},400);
const resume = {...selection,platform:'android',channel:'wechat',resumeOrderId:webCheck.orderId};
assert.equal((await bill('order',resume)).billingOrder.id,webCheck.orderId);
await bill('order',{...resume,resumeOrderId:'invalid'},400);
const keyFailure = await bill('verify',{platform:'android',orderId:'c'.repeat(32)},424);
assert.match(keyFailure.error,/\[WX-KEY\]/);
assert.doesNotMatch(keyFailure.error,/sensitive/);
assert.doesNotMatch((await bill('verify',{platform:'android',orderId:'d'.repeat(32)},424)).error,/sensitive|WX-UNKNOWN/);
await bill('verify',{orderId:issued.billingOrder.id},400);
const invoiceApplication = {orderId:issued.billingOrder.id,title:'示例',taxId:'',email:'test@example.org',confirmed:true};
await bill('invoice',invoiceApplication,400);
await bill('invoice',{...invoiceApplication,platform:'android',taxId:'invalid'},400);
await bill('invoice',{...invoiceApplication,platform:'android',confirmed:false},400);
await bill('invoice',{...invoiceApplication,platform:'android',private:'secret'});
await bill('accept',{confirmed:false,revision:8},400);
await bill('accept',{confirmed:true,revision:8});
samples.info.identity.isWorkspaceOwner = false;
await bill('status',{},403);
await bill('order',selection,403);
samples.info.identity.isWorkspaceOwner = true;
const enrollment = (action, fields = {}, status = 200) => request('enroll', {platform:'ios', action, ...fields}, status);
await enrollment('catalog', {}, 409);
await enrollment('delivered', {}, 403);
assert.equal((await enrollment('support')).support.email, 'support@example.org');
samples['opc/state'] = { connected:false, members:[], orders:[] };
assert.equal((await request('network')).canJoin, true);
const offer = (await enrollment('catalog')).enrollment;
assert.deepEqual(offer.channels,['apple']);
assert.equal(offer.plans[0].amountCents,19900);
assert.equal(offer.ocr,true);
assert.equal(offer.application.legalName,undefined);
assert.equal(offer.application.image,undefined);
assert.deepEqual((await enrollment('catalog',{platform:'android'})).enrollment.channels,['wechat','alipay']);
await enrollment('order', {planId:'annual',revision:1,channel:'wechat'}, 400);
await enrollment('order', {planId:'annual',revision:1,channel:'apple',platform:'android'}, 400);
const photo = {image:'data:image/jpeg;base64,/9j/',identityType:'company',extra:'private'};
await enrollment('recognize', photo, 400);
const recognized = await enrollment('recognize',{...photo,consent:true});
assert.equal(recognized.recognizedName,'测试名称');
assert.equal(recognized.image,undefined);
await enrollment('verify',{orderId:'100',proof:{transactionId:'x'}},400);
assert.equal((await enrollment('verify',{orderId:'100',proof:{transactionId:'100'}})).paid,false);
assert.equal((await enrollment('verify',{platform:'android',orderId:'100',proof:{paid:true}})).paid,false);
assert.equal((await enrollment('verify',webCheck)).closed,true);
await enrollment('verify',{...webCheck,orderPlatform:'harmony'},400);
await enrollment('order',{...resume,resumeOrderId:'invalid'},400);
assert.equal((await enrollment('activate')).connected,true);
await enrollment('activate',{},409);
samples['opc/state'] = linked;
assert.equal(responses.entries.canWrite, true);
assert.equal(responses.project.canFinance, true);
assert.equal(responses.contacts.canReport, true);
assert.equal(responses.overview.recentEntries[0].amount, '¥28.00');
assert.equal(responses.overview.recentEntries[0].note, '');
for (const operation of ['create', 'lifecycle', 'contracts', 'entry', 'edit']) {
  const input = operation === 'create' ? { operation } : { operation, id: project.id };
  await request('projectAction', input);
  assert.deepEqual(openings.shift(), { operation, id: input.id || '', actor: 'sim-user' });
}
await request('projectAction', { operation: 'edit', id: 'wrong' }, 409);
assert.equal((await request('guide', { topic: 'leadForm', generate: false })).ai, false);
assert.equal((await request('guide', { topic: 'leadForm', generate: true })).ai, true);
await request('guide', { topic: 'leadForm', generate: true, title: '额外字段' }, 400);
responses.brief = await request('brief');
responses.cities = await request('weather');
responses.weather = await request('weather', { city: '杭州' });
responses.createLead = await request('createLead', {
  revision: responses.leads.revision, requestId: randomUUID(), title: '春日茶会剪辑'
});
responses.markTax = await request('markTax', { id: 'tax1', done: true, month, revision: responses.tax.revision });

const settings = { month, revision: responses.tax.revision, enabled: true, kinds: ['vat'] };
assert.equal(responses.tax.taxCalendar.options.length, 9);
assert.equal(responses.tax.taxCalendar.configured, true);
responses.taxCalendar = await request('taxCalendar', settings);
for (const kinds of [[], ['other'], ['pit', 'pit'], ['constructor']]) {
  await request('taxCalendar', { ...settings, kinds }, 400);
}
await request('taxCalendar', { ...settings, profile: {} }, 400);
const original = samples['mobile/tax-reminders'];
samples['mobile/tax-reminders'] = { ...original, calendar: undefined };
assert.equal((await request('tax', { month })).taxCalendar, undefined);
samples['mobile/tax-reminders'] = { ...original, canConfigure: false };
assert.equal((await request('tax', { month })).taxCalendar, undefined);
samples['mobile/tax-reminders'] = original;
samples['mobile/overview'].items.push({ id:'tax:tax1', kind:'tax', target:'tax1', day:date, title:'年度成本凭证盘点', status:'today' });
const taxItem = (await request('overview', { month })).items.at(-1);
assert.equal(taxItem.ref, 'tax1');
assert.equal(taxItem.date, date);
assert.equal(taxItem.status, '税务 · 今天');
samples['mobile/overview'].items.pop();

// Separate fixture for lazy covers. No full records, file metadata or extraneous fields cross the bridge.
records.find(row => row.id === 'e1').attachments = [{ id: invoiceFile, name: '原凭据.pdf', privateField: 'excluded' }];
records.push({ kind: 'contractEvent', eventType: 'signed', contractId: 'ct1', date,
  attachments: [{ id: signedFile, name: '签订稿.docx' }] });
const entries = await request('entries', { month });
assert.equal(entries.items[0].previewId, invoiceFile);
assert.equal(JSON.stringify(entries).includes('原凭据.pdf'), false);
assert.equal((await request('contracts')).items[0].previewId, signedFile);
const preview = await request('thumbnail', { id: invoiceFile });
assert.equal(preview.base64, 'AQIDAA==');
assert.equal(preview.privateField, undefined);
assert.equal((await request('thumbnail', { id: signedFile })).text, '合同摘要');
await request('thumbnail', { id: '../data' }, 400);

const event = { title: '剧本围读', start: date, end: date, revision: responses.calendar.revision, busy: true };
await request('createEvent', event, 412);
responses.createEvent = await request('createEvent', { ...event, confirmOverlap: true });
samples.info.identity.permissions = ['project.read'];
await request('thumbnail', { id: signedFile }, 403);
await request('taxCalendar', settings, 403);
await request('network', {}, 403);
await request('contactReport', { id:client.id }, 403);
assert.equal((await request('projects')).canCreate, false);
await request('projectAction', { operation: 'entry', id: project.id }, 403);
await request('projectAction', { operation: 'create' }, 403);
assert.equal(openings.length, 0);
responses.readOnlyCalendar = await request('calendar');
await request('createEvent', event, 403);
writeFileSync(outputPath, JSON.stringify(responses));
