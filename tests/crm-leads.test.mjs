import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {initializeStore,OWNER} from '../desktop/store.mjs';
import {createAgencyCRM} from '../cloud/agency-crm.mjs';
import {requireLocalCommand} from '../cloud/agency-authority.mjs';

const rep={id:'rep',name:'销售甲',source:'local',permissions:['sales.read','sales.write']};
const other={...rep,id:'other'};
const admin={...rep,id:'boss',permissions:[...rep.permissions,'sales.approve','project.read','project.write']};
const readOnly={...rep,permissions:['sales.read']};
function setup(t){
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'crm-lead-'));
 const store=initializeStore(folder);
 t.after(()=>{store.close();fs.rmSync(folder,{recursive:true,force:true});});
 const saveOps=async ops=>{for(const {record} of ops){
   store.sqlite.prepare('INSERT INTO ledger_records VALUES(?,?,?,?,?)').run(OWNER,record.id,record.kind,JSON.stringify(record),new Date().toISOString());
 }};
 const crm=createAgencyCRM({store,saveOps,now:()=>Date.parse('2026-12-15T17:30:00Z')});
 const read=(actor=rep)=>crm.read(actor);
 const command=(input,actor=rep)=>crm.command(actor,{revision:read(actor).revision,...input});
 return {read,command,store,saveOps};
}
test('快速线索不会写往来方，私有可见范围和重复保存受约束',async t=>{
 const {read,command,store}=setup(t);
 for(const action of ['save_lead','archive_lead','touch_lead','convert_lead']){
   requireLocalCommand(rep,'crm',{action});
   assert.throws(()=>requireLocalCommand(readOnly,'crm',{action}),e=>e.status===403);
 }
 const payload={action:'save_lead',requestId:'lead-one',title:'活动拍摄',company:'客户 A',source:'朋友转介绍',person:'王同学',contact:'12345678900'};
 const {id}=await command(payload);
 assert.equal(store.snapshot().records.length,0);
 assert.equal(read().leads.length,1);
 assert.equal(read(other).leads.length,0);
 assert.equal(read(admin).leads.length,1);
 await assert.rejects(command(payload),e=>e.status===409);
 await assert.rejects(command({...payload,id},other),e=>e.status===404);
 await assert.rejects(command({...payload,id},readOnly),e=>e.status===403);
 await assert.rejects(command({...payload,id,followUpDate:'2026-02-31'}),e=>e.status===400);
 await command({action:'archive_lead',archived:true,id});
 await assert.rejects(command({action:'convert_lead',id,company:'客户 A'}),e=>e.status===409);
 await command({action:'archive_lead',archived:false,id});
 assert.equal(read().leads[0].status,'open');
});
test('跟进随线索转到商机，建立联系人及公司但没有收入，支持报价审批、赢单立项',async t=>{
 const {read,command,store}=setup(t);
 const {id}=await command({action:'save_lead',title:'展会拍摄',person:'李老师',contact:'li@example.test',expectedCents:1234567,notes:'1 个横版，2 个切版'});
 await command({action:'touch_lead',id,note:'已拿到需求',followUpDate:'2026-12-20'});
 const oldRevision=read().revision;
 await assert.rejects(command({action:'convert_lead',id,company:'工作室',stage:'won'}),e=>e.status===400);
 assert.equal(store.snapshot().records.length,0);
 const result=await command({action:'convert_lead',id,company:'工作室',createPerson:true,followUpDate:'2026-12-21'});
 const data=read();
 assert.equal(data.activities[0].date,'2026-12-16');
 assert.equal(data.activities[0].note,'已拿到需求');
 assert.equal(data.leads[0].status,'converted');
 assert.equal(data.people[0].email,'li@example.test');
 assert.equal(data.opportunities[0].followUpDate,'2026-12-21');
 assert.equal(data.opportunities[0].personId,data.people[0].id);
 assert.equal(data.opportunities[0].expectedCents,1234567);
 assert.equal(data.opportunities[0].brief.notes,'1 个横版，2 个切版');
 assert.deepEqual(store.snapshot().records.map(r=>r.kind),['contact']);
 await assert.rejects(command({action:'convert_lead',id,company:'工作室'}),e=>e.status===409);
 await assert.rejects(command({action:'touch_lead',id,revision:oldRevision,note:'重复'}),e=>e.status===409);
 const quote=await command({action:'save_quote',opportunityId:result.id,title:'展会报价',items:[{service:'摄影',unit:'天',quantity:2,unitPriceCents:135000}]});
 await command({action:'submit_quote',id:quote.id});
 await command({action:'approve_quote',id:quote.id},admin);
 await command({action:'mark_won',id:result.id},admin);
 assert.equal(read().opportunities[0].stage,'won');
 assert.deepEqual(store.snapshot().records.map(r=>r.kind).sort(),['contact','project']);
});
test('转为现有客户时复用原档案，重名不能静默改写客户与联系人',async t=>{
 const {read,command}=setup(t);
 const client=await command({action:'save_client',name:'客户甲',notes:'不覆盖'});
 const person=await command({action:'save_person',clientId:client.id,name:'王经理',phone:'111111'});
 const lead=await command({action:'save_lead',title:'新线索',person:'王经理',contact:'222222'});
 await assert.rejects(command({action:'convert_lead',id:lead.id,company:'客户甲'}),e=>e.status===409);
 await assert.rejects(command({action:'convert_lead',id:lead.id,clientId:client.id,createPerson:true}),e=>e.status===409);
 const converted=await command({action:'convert_lead',id:lead.id,clientId:client.id,personId:person.id});
 assert.equal(converted.clientId,client.id);
 assert.equal(read().clients.length,1);
 assert.equal(read().clients[0].notes,'不覆盖');
 assert.equal(read().people.length,1);
 assert.equal(read().people[0].phone,'111111');
});