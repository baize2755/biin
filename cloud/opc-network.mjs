import crypto from 'node:crypto';
import {studioPitch} from './pitch-desk.mjs';
import {workspaceFinance} from './finance-service.mjs';
import {financeEntryLinked} from './finance-postings.mjs';
import {assertPartnershipExpense} from '../lib/partnership-reconcile.mjs';
import {cleanPartnership} from '../network/partnerships.mjs';
import {isDeepStrictEqual} from 'node:util';
import dns from 'node:dns/promises';
import net from 'node:net';
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import {cloudSecretStorage} from './secrets.mjs';
import {fail,clean,signedBytes,validateOrigin,readInvite,memberCode,orderId,digest,checkMediaOrigin} from '../network/protocol.mjs';
import {disclosureValues,detailsKeys,moneyFields} from '../lib/project-disclosure.mjs';
import {calendarBusy} from '../lib/calendar.mjs';
import {rememberCalendarOrders,personalCalendar} from './calendar.mjs';
import {adoptOrders,projectGroup,recognizeCosts,costOriginal} from './partner-projects.mjs';
import {budgetSnapshot,canSubmitSheet} from '../lib/partner-budget.mjs';
import {validOpcSnapshot,sameHubHost} from '../lib/opc-snapshot.mjs';
import {canSync,publicTimeline} from '../lib/project-share.mjs';

const reserved=new net.BlockList();
for(const subnet of ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16','172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.168.0.0/16','198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','224.0.0.0/3']){
 const [ip,bits]=subnet.split('/');reserved.addSubnet(ip,+bits,'ipv4');
}
class HubUnavailable extends Error {
 constructor(message,status=503){super(message);this.status=status}
}

// Only fixed local descriptions are safe to surface for upstream errors.
export function opcProblem(error){
 if(error instanceof HubUnavailable)return error.message;
 if(error?.status>=400&&error.status<500)return error.message;
 if(['ENOTFOUND','EAI_AGAIN'].includes(error?.code))return '无法解析协作域名，请核对网络和域名设置。 [OPC-DNS]';
 if(['CERT_HAS_EXPIRED','ERR_TLS_CERT_ALTNAME_INVALID','UNABLE_TO_VERIFY_LEAF_SIGNATURE','DEPTH_ZERO_SELF_SIGNED_CERT'].includes(error?.code))
  return '协作入口的证书未通过校验，请运营方检查域名和证书。 [OPC-TLS]';
 if(['ABORT_ERR','ETIMEDOUT'].includes(error?.code))return '协作入口响应超时，请稍后重新连接。 [OPC-TIMEOUT]';
 return '暂时无法连接协作网络，工作台其他功能可以正常使用。';
}
export async function remote(origin,op,envelope){
 return hubRequest(origin,'/v1/'+op,op,envelope);
}
async function hubRequest(origin,route,op,envelope){
 const url=new URL(route,validateOrigin(origin));
 const local=url.protocol==='http:';
 const probe=route==='/health';
 // Timeouts bound a single attempt. Never replay a chargeable or mutating operation.
 const large=['cost','costFile','finance'].includes(op)||op==='providers'&&['use','templates'].includes(envelope?.data?.action);
 const timeout=op==='enroll'||op==='providers'&&envelope?.data?.action==='billing'?50000:large?240000:op==='releases/file'?60000:12500;
 const options={agent:false,method:probe?'GET':'POST',headers:probe?{}:{'content-type':'application/json'},signal:AbortSignal.timeout(timeout)};
 if(local&&!(Number(url.port)>1023))fail('本机柏应须使用独立端口。');
 if(!local){
  const host=url.hostname.replace(/^\[|\]$/g,'');
  const rows=await dns.lookup(host,{all:true});
  const a=rows.find(({address,family})=>family===4?!reserved.check(address,'ipv4'):/^[23][0-9a-f]{3}:/i.test(address)&&!/^(2001:0*:|2001:db8:|2002:)/i.test(address));
  if(!a)fail('请使用公网 HTTPS 邀请，或本机 127.0.0.1 地址。');
  options.family=a.family;
  options.lookup=(_,opts,cb)=>opts.all?cb(null,[a]):cb(null,a.address,a.family);
 }
 const response=await new Promise((resolve,reject)=>{
  const request=(local?http:https).request(url,options,res=>{
   const status=res.statusCode;
   if(status>=300&&status<400||status>=500){
    res.destroy();
    const reason=status<400?'协作接口被重定向。请运营方保留原端口的 API 反向代理，无需重新加入。':'协作服务暂不可用，请运营方检查中台和反向代理。';
    reject(new HubUnavailable(reason+' [OPC-HTTP-'+status+']'));
    return;
   }
   const buffers=[];let n=0;
   res.on('data',d=>{n+=d.length;if(n>(probe?4096:48*1024*1024)){res.destroy(new Error('网络数据过大'));return}buffers.push(d)});
   res.on('error',reject);
   res.on('end',()=>{try{resolve({status:res.statusCode,payload:JSON.parse(Buffer.concat(buffers).toString('utf8'))})}catch{reject(new HubUnavailable('协作接口没有返回有效数据，请检查协作域名和端口。 [OPC-RESPONSE]'))}});
  });
  request.on('error',reject);
  request.end(probe?undefined:JSON.stringify(envelope));
 });
 if(response.status!==200){
  if(response.status===401&&response.payload?.error==='工作台签名校验未通过。')
   throw new HubUnavailable('协作签名与入口不匹配，请运营方核对原域名、端口和兼容入口。 [OPC-SIGNATURE]',403);
  if(response.status>=400&&response.status<500)fail(String(response.payload.error||'请核对协作请求。').slice(0,300),response.status===401?403:response.status);
  fail('协作网络不可用。',503);
 }
 return response.payload;
}
// The invitation itself is never sent to a redirected or unverified destination.
// Preserve the original identity used by local project, file and finance references.
export async function recoveryOrigin(previous,invitation,check=origin=>hubRequest(origin,'/health')){
 if(previous===invitation)return previous;
 if(sameHubHost(previous,invitation)){
  const response=await check(previous);
  if(response?.ok===true&&response.origin===previous&&response.canonicalOrigin===invitation)return previous;
 }
 fail('恢复原号需要原协作网络的邀请，请核对地址。',409);
}

const empty=()=>({connected:false,origin:'',me:null,members:[],orders:[],canInvite:false});
export function createOpcNetwork({store,root,bridgeToken,drive,analyzed,saveOps,exclusive}){
 const file=path.join(root,'opc-connection.bin');
 // The official client only opens a new trust relationship with an installed
 // origin. Keep both deployed TLS ports. A URL in an invitation is not a trust root.
 function trusted(origin){
   const site=validateOrigin(origin);
   const configured=process.env.BIIN_ENROLLMENT_ORIGIN;
   const allowed=configured?[validateOrigin(configured)]:['https://hub-biin.bzhome.site:9443','https://hub-biin.bzhome.site'];
   const local=!process.env.BAICE_PUBLIC_ORIGIN||/^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?:[:/]|$)/.test(process.env.BAICE_PUBLIC_ORIGIN);
   if(site.startsWith('http:')&&local)return site;
   if(!allowed.includes(site)||site.startsWith('http:'))fail('此地址不属于工作台信任的协作中台，未发送资料。请核对官方邀请。',403);
   return site;
 }
 const seal=cloudSecretStorage(bridgeToken);
 const personal=()=>store.sqlite?personalCalendar(store):[];
 // Re-publishing a profile must not briefly erase previously accepted work days.
 let lastBookings=[];
 const cacheCalendar=data=>{
   lastBookings=(data?.orders||[]).filter(o=>o.to===data.me.code).map(({id,to,status,due,workStart,workEnd})=>({id,to,status,due,workStart,workEnd}));
   if(store.sqlite)rememberCalendarOrders(store,data);
 };
 const busyFor=(rows,code)=>calendarBusy(store.snapshot().records,rows,code,personal());
 const read=()=>fs.existsSync(file)?JSON.parse(seal.decryptString(fs.readFileSync(file))):null;
 // Only locally issued, still-live links identify a file. Never disclose the URL
 // or the signed profile data in drive metadata, and never call the network here.
 function worksReferences(){
  let c;
  try{c=read()}catch{return []}
  if(!c?.code||c.revoked||!Array.isArray(c.works)||!drive?.isSharedFile)return [];
  const ids=new Set();
  for(const w of c.works){
   if(typeof w?.id==='string'&&typeof w.url==='string'&&drive.isSharedFile(w.id,w.url))ids.add(w.id);
  }
  return [...ids].map(fileId=>({fileId,kind:'profile',id:'profile',title:'能力卡',detail:'个人主页作品'}));
 }
 const budgetPath=path.join(root,'opc-budget.bin');
 const oldBudget=()=>fs.existsSync(budgetPath)?JSON.parse(seal.decryptString(fs.readFileSync(budgetPath))):null;
 const disconnected=(c)=>({...(c?.budgets&&Object.keys(c.budgets).length?{...empty(),stale:true,at:c.budgetAt||'',budgets:c.budgets}:empty())});
 let knownBudget;
 const cachedBudget=projectId=>{
   if(!knownBudget)knownBudget=read()?.budgets||oldBudget()?.budgets||{};
   return typeof projectId==='string'&&Object.hasOwn(knownBudget,projectId)?{...knownBudget[projectId]}:{committed:0,extras:0,paid:0,count:0,inside:0};
 };
 const save=(data,target=file)=>{
  const tmp=target+'.'+crypto.randomUUID()+'.tmp';
  fs.writeFileSync(tmp,seal.encryptString(JSON.stringify(data)),{flag:'wx',mode:0o600,flush:true});
  fs.renameSync(tmp,target);
  if(data.budgets)knownBudget=data.budgets;
 };
 // A six-digit number identifies a member only inside its original network.
 // Bind confirmations to the installation's actual key generation, not just the number.
 function summary(c){
  if(!c?.code)return null;
  const {origin,code}=c;
  const revision=crypto.createHmac('sha256',bridgeToken)
    .update(JSON.stringify(['opc-recovery',origin,code,c.key||c.generation||'archived'])).digest('hex');
  return {origin,code,revision};
 }
 const archive=c=>({origin:c.origin,code:c.code,links:c.links||{},financeLinks:c.financeLinks,
   works:c.works,budgets:c.budgets||{},budgetAt:c.budgetAt,generation:c.generation});
 const inactive=(prior,compact=false,revoked=false)=>({
  ...(compact?disconnected(prior):empty()),...(revoked?{revoked:true}:{}),
  ...(!compact&&prior?.code?{previous:summary(prior)}:{})
 });
 const sameMember=(c,origin,code)=>c?.origin===origin&&c?.code===code;
 // Keep a single set of local references per membership. No old signing keys,
 // automatic calendar sharing or project publication settings go in the archive.
 function remember(c){
  const last=oldBudget();
  const history=[...(last?.history||[]),...(last?.code?[archive(last)]:[])]
    .filter(row=>!sameMember(row,c.origin,c.code));
  const previous={...archive(c),generation:crypto.randomUUID(),history};
  save(previous,budgetPath);
  return previous;
 }
 const detach=c=>{
  const previous=remember(c);
  fs.unlinkSync(file);cacheCalendar(null);return inactive(previous);
 };
 function confirmIdentity(body,prior){
  if(body?.confirm!==true)fail('请确认要操作的柏应号。');
  if(!prior?.code||body.revision!==summary(prior).revision)fail('工作台连接已变化，请刷新后重新核对。',409);
 }
 function prepareJoin(c,prior,origin,ticket){
  const inviteHash=digest(ticket);
  // The original hub may have accepted a recovery before the reply was lost.
  // A typo or rejected second invitation must not destroy its candidate key.
  const candidate=c?.code?c.pending:c;
  const original=prior?.origin===origin;
  const retry=candidate?.origin===origin&&candidate.inviteHash===inviteHash;
  const key=(retry&&candidate.key)||(original&&c?.recoveryKey)||
    crypto.generateKeyPairSync('ed25519').privateKey.export({type:'pkcs8',format:'pem'});
  if(!retry){
   const pending={origin,inviteHash,key};
   const recoveryKey=original?key:c?.recoveryKey;
   save(c?.code?{...c,pending,recoveryKey}:{...pending,recoveryKey,old:prior,links:{},enrollment:c?.enrollment});
  }
  return {origin,key,links:{},old:prior};
 }
 function project(id,optional=false){
  if(optional&&id==='')return '';
  if(!id||!store.snapshot().records.some(r=>r.kind==='project'&&r.id===id))fail('请选择本工作室已经保存的项目。');
  return id;
 }
 function projectAlias(c,id){
   return crypto.createHmac('sha256',bridgeToken).update(JSON.stringify(['partnership',c.origin,c.code,id])).digest('hex');
 }
 function localTerms(c,result){
   if(!Array.isArray(result?.items))fail('请核对中台版本和合伙权限。',409);
   const records=store.snapshot().records;
   const ids=new Map(records.filter(r=>r.kind==='project').map(r=>[projectAlias(c,r.id),r.id]));
   const entries=new Map(records.filter(r=>r.kind==='entry').map(r=>[projectAlias(c,'entry-'+r.id),'entry-'+r.id]));
   return {items:result.items.map(item=>{
     if(item.owner!==c.code)return {...item,projectId:''};
     const expenses=item.expenses.map(e=>e.ref?.startsWith('ledger:')?
       {...e,ref:entries.get(e.ref.slice(7))||'entry-'}:e);
     return {...item,expenses,projectId:ids.get(item.projectId)||''};
   })};
 }
 async function handle({method,path:route,body,actor},background=false){
  const support=route==='/opc/enroll'&&body?.action==='support';
  if(actor?.source!=='local'||(!support&&!actor.roles?.includes('admin')))fail('仅限工作台管理员。',403);
  const match=route.match(/^\/opc\/(state|partners|connection|enroll|billing|forget|restore|replace|join|profile|order|action|cost|costFile|costPreview|disconnect|invite|bind|partnerships|pitches|finance)$/);
  if(!match)fail('无此协作入口。',404);
  const routeName=match[1],compact=routeName==='partners',restoring=routeName==='restore';
  const op=compact?'state':restoring||routeName==='replace'?'join':routeName;
  if(method!==(['state','connection'].includes(op)?'GET':'POST'))fail('请求方式不正确。',405);
  let c=read(),data;
  const active=c?.code&&!c.revoked;
  if(body?.expectedMembership!==undefined){
   const {code,revision}=body.expectedMembership||{};
   if(!active||code!==c.code||revision!==summary(c).revision)fail('协作身份已变化，请刷新。',409);
   const {expectedMembership,...operation}=body;
   body=operation;
  }
  if(op==='connection')return active?summary(c):null;
  if(op==='pitches'){
    const expected=active?providerKey(c):'';
    return studioPitch({body,store,c,send:data=>remote(c.origin,'partnerships',memberPacket(c,'partnerships',data)),
      current:()=>providerIdentity()===expected});
  }
  if(op==='billing'){
   if(!active)fail('请先接入协作网络。',409);
   if(!['status','accept','order','verify','cancel','invoice'].includes(body?.action))fail('请核对服务点操作。');
   if(body.action!=='status'&&body.expectedCode!==c.code)fail('工作室已变化，请刷新账单后核对柏应号。',409);
   return callProvider({action:'billing',request:body},providerKey(c));
  }
  if(op==='enroll'){
   if(!body||typeof body.action!=='string')fail('请核对开通步骤。');
   if(active&&!['support','catalog','activate'].includes(body.action))fail('工作台已加入，无需再次开通。',409);
   const origin=trusted(active?c.origin:process.env.BIIN_ENROLLMENT_ORIGIN||'https://hub-biin.bzhome.site:9443');
   const prior=c?.code?c:c?.old||oldBudget();
   if(!active&&prior?.code&&!['support','catalog'].includes(body.action))fail('已有柏应号，请恢复原号，无需再次开通。',409);
   // Persist before sending. A lost reply or interrupted device must never lose
   // the key bound to the receipt. A catalog read must not erase a recovery key.
   const draft=c?.enrollment;
   const candidate=active?c:draft?.origin===origin?draft:{origin,
    key:crypto.generateKeyPairSync('ed25519').privateKey.export({type:'pkcs8',format:'pem'})};
   if(!active&&draft!==candidate&&body.action!=='support'){
    if(draft)fail('中台地址已变化，请先联系运营方核对原申请。',409);
    // A first visit only reads the offer. Persist an identity on explicit action.
    if(body.action!=='catalog')save({...c,enrollment:candidate});
   }
   const packet=memberPacket(candidate,'enroll',{...body,enrollment:1});
   // Freeze the identity before an irreversible checkout request, even on timeout.
   if(body.action==='order'&&!candidate.checkout){
    candidate.checkout=true;
    save({...c,enrollment:candidate});
   }
   const result=await hubRequest(origin,'/v1/join','enroll',packet);
   if(!active&&candidate.checkout&&body.action==='catalog'&&!['paid','ordered','joined'].includes(result?.application?.status)){
    delete candidate.checkout;
    save({...c,enrollment:candidate});
   }
   if(body.action!=='activate')return result;
   if(!validOpcSnapshot(result)||!result.connected||result.origin!==origin||active&&result.me.code!==c.code)fail('请刷新核对开通结果。',409);
   const code=memberCode(result.me.code);
   if(!active){
    c={...candidate,code,links:{},budgets:{}};
    save(c);cacheCalendar(null);
   }
   return {...result,revision:summary(c).revision};
  }
  if(op==='forget'){
   confirmIdentity(body,active?c:null);
   return detach(c);
  }
  if(op==='join'){
   if(c?.enrollment?.checkout)fail('请先核对未完成的入网订单，避免丢失支付凭据。',409);
   const previous=c?.code?c:c?.old||oldBudget();
   if(routeName!=='join')confirmIdentity(body,previous);
   else if(active)fail('工作台已接入，请刷新。',409);
   const {ticket,origin:invited}=readInvite(body.invitation);
   if(!restoring)trusted(invited);
   const origin=restoring?await recoveryOrigin(trusted(previous.origin),invited):invited;
   data=clean('join',restoring?{ticket,restore:previous.code}:{ticket,name:body.name,city:body.city});
   c=prepareJoin(c,previous?.code?archive(previous):null,origin,ticket);
   // Only an explicit restore can carry the previous membership's opt-in.
   // No private key or grant is copied. The restored member is checked below.
   if(restoring&&previous?.key&&previous.origin===origin)c.restoredProvider=providerKey(previous);
  }else{
   if(!active){
    if(op==='state')return inactive(c?.code?c:c?.old||oldBudget(),compact,!!c?.revoked);
    if(c?.revoked)fail('工作室连接已失效，请先核对。',403);
    fail('请先接入协作网络。',409);
   }
   if(background&&!c.shareBusy&&!Object.keys(c.tracking||{}).length)return;
   if(op==='disconnect'&&body?.revision!==undefined)confirmIdentity(body,c);
   if(op==='finance'){
    const request=(verb,data)=>remote(c.origin,verb,memberPacket(c,verb,data));
    return workspaceFinance({body,actor,c,store,projectAlias,project,save,request,saveOps,exclusive,localTerms});
   }
   if(op==='partnerships'){
    data=cleanPartnership(body);
    if(data.action==='create')data.projectId=projectAlias(c,project(data.projectId));
   }else if(op==='order'||(op==='action'&&body.action==='share')){
    if(op==='action'&&!orderId(body.id).startsWith(c.code+'-'))fail('仅委托方可以更新共享项目。',403);
    const pid=project(op==='order'?body.projectId:c.links[body.id]);
    const records=store.snapshot().records,requestView=body.projectView||{};
    const timeline=requestView.timeline===null?null:publicTimeline(records,pid);
    const fields=requestView.fields??[];
    if(!Array.isArray(fields)||fields.length>detailsKeys.length||!fields.every(k=>detailsKeys.includes(k))||new Set(fields).size!==fields.length)fail('请核对要分享的字段。');
    const extra={};
    if(fields.length){
      if(fields.some(k=>k==='customer'||Object.hasOwn(moneyFields,k))&&requestView.confirmed!==true)
       fail('请再次确认要共享的客户或财务信息。');
      const details=disclosureValues(records,pid,fields);
      if(!fields.every(k=>Object.hasOwn(details,k))||!isDeepStrictEqual(requestView.details,details))
       fail('项目资料或财务数据已变化，请刷新后重新核对。',409);
      extra.details=details;
    }
    if(body.projectView?.timeline&&!isDeepStrictEqual(body.projectView.timeline,timeline))
      fail('项目排期有更新，请刷新工作台核对后再发送。',409);
    data=clean(op,{...body,...(op==='order'?{projectGroup:projectGroup(c,pid,body.to,String(requestView.name??body.title).trim())}:{}),projectView:{allowCost:requestView.allowCost===true,name:body.projectView?.name??body.title,brief:body.projectView?.brief,files:body.projectView?.files,timeline,...extra}});
    if(op==='order'&&body.orderMaterials!=null){
     const files=drive.orderShares({actor,selection:body.orderMaterials,order:data,projectId:pid,network:c.origin,sender:c.code,bridgeToken});
     // Revalidate the final network payload. Local file IDs and draft selectors never leave this workspace.
     data=clean('order',{...data,projectView:{...data.projectView,files}});
    }
   }else if(op==='cost'||op==='costPreview'){
    const oid=orderId(body.id),pid=c.links[oid];
    if(!pid||body.projectId!==project(pid)||oid.startsWith(c.code+'-'))fail('请先在自己的接单项目中选择报价。',403);
    // Refresh authorization before making any model call or uploading a byte.
    const authKey=crypto.createPrivateKey(c.key);
    const req={publicKey:crypto.createPublicKey(authKey).export({type:'spki',format:'der'}).toString('base64url'),time:Date.now(),nonce:crypto.randomBytes(20).toString('base64url'),data:{compact:true}};
    req.signature=crypto.sign(null,signedBytes(c.origin,'state',req),authKey).toString('base64url');
    const now=await remote(c.origin,'state',req);
    const target=now?.orders?.find(o=>o.id===oid&&o.to===c.code);
    if(!canSubmitSheet(target)||target.pendingCost||target.version!==body.version)fail('报价权限或委托已变更，请刷新项目后再试。',409);
    if(op==='costPreview')return recognizeCosts(drive,body,fetch,{analyzed,actor});
    const fields={...body};delete fields.source;
    if(fields.shareOriginal===true){
      if(fields.confirmed!==true)fail('请先核对发送内容。');
      const file=costOriginal(drive,fields.fileId);
      fields.source={name:file.name,base64:file.bytes.toString('base64')};
    }
    data=clean(op,fields);
   }else if(op==='profile'){
    // Client cannot publish arbitrary calendar records. A local opt-in grants only free/busy sharing.
    data=clean(op,{...body,busy:body.shareBusy===true?busyFor(lastBookings,c.code):[]});
   }else data=['state','bind'].includes(op)?{}:clean(op,body);
  }
  checkMediaOrigin(c.origin,data);
  let binding;
  if(op==='order')binding=[c.code+'-'+data.requestId,project(body.projectId)];
  if(op==='bind'){
   if(orderId(body.id).startsWith(c.code+'-'))fail('不能更换已发出委托的来源项目。',403);
   binding=[body.id,project(body.projectId,true)];
  }
  const changes=[];
  if(op==='state'&&Object.keys(c.tracking||{}).length){
    const records=store.snapshot().records,cache=new Map();
    for(const [id,hash] of Object.entries(c.tracking)){
      const pid=c.links[id];
      if(!pid||!id.startsWith(c.code+'-'))continue;
      if(!cache.has(pid))cache.set(pid,publicTimeline(records,pid));
      const timeline=cache.get(pid);
      if(timeline){
        const safe=clean('state',{sync:[{id,timeline}]}).sync[0];
        if(digest(JSON.stringify(safe.timeline))!==hash)changes.push(safe);
      }
    }
  }
  if(background&&!changes.length&&!c.shareBusy)return;
  const key=crypto.createPrivateKey(c.key),verb=op==='bind'?'state':op;
  let result;
  async function post(data){
    const envelope={publicKey:crypto.createPublicKey(key).export({type:'spki',format:'der'}).toString('base64url'),time:Date.now(),nonce:crypto.randomBytes(20).toString('base64url'),data};
    envelope.signature=crypto.sign(null,signedBytes(c.origin,verb,envelope),key).toString('base64url');
    return remote(c.origin,verb,envelope);
  }
  try{
    do{
      if(op==='partnerships'&&(data.action==='settle'||data.action==='expense'&&data.ref)){
        if(data.ref?.startsWith('ledger:'))fail('请通过工作台选择关联单据。');
        const items=localTerms(c,await post({action:'list'})).items;
        const match=items.find(p=>p.id===data.id&&p.owner===c.code);
        if(!match)fail('没有可核对的项目。',403);
        const records=store.snapshot().records;
        if(data.action==='settle'){
          for(const expense of match.expenses)assertPartnershipExpense(records,match.projectId,expense);
        }else if(data.ref.startsWith('entry-')){
          if(store.sqlite&&financeEntryLinked(store,data.ref.slice(6)))fail('该流水已用于协作资金，请勿再次分摊。',409);
          assertPartnershipExpense(records,match.projectId,data);
          data.ref='ledger:'+projectAlias(c,data.ref);
        }
      }
      if(changes.length)data={sync:changes.splice(0,12)};
      result=await post(compact?{...data,compact:true}:data);
    }while(changes.length);
  }
  catch(e){
   if(restoring&&e.status===400&&e.message.includes('展示名'))
    fail('当前中台暂不支持原号核对。请先更新中台，旧邀请不会被领取。',409);
   // A suspension, clock mismatch or proxy error must not revoke membership.
   const revoked=e.status===403&&['工作台授权已失效，请联系网络运营方恢复号码。','工作台连接已失效。'].includes(e.message);
   if(revoked&&op==='disconnect'&&body.confirm===true)return detach(c);
   if(revoked&&op==='state'){
    c.revoked=true;save(c);cacheCalendar(null);
    return inactive(c,compact,true);
   }
   if(compact&&(!e.status||e.status>=500||e.status===403))
      return {...empty(),connected:true,me:{code:c.code},budgets:c.budgets||{},at:c.budgetAt||'',stale:true};
   throw e;
  }
  if(op==='partnerships')return localTerms(c,result);
  if(op==='costFile'){
    if(!result?.base64||digest(Buffer.from(result.base64,'base64'))!==result.hash)fail('报价文件未能通过核验，请重新获取。',409);
    return result;
  }
  if(op==='disconnect'){if(result.connected!==false)fail('解除失败。',503);return detach(c)}
  if(!result?.connected||result.origin!==c.origin||!Array.isArray(result.members)||!Array.isArray(result.orders)||!result.me?.code)fail('协作网络返回不完整。',503);
  const code=memberCode(result.me.code);
  if(op==='join'){
   if(restoring&&code!==data.restore)fail('中台返回的柏应号与原号不符，未更换连接。',409);
   if(!validOpcSnapshot(result))fail('协作网络返回不完整，未更换连接。',503);
   if(sameMember(c.old,c.origin,code))Object.assign(c,c.old);
   else if(c.old?.code){
    const prior=remember(c.old).history.find(row=>sameMember(row,c.origin,code));
    if(prior)Object.assign(c,archive(prior));
   }
   c.code=code;delete c.old;delete c.generation;
   c.budgets??={};
   save(c);cacheCalendar(null);
  }
  if(code!==c.code)fail('请核对连接身份。',403);
  if(binding){
   const [id,pid]=binding;
   const order=result.orders.find(o=>o.id===id&&(o.from===code||o.to===code));
   if(!order)fail('该委托不在当前工作台。',404);
   if(op==='order'&&c.links[id]&&c.links[id]!==pid)fail('委托已关联其他项目。',409);
   c.links[id]=pid;
  }
  let adoption,cardError='';
  try{adoption=await adoptOrders(store,c,result.orders)}
  catch(e){cardError=e.status===409?e.message:'承接成功，自动建卡待重试。请刷新或手动关联。'}
  // Neither file IDs nor project bindings belong on the network. Tracking requires
  // local consent on this installation, never the mere presence of an order.
  const before=JSON.stringify(c.tracking||{});
  c.tracking??={};
  if(data.projectView?.timeline)c.tracking[binding?.[0]||data.id]='';
  for(const order of result.orders){
   if(!Object.hasOwn(c.tracking,order.id))continue;
   if(order.from!==code||!order.projectView?.timeline||!canSync(order.status)){delete c.tracking[order.id];continue;}
   c.tracking[order.id]=digest(JSON.stringify(order.projectView.timeline));
  }
  if(op==='profile'){
    c.shareBusy=data.shareBusy===true;
    c.works=data.portfolio.flatMap(({url},i)=>{
      const id=body.portfolio[i].fileId;
      return typeof id==='string'&&id.length<=180&&drive?.isSharedFile(id,url)?[{id,url}]:[];
    });
  }

  for(const item of result.me.portfolio){
    delete item.fileId;
    const work=c.works?.find(w=>w.url===item.url);
    if(work)item.fileId=work.id;
  }
  const orders=result.orders.filter(o=>o.from===code||o.to===code).map(o=>({...o,projectId:c.links[o.id]||''}));
  const budgets=budgetSnapshot(orders,code);
  const newBudget=!isDeepStrictEqual(c.budgets,budgets);
  if(newBudget){c.budgets=budgets;c.budgetAt=new Date().toISOString()}
  if(adoption?.changed||newBudget||op==='profile'||binding||before!==JSON.stringify(c.tracking))save(c);
  cacheCalendar({me:result.me,orders});
  if(c.shareBusy&&result.me.shareBusy===true&&result.capabilities?.publish!==false){
    const busy=busyFor(orders,code);
    if(!isDeepStrictEqual(busy,result.me.busy)){
      try{
       const packet=clean('state',{busy});
       const envelope={publicKey:crypto.createPublicKey(key).export({type:'spki',format:'der'}).toString('base64url'),time:Date.now(),nonce:crypto.randomBytes(20).toString('base64url'),data:packet};
       envelope.signature=crypto.sign(null,signedBytes(c.origin,'state',envelope),key).toString('base64url');
       const reply=await remote(c.origin,'state',envelope);
       result.me.busy=reply.me.busy;result.me.busyAt=reply.me.busyAt;
      }catch{result.availabilityPending=true}
    }
  }
  if(compact)return {connected:true,me:{code},orders,budgets,financeTasks:Array.isArray(result.financeTasks)?result.financeTasks:[],partnershipTasks:Array.isArray(result.partnershipTasks)?result.partnershipTasks:[],cardError,at:new Date().toISOString(),created:adoption?.created||0};
  return {connected:true,...(adoption?.created?{created:adoption.created}:{}),...(cardError?{cardError}:{}),origin:c.origin,revision:summary(c).revision,me:result.me,members:result.members,canInvite:result.canInvite===true,
    capabilities:result.capabilities,localPersonal:personal(),availabilityPending:!!result.availabilityPending,
    ...(op==='invite'?{invitation:result.invitation}:{}),
    orders};
 }
 // Bind a studio's opt-in to this exact membership. Never follow a newly joined hub silently.
 function providerKey(c){return digest(JSON.stringify([c.origin,c.code,c.inviteHash||'',c.key]))}
 function providerSession(){
   const c=read();
   return c?.code&&!c.revoked?{...summary(c),id:providerKey(c),restoredFrom:c.restoredProvider}:null;
 }
 function providerIdentity(){return providerSession()?.id||''}
 function memberPacket(c,verb,data){
   const key=crypto.createPrivateKey(c.key);
   const envelope={publicKey:crypto.createPublicKey(key).export({type:'spki',format:'der'}).toString('base64url'),
     time:Date.now(),nonce:crypto.randomBytes(20).toString('base64url'),data};
   envelope.signature=crypto.sign(null,signedBytes(c.origin,verb,envelope),key).toString('base64url');
   return envelope;
 }
 // A normal state refresh can adopt incoming orders, publish schedules and
 // update the calendar. Auto-planning only reads prices using an empty request.
 async function planningState(actor,projectId){
   if(actor?.source!=='local'||!actor.roles?.includes('admin'))fail('仅限工作台管理员。',403);
   const c=read();
   if(!c?.code||c.revoked)return null;
   const identity=providerIdentity();
   const result=await remote(c.origin,'state',memberPacket(c,'state',{}));
   if(!result?.connected||identity!==providerIdentity()||c.origin!==result.origin||c.code!==result.me?.code||
      result.capabilities?.order!==true||!Array.isArray(result.members)||!Array.isArray(result.orders))return null;
   const active=result.orders.filter(o=>o.from===c.code&&c.links?.[o.id]===projectId&&!['cancelled','declined'].includes(o.status));
   const booked=new Set(active.map(o=>o.to));
   const pendingCents=active.filter(o=>o.status==='invited').reduce((sum,o)=>sum+o.amountCents,0);
   const budget=budgetSnapshot(active.map(o=>({...o,projectId})),c.code)[projectId]||{committed:0,extras:0};
   return {connected:true,origin:c.origin,me:{code:c.code},capabilities:{order:true},pendingCents,budget,
     members:result.members.filter(m=>m.code!==c.code&&m.available&&!booked.has(m.code)&&m.services?.length)};
 }
 async function callProvider(data,identity){
   const c=read();
   if(!identity||identity!==providerIdentity())fail('请使用主账号打开「公司与设置 → 企业核验与服务来源」，核对柏应号并恢复授权。',403);
   trusted(c.origin);
   const envelope=memberPacket(c,'providers',data);
   if(Buffer.byteLength(JSON.stringify(envelope))>12*1024*1024)fail('中台单次传输上限为 12 MB，请分批选择。',413);
   try{
     const result=await remote(c.origin,'providers',envelope);
     if(identity!==providerIdentity()||(data.action==='templates'&&result?.code!==c.code)||(data.action==='grants'&&result?.grants?.code!==c.code)||
        (data.action==='billing'&&['status','invoice','accept'].includes(data.request.action)&&result?.code!==c.code))
       fail('柏应号与当前授权不一致，请重新核对接入身份。',403);
     return result;
   }catch(error){
     if(error.status>=400&&error.status<500)throw error;
     const detail=opcProblem(error);
     fail(detail.includes('[OPC-')?detail:'工作台未能连接中台，请检查协作入口和网络。 [OPC-NETWORK]',422);
   }
 }
 let serial=Promise.resolve();
 const enqueue=(opts,background=false)=>{const task=serial.then(()=>handle(opts,background));serial=task.catch(()=>{});return task};
 return {
   cachedBudget,worksReferences,providerIdentity,providerSession,callProvider,planningState,
   handle:opts=>['/opc/costPreview','/opc/connection'].includes(opts.path)?handle(opts):enqueue(opts),
   syncProjects:()=>enqueue({method:'GET',path:'/opc/state',actor:{source:'local',roles:['admin']}},true)
 };
}
