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
