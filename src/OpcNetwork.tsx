import PitchBoard from './PitchDesk';
import {Enrollment,Support} from './Enrollment';
import {FinanceHighlight,useOpenFunds} from './JointFinance';
import { useEffect, useState, useRef, type ReactNode, type CSSProperties } from 'react';
import { Unplug, ShieldCheck, ArrowRightLeft, Sparkles, ArrowLeft, ArrowUpRight, ArrowRight, Check, ChevronRight, Copy, Plus, Minus, Search, X, ChevronDown, CircleAlert, Link2, RefreshCw, Pencil, ImagePlus, Settings2, CheckCircle2, Inbox, FileClock, BriefcaseBusiness, Handshake, BookOpen, Clock3, UserRound, ClipboardList, Folder, Wallet, CalendarDays, MapPin, Trash2, LoaderCircle, ExternalLink, Camera, CircleCheck } from 'lucide-react';
import {httpsValid,validOpcSnapshot,sameHubHost} from '../lib/opc-snapshot.mjs';
import {availableActions,pending,pendingOrders,uniqueOrders} from '../lib/order-inbox.mjs';
import {CostCard,type Sheet as CostSheet} from './ProjectPartners';
import Partnerships,{OfflineBudget} from './Partnerships';
import type {BudgetDraft} from './PartnershipBudget';
import { DrivePicker } from './Drive';
import {canSync,localShare,publicTimeline,productionPhases,milestoneLabels} from '../lib/project-share.mjs';
import {QuoteTools,BundleChooser,BundlePicker,OrderEstimate} from './QuoteTools';
import {prepareView,DetailList,DisclosurePicker,PartnerAvailability,MyAgenda} from './OrderSharing';
import {detailsKeys} from '../lib/project-disclosure.mjs';
import baseServices from '../lib/services.json';
import {serviceTitle,tierError,tierTitle} from '../lib/service-tiers.mjs';

type Catalog = {id:string; name:string; group:string; unit:string; base:number; low:number; high:number; scope:string; source:string};
type Service = {tier?:string;parentId?:string;id:string;name:string;group:string;unit:string;priceCents:number;scope:string};
type Work = {title:string;url:string;cover?:string;fileId?:string};
type Timeline = NonNullable<ReturnType<typeof publicTimeline>>;
type Material = {name:string;url:string;expiresAt:string};
type Shared = {allowCost?:boolean;name:string;brief:string;files:Material[];fields:string[];useName:boolean;timelineVisible:boolean};
type View = {allowCost?:boolean;name:string;brief:string;files:Material[];timeline:Timeline|null;updatedAt:string;details?:Record<string,string|number>};
type Profile = {identityType?:string;contact?:string;expiresAt?:string;shareBusy?:boolean;busyAt?:string;busy?:{start:string;end:string}[];code:string;name:string;city:string;bio:string;headline:string;available:boolean;portfolio:Work[];services:Service[];version:number;avatar?:string;accent?:string};
type Project = {id:string;name:string;code?:string};
type Order = {pendingCost?:CostSheet;approvedCost?:CostSheet;id:string;workStart?:string;workEnd?:string;projectView?:View;projectId:string;from:string;to:string;fromName:string;toName:string;title:string;scope:string;lines:(Service&{qty:number})[];amountCents:number;due:string;payDue:string;status:'invited'|'accepted'|'delivered'|'revision'|'approved'|'paid'|'settled'|'declined'|'cancelled';paidCents:number;quote:null|{amountCents:number;note:string};change:null|{workStart?:string;workEnd?:string;note:string;deltaCents:number;due:string;payDue:string;by:string};deliveries:{url:string;note:string;at:string}[];payments:{ref:string;amountCents:number;at:string}[];events:{by:string;action:string;at:string;note:string;version:number}[];version:number;createdAt:string;updatedAt:string};
type Connection={origin:string;code:string;revision:string};
type State = { previous?:Connection;revision?:string;created?:number;cardError?:string;capabilities?:{publish:boolean;order:boolean;receive:boolean;invite:boolean};localPersonal?:any[];availabilityPending?:boolean;connected:boolean;origin:string;me:Profile|null;members:Profile[];orders:Order[];canInvite:boolean;invitation?:string;revoked?:boolean };
type Props = {records:any[];initialPartnershipId?:string;budgetSeed?:BudgetDraft;initialOrderId?:string;onWebsite?:()=>void;initialTab?:Keys;initialProjectId?:string;initialInvitation?:string;workspaceName?:string;notify:(message:string)=>void;onBook?:(job:any)=>void};
type Keys = 'pitches'|'partnerships'|'find'|'jobs'|'own'|'settings';
type Request = (route:string,body:Record<string,unknown>,message:string)=>Promise<State>;
const menu:Catalog[]=baseServices;
const groups=[...new Set(menu.map(item=>item.group))];
const prices=new Map(menu.map(item=>[item.id,item]));
const tones=['#106954','#29485e','#704341','#493975','#24352c','#a65728'];
const yuan=(c:number)=>'¥'+(c/100).toLocaleString('zh-CN',{maximumFractionDigits:2});
const rate=(s:Service)=>s.priceCents?yuan(s.priceCents)+' / '+s.unit:'面议 / '+s.unit;
const cents=(v:string)=>Math.round((Number(v)||0)*100);
const dstr=(dayOffset=0)=>new Date(Date.now()+8*3600000+dayOffset*86400000).toISOString().slice(0,10);
const plusDays=(day:string,offset:number)=>!day?'':new Date(new Date(day+'T00:00:00Z').getTime()+offset*86400000).toISOString().slice(0,10);
const when=(time:string)=>new Date(time).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
const uuid=()=>crypto.randomUUID();
const errorText=(e:any)=>String(e?.message||'未完成操作，请重试。');
const statuses:Record<Order['status'],string>={invited:'待接单',accepted:'待交付',delivered:'待验收',revision:'待修改',approved:'待付款',paid:'待确认到账',settled:'已结清',declined:'已谢绝',cancelled:'已撤回'};
const labels:Record<string,string>={costPermission:'制作报价权限',costSubmit:'提交制作报价',costApprove:'确认制作预算',costReject:'退回制作报价',accept:'接受委托',decline:'谢绝',cancel:'撤回委托',quote:'重新报价',acceptQuote:'接受报价',rejectQuote:'退回报价',withdrawQuote:'撤回报价',propose:'变更费用或交期',acceptChange:'确认变更',rejectChange:'拒绝变更',deliver:'提交交付',approve:'通过验收',revise:'要求修改',pay:'登记付款',receipt:'确认收款',order:'发出委托',create:'发出委托',bind:'关联项目',share:'更新共享项目',unshare:'停止共享'};
const status=(o:Order)=>o.change?'待确认变更':o.pendingCost?'待核对成本':o.quote?'待确认报价':o.status==='approved'&&o.paidCents?'部分已付':statuses[o.status];
const normalize=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/\s/g,'');
const matches=(q:string,...v:string[])=>normalize(v.join(' ')).includes(normalize(q));
const projectText=(p:Project)=>[p.code,p.name].filter(Boolean).join(' · ');
const quantity=(basket:Record<string,number>|undefined,key:string)=>basket&&Object.prototype.hasOwnProperty.call(basket,key)?basket[key]:0;
async function call(path:string,body?:Record<string,unknown>):Promise<State>{
 const data:State=await window.filmledger.opc('/'+path,body);
 if(!validOpcSnapshot(data))throw Error('协作网络返回的数据不完整，请刷新或联系运营方检查版本。');
 return {...data,orders:uniqueOrders(data.orders)};
}
function external(url:string){
 try{const u=new URL(url);if(httpsValid(url))window.open(u.href,'_blank','noopener,noreferrer')}catch{}
}
function msgColor(str:string){return str.match(/^#[0-9a-fA-F]{6}$/)?.[0]||tones[0]}
function Avatar({person:p}:{person:Profile}){
 return <div className="op-avatar" style={{background:msgColor(p.accent||'')}}>{p.avatar?<img src={p.avatar} alt=""/>:Array.from(p.name).slice(0,2).join('')}</div>
}
function Clip({text,label='复制'}:{text:string;label?:string}){
 const [copied,set]=useState(false);
 return <button type="button" className="op-btn op-plain" onClick={async()=>{try{await navigator.clipboard.writeText(text);set(true);setTimeout(()=>set(false),2000)}catch{window.prompt('复制下方内容',text)}}}>{copied?<Check/>:<Copy/>}{copied?'已复制':label}</button>
}
function Find({value,change,placeholder}:{value:string;change:(q:string)=>void;placeholder:string}){
 return <label className="op-search"><Search/><input type="search" placeholder={placeholder} aria-label={placeholder} value={value} onChange={e=>change(e.currentTarget.value)}/></label>
}
function Alert({message}:{message:string}){return message?<div className="op-alert" role="alert"><CircleAlert/>{message}</div>:null}
function Empty({title,children}:{title:string;children?:ReactNode}){return <div className="op-empty"><Inbox/><h3>{title}</h3>{children}</div>}
function DateField({title,val,update,min}:{title:string;val:string;update:(v:string)=>void;min?:string}){
 return <label className="op-field"><span>{title}</span><input type="date" required min={min} value={val} onChange={e=>update(e.currentTarget.value)}/></label>
}
function ProjectSelect({projects,id,update,optional=false}:{projects:Project[];id:string;update:(id:string)=>void;optional?:boolean}){
 return <label className="op-field"><span>关联我的项目 <small>仅本工作室可见</small></span><select value={id} onChange={e=>update(e.currentTarget.value)} required={!optional}><option value="">{optional?'暂不关联':'选择项目'}</option>{projects.map(p=><option key={p.id} value={p.id}>{projectText(p)}</option>)}</select></label>
}
function useRequestId(){
 const last=useRef({json:'',id:''});
 return (body:Record<string,unknown>)=>{
  const json=JSON.stringify(body);if(json!==last.current.json)last.current={json,id:uuid()};
  return {...body,requestId:last.current.id};
 };
}
function Sheet({title,close,children,wide=false,busy=false}:{title:string;close:()=>void;children:ReactNode;wide?:boolean;busy?:boolean}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const n=ref.current;if(!n)return;n.showModal();const old=document.body.style.overflow;document.body.style.overflow='hidden';return()=>{n.close();document.body.style.overflow=old}},[]);
 return <dialog ref={ref} className={'op-sheet'+(wide?' op-wide':'')} aria-label={title} onCancel={e=>{e.preventDefault();if(!busy)close()}}><div className="op-sheet-head"><h2>{title}</h2><button type="button" aria-label="关闭" className="op-btn op-icon" onClick={close} disabled={busy}><X/></button></div>{children}</dialog>
}
async function shrink(file:File,avatar:boolean){
 if(!/^image\/(jpeg|png|webp)$/i.test(file.type)||file.size>15*1024*1024)throw Error('请选择小于 15 MB 的 JPG、PNG 或 WebP 图片。');
 const image=await createImageBitmap(file);
 try{
  const canvas=document.createElement('canvas');
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('无法在此浏览器中生成缩略图。');
  for(const size of [1,.8,.6,.4]){
   canvas.width=Math.round((avatar?360:880)*size);canvas.height=avatar?canvas.width:Math.round(canvas.width*9/16);
   const scale=Math.max(canvas.width/image.width,canvas.height/image.height);
   ctx.fillStyle='#f1f2ef';ctx.fillRect(0,0,canvas.width,canvas.height);
   ctx.drawImage(image,(canvas.width-image.width*scale)/2,(canvas.height-image.height*scale)/2,image.width*scale,image.height*scale);
   const base=canvas.toDataURL('image/jpeg',.8);
   if(base.length<(avatar?48:96)*1024)return base;
  }
  throw Error('图片较复杂，请换一张更小的图。');
 }finally{image.close()}
}
function Photo({photo,onChange,avatar=false}:{photo?:string;onChange:(s:string)=>void;avatar?:boolean}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 return <div className="op-photo"><label className={'op-upload'+(avatar?' op-square':'')}>{photo?<img src={photo} alt="待发布的图片"/>:<ImagePlus/>}<span>{busy?'处理中…':photo?'换图':avatar?'添加头像':'上传作品封面'}</span><input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={async e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(!f)return;setError('');setBusy(true);try{onChange(await shrink(f,avatar))}catch(x){setError(errorText(x))}finally{setBusy(false)}}}/></label>
 {photo&&<button type="button" className="op-btn op-plain" onClick={()=>onChange('')}>移除图片</button>}<Alert message={error}/></div>
}

function Price({value,apply,catalog}:{value:Service;apply:(service:Service)=>void;catalog?:Catalog}){
 const custom=!catalog&&!value.parentId;
 const [typed,setTyped]=useState(''+value.priceCents/100);
 const [open,setOpen]=useState(custom||!!value.parentId);
 useEffect(()=>{setTyped(t=>cents(t)===value.priceCents?t:String(value.priceCents/100))},[value.priceCents]);
 const set=(price:number)=>{const p=Math.max(0,Math.min(99999999,price));apply({...value,priceCents:Math.round(p*100)});setTyped(''+p)};
 const ref=catalog?.base||0;
 const step=ref>=10000?500:ref>=1000?100:ref>=200?50:10;
 const high=Math.max(100,ref*2,catalog?.high||0,ref?0:5000,value.priceCents/100);
 return <div className="op-price">
  <div className="op-line"><b>{ref?'参考 '+yuan(ref*100)+' / '+value.unit:'按约定报价'}</b>{!!ref&&<button type="button" className="op-btn op-plain" onClick={()=>set(ref)}>回到参考价</button>}</div>
  <div className="op-tune">
   <button type="button" className="op-btn op-icon" aria-label="降低报价" onClick={()=>set(value.priceCents/100-step)}><Minus/></button>
   <input type="range" min="0" max={high} step={step} aria-label={'滑动调整'+value.name+'报价'} value={value.priceCents/100} onChange={e=>set(Number(e.currentTarget.value))}/>
   <button type="button" className="op-btn op-icon" aria-label="提高报价" onClick={()=>set(value.priceCents/100+step)}><Plus/></button>
   <div><input type="number" min="0" max="99999999" step=".01" aria-label={value.name+'报价（元）'} value={typed} onChange={e=>{const v=e.currentTarget.value;setTyped(v);apply({...value,priceCents:cents(v)})}} onBlur={()=>set(value.priceCents/100)}/><span>元 / {value.unit}</span></div>
  </div>
  <div className="op-line"><small>{value.priceCents?'可手填，报 0 元表示面议。':'当前为面议，委托时双方商定金额。'}</small><button type="button" className="op-btn op-plain" onClick={()=>setOpen(!open)}>{open?'收起':'调整交付说明'} <ChevronDown/></button></div>
  {catalog&&<small>依据 · {catalog.source}{catalog.low&&catalog.high?'　参考范围 '+catalog.low+'–'+catalog.high+' 元':''}</small>}
  <QuoteTools value={value} apply={(row)=>{apply(row);setTyped(''+row.priceCents/100)}}/>
  {open&&<>
    {custom&&<div className="op-grid-2"><label className="op-field"><span>服务名称</span><input required maxLength={60} value={value.name} onChange={e=>apply({...value,name:e.currentTarget.value})}/></label><label className="op-field"><span>计价单位</span><input required maxLength={10} list="op-units" value={value.unit} onChange={e=>apply({...value,unit:e.currentTarget.value})}/></label></div>}
    <label className="op-field"><span>基础交付、设备及超出范围如何计费</span><textarea required rows={2} maxLength={300} value={value.scope} onChange={e=>apply({...value,scope:e.currentTarget.value})}/></label>
  </>}
 </div>
}
const rootServices=(list:Service[])=>list.filter(s=>!s.parentId);
const siblings=(list:Service[],s:Service)=>[s,...list.filter(v=>v.parentId===s.id)];
function rateRange(rows:Service[]){
 if(rows.length===1)return rate(rows[0]);
 const fees=rows.map(r=>r.priceCents).filter(Boolean);
 const low=Math.min(...fees),high=Math.max(...fees);
 const price=fees.length?(low!==high?yuan(low)+' – '+yuan(high):yuan(low)):'面议';
 return price+' / '+rows[0].unit+(fees.length>0&&fees.length<rows.length?' · 含面议档':'');
}
function TierEditor({item,list,update}:{item:Service;list:Service[];update:(list:Service[])=>void}){
 const rows=siblings(list,item);
 const multi=rows.length>1;
 const others=rows.slice(1);
 function change(row:Service,patch:Service){
  const next=list.map(s=>s.id===row.id?patch:s);
  const parent=next.find(s=>s.id===item.id)!;
  update(next.map(s=>s.parentId===item.id?{...s,group:parent.group,unit:parent.unit,name:tierTitle(parent.name,s.tier||'')}:s));
 }
 function add(){
  const parent={...item,tier:item.tier??'基础档'};
  let position=rows.length+1;
  let tier=['','基础档','进阶档','高配档'][position]||('第'+position+'档');
  while(rows.some(s=>s.tier===tier))tier='第'+(++position)+'档';
  const next={...item,id:'tier-'+uuid(),parentId:item.id,tier,name:tierTitle(item.name,tier)};
  update([...list.map(s=>s.id===item.id?parent:s),next]);
 }
 function remove(row:Service){
  if(!window.confirm('移除「'+(row.tier||'未命名档位')+'」？已发出的委托会保留原报价。'))return;
  const keep=rows.filter(s=>s.id!==row.id);
  const promoted=keep[0];
  const root={...item,priceCents:promoted.priceCents,scope:promoted.scope,tier:keep.length===1?undefined:promoted.tier};
  update(list.filter(s=>s.id!==row.id||s.id===item.id).filter(s=>!(s.id===promoted.id&&promoted.id!==item.id)).map(s=>s.id===item.id?root:s));
 }
 return <div className="op-variants-edit">
  {rows.map((row,index)=><div className={multi?'op-variant-edit':''} key={row.id+'-'+(index===0?item.id:'')}>
    {multi&&<div className="op-variant-line">
      <label><span>档位 {index+1}</span><input maxLength={16} value={row.tier??''} aria-label={item.name+'档位'+(index+1)+'名称'} placeholder="例如 标准档" onChange={e=>change(row,{...row,tier:e.currentTarget.value})}/></label>
      <button type="button" className="op-btn op-icon" aria-label={'移除档位'+(index+1)} onClick={()=>remove(row)}><Trash2/></button></div>}
    <Price value={row} apply={next=>change(row,next)} catalog={prices.get(item.id)}/>
   </div>)}
   <div className="op-line op-add-level">
    <button type="button" className="op-btn" disabled={list.length>=300} onClick={add}><Plus/>添加报价档位</button>
    <small>{!others.length?'想按制作规模分档？可分别设价和交付范围。':'第一档用于组合试算。可为不同档位分别修改交付说明。'}</small>
   </div>
 </div>
}
function BuyingOptions({rows,basket,canOrder,set}:{rows:Service[];basket?:Record<string,number>;canOrder:boolean;set:(s:Service,n:number)=>void}){
 const [open,toggle]=useState(false);
 const s=rows[0];
 const expanded=rows.length===1||open;
 const active=rows.filter(r=>quantity(basket,r.id)>0);
 return <div className="op-choice">
   {rows.length>1&&<button type="button" className="op-variant-head" aria-expanded={open} onClick={()=>toggle(!open)}>
     <span><b>{s.name}</b><small>{active.length?'已选 '+active.map(r=>r.tier+' × '+quantity(basket,r.id)).join('、'):rows.length+' 个档位 · '+(open?'收起明细':'查看价格与交付范围')}</small></span>
     <strong>{rateRange(rows)}</strong><ChevronDown/>
    </button>}
   {expanded&&rows.map(row=>{
    const n=quantity(basket,row.id),name=serviceTitle(row);
    return <div key={row.id} className={'op-service'+(n?' is-on':'')}>
     <label className="op-pick">{canOrder&&<input type="checkbox" checked={!!n} onChange={()=>set(row,n?0:1)}/>}<span><b>{row.tier||row.name}</b><small>{row.scope}</small></span><strong>{rate(row)}</strong></label>
     {!!n&&<div className="op-qty"><button aria-label={'减少'+name} type="button" onClick={()=>set(row,n-1)}><Minus/></button><input aria-label={name+'数量'} type="number" min={1} max={9999} value={n} onFocus={e=>e.currentTarget.select()} onChange={e=>{if(e.currentTarget.value)set(row,Math.max(1,Number(e.currentTarget.value)))}}/><button aria-label={'增加'+name} type="button" onClick={()=>set(row,n+1)}><Plus/></button></div>}
    </div>
   })}
  </div>
}
function ServiceEditor({list,update}:{list:Service[];update:(rows:Service[])=>void}){
 const [q,setQ]=useState(''),[group,setGroup]=useState(list.length?'选中':groups[0]);
 const mains=rootServices(list);
 const selected=new Map(mains.map(i=>[i.id,i]));
 const visible=group==='选中'&&!q?mains:menu.filter(t=>q?matches(q,t.group,t.name,t.scope):t.group===group).map(t=>selected.get(t.id)||{id:t.id,name:t.name,group:t.group,unit:t.unit,scope:t.scope,priceCents:t.base*100});
 function add(){
  const id='custom-'+uuid().slice(0,12);
  update([{id,name:'',group:'自定义服务',scope:'',unit:'天',priceCents:0},...list]);setGroup('选中');setQ('');
 }
 return <div className="op-catalog">
  <div className="op-line"><Find value={q} change={setQ} placeholder="搜服务，例如跟组、快剪、灯光"/><button className="op-btn" type="button" onClick={add}><Plus/>自定义服务</button></div>
  <small>勾选即采用参考价，可滑动或输入改价。部分项目为估算，报价前请核对时长、设备、税费和差旅。</small>
  <BundleChooser list={list} update={update} after={()=>{setGroup('选中');setQ('')}}/>
  <datalist id="op-units">{['天','小时','条','项目','场','套','版','月'].map(x=><option key={x} value={x}/>)}</datalist>
  <div className="op-menu-grid">
   <div className="op-groups">{['选中',...groups].map(g=><button type="button" key={g} aria-pressed={!q&&group===g} onClick={()=>{setGroup(g);setQ('')}}>{g==='选中'?'已选服务':g}<span>{g==='选中'?mains.length:mains.filter(s=>s.group===g).length||''}</span></button>)}</div>
   <div className="op-options">
    {visible.length===0&&<Empty title={q?'没有找到对应服务':'先从分类里勾选你能交付的服务'}><button type="button" className="op-btn" onClick={add}><Plus/>新建一项服务</button></Empty>}
    {visible.map(item=>{
     const checked=selected.has(item.id);
     return <div key={item.id} className={'op-option'+(checked?' is-on':'')}>
      <label className="op-pick"><input type="checkbox" checked={checked} onChange={()=>{if(!checked)return update([...list,item]);if(!item.tier||confirm('移除这项服务及所有报价档位？'))update(list.filter(s=>s.id!==item.id&&s.parentId!==item.id))}}/>
       <span><b>{item.name||'新服务'}</b><small>{item.scope}</small></span><strong>{rateRange(siblings(list,item))}</strong>
      </label>
      {checked&&<TierEditor item={item} list={list} update={update}/>}
     </div>
    })}
   </div>
  </div>
 </div>
}
function EditProfile({original,request,busy,close,records}:{original:Profile;records:any[];request:Request;busy:boolean;close:()=>void}){
 const [p,set]=useState<Profile>(()=>({...original,accent:original.accent||tones[0]})),[tab,page]=useState<'services'|'about'|'preview'>('services'),[error,fail]=useState('');
 const [picking,openDrive]=useState(false);
 const mod=(change:Partial<Profile>)=>set(prev=>({...prev,...change}));
 const portfolio=(i:number,change:Partial<Work>)=>set(prev=>({...prev,portfolio:prev.portfolio.map((item,j)=>j===i?{...item,...change}:item)}));
 function cancel(){if(JSON.stringify(p)===JSON.stringify({...original,accent:original.accent||tones[0]})||confirm('放弃尚未发布的更改？'))close()}
 const issues=()=>{
  if(!p.name.trim())return '请在形象与作品中填写公开名称。';
  const issue=tierError(p.services);if(issue)return issue;
  if(p.services.length>300)return '服务和报价档位总数不能超过 300。';
  if(p.services.some(s=>!s.name.trim()||!s.scope.trim()||!s.unit.trim()||s.priceCents<0||!Number.isSafeInteger(s.priceCents)))return '请补齐服务名称、单位、范围和有效报价。';
  if(p.portfolio.some(w=>!w.title.trim()||!httpsValid(w.url.trim())))return '请为每项作品填写标题和 HTTPS 链接，或移除未完成的作品。';
  return '';
 };
 async function save(){
  if(issues()){fail(issues());return}
  try{
   const {code,...fields}=p;
   await request('profile',fields,'主页已更新');close()
  }catch(e){fail(errorText(e))}
 }
 return <Sheet title="编辑能力主页" close={cancel} wide busy={busy}>
  {picking&&<DrivePicker records={records} accept="image,video" shareDays={365} onClose={()=>openDrive(false)} onPick={file=>{
    if(!file.shareUrl)return;
    mod({portfolio:[...p.portfolio,{title:file.name.replace(/\.[^.]+$/,'').slice(0,80),url:file.shareUrl,fileId:file.id}]});
    openDrive(false);
  }}/>}
  <div className="op-editor-tabs">{([['services','服务报价'],['about','形象与作品'],['preview','预览主页']] as const).map(([id,label])=><button type="button" key={id} aria-pressed={tab===id} onClick={()=>page(id)}>{label}</button>)}</div>
  <div className="op-scroll" key={tab}>
   {tab==='services'?<ServiceEditor list={p.services} update={services=>mod({services})}/>:tab==='preview'?<ProfileCard p={p} />:<div className="op-form">
    <div className="op-line op-leading"><Photo avatar photo={p.avatar} onChange={avatar=>mod({avatar})}/><div><h3>主页配色</h3><div className="op-swatches">{tones.map(t=><button type="button" key={t} style={{background:t}} aria-label={'主题 '+t} aria-pressed={t===p.accent} onClick={()=>mod({accent:t})}>{t===p.accent&&<Check/>}</button>)}</div></div></div>
    <div className="op-grid-2">
     <label className="op-field"><span>公开名称</span><input maxLength={50} value={p.name} onChange={e=>mod({name:e.currentTarget.value})}/></label>
     <label className="op-field"><span>常驻城市</span><input maxLength={40} value={p.city} placeholder="上海 / 杭州" onChange={e=>mod({city:e.currentTarget.value})}/></label>
    </div>
    <label className="op-field"><span>一句话介绍</span><input maxLength={80} value={p.headline} placeholder="广告导演 · 擅长真实人物与品牌纪录片" onChange={e=>mod({headline:e.currentTarget.value})}/></label>
    <label className="ops-check ops-privacy"><input type="checkbox" checked={!!p.shareBusy} onChange={e=>mod({shareBusy:e.currentTarget.checked})}/><span>允许柏应伙伴查看我的忙碌日期<small>仅显示未来 180 天有安排的日期。项目名、内容、客户和具体时间保持私密。取消勾选并发布可停止共享。</small></span></label>
    <label className="op-field"><span>公开联系方式 · 选填</span><input maxLength={100} value={p.contact||''} placeholder="邮箱或工作微信，保存后所有成员可见" onChange={e=>mod({contact:e.target.value})}/></label>
    <label className="op-field"><span>关于我</span><textarea maxLength={800} rows={3} value={p.bio} placeholder="合作经验、风格、服务地区或最近的档期" onChange={e=>mod({bio:e.currentTarget.value})}/></label>
    <div className="op-line op-leading"><h3>代表作品</h3>
      <button type="button" className="op-btn" disabled={p.portfolio.length>=10} onClick={()=>openDrive(true)}><Folder/>从云盘选作品</button>
      <button type="button" className="op-btn" disabled={p.portfolio.length>=10} onClick={()=>mod({portfolio:[...p.portfolio,{title:'',url:''}]})}><Plus/>添加作品</button></div>
    <small>前三项可添加横版封面。云盘作品生成 365 天链接，持链接者可访问，可在云盘撤销。仅发布有展示权的作品。</small>
    {p.portfolio.map((w,i)=><div className="op-work-editor" key={i}>
     {i<3?<Photo photo={w.cover} onChange={cover=>portfolio(i,{cover})}/>:<span>案例 {i+1}</span>}
     <div className="op-form"><input placeholder="作品名" aria-label="作品名" value={w.title} maxLength={80} onChange={e=>portfolio(i,{title:e.currentTarget.value})}/><input placeholder="https://…" aria-label="作品链接" type="url" maxLength={600} value={w.url} onChange={e=>portfolio(i,{url:e.currentTarget.value,fileId:undefined})}/>{w.fileId&&<small>云盘作品 · 可在门户编辑器复用{localShare(w.url)?' · 本机链接仅限同机测试':''}</small>}</div>
     <button type="button" className="op-btn op-icon" aria-label="移除案例" onClick={()=>mod({portfolio:p.portfolio.filter((_,j)=>j!==i)})}><Trash2/></button>
    </div>)}
   </div>}
  </div>
  <Alert message={error}/>
  <div className="op-sheet-foot">
    <label className="op-line op-check"><input type="checkbox" checked={p.available} onChange={e=>mod({available:e.currentTarget.checked})}/>接受新委托</label>
    <small>{rootServices(p.services).length} 项服务 · {p.services.length} 个报价 · 仅网络成员可见</small>
    <button className="op-btn op-positive" type="button" onClick={save} disabled={busy}>{busy?'发布中…':'发布主页'}</button>
  </div>
 </Sheet>
}

function ProfileCard({p,edit,basket,setBasket,checkout,onWebsite}:{p:Profile;onWebsite?:()=>void;edit?:()=>void;basket?:Record<string,number>;setBasket?:(m:Record<string,number>)=>void;checkout?:()=>void}){
 const [q,search]=useState('');
 const mains=rootServices(p.services);
 const services=mains.filter(s=>siblings(p.services,s).some(r=>matches(q,r.group,r.name,r.scope,r.tier||'')));
 const cats=[...new Set(services.map(s=>s.group))];
 const canOrder=Boolean(p.available&&basket&&setBasket);
 const picks=p.services.filter(s=>quantity(basket,s.id));
 const sum=picks.reduce((a,s)=>a+quantity(basket,s.id)*s.priceCents,0);
 const set=(s:Service,n:number)=>{
  if(!setBasket)return;
  const next={...basket};
  if(n>0)for(const v of p.services){
   if((v.parentId||v.id)===(s.parentId||s.id)&&v.id!==s.id&&quantity(basket,v.id)){
    n=quantity(basket,v.id);delete next[v.id];
   }
  }
  next[s.id]=Math.max(0,Math.min(9999,Math.trunc(n)));
  setBasket(next);
 };
 return <div className="op-page" style={{'--op-ink':msgColor(p.accent||'')} as CSSProperties}>
   <div className="op-mast">
    <div className="op-identity"><Avatar person={p}/><div><div className="op-line op-leading"><h2>{p.name}</h2><span className="op-light-tag">{p.available?'可接洽':'暂停接单'}</span></div><p>{p.headline||[...new Set(p.services.map(s=>s.group))].slice(0,4).join(' · ')}</p></div></div>
    <div className="op-line op-leading"><b>柏应号 {p.code}</b><Clip label="复制名片" text={[p.name,p.headline,p.city,mains.slice(0,4).map(s=>s.name).join(' / '),'柏应号 '+p.code].filter(Boolean).join(' · ')}/>{p.city&&<span className="op-with-icon"><MapPin/>{p.city}</span>}{edit&&<button type="button" className="op-btn op-paper" onClick={edit}><Pencil/>编辑主页</button>}{onWebsite&&<button type="button" className="op-btn op-paper" onClick={onWebsite}><ArrowUpRight/>制作门户网站</button>}</div>
    {(p.identityType||p.contact)&&<div className="op-line op-leading">{p.identityType&&<span className="op-light-tag">{p.identityType==='personal'?'个人':'企业 / 组织'} · 资料已审</span>}{p.contact&&<span>联系　{p.contact}</span>}</div>}
    {p.bio&&<p className="op-bio">{p.bio}</p>}
   </div>
   <PartnerAvailability card={p}/>
   {p.portfolio.length>0&&<div className="op-portfolio">{p.portfolio.map((item,i)=><button type="button" key={i} onClick={()=>external(item.url)}>
     {item.cover?<img src={item.cover} alt=""/>:<div className="op-photo-standin"><span>{String(i+1).padStart(2,'0')}</span><Camera/></div>}
     <b>{item.title}<ArrowUpRight/></b></button>)}</div>}
   <div className="op-line"><h3>{canOrder?'选择要委托的服务':'服务与报价'} <small>共 {mains.length} 项</small></h3>{p.services.length>6&&<Find placeholder="搜服务或分类" value={q} change={search}/>}</div>
   {basket&&!p.available&&<p className="op-note">该工作室暂停接单，暂不能发起委托。</p>}
   {!services.length&&<Empty title={q?'没有匹配的服务':'还没有发布服务'}>{edit?<button type="button" className="op-btn op-positive" onClick={edit}><Plus/>添加我的第一项服务</button>:<p>发布后即可按服务和数量发起合作。</p>}</Empty>}
   {canOrder&&basket&&setBasket&&<BundlePicker services={p.services} basket={basket} setBasket={setBasket}/>}
   {cats.map(g=><section key={g} className="op-offering">
    <h4>{g}</h4>{services.filter(s=>s.group===g).map(s=>{
     return <BuyingOptions key={s.id} rows={siblings(p.services,s)} basket={basket} canOrder={canOrder} set={set}/>;
    })}
   </section>)}
   {canOrder&&p.services.length>0&&<div className="op-checkout"><div><small>已选 {picks.length} 项</small><b>{picks.some(s=>s.priceCents===0)?'含面议项，待确认':yuan(sum)}</b></div>
    <button type="button" onClick={checkout} className="op-btn op-positive" disabled={!picks.length||picks.length>40}>{picks.length>40?'单次最多 40 项':'填写委托'}<ArrowRight/></button></div>}
 </div>
}
function Schedule({timeline}:{timeline:Timeline}){
 const {stage,tasks,milestones}=timeline;
 const finished=tasks.filter((t:{done:boolean})=>t.done).length;
 const span=(a:string,b:string)=>a&&b&&a!==b?a+' 至 '+b:a||b||'待排期';
 return <div className="op-schedule">
  <div className="op-line">
   <b>{stage}</b><small>{tasks.length?'制作节点完成 '+finished+' / '+tasks.length:'暂无制作排期'}</small>
  </div>
  {!!tasks.length&&<progress max={tasks.length} value={finished} aria-label="制作进度"/>}
  {Object.entries(productionPhases).map(([phase,label])=>{
    const rows=tasks.filter((t:{phase:string})=>t.phase===phase);
    if(!rows.length)return null;
    const dates=rows.flatMap((t:{start:string;end:string})=>[t.start,t.end]).filter(Boolean).sort();
    const count=rows.filter((t:{done:boolean})=>t.done).length;
    return <details key={phase}>
      <summary><span>{label}</span><small>{span(dates[0],dates.at(-1))}</small><b>{count}/{rows.length}</b></summary>
      {rows.map((t:{start:string;end:string;done:boolean;actual?:string},i:number)=><div className="op-line" key={i}>
        <small>{label} {i+1}　{span(t.start,t.end)}</small><small>{t.done?(t.actual||'')+' 已完成':'待完成'}</small>
      </div>)}
    </details>
  })}
  {!!Object.keys(milestones).length&&<div className="op-tags">{Object.entries(milestoneLabels).map(([key,name])=>{
    const date=(milestones as Record<string,string>)[key];
    return date?<span key={key}>{name} {date}</span>:null;
  })}</div>}
 </div>
}
const blankShare=():Shared=>({name:'',brief:'',files:[],fields:[],timelineVisible:true,useName:false});
function Materials({items,remove}:{items:Material[];remove?:(i:number)=>void}){
 return <>{items.map((f,i)=>{
  const expired=Date.parse(f.expiresAt)<=Date.now();
  return <div className="op-line op-material" key={f.url+i}>
    <button type="button" disabled={expired} className="op-btn op-plain" onClick={()=>external(f.url)}>{f.name}<ExternalLink/></button>
    <small>{expired?'已过期':when(f.expiresAt)+' 前有效'}{localShare(f.url)?' · 仅限同机测试':''}</small>
    {remove&&<button type="button" className="op-btn op-icon" aria-label={'移除 '+f.name} onClick={()=>remove(i)}><X/></button>}
  </div>
 })}</>
}
function ShareEditor({project,records,value,change,fallback,timeline}:{project:Project;records:any[];value:Shared;change:(v:Shared)=>void;fallback:string;timeline:Timeline}){
 const [picking,pick]=useState(false);
 const set=(fields:Partial<Shared>)=>change({...value,...fields});
 return <section className="op-share-box">
  <div className="op-line"><h3>对方看到的项目</h3><small>逐项选择，发送前核对</small></div>
  <DisclosurePicker project={project} records={records} value={value} set={set} fallback={fallback}/>
  <label className="op-field"><span>项目简介（可选）</span>
   <textarea rows={2} maxLength={800} value={value.brief} placeholder="方向、成片规格、协作范围与注意事项" onChange={e=>set({brief:e.currentTarget.value})}/>
  </label>
  {value.timelineVisible&&<Schedule timeline={timeline}/>}
  <small>内部任务标题、联系人、备注和未选资料不发送。请核对手写内容和文件。共享信息经柏应保存。</small>
  <Materials items={value.files} remove={i=>set({files:value.files.filter((_,j)=>j!==i)})}/>
  <button type="button" className="op-btn" disabled={value.files.length>=12} onClick={()=>pick(true)}><Folder/>从云盘添加资料 · {value.files.length}/12</button>
  {!!value.files.length&&<small>持链接者可访问。移除资料不会撤销已有链接，请到云盘管理外链。</small>}
  {picking&&<DrivePicker records={records} projectId={project.id} shareDays={30} onClose={()=>pick(false)} onPick={file=>{
    if(file.shareUrl&&file.expiresAt)set({files:[...value.files,{name:file.name,url:file.shareUrl,expiresAt:file.expiresAt}]});
    pick(false);
  }}/>}
 </section>
}
function OrderLines({lines}:{lines:(Service&{qty:number})[]}){
 return <div className="op-lines">{lines.map(s=><div key={s.id} className="op-line"><div><b>{serviceTitle(s)}</b><small>{rate(s)} × {s.qty}</small></div><b>{s.priceCents?yuan(s.priceCents*s.qty):'面议'}</b></div>)}</div>
}
function Checkout({person,lines,projectId,projects,request,busy,close,done,records}:{records:any[];person:Profile;lines:(Service&{qty:number})[];projectId:string;projects:Project[];request:Request;busy:boolean;close:()=>void;done:(id:string)=>void}){
 const total=lines.reduce((a,s)=>a+s.priceCents*s.qty,0);
 const negotiated=lines.some(s=>!s.priceCents);
 const [project,setProject]=useState(projectId|| (projects.length===1?projects[0].id:''));
 const [shared,share]=useState<Shared>(blankShare);
 const days=Math.max(1,...lines.filter(s=>s.unit==='天').map(s=>s.qty));
 const [workStart,changeStart]=useState(dstr(1)),[workEnd,changeEnd]=useState(dstr(days));
 const local=projects.find(p=>p.id===project),timeline=publicTimeline(records,project);
 const [title,setTitle]=useState(lines.map(s=>serviceTitle(s)).join('、').slice(0,100));
 const [price,setPrice]=useState(negotiated?'':String(total/100));
 const [due,setDue]=useState(dstr(Math.max(days,7))),[pay,setPay]=useState(plusDays(due,7)),[terms,setTerms]=useState('按所选服务的交付说明执行，由委托方验收。额外工作须双方确认后开展。');
 const [error,fail]=useState('');
 const withId=useRequestId();
 function changeDue(v:string){setDue(v);if(pay===plusDays(due,7)||pay<v)setPay(plusDays(v,7))}
 function pickEnd(end:string){changeEnd(end);if(due<end)changeDue(end)}
 function pickStart(start:string){changeStart(start);if(start&&(start>workEnd||workEnd===plusDays(workStart,days-1)))pickEnd(plusDays(start,days-1))}
 async function send(){
  if(!local)return;
  try{
   const projectView=prepareView(shared,records,local,title,timeline,person.name);
   if(!projectView)return;
   const body=withId({projectId:project,projectView,workStart,workEnd,to:person.code,title,scope:terms,lines:lines.map(({id,qty})=>({id,qty})),due,payDue:pay,profileVersion:person.version,amountCents:cents(price)});
   const data=await request('order',body,'委托已发出，等待对方确认');
   done(data.me!.code+'-'+body.requestId);
  }catch(e){fail(errorText(e))}
 }
 return <Sheet title={'委托 '+person.name+' · '+person.code} close={close} busy={busy}>
  <form className="op-sheet-form" onSubmit={e=>{e.preventDefault();void send()}}>
   <div className="op-scroll op-form">
    <ProjectSelect projects={projects} id={project} update={id=>{setProject(id);share(blankShare())}}/>
    {!projects.length&&<p className="op-warn">请先在项目管理中建立本次项目，再发起委托。</p>}
    <OrderLines lines={lines}/><OrderEstimate lines={lines}/>
    <label className="op-field"><span>本次总价（元） <small>{negotiated?'含面议项，请填双方商定的总价':price&&cents(price)!==total?'已调整，服务原价合计 '+yuan(total):'按服务报价自动合计'}</small></span>
    <input type="number" step=".01" min="0.01" max="1000000000" required value={price} onChange={e=>setPrice(e.currentTarget.value)}/></label>
    <div className="op-grid-2"><DateField title="工作开始" min={dstr()} val={workStart} update={pickStart}/><DateField title="工作结束" min={workStart} val={workEnd} update={pickEnd}/></div>
    <PartnerAvailability card={person} from={workStart} to={workEnd}/>
    <div className="op-grid-2"><DateField title="最晚交付" min={workEnd||dstr()} val={due} update={changeDue}/><DateField title="付款到期" min={due} val={pay} update={setPay}/></div>
    <div className="op-chips">{[0,7,15,30].map(n=><button key={n} type="button" aria-pressed={pay===plusDays(due,n)} onClick={()=>setPay(plusDays(due,n))}>{n?'交付后 '+n+' 天':'交付日付'}</button>)}</div>
    <label className="op-field"><span>给伙伴的委托名称</span><input required maxLength={100} value={title} onChange={e=>setTitle(e.currentTarget.value)}/></label>
    <label className="op-field"><span>交付及验收约定</span><textarea required maxLength={1500} rows={4} value={terms} onChange={e=>setTerms(e.currentTarget.value)} placeholder="地点、时长、交付版本、授权范围、含税及差旅约定"/></label>
    {local&&timeline&&<ShareEditor project={local} records={records} value={shared} change={share} fallback={title} timeline={timeline}/>}
    <p className="op-note">本单服务、报价、工作日期、交付与付款约定始终对双方可见。项目财务只有明确勾选并确认的项目才会发送。</p>
   </div>
   <Alert message={error}/>
   <div className="op-sheet-foot"><button type="button" className="op-btn" disabled={busy} onClick={close}>返回选服务</button>
   <button type="submit" className="op-btn op-positive" disabled={busy||!project}>{busy?'发送中…':'发送委托 '+(price?yuan(cents(price)):'')}</button></div>
  </form>
 </Sheet>
}
function ActionForm({o,action,busy,request,close,records,state}:{state:State;records:any[];o:Order;action:string;busy:boolean;request:Request;close:()=>void}){
 const [picking,pick]=useState(false);
 const local=records.find(p=>p.kind==='project'&&p.id===o.projectId),timeline=publicTimeline(records,o.projectId);
 const [shared,share]=useState<Shared>(()=>{
  const v=o.projectView;
  if(!v)return blankShare();
  const useName=v.name===local?.name;
  return {allowCost:!!v.allowCost,name:useName||v.name===o.title?'':v.name,brief:v.brief,files:v.files,fields:detailsKeys.filter(k=>Object.hasOwn(v.details||{},k)),useName,timelineVisible:!!v.timeline};
 });
 const [workStart,changeStart]=useState(o.workStart||o.due),[workEnd,changeEnd]=useState(o.workEnd||o.due);
 const checking=action==='acceptChange'?o.change:o;
 const localCalendar=state.me?.code===o.to&&['accept','acceptChange','quote','propose'].includes(action);
 const checkStart=action==='propose'?workStart:checking?.workStart||checking?.due||o.due;
 const checkEnd=action==='propose'?workEnd:checking?.workEnd||checking?.due||o.due;
 const [note,setNote]=useState(''),[url,setUrl]=useState(''),[ref,setRef]=useState(''),[error,fail]=useState('');
 const [due,setDue]=useState(o.due),[pay,setPay]=useState(o.payDue);
 const [price,setPrice]=useState(String((action==='pay'?o.amountCents-o.paidCents:action==='propose'?0:o.amountCents)/100));
 const withId=useRequestId();
 const reasons:Record<string,string>={
  share:'共享更新不会改变本单的交付约定或费用。',unshare:'对方将看不到共享项目、排期与资料。已经发送的链接仍有效，请在云盘撤销。',
  accept:'接受后按本次委托及双方约定开始工作。',decline:'谢绝后本单结束。',cancel:'对方将无法再接受此委托。',withdrawQuote:'撤回后仍可接受原委托或再次报价。',
  quote:'调整整单价格，范围和日期沿用原约定。对方确认后即接单。',acceptQuote:'同意后按新报价开始合作。',rejectQuote:'对方可重新报价，原有费用不变。',
  propose:'调价填差额，减少请填负数，只改日期填 0。对方同意后生效。',acceptChange:'同意后立即调整费用和日期。',rejectChange:'拒绝后沿用上次约定。',approve:'请先核对文件及授权范围。通过后按约定形成应付款。',revise:'对方将按你的意见修改并重新交付。',deliver:'请从云盘选择交付文件，或填写已经开放给对方的审阅链接。',pay:'请在银行完成付款后录入，一笔凭证只登记一次。',receipt:'请核对银行流水。确认后此委托将标为已结清。'
 };
 const amount=action==='acceptQuote'?o.quote!.amountCents:action==='acceptChange'?o.amountCents+o.change!.deltaCents:action==='propose'?o.amountCents+cents(price):o.amountCents;
 async function send(){
  let view;
  if(action==='share'){
   try{view=prepareView(shared,records,local,o.title,timeline,o.toName);if(!view)return}catch(e){fail(errorText(e));return}
  }
  const fields=action==='share'?{projectView:view}:action==='pay'?{amountCents:cents(price),ref}:action==='quote'?{note,amountCents:cents(price)}:action==='propose'?{note,deltaCents:cents(price),workStart,workEnd,due,payDue:pay}:action==='deliver'?{url,note}:action==='revise'?{note}:{};
  try{await request('action',withId({id:o.id,version:o.version,action,...fields}),'已记录 · '+labels[action]);close()}catch(e){fail(errorText(e))}
 }
 return <Sheet title={labels[action]} busy={busy} close={close}>
  <form className="op-sheet-form" onSubmit={e=>{e.preventDefault();void send()}}>
   <div className="op-scroll op-form">
    <div className="op-block"><h3>{o.title}</h3><p>{o.fromName} → {o.toName}</p><b>{amount!==o.amountCents?'调整后总额 ':'委托总额 '}{yuan(amount)}</b></div>
    <p>{reasons[action]}</p>
    {localCalendar&&<MyAgenda records={records} orders={state.orders} me={o.to} personal={state.localPersonal||[]} start={checkStart} end={checkEnd} exclude={o.id}/>}
    {action==='share'&&local&&timeline&&<ShareEditor project={local} records={records} value={shared} change={share} fallback={o.title} timeline={timeline}/>}
    {action==='deliver'&&<>
      <button type="button" className="op-btn" onClick={()=>pick(true)}><Folder/>从云盘选择交付文件</button>
      {picking&&<DrivePicker records={records} projectId={o.projectId||undefined} shareDays={30} onPick={file=>{
        if(file.shareUrl){setUrl(file.shareUrl);setNote(file.name+' · 云盘链接有效至 '+when(file.expiresAt!))}
        pick(false);
      }} onClose={()=>pick(false)}/>}
      {localShare(url)&&<small>此链接仅限同机测试。跨设备交付请部署 HTTPS 工作台。</small>}
    </>}
    {action==='acceptChange'&&o.change&&<div className="op-note">{o.change.note}<br/>工作 {o.change.workStart||o.change.due} 至 {o.change.workEnd||o.change.due}<br/>交付 {o.change.due}　付款 {o.change.payDue}</div>}
    {['quote','propose','pay'].includes(action)&&<label className="op-field"><span>{action==='pay'?'本次实际付款（元）':action==='propose'?'本次增减额（元）':'我的整单报价（元）'}</span>
      <input type="number" step=".01" required min={action==='propose'?(1-o.amountCents)/100:0.01} max={action==='pay'?(o.amountCents-o.paidCents)/100:1000000000} value={price} onChange={e=>setPrice(e.currentTarget.value)}/></label>}
    {action==='pay'&&<label className="op-field"><span>凭证号 / 流水编号</span><input required maxLength={140} value={ref} onChange={e=>setRef(e.currentTarget.value)}/></label>}
    {action==='propose'&&<div className="op-grid-2">
     <DateField title="调整后工作开始" val={workStart} update={d=>{changeStart(d);if(d>workEnd)changeEnd(d)}}/>
     <DateField title="调整后工作结束" min={workStart} val={workEnd} update={changeEnd}/>
     <DateField title="调整后交付日" min={workEnd} val={due} update={setDue}/><DateField title="调整后付款日" min={due} val={pay} update={setPay}/></div>}
    {action==='deliver'&&<label className="op-field"><span>审阅链接</span><input type="url" required placeholder="https://…" maxLength={1200} value={url} onChange={e=>setUrl(e.currentTarget.value)}/></label>}
    {['propose','quote','deliver','revise'].includes(action)&&<label className="op-field"><span>{action==='propose'?'变更内容':action==='quote'?'报价说明':action==='deliver'?'版本说明（可选）':'修改意见'}</span><textarea required={action!=='deliver'} rows={3} maxLength={600} value={note} onChange={e=>setNote(e.currentTarget.value)}/></label>}
   </div>
   <Alert message={error}/>
   <div className="op-sheet-foot"><button type="button" className="op-btn" disabled={busy} onClick={close}>返回</button><button type="submit" className="op-btn op-positive" disabled={busy}>{busy?'提交中…':'确认 · '+labels[action]}</button></div>
  </form>
 </Sheet>
}

function Job({o,me,projects,request,busy,back,onBook,records,state}:{state:State;records:any[];o:Order;me:Profile;projects:Project[];request:Request;busy:boolean;back:()=>void;onBook?:Props['onBook']}){
 const inb=o.to===me.code,view=o.projectView;
 const editable=!inb&&canSync(o.status)&&projects.some(p=>p.id===o.projectId);
 const partnerCode=inb?o.from:o.to;
 const partnerName=inb?o.fromName:o.toName;
 const [action,choose]=useState(''),[error,setError]=useState('');
 const [project,bind]=useState(o.projectId||'');
 const reviewCost=availableActions(o,me.code)[0]==='costApprove';
 const actions=availableActions(o,me.code).filter(a=>a!=='costApprove'&&a!=='costReject');
 const costRequestId=useRequestId();
 const canBook=['approved','paid','settled'].includes(o.status);
 const latest=[...o.events].reverse();
 async function save(){
  try{await request('bind',{id:o.id,projectId:project},'已更新本地项目关联');setError('')}catch(e){setError(errorText(e))}
 }
 return <div className="op-page">
  <button type="button" className="op-btn op-plain" onClick={back}><ArrowLeft/>全部协作单</button>
  <div className="op-panel op-page">
   <div className="op-line"><div><small>{inb?'收到委托':'发出委托'} · {partnerName} {partnerCode}</small><h2>{o.title}</h2></div><span className="op-badge">{status(o)}</span></div>
   <div className="op-summary">
    <div><small>委托总额</small><b>{yuan(o.amountCents)}</b></div>
    <div><small>交付日</small><b>{o.due}</b></div>
    <div><small>付款日</small><b>{o.payDue}</b></div>
    <div><small>{o.status==='settled'?'确认到账':'已登记付款'}</small><b>{yuan(o.paidCents)}</b></div>
   </div>
   <div className="op-line op-leading"><CalendarDays/><b>工作档期</b> {o.workStart||o.due}{o.workEnd&&o.workEnd!==o.workStart?' 至 '+o.workEnd:''}{!o.workStart&&<small>旧单按交付日提醒</small>}</div>
   {inb&&o.status==='invited'&&<MyAgenda records={records} orders={state.orders} me={me.code} personal={state.localPersonal||[]} start={o.workStart||o.due} end={o.workEnd||o.due} exclude={o.id}/>}
   {o.quote&&<div className="op-note"><b>新报价 {yuan(o.quote.amountCents)}</b><p>{o.quote.note}</p></div>}
   {o.change&&<div className="op-note"><b>{o.change.by===me.code?'我的变更申请':'对方申请变更'} · {o.change.deltaCents>0?'+':''}{yuan(o.change.deltaCents)}　调整为 {yuan(o.amountCents+o.change.deltaCents)}</b><p>{o.change.note}</p><p>工作 {o.change.workStart||o.change.due} 至 {o.change.workEnd||o.change.due}　新交付日 {o.change.due}　新付款日 {o.change.payDue}</p></div>}
   {o.status==='revision'&&<div className="op-note">{latest.find(ev=>ev.action==='revise')?.note}</div>}
   {o.deliveries.length>0&&<div className="op-page op-tight"><h3>版本与交付</h3>{o.deliveries.map((v,i)=><div className="op-line" key={i}><div><b>V{i+1} · {v.note||'审阅文件'}</b><small>{when(v.at)} · {new URL(v.url).hostname}</small></div><button type="button" className="op-btn" onClick={()=>external(v.url)}>查看版本 <ExternalLink/></button></div>)}</div>}
   {(!!actions.length||!!(canBook&&onBook))&&<div className="op-line op-leading">{actions.map((a,i)=><button key={a} type="button" className={'op-btn '+(!i&&!reviewCost&&pending(o,me.code)?'op-positive':'')} onClick={()=>choose(a)}>{labels[a]}</button>)}{canBook&&onBook&&<button type="button" className="op-btn" onClick={()=>onBook({...o,incoming:inb,partnerCode,partnerName})}><BookOpen/>前往记账</button>}</div>}
   {canBook&&<small>未登记付款 {yuan(o.amountCents-o.paidCents)} · 实际到账以银行流水为准，协作记录不自动计入账本。</small>}
  </div>
  {!['invited','declined','cancelled'].includes(o.status)&&<FinanceHighlight bookId={o.id}/>}
  {o.pendingCost&&<section className="pp-panel op-cost-review" aria-label="制作成本报价">
   <CostCard order={o} quote={o.pendingCost} review={reviewCost} busy={busy} pending send={async(route,fields,message)=>{
    setError('');
    try{await request(route,costRequestId({id:o.id,version:o.version,...fields}),message);return true}
    catch(e){setError(errorText(e));return false}
   }}/>
   {o.change&&<small>请先处理协作单变更，再核对制作成本。</small>}
   {!inb&&error&&<Alert message={error}/>}
  </section>}
  {(view||editable)&&<section className="op-panel op-shared-project">
   <div className="op-line">
    <h3>{inb?'委托方项目':'共享项目'}{view?' · '+view.name:''}</h3>
    <div className="op-line op-leading">
     {editable&&<button type="button" className="op-btn" onClick={()=>choose('share')} disabled={busy}><Pencil/>{view?'更新共享项目':'设置共享项目'}</button>}
     {view&&!inb&&<button type="button" className="op-btn op-plain" onClick={()=>choose('unshare')} disabled={busy}>停止共享</button>}
    </div>
   </div>
   {view?<div className="op-shared-grid">
    <div className="op-page op-tight">
     <small>{canSync(o.status)?'最新同步':'最终记录'} · {when(view.updatedAt)}</small>
     <p className="op-bio">{view.brief||o.scope}</p><DetailList details={view.details}/>
     {!!view.files.length&&<><h4>项目资料 · {view.files.length}</h4><Materials items={view.files}/></>}
     <small>制作进度由委托方维护。本单的费用和交付日以双方约定为准。</small>
    </div>
    {view.timeline?<Schedule timeline={view.timeline}/>:<small>未共享制作排期</small>}
   </div>:<small>当前未共享项目。核对要展示的内容后，对方可看到项目简介与制作进度。</small>}
  </section>}
  <div className="op-columns">
   <div className="op-panel op-page">
    <h3>委托内容</h3>
    <p className="op-bio">{o.scope}</p>
    {o.lines.map(s=><div className="op-item" key={s.id}><div className="op-line"><b>{serviceTitle(s)}</b><strong>{rate(s)} × {s.qty}</strong></div><p>{s.scope}</p></div>)}
    <small>以上为发单时的服务快照。调价和增项以双方确认后的总额为准。</small>
    {inb?<><ProjectSelect projects={projects} id={project} update={bind} optional/>{project!==(o.projectId||'')&&<button type="button" className="op-btn op-binding-draft" onClick={save} disabled={busy}>保存关联</button>}<Alert message={error}/></>:<p>本地项目 · {projects.find(p=>p.id===o.projectId)?.name||'项目不可用'}</p>}
   </div>
   <div className="op-panel op-page">
    {o.payments.length>0&&<><h3>付款记录</h3>{o.payments.map(t=><div key={t.ref} className="op-line"><div><b>{t.ref}</b><small>{when(t.at)}</small></div><b>{yuan(t.amountCents)}</b></div>)}</>}
    <div className="op-line"><h3>协作记录</h3><Clip text={o.id} label="复制单号"/></div>
    <div className="op-timeline">{latest.map((t,i)=><div key={i}><b>{t.by===me.code?'我':partnerName} · {labels[t.action]||'更新委托'}</b><p>{t.note}</p><small>{when(t.at)} · {t.by} · V{t.version}</small></div>)}</div>
   </div>
  </div>
  {action&&<ActionForm state={state} records={records} action={action} busy={busy} o={o} request={request} close={()=>choose('')}/>}
 </div>
}
type RecoveryMode='restore'|'replace'|'forget';
const recoveryTitles={restore:'恢复原号',replace:'更换连接',forget:'仅断开本地连接'};
function RecoverySheet({mode,info,invite,workspaceName,busy,request,close}:{
 mode:RecoveryMode;info:Connection;invite:string;workspaceName:string;busy:boolean;request:Request;close:()=>void;
}){
 const [ticket,fill]=useState(invite),[name,rename]=useState(workspaceName.slice(0,50)),[checked,check]=useState(false),[error,fail]=useState('');
 const restore=mode==='restore',forget=mode==='forget';
 let origin='';try{origin=new URL(ticket.trim()).origin}catch{}
 const changedPort=restore&&sameHubHost(info.origin,origin);
 const mismatch=restore&&!!origin&&origin!==info.origin&&!changedPort;
 const canSubmit=forget?checked:ticket.trim()&&!mismatch&&(restore||(checked&&name.trim()));
 const submit=async()=>{
  if(!canSubmit||busy)return;
  fail('');
  try{
   await request(mode,{confirm:true,revision:info.revision,...(forget?{}:{invitation:ticket.trim()}),...(mode==='replace'?{name:name.trim()}:{})},
    restore?'已恢复柏应号 '+info.code+'，请核对企业服务授权':forget?'已断开本地连接，原柏应号已保留':'已更换连接，请核对柏应号和服务授权');
   close();
  }catch(e){fail(errorText(e))}
 };
 return <Sheet title={recoveryTitles[mode]} busy={busy} close={close}>
  <form className="op-sheet-form" onSubmit={e=>{e.preventDefault();void submit()}}>
   <div className="op-scroll op-form">
    <div className="op-recovery-id"><strong>柏应号 {info.code}</strong><small>{info.origin}</small></div>
    {restore?<p>请在运营中台的「工作室」找到这个号码，点「恢复原号」生成恢复邀请。粘贴后会核对原号，保留历史协作单和项目关联。</p>:
     <p>{forget?'本工作台将移除接入凭据，停止同步。重连原号需要中台解除旧设备并生成恢复邀请。':'新邀请验证成功后才切换。换号或换中台后，原号的协作历史和项目关联不会转到新号。'}</p>}
    {!forget&&<>
     <label className="op-field"><span>{restore?'恢复邀请':'新邀请链接'}</span>
      <input type="password" required autoComplete="off" maxLength={600} placeholder={restore?'粘贴原号的完整恢复邀请':'粘贴新连接的完整邀请'} value={ticket} disabled={busy} onChange={e=>{fill(e.currentTarget.value);fail('');check(false)}}/>
     </label>
     {changedPort&&<small>邀请端口已变更。确认时将先向原入口核对，核对成功后再接回原号。</small>}
     {mismatch?<span role="alert" className="op-warn">邀请地址和原中台不同。请核对恢复邀请。</span>:origin&&<small>请核对邀请来源　{origin}</small>}
     {restore?<small>原来的加入链接不能重复使用。恢复后，请核对排期共享、豆包与企查查授权。</small>:
      <label className="op-field"><span>我的公开名称</span><input required maxLength={50} value={name} disabled={busy} onChange={e=>rename(e.currentTarget.value)}/></label>}
    </>}
    {!restore&&<>
     <p className="op-note">客户、项目和账本都保留。此操作不会撤销原中台的授权或已发出的共享链接。</p>
     <label className="op-line op-leading"><input type="checkbox" checked={checked} disabled={busy} onChange={e=>check(e.currentTarget.checked)}/>{forget?'我已核对原号，确认只断开本地连接':'我已核对邀请，确认更换连接'}</label>
    </>}
   </div>
   <Alert message={error}/>
   <div className="op-sheet-foot">
    <button type="button" className="op-btn" onClick={close} disabled={busy}>取消</button>
    <button type="submit" className={'op-btn '+(forget?'op-remove':'op-positive')} disabled={busy||!canSubmit}>{busy?'正在处理…':restore?'确认恢复原号':forget?'确认断开':'确认更换'}</button>
   </div>
  </form>
 </Sheet>
}
function RecoveryPanel({info,reason,detail,busy,retry,open}:{
 info:Connection;reason:'offline'|'revoked'|'detached';detail:string;busy:boolean;retry:()=>void;open:(mode:RecoveryMode)=>void;
}){
 const offline=reason==='offline';
 const problem=detail.match(/\[OPC-(HTTP-\d{3}|SIGNATURE|TLS|DNS|TIMEOUT|RESPONSE)\]/)?.[1]||'OFFLINE';
 const [observed]=useState(()=>new Date().toISOString());
 return <section className="op-recovery" aria-label="连接管理">
  <div className="op-recovery-copy">
   <div className="op-with-icon">{offline?<Unplug/>:<ShieldCheck/>}{offline?'连接中断':reason==='revoked'?'中台已解除接入':'本地已断开'}</div>
   <h2>{offline?'暂时连不上协作网络':'接回原来的柏应号'}</h2>
   <p>{offline?'网络恢复后，直接重新连接即可。中台已解除接入时，请用恢复邀请接回原号。':'使用原中台的恢复邀请，继续查看历史协作单。无需新领号码。'}</p>
   {detail&&!detail.includes('暂时无法连接协作网络')&&<p className="op-warn" role="alert">{detail}</p>}
   <div className="op-line op-leading">
    {offline&&<button className="op-btn op-positive" type="button" disabled={busy} onClick={retry}><RefreshCw/>重新连接</button>}
    <button className={'op-btn'+(offline?'':' op-positive')} type="button" disabled={busy} onClick={()=>open('restore')}><ShieldCheck/>恢复原号</button>
    <button className="op-btn op-plain" type="button" disabled={busy} onClick={()=>open('replace')}><ArrowRightLeft/>更换连接</button>
   </div>
  </div>
  <div className="op-recovery-id">
   <small>原柏应号</small><strong>{info.code}</strong><small>{info.origin}</small>
   {offline&&<Clip label="复制连接诊断" text={['柏应工作台 · 协作网络',observed,info.origin+'/v1/state','OPC-'+problem].join('\n')}/>}
   {offline&&<button className="op-btn op-plain" type="button" disabled={busy} onClick={()=>open('forget')}>仅断开本地连接</button>}
  </div>
 </section>
}
function Join({invite,request,busy,workspaceName}:{invite:string;request:Request;busy:boolean;workspaceName:string}){
 const [ticket,setTicket]=useState(invite),[name,setName]=useState(workspaceName.slice(0,50)),[error,fail]=useState('');
 let origin='';try{origin=new URL(ticket).origin}catch{}
 return <Enrollment invited={!!invite} workspace={workspaceName} activate={async()=>{await request('enroll',{action:'activate',platform:'web'},'已加入柏应，请完善能力主页')}}>
  <form className="op-form" onSubmit={async e=>{e.preventDefault();try{await request('join',{invitation:ticket.trim(),name:name.trim()},'已加入柏应，请完善能力主页')}catch(e){fail(errorText(e))}}}>
   <h3>加入协作网络</h3>
   <label className="op-field"><span>邀请链接</span><input required type="password" autoComplete="off" maxLength={600} value={ticket} placeholder="粘贴运营方发来的完整邀请" onChange={e=>setTicket(e.currentTarget.value)}/></label>
   {origin&&<small>即将连接至 {origin}，请核对邀请来源。</small>}
   <label className="op-field"><span>我的公开名称</span><input required maxLength={50} value={name} placeholder="例如北双工作室" onChange={e=>setName(e.currentTarget.value)}/></label>
   <small>成员可看到你的名称和柏应号。客户、账本、其他项目保留在自己的工作台。</small>
   <Alert message={error}/>
   <button className="op-btn op-positive" disabled={busy||!ticket.trim()||!name.trim()}>{busy?'正在连接…':'确认加入'}<ArrowRight/></button>
   <small>仅需连接一次，无需另设柏应密码。</small>
  </form>
 </Enrollment>
}
const closedJob=(o:Order)=>['declined','settled','cancelled'].includes(o.status);
function watchDate(o:Order){
 if(closedJob(o))return null;
 if(o.status==='approved')return {label:'付款',date:o.payDue};
 if(o.status==='paid')return {label:'登记付款',date:o.payments.at(-1)?.at?.slice(0,10)||o.payDue};
 if(o.status==='delivered')return {label:'提交交付',date:o.deliveries.at(-1)?.at?.slice(0,10)||o.due};
 if(o.workStart&&o.workStart>=dstr())return {label:'开工',date:o.workStart};
 return {label:'交付',date:o.due};
}
function sortJobs(a:Order,b:Order,code:string){
 return +closedJob(a)-+closedJob(b)||+pending(b,code)-+pending(a,code)
  ||(watchDate(a)?.date||'').localeCompare(watchDate(b)?.date||'')
  ||(b.updatedAt||b.createdAt||'').localeCompare(a.updatedAt||a.createdAt||'');
}
function WorkColumn({rows,inbox,code,projects,inspect,emptyAction,searching}:{rows:Order[];inbox:boolean;code:string;projects:Project[];inspect:(id:string)=>void;emptyAction:()=>void;searching:boolean}){
 const [limit,more]=useState(6);
 const open=rows.filter(o=>pending(o,code));
 return <section className={'op-lane '+(inbox?'as-in':'as-out')}>
  <div className="op-line op-lane-heading">
   <div>{inbox?<Inbox/>:<ArrowUpRight/>}<h3>{inbox?'我收到的委托':'我发出的委托'}</h3><span>{rows.length}</span></div>
   <small>{open.length?open.length+' 单待我处理':rows.length?'暂无待办':''}</small>
  </div>
  {rows.length?rows.slice(0,limit).map(o=>{
   const project=projects.find(p=>p.id===o.projectId)?.name||o.projectView?.name;
   const date=watchDate(o),late=date&&date.date<dstr()&&['付款','开工','交付'].includes(date.label);
   const action=pending(o,code)?availableActions(o,code)[0]:'';
   const who=inbox?o.fromName:o.toName;
   const prompt=closedJob(o)?'查看记录':action==='accept'?'查看邀请':action==='costApprove'?'核对制作成本':action?labels[action]:'查看详情';
   return <button className="op-job op-ticket" key={o.id} onClick={()=>inspect(o.id)} type="button">
    <div className="op-line op-ticket-meta"><span>{inbox?'来自 ':'发给 '}<b>{who}</b></span>
     <span className={'op-badge'+(action?' op-pending':'')}>{status(o)}</span></div>
    <div className="op-ticket-title"><b>{project||o.title}</b><small>{project&&o.title!==project?o.title:o.lines.map(s=>serviceTitle(s)).join(' / ')}</small></div>
    <div className="op-line op-ticket-row"><strong>{yuan(o.amountCents)}</strong>
      {date&&<small className={late?'op-behind':''}><Clock3/>{late?'已过期 · ':''}{date.date.slice(5).replace('-','/')} {date.label}</small>}
    </div>
    <div className="op-line op-ticket-action"><small>{o.quote?'新报价 '+yuan(o.quote.amountCents):o.change?'申请调整至 '+o.change.due:closedJob(o)?'协作结束':'交付 '+o.due+'　付款 '+o.payDue}</small>
     <span className={action?'waiting':''}>{prompt}<ChevronRight/></span>
    </div>
   </button>
  }):<div className="op-lane-blank">
    {inbox?<Inbox/>:<ArrowUpRight/>}
    <b>{searching?'没有符合条件的委托':inbox?'尚未收到委托':'还没有发过委托'}</b>
    {!searching&&<button className="op-btn op-plain" type="button" onClick={emptyAction}>{inbox?'完善能力主页':'选伙伴发委托'}<ArrowRight/></button>}
   </div>}
  {rows.length>limit&&<button className="op-btn op-plain" type="button" onClick={()=>more(limit+12)}>更多委托 · 还有 {rows.length-limit} 单 <ChevronDown/></button>}
 </section>
}
function WorkDesk({data,me,q,project,projects,change,filter,refine,inspect,member,tab}:{data:State;me:Profile;q:string;project:string;projects:Project[];change:(value:string)=>void;filter:string;refine:(value:string)=>void;inspect:(id:string)=>void;member:(code:string)=>void;tab:(key:Keys)=>void}){
 const code=me.code;
 const rows=data.orders.filter(o=>(!project||o.projectId===project)&&matches(q,o.title,o.projectView?.name||'',projects.find(p=>p.id===o.projectId)?.name||'',o.fromName,o.toName,o.from,o.to,...o.lines.map(s=>s.name)));
 const active=rows.filter(o=>!closedJob(o));
 const inboxPending=active.filter(o=>o.to===code&&pending(o,code)).length;
 const outPending=active.filter(o=>o.from===code&&pending(o,code)).length;
 const running=active.filter(o=>o.status!=='invited');
 const verify=running.filter(o=>['approved','paid'].includes(o.status));
 const unavailable=rows.filter(closedJob);
 const visible=(filter==='待处理'?active.filter(o=>pending(o,code)):filter==='履约中'?running:filter==='结算中'?verify:filter==='已结束'?unavailable:rows)
 .sort((a,b)=>sortJobs(a,b,code));
 const rank=new Map<string,number>();
 data.orders.forEach((o,i)=>{const partner=o.from===code?o.to:o.from;if(!rank.has(partner))rank.set(partner,i)});
 const shortcuts=[...data.members].sort((a,b)=>(rank.get(a.code)??Infinity)-(rank.get(b.code)??Infinity)).slice(0,5);
 const counters=[
  {label:'待处理',count:inboxPending+outPending,desc:'收到 '+inboxPending+' · 发出 '+outPending,icon:ClipboardList},
  {label:'履约中',count:running.length,desc:'已接单至结清前',icon:BriefcaseBusiness},
  {label:'结算中',count:verify.length,desc:'待付款或确认到账',icon:Wallet},
  {label:'已结束',count:unavailable.length,desc:'已结清、撤回或谢绝',icon:CheckCircle2}
 ];
 return <div className="op-desk">
  <section className="op-meters" aria-label="协作进度">
   {counters.map(({label,count,desc,icon:Icon})=><button key={label} aria-pressed={filter===label} type="button" onClick={()=>refine(filter===label?'全部':label)}>
     <span><Icon/>{label}</span><b>{count}</b><small>{desc}</small>
    </button>)}
  </section>
  <div className="op-quick op-line">
   <div><b>直接委托</b>
    {shortcuts.map(person=><button key={person.code} type="button" title={person.name+' · '+person.code} onClick={()=>member(person.code)}><Avatar person={person}/><span>{person.name}</span></button>)}
    {!shortcuts.length&&<small>伙伴加入后，可直接选择工作室发单。</small>}
    <button type="button" className="op-btn op-plain" onClick={()=>tab('find')}>全部伙伴<ArrowRight/></button>
   </div>
  </div>
  <div className="op-line op-job-tools">
   <div className="op-line op-leading"><b>{filter==='全部'?'全部协作单':filter==='我收到'?'我收到的委托':filter} <small>{filter==='我收到'?visible.filter(o=>o.to===code).length:visible.length} 单</small></b>
    {filter!=='全部'&&<button type="button" className="op-btn op-plain" onClick={()=>refine('全部')}>恢复全部 <X/></button>}
   </div>
   <Find placeholder="搜项目、委托、服务或伙伴" value={q} change={change}/>
  </div>
  <div className={'op-lanes'+(filter==='我收到'?' one':'')}>
   <WorkColumn inbox code={code} projects={projects} inspect={inspect} rows={visible.filter(o=>o.to===code)} searching={!!q||filter!=='全部'} emptyAction={()=>tab('own')}/>
   {filter!=='我收到'&&<WorkColumn inbox={false} code={code} projects={projects} inspect={inspect} rows={visible.filter(o=>o.from===code)} searching={!!q||filter!=='全部'} emptyAction={()=>tab('find')}/>}
  </div>
 </div>
}
export default function OpcNetwork({records,initialPartnershipId,budgetSeed,onWebsite,initialOrderId='',initialTab='jobs',initialProjectId='',initialInvitation='',workspaceName='',notify,onBook}:Props){
 const [data,set]=useState<State|null>(null),[busy,wait]=useState(false),[error,fail]=useState('');
 const [tab,select]=useState<Keys>(initialTab),[member,view]=useState(''),[order,inspect]=useState(initialOrderId);
 const [project,filter]=useState(initialProjectId),[q,search]=useState(''),[jobFilter,refine]=useState('全部');
 const [basket,pick]=useState<Record<string,number>>({}),[modal,show]=useState<'edit'|'checkout'|''>('');
 const [ticket,setTicket]=useState(''),[confirmRelease,ask]=useState(false);
 const [offline,setOffline]=useState<Connection|null>(null),[recovery,manage]=useState<RecoveryMode|null>(null);
 const serial=useRef(0);
 const top=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const view=top.current;if(!view)return;
  if(view.getBoundingClientRect().top<0)view.scrollIntoView({block:'start'});
 },[tab,member,order]);
 const prior=useRef('');
 function commit(next:State){
  if(next.revision!==data?.revision){ask(false);setTicket('')}
  set(next);setOffline(null);
  const stamp=JSON.stringify([next.revision,next.orders?.map(o=>[o.id,o.version,o.projectId])]);
  if(prior.current!==stamp||next.created){
   prior.current=stamp;
   window.dispatchEvent(new CustomEvent('baice-orders-changed',{detail:{from:'desk'}}));
  }
 }
 const projects=records.filter(r=>r.kind==='project') as Project[];
 const me=data?.me;
 const current=projects.find(p=>p.id===project);
 const target=data?.members.find(m=>m.code===member);
 const job=data?.orders.find(o=>o.id===order);
 const lines=(target?.services||[]).filter(s=>quantity(basket,s.id)).map(s=>({...s,qty:quantity(basket,s.id)}));
 function switchTab(id:Keys){select(id);view('');inspect('');pick({});search('');refine('全部');ask(false);setTicket('')}
 async function refresh(){
  const n=++serial.current;wait(true);fail('');
  try{const next=await call('state');if(n===serial.current)commit(next)}
  catch(e){
   // A missing hub response says nothing about the local connection or permissions.
   let info:Connection|null=null;
   try{info=await window.filmledger.opc('/connection')}catch{/* Older servers may lack the local endpoint. */}
   if(n===serial.current){
    fail(errorText(e));set(null);
    setOffline(info?.revision&&info?.origin&&info?.code?info:null);
   }
  }
  finally{if(n===serial.current)wait(false)}
 }
 useEffect(()=>{void refresh();return()=>{serial.current++}},[]);
 useEffect(()=>{if(initialOrderId){select('jobs');inspect(initialOrderId)}},[initialOrderId]);
 useEffect(()=>{filter(initialProjectId);if(initialProjectId&&!initialOrderId)switchTab(budgetSeed?'partnerships':'find')},[initialProjectId,initialOrderId,budgetSeed]);
 useEffect(()=>{
  const update=(event:Event)=>{
   if(recovery)return;
   if((event as CustomEvent).detail?.from==='desk'||busy||modal||member)return;
   void refresh()
  };
  window.addEventListener('baice-orders-changed',update);
  return()=>window.removeEventListener('baice-orders-changed',update)
 },[busy,modal,member,recovery]);
 useEffect(()=>{
  // An active basket is a quote snapshot. Do not reprice it or replace any draft.
  if(!data?.connected||modal||recovery||member||busy||tab==='settings')return;
  const generation=serial.current;
  let disposed=false,running=false;
  const idle=()=>!disposed&&serial.current===generation&&!document.hidden&&!document.querySelector('dialog[open],.op-binding-draft,.op-columns select:focus');
  const sync=async()=>{
   if(running||!idle())return;
   running=true;
   try{
    const next=await call('state');
    if(idle()){commit(next);fail('')}
   }catch{
    if(idle()){
     fail('下方为上次同步的记录。请重新连接后再核对。');
     if(data?.me&&data.revision)setOffline({code:data.me.code,origin:data.origin,revision:data.revision});
    }
   }
   finally{running=false}
  };
  const timer=window.setInterval(sync,30000);
  document.addEventListener('visibilitychange',sync);
  return()=>{disposed=true;window.clearInterval(timer);document.removeEventListener('visibilitychange',sync)};
 },[data?.connected,data?.revision,modal,recovery,member,busy,tab,order]);
 const request:Request=async(route,body,message)=>{
  if(busy)throw Error('正在同步，请稍后。');
  const n=++serial.current;wait(true);fail('');
  try{
   const next=await call(route,body);
   if(n===serial.current){
    const {invitation,...clean}=next;commit(clean);notify(clean.cardError||(clean.created?message+'，已自动建立项目卡片':message));
    if(route==='join'||route==='enroll'){switchTab(initialProjectId?'find':'own')}
    if(route==='restore'||route==='replace'){switchTab('jobs');filter('')}
    if(route==='disconnect'||route==='forget')switchTab('find');
    if(invitation)setTicket(invitation);
   }
   return next;
  }finally{if(n===serial.current)wait(false)}
 };
 const known=offline||data?.previous;
 const pendingCount=pendingOrders(data).length;
 const members=(data?.members||[]).filter(p=>matches(q,p.name,p.code,p.city,p.headline,...p.services.map(s=>s.name+' '+s.group)));
 const openFunds=useOpenFunds();
 const marker=me?data!.orders.filter(o=>o.to===me.code&&o.status==='settled').reduce((a,t)=>a+t.amountCents,0):0;
 const checked=me?data!.orders.filter(o=>o.to===me.code&&['paid','approved','settled'].includes(o.status)):[] as Order[];
 return <div className="op-net" ref={top}>
  <div className="op-line op-heading"><div>
   <h1>协作工作台</h1><p>{me?'我的柏应号 '+me.code+' · '+me.name:'加入柏应，让更多伙伴找到你'}</p>
  </div>
  <div className="op-line op-leading">{data&&!me&&<button type="button" className="op-btn" data-biin-open="partnerships" onClick={()=>switchTab('partnerships')}><Wallet/>项目预算</button>}<button type="button" data-biin-open="finance" className="op-btn" onClick={()=>openFunds('')}><Wallet/>资金与收益</button>{me&&<><Clip label="复制号码" text={me.code}/>
   <button type="button" className="op-btn op-icon op-settings" aria-label="连接管理" title="连接管理" aria-pressed={tab==='settings'} onClick={()=>switchTab(tab==='settings'?'jobs':'settings')}><Settings2/></button></>}
   <button type="button" className="op-btn" disabled={busy||!!modal} onClick={()=>{void refresh()}}>{busy?<LoaderCircle className="op-spin"/>:<RefreshCw/>}刷新</button></div>
  </div>
  <Alert message={offline?'':error||data?.cardError||''}/>
  {data?.availabilityPending&&<Alert message="档期暂未更新到网络，请稍后刷新。"/>}
  {data?.revoked&&!known&&<Alert message="原工作台授权已失效。请联系运营方获取原号恢复邀请，粘贴到下方重新连接。独立账本及项目仍保存在本地。"/>}
  {known&&recovery&&<RecoverySheet key={known.revision} mode={recovery} info={known} busy={busy} close={()=>manage(null)} invite={initialInvitation} workspaceName={workspaceName} request={request}/>}
  {known&&<RecoveryPanel info={known} reason={offline?'offline':data?.revoked?'revoked':'detached'} detail={error} busy={busy} retry={refresh} open={manage}/>}
  {!data&&!offline?busy?<p className="op-note">正在读取协作信息…</p>:<Empty title="暂时无法读取协作网络"><p>本地客户、项目和账本不受影响。请核对网络后刷新。</p></Empty>:!data?.connected||!me?<>
   {tab==='partnerships'&&<OfflineBudget records={records} close={()=>switchTab('jobs')}/>}
   {known?<p className="op-recovery-note">客户、项目和账本仍可使用。请保管好邀请链接，只在自己的工作台粘贴。</p>:<Join invite={initialInvitation} workspaceName={workspaceName} request={request} busy={busy}/>}
  </>:<>
   <nav className="op-tabs op-rail pt-rail" aria-label="协作工具">
    <button type="button" aria-pressed={tab==='jobs'} onClick={()=>{switchTab('jobs');filter('')}}><Inbox/>协作单{!!pendingCount&&<span>{pendingCount}</span>}</button>
    <button type="button" data-biin-open="pitches" aria-pressed={tab==='pitches'} onClick={()=>switchTab('pitches')}><FileClock/>线索</button>
    <button type="button" data-biin-open="partnerships" aria-pressed={tab==='partnerships'} onClick={()=>switchTab('partnerships')}><Wallet/>项目合伙</button>
    <button type="button" aria-pressed={tab==='find'} onClick={()=>switchTab('find')}><Handshake/>找伙伴</button>
    <button type="button" aria-pressed={tab==='own'} onClick={()=>switchTab('own')}><UserRound/>我的主页</button>
    {data.capabilities?.order!==false&&<button type="button" className="op-planner" onClick={()=>window.dispatchEvent(new CustomEvent('open-project-planner',{detail:{projectId:project||''}}))}><Sparkles/>AI 项目总览<ArrowUpRight/></button>}
   </nav>
   {current&&(tab==='find'||tab==='jobs')&&!job&&<div className="op-context"><Folder/><b>{projectText(current)}</b>
    {tab==='find'&&<button type="button" className="op-btn op-plain" onClick={()=>switchTab('jobs')}>本项目协作单</button>}
    <button type="button" className="op-btn op-icon" aria-label="取消项目筛选" onClick={()=>filter('')}><X/></button></div>}
   {tab==='find'&&(target?<div className="op-page">
    <button type="button" className="op-btn op-plain" onClick={()=>{view('');pick({})}}><ArrowLeft/>返回伙伴列表</button>
    {data.capabilities?.order===false&&<p className="op-note">当前工作室暂无发单权限，可查看伙伴主页。</p>}<ProfileCard p={target} basket={data.capabilities?.order===false?undefined:basket} setBasket={pick} checkout={()=>show('checkout')}/>
   </div>:<div className="op-page">
    <div className="op-line"><h3>选择合作伙伴 <small>{members.length} 家</small></h3><Find value={q} change={search} placeholder="搜六位号、名称、城市或服务"/></div>
    {!members.length?<Empty title={q?'没有找到匹配的伙伴':'还没有其他成员'}><p>{q?'请核对六位柏应号，或输入伙伴的公开名称。':'加入同一网络后，双方即可查看能力主页。'}</p>{data.canInvite&&<button type="button" className="op-btn" onClick={()=>switchTab('settings')}>邀请伙伴</button>}</Empty>:<div className="op-directory">{members.map(m=>{
     const used=data.orders.filter(o=>[o.from,o.to].includes(m.code)&&o.status==='settled').length;
     return <button type="button" key={m.code} className="op-member" onClick={()=>view(m.code)}>
      <div className="op-identity"><Avatar person={m}/><div><h3>{m.name}</h3><p>{[m.code,m.identityType==='personal'?'个人':m.identityType==='company'?'企业':'',m.city,m.available?'可接洽':'暂停接单'].filter(Boolean).join(' · ')}</p></div><ChevronRight/></div>
      {m.headline&&<p>{m.headline}</p>}
      <div className="op-tags">{rootServices(m.services).slice(0,3).map(s=><span key={s.id}>{s.name}</span>)}{rootServices(m.services).length>3&&<small>+{rootServices(m.services).length-3}</small>}</div>
      <div className="op-line"><small>{used?'合作 '+used+' 次':m.services.length?'已发布 '+rootServices(m.services).length+' 项服务':'尚未发布服务'}</small><b>{m.services.length&&m.available?'选服务':'查看主页'} <ArrowRight/></b></div>
     </button>
    })}</div>}
   </div>)}
   {tab==='own'&&<>{data.capabilities?.publish===false&&<p className="op-note">当前工作室暂无能力卡发布权限。</p>}
    {data.capabilities?.receive===false&&<p className="op-note">中台已暂停您的接单权限，对外显示暂停接单。</p>}
    {!me.headline&&!me.services.length&&<div className="en-welcome"><Sparkles size={20}/><div><strong>柏应号 {me.code} · 先让伙伴认识你</strong><p>在「编辑主页」写一句介绍，放上作品、报价和可公开的联系方式。打开接单后，伙伴就能向你发出委托。</p></div><button className="op-btn" onClick={()=>switchTab('find')}>找伙伴</button></div>}
    <ProfileCard p={me} onWebsite={onWebsite} edit={data.capabilities?.publish===false?undefined:()=>show('edit')}/>
    <div className="op-line op-panel"><div><small>我的承接记录 · 仅自己可见</small><h3>已验收 {checked.length} 单 · 确认到账 {yuan(marker)}</h3></div>
    <button type="button" className="op-btn" onClick={()=>{switchTab('jobs');filter('');refine('我收到')}}>查看明细<ChevronRight/></button></div></>}
   {tab==='jobs'&&(job?<Job state={data} records={records} key={job.id+'-'+job.version+'-'+job.projectId} me={me} o={job} busy={busy} projects={projects} request={request} back={()=>inspect('')} onBook={onBook}/>:<WorkDesk data={data} me={me} projects={projects} project={project} q={q} change={search} filter={jobFilter} refine={refine} inspect={inspect} tab={switchTab} member={code=>{switchTab('find');view(code)}}/>)}
   {tab==='pitches'&&<PitchBoard members={data.members}/>}
   {tab==='partnerships'&&<Partnerships initialId={initialPartnershipId} key={me.code} ctx={{me,members:data.members,records,orders:data.orders,onBook}} seed={budgetSeed} projectId={project} canInvite={data.capabilities?.order!==false} notify={notify}/>}
   {tab==='settings'&&<section className="op-panel op-form">
    <div className="op-line"><h3>已连接 · {data.origin}</h3><span className="op-badge">柏应号 {me.code}</span></div>
    <p>只有发布的主页和双方协作内容进入网络。你可以在我的主页暂停接单，已有委托仍可继续处理。</p>
    {me.expiresAt&&<p>服务至 {new Date(me.expiresAt).toLocaleDateString('zh-CN')} · 到期不自动扣费，已有委托可继续。续期请联系运营方。</p>}
    <Support/>
    {data.canInvite&&<div className="op-block op-page">
     <h3>邀请新伙伴</h3><p>生成一次性邀请链接，私发给对方在自己的工作台中粘贴。请勿发进群聊或 AI 对话。</p>
     {ticket?<><input aria-label="一次性邀请链接" type="password" readOnly value={ticket} onFocus={e=>e.currentTarget.select()}/><div className="op-line op-leading"><Clip text={ticket} label="复制邀请"/><button type="button" className="op-btn" onClick={()=>setTicket('')}>关闭显示</button></div></>:<button type="button" className="op-btn" disabled={busy} onClick={()=>request('invite',{},'已生成邀请').catch(e=>fail(errorText(e)))}>生成邀请</button>}
    </div>}
    <details className="op-danger"><summary>解除工作台连接</summary>
     <p>断开后当前工作台不能继续读写协作记录。请先核对未结费用及交付，恢复原号码需联系运营人员。</p>
     <label className="op-line op-leading"><input type="checkbox" checked={confirmRelease} onChange={e=>ask(e.currentTarget.checked)}/>我已核对项目，确认解除连接</label>
     <button type="button" className="op-btn" disabled={!confirmRelease||busy} onClick={()=>request('disconnect',{confirm:true,revision:data.revision},'已解除工作台连接').catch(e=>fail(errorText(e)+' 如中台无法访问，请点「刷新」，再选「仅断开本地连接」。'))}>解除连接</button>
    </details>
   </section>}
   {modal==='checkout'&&target&&<Checkout records={records} person={target} lines={lines} projectId={project} projects={projects} request={request} busy={busy} close={()=>show('')} done={id=>{show('');switchTab('jobs');filter('');inspect(id)}}/>}
   {modal==='edit'&&<EditProfile records={records} original={me} request={request} busy={busy} close={()=>show('')}/>}
  </>}
 </div>
}
