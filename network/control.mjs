// Operations console for one network. Only the network database is opened here.
import {randomBytes,scrypt,timingSafeEqual} from 'node:crypto';
import {isIP} from 'node:net';
import {createHubUpgrade} from './hub-upgrade-api.mjs';
import {promisify} from 'node:util';
import {readFileSync} from 'node:fs';
import {obj,str,fail,digest,memberCode,validateOrigin} from './protocol.mjs';
const derive=promisify(scrypt), token=()=>randomBytes(32).toString('base64url');
const at=()=>new Date().toISOString(), TTL=8*3600;
const ownerRoles=['owner','manager','observer'];
const schema=`
CREATE TABLE IF NOT EXISTS by_permissions(
 code TEXT PRIMARY KEY REFERENCES members(code), suspended INTEGER NOT NULL DEFAULT 0,
 can_order INTEGER NOT NULL DEFAULT 1, can_receive INTEGER NOT NULL DEFAULT 1, can_publish INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS by_reservations(
 hash TEXT PRIMARY KEY REFERENCES invites(hash) ON DELETE CASCADE, code TEXT UNIQUE, note TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS by_admins(
 username TEXT PRIMARY KEY, role TEXT NOT NULL, enabled INTEGER NOT NULL, salt TEXT, password_hash TEXT,
 setup_hash TEXT UNIQUE, setup_until INTEGER, last_login TEXT, created TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1);
`;
const boolean=x=>{if(typeof x!=='boolean')fail('请选择权限。');return Number(x)};
function accountName(name){
  if(typeof name!=='string'||!/^[a-zA-Z][a-zA-Z0-9_.-]{2,39}$/.test(name))fail('账号为 3–40 位英文、数字、点、短横线或下划线，首位为字母。');
  return name.toLowerCase();
}
async function json(req,max=8192){
  if(!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers['content-type']||''))fail('需要 JSON 请求。',415);
  const parts=[];let size=0;
  for await(const part of req){
    if((size+=part.length)>max)fail('提交内容过大。',413);
    parts.push(part);
  }
  try{return obj(JSON.parse(Buffer.concat(parts).toString('utf8')))}catch{fail('请求格式错误。')}
}
function display(req,res,file){
  const html=file==='control.html', css=file.endsWith('.css');
  const data=readFileSync(new URL(file,import.meta.url));
  res.writeHead(200,{'content-type':(html?'text/html':css?'text/css':'text/javascript')+'; charset=utf-8',
    'cache-control':'no-store','content-length':data.length,'x-frame-options':'DENY',
    'referrer-policy':'no-referrer','x-content-type-options':'nosniff',
    'content-security-policy':"default-src 'none'; img-src 'self' data:; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'"
  });res.end(data);
}
const safeAdmin=r=>({username:r.username,role:r.role});
const unauthorized=()=>fail('请先使用柏应运营账号登录。',401);
const forbidden=()=>fail('当前运营账号没有这项权限。',403);
const fields=['admin','restore','reserve','expiry','issuer','count','id','code','version','enabled','suspended','username','role','order','publish','receive','invite','platform','channel','size','sha256'];
const eventInfo=data=>Object.fromEntries(Object.entries(data||{}).filter(([k,v])=>fields.includes(k)&&['string','number','boolean'].includes(typeof v)&&String(v).length<=100));

export function createControl({hub,upgrade,get,all,run,commit,audit,invitation,disable,member,permissions}){
  hub.db.exec(schema);
  // A separate management origin is reachable only through the trusted loopback edge.
  const dedicated=process.env.BAOYING_ADMIN_ORIGIN;
  const localOnly=process.env.BAOYING_PRIVATE_ADMIN==='1';
  const adminOrigin=dedicated?validateOrigin(dedicated):
    localOnly?'http://127.0.0.1:'+(process.env.BAOYING_PORT||'8790'):hub.origin;
  const url=new URL(adminOrigin),secure=url.protocol==='https:';
  if(dedicated){
    const network=new URL(hub.origin);
    if(!secure||network.protocol!=='https:'||url.port!==network.port||url.hostname===network.hostname||
       [url,network].some(u=>isIP(u.hostname)||!u.hostname.includes('.')||u.hostname.endsWith('.')))
      fail('请为中台管理和工作室协作配置不同的 HTTPS 域名，使用相同的 HTTPS 端口。');
  }
  const suffix=digest(hub.origin).slice(0,12),prefix=dedicated?'__Host-':secure?'__Secure-':'';
  const cookieName=prefix+'by_ops_'+suffix,setupName=prefix+'by_setup_'+suffix;
  const sessions=new Map(), attempts=new Map();
  function cookie(res,name,value,age){
    res.appendHeader('Set-Cookie',name+'='+value+'; Path='+(dedicated?'/':'/admin/')+
      '; HttpOnly; SameSite=Strict; Max-Age='+age+(secure?'; Secure':''));
  }
  function readCookie(req,name){
    const values=(req.headers.cookie||'').split(/;\s*/).filter(p=>p.startsWith(name+'='));
    const value=values.length===1?values[0].slice(name.length+1):'';
    return /^[a-zA-Z0-9_-]{43}$/.test(value)?value:'';
  }
  function getAdmin(username){return get('SELECT * FROM by_admins WHERE username=?',username)}
  // A pending password reset must never reopen ownership, even for a pre-upgrade account.
  const adminReady=()=>!!get("SELECT 1 FROM by_admins WHERE role='owner' AND (password_hash IS NOT NULL OR last_login IS NOT NULL)");
  function newTicket(username,role,actor){
    const key=token(),expires=Date.now()+30*60000;
    run(`INSERT INTO by_admins(username,role,enabled,setup_hash,setup_until,created) VALUES(?,?,1,?,?,?)
     ON CONFLICT(username) DO UPDATE SET setup_hash=excluded.setup_hash,setup_until=excluded.setup_until,
     revision=revision+1,enabled=1,password_hash=NULL,salt=NULL`,username,role,digest(key),expires,at());
    audit(actor,'admin-activation',{username,role});
    return adminOrigin+'/admin/#setup='+key;
  }
  function issueSetup(options={}){
    return commit(()=>{
      const username=accountName(options.username||'admin'),prev=getAdmin(username);
      if(options.reset){
        if(!prev)fail('没有该运营账号。',404);
        return newTicket(username,prev.role,'cli');
      }
      if(adminReady()||prev&&prev.role!=='owner')fail('管理员已经开通，请登录中台。',409);
      // The CLI may run in another process. Revoke pending owner credentials in SQLite.
      const pending=get("SELECT username FROM by_admins WHERE role='owner' LIMIT 1");
      run("UPDATE by_admins SET setup_hash=NULL,setup_until=NULL WHERE role='owner'");
      return newTicket(pending?.username||username,'owner','cli');
    });
  }
  function session(req){
    const secret=readCookie(req,cookieName);
    if(!secret)return null;
    const key=digest(secret);
    const s=sessions.get(key);
    if(!s)return null;
    const a=getAdmin(s.username);
    if(!a?.enabled||s.until<=Date.now()||s.revision!==a.revision){sessions.delete(key);return null}
    return {...safeAdmin(a),csrf:s.csrf,key};
  }
  function createSession(res,account){
    for(const [key,v] of sessions)if(v.until<=Date.now())sessions.delete(key);
    if(sessions.size>=200)sessions.delete(sessions.keys().next().value);
    const secret=token(),csrf=token();
    sessions.set(digest(secret),{username:account.username,csrf,revision:account.revision,until:Date.now()+1000*TTL});
    cookie(res,cookieName,secret,TTL);
    cookie(res,setupName,'',0);
    run('UPDATE by_admins SET last_login=? WHERE username=?',at(),account.username);
    audit('ops:'+account.username,'admin-login',{role:account.role});
    return {admin:safeAdmin(account),csrf};
  }
  let inFlight=0;
  const fakeSalt=token();
  function throttle(req,scope){
    const now=Date.now(),ip=dedicated?req.headers['x-real-ip']:req.socket.remoteAddress;
    const id=scope+':'+ip,meter=attempts.get(id);
    if(meter?.until>now){
      if(++meter.count>16)fail('尝试次数过多，请稍后再登录。',429);
    }else{
      if(attempts.size>=10000){
        for(const [key,m] of attempts)if(m.until<=now)attempts.delete(key);
        if(attempts.size>=10000)fail('请稍后再试。',429);
      }
      attempts.set(id,{count:1,until:now+60000});
    }
    return id;
  }
  const expired=()=>fail('开通链接无效、已使用或已过期。请联系部署人员重新签发。',410);
  const ticketHash=ticket=>typeof ticket==='string'&&/^[A-Za-z0-9_-]{43}$/.test(ticket)?digest(ticket):expired();
  const setupHash=req=>digest('by-setup-session:'+readCookie(req,setupName));
  const pendingAccount=hash=>get(`SELECT * FROM by_admins WHERE setup_hash=? AND setup_until>?
    AND enabled=1 AND password_hash IS NULL`,hash,Date.now());
  const setupInfo=a=>({username:a.username,firstOwner:a.role==='owner'&&!adminReady(),expiresAt:a.setup_until});
  async function exchange(req,res){
    const id=throttle(req,'exchange'),body=await json(req);
    const hash=ticketHash(body.ticket),secret=token();
    const info=commit(()=>{
      const account=pendingAccount(hash);
      if(!account)expired();
      // Atomic single-use exchange. The cookie digest replaces the URL digest.
      // Neither a refresh nor a server restart extends the original 30 minutes.
      run('UPDATE by_admins SET setup_hash=? WHERE setup_hash=?',digest('by-setup-session:'+secret),hash);
      return setupInfo(account);
    });
    const previous=session(req);
    if(previous)sessions.delete(previous.key);
    cookie(res,setupName,secret,Math.max(1,Math.ceil((info.expiresAt-Date.now())/1000)));
    cookie(res,cookieName,'',0);
    attempts.delete(id);
    return {setup:info};
  }
  async function login(req,res,setup){
    const id=throttle(req,setup?'setup':'login'),b=await json(req);
    if(inFlight>=3)fail('已有其他管理员正在验证，请稍后重试。',429);
    const pw=b.password;
    if(setup&&(typeof pw!=='string'||pw.length>128||!/[A-Za-z]/.test(pw)||!/[0-9]/.test(pw)))fail('新密码须为 12–128 位，包含英文字母和数字。');
    if(typeof pw!=='string'||pw.length<12||pw.length>256||pw.trim().length<12)fail('请设置或输入 12–256 位管理员密码。');
    // Old private clients may still activate directly. Public administration requires exchange.
    const hash=setup?(!dedicated&&b.ticket!==undefined?ticketHash(b.ticket):setupHash(req)):'';
    const a=setup?pendingAccount(hash):getAdmin(accountName(b.username));
    if(setup&&!a)expired();
    const username=setup&&b.username!==undefined?accountName(b.username):a?.username;
    const salt=setup?token():a?.salt||fakeSalt;
    let key;
    try{inFlight++;key=await derive(pw,salt,32,{N:32768,r:8,p:1,maxmem:64*1024*1024})}finally{inFlight--}
    const result=commit(()=>{
      const current=setup?pendingAccount(hash):a&&getAdmin(a.username);
      if(setup){
        if(!current||current.revision!==a.revision)expired();
        const first=setupInfo(current).firstOwner;
        if(current.role==='owner'&&!current.last_login&&!first)expired();
        if(username!==current.username){
          if(!first)forbidden();
          if(getAdmin(username))fail('账号已存在。',409);
        }
        run(`UPDATE by_admins SET username=?,password_hash=?,salt=?,setup_hash=NULL,setup_until=NULL,
          revision=revision+1 WHERE setup_hash=?`,username,key.toString('hex'),salt,hash);
        if(first)run("UPDATE by_admins SET setup_hash=NULL,setup_until=NULL WHERE role='owner'");
        audit('ops:'+username,'admin-activated',{role:current.role});
      }else if(!current?.enabled||current.revision!==a.revision||!current.password_hash||
               !timingSafeEqual(key,Buffer.from(current.password_hash,'hex'))){
        audit('anonymous','admin-denied',{});
        return null;
      }
      return createSession(res,getAdmin(username));
    });
    if(!result)fail('登录未通过，请确认账号和密码。',401);
    attempts.delete(id);
    return result;
  }
  function state(admin){
    const members=all(`SELECT m.code,m.created,m.revoked,m.admin,
      json_extract(m.profile,'$.name') name,json_extract(m.profile,'$.city') city,
      json_extract(m.profile,'$.available') available,json_array_length(m.profile,'$.services') services,
      p.suspended,p.can_order,p.can_receive,p.can_publish FROM members m LEFT JOIN by_permissions p ON p.code=m.code
      ORDER BY m.created DESC`).map(m=>({code:m.code,name:m.name,city:m.city,created:m.created,
        revoked:!!m.revoked,suspended:!!m.suspended,services:m.services||0,available:!!m.available,
        permissions:{invite:!!m.admin,order:m.can_order!==0,receive:m.can_receive!==0,publish:m.can_publish!==0}}));
    // Deliberate public network projection. No file links, briefs, quote notes or shared project finances.
    const orderKeys=['title','fromName','toName','amountCents','paidCents','createdAt','status','due','payDue','workStart','workEnd','version'];
    const projection=orderKeys.map(k=>"json_extract(data,'$."+k+"') AS "+k).join(',');
    const orders=all('SELECT id,client,supplier,updated,'+projection+' FROM orders ORDER BY updated DESC');
    const invites=admin.role==='observer'?[]:all(`SELECT substr(i.hash,1,20) id,i.issuer,i.admin,i.expiry,i.restore,r.code,r.note
       FROM invites i LEFT JOIN by_reservations r ON i.hash=r.hash
       WHERE i.claimed IS NULL AND i.expiry>? ORDER BY i.expiry DESC`,Date.now());
    const admins=admin.role!=='owner'?[]:all(`SELECT username,role,enabled,last_login,created,setup_until,password_hash IS NOT NULL AS ready FROM by_admins ORDER BY created`);
    const log=all('SELECT id,member,name,at,details FROM events ORDER BY id DESC LIMIT 200').map(e=>({...e,details:eventInfo(JSON.parse(e.details))}));
    return {admin:safeAdmin(admin),members,orders,admins,invites,log,now:at(),origin:hub.origin};
  }
  function command(admin,b){
    const actor='ops:'+admin.username,owner=admin.role==='owner',action=b.action;
    if(admin.role==='observer')forbidden();
    if(action==='invite'){
      const adminFlag=b.invite===true;
      if(adminFlag&&!owner)forbidden();
      const reserve=b.code?memberCode(b.code):null;
      if(reserve&&!/^[1-9]\d{5}$/.test(reserve))fail('请使用首位不为 0 的六位号码。');
      return {ticket:invitation({issuer:actor,admin:adminFlag,reserve,note:str(b.note||'','邀请备注',48,false)})};
    }
    if(action==='cancelInvite'){
      if(!/^[a-f0-9]{20}$/.test(b.id))fail('请核对邀请。');
      const card=get('SELECT * FROM invites WHERE substr(hash,1,20)=? AND claimed IS NULL',b.id);
      if(!card)fail('邀请已使用或取消，请刷新。',409);
      if(!owner&&(card.admin||card.restore||card.issuer!==actor))forbidden();
      run('DELETE FROM invites WHERE hash=?',card.hash);audit(actor,action,{id:b.id});return {};
    }
    if(!owner)forbidden();
    if(['account','reset','enabled','role'].includes(action)){
      const username=accountName(b.username),old=getAdmin(username);
      if(username===admin.username)fail('不能修改当前登录账号。',409);
      if(action==='account'){
        if(old)fail('账号已存在。',409);
        if(!ownerRoles.slice(1).includes(b.role))fail('请选择运营角色。');
        return {ticket:newTicket(username,b.role,actor)};
      }
      if(!old||old.role==='owner')forbidden();
      if(action==='reset')return {ticket:newTicket(username,old.role,actor)};
      if(action==='enabled'){
        if(!b.enabled)run('DELETE FROM invites WHERE issuer=? AND claimed IS NULL','ops:'+username);
        run('UPDATE by_admins SET enabled=?,setup_hash=NULL,setup_until=NULL,revision=revision+1 WHERE username=?',boolean(b.enabled),username);
        audit(actor,'admin-enabled',{username,enabled:b.enabled});
      }else{
        if(!ownerRoles.slice(1).includes(b.role)||!old.password_hash)fail('请先激活运营账号并选择有效角色。');
        if(b.role==='observer')run('DELETE FROM invites WHERE issuer=? AND claimed IS NULL','ops:'+username);
        run('UPDATE by_admins SET role=?,revision=revision+1 WHERE username=?',b.role,username);
        audit(actor,'admin-role',{username,role:b.role});
      }
      return {};
    }
    const code=memberCode(b.code),target=member(code);
    if(!target)fail('工作室未找到。',404);
    if(action==='recover'){
      if(!target.revoked)fail('请先核实身份并解除旧设备。',409);
      return {ticket:invitation({issuer:actor,restore:code})};
    }
    if(target.revoked)fail('旧设备已解除，请先恢复。',409);
    if(action==='revoke'){
      disable(code);
      audit(actor,'detach',{code});
    }else if(action==='permissions'){
      const {order,receive,publish,invite}=b,before=permissions(code);
      run('UPDATE members SET admin=? WHERE code=?',boolean(invite),code);
      run(`INSERT INTO by_permissions(code,can_order,can_receive,can_publish) VALUES(?,?,?,?)
           ON CONFLICT(code) DO UPDATE SET can_order=excluded.can_order,
           can_receive=excluded.can_receive,can_publish=excluded.can_publish`,code,boolean(order),boolean(receive),boolean(publish));
      if(before.invite&&!invite)run('DELETE FROM invites WHERE issuer=? AND claimed IS NULL',code);
      audit(actor,'permissions',{code,order,receive,publish,invite});
    }else if(action==='suspend'){
      const flag=boolean(b.suspended);
      run(`INSERT INTO by_permissions(code,suspended) VALUES(?,?)
           ON CONFLICT(code) DO UPDATE SET suspended=excluded.suspended`,code,flag);
      if(flag)run('DELETE FROM invites WHERE issuer=? AND claimed IS NULL',code);
      audit(actor,'suspend',{code,suspended:b.suspended});
    }else fail('未识别的中台操作。',404);
    return {};
  }
  const updater=createHubUpgrade(upgrade);
  let releases;
  async function handleControl(req,res,reply){
    const u=new URL(req.url,adminOrigin),p=u.pathname,post=req.method==='POST';
    const signed=p.startsWith('/v1/releases/'),ops=p.startsWith('/admin/releases/');
    if(!p.startsWith('/admin/')&&p!=='/admin'&&!signed)fail('页面不存在。',404);
    if(!['GET','POST'].includes(req.method))fail('请求方法不支持。',405);
    if(signed){
      if(req.headers.origin||!post)fail('需要工作台的签名请求。',403);
    }else{
      if((localOnly||dedicated)&&req.socket.remoteAddress!=='127.0.0.1')forbidden();
      if(dedicated&&(req.headers['x-forwarded-proto']!=='https'||!isIP(req.headers['x-real-ip']||'')))forbidden();
      if(req.headers.host?.toLowerCase()!==url.host||u.origin!==adminOrigin)forbidden();
      if((post||req.headers.origin)&&req.headers.origin!==adminOrigin)forbidden();
      if(!post&&p==='/admin'){res.writeHead(302,{location:'/admin/','cache-control':'no-store'});return res.end()}
      if(!post&&p==='/admin/')return display(req,res,'control.html');
      if(!post&&['/admin/control-panel.mjs','/admin/control-panel.css'].includes(p))return display(req,res,p.slice(7));
      if(post&&p==='/admin/setup/exchange')return reply(200,await exchange(req,res));
      if(post&&(p==='/admin/login'||p==='/admin/setup'))return reply(200,await login(req,res,p==='/admin/setup'));
    }
    const s=signed?null:session(req);
    if(!post&&p==='/admin/session'){
      if(s)return reply(200,{admin:safeAdmin(s),csrf:s.csrf});
      const pending=readCookie(req,setupName)&&pendingAccount(setupHash(req));
      return reply(200,{admin:null,needsSetup:!adminReady(),managementOrigin:adminOrigin,setup:pending?setupInfo(pending):undefined});
    }
    if(!signed){
      if(!s)unauthorized();
      if(post&&req.headers['x-baoying-csrf']!==s.csrf)forbidden();
      if(!post&&['/admin/release-panel.mjs','/admin/release-panel.css'].includes(p)){
        if(s.role!=='owner')forbidden();
        return display(req,res,p.slice(7));
      }
    }
    if(p.startsWith('/admin/hub-upgrade/')){
      if(s?.role!=='owner')forbidden();
      if(req.url!==p)fail('请使用中台升级入口。',404);
      const authorize=()=>{
        const active=session(req);
        if(!active)unauthorized();
        if(active.role!=='owner'||active.key!==s.key||post&&req.headers['x-baoying-csrf']!==active.csrf)forbidden();
      };
      const result=await updater.handle({req,action:p.slice('/admin/hub-upgrade/'.length),
        sessionKey:s.key,authorize,readJson:json,
        record:(event,info)=>audit('ops:'+s.username,event,eventInfo(info))});
      return reply(200,result);
    }
    if(signed||ops){
      if(!signed&&s.role!=='owner')forbidden();
      if(!releases)releases=import('./releases.mjs').then(({createReleases})=>createReleases({hub,directory:hub.directory}));
      const service=await releases;
      const record=(name,details)=>audit(s?'ops:'+s.username:'workspace',str(name,'操作名称',100),eventInfo(details));
      return service.handle({req,res,path:p,query:u.searchParams,admin:s?safeAdmin(s):null,audit:record,reply});
    }
    if(post&&p==='/admin/logout'){
      updater.forget(s.key);
      sessions.delete(s.key);cookie(res,cookieName,'',0);cookie(res,setupName,'',0);
      audit('ops:'+s.username,'admin-logout',{});return reply(200,{ok:true});
    }
    if(!post&&p==='/admin/state')return reply(200,state(s));
    if(post&&p==='/admin/templates'){
      if(s.role!=='owner')forbidden();
      const body=await json(req,7*1024*1024);
      return reply(200,commit(()=>{
        const latest=session(req);
        if(!latest||latest.role!=='owner'||latest.key!==s.key)forbidden();
        return hub.templates.admin(body,latest.username);
      }));
    }
    if(post&&p==='/admin/admission'){
      if(s.role!=='owner')forbidden();
      const body=await json(req,65536);
      const requireOwner=()=>{
        const latest=session(req);
        if(!latest||latest.role!=='owner'||latest.key!==s.key)forbidden();
      };
      requireOwner();
      // Gateway calls never span a database transaction.
      if(body.action==='cancelOrder')return reply(200,await hub.enrollment.cancelOrder(body,s.username,requireOwner));
      return reply(200,commit(()=>{
        requireOwner();
        return hub.enrollment.admin(body,s.username);
      }));
    }
    if(post&&p==='/admin/providers'){
      if(s.role!=='owner')forbidden();
      const body=await json(req);
      return reply(200,commit(()=>{
        const latest=session(req);
        if(!latest||latest.role!=='owner')forbidden();
        const result=hub.providers.admin(body,latest.username);
        // A single owner transaction covers quota, scope and an optional billing
        // change. A stale wallet revision must also roll back the grant.
        if(body.action==='grant'&&Object.hasOwn(body,'billing')){
          const {free,revision}=body.billing||{};
          hub.enrollment.admin({action:'billingFree',code:body.code,free,revision},latest.username);
        }
        if(body.serviceCenter===true){
          result.billing=hub.enrollment.billing.admin({action:'serviceCenter'},latest.username);
        }
        return result;
      }));
    }
    if(post&&p==='/admin/command'){
      const body=await json(req);
      return reply(200,commit(()=>{
        const latest=session(req);
        if(!latest)unauthorized();
        if(['invite','recover'].includes(body.action)&&hub.origin.startsWith('http:')&&
           (req.headers['x-forwarded-proto']==='https'||req.headers.forwarded||req.headers['x-forwarded-host']))
          fail('中台仍绑定本机。请先配置并核对公网 HTTPS 协作域名，再签发邀请。',409);
        return command(latest,body);
      }));
    }
    fail('没有这项操作。',404);
  }
  return {issueSetup,adminReady,adminOrigin,handleControl};
}
