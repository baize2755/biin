// One TLS edge per service. No credentials or database access are required here.
import https from 'node:https';
import http from 'node:http';
import fs from 'node:fs';
import {pipeline} from 'node:stream';
import {pathToFileURL} from 'node:url';

const hop=new Set(['connection','keep-alive','proxy-authenticate','proxy-authorization','te','trailer','transfer-encoding','upgrade','forwarded','x-real-ip','authorization','expect','oai-authenticated-user-id']);
function clean(raw){
 const other=(raw.connection||'').split(',').map(x=>x.trim().toLowerCase());
 return Object.fromEntries(Object.entries(raw).filter(([k])=>!hop.has(k)&&!other.includes(k)&&!k.startsWith('x-forwarded-')&&!k.startsWith('x-internal-')));
}
const signedAPI=/^\/v1\/(?:join|state|profile|order|action|cost|costFile|disconnect|invite|releases\/(?:list|file))$/;
export function permitted(req,domain,hub){
 if(req.headers.host!==domain.host)return 421;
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
 const port=Number(env.BIIN_UPSTREAM_PORT||(hub?8790:8787));
 if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid upstream port');
 const tlsOptions={cert:fs.readFileSync('tls.crt'),key:fs.readFileSync('tls.key'),minVersion:'TLSv1.2',requestTimeout:1800000,headersTimeout:20000};
 const buckets=new Map();
 function limit(ip){
  const now=Date.now();let e=buckets.get(ip);
  if(!e||e.until<=now){
   if(buckets.size>=10000)for(const [k,v] of buckets)if(v.until<=now)buckets.delete(k);
   if(buckets.size>=10000&&!buckets.has(ip))return true;
   e={until:now+60000,used:0};buckets.set(ip,e)
  }
  return ++e.used>16;
 }
 const server=https.createServer(tlsOptions,(req,res)=>{
  const stop=(code)=>{if(res.headersSent)return res.destroy();res.writeHead(code,{'Cache-Control':'no-store','Content-Type':'text/plain','Connection':'close'});res.end(http.STATUS_CODES[code])};
  const error=permitted(req,domain,hub);if(error)return stop(error);
  if(Number(req.headers['content-length']||0)>(hub?12*1024*1024:2147483648))return stop(413);
  const ip=req.socket.remoteAddress;
  const authPath=!hub&&req.method==='POST'&&/^\/ledger\/auth\/(login|activate|setup(?:\/complete)?)(?:\?|$)/.exec(req.url);
  if(authPath&&limit(authPath[1].startsWith('setup')?ip+' setup':ip))return stop(429);
  const headers={...clean(req.headers),host:domain.host,'x-forwarded-proto':'https','x-real-ip':ip};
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
