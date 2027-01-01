import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import {createWechatCashier} from '../network/wechat-cashier.mjs';
import {hubServer} from '../network/hub.mjs';

const site='https://biin.work', endpoint='/payments/wechat/checkout/';
const hub='https://hub-biin.bzhome.site:9443';
const device='203.0.113.15', mobile='Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile Safari';
const h5Url='https://wx.tenpay.com/cgi-bin/mmpayweb-bin/checkmweb?prepay_id=demo';
const conflict={status:409};
const nowOrder=()=>({id:'0123456789abcdef0123456789abcdef',channel:'wechat',platform:'web',wechatH5:true,
  amountCents:16001,months:12,createdAt:Date.now(),expiresAt:Date.now()+1800000});

async function fixture(t){
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE by_checkout(id TEXT PRIMARY KEY,channel TEXT,status TEXT,metadata TEXT,credentials TEXT)');
 const run=(sql,...args)=>db.prepare(sql).run(...args);
 const checkout=id=>db.prepare('SELECT * FROM by_checkout WHERE id=?').get(id);
 const order=nowOrder(), calls=[];
 const save=(o=order,status='ordered')=>run('INSERT OR REPLACE INTO by_checkout VALUES(?,?,?,?,?)',
   o.id,o.channel,status,JSON.stringify(o),'synthetic-sealed');
 save();
 const state={enabled:true,mode:'paid',acquire:async()=>({h5Url})};
 const cashier=createWechatCashier({origin:'http://127.0.0.1',checkout,run,
  available:scene=>state.enabled&&scene==='h5'?['wechat']:[],
  config:()=>({mode:state.mode,plans:[{title:'<年度 & 服务>',months:12,amountCents:16001,priceCents:20000}],
   support:{email:'service@example.invalid'}}),
  read:token=>{assert.equal(token,'synthetic-sealed');return {merchant:'demo'}},
  gateway:{
   async createPayment(o,config){
    assert.equal(JSON.parse(checkout(o.id).metadata).wechatStarted,true);
    assert.deepEqual(config,{merchant:'demo'});
    calls.push(o);return state.acquire();
   },
   async verifyPayment(){assert.fail('Opening the cashier must not grant or settle an order')}
  }});
 const server=hubServer({enrollment:{cashier}}).listen(0,'127.0.0.1');
 t.after(async()=>{server.closeAllConnections();await new Promise(done=>server.close(done));db.close()});
 await once(server,'listening');
 const url='http://127.0.0.1:'+server.address().port+endpoint;
 const get=()=>fetch(url);
 const post=(body,headers={})=>fetch(url,{method:'POST',headers:{
  origin:site,'user-agent':mobile,'content-type':'application/json','x-biin-browser-ip':device,...headers},
  body:typeof body==='string'?body:JSON.stringify(body)});
 function ticket(o=order){
  const {cashierUrl}=cashier.open(o);
  const target=new URL(cashierUrl);
  assert.equal(target.origin+target.pathname,site+endpoint);
  assert.equal(target.search,'');assert.match(target.hash,/^#[-_A-Za-z0-9]{43}$/);
  assert(!cashierUrl.includes(o.id));
  return target.hash.slice(1);
 }
 return {cashier,ticket,calls,state,get,post,save,order,row:()=>checkout(order.id)};
}

test('H5 readiness requires the merchant hub and an explicitly configured relay, except for isolated local tests',()=>{
 const previous=process.env.BIIN_WECHAT_H5_RELAY_IP;
 try{
  for(const relay of ['', 'invalid']){
   process.env.BIIN_WECHAT_H5_RELAY_IP=relay;
   assert.equal(createWechatCashier({origin:hub}).ready,false);
  }
  process.env.BIIN_WECHAT_H5_RELAY_IP='192.0.2.17';
  assert.equal(createWechatCashier({origin:hub}).ready,true);
  for(const origin of [site,'https://hub-biin.bzhome.site','https://admin.example.invalid:9443','http://127.0.0.1.example.invalid'])
   assert.equal(createWechatCashier({origin}).ready,false);
 }finally{
  if(previous===undefined)delete process.env.BIIN_WECHAT_H5_RELAY_IP;
  else process.env.BIIN_WECHAT_H5_RELAY_IP=previous;
 }
});

test('The public checkout shows only the current offer, with no ticket, order, cookies or gateway call',async t=>{
 const f=await fixture(t), ticket=f.ticket();
 f.state.enabled=false;
 const response=await f.get(),page=await response.text();
 assert.equal(response.status,200);
 assert.match(response.headers.get('content-type'),/^text\/html/);
 assert.match(response.headers.get('cache-control'),/no-store/);
 assert.equal(response.headers.get('referrer-policy'),'origin');
 assert.equal(response.headers.get('x-frame-options'),'DENY');
 const nonce=page.match(/<script nonce="([a-f0-9]+)">/)[1];
 assert(response.headers.get('content-security-policy').includes("script-src 'nonce-"+nonce+"'"));
 assert(!response.headers.has('set-cookie'));
 assert(page.includes('&lt;年度 &amp; 服务&gt;')&&page.includes('¥160.01'));
 assert(page.includes('service@example.invalid')&&page.includes('暂未开放'));
 for(const value of ['¥200.00',f.order.id,ticket,'synthetic-sealed',h5Url])assert(!page.includes(value));
 assert.throws(()=>f.ticket(),conflict);
 assert.equal((await f.post({ticket,action:'inspect'})).status,409);
 for(const mode of ['free','invite']){
  f.state.mode=mode;
  const html=await (await f.get()).text();
  assert(!html.includes('¥160.01'));assert(!html.includes(nonce));
 }
 assert.equal(f.calls.length,0);
});

test('H5 accepts same-origin mobile web only and uses the stored order, never client order fields',async t=>{
 const f=await fixture(t),ticket=f.ticket(),body={action:'inspect',ticket};
 for(const headers of [{origin:'https://www.biin.work'},{origin:'null'},{'content-type':'text/plain'},
   {'x-biin-browser-ip':'invalid'},...['Mozilla/5.0 (Macintosh)',mobile+' MicroMessenger/8.0',mobile+' Electron/30',
    'Mozilla/5.0 (Linux; Android 13; wv) Mobile Safari'].map(ua=>({'user-agent':ua}))])
  assert.equal((await f.post(body,headers)).status,403);
 for(const headers of [{cookie:'demo=discard'},{authorization:'discard'}])
  assert.equal((await f.post(body,headers)).status,404);
 for(const invalid of ['not-json',{...body,ticket:'bad'},{...body,action:'verify'}])
  assert.equal((await f.post(invalid)).status,400);
 assert.equal((await f.post('x'.repeat(257))).status,413);
 const response=await f.post({...body,amountCents:1,months:4,paid:true});
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{title:'协作网络 · 12 个月',amount:'¥160.01',suffix:f.order.id.slice(-8)});
 assert.equal(f.calls.length,0);assert.deepEqual(JSON.parse(f.row().metadata),f.order);
 const started=await f.post({ticket,action:'prepare',payerClientIp:'192.0.2.84',amountCents:1},
  {'user-agent':'Mozilla/5.0 (Linux; Android 14) Mobile Safari'});
 assert.deepEqual(await started.json(),{h5Url});
 assert.deepEqual(f.calls,[{...f.order,payerClientIp:device}]);
 assert.equal(f.row().status,'ordered');
 assert.deepEqual(JSON.parse(f.row().metadata),{...f.order,wechatStarted:true});
 for(const action of ['inspect','prepare'])assert.equal((await f.post({ticket,action})).status,409);
 assert.equal(f.calls.length,1);
});

test('A handoff can be renewed, expires after five minutes at most, and never pays a closed order',async t=>{
 const f=await fixture(t);
 for(const change of [{wechatH5:false},{platform:'android'},{channel:'alipay'},{expiresAt:Date.now()+50000}])
  assert.throws(()=>f.ticket({...f.order,...change}),conflict);
 const prior=f.ticket(),ticket=f.ticket();
 await assert.rejects(f.cashier.prepare(prior,device),conflict);
 const now=Date.now();
 const clock=t.mock.method(Date,'now',()=>now+300001);
 await assert.rejects(f.cashier.prepare(ticket,device),conflict);
 clock.mock.restore();
 const credits={...f.order,kind:'credits',points:1234,amountCents:1234};
 f.save(credits);
 const next=f.ticket(credits),body={ticket:next,action:'inspect'};
 assert.deepEqual(await (await f.post(body)).json(),{title:'柏应服务点 · 1234 点',amount:'¥12.34',suffix:credits.id.slice(-8)});
 for(const status of ['paid','closed']){
  f.save(credits,status);
  await assert.rejects(f.cashier.prepare(next,device),conflict);
 }
 for(const change of [{wechatH5:false},{platform:'android'},{channel:'alipay'},{expiresAt:now-1}]){
  f.save({...credits,...change});
  await assert.rejects(f.cashier.prepare(next,device),conflict);
 }
 assert.equal(f.calls.length,0);
});

test('An invalid device IP or insufficient payment time never marks an unsubmitted order as started',async t=>{
 const f=await fixture(t),ticket=f.ticket();
 for(const ip of ['127.0.0.1','192.168.1.25','::1'])
  await assert.rejects(f.cashier.prepare(ticket,ip),{status:400});
 let now=f.order.expiresAt-120000;
 t.mock.method(Date,'now',()=>now);
 const remaining=f.ticket();
 now+=61000;
 await assert.rejects(f.cashier.prepare(remaining,device),conflict);
 assert.equal(f.calls.length,0);
 assert.deepEqual(JSON.parse(f.row().metadata),f.order);
});

test('Concurrent handoffs cannot duplicate prepay, and changes in status suppress any late H5 link',async t=>{
 const f=await fixture(t);
 const hold=Promise.withResolvers();
 f.state.acquire=()=>hold.promise;
 const ticket=f.ticket(),first=f.cashier.prepare(ticket,device);
 await assert.rejects(f.cashier.prepare(ticket,device),conflict);
 await assert.rejects(f.cashier.prepare(f.ticket(),device),conflict);
 assert.equal(f.calls.length,1);
 f.save(f.order,'closed');
 hold.resolve({h5Url});
 await assert.rejects(first,conflict);
 assert.equal(f.row().status,'closed');
 f.save();
 f.state.acquire=async()=>({h5Url:'https://example.invalid/payment'});
 await assert.rejects(f.cashier.prepare(f.ticket(),device),conflict);
 f.state.acquire=async()=>{f.state.enabled=false;return {h5Url}};
 await assert.rejects(f.cashier.prepare(f.ticket(),device),conflict);
 assert.equal(f.row().status,'ordered');
});
