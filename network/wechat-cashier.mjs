// An opaque, short-lived handoff from an authenticated studio to the merchant domain.
// No order number in the URL, third-party scripts, redirect target, or studio cookies.
import {randomBytes} from 'node:crypto';
import {isIP} from 'node:net';
import {fail} from './protocol.mjs';
import {wxSceneInfo} from './payment-gateways.mjs';

const path='/payments/wechat/checkout/';
const site='https://biin.work';
const h5Link=/^https:\/\/wx\.tenpay\.com\/cgi-bin\/mmpayweb-bin\/checkmweb\?[^#\s]+$/;
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=cents=>'¥'+(cents/100).toFixed(2);
const mobile=ua=>/iPhone|iPod|Android.+Mobile/i.test(ua)&&!/MicroMessenger|BIINMobile|ArkWeb|; wv\)|Weibo|QQ\/|Electron/i.test(ua);

function browser(){
 const ticket=location.hash.slice(1);
 if(!ticket)return;
 history.replaceState(null,'',location.pathname);
 const el=id=>document.getElementById(id);
 const say=text=>el('hint').textContent=text;
 el('offer').hidden=true; el('bill').hidden=false;
 async function send(action){
  const result=await fetch(location.pathname,{method:'POST',credentials:'omit',cache:'no-store',
   headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket,action})});
  if(!result.ok)throw Error();
  return result.json();
 }
 const button=el('pay');
 function retry(){say('暂时无法继续。请回到原工作台查询订单，未扣款时可继续原订单。')}
 send('inspect').then(data=>{
  el('title').textContent=data.title;
  el('price').textContent=data.amount;
  el('order').textContent='订单尾号 '+data.suffix;
  say('请核对服务和金额，在微信内确认收款方。');
  button.hidden=false;
  button.onclick=async()=>{
   button.disabled=true; say('正在连接微信…');
   try{
    const data=await send('prepare');
    const u=new URL(data.h5Url);
    if(u.origin!=='https://wx.tenpay.com'||u.username||u.password||u.pathname!=='/cgi-bin/mmpayweb-bin/checkmweb')throw Error();
    say('请回到原工作台查询付款结果。已扣款请勿重复支付。');
    location.assign(data.h5Url);
   }catch{retry()}
  };
 }).catch(retry);
}
function page({mode,plans,support,publishOffers},nonce,enabled){
 const rates=(mode==='paid'||(mode==='invite'&&publishOffers===true))?plans.map(p=>'<li><span>'+escape(p.title)+' · '+p.months+' 个月</span><b>'+money(p.amountCents)+'</b></li>').join(''):'';
 const help=escape(support?.email||'liutong@foomym.com');
 return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>柏应协作网络 · 微信支付</title>'+
 '<style nonce="'+nonce+'">*{box-sizing:border-box}body{margin:0;padding:7vh 18px;font:16px/1.7 system-ui,sans-serif;color:#172c50;background:linear-gradient(140deg,#eaeaff,#e5f6fb) fixed}main{max-width:490px;margin:auto}header{font-size:18px;font-weight:700;color:#3f51b5;margin:0 0 22px}section{padding:24px;border-radius:24px;background:#fff;box-shadow:0 10px 50px #35446b0d}h1{font-size:24px;line-height:1.4;margin:0 0 10px}p,footer{color:#425574;font-size:15px}ul{padding:0}li{display:flex;gap:12px;justify-content:space-between;padding:12px 0;border-bottom:1px solid #e1e6ee}b{white-space:nowrap}button{font:inherit;border:0;background:#384dbb;color:white;width:100%;border-radius:14px;padding:14px;cursor:pointer}button:disabled{opacity:.55}a{color:#3049b0}footer{margin:22px 4px}strong{display:block;font-size:32px;overflow-wrap:anywhere}small{color:#53658a}</style>'+
 '<main><header>BIIN　柏应</header><section id="offer"><h1>柏应协作网络</h1><p>展示作品与报价，寻找制作伙伴，跟进委托、交付与验收。独立管理工作室业务无需入网。</p>'+
 (rates?'<ul>'+rates+'</ul><p>以上为网页入网服务费，不包含项目委托款。'+(mode==='invite'?'当前凭邀请开通。':'工作台管理员申请并通过审核后可选购，到期不自动续费。')+'</p>':'<p>'+(mode==='free'?'目前可免费申请加入。':'当前仅限邀请加入。')+'</p>')+
 '<p>'+(enabled?'请在自己的工作台打开「协作网络」，确认订单后再到这里付款。':'手机网页微信支付暂未开放。')+'</p><a href="/ledger/experience/">在线体验与核价</a>　<a href="https://www.biin.work/#payment">了解协作服务</a>　<a href="/ledger/access/">工作台登录</a></section>'+
 '<section id="bill" hidden><h1 id="title">核对订单</h1><strong id="price"></strong><small id="order"></small><p id="hint" role="status">请在手机系统浏览器内打开。</p><button id="pay" hidden>前往微信支付</button></section>'+
 '<footer>开发运营、销售及开票由杭州推拉摇移文化传媒有限公司负责。网站备案及微信支付商户为福毛养猫（杭州）科技有限公司。<br>咨询、投诉或退款申请请发邮件至 <a href="mailto:'+help+'">'+help+'</a>，注明订单号和问题。请勿提供密码或证件照片。</footer></main>'+
 '<script nonce="'+nonce+'">('+browser.toString()+')()</script></html>';
}
export function createWechatCashier({origin,checkout,available,read,gateway,run,config,checking=()=>false,observeWx=(_order,_action,fn)=>fn()}){
 const ready=(origin==='https://hub-biin.bzhome.site:9443'&&!!isIP(process.env.BIIN_WECHAT_H5_RELAY_IP||''))||
  /^http:\/\/127\.0\.0\.1(?::\d+)?$/.test(origin);
 const tickets=new Map(),inFlight=new Set();
 const enabled=()=>ready&&available('h5').includes('wechat');
 function open(order){
  if(!enabled()||!order.wechatH5||order.platform!=='web'||order.channel!=='wechat')fail('手机网页微信支付暂未开放。',409);
  const now=Date.now();
  if(!(order.expiresAt>now+60000))fail('付款时间不足，请先查询原订单。',409);
  for(const [key,t] of tickets)if(t.expires<=now||t.id===order.id)tickets.delete(key);
  if(tickets.size>=4096)fail('请稍后继续原订单。',429);
  const ticket=randomBytes(32).toString('base64url');
  tickets.set(ticket,{id:order.id,expires:Math.min(now+300000,order.expiresAt)});
  return {cashierUrl:site+path+'#'+ticket};
 }
 function lookup(ticket){
  const t=tickets.get(ticket);
  if(!t||t.expires<=Date.now()||!enabled())fail('请在原工作台重新核对订单。',409);
  const row=checkout(t.id);
  if(!row||row.channel!=='wechat'||row.status!=='ordered')fail('请核对原订单。',409);
  const order=JSON.parse(row.metadata);
  if(order.id!==t.id||order.channel!=='wechat'||order.platform!=='web'||order.wechatH5!==true||
    !(order.expiresAt>Date.now()))fail('请核对原订单。',409);
  return {order,row};
 }
 async function prepare(ticket,payerClientIp){
  const {order,row}=lookup(ticket);
  if(!isIP(payerClientIp)||inFlight.has(order.id)||checking(order.id))fail('请重新核对订单。',409);
  wxSceneInfo(payerClientIp);
  if(!(order.expiresAt>Date.now()+60000))fail('请重新核对订单。',409);
  tickets.delete(ticket);
  inFlight.add(order.id);
  try{
   const credentials=read(row.credentials);
   if(!order.wechatStarted&&!run("UPDATE by_checkout SET metadata=? WHERE id=? AND status='ordered' AND metadata=?",
      JSON.stringify({...order,wechatStarted:true}),order.id,row.metadata).changes)fail('请核对原订单。',409);
   const {h5Url}=await observeWx(order,'prepay',()=>gateway.createPayment({...order,payerClientIp},credentials));
   if(!enabled()||checkout(order.id)?.status!=='ordered'||order.expiresAt<=Date.now()||!h5Link.test(h5Url))fail('请核对原订单。',409);
   return {h5Url};
  }finally{inFlight.delete(order.id)}
 }
 async function handle(req,res){
  if(!ready||req.url!==path||req.headers.cookie||req.headers.authorization||req.socket.remoteAddress!=='127.0.0.1')fail('请在工作台内操作。',404);
  const nonce=randomBytes(16).toString('hex');
  const send=(type,content)=>{
   res.writeHead(200,{'content-type':type+'; charset=utf-8','cache-control':'private, no-store',
    'referrer-policy':'origin','x-content-type-options':'nosniff','x-frame-options':'DENY',
    'content-security-policy':"default-src 'none'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'; connect-src 'self'; style-src 'nonce-"+nonce+"'; script-src 'nonce-"+nonce+"'"});
   res.end(content);
  };
  if(req.method==='GET')return send('text/html',page(config(),nonce,enabled()));
  const ip=req.headers['x-biin-browser-ip'];
  if(req.method!=='POST'||req.headers.origin!==site||req.headers['content-type']!=='application/json'||!isIP(ip||'')||
    !mobile(req.headers['user-agent']||''))fail('请使用手机系统浏览器。',403);
  let raw='';
  for await(const chunk of req){raw+=chunk;if(raw.length>256)fail('请求过长。',413)}
  let body;try{body=JSON.parse(raw)}catch{}
  if(typeof body?.ticket!=='string'||!/^[-_a-zA-Z0-9]{43}$/.test(body.ticket)||!['inspect','prepare'].includes(body.action))fail('请核对订单。',400);
  const {order}=lookup(body.ticket);
  const result=body.action==='prepare'?await prepare(body.ticket,ip):{
   title:order.kind==='credits'?'柏应服务点 · '+order.points+' 点':'协作网络 · '+order.months+' 个月',
   amount:money(order.amountCents),suffix:order.id.slice(-8)};
  send('application/json',JSON.stringify(result));
 }
 return {ready,open,prepare,handle,preparing:id=>inFlight.has(id)};
}
