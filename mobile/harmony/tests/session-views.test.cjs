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
