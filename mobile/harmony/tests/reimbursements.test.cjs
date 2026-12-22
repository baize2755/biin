const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..'), out=process.env.CORE_BUILD_DIR;
const ts=require(path.join(path.dirname(process.env.TSC_PATH),'typescript.js'));
const forms=require(path.join(out,'ReimbursementForms.js'));

test('OCR 填票面字段，已填写的发生日、商家、金额及财务核对依旧由人确认',()=>{
 const source={...forms.blankExpense('expense-001'),date:'2026-10-24',amount:'30.00',merchant:'手填商家'};
 const reply={use:'invoice',fields:{invoiceNumber:'00000000000000000009',amount:'320',invoiceTax:'0',invoiceDate:'2026-11-06',date:'2026-11-06',merchant:'识别商家'}};
 const result=forms.applyVoucher(source,reply);
 assert.equal(result.amount,'30.00');assert.equal(result.date,'2026-10-24');assert.equal(result.invoiceDate,'2026-11-06');
 assert.equal(result.invoiceNumber,'00000000000000000009');assert.equal(result.invoiceTax,'0');
 assert.equal(result.merchant,'手填商家');assert.equal(result.vatReview,'待确认');assert.equal(result.incomeTaxReview,'待确认');
 assert.equal(result.receiptStatus,'已取得发票');assert.equal(source.receiptStatus,'待补票');
 const supplement=forms.applyVoucher({amount:'30.00',date:'2026-10-24'},reply,true);
 assert.equal(supplement.amount,'30.00');assert.equal(supplement.date,'2026-10-24');assert.equal(supplement.invoiceNumber,'00000000000000000009');
 assert.equal(supplement.merchant,undefined);
});

test('合计以分统计，员工垫付费和已关联的普通还款都返回同一报销单',()=>{
 assert.equal(forms.billTotal({lines:[{amount:'600.00'},{amount:'320.00'},{amount:'30.00'}]}),95000);
 assert.equal(forms.billTotal({lines:[{amount:'0.10'},{amount:'0.20'}]}),30);
 const bill={id:'reim-bill',kind:forms.REIMBURSEMENT_KIND,payment:{entryId:'ordinary-payment'}};
 assert.equal(forms.billIdForEntry([bill],{id:'ordinary-payment'}),bill.id);
 assert.equal(forms.billIdForEntry([bill],{id:'cost',reimbursementId:bill.id}),bill.id);
 assert.equal(forms.billIdForEntry([bill],{id:'unrelated'}),'');
});

function harness(){
 const file=path.join(root,'entry/src/main/ets/pages/Reimbursements.ets');
 const page=fs.readFileSync(file,'utf8').split('  @Builder')[0]
   .replace(/^\s*(?:@\w+(?:\([^\n]*?\))?\s*)+/gm,'').replace('struct Reimbursements','export class Reimbursements')+'\n}';
 const compiled=ts.transpileModule(page,{fileName:'Reimbursements.ts',reportDiagnostics:true,
   compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}});
 assert.deepEqual(compiled.diagnostics,[]);
 const apiCalls=[], recognitionCalls=[], localPicks=[];
 const files=[{id:'proof-1',name:'酒店.pdf',size:12},{id:'proof-2',name:'道具.pdf',size:13},{id:'proof-3',name:'停车.png',size:14}];
 const app={scope:'active',snapshot:{records:[]},async refresh(){},client:{
   async reimbursementReceipt(id){recognitionCalls.push(id);if(id==='proof-3')throw Error('识别不可用');
    return id==='proof-1'?{use:'invoice',label:'发票',fields:{invoiceNumber:'000000000600',date:'2026-11-06',category:'住宿',amount:'600.00',invoiceTax:'0.00'}}:{use:'evidence',label:'付款凭证',fields:{amount:'320.00',date:'2026-11-05',category:'道具'}};},
   async reimbursementCommand(input){apiCalls.push(input);return{bill:{...input,status:'draft',version:1},duplicates:[],payments:[],canReview:true};}
 }};
 let serial=0;
 const deps={'../services/AppController':{appController:app},'@kit.ArkUI':{router:{getParams:()=>({id:''})}},
  '@kit.ArkTS':{util:{generateRandomUUID:()=> 'expense-id-'+(++serial)}},'../services/HarmonyServices':{},'../services/VoucherPicker':{
   async pickVouchers(_context,_client,_capacity,active,onFile){localPicks.push('phone');for (const [index,file] of files.entries())if(active())await onFile(file,index+1,files.length);return [];}
  }};
 deps['../services/DriveService']={canUseDrive:()=>!!app.scope};
 const requireModule=name=>Object.hasOwn(deps,name)?deps[name]:require(path.join(out,path.basename(name)+'.js'));
 const module={exports:{}};
 const initialize=vm.runInThisContext('(function(exports,require,module,Scroller,Edge){\n'+compiled.outputText+'\n})');
 initialize(module.exports,requireModule,module,class {scrollEdge(){}},{Top:0});
 const controller=new module.exports.Reimbursements();
 Object.assign(controller,{alive:true,scope:'active',locked:false,visible:true,ready:true,context:{}});
 return {controller,app,apiCalls,recognitionCalls,localPicks};
}

async function waitIdle(page){for(let i=0;i<20&&page.progress;i++)await new Promise(setImmediate);assert.equal(page.progress,'');}
test('鸿蒙批量识别增加逐票明细，识别失败保留原件，保存只提交草稿',async()=>{
 const {controller:page,apiCalls}=harness();page.editDraft(false);page.draft.projectId='p';page.draft.contactId='c';
 page.importInvoices();await waitIdle(page);
 assert.equal(page.draft.lines.length,3);assert.deepEqual(page.draft.lines.map(line=>line.attachments[0].id),['proof-1','proof-2','proof-3']);
 assert.equal(page.draft.lines[0].date,'2026-11-06');assert.equal(page.draft.lines[1].category,'道具');assert.equal(page.draft.lines[1].attachments[0].use,'evidence');assert.equal(page.expanded,'');assert.equal(forms.billTotal(page.draft),92000);
 assert.equal(page.draft.lines[2].receiptStatus,'待补票');assert.match(page.error,/停车/);
 page.patchLine(page.draft.lines[2].id,'amount','30');page.saveDraft();await waitIdle(page);
 assert.equal(forms.billTotal(apiCalls[0]),95000);assert.equal(apiCalls[0].action,'save');assert.equal(apiCalls[0].expectedVersion,0);
 assert.equal(page.mode,'detail');
});

test('云盘选择沿用票据识别和人工保存，只传已转入的附件 ID',async()=>{
 const {controller:page,app,apiCalls,recognitionCalls,localPicks}=harness();
 page.editDraft(false);
 page.openCloudPicker('batch');
 assert.equal(page.cloudPickerOpen,true);
 page.useCloudVouchers([{id:'proof-1',name:'云盘发票.pdf',size:12}]);
 await waitIdle(page);
 assert.equal(page.cloudPickerOpen,false);
 assert.deepEqual(recognitionCalls,['proof-1']);
 assert.deepEqual(localPicks,[]);
 assert.deepEqual(apiCalls,[]);
 assert.equal(page.draft.lines[0].attachments[0].id,'proof-1');
 page.openCloudPicker('batch');
 app.scope='different-workspace';
 page.useCloudVouchers([{id:'foreign',name:'其他工作室.pdf',size:15}]);
 assert.deepEqual(recognitionCalls,['proof-1']);
});

test('铁路电子客票映射至费用，无票凭证保留待补票，重试不覆盖手填',()=>{
 const base=forms.blankExpense('rail');
 const ticket={use:'invoice',fields:{invoiceNumber:'00000000000000000010',category:'交通',purpose:'铁路客运 · 杭州 → 北京 · D18',amount:'299.00',date:'2026-11-22',invoiceDate:'2026-11-25'}};
 const line=forms.applyVoucher(base,ticket);assert.equal(line.invoiceDate,'2026-11-25');assert.equal(line.date,'2026-11-22');assert.equal(line.amount,'299.00');assert.equal(line.category,'交通');assert.equal(line.receiptStatus,'已取得发票');
 assert.equal(forms.applyVoucher({...line,amount:'199.00'},ticket).amount,'199.00');
 const receipt=forms.applyVoucher(base,{use:'evidence',fields:{amount:'30',category:'停车',invoiceNumber:'irrelevant',invoiceTax:'9'}});
 assert.equal(receipt.amount,'30');assert.equal(receipt.receiptStatus,'待补票');assert.equal(receipt.invoiceNumber,'');assert.equal(receipt.invoiceTax,'');assert.equal(base.amount,'');
});

test('鸿蒙核对两笔预支分摊后提交，状态不再进入还款流程',async()=>{
 const {controller:page,app,apiCalls}=harness();
 const bill={id:'advance-bill',status:'approved',version:2,lines:[{id:'cost',amount:'3680.00'}]};
 const allocations=[{id:'advance-1',amount:'3000.00'},{id:'advance-2',amount:'680.00'}];
 app.client.reimbursementCommand=async input=>{
  apiCalls.push(input);
  if(input.action==='preview-advance')return {preview:{allocations,expenses:[],remaining:'1320.00',revision:9}};
  return {bill:{...bill,status:forms.ADVANCE_SETTLED,version:3},canReview:true,advanceReceipt:{allocations,expenses:[]}};
 };
 page.confirm=async()=>true;
 page.install({bill,canReview:true,advanceOptions:{advances:[{id:'advance-1'},{id:'advance-2'}],expenses:[{id:'existing-cost'}],corrections:[]}});
 page.openAdvance();
 assert.equal(page.mode,'advance');
 assert.equal(page.existingWriteOff,true);
 assert.equal(page.advanceReady(),false);
 page.toggleAdvance('existing-cost',true,true);
 page.toggleAdvance('advance-1',true,false);
 page.toggleAdvance('advance-2',true,false);
 await page.confirmAdvance();await waitIdle(page);
 assert.deepEqual(apiCalls[0].advanceIds,['advance-1','advance-2']);
 assert.deepEqual(apiCalls[0].expenseIds,['existing-cost']);
 assert.equal(apiCalls[0].action,'preview-advance');
 assert.equal(page.advanceReview.remaining,'1320.00');
 await page.confirmAdvance();await waitIdle(page);
 assert.equal(apiCalls[1].action,'settle-advance');
 assert.equal(apiCalls[1].expectedRevision,9);
 assert.equal(page.mode,'detail');
 assert.equal(forms.billStatus(page.bill),'已用备用金核销');
 assert.equal(page.advanceIds.length,0);
});
