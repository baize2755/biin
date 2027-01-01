// One TLS edge per service. No credentials or database access are required here.
import {isIP} from 'node:net';
import https from 'node:https';
import http from 'node:http';
import fs from 'node:fs';
import {pipeline} from 'node:stream';
import {pathToFileURL} from 'node:url';
import {adminEndpoint} from './preflight.mjs';

const hop=new Set(['connection','keep-alive','proxy-authenticate','proxy-authorization','te','trailer','transfer-encoding','upgrade',
 'forwarded','x-real-ip','x-client-ip','x-cluster-client-ip','x-original-forwarded-for','cf-connecting-ip','true-client-ip',
 'authorization','expect','oai-authenticated-user-id']);
function clean(raw){
 const other=(raw.connection||'').split(',').map(x=>x.trim().toLowerCase());
 return Object.fromEntries(Object.entries(raw).filter(([k])=>!hop.has(k)&&!other.includes(k)&&!k.startsWith('x-forwarded-')&&!k.startsWith('x-internal-')));
}
const signedAPI=/^\/v1\/(?:join|state|profile|order|action|cost|costFile|disconnect|invite|partnerships|finance|providers|releases\/(?:list|file))$/;
const paymentRoute=/^\/payments\/(wechat|alipay|apple|huawei)\/notify$/;
const paymentHub=new URL('https://hub-biin.bzhome.site:9443');
const experienceRoute='/ledger/experience/';
const checkoutRoute='/payments/wechat/checkout/';
const shopOrigin='https://biin.work';
const normIP=ip=>String(ip||'').replace(/^::ffff:(?=\d+\.)/i,'');
// Only the primary website is allowed to relay an end-user IP. Never trust
// forwarding headers on public browser requests, or send a studio cookie upstream.
function permitCashier(req,domain,hub,relayIP){
 const h=req.headers;
 if(domain.origin!==(hub?paymentHub.origin:shopOrigin))return 404;
 if(hub&&(!isIP(relayIP||'')||normIP(req.socket.remoteAddress)!==relayIP||!isIP(h['x-biin-browser-ip']||'')))return 403;
 if(h.authorization||h['proxy-authorization']||h['content-encoding']||h.trailer||
  ['origin','host','content-type','x-biin-browser-ip'].some(k=>req.headersDistinct?.[k]?.length>1))return 403;
 if(req.method==='GET'||(req.method==='HEAD'&&req.url===experienceRoute))return h['transfer-encoding']||Number(h['content-length']||0)>0?400:0;
 if(req.method!=='POST'||h.origin!==shopOrigin)return 403;
 if(h['content-type']!=='application/json')return 415;
 if(Number(h['content-length']||0)>(req.url===experienceRoute?768:256))return 413;
 return 0;
}
const paymentMax=256*1024;
const wechatHeaders=['wechatpay-serial','wechatpay-signature','wechatpay-signature-type','wechatpay-timestamp','wechatpay-nonce'];
function permittedPayment(req,domain,hub,channel){
 if(!channel||req.method!=='POST'||(!hub&&domain.origin!=='https://biin.work'))return 404;
 const h=req.headers;
 if(['origin','cookie','authorization','proxy-authorization'].some(k=>h[k]!==undefined))return 403;
 if(['host','content-type',...wechatHeaders].some(k=>req.headersDistinct?.[k]?.length>1))return 400;
 const type=channel==='alipay'?'application/x-www-form-urlencoded':'application/json';
 if(h['content-encoding']!==undefined||h.trailer!==undefined||
   !new RegExp('^'+type+'(?:\\s*;\\s*charset\\s*=\\s*(?:utf-8|"utf-8"))?$','i').test(h['content-type']||''))return 415;
 if(Number(h['content-length']||0)>paymentMax)return 413;
 return 0;
}

// Receive the complete bounded message first, including chunked deliveries. Only
// the primary website may relay to the fixed TLS origin. The hub uses loopback.
async function forwardPayment(req,res,channel,domain,hub,port,stop){
 const guest=req.url===experienceRoute;
 const cashier=req.url===checkoutRoute||guest;
 const parts=[];
 let length=0;
 const timeout=setTimeout(()=>stop(408),15000);
 try{
  for await(const chunk of req.iterator({destroyOnReturn:false})){
   length+=chunk.length;
   if(length>(guest?768:cashier?256:paymentMax))return stop(413);
   parts.push(chunk);
  }
 }finally{clearTimeout(timeout)}
 if(res.destroyed||res.headersSent)return;
 const headers={host:hub?domain.host:paymentHub.host,'content-length':length};
 if(req.method==='POST')headers['content-type']=req.headers['content-type'];
 if(cashier){
  headers['x-biin-browser-ip']=hub?req.headers['x-biin-browser-ip']:normIP(req.socket.remoteAddress);
  headers['user-agent']=(req.headers['user-agent']||'').slice(0,512);
  if(req.method==='POST')headers.origin=shopOrigin;
 }
 if(channel==='wechat')for(const k of wechatHeaders)if(req.headers[k]!==undefined)headers[k]=req.headers[k];
 if(hub){
  headers['x-forwarded-proto']='https';
  headers['x-real-ip']=req.socket.remoteAddress;
 }
 const destination=hub?{hostname:'127.0.0.1',port}:
  {hostname:paymentHub.hostname,port:paymentHub.port,servername:paymentHub.hostname,minVersion:'TLSv1.2',rejectUnauthorized:true};
 const upstream=(hub?http:https).request({...destination,path:req.url,method:req.method,headers,agent:false,
  signal:AbortSignal.timeout(20000)},r=>{
   if(r.statusCode>=300&&r.statusCode<400){r.destroy();return stop(502)}
   if(guest&&!hub&&req.method==='GET'&&r.statusCode!==200){r.destroy();return stop(502)}
   const h={'x-content-type-options':'nosniff','referrer-policy':'no-referrer','cache-control':'no-store'};
   for(const k of ['content-type','content-length','x-biin-payment-endpoint'])if(r.headers[k]!==undefined)h[k]=r.headers[k];
   if(cashier){
    h['referrer-policy']=guest?'no-referrer':'origin';
    h['x-frame-options']='DENY';
    h['content-security-policy']=r.headers['content-security-policy']||"default-src 'none'; frame-ancestors 'none'";
   }
   res.writeHead(r.statusCode,h);
   pipeline(r,res,()=>{});
  });
 upstream.on('error',()=>stop(502));
 res.on('close',()=>{if(!res.writableFinished)upstream.destroy()});
 upstream.end(Buffer.concat(parts,length));
}
function permittedAdmin(req,domain){
 const pathname=req.url.split('?')[0];
 const redirect=pathname==='/'||pathname==='/admin';
 if((!redirect&&!pathname.startsWith('/admin/'))||/[%\\\x00-\x20\x7f]|\/\//.test(pathname)||
    pathname.split('/').some(part=>part==='.'||part==='..'))return 404;
 if(!['GET','HEAD','POST'].includes(req.method)||(redirect&&req.method==='POST'))return 405;
 if(req.headers.origin!==undefined&&req.headers.origin!==domain.origin)return 403;
 if(req.method==='POST'&&req.headers.origin!==domain.origin)return 403;
 return 0;
}
export function permitted(req,domain,hub,relayIP){
 if(req.headers.host!==domain.host)return 421;
 if(req.url===checkoutRoute||req.url===experienceRoute&&domain.origin===(hub?paymentHub.origin:shopOrigin))return permitCashier(req,domain,hub,relayIP);
 if(req.url.startsWith('/payments/'))return permittedPayment(req,domain,hub,paymentRoute.exec(req.url)?.[1]);
 if(hub){
  if(req.method!=='POST'||!signedAPI.test(req.url))return 404;
  if(req.headers.origin!==undefined||req.headers.cookie!==undefined)return 403;
  if(!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers['content-type']||''))return 415;
  return 0;
 }
 if(!['GET','HEAD','POST','DELETE','PATCH','PUT','OPTIONS'].includes(req.method))return 405;
 let p;
 try{
  const u=new URL(req.url,domain);
  if(!req.url.startsWith('/')||req.url.startsWith('//')||u.origin!==domain.origin||req.url.includes('\\'))return 400;
  p=decodeURIComponent(u.pathname);
 }catch{return 400}
 if(/[\\\0%]/.test(p)||p.split('/').some(v=>v==='..'||v==='.')||
    !(['/', '/account-session.js','/ledger'].includes(p)||p.startsWith('/ledger/'))||
    /^\/ledger\/+(?:internal|admin)(?:\/|$)/i.test(p))return 404;
 if(req.headers.origin!==undefined&&req.headers.origin!==domain.origin)return 403;
 if(!['GET','HEAD','OPTIONS'].includes(req.method)&&req.headers.origin!==domain.origin)return 403;
 return 0;
}

export function createEdge(env=process.env){
 const hub=env.BIIN_TLS_ROLE==='hub';
 if(env.BIIN_TLS_ROLE&&!['workspace','hub'].includes(env.BIIN_TLS_ROLE))throw Error('Invalid edge role');
 const origin=hub?env.BAOYING_ORIGIN:env.BAICE_PUBLIC_ORIGIN;
 const domain=new URL(origin);
 if(domain.protocol!=='https:'||domain.origin!==origin)throw Error('Invalid HTTPS origin');
 let admin;
 if(env.BAOYING_ADMIN_ORIGIN){
  if(!hub)throw Error('Admin origin requires a hub edge');
  const target=adminEndpoint(origin,env.BAOYING_ADMIN_ORIGIN);
  if(target.origin!==env.BAOYING_ADMIN_ORIGIN)throw Error('Invalid admin HTTPS origin');
  admin=new URL(target.origin);
 }
 const port=Number(env.BIIN_UPSTREAM_PORT||(hub?8790:8787));
 if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid upstream port');
 const tlsOptions={cert:fs.readFileSync('tls.crt'),key:fs.readFileSync('tls.key'),minVersion:'TLSv1.2',requestTimeout:1800000,headersTimeout:20000};
 const buckets=new Map();
 function limit(ip,maximum=16){
  const now=Date.now();let e=buckets.get(ip);
  if(!e||e.until<=now){
   if(buckets.size>=10000)for(const [k,v] of buckets)if(v.until<=now)buckets.delete(k);
   if(buckets.size>=10000&&!buckets.has(ip))return true;
   e={until:now+60000,used:0};buckets.set(ip,e)
  }
  return ++e.used>maximum;
 }
 const server=https.createServer(tlsOptions,(req,res)=>{
  const stop=(code)=>{if(res.headersSent)return res.destroy();res.writeHead(code,{'Cache-Control':'no-store','Content-Type':'text/plain','Connection':'close'});res.end(http.STATUS_CODES[code])};
  const adminRequest=admin&&req.headers.host===admin.host;
  const target=adminRequest?admin:domain;
  // Preserve all deep links, native clients and the signed-in workspace.
  // Only the registered first-party website exposes the public trial.
  // Session cookies are scoped to /ledger. Check the presence of such a
  // cookie only after a same-origin redirect; actual login stays with the app.
  const home=!hub&&domain.origin===shopOrigin&&req.headers.host===domain.host&&
    String(req.socket.servername||'').toLowerCase()===domain.hostname&&req.method==='GET'&&
    !req.headers.authorization&&req.headers.accept?.includes('text/html');
  if(home&&req.url==='/'){
   res.writeHead(302,{location:'/ledger/experience/?home','cache-control':'no-store'});return res.end();
  }
  const visitor=home&&req.url==='/ledger/experience/?home';
  if(visitor&&/(^|;\s*)baice(?:work_session|_[a-f0-9]{14})=/.test(req.headers.cookie||'')){
   res.writeHead(302,{location:'/ledger/','cache-control':'no-store'});return res.end();
  }
  if(visitor)req.url=experienceRoute;
  const payment=req.url===experienceRoute&&(hub||domain.origin===shopOrigin)?'experience':req.url===checkoutRoute?'cashier':paymentRoute.exec(req.url)?.[1];
  if((admin||payment)&&String(req.socket.servername||'').toLowerCase()!==target.hostname)return stop(421);
  const error=adminRequest?permittedAdmin(req,target):permitted(req,target,hub,env.BIIN_WECHAT_H5_RELAY_IP);if(error)return stop(error);
  if(payment){
   if(limit((hub&&(payment==='cashier'||payment==='experience')?req.headers['x-biin-browser-ip']:req.socket.remoteAddress)+' payment '+payment,payment==='cashier'?40:payment==='experience'?90:120))return stop(429);
   const failure=visitor?code=>{
    if(res.headersSent||code!==502)return stop(code);
    res.writeHead(302,{location:'/ledger/access/','cache-control':'no-store'});res.end();
   }:stop;
   return forwardPayment(req,res,payment,target,hub,port,failure).catch(()=>failure(502));
  }
  const pathname=req.url.split('?')[0];
  if(adminRequest&&(pathname==='/'||pathname==='/admin')){
   // Omit the fragment so the user agent retains the original setup fragment.
   res.writeHead(302,{'Location':'/admin/','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'});
   return res.end();
  }
  const requestLimit=adminRequest?512*1024*1024:hub?12*1024*1024:2147483648;
  if(Number(req.headers['content-length']||0)>requestLimit)return stop(413);
  const ip=req.socket.remoteAddress;
  const authPath=!hub&&req.method==='POST'&&/^\/ledger\/auth\/(login|activate|setup(?:\/complete)?)(?:\?|$)/.exec(req.url);
  if(authPath&&limit(authPath[1].startsWith('setup')?ip+' setup':ip))return stop(429);
  if(adminRequest&&req.method==='POST'&&/^\/admin\/(?:login|setup(?:\/(?:exchange|complete))?)$/.test(pathname)&&limit(ip+' hub admin'))return stop(429);
  const headers={...clean(req.headers),host:target.host,'x-forwarded-proto':'https','x-real-ip':ip};
  const upstream=http.request({host:'127.0.0.1',port,path:req.url,method:req.method,headers,agent:false},r=>{
   const h=clean(r.headers);
   h['x-content-type-options']='nosniff';h['referrer-policy']='no-referrer';
   h['cache-control']='private, no-store';
   res.writeHead(r.statusCode,h);pipeline(r,res,()=>{});
  });
  upstream.setTimeout(900000,()=>upstream.destroy());
  upstream.on('error',()=>stop(502));req.once('aborted',()=>upstream.destroy());
  res.on('close',()=>{if(!res.writableFinished)upstream.destroy()});
  req.pipe(upstream);
 });
 server.on('upgrade',(_req,sock)=>sock.destroy());
 server.on('connect',(_req,sock)=>sock.destroy());
 return {server,port:Number(domain.port||443)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const {server,port}=createEdge();
 server.listen(port,process.env.BIIN_TLS_LISTEN||'127.0.0.1');
 process.on('SIGTERM',()=>server.close(()=>process.exit()));
}
