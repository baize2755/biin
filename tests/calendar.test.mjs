import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {Readable} from 'node:stream';
import {calendarRows,calendarToday,gridDays,calendarConflicts,calendarBusy,timeOverlap,shiftDay} from '../lib/calendar.mjs';
import {emptyPlan} from '../lib/project-lifecycle.mjs';
import {createCalendar,personalCalendar,rememberCalendarOrders,taskChange} from '../cloud/calendar.mjs';
const today=calendarToday(),day=n=>shiftDay(today,n);
const me='123456',them='456789';
const order={id:'j1',title:'委托研讨',from:them,to:me,status:'accepted',version:1,due:day(9),payDue:day(28),workStart:day(7),workEnd:day(8)};
const admin={source:'local',roles:['admin'],permissions:['project.read','project.write','sales.read','sales.write']};
function records(){
 const p={kind:'project',id:'p1',name:'样片A <script>',contactId:'customer',status:'制作中'};
 const plan=emptyPlan(p.id);
 const task=(id,start,end,phase,rest)=>({id,title:'工作'+id,startDate:day(start),endDate:day(end),phase,...rest});
 plan.tasks=[
   task('1',-2,-2,'creative',{done:true}),task('2',-1,-1,'custom',{actualDate:day(-1)}),
   task('3',0,0,'preproduction'),task('4',1,2,'shoot'),task('5',4,4,'delivery'),
   task('6',5,5,'edit',{archived:true}),{id:'7',title:'待安排',phase:'custom',startDate:'',endDate:''}
 ];
 const milestone={id:'n1',title:'开拍日前一天',category:'receivable',anchor:'shootStart',offsetDays:-1,status:'open',calendarMode:'calendar',amountCents:12345678,amountMode:'fixed',entryAllocations:[]};
 plan.nodes=[milestone,{...milestone,id:'n2',title:'不可调整',dueOverride:day(6)}];
 return [p,plan];
}
function mock(t,options={}){
 const sqlite=new DatabaseSync(':memory:');t.after(()=>sqlite.close());
 const data=records();
 let version=9;
 const store={sqlite,revision:()=>version,snapshot:()=>({records:data})};
 const saveOps=async([op],rev)=>{assert.equal(rev,version++);data[1]=op.record};
 const calendar=createCalendar({store,saveOps,...options});
 async function api(path,body,actor=admin,method=body?'POST':'GET'){
  const req=Object.assign(Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]),{method,socket:{localPort:8999},headers:{'content-type':'application/json'}});
  let result,headers;
  const res={writeHead(status,h){assert.equal(status,200);headers=h},end(v){result=v?.toString()}};
  await calendar.handle({path:path[0]==='/'?path:'/api/calendar/'+path,actor,req,res});
  return path.startsWith('/share/')?{html:result,headers}:JSON.parse(result);
 }
 return {store,api,data};
}
test('Shanghai date grids, leap days and date guards',()=>{
 assert.equal(shiftDay('2028-02-28',1),'2028-02-29');
 assert.equal(shiftDay('2027-02-28',1),'2027-03-01');
 assert.equal(shiftDay('',1),'');
 assert.equal(gridDays('2026-03-25').length,42);
 assert.equal(gridDays('2026-03-25')[0],'2026-02-23');
 assert.equal(gridDays('2026-12-20').length,35);
 assert.deepEqual(calendarConflicts(records(),[],me,'bad-date'),[]);
});
test('scheduling views distinguish incoming, outgoing, invitations, and date-only legacy orders',()=>{
 const orders=[order,{...order,id:'j2',status:'invited'},{...order,id:'j3',to:them,from:me},{...order,id:'j4',status:'declined'},{...order,id:'j5',to:'000003'},{...order,id:'j6',workStart:'',workEnd:'',change:true}];
 const rows=calendarRows([],orders,me).filter(x=>x.kind==='order');
 assert.deepEqual(rows.map(r=>r.ref),['j1','j2','j3','j6']);
 assert.equal(rows[1].pending,true);
 assert.equal(rows[3].editable,false);
 assert.equal(rows[3].start,order.due);
 assert.deepEqual(calendarConflicts([],orders,me,day(8)).map(r=>r.ref),['j1']);
 assert.deepEqual(calendarConflicts([],orders,me,day(7),day(8),'j1'),[]);
 assert.deepEqual(calendarConflicts([],orders,them,day(8)).map(r=>r.ref),['j3']);
});
test('only occupied dates are merged/projected, clipped at 180 days',()=>{
 const personal=[{title:'隐私',id:'s',start:day(-5),end:day(2)},{title:'空闲',id:'f',start:day(3),end:day(3),busy:false},{title:'时间范围',id:'m',start:day(177),end:day(195)}];
 assert.deepEqual(calendarBusy(records(),[order],me,personal),[{start:today,end:day(2)},{start:day(4),end:day(4)},{start:day(7),end:day(8)},{start:day(177),end:day(179)}]);
 const a={id:'a',busy:true,start:today,end:today,fromTime:'09:15',toTime:'10:00'};
 assert(!timeOverlap(a,{...a,id:'b',fromTime:'10:00',toTime:'10:30'}));
 assert(timeOverlap(a,{...a,id:'c',fromTime:'09:59',toTime:'10:30'}));
 assert(!timeOverlap(a,a));
});
test('edit one date or shift later/all pending tasks, preserve actuals and recalculate derived milestones',()=>{
 const raw=records(),original=structuredClone(raw);
 const req={projectId:'p1',id:'4',start:day(6),end:day(7)};
 const one=taskChange(raw,req),tail=taskChange(raw,{...req,scope:'tail'}),all=taskChange(raw,{...req,scope:'all'});
 assert.equal(one.tasks[3].startDate,day(6));assert.equal(one.tasks[4].startDate,day(4));
 assert.equal(tail.tasks[2].startDate,today);assert.equal(tail.tasks[4].startDate,day(9));
 assert.equal(all.tasks[2].startDate,day(5));assert.equal(all.tasks[4].startDate,day(9));
 for(const idx of [0,1,5,6])assert.deepEqual(all.tasks[idx],raw[1].tasks[idx]);
 assert.deepEqual(all.tasks[3].overrides,{startDate:true,endDate:true});
 const rows=calendarRows([raw[0],all]);
 assert.equal(rows.find(r=>r.ref==='n1').start,day(5));
 assert.equal(rows.find(r=>r.ref==='n2').start,day(6));
 assert.deepEqual(raw,original);
 assert.throws(()=>taskChange(raw,{...req,id:'1'}),/不可改期/);
 assert.throws(()=>taskChange(raw,{...req,end:day(9),scope:'all'}),/持续天数/);
 assert.throws(()=>taskChange(raw,{...req,start:'2026-02-31'}),/结束日期/);
 const added=taskChange([raw[0]],{projectId:'p1',title:'添加拍摄',phase:'shoot',start:today,end:today});
 assert.equal(added.tasks[0].title,'添加拍摄');
});
test('reject stale project or personal edits and malformed times before commit',async t=>{
 const {api,store}=mock(t);
 await assert.rejects(api('state',undefined,{...admin,roles:['member']}),{status:403});
 const personal={title:'私密个人日程',start:today,end:today,fromTime:'09:00',toTime:'10:00',personalVersion:0};
 await assert.rejects(api('personal',{...personal,toTime:'09:00'}),{status:400});
 await api('personal',personal);assert.equal(personalCalendar(store).length,1);
 await assert.rejects(api('personal',personal),{status:409});
 const p=personalCalendar(store)[0];
 await api('personal',{id:p.id,personalVersion:1,remove:true});assert.equal(personalCalendar(store).length,0);
 const change={projectId:'p1',revision:9,id:'4',start:day(6),end:day(7),scope:'tail'};
 await api('task',change);assert.equal((await api('state')).events.find(e=>e.ref==='5').start,day(9));
 await assert.rejects(api('task',change),{status:409});
});
test('CRM follow-up command forwards expected version, private fields are not exposed',async t=>{
 let input;
 const crm={read:()=>({revision:8,leads:[{id:'c1',title:'线索跟进',status:'open',person:'姓名私密',followUpDate:today}],opportunities:[{id:'c2',stage:'won',followUpDate:today}]}),command:async(actor,body)=>{input=body}};
 const {api}=mock(t,{crm});
 const state=await api('state');
 assert.equal(state.events.filter(e=>e.kind==='follow').length,1);
 assert(!JSON.stringify(state).includes('姓名私密'));
 const update={source:'lead',id:'c1',crmVersion:state.crmVersion,start:day(8)};
 await api('follow',update);
 assert.equal(input.action,'set_followup');assert.equal(input.revision,8);assert.equal(input.followUpDate,day(8));
 await assert.rejects(api('follow',update,{...admin,permissions:['sales.read']}),{status:403});
});
test('cache remains read-only while disconnected, no monetary data or other studios',async t=>{
 const {store,api}=mock(t,{opc:{handle:async()=>{throw Error('offline')}}});
 rememberCalendarOrders(store,{me:{code:me},orders:[{...order,amountCents:12345},{...order,id:'other',to:'999999',title:'其他工作室'}]});
 const state=await api('state');
 assert.match(state.warning,/不可用/);
 assert.equal(state.events.find(e=>e.ref===order.id).editable,false);
 const cache=store.sqlite.prepare("SELECT data FROM agency_calendar WHERE key='orders'").get().data;
 assert(!/amountCents|其他工作室/.test(cache));
 rememberCalendarOrders(store,null);assert(!(await api('state')).events.some(r=>r.kind==='order'));
});
test('screen links rotate/revoke, hide finances, require title opt-in, enforce expiry and read-only headers',async t=>{
 const {store,api}=mock(t);
 await api('personal',{start:today,end:today,title:'个人私密',note:'保密备注',personalVersion:0});
 const share={theme:'sunset',label:'团队排期',detail:'busy',days:'7'};
 const link=async extra=>new URL((await api('screen',{...share,...extra})).url).pathname.replace(/^\/ledger/,'');
 const first=await link();
 const {html,headers}=await api(first,undefined,null);
 assert.match(html,/已占用/);assert.match(html,/class="sunset"/);
 assert.doesNotMatch(html,/个人私密|保密备注|12345678|不可调整|样片A|工作3|前期筹备/);
 assert.match(headers['Cache-Control'],/no-store/);assert.equal(headers['Referrer-Policy'],'no-referrer');
 assert.equal((await api(first,undefined,null,'HEAD')).html,undefined);
 await assert.rejects(api(first,{},null),{status:405});
 const token=first.split('/').at(-1);
 assert(!(store.sqlite.prepare("SELECT data FROM agency_calendar WHERE key='screen'").get().data.includes(token)));
 await assert.rejects(link({detail:'title'}),{status:400});
 const second=await link({detail:'title',confirmTitles:true});
 await assert.rejects(api(first,undefined,null),{status:404});
 const view=(await api(second,undefined,null)).html;
 assert.match(view,/样片A &lt;script&gt;/);assert.doesNotMatch(view,/个人私密|保密备注|12345678|不可调整|<script>/);
 await api('screen',{revoke:true});await assert.rejects(api(second,undefined,null),{status:404});
 const third=await link({detail:'phase'});
 store.sqlite.prepare("UPDATE agency_calendar SET data=json_set(data,'$.expiresAt','2000-01-01') WHERE key='screen'").run();
 await assert.rejects(api(third,undefined,null),{status:404});
});

test('brief labels stay distinct, follow the linked project and leave partner free/busy untouched',async t=>{
 const {calendarName,buildAliases,aliasOK,labelCalendarRows,projectNames}=await import('../lib/calendar-names.mjs');
 assert.equal(calendarName('2027年 美团公益短片'),'美团');
 assert.equal(calendarName('【青芒】品牌影片 总导演拍摄版'),'青芒');
 for(const name of ['TVC','Q','---','创意设计开场','电影', '🎉2026元旦开场'])assert(aliasOK(calendarName(name)));
 assert(!aliasOK('青&咖'));assert(!aliasOK('过长的内容'));
 const list=Array.from({length:120},(_,i)=>({id:String(i),name:'海岸品牌'+i}));
 const result=buildAliases(list,new Map([['10','海岸']]));
 assert.equal(result[10].shortName,'海岸');assert.equal(new Set(result.map(x=>x.shortName)).size,120);
 const shared={...order,projectView:{name:'公开项目名称',details:{budget:250000}}};
 const projects=projectNames(records(),[shared],me);
 const rows=labelCalendarRows(calendarRows(records(),[shared],me),buildAliases(projects));
 const o=rows.find(e=>e.orderId==='j1');
 assert.equal(o.projectName,'公开项目名称');assert.ok(aliasOK(o.shortName));
 const linked=calendarConflicts(records(),[{...shared,projectId:'p1'}],me,day(7))[0];
 assert.equal(linked.projectName,records()[0].name);
 assert(!JSON.stringify(calendarBusy(records(),[shared],me)).includes('公开项目名称'));
 const {api,store}=mock(t);
 rememberCalendarOrders(store,{me:{code:me},orders:[shared]});
 const cache=store.sqlite.prepare("SELECT data FROM agency_calendar WHERE key='orders'").get().data;
 assert(cache.includes('公开项目名称'));assert.doesNotMatch(cache,/budget|250000/);
 assert.equal((await api('state')).events.find(e=>e.orderId==='j1').projectName,'公开项目名称');
});
test('aliases preview, explicit AI consent, clear and stale-write prevention',async t=>{
 let calls=0,got;
 const {api,data}=mock(t,{askAI:async input=>{calls++;got=JSON.parse(input.text);return {items:[{i:0,shortName:'样片'},{i:100,shortName:'额外'},{i:0,shortName:'越界4字'}]}}});
 const {aliases}=await api('state'),token=aliases.token,id='p:p1';
 const request={token,ids:[id]};
 await assert.rejects(api('names/suggest',request),{status:403});
 await assert.rejects(api('names/suggest',{...request,consent:true,ids:['p:other']}),{status:400});
 await assert.rejects(api('names/suggest',{...request,consent:true},{...admin,roles:['member']}),{status:403});
 assert.equal(calls,0);
 const out=await api('names/suggest',{...request,consent:true,untrusted:'不得读取'});
 assert.equal(calls,1);assert.deepEqual(got,[{i:0,name:data[0].name}]);
 assert.deepEqual(out.items,[{id,shortName:'样片'}]);
 assert.deepEqual((await api('state')).aliases,aliases);
 const input={token,changes:out.items};
 await assert.rejects(api('names',input,{...admin,permissions:['project.read']}),{status:403});
 await assert.rejects(api('names',{token,changes:[{id,shortName:'<x>'}]}),{status:400});
 const saved=await api('names',input);
 assert.equal(saved.list[0].shortName,'样片');assert.equal(saved.list[0].custom,true);
 assert.equal((await api('state')).events.find(e=>e.projectId==='p1').shortName,'样片');
 assert.equal(data[0].name,'样片A <script>');
 await assert.rejects(api('names',input),{status:409});
 const cleared=await api('names',{token:saved.token,changes:[{id,shortName:''}]});
 assert.equal(cleared.list[0].custom,false);
 await api('names',{...input,token:cleared.token});
 data[0].name='另一项目';
 assert.equal((await api('state')).aliases.list[0].custom,false);
});
test('short-name display reveals only brief labels and standard phases',async t=>{
 const {api}=mock(t,{askAI:async()=>{throw Error('private service data')}});
 const {aliases:{token}}=await api('state');
 await assert.rejects(api('names/suggest',{token,ids:['p:p1'],consent:true}),e=>e.status===409&&!e.message.includes('private service data'));
 await api('names',{token,changes:[{id:'p:p1',shortName:'气泡水'}]});
 await api('personal',{start:today,end:today,title:'个人日程私密',note:'备注不可分享',personalVersion:0});
 const share={theme:'sea',label:'办公室排期',detail:'short',days:'7'};
 const link=async extra=>new URL((await api('screen',{...share,...extra})).url).pathname.replace(/^\/ledger/,'');
 await assert.rejects(link({}),{status:400});
 const screen=await link({confirmTitles:true});
 const {html}=await api(screen,undefined,null);
 assert.match(html,/<mark>气泡水<\/mark>/);assert.match(html,/前期筹备/);
 assert.doesNotMatch(html,/样片A|个人日程私密|备注不可分享|工作3|开拍日前|12345678|p:p1/);
 const phase=await link({detail:'phase'});
 assert.doesNotMatch((await api(phase,undefined,null)).html,/气泡水|样片A|工作3/);
});
