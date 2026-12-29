const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require(path.join(path.dirname(process.env.TSC_PATH), 'typescript.js'));
const core = require(path.join(process.env.CORE_BUILD_DIR, 'EnterpriseChecks.js'));
const source = fs.readFileSync(path.join(__dirname, '../entry/src/main/ets/pages/EnterpriseChecks.ets'), 'utf8');
const asOf = '2026-08-01T07:00:00.000Z';
const company = {id:'contact-1', name:'合成企业有限公司'};
const evidence = {
  scene:'report', asOf, summary:'请核实登记状态', insured:'0 人', taxRisk:'未提供',
  sections:[{title:'被执行人', fields:[{label:'总条数',value:'15 条'}],
    records:[[{label:'案号',value:'示例 01'},{label:'金额',value:0}],[{label:'案号',value:'示例 02'}]]},
    {title:'纳税信用',fields:[{label:'年度',value:''}]}]
};
const query = {...evidence, reportId:'query-1', matches:[company]};
const history = {id:'saved-1',name:company.name,asOf,generatedAt:'2026-08-05T08:00:00.000Z'};
const report = {...history,contactId:company.id,evidence,
  analysis:{overview:'合成简报',focus:['核实执行记录'],steps:['核实登记资料']}};

async function pageFixture(owner=true, existing=false, services=null) {
  const head = source.split('  @Builder')[0].replace(/^[ \t]*(?:@\w+(?:\([^\n]*?\))?\s*)+/gm,'')
    .replace('struct EnterpriseChecks','export class EnterpriseChecks')+'\n}';
  const logic = ts.transpileModule(head, {reportDiagnostics:true,compilerOptions:{
    target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS
  }});
  assert.deepEqual(logic.diagnostics, []);
  const calls = [], prompts = [];
  const app = {scope:'fixture',client:{session:{isWorkspaceOwner:owner},
    async workspacePost(route, args) {
      calls.push(args);
      if (route === core.SERVICES_API) return services ? services(args) :
        {qcc:{configured:true,source:'local'}, doubao:{configured:true,source:'hub'}};
      assert.equal(route, core.COMPANY_API);
      if (args.action === 'history') return {items:existing ? [history] : []};
      if (args.action) return {report};
      return query;
    }
  }};
  const inject = key => key === '../services/AppController' ? {appController:app} :
    require(path.join(process.env.CORE_BUILD_DIR, path.basename(key) + '.js'));
  const api = {};
  vm.runInThisContext('(function(exports,require,$r){'+logic.outputText+'})')(api,inject,x=>x);
  const page = new api.EnterpriseChecks();
  let allow = false;
  page.locked = false;
  page.getUIContext = () => ({
    getRouter:() => ({ getParams:()=>services ? {scene:'settings'} : {scene:'report',contactId:company.id,keyword:company.name} }),
    getPromptAction:() => ({showDialog:async options=>{prompts.push(options); return {index:allow ? 1 : 0};}})
  });
  page.aboutToAppear();
  await new Promise(resolve=>setImmediate(resolve));
  return {page, app, calls, prompts, accept:value=>{allow=value;}};
}

test('司法明细不串行，零值、未提供、总数与返回明细数分别呈现', () => {
  const [legal,tax] = core.enterpriseSections(evidence);
  assert.equal(legal.title, '被执行人');
  assert.equal(legal.records[0][0].value, '示例 01');
  assert.equal(legal.records[0][1].value, '0');
  assert.equal(legal.records[1][0].value, '示例 02');
  assert.equal(tax.fields[0].value, '未提供');
  assert.equal(core.sectionSummary(legal), '共 15 条  ·  可查看 2 条明细');
  assert.deepEqual(core.enterpriseSections({sections:[null,{title:'',fields:[]}]}), []);
  assert.match(core.enterpriseAge(asOf, Date.parse(history.generatedAt)), /距查询 4 天.*合作前建议更新/);
  assert.match(core.enterpriseAge('bad'), /待核对/);
  assert.match(source,/\.fontSize\(12\)\.lineHeight\(20\)/);
});

test('按服务端匹配归档，重名、模糊候选和其他往来方的报告均不得误存误读', () => {
  const duplicate = {...query,matches:[company,{...company,id:'another'}]};
  assert.deepEqual(core.reportRecipient(duplicate,''), {});
  assert.deepEqual(core.reportRecipient(duplicate,company.id),company);
  assert.deepEqual(core.reportRecipient(query,'other'), {});
  assert.deepEqual(core.reportRecipient({...query,scene:'fuzzy'},company.id), {});
  assert.throws(()=>core.checkedEnterpriseReport({report},'other'));
  assert.throws(()=>core.checkedEnterpriseReport({report},company.id,'other'));
  assert.throws(()=>core.checkedEnterpriseReport({report:{...report,evidence:null}},company.id));
});

test('往来方详情只读服务状态和历史，重开已存报告不触发外查或分析', async () => {
  const {page,calls,prompts} = await pageFixture(true, true);
  assert.deepEqual(calls,[{action:'history',contactId:company.id},{action:'read',contactId:company.id,id:history.id}]);
  assert.equal(page.saved[0].id,history.id);
  assert.equal(page.archived.evidence.sections[1].title,'纳税信用');
  assert.equal(page.onBackPress(),true);
  assert.deepEqual(page.archived,{});
  assert.equal(prompts.length,0);
  assert.equal(calls.length,3);
  assert.equal(calls[2].action, 'status');
  assert.deepEqual((await pageFixture(false)).calls,[]);
});

test('查询前确认，核对生成提示后仅点一次，发送凭据与往来方标识，不重复提交', async () => {
  const {page,calls,prompts,accept} = await pageFixture();
  await page.queryCompany();
  assert.equal(calls.length,2);
  accept(true);
  await page.queryCompany();
  assert.equal(calls[2].scene,'report');
  assert.equal(calls[2].confirmed,true);
  assert.equal(calls.length,3);
  assert.match(source,/Text\(this\.analysisNotice\(\)\)[\s\S]*Button\('生成并保存报告'\)/);
  assert.match(page.analysisNotice(), /经柏应中台.*脱敏资料.*可能收费/);
  page.serviceInfo.billing = {rates:{doubao:0, risk:180, fuzzy:5}, paidAccess:true};
  assert.match(page.analysisNotice(), /免费，不扣服务点/);
  assert.doesNotMatch(page.analysisNotice(), /可能收费/);
  assert.equal(page.hubCharge('report'),'180 点 / 次');
  assert.equal(page.hubCharge('fuzzy'),'5 点 / 页');
  page.serviceInfo.billing.rates.doubao = 10;
  assert.match(page.analysisNotice(), /10 点/);
  page.serviceInfo.billing.free = true;
  assert.match(page.analysisNotice(),/免费/);
  page.serviceInfo.billing.rates.doubao = null;
  assert.match(page.analysisNotice(),/暂不可用/);
  delete page.serviceInfo.billing;
  await Promise.all([page.generateAnalysis(), page.generateAnalysis()]);
  assert.equal(prompts.length,2);
  assert.deepEqual(calls[3],{action:'generate',contactId:company.id,reportId:query.reportId,expectedAiSource:'hub',confirmed:true});
  assert.equal(calls.length,4);
  assert.equal(page.archived.analysis.overview,'合成简报');
  assert.equal(page.saved.length,1);
  assert.equal(page.closeReport(),true);
  await page.generateAnalysis();
  assert.equal(calls.length,4);
});

test('无法确认保存结果时禁止自动重试，锁屏丢弃已读和迟到的核查资料', async () => {
  const {page,app,accept} = await pageFixture();
  page.report = query;
  accept(true);
  let posts = 0;
  app.client.workspacePost = async()=>{posts++;throw Error('fixture-private');};
  await page.generateAnalysis();
  await page.generateAnalysis();
  assert.equal(posts,1);
  assert.match(page.feedback,/先到往来方/);
  assert.doesNotMatch(page.feedback,/fixture-private/);
  let finish;
  app.client.workspacePost = ()=>new Promise(resolve=>{finish=resolve;});
  const pending = page.readReports(history.id);
  page.locked = true;
  page.privacyChanged();
  finish({report});
  await pending;
  assert.deepEqual(page.saved,[]);
  assert.deepEqual(page.report,{});
  assert.deepEqual(page.archived,{});
  assert.equal(page.contactId,'');
});

const hub = {qcc:{source:'hub',configured:false}, doubao:{source:'hub',configured:true}};
const grants = {qcc:4,usedQcc:1,doubao:3,usedDoubao:5,scenes:['report','risk']};

test('豆包来源不明、未连接或当前中台额度不足时不请求生成，切换自有服务重新标明来源', async () => {
  const {page,calls} = await pageFixture();
  page.report=query;
  for (const status of [{}, {doubao:{source:'local',configured:false}}, {...hub,grants}]) {
    page.serviceInfo=status;
    await page.generateAnalysis();
    assert.equal(calls.length,2);
  }
  page.serviceInfo={doubao:{source:'local',configured:true}};
  assert.match(page.analysisNotice(),/自有豆包/);
  await page.generateAnalysis();
  assert.equal(calls[2].expectedAiSource,'local');
});

test('服务状态按实际来源显示，切换只在管理中明确确认，授权用量和自有凭据分别处理', async () => {
  const {page,calls,accept,prompts} = await pageFixture(true,false,()=>({...hub,grants}));
  assert.deepEqual(calls,[{action:'status'}]);
  assert.equal(page.managing,'');
  assert.deepEqual(page.overview('qcc'), {current:'中台授权',usage:'中台今日已用 1 次  ·  剩余 3 次',
    purposes:'综合调查报告、合作风险排查',canSwitch:false});
  assert.equal(page.overview('doubao').current,'中台授权');
  assert.match(page.overview('doubao').usage,/剩余 0 次/);
  await page.switchProvider('doubao');
  page.toggleManage('qcc');
  await page.switchProvider('qcc');
  assert.equal(prompts.length,0);
  page.toggleManage('doubao');
  await page.switchProvider('doubao');
  assert.equal(calls.length,1);
  accept(true);
  await page.switchProvider('doubao');
  assert.deepEqual(calls[1],{action:'source',provider:'doubao',source:'local',confirmed:true});
  assert.doesNotMatch(source,/尚无工作室凭据|查看网络授权与今日用量/);
});

test('读取授权失败保留工作室状态，手动刷新后展示中台额度，不自动更改来源', async () => {
  const local = {qcc:{source:'local',configured:true},doubao:{source:'local',configured:false}};
  let available = false;
  const {page,calls} = await pageFixture(true,false,body=>{
    if (body.action === 'status') return local;
    if (available) return {...local,grants};
    throw Error('offline');
  });
  assert.deepEqual(calls,[{action:'status'},{action:'grants'}]);
  assert.equal(page.overview('qcc').current,'自有服务');
  assert.equal(page.overview('doubao').current,'未连接');
  assert.equal(page.overview('qcc').canSwitch,false);
  assert.ok(page.grantNote);
  available = true;
  await page.restore();
  assert.equal(page.overview('qcc').canSwitch,true);
  assert.equal(page.grantNote,'');
  assert.deepEqual(calls.map(b=>b.action), ['status','grants','status','grants']);
});


test('优先显示有记录的分组，保留主动选择和资料缺失状态，不改变原始顺序', () => {
  const count = value => [{label:'总条数',value}];
  const rows = core.enterpriseSections({sections:[
    {title:'工商信息',fields:[]},{title:'失信被执行人',fields:count('0 条')},
    {title:'清算信息',fields:[...count('未提供'),{label:'清算资料',value:'已返回清算组资料'}]},
    {title:'欠税公告',fields:count('未提供')},evidence.sections[0]]});
  assert.deepEqual(core.sectionCategories(rows),['法律','经营','税务','企业资料']);
  assert.equal(core.activeCategory(rows,''),'法律');
  assert.equal(core.activeCategory(rows.slice(0,-1),''),'经营');
  assert.equal(core.activeCategory(rows,'税务'),'税务');
  assert.deepEqual(core.categoryRows(rows,'').map(r=>r.title),['被执行人','失信被执行人']);
  assert.equal(rows[1].title,'失信被执行人');
  assert.equal(core.sectionSummary(rows[2]),'已返回清算组资料');
  assert.equal(core.sectionSummary(rows[3]),'未提供总数');
  assert.equal(core.activeCategory([],''),'');
});

test('2006 经过工作台查询和 JSON 传输，三个分类直接读到案号、决定机关、欠税明细，切换不重新计费', async () => {
  const {queryQcc} = await import('../../../lib/qcc.mjs');
  const {companyInput, companyQueries} = await import('../../../lib/company-queries.mjs');
  const data = { Name:company.name, InsuredCount:39,
    ZhiXing:{TotalCount:12, DataList:[{CaseNo:'演示案号',ExecuteCourt:'演示法院',BiaoDi:'123.40'}]},
    Exception:{TotalCount:1, DataList:[{AddOffice:'演示决定机关',AddReason:'演示原因'}]},
    TaxOweNotice:{TotalCount:'1',DataList:[{DataType:2,OweAmount:'98.70',PublishOffice:'演示公告机关'}]}
  };
  let upstream = 0;
  const lookup = companyQueries(input => queryQcc(input, async url => {
    upstream++;
    assert.equal(new URL(url).pathname,'/RiskControl/Scan');
    return Response.json({Status:'200',Result:{VerifyResult:1,Data:data}});
  }));
  const {app,page,calls,accept} = await pageFixture();
  const original = app.client.workspacePost;
  app.client.workspacePost = async (route, args) => {
    if (route !== core.COMPANY_API || args.action) return original(route,args);
    calls.push(args);
    const result = await lookup({scope:'fixture', input:companyInput(args),
      credentials:{key:'synthetic-app',secret:'synthetic-secret'}});
    return JSON.parse(JSON.stringify(result));
  };
  page.contactId = '';
  page.chooseScene('risk');
  page.keyword = company.name;
  accept(true);
  await page.queryCompany();
  assert.equal(page.feedback,'');
  assert.equal(page.report.scene,'risk');
  assert.equal(page.selectedCategory,'法律');
  assert.equal(page.expanded,'被执行人');
  const rows = core.enterpriseSections(page.report);
  const groups = core.riskGroups(rows);
  assert.deepEqual(groups.map(group=>group.name),['法律','经营','税务']);
  assert.deepEqual(groups.map(group=>group.sections.length),[6,8,5]);
  assert.match(groups[0].hint,/部分明细/);
  assert.match(groups[0].hint,/另有 5 项未提供/);
  assert.ok(core.profileRows(rows).every(row=>!groups.some(g=>g.sections.includes(row))));
  const before = calls.length;
  for (const [index,title,value] of [[0,'被执行人','演示案号'],[1,'经营异常','演示决定机关'],[2,'欠税公告','98.70']]) {
    const group = groups[index];
    page.selectRisk(group);
    assert.equal(page.selectedCategory,group.name);
    assert.equal(page.expanded,title);
    assert.equal(group.status,'1 条明细');
    assert.equal(group.sections[0].title,title);
    assert.ok(group.sections[0].records[0].some(field=>field.value===value));
  }
  assert.equal(calls.length,before);
  assert.equal(upstream,1);
  page.locked = true;
  page.privacyChanged();
  assert.deepEqual([page.selectedCategory,page.expanded,page.report],['','',{}]);
});

test('区分未附分项、缺失、统计值、零条、汇总、矛盾和纳税信用，不把汇总或参保人数当成风险明细', () => {
  const groups = sections => core.riskGroups(core.enterpriseSections({sections,insured:'52 人'}));
  const item = (title,value) => ({title,fields:[{label:'总条数',value}]});
  const absent = groups([{title:'工商信息'}, {title:'纳税信用',records:[[{label:'等级',value:'A'}]]}]);
  assert.deepEqual(absent.map(g=>g.status),['未提供','未提供','未提供']);
  assert.match(absent[0].hint,/未附法律风险分项/);
  assert.equal(absent[2].sections[0].title,'纳税信用');
  const all = groups([item('被执行人','未提供'),item('行政处罚','7 条'),item('税务催缴',0)]);
  assert.deepEqual(all.map(g=>g.status),['未提供','仅有统计','部分返回']);
  assert.equal(core.initialRisk(all).name,'经营');
  assert.match(all[0].hint,/均未提供/);
  assert.match(all[1].hint,/未附逐条明细/);
  assert.match(all[2].hint,/1 项返回 0 条/);
  const tax = ['欠税公告','税收违法','税务非正常户','税务催缴','税务催报'].map(t=>item(t,'0 条'));
  assert.equal(groups(tax)[2].status,'0 条');
  const inconsistent = groups([{...item('被执行人',0),records:[[{label:'案号',value:'模拟'}]]},
    {title:'清算信息',fields:[{label:'清算资料',value:'已返回清算组资料'}]},
    {title:'欠税公告',fields:[{label:'累计新发生欠税',value:'0.13 万元'}]}]);
  assert.match(inconsistent[0].hint,/不符/);
  assert.match(core.sectionSummary(inconsistent[0].sections[0]),/^统计待核对/);
  assert.equal(core.riskEvidence({sections:[item('被执行人',1)]}),true);
  assert.equal(core.riskEvidence({sections:[item('纳税信用','A')]}),false);
  assert.equal(core.riskEvidence({summary:'原资料仅有摘要'}),false);
  assert.deepEqual(inconsistent.map(g=>g.status),['1 条明细','有资料','有资料']);
  const partial = groups([item('被执行人','10 条'),{title:'税务非正常户',records:[[{label:'列入机关',value:'合成机关'}]]}]);
  assert.equal(core.initialRisk(partial).first,'税务非正常户');
  assert.equal(core.riskEvidence({scene:'identity'}),false);
  assert.equal(core.riskEvidence({scene:'verify'}),false);
});

test('已保存的综合调查与当次风险结果共用分项，优先展开首份有明细的记录，不需生成新报告', async () => {
  const {page,calls} = await pageFixture(true,true);
  assert.deepEqual([page.selectedCategory,page.expanded],['法律','被执行人']);
  assert.equal(calls.length,2);
  assert.equal(core.riskEvidence(page.archived.evidence),true);
  assert.match(source,/this\.sourceSections\(objectRecord\(this\.archived\['evidence'\]\)\)/);
  assert.match(source,/this\.sourceSections\(this\.report\)/);
  assert.match(source,/this\.riskPanel\(riskGroups\(rows\)[\s\S]*this\.evidenceSummary\(data\)/);
});
