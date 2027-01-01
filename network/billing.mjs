// Hub-only. Prices in ten-thousandths of CNY, money in fen, usage in integer points.
// No balance, channel credentials or provider identity can be chosen by the caller.
import {randomBytes} from 'node:crypto';
import {fail,obj,str,list,number,memberCode} from './protocol.mjs';

const stores=['apple','huawei'];
const prices=['search','fuzzy','identity','verify','risk'];
const labels={search:'企业工商信息',fuzzy:'企业模糊搜索',identity:'客户身份识别',verify:'企业信息核验',risk:'综合风险排查',doubao:'豆包助手'};
const initial={
  revision:0,enabled:false,doubaoPaid:false,
  costs:{search:2000,fuzzy:1000,identity:30000,verify:10000,risk:60000},doubao:10,
  fees:{android:null,ios:null,harmony:null},
  plans:[1000,5000,10000].map(points=>({id:'points-'+points,title:points+' 服务点',points,apple:'',huawei:'',appleCents:0,huaweiCents:0}))
};
const newId=()=>randomBytes(16).toString('hex');
const conflict=message=>fail(message,409);
const ceiling=(a,b)=>Math.ceil(a/b);
const sandbox=process.env.BIIN_STORE_SANDBOX==='1';
function rates(cfg){
  const value={doubao:cfg.doubaoPaid?cfg.doubao:0};
  for(const k of prices)value[k]=cfg.costs[k]!=null?ceiling(cfg.costs[k]*12,1000):null;
  return value;
}
export function mobilePrice(cents,fee){
  return fee==null?null:ceiling(cents*12000,10000-fee);
}
function parse(body,previous){
  if(body.revision!==previous.revision)conflict('服务单价已更新，请刷新后核对。');
  const {enabled,doubaoPaid=previous.doubaoPaid}=body;
  if(typeof doubaoPaid!=='boolean')fail('请核对豆包收费方式。');
  if(typeof enabled!=='boolean')fail('请核对收费方式。');
  const costs={},fees={};
  for(const k of prices)costs[k]=obj(body.costs)[k]===null?null:number(body.costs[k],labels[k]+'成本',1,10000000);
  for(const k of ['ios','harmony','android'])fees[k]=obj(body.fees)[k]===null?null:number(body.fees[k],'渠道费率',0,6000);
  const ids=new Set();
  const plans=list(body.plans,12,1).map(p=>{
    const id=str(obj(p).id,'套餐编号',32),points=number(p.points,'服务点',100,1000000);
    if(!/^[a-z0-9_-]+$/i.test(id)||ids.has(id)||points%100)fail('请核对套餐编号，点数须为 100 的倍数。');
    ids.add(id);
    const plan={id,points,title:str(p.title,'套餐名称',30)};
    for(const k of stores){
      const sku=str(p[k]??'','商店商品编号',128,false);
      if(sku&&!/^[a-zA-Z0-9._-]+$/.test(sku))fail('请核对商店商品编号。');
      const cents=number(p[k+'Cents']??0,'商店实价',0,9999999);
      const minimum=mobilePrice(points,k==='apple'?fees.ios:fees.harmony);
      if(sku&&(!minimum||cents<minimum))fail('请配置渠道费率并按商店实际售价填入，不能低于含佣金和加价的价格。');
      plan[k]=sku;plan[k+'Cents']=cents;
    }
    return plan;
  });
  if(enabled&&!doubaoPaid&&!Object.values(costs).some(Boolean))fail('请至少设置一个收费项目的价格。');
  return {enabled,revision:previous.revision+1,doubaoPaid,costs,fees,plans,doubao:number(body.doubao,'单次豆包点数',1,1000000)};
}
function validateIds(a,b){
  for(const k of stores){
    const ids=[...a,...b].map(p=>p[k]).filter(Boolean);
    if(ids.length!==new Set(ids).size)fail('会员和服务点须分别使用不同的商店商品编号。');
  }
}
const schema=`
CREATE TABLE IF NOT EXISTS by_wallet(
 code TEXT PRIMARY KEY REFERENCES members(code), total INTEGER NOT NULL DEFAULT 0 CHECK(total BETWEEN 0 AND 9000000000000),
 free INTEGER NOT NULL DEFAULT 0,revision INTEGER NOT NULL DEFAULT 0, accepted INTEGER NOT NULL DEFAULT -1);
CREATE TABLE IF NOT EXISTS by_credit(
 id TEXT PRIMARY KEY REFERENCES by_checkout(id),code TEXT NOT NULL REFERENCES members(code),request TEXT NOT NULL,UNIQUE(code,request));
CREATE TABLE IF NOT EXISTS by_credit_retry(
 code TEXT NOT NULL REFERENCES members(code),request TEXT NOT NULL,id TEXT NOT NULL REFERENCES by_credit(id),PRIMARY KEY(code,request));
CREATE TABLE IF NOT EXISTS by_movement(
 id TEXT PRIMARY KEY,code TEXT NOT NULL REFERENCES members(code),created INTEGER NOT NULL,description TEXT NOT NULL,
 delta INTEGER NOT NULL,order_id TEXT,revision INTEGER NOT NULL,UNIQUE(order_id,description));
CREATE INDEX IF NOT EXISTS by_movement_history ON by_movement(code,created DESC);
CREATE TABLE IF NOT EXISTS by_hold(
 id TEXT PRIMARY KEY,code TEXT NOT NULL,created INTEGER NOT NULL,description TEXT NOT NULL,points INTEGER NOT NULL,revision INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS by_hold_account ON by_hold(code,created);
CREATE TABLE IF NOT EXISTS by_invoice(
 id TEXT PRIMARY KEY REFERENCES by_checkout(id),created INTEGER NOT NULL,details BLOB,status TEXT NOT NULL,number TEXT,note TEXT);
CREATE INDEX IF NOT EXISTS by_checkout_history ON by_checkout(created DESC);
`;
// Never infer a credit owner through an enrollment join: one public key can
// have multiple orders, and the device key may rotate on a number restore.
const ownerJoin=` FROM by_checkout o LEFT JOIN by_credit c ON c.id=o.id
 LEFT JOIN by_enrollment e ON c.id IS NULL AND e.order_id=o.id
 LEFT JOIN members m ON m.code=COALESCE(c.code,e.code)
 LEFT JOIN by_invoice i ON i.id=o.id `;
const orderSelect=`SELECT o.id,o.created,o.channel,o.txn,o.metadata,o.status,
 COALESCE(c.code,e.code,'') code, COALESCE(json_extract(m.profile,'$.name'),e.name,'') name,
 i.status invoiceStatus, i.number invoiceNumber, i.note invoiceNote `+ownerJoin;
const pageIndex=x=>number(x??0,'页码',0,10000000);
const pageSize=20;

export function createBilling({db,run,get,all,commit,audit,config,read,seal,policies,available,checkout,exposed,startPayment,checkPayment,assertRetirable}){
  db.exec(schema);
  // No old supplier or wallet flag implies consent to charge for Doubao.
  const settings=()=>{
    const saved=get("SELECT value FROM config WHERE key='service-billing'");
    if(!saved)return initial;
    // Older consoles stored supplier declarations alongside the actual price switches.
    // Discard the declarations without enabling billing or resetting any paused items.
    const {qccAuthorized,doubaoAuthorized,...prices}=JSON.parse(saved.value);
    return {doubaoPaid:false,...prices};
  };
  const wallet=code=>get('SELECT * FROM by_wallet WHERE code=?',code)||{total:0,revision:0,free:0,accepted:-1};
  const ensure=code=>run('INSERT OR IGNORE INTO by_wallet(code) VALUES(?)',code);
  const held=code=>get('SELECT coalesce(sum(points),0) n FROM by_hold WHERE code=?',code).n;
  const pending=code=>get("SELECT o.* FROM by_credit c JOIN by_checkout o ON c.id=o.id WHERE c.code=? AND o.status='ordered'",code);
  const member=code=>get('SELECT pub,revoked FROM members WHERE code=?',code);
  function cleanup(){
    // Bounded upstream deadlines are shorter than five minutes. Crash leftovers
    // expire without moving points. A late result cannot settle a released hold.
    run('DELETE FROM by_hold WHERE created<?',Date.now()-300000);
  }
  cleanup();
  function quote(cfg,grants){
    const pricing=rates(cfg);
    if(!grants?.doubao)pricing.doubao=null;
    const scenes=grants?.qcc?JSON.parse(grants.scenes):[];
    for(const k of prices)if(!scenes.includes(k)&&!(k==='risk'&&scenes.includes('report')))pricing[k]=null;
    // Bind approval to the six priced services shown in this workspace's quote.
    // Granting a new paid service invalidates both acceptance and outstanding quotes.
    // Changing daily limits or adding free Doubao does not change the paid scope.
    const scope=['doubao',...prices].reduce((mask,k,i)=>pricing[k]>0?mask+2**i:mask,0);
    const revision=cfg.revision*64+scope;
    return {pricing,scope,revision};
  }
  function summary(code,cfg=settings()){
    const w=wallet(code),h=held(code);
    const {pricing,scope,revision}=quote(cfg,get('SELECT qcc,doubao,scenes FROM by_grants WHERE code=?',code));
    const paidAccess=cfg.enabled&&!w.free&&scope!==0;
    return {code,enabled:cfg.enabled,paidAccess,free:!!w.free,balance:w.total-h,held:h,revision,
      accepted:w.accepted===revision,rates:pricing};
  }
  function move(code,id,delta,description,revision,orderId=null){
    ensure(code);
    if(!run('UPDATE by_wallet SET total=total+? WHERE code=? AND total+?>=?',delta,code,delta,held(code)).changes)
      conflict('可用点数不足，无法完成本次操作。');
    run('INSERT INTO by_movement VALUES(?,?,?,?,?,?,?)',id,code,Date.now(),description,delta,orderId,revision);
  }
  // Called in the same BEGIN IMMEDIATE as the daily quota reservation.
  function reserve(code,scene){
    cleanup();
    const k=scene==='report'?'risk':scene;
    const s=summary(code);
    if(!Object.hasOwn(s.rates,k)||s.rates[k]==null)conflict('该查询未获授权或已暂停定价，请联系运营方。');
    // Only an explicit zero is free. Missing rates and missing grants stay blocked.
    if(s.free||s.rates[k]===0)return null;
    if(!s.enabled)conflict('企业服务计费尚未启用，请联系运营方。');
    if(!s.accepted)conflict('请主账号在「公司与设置 → 服务点与订单」确认当前服务单价。');
    const points=s.rates[k];
    if(s.balance<points)fail('本次需 '+points+' 点，余额不足。请主账号打开「服务点与订单」核对。',402);
    const id=newId();
    run('INSERT INTO by_hold VALUES(?,?,?,?,?,?)',id,code,Date.now(),labels[k],points,s.revision);
    return id;
  }
  function settle(id,success){
    if(!id)return;
    commit(()=>{
      const h=get('SELECT * FROM by_hold WHERE id=?',id);
      if(!h&&success)conflict('服务预留已失效，本次未扣点。');
      if(!h)return;
      run('DELETE FROM by_hold WHERE id=?',id);
      if(success)move(h.code,id,-h.points,h.description,h.revision);
      audit(h.code,success?'service.debit':'service.release',{id,points:h.points});
    });
  }
  function record(r,admin){
    const o=JSON.parse(r.metadata),store=stores.includes(r.channel);
    const row={id:r.id,created:r.created,channel:r.channel,platform:o.platform,kind:o.kind||'membership',status:r.status,
      title:o.title||(o.months+' 个月协作会员'),amountCents:o.amountCents,points:o.points||0,
      invoice:{status:store?'store':r.invoiceStatus||'none',note:r.invoiceNote||'',number:r.invoiceNumber||''}};
    return admin?{...row,code:r.code,name:r.name,transaction:r.txn||''}:
      {...row,productId:o.productId||'',appAccountToken:o.appAccountToken||'',developerPayload:o.developerPayload||'',sandbox};
  }
  function history(body,code){
    const page=pageIndex(body.page),filters=[],args=[];
    if(code){filters.push('m.code=?');args.push(code)}
    else{
      const term=str(body.filter??'','订单号或柏应号',256,false);
      if(term){filters.push('(o.id=? OR o.txn=? OR m.code=?)');args.push(term,term,term)}
      if(body.invoiceOnly===true)filters.push("i.status='requested'");
    }
    const where=filters.length?' WHERE '+filters.join(' AND '):'';
    const rows=all(orderSelect+where+' ORDER BY o.created DESC,o.rowid DESC LIMIT ? OFFSET ?',...args,pageSize+1,page*pageSize);
    return {orders:rows.slice(0,pageSize).map(r=>record(r,!code)),hasMore:rows.length>pageSize};
  }
  function planFor(p,platform,cfg){
    const store=policies[platform].find(c=>stores.includes(c));
    const amount=platform==='web'?p.points:mobilePrice(p.points,cfg.fees[platform]);
    if(!amount||store&&(!p[store]||p[store+'Cents']<amount))return null;
    return {id:p.id,title:p.title,points:p.points,amountCents:store?p[store+'Cents']:amount,productId:store?p[store]:''};
  }
  function offer(code,platform,wechatH5){
    const cfg=settings(),s=summary(code,cfg),enabled=available(wechatH5?'h5':platform);
    const channels=s.paidAccess?policies[platform].filter(k=>enabled.includes(k)):[];
    const plans=channels.length?cfg.plans.map(p=>planFor(p,platform,cfg)).filter(Boolean):[];
    const purchaseBlock=!s.enabled?'billing_off':s.free?'free':!s.paidAccess?'no_access':
      platform!=='web'&&cfg.fees[platform]==null?'fee_unset':!channels.length?'no_channel':!plans.length?'no_plan':'';
    return {...s,channels:plans.length?channels:[],plans,...(purchaseBlock?{purchaseBlock}:{}),...(wechatH5?{wechatH5:true}:{})};
  }
  function status(code,body){
    cleanup();
    const page=pageIndex(body.page),row=pending(code);
    const ledger=all('SELECT id,created,description,delta,coalesce(order_id,\'\') orderId FROM by_movement WHERE code=? ORDER BY created DESC,rowid DESC LIMIT ? OFFSET ?',code,pageSize+1,page*pageSize);
    const list=history(body,code);
    return {...offer(code,body.platform,body.wechatH5),...list,ledger:ledger.slice(0,pageSize),hasMore:list.hasMore||ledger.length>pageSize,
      ...(row?{pending:exposed(row)}:{})};
  }
  function accept(code,body){
    const {revision,paidAccess}=summary(code);
    if(body.confirmed!==true||body.revision!==revision||!paidAccess)conflict('请刷新并确认最新单价。');
    ensure(code);
    run('UPDATE by_wallet SET accepted=? WHERE code=?',revision,code);
    audit(code,'billing.accept',{revision});
  }
  function invoice(code,body){
    const id=str(body.orderId,'订单号',32),r=get(orderSelect+' WHERE o.id=? AND m.code=?',id,code);
    if(!r||r.status!=='paid'||!['wechat','alipay'].includes(r.channel)||body.confirmed!==true)fail('请核对已支付的本工作室订单。',403);
    if(r.invoiceStatus&&r.invoiceStatus!=='returned')conflict('该订单已有开票记录。');
    const title=str(body.title,'抬头',120),taxId=str(body.taxId??'','税号',18,false).toUpperCase(),email=str(body.email,'收票邮箱',140);
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||taxId&&!/^[A-Z0-9]{18}$/.test(taxId)||/[\r\n]/.test(title))fail('请核对发票抬头、税号和邮箱。');
    run("INSERT OR REPLACE INTO by_invoice VALUES(?,?,?,'requested',NULL,NULL)",id,Date.now(),seal({title,taxId,email}));
    audit(code,'invoice.request',{id,channel:r.channel});
  }
  const processing=new Set(),checking=new Set(),paymentAttempts=new Map();
  let windowStart=0;
  function limitPayment(code){
    const minute=Math.floor(Date.now()/60000);
    if(minute!==windowStart){paymentAttempts.clear();windowStart=minute}
    const attempts=paymentAttempts.get(code)||0;
    if(attempts>=30)fail('付款核对过于频繁，请稍后查看原订单。',429);
    paymentAttempts.set(code,attempts+1);
  }
  async function order(code,body,stillMember){
    const {platform,channel,planId,revision,requestId,wechatH5}=body;
    if(body.confirmed!==true||typeof requestId!=='string'||!/^[a-zA-Z0-9_-]{16,64}$/.test(requestId))fail('请确认充值并使用有效请求编号。');
    const row=commit(()=>{
      const existing=get('SELECT id FROM by_credit WHERE code=? AND request=?',code,requestId)||
        get('SELECT id FROM by_credit_retry WHERE code=? AND request=?',code,requestId);
      const current=pending(code);
      if(body.resumeOrderId!==undefined&&(!current||current.id!==body.resumeOrderId))
        conflict('原订单状态已更新，请刷新并重新确认套餐。');
      if(existing&&existing.id!==current?.id)conflict('该请求已处理，请查看订单。');
      if(current){
        const prior=JSON.parse(current.metadata);
        if(prior.channel!==channel||prior.platform!==platform||prior.planId!==planId||prior.revision!==revision)
          conflict('请先从原渠道核对未完成订单，请勿重复支付。');
        if(channel==='wechat'&&(!!prior.wechatH5!==!!wechatH5||!available(wechatH5?'h5':platform).includes(channel)))conflict('请从原微信收款场景核对未完成订单。');
        if(!stores.includes(channel)&&prior.expiresAt<=Date.now())conflict('支付窗口已到期，请先核对付款结果。');
        // A reopened page can supply a fresh idempotency key. Bind it to the
        // outstanding order as well, so a delayed retry can't start a new purchase.
        if(!existing)run('INSERT INTO by_credit_retry VALUES(?,?,?)',code,requestId,current.id);
        return current;
      }
      const s=offer(code,platform,wechatH5),p=s.plans.find(item=>item.id===planId);
      if(!p||!s.channels.includes(channel)||revision!==s.revision)conflict('请核对工作室服务授权、套餐价格及可用渠道。');
      accept(code,body);
      const credentials=get('SELECT sealed FROM by_channel WHERE channel=? AND enabled=1',channel).sealed;
      const id=newId(),createdAt=Date.now();
      const o={id,kind:'credits',platform,channel,planId,revision,title:p.title,amountCents:p.amountCents,points:p.points,
        productId:p.productId,createdAt,expiresAt:createdAt+1800000};
      if(channel==='wechat'&&wechatH5)o.wechatH5=true;
      run("INSERT INTO by_checkout VALUES(?,?,?,?,?,NULL,'ordered',?)",id,member(code).pub,channel,JSON.stringify(o),credentials,createdAt);
      run('INSERT INTO by_credit VALUES(?,?,?)',id,code,requestId);
      audit(code,'billing.order',{id,channel,points:p.points,amountCents:p.amountCents,revision});
      return checkout(id);
    });
    if(processing.has(row.id))conflict('该笔订单正在处理，请稍后刷新。');
    processing.add(row.id);
    try{
      const o=JSON.parse(row.metadata);
      const payload=await startPayment(o,row.credentials);
      stillMember();
      const {appAccountToken,developerPayload}=payload;
      if(!o.wechatH5)run("UPDATE by_checkout SET metadata=? WHERE id=? AND status='ordered'",JSON.stringify({...o,appAccountToken,developerPayload}),o.id);
      const current=checkout(o.id);
      if(current?.status!=='ordered')conflict('订单状态已更新，请刷新。');
      return {order:{...exposed(current),payload}};
    }finally{processing.delete(row.id)}
  }
  async function verify(code,body,stillMember,expected,cancel){
    const id=str(body.orderId,'订单号',32);
    const row=get('SELECT o.* FROM by_credit c JOIN by_checkout o ON o.id=c.id WHERE c.code=? AND c.id=?',code,id);
    if(!row)fail('找不到该工作室的充值订单。',404);
    const o=JSON.parse(row.metadata),proof=obj(body.proof??{});
    if(o.platform!==body.platform)conflict('请从原平台核对订单。');
    if(cancel){
      if(body.confirmed!==true)fail('请先核对并确认取消订单。');
      if(!['wechat','alipay'].includes(o.channel))conflict('请在原应用商店核对购买记录。');
      if(!['ordered','paid','closed'].includes(row.status))conflict('请核对原订单状态。');
      if(row.status==='ordered')assertRetirable(id);
    }
    if(o.channel==='apple'&&(typeof proof.transactionId!=='string'||!/^\d{1,32}$/.test(proof.transactionId)))fail('请从 App Store 恢复购买记录。');
    if(o.channel==='huawei')for(const k of ['purchaseOrderId','purchaseToken'])str(proof[k],'华为购买凭据',256);
    function paid(r){
      if(o.channel==='apple'&&proof.transactionId!==r.txn||o.channel==='huawei'&&proof.purchaseOrderId!==r.txn)
        conflict('该笔订单的原交易号不匹配。');
      return {paid:true};
    }
    if(row.status==='paid')return paid(row);
    if(row.status!=='ordered')return {paid:false,closed:true};
    const result=await checkPayment(o,row.credentials,proof,cancel);
    return commit(()=>{
      stillMember();
      const current=checkout(id);
      if(current.status==='paid')return paid(current);
      if(current.status!=='ordered')conflict('订单状态已变更。');
      if(result.paid!==true){
        const closed=result.closed===true&&!stores.includes(o.channel);
        if(closed){
          assertRetirable(id);
          run("UPDATE by_checkout SET status='closed',credentials=NULL WHERE id=?",id);
          audit(cancel?.actor||code,cancel?'billing.cancelled':'billing.closed',{id,channel:o.channel,...(cancel?{code}:{})});
        }
        return {paid:false,closed};
      }
      const txn=str(result.transactionId,'交易流水',256);
      if(expected&&expected!==txn||get("SELECT 1 FROM by_payment_notice WHERE orderId=? AND kind='refund'",id))conflict('交易流水或退款状态需要核对。');
      if(result.amountCents!==o.amountCents||get('SELECT 1 FROM by_checkout WHERE channel=? AND txn=?',o.channel,txn))
        conflict('渠道金额或交易号不符，未充值。');
      paid({txn});
      run("UPDATE by_checkout SET status='paid',txn=?,credentials=NULL WHERE id=?",txn,id);
      move(code,newId(),o.points,'服务点充值',o.revision,id);
      audit(code,'billing.paid',{id,points:o.points,amountCents:o.amountCents});
      return {paid:true};
    });
  }
  async function serve(code,body,stillMember,actor=code){
    const {action,platform}=obj(body);
    if(typeof platform!=='string'||!Object.hasOwn(policies,platform))fail('请使用支持的客户端。');
    if(body.wechatH5!==undefined&&(typeof body.wechatH5!=='boolean'||body.wechatH5&&platform!=='web'))fail('请核对微信收款场景。');
    stillMember();
    if(action!=='status'&&body.expectedCode!==code)conflict('请重新核对工作室身份。');
    if(['order','verify','cancel'].includes(action))limitPayment(code);
    if(action==='order')return order(code,body,stillMember);
    if(action==='verify'||action==='cancel'){
      if(checking.has(code))conflict('正在核对原渠道交易，请稍后再试。');
      checking.add(code);
      try{return await verify(code,body,stillMember,undefined,action==='cancel'?{actor,ensure:stillMember}:undefined)}finally{checking.delete(code)}
    }
    return commit(()=>{
      if(action==='accept')accept(code,body);
      else if(action==='invoice')invoice(code,body);
      else if(action!=='status')fail('未知服务点操作。');
      return status(code,body);
    });
  }
  function admin(body,user){
    const log=(key,data)=>audit('ops:'+user,key,data);
    if(body.action==='billingSettings'){
      const next=parse(body,settings());
      validateIds(next.plans,config().plans);
      run("INSERT OR REPLACE INTO config VALUES('service-billing',?)",JSON.stringify(next));
      // Old membership checkout quotes must be reloaded when a commission changes.
      const admission=config();
      run("INSERT OR REPLACE INTO config VALUES('admission',?)",JSON.stringify({...admission,revision:admission.revision+1}));
      log('billing.pricing',{revision:next.revision,enabled:next.enabled,doubaoPaid:next.doubaoPaid,rates:rates(next),fees:next.fees});
    }else if(body.action==='billingFree'){
      const code=memberCode(body.code);
      if(!member(code)||typeof body.free!=='boolean'||wallet(code).revision!==body.revision)conflict('请刷新工作室及计费模式。');
      ensure(code);
      run('UPDATE by_wallet SET free=?,revision=revision+1,accepted=-1 WHERE code=?',+body.free,code);
      log('billing.free',{code,free:body.free});
    }else if(body.action==='billingRefund'){
      const id=str(body.id,'订单号',32),r=get(orderSelect+' WHERE o.id=? AND c.id IS NOT NULL',id);
      if(!r||r.status!=='paid'||body.confirmed!==true||str(body.transaction,'渠道交易号',256)!==r.txn||
        ['requested','issued'].includes(r.invoiceStatus))conflict('请先核对原渠道退款、开票记录与交易号。');
      const o=JSON.parse(r.metadata);
      move(r.code,newId(),-o.points,'服务点全额退款',o.revision,id);
      run("UPDATE by_checkout SET status='refunded' WHERE id=?",id);
      log('billing.refund',{id,code:r.code,points:o.points});
    }else if(['invoiceDetail','invoiceResult'].includes(body.action)){
      const id=str(body.id,'订单号',32);
      const invoice=get("SELECT i.details FROM by_invoice i JOIN by_checkout o ON i.id=o.id WHERE i.id=? AND i.status='requested' AND o.status='paid'",id);
      if(!invoice)conflict('请刷新并核对待开票记录。');
      if(body.action==='invoiceDetail'){
        log('invoice.view',{id});return read(invoice.details);
      }
      if(body.confirmed!==true||typeof body.issued!=='boolean')fail('请确认真实的渠道处理结果。');
      const status=body.issued?'issued':'returned',num=body.issued?str(body.number,'发票号码',40):'';
      if(num&&!/^[A-Za-z0-9-]{6,40}$/.test(num))fail('请核对渠道返回的发票号码。');
      const note=str(body.note??'','结果说明',160,!body.issued);
      run('UPDATE by_invoice SET status=?,number=?,note=?,details=NULL WHERE id=?',status,num,note,id);
      log('invoice.'+status,{id});
    }else if(!['billing','serviceCenter'].includes(body.action))fail('未知账单操作。');
    cleanup();
    const cfg=settings();
    const studios=all(`SELECT m.code,json_extract(m.profile,'$.name') name,coalesce(w.free,0) free,
      g.qcc,g.doubao,g.scenes,coalesce(w.accepted,-1) accepted,coalesce(w.revision,0) revision,coalesce(w.total,0)-coalesce(h.n,0) balance,coalesce(h.n,0) held
      FROM members m LEFT JOIN by_grants g ON g.code=m.code LEFT JOIN by_wallet w ON m.code=w.code LEFT JOIN
      (SELECT code,sum(points) n FROM by_hold GROUP BY code) h ON m.code=h.code
      ORDER BY m.created DESC`).map(({accepted,qcc,doubao,scenes,...r})=>({...r,free:!!r.free,confirmed:accepted===quote(cfg,{qcc,doubao,scenes}).revision}));
    if(body.action==='serviceCenter')return {settings:cfg,rates:rates(cfg),studios};
    return {settings:cfg,rates:rates(cfg),studios,...history(body),
      reviews:get("SELECT count(*) n FROM by_enrollment WHERE status='review'").n,
      invoices:get("SELECT count(*) n FROM by_invoice WHERE status='requested'").n};
  }
  return {admin,serve,verify,settings,summary,reserve,settle,validatePlans:plans=>validateIds(settings().plans,plans)};
}
