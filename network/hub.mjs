// Only explicitly shared business terms are sent here. No local ledger or address book imports.
import {checkOrderBankRef, cleanFinance, finance, financeSchema, financeTasks} from './finance.mjs';
import {partnership,cleanPartnership,pitch,cleanPitch} from './partnerships.mjs';
import {createProviders,createEnrollment,createContractLibrary} from './providers.mjs';
import {randomBytes, randomInt, createPublicKey, verify} from 'node:crypto';
import {HUB_VERSION,hubOriginAliases} from './hub-update.mjs';
import {createControl} from './control.mjs';
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import path from 'node:path';
import {createServer} from 'node:http';
import {isIP} from 'node:net';
import {clean,digest,fail,memberCode,number,obj,signedBytes,validateOrigin,checkMediaOrigin} from './protocol.mjs';

const initialContractLibrary = [];
const sandbox=process.env.BIIN_STORE_SANDBOX==='1';
const randomTicket=()=>randomBytes(32).toString('base64url');
const stamp=()=>new Date().toISOString();
const money=n=>(n/100).toFixed(2)+' 元';
const conflict=()=>fail('委托已更新或当前身份不能执行此操作，请刷新后重试。',409);
function checkSign(origin,op,request) {
  const {publicKey,signature,nonce,time}=obj(request);
  if(!(typeof publicKey==='string'&&publicKey.length===59&&typeof signature==='string'&&signature.length===86&&
      typeof nonce==='string'&&/^[a-zA-Z0-9_-]{20,64}$/.test(nonce)&&Number.isSafeInteger(time)))fail('连接签名无效。',401);
  if(Math.abs(time-Date.now())>120_000)fail('设备时间相差超过两分钟，请先校准日期时间。',401);
  let valid=false;
  try{
    const pk=createPublicKey({key:Buffer.from(publicKey,'base64url'),format:'der',type:'spki'});
    valid=pk.asymmetricKeyType==='ed25519'&&pk.export({format:'der',type:'spki'}).toString('base64url')===publicKey&&
      verify(null,signedBytes(origin,op,request),pk,Buffer.from(signature,'base64url'));
  }catch{}
  if(!valid)fail('工作台签名校验未通过。',401);
}
const schema=`
 PRAGMA busy_timeout=5000;
 PRAGMA journal_mode=WAL;
 PRAGMA synchronous=FULL;
 PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS config(key TEXT PRIMARY KEY, value TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS members(
  code TEXT PRIMARY KEY, pub TEXT UNIQUE, admin INTEGER NOT NULL DEFAULT 0,
  profile TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS invites(
  hash TEXT PRIMARY KEY, issuer TEXT NOT NULL, admin INTEGER NOT NULL, expiry INTEGER NOT NULL,
  restore TEXT, claimed TEXT, signer TEXT);
 CREATE TABLE IF NOT EXISTS orders(
  id TEXT PRIMARY KEY, client TEXT NOT NULL REFERENCES members(code), supplier TEXT NOT NULL REFERENCES members(code), data TEXT NOT NULL, updated TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS by_client ON orders(client,updated DESC);
 CREATE INDEX IF NOT EXISTS by_supplier ON orders(supplier,updated DESC);
 CREATE TABLE IF NOT EXISTS cost_originals(
  order_id TEXT NOT NULL REFERENCES orders(id), proposal TEXT NOT NULL, content BLOB NOT NULL,
  PRIMARY KEY(order_id,proposal));
 CREATE TABLE IF NOT EXISTS events(
  id INTEGER PRIMARY KEY, member TEXT NOT NULL, name TEXT NOT NULL, at TEXT NOT NULL, details TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS receipts(
  code TEXT NOT NULL, id TEXT NOT NULL, fingerprint TEXT NOT NULL, PRIMARY KEY(code,id));
 CREATE TABLE IF NOT EXISTS nonces(
  pub TEXT NOT NULL, value TEXT NOT NULL, expiry INTEGER NOT NULL, PRIMARY KEY(pub,value));
 CREATE INDEX IF NOT EXISTS nonce_expiry ON nonces(expiry);
`;

// Trial and member orders share fulfilment rules. Membership, access, persistence,
// account balances and billing remain exclusively in the authenticated handlers.
function makeOrder(code,from,to,x) {
    if(!to.available)fail('这位伙伴暂时不接新单。',409);
    if(to.version!==x.profileVersion)fail('对方名片或价格已更新，请刷新后核对。',409);
    const lines=x.lines.map(({id,qty})=>{
      const service=to.services.find(s=>s.id===id);
      if(!service)fail('服务已下架，请重选。',409);
      number(service.priceCents*qty,'金额');
      return {...service,qty};
    });
    const at=stamp(),id=code+'-'+x.requestId;
    const order={id,from:code,to:x.to,fromName:from.name,toName:to.name,title:x.title,scope:x.scope,lines,
      ...(x.projectView?{projectView:{...x.projectView,updatedAt:at}}:{}),
      ...(x.projectGroup?{projectGroup:x.projectGroup}:{}),
      ...(x.workStart?{workStart:x.workStart,workEnd:x.workEnd}:{}),
      amountCents:x.amountCents,due:x.due,payDue:x.payDue,status:'invited',paidCents:0,quote:null,change:null,
      deliveries:[],payments:[],version:1,createdAt:at,updatedAt:at,
      events:[{by:code,action:'order',at,note:(x.workStart?'工作 '+x.workStart+' 至 '+x.workEnd+'，':'')+'提出委托 '+money(x.amountCents)+'，交付 '+x.due+'，付款 '+x.payDue,version:1}]};
    return order;
}

function advance(order,x,by) {
  const buyer=order.from===by, supplier=order.to===by;
  const current=order.status, action=x.action;
  if(!buyer&&!supplier)fail('无此委托。',404);
  if(order.version!==x.version)conflict();
  const must=ok=>{if(!ok)conflict();};
  const at=stamp();
  let message='';
  if(order.change&&!['acceptChange','rejectChange','share','unshare'].includes(action)) fail('请先处理待确认的变更。',409);
  switch(action){
    case 'costPermission':
      must(buyer&&order.projectView&&['invited','accepted','revision','delivered'].includes(current));
      if(x.allowCost)order.projectView.allowCost=true;
      else delete order.projectView.allowCost;
      order.projectView.updatedAt=at;
      message=x.allowCost?'开通制作成本报价权限':'关闭制作成本报价权限';break;
    case 'costSubmit': {
      must(supplier&&order.projectView?.allowCost===true&&['accepted','revision','delivered'].includes(current)&&!order.pendingCost);
      const {mode,totalCents,note,rows,requestId,source}=x;
      order.pendingCost={mode,totalCents,note,rows,requestId,at,revision:(order.costRevision||0)+1,
        ...(source?{original:{name:source.name,size:source.size,hash:source.hash}}:{})};
      order.costRevision=order.pendingCost.revision;
      message='提交制作成本报价 V'+order.costRevision+' · '+money(totalCents)+(mode==='extra'?' · 另计预算':' · 委托内含');break;
    }
    case 'costApprove':
    case 'costReject': {
      const cost=order.pendingCost;
      must(buyer&&order.projectView?.allowCost===true&&['accepted','revision','delivered'].includes(current)&&cost);
      if(action==='costApprove'){
        must(x.totalCents===cost.totalCents);
        order.approvedCost={...cost,approvedAt:at};
        message='确认制作成本 V'+cost.revision+' · '+money(cost.totalCents)+(cost.mode==='extra'?' · 另计预算，不改变委托金额':' · 已含在委托内');
      }else message='退回制作成本报价 V'+cost.revision+' · '+x.note;
      delete order.pendingCost;
      break;
    }
    case 'share':
      must(buyer&&!['settled','cancelled','declined'].includes(current));
      order.projectView={...x.projectView,updatedAt:at};
      message='更新共享项目与资料';break;
    case 'unshare':
      must(buyer&&order.projectView);
      delete order.projectView;message='停止共享项目与资料';break;
    case 'accept':
      must(supplier&&current==='invited'&&!order.quote);
      order.status='accepted';message='接受委托，约定总额 '+money(order.amountCents);break;
    case 'decline':
      must(supplier&&current==='invited');order.status='declined';order.quote=null;message='谢绝本次委托';break;
    case 'cancel':
      must(buyer&&current==='invited');order.status='cancelled';order.quote=null;message='撤回本次邀请';break;
    case 'quote':
      must(supplier&&current==='invited'&&!order.quote);
      order.quote={amountCents:x.amountCents,note:x.note};
      message='提出新报价 '+money(x.amountCents)+' · '+x.note;break;
    case 'withdrawQuote':case 'acceptQuote':case 'rejectQuote':
      must(current==='invited'&&order.quote&&(action==='withdrawQuote'?supplier:buyer));
      if(action==='acceptQuote'){
        order.amountCents=order.quote.amountCents;order.status='accepted';
        message='确认合作，约定总额 '+money(order.amountCents);
      }else message=action==='withdrawQuote'?'撤回报价':'退回报价，等待重新协商';
      order.quote=null;break;
    case 'propose':
      must(['accepted','revision','delivered'].includes(current)&&!order.change);
      number(order.amountCents+x.deltaCents,'调整后的总价',1);
      if(!x.workStart&&order.workEnd&&order.workEnd>x.due)fail('交付日早于工作日，请同时调整档期。');
      order.change={by,note:x.note,deltaCents:x.deltaCents,due:x.due,payDue:x.payDue,
        ...(x.workStart||order.workStart?{workStart:x.workStart||order.workStart,workEnd:x.workEnd||order.workEnd}:{})};
      message=(order.change.workStart?'工作 '+order.change.workStart+' 至 '+order.change.workEnd+'，':'')+'申请调整 '+money(x.deltaCents)+'，交付 '+x.due+'，付款 '+x.payDue+' · '+x.note;break;
    case 'acceptChange':case 'rejectChange': {
      const c=order.change;
      must(c&&c.by!==by&&['accepted','revision','delivered'].includes(current));
      if(action==='acceptChange'){
        order.amountCents+=c.deltaCents;order.due=c.due;order.payDue=c.payDue;
        if(c.workStart){order.workStart=c.workStart;order.workEnd=c.workEnd}
        if(current==='delivered')order.status='revision';
        message='确认变更，现总额 '+money(order.amountCents)+'，交付 '+c.due+'，付款 '+c.payDue+' · '+c.note;
      }else message='未接受变更，沿用原约定';
      order.change=null;break;
    }
    case 'deliver':
      must(supplier&&['accepted','revision'].includes(current));
      order.deliveries.push({url:x.url,note:x.note,at});
      order.status='delivered';message='提交版本 '+order.deliveries.length+' · '+x.note;break;
    case 'revise':
      must(buyer&&current==='delivered');order.status='revision';message='需要修改 · '+x.note;break;
    case 'approve':
      must(buyer&&current==='delivered');if(order.pendingCost)fail('请先确认或退回制作成本报价，再验收。',409);order.status='approved';message='验收版本 '+order.deliveries.length+'，应付 '+money(order.amountCents);break;
    case 'pay':
      must(buyer&&current==='approved');
      if(order.payments.some(p=>p.ref===x.ref))fail('同一笔凭证已登记，请核对凭证号。',409);
      if(order.paidCents+x.amountCents>order.amountCents)fail('金额超过未付余额。',409);
      order.paidCents+=x.amountCents;
      order.payments.push({amountCents:x.amountCents,ref:x.ref,at});
      if(order.paidCents===order.amountCents)order.status='paid';
      message='登记付款 '+money(x.amountCents)+' · '+x.ref;break;
    case 'receipt':
      must(supplier&&current==='paid');order.status='settled';message='确认全款到账 '+money(order.amountCents);break;
    default:fail('未知操作。');
  }
  if(['cancelled','declined'].includes(order.status))delete order.projectView;
  if(!order.projectView?.allowCost&&['share','unshare','costPermission'].includes(action)){
    if(order.pendingCost){delete order.pendingCost;message+=' · 未确认的制作成本报价已撤回'}
    if(order.approvedCost?.original)delete order.approvedCost.original;
  }
  order.version++;order.updatedAt=at;
  order.events.push({action,by,at,note:message,version:order.version});
  return order;
}

export function openHub(directory,config={}) {
  mkdirSync(directory,{recursive:true,mode:0o700});
  const db=new DatabaseSync(path.join(directory,'baoying.sqlite3'));
  // A store review instance must have its own empty database. No flag can
  // convert an installed live hub into a sandbox, or reopen a sandbox as live.
  const initialized=db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='config'").get();
  if(initialized&&!!db.prepare("SELECT 1 FROM config WHERE key='store-sandbox'").get()!==sandbox){
    db.close();fail('支付沙盒必须使用独立的全新中台数据目录。',409);
  }
  db.exec(schema);
  if(sandbox&&!initialized)db.prepare("INSERT INTO config VALUES('store-sandbox','1')").run();
  db.exec(financeSchema);
  const get=(query,...args)=>db.prepare(query).get(...args);
  const run=(query,...args)=>db.prepare(query).run(...args);
  const all=(query,...args)=>db.prepare(query).all(...args);
  function commit(fn) {
    db.exec('BEGIN IMMEDIATE');
    try{const result=fn();db.exec('COMMIT');return result;}
    catch(e){db.exec('ROLLBACK');throw e;}
  }
  // Only an explicit, one-time deployment can add a public identity to a local hub.
  // A browser Host or proxy header must never choose the origin used in invitations.
  const aliases=new Map();
  function pinAliases(primary){
    for(const alias of hubOriginAliases(primary,globalThis.process.env.BIIN_PUBLIC_ORIGIN_ALIASES)){
      const url=new URL(alias);
      aliases.set(url.host,alias);
      if(!url.port)aliases.set(url.host+':443',alias);
    }
    return primary;
  }
  const isPublicAlias=value=>[...aliases.values()].includes(value);
  let legacyOrigin,bind;
  const origin=commit(()=>{
    const previous=get("SELECT value FROM config WHERE key='origin'")?.value;
    const pinned=get("SELECT value FROM config WHERE key='public_origin'")?.value;
    if(pinned||config.bindLocal&&previous?.startsWith('http:')){
      const target=new URL(validateOrigin(pinned||config.origin));
      if(!previous||!validateOrigin(previous).startsWith('http:')||target.protocol!=='https:'||
         isIP(target.hostname)||!target.hostname.includes('.')||/\.(localhost|local|internal)$|\.$/.test(target.hostname)||
         pinned&&config.origin&&pinned!==config.origin)
        fail('公网协作地址与原绑定不符，请核对中台数据目录与 HTTPS 协作域名。');
      legacyOrigin=previous;
      bind=!pinned;
      return pinAliases(target.origin);
    }
    if(previous&&config.origin&&config.origin!==previous)fail('当前网络已绑定另一个站点，请核对数据目录及站点根地址。');
    if(!previous&&!config.origin)fail('请先初始化网络，设置站点根地址。');
    const entry=validateOrigin(previous||config.origin);
    run("INSERT OR IGNORE INTO config VALUES ('origin',?)",entry);
    return pinAliases(entry);
  });
  const audit=(member,key,details)=>run('INSERT INTO events(member,name,at,details) VALUES (?,?,?,?)',member,key,stamp(),JSON.stringify(details));
  const member=code=>get('SELECT * FROM members WHERE code=?',code);
  const policy=code=>get('SELECT * FROM by_permissions WHERE code=?',code);
  function permissions(code){
    const row=policy(code);
    const valid=(hub.enrollment.end(code)??Infinity)>Date.now();
    return {invite:!!member(code)?.admin&&hub.enrollment.mode()==='invite',order:valid&&row?.can_order!==0,receive:valid&&row?.can_receive!==0,publish:row?.can_publish!==0};
  }
  function allowed(code){
    if(policy(code)?.suspended)fail('该工作室接入已暂停，请联系柏应运营方。',403);
  }
  function invitation({issuer='cli',admin=false,restore=null,reserve=null,note=''}={}) {
    if(!restore&&issuer!=='self-service'&&hub.enrollment.mode()!=='invite')fail('已开放自助入网，新成员请在工作台申请。原号仍可恢复。',409);
    if(restore&&!member(memberCode(restore)))fail('找不到这个柏应号。',404);
    if(restore&&!member(restore).revoked)fail('请先解除旧设备的接入，再申请恢复原号。',409);
    if(restore)run('DELETE FROM invites WHERE restore=? AND claimed IS NULL',restore);
    if(reserve){
      memberCode(reserve);
      run('DELETE FROM by_reservations WHERE hash IN (SELECT hash FROM invites WHERE expiry<=? OR claimed IS NOT NULL)',Date.now());
      if(member(reserve)||get('SELECT 1 FROM by_reservations WHERE code=?',reserve))fail('该柏应号已被分配，请换一个。',409);
    }
    const key=randomTicket(),expiry=Date.now()+86_400_000;
    run('INSERT INTO invites(hash,issuer,admin,expiry,restore) VALUES(?,?,?,?,?)',digest(key),issuer,+admin,expiry,restore);
    if(reserve||note)run('INSERT INTO by_reservations(hash,code,note) VALUES(?,?,?)',digest(key),reserve,note);
    audit(issuer,'invite',{admin,restore,expiry,reserve});
    return origin+'/#join='+key;
  }
  function disable(code) {
    if(!member(memberCode(code)))fail('找不到这个工作室。',404);
    run('UPDATE members SET pub=NULL,revoked=1 WHERE code=?',code);
    run("UPDATE by_grants SET qcc=0,doubao=0,scenes='[]',revision=revision+1 WHERE code=?",code);
    run('UPDATE by_permissions SET suspended=0 WHERE code=?',code);
    run('DELETE FROM invites WHERE (issuer=? OR restore=? OR claimed=?)',code,code,code);
    audit(code,'revoke',{});
  }
  function claim(x,pub) {
    const hash=digest(x.ticket);
    const invite=get('SELECT * FROM invites WHERE hash=? AND expiry>?',hash,Date.now());
    if(!invite)fail('邀请无效或已过期，请联系邀请人重新生成。',410);
    if(x.restore&&invite.restore!==x.restore)fail('邀请与原柏应号不符。请在中台为原号生成恢复邀请。',409);
    if(invite.claimed){
      const prior=member(invite.claimed);
      if(invite.signer===pub&&prior?.pub===pub&&!prior.revoked)return prior;
      fail('邀请已领取，请使用新邀请。',410);
    }
    if(!invite.restore&&invite.issuer!=='self-service'&&hub.enrollment.mode()!=='invite')fail('请在工作台申请入网，原号请使用恢复邀请。',409);
    if(get('SELECT 1 FROM members WHERE pub=?',pub))fail('工作台已经连接。',409);
    let code=invite.restore;
    const reserved=get('SELECT code FROM by_reservations WHERE hash=?',hash)?.code;
    if(code){
      if(!member(code)?.revoked)fail('该号码已恢复，请联系运营方。',409);
      // Keep the archived identity. Only the installation key changes.
      run('UPDATE members SET pub=?,revoked=0 WHERE code=?',pub,code);
      run('UPDATE by_wallet SET accepted=-1 WHERE code=?',code);
    }else{
      for(let i=0;i<64;i++){
        const candidate=reserved||String(randomInt(100000,1000000));
        if(!member(candidate)&&(reserved||!get('SELECT 1 FROM by_reservations r JOIN invites i ON i.hash=r.hash WHERE r.code=? AND i.expiry>? AND i.claimed IS NULL',candidate,Date.now()))){code=candidate;break;}
      }
      if(!code)fail('暂未分配到可用号码，请稍后再试。',503);
      const profile={code,name:x.name,city:x.city,bio:'',headline:'',accent:'#245ed5',avatar:'',
        available:true,portfolio:[],services:[],version:1};
      run('INSERT INTO members(code,pub,admin,profile,created) VALUES(?,?,?,?,?)',code,pub,invite.admin,JSON.stringify(profile),stamp());
    }
    run('UPDATE invites SET claimed=?,signer=? WHERE hash=?',code,pub,hash);
    audit(code,invite.restore?'restore':'join',{issuer:invite.issuer});
    return member(code);
  }
  function snapshot(code,compact=false) {
    const me=member(code);
    if(!me||me.revoked)fail('工作台连接已失效。',401);
    const members=compact?[]:all('SELECT m.profile,p.can_receive,p.can_publish FROM members m LEFT JOIN by_permissions p ON p.code=m.code WHERE m.code<>? AND m.revoked=0 AND COALESCE(p.suspended,0)=0 ORDER BY m.created DESC',code)
       .map(r=>{
        const profile=JSON.parse(r.profile);
        if(r.can_publish===0){delete profile.shareBusy;delete profile.busy;delete profile.busyAt}
        if(r.can_receive===0||(hub.enrollment.end(profile.code)??Infinity)<=Date.now())profile.available=false;
        return profile;
      });
    const orders=all('SELECT data FROM orders WHERE client=? OR supplier=? ORDER BY updated DESC',code,code).map(r=>JSON.parse(r.data));
    const active=JSON.parse(me.profile);
    const expiry=hub.enrollment.end(code);
    if(expiry)active.expiresAt=new Date(expiry).toISOString();
    const partnershipTasks=[];
    if(compact&&get("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='partnerships'")){
      for(const row of all("SELECT p.data FROM partnership_readers r JOIN partnerships p ON p.id=r.id WHERE r.code=? AND p.status IN ('inviting','active') ORDER BY p.updated DESC",code)){
        const p=JSON.parse(row.data);
        const owed=p.expenses.reduce((sum,e)=>sum+(e.parts.find(r=>r.code===code&&r.state==='due')?.amountCents||0),0);
        const labels=[];
        if(p.current===code)labels.push('请选择项目份额');
        if(owed)labels.push('共担待支付 ¥'+(owed/100).toFixed(2));
        if(p.owner===code&&p.expenses.some(e=>!e.financeId&&e.parts.some(r=>r.state==='paid')))labels.push('核实分摊款');
        if(p.owner===code&&p.expenses.some(e=>!e.financeId&&e.invoice==='pending'))labels.push('待补票');
        if(labels.length)partnershipTasks.push({id:p.id,title:p.title,label:labels.join(' · ')});
      }
    }
    return {connected:true,origin,...(compact?{partnershipTasks,financeTasks:financeTasks(db,code)}:{}),me:compact?{code,portfolio:[],shareBusy:!!active.shareBusy,busy:active.busy||[]}:active,members,orders,canInvite:permissions(code).invite,capabilities:permissions(code)};
  }
  function insertOrder(code,x) {
    if(code===x.to)fail('请选择另一家工作室。');
    const other=member(x.to);
    if(!other||other.revoked||policy(x.to)?.suspended||!permissions(x.to).receive)fail('该工作室暂不可用。',409);
    const from=JSON.parse(member(code).profile),to=JSON.parse(other.profile);
    const order=makeOrder(code,from,to,x);
    const {id,createdAt:at}=order;
    run('INSERT INTO orders(id,client,supplier,data,updated) VALUES(?,?,?,?,?)',id,code,x.to,JSON.stringify(order),at);
    audit(code,'order',{id,version:1});
  }
  function operate(code,x) {
    const record=get('SELECT data FROM orders WHERE id=? AND (client=? OR supplier=?)',x.id,code,code);
    if(!record)fail('无此委托。',404);
    const order=advance(JSON.parse(record.data),x,code);
    if(x.action==='pay')checkOrderBankRef(db,code,x.ref);
    if(x.action==='costSubmit'&&x.source)
      run('INSERT INTO cost_originals(order_id,proposal,content) VALUES(?,?,?)',x.id,x.requestId,Buffer.from(x.source.base64,'base64'));
    // Never include the file contents in the main snapshot. Retain only the live proposal and the last approved sheet.
    if(['costSubmit','costApprove','costReject','share','unshare','costPermission'].includes(x.action))
      run('DELETE FROM cost_originals WHERE order_id=? AND proposal NOT IN (?,?)',x.id,
        order.pendingCost?.original?order.pendingCost.requestId:'',order.approvedCost?.original?order.approvedCost.requestId:'');
    run('UPDATE orders SET data=?,updated=? WHERE id=?',JSON.stringify(order),order.updatedAt,order.id);
    audit(code,x.action,{id:order.id,version:order.version});
  }
  function syncTimeline(code,{id,timeline}){
    const row=get('SELECT data FROM orders WHERE id=? AND client=?',id,code);
    if(!row)fail('无法更新该委托的项目。',404);
    const order=JSON.parse(row.data),view=order.projectView;
    if(!view?.timeline||['settled','cancelled','declined'].includes(order.status))return;
    if(JSON.stringify(view.timeline)===JSON.stringify(timeline))return;
    // Schedule refreshes never change the accepted order terms or invalidate a pending quote.
    view.timeline=timeline;view.updatedAt=stamp();
    run('UPDATE orders SET data=? WHERE id=?',JSON.stringify(order),id);
    audit(code,'project-progress',{id});
  }
  function requestOrigin(req){
    if(!req)return origin;
    const h=req.headers,local=req.socket.remoteAddress==='127.0.0.1';
    // No URL coercion or fallback verification. Only the configured Host selects a legacy port.
    const target=aliases.get(h.host?.toLowerCase());
    if(target){
      if(!local||h['x-forwarded-proto']!=='https'||h.forwarded!==undefined||
         (h['x-forwarded-host']!==undefined&&aliases.get(h['x-forwarded-host'].toLowerCase())!==target)||
         (h['x-real-ip']!==undefined&&!isIP(h['x-real-ip']))||
         (req.headersDistinct?.host?.length??1)!==1)
        fail('旧协作入口的 HTTPS 代理信息异常，请联系运营方。',401);
      return target;
    }
    if(legacyOrigin&&local&&h.host===new URL(legacyOrigin).host&&
       !Object.keys(h).some(k=>k.startsWith('x-forwarded-')||k==='x-real-ip'||k==='forwarded'))return legacyOrigin;
    return origin;
  }
  function process(op,envelope,req) {
    const target=requestOrigin(req);
    checkSign(target,op,envelope);
    const {publicKey:pub,nonce}=envelope;
    const x=op==='finance'?cleanFinance(envelope.data):op==='partnerships'?(envelope.data?.action==='pitch'?cleanPitch:cleanPartnership)(envelope.data):clean(op,envelope.data);
    checkMediaOrigin(origin,x);
    return commit(()=>{
      run('DELETE FROM nonces WHERE expiry<?',Date.now());
      if(!run('INSERT OR IGNORE INTO nonces VALUES (?,?,?)',pub,nonce,Date.now()+241_000).changes)fail('请求已处理。',409);
      const actor=op==='join'?claim(x,pub):get('SELECT * FROM members WHERE pub=? AND revoked=0',pub);
      if(!actor)fail('工作台授权已失效，请联系网络运营方恢复号码。',401);
      const {code}=actor;
      allowed(code);
      const caps=permissions(code);
      if(op==='finance')return finance(db,code,x);
      if(op==='partnerships')return (x.action==='pitch'?pitch:partnership)(db,code,x,who=>(hub.enrollment.end(who)??Infinity)>Date.now());
      if(op==='order'&&!caps.order)fail('运营方暂停了该工作室的发单权限。',403);
      if(op==='profile'&&!caps.publish)fail('运营方暂停了该工作室的名片编辑权限。',403);
      if(op==='action'&&['accept','quote'].includes(x.action)&&!caps.receive)fail('运营方暂停了该工作室的接单权限。',403);
      if(op==='costFile'){
        const row=get('SELECT data FROM orders WHERE id=? AND (client=? OR supplier=?)',x.id,code,code);
        if(!row)fail('没有此报价原件。',404);
        const order=JSON.parse(row.data);
        const original=[order.pendingCost,order.approvedCost].find(r=>r?.requestId===x.requestId)?.original;
        if(!order.projectView?.allowCost||!original)fail('该报价原件不可用。',404);
        const bytes=get('SELECT content FROM cost_originals WHERE order_id=? AND proposal=?',x.id,x.requestId)?.content;
        if(!bytes||digest(bytes)!==original.hash)fail('原件校验失败，请重新提交。',409);
        audit(code,'costFile',{id:x.id});
        return {name:original.name,base64:Buffer.from(bytes).toString('base64'),hash:original.hash};
      }
      if(op==='state')for(const update of x.sync||[])syncTimeline(code,update);
      if(op==='state'&&x.busy&&caps.publish){
        const card=JSON.parse(actor.profile);
        if(card.shareBusy&&JSON.stringify(card.busy)!==JSON.stringify(x.busy)){
          card.busy=x.busy;card.busyAt=stamp();
          run('UPDATE members SET profile=? WHERE code=?',JSON.stringify(card),code);
        }
      }
      let invitationCode;
      if(op==='disconnect'){
        disable(code);
        return {connected:false};
      }
      if(op==='invite'){
        if(!actor.admin)fail('请由网络运营方发送邀请。',403);
        invitationCode=invitation({issuer:code});
      }else if(op==='profile'){
        const old=JSON.parse(actor.profile);
        if(old.version!==x.version)fail('名片已更新，请刷新后再编辑。',409);
        run('UPDATE members SET profile=? WHERE code=?',JSON.stringify({...x,...(old.identityType?{identityType:old.identityType}:{}),
          ...(x.contact===undefined&&old.contact?{contact:old.contact}:{}),code,version:x.version+1,...(x.shareBusy?{busyAt:stamp()}:{})}),code);
        audit(code,'profile',{version:x.version+1});
      }else if(op==='order'||op==='action'||op==='cost'){
        const fp=digest(JSON.stringify([op,x]));
        const prior=get('SELECT fingerprint FROM receipts WHERE code=? AND id=?',code,x.requestId);
        if(prior&&prior.fingerprint!==fp)fail('同一操作编号的内容发生变化，请刷新。',409);
        if(!prior){
          if(op==='order')insertOrder(code,x);
          else operate(code,op==='cost'?{...x,action:'costSubmit'}:x);
          run('INSERT INTO receipts VALUES(?,?,?)',code,x.requestId,fp);
        }
      }
      const data=snapshot(code,op==='state'&&!!x.compact);
      data.origin=target;
      if(op==='state'&&isPublicAlias(target))data.canonicalOrigin=origin;
      if(invitationCode)data.invitation=invitationCode;
      return data;
    });
  }
  function authenticate(op,envelope,req) {
    if(!['releases/list','releases/file','providers'].includes(op))fail('无效的授权请求。',403);
    checkSign(requestOrigin(req),op,envelope);
    const {publicKey:pub,nonce}=envelope;
    return commit(()=>{
      const actor=get('SELECT code FROM members WHERE pub=? AND revoked=0',pub);
      if(!actor)fail('请先接入柏应工作台。',401);
      allowed(actor.code);
      run('DELETE FROM nonces WHERE expiry<?',Date.now());
      if(!run('INSERT OR IGNORE INTO nonces VALUES(?,?,?)',pub,nonce,Date.now()+241000).changes)fail('请求已处理。',409);
      return actor.code;
    });
  }
  const hub={
    origin,legacyOrigin,requestOrigin,db,process,directory,authenticate,
    isPublicAlias,
    templates:createContractLibrary({db,commit,audit,initial:initialContractLibrary}),
    providers:createProviders({db,directory,commit,audit,member,allowed,billing:()=>hub.enrollment.billing,query:config.query,chat:config.chat}),
    invite:options=>commit(()=>invitation(options)),
    revoke:code=>commit(()=>disable(code)),
    cancelInvites:()=>commit(()=>{
      const n=run('DELETE FROM invites WHERE claimed IS NULL').changes;
      audit('cli','cancelInvites',{count:n});return n;
    }),
    list:()=>all("SELECT m.code,m.admin,m.revoked,COALESCE(p.suspended,0) AS suspended,json_extract(m.profile,'$.name') AS name FROM members m LEFT JOIN by_permissions p ON m.code=p.code ORDER BY m.code"),
    close:()=>{hub.enrollment.close();db.close()}
  };
  hub.enrollment=createEnrollment({db,origin,directory,commit,audit,run,get,all,providers:hub.providers,
    trialRules:{makeOrder,advance},gateway:config.gateway,
    issue:(row,pub)=>{
      const ticket=invitation({issuer:'self-service'}).split('#join=')[1];
      const joined=claim({ticket,name:row.name,city:row.city},pub);
      run('UPDATE members SET profile=? WHERE code=?',JSON.stringify({...JSON.parse(joined.profile),identityType:row.kind}),joined.code);
      return joined.code;
    },snapshot:code=>{allowed(code);return snapshot(code)}});
  hub.enroll=async(envelope,req)=>{
    const target=requestOrigin(req);
    checkSign(target,'enroll',envelope);
    const {publicKey:pub,nonce}=envelope;
    commit(()=>{
      run('DELETE FROM nonces WHERE expiry<?',Date.now());
      if(!run('INSERT OR IGNORE INTO nonces VALUES(?,?,?)',pub,nonce,Date.now()+241000).changes)fail('请求已处理。',409);
    });
    const result=await hub.enrollment.serve(pub,envelope.data);
    return result.connected?{...result,origin:target}:result;
  };
  const control=createControl({hub,upgrade:config.upgrade,get,all,run,commit,audit,invitation,disable,member,permissions});
  if(bind)commit(()=>{
    run("INSERT INTO config VALUES ('public_origin',?)",origin);
    audit('operator','bind-public',{});
  });
  return Object.assign(hub,control);
}

export function hubServer(hub) {
  const admissionLimits=new Map(),window=new Map(),instance=randomBytes(12).toString('hex');
  function reply(res,status,data) {
    const payload=Buffer.from(JSON.stringify(data));
    res.writeHead(status,{'content-type':'application/json; charset=utf-8','content-length':payload.length,
      'cache-control':'no-store','content-security-policy':"default-src 'none'; frame-ancestors 'none'",
      'x-content-type-options':'nosniff','referrer-policy':'no-referrer'});
    res.end(payload);
  }
  const server=createServer({maxHeaderSize:8192},async(req,res)=>{
    try{
      if(req.url==='/ledger/experience/')return await hub.enrollment.experience(req,res);
      if(req.url==='/payments/wechat/checkout/')return await hub.enrollment.cashier.handle(req,res);
      const notification=/^\/payments\/(wechat|alipay|apple|huawei)\/notify$/.exec(req.url);
      if(notification&&req.method==='POST')return await hub.enrollment.handleNotification(req,res,notification[1]);
      // Ephemeral routing diagnostic. No persistent identifier or invitation is exposed.
      if(['/health','/v1/join','/admin/session'].includes(req.url))res.setHeader('x-biin-instance',instance);
      const health=req.method==='GET'&&req.url==='/health';
      if(health||req.url==='/v1/join'&&req.method==='POST'){
        const target=hub.requestOrigin?.(req);
        const alias=hub.isPublicAlias?.(target);
        if(health)return reply(res,200,{ok:true,hubVersion:HUB_VERSION,
          ...(alias?{origin:target,canonicalOrigin:hub.origin}:{})});
        if(alias)res.setHeader('x-biin-signing-origin',target);
      }
      if(req.url==='/admin'||req.url.startsWith('/admin/')||req.url.startsWith('/v1/releases/'))return await hub.handleControl(req,res,(status,data)=>reply(res,status,data));
      if(req.method!=='POST'||!/^\/v1\/(join|state|profile|order|action|cost|costFile|disconnect|invite|partnerships|finance|providers)$/.test(req.url))fail('请在自己的工作台使用协作功能。',404);
      if(req.headers.origin||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers['content-type']||''))fail('需要服务器端 JSON 请求。',415);
      const ip=req.socket.remoteAddress,now=Math.floor(Date.now()/60000);
      let meter=window.get(ip);
      if(!meter||meter.minute!==now){meter={count:0,minute:now};window.set(ip,meter);}
      if(++meter.count>2400)fail('网络繁忙，请稍后再试。',429);
      const op=req.url.slice(4),max=op==='join'?2300000:['cost','providers','finance'].includes(op)?12*1024*1024:['profile','state','order','action'].includes(op)?1_048_576:65_536;
      if(Number(req.headers['content-length'])>max)fail('提交内容过大。',413);
      let length=0;
      const parts=[];
      for await(const chunk of req){
        length+=chunk.length;
        if(length>max)fail('提交内容过大。',413);
        parts.push(chunk);
      }
      let body;
      try{body=JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{fail('请求格式错误。');}
      // Reuse the installed edge's join allowlist. A different signing domain
      // prevents interpreting an existing invite packet as an enrollment.
      if(op==='join'&&body?.data?.enrollment===1){
        // Only the loopback TLS edge supplies x-real-ip. Anonymous keys alone
        // cannot stop a single source submitting many identity documents.
        const addr=ip==='127.0.0.1'&&isIP(req.headers['x-real-ip']||'')?req.headers['x-real-ip']:ip;
        if(admissionLimits.size>=8000)for(const [id,item] of admissionLimits)if(item.minute!==now)admissionLimits.delete(id);
        let limits=admissionLimits.get(addr);
        if(!limits||limits.minute!==now){
          if(admissionLimits.size>=8000)fail('请稍后重试。',429);
          limits={minute:now,all:0,images:0};admissionLimits.set(addr,limits);
        }
        if(++limits.all>180||(['recognize','apply'].includes(body.data.action)&&++limits.images>20))fail('操作过于频繁，请稍后再试。',429);
        return reply(res,200,await hub.enroll(body,req));
      }
      if(op==='join'&&length>65536)fail('邀请内容过大。',413);
      if(op==='providers'){
        const code=hub.authenticate(op,body,req);
        if(body.data?.action==='templates'){
          if(length>16384)fail('模板请求过大。',413);
          return reply(res,200,hub.templates.serve(code,body.data));
        }
        if(body.data?.action==='billing'&&length>16384)fail('账单请求过大。',413);
        return reply(res,200,await hub.providers.serve(code,body.data));
      }
      reply(res,200,hub.process(op,body,req));
    }catch(e){
      if(res.destroyed)return;if(res.headersSent)return res.destroy();
      const status=Number.isInteger(e.status)?e.status:500;
      reply(res,status,{error:status<500?e.message:'协作服务暂时不可用，请核对最新记录后重试。'});
    }
  });
  server.headersTimeout=12000;server.requestTimeout=600000;server.keepAliveTimeout=5000;
  return server;
}
