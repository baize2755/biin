// The signed notice is a hint. A channel query against the order's own locked
// credentials is the only path that can post a payment. No inbound bodies are logged.
import {createHash} from 'node:crypto';
import {parseMerchantNotification} from './pay-merchant-notify.mjs';
import {parseStoreNotification} from './pay-store-notify.mjs';
import {fail,str} from './protocol.mjs';

const channels=['wechat','alipay','apple','huawei'];
const merchant=c=>c==='wechat'||c==='alipay';
const delays=[5,30,120,300,900,1800,7200,21600];
const schema=`
 CREATE TABLE IF NOT EXISTS by_payment_notice(
 id TEXT PRIMARY KEY,channel TEXT,orderId TEXT,txn TEXT,amountCents INTEGER,
 kind TEXT,state TEXT,created INTEGER,proof BLOB,attempt INTEGER DEFAULT 0,due INTEGER,handled INTEGER);
 CREATE INDEX IF NOT EXISTS by_notice_work ON by_payment_notice(state,due);
 CREATE INDEX IF NOT EXISTS by_notice_order ON by_payment_notice(orderId,kind);
 CREATE INDEX IF NOT EXISTS by_notice_channel ON by_payment_notice(channel,created);
 CREATE TABLE IF NOT EXISTS by_payment_scan(id TEXT PRIMARY KEY,due INTEGER,attempt INTEGER DEFAULT 0);
 CREATE INDEX IF NOT EXISTS by_scan_due ON by_payment_scan(due);
 CREATE TRIGGER IF NOT EXISTS by_scan_start AFTER INSERT ON by_checkout
 WHEN NEW.status='ordered' AND NEW.channel IN ('wechat','alipay')
 BEGIN INSERT INTO by_payment_scan(id,due) VALUES(NEW.id,NEW.created+30000); END;
 CREATE TRIGGER IF NOT EXISTS by_scan_end AFTER UPDATE OF status ON by_checkout
 WHEN NEW.status!='ordered' BEGIN DELETE FROM by_payment_scan WHERE id=NEW.id; END;`;

export function createNotifications({db,run,get,all,commit,origin,sandbox,seal,read,checkout,settle,production}){
 db.exec(schema);
 const base=origin==='https://hub-biin.bzhome.site:9443'&&!sandbox?'https://biin.work':origin;
 const url=c=>base+'/payments/'+c+'/notify';
 const saved=c=>get('SELECT sealed FROM by_channel WHERE channel=?',c)?.sealed;
 function needsUpdate(c,blob){
  if(!blob||!production||!merchant(c))return false;
  try{const cfg=read(blob);return cfg.notifyUrl!==url(c)||c==='wechat'&&!cfg.apiV3Key}catch{return true}
 }
 function summary(){
  const notifications=channels.map(channel=>{
   const last=get('SELECT state,created FROM by_payment_notice WHERE channel=? ORDER BY created DESC,rowid DESC LIMIT 1',channel);
   const pendingReviews=get("SELECT count(*) AS n FROM by_payment_notice WHERE channel=? AND state IN ('refund','review') AND handled IS NULL",channel).n;
   return {channel,notifyUrl:url(channel),needsUpdate:needsUpdate(channel,saved(channel)),
    lastAt:last?.created||0,lastStatus:last?.state||'',pendingReviews};
  });
  const paymentReviews=all("SELECT id,channel,orderId,amountCents,created,state AS kind FROM by_payment_notice WHERE state IN ('refund','review') AND handled IS NULL ORDER BY created LIMIT 100");
  return {notifications,paymentReviews};
 }
 function resolve(body){
  const id=str(body.id,'通知编号',64);
  if(body.confirmed!==true||!run("UPDATE by_payment_notice SET handled=? WHERE id=? AND state IN ('refund','review') AND handled IS NULL",Date.now(),id).changes)
   fail('请先核对渠道账单与订单处理结果，或刷新处理记录。',409);
  return id;
 }
 let stopped=false,running=false;
 function accept(channel,e){
  const key=createHash('sha256').update(channel+'|'+e.eventId).digest('hex');
  if(get('SELECT 1 FROM by_payment_notice WHERE id=?',key))return;
  const now=Date.now(),id=e.orderId||'',row=id&&checkout(id);
  let state=e.event==='ignore'?'ignored':e.event;
  if(state==='paid'||state==='refund'){
   const match=row&&row.channel===channel&&JSON.parse(row.metadata).amountCents===e.amountCents&&(!row.txn||row.txn===e.transactionId);
   if(!match)state='review';
   else if(state==='paid')state=row.status==='ordered'?'pending':row.status==='paid'?'paid':'review';
   else if(row.status==='refunded')state='ignored';
  }
  if(state==='pending'||state==='refund')run('DELETE FROM by_payment_scan WHERE id=?',id);
  run('INSERT INTO by_payment_notice(id,channel,orderId,txn,amountCents,kind,state,created,proof,due) VALUES(?,?,?,?,?,?,?,?,?,?)',
   key,channel,id,e.transactionId||'',e.event==='refund'?(e.refundCents??null):(e.amountCents??null),
   state==='refund'?'refund':e.event==='refund'?'other':e.event,state,now,state==='pending'&&e.proof?seal(e.proof):null,now);
 }
 async function processOne(n,scan){
  const id=scan?n.id:n.orderId,row=checkout(id);
  let done=false,review=false;
  try{
   if(!row||(!scan&&row.channel!==n.channel))review=true;
   else{
    if(row.status==='ordered'||row.status==='paid'){
     await settle(row,scan||!n.proof?{}:read(n.proof),scan?null:n.txn);
     if(stopped)return;
     const fresh=checkout(id);
     done=fresh.status==='paid'&&(scan||fresh.txn===n.txn);
     review=!done&&fresh.status!=='ordered';
    }else review=true;
   }
  }catch(e){review=[403,409,422].includes(e?.status)}
  if(stopped)return;
  const due=Date.now()+1000*(delays[n.attempt]||0);
  if(scan){
   if(done||review||n.attempt>=delays.length)run('DELETE FROM by_payment_scan WHERE id=?',id);
   else run('UPDATE by_payment_scan SET attempt=attempt+1,due=? WHERE id=?',due,id);
  }else if(done||review||n.attempt>=delays.length)
   run('UPDATE by_payment_notice SET state=?,proof=NULL,due=NULL WHERE id=?',done?'paid':'review',n.id);
  else run('UPDATE by_payment_notice SET attempt=attempt+1,due=? WHERE id=?',due,n.id);
 }
 async function drain(){
  if(stopped||running)return;
  running=true;
  try{
   const jobs=all("SELECT * FROM by_payment_notice WHERE state='pending' AND due<=? ORDER BY due LIMIT 8",Date.now());
   const scans=all("SELECT * FROM by_payment_scan s WHERE due<=? ORDER BY due LIMIT 4",Date.now());
   const results=await Promise.allSettled([...jobs.map(n=>processOne(n,false)),...scans.map(n=>processOne(n,true))]);
   if(results.some(r=>r.status==='rejected'))console.error('支付核对进度未保存，将在下次检查时重试。');
  }catch{console.error('支付通知队列暂不可用，请核对中台存储。')}
  finally{running=false}
 }
 const timer=setInterval(drain,3000);timer.unref();
 async function handleNotification(req,res,channel){
  res.setHeader('cache-control','no-store');
  res.setHeader('x-biin-payment-endpoint',channel);
  function respond(status){
   res.statusCode=status;
   if(channel==='alipay'){
    res.setHeader('content-type','text/plain; charset=utf-8');
    return res.end(status===200?'success':'failure');
   }
   res.setHeader('content-type','application/json; charset=utf-8');
   res.end(status===204?'':status===200?'{}':'{"code":"FAIL","message":"Unavailable"}');
  }
  if(req.method!=='POST'||req.headers.cookie||req.headers.authorization||req.headers.origin||req.headers['content-encoding'])return respond(400);
  try{
   const parts=[];let size=0;
   for await(const chunk of req){size+=chunk.length;if(size>262144)return respond(413);parts.push(chunk)}
   if(!size)return respond(400);
   const blob=saved(channel);
   if(!blob||needsUpdate(channel,blob))return respond(503);
   const parse=merchant(channel)?parseMerchantNotification:parseStoreNotification;
   const result=await parse(channel,read(blob),{headers:req.headers,raw:Buffer.concat(parts),sandbox});
   if(stopped)return respond(503);
   commit(()=>accept(channel,result));
   respond(channel==='wechat'?204:200);
   setImmediate(drain);
  }catch(e){respond(e?.status===400?400:503)}
 }
 return {url,summary,resolve,needsUpdate,handleNotification,close(){stopped=true;clearInterval(timer)}};
}
