import {useEffect,useRef,useState} from 'react';
import {ArrowUpRight,ArrowDownLeft,CloudUpload,ClipboardCheck,RefreshCw,FileText,Minus,Plus,X,FileCheck2} from 'lucide-react';
import {DrivePicker,type DriveFile} from './Drive';
import {DetailList} from './OrderSharing';
import {partnerBudget,hasCommitment,canSubmitSheet} from '../lib/partner-budget.mjs';

export {partnerBudget};
type Order=Record<string,any>;
export type Sheet={requestId:string,revision:number,mode:'extra'|'included',totalCents:number,rows:{name:string,vendor:string,amountCents:number}[],note:string,at:string,original?:{name:string,size:number,hash:string}};
type Panel={orders:Order[];financeTasks?:{id:string;title:string;label:string;kind:string}[];partnershipTasks?:{id:string;title:string;label:string}[];me?:{code:string};connected:boolean;budgets:Record<string,any>;at?:string;stale?:boolean;cardError?:string;created?:number;error?:string;pending?:boolean;reload?:()=>void};
const empty=():Panel=>({connected:false,budgets:{},orders:[]});
const api=(path:string,payload?:Record<string,unknown>)=>(window as any).filmledger.opc('/'+path,payload);
const amount=(y:number)=>'¥'+y.toLocaleString('zh-CN',{minimumFractionDigits:Number.isInteger(y)?0:2,maximumFractionDigits:2});
const yuan=(c:number)=>amount((c||0)/100);
const errorText=(e:any)=>e?.message||'暂时没有完成，请刷新后重新尝试。';
const time=(at?:string)=>at?new Date(at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'';
const stateNames:Record<string,string>={invited:'待接单',accepted:'执行中',revision:'修改中',delivered:'待验收',approved:'待付款',paid:'待收款确认',settled:'已结清',declined:'已谢绝',cancelled:'已撤回'};
const phases:Record<string,string>={creative:'创意',preproduction:'前期',shoot:'拍摄',edit:'剪辑',finish:'后期',delivery:'交付'};
const span=(start:string,end:string)=>start&&end&&start!==end?start+' 至 '+end:start||end||'待排期';
const validLink=(u:unknown)=>typeof u==='string'&&/^https?:\/\/[^/?#]+\/ledger\/share\/d\/[A-Za-z0-9_-]{43}$/.test(u);
export function usePartnerData(enabled:boolean,onCreated:()=>unknown){
 const [state,set]=useState<Panel>(empty);
 const latest=useRef(onCreated);latest.current=onCreated;
 const fire=useRef(()=>{});
 useEffect(()=>{
  if(!enabled){set(empty());return}
  let ended=false,working=false,retry=false,last='',first=true,lastKnown='';
  async function sync(){
   if(ended)return;
   if(working){retry=true;return}
   working=true;
   if(first)set(s=>({...s,pending:true}));
   try{
    const data:Panel=await api('partners');
    if(ended)return;
    if(!data.connected&&!data.stale){lastKnown='';last='';set(old=>old.connected||first?empty():old);return}
    const incoming=(data.orders||[]).filter(o=>o.to===data.me?.code&&hasCommitment(o)&&o.projectId).map(o=>o.projectId).sort().join('|');
    if(!data.stale){
      if(data.created||incoming&&last!==incoming)void latest.current();
      last=incoming;
    }
    const hash=JSON.stringify([data.me,data.budgets,data.orders,data.partnershipTasks,data.financeTasks,data.stale,data.cardError]);
    if(lastKnown!==hash){lastKnown=hash;set(data)}
    else set(s=>s.at!==data.at?{...s,at:data.at}:s);
   }catch(e){
    if(!ended){lastKnown='';set({...empty(),error:errorText(e)})}
   }finally{working=false;first=false;if(retry&&!ended){retry=false;void sync()}}
  }
  fire.current=()=>void sync();
  const visible=()=>{if(!document.hidden)void sync()};
  const change=()=>void sync();
  document.addEventListener('visibilitychange',visible);
  window.addEventListener('baice-orders-changed',change);
  window.addEventListener('online',visible);
  const timer=setInterval(visible,18000);
  void sync();
  return ()=>{ended=true;clearInterval(timer);fire.current=()=>{};document.removeEventListener('visibilitychange',visible);window.removeEventListener('baice-orders-changed',change);window.removeEventListener('online',visible)};
 },[enabled]);
 return enabled?{...state,reload:()=>fire.current()}:null;
}
type InputLine={name:string;vendor:string;amount:string};
const fresh=():InputLine=>({name:'',vendor:'',amount:''});
type Send=(route:string,details:Record<string,unknown>,message:string)=>Promise<boolean>;
const inputCents=(a:string)=>/^\d{1,10}(\.\d{1,2})?$/.test(a)?Math.round(Number(a)*100):0;
const acceptFiles='.csv,.txt,.xlsx,.pdf,.docx,.png,.jpg,.jpeg,.webp';
function Proposal({order,send,busy,close}:{order:Order,send:Send,busy:boolean,close:()=>void}){
 const [items,lines]=useState<InputLine[]>([fresh()]);
 const [extra,mode]=useState(false),[note,describe]=useState(''),[working,work]=useState(false);
 const [file,pick]=useState<DriveFile|null>(null),[picker,browse]=useState(false),[share,allow]=useState(false);
 const [msg,say]=useState(''),[failure,fail]=useState('');
 const total=items.reduce((sum,item)=>sum+inputCents(item.amount),0);
 const valid=items.every(item=>item.name.trim()&&inputCents(item.amount)>0)&&total<=1e11;
 function edit(index:number,field:Partial<InputLine>){lines(list=>list.map((item,i)=>index===i?{...item,...field}:item))}
 async function useFile(f:DriveFile){
  if(f.size>8*1024*1024||!f.private){fail('请使用不超过 8 MB 的内部资料。');return}
  pick(f);allow(false);fail('');say('已选本工作室的内部文件。原件默认不共享。');
  if((window as any).BAICE_AI&&!items.some(i=>i.name||i.vendor||i.amount))await read(true,f);
 }
 async function upload(f?:File){
  if(!f||working)return;
  work(true);fail('');say('');
  try{
   if(!f.size||f.size>8*1024*1024)throw Error('请选择 8 MB 以内的非空报价文件。');
   const params=new URLSearchParams({projectId:order.projectId,name:f.name,private:'1'});
   const r=await (window as any).filmledger.workspaceFetch('/ledger/api/drive/upload?'+params,{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:f});
   const data=await r.json();if(!r.ok)throw Error(data.error||'上传失败。');
   await useFile(data);
  }catch(e){fail(errorText(e))}finally{work(false)}
 }
 async function read(ai:boolean,selected?:DriveFile){
  const source=selected||file;if(!source||(!selected&&working))return;
  if(items.some(i=>i.name||i.vendor||i.amount)&&!confirm('使用本次识别结果替换现有草稿明细？'))return;
  work(true);say(ai?'正在识别…':'正在整理明细…');fail('');
  try{
    const res=await api('costPreview',{id:order.id,version:order.version,projectId:order.projectId,fileId:source.id,ai,consent:ai});
    lines(res.rows.map((r:any)=>({name:r.name,vendor:r.vendor,amount:String(r.amountCents/100)})));
    say(res.source+' · '+res.rows.length+' 条建议。请对照原件逐一核对金额、税费及遗漏行，删除小计或重复项。');
  }catch(e){say('');fail(errorText(e))}finally{work(false)}
 }
 async function submit(){
  if(busy||working||!valid)return;
  const meta=extra?'申请另计执行预算，不改变原委托应付金额':'包含在原委托内，不增加预算';
  const original=share&&file?'原件「'+file.name+'」也会存入柏应并供对方下载，含未显示的批注、隐藏页等内容。':'原件保留在本地工作室。';
  if(!confirm('向「'+order.fromName+'」提交 '+items.length+' 项，共 '+yuan(total)+' 的制作成本报价？\n'+meta+'。\n'+original+'\n请核对供应商信息是否允许向委托方及柏应服务提供。'))return;
  const rows=items.map(({name,vendor,amount})=>({name:name.trim(),vendor:vendor.trim(),amountCents:inputCents(amount)}));
  const ok=await send('cost',{note,mode:extra?'extra':'included',rows,totalCents:total,confirmed:true,projectId:order.projectId,...(share&&file?{shareOriginal:true,fileId:file.id}:{})},'已提交给委托方核对。');
  if(ok)close();
 }
 return <div className="pp-form">
  <div className="pp-top"><strong>制作成本报价 · V{(order.costRevision||0)+1}</strong><button type="button" aria-label="收起报价编辑" disabled={working||busy} onClick={close}><X size={15}/></button></div>
  <small>{(window as any).BAICE_AI?'上传或选取报价单，豆包自动提取明细。已有草稿不会被替换。':'可手工填写，或上传报价后识别。'}上传即存入本项目内部云盘。单项填写费用总额，单位为元。</small>
  <fieldset disabled={working||busy}>
    <div className="pp-actions"><label className="pp-upload"><CloudUpload size={15}/>上传报价单<input type="file" accept={acceptFiles} onChange={e=>{const f=e.target.files?.[0];e.target.value='';void upload(f)}}/></label>
    <button type="button" onClick={()=>browse(true)}>从内部云盘选择</button></div>
    {file&&<div className="pp-file"><span>{file.name}</span><div className="pp-actions"><button type="button" onClick={()=>void read(false)}>本地提取</button>{(window as any).BAICE_AI&&<button type="button" onClick={()=>void read(true)}>重新识别</button>}<button type="button" onClick={()=>{pick(null);allow(false);say('')}}>移除引用</button></div>
      <label className="pp-check"><input type="checkbox" checked={share} onChange={e=>allow(e.target.checked)}/>同时向委托方提供报价原件</label>
    </div>}
    {msg&&<small role="status">{msg}</small>}{failure&&<small className="pp-error" role="alert">{failure}</small>}
    {items.map((r,i)=><div key={i} className="pp-line">
     <input aria-label={'费用项目'+(i+1)} maxLength={90} value={r.name} onChange={e=>edit(i,{name:e.target.value})} placeholder="费用项目"/>
     <input aria-label={'供应商'+(i+1)} maxLength={80} value={r.vendor} onChange={e=>edit(i,{vendor:e.target.value})} placeholder="供应商（选填）"/>
     <input aria-label={'总金额'+(i+1)} type="number" min="0.01" step="0.01" placeholder="金额" inputMode="decimal" value={r.amount} onChange={e=>edit(i,{amount:e.target.value})}/>
     <button type="button" aria-label={'删除第'+(i+1)+'行'} disabled={items.length===1} onClick={()=>lines(list=>list.filter((_,n)=>n!==i))}><Minus size={14}/></button>
    </div>)}
    <div className="pp-top"><button type="button" disabled={items.length>=80} onClick={()=>lines(list=>[...list,fresh()])}><Plus size={14}/>添加明细</button><b>{yuan(total)}</b></div>
    <select aria-label="计价方式" value={extra?'extra':'included'} onChange={e=>mode(e.target.value==='extra')}>
     <option value="included">已含在委托费内 · 不追加</option><option value="extra">申请另计 · 对方确认后增加预算</option>
    </select>
    <textarea aria-label="报价说明" value={note} onChange={e=>describe(e.target.value)} maxLength={480} placeholder="备注，例如含税情况、交付范围及报价有效期"/>
    {order.approvedCost&&<small>提交完整的新报价。对方确认后将替换上次确认的整份报价。</small>}
    <button type="button" className="pp-primary" onClick={()=>void submit()} disabled={!valid||busy||working}>提交制作成本报价</button>
  </fieldset>
  {picker&&<DrivePicker projectId={order.projectId} accept={acceptFiles} privateOnly allowPrivate onClose={()=>browse(false)} onPick={f=>{browse(false);useFile(f)}} notify={fail}/>}
 </div>
}

export function CostCard({order:o,quote:q,review,busy,send,pending}:{order:Order,quote:Sheet,review:boolean,busy:boolean,send:Send,pending:boolean}){
 const [err,error]=useState('');
 async function download(){
  try{
   error('');
   const f=await api('costFile',{id:o.id,requestId:q.requestId});
   if(!q.original||f.hash!==q.original.hash||f.name!==q.original.name||!/^[^/\\:]+\.(csv|txt|xlsx|pdf|docx|png|jpe?g|webp)$/i.test(f.name))throw Error('原件已变化，请刷新后重新核对。');
   const bytes=Uint8Array.from(atob(f.base64),c=>c.charCodeAt(0));
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
   if(hash!==f.hash||bytes.length!==q.original.size)throw Error('文件校验失败。');
   const a=document.createElement('a');
   a.download=f.name;a.href=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));a.click();
   setTimeout(()=>URL.revokeObjectURL(a.href),20000);
  }catch(e){error(errorText(e))}
 }
 const extra=q.mode==='extra';
 const last=o.approvedCost?.mode==='extra'?o.approvedCost.totalCents:0;
 const change=(extra?q.totalCents:0)-last;
 async function accept(){
  if(!confirm('已核对「'+o.toName+'」的制作成本 '+yuan(q.totalCents)+'？\n'+(q.mode==='extra'?'本次另计预算。':'已含在委托费内。')+(o.approvedCost?'新报价将替换上一份已确认报价。':'')+'\n执行预算变化 '+(change>0?'+':'')+yuan(change)+'。不会修改双方的委托应付金额或自动记账。'))return;
  await send('action',{action:'costApprove',totalCents:q.totalCents},'已确认制作成本，并刷新执行预算。');
 }
 return <div className={'pp-sheet'+(pending?' pp-wait':'')}>
  <div className="pp-top"><b>制作成本 V{q.revision} · {pending?'待确认':'已确认'}</b><strong>{yuan(q.totalCents)}</strong></div>
  <small>{time(q.at)} · {extra?pending?'申请另计预算':'已另计预算':'已含委托费'}{pending&&review?' · 确认后预算变化 '+(change>0?'+':'')+yuan(change):''}</small>
  <details open={pending}><summary>查看 {q.rows.length} 条费用明细</summary>{q.rows.map((item,i)=><div key={i} className="pp-row"><span>{item.name}{item.vendor&&<small>{item.vendor}</small>}</span><b>{yuan(item.amountCents)}</b></div>)}{q.note&&<p>{q.note}</p>}</details>
  {q.original&&<button type="button" onClick={()=>void download()}><FileText size={14}/>下载原件 · {q.original.name}</button>}
  {err&&<small className="pp-error" role="alert">{err}</small>}
  {pending&&review&&<div className="pp-actions"><button type="button" disabled={busy} className="pp-primary" onClick={()=>void accept()}>确认制作成本</button>
    <button type="button" disabled={busy} onClick={()=>{const note=prompt('请填写退回原因，便于伙伴修改后再提交。');if(note?.trim())void send('action',{action:'costReject',note:note.trim()},'已退回报价并通知对方。')}}>退回修改</button></div>}
 </div>
}
function SharedContext({order:o}:{order:Order}){
 const v=o.projectView;
 if(!v)return <small>对方未共享项目资料，可查看本单委托约定。</small>;
 const tasks=v.timeline?.tasks||[];
 return <div className="pp-shared">
  <strong>{v.name}</strong><small>{v.timeline?.stage||'未共享排期'} · {time(v.updatedAt)} 更新</small>
  {v.brief&&<p>{v.brief}</p>}
  <DetailList details={v.details}/>
  {!!tasks.length&&<details><summary>委托方制作进度 · {tasks.filter((t:any)=>t.done).length} / {tasks.length}</summary>
    {tasks.map((t:any,i:number)=><div key={i} className="pp-row"><span>{t.done?'✓ ':''}{phases[t.phase]||'制作'}</span><span>{span(t.start,t.end)}</span></div>)}
  </details>}
  {v.files?.filter((f:any)=>validLink(f.url)).map((f:any,i:number)=><a key={i} href={f.url} target="_blank" rel="noreferrer noopener"><FileText size={14}/>{f.name}</a>)}
 </div>
}
function Partner({order:o,inbound,reload,onOrder}:{order:Order,inbound:boolean,reload:()=>void,onOrder?:(id:string)=>void}){
 const [composing,compose]=useState(false),[busy,wait]=useState(false),[error,fail]=useState(''),[message,say]=useState('');
 const allowed=!!o.projectView?.allowCost;
 const other=inbound?o.fromName:o.toName;
 const send:Send=async(route,details,message)=>{
  if(busy)return false;
  wait(true);fail('');say('');
  try{
   await api(route,{...details,id:o.id,version:o.version,requestId:crypto.randomUUID()});
   say(message);window.dispatchEvent(new Event('baice-orders-changed'));return true
  }catch(e){fail(errorText(e));reload();return false}finally{wait(false)}
 };
 const last=o.events?.at(-1);
 const canEdit=!inbound&&o.projectView&&['invited','accepted','revision','delivered'].includes(o.status)&&!o.change;
 async function permission(){
  if(allowed&&!confirm('关闭「'+other+'」的制作成本报价权限？未确认的报价会撤回，已确认的预算保留。柏应上的报价原件将移除，已下载的副本无法收回。'))return;
  await send('action',{action:'costPermission',allowCost:!allowed},allowed?'已关闭报价权限。':'接单后可在各自的项目详情里提交制作成本。');
 }
 return <article className="pp-item">
   <div className="pp-top"><div className="pp-other">{inbound?<ArrowDownLeft size={16}/>:<ArrowUpRight size={16}/>}<b>{other}</b></div>
    <span className={'pp-status '+(hasCommitment(o)?'on':'')}>{o.change?'变更待确认':o.quote?'议价中':stateNames[o.status]||o.status}</span></div>
   <div className="pp-row"><span>{o.title}</span><strong>{yuan(o.amountCents)}</strong></div>
   <small>{o.lines?.map((l:any)=>l.name+' × '+l.qty+l.unit).join('、')}</small>
   <small>工作 {span(o.workStart,o.workEnd)} · 交付 {o.due}</small>
   {hasCommitment(o)&&<small>{inbound?'对方已登记付款':'已登记付款'} {yuan(o.paidCents)} · 余 {yuan(o.amountCents-o.paidCents)} · 付款 {o.payDue}</small>}
   {inbound&&<><SharedContext order={o}/><details><summary>工作说明与交付约定</summary><p>{o.scope}</p></details></>}
   {last&&<p className="pp-event">{time(last.at)}　{last.note}</p>}
   {canEdit&&<label className="pp-check"><input type="checkbox" disabled={busy} checked={allowed} onChange={()=>void permission()}/>允许提交制作成本报价单</label>}
   {inbound&&hasCommitment(o)&&!allowed&&!o.approvedCost&&<small>如需提交供应商报价，请委托方开通制作成本报价权限。</small>}
   {o.approvedCost&&<CostCard order={o} quote={o.approvedCost} send={send} pending={false} review={false} busy={busy}/>}
   {o.pendingCost&&<CostCard order={o} quote={o.pendingCost} send={send} pending review={!inbound&&canSubmitSheet(o)} busy={busy}/>}
   {o.pendingCost&&o.change&&<small>请先在协作单处理待确认变更。</small>}
   {inbound&&canSubmitSheet(o)&&!o.pendingCost&&(composing?<Proposal order={o} send={send} busy={busy} close={()=>compose(false)}/>:<button type="button" className="pp-primary" onClick={()=>compose(true)}><FileCheck2 size={14}/>{o.approvedCost?'修订制作成本报价':'填报制作成本'}</button>)}
   {error&&<small role="alert" className="pp-error">{error}</small>}{message&&<small role="status">{message}</small>}
   {onOrder&&<button className="pp-link" type="button" onClick={()=>onOrder(o.id)}>查看协作单 <ArrowUpRight size={14}/></button>}
 </article>
}
export function ProjectPartners({data,project,onOrder}:{data:Panel,project:any,onOrder?:(id:string)=>void}){
 const me=data.me?.code;
 const list=data.orders.filter(o=>o.projectId===project.id);
 const own=list.filter(o=>o.from===me);
 const received=list.filter(o=>o.to===me);
 const all=partnerBudget(project,data);
 const reload=()=>data.reload?.();
 if(!data.connected&&!data.pending&&!data.error&&!(data.stale&&all.count))return null;
 return <section className="pp-panel" aria-label="项目协作明细">
  <div className="pp-top"><b className="pp-title"><ClipboardCheck size={16}/>项目协作</b><button type="button" onClick={reload} disabled={data.pending}><RefreshCw size={13}/>刷新</button></div>
  {data.at&&!data.stale&&<small>同步于 {time(data.at)} · 当前页面自动刷新</small>}
  {data.error&&<small role="alert" className="pp-error">{data.error}</small>}{data.cardError&&<small role="alert" className="pp-error">{data.cardError}</small>}
  {data.stale&&<small role="alert" className="pp-error">网络未连接，暂用{data.at?time(data.at)+'的':'最近一次'}预算快照。请恢复网络后刷新核对。</small>}
  {data.pending&&<small>正在查询协作单…</small>}
  {data.connected&&!data.stale&&!list.length&&<small>本项目暂无协作单。发出委托后，在这里查看伙伴、执行进度与费用。</small>}
  {(own.length>0||all.count>0)&&<div className="pp-math">
    <div className="pp-row"><b>执行预算</b><strong>{amount(all.total)}</strong></div>
    <div className="pp-grid">{[['原制作预算',all.base],['接单 '+all.count+' 笔',all.committed],['已批另计',all.extras]].map(([s,y])=><div key={s}><small>{s}</small><b>{amount(Number(y))}</b></div>)}</div>
    <small>原预算 ＋ 已接委托 ＋ 已确认另计报价。{all.inside>0?'内含成本 '+amount(all.inside)+' 已计入委托。':''}已登记付款 {amount(all.paid)} 不重复增加预算。请勿把同一笔委托再填进原预算。</small>
    <small>本处只做预算管理，未登记会计流水。另计项目如需调整应付额，需另行约定，避免同笔重复计价。</small>
  </div>}
  {[{title:'我收到的委托',rows:received,inbound:true},{title:'我发出的委托',rows:own,inbound:false}].map(g=>g.rows.length?<div className="pp-group" key={g.title}><b>{g.title} · {g.rows.length}</b>
   {g.rows.map(o=><Partner key={o.id} order={o} inbound={g.inbound} reload={reload} onOrder={onOrder}/>)}
  </div>:null)}
 </section>
}
