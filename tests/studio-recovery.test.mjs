import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import fs from 'node:fs';
import path from 'node:path';
import {firstOwnerFixture,firstOwnerForm} from './first-owner-https-fixture.mjs';
import {sampleContract} from './contract-review-sample.mjs';
import {onlineBackup} from '../lib/online-backup.mjs';
import {restore} from '../tools/safecopy.mjs';
import {LocalStore} from '../desktop/store.mjs';
import {studioPitch} from '../cloud/pitch-desk.mjs';
import {createInsights} from '../cloud/insights.mjs';

test('整套备份 · 共担约定与凭据、助手授权和待核对来稿恢复到新目录，临时对话不恢复',async t=>{
 const app=await firstOwnerFixture(t,{managed:true,mockStudioModel:true});if(!app)return;
 const post=(route,body,headers={})=>app.public('/ledger/'+route,{method:'POST',body,headers});
 const cookie=r=>r.headers['set-cookie'][0].split(';')[0];
 const setup=await post('auth/setup',{token:await app.issue()});
 const welcome=await post('auth/setup/complete',firstOwnerForm,{Cookie:cookie(setup)});
 const headers={Cookie:cookie(welcome)};
 async function send(route,body){
   const r=await post('api/'+route,body,headers);
   assert.equal(r.status,200,r.data?.error||route);return r.data;
 }
 const prefs=await send('mobile/insights',{action:'settings'});
 const changed=await send('mobile/insights',{...prefs,action:'configure',enabled:true,financial:false,modules:['calendar']});
 assert.equal(changed.enabled,true);
 const request=randomUUID(),question='明天有活吗？临时对话编号'+request;
 await send('mobile/insights',{action:'ask',id:request,text:question});
 const {id:leadId}=await send('crm',{action:'save_lead',title:'仅用于恢复测试的包装设计'});
 await send('crm',{action:'touch_lead',id:leadId,note:'拿到色样',phase:'proposal',next:'定版'});
 const opts={audience:'local',expectedCode:'local',leadId};
 const create={...opts,kind:'create',title:'打样',confirmed:true,loss:'shared',budgetCents:1000000,requestId:randomUUID()};
 const {item}=await send('opc/pitches',create);
 const step=(p,body)=>send('opc/pitches',{...opts,id:p.id,version:p.version,requestId:randomUUID(),...body});
 const task=await step(item,{kind:'task',type:'vendor',label:'纸样',fee:800000,vendor:'打样人',scope:'纸样与印刷'});
 const taskId=task.item.tasks[0].id;
 const sent=await step(task.item,{kind:'deliver',task:taskId,note:'已交付初版'});
 const accepted=await step(sent.item,{kind:'approve',task:taskId,note:'确认纸样'});
 assert.equal(accepted.item.mine.share,800000);
 const contract=body=>send('mobile/contract-review',body);
 const {proof}=await contract({action:'status'}),id=randomUUID(),bytes=sampleContract();
 await contract({action:'start',content:bytes.toString('base64'),from:'供应商',role:'甲方',
   name:'设计服务.docx',id,confirmed:true,proof});
 let result;
 for(let n=0;n<80;n++){
   result=await contract({action:'read',id});
   if(result.done)break;
   await delay(30);
 }
 assert.ok(result.item?.pending,result.message);
 const root=app.dataRoot,dir=path.dirname(root),archive=path.join(dir,'synthetic.baice'),
       destination=path.join(dir,'recovered'),password=randomUUID();
 const info=await onlineBackup({root,archive,password});
 assert.equal(restore({archive,password,destination}).files,info.files);
 const store=new LocalStore(path.join(destination,'data'));
 try{
   const issued=store.sqlite.prepare('SELECT * FROM agency_insight_preferences').all();
   assert.equal(issued.length,1);
   const actor={source:'local',id:issued[0].owner,roles:['admin'],isWorkspaceOwner:true,
     permissions:['settings.manage','accounts.manage','finance.read','procurement.approve','project.read']};
   const insights=createInsights({store,connection:()=>randomUUID(),status:()=>({}),terms:()=>null});
   const run=body=>insights.handle({session:randomUUID(),actor,verify:async()=>actor,body});
   const cfg=await run({action:'settings'});
   assert.equal(cfg.enabled,false);assert.equal(cfg.changed,true);
   assert.deepEqual(cfg.modules,['calendar']);
   assert.equal((await run({action:'resume',ids:[request]})).valid,false);
   const list=await studioPitch({store,body:{kind:'list',leadId,audience:'local'}});
   assert.equal(list.items.length,1);assert.equal(list.items[0].source,leadId);
   const restored=await studioPitch({store,body:create});
   assert.equal(restored.item.id,item.id);
   assert.deepEqual(restored.item.mine,accepted.item.mine);
   assert.deepEqual(restored.item.log,accepted.item.log);
   const tpl=store.snapshot().records.find(r=>r.id===result.item.id);
   assert.equal(tpl.fields.length,result.item.fields);
   assert.equal(tpl.screening.sha,result.item.review.sha);
   assert.ok(!tpl.screening.confirmedAt);
   const file=store.sqlite.prepare('SELECT object_key FROM ledger_uploads WHERE id=?').get(tpl.fileId);
   assert.deepEqual(fs.readFileSync(store.filePath(file.object_key)),bytes);
   assert.ok(!fs.readFileSync(path.join(destination,'data','filmledger.sqlite3')).includes(Buffer.from(question)));
   assert.equal(store.snapshot().records.filter(r=>r.kind==='entry'||r.kind==='contract').length,0);
 }finally{store.close()}
});
