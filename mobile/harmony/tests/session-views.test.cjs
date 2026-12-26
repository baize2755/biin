const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { SessionViews } = require(path.join(process.env.CORE_BUILD_DIR, 'SessionViews.js'));

test('缓存按工作台、账号和权限范围隔离，不能共享可变数据，过期后不能恢复', () => {
  const views = new SessionViews();
  const scope = 'server|user|admin', key = 'calendar';
  views.reset(scope);
  const ticket = views.begin(scope, key);
  const input = {events:[{title:'原内容'}]};
  views.save(scope,key,ticket,input,200);
  input.events[0].title = '改写';
  views.read(scope,key,201).events[0].title = '修改副本';
  assert.equal(views.read(scope,key,202).events[0].title,'原内容');
  for (const other of ['other|user|admin','server|other|admin','server|user|staff','']) {
    assert.equal(views.read(other,key,203),undefined);
    assert.equal(views.begin(other,key),0);
  }
  assert.equal(views.read(scope,key,200 + 15 * 60000),undefined);
  assert.equal(views.read(scope,key,203),undefined);
});

test('只保存最新请求，限定条目数和单条大小，超限不复用老值', () => {
  const views = new SessionViews();
  views.reset('a');
  const request = key => views.begin('a',key);
  const old = request('x');
  views.save('a','x',request('x'),{title:'最新'});
  views.save('a','x',old,{title:'过时'});
  assert.equal(views.read('a','x').title,'最新');
  for(let i=0;i<12;i++)views.save('a',String(i),request(String(i)),{id:i});
  assert.equal(views.read('a','x'),undefined);
  views.save('a','11',request('11'),{title:'x'.repeat(300000)});
  assert.equal(views.read('a','11'),undefined);
});

const scope = JSON.stringify(['https://example.invalid','user','owner']);
const hour = 60 * 60 * 1000;
const month = '2026-12';
const day = '2026-12-25';
const base = Date.parse(day + 'T10:00:00+08:00');
const personal = {id:'p',kind:'personal',start:day,end:day,title:'准备拍摄',fromTime:'10:00',toTime:'12:00',reserve:true};
const calendar = {events:[personal],warning:'',personalVersion:4,taxEpoch:7};
const task = {id:'t',title:'交付',phase:'delivery',startDate:day,endDate:day,location:'上海',done:false};
const metrics = {customerReceived:0,supplierPaid:51000,receivable:98000,revenue:33000,grossProfit:-18000,bank:20000};
const write = (v,key,val,now=Date.now()) => v.save(scope,key,v.begin(scope,key),val,now);
function boot(raw='',epoch=0) {
  const views=new SessionViews();
  const writes=[];
  views.reset(scope);
  views.attach(scope,raw,s=>writes.push(s),epoch);
  return {views,writes,latest:()=>writes.at(-1)};
}

test('隔天重启可以先读日历、排期和同月经营指标，简报及税务提示不过夜，不保留可写权限或原始附件', t=>{
  t.mock.timers.enable({apis:['Date'],now:base});
  const prev=boot();
  write(prev.views,'calendar',{...calendar,screen:'secret',events:[{...personal,editable:true,note:'secret',client:{cookie:'secret'}}]});
  write(prev.views,'schedule:p01',{tasks:[{...task,attachments:['secret'],addresses:'secret'}],team:['secret']});
  write(prev.views,'brief',{date:day,greeting:'早上好',summary:'今天有一项拍摄',ai:true,canAsk:true,taxEpoch:7});
  write(prev.views,'taxSummary',{day,label:'今日申报',count:3,urgent:true,taxEpoch:7,extra:'secret'});
  write(prev.views,'finance:'+month,{month,metrics:{...metrics,api:'secret'},items:[{kind:'tax',id:'secret'}]});
  for(const key of ['finance:2026-11','finance:2026-13','network','crm','schedule:','schedule:../../docs','raw']) {
    write(prev.views,key,{month,metrics,tasks:[{...task,title:'secret'}],password:'secret'});
  }
  assert.doesNotMatch(prev.latest(),/secret|editable|attachments|password|cookie/);
  assert.equal(JSON.parse(prev.latest()).entries.length,5);
  const again=boot(prev.latest(),9);
  assert.equal(again.views.read(scope,'brief').canAsk,false);
  assert.equal(again.views.read(scope,'brief').taxEpoch,9);
  assert.equal(again.views.read(scope,'taxSummary').count,3);
  assert.equal(again.views.read(scope,'calendar').taxEpoch,9);
  t.mock.timers.tick(26*hour);
  const next=boot(prev.latest());
  const data=next.views.read(scope,'calendar');
  assert.deepEqual(data,{...calendar,taxEpoch:0});
  data.events[0].title='已改';
  assert.deepEqual(next.views.read(scope,'calendar'),{...calendar,taxEpoch:0});
  assert.deepEqual(next.views.read(scope,'schedule:p01'),{tasks:[task]});
  assert.deepEqual(next.views.read(scope,'finance:'+month),{month,metrics,items:[]});
  for(const key of ['network','crm','finance:2026-11','schedule:other','brief','taxSummary']) {
    assert.equal(next.views.read(scope,key),undefined);
  }
  assert.equal(next.writes.length,0);
});

test('持久化以原同步时刻为准，活跃缓存15分钟后只读精简视图，其他页面刷新不会延长72小时期限', t=>{
  t.mock.timers.enable({apis:['Date'],now:base});
  const owner=boot();
  write(owner.views,'calendar',{...calendar,screen:'temporary'});
  assert.equal(owner.views.read(scope,'calendar').screen,'temporary');
  t.mock.timers.tick(15*60000);
  assert.deepEqual(owner.views.read(scope,'calendar'),calendar);
  t.mock.timers.tick(70*hour);
  const again=boot(owner.latest());
  write(again.views,'schedule:x',{tasks:[task]});
  assert.equal(again.views.read(scope,'calendar').personalVersion,4);
  t.mock.timers.tick(2*hour-15*60000);
  assert.equal(again.views.read(scope,'calendar'),undefined);
  assert.equal(boot(again.latest()).views.read(scope,'calendar'),undefined);
  assert.deepEqual(again.views.read(scope,'schedule:x'),{tasks:[task]});
  assert.equal(again.views.read(scope,'schedule:x',base),undefined);
  assert.equal(again.views.read(scope,'schedule:x'),undefined);
  t.mock.timers.setTime(base-10);
  assert.equal(boot(owner.latest()).views.read(scope,'calendar'),undefined);
});

test('账号、工作室或权限变化不恢复，锁定断开写回，撤权或失效后的旧请求不会复活缓存', t=>{
  t.mock.timers.enable({apis:['Date'],now:base});
  const owner=boot();
  write(owner.views,'calendar',calendar);
  const old=owner.views.begin(scope,'calendar');
  const raw=owner.latest();
  owner.views.reset('');
  owner.views.reset(scope);
  owner.views.save(scope,'calendar',old,calendar);
  write(owner.views,'calendar',calendar);
  assert.equal(owner.writes.length,1);
  for (const other of ['other workspace','other user','fewer grants','']) {
    const views=new SessionViews();
    views.reset(other);
    views.attach(other,raw,()=>assert.fail());
    assert.equal(views.read(other,'calendar'),undefined);
  }
  const unlocked=boot(raw);
  const req=unlocked.views.begin(scope,'calendar');
  unlocked.views.forget(scope,'calendar');
  unlocked.views.save(scope,'calendar',req,calendar);
  assert.equal(unlocked.views.read(scope,'calendar'),undefined);
  assert.equal(boot(unlocked.latest()).views.read(scope,'calendar'),undefined);
  assert.equal(unlocked.writes.length,1);
});

test('非法存档不影响新的同步，损坏的单项不能污染其他视图，恢复也进行字段检查', t=>{
  t.mock.timers.enable({apis:['Date'],now:base});
  const owner=boot();
  write(owner.views,'calendar',calendar);
  for(const invalid of ['{','null','[]', ' '.repeat(385*1024),owner.latest().replace('"version":1','"version":999')]){
    const v=boot(invalid);
    assert.equal(v.views.read(scope,'calendar'),undefined);
    write(v.views,'calendar',calendar);
    assert.equal(boot(v.latest()).views.read(scope,'calendar').personalVersion,4);
  }
  const saved=JSON.parse(owner.latest());
  saved.entries[0].value.events[0].apiKey='secret';
  saved.entries.push({key:'schedule:p01',savedAt:base,value:{tasks:[task]}},
    {key:'brief',savedAt:base,value:{date:day}},
    {key:'finance:'+month,savedAt:base,value:{month,metrics:{...metrics,bank:'0'}}},
    {key:'network',savedAt:base,value:{secret:'secret'}});
  const reader=boot(JSON.stringify(saved));
  assert.deepEqual(reader.views.read(scope,'calendar').events,[personal]);
  assert.equal(reader.views.read(scope,'brief'),undefined);
  assert.equal(reader.views.read(scope,'network'),undefined);
  assert.equal(reader.views.read(scope,'finance:'+month),undefined);
  assert.deepEqual(reader.views.read(scope,'schedule:p01'),{tasks:[task]});
  const unwritable=new SessionViews();
  unwritable.reset(scope);
  unwritable.attach(scope,'',()=>{throw Error('disk full')});
  write(unwritable,'calendar',calendar);
  assert.equal(unwritable.read(scope,'calendar').personalVersion,4);
});

test('存档上限384K，优先保留日历；超限或损坏更新不能重新显示更早的版本', t=>{
  t.mock.timers.enable({apis:['Date'],now:base});
  const owner=boot();
  write(owner.views,'calendar',calendar);
  for(let i=0;i<15;i++){
    t.mock.timers.tick(500);
    write(owner.views,'schedule:p'+i,{tasks:[{...task,title:'拍摄'.repeat(85000)}]});
  }
  assert.ok(owner.writes.every(x=>x.length<=384*1024));
  const snapshot=boot(owner.latest());
  assert.equal(snapshot.views.read(scope,'calendar').personalVersion,4);
  assert.equal(snapshot.views.read(scope,'schedule:p0'),undefined);
  assert.ok(snapshot.views.read(scope,'schedule:p14'));
  write(owner.views,'calendar',{...calendar,events:[{...personal,title:'a'.repeat(400000)}]});
  assert.equal(boot(owner.latest()).views.read(scope,'calendar'),undefined);
  write(owner.views,'calendar',calendar);
  write(owner.views,'calendar',{...calendar,personalVersion:-1});
  assert.equal(boot(owner.latest()).views.read(scope,'calendar'),undefined);
});
