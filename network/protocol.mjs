// Shared contract. Both services reject unknown shapes and retain only the listed values.
import {createHash} from 'node:crypto';
import {tierError} from '../lib/service-tiers.mjs';

export function fail(message,status=400) {
  throw Object.assign(new Error(message),{status});
}
export function obj(value) {
  if(!value||typeof value!=='object'||Array.isArray(value)) fail('请核对提交的数据。');
  return value;
}
export function str(value,label,max,required=true) {
  if(typeof value!=='string'||(required&&!value.trim())||value.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value))
    fail('请核对'+label+'，最多 '+max+' 字。');
  return value.trim();
}
export function number(value,label,minimum=0,maximum=100_000_000_000) {
  if(!Number.isSafeInteger(value)||value<minimum||value>maximum) fail('请核对'+label+'。');
  return value;
}
export function list(value,max,min=0) {
  if(!Array.isArray(value)||value.length>max||value.length<min) fail('项目数量不符合要求。');
  return value;
}
export function validateOrigin(value) {
  let u;
  try { u=new URL(value); }catch{fail('邀请地址无效。')}
  if(u.origin!==value||u.username||u.password||u.search||u.hash||
    !(u.protocol==='https:'||u.protocol==='http:'&&['127.0.0.1','[::1]'].includes(u.hostname)))
    fail('仅可使用 HTTPS 站点根地址，本机可用 http://127.0.0.1 加端口。');
  return u.origin;
}
export function readInvite(raw) {
  const match=str(raw,'邀请',600).match(/^([^#\s]+)\/#join=([A-Za-z0-9_-]{43})$/);
  if(!match) fail('请粘贴完整的柏应邀请，含 #join= 后的内容。');
  return {origin:validateOrigin(match[1]),ticket:match[2]};
}
function link(raw) {
  const s=str(raw,'链接',1200);
  let u;
  try{u=new URL(s);}catch{fail('请输入有效的 HTTPS 链接。')}
  if(/^http:\/\/127\.0\.0\.1:[0-9]{2,5}\/ledger\/share\/d\/[A-Za-z0-9_-]{43}$/.test(s)&&+u.port>1023)return u.href;
  if(u.protocol!=='https:'||!u.hostname||u.username||u.password||/\s/.test(s))
    fail('请使用有效的 HTTPS 链接。');
  return u.href;
}
function image(raw,limit) {
  if(!raw)return '';
  if(typeof raw!=='string'||raw.length>limit*4/3+32||!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(raw))
    fail('图片请压缩为 JPEG 后上传。');
  const file=Buffer.from(raw.slice(23),'base64');
  if(file.length>limit||file.length<8||file.readUInt16BE(file.length-2)!==0xffd9) fail('请检查图片内容和大小。');
  return raw;
}
function serviceId(value) {
  const s=str(value,'服务编号',64);
  if(!/^[\p{L}\p{N}_-]+$/u.test(s))fail('服务编号仅支持文字、数字、下划线和短横线。');
  return s;
}
export function memberCode(value) {
  if(typeof value!=='string'||!/^[1-9]\d{5}$/.test(value)) fail('请输入 6 位柏应号。');
  return value;
}
function uniqueItems(items) {
  if(new Set(items.map(x=>x.id)).size!==items.length)fail('同一项服务只能添加一次，请直接调整数量。');
  return items;
}
function date(value) {
  const raw=str(value,'日期',10);
  if(!/^20\d\d-\d\d-\d\d$/.test(raw)||isNaN(Date.parse(raw))||new Date(raw).toISOString().slice(0,10)!==raw)
    fail('请输入有效的日期。');
  return raw;
}
function schedule(input) {
  const due=date(input.due),payDue=date(input.payDue);
  if(payDue<due)fail('付款日不能早于交付日。');
  if(!!input.workStart!==!!input.workEnd)fail('请同时填写工作开始和结束日期。');
  if(!input.workStart)return {due,payDue};
  const workStart=date(input.workStart),workEnd=date(input.workEnd);
  if(workStart>workEnd||workEnd>due)fail('工作日期需按先后填写，结束日不能晚于交付日。');
  return {due,payDue,workStart,workEnd};
}
function timeline(value){
  const t=obj(value), milestones={};
  if(!['制作中','已完工','已归档'].includes(t.stage))fail('项目阶段不正确。');
  for(const key of ['shootStart','shootEnd','editLock','plannedDelivery','actualDelivery','acceptedAt']){
    if(t.milestones?.[key])milestones[key]=date(t.milestones[key]);
  }
  const tasks=list(t.tasks,600).map(row=>{
    const {phase,start,end,done}=obj(row);
    if(!['creative','preproduction','shoot','edit','finish','delivery'].includes(phase)||typeof done!=='boolean')fail('排期节点不正确。');
    return {phase,start:start?date(start):'',end:end?date(end):'',done,...(done&&row.actual?{actual:date(row.actual)}:{})};
  });
  return {stage:t.stage,milestones,tasks};
}
function busyPeriods(rows){
  return list(rows??[],90).map(row=>{
    const start=date(obj(row).start),end=date(row.end);
    if(start>end)fail('工作档期日期无效。');
    return {start,end};
  });
}
function projectDetails(input){
  if(input==null)return {};
  const details={};
  for(const key of ['category','customer'])if(Object.hasOwn(obj(input),key))details[key]=str(input[key],'项目信息',240);
  let financial=false;
  for(const key of ['contract','budget','revenue','cost','profit','cash','ar'])if(Object.hasOwn(input,key)){
   details[key]=number(input[key],'项目金额（分）',Number.MIN_SAFE_INTEGER,Number.MAX_SAFE_INTEGER);
   financial=true;
  }
  if(financial)details.month=date(str(input.month,'财务月份',7)+'-01').slice(0,7);
  return Object.keys(details).length?{details}:{};
}
function projectView(value){
  const v=obj(value);
  const files=list(v.files??[],12).map(item=>{
    const f=obj(item),url=link(f.url),expiresAt=str(f.expiresAt,'链接有效期',32);
    if(!/^(https:\/\/[^/?#]+|http:\/\/127\.0\.0\.1:\d+)\/ledger\/share\/d\/[A-Za-z0-9_-]{43}$/.test(url)||
      !Number.isFinite(Date.parse(expiresAt))) fail('请用云盘生成有效的资料链接。');
    return {name:str(f.name,'资料名称',255),url,expiresAt:new Date(expiresAt).toISOString()};
  });
  return {...(v.allowCost===true?{allowCost:true}:{}),name:str(v.name,'项目对外名称',100),brief:str(v.brief??'','项目简介',800,false),files,timeline:v.timeline===null?null:timeline(v.timeline),...projectDetails(v.details)};
}
// Localhost test links are only meaningful when BOTH the workbench and the hub are local.
export function checkMediaOrigin(origin,x){
  if(origin.startsWith('http://'))return;
  if([x.url,...(x.portfolio||[]).map(p=>p.url),...(x.projectView?.files||[]).map(p=>p.url)].some(u=>u?.startsWith('http://')))
    fail('本机云盘链接仅供同机测试。请先部署 HTTPS 工作台，再发送给远程伙伴。');
}
function amount(input) {return number(input.amountCents,'总价（分）',1);}
function version(input) {return number(input.version,'记录版本',1);}
function rid(input) {
  const s=str(input.requestId,'请求标识',80);
  if(!/^[A-Za-z0-9_-]{12,80}$/.test(s))fail('此次提交缺少请求标识，请刷新重试。');
  return s;
}
export function orderId(value) {
  const id=str(value,'委托编号',100);
  if(!/^[1-9]\d{5}-[a-zA-Z0-9_-]{12,80}$/.test(id))fail('委托编号无效。');
  return id;
}
const fileMax=8*1024*1024;
function costSource(input) {
 const x=obj(input),name=str(x.name,'报价原件文件名',210);
 if(/[\\/:*?"<>|]/.test(name)||!/\.(csv|txt|xlsx|pdf|jpg|jpeg|png|webp|docx)$/i.test(name))fail('请使用常用表格、报价文档、PDF 或截图。');
 if(typeof x.base64!=='string'||x.base64.length>Math.ceil(fileMax/3)*4)fail('报价原件不能超过 8 MB。',413);
 const b=Buffer.from(x.base64,'base64');
 if(!b.length||b.length>fileMax||b.toString('base64')!==x.base64)fail('报价原件不完整。');
 return {name,base64:x.base64,size:b.length,hash:digest(b)};
}
function costSheet(x){
 if(x.confirmed!==true)fail('请核对将要发送的费用与资料。');
 if(!['included','extra'].includes(x.mode))fail('请选择成本是否包含在原委托中。');
 const rows=list(x.rows,80,1).map(line=>{
   const r=obj(line);
   return {name:str(r.name,'制作项目',90),vendor:str(r.vendor??'','供应商',80,false),amountCents:amount(r)};
 });
 const totalCents=number(rows.reduce((sum,r)=>sum+r.amountCents,0),'制作报价合计',1);
 if(totalCents!==x.totalCents)fail('报价合计与明细不符，请核对。');
 if(x.source&&x.shareOriginal!==true)fail('共享报价原件需要单独授权。');
 return {id:orderId(x.id),requestId:rid(x),version:version(x),mode:x.mode,rows,totalCents,confirmed:true,
   note:str(x.note??'','报价说明',480,false),...(x.source?{source:costSource(x.source),shareOriginal:true}:{})};
}
export function clean(action,raw) {
  const x=obj(raw);
  switch(action) {
    case 'join': {
      const ticket=str(x.ticket,'邀请',43);
      if(!/^[A-Za-z0-9_-]{43}$/.test(ticket))fail('邀请不完整。');
      // Recovery never supplies a new member name. Older hubs reject this
      // request before claiming a ticket instead of allocating a fresh number.
      if(Object.hasOwn(x,'restore'))return {ticket,restore:memberCode(x.restore)};
      return {ticket,name:str(x.name,'展示名',50),city:str(x.city??'','城市',40,false)};
    }
    case 'profile': {
      const portfolio=list(x.portfolio??[],10).map(p=>{
        obj(p);
        return {title:str(p.title,'案例名称',100),url:link(p.url),cover:image(p.cover,96*1024)};
      });
      if(portfolio.filter(p=>p.cover).length>3) fail('最多可放 3 张作品封面。');
      const services=uniqueItems(list(x.services??[],300).map(s=>{
        obj(s);
        return {id:serviceId(s.id),name:str(s.name,'服务名称',60),group:str(s.group,'分类',30),
          unit:str(s.unit,'单位',10),priceCents:number(s.priceCents,'单价（分）'),
          scope:str(s.scope??'','交付说明',300,false),
          ...(s.tier===undefined?{}:{tier:str(s.tier,'档位名称',16)}),
          ...(s.parentId===undefined?{}:{parentId:serviceId(s.parentId)})};
      }));
      const issue=tierError(services);
      if(issue)fail(issue);
      if(typeof x.available!=='boolean')fail('请设置接单状态。');
      if(x.accent&&!/^#[0-9a-f]{6}$/i.test(str(x.accent,'品牌色',7)))fail('请使用十六进制品牌色。');
      return {version:version(x),name:str(x.name,'展示名',50),city:str(x.city??'','城市',40,false),
        ...(x.contact===undefined?{}:{contact:str(x.contact,'公开联系方式',100,false)}),
        headline:str(x.headline??'','短介绍',80,false),bio:str(x.bio??'','介绍',800,false),available:x.available,
        ...(x.shareBusy===true?{shareBusy:true,busy:busyPeriods(x.busy)}:{}),accent:x.accent||'#245ed5',avatar:image(x.avatar,48*1024),portfolio,services};
    }
    case 'cost':return costSheet(x);
    case 'costFile':return {id:orderId(x.id),requestId:rid(x)};
    case 'order': {
      const lines=uniqueItems(list(x.lines,40,1).map(s=>{
        obj(s);return {id:serviceId(s.id),qty:number(s.qty,'数量',1,9999)};
      }));
      return {to:memberCode(x.to),title:str(x.title,'委托名称',100),scope:str(x.scope,'交付与验收约定',1500),
        ...(x.projectView?{projectView:projectView(x.projectView)}:{}),
        ...(/^[0-9a-f]{48}$/.test(x.projectGroup)&&typeof x.projectGroup==='string'?{projectGroup:x.projectGroup}:{}),
        lines,amountCents:amount(x),...schedule(x),requestId:rid(x),profileVersion:number(x.profileVersion,'报价版本',1)};
    }
    case 'action': {
      const command={action:str(x.action,'操作',30),requestId:rid(x),id:orderId(x.id),version:version(x)};
      const note=()=>str(x.note,'说明',600);
      switch(command.action) {
        case 'share':return {...command,projectView:projectView(x.projectView)};
        case 'costPermission':
          if(typeof x.allowCost!=='boolean')fail('请核对制作报价权限。');
          return {...command,allowCost:x.allowCost};
        case 'costReject':return {...command,note:note()};
        case 'costApprove':return {...command,totalCents:number(x.totalCents,'报价合计',1)};
        case 'unshare':return command;
        case 'quote': return {...command,amountCents:amount(x),note:note()};
        case 'propose': return {...command,deltaCents:number(x.deltaCents,'调整额',-100_000_000_000),...schedule(x),note:note()};
        case 'deliver': return {...command,url:link(x.url),note:str(x.note??'','交付说明',600,false)};
        case 'revise': return {...command,note:note()};
        case 'pay': return {...command,amountCents:amount(x),ref:str(x.ref,'付款凭证号',140)};
        case 'accept': case 'decline': case 'withdrawQuote': case 'acceptQuote': case 'rejectQuote':
        case 'cancel': case 'acceptChange': case 'rejectChange': case 'approve': case 'receipt':
          return command;
        default: fail('未知的委托操作。');
      }
      break;
    }
    case 'disconnect':
      if(x.confirm!==true)fail('请先确认要解除绑定。');
      return {confirm:true};
    case 'state':
      return {...(x.compact===true?{compact:true}:{}),...(x.sync?{sync:list(x.sync,12).map(s=>({id:orderId(obj(s).id),timeline:timeline(s.timeline)}))}:{}),...(x.busy?{busy:busyPeriods(x.busy)}:{})};
    case 'invite':return {};
    default:fail('没有该协作操作。',404);
  }
}
export const digest=value=>createHash('sha256').update(value).digest('hex');
export function signedBytes(origin,action,{publicKey,nonce,time,data}) {
  return Buffer.from(JSON.stringify(['baoying-v1',origin,action,publicKey,nonce,time,data]),'utf8');
}
