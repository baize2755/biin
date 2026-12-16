import {disclosureValues} from '../lib/project-disclosure.mjs';
import {calendarToday,shiftDay} from '../lib/calendar.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID,randomBytes} from 'node:crypto';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import {openHub,hubServer} from '../network/hub.mjs';
import {clean,checkMediaOrigin} from '../network/protocol.mjs';
import {createDrive} from '../cloud/drive.mjs';
import {createOpcNetwork} from '../cloud/opc-network.mjs';
import {cloudSecretStorage} from '../cloud/secrets.mjs';
import {publicTimeline} from '../lib/project-share.mjs';

test('能力卡引用只纳入当前工作室仍生效的分享并去重，不暴露链接',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'profile-refs-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const bridgeToken=randomBytes(32).toString('hex'),safe=cloudSecretStorage(bridgeToken);
 const save=cfg=>fs.writeFileSync(path.join(root,'opc-connection.bin'),safe.encryptString(JSON.stringify(cfg)));
 const drive={isSharedFile:(id,url)=>id==='active'&&url==='valid'};
 const opc=createOpcNetwork({store:{},root,bridgeToken,drive});
 const data={code:'156789',works:[{id:'active',url:'valid'},{id:'active',url:'valid'},{id:'old',url:'expired'},null]};
 assert.deepEqual(opc.worksReferences(),[]);
 save({...data,revoked:true});assert.deepEqual(opc.worksReferences(),[]);
 save({old:data});assert.deepEqual(opc.worksReferences(),[]);
 save(data);
 assert.deepEqual(opc.worksReferences(),[{fileId:'active',kind:'profile',id:'profile',title:'能力卡',detail:'个人主页作品'}]);
});

test('三家工作台与真实柏应 HTTP 服务 · 委托、进度补同步、隐私隔离、云盘交付和撤销',async t=>{
 const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'opc-project-share-'));
 const servers=[],dbs=[],original=process.env.BAICE_PUBLIC_ORIGIN;
 let hub;
 t.after(async()=>{
   if(original===undefined)delete process.env.BAICE_PUBLIC_ORIGIN;else process.env.BAICE_PUBLIC_ORIGIN=original;
   for(const srv of servers){srv.closeAllConnections();await new Promise(r=>srv.close(r))}
   for(const db of dbs)db.close();
   hub?.close();
   if(path.dirname(scratch)===path.resolve(os.tmpdir())&&path.basename(scratch).startsWith('opc-project-share-'))
     fs.rmSync(scratch,{recursive:true,force:true,maxRetries:8});
 });
 async function startServer(server){
   servers.push(server);server.listen(0,'127.0.0.1');await once(server,'listening');
   return 'http://127.0.0.1:'+server.address().port;
 }
 const envelopes=[];
 const origin=await startServer(hubServer({process(op,msg){envelopes.push(msg.data);return hub.process(op,msg)}}));
 hub=openHub(path.join(scratch,'hub'),{origin});
 async function workspace(name,records=[]){
   const root=path.join(scratch,name);fs.mkdirSync(root);
   const sqlite=new DatabaseSync(':memory:');dbs.push(sqlite);
   const store={sqlite,snapshot:()=>({records})};
   const drive=createDrive({store,root}),key=randomBytes(32).toString('hex');
   const opc=createOpcNetwork({root,store,drive,bridgeToken:key});
   const base=await startServer(createServer(async(req,res)=>{
    const actor=req.headers.authorization===key?{source:'local',roles:['admin']}:null;
    const route=req.url.replace(/^\/ledger/,'');
    if(!route.startsWith('/opc/'))return drive.handle({req,res,path:route,actor});
    let body='';for await(const b of req)body+=b;
    try{res.end(JSON.stringify(await opc.handle({method:req.method,path:route,body:body?JSON.parse(body):{},actor})))}
    catch(e){res.writeHead(e.status||500);res.end(JSON.stringify({error:e.message}))}
   }));
   const call=async(route,body)=>{
     process.env.BAICE_PUBLIC_ORIGIN=base;
     const resp=await fetch(base+'/ledger/'+route,{method:body?'POST':'GET',headers:{authorization:key,'content-type':'application/json'},body:JSON.stringify(body)});
     const data=await resp.json();
     if(!resp.ok)throw Object.assign(Error(data.error),{status:resp.status});
     return data;
   };
   const {me}=await call('opc/join',{name,invitation:hub.invite()});
   return {call,me,drive,opc,orders:async()=> (await call('opc/state')).orders};
 }
 const project={kind:'project',id:'SECRET-project-id',name:'SECRET-client-name',status:'制作中',budget:874153999,customer:'SECRET-customer'};
 const task={id:'SECRET-task',title:'SECRET-title',startDate:'2027-03-02',endDate:'2027-03-04',location:'SECRET-location',phase:'shoot',done:false};
 const plan={kind:'projectPlan',projectId:project.id,anchors:{signedAt:'2034-04-13',invoiceAt:'2034-04-14',plannedDelivery:'2027-03-30'},tasks:[task,{phase:'custom',startDate:'2034-04-15'},{...task,archived:true}],budget:{history:['SECRET-budget']},nodes:[{note:'SECRET-notes'}]};
 const records=[project,plan];
 const a=await workspace('柏策',records),b=await workspace('北双'),c=await workspace('第三方');
 const file=a.drive.put({bytes:Buffer.from('public project material'),name:'拍摄需求.txt',private:false});
 const link=await a.call('api/drive/share',{id:file.id,days:7});
 const work=b.drive.put({bytes:Buffer.from('public delivery'),name:'脚本.txt',private:false});
 const preview=await b.call('api/drive/share',{id:work.id,days:30});
 const bProfile=await b.call('opc/profile',{...b.me,portfolio:[{title:'作品',url:preview.url,fileId:work.id}],services:[{id:'cam',name:'摄影',unit:'天',group:'制作',priceCents:52000}]});
 assert.equal(bProfile.me.portfolio[0].fileId,work.id);
 assert.deepEqual(b.opc.worksReferences(),[{fileId:work.id,kind:'profile',id:'profile',title:'能力卡',detail:'个人主页作品'}]);
 assert.equal((await a.call('opc/state')).members.find(m=>m.code===b.me.code).portfolio[0].fileId,undefined);
 const projectView={name:'春季短片',brief:'江南水乡 30 秒品牌片',files:[{...link,name:file.name,localId:file.id}],timeline:publicTimeline(records,project.id),budget:'SECRET-amount'};
 const request={to:b.me.code,title:'现场摄制',scope:'提交拍摄素材',requestId:randomUUID(),projectId:project.id,projectView,amountCents:52000,due:'2027-03-05',payDue:'2027-03-09',lines:[{id:'cam',qty:1}],profileVersion:2};
 const sent=(await a.call('opc/order',request)).orders[0];
 const incoming=(await b.orders())[0];
 assert.equal(incoming.projectId,'');
 assert.equal(incoming.projectView.name,'春季短片');
 assert.equal(incoming.projectView.timeline.tasks.length,1);
 assert.equal(incoming.projectView.timeline.tasks[0].done,false);
 assert.equal(await (await fetch(incoming.projectView.files[0].url)).text(),'public project material');
 assert.deepEqual(await c.orders(),[]);
 const action=(client,o,action,extra={})=>client.call('opc/action',{action,id:o.id,version:o.version,requestId:randomUUID(),...extra}).then(s=>s.orders[0]);
 await assert.rejects(action(b,sent,'share',{projectView}),{status:403});
 await assert.rejects(action(c,sent,'unshare'),{status:404});
 await assert.rejects(a.call('opc/bind',{id:sent.id,projectId:''}),{status:403});
 task.done=true;task.endDate='2027-03-03';await a.opc.syncProjects();
 const updated=(await b.orders())[0];
 assert.equal(updated.version,1);
 assert.equal(updated.projectView.timeline.tasks[0].done,true);
 assert.equal(updated.projectView.timeline.tasks[0].end,'2027-03-03');
 const accepted=await action(b,incoming,'accept');
 plan.anchors.actualDelivery='2027-03-05';project.status='已完工';await a.orders();
 const changed=(await b.orders())[0].projectView.timeline;
 assert.equal(changed.milestones.actualDelivery,'2027-03-05');
 assert.equal(changed.stage,'已完工');
 const delivered=await action(b,accepted,'deliver',{url:preview.url,note:'交付 V1'});
 assert.equal(await (await fetch((await a.orders())[0].deliveries[0].url)).text(),'public delivery');
 let hidden=await action(a,delivered,'unshare');assert.equal((await b.orders())[0].projectView,undefined);
 await action(a,hidden,'share',{projectView:{name:'更新后的对外名称',brief:'重新共享'}});
 assert.equal((await b.orders())[0].projectView.name,'更新后的对外名称');
 await a.call('api/drive/revoke',{id:link.id});assert.equal((await fetch(link.url)).status,404);
 const text=JSON.stringify(envelopes);
 for(const value of ['SECRET-',file.id,work.id,link.id,preview.id,'874153999','2034-04-'])assert(!text.includes(value));
 assert.throws(()=>checkMediaOrigin('https://network.example.com',clean('order',request)));

 // 3.2: opt in to specific fields. Redacted items never reach the signing envelope.
 Object.assign(project,{name:'可以展示的项目名',contract:'120000.01',budget:'67000',contactId:'hidden-customer'});
 records.push({kind:'contact',id:project.contactId,name:'隐私客户',phone:'不公开的电话号码'});
 const fields=['contract','profit'],details=disclosureValues(records,project.id,fields);
 assert.equal(details.contract,12000001);
 const selective={name:project.name,fields,details,timeline:null};
 const last=(await a.orders())[0];
 await assert.rejects(action(a,last,'share',{projectView:selective}),{status:400});
 await assert.rejects(action(a,last,'share',{projectView:{...selective,confirmed:true,details:{...details,customer:'伪造'}}}),{status:409});
 await assert.rejects(action(a,last,'share',{projectView:{...selective,confirmed:true,fields:['secret']}}),{status:400});
 const visible=await action(a,last,'share',{projectView:{...selective,confirmed:true}});
 assert.deepEqual((await b.orders())[0].projectView.details,details);
 assert.equal(visible.projectView.name,project.name);
 assert.equal(visible.projectView.timeline,null);
 assert.equal(visible.projectView.details.budget,undefined);
 assert.equal(visible.projectView.details.customer,undefined);
 const sentText=JSON.stringify(envelopes);
 assert(!sentText.includes('不公开的电话号码')&&!sentText.includes('隐私客户')&&!sentText.includes('hidden-customer'));
 project.contract=220000;task.endDate='2027-03-04';await a.opc.syncProjects();
 const untouched=(await b.orders())[0].projectView;
 assert.equal(untouched.timeline,null);
 assert.equal(untouched.details.contract,12000001);
 const redacted=await action(a,visible,'share',{projectView:{name:'项目',timeline:null}});
 assert.equal((await b.orders())[0].projectView.details,undefined);
 assert.equal((await c.orders()).length,0);
 const cleared=await action(a,redacted,'unshare');await action(a,cleared,'approve');
 assert.equal((await b.orders())[0].projectView,undefined);

 // Work can span multiple days. Publish only occupied days; never transmit the underlying job title.
 const now=calendarToday(),start=shiftDay(now,4),end=shiftDay(now,7),later=shiftDay(now,10);
 const newOrder={...request,title:'独立测试委托',projectView:{name:'档期测试',timeline:null},workStart:start,workEnd:end,due:later,payDue:later};
 await assert.rejects(a.call('opc/order',{...newOrder,requestId:randomUUID(),workStart:later}),{status:400});
 const next=(await a.call('opc/order',{...newOrder,requestId:randomUUID()})).orders.find(o=>o.title===newOrder.title);
 const doAction=async(client,o,action,extra={})=>(await client.call('opc/action',{action,id:o.id,version:o.version,requestId:randomUUID(),...extra})).orders.find(i=>i.id===o.id);
 const accepted2=await doAction(b,next,'accept');
 const card=async()=> (await c.call('opc/state')).members.find(m=>m.code===b.me.code);
 assert.equal((await card()).busy,undefined);
 const pub=await b.call('opc/profile',{...bProfile.me,shareBusy:true,busy:[{start:now,end:later,title:'不公开个人日程'}]});
 assert.deepEqual(envelopes.findLast(packet=>packet.shareBusy===true).busy,[{start,end}]);
 const busy=await card();
 assert.deepEqual(busy.busy,[{start,end}]);
 assert(!JSON.stringify(busy).includes('独立测试委托'));
 assert(!JSON.stringify(envelopes).includes('不公开个人日程'));
 const proposal=await doAction(a,accepted2,'propose',{workStart:end,workEnd:later,due:later,payDue:later,deltaCents:0,note:'协商改期'});
 assert.equal(proposal.workStart,start);assert.equal(proposal.change.workStart,end);
 assert.deepEqual((await card()).busy,[{start,end}]);
 const updated2=await doAction(b,proposal,'acceptChange');
 assert.equal(updated2.workStart,end);assert.equal(updated2.workEnd,later);
 assert.deepEqual((await card()).busy,[{start:end,end:later}]);
 await b.call('opc/profile',{...pub.me,shareBusy:false});
 assert.equal((await card()).busy,undefined);
 await b.call('api/drive/revoke',{id:preview.id});
 assert.deepEqual(b.opc.worksReferences(),[]);
});
