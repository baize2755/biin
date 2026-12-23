const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ts=require(path.join(path.dirname(process.env.TSC_PATH),'typescript.js'));
const core=require(path.join(process.env.CORE_BUILD_DIR,'LedgerCore.js'));
const forms=require(path.join(process.env.CORE_BUILD_DIR,'ContractForms.js'));
const file=path.join(__dirname,'../entry/src/main/ets/pages/ExternalIntake.ets');
const source=fs.readFileSync(file,'utf8');
const logic=source.split('  @Builder')[0]
  .replace(/^\s*(?:@\w+(?:\([^\n]*?\))?\s*)+/gm,'').replace('struct ExternalIntake','export class ExternalIntake');
const primary=source.slice(source.indexOf('  private primaryTitle('),source.indexOf('  private chromeScroll:'));
const compiled=ts.transpileModule(logic+'\n'+primary+'\n}',{fileName:'ExternalIntake.ts',reportDiagnostics:true,
  compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}});
assert.deepEqual(compiled.diagnostics,[]);
const project=(id,name)=>({kind:'project',id,name});
const invite={id:'invite-id',projectId:'p2',status:'active',expiresAt:'2099-01-01T00:00:00.000Z'};
const token='test_'.padEnd(43,'a');
const pending={id:'pending',projectId:'p2',status:'received',total:'950.00',contactName:'样例制片'};
const history=['adopted','discarded','expired','revoked'].map(status=>({
  id:status,projectId:'p2',status,...(status==='adopted'?{billId:'draft-id'}:{})
}));

function harness(records, options={}){
  const routes=[];
  let page;
  const app={scope:options.scope??'session',workspaceOrigin:'https://workspace.example.test',snapshot:{records},client:{
    external:options.external??(async()=>({items:[]})),
    externalCommand:options.externalCommand??(async()=>({item:invite,fragment:token}))
  },lock(){this.scope='';page.locked=true;page.lockedChanged();},async refresh(){}};
  const modules={'../services/AppController':{appController:app},
    '../core/LedgerCore':core,'../core/ContractForms':forms,
    '@kit.ArkUI':{router:{pushUrl(route){routes.push(route);}}}};
  const module={exports:{}};
  vm.runInThisContext('(function(exports,require,module){\n'+compiled.outputText+'\n})')(
    module.exports,name=>modules[name]||{},module);
  page=new module.exports.ExternalIntake();
  page.locked=options.locked??false;
  page.aboutToAppear();
  page.onPageShow();
  return {page,app,routes};
}
async function idle(page){
  for(let i=0;i<24&&(page.inboxLoading||page.actionProgress);i++)await new Promise(setImmediate);
  assert.equal(page.inboxLoading,false);
  assert.equal(page.actionProgress,'');
}
function deferred(){
  let resolve;
  const promise=new Promise(done=>{resolve=done;});
  return {promise,resolve};
}

test('会话迟于页面就绪时重新读取云端的待核对、活动链接和处理历史',async()=>{
  let reads=0;
  const {page,app}=harness([project('p2','项目二')],{
    scope:'',external:async()=>{reads++;return{items:[pending,invite,...history]};}
  });
  assert.equal(reads,0);
  assert.equal(page.inboxReady,false);
  page.performPrimaryAction();
  assert.match(page.message,/未取得账本会话/);
  app.scope='session';
  page.snapshotChanged();
  await idle(page);
  assert.equal(reads,1);
  assert.equal(page.inboxReady,true);
  assert.equal(page.inboxError,'');
  assert.equal(page.rowsFor('received')[0].total,'950.00');
  assert.deepEqual(page.rowsFor('active'),[invite]);
  assert.deepEqual(page.rowsFor('history'),history);
  page.performPrimaryAction();
  assert.equal(page.mode,'create');
});

test('进入表单、校验项目和生成链接均走可见主按钮',async()=>{
  assert.match(source,/\.onClick\(\(\) => \{ this\.performPrimaryAction\(\); \}\)/);
  const {page,app}=harness([project('p1','项目一'),project('p2','项目二')]);
  const writes=[];
  app.client.externalCommand=async body=>{writes.push(body);return{item:invite,fragment:token};};
  await idle(page);
  assert.equal(page.primaryTitle(),'生成填写链接');
  page.performPrimaryAction();
  assert.equal(page.primaryTitle(),'生成一次性链接');
  page.performPrimaryAction();
  await idle(page);
  assert.match(page.message,/选择所属项目/);
  assert.equal(writes.length,0);
  page.chooseProject(1);
  page.label='制作报销';
  page.hours=72;
  page.performPrimaryAction();
  await idle(page);
  assert.deepEqual(writes,[{action:'create',projectId:'p2',label:'制作报销',hours:72}]);
  assert.equal(page.mode,'share');
  assert.equal(page.url,'https://workspace.example.test/ledger/external-reimbursement/#'+token);
});

test('云端列表仍在读取时可以创建链接，较早的列表回包保留新链接，连点只创建一次',async()=>{
  const slowList=deferred();
  const calls=[];
  const {page,app}=harness([project('p2','项目二')],{
    external:()=>slowList.promise,
    externalCommand:async body=>{calls.push(body);return{item:invite,fragment:token};}
  });
  assert.equal(page.inboxLoading,true);
  page.performPrimaryAction();
  assert.equal(page.mode,'create');
  assert.equal(page.projectId,'p2');
  page.performPrimaryAction();
  page.performPrimaryAction();
  await new Promise(setImmediate);
  assert.equal(calls.length,1);
  assert.equal(page.mode,'share');
  const url=page.url;
  assert.ok(url.includes('#'));
  slowList.resolve({items:[pending]});
  await idle(page);
  assert.equal(page.url,url);
  assert.deepEqual(page.rows,[invite,pending]);
  app.client.external=async()=>({items:[{...invite,status:'revoked'},pending]});
  await page.reload();
  assert.equal(page.url,'');
  assert.equal(page.mode,'list');
});

test('错误回包有提示，刷新读到空数组后才展示空状态',async()=>{
  const {page,app}=harness([],{
    external:async()=>{throw new core.LedgerError('暂时断网');}
  });
  await idle(page);
  assert.equal(page.inboxReady,false);
  assert.match(page.inboxError,/暂时断网/);
  for(const invalid of [{},null,{items:[null]},{items:[{id:'invalid'}]}]){
    app.client.external=async()=>invalid;
    await page.reload();
    assert.equal(page.inboxReady,false);
    assert.match(page.inboxError,/云端外部报销/);
  }
  app.client.external=async()=>({items:[]});
  await page.reload();
  assert.equal(page.inboxReady,true);
  assert.equal(page.inboxError,'');
  assert.equal(page.rows.length,0);
});

test('处理本机无项目和服务端拒绝，保持表单并可重试',async()=>{
  const {page,app}=harness([]);
  await idle(page);
  app.refresh=async()=>{app.snapshot.records=[project('p2','从云端同步')];};
  page.performPrimaryAction();
  await idle(page);
  assert.equal(page.projectId,'p2');
  app.client.externalCommand=async()=>{throw new core.LedgerError('当前账号无法生成链接',403);};
  page.performPrimaryAction();
  await idle(page);
  assert.equal(page.mode,'create');
  assert.match(page.message,/无法生成链接/);
  app.client.externalCommand=async()=>({item:invite,fragment:token});
  page.performPrimaryAction();
  await idle(page);
  assert.equal(page.mode,'share');
});

test('返回页面时刷新，待核对进原明细，处理历史可以打开报销草稿',async()=>{
  const {page,app,routes}=harness([project('p2','项目二')]);
  await idle(page);
  page.onPageHide();
  app.client.external=async id=>id
    ? {item:pending,contact:{name:'样例制片'},lines:[{id:'expense',amount:'950.00'}]}
    : {items:[pending,...history]};
  page.onPageShow();
  await idle(page);
  assert.equal(page.rowsFor('received').length,1);
  page.open(page.rowsFor('received')[0]);
  await idle(page);
  assert.equal(page.mode,'review');
  assert.equal(page.person().name,'样例制片');
  assert.equal(page.detail.lines[0].amount,'950.00');
  page.open(page.rowsFor('history')[0]);
  assert.deepEqual(routes,[{url:'pages/Reimbursements',params:{id:'draft-id'}}]);
});

test('锁定后忽略旧会话的列表与生成回包，解锁刷新当前账套',async()=>{
  const read=deferred();
  const write=deferred();
  const {page,app}=harness([project('p2','项目二')],{
    external:()=>read.promise,externalCommand:()=>write.promise
  });
  page.performPrimaryAction();
  page.performPrimaryAction();
  assert.equal(page.actionProgress,'生成一次性链接');
  app.lock();
  assert.equal(page.mode,'list');
  assert.equal(page.rows.length,0);
  app.scope='other-account';
  page.locked=false;
  app.client.external=async()=>({items:[{...pending,id:'new-account-pending'}]});
  page.lockedChanged();
  read.resolve({items:[invite,pending]});
  write.resolve({item:invite,fragment:token});
  await idle(page);
  assert.equal(page.url,'');
  assert.deepEqual(page.rows.map(row=>row.id),['new-account-pending']);
  app.client.external=async()=>{throw new core.LedgerError('登录已过期',401);};
  await page.reload();
  assert.equal(page.locked,true);
  assert.equal(page.rows.length,0);
});
