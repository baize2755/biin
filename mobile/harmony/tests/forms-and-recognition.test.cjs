const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const out=process.env.CORE_BUILD_DIR||path.resolve(__dirname,'../.test-build');
const core=require(path.join(out,'LedgerCore.js'));
const catalog=require(path.join(out,'BusinessCatalog.js'));
const forms=require(path.join(out,'RecordForms.js'));
const recognition=require(path.join(out,'Recognition.js'));
const policy=require(path.join(out,'WebPolicy.js'));
const contact={id:'c1',kind:'contact',name:'测试供应商',role:'供应商'};
const project={id:'p1',kind:'project',name:'测试拍摄',code:'P1',contract:'1060',budget:'500',rate:6};
const entry=key=>Object.assign(new core.EntryInput(),{id:'e1',date:'2026-11-04',doc:'TEST-1',type:key,amount:'1060',contactId:'c1',projectId:'p1',rate:'6',vat:'60'});
const invoice=()=>({auto_fill_allowed:true,document_type:'invoice',currency:'CNY',amount:'1060',vat:'60',rate:'6',date:'2026-11-04',invoice:'00012345678901234567',memo:'拍摄费',needs_review:[],warnings:[]});

test('the full native catalog matches the separately retained cloud 1.3.4 business contract',()=>{
 const rows=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/cloud-business-types.json'),'utf8'));
 assert.equal(catalog.ENTRY_TYPES.length,45);
 assert.deepEqual(catalog.ENTRY_TYPES.map(t=>[t.key,t.title,t.group,t.note,t.mode]),rows);
 assert.equal(new Set(catalog.ENTRY_TYPES.map(t=>t.key)).size,45);
 assert.equal(catalog.businessGroups().length,6);
});

for(const type of catalog.ENTRY_TYPES){
 test('native form can build the cloud-supported scenario '+type.key,()=>{
  const result=core.buildEntry('',entry(type.key),[contact,project]);
  assert.equal(result.type,type.key);assert.equal(result.contactId,'c1');assert.equal(result.amount,'1060.00');
 });
}
test('group selection and search reach less common business types',()=>{
 assert.ok(catalog.businessChoices('税费社保','').some(t=>t.key==='deduct_vat'));
 assert.ok(catalog.businessChoices('','预付款').some(t=>t.key==='refund_advance'));
 assert.equal(catalog.businessChoices('','definitely-missing').length,0);
});
test('new project-cost scenarios require a project and original-rate scenarios reject missing rates',()=>{
 for(const key of ['vendor_ap','settle_prepay']){const input=entry(key);input.projectId='';assert.throws(()=>core.buildEntry('',input,[contact,project]),/必须关联项目/);}
 for(const key of ['advance_vat','defer_vat']){const input=entry(key);input.rate='0';assert.throws(()=>core.buildEntry('',input,[contact,project]),/原适用税率/);}
});
test('a mode change removes stale tax flags while sale and cost amounts are bounded',()=>{
 const old={...core.buildEntry('',entry('vendor_bank'),[contact,project]),deductible:true};
 const input=entry('pay_vendor');
 const result=core.buildEntry(JSON.stringify(old),input,[contact,project]);
 assert.equal(result.deductible,false);assert.equal(result.vat,'');assert.equal(result.rate,0);
 const bad=entry('vendor_bank');bad.vat='1061';assert.throws(()=>core.buildEntry('',bad,[contact,project]),/不能大于/);
});
test('the no-invoice evidence status survives native editing',()=>{
 const input=entry('pay_vendor');input.evidence='无需发票';
 assert.equal(core.buildEntry('',input,[contact,project]).evidence,'无需发票');
});
test('an entry cannot associate a contract belonging to a different project or contact',()=>{
 const input=entry('sale_bank');input.contractId='k1';
 const contract={id:'k1',kind:'contract',projectId:'other',contactId:'c1'};
 assert.throws(()=>core.buildEntry('',input,[contact,project,contract]),/不一致/);
 contract.projectId='p1';assert.equal(core.buildEntry('',input,[contact,project,contract]).contractId,'k1');
});
test('contact editing round trips complete invoicing and mailing data without numeric conversion',()=>{
 const input=Object.assign(new forms.ContactInput(),{id:'c1',name:'测试供应商',role:'供应商',taxId:'001234567890ABC',address:'注册地址',phone:'010-00000000',bank:'测试银行支行',bankAccount:'00123456789012345678',representative:'代表',mailAddress:'邮寄地址',contactName:'联系人',contactPhone:'0013800000000',postcode:'001234',note:'合作备注'});
 const original={...contact,future:{version:4}};
 const result=forms.buildContactRecord(JSON.stringify(original),input,[original]);
 for(const key of ['taxId','address','phone','bank','bankAccount','representative','mailAddress','contactName','contactPhone','postcode','note'])assert.equal(result[key],input[key]);
 assert.deepEqual(result.future,{version:4});assert.equal(result.bankAccount,'00123456789012345678');
});
test('duplicate contact names and malformed edits are blocked locally',()=>{
 const input=Object.assign(new forms.ContactInput(),{id:'c2',name:'测试供应商',role:'供应商'});
 assert.throws(()=>forms.buildContactRecord('',input,[contact]),/同名/);
 assert.throws(()=>forms.buildContactRecord(JSON.stringify(contact),input,[]),/不匹配/);
 input.name='新供应商';input.note='x'.repeat(4001);assert.throws(()=>forms.buildContactRecord('',input,[]),/最多/);
});
test('project forms preserve unknown fields and store the real client, completion date, status and note',()=>{
 const input=Object.assign(new forms.ProjectInput(),{id:'p1',name:'更新项目',code:'P1',contactId:'c1',contract:'1060',budget:'500',rate:'6',status:'已完工',completionDate:'2026-11-04',note:'已交付'});
 const result=forms.buildProjectRecord(JSON.stringify({...project,custom:{retained:true}}),input,[contact,project]);
 assert.equal(result.contactId,'c1');assert.equal(result.completionDate,'2026-11-04');assert.equal(result.status,'已完工');assert.equal(result.note,'已交付');assert.deepEqual(result.custom,{retained:true});
 input.completionDate='2026-02-30';assert.throws(()=>forms.buildProjectRecord('',input,[contact]),/日期无效|结转日无效/);
});
test('pending contact and project references can be used offline without treating pending entries as posted data',()=>{
 const pending={id:'c2',kind:'contact',name:'离线供应商',role:'供应商'};
 const records=forms.referenceRecords([contact,project],[pending,{id:'e2',kind:'entry',amount:'100'}]);
 assert.equal(records.length,3);assert.ok(records.some(r=>r.id==='c2'));assert.ok(!records.some(r=>r.id==='e2'));
 const input=entry('vendor_bank');input.contactId='c2';assert.equal(core.buildEntry('',input,records).contactId,'c2');
});
test('tax scenarios adopt tax amount instead of the gross invoice total',()=>{
 for(const key of ['deduct_vat','transfer_vat','advance_vat','defer_vat']){
  const projected=recognition.recognitionForEntry(invoice(),key);
  assert.equal(projected.amount,'60');
  const merged=recognition.mergeRecognition({date:'',amount:'',vat:'',rate:'',invoice:'',memo:''},projected,[]);
  assert.equal(merged.values.amount,'60');
 }
});
test('an unselected scene or uncertain invoice tax never implicitly supplies a tax amount',()=>{
 assert.equal(recognition.recognitionForEntry(invoice(),'').amount,'');
 assert.equal(recognition.recognitionForEntry({...invoice(),needs_review:['vat']},'deduct_vat').amount,'');
 assert.equal(recognition.recognitionForEntry({...invoice(),vat:'0'},'deduct_vat').amount,'');
 assert.equal(recognition.recognitionForEntry(invoice(),'sale_bank').amount,'1060');
});
const doc=(number,amount=1060)=>({kind:'invoice',currency:'CNY',invoiceNumber:number,totalAmount:amount,netAmount:amount-60,taxAmount:60,taxRate:6,issueDate:'2026-11-04',summary:'测试票据',seller:{name:'测试供应商',taxId:'TAX-1',bankAccount:'000123'},buyer:{name:'测试客户'},confidence:{totalAmount:.99,taxAmount:.99,taxRate:.99,invoiceNumber:.99,issueDate:.99,summary:.99},warnings:[]});
test('selecting a document exposes only that document and never sums a multi-invoice attachment',()=>{
 const result={documents:[doc('000123456789'),doc('000987654321',2120)],attachment_id:'a1'};
 const selected=recognition.selectRecognizedDocument(result,1);
 assert.equal(selected.amount,'2120');assert.equal(selected.invoice,'000987654321');assert.equal(selected.multiple_documents,false);assert.equal(selected.seller_details.bankAccount,'000123');
 assert.throws(()=>recognition.selectRecognizedDocument(result,2));
});
test('red, foreign-currency and inconsistent selected documents still cannot auto-fill',()=>{
 for(const change of [{redInvoice:true},{currency:'USD'},{inconsistent:true},{netAmount:-1}]){
  const selected=recognition.selectRecognizedDocument({documents:[{...doc('000123456789'),...change}]},0);
  assert.equal(selected.auto_fill_allowed,false);
 }
});
test('receipt documents do not acquire inferred invoice tax or rates',()=>{
 const selected=recognition.selectRecognizedDocument({documents:[{...doc('000123456789'),kind:'receipt',paymentDate:'2026-11-03'}]},0);
 assert.equal(selected.date,'2026-11-03');assert.equal(selected.vat,'');assert.equal(selected.rate,'');
});
test('recognition undo retains subsequent manual changes',()=>{
 const result=recognition.undoRecognition({amount:'99',invoice:'000123',memo:'人工摘要'},{amount:'',invoice:'',memo:''},{amount:'1060',invoice:'000123',memo:'票面摘要'},['amount','memo']);
 assert.deepEqual(result,{amount:'99',invoice:'',memo:'人工摘要'});
});
test('counterparty matching prioritizes tax ID and refuses conflicting same-name records',()=>{
 const result={...invoice(),seller_details:{name:'同名公司',taxId:'TAX-1'}};
 const records=[{id:'wrong',kind:'contact',name:'同名公司',taxId:'TAX-2'},{id:'right',kind:'contact',name:'更名公司',taxId:'TAX-1'}];
 assert.equal(recognition.matchReceiptContact(result,'vendor_bank',records),'right');
 assert.equal(recognition.matchReceiptContact(result,'vendor_bank',[records[0]]),'');
 assert.equal(recognition.matchReceiptContact(result,'vendor_bank',[records[1],{...records[1],id:'duplicate'}]),'');
});
test('workbench navigation and downloads never allow lookalike hosts, external protocols or credentials',()=>{
 const origin='https://workspace.example.test';
 for(const url of ['https://workspace.example.test.evil.test/','https://workspace.example.test:8443/','http://workspace.example.test/','javascript:alert(1)','https://workspace.example.test@evil.test/','file:///an-outside-file','blob:https://evil.test/x'])assert.equal(policy.allowedWorkbenchUrl(origin,url),false,url);
 assert.equal(policy.allowedWorkbenchUrl(origin,policy.workbenchUrl(origin)),true);
 assert.equal(policy.allowedDownloadUrl(origin,'blob:'+origin+'/01234567-89ab-cdef-0123-456789abcdef'),true);
 assert.equal(policy.allowedDownloadUrl(origin,'blob:'+origin+'/report'),false);
 assert.equal(policy.allowedDownloadUrl(origin,origin+'/ledger/access/'),false);
 assert.equal(policy.allowedWorkbenchUrl(origin,origin+'/ledger/internal/summary'),false);
 assert.equal(policy.allowedDownloadUrl(origin,'about:blank'),false);
 const cookie='baice_0123456789abcd='+'A'.repeat(43);
 assert.equal(policy.workbenchCookie(cookie),cookie+'; Path=/ledger; Secure; HttpOnly; SameSite=Lax');
 assert.throws(()=>policy.workbenchCookie(cookie+'; Domain=evil.test'));
});
test('download names cannot escape the cache directory and load errors are actionable',()=>{
 assert.ok(!/[\\/\u0000]/.test(policy.safeDownloadName('../../some/secret\u0000.pdf')));
 assert.equal(policy.safeDownloadName('...'),'柏应工作台附件');
 assert.match(policy.webLoadError(401),/登录/);assert.match(policy.webLoadError(404),/路由/);assert.match(policy.webLoadError(503),/服务/);
});
