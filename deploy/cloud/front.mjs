// TLS entry for one independent Biin workspace. Never expose the hub or internal routes.
import https from 'node:https';
import http from 'node:http';
import fs from 'node:fs';
import {pipeline} from 'node:stream';
const domain=new URL(process.env.BAICE_PUBLIC_ORIGIN);
if(domain.protocol!=='https:'||domain.origin!==process.env.BAICE_PUBLIC_ORIGIN)throw Error('Invalid origin');
const host=domain.host,clientBuckets=new Map(),port=Number(domain.port||443);
const tlsOptions={cert:fs.readFileSync('tls.crt'),key:fs.readFileSync('tls.key'),minVersion:'TLSv1.2',requestTimeout:1800000,headersTimeout:20000};
const ignored=['connection','keep-alive','proxy-authenticate','proxy-authorization','te','trailer','transfer-encoding','upgrade','forwarded','x-real-ip','authorization','expect','x-forwarded-proto','x-forwarded-host','x-forwarded-for'];
const clean=raw=>Object.fromEntries(Object.entries(raw).filter(([k])=>!ignored.includes(k)&&!k.startsWith('x-forwarded-')&&!k.startsWith('x-internal-')&&k!=='oai-authenticated-user-id'));
function limit(ip){
 const now=Date.now();let e=clientBuckets.get(ip);
 if(!e||e.until<=now){e={until:now+60000,used:0};if(clientBuckets.size>=10000&&!clientBuckets.has(ip))return true;clientBuckets.set(ip,e)}
 return ++e.used>16;
}
setInterval(()=>{for(const [ip,e] of clientBuckets)if(e.until<=Date.now())clientBuckets.delete(ip)},60000).unref();
const server=https.createServer(tlsOptions,(req,res)=>{
 const stop=(code)=>{if(res.headersSent)return res.destroy();res.writeHead(code,{'Cache-Control':'no-store','Content-Type':'text/plain','Connection':'close'});res.end(http.STATUS_CODES[code])};
 if(req.headers.host!==host)return stop(421);
 if(!['GET','HEAD','POST','DELETE','PATCH','PUT','OPTIONS'].includes(req.method))return stop(405);
 let p;
 try{const u=new URL(req.url,domain);if(!req.url.startsWith('/')||req.url.startsWith('//')||u.origin!==domain.origin)return stop(400);p=decodeURIComponent(u.pathname)}
 catch{return stop(400)}
 if(p.includes('\\')||p.includes('\0')||p.includes('%')||p.split('/').some(v=>v==='..'||v==='.')||
    !(['/', '/account-session.js','/ledger'].includes(p)||p.startsWith('/ledger/'))||/^\/ledger\/+(?:internal|admin)(?:\/|$)/i.test(p))return stop(404);
 if(req.headers.origin&&req.headers.origin!==domain.origin)return stop(403);
 if(!['GET','HEAD','OPTIONS'].includes(req.method)&&req.headers.origin!==domain.origin)return stop(403);
 if(Number(req.headers['content-length']||0)>2147483648)return stop(413);
 const ip=req.socket.remoteAddress;
 if(/^\/ledger\/auth\/(login|activate)$/.test(p)&&limit(ip))return stop(429);
 const headers={...clean(req.headers),host,'x-forwarded-proto':'https','x-real-ip':ip};
 const upstream=http.request({host:'127.0.0.1',port:Number(process.env.BIIN_UPSTREAM_PORT||8787),path:req.url,method:req.method,headers,agent:false},r=>{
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
server.listen(port,process.env.BIIN_TLS_LISTEN||'127.0.0.1');
process.on('SIGTERM',()=>server.close(()=>process.exit()));
