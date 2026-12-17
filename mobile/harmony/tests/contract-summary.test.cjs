const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const vm=require('node:vm');
const out=process.env.CORE_BUILD_DIR||path.join(__dirname,'../.test-build');
const {contractTotals}=require(path.join(out,'ContractSummary.js'));
const {workspaceUrl,workspaceReadyScript}=require(path.join(out,'ContractWorkspace.js'));
test('contract totals follow valid invoice colors, allocations and refund directions',()=>{
 const contract={id:'k1',kind:'contract',amount:'1060'};
 const rows=[{id:'e1',kind:'entry',type:'receive_advance'},{id:'e2',kind:'entry',type:'refund_advance'},
  {kind:'contractEvent',contractId:'k1',eventType:'payment',entryId:'e1',amount:'200'},
  {kind:'contractEvent',contractId:'k1',eventType:'payment',entryId:'e2',amount:'20'},
  {kind:'contractEvent',contractId:'k1',eventType:'payment',entryId:'missing',amount:'9999'},
  {kind:'contractEvent',contractId:'k1',eventType:'invoice',status:'有效',color:'蓝字',amount:'300'},
  {kind:'contractEvent',contractId:'k1',eventType:'invoice',status:'有效',color:'红字',amount:'50'},
  {kind:'contractEvent',contractId:'k1',eventType:'invoice',status:'作废',color:'蓝字',amount:'9999'}];
 assert.deepEqual({...contractTotals(contract,rows)},{amount:106000,paid:18000,invoiced:25000,remaining:88000});
});
test('contract entry uses the authenticated same-origin workspace and safely serializes target text',()=>{
 const origin='https://workspace.example.test';
 assert.equal(workspaceUrl(origin,'contracts'),origin+'/ledger/#contracts');
 assert.equal(workspaceUrl(origin,'else'),origin+'/ledger/');
 const script=workspaceReadyScript('contracts','id','HT-"\\\n');assert.doesNotThrow(()=>new Function(script));assert.ok(!script.includes('fetch('));
});
test('collaboration opens the selected workspace network route on the same authority',()=>{
 const origin='https://second-workspace.example.test:8443';
 assert.equal(workspaceUrl(origin,'opc-network'),origin+'/ledger/#network');
 const script=workspaceReadyScript('opc-network');
 let networkReady=false;
 const document={
  getElementById:id=>id==='root'?{children:[{}]}:null,
  querySelectorAll:()=>[],
  querySelector:selector=>selector==='#root .app-shell.baice-native'||(selector==='.op-net'&&networkReady)?{}:null
 };
 const window={location:{hash:'#network'},__nativeCodeObserver:{}};
 assert.equal(vm.runInNewContext(script,{document,window}),0);
 networkReady=true;
 assert.equal(vm.runInNewContext(script,{document,window}),1);
});
test('dynamic native field values use component props rather than builder value snapshots',()=>{
 const root=path.join(__dirname,'../entry/src/main/ets');const fields=fs.readFileSync(path.join(root,'components/FormFields.ets'),'utf8');
 const index=fs.readFileSync(path.join(root,'pages/Index.ets'),'utf8');
 assert.match(fields,/@Prop value: string/);assert.match(fields,/TextInput\(\{ text: this.value/);assert.match(fields,/Text\(this.value \|\|/);
 assert.ok(!/this\.(?:field|dateField|noteField|summaryCard)\(/.test(index));
 for(const name of ['formAmount','formDate','pendingFlowMonth','quickAccount','formCompletion'])assert.match(index,new RegExp('value:\\s*this\\.'+name+'[, }]'));
 assert.match(index,/Button\(this.entryMonthFilter \|\|/);
 assert.match(index,/value:\s*this.formDoc,\s*readOnly:\s*true/);assert.match(index,/value:\s*this.formCode,[^\n]*readOnly:\s*true/);
});
