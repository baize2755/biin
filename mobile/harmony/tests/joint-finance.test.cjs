const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require(path.join(path.dirname(process.env.TSC_PATH), 'typescript.js'));
const out = process.env.CORE_BUILD_DIR;
const model = require(path.join(out, 'JointFinance.js'));
const me = '120001', partner = '120002';
const bank = {name:'合成工作室',bank:'合成银行',account:'00000001'};
const balance = {code:partner,bps:1100,advancedCents:1800000,shareCents:495000,dueCents:0,receiveCents:1305000,pendingCents:0};
const own = {code:me,bps:8900,dueCents:1305000,receiveCents:0,pendingCents:0,expectedProfitCents:250000};
const book = {id:'p',kind:'partnership',owner:me,version:1,status:'active',my:own,balances:[own,balance],
  bank,delegates:[],lines:[],transfers:[],postings:[]};
const member = {...book,my:balance,balances:[balance]};
const draft = {kind:'call',stage:'prepay',amount:'200000',ref:'test',supplier:'合成供应商',reason:'预约场地',
  evidence:'脱敏合同',title:'制作预付',invoice:'received',invoiceTitle:'实际采购方',tax:'300'};
const source = f=>fs.readFileSync(path.join(__dirname,'../entry/src/main',f),'utf8');

test('合伙授权、包干与限额实报分开，生成说明不传账户、发票抬头、凭证及采购方',()=>{
  assert.equal(model.canFinanceCall(member),false);
  assert.equal(model.canFinanceClaim(member),true);
  assert.equal(model.canFinanceCall({...member,delegates:[partner]}),true);
  assert.equal(model.canFinanceCall({...member,delegates:[partner],bank:null}),false);
  assert.equal(model.canFinanceClaim({...member,kind:'order'}),false);
  assert.equal(model.canFinanceClaim({...member,kind:'order',limitCents:1}),true);
  assert.equal(model.canFinanceClaim({...book,kind:'order',limitCents:10}),false);
  assert.throws(()=>model.financeSettings(member,bank,[]));
  assert.equal(model.financeSettings(book,bank,[]).bank.account,'00000001');
  assert.throws(()=>model.expenseRequest(member,draft,{}));
  const packet=model.expenseRequest(book,draft,{name:'proof.pdf',content:'PRIVATE'});
  assert.equal(packet.amountCents,20000000);
  assert.equal(packet.taxCents,30000);
  assert.deepEqual(model.explainRequest('p',packet),{action:'explain',id:'p',title:'制作预付',reason:'预约场地',
    kind:'call',stage:'prepay',amountCents:20000000});
  assert.throws(()=>model.expenseRequest(book,{...draft,invoiceTitle:''},{}));
  assert.throws(()=>model.expenseRequest(book,{...draft,tax:'210000'},{}));
  assert.throws(()=>model.financeFileName('../test.pdf'));
  assert.throws(()=>model.financeFileName('proof.pdf.exe'));
  assert.equal(model.financeFileName('核对材料.pdf'),'核对材料.pdf');
});

test('垫付抵扣后净额按对手方确认，支持分次汇款与待核实阻断',()=>{
  assert.deepEqual(model.financeBooks({code:me,books:[book]}),[book]);
  assert.throws(()=>model.financeBooks({code:partner,books:[book]}));
  assert.throws(()=>model.financeBooks({code:partner,books:[{...member,balances:[balance,own]}]}));
  assert.deepEqual(model.transferRequest(book,partner,'UT-1'),{action:'pay',code:partner,amountCents:1305000,ref:'UT-1'});
  assert.equal(model.transferRequest(book,partner,'UT-2','10000.05').amountCents,1000005);
  assert.throws(()=>model.transferRequest(book,partner,'UT-3','13050.01'));
  assert.throws(()=>model.transferRequest(book,partner,'UT-4','0'));
  assert.equal(model.payableRows(member).length,0);
  const row={...balance,dueCents:110000,receiveCents:0};
  const owing={...member,my:row,balances:[row]};
  assert.deepEqual(model.transferRequest(owing,partner,'UT-5'),{action:'pay',code:me,ref:'UT-5',amountCents:110000});
  assert.equal(model.payableRows({...owing,transfers:[{state:'pending',from:partner,to:me}]}).length,0);
  assert.throws(()=>model.postingRequest({id:'a',state:'check'},{contactId:'c',date:'2026-12-21'}));
  assert.equal(model.postingRequest({id:'a',state:'ready'},{contactId:'c',date:'2026-12-21',entryId:'e'}).entryId,'e');
});

test('资金页在项目概览前部，并从协作单、合伙与总览原生进入',()=>{
  assert.ok(JSON.parse(source('resources/base/profile/main_pages.json')).src.includes('pages/JointFinance'));
  const page=source('ets/pages/JointFinance.ets');
  assert.doesNotMatch(page,/console\.|Web\(|\brouter\.back\(|\bgetContext\(|^\s*(?:private\s+)?(?:create|id|toolbar)\s*[:(]/m);
  assert.match(source('ets/pages/Index.ets'),/FinanceSummary\(\{ projectId: this.detailId \}\)[\s\S]*?ProjectPosition\(/);
  for(const id of ['OpcNetwork','Partnerships']) assert.match(source('ets/pages/'+id+'.ets'),/FinanceSummary\(\{ bookId:/);
  assert.deepEqual(require(path.join(out,'Partnership.js')).payoutPreview('100',{financeOpen:true,shares:[own]}),[]);
  const home=require(path.join(out,'WorkspaceHome.js'));
  assert.equal(home.workspaceTodos([],{}, {connected:true,me:own,financeTasks:[{id:'p',title:'片场',label:'待审批'}]}, {})[0].destination,'jointFinance');
});

test('原生控制器重试使用同一个申请编号与模型说明，锁屏后迟到的响应不得回填', async()=>{
  const code=source('ets/pages/JointFinance.ets').split('  @Builder')[0]
    .replace(/^[ \t]*(?:@\w+(?:\([^\n]*?\))?\s*)+/gm,'')
    .replace('struct JointFinance','export class JointFinance')+'\n}';
  const compiled=ts.transpileModule(code,{reportDiagnostics:true,compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}});
  assert.deepEqual(compiled.diagnostics,[]);
  const app={scope:'test',snapshot:{records:[]},client:{}};
  const mod={exports:{}};
  let seq=0;
  const dep=name=>{
    if(name==='@kit.ArkTS')return {util:{generateRandomUUID:()=> 'test-id-'+(++seq)}};
    if(name==='../services/AppController')return {appController:app};
    if(name.startsWith('../core/'))return require(path.join(out,path.basename(name)+'.js'));
    return {};
  };
  new Function('require','exports','Scroller','Edge',compiled.outputText)(dep,mod.exports,class{scrollEdge(){}},{Top:0});
  const page=new mod.exports.JointFinance();
  page.scope=app.scope;page.locked=false;page.visible=true;page.confirm=async()=>true;page.book=book;
  const actions=[];
  app.client.workspacePost=async(url,body)=>{
    actions.push(body);
    if(body.action==='explain')return {source:'模板',explanation:'预约场地'};
    if(actions.length===2)throw new Error('模拟连接中断');
    return {code:me,books:[book]};
  };
  await page.send(model.expenseRequest(book,draft,{}),'提交','');
  assert.equal(page.failed,true);
  await page.send(model.expenseRequest(book,draft,{}),'提交','');
  assert.deepEqual(actions.map(x=>x.action),['explain','submit','submit']);
  assert.deepEqual(actions[1],actions[2]);
  assert.equal(page.failed,false);
  let finish;
  app.client.workspacePost=()=>new Promise(resolve=>{finish=resolve});
  const loading=page.load();
  page.locked=true;page.lockChanged();
  finish({code:me,books:[book]});
  await loading;
  assert.deepEqual(page.book,{});
  assert.deepEqual(page.books,[]);
});

test('资金组件采用现有深浅色资源，手机与大字使用可换行金额',()=>{
  const code=['pages/JointFinance.ets','components/FinanceSummary.ets'].map(name=>source('ets/'+name)).join('\n');
  assert.doesNotMatch(code,/#[0-9a-f]{6}/i);
  assert.match(code,/wordBreak\(WordBreak.BREAK_ALL\)/);
  const names=new Set(Array.from(code.matchAll(/app\.color\.(\w+)/g),m=>m[1]));
  assert.ok(names.size>4);
  for(const palette of ['base','dark']){
    const colors=JSON.parse(source('resources/'+palette+'/element/color.json')).color;
    for(const name of names)assert.ok(colors.some(c=>c.name===name),palette+' 缺少 '+name);
  }
});
