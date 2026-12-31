import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import {openHub,hubServer} from '../network/hub.mjs';
import {publicRates} from '../network/experience.mjs';

const plans=[['online-half','半年',6,29900],['online-year','全年',12,49900]].map(([id,title,months,priceCents])=>({id,title,months,priceCents,discount:100,apple:'test.private.'+id}));
const form={mode:'invite',ocr:false,publishOffers:true,support:{email:'private@example.invalid',feishu:''},plans};
const sample={service:'graphic',quantity:1,due:'2027-02-03',payDue:'2027-02-08',amountCents:160000,steps:[]};
async function env(t){
 const dir=mkdtempSync(join(tmpdir(),'experience-')),h=openHub(dir,{origin:'http://127.0.0.1:18882'});
 const db=new DatabaseSync(join(dir,'baoying.sqlite3'),{readOnly:true});
 const server=hubServer(h).listen(0,'127.0.0.1');
 t.after(()=>{server.closeAllConnections();server.close();h.close();db.close();rmSync(dir,{recursive:true,force:true})});
 await once(server,'listening');
 const url='http://127.0.0.1:'+server.address().port+'/ledger/experience/';
 const head={'x-biin-browser-ip':'192.0.2.3'};
 return {
  get:(headers={},method='GET')=>fetch(url,{method,headers:{...head,...headers}}),
  post:(body,headers={})=>fetch(url,{method:'POST',headers:{...head,origin:'https://biin.work','content-type':'application/json',...headers},body:JSON.stringify(body)}),
  update:(revision,overrides)=>h.enrollment.admin({...form,action:'settings',revision,...overrides},'fixture'),
  dbVersion:()=>db.prepare('PRAGMA data_version').get().data_version
 };
}
test('公开核价须显式公开邀请方案，实时核版本与金额，不披露运营、商店或支持配置',async t=>{
 const f=await env(t);
 const initial=await (await f.get()).text();
 assert.doesNotMatch(initial,/¥199|19900|online-half/);
 const cfg=f.update(0);
 assert.equal(cfg.mode,'invite');assert.equal(cfg.publishOffers,true);
 const version=f.dbVersion();
 const res=await f.get();
 const site=await res.text();
 assert.equal(res.status,200);assert.equal(res.headers.get('set-cookie'),null);
 assert.match(res.headers.get('content-security-policy'),/frame-ancestors 'none'/);
 assert.match(res.headers.get('cache-control'),/no-store/);
 assert.match(site,/¥299/);assert.match(site,/¥499/);assert.match(site,/省 ¥99/);assert.match(site,/凭邀请开通/);
 assert.doesNotMatch(site,/test\.private|private@example/);
 const p={plan:plans[1].id,revision:1};
 assert.deepEqual(await (await f.post(p)).json(),{plan:{id:p.plan,title:'全年',months:12,amountCents:49900},mode:'invite'});
 assert.equal((await f.post({...p,priceCents:1})).status,400);
 assert.equal(f.dbVersion(),version);
 const cfg2=f.update(1,{plans:[{...plans[1],discount:80}]});
 assert.equal((await f.post(p)).status,409);
 assert.equal(publicRates(cfg2).offers[0].amountCents,39920);
 assert.equal((await f.post({...p,revision:2})).status,200);
 assert.throws(()=>f.update(2,{publishOffers:'true'}),{status:400});
 f.update(2,{publishOffers:false});
 assert.equal((await f.post({...p,revision:3})).status,409);
 assert.equal(publicRates({...cfg,mode:'free'}).offers.length,0);
 assert.equal(publicRates({...cfg,mode:'paid',publishOffers:false}).offers.length,2);
});
test('协作体验沿用委托状态机，报价、退回、修改、验收完全隔离',async t=>{
 const f=await env(t);const before=f.dbVersion();
 const order=async(steps,more={})=>{
  const r=await f.post({...sample,...more,steps});
  const x=await r.json();
  assert.equal(r.status,200,String(x.error));return x;
 };
 for(const service of ['graphic','motion','sound']){
  const a=await order([],{service});assert.equal(a.status,'invited');assert.equal(a.events.length,1);
  assert.equal((await order(['accept','deliver','approve'],{service})).status,'approved');
 }
 const quote={counterCents:169999};
 assert.equal((await order(['quote'],quote)).counterCents,169999);
 const v=await order(['quote','acceptQuote','deliver','revise','deliver','approve'],quote);
 assert.equal(v.status,'approved');assert.equal(v.amountCents,169999);assert.equal(v.versions,2);assert.equal(v.events.length,7);
 assert.equal(v.events[1].by,'接单方');assert.equal(v.events.at(-1).by,'委托方');
 assert.equal((await order(['quote','rejectQuote','accept'],quote)).amountCents,sample.amountCents);
 assert.equal(f.dbVersion(),before);
});
test('仅接受限量的匿名同源操作，不允许跳步、支付、成员或附件写入',async t=>{
 const f=await env(t);const before=f.dbVersion();
 assert.equal((await f.get({},'HEAD')).status,200);
 assert.equal((await f.get({'x-biin-browser-ip':''})).status,404);
 assert.equal((await f.get({cookie:'session=local'})).status,404);
 assert.equal((await f.post(sample,{origin:'https://elsewhere.invalid'})).status,403);
 for(const extra of [{amountCents:-1},{quantity:100},{service:'unknown'},{quantity:1.5},{due:'2027-02-30'},{payDue:'2027-02-02'},{projectView:{}},{to:'111111'},
  {steps:['approve']},{steps:['accept','deliver','approve','pay']},{steps:['join']},{steps:['quote','accept']},{steps:['accept','accept']},
  {steps:['quote','rejectQuote','quote'],counterCents:1},{steps:Array(20).fill('deliver')}]){
  const r=await f.post({...sample,...extra});assert.ok([400,409].includes(r.status),JSON.stringify(extra)+' '+r.status);
 }
 assert.equal((await f.post({extra:'a'.repeat(769)})).status,413);
 assert.equal(f.dbVersion(),before);
});
