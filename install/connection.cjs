'use strict';
// No bearer token, login data or setup URL is ever written to the connection profile.
const http=require('node:http'),https=require('node:https'),tls=require('node:tls');
const {X509Certificate,randomBytes}=require('node:crypto');
const {isIP}=require('node:net');
const {pipeline}=require('node:stream');
const {once}=require('node:events');
const rand=()=>randomBytes(32).toString('base64url');
const local='127.0.0.1';
const fail=msg=>{throw Object.assign(Error(msg),{friendly:true})};
const basePath=kind=>kind==='hub'?'/admin/':'/ledger/access/';
const filter=(key)=>!['connection','upgrade','expect','keep-alive','te','trailer','transfer-encoding','host','origin','referer','cookie','set-cookie','authorization','forwarded','x-real-ip','proxy-authorization','proxy-authenticate','clear-site-data','alt-svc','strict-transport-security'].includes(key)&&!/^x-(?:forwarded|internal)-/.test(key);
function dnsName(host){
 const parts=host.split('.');
 return !isIP(host)&&host.length<=253&&parts.length>=2&&parts.every(part=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part));
}
function parse(kind,form){
 const raw=String(form.address||'').trim();
 const cloud=kind==='cloud';
 if(raw.length>1600||/[\s\\]/.test(raw))fail('请填写完整的服务器地址，地址中不能含空格。');
 const bare=/^[^/:?#@%]+(?::\d{1,5})?\/?$/.test(raw);
 let u;try{u=new URL(bare?'https://'+raw:raw)}catch{fail(cloud?'请填写工作室域名或从 https:// 开始的完整地址。':'请填写柏应 HTTPS 管理域名或完整开通链接。')}
 if(cloud&&bare&&(!dnsName(u.hostname.replace(/\.$/,''))||u.port==='0'))
  fail('请输入有效的工作室域名。使用 IPv4 时请填写完整的 HTTPS 地址。');
 if(u.protocol!=='https:')fail(cloud?'请使用工作室的 HTTPS 地址。':'请使用部署管理员提供的 HTTPS 管理域名。');
 if(!cloud&&(!dnsName(u.hostname)||u.port==='0'))fail('请输入有效的柏应 HTTPS 管理域名，例如 admin.example.com。');
 if(u.username||u.password||u.search||!['/',basePath(kind),...(cloud?['/ledger/']:[])].includes(u.pathname))fail('请使用服务根地址或本应用的开通链接，不要附带密码或查询参数。');
 if(u.hash&&(!/^#setup=[a-zA-Z0-9_-]{12,160}$/.test(u.hash)||!cloud&&(u.pathname!==basePath(kind)||!/^#setup=[a-zA-Z0-9_-]{43}$/.test(u.hash))))fail('开通链接格式有误，请复制完整的管理员开通链接。');
 const pin=String(form.pin||'').replace(/[:\s]/g,'').toLowerCase();
 if(!cloud){
  if(pin)fail('柏应管理域名使用标准 HTTPS 证书校验。请向部署管理员核对地址和证书。');
  return {profile:{kind,address:u.origin},fragment:u.hash};
 }
 if(pin&&(!/^[a-f0-9]{64}$/.test(pin)||!isIP(u.hostname)))fail('自签模式仅支持 HTTPS IPv4 和 64 位 SHA-256 证书指纹。');
 const label=String(form.label||'').trim();
 if([...label].length>40||/[\x00-\x1f]/.test(label))fail('工作室名称请控制在 40 字以内。');
 return {profile:{kind,address:u.origin,label,pin},fragment:u.hash};
}
function trustedLeaf(url,pin){
 // Only read the public certificate in the first handshake. Authenticate it before any HTTP request.
 return new Promise((resolve,reject)=>{
  const s=tls.connect({host:url.hostname,port:Number(url.port||443),rejectUnauthorized:false,minVersion:'TLSv1.2'});
  s.setTimeout(8000,()=>s.destroy(Error('timeout')));s.on('error',reject);
  s.once('secureConnect',()=>{
   try{
    const x=new X509Certificate(s.getPeerCertificate().raw);
    const valid=Date.parse(x.validFrom)<=Date.now()&&Date.parse(x.validTo)>Date.now();
    if(x.fingerprint256.replaceAll(':','').toLowerCase()!==pin||!valid||x.ca||!x.checkIP(url.hostname)||!x.verify(x.publicKey)||!x.keyUsage?.includes('1.3.6.1.5.5.7.3.1'))fail('证书指纹、有效期、用途或服务器 IP 不一致。已阻止连接，请用部署时的可信记录核对。');
    resolve(x.toString());
   }catch(e){reject(e)}finally{s.destroy()}
  });
 });
}
async function verify(profile){
 if(profile.kind==='hub')profile=parse('hub',profile).profile;
 const {address,pin,kind}=profile,u=new URL(address);
 // For explicitly pinned IPv4 endpoints only, the exact, independently verified
 // leaf is the trust anchor. Some older deployments have no issuer chain.
 // Require a fresh, fully checked TLS handshake on every new socket.
 const pinned=pin?{
  ca:await trustedLeaf(u,pin).catch(e=>{e.phase='读取证书';throw e}),
  allowPartialTrustChain:true,maxCachedSessions:0,
  checkServerIdentity:(hostname,cert)=>{
   if(hostname!==u.hostname||cert.fingerprint256?.replaceAll(':','').toLowerCase()!==pin)
    return Object.assign(Error('证书已变化。请通过管理员重新核对指纹。'),{friendly:true});
   return tls.checkServerIdentity(hostname,cert);
  }
 }:{};
 const agent=new https.Agent({keepAlive:true,minVersion:'TLSv1.2',rejectUnauthorized:true,...pinned});
 const transport=https;
 try{
  await new Promise((resolve,reject)=>{
   const req=transport.get(address+basePath(kind),{agent,signal:AbortSignal.timeout(12000),headers:{accept:'text/html','accept-encoding':'identity'}},res=>{
    if(res.statusCode!==200||!/^text\/html/i.test(res.headers['content-type']||'')){res.resume();return reject(Error('bad-entry'))}
    let data='';res.setEncoding('utf8');res.on('data',chunk=>{data+=chunk;if(data.length>200000)res.destroy(Error('bad-entry'))});
    res.on('error',reject);
    res.on('end',()=>((kind==='hub'?data.includes('/admin/control-panel.mjs')&&data.includes('柏应'):data.includes('access.js')&&data.includes('name="username"')&&data.includes('name="password"'))?resolve():reject(Error('bad-entry'))));
   });req.on('error',reject);
  });
 }catch(e){agent.destroy();e.phase='验证登录页';throw e}
 return {profile,agent,transport};
}
function diagnostic(e,kind){
 if(e.friendly)return e.message;
 const code=/^[A-Z0-9_]{1,70}$/.test(e.code||'')?e.code:'';
 const where=e.phase==='读取证书'?'读取证书':'验证登录页';
 const info=code?'（'+where+' · '+code+'）':'';
 if(code==='CERT_HAS_EXPIRED'||code==='CERT_NOT_YET_VALID')return '证书不在有效期内，请核对系统时间或联系管理员更新证书。'+info;
 if(code==='ERR_TLS_CERT_ALTNAME_INVALID')return '服务地址与证书不匹配。请向管理员确认域名或 IP。'+info;
 if(/CERT|SELF_SIGNED|VERIFY_LEAF|ISSUER/i.test(code))return (kind==='hub'
  ?'管理域名的 HTTPS 证书验证失败。请联系部署管理员核对证书及信任链。'
  :'证书验证失败。使用自签 IP 时请核对部署时的 SHA-256 指纹。')+info;
 if(/SSL|TLS/.test(code))return 'HTTPS 协商失败。请核对端口、服务配置和网络连接。'+info;
 if(e.message==='bad-entry'){
  return kind==='cloud'
   ?'该地址没有返回工作台登录页。请向管理员核对工作室的 HTTPS 根地址和服务配置。'
   :'该地址没有返回柏应运营中台登录页。请向部署管理员核对专用 HTTPS 管理域名和 /admin/ 入口。';
 }
 if(kind==='cloud')return '无法连接工作台。请检查工作室地址、服务状态和网络。'+info;
 return '无法连接柏应中台。请检查 HTTPS 管理域名、服务状态和网络。'+info;
}
async function listen(server){
 server.listen(0,local);await once(server,'listening');
 return 'http://'+local+':'+server.address().port;
}
const json=(res,code,data)=>{res.writeHead(code,{'content-type':'application/json;charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});res.end(JSON.stringify(data))};
async function reader(req){
 let b='';req.setEncoding('utf8');for await(const s of req){b+=s;if(b.length>8192)throw Error('size')}
 return JSON.parse(b);
}
function strictCookieAge(line,path){
 const attrs=line.split(';').slice(1).map(part=>part.trim().toLowerCase());
 if(!attrs.includes('path='+path)||!attrs.includes('secure')||!attrs.includes('httponly')||
    !attrs.includes('samesite=strict')||attrs.some(part=>part.startsWith('domain=')))return -1;
 const age=Number(/;\s*Max-Age=(\d+)(?:;|$)/i.exec(line)?.[1]);
 return Number.isSafeInteger(age)?age:-1;
}
// A separate random loopback origin per connection. Upstream credentials are kept only in process memory.
async function bridge(client,icon){
 const {profile:{address,kind},agent,transport}=client,entry=basePath(kind),cookie='biin_'+rand().slice(0,18)+'='+rand();
 const jar=new Map(),setupJar=new Map(),tickets=new Map();
 let origin;
 const server=http.createServer({requestTimeout:1800000,headersTimeout:12000},async(req,res)=>{
  const deny=()=>json(res,403,{error:'该窗口已断开，请从桌面应用重新打开。'});
  try{
   if('http://'+req.headers.host!==origin||!/^\/(?!\/)/.test(req.url)||req.url.includes('\\')||req.headers.origin&&req.headers.origin!==origin)return deny();
   const u=new URL(req.url,origin),p=u.pathname;
   if(u.origin!==origin)return deny();
   if(icon&&req.method==='GET'&&['/favicon.ico','/app-icon.png'].includes(p)){res.writeHead(200,{'content-type':'image/png','cache-control':'no-store','x-content-type-options':'nosniff'});return res.end(icon)}
   if(p==='/.open'){
    if(req.method==='GET'){
     res.writeHead(200,{'content-type':'text/html;charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer','content-security-policy':"default-src 'none'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'"});
     return res.end('<!doctype html><meta charset="utf-8"><title>连接工作台</title><link rel="icon" href="/app-icon.png" type="image/png"><p>正在打开…</p><script>const token=location.hash.slice(1);history.replaceState(null,"",location.pathname);fetch("/.open",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token})}).then(r=>r.json()).then(x=>{if(x.next)location.replace(x.next);else document.querySelector("p").textContent="请从桌面应用重新打开。"})</script>');
    }
    if(req.method!=='POST'||req.headers.origin!==origin)return deny();
    const {token}=await reader(req),v=tickets.get(token);tickets.delete(token);
    if(!v||v.expire<Date.now())return deny();
    res.setHeader('set-cookie',cookie+'; Path=/; HttpOnly; SameSite=Strict');
    return json(res,200,{next:entry+v.fragment});
   }
   if(!(req.headers.cookie||'').split(/;\s*/).includes(cookie))return deny();
   if(!['GET','HEAD','POST','PUT','PATCH','DELETE'].includes(req.method)||!['GET','HEAD'].includes(req.method)&&req.headers.origin!==origin)return deny();
   if(req.headers['sec-fetch-site']&& !['same-origin','none'].includes(req.headers['sec-fetch-site']))return deny();
   if(kind==='hub'?!p.startsWith('/admin/'):(!p.startsWith('/ledger/')&&p!=='/account-session.js')||/^\/ledger\/+(?:internal|admin)(\/|$)/.test(p))return deny();
   const headers=Object.fromEntries(Object.entries(req.headers).filter(([k])=>filter(k)));
   if(req.headers.origin)headers.origin=address;
   const cloudSetupPath=kind==='cloud'&&/^\/ledger\/auth\/setup(?:\/|$)/.test(p);
   const hubSetupPath=kind==='hub'&&['/admin/session','/admin/setup'].includes(p);
   const cookies=[...jar].map(([k,v])=>k+'='+v);
   if(cloudSetupPath||hubSetupPath)for(const [name,{value,expires}] of setupJar){
    if(expires>Date.now())cookies.push(name+'='+value);
    else setupJar.delete(name);
   }
   if(cookies.length)headers.cookie=cookies.join('; ');
   const request=transport.request(address+u.pathname+u.search,{method:req.method,headers,agent},r=>{
    const h=Object.fromEntries(Object.entries(r.headers).filter(([k])=>filter(k)));
    h['cache-control']='no-store';h['referrer-policy']='no-referrer';
    for(const line of r.headers['set-cookie']||[]){
     const setup=line.match(/^(baice_setup_[a-f0-9]{14})=([a-zA-Z0-9_-]*);/);
     if(setup&&cloudSetupPath&&/;\s*Path=\/ledger\/auth\/setup(?:;|$)/i.test(line)&&
        /;\s*Secure(?:;|$)/i.test(line)&&/;\s*HttpOnly(?:;|$)/i.test(line)){
      const age=Number(/;\s*Max-Age=(\d+)(?:;|$)/i.exec(line)?.[1]);
      if(setup[2]&&age>0)setupJar.set(setup[1],{value:setup[2],expires:Date.now()+1000*age});
      else setupJar.delete(setup[1]);
     }
     const hubSetup=kind==='hub'&&['/admin/setup','/admin/setup/exchange'].includes(p)&&
       line.match(/^((?:__Host-|__Secure-)by_setup_[a-f0-9]{12})=([a-zA-Z0-9_-]*);/);
     if(hubSetup){
      const age=strictCookieAge(line,hubSetup[1].startsWith('__Host-')?'/':'/admin/');
      if(hubSetup[2]&&age>0)setupJar.set(hubSetup[1],{value:hubSetup[2],expires:Date.now()+1000*age});
      else if(age===0)setupJar.delete(hubSetup[1]);
     }
     const m=kind==='hub'
      ?line.match(/^((?:__Host-|__Secure-)by_ops_[a-f0-9]{12})=([a-zA-Z0-9_-]*);/)
      :line.match(/^((?:__Secure-)?baice_[a-z0-9]+)=([a-zA-Z0-9_-]*);/);
     if(m){
      const age=kind==='hub'?strictCookieAge(line,m[1].startsWith('__Host-')?'/':'/admin/'):1;
      if(m[2]&&age>0)jar.set(m[1],m[2]);
      else if(age>=0)jar.delete(m[1]);
     }
    }
    if(h.location){
     let v;try{v=new URL(h.location,address+u.pathname)}catch{}
     if(!v||v.origin!==address||v.pathname.startsWith('//')){r.resume();return deny()}
     h.location=v.pathname+v.search+v.hash;
    }
    res.writeHead(r.statusCode,h);pipeline(r,res,()=>{});
   });
   request.setTimeout(900000,()=>request.destroy());
   request.on('error',()=>{if(!res.headersSent)json(res,502,{error:'云端连接中断，请重试或通过托盘检查服务器。'});else res.destroy()});
   req.once('aborted',()=>request.destroy());res.on('close',()=>{if(!res.writableFinished)request.destroy()});req.pipe(request);
  }catch{if(!res.headersSent)deny();else res.destroy()}
 });
 origin=await listen(server);
 return {origin,open(fragment=''){
   for(const [k,v] of tickets)if(v.expire<Date.now())tickets.delete(k);
   const t=rand();tickets.set(t,{fragment,expire:Date.now()+120000});return origin+'/.open#'+t
  },close(){tickets.clear();jar.clear();setupJar.clear();server.close();server.closeAllConnections();agent.destroy()}};
}
module.exports={parse,verify,diagnostic,bridge,listen,rand,reader,json,basePath};
