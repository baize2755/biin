const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const c=require(path.join(process.env.CORE_BUILD_DIR||'../.test-build','LedgerCore.js'));
const {mergeRecognition}=require(path.join(process.env.CORE_BUILD_DIR||'../.test-build','Recognition.js'));
class Repo{
 constructor(drafts=[]){this.rows=new Map(drafts.map(d=>[d.scope+'|'+d.id,d]));this.history=[]}
 async put(d){this.rows.set(d.scope+'|'+d.id,structuredClone(d));this.history.push(d.state)}
 async list(scope){return [...this.rows.values()].filter(d=>d.scope===scope).map(d=>structuredClone(d))}
 async remove(id,scope){this.rows.delete(scope+'|'+id)}
}
class Cloud{
 constructor(records=[]){this.records=structuredClone(records);this.revision=4;this.calls=0;this.onSave=null;this.pages=0}
 async page(){this.pages++;return {records:structuredClone(this.records),revision:this.revision,next:null}}
 async save(revision,record){this.calls++;if(this.onSave)return this.onSave(revision,record);assert.equal(revision,this.revision);this.records=this.records.filter(r=>r.id!==record.id).concat([structuredClone(record)]);return ++this.revision}
}
const scope='https://workspace.example.test|owner';
const contact={id:'c1',kind:'contact',name:'供应商',role:'供应商'};
const project={id:'p1',kind:'project',name:'拍摄',code:'P1',rate:6,contract:'10600.00',budget:'5000.00'};
const makeEntry=()=>({id:'e1',kind:'entry',type:'vendor_bank',doc:'H1',date:'2026-11-03',amount:'106.00',rate:6,vat:'6.00',contactId:'c1',projectId:'p1',attachments:[],evidence:'待补'});
const input=()=>Object.assign(new c.EntryInput(),{id:'e1',type:'vendor_bank',doc:'H1',date:'2026-11-03',amount:'106.00',rate:'6',vat:'6.00',contactId:'c1',projectId:'p1'});
const invoice=()=>({auto_fill_allowed:true,document_type:'invoice',currency:'CNY',date:'2026-11-02',amount:'106.00',vat:'6.00',rate:'6',invoice:'00001234567890123456',needs_review:[],warnings:[]});

test('decimal amount parsing is exact, bounded and rejects excess precision',()=>{
 assert.equal(c.parseCents('0.29'),29);assert.equal(c.parseCents('10000000000.00'),1e12);assert.equal(c.parseCents('0',true),0);
 for(const value of ['0','-2','1e3','1.001','01.2','10000000000.01','NaN'])assert.throws(()=>c.parseCents(value));
 assert.equal(c.formatMoney(123456789),'1,234,567.89');
});
test('date and rate validators reject rollover dates and unsupported ranges',()=>{
 assert.equal(c.validDate('2024-02-29'),true);assert.equal(c.validDate('2026-02-29'),false);assert.equal(c.validDate('2026-13-01'),false);
 assert.equal(c.rateNumber('0'),0);assert.throws(()=>c.rateNumber('101'));assert.throws(()=>c.rateNumber('6e1'));
});
test('entry edit preserves all unknown cloud fields and attachment metadata',()=>{
 const original=makeEntry();original.future={version:9};original.attachments=[{id:'a',name:'原件',hash:'futurehash'}];
 const r=c.buildEntry(JSON.stringify(original),input(),[contact,project,original]);assert.deepEqual(r.future,{version:9});assert.equal(r.attachments[0].hash,'futurehash');assert.equal(r.amount,'106.00');
});
test('entry validation enforces contact, cost project and unique document number',()=>{
 const i=input();i.type='';assert.throws(()=>c.buildEntry('',i,[contact,project]));i.type='vendor_bank';i.contactId='';assert.throws(()=>c.buildEntry('',i,[project]));i.contactId='c1';i.projectId='';assert.throws(()=>c.buildEntry('',i,[contact,project]));i.projectId='p1';
 assert.throws(()=>c.buildEntry('',i,[contact,project,{...makeEntry(),id:'other'}]));
});
test('invoice fields on existing money entries remain editable',()=>{
 const old={...makeEntry(),type:'receive_advance',custom:true};const i=input();i.type='receive_advance';i.invoice='000123456789';assert.equal(c.buildEntry(JSON.stringify(old),i,[contact,project,old]).invoice,i.invoice);
});
test('dashboard does not label accrued or borrowed funds as cash income',()=>{
 const records=['sale_bank','sale_ar','receive_ar','receive_advance','refund_client','refund_advance','owner_loan','vendor_bank','pay_vendor','prepay_vendor','refund_vendor'].map((type,i)=>({...makeEntry(),id:'e'+i,type,amount:'100.00'}));
 assert.deepEqual(c.monthlyFlow(records,'2026-11'),[10000,20000]);assert.deepEqual(c.monthlyFlow(records,'2026-10'),[0,0]);
});
test('pagination restarts when revision changes, never merges inconsistent pages',async()=>{
 let calls=0;const cloud={page:async cursor=>{calls++;if(calls===1)return{records:[contact],revision:1,next:'c1'};if(calls===2)return{records:[project],revision:2,next:null};return{records:[contact,project],revision:2,next:null}}};
 const s=await c.pullSnapshot(cloud);assert.equal(calls,3);assert.equal(s.revision,2);assert.equal(s.records.length,2);
});
test('pagination rejects repeated cursor, duplicate IDs and nonstop revision churn',async()=>{
 await assert.rejects(()=>c.pullSnapshot({page:async()=>({records:[],revision:2,next:'same'})}));
 await assert.rejects(()=>c.pullSnapshot({page:async cursor=>({records:[contact],revision:2,next:cursor?null:'c1'})}));
 let n=0;await assert.rejects(()=>c.pullSnapshot({page:async()=>({records:[],revision:++n,next:'c1'})}));
});
test('new drafts write once and persist uncertain state before sending',async()=>{
 const cloud=new Cloud([contact,project]);const repo=new Repo([c.draftFor(scope,makeEntry())]);const result=await new c.SyncEngine(cloud,repo).sync(scope);
 assert.equal(cloud.calls,1);assert.equal((await repo.list(scope)).length,0);assert.deepEqual(repo.history,['uncertain']);assert.equal(result.revision,5);
});
test('timeout after server commit is reconciled by stable ID without a second write',async()=>{
 const cloud=new Cloud([contact,project]);const record=makeEntry();const repo=new Repo([c.draftFor(scope,record)]);const engine=new c.SyncEngine(cloud,repo);
 cloud.onSave=async(rev,r)=>{cloud.records.push(r);cloud.revision++;throw new c.LedgerError('timeout')};
 await assert.rejects(()=>engine.sync(scope));assert.equal((await repo.list(scope))[0].state,'uncertain');await engine.sync(scope);assert.equal(cloud.calls,1);assert.equal((await repo.list(scope)).length,0);
});
test('new ID collision never overwrites a different existing record',async()=>{
 const cloud=new Cloud([contact,project,{...makeEntry(),amount:'999.00'}]);const repo=new Repo([c.draftFor(scope,makeEntry())]);await new c.SyncEngine(cloud,repo).sync(scope);
 assert.equal(cloud.calls,0);assert.equal((await repo.list(scope))[0].state,'conflict');
});
test('remote edit conflicts with draft base and preserves both versions',async()=>{
 const old=makeEntry();const desired={...old,memo:'手机'};const cloud=new Cloud([contact,project,{...old,memo:'电脑'}]);const repo=new Repo([c.draftFor(scope,desired,JSON.stringify(old))]);
 await new c.SyncEngine(cloud,repo).sync(scope);assert.equal(cloud.calls,0);assert.equal((await repo.list(scope))[0].state,'conflict');assert.equal(cloud.records.at(-1).memo,'电脑');
});
test('409 unrelated change retries once using a fresh revision',async()=>{
 const cloud=new Cloud([contact,project]);const repo=new Repo([c.draftFor(scope,makeEntry())]);cloud.onSave=async(rev,r)=>{if(cloud.calls===1){cloud.revision++;throw new c.LedgerError('stale',409)}assert.equal(rev,5);cloud.records.push(r);return ++cloud.revision};
 await new c.SyncEngine(cloud,repo).sync(scope);assert.equal(cloud.calls,2);assert.equal((await repo.list(scope)).length,0);
});
test('409 concurrent edit of the same record never blindly retries',async()=>{
 const old=makeEntry(),cloud=new Cloud([contact,project,old]);const repo=new Repo([c.draftFor(scope,{...old,memo:'手机'},JSON.stringify(old))]);cloud.onSave=async()=>{cloud.records[2]={...old,memo:'电脑'};cloud.revision++;throw new c.LedgerError('stale',409)};
 await new c.SyncEngine(cloud,repo).sync(scope);assert.equal(cloud.calls,1);assert.equal((await repo.list(scope))[0].state,'conflict');
});
test('closed month and bad data retain blocked drafts',async()=>{
 for(const status of [423,400]){const cloud=new Cloud([contact,project]);cloud.onSave=async()=>{throw new c.LedgerError('拒绝',status)};const repo=new Repo([c.draftFor(scope,makeEntry())]);await new c.SyncEngine(cloud,repo).sync(scope);assert.equal((await repo.list(scope))[0].state,'blocked')}
});
test('auth loss stops sync and preserves uncertainty, never continues to next draft',async()=>{
 const cloud=new Cloud([contact,project]);cloud.onSave=async()=>{throw new c.LedgerError('登录过期',401)};const repo=new Repo([c.draftFor(scope,makeEntry()),c.draftFor(scope,{...makeEntry(),id:'e2'})]);await assert.rejects(()=>new c.SyncEngine(cloud,repo).sync(scope));assert.equal(cloud.calls,1);assert.equal((await repo.list(scope)).length,2);
});
test('drafts are synchronized contact → project → entry and isolated by scope',async()=>{
 const cloud=new Cloud([]);const repo=new Repo([c.draftFor(scope,makeEntry()),c.draftFor(scope,project),c.draftFor(scope,contact),c.draftFor('other',makeEntry())]);await new c.SyncEngine(cloud,repo).sync(scope);assert.deepEqual(cloud.records.map(r=>r.kind),['contact','project','entry']);assert.equal((await repo.list('other')).length,1);
});
test('missing parent record blocks child without an invalid request',async()=>{
 const cloud=new Cloud([]);const repo=new Repo([c.draftFor(scope,makeEntry())]);await new c.SyncEngine(cloud,repo).sync(scope);assert.equal(cloud.calls,0);assert.equal((await repo.list(scope))[0].state,'blocked');
});
test('simultaneous sync taps are serialized and cannot duplicate a save',async()=>{
 let unblock;const cloud=new Cloud([contact,project]);cloud.onSave=async(rev,r)=>{await new Promise(resolve=>unblock=resolve);cloud.records.push(r);return ++cloud.revision};const repo=new Repo([c.draftFor(scope,makeEntry())]);const engine=new c.SyncEngine(cloud,repo);const first=engine.sync(scope);await new Promise(resolve=>setImmediate(resolve));await assert.rejects(()=>engine.sync(scope));unblock();await first;assert.equal(cloud.calls,1);
});
test('successful write remains acknowledged if final refresh fails',async()=>{
 const cloud=new Cloud([contact,project]);const oldPage=cloud.page.bind(cloud);cloud.page=async()=>{if(cloud.calls)throw new c.LedgerError('network');return oldPage()};const repo=new Repo([c.draftFor(scope,makeEntry())]);await assert.rejects(()=>new c.SyncEngine(cloud,repo).sync(scope));assert.equal((await repo.list(scope)).length,0);assert.equal(cloud.records.length,3);
});
test('invoice merge preserves manual fields and leading zeros',()=>{
 const merged=mergeRecognition({date:'2026-11-03',amount:'200.00',vat:'',rate:'',invoice:'',memo:''},invoice(),['amount']);assert.equal(merged.values.amount,'200.00');assert.equal(merged.values.date,'2026-11-02');assert.equal(merged.values.invoice,'00001234567890123456');assert.deepEqual(merged.conflicts,['amount']);
});
test('uncertain or unsupported invoice fields never enter the form',()=>{
 const current={date:'2026-11-03',amount:'',vat:'',rate:'',invoice:'',memo:''};
 for(const bad of [{multiple_documents:true},{red_invoice:true},{currency:'USD'},{currency:''},{auto_fill_allowed:false}])assert.deepEqual(mergeRecognition(current,{...invoice(),...bad},[]).applied,[]);
 const merged=mergeRecognition(current,{...invoice(),needs_review:['amount','date'],vat:'-2',rate:'150'},[]);assert.equal(merged.values.amount,'');assert.equal(merged.values.date,current.date);assert.equal(merged.values.vat,'');assert.equal(merged.values.rate,'');
});

test('lost acknowledgement for a server-numbered project reconciles the existing UUID without another create',async()=>{const record={...project,id:'new-p',code:''};const cloud=new Cloud([]),repo=new Repo([c.draftFor(scope,record)]);cloud.onSave=async(revision,input)=>{cloud.records=[{...input,code:'P003'}];cloud.revision++;throw new c.LedgerError('保存响应丢失',504);};const engine=new c.SyncEngine(cloud,repo);await assert.rejects(engine.sync(scope),/保存响应丢失/);assert.equal((await repo.list(scope))[0].state,'uncertain');await engine.sync(scope);assert.equal(cloud.calls,1);assert.equal((await repo.list(scope)).length,0);assert.equal(cloud.records[0].code,'P003');});
