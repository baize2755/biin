const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const out=process.env.CORE_BUILD_DIR||path.join(__dirname,'../.test-build');
const {deletionBlocker,requireUnchanged}=require(path.join(out,'RecordActions.js'));
const core=require(path.join(out,'LedgerCore.js'));
const forms=require(path.join(out,'RecordForms.js'));
const {generatedIdentifier}=require(path.join(out,'Identifiers.js'));
const entry={id:'e1',kind:'entry',doc:'OLD',date:'2026-11-04',type:'pay_vendor',contactId:'c1',projectId:'p1',amount:'1',evidence:'待补'};
test('standalone entry/project deletes are possible, references and drafts are blocked',()=>{
 const project={id:'p1',kind:'project'};
 assert.equal(deletionBlocker(entry,[entry],[]),'');assert.equal(deletionBlocker(project,[project],[]),'');
 assert.match(deletionBlocker(project,[project,entry],[]),/关联/);
 for(const key of ['entryId','invoiceEntryId','purchaseId'])assert.match(deletionBlocker(entry,[entry,{id:'r1',kind:'contractEvent',[key]:'e1'}],[]),/关联/);
 const draft={id:'x',recordJSON:JSON.stringify({id:'x',kind:'entry',projectId:'p1'})};assert.match(deletionBlocker(project,[project],[draft]),/草稿/);
 assert.match(deletionBlocker(entry,[entry],[{id:'e1',recordJSON:JSON.stringify(entry)}]),/草稿/);
});
test('concurrent edits and already missing records never become blind deletes',()=>{
 requireUnchanged(entry,{...entry});assert.throws(()=>requireUnchanged(entry,{...entry,amount:'2'}),/其他终端/);assert.throws(()=>requireUnchanged(entry,undefined),/不存在/);
});
test('saved internal identifiers survive input tampering while external invoice numbers remain editable',()=>{
 const i=Object.assign(new core.EntryInput(),entry,{doc:'TAMPERED',invoice:'NEW-INVOICE'});
 const records=[{id:'c1',kind:'contact',name:'供应商'},{id:'p1',kind:'project',code:'P001',name:'项目'}];
 const built=core.buildEntry(JSON.stringify(entry),i,records);assert.equal(built.doc,'OLD');assert.equal(built.invoice,'NEW-INVOICE');
 const p=Object.assign(new forms.ProjectInput(),{id:'p1',code:'TAMPERED',name:'项目',contract:'1',rate:'6'});
 assert.equal(forms.buildProjectRecord(JSON.stringify(records[1]),p,records).code,'P001');
});
test('new projects request a shared cloud number and keep their immutable record UUID',()=>{
 const id='12345678-1234-4123-8123-123456789abc';const input=Object.assign(new forms.ProjectInput(),{id,name:'新项目'});
 const result=forms.buildProjectRecord('',input,[]);assert.equal(result.code,'');assert.equal(result.id,id);
 const assigned={...result,code:'P003'};assert.equal(core.sameServerAssignedRecord(result,assigned,''),true);assert.equal(core.sameServerAssignedRecord(result,{...assigned,name:'其他修改'},''),false);assert.equal(core.sameServerAssignedRecord(result,assigned,JSON.stringify(result)),false);
 assert.equal(generatedIdentifier('entry',id,'2026-11-04'),'HM-20261104-12345678123441238123123456789ABC');
});
