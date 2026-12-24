import crypto from 'node:crypto';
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
import {canSync,publicTimeline} from '../lib/project-share.mjs';

const reserved=new net.BlockList();
for(const subnet of ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16','172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.168.0.0/16','198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','224.0.0.0/3']){
 const [ip,bits]=subnet.split('/');reserved.addSubnet(ip,+bits,'ipv4');
}
export async function remote(origin,op,envelope){
 const url=new URL('/v1/'+op,validateOrigin(origin));
 const local=url.protocol==='http:';
 const options={agent:false,method:'POST',headers:{'content-type':'application/json'},signal:AbortSignal.timeout(op==='providers'?(envelope?.data?.action==='grants'?4500:120000):12500)};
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
   const buffers=[];let n=0;
   res.on('data',d=>{n+=d.length;if(n>48*1024*1024){res.destroy(new Error('网络数据过大'));return}buffers.push(d)});
   res.on('error',reject);
   res.on('end',()=>{try{resolve({status:res.statusCode,payload:JSON.parse(Buffer.concat(buffers).toString('utf8'))})}catch{reject(Error('无效响应'))}});
  });
  request.on('error',reject);
  request.end(JSON.stringify(envelope));
 });
 if(response.status!==200){
  if(response.status>=400&&response.status<500)fail(String(response.payload.error||'请核对协作请求。').slice(0,300),response.status===401?403:response.status);
  fail('协作网络不可用。',503);
 }
 return response.payload;
}
const empty=()=>({connected:false,origin:'',me:null,members:[],orders:[],canInvite:false});
export function createOpcNetwork({store,root,bridgeToken,drive,analyzed,saveOps,exclusive}){
 const file=path.join(root,'opc-connection.bin');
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
 const detach=c=>{
  save({origin:c.origin,code:c.code,links:c.links,financeLinks:c.financeLinks,budgets:c.budgets||{},budgetAt:c.budgetAt},budgetPath);
  fs.unlinkSync(file);cacheCalendar(null);return empty();
 };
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
  if(actor?.source!=='local'||!actor.roles?.includes('admin'))fail('仅限工作台管理员。',403);
  const match=route.match(/^\/opc\/(state|partners|join|profile|order|action|cost|costFile|costPreview|disconnect|invite|bind|partnerships|finance)$/);
  if(!match)fail('无此协作入口。',404);
  const compact=match[1]==='partners',op=compact?'state':match[1];
  if(method!==(op==='state'?'GET':'POST'))fail('请求方式不正确。',405);
  let c=read(),data;
  if(op==='join'){
   if(c?.code&&!c.revoked)fail('工作台已接入，请刷新。',409);
   const {ticket,origin}=readInvite(body.invitation);
   data=clean('join',{ticket,name:body.name,city:body.city});
   if(!c||c.origin!==origin||c.inviteHash!==digest(ticket)){
    const keys=crypto.generateKeyPairSync('ed25519');
    c={old:c?.revoked?{code:c.code,origin:c.origin,links:c.links,financeLinks:c.financeLinks,works:c.works,tracking:c.tracking,budgets:c.budgets,budgetAt:c.budgetAt}:c?.old||oldBudget(),origin,inviteHash:digest(ticket),key:keys.privateKey.export({type:'pkcs8',format:'pem'}),links:{}};
    save(c);
   }
  }else{
   if(!c?.code){
    if(op==='state')return compact?disconnected(oldBudget()):empty();
    fail('请先接入协作网络。',409);
   }
   if(background&&(c.revoked||(!c.shareBusy&&!Object.keys(c.tracking||{}).length)))return;
   if(op==='finance'){
    if(c.revoked)fail('工作室连接已失效，请先核对。',403);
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
   if(e.status===403&&op==='disconnect'&&body.confirm===true)return detach(c);
   if(e.status===403&&op==='state'&&/已失效/.test(e.message)){if(!c.revoked){c.revoked=true;save(c)}cacheCalendar(null);return {...(compact?disconnected(c):empty()),revoked:true}}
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
  if(op==='join'){if(c.old?.code===code&&c.old?.origin===c.origin)Object.assign(c,c.old);c.code=code;delete c.old;delete c.inviteHash;save(c)}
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
  return {connected:true,...(adoption?.created?{created:adoption.created}:{}),...(cardError?{cardError}:{}),origin:c.origin,me:result.me,members:result.members,canInvite:result.canInvite===true,
    capabilities:result.capabilities,localPersonal:personal(),availabilityPending:!!result.availabilityPending,
    ...(op==='invite'?{invitation:result.invitation}:{}),
    orders};
 }
 // Bind a studio's opt-in to this exact membership. Never follow a newly joined hub silently.
 function providerIdentity(){
   const c=read();
   return c?.code&&!c.revoked?digest(JSON.stringify([c.origin,c.code,c.inviteHash||'',c.key])):'';
 }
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
   if(!identity||identity!==providerIdentity())fail('请在协作网络确认接入并重新选择中台服务。',403);
   const envelope=memberPacket(c,'providers',data);
   if(Buffer.byteLength(JSON.stringify(envelope))>12*1024*1024)fail('中台单次传输上限为 12 MB，请分批选择。',413);
   try{
     const result=await remote(c.origin,'providers',envelope);
     if(identity!==providerIdentity())fail('连接身份已更改。',403);
     return result;
   }catch(error){
     if(error.status>=400&&error.status<500)throw error;
     fail('中台服务暂不可用，请核对授权或稍后再试。',422);
   }
 }
 let serial=Promise.resolve();
 const enqueue=(opts,background=false)=>{const task=serial.then(()=>handle(opts,background));serial=task.catch(()=>{});return task};
 return {
   cachedBudget,worksReferences,providerIdentity,callProvider,planningState,
   handle:opts=>opts.path==='/opc/costPreview'?handle(opts):enqueue(opts),
   syncProjects:()=>enqueue({method:'GET',path:'/opc/state',actor:{source:'local',roles:['admin']}},true)
 };
}
