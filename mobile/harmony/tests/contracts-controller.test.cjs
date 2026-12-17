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
 let source=fs.readFileSync(path.join(root,'entry/src/main/ets/pages/Contracts.ets'),'utf8');
 const positions=[...source.matchAll(/@Builder\b/g)].map(m=>m.index);
 const build=source.match(/\n  build\(\)\s*\{/);assert.ok(build);positions.push(build.index);
 for(const position of positions.sort((a,b)=>b-a)){
  const brace=source.indexOf('{',position);const end=endOfBody(source,brace);
  source=source.slice(0,position)+source.slice(end);
 }
 source=source.replace(/^[ \t]*(?:@\w+(?:\([^\n]*?\))?\s*)+/gm,'').replace('struct Contracts','export class Contracts');
 const result=ts.transpileModule(source,{fileName:'ContractsController.ts',reportDiagnostics:true,compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}});
 const errors=(result.diagnostics||[]).filter(d=>d.category===ts.DiagnosticCategory.Error);
 assert.equal(errors.length,0,errors.map(d=>ts.flattenDiagnosticMessageText(d.messageText,'\n')).join('\n'));
 return result.outputText;
}
class FakePathStack {constructor(){this.names=[];}getAllPathName(){return this.names.slice();}pushPathByName(name){this.names.push(name);}replacePathByName(name){this.names.splice(-1,1,name);}popToName(name){const i=this.names.indexOf(name);if(i>=0)this.names.splice(i+1);return i;}pop(){return this.names.pop();}clear(){this.names=[];}}
class FakeScroller {scrollEdge() {}}
const compiledController=controllerSource();
function harness({offline=false}={}){
 const saved=[],pending=[],routes=[],dateDialogs=[];const services={},scanner={};
 const records=[{id:'c1',kind:'contact',name:'测试供应商',role:'供应商',taxId:'TAX-1'},{id:'p1',kind:'project',name:'拍摄',code:'P1',contract:'1060',budget:'500',rate:6,status:'制作中'}];
 const app={scope:'scope-1',policy:{biometric:false},snapshot:{records,revision:1,fetchedAt:1},client:{session:{username:'测试账号'}},
  store:{async list(){return pending;}},async save(record,base){saved.push({record,base});if(offline)pending.push({id:record.id,scope:app.scope,state:'pending',recordJSON:JSON.stringify(record),baseJSON:base});else app.snapshot.records.push(record);return offline?'已存本机草稿':'已保存';}};
 const modules={
  '@kit.ArkUI':{router:{pushUrl(value){routes.push(value);},back(){routes.push({back:true});}},uiMaterial:{ImmersiveMaterial:class{constructor(options){this.options=options;}},ImmersiveStyle:{ULTRA_THIN:0}}},'@kit.ArkTS':{util:{generateRandomUUID:()=> 'test-generated-id'}},
  '@kit.ScanKit':{scanBarcode:scanner,scanCore:{ScanType:{QR_CODE:1}}},
  '../services/AppController':{appController:app},'../services/HarmonyServices':services,'../components/FormFields':{},'../components/ContractFields':{},'../core/EntryLabels':{TYPE_TITLES:{}}
 };
 const module={exports:{}};
 const requireModule=id=>{
  if(Object.hasOwn(modules,id))return modules[id];
  if(id.startsWith('../core/'))return require(path.join(out,path.basename(id)+'.js'));
  throw new Error('Unexpected page dependency '+id);
 };
 const run=vm.runInThisContext('(function(exports,require,module,DatePickerMode,FontWeight,$r,getContext,NavPathStack,Scroller,Edge){\n'+compiledController+'\n})');run(module.exports,requireModule,module,{DATE:0,YEAR_AND_MONTH:1},{Medium:500},name=>name,()=>({}),FakePathStack,FakeScroller,{Top:0});
 const page=new module.exports.Contracts();page.locked=false;page.visible=true;page.ready=true;page.scope=app.scope;page.records=records.slice();
 page.getUIContext=()=>({showDatePickerDialog(options){dateDialogs.push(options);},getPromptAction:()=>({async showDialog(){return{index:1};}})});
 return{page,app,saved,pending,routes,dateDialogs,services,scanner};
}

test('标签预览从合同详情打开，路由只传已选合同的 ID', async () => {
 const h = harness();
 h.page.openContract({id:'contract-a', kind:'contract', name:'拍摄合同'});
 await h.page.openContractLabel();
 assert.deepEqual(h.routes, [{url:'pages/ContractLabel', params:{id:'contract-a'}}]);
 assert.equal(h.saved.length, 0);
});

test('扫码能越过当前搜索筛选，打开同一份合同并回到原列表', async () => {
 const h = harness();
 h.page.context = {};
 h.page.query = '另一个合同';
 h.page.projectId = 'other';
 h.app.snapshot.records.push({id:'contract-a', kind:'contract', name:'拍摄合同'});
 h.scanner.startScanForResult = async () => ({originalValue:'PCZB:contract-a'});
 await h.page.scanContractLabel();
 assert.equal(h.page.mode, 'detail');
 assert.equal(h.page.selected().id, 'contract-a');
 await h.page.back();
 assert.equal(h.page.mode, 'list');
 assert.equal(h.page.projectId, 'other');
 assert.equal(h.page.query, '另一个合同');
});

test('本机缺少扫码合同会刷新一次，拒绝把项目或其他二维码当作合同', async () => {
 const h = harness();
 h.page.context = {};
 h.scanner.startScanForResult = async () => ({originalValue:'PCZB:p1'});
 let refreshes = 0;
 h.app.refresh = async () => { refreshes++; };
 await h.page.scanContractLabel();
 assert.equal(refreshes, 1);
 assert.equal(h.page.mode, 'list');
 assert.match(h.page.message, /没有找到这份合同/);
 h.scanner.startScanForResult = async () => ({originalValue:'https://example.com/another-tag'});
 await h.page.scanContractLabel();
 assert.match(h.page.message, /合同归档标签/);
 assert.equal(refreshes, 1);
});

test('取消扫码不弹报错，账号切换后返回的扫码结果不打开合同', async () => {
 const h = harness();
 h.page.context = {};
 h.scanner.startScanForResult = async () => { throw {code:1000500002}; };
 await h.page.scanContractLabel();
 assert.equal(h.page.message, '');
 h.app.snapshot.records.push({id:'contract-a', kind:'contract', name:'拍摄合同'});
 h.scanner.startScanForResult = async () => {
  h.app.scope = 'another-account';
  return {originalValue:'PCZB:contract-a'};
 };
 await h.page.scanContractLabel();
 assert.equal(h.page.mode, 'list');
 assert.equal(h.page.selectedId, '');
});


function fill(h){h.page.editContract();h.page.setForm('name','原生完整合同');h.page.setForm('projectId','p1');h.page.setForm('contactId','c1');h.page.setForm('amount','1060');h.page.setForm('signDate','2026-11-09');}
test('native contract controller saves full form without Workbench navigation',async()=>{const h=harness();fill(h);h.page.setForm('bodyNumber','客户合同-01');await h.page.saveContract();assert.equal(h.saved.length,1);assert.equal(h.saved[0].record.bodyNumber,'客户合同-01');assert.equal(h.page.mode,'detail');assert.equal(h.routes.length,0);});
test('pending contract remains in editor and cannot pretend to be cloud confirmed',async()=>{const h=harness({offline:true});fill(h);await h.page.saveContract();assert.equal(h.page.mode,'edit');assert.equal(h.pending.length,1);});
test('milestone toggle affects the exact original position when no legacy node has an id',async()=>{const h=harness();const c={id:'k',kind:'contract',code:'HT-1',name:'旧合同',milestones:[{name:'首款',done:false},{name:'尾款',done:false}]};h.page.records.push(c);await h.page.toggleMilestone('k','',1,true);assert.equal(h.saved[0].record.milestones[0].done,false);assert.equal(h.saved[0].record.milestones[1].done,true);});
test('company editor preserves existing tax configuration while changing contact details',async()=>{const h=harness();h.page.records.push({id:'settings',kind:'settings',name:'公司',rate:6,small:true,half:true,cityRate:7});h.page.openCompany();h.page.setCompany('bankAccount','0001234');await h.page.saveCompany();assert.equal(h.saved[0].record.bankAccount,'0001234');assert.equal(h.saved[0].record.half,true);assert.equal(h.saved[0].record.cityRate,7);});
test('template fields are server checked before saving and a failed check retains edits',async()=>{const h=harness();h.page.mode='template';h.page.template={id:'t',kind:'contractTemplate',name:'错误锚点',fields:[]};h.app.client.contractAction=async()=>{throw Error('锚点与原文不符')};await h.page.saveTemplate();assert.equal(h.saved.length,0);assert.equal(h.page.mode,'template');assert.match(h.page.message,/锚点/);});

test('cancelled contract confirmation leaves the editor open without an unhandled error',async()=>{const h=harness();fill(h);h.page.getUIContext=()=>({getPromptAction:()=>({async showDialog(){throw Error('cancelled')}})});await h.page.back();assert.equal(h.page.mode,'edit');assert.equal(h.saved.length,0);});

test('all new contract event kinds initialize complete independent records',()=>{const h=harness();h.page.selectedId='k';for(const kind of ['invoice','payment','note']){h.page.openEvent(kind);assert.equal(h.page.eventRecord.contractId,'k');assert.equal(h.page.eventRecord.eventType,kind);assert.equal(h.page.eventValues.number,'');assert.equal(h.page.eventAttachments.length,0);assert.equal(h.page.mode,'event');}});
test('editing an event keeps attachment metadata and does not mutate the original record',async()=>{const h=harness();const c={id:'k',kind:'contract',name:'测试合同',role:'乙方',projectId:'p1',contactId:'c1'};h.page.records.push(c);h.page.selectedId='k';const event={id:'n',kind:'contractEvent',contractId:'k',eventType:'note',date:'2026-11-10',note:'旧备注',future:{keep:true},attachments:[{id:'f',name:'附件.pdf',size:123,mime:'application/pdf',sha256:'saved-hash'}]};h.page.openEvent('note',event);h.page.setEvent('note','已核对');await h.page.saveEvent();assert.deepEqual(h.saved[0].record.attachments,event.attachments);assert.deepEqual(h.saved[0].record.future,{keep:true});assert.equal(event.note,'旧备注');});
test('newly attached contract file retains server metadata through explicit record conversion',async()=>{const h=harness();h.page.openEvent('note');h.page.context={};const file={id:'f',name:'附件.docx',size:123,mime:'application/test',at:'2026-11-10',future:{keep:true}};h.services.chooseAttachment=async()=>file;await h.page.attachEvent();assert.deepEqual(h.page.eventAttachments,[file]);assert.notEqual(h.page.eventAttachments[0],file);});

test('contract history labels cover all supported events and preserve unknown-type fallback',()=>{const h=harness();const values={invoice:'发票登记',payment:'收付款关联',version:'填写版归档',signed:'签署原件',note:'跟进备注'};for(const [eventType,label]of Object.entries(values))assert.equal(h.page.eventName({eventType}),label);assert.equal(h.page.eventName({eventType:'future'}),'合同历史');assert.equal(h.page.eventName({}),'合同历史');});

test('unchanged edit returns to the same contract without a needless discard dialog',async()=>{const h=harness();const c={id:'k',kind:'contract',name:'已存合同',role:'乙方',status:'草稿',projectId:'p1',contactId:'c1',amount:'1060',rate:6};h.page.records.push(c);h.page.openContract(c);h.page.editContract(c);let dialogs=0;h.page.getUIContext=()=>({getPromptAction:()=>({async showDialog(){dialogs++;return{index:1}}})});await h.page.back();assert.equal(dialogs,0);assert.equal(h.page.mode,'detail');assert.deepEqual(h.page.paths.getAllPathName(),['detail']);assert.equal(h.page.selectedId,'k');});
test('dirty edit cancellation preserves typed values, confirmed discard returns to detail',async()=>{const h=harness();const c={id:'k',kind:'contract',name:'合同',role:'乙方',status:'草稿',projectId:'p1',contactId:'c1',amount:'1060',rate:6};h.page.records.push(c);h.page.openContract(c);h.page.editContract(c);h.page.setForm('name','改过的名称');h.page.getUIContext=()=>({getPromptAction:()=>({async showDialog(){return{index:0}}})});await h.page.back();assert.equal(h.page.mode,'edit');assert.equal(h.page.form.name,'改过的名称');h.page.getUIContext=()=>({getPromptAction:()=>({async showDialog(){return{index:1}}})});await h.page.back();assert.equal(h.page.mode,'detail');assert.equal(c.name,'合同');});
test('wizard validation keeps missing information on the current step and retains data between steps',async()=>{const h=harness();h.page.editContract();await h.page.nextStep();assert.equal(h.page.stage,'base');assert.ok(h.page.formErrors.name);fill(h);await h.page.nextStep();assert.equal(h.page.stage,'fill');h.page.chooseStep(2);assert.equal(h.page.stage,'milestones');h.page.previousStep();assert.equal(h.page.stage,'fill');assert.equal(h.page.form.amount,'1060');});
test('searchable contact picker updates the reactive form without clearing the amount',async()=>{const h=harness();fill(h);const old=h.page.form;h.page.openSelection('contactId');assert.equal(h.page.sheetKind,'selection');h.page.selectionQuery='供应';assert.equal(h.page.selectionRows().length,1);await h.page.chooseSelection(h.page.selectionRows()[0]);assert.equal(h.page.form.contactId,'c1');assert.equal(h.page.form.amount,'1060');assert.notEqual(h.page.form,old);assert.equal(h.page.sheetVisible,false);});
test('filter panel commits only on apply and reset does not silently clear live filtering',()=>{const h=harness();h.page.projectId='p1';h.page.status='草稿';h.page.openFilters();h.page.clearFilters();assert.equal(h.page.projectId,'p1');assert.equal(h.page.status,'草稿');h.page.applyFilters();assert.equal(h.page.projectId,'');assert.equal(h.page.status,'全部状态');assert.equal(h.page.sheetVisible,false);});
test('template mapping is staged until Done and retains other field metadata',()=>{const h=harness();h.page.template={id:'t',kind:'contractTemplate',fields:[{id:'f',part:'word/document.xml',paragraph:2,start:1,original:'客户',label:'旧名称',binding:'partyA.name',enabled:true,future:'keep'}]};h.page.openMapping(0);h.page.mappingName='新名称';assert.equal(h.page.template.fields[0].label,'旧名称');h.page.saveMapping();assert.equal(h.page.template.fields[0].label,'新名称');assert.equal(h.page.template.fields[0].future,'keep');assert.equal(h.page.sheetVisible,false);});
test('changing role asks before clearing customized fill values',async()=>{const h=harness();fill(h);h.page.form.templateId='t';h.page.fillValues={f:'人工填写'};h.page.getUIContext=()=>({getPromptAction:()=>({async showDialog(){return{index:0}}})});await h.page.changeRole('甲方');assert.equal(h.page.form.role,'乙方');assert.equal(h.page.fillValues.f,'人工填写');});
test('each native destination owns a different scroll controller',()=>{const h=harness();assert.notEqual(h.page.scrollerFor('edit'),h.page.scrollerFor('detail'));assert.notEqual(h.page.scrollerFor('event'),h.page.scrollerFor('template'));assert.equal(h.page.scrollerFor('edit'),h.page.scrollerFor('edit'));});
test('pending tasks are not unexpectedly filtered by the contract-list filters',()=>{const h=harness();h.page.records.push({id:'k',kind:'contract',name:'合同',status:'履约中',milestones:[{name:'首款',dueDate:'2026-11-09',done:false}]});h.page.query='找不到';h.page.status='待签署';assert.equal(h.page.contracts().length,0);assert.equal(h.page.displayTasks().length,1);});

test('saving an invalid edited contract returns to the failing step without posting',async()=>{const h=harness();fill(h);h.page.stage='milestones';h.page.setForm('name','');await h.page.saveContract();assert.equal(h.saved.length,0);assert.equal(h.page.stage,'base');assert.equal(h.page.formErrors.name,'请填写合同名称');assert.equal(h.page.form.amount,'1060');});
test('blank mapping title is explained inside the open sheet without altering the field',()=>{const h=harness();h.page.template={id:'t',kind:'contractTemplate',fields:[{id:'f',label:'旧名称',binding:'partyA.name'}]};h.page.openMapping(0);h.page.mappingName='  ';h.page.saveMapping();assert.equal(h.page.sheetVisible,true);assert.equal(h.page.mappingError,'请填写字段名称');assert.equal(h.page.template.fields[0].label,'旧名称');});

test('linking an invoice immediately fills only its remaining share and uses source attachments',()=>{
 const h=harness();
 const contract={id:'k',kind:'contract',name:'测试合同',role:'乙方',projectId:'p',contactId:'c'};
 const attachment={id:'file',name:'原发票.pdf'};
 const source={id:'invoice',kind:'entry',projectId:'p',contactId:'c',date:'2026-11-11',invoice:'00001',amount:'100.00',attachments:[attachment]};
 const allocated={id:'other',kind:'contractEvent',eventType:'invoice',invoiceEntryId:'invoice',amount:'35.50',status:'有效'};
 h.page.records=[contract,source,allocated];h.page.selectedId='k';
 h.page.openEvent('invoice');h.page.selectSource(1);
 assert.equal(h.page.eventValues.amount,'64.50');
 assert.equal(h.page.eventValues.number,'00001');
 assert.deepEqual(h.page.eventAttachments,[attachment]);
 h.page.selectSource(0);
 assert.deepEqual(h.page.eventAttachments,[]);
 assert.equal(h.page.eventValues.amount,'');
});

test('修订一段条款先应用到草稿，保存时携带打开时的模板版本',async()=>{
 const h=harness(),t={id:'tpl',kind:'contractTemplate',name:'模板',fileId:'old',fields:[]};
 const para={part:'word/document.xml',index:8,text:'交片后十五日付款'};
 h.page.mode='template';h.page.template=t;h.page.templateInfo={paragraphs:[para]};h.page.originalJSON=JSON.stringify(t);
 const calls=[];h.app.client.contractAction=async(name,payload)=>{
  calls.push(name);
  if(name==='edit-text'){assert.equal(payload.change.before,para.text);return {record:{...t,textEdits:[payload.change]},info:{paragraphs:[{...para,text:payload.change.after}]}};}
  assert.equal(name,'save-text');assert.deepEqual(payload.baseline,t);return {record:{...t,fileId:'revised'}};
 };
 h.page.openClause();h.page.clauseText='验收后三十日付款';await h.page.applyClause();
 assert.equal(h.page.paragraph().text,'验收后三十日付款');assert.deepEqual(calls,['edit-text']);assert.equal(h.saved.length,0);
 await h.page.saveTemplate();assert.deepEqual(calls,['edit-text','save-text']);assert.equal(h.page.mode,'list');assert.equal(h.page.template.fileId,'revised');
});
