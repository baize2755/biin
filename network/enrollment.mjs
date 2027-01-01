// Only the hub sets prices, approves identities, verifies transactions and issues codes.
import {createNotifications} from './pay-notifications.mjs';
import {createExperience} from './experience.mjs';
import {createWechatCashier} from './wechat-cashier.mjs';
import {createBilling,mobilePrice} from './billing.mjs';
import {randomBytes} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {cloudSecretStorage} from '../cloud/secrets.mjs';
import {obj,fail,str,number,list} from './protocol.mjs';
import {validateGateway,createPayment,verifyPayment} from './payment-gateways.mjs';

const sandbox=process.env.BIIN_STORE_SANDBOX==='1';
const policies={web:['wechat','alipay'],android:['wechat','alipay'],ios:['apple'],harmony:['huawei']};
const wechatProducts=['web','android','h5'];
function validateWechatScenes(value){
 const selected=Array.isArray(value)?wechatProducts.filter(p=>value.includes(p)):[];
 if(!selected.length||selected.length!==value.length)fail('请至少选择一个有效的微信收款场景，不能重复选择。');
 return selected;
}
const stores=['apple','huawei'];
const channels=[...stores,'wechat','alipay'];
const dayMs=86400000;
const id=()=>randomBytes(16).toString('hex');
const initial={mode:'invite',revision:0,ocr:false,support:{email:'liutong@foomym.com',feishu:''},
 plans:[['month','月度',1,2500],['quarter','季度',3,6900],['year','年度',12,19900]].map(([id,title,months,priceCents])=>({id,title,months,priceCents,amountCents:priceCents,discount:100,apple:'',huawei:''}))};
function settings(body){
 const {mode,ocr,support}=body;
 if(!['free','invite','paid'].includes(mode)||typeof ocr!=='boolean')fail('请核对开通方式。');
 const email=str(obj(support).email,'客服邮箱',140),feishu=str(support.feishu||'','飞书链接',500,false);
 if(!/^[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}$/.test(email))fail('请填写有效的客服邮箱。');
 if(feishu){
  let url;try{url=new URL(feishu)}catch{}
  if(!url||url.username||url.password||url.protocol!=='https:'||!/(^|\.)feishu\.cn$/.test(url.hostname)||url.port||/\/bot\/|webhook/i.test(feishu))fail('请使用飞书公开联系链接，不能使用机器人密钥。');
 }
 const ids=new Set(),plans=list(body.plans,12,mode==='paid'?1:0).map(p=>{
  const {id,months,priceCents,discount}=obj(p);
  if(typeof id!=='string'||!/^[-_a-z0-9]{1,32}$/i.test(id)||ids.has(id))fail('方案编号重复或无效。');
  ids.add(id);
  number(months,'方案月数',1,60);number(priceCents,'价格',1,9999999);number(discount,'实付比例',1,100);
  const amountCents=Math.round(priceCents*discount/100);
  if(!amountCents)fail('折后价至少为 0.01 元。');
  const plan={id,title:str(p.title,'方案名称',20),months,priceCents,amountCents,discount};
  for(const store of stores){
   plan[store+'Cents']=number(p[store+'Cents']??0,'商店实价',0,9999999);
   plan[store]=str(p[store]??'','商店商品编号',128,false);
   if(plan[store]&&!/^[a-zA-Z0-9._-]+$/.test(plan[store]))fail('请核对商店商品编号。');
  }
  return plan;
 });
 for(const k of stores){
  const used=plans.map(p=>p[k]).filter(Boolean);
  if(new Set(used).size!==used.length)fail('不同方案请绑定不同的商店商品。');
 }
 return {mode,plans,ocr,support:{email,feishu}};
}
function document(body){
 const {consent,identityType,image}=body;
 if(consent!==true||!['personal','company'].includes(identityType))fail('请确认身份及资料用途。');
 if(typeof image!=='string'||image.length>2097200||!/^data:image\/(jpeg|png);base64,[a-zA-Z0-9+/]+=*$/.test(image))fail('请使用 1.5 MB 以内的 JPG 或 PNG 证件图片。');
 const bytes=Buffer.from(image.split(',')[1],'base64');
 if(bytes.length<128||bytes.length>1572864||!bytes.toString('hex',0,8).startsWith(image.startsWith('data:image/png')?'89504e470d0a1a0a':'ffd8ff'))fail('无法读取证件图片。');
 return image;
}
function until(start,months){
 const t=new Date(start+8*3600000),d=t.getUTCDate();
 t.setUTCDate(1);t.setUTCMonth(t.getUTCMonth()+months);
 const last=new Date(Date.UTC(t.getUTCFullYear(),t.getUTCMonth()+1,0)).getUTCDate();
 t.setUTCDate(Math.min(last,d));return t.getTime()-8*3600000;
}
const schema=`
CREATE TABLE IF NOT EXISTS by_channel(channel TEXT PRIMARY KEY,enabled INTEGER,sealed BLOB);
CREATE TABLE IF NOT EXISTS by_enrollment(pub TEXT PRIMARY KEY,id TEXT UNIQUE,name TEXT,city TEXT,kind TEXT,status TEXT,created INTEGER,evidence BLOB,reason TEXT,order_id TEXT,code TEXT);
CREATE TABLE IF NOT EXISTS by_checkout(id TEXT PRIMARY KEY,pub TEXT,channel TEXT,metadata TEXT,credentials BLOB,txn TEXT,status TEXT,created INTEGER,UNIQUE(channel,txn));
CREATE TABLE IF NOT EXISTS by_term(code TEXT PRIMARY KEY,until_ms INTEGER);
CREATE TABLE IF NOT EXISTS by_ocr_meter(day INTEGER,pub TEXT,used INTEGER,PRIMARY KEY(day,pub));`;
export function createEnrollment({db,run,get,all,origin,directory,commit,audit,providers,issue,snapshot,trialRules,gateway={validateGateway,createPayment,verifyPayment}}){
 db.exec(schema);
 const config=()=>JSON.parse(get("SELECT value FROM config WHERE key='admission'")?.value||'null')||initial;
 const find=pub=>get('SELECT * FROM by_enrollment WHERE pub=?',pub);
 const checkout=oid=>get('SELECT * FROM by_checkout WHERE id=?',oid);
 const active=pub=>get('SELECT code FROM members WHERE pub=? AND revoked=0',pub)?.code;
 const end=code=>get('SELECT until_ms FROM by_term WHERE code=?',code)?.until_ms;
 function wechatScenes(){
  const row=get("SELECT value FROM config WHERE key='wechat-scenes'");
  if(!row)return ['web','android']; // Existing merchants never implicitly opt into H5.
  try{return validateWechatScenes(JSON.parse(row.value))}catch{return []} // Never widen a damaged setting.
 }
 function available(scene){
  return all('SELECT channel,sealed FROM by_channel WHERE enabled=1').filter(r=>{
   if(r.channel==='wechat'){
    const scenes=wechatScenes();
    if(!scenes.some(s=>(!scene||scene===s)&&(s!=='h5'||cashier.ready)))return false;
   }
   return !notices.needsUpdate(r.channel,r.sealed);
  }).map(r=>r.channel);
 }
 const exposed=row=>{const {id,planId,amountCents,channel,productId,appAccountToken,developerPayload,platform,expiresAt,wechatH5,points,title,revision}=JSON.parse(row.metadata);
  return {id,planId,amountCents,channel,productId,...(wechatH5?{wechatH5:true}:{}),...(points?{points,title,revision}:{}),appAccountToken,developerPayload,platform,expiresAt,...(!stores.includes(channel)?{expired:expiresAt<=Date.now(),expiresInMs:Math.max(expiresAt-Date.now(),0)}:{}),payload:{productId,appAccountToken,developerPayload,sandbox}}};
 function vault(){
  const file=path.join(directory,'admission.secret');
  if(!fs.existsSync(file)&&!get('SELECT 1 FROM by_channel LIMIT 1')&&!get('SELECT 1 FROM by_enrollment WHERE evidence IS NOT NULL LIMIT 1'))
   fs.writeFileSync(file,randomBytes(32).toString('hex'),{mode:0o600,flag:'wx',flush:true});
  if(!fs.existsSync(file)||!fs.lstatSync(file).isFile()||(process.platform!=='win32'&&(fs.statSync(file).mode&0o077)))fail('请检查中台入网凭据文件及备份。',409);
  return cloudSecretStorage(fs.readFileSync(file,'utf8'));
 }
 const seal=x=>vault().encryptString(JSON.stringify(x));
 function read(x){try{return JSON.parse(vault().decryptString(Buffer.from(x)))}catch{fail('中台无法读取受保护的资料，请核对备份。',409)}}
 // Identity OCR is independently opt-in and never debits a studio wallet.
 const canRecognize=()=>!!get("SELECT 1 FROM by_providers WHERE name='doubao'");
 // In-memory, owner-only and bounded. No order identifiers, response text or key material.
 const issues=new Map();
 async function observeWx(order,action,fn){
  if(order.channel!=='wechat')return fn();
  const scene=order.wechatH5?'h5':order.platform, key=scene+'-'+action;
  try{
   const response=await fn();
   issues.delete(key);
   return response;
  }catch(e){
   const code=e?.message?.match(/\[(WX-(?:SIGN|KEY|AUTH|BIND|PARAM|ORDER|NET|REVIEW))\]$/)?.[1];
   if(code)issues.set(key,{scene,action,code,at:Date.now()});
   throw e;
  }
 }
 const cashier=createWechatCashier({config,origin,checkout,available,read,gateway,get,run,observeWx,checking:id=>recovering.has(id)});
 // Guard prepay and lookup across interactive requests and notification workers.
 // The original merchant, app and price are immutable, including after rotation.
 const starting=new Set(),recovering=new Set();
 const busy=id=>starting.has(id)||recovering.has(id)||cashier.preparing(id);
 const canRetire=id=>checkout(id)?.status==='ordered'&&!starting.has(id)&&!cashier.preparing(id)&&
  !get("SELECT 1 FROM by_payment_notice WHERE orderId=? AND (kind IN ('paid','refund') OR state='review') LIMIT 1",id);
 function assertRetirable(id){
  if(!canRetire(id))fail('原订单有付款或退款记录待核对，请联系运营方，勿重复支付。 [WX-REVIEW]',424);
 }
 async function startPayment(order,credentials){
  if(stores.includes(order.channel))return gateway.createPayment(order,read(credentials));
  if(busy(order.id))fail('正在核对原订单，请稍后刷新。',409);
  starting.add(order.id);
  try{
   return order.wechatH5?cashier.open(order):await observeWx(order,'prepay',()=>gateway.createPayment(order,read(credentials)));
  }finally{starting.delete(order.id)}
 }
 async function checkPayment(order,credentials,proof,cancel){
  if(stores.includes(order.channel))return gateway.verifyPayment(order,read(credentials),proof);
  const id=order.id;
  if(busy(id))return {paid:false};
  recovering.add(id);
  try{
   // Only this authenticated command may ask a gateway to close before expiry.
   // The proof is user-supplied and can never carry cancellation authority.
   const canClose=()=>{
    cancel?.ensure();
    return (!!cancel||order.expiresAt<=Date.now())&&canRetire(id);
   };
   if(order.wechatH5&&!order.wechatStarted)return {paid:false,closed:canClose()};
   const original=read(credentials);
   const query=cfg=>observeWx(order,'query',()=>gateway.verifyPayment(order,cfg,{},canClose,!!cancel));
   try{return await query(original)}
   catch(error){
    // A corrected key must not strand a historical order. Only re-query on
    // credential errors, only with the very same app and merchant. Never replay prepay.
    if(order.channel!=='wechat'||!production||error.status!==424||!/\[WX-(SIGN|KEY)\]$/.test(error.message))throw error;
    const enabled=get("SELECT sealed FROM by_channel WHERE channel='wechat' AND enabled=1");
    if(!enabled?.sealed)throw error;
    const current=read(enabled.sealed);
    if(current.appId!==original.appId||current.mchId!==original.mchId||
       ['privateKey','publicKey','publicKeyId','serialNo'].every(k=>current[k]===original[k]))throw error;
    return await query(current);
   }
  }finally{recovering.delete(id)}
 }
 const billing=createBilling({db,run,get,all,commit,audit,config,read,seal,policies,available,checkout,exposed,startPayment,checkPayment,assertRetirable});
 const production=gateway.validateGateway===validateGateway;
 const notices=createNotifications({db,run,get,all,commit,origin,sandbox,seal,read,checkout,production,
  async settle(row,proof,expected){
   const platform=JSON.parse(row.metadata).platform;
   const body={orderId:row.id,proof,platform};
   const credit=get('SELECT code FROM by_credit WHERE id=?',row.id);
   if(credit){
    const stillMember=()=>{
     if(active(row.pub)!==credit.code||get('SELECT suspended FROM by_permissions WHERE code=?',credit.code)?.suspended)
      fail('请核对原充值工作室状态。',403);
    };
    stillMember();
    return billing.verify(credit.code,body,stillMember,expected);
   }
   const result=await verify(row.pub,body,expected);
   if(result.paid&&find(row.pub)?.status==='paid')await serve(row.pub,{platform,action:'activate'});
  }});
 function purge(){
  run("DELETE FROM by_enrollment WHERE status='review' AND created<?",Date.now()-7*dayMs);
  run("DELETE FROM by_enrollment WHERE status IN ('approved','rejected') AND created<?",Date.now()-30*dayMs);
  run('DELETE FROM by_ocr_meter WHERE day<?',Math.floor(Date.now()/dayMs));
 }
 const timer=setInterval(()=>{try{purge()}catch{console.error('入网审核材料定时清理失败，请检查中台数据库。')}},60000);timer.unref();purge();
 function admin(body,user){
  purge();
  if(['billing','billingFree','billingSettings','billingRefund','invoiceDetail','invoiceResult'].includes(body.action))return billing.admin(body,user);
  const actor='ops:'+user,log=(event,detail)=>audit(actor,'admission.'+event,detail);
  const cfg=config();
  switch(body.action){
   case 'settings':{
    if(body.revision!==cfg.revision)fail('设置已更新，请刷新。',409);
    const next=settings(body);
    if('publishOffers' in body&&typeof body.publishOffers!=='boolean')fail('请核对是否公开方案。');
    next.publishOffers=body.publishOffers??(cfg.publishOffers===true);
    billing.validatePlans(next.plans);
    if(next.ocr&&!canRecognize())fail('请先在「服务与计费」配置豆包，或关闭自动识别。',409);
    next.revision=cfg.revision+1;
    if(next.mode==='paid'&&!available().length)fail('请先配置并启用至少一种支付渠道。');
    run("INSERT OR REPLACE INTO config VALUES('admission',?)",JSON.stringify(next));
    log('settings',{revision:next.revision,mode:next.mode,publishOffers:next.publishOffers});break;
   }
   case 'resolveNotification':log('resolveNotification',{id:notices.resolve(body)});break;
   case 'channel':{
    const {channel,enabled,credentials}=body;
    if(!channels.includes(channel)||typeof enabled!=='boolean')fail('请核对渠道。');
    const scoped=Object.hasOwn(body,'wechatScenes');
    if(scoped&&channel!=='wechat')fail('只有微信支付可以设置微信收款场景。');
    const scenes=scoped?validateWechatScenes(body.wechatScenes):null;
    if(enabled&&channel==='wechat'&&(scenes??wechatScenes()).includes('h5')&&!cashier.ready)fail('请先配置微信 H5 收银台。',409);
    let sealed;
    if(credentials){
     const cfg={...obj(credentials)};
     if(production&&!stores.includes(channel))cfg.notifyUrl=notices.url(channel);
     if(production&&channel==='wechat'&&!(typeof cfg.apiV3Key==='string'&&/^[a-zA-Z0-9]{32}$/.test(cfg.apiV3Key)))fail('请填写 32 位 APIv3 密钥。');
     if(channel==='apple'&&cfg.appAppleId!==undefined&&!/^\d{1,16}$/.test(cfg.appAppleId))fail('请核对 Apple 数字应用 ID。');
     gateway.validateGateway(channel,cfg);
     sealed=seal(cfg);
    }
    const save=()=>{
     if(sealed)run('INSERT OR REPLACE INTO by_channel VALUES(?,?,?)',channel,+enabled,sealed);
     else if(!run('UPDATE by_channel SET enabled=? WHERE channel=?',+enabled,channel).changes)fail('请先保存商户信息。');
     if(scenes)run("INSERT OR REPLACE INTO config VALUES('wechat-scenes',?)",JSON.stringify(scenes));
     log('channel',{channel,enabled,...(scenes?{wechatScenes:scenes}:{})});
    };
    // The HTTP control layer already encloses the owner check and writes in a transaction.
    if(db.isTransaction)save();else commit(save);
    break;
   }
   case 'inspect':
   case 'decide':{
    const row=get("SELECT * FROM by_enrollment WHERE id=? AND status='review'",str(body.id,'申请编号',32));
    if(!row)fail('申请已处理或过期。',409);
    if(body.action==='inspect'){log('inspect',{id:row.id});return {...read(row.evidence),identityType:row.kind,name:row.name}}
    if(typeof body.approve!=='boolean')fail('请选择审核结果。');
    const reason=body.approve?'':str(body.reason,'退回原因',100);
    run('UPDATE by_enrollment SET evidence=NULL,status=?,reason=? WHERE id=?',body.approve?'approved':'rejected',reason,row.id);
    log('review',{id:row.id,approved:body.approve});break;
   }
   case 'lookup':
   case 'aftercare':{
    const id=str(body.id,'订单号',32),order=checkout(id);
    if(!order||get('SELECT 1 FROM by_credit WHERE id=?',id))fail('未找到该笔入网订单。',404);
    const row=find(order.pub),code=row?.code||'';
    const term=code?end(code):null;
    if(body.action==='lookup'){
     log('lookup',{id});
     return {id,code,status:order.status,channel:order.channel,created:order.created,amountCents:JSON.parse(order.metadata).amountCents,
      transaction:order.txn||'',until:term||null,name:row?.name||''};
    }
    if(!code||order.status!=='paid'||row?.order_id!==id||row.status!=='joined'||!term||term!==body.until||body.confirm!==true)
     fail('请重新核对订单和会员期。',409);
    // No new money, no fabricated payment and no new member. This is only a
    // service extension or an operator attestation of a fully completed refund.
    const refund=body.kind==='refunded';
    if(!refund&&body.kind!=='extend')fail('未知的售后类型。');
    if(refund){
     if(get("SELECT 1 FROM by_invoice WHERE id=? AND status IN ('requested','issued')",id))fail('请先核对原渠道开票与冲红记录。',409);
     if(str(body.transaction,'渠道交易号',256)!==order.txn)fail('渠道交易号不一致。',409);
     run("UPDATE by_checkout SET status='refunded' WHERE id=?",id);
    }
    const next=refund?Math.min(term,Date.now()):until(Math.max(Date.now(),term),number(body.months,'补偿月数',1,12));
    run('UPDATE by_term SET until_ms=? WHERE code=?',next,code);
    log(body.kind,{id,code,before:term,after:next});break;
   }
   case 'status':break;
   default:fail('未知入网管理操作。');
  }
  const tariff=billing.settings();
  const wechatHealth={billing:tariff.enabled,androidPriced:tariff.fees.android!=null,
   issues:[...issues.values()].filter(x=>x.at>Date.now()-86400000).sort((a,b)=>b.at-a.at)};
  return {...config(),sandbox,wechatHealth,wechatH5Ready:cashier.ready,...notices.summary(),channels:all('SELECT channel,enabled FROM by_channel')
   .map(r=>r.channel==='wechat'?{...r,wechatScenes:wechatScenes()}:r),
   pending:all("SELECT id,name,kind,created FROM by_enrollment WHERE status='review' ORDER BY created LIMIT 100"),
   orders:all('SELECT o.id,o.created,o.channel,o.status,o.metadata,a.name,a.code FROM by_checkout o LEFT JOIN by_enrollment a ON a.pub=o.pub WHERE NOT EXISTS(SELECT 1 FROM by_credit b WHERE b.id=o.id) ORDER BY o.created DESC LIMIT 100')
    .map(({metadata,...r})=>({...r,amountCents:JSON.parse(metadata).amountCents,months:JSON.parse(metadata).months}))};
 }
 function catalog(pub,platform,wechatH5){
  const cfg=config(),row=find(pub),enabled=available(wechatH5?'h5':platform);
  const usable=policies[platform].filter(c=>enabled.includes(c));
  const store=policies[platform].find(c=>stores.includes(c));
  const tariff=billing.settings();
  const plans=cfg.mode!=='paid'?[]:cfg.plans.flatMap(p=>{
   if(store&&!p[store])return [];
   const {id,title,months}=p;
   let {priceCents,amountCents}=p;
   if(tariff.revision>0&&platform!=='web'){
    const fee=tariff.fees[platform],minimum=mobilePrice(amountCents,fee);
    if(!minimum||store&&!(p[store+'Cents']>=minimum))return [];
    amountCents=store?p[store+'Cents']:minimum;
    priceCents=store?amountCents:mobilePrice(priceCents,fee);
   }
   return [{id,title,months,priceCents,amountCents,productId:store?p[store]:''}];
  });
  const purchaseBlock=cfg.mode!=='paid'?'':tariff.revision>0&&platform!=='web'&&tariff.fees[platform]==null?'fee_unset':
   !usable.length?'no_channel':!plans.length?'no_plan':'';
  return {mode:cfg.mode,revision:cfg.revision,ocr:cfg.ocr&&canRecognize(),support:cfg.support,plans,channels:usable,...(purchaseBlock?{purchaseBlock}:{}),...(wechatH5?{wechatH5:true}:{}),
   ...(row?{application:{status:row.status,identityType:row.kind,name:row.name,city:row.city,reason:row.reason,order:row.order_id?exposed(checkout(row.order_id)):undefined}}:{})};
 }
 async function order(pub,body){
  const {revision,platform,channel,planId,wechatH5}=body;
  const data=commit(()=>{
   const row=find(pub);
   if(body.resumeOrderId!==undefined&&(row?.status!=='ordered'||row.order_id!==body.resumeOrderId))
    fail('原订单状态已更新，请刷新并重新确认方案。',409);
   if(row?.status==='ordered'){
    const old=checkout(row.order_id),order=JSON.parse(old.metadata);
    if(channel!==order.channel||planId!==order.planId||platform!==order.platform)fail('请在原渠道核对未完成订单，避免重复扣费。',409);
    if(channel==='wechat'&&(!!order.wechatH5!==!!wechatH5||!available(wechatH5?'h5':platform).includes(channel)))fail('请从原微信收款场景核对未完成订单。',409);
    if(!stores.includes(channel)&&order.expiresAt<=Date.now())fail('付款窗口已到期，请先查询支付结果。',409);
    return {order,credentials:old.credentials};
   }
   const offer=catalog(pub,platform,wechatH5),plan=offer.plans.find(p=>p.id===planId);
   if(row?.status!=='approved'||offer.mode!=='paid'||!plan||offer.revision!==revision||!offer.channels.includes(channel))fail('请核对审核状态及最新方案。',409);
   const credentials=get('SELECT sealed FROM by_channel WHERE channel=? AND enabled=1',channel).sealed;
   const createdAt=Date.now();
   const order={id:id(),channel,platform,planId,title:plan.title,productId:plan.productId,amountCents:plan.amountCents,months:plan.months,createdAt,expiresAt:createdAt+1800000};
   if(channel==='wechat'&&wechatH5)order.wechatH5=true;
   run("INSERT INTO by_checkout VALUES(?,?,?,?,?,NULL,'ordered',?)",order.id,pub,channel,JSON.stringify(order),credentials,createdAt);
   run("UPDATE by_enrollment SET status='ordered',order_id=? WHERE pub=?",order.id,pub);
   audit('enroll','checkout',{id:order.id,amountCents:order.amountCents,channel});return {order,credentials};
  });
  const payload=await startPayment(data.order,data.credentials);
  const {appAccountToken,developerPayload}=payload;
  if(checkout(data.order.id)?.status!=='ordered')fail('订单已处理，请刷新。',409);
  if(!data.order.wechatH5)run('UPDATE by_checkout SET metadata=? WHERE id=?',JSON.stringify({...data.order,appAccountToken,developerPayload}),data.order.id);
  return {order:{...exposed(checkout(data.order.id)),payload}};
 }
 async function cancelOrder(body,user,ensure){
  ensure();
  if(body.confirmed!==true)fail('请先核对并确认取消订单。');
  const row=checkout(str(body.orderId,'订单号',32));
  if(!row)fail('订单不存在。',404);
  const request={action:'cancel',orderId:row.id,confirmed:true,platform:JSON.parse(row.metadata).platform};
  const credit=get('SELECT code FROM by_credit WHERE id=?',row.id);
  const actor='ops:'+user;
  if(!credit)return verify(row.pub,request,undefined,{actor,ensure});
  const stillMember=()=>{
   ensure();
   if(active(row.pub)!==credit.code||get('SELECT suspended FROM by_permissions WHERE code=?',credit.code)?.suspended)
    fail('请核对原充值工作室状态。',403);
  };
  return billing.serve(credit.code,{...request,expectedCode:credit.code},stillMember,actor);
 }
 async function verify(pub,body,expected,cancel){
  const old=checkout(str(body.orderId,'订单号',32));
  if(!old||old.pub!==pub||get('SELECT 1 FROM by_credit WHERE id=?',old.id))fail('订单不存在。',404);
  if(cancel){
   if(body.confirmed!==true)fail('请先核对并确认取消订单。');
   if(!['wechat','alipay'].includes(old.channel))fail('请在原应用商店核对购买记录。',409);
   if(JSON.parse(old.metadata).platform!==body.platform)fail('请使用原支付平台核对订单。',409);
   if(old.status==='closed')return {paid:false,closed:true};
   if(old.status==='ordered')assertRetirable(old.id);
  }
  if(old.status==='paid')return {paid:true};
  if(old.status==='closed'&&!find(pub)?.order_id)return {paid:false,closed:true};
  if(old.status!=='ordered'||find(pub)?.order_id!==old.id)fail('订单已结束。',409);
  const proof=obj(body.proof||{}),order=JSON.parse(old.metadata);
  if(order.platform!==body.platform)fail('请使用原支付平台核对订单。',409);
  if(order.channel==='apple'&&(typeof proof.transactionId!=='string'||!/^\d{1,32}$/.test(proof.transactionId)))fail('请从 App Store 恢复购买。');
  if(order.channel==='huawei')for(const k of ['purchaseOrderId','purchaseToken'])str(proof[k],'华为购买凭据',256);
  const result=await checkPayment(order,old.credentials,proof,cancel);
  return commit(()=>{
   cancel?.ensure();
   const latest=checkout(old.id);
   if(latest.status==='paid')return {paid:true};
   if(latest.status!=='ordered'||find(pub)?.order_id!==old.id)fail('订单已变更，请刷新。',409);
   if(result.paid!==true){
    if(result.closed===true&&!stores.includes(old.channel)){
     assertRetirable(old.id);
     audit(cancel?.actor||'enroll',cancel?'admission.cancelled':'checkout.closed',{id:old.id,channel:old.channel});
     run("UPDATE by_checkout SET status='closed',credentials=NULL WHERE id=?",old.id);
     run("UPDATE by_enrollment SET status='approved',order_id=NULL,created=? WHERE pub=?",Date.now(),pub);
    }
    return {paid:false,closed:result.closed===true};
   }
   const txn=str(result.transactionId,'交易流水',256);
   if(expected&&expected!==txn||get("SELECT 1 FROM by_payment_notice WHERE orderId=? AND kind='refund'",old.id))fail('交易流水或退款状态需要核对。',409);
   if(result.amountCents!==order.amountCents||get('SELECT 1 FROM by_checkout WHERE channel=? AND txn=?',old.channel,txn))fail('交易金额或流水核对失败。',409);
   run("UPDATE by_checkout SET status='paid',txn=?,credentials=NULL WHERE id=?",txn,old.id);
   run("UPDATE by_enrollment SET status='paid' WHERE pub=?",pub);
   audit('enroll','verified',{id:old.id,channel:old.channel});return {paid:true};
  });
 }
 async function serve(pub,body){
  const {platform,action}=obj(body);
  if(typeof platform!=='string'||!Object.hasOwn(policies,platform))fail('未知客户端。');
  if(body.wechatH5!==undefined&&(typeof body.wechatH5!=='boolean'||body.wechatH5&&platform!=='web'))fail('请核对微信收款场景。');
  const cfg=config();
  if(action==='support')return cfg.support;
  const code=active(pub);
  if(code&&action==='catalog')return catalog(pub,platform,body.wechatH5);
  if(code&&action==='activate')return snapshot(code);
  if(code&&action==='verify'&&find(pub)?.order_id===body.orderId)return verify(pub,body);
  if(code)fail('已接入，请返回协作网络。',409);
  purge();
  const row=find(pub);
  if(row?.status==='joined')fail('接入已解除，请通过原号恢复。',409);
  if(action==='catalog')return catalog(pub,platform,body.wechatH5);
  if(action==='activate')return commit(()=>{
   const payment=row?.status==='paid'?checkout(row.order_id):null;
   if(!(payment?.status==='paid'&&payment.pub===pub)&&!(cfg.mode==='free'&&row?.status==='approved'))fail('请先完成身份审核和开通确认。',409);
   if(payment&&get("SELECT 1 FROM by_payment_notice WHERE orderId=? AND kind='refund'",payment.id))fail('该订单有退款通知，请联系运营方。',409);
   const code=issue(row,pub);
   if(payment)run('INSERT INTO by_term VALUES(?,?)',code,until(Date.now(),JSON.parse(payment.metadata).months));
   run("UPDATE by_enrollment SET status='joined',code=? WHERE pub=?",code,pub);
   return snapshot(code);
  });
  if(action==='cancel')return verify(pub,body,undefined,{actor:'enroll',ensure:()=>{}});
  if(action==='verify')return verify(pub,body);
  if(action==='order')return order(pub,body);
  if(action==='withdraw'){
   if(!row||!['approved','review','rejected'].includes(row.status))fail('申请无法撤回。',409);
   run('DELETE FROM by_enrollment WHERE pub=?',pub);return catalog(pub,platform,body.wechatH5);
  }
  if(cfg.mode==='invite'||row&&!['rejected'].includes(row.status))fail('请核对开通方式或申请状态。',409);
  if(action==='apply'){
   const image=document(body),name=str(body.name,'公开名称',50),city=str(body.city??'','城市',40,false),legalName=str(body.legalName,'证件姓名或企业名称',120);
   if(get("SELECT count(*) AS n FROM by_enrollment WHERE status='review'").n>=300)fail('申请较多，请联系运营方。',429);
   run("INSERT OR REPLACE INTO by_enrollment VALUES(?,?,?,?,?,'review',?,?,'',NULL,NULL)",pub,id(),name,city,body.identityType,Date.now(),seal({legalName,image}));
   return catalog(pub,platform,body.wechatH5);
  }
  if(action==='recognize'&&cfg.ocr&&canRecognize()){
   const image=document(body),day=Math.floor(Date.now()/dayMs);
   if(get('SELECT SUM(used) AS n FROM by_ocr_meter WHERE day=?',day).n>=100||
    !run('INSERT INTO by_ocr_meter VALUES(?,?,1) ON CONFLICT(day,pub) DO UPDATE SET used=used+1 WHERE used<3',day,pub).changes)fail('识别次数已用完，请手动填写。',429);
   return providers.recognize(body.identityType,image);
  }
  fail('当前未开放自动识别，请手动填写。',409);
 }
 return {serve,admin,cancelOrder,billing,cashier,experience:createExperience(config,trialRules),end,mode:()=>config().mode,handleNotification:notices.handleNotification,close:()=>{clearInterval(timer);notices.close()}};
}
