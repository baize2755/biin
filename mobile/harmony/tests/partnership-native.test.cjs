const assert = require('node:assert/strict');
const {test} = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const out = process.env.CORE_BUILD_DIR;
const core = require(path.join(out,'Partnership.js'));
const company = require(path.join(out,'EnterpriseChecks.js'));
const home = require(path.join(out,'WorkspaceHome.js'));
const text = file => fs.readFileSync(path.join(__dirname,'..','entry/src/main',file),'utf8');

test('费用行增删及重新按比例计算严格守住 100%、整数分和稳定尾差', async () => {
  const {splitCents} = await import('../../../lib/partnership-money.mjs');
  let stages = core.starterStages();
  for (let n=3; n<=12; n++) {
    if (n>3) stages = core.changeStage([...stages,{name:'追加'+n,bps:1}],n-1,2000);
    for (const next of [0,1,3333,9999,10000]) {
      stages = core.changeStage(stages,n-2,next);
      const cleaned = core.checkedStages(stages);
      assert.equal(cleaned.reduce((sum,x)=>sum+x.bps,0),10000);
      assert.ok(cleaned.every(x=>x.bps>0));
      for (const total of [0,1,259,1000001,100000000000]) {
        assert.deepEqual(core.splitWeights(total,stages.map(x=>x.bps)),splitCents(total,cleaned));
      }
    }
  }
  assert.equal(core.changeStage([stages[0]],-1,0)[0].bps,10000);
  assert.throws(()=>core.checkedStages([{name:'同一项',bps:10},{name:'同一项',bps:9990}]));
  assert.throws(()=>core.checkedStages([{name:'不足',bps:9800}]));
  assert.deepEqual(core.stageAmounts('0.01',core.starterStages()),['¥ 0.00','¥ 0.01','¥ 0.00']);
});

test('订单和 AI 摘要不得隐式进入合伙邀请，按项目总额认领且不得越序', () => {
  const owner='120001';
  const draft = {...core.projectAmounts({id:'abc',name:'合成项目',budget:'10000',contract:'5000'}),
    brief:'仅分析',orderId:'private'};
  const packet = core.invitationRequest(draft,core.starterStages(),['120002','120003'],owner);
  assert.equal(packet.poolBps,2000);
  assert.equal(packet.riskAccepted,true);
  assert.equal(packet.brief,undefined);
  assert.equal(packet.orderId,undefined);
  assert.equal(core.profitPreview(draft,1100),'¥ -550.00');
  assert.throws(()=>core.invitationRequest(draft,core.starterStages(),[owner],owner));
  const terms={current:'120003',status:'inviting',remainingBps:900};
  assert.equal(core.shareInput('9.01',900),0);
  assert.equal(core.shareInput('0.01',900),1);
  assert.throws(()=>core.claimRequest(terms,'120002',500));
  assert.equal(core.claimRequest(terms,'120003',500).bps,500);
  assert.equal(core.budgetRequest(draft).brief,'仅分析');
  assert.equal(core.saveBudgetRequest(draft,1,core.starterStages(),'').brief,undefined);
});

test('本地业务只按项目与流水 ID 匹配，票税差异提醒且不重复扣垫款', async () => {
  const {partnershipCostTypes} = await import('../../../lib/partnership-reconcile.mjs');
  assert.deepEqual(core.SHARED_COST_TYPES,partnershipCostTypes);
  const row={id:'E1',kind:'entry',type:'vendor_ap',amount:'10000',projectId:'P',vat:'600'};
  const records=[row,{...row,id:'foreign',projectId:'another'},{...row,id:'income',type:'sale_ar'},
    {kind:'projectReimbursement',projectId:'P',status:'approved',lines:[{entryId:'E1',invoiceNumber:'SYNTHETIC',invoiceTax:'500',receiptStatus:'已取得发票'}]}];
  const e=core.costRequest({title:'执行',amount:'10000',invoice:'received',tax:'600',ref:'entry-E1'},1000000);
  assert.deepEqual(core.eligibleEntries(records,{projectId:'P'}),[row]);
  assert.deepEqual(core.eligibleEntries(records,{projectId:'P',expenses:[e]}),[]);
  assert.match(core.linkedReview(records,'P',e),/SYNTHETIC.*票面税额有差异/);
  assert.doesNotMatch(core.linkedReview(records,'another',e),/SYNTHETIC/);
  assert.throws(()=>core.costRequest({title:'执行',amount:'10001',invoice:'pending'},1000000));
  const item = {shares:[{code:'a',bps:8400,paidCents:840000},{code:'b',bps:1100,paidCents:110000},{code:'c',bps:500,paidCents:50000}]};
  assert.deepEqual(core.payoutPreview('30000',item).map(row=>row.profit),[1680000,220000,100000]);
  assert.deepEqual(core.payoutPreview('0',item).map(row=>row.profit),[-840000,-110000,-50000]);
  assert.deepEqual(core.payoutPreview('30000',{...item,expenses:[{invoice:'pending'}]}),[]);
});

test('待付从总览进入原生合伙详情，旧站点与断连安全降级', () => {
  const data={connected:true,me:{code:'100001'},orders:[],partnershipTasks:[{id:'a',title:'项目',label:'共担待支付 ¥500.00'}]};
  const todo=home.workspaceTodos([],{},data,{});
  assert.deepEqual(todo.map(row=>[row.target,row.category,row.destination]),[['a','协作','partnership']]);
  assert.deepEqual(home.workspaceTodos([],{},{...data,connected:false},{}),[]);
  assert.deepEqual(home.workspaceTodos([],{},{...data,partnershipTasks:undefined},{}),[]);
});

test('企查查按场景最少披露，自有与中台额度须显式切换', () => {
  assert.deepEqual(company.companyRequest('search',' 合成示例有限公司 ','123'),{keyword:'合成示例有限公司',scene:'search',confirmed:true});
  for(const scene of ['risk','report','identity']) {
    assert.equal(company.companyRequest(scene,'合成企业','123').creditCode,undefined);
  }
  assert.throws(()=>company.companyRequest('verify','合成企业','123'));
  assert.throws(()=>company.companyRequest('bulk','合成企业',''));
  assert.equal(company.companyRequest('verify','合成企业','12345678901234567x').creditCode,'12345678901234567X');
  for(const provider of ['doubao','qcc']) for(const source of ['local','hub']) {
    assert.deepEqual(company.sourceRequest(provider,source),{action:'source',provider,source,confirmed:true});
  }
  assert.throws(()=>company.sourceRequest('qcc','auto'));
});

test('ArkUI 原生页面注册、密钥隔离与 API 26 组件保留名', () => {
  const pages=JSON.parse(text('resources/base/profile/main_pages.json')).src;
  for(const page of ['EnterpriseChecks','Partnerships']) {
    assert.ok(pages.includes('pages/'+page));
    const source=text('ets/pages/'+page+'.ets');
    assert.doesNotMatch(source,/\b(?:getContext|router\.back)\s*\(|^\s*(?:private\s+)?(?:create|id|toolbar)\s*[:(]|console\./m);
    assert.match(source,/\.getUIContext\(\)\.getRouter\(\)/);
  }
  const panel=text('ets/pages/EnterpriseChecks.ets');
  assert.equal(panel.match(/type\(InputType.Password\)/g).length,2);
  assert.match(panel,/packet\['expectedSource'\]/);
  assert.doesNotMatch(panel,/AppStorage|localStorage|JSON.stringify|https?:\/\//);
});

test('赢单预算先读取版本，首次授权才调用豆包，取消、刷新和已保存预算不自动调用', async () => {
  // As in ui-controller.test.cjs, execute the real page logic without the ArkUI builder.
  const ts=require(path.join(path.dirname(process.env.TSC_PATH),'typescript.js'));
  const source=text('ets/pages/Partnerships.ets').split('  @Builder')[0]
    .replace(/^[ \t]*(?:@\w+(?:\([^\n]*?\))?\s*)+/gm,'')
    .replace('struct Partnerships','export class Partnerships')+'\n}';
  const compiled=ts.transpileModule(source,{reportDiagnostics:true,compilerOptions:{
    target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS
  }});
  assert.deepEqual(compiled.diagnostics,[]);
  const project={kind:'project',id:'p',name:'合成项目',contract:0,budget:0};
  const calls=[];
  let accepted=false,version=0;
  const app={scope:'test',snapshot:{records:[project]},client:{session:{isWorkspaceOwner:true},
    async workspacePost(route,payload){
      assert.equal(route,core.BUDGET_API);
      calls.push(payload);
      if(payload.action==='read' && !version) return {version};
      return {version,revenueCents:3000000,budgetCents:1000000,summary:'合成建议',stages:core.starterStages()};
    }
  }};
  const inject=name=>{
    if(name==='@kit.ArkTS')return {};
    if(name==='../services/AppController')return {appController:app};
    assert.ok(name.startsWith('../core/'),name);
    return require(path.join(out,path.basename(name)+'.js'));
  };
  const api={};
  const evaluate=require('node:vm').runInThisContext('(function(exports,require,Scroller,Edge,$r){'+compiled.outputText+'})');
  evaluate(api,inject,class{scrollEdge(){}},{Top:0},name=>name);
  const page=new api.Partnerships();
  page.scope=app.scope;
  page.locked=false;
  page.getUIContext=()=>({getPromptAction:()=>({showDialog:async()=>({index:accepted?1:0})})});
  await page.openBudget(project,3000000,true);
  assert.equal(calls.length,1);
  assert.equal(page.draft.revenue,'30000');
  accepted=true;
  await page.openBudget(project,3000000,true);
  assert.equal(calls.length,3);
  assert.equal(calls.at(-1).confirmed,true);
  assert.equal(calls.at(-1).revenueCents,3000000);
  assert.equal(page.draft.budget,'0');
  page.applyProposal();
  assert.equal(page.draft.budget,'10000');
  await page.openBudget(project);
  version=1;
  await page.openBudget(project,3000000,true);
  assert.equal(calls.filter(q=>q.confirmed).length,1);
  assert.equal(page.version,1);
});

test('企查查四项套餐按编号选择，品牌模糊匹配仅依赖本机往来方', () => {
  const contacts=[
    {kind:'contact',name:'示例内容有限公司',taxId:'100000000000000001',phone:'不外传'},
    {kind:'project',name:'示例项目'},
    {kind:'contact',name:'另一家有限公司'}
  ];
  assert.deepEqual(company.localCompanies(contacts,' 示例 '),[{name:'示例内容有限公司',creditCode:'100000000000000001'}]);
  assert.deepEqual(company.localCompanies(contacts,''),[]);
  for (const [scene,code] of Object.entries({search:410,verify:2001,identity:2003,risk:2006,report:2006})) {
    assert.ok(company.COMPANY_SCENES[scene].endsWith(String(code)),scene);
    assert.doesNotMatch(company.COMPANY_SCENES[scene],/模糊/);
  }
  const leads=text('ets/pages/Leads.ets');
  assert.match(leads,/lookupText: lead\.company/);
  assert.match(text('ets/pages/OpcNetwork.ets'),/lookupText: text\(this.partner/);
  assert.match(text('ets/pages/CommerceWorkspace.ets'),/EnterpriseEntry\(\{ scene: 'search', keyword: text\(row, 'name'\)/);
});

test('鸿蒙企业页面不外发简称、主动确认登记全称才单次调用，2001 核验才带代码', async () => {
  const ts=require(path.join(path.dirname(process.env.TSC_PATH),'typescript.js'));
  const source=text('ets/pages/EnterpriseChecks.ets').split('  @Builder')[0]
    .replace(/^[ \t]*(?:@\w+(?:\([^\n]*?\))?\s*)+/gm,'')
    .replace('struct EnterpriseChecks','export class EnterpriseChecks')+'\n}';
  const compiled=ts.transpileModule(source,{reportDiagnostics:true,compilerOptions:{
    target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS
  }});
  assert.deepEqual(compiled.diagnostics,[]);
  const calls=[],prompts=[];
  let accepted=false;
  const app={scope:'test',client:{session:{isWorkspaceOwner:true},
    async workspacePost(route,payload){
      calls.push({route,payload});
      if(route===company.SERVICES_API)return {qcc:{configured:true,source:'local'}};
      assert.equal(route,company.COMPANY_API);
      return {scene:payload.scene,summary:'合成结果',insured:'12 人',taxRisk:'未提供'};
    }
  }};
  const inject=name=>{
    if(name==='../services/AppController')return {appController:app};
    assert.ok(name.startsWith('../core/'),name);
    return require(path.join(out,path.basename(name)+'.js'));
  };
  const api={};
  const evaluate=require('node:vm').runInThisContext('(function(exports,require,$r){'+compiled.outputText+'})');
  evaluate(api,inject,name=>name);
  const page=new api.EnterpriseChecks();
  page.locked=false;
  page.getUIContext=()=>({
    getRouter:()=>({getParams:()=>({scene:'search',lookupText:'品牌简称'})}),
    getPromptAction:()=>({showDialog:async options=>{prompts.push(options);return {index:accepted?1:0}}})
  });
  page.aboutToAppear();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,[{route:company.SERVICES_API,payload:{action:'status'}}]);
  assert.equal(page.keyword,'');
  await page.queryCompany();
  assert.equal(prompts.length,0);
  page.selectCompany({name:'示例内容有限公司',creditCode:'100000000000000001'});
  await page.queryCompany();
  assert.equal(calls.length,1);
  assert.match(prompts.at(-1).title,/410/);
  assert.match(prompts.at(-1).message,/账号套餐/);
  accepted=true;
  await page.queryCompany();
  assert.equal(calls.length,2);
  assert.deepEqual(calls[1].payload,{scene:'search',keyword:'示例内容有限公司',expectedSource:'local',confirmed:true});
  page.scene='verify';
  await page.queryCompany();
  assert.equal(calls.length,3);
  assert.equal(calls[2].payload.creditCode,'100000000000000001');
  assert.equal(calls[2].payload.scene,'verify');
  assert.doesNotMatch(JSON.stringify(calls),/品牌简称/);
});
