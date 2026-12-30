const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require(path.join(path.dirname(process.env.TSC_PATH),'typescript.js'));
const source=path.resolve(__dirname,'../entry/src/main');
const read=name=>fs.readFileSync(path.join(source,name),'utf8');
const core=name=>require(path.join(process.env.CORE_BUILD_DIR,name+'.js'));
const {pageTopic,workspaceTopic,readGuide,GUIDE_API}=core('PageGuide');
const {LedgerError}=core('LedgerCore');
const component=read('ets/components/PageGuide.ets');
const logic=component.slice(0,component.indexOf('  @Builder')).replace('struct PageGuide','class PageGuide')
  .replace(/^[ \t]*(?:@\w+(?:\([^\n]*?\))?\s*)+/gm,'')+'\n}';
const compiled=ts.transpileModule(logic,{fileName:'PageGuide.ts',reportDiagnostics:true,
  compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}});
assert.equal(compiled.diagnostics.length,0);
const run=vm.runInThisContext('(function(exports,require){\n'+compiled.outputText+'\n})');
const tick=()=>new Promise(setImmediate);
const base={summary:'核对项目编号。',ai:false,canAsk:true};
const advice={summary:'示例内容。',ai:true,canAsk:true};

function harness(topic='entry'){
  const settings={},reads=[],writes=[];
  const app={scope:'first',offline:false,lock(){this.scope='';},client:{
    async workspaceGet(url){reads.push(url);return settings.read?settings.read():base;},
    async workspacePost(url,body){writes.push([url,body]);return settings.write?settings.write():advice;}
  }};
  const module={};
  run(module,id=>{
    if(id==='../services/AppController')return{appController:app};
    if(id.startsWith('../core/'))return core(path.basename(id));
    throw Error('Unexpected dependency '+id);
  });
  const guide=new module.PageGuide();
  Object.assign(guide,{topic,visible:true,locked:false});
  return {settings,reads,writes,app,guide};
}

test('小星星覆盖各原生路由、详情、编辑与次级表单。固定主题与服务端白名单匹配',async()=>{
  const {pageGuides}=await import('../../../lib/page-guides.mjs');
  const catalog=read('ets/core/PageGuide.ts');
  for(const topic of new Set([...catalog.matchAll(/key: '([a-zA-Z]+)'/g)].map(hit=>hit[1]))){
    assert.ok(Object.hasOwn(pageGuides,topic),topic);
    assert.equal(pageTopic(topic).key,topic);
    assert.ok(pageTopic(topic).start&&pageTopic(topic).check,topic);
  }
  for(const route of JSON.parse(read('resources/base/profile/main_pages.json')).src){
    assert.match(read('ets/'+route+'.ets'),/PageGuide\(\{/,route);
  }
  for(const name of ['WorkspaceCalendar','DrivePicker','ProjectPosition','ProjectAddons']){
    assert.match(read('ets/components/'+name+'.ets'),/PageGuide\(\{/,name);
  }
  const index=read('ets/pages/Index.ets');
  assert.match(index,/\.titleBar\(harmonyTitleBar\(\(\): void => this\.recordHeader\(\)\)\)/);
  assert.match(index,/recordHeader\(\) \{[\s\S]*?this\.recordGuide\(\)/);
  assert.match(index,/PageGuide\(\{ glass: true, topic: this.editorKind/);
  const contract=read('ets/pages/Contracts.ets');
  assert.match(contract,/HdsNavDestination\(\)[\s\S]*this\.destinationHeader\(name\)/);
  assert.match(contract,/destinationHeader\(name: string\)[\s\S]*?PageGuide\(\{ glass: true, topic: 'contracts'/);
  assert.equal(pageTopic('projectAddon').key,'project');
  assert.equal(workspaceTopic('invoices'),'invoice');
  assert.equal(workspaceTopic('reports'),'report');
  assert.equal(workspaceTopic('untrusted?secret'),'general');
  assert.match(component,/accessibilityText\(/);
  for(const mode of ['base','dark']){
    const palette=JSON.parse(read('resources/'+mode+'/element/color.json')).color;
    for(const [,name] of component.matchAll(/app\.color\.(\w+)/g)){
      assert.ok(palette.some(color=>color.name===name),name);
    }
  }
});

test('打开仅查询固定主题，明确点生成才 POST。忽略输入，防止重复，关闭清空结果',async()=>{
  const {guide,settings,reads,writes}=harness('projectForm');
  guide.formValue='合成项目名称与金额';
  assert.equal(reads.length,0);
  await guide.fetchAdvice(true);
  guide.showTips();
  guide.showTips();
  await tick();
  assert.deepEqual(reads,[GUIDE_API+'?topic=projectForm']);
  assert.equal(writes.length,0);
  assert.deepEqual(guide.answer,base);
  let finish;
  settings.write=()=>new Promise(resolve=>{finish=resolve;});
  const pending=guide.fetchAdvice(true);
  await guide.fetchAdvice(true);
  assert.deepEqual(writes,[[GUIDE_API,{topic:'projectForm'}]]);
  finish(advice);
  await pending;
  assert.deepEqual(guide.answer,advice);
  assert.equal(guide.formValue,'合成项目名称与金额');
  guide.aboutToDisappear();
  assert.equal(guide.answer,undefined);
  assert.equal(guide.opened,false);
  guide.topic='未审核的业务资料';
  guide.showTips();
  await tick();
  assert.equal(reads.at(-1),GUIDE_API+'?topic=general');
});

test('登录、锁屏、离线和旧服务保留本机指引，无权、响应异常或过期时不自动请求 AI',async()=>{
  for(const kind of ['login','locked','offline','old','blocked','broken','expired']){
    const {guide,settings,reads,writes,app}=harness('project');
    if(kind==='login'){guide.signIn=true;guide.locked=true;}
    if(kind==='locked')guide.locked=true;
    if(kind==='offline')app.offline=true;
    if(kind==='old')settings.read=()=>{throw new LedgerError('模拟响应',404);};
    if(kind==='blocked')settings.read=()=>({...base,canAsk:false});
    if(kind==='broken')settings.read=()=>({...base,summary:null});
    if(kind==='expired')settings.read=()=>{throw new LedgerError('模拟过期',401);};
    guide.showTips();
    await tick();
    assert.equal(reads.length,['login','locked','offline'].includes(kind)?0:1,kind);
    assert.ok(guide.tips().start&&guide.tips().check);
    await guide.fetchAdvice(true);
    assert.equal(writes.length,0);
    if(kind==='expired')assert.equal(app.scope,'');
    if(kind==='locked'||kind==='expired')assert.equal(guide.opened,false);
  }
  assert.throws(()=>readGuide({...base,summary:' '.repeat(20)}));
  assert.throws(()=>readGuide({...base,summary:'a'.repeat(801)}));
  assert.throws(()=>readGuide({...base,canAsk:'true'}));
});

test('锁定、离开页面、切换账号、切换主题时丢弃迟到答复。生成失败保留已验证的提示',async()=>{
  for(const kind of ['locked','hidden','dismiss','scope','topic','client','error']){
    const {guide,settings,app}=harness();
    guide.showTips();
    await tick();
    let finish;
    settings.write=()=>new Promise(resolve=>{finish=resolve;});
    const pending=guide.fetchAdvice(true);
    if(kind==='locked')guide.locked=true;
    if(kind==='hidden')guide.visible=false;
    if(kind==='dismiss')guide.dismiss();
    if(kind==='scope')app.scope='second';
    if(kind==='topic')guide.topic='contracts';
    if(kind==='client')app.client={};
    if(kind==='error')finish(Promise.reject(new LedgerError('合成错误原文',429)));
    else finish(advice);
    await pending;
    assert.notDeepEqual(guide.answer,advice);
    if(kind==='error'){
      assert.equal(guide.pending,false);
      assert.deepEqual(guide.answer,base);
      assert.doesNotMatch(guide.feedback,/合成错误/);
    }
  }
});

test('隐私和关于页的小星星在登录前后都只显示本机提示', async () => {
  for (const locked of [true, false]) {
    const {guide, reads, writes} = harness('privacy');
    Object.assign(guide, {signIn: true, locked});
    guide.showTips();
    assert.equal(guide.opened, true);
    assert.equal(guide.tips().title, '联系开发者');
    assert.match(guide.tips().start, /隐私联系邮箱/);
    await guide.fetchAdvice(true);
    assert.deepEqual(reads, []);
    assert.deepEqual(writes, []);
  }
});
