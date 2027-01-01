const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require(path.join(path.dirname(process.env.TSC_PATH), 'typescript.js'));
const root = path.join(__dirname, '../entry/src/main/ets');
const read = name => fs.readFileSync(path.join(root, name + '.ets'), 'utf8');
const core = name => require(path.join(process.env.CORE_BUILD_DIR, name + '.js'));
const flow = core('NetworkEnrollment');
const plan = { id:'year', title:'年费', months:12, amountCents:15920, priceCents:19900, productId:'biin.year' };
const catalog = { mode:'paid', revision:12, channels:['huawei'], plans:[plan], application:{status:'approved'} };
const id = 'abcd'.repeat(8);
const order = {id, channel:'huawei', amountCents:15920, productId:plan.productId, planId:plan.id,
  payload:{productId:plan.productId, developerPayload:id}};
const proof = {purchaseToken:'token', purchaseOrderId:'huaweiOrder'};
const claims = {...proof, developerPayload:id, productId:plan.productId};
const data = claims => JSON.stringify({jwsPurchaseOrder:'header.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.sig'});
const pageSource = read('pages/NetworkEnrollment');
function execute(source, mocks) {
  const result = ts.transpileModule(source, { reportDiagnostics:true,
    compilerOptions:{ target:ts.ScriptTarget.ES2020, module:ts.ModuleKind.CommonJS } });
  assert.equal(result.diagnostics.length,0);
  const exports = {};
  const include = name => name.startsWith('../core/') ? core(path.basename(name)) : mocks[name] || {};
  new Function('exports', 'require', 'Scroller', 'Edge', result.outputText)(exports, include, class {scrollEdge(){}}, {Top:1});
  return exports;
}

function fixture({purchased=false,verified=true,connected=true,price=159200000,recover=false,sandbox=false}={}) {
  const events = [];
  const iap = {
    ProductType:{NONRENEWABLE:3}, PurchaseQueryType:{UNFINISHED:1},
    async queryEnvironmentStatus() {},
    async isSandboxActivated(){events.push('sandbox'); return false;},
    async queryPurchases(_host, params) {
      assert.equal(params.productType,3);
      events.push('pending');
      const others = [data({...claims, developerPayload:'0'.repeat(32)}), 'junk'];
      return {purchaseDataList: purchased ? [...others, data(claims)] : others};
    },
    async queryProducts(){return [{id:plan.productId,type:3,microPrice:price,currency:'CNY'}];},
    async createPurchase(_host,params) {
      events.push('buy');
      assert.deepEqual(params,{productId:plan.productId,productType:3,developerPayload:id});
      return {purchaseData:data(claims)};
    },
    async finishPurchase(_host,params) { assert.deepEqual(params,{...proof,productType:3});events.push('finish'); }
  };
  const util = {Base64Helper:class {decodeSync(str){return Buffer.from(str,'base64');}},
    TextDecoder:{create:()=>({decodeToString:buffer=>buffer.toString()})}};
  const client = {
    async workspacePost(url,body) {
      events.push(body.action);
      assert.equal(url,'/ledger/api/opc/enroll');
      assert.equal(body.platform,'harmony');
      if(body.action==='order')return {order: sandbox ? {...order,payload:{...order.payload,sandbox:true}} : order};
      if(body.action==='verify'){assert.deepEqual(body.proof,proof);assert.equal(body.orderId,id);return {paid:verified};}
      if(body.action==='activate')return {connected,me:{code:'123456'}};
      throw Error('unexpected action');
    }
  };
  const app = {scope:'studio',client};
  const purchases = execute(read('services/HuaweiEnrollment'),{'@kit.IAPKit':{iap},'@kit.ArkTS':{util}});
  const source = pageSource.split('  @Builder')[0].replace(/^[ \t]*(?:@\w+(?:\([^\n]*?\))?\s*)+/gm, '')
    .replace('struct NetworkEnrollment','export class NetworkEnrollment') + '\n}';
  const page = new (execute(source,{'../services/AppController':{appController:app},
    '../services/HuaweiEnrollment':purchases}).NetworkEnrollment)();
  Object.assign(page,{scope:app.scope,locked:false,visible:true,confirm:async()=>true,host:()=>({})});
  page.acceptCatalog({...catalog,application:recover ? {status:'ordered',order} : {status:'approved'}});
  return {page,events,app};
}

test('柏应教程只在主动点击后以内置浏览器打开，网址固定，不传工作台会话',()=>{
  const guide = read('pages/SetupGuide');
  assert.match(read('pages/Index'),/onClick\(\(\) => \{ router.pushUrl\(\{ url: 'pages\/SetupGuide'/);
  assert.match(guide,/https:\/\/biin-setup\.bzhome\.site\//);
  assert.match(guide,/incognitoMode: true/);
  assert.doesNotMatch(guide,/workspaceAddress|\.configCookie|javaScriptProxy|\.session\./);
  assert.match(guide,/MIMETYPE_TEXT_PLAIN, GUIDE/);
  assert.match(guide,/uri: GUIDE/);
  assert.match(read('pages/Workbench'),/setCustomUserAgent\(agent \+ ' BIIN-Harmony'\)/);
  assert.doesNotMatch(guide,/setCustomUserAgent/);
});
test('中台方案、折后金额和商品 ID 分别核对，只放行开放的华为商品',()=>{
  assert.equal(flow.allowedPlan(catalog,plan),true);
  assert.equal(flow.allowedPlan({...catalog,channels:['wechat']},plan),false);
  assert.deepEqual(flow.validPlans({...catalog,plans:[{...plan,amountCents:0},{...plan,amountCents:1.5},{...plan,months:0}]}),[]);
  for(const patch of [{amountCents:15921},{productId:'other'},{payload:{developerPayload:'other'}},{channel:'wechat'}]){
    assert.throws(()=>flow.checkOrder({...order,...patch},plan));
  }
  assert.equal(flow.purchaseReference({...claims,developerPayload:'0'.repeat(32)},order),undefined);
  assert.deepEqual(flow.purchaseReference(claims,order),proof);
  assert.equal(flow.activationReady(catalog),false);
  assert.equal(flow.activationReady({...catalog,mode:'free'}),true);
  assert.equal(flow.activationReady({...catalog,application:{status:'joined'}}),true);
  assert.equal(flow.activationReady({...catalog,application:{status:'review'}}),false);
});
test('核验并开通后才向华为确认发货；连点只创建一次订单',async()=>{
  const {page,events} = fixture();
  page.payOrRestore(false);page.payOrRestore(false);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(events,['order','pending','buy','verify','activate','finish']);
  assert.equal(page.enrolled,'123456');
});
test('不信任本地付款结果，价格不符、验单失败和开通中断一律不确认发货',async()=>{
  for(const options of [{verified:false},{connected:false},{price:5000000}]){
    const {page,events} = fixture(options);
    page.payOrRestore(false);
    await new Promise(resolve=>setImmediate(resolve));
    assert(!events.includes('finish'));
    if(!options.verified)assert(!events.includes('activate') || options.connected===false);
    if(options.price)assert(!events.includes('buy'));
    assert.equal(page.enrolled,'');
    assert.ok(page.feedback);
  }
});
test('中断后只恢复当前工作室的未确认订单，不再次唤起付款',async()=>{
  const {page,events} = fixture({recover:true,purchased:true});
  page.payOrRestore(true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(events,['pending','verify','activate','finish']);
  const missing=fixture({recover:true});
  missing.page.payOrRestore(true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(missing.events,['pending']);
});
test('已连接或需要原号恢复的用户不展示支付，锁屏清除证件与核验名称',async()=>{
  for(const state of [{connected:true,me:{code:'123456'}},{connected:false,previous:{code:'123456'}},{connected:false,revoked:true}]){
    const {page,events,app}=fixture();
    app.client.workspaceGet=async()=>state;
    page.loadCatalog();
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(events,[]);
    assert.ok(page.enrolled || page.feedback);
    Object.assign(page,{photo:'local',legalName:'测试',consent:true,picked:true,locked:true});
    page.lockChanged();
    assert.equal(page.photo,'');assert.equal(page.legalName,'');assert.equal(page.consent,false);
  }
});
test('只允许客服邮箱或飞书公开链接，不会把工作台账号填进邮件',()=>{
  assert.equal(flow.feedbackAddress({email:'staff@example.test'}),'staff@example.test');
  assert.equal(flow.feedbackAddress({email:'staff@example.test?bcc=other'}),'');
  assert.equal(flow.feishuAddress({feishu:'https://staff.feishu.cn/contact'}),'https://staff.feishu.cn/contact');
  for(const feishu of ['javascript:alert(1)','https://feishu.cn.evil.test/','https://feishu.cn@evil.test/']){
    assert.equal(flow.feishuAddress({feishu}),'');
  }
});

test('沙盒订单使用非测试账户时中止，不能转为生产付款',async()=>{
  const {page,events}=fixture({sandbox:true});
  page.payOrRestore(false);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(events,['order','pending','sandbox']);
  assert.match(page.feedback,/沙盒/);
});
test('开通响应丢失时可从已加入状态同步原号码，不重复支付',async()=>{
  const {page,events}=fixture();
  page.acceptCatalog({...catalog,application:{status:'joined'}});
  page.activateGranted();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(events,['activate']);
  assert.equal(page.enrolled,'123456');
});

test('service credits use Huawei consumables, bind the studio order and keep invoices in the original store', () => {
  const billing = core('ServiceBilling');
  const credit = {...plan, points:1000};
  const pending = {...order, platform:'harmony', points:1000};
  const wallet = {code:'123456', balance:20, held:0, revision:1, enabled:true, free:false, accepted:true,
    paidAccess:true,rates:{doubao:0,verify:120},channels:['huawei'], plans:[credit], pending, orders:[], ledger:[]};
  assert.equal(billing.rateLines(wallet)[0],'豆包    免费');
  assert.equal(billing.rateLines(wallet)[1],'工商信息    暂不可用');
  assert.equal(billing.rateLines({...wallet,rates:{doubao:10}})[0],'豆包    10 点 / 次');
  assert.ok(billing.hasPaidService(wallet));
  assert.ok(!billing.hasPaidService({...wallet,paidAccess:false}));
  assert.ok(!billing.hasPaidService({...wallet,rates:{doubao:0}}));
  assert.deepEqual(billing.creditPlans(billing.checkedWallet(wallet)),[credit]);
  for (const patch of [{enabled:false}, {free:true}, {paidAccess:false}, {rates:{doubao:0}}, {channels:['wechat']}, {pending:{...pending,points:9}}]) {
    assert.deepEqual(billing.creditPlans({...wallet,...patch}),[]);
  }
  assert.throws(() => billing.checkedWallet({...wallet,code:'001'}));
  billing.checkCreditOrder(pending,credit,pending);
  for (const patch of [{platform:'ios'}, {points:2}, {amountCents:3}, {channel:'wechat'}]) {
    assert.throws(() => billing.checkCreditOrder({...pending,...patch},credit,pending));
  }
  assert.match(billing.invoiceInfo({...pending,status:'paid'}), /购买记录/);
  assert.equal(billing.invoiceInfo({...pending,status:'ordered'}),'');
});

test('协作入网与服务点购前说明不展示支付方式，已购订单保留开票与恢复指引', () => {
  const credits = read('pages/ServiceBilling');
  for (const source of [pageSource, credits]) {
    assert.doesNotMatch(source, /华为支付|鸿蒙支付|应用内支付|微信支付|支付宝|Apple Pay|支付方式|付款方式/);
  }
  assert.match(pageSource, /按所选期限一次付清，到期不自动续费/);
  assert.match(pageSource, /恢复购买/);
  assert.match(credits, /invoiceInfo\(row\)/);
});

test('支持取消原工作室未付款直连订单，保留商店待核对订单，完整工作台在我的页末尾', async()=>{
  for(const channel of ['apple','huawei']) assert.throws(()=>flow.cancelDirect({...order,channel,platform:'web'}));
  const {page,app}=fixture();
  const original={...order,platform:'web',channel:'wechat',wechatH5:true};
  const calls=[];
  app.client.workspacePost=async(path,body)=>{
    assert.equal(path,flow.ENROLL_API); calls.push(body);
    return body.action==='cancel'?{paid:false,closed:true}:{...catalog,application:{status:'approved'}};
  };
  page.acceptCatalog({...catalog,application:{status:'ordered',order:original}});
  page.cancelPending();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls[0],{action:'cancel',orderId:id,confirmed:true,platform:'web',channel:'wechat',wechatH5:true});
  assert.equal(calls[1].platform,'harmony');
  assert.equal(page.stage(),'approved');
  assert.match(read('pages/Index'),/this\.productLinks\(\)\s+Button\('打开完整工作台'/);
});
