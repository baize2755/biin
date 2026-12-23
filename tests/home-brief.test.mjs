import test from 'node:test';
import assert from 'node:assert/strict';
import {monthlyFlow} from '../lib/ledger.mjs';
import {todayFacts,createHomeBrief} from '../cloud/home-brief.mjs';
import {createWeather,currentForecast} from '../cloud/home-weather.mjs';

const now=Date.parse('2026-12-23T01:00:00Z');
const hour=3600000;
const day='2026-12-23';
const entry=(type,amount,date=day)=>({kind:'entry',type,amount,date});

test('monthly cash flow counts receipts, payments and refunds by transaction month in fen',()=>{
 const records=[
  entry('sale_bank','260000.01','2026-12-01'),entry('receive_ar',1900.02),entry('receive_advance','5.01'),
  entry('refund_client','10'),entry('refund_advance','5.04','2026-12-31'),
  entry('vendor_bank',150000.01),entry('pay_vendor','1700.28'),entry('prepay_vendor','50'),
  entry('refund_vendor','5'),
  entry('pay_vendor','7','2026-11-30'),entry('receive_ar',7,'2027-01-01'),
  ...['sale_ar','early_invoice','advance_sale','vendor_ap','owner_loan','bank_fee','asset_ap','capital']
   .map(type=>entry(type,'98765.43')),
  {...entry('receive_ar','9000'),kind:'contract'}
 ];
 assert.deepEqual(monthlyFlow(records,'2026-12'),{customerReceived:26189000,supplierPaid:15174529});
 assert.deepEqual(monthlyFlow(records,'2026-10'),{customerReceived:0,supplierPaid:0});
 assert.deepEqual(monthlyFlow([entry('refund_vendor','3.05'),entry('refund_advance','0.09')],'2026-12'),
  {customerReceived:-9,supplierPaid:-305});
});

const event=(id,values={})=>({id,title:'私有日程 '+id,start:day,end:day,kind:'task',...values});
const events=[
 event('complete',{done:true,fromTime:'07:00',phase:'delivery'}),
 event('follow',{kind:'follow',fromTime:'14:20'}),
 event('delivery',{phase:'delivery',start:'2026-12-22',end:'2026-12-24'}),
 event('shoot',{phase:'shoot',fromTime:'09:30',note:'私有备注',partner:'私有伙伴'}),
 event('tax',{kind:'tax',done:false}),
 event('late',{start:'2026-12-20',end:'2026-12-22'}),
 event('closed',{start:'2026-12-20',end:'2026-12-21',done:true}),
 event('tomorrow',{start:'2026-12-24',end:'2026-12-24'})
];
const records=[
 {kind:'project',id:'a',code:'P1',name:'私有项目',status:'进行中',budget:'93321.11',contactId:'私有客户'},
 {kind:'project',id:'b',status:'已完工'},{kind:'project',id:'c',status:'已归档'},
 {kind:'project',id:'d',completionDate:'2026-12-22'},
 entry('vendor_bank','93321.11')
];
const totals={时段:'早上好',在做项目:1,今日安排:5,已完成:1,待跟进:1,待交付:1,待拍摄:1,待办税:1,已过期排期:1};

test('daily brief uses the Beijing workday, orders pending events before completed ones and only previews scoped fields',()=>{
 const result=todayFacts(events,records,new Date(now));
 assert.equal(result.date,day);
 assert.deepEqual(result.facts,totals);
 assert.deepEqual(result.agenda.map(e=>e.id),['shoot','follow','delivery','tax','complete']);
 assert.match(result.hint,/09:30/);
 assert.deepEqual(result.projects,[{id:'a',code:'P1',name:'私有项目',status:'进行中'}]);
 assert.doesNotMatch(JSON.stringify([result.agenda,result.projects]),/私有伙伴|私有备注|私有客户|93321/);
 const midnight=todayFacts([],[],new Date('2026-12-31T16:00:00Z'));
 assert.equal(midnight.date,'2027-01-01');
 assert.equal(midnight.greeting,'夜深了');
 assert.equal(midnight.facts.今日安排,0);
 for(const [offset,expected] of [[2,'中午好'],[5,'下午好'],[9,'晚上好']]){
  assert.equal(todayFacts([],[],new Date(now+offset*hour)).greeting,expected);
 }
});

test('agenda and active project preview limits do not reduce daily totals',()=>{
 const result=todayFacts(Array.from({length:18},(_,i)=>event(i)),
  Array.from({length:9},(_,i)=>({kind:'project',id:i})),new Date(now));
 assert.equal(result.facts.今日安排,18);
 assert.equal(result.facts.在做项目,9);
 assert.equal(result.agenda.length,12);
 assert.equal(result.projects.length,3);
});

const context={events,records,owner:'私有账号',connection:'私有连接',verify:async()=>{}};
const tip='先核对拍摄准备，再跟进交付。';

test('routine GET is local, a disconnected account cannot generate, an explicit request sends only fixed aggregate keys',async()=>{
 const calls=[];
 const brief=createHomeBrief({ask:async request=>{calls.push(request);return {tip}},clock:()=>now});
 const local=await brief(context);
 assert.equal(local.ai,false);
 assert.equal(local.canAsk,true);
 assert.match(local.summary,/09:30/);
 assert.equal((await brief({...context,connection:''})).canAsk,false);
 await assert.rejects(brief({...context,generate:true,connection:''}),{status:403});
 assert.equal(calls.length,0);
 let verified=0;
 const result=await brief({...context,generate:true,verify:async()=>{verified++}});
 assert.equal(verified,1);
 assert.equal(result.ai,true);
 assert.ok(result.summary.endsWith(tip));
 assert.equal(calls.length,1);
 assert.deepEqual(JSON.parse(calls[0].text),totals);
 assert.doesNotMatch(JSON.stringify(calls),/私有|93321|09:30|P1/);
 assert.ok(calls[0].timeout>0&&calls[0].timeout<30000);
});

test('brief cache is bound to account, connection, local date, aggregates and expiry, never to event titles',async()=>{
 let time=now,count=0;
 const brief=createHomeBrief({ask:async()=>{count++;return {tip}},clock:()=>time});
 await brief({...context,generate:true});
 assert.equal((await brief(context)).ai,true);
 assert.equal((await brief({...context,generate:true})).ai,true);
 for(const change of [{owner:'other'},{connection:'other'},{connection:''},{events:[]},{records:[]}]){
  const read=await brief({...context,...change});
  assert.equal(read.ai,false);
  assert.ok(!read.summary.includes(tip));
 }
 const renamed=events.map(e=>({...e,title:'更新的标题'}));
 const revised=await brief({...context,events:renamed});
 assert.equal(revised.ai,true);
 assert.equal(revised.agenda[0].title,'更新的标题');
 time+=30*60000+1;
 assert.equal((await brief(context)).ai,false);
 assert.equal(count,1);
});

test('brief rejects malformed model output and leaves the local fallback available',async()=>{
 for(const bad of [null,{}, {tip,extra:'unexpected'}, {tip:42},{tip:''},{tip:'https://example.invalid'}, {tip:'虚构金额 935.50 元'},
   {tip:'请核对\n排期。'},{tip:'略'.repeat(80)}]){
  const brief=createHomeBrief({ask:async()=>bad,clock:()=>now});
  await assert.rejects(brief({...context,generate:true}),{status:422});
  assert.equal((await brief(context)).ai,false);
 }
});

test('brief rechecks permission before caching, throttles repeated generation, never blocks normal reads',async()=>{
 let time=now;
 const pending=Promise.withResolvers();
 const brief=createHomeBrief({ask:async()=>pending.promise,clock:()=>time});
 const generate={...context,generate:true};
 const first=brief({...generate,verify:async()=>{throw Object.assign(Error('revoked'),{status:403})}});
 await assert.rejects(brief(generate),{status:429});
 assert.equal((await brief(context)).ai,false);
 pending.resolve({tip});
 await assert.rejects(first,{status:403});
 assert.equal((await brief(context)).ai,false);
 await assert.rejects(brief(generate),{status:429});
 time+=31000;
 assert.equal((await brief(generate)).ai,true);
});

function point(symbol_code='partlycloudy_day',air_temperature=17.6,time=now){
 return {time:new Date(time).toISOString(),data:{instant:{details:{air_temperature}},
  next_1_hours:{summary:{symbol_code}}}};
}
const forecastResponse=(rows,headers)=>Response.json({properties:{timeseries:rows}},{headers});

test('weather selects the current hourly interval and matches condition families without inventing missing temperature',()=>{
 for(const [symbol,condition] of [['clearsky_night','sun'],['partlycloudy_day','cloudy'],['fog','fog'],
  ['heavyrain','rain'],['sleet','snow'],['snowshowers_day','snow'],['rainshowersandthunder_day','storm']]){
  const report=currentForecast([point(symbol,-2.7),point('fog',0,now+hour)],now+hour-1);
  assert.equal(report.condition,condition);
  assert.equal(report.temperature,-3);
 }
 assert.equal(currentForecast([point(),point('fog',0,now+hour)],now+hour).temperature,0);
 for(const rows of [null,{},[],[point('fog',3,now-hour)],[point('unknown')],[point('fog',NaN)],
  [point('snow',105)],[point('rain',null)],[null],[{time:point().time}], [point(['rain'])]]){
  assert.throws(()=>currentForecast(rows,now),{status:503});
 }
});

test('weather opt-in uses the selected city centre only, coalesces requests and respects cache validators',async()=>{
 let time=now;
 const calls=[];
 const modified=new Date(now-5*60000).toUTCString();
 const weather=createWeather({clock:()=>time,fetcher:async(url,options)=>{
  calls.push({url,options});
  if(calls.length>1)return new Response(null,{status:304});
  return forecastResponse([point(),point('snow',-8,now+hour)],{
   'last-modified':modified,expires:new Date(now+hour).toUTCString()
  });
 }});
 const list=await weather(null);
 assert.ok(list.cities.includes('杭州'));
 assert.deepEqual(list.places.map(place=>place.city),list.cities);
 assert.deepEqual(list.places.find(p=>p.city==='杭州'),{city:'杭州',lat:30.27,lon:120.16});
 assert.deepEqual(list.places.find(p=>p.city==='奥克兰'),{city:'奥克兰',lat:-36.85,lon:174.76});
 assert.deepEqual(list.places.find(p=>p.city==='法兰克福'),{city:'法兰克福',lat:50.1,lon:8.68});
 assert.deepEqual(list.places.find(p=>p.city==='瓜州'),{city:'瓜州',lat:40.5,lon:95.8});
 assert.ok(list.places.every(p=>Number.isFinite(p.lat)&&Math.abs(p.lat)<=90&&Number.isFinite(p.lon)&&Math.abs(p.lon)<=180));
 for(const name of ['', '私人地址', '杭州&lon=1', 'https://example.invalid', '__proto__']){
  await assert.rejects(weather(name),{status:400});
 }
 assert.equal(calls.length,0);
 const [a,b]=await Promise.all([weather(' 杭州市 '),weather('杭州')]);
 assert.deepEqual(a,b);
 assert.deepEqual(a,{asOf:point().time,city:'杭州',label:'多云',temperature:18,condition:'cloudy'});
 assert.equal(calls.length,1);
 assert.equal(calls[0].url,'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=30.27&lon=120.16');
 assert.equal(calls[0].options.redirect,'error');
 assert.match(calls[0].options.headers['User-Agent'],/BIIN/);
 assert.deepEqual(Object.keys(calls[0].options.headers),['User-Agent']);
 await assert.rejects(weather('北京'),{status:429});
 time+=hour-1;
 assert.deepEqual(await weather('杭州'),a);
 assert.equal(calls.length,1);
 time++;
 const next=await weather('杭州');
 assert.equal(next.condition,'snow');
 assert.equal(calls.length,2);
 assert.equal(calls[1].options.headers['If-Modified-Since'],modified);
});

test('weather outage suppresses repeat traffic briefly, hides upstream details and can recover',async()=>{
 let attempts=0,time=now;
 const weather=createWeather({clock:()=>time,fetcher:async()=>{
  if(!attempts++)throw Error('private upstream detail');
  return forecastResponse([point()]);
 }});
 for(let i=0;i<2;i++){
  await assert.rejects(weather('杭州'),error=>error.status===503&&!error.message.includes('private'));
 }
 assert.equal(attempts,1);
 time+=61000;
 assert.equal((await weather('杭州')).label,'多云');
 assert.equal(attempts,2);
});
