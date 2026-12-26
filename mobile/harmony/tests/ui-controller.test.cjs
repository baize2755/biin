// Executes only page controller methods after removing declarative UI builders.
// This is not an ArkTS compiler, renderer, or substitute for a real-device test.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const out=process.env.CORE_BUILD_DIR||path.join(root,'.test-build');
const ts=require(path.join(path.dirname(process.env.TSC_PATH),'typescript.js'));
const core=require(path.join(out,'LedgerCore.js'));

function endOfBody(source,start){
 let depth=0,quote='',lineComment=false,blockComment=false;
 for(let i=start;i<source.length;i++){
  const c=source[i],n=source[i+1];
  if(lineComment){if(c==='\n')lineComment=false;continue;}
  if(blockComment){if(c==='*'&&n==='/'){blockComment=false;i++;}continue;}
  if(quote){if(c==='\\'){i++;continue;}if(c===quote)quote='';continue;}
  if(c==='/'&&n==='/'){lineComment=true;i++;continue;}
  if(c==='/'&&n==='*'){blockComment=true;i++;continue;}
  if(c==='"'||c==="'"||c==='`'){quote=c;continue;}
  if(c==='{')depth++;
  if(c==='}'&&--depth===0)return i+1;
 }
 throw new Error('Unclosed UI builder');
}
function controllerSource(){
 let source=fs.readFileSync(path.join(root,'entry/src/main/ets/pages/Index.ets'),'utf8');
 const positions=[...source.matchAll(/@Builder\b/g)].map(m=>m.index);
 const build=source.match(/\n  build\(\)\s*\{/);assert.ok(build);positions.push(build.index);
 for(const position of positions.sort((a,b)=>b-a)){
  const brace=source.indexOf('{',position);const end=endOfBody(source,brace);
  source=source.slice(0,position)+source.slice(end);
 }
 source=source.replace(/^[ \t]*(?:@\w+(?:\([^\n]*?\))?\s*)+/gm,'').replace('struct Index','export class Index');
 const result=ts.transpileModule(source,{fileName:'IndexController.ts',reportDiagnostics:true,compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}});
 const errors=(result.diagnostics||[]).filter(d=>d.category===ts.DiagnosticCategory.Error);
 assert.equal(errors.length,0,errors.map(d=>ts.flattenDiagnosticMessageText(d.messageText,'\n')).join('\n'));
 return result.outputText;
}
class FakePathStack {constructor(){this.names=[];}getAllPathName(){return this.names.slice();}pushPathByName(name){this.names.push(name);}clear(){this.names=[];}}
class FakeScroller {scrollEdge(){}}
const compiledController=controllerSource();
const accountPermissions=['finance.read','finance.write','project.read','accounts.manage','settings.manage','procurement.approve'];
function harness({offline=false,permissions=accountPermissions,roles=['admin'],isWorkspaceOwner=false,workspaceGet=async()=>({})}={}){
 const saved=[],pending=[],routes=[],reads=[],dateDialogs=[],prompts=[];const services={},storage=new Map();
 const records=[{id:'c1',kind:'contact',name:'测试供应商',role:'供应商',taxId:'TAX-1'},{id:'p1',kind:'project',name:'拍摄',code:'P1',contract:'1060',budget:'500',rate:6,status:'制作中'}];
 const views=new (require(path.join(process.env.CORE_BUILD_DIR,'SessionViews.js')).SessionViews)();
 views.reset('scope-1');
 const app={scope:'scope-1',sessionViews:views,policy:{biometric:false},snapshot:{records,revision:1,fetchedAt:1},
  client:{session:{username:'测试账号',permissionKey:JSON.stringify([roles,permissions]),isWorkspaceOwner},
   async workspaceGet(route){reads.push(route);return workspaceGet(route);}},
  lock(){app.scope='';},store:{async list(){return pending;}},async save(record,base){saved.push({record,base});if(offline)pending.push({id:record.id,scope:app.scope,state:'pending',recordJSON:JSON.stringify(record),baseJSON:base});else app.snapshot.records.push(record);return offline?'已存本机草稿':'已保存';}};
 const modules={
  '@kit.ArkUI':{router:{pushUrl(value){routes.push(value);return Promise.resolve();}},uiMaterial:{ImmersiveMaterial:class{constructor(options){this.options=options;}},ImmersiveStyle:{ULTRA_THIN:0}}},'@kit.ArkTS':{util:{generateRandomUUID:()=> 'test-generated-id'}},
  '../services/HomePreferences':{amountPreferenceKey:(host,id)=>host+'|'+id},
  '../services/AppController':{appController:app},'../services/HarmonyServices':services,'../core/EntryLabels':{TYPE_TITLES:{}}
 };
 app.client.origin='https://one.example.test';
 app.client.session.accountId='self';
 app.vault={async read(key){return storage.get(key)||'';},async write(key,value){storage.set(key,value);}};
 const module={exports:{}};
 const requireModule=id=>{
  if(Object.hasOwn(modules,id))return modules[id];
  if(id.startsWith('../core/'))return require(path.join(out,path.basename(id)+'.js'));
  throw new Error('Unexpected page dependency '+id);
 };
 const appStorage={get:key=>storage.get(key),setOrCreate:(key,value)=>storage.set(key,value)};
 const run=vm.runInThisContext('(function(exports,require,module,DatePickerMode,FontWeight,$r,getContext,NavPathStack,Scroller,Edge,AppStorage){\n'+compiledController+'\n})');run(module.exports,requireModule,module,{DATE:0,YEAR_AND_MONTH:1},{Medium:500},name=>name,()=>({}),FakePathStack,FakeScroller,{Top:0},appStorage);
 const page=new module.exports.Index();page.locked=false;page.visible=true;page.ready=true;page.records=records.slice();
 page.permissions=permissions.slice();page.accountRoles=roles.slice();
 page.getUIContext=()=>({showDatePickerDialog(options){dateDialogs.push(options);},getPromptAction:()=>({async showDialog(options){prompts.push(options);return{index:1};}})});
 return{page,app,saved,pending,routes,reads,dateDialogs,prompts,storage,services};
}

test('首页按权限读取经营和商务，协作优先并打开原生委托与线索',async()=>{
 const month='2026-12';
 const reads={
  ['/ledger/api/mobile/overview?month='+month]:{month,metrics:{receivable:5300,revenue:30000,grossProfit:30000,bank:26500},
   items:[{id:'finance',kind:'receivable',title:'拍摄',target:'p1',detail:'应收余额'},
    {id:'closing',kind:'issue',title:'合成核对提醒',detail:'月结核对 · 2026-12'}]},
  '/ledger/api/crm':{leads:[{id:'lead1',status:'open',title:'合成线索',followUpDate:'2026-12-03'}],opportunities:[]},
  '/ledger/api/opc/partners':{connected:true,me:{code:'100145'},
   orders:[{id:'order1',from:'100921',to:'100145',status:'invited',title:'合成委托',due:'2026-12-24',version:2}]}
 };
 const h=harness({permissions:[...accountPermissions,'sales.read'],workspaceGet:async route=>reads[route]});
 h.page.homeMonth=month;
 await h.page.refreshHome(true);
 assert.deepEqual(h.reads.slice().sort(),Object.keys(reads).sort());
 assert.equal(h.page.homeMetric('receivable'),'¥ 53.00');
 const todos=h.page.homeTodos();
 assert.deepEqual(todos.map(row=>row.category),['协作','商务','财务','财务']);
 h.page.openTodo(todos[0]);
 h.page.openTodo(todos[1]);
 h.page.openTodo(todos[3]);
 assert.deepEqual(h.routes.map(route=>route.url),['pages/OpcNetwork','pages/Leads']);
 assert.equal(h.routes[0].params.orderId,'order1');
 assert.equal(h.routes[1].params.leadId,'lead1');
 assert.equal(h.prompts[0].message,'合成核对提醒');

 const restricted=harness({permissions:['project.read'],roles:['contractor']});
 await restricted.page.refreshHome(true);
 assert.deepEqual(restricted.reads,[]);
 assert.deepEqual(restricted.page.todoFilters(),['全部','项目']);
});

test('切换账号后丢弃未结束的首页经营请求',async()=>{
 let finish;
 const waiting=new Promise(resolve=>{finish=resolve;});
 const h=harness({permissions:['finance.read'],roles:['finance'],workspaceGet:()=>waiting});
 h.page.homeMonth='2026-12';
 const refresh=h.page.refreshHome(true);
 h.app.scope='different-workspace-or-account';
 finish({month:'2026-12',metrics:{receivable:5000},items:[{id:'old',kind:'receivable',title:'旧账号数据'}]});
 await refresh;
 assert.equal(h.page.homeMetric('receivable'),'—');
 assert.deepEqual(h.page.homeTodos(),[]);
});

const financeMonth='2026-12';
const financeRoute='/ledger/api/mobile/overview?month='+financeMonth;
function financeOverview() {
 return {month:financeMonth,metrics:{receivable:5300,revenue:30000,grossProfit:30000,bank:26500},
  items:[{id:'finance-test',kind:'receivable',title:'合成应收事项',target:'p1'}]};
}

async function savedFinanceHome() {
 let raw='';
 const previous=harness({permissions:['finance.read'],roles:['finance'],workspaceGet:async()=>financeOverview()});
 previous.app.sessionViews.attach(previous.app.scope,'',json=>{raw=json;});
 previous.page.homeMonth=financeMonth;
 await previous.page.refreshHome(true);
 assert.equal(previous.page.homeTodoTitle(),'待处理 1');
 assert.ok(raw);
 assert.doesNotMatch(raw,/finance-test|合成应收事项/);
 previous.app.sessionViews.reset('');
 return raw;
}

test('隔天重新启动后先展示同月经营金额，待办等待在线结果，随后更新金额',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-24T12:00:00+08:00')});
 const raw=await savedFinanceHome();
 t.mock.timers.tick(24*60*60*1000);
 let finish,updated='';
 const waiting=new Promise(resolve=>{finish=resolve;});
 const h=harness({permissions:['finance.read'],roles:['finance'],workspaceGet:()=>waiting});
 h.app.sessionViews.attach(h.app.scope,raw,json=>{updated=json;});
 h.page.homeMonth=financeMonth;
 const loading=h.page.refreshHome(true);
 assert.deepEqual(h.reads,[financeRoute]);
 assert.equal(h.page.homeFinanceState,'loading');
 assert.match(h.page.homeSourceNote('finance'),/显示上次结果/);
 assert.equal(h.page.homeMetric('bank'),'¥ 265.00');
 assert.deepEqual(h.page.homeTodos(),[]);
 assert.equal(h.page.homeTodoTitle(),'待处理');
 const live=financeOverview();
 live.metrics.bank=41200;
 live.items[0].id='new-todo';
 finish(live);
 await loading;
 assert.equal(h.page.homeFinanceState,'ready');
 assert.equal(h.page.homeSourceNote('finance'),'');
 assert.equal(h.page.homeMetric('bank'),'¥ 412.00');
 assert.deepEqual(h.page.homeTodos().map(row=>row.id),['new-todo']);
 assert.equal(JSON.parse(updated).entries.find(row=>row.key==='finance:'+financeMonth).value.metrics.bank,41200);
 assert.doesNotMatch(updated,/new-todo|合成应收事项/);
});

test('重启后不跨月显示经营金额，断网保留同月金额，权限被收回后清除旧结果',async()=>{
 let raw=await savedFinanceHome();
 let forbidden=false;
 const h=harness({permissions:['finance.read'],roles:['finance'],workspaceGet:async()=>{
  if(forbidden)throw new core.LedgerError('禁止访问',403);
  throw new core.LedgerError('网络断开');
 }});
 h.app.sessionViews.attach(h.app.scope,raw,json=>{raw=json;});
 h.page.homeMonth='2027-01';
 await h.page.refreshHome(true);
 assert.equal(h.page.homeMetric('bank'),'—');
 h.page.homeMonth=financeMonth;
 await h.page.refreshHome(true);
 assert.equal(h.page.homeFinanceState,'offline');
 assert.equal(h.page.homeMetric('bank'),'¥ 265.00');
 forbidden=true;
 await h.page.refreshHome(true);
 assert.equal(h.page.homeFinanceState,'forbidden');
 assert.equal(h.page.homeMetric('bank'),'—');
 assert.equal(h.app.sessionViews.read(h.app.scope,'finance:'+financeMonth),undefined);
 assert.deepEqual(JSON.parse(raw).entries,[]);
});

test('未接入协作网络仍可正常显示经营数据和待办',async()=>{
 const h=harness({workspaceGet:async route=>route===financeRoute?financeOverview():{connected:false,stale:true,orders:[]}});
 h.page.homeMonth=financeMonth;
 await h.page.refreshHome(true);
 assert.equal(h.page.homeNetworkState,'disconnected');
 assert.equal(h.page.homeFinanceState,'ready');
 assert.match(h.page.homeSourceNote('network'),/尚未加入/);
 assert.equal(h.page.homeSourceNote('finance'),'');
 assert.equal(h.page.homeMetric('bank'),'¥ 265.00');
 assert.equal(h.page.homeTodoTitle(),'待处理 1');
});

test('旧版权限网关返回 403 时经同权限描述接口识别版本，与账号权限不足区分',async()=>{
 for(const supported of [false,true]) {
  const h=harness({permissions:['finance.read'],roles:['finance'],workspaceGet:async route=>{
   if(route==='/ledger/api/mobile'&&supported)return {version:'3.5.0',projectLifecycle:true};
   throw new core.LedgerError('禁止访问',403);
  }});
  h.page.homeMonth=financeMonth;
  await h.page.refreshHome(true);
  assert.deepEqual(h.reads,[financeRoute,'/ledger/api/mobile']);
  assert.equal(h.page.homeFinanceState,supported?'unsupported':'forbidden');
  assert.match(h.page.homeSourceNote('finance'),supported?/云端版本及接口配置/:/当前账号没有/);
  assert.equal(h.page.homeTodoTitle(),'待处理');
  assert.equal(h.page.homeTodoIncomplete('项目'),false);
  assert.equal(h.page.homeMetric('receivable'),'—');
 }
});

test('分模块重试保留同月和其他模块的正常数据，数据缺失时不展示待办为零',async()=>{
 let response='ready';
 const h=harness({permissions:[...accountPermissions,'sales.read'],workspaceGet:async route=>{
  if(route==='/ledger/api/crm')return {leads:[{id:'lead-stays',title:'现场咨询',status:'open'}],opportunities:[]};
  if(route==='/ledger/api/opc/partners')return {connected:false,orders:[]};
  if(response==='ready')return financeOverview();
  if(response==='offline')throw new core.LedgerError('网络断开');
  return {...financeOverview(),metrics:{receivable:4}};
 }});
 h.page.homeMonth=financeMonth;
 await h.page.refreshHome(true);
 assert.equal(h.page.homeTodoTitle(),'待处理 2');
 h.reads.length=0;
 response='offline';
 await h.page.refreshHome(true,'finance');
 assert.deepEqual(h.reads,[financeRoute]);
 assert.equal(h.page.homeFinanceState,'offline');
 assert.equal(h.page.homeMetric('receivable'),'¥ 53.00');
 assert.equal(h.page.homeTodoTitle(),'待处理 · 已加载 2 项');
 assert.match(h.page.homeSourceNote('finance'),/显示上次结果/);
 h.page.homeMonth='2027-01';
 response='invalid';
 await h.page.refreshHome(true,'finance');
 assert.equal(h.page.homeFinanceState,'invalid');
 assert.equal(h.page.homeMetric('receivable'),'—');
 assert.deepEqual(h.page.homeTodos().map(row=>row.id),['lead-stays']);
 assert.match(h.page.homeSourceNote('finance'),/返回内容异常/);
 assert.doesNotMatch(h.page.homeSourceNote('finance'),/显示上次结果/);
});

test('登录失效清理首页缓存并拒收其它模块晚到结果',async()=>{
 let finish;
 const pending=new Promise(resolve=>{finish=resolve;});
 const h=harness({permissions:['finance.read','sales.read'],roles:['finance'],workspaceGet:route=>{
  if(route==='/ledger/api/crm')return pending;
  throw new core.LedgerError('已过期',401);
 }});
 const refresh=h.page.refreshHome(true);
 await new Promise(setImmediate);
 assert.equal(h.app.scope,'');
 finish({leads:[{id:'old-lead',title:'原账号线索',status:'open'}],opportunities:[]});
 await refresh;
 assert.deepEqual(h.page.homeTodos(),[]);
 assert.equal(h.page.homeLoading,false);
});

test('委托在当前工作台预填原生挂账，确认保存时写入委托关联',async()=>{
 for(const incoming of [true,false]){
  const h=harness();
  h.storage.set('opcEntrySeed',JSON.stringify({scope:h.app.scope,id:'order-1',amountCents:12305,incoming,
   projectId:'p1',partnerName:'测试供应商',partnerCode:'100012',title:'合成拍摄'}));
  h.page.consumeOpcEntry();
  assert.equal(h.storage.get('opcEntrySeed'),'');
  assert.equal(h.page.editorVisible,true);
  assert.equal(h.page.formType,incoming?'sale_ar':'vendor_ap');
  assert.equal(h.page.formAmount,'123.05');
  assert.equal(h.page.formContact,'c1');
  assert.equal(h.page.formProject,'p1');
  assert.equal(h.saved.length,0);
  assert.deepEqual(h.routes,[]);
  h.page.formRate='6';
  await h.page.saveEditor();
  assert.equal(h.saved.length,1);
  assert.equal(h.saved[0].record.opcOrderId,'order-1');
 }
});

test('挂账入口丢弃其他工作台种子，同一委托已有流水时打开原记录',()=>{
 const h=harness();
 const seed={scope:'stale-scope',id:'order-1',amountCents:12305,incoming:false,
  projectId:'p1',partnerName:'测试供应商',partnerCode:'100012',title:'合成拍摄'};
 h.storage.set('opcEntrySeed',JSON.stringify(seed));
 h.page.consumeOpcEntry();
 assert.equal(h.storage.get('opcEntrySeed'),'');
 assert.equal(h.page.editorVisible,false);
 h.page.records.push({id:'linked-entry',kind:'entry',type:'vendor_ap',amount:'123.05',date:'2026-12-15',opcOrderId:seed.id});
 h.storage.set('opcEntrySeed',JSON.stringify({...seed,scope:h.app.scope}));
 h.page.consumeOpcEntry();
 assert.equal(h.page.detailId,'linked-entry');
 assert.equal(h.page.editorVisible,false);
 assert.equal(h.saved.length,0);
});

test('financial access separates reading from editing and blocks unauthorized receipt uploads',async()=>{
 const roles=[
  {permissions:['sales.read'],read:false,write:false},
  {permissions:['finance.write'],read:false,write:false},
  {permissions:['finance.read'],read:true,write:false},
  {permissions:['finance.read','finance.write'],read:true,write:true}
 ];
 for(const row of roles){
  const h=harness({permissions:row.permissions,roles:['member']});
  await h.page.reloadView();
  assert.equal(h.page.canReadFinance(),row.read);
  assert.equal(h.page.canWriteFinance(),row.write);
  h.page.openEditor('entry');
  assert.equal(h.page.editorVisible,row.write);
  let picks=0;
  h.services.chooseAttachment=async()=>{picks++;return undefined;};
  await h.page.startReceiptCapture();
  assert.equal(picks,row.write?1:0);
 }
});

test('AI task shortcut capability requires the authenticated owner and both financial and project access',()=>{
 assert.equal(harness({isWorkspaceOwner:true}).page.canUseAiTasks(),true);
 assert.equal(harness().page.canUseAiTasks(),false);
 for(const key of ['finance.write','project.read','procurement.approve']){
  const h=harness({permissions:accountPermissions.filter(permission=>permission!==key),isWorkspaceOwner:true});
  assert.equal(h.page.canUseAiTasks(),false);
 }
});

test('native project amounts display a real zero and full precision while keeping unknown values distinct',()=>{
 const h=harness();
 assert.equal(h.page.projectContractValue(undefined),'待核对');
 assert.equal(h.page.projectContractValue({totalCents:1000000000000}),'¥ 10,000,000,000.00');
 assert.equal(h.page.projectBudgetValue({}),'待核对');
 assert.equal(h.page.projectBudgetValue({budget:0}),'¥ 0.00');
});

test('all 45 existing entry types open the native editor instead of redirecting to an empty workbench',()=>{
 const h=harness();
 for(const type of core.ENTRY_TYPES){h.page.openEditor('entry',{id:'e1',kind:'entry',type:type.key,date:'2026-11-04',doc:'T1',amount:'1060',contactId:'c1',projectId:'p1'});assert.equal(h.page.editorVisible,true);assert.equal(h.page.formType,type.key);}
 assert.equal(h.routes.length,0);
});
test('a payment added from a business uses one cloud write with the original receipt and its link',async()=>{
 const h=harness();
 h.page.records.push({id:'receivable',kind:'entry',type:'sale_ar',rate:'6.00'});
 h.app.refresh=async()=>{};
 let created;
 h.app.client.businessLink=async(revision,link,record)=>{created={revision,link,record};};
 h.page.openBusinessEntry({id:'receivable',projectId:'p1',contactId:'c1',next:'receive_ar',remaining:70000},'receive_ar');
 assert.equal(h.page.formAmount,'700.00');assert.equal(h.page.formType,'receive_ar');
 await h.page.saveEditor();
 assert.equal(h.saved.length,0);
 assert.equal(created.revision,1);assert.equal(created.link.rootId,'receivable');assert.equal(created.link.entryId,created.record.id);
 assert.equal(created.record.projectId,'p1');assert.equal(created.record.amount,'700.00');
 assert.equal(h.page.editorVisible,false);
});
test('detailed native contact editing preserves existing metadata and all added fields',async()=>{
 const h=harness();const old={id:'c1',kind:'contact',name:'测试供应商',role:'供应商',taxId:'OLD',future:{version:2}};
 h.page.openEditor('contact',old);h.page.formTaxId='NEW';h.page.formBankAccount='0000123456';h.page.formMailAddress='邮寄地址';h.page.formContactPhone='0013800000000';
 await h.page.saveEditor();
 assert.equal(h.saved[0].record.taxId,'NEW');assert.equal(h.saved[0].record.bankAccount,'0000123456');assert.equal(h.saved[0].record.contactPhone,'0013800000000');assert.deepEqual(h.saved[0].record.future,{version:2});
});
test('switching from a gross amount to tax confirms the change and uses the invoice tax candidate',async()=>{
 const h=harness();h.page.openEditor('entry');h.page.formType='vendor_bank';
 h.page.applyRecognition({auto_fill_allowed:true,currency:'CNY',document_type:'invoice',amount:'1060',vat:'60',rate:'6',needs_review:[],warnings:[]});
 assert.equal(h.page.formAmount,'1060');await h.page.chooseType('deduct_vat');assert.equal(h.page.formAmount,'60');assert.equal(h.page.formType,'deduct_vat');
});
test('canceling the amount-meaning dialog retains the original scene and amount',async()=>{
 const h=harness();h.page.openEditor('entry');h.page.formType='vendor_bank';h.page.formAmount='1060';
 h.page.getUIContext=()=>({getPromptAction:()=>({async showDialog(){throw new Error('dismissed');}})});
 await h.page.chooseType('deduct_vat');assert.equal(h.page.formType,'vendor_bank');assert.equal(h.page.formAmount,'1060');
});
test('a new completion date cannot be saved until its posting effect is acknowledged',async()=>{
 const h=harness();h.page.openEditor('project',h.app.snapshot.records[1]);h.page.formCompletion='2026-11-04';
 await h.page.saveEditor();assert.equal(h.saved.length,0);assert.match(h.page.message,/结转/);
 h.page.completionConfirmed=true;await h.page.saveEditor();assert.equal(h.saved[0].record.completionDate,'2026-11-04');
});
test('quick contact creation keeps the entry form and selects a pending offline contact without posting an entry',async()=>{
 const h=harness({offline:true});h.page.openEditor('entry');h.page.formMemo='保留的业务摘要';h.page.formProject='p1';h.page.quickName='新的离线供应商';h.page.quickTaxId='001234';h.page.quickAccount='0000123456';
 await h.page.saveQuickContact();assert.equal(h.page.editorVisible,true);assert.equal(h.page.formMemo,'保留的业务摘要');assert.equal(h.page.formProject,'p1');assert.equal(h.page.formContact,'test-generated-id');assert.equal(h.saved.length,1);assert.equal(h.saved[0].record.kind,'contact');assert.equal(h.saved[0].record.bankAccount,'0000123456');
});
test('the UI preserves no-invoice evidence and the original conflict base when editing a local draft',async()=>{
 const h=harness();const original={id:'e1',kind:'entry',type:'pay_vendor',date:'2026-11-04',doc:'T1',amount:'1060',contactId:'c1',projectId:'p1',evidence:'无需发票',future:{retained:true}};
 const changed={...original,memo:'草稿修改'};h.page.drafts=[{id:'e1',state:'pending',baseJSON:JSON.stringify(original),recordJSON:JSON.stringify(changed)}];
 h.page.openEditor('entry',changed);await h.page.saveEditor();
 assert.equal(h.saved[0].record.evidence,'无需发票');assert.equal(h.saved[0].record.memo,'草稿修改');assert.equal(h.saved[0].base,JSON.stringify(original));assert.deepEqual(h.saved[0].record.future,{retained:true});
});

test('business date opens the native full-date picker and commits only after confirmation',()=>{
 const h=harness();h.page.openEditor('entry');h.page.formDate='2024-02-29';
 h.page.selectDate('entry');const dialog=h.dateDialogs[0];assert.equal(dialog.mode,0);assert.equal(dialog.showTime,false);
 assert.equal(dialog.selected.getFullYear(),2024);assert.equal(dialog.selected.getMonth(),1);assert.equal(dialog.selected.getDate(),29);
 assert.deepEqual(h.page.dirty,[]);assert.equal(h.page.formDate,'2024-02-29');
 dialog.onDateAccept(new Date(2026,10,4));assert.equal(h.page.formDate,'2026-11-04');assert.ok(h.page.dirty.includes('date'));
 dialog.onDidDisappear();assert.equal(h.page.datePickerOpen,false);
});
test('canceling the picker preserves the date, recognition priority and completion acknowledgement',()=>{
 const h=harness();h.page.openEditor('entry');h.page.formDate='2026-10-01';h.page.selectDate('entry');
 h.dateDialogs[0].onDidDisappear();assert.equal(h.page.formDate,'2026-10-01');assert.deepEqual(h.page.dirty,[]);
 h.page.openEditor('project',h.app.snapshot.records[1]);h.page.formCompletion='2026-10-02';h.page.completionConfirmed=true;h.page.selectDate('completion');
 h.dateDialogs[1].onDidDisappear();assert.equal(h.page.formCompletion,'2026-10-02');assert.equal(h.page.completionConfirmed,true);
});
test('completion picker requires acknowledgement again only when the selected date actually changes',()=>{
 const h=harness();h.page.openEditor('project',h.app.snapshot.records[1]);h.page.formCompletion='2026-11-04';h.page.completionConfirmed=true;
 h.page.selectDate('completion');h.dateDialogs[0].onDateAccept(new Date(2026,10,4));assert.equal(h.page.completionConfirmed,true);
 h.dateDialogs[0].onDateAccept(new Date(2026,10,5));assert.equal(h.page.formCompletion,'2026-11-05');assert.equal(h.page.completionConfirmed,false);
 h.page.clearDate('completion');assert.equal(h.page.formCompletion,'');
});
test('month picker exposes year and month only and clearing restores all months',()=>{
 const h=harness();h.page.entryMonthFilter='2026-09';h.page.limit=120;h.page.selectDate('month');const d=h.dateDialogs[0];
 assert.equal(d.mode,1);d.onDateAccept(new Date(2026,10,30));assert.equal(h.page.entryMonthFilter,'2026-11');assert.equal(h.page.limit,60);
 h.page.clearDate('month');assert.equal(h.page.entryMonthFilter,'');
});
for(const state of ['account','editor','locked','hidden']) test('late date result cannot modify a changed '+state+' context',()=>{
 const h=harness();h.page.openEditor('entry');h.page.formDate='2026-10-01';h.page.selectDate('entry');
 if(state==='account')h.app.scope='another-account';if(state==='editor')h.page.editorId='different-editor';if(state==='locked')h.page.locked=true;if(state==='hidden')h.page.visible=false;
 h.dateDialogs[0].onDateAccept(new Date(2026,10,4));assert.equal(h.page.formDate,'2026-10-01');
});
test('repeated taps open one picker and busy form does not accept date changes',()=>{
 const h=harness();h.page.openEditor('entry');h.page.formDate='2026-10-01';h.page.selectDate('entry');h.page.selectDate('entry');assert.equal(h.dateDialogs.length,1);
 h.page.busy=true;h.dateDialogs[0].onDateAccept(new Date(2026,10,4));assert.equal(h.page.formDate,'2026-10-01');
});
test('reopening the same record rejects the previous date picker result',()=>{
 const h=harness();const record={id:'e1',kind:'entry',type:'pay_vendor',date:'2026-10-01'};
 h.page.openEditor('entry',record);h.page.selectDate('entry');h.page.openEditor('entry',record);h.dateDialogs[0].onDateAccept(new Date(2026,10,4));assert.equal(h.page.formDate,'2026-10-01');
});
test('month acceptance filters the entries immediately and clear restores both months',()=>{
 const h=harness();h.page.records.push({id:'e1',kind:'entry',date:'2026-10-01'},{id:'e2',kind:'entry',date:'2026-11-01'});
 h.page.selectDate('month');h.dateDialogs[0].onDateAccept(new Date(2026,10,1));assert.equal(h.page.entryMonthFilter,'2026-11');assert.deepEqual(h.page.entries().map(r=>r.id),['e2']);
 h.page.clearDate('month');assert.equal(h.page.entries().length,2);
});
test('offline title matching fills blanks and preserves edits until explicit adoption',()=>{
 const h=harness();h.page.openEditor('contact');h.page.formName='已有名称';
 h.page.contactTextInput='名称/姓名：新的名称\n银行账号：00001234\n联系手机：13800138000';h.page.extractContactLocally();
 assert.equal(h.page.formBankAccount,'00001234');assert.equal(h.page.formContactPhone,'13800138000');assert.equal(h.page.formName,'已有名称');assert.deepEqual(h.page.contactTextConflicts,['name']);
 h.page.adoptContactValue('name');assert.equal(h.page.formName,'新的名称');assert.equal(h.saved.length,0);
});

for(const late of ['account','editor','text','locked'])test('Doubao late contact response is isolated after '+late,async()=>{const h=harness();h.page.openEditor('contact');h.page.contactTextInput='这是客户，账号00001234';let finish;h.app.client.recognizeContactText=()=>new Promise(r=>finish=r);const p=h.page.recognizeContactText();if(late==='account')h.app.scope='other';if(late==='editor')h.page.openEditor('contact');if(late==='text')h.page.contactTextInput='新资料';if(late==='locked')h.page.locked=true;finish({ok:true,fields:{bankAccount:'00001234'}});await p;assert.equal(h.page.formBankAccount,'');});
test('Doubao recognizes natural contact text, preserves edits and does not save until confirmation',async()=>{const h=harness();h.page.openEditor('contact');h.page.formName='手填名称';h.page.contactTextInput='这是客户，新名字，账号00001234';let calls=0;h.app.client.recognizeContactText=async text=>{calls++;assert.match(text,/这是客户/);return{ok:true,fields:{name:'新名字',bankAccount:'00001234'},warnings:[]};};await h.page.recognizeContactText();assert.equal(calls,1);assert.equal(h.page.formName,'手填名称');assert.equal(h.page.formBankAccount,'00001234');assert.deepEqual(h.page.contactTextConflicts,['name']);assert.equal(h.saved.length,0);});
test('failed contact recognition retains the source and all existing fields',async()=>{const h=harness();h.page.openEditor('contact');h.page.formName='已有名称';h.page.contactTextInput='用户粘贴的原文';h.app.client.recognizeContactText=async()=>{throw Error('暂时超时')};await h.page.recognizeContactText();assert.equal(h.page.formName,'已有名称');assert.equal(h.page.contactTextInput,'用户粘贴的原文');assert.match(h.page.contactTextMessage,/超时/);assert.equal(h.page.contactRecognizing,false);});
test('overview opens the posting sheet only after file selection and shows recognition without posting',async()=>{const h=harness();let finish;h.services.chooseAttachment=()=>new Promise(r=>finish=r);const p=h.page.startReceiptCapture();assert.equal(h.page.editorVisible,false);finish({id:'file',name:'票据.pdf',size:100});h.page.recognize=async id=>{assert.equal(id,'file');assert.equal(h.page.editorVisible,true);h.page.applyRecognition({auto_fill_allowed:true,currency:'CNY',document_type:'invoice',amount:'1060',vat:'60',rate:'6',date:'2026-11-09',needs_review:[],warnings:[]});};await p;assert.equal(h.page.attachments.length,1);assert.equal(h.page.formAmount,'');assert.equal(h.saved.length,0);await h.page.chooseType('vendor_bank');assert.equal(h.page.formAmount,'1060');});


test('list records open read-only detail before editing and preserve project context on return',()=>{const h=harness();const project=h.app.snapshot.records[1],entry={id:'entry-1',kind:'entry',type:'pay_vendor',date:'2026-11-09',projectId:'p1',contactId:'c1',amount:'100'};h.page.records.push(entry);h.page.openRecord(project);assert.equal(h.page.editorVisible,false);assert.equal(h.page.currentRecord().id,'p1');h.page.detailSection=1;h.page.openRecord(entry);assert.equal(h.page.currentRecord().id,'entry-1');h.page.closeRecord();assert.equal(h.page.currentRecord().id,'p1');assert.equal(h.page.detailSection,1);h.page.closeRecord();assert.equal(h.page.paths.getAllPathName().length,0);});
test('overview and related detail do not inherit the flow list hidden filters',()=>{const h=harness();h.page.records.push({id:'e1',kind:'entry',date:'2026-11-09',projectId:'p1'},{id:'e2',kind:'entry',date:'2026-10-01',projectId:'other'});h.page.query='no-match';h.page.entryMonthFilter='2025-01';assert.equal(h.page.entries().length,0);assert.equal(h.page.recentEntries().length,2);h.page.openRecord(h.app.snapshot.records[1]);assert.deepEqual(h.page.detailEntries().map(r=>r.id),['e1']);});
test('an unchanged form closes without a dialog; dirty cancellation preserves the current step and text',async()=>{const h=harness();let dialogs=0;h.page.getUIContext=()=>({getPromptAction:()=>({async showDialog(){dialogs++;return{index:0}}})});h.page.openEditor('contact');h.page.closeEditor();assert.equal(h.page.editorVisible,false);assert.equal(dialogs,0);h.page.openEditor('contact');h.page.formName='保留名称';h.page.editorStep=1;h.page.formBankAccount='00001234';h.page.closeEditor();await new Promise(r=>setImmediate(r));assert.equal(dialogs,1);assert.equal(h.page.editorVisible,true);assert.equal(h.page.formBankAccount,'00001234');assert.equal(h.page.editorStep,1);});
test('step navigation validates core data while keeping recognition and account values',()=>{const h=harness();h.page.openEditor('entry');h.page.changeEditorStep(1);assert.equal(h.page.editorStep,0);assert.match(h.page.editorProblem,/场景/);h.page.formType='vendor_bank';h.page.formAmount='1060';h.page.formContact='c1';h.page.formProject='p1';h.page.formInvoice='00000123';h.page.changeEditorStep(2);assert.equal(h.page.editorStep,2);h.page.changeEditorStep(0);assert.equal(h.page.formInvoice,'00000123');assert.equal(h.page.formAmount,'1060');h.page.openEditor('contact');h.page.formName='合作方';h.page.formBankAccount='00001234';h.page.changeEditorStep(2);h.page.changeEditorStep(0);assert.equal(h.page.formBankAccount,'00001234');});
test('flow filter panel stages month and group until apply; dismissed late month results are ignored',()=>{const h=harness();h.page.entryMonthFilter='2026-10';h.page.entryGroupFilter='全部业务';h.page.openFlowFilters();h.page.selectDate('filterMonth');const d=h.dateDialogs[0];d.onDateAccept(new Date(2026,10,1));assert.equal(h.page.pendingFlowMonth,'2026-11');assert.equal(h.page.entryMonthFilter,'2026-10');h.page.flowFiltersVisible=false;d.onDateAccept(new Date(2026,11,1));assert.equal(h.page.pendingFlowMonth,'2026-11');d.onDidDisappear();h.page.openFlowFilters();h.page.pendingFlowMonth='2026-09';h.page.applyFlowFilters();assert.equal(h.page.entryMonthFilter,'2026-09');assert.equal(h.page.flowFiltersVisible,false);});
test('delete preparation uses the selected original record and does not delete without confirmation',()=>{const h=harness();h.page.openRecord(h.app.snapshot.records[1]);h.page.prepareDelete();assert.equal(h.page.editorVisible,true);assert.equal(h.page.deleteExpanded,true);assert.equal(h.page.editorStep,2);assert.equal(JSON.parse(h.page.originalJSON).id,'p1');assert.equal(h.saved.length,0);});
test('a late discard confirmation cannot close a newly opened editor',async()=>{const h=harness();let finish;h.page.getUIContext=()=>({getPromptAction:()=>({showDialog:()=>new Promise(r=>finish=r)})});h.page.openEditor('contact');h.page.formName='旧内容';h.page.closeEditor();h.page.openEditor('project');finish({index:1});await new Promise(r=>setImmediate(r));assert.equal(h.page.editorVisible,true);assert.equal(h.page.editorKind,'project');});

test('an old month picker cannot change a newly opened filter panel',()=>{const h=harness();h.page.openFlowFilters();h.page.selectDate('filterMonth');const d=h.dateDialogs[0];h.page.flowFiltersVisible=false;h.page.openFlowFilters();h.page.pendingFlowMonth='2026-08';d.onDateAccept(new Date(2026,11,1));assert.equal(h.page.pendingFlowMonth,'2026-08');});

test('项目卡片单次重评，AI 任务直达对应项目，不进入票据识别或重复提交',async()=>{
 const detail={id:'t',kind:'assessment',input:{projectId:'p1'},status:'done'};
 const job={id:'t',kind:'assessment',projectId:'p1',status:'running'};
 const h=harness({isWorkspaceOwner:true,permissions:[...accountPermissions,'sales.read'],
   workspaceGet:async route=>route.endsWith('?id=t')?detail:{tasks:[job]}});
 const actions=[];
 h.app.client.workspacePost=async(route,body)=>{actions.push({route,body});return {status:'queued'};};
 h.page.getUIContext=()=>({getRouter:()=>({pushUrl:async route=>{h.routes.push(route);}})});
 await Promise.all([h.page.reassess('p1'),h.page.reassess('p1')]);
 await h.page.reassess('p1');
 assert.deepEqual(actions,[{route:'/ledger/api/opc/assessment',body:{action:'start',projectId:'p1'}}]);
 assert.equal(h.page.assessmentPending('p1'),true);
 await h.page.taskAction(job,'open');
 assert.deepEqual(h.routes,[{url:'pages/Partnerships',params:{projectId:'p1'}}]);
 assert.deepEqual(actions.at(-1),{route:'/ledger/api/assistant/tasks',body:{action:'seen',id:'t'}});
 assert.equal(h.page.editorVisible,false);
 h.page.permissions=accountPermissions;
 await h.page.reassess('p2');
 assert.equal(actions.length,2);
 h.page.permissions=[...accountPermissions,'sales.read'];
 h.app.client.workspacePost=async()=>{throw Object.assign(new Error('接口不可用'),{status:404});};
 await h.page.reassess('p2');
 assert.match(h.page.message,/工作台尚未升级/);
});

test('首页两笔收付按较长金额统一字号，窄屏和大字调整次级指标，保留分位、负数和缺失值',async()=>{
 const data=financeOverview();
 Object.assign(data.metrics,{customerReceived:26189000,supplierPaid:15174529,bank:0,receivable:-26189000});
 const h=harness({permissions:['finance.read'],workspaceGet:async()=>data});
 h.page.homeMonth=financeMonth;
 await h.page.refreshHome(true);
 assert.equal(h.page.homeMetric('customerReceived'),'¥ 261,890.00');
 assert.equal(h.page.homeMetric('supplierPaid'),'¥ 151,745.29');
 assert.equal(h.page.homeMetric('receivable'),'¥ -261,890.00');
 assert.equal(h.page.homeMetric('bank'),'¥ 0.00');
 h.page.homeInnerWidth=276;
 h.page.moneyReady=true;
 h.page.hideMoney=false;
 h.page.homeScope=h.app.scope;
 assert.equal(h.page.cashSize(),30);
 assert.equal(h.page.stackMetrics(),false);
 h.page.homeFontScale=1.6;
 assert.equal(h.page.stackMetrics(),true);
 h.page.homeInnerWidth=650;
 assert.equal(h.page.cashSize(),30);
 assert.equal(h.page.stackMetrics(),false);
 data.metrics.customerReceived=Number.MAX_SAFE_INTEGER;
 assert.equal(h.page.homeMetric('customerReceived'),'¥ 90,071,992,547,409.91');
 h.page.homeInnerWidth=276;
 assert.equal(h.page.cashSize(),20);
 h.page.hideMoney=true;
 assert.equal(h.page.cashSize(),30);
 h.page.hideMoney=false;
 delete data.metrics.customerReceived;
 assert.equal(h.page.homeMetric('customerReceived'),'—');
 assert.equal(h.page.homeMetric('bank'),'¥ 0.00');
});

test('首页金额开关先遮挡再读取偏好，脱离页面立即清除，按工作台和账号区分',async()=>{
 const data=financeOverview();
 Object.assign(data.metrics,{customerReceived:26189000,supplierPaid:15174529});
 const {page,app,storage}=harness({permissions:['finance.read'],workspaceGet:async()=>data});
 page.homeMonth=financeMonth;
 assert.equal(page.displayedMetric('bank'),'••••');
 await page.refreshHome(true);
 assert.equal(page.displayedMetric('bank'),'¥ 265.00');
 const toggle=page.toggleMoney();
 for(const key of Object.keys(data.metrics))assert.equal(page.displayedMetric(key),'••••');
 await toggle;
 assert.equal(storage.get('https://one.example.test|self'),'hide');
 const original=page.projectBudgetValue({budget:950});
 assert.equal(original,'¥ 950.00');
 assert.equal(page.homeMetric('customerReceived'),'¥ 261,890.00');
 page.visible=false;page.onVisibilityChanged();
 assert.equal(page.moneyReady,false);
 page.visible=true;
 await page.refreshHome(true);
 assert.equal(page.displayedMetric('bank'),'••••');
 app.client.session.accountId='other';app.scope='other';
 assert.equal(page.displayedMetric('bank'),'••••');
 await page.refreshHome(true);
 assert.equal(page.displayedMetric('bank'),'¥ 265.00');
 app.client.session.accountId='self';app.client.origin='https://two.example.test';app.scope='two';
 await page.refreshHome(true);
 assert.equal(page.displayedMetric('bank'),'¥ 265.00');
 app.client.origin='https://one.example.test';app.scope='scope-1';
 await page.refreshHome(true);
 assert.equal(page.displayedMetric('bank'),'••••');
 await page.toggleMoney();
 assert.equal(page.displayedMetric('bank'),'¥ 265.00');
 page.locked=true;
 page.onLockChanged();
 assert.equal(page.moneyReady,false);
 assert.equal(page.displayedMetric('bank'),'••••');
});

test('迟到的可见偏好不能覆盖当前工作台的隐藏选择，读取失败保持遮挡',async()=>{
 const {page,app}=harness({permissions:['finance.read'],workspaceGet:async()=>financeOverview()});
 page.homeMonth=financeMonth;
 let release;
 app.vault.read=()=>new Promise(resolve=>{release=resolve;});
 const initial=page.refreshHome(true);
 await new Promise(setImmediate);
 assert.equal(page.displayedMetric('receivable'),'••••');
 app.scope='new';app.client.session.accountId='other';
 app.vault.read=async()=>{throw Error('unavailable');};
 await page.refreshHome(true);
 release('');
 await initial;
 assert.equal(page.displayedMetric('receivable'),'••••');
 assert.match(page.message,/已隐藏/);
});

test('项目详情主操作只打开当前项目，不写入数据。记业务预填项目和往来方且不误报修改',()=>{
 const h=harness();
 const project=h.app.snapshot.records[1];
 project.contactId='c1';
 h.page.openRecord(project);
 h.page.openProjectAction('contracts');
 h.page.openProjectAction('lifecycle');
 assert.deepEqual(h.routes,[
  {url:'pages/Contracts',params:{projectId:'p1',addonId:'',contractId:''}},
  {url:'pages/ProjectLifecycle',params:{projectId:'p1',fileId:''}}
 ]);
 h.page.openProjectAction('entry');
 assert.equal(h.page.editorKind,'entry');
 assert.equal(h.page.editorVisible,true);
 assert.equal(h.page.formProject,'p1');
 assert.equal(h.page.formContact,'c1');
 h.page.closeEditor();
 assert.equal(h.page.editorVisible,false);
 assert.equal(h.prompts.length,0);
 h.page.openProjectAction('edit');
 assert.equal(h.page.editorKind,'project');
 assert.equal(h.page.editorId,'p1');
 h.page.formName='未保存的标题';
 h.page.openProjectAction('entry');
 h.page.openProjectAction('new');
 h.page.openProjectAction('contracts');
 assert.equal(h.page.formName,'未保存的标题');
 assert.equal(h.page.editorKind,'project');
 assert.equal(h.routes.length,2);
 assert.equal(h.saved.length,0);
});

test('项目悬浮按钮和更多菜单按数据写权限展示，范围员工、锁屏与过期项目不能记业务或改项目',()=>{
 const writer=harness();
 writer.page.tab=1;
 writer.page.openProjectAction('new');
 assert.equal(writer.page.editorKind,'project');
 assert.equal(writer.page.editingJSON,'');
 assert.equal(writer.page.editorVisible,true);
 assert.equal(writer.saved.length,0);
 for(const options of [{permissions:['project.read','project.write']},{permissions:['finance.read']},
   {permissions:['finance.write']},{roles:['employee']},{roles:['contractor']}]){
  const h=harness(options);
  assert.equal(h.page.canWriteProject(),false);
  h.page.openProjectAction('new');
  h.page.openRecord(h.app.snapshot.records[1]);
  h.page.openProjectAction('entry');
  h.page.openProjectAction('edit');
  assert.equal(h.page.editorVisible,false);
  assert.equal(h.saved.length,0);
  h.page.openProjectAction('contracts');
  h.page.openProjectAction('lifecycle');
  assert.equal(h.routes.some(r=>r.url==='pages/Contracts'),h.page.canReadFinance());
  assert.equal(h.routes.some(r=>r.url==='pages/ProjectLifecycle'),h.page.canViewLifecycle());
 }
 for(const guard of ['locked','hidden','stale','busy','scope','other']){
  const h=harness();
  h.page.openRecord(h.app.snapshot.records[1]);
  if(guard==='locked')h.page.locked=true;
  if(guard==='hidden')h.page.visible=false;
  if(guard==='stale')h.page.detailId='missing';
  if(guard==='busy')h.page.busy=true;
  if(guard==='scope')h.app.scope='';
  if(guard==='other')h.app.scope='second';
  for(const action of ['new','edit','entry','contracts','lifecycle'])h.page.openProjectAction(action);
  assert.equal(h.page.editorVisible,false);
  assert.equal(h.routes.length,0);
 }
});

test('页头小星星跟随五个页签和我的子页面，项目底栏不重复全周期及编辑入口',()=>{
 const h=harness();
 assert.deepEqual([0,1,2,3,4].map(index=>{h.page.tab=index;return h.page.workspaceGuideTopic();}),
  ['overview','projects','calendar','entries','profile']);
 for(const [section,topic] of Object.entries({contacts:'contacts',sync:'sync',security:'settings',finance:'report'})){
  h.page.meSection=section;
  assert.equal(h.page.workspaceGuideTopic(),topic);
 }
 const src=fs.readFileSync(path.join(root,'entry/src/main/ets/pages/Index.ets'),'utf8');
 const part=(from,to)=>src.slice(src.indexOf('  '+from+'('),src.indexOf('  '+to+'('));
 const menu=part('recordMenu','businessList');
 assert.match(menu,/content: '编辑'/);
 assert.doesNotMatch(menu,/全周期管理|查看项目合同|记项目业务/);
 assert.match(part('recordSummary','recordActions'),/Text\('全周期管理'\)/);
 assert.match(part('recordActions','recordDestination'),/Text\('合同'\)[\s\S]+Text\('记业务'\)[\s\S]+bindMenu\(this.recordMenu\)/);
 assert.match(part('recordOverview','recordDocuments'),/linkedContractsOpen[\s\S]+recordDocuments/);
 assert.match(src,/index === 1 && this.canWriteProject\(\)[\s\S]+Alignment.BottomEnd[\s\S]+if \(this.showsAdd\(index\)\)[\s\S]+accessibilityText\(index === 1 \? '新建项目'/);
 assert.doesNotMatch(src,/Button\(index === 1 \? '新建项目'/);
});

test('切换主页面时标题与滚动控制器跟随当前页，返回我的恢复一级标题', () => {
 const {page}=harness();
 const names=['柏应工作台','项目','工作日历','流水','我的'];
 const scrollers=new Set();
 for (let i=0; i<names.length; i++) {
  page.tab=i;
  assert.equal(page.workspaceTitle(),names[i]);
  assert.ok(page.tabScroller(i) instanceof FakeScroller);
  scrollers.add(page.tabScroller(i));
 }
 assert.equal(scrollers.size,5);
 page.meSection='sync';
 assert.equal(page.workspaceTitle(),'同步与草稿');
 page.tab=1;
 assert.equal(page.workspaceTitle(),'项目');
 page.meSection='';
 page.tab=4;
 assert.equal(page.workspaceTitle(),'我的');
});

test('流水悬浮按钮只有可写时才会打开编辑，离开流水或锁屏后不可触发',()=>{
 const h=harness(), page=h.page;
 page.tab=3;
 assert.equal(page.showsAdd(3),true);
 page.addFromTab(3);
 assert.equal(page.editorKind,'entry');
 assert.equal(page.editorVisible,true);
 assert.equal(h.saved.length,0);
 for(const permissions of [['finance.read'],['finance.write'],[]]){
  const {page}=harness({permissions});
  page.tab=3;
  assert.equal(page.showsAdd(3),false);
  page.addFromTab(3);
  assert.equal(page.editorVisible,false);
 }
 for(const guard of [{locked:true},{visible:false},{busy:true},{tab:1}]){
  const {page}=harness();
  Object.assign(page,{tab:3},guard);
  page.addFromTab(3);
  assert.equal(page.editorVisible,false);
 }
});

test('详情操作条下滑阅读时收窄，反向滑动恢复，减弱动态效果时保持展开',()=>{
 const {page}=harness();
 page.detailKind='project';
 page.reducedMotion=false;
 const at=yOffset=>{
  page.detailScroller.currentOffset=()=>({yOffset});
  page.followDetailScroll();
  return page.detailCompact;
 };
 assert.deepEqual([0,45,97,115,109,88,95,128,0].map(at),[false,false,true,true,true,false,false,true,false]);
 page.reducedMotion=true;
 assert.equal(at(201),false);
 page.reducedMotion=false;
 page.detailKind='contact';
 assert.equal(at(210),false);
});

test('项目底栏不同可用宽度都避让两侧，折叠不改变当前项目或总览页签',()=>{
 const {page}=harness();
 Object.assign(page,{detailKind:'project',detailId:'p1',detailSection:1,tab:1});
 for(const [width,expanded] of [[280,248],[320,288],[360,328],[390,358],[600,424],[1024,424]]){
  page.detailWidth=width;
  page.detailCompact=false;
  assert.equal(page.projectBarWidth(),expanded);
  assert.equal(page.showProjectActionLabels(),width>=300);
  page.detailCompact=true;
  assert.equal(page.projectBarWidth(),236);
  assert.equal(page.showProjectActionLabels(),false);
 }
 assert.deepEqual([page.tab,page.detailId,page.detailSection],[1,'p1',1]);
});

test('首页税务待办按事件去重并定位，关闭后旧响应不能回填，权限变化后不再跳转',async()=>{
 const month='2026-12';
 const item={id:'tax:input-2026-12',kind:'tax',title:'核对进项',day:'2026-12-31',target:'input-2026-12',detail:'内部催票节点'};
 const overview={month,metrics:{receivable:0,revenue:0,grossProfit:0,bank:0},
  items:[item,item,{...item,target:''},{...item,target:'invalid',day:'2026-02-30'},{...item,target:'done',done:true}]};
 let read=async()=>overview;
 const {page,routes}=harness({permissions:['finance.read'],workspaceGet:()=>read()});
 page.getUIContext=()=>({getRouter:()=>({pushUrl(value){routes.push(value);return Promise.resolve();}})});
 page.homeMonth=month;
 await page.refreshHome(true);
 assert.deepEqual(page.todoFilters(),['全部','财务','税务']);
 page.homeFilter='税务';
 const rows=page.filteredTodos();
 assert.equal(rows.length,1);
 assert.equal(rows[0].day,item.day);
 page.openTodo(rows[0]);
 assert.deepEqual(routes,[{url:'pages/TaxReminders',params:{eventId:item.target}}]);
 page.permissions=[];
 page.openTodo(rows[0]);
 assert.equal(page.homeTodos().length,0);
 assert.equal(routes.length,1);
 page.permissions=['finance.read'];
 let finish;
 read=()=>new Promise(resolve=>{finish=resolve;});
 const stale=page.refreshHome(true);
 read=async()=>({...overview,items:[]});
 await page.taxCalendarChanged();
 finish(overview);
 await stale;
 assert.deepEqual(page.homeTodos(),[]);
 page.openTodo(rows[0]);
 assert.equal(routes.length,1);
});
