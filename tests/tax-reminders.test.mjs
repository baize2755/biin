import {test} from 'node:test';
import assert from 'node:assert/strict';
import {taxDashboard,taxProfile,taxTimeline,taxToday,taxTodoItems,withPrivateTaxRows} from '../lib/tax-reminders.mjs';
import {configureTaxProfile,validTaxProfile,validTaxCalendar,taxCalendarLabels} from '../lib/tax-profile.mjs';
import {calendarRows} from '../lib/calendar.mjs';
import {DEFAULTS,calculate,validateRecord} from '../lib/ledger.mjs';
import {analyzeTax} from '../cloud/tax-advice.mjs';
import {createTaxService} from '../cloud/tax-reminders.mjs';
import {firstOwnerFixture,firstOwnerForm,setupPath} from './first-owner-https-fixture.mjs';

const fields={vatType:'general',vatCycle:'month',citCycle:'quarter',leadDays:7,pit:true,ad:false,stamp:false};
const profile={...fields,dates:{},done:{}};
const books=(p={})=>[{...DEFAULTS,id:'settings',kind:'settings',name:'不应发送给模型的公司名',taxId:'private-tax-id',
 startDate:'2025-01-01',small:'是',taxReminders:{...profile,...p}}];
const today='2026-12-12';
const vat='vat-general-month-2026-11';
test('中国时区与核定身份独立于小型微利企业，未配置不猜测申报义务',()=>{
 assert.equal(taxToday(Date.parse('2026-12-31T16:00:00Z')),'2027-01-01');
 for(const small of ['是','否','待确认']){
  const rows=[{...DEFAULTS,kind:'settings',small}];
  assert.equal(taxProfile(rows).vatType,'unknown');
  assert.deepEqual(taxTimeline(rows,today),[]);
 }
 assert.equal(validTaxProfile(profile),true);
 for(const p of [{vatType:'yes'},{leadDays:31},{leadDays:0},{pit:1},{ad:'yes'},{vatCycle:'year'},
  {dates:{[vat]:'2026-02-29'}},{done:{'other':'2025-05-01'}},{extra:'secret'}]){
  assert.equal(validTaxProfile({...profile,...p}),false);
  assert.ok(validateRecord(books(p)[0],books(p)).length);
 }
});
test('一般按月，小规模按季，扣缴独立按月，核定月季可改，年度汇算及内部节点区分',()=>{
 const list=taxTimeline(books({stamp:true,ad:true}),today);
 const event=list.find(x=>x.id===vat);
 assert.equal(event.dueDate,'2026-12-15');
 assert.equal(event.source,'税务总局 2026');
 assert.equal(event.status,'soon');
 assert.ok(list.some(x=>x.id==='stamp-2026-12'));
 assert.ok(list.some(x=>x.id==='ad-month-2026-11'));
 assert.ok(list.some(x=>x.id==='cit-quarter-2026-12'));
 assert.ok(list.some(x=>x.id==='yearend-2026-12'&&x.source==='内部催票节点'));
 assert.ok(list.some(x=>x.id==='annual-2026-12'&&x.dueDate==='2027-05-31'));
 assert.equal(taxTimeline(books(),'2026-02-10').find(x=>x.id==='vat-general-month-2026-01').dueDate,'2026-02-24');
 const small=taxTimeline(books({vatType:'small',vatCycle:'quarter',citCycle:'off'}),today);
 assert.ok(small.some(x=>x.id==='pit-2026-11'));
 assert.ok(small.some(x=>x.id==='vat-small-quarter-2026-12'&&x.source.includes('待核实')));
 assert.ok(!small.some(x=>/^(annual|cit|input|stamp|ad|evidence)-/.test(x.id)||x.id==='vat-small-quarter-2026-11'));
 assert.ok(taxTimeline(books({vatType:'small',vatCycle:'month',citCycle:'month',pit:false}),today).some(x=>x.id==='cit-month-2026-11'));
 assert.ok(taxTimeline(books({vatCycle:'quarter'}),today).some(x=>x.id==='vat-general-quarter-2026-12'));
});
test('人工期限、跨年保留、完成和撤回都不改分录，工作室税务不进入公开排期数据',()=>{
 const changed=books({dates:{[vat]:'2026-12-12'},since:'2026-11-01'});
 const events=taxTimeline(changed,today);
 assert.equal(events.find(x=>x.id===vat).status,'today');
 assert.equal(taxTimeline(changed,'2027-03-01').find(x=>x.id===vat).status,'overdue');
 assert.ok(taxTimeline(changed,'2027-03-01').some(x=>x.id==='pit-2026-11'&&x.status==='overdue'));
 changed[0].taxReminders.done[vat]=today;
 assert.equal(taxTimeline(changed,today).find(x=>x.id===vat).status,'done');
 assert.deepEqual(calculate(changed,'2026-12').journals,calculate(books(),'2026-12').journals);
 assert.deepEqual(calendarRows(changed,[],'',[],false),[]);
 delete changed[0].taxReminders.done[vat];
 assert.equal(taxTimeline(changed,today).find(x=>x.id===vat).done,false);
});
const answer={priorities:[{code:'filing',reason:'deadline'},{code:'annual',reason:'proof'},{code:'benefits',reason:'policy'}]};
test('分析仅按需发送汇总，不含交易或企业标识，拒绝越界或伪造的文字及不适用建议',async()=>{
 const d=taxDashboard(books(),{today});
 d.evidence.rows.push({party:'保密供应商',title:'private-note'});
 const request=async options=>{
  assert.doesNotMatch(JSON.stringify(options),/保密供应商|private-note|private-tax-id|不应发送/);
  assert.equal(options.responseFormat.json_schema.strict,true);
  return answer;
 };
 assert.match((await analyzeTax(d,request)).analysis,/申报缴款时点/);
 const small=taxDashboard(books({vatType:'small'}),{today});
 for(const bad of [null,{...answer,output:'buy invoices'}, {priorities:[{code:'confirm',reason:'cash'},...answer.priorities.slice(1)]},
  {priorities:[answer.priorities[0],...answer.priorities.slice(0,2)]}]){
  await assert.rejects(analyzeTax(small,async()=>bad),{status:422});
 }
 await assert.rejects(analyzeTax(d,async()=>{throw Error('secret')}),e=>e.status===422&&!e.message.includes('secret'));
});
test('财务只读、非主账号、越权、并发及分析期间账套变化均受保护',async()=>{
 let rev=1,release;
 const store={revision:()=>rev,snapshot:()=>({records:books()})};
 const api=createTaxService({store,ask:()=>new Promise(ok=>{release=ok}),status:()=>({configured:true}),now:()=>today});
 const reader={source:'local',id:'owner',permissions:['finance.read']};
 const actor={...reader,isWorkspaceOwner:true,permissions:[...reader.permissions,'finance.write','settings.manage']};
 const body={action:'analyze',month:'2026-12'};
 assert.equal((await api({actor:reader})).canConfigure,false);
 await assert.rejects(api({actor:{...reader,permissions:[]}}),{status:403});
 await assert.rejects(api({actor:reader,body}),{status:403});
 await assert.rejects(api({actor:{...actor,isWorkspaceOwner:false},body}),{status:403});
 const pending=api({actor,body,authenticate:async()=>actor});
 await assert.rejects(api({actor,body}),{status:429});
 rev++;
 release(answer);
 await assert.rejects(pending,{status:409});
 const changed=api({actor,body,authenticate:async()=>reader});
 release(answer);
 await assert.rejects(changed,{status:403});
});
test('真实隔离 HTTPS 工作台保存配置、共享日历和办理状态，拒绝旧版本、非同源和无授权分析',async t=>{
 const app=await firstOwnerFixture(t);
 if(!app)return;
 const route='/ledger/api/mobile/tax-reminders';
 assert.equal((await app.public(route)).status,401);
 const post=(url,body,headers={})=>app.public(url,{method:'POST',body,headers});
 const cookie=(response,path)=>response.headers['set-cookie'].find(line=>line.toLowerCase().includes('path='+path+';')).split(';')[0];
 const exchanged=await post(setupPath,{token:await app.issue()});
 const created=await post(setupPath+'/complete',{...firstOwnerForm,month:taxToday().slice(0,7)},{Cookie:cookie(exchanged,setupPath)});
 const headers={Cookie:cookie(created,'/ledger')};
 const get=url=>app.public(url,{headers});
 const initial=await get(route);
 assert.equal(initial.status,200);
 assert.equal(initial.data.profile.vatType,'unknown');
 assert.ok(Number.isSafeInteger(initial.data.revision));
 assert.equal((await get(route+'?month=2026-13')).status,400);
 const config={action:'configure',profile:fields,revision:initial.data.revision};
 assert.equal((await post(route,config,{...headers,Origin:'https://unauthorized.invalid'})).status,403);
 assert.equal((await post(route,{...config,profile:{...fields,done:{}}},headers)).status,400);
 const saved=await post(route,config,headers);
 assert.equal(saved.status,200,saved.data.error);
 assert.equal(saved.data.canConfigure,true);
 assert.equal(saved.data.canAnalyze,false);
 assert.equal((await post(route,config,headers)).status,409);
 assert.equal((await post(route,{action:'analyze'},headers)).status,409);
 const first=saved.data.events.find(e=>e.id.startsWith('vat-'));
 const date={action:'date',id:first.id,dueDate:taxToday(),revision:saved.data.revision};
 const moved=await post(route,date,headers);
 assert.equal(moved.status,200);
 assert.equal(moved.data.events.find(e=>e.id===first.id).days,0);
 const mark={action:'mark',id:first.id,done:true,revision:moved.data.revision};
 assert.equal((await post(route,mark,headers)).status,200);
 const live=await get(route);
 assert.equal(live.data.events.find(e=>e.id===first.id).done,true);
 const calendar=await get('/ledger/api/calendar/state');
 assert.equal(calendar.status,200);
 const item=calendar.data.events.find(e=>e.kind==='tax'&&e.ref===first.id);
 assert.equal(item.editable,false);
 assert.equal(item.busy,false);
 assert.equal(item.done,true);
 const restored=await post(route,{...mark,done:false,revision:live.data.revision},headers);
 assert.equal(restored.data.events.find(e=>e.id===first.id).done,false);
 const overview='/ledger/api/mobile/overview?month='+taxToday().slice(0,7);
 const agenda='/ledger/api/calendar/state';
 const onlyTax=rows=>rows.filter(e=>e.kind==='tax');
 const todos=async()=>onlyTax((await get(overview)).data.items);
 const events=async()=>onlyTax((await get(agenda)).data.events);
 assert.equal(live.data.calendar.enabled,true);
 assert.equal((await todos()).filter(e=>e.target===first.id).length,1);
 const setCalendar=(calendar,revision)=>post(route,{action:'calendar',calendar,revision},headers);
 const prefs={enabled:true,kinds:['vat']};
 assert.equal((await setCalendar(prefs,live.data.revision)).status,409);
 assert.equal((await setCalendar({...prefs,kinds:[]},restored.data.revision)).status,400);
 const limited=await setCalendar(prefs,restored.data.revision);
 assert.equal(limited.status,200);
 assert.deepEqual(limited.data.calendar,prefs);
 assert.deepEqual(limited.data.profile,restored.data.profile);
 assert.ok(limited.data.events.some(e=>!e.calendarSelected));
 assert.ok((await events()).every(e=>e.ref.startsWith('vat-')));
 const work=await todos();
 assert.ok(work.length>0&&work.every(e=>e.target.startsWith('vat-')));
 assert.equal(work.find(e=>e.target===first.id).day,taxToday());
 const disabled=await setCalendar({...prefs,enabled:false},limited.data.revision);
 assert.equal(disabled.status,200);
 assert.deepEqual(await events(),[]);
 assert.deepEqual(await todos(),[]);
 assert.deepEqual((await get(route)).data.calendar,{enabled:false,kinds:['vat']});
 assert.equal(disabled.data.events.length,limited.data.events.length);
 const again=await setCalendar(prefs,disabled.data.revision);
 assert.deepEqual(await todos(),work);
 assert.equal((await events()).filter(e=>e.ref===first.id).length,1);
 const updated=await post(route,{...config,revision:again.data.revision,profile:{...fields,vatType:'small',vatCycle:'quarter'}},headers);
 assert.equal(updated.data.profile.vatType,'small');
 assert.deepEqual(updated.data.calendar,prefs);
 assert.equal(updated.data.profile.dates[first.id],taxToday());
 assert.ok(!updated.data.events.some(e=>e.id.startsWith('input-')&&e.id.slice(-7)>=taxToday().slice(0,7)));
});
test('跨年切换身份和周期保留往期季报、核定日期及汇算，同月更正不重复',()=>{
 const done=Object.fromEntries(['03','06','09'].map(m=>['vat-small-quarter-2026-'+m,'2026-11-01']));
 const previous={...profile,since:'2026-01-01',done,dates:{'vat-small-quarter-2026-12':'2027-01-18'},vatType:'small',vatCycle:'quarter'};
 const next=configureTaxProfile(previous,{...fields,citCycle:'off'},'2027-01-01');
 const current=configureTaxProfile(next,{...fields,citCycle:'off',stamp:true},'2027-01-02');
 assert.equal(validTaxProfile(current),true);
 assert.equal(current.history.length,1);
 assert.equal(validTaxProfile({...current,history:[...current.history,...current.history]}),false);
 const result=taxDashboard(books(current),{today:'2027-01-08',month:'2026-12'});
 assert.equal(result.profile.vatType,'general');
 assert.equal(result.periodProfile.vatType,'small');
 assert.equal(result.evidence.dueFen,null);
 assert.equal(result.events.filter(e=>e.id.startsWith('vat-small-quarter-2026')&&e.done).length,3);
 assert.equal(result.events.find(e=>e.id==='vat-small-quarter-2026-12').dueDate,'2027-01-18');
 assert.ok(result.events.some(e=>e.id==='annual-2026-12'));
 assert.ok(!result.events.some(e=>e.id.startsWith('vat-general-month-2026')||e.id.startsWith('cit-quarter-2027')));
 assert.ok(result.events.some(e=>e.id==='vat-general-month-2027-01'));
});
test('手动提前的内部催票日不替代真实申报节点',async()=>{
 const d=taxDashboard(books({pit:false,done:{'vat-general-month-2026-10':'2026-11-14'},dates:{'input-2026-12':'2026-12-14'}}),{today});
 const {analysis}=await analyzeTax(d,async()=>answer);
 assert.match(analysis,/2026-12-15/);
 assert.doesNotMatch(analysis,/2026-12-14/);
});

test('九种税务事项按稳定类别选择，全局待办只含已选且进入提醒期的事项',()=>{
 const records=books({stamp:true,ad:true});
 const original=taxTimeline(records,today);
 const keys=Object.keys(taxCalendarLabels);
 assert.equal(keys.length,9);
 assert.ok(original.every(e=>e.calendarSelected));
 for(const kind of keys){
  records[0].taxCalendar={enabled:true,kinds:[kind]};
  const list=taxTimeline(records,today);
  assert.equal(list.length,original.length);
  assert.ok(list.some(e=>e.calendarSelected),kind);
  for(const e of list)assert.equal(e.calendarSelected,e.id.startsWith(kind+'-'));
  assert.deepEqual(taxTodoItems(list).map(x=>x.target),list.filter(e=>e.calendarSelected&&!e.done&&e.days<=7).map(e=>e.id));
 }
 records[0].taxReminders.done[vat]=today;
 records[0].taxCalendar={enabled:true,kinds:['vat']};
 assert.ok(!taxTodoItems(taxTimeline(records,today)).some(x=>x.target===vat));
 assert.ok(!calendarRows(records).some(x=>x.kind==='tax'));
});
test('更新税务选择只替换私有日历税务行，保留其他日程、日期和已登记状态',()=>{
 const meeting=Object.freeze({kind:'task',id:'project-due',start:today,end:today,busy:true});
 const events=Object.freeze([meeting,Object.freeze({kind:'tax',id:'tax:obsolete',start:today})]);
 const records=books({dates:{[vat]:'2026-12-16'}});
 records[0].taxCalendar={enabled:true,kinds:['vat']};
 const next=withPrivateTaxRows(events,records,today);
 assert.equal(next.find(r=>r.kind==='task'),meeting);
 assert.ok(next.every(r=>r===meeting||r.id.startsWith('tax:vat-')&&r.busy===false&&r.editable===false));
 assert.equal(next.find(r=>r.ref===vat).start,'2026-12-16');
 assert.deepEqual(withPrivateTaxRows(next,records,today),next);
 records[0].taxCalendar.enabled=false;
 assert.deepEqual(withPrivateTaxRows(next,records,today),[meeting]);
 records[0].taxCalendar.enabled=true;
 records[0].taxReminders.done[vat]=today;
 assert.equal(withPrivateTaxRows(next,records,today).find(r=>r.ref===vat).done,true);
 assert.ok(!calendarRows(records).some(r=>r.kind==='tax'));
});
test('拒绝无权修改、未知类别、重复选择、非法开关，期限与历史不受影响',async()=>{
 for(const calendar of [null,{},false,{enabled:1,kinds:['vat']},{enabled:true,kinds:[]},
  {enabled:true,kinds:['vat','vat']},{enabled:true,kinds:['constructor']},{enabled:false,kinds:[],extra:1}]){
  assert.equal(validTaxCalendar(calendar),false);
  const records=books();records[0].taxCalendar=calendar;
  assert.ok(validateRecord(records[0],records).length);
  assert.equal(taxTimeline(records,today).some(x=>x.calendarSelected),false);
 }
 const records=books(),calendar={enabled:true,kinds:['annual']};
 const service=createTaxService({store:{snapshot:()=>({records}),revision:()=>17},now:()=>today,status:()=>({}),saveOps:ops=>{records[0]=ops[0].record}});
 const actor={source:'local',permissions:['finance.read','finance.write','settings.manage']};
 const body={action:'calendar',calendar,revision:17};
 for(const key of actor.permissions)await assert.rejects(service({actor:{...actor,permissions:actor.permissions.filter(k=>k!==key)},body}),{status:403});
 await assert.rejects(service({actor,body:{...body,id:vat}}),{status:400});
 const saved=await service({actor,body:{...body,action:'configure',profile:fields}});
 assert.deepEqual(saved.calendar,calendar);
 assert.equal(saved.events.filter(e=>e.calendarSelected).every(e=>e.id.startsWith('annual-')),true);
});
