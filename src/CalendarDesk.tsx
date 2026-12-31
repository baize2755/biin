import {useHomeText} from './HomeAmounts';
import {CalendarConflicts} from './CalendarConflicts';
import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Sparkles,Tags,CalendarDays,CalendarPlus,Monitor,ChevronLeft,ChevronRight,ChevronDown,RefreshCw,ArrowUpRight,X,Clock3,ArrowRight,Plus,Copy,TriangleAlert,Trash2,GripVertical,Check,ExternalLink,FolderKanban} from 'lucide-react';
import {calendarToday,gridDays,shiftDay,betweenDays,covers,shiftProposal,timeOverlap,CAL_PHASES,CAL_KINDS} from '../lib/calendar.mjs';

type Row=Record<string,any>;
type Props={privateTax?:{revision:number;apply:(events:Row[])=>Row[]},focusDay?:{day:string;event?:string};memory?:{current:State|null},onTax?:(id:string)=>void,notify:(s:string)=>void,onReload?:()=>unknown,onProject?:(id:string)=>void,onOrders?:()=>void,onFull?:()=>void};
type State={participants?:{id:string;name:string}[];aliases?:AliasData;events:Row[],projects:Row[],screen:Row|null,warning:string,orderSync:string,personalVersion:number,revision:number,crmVersion:number};
const api=(op:string,body?:Row)=>(window as any).filmledger.calendar(op,body);
const kinds:Row=CAL_KINDS,phases:Row=CAL_PHASES;
const labels=['一','二','三','四','五','六','日'];
const format=(d:string)=>d?Number(d.slice(5,7))+' 月 '+Number(d.slice(8))+' 日':'待排期';
const short=(d:string)=>d?.slice(5).replace('-','/');
const fmt=(d:string)=>new Date(d).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
const dayOf=(s:string)=>'周'+labels[(new Date(s).getUTCDay()+6)%7];
const week=(d:string)=>{const first=shiftDay(d,-((new Date(d).getUTCDay()+6)%7));return Array.from({length:7},(_,n)=>shiftDay(first,n))};
const titles=(e:Row)=>[e.projectName||e.partner,e.title].filter(Boolean).join(' · ');
const period=(r:Row)=>!r.start?'待排期':r.start!==r.end?short(r.start)+' – '+short(r.end):short(r.start)+(r.fromTime?' '+r.fromTime+'–'+r.toTime:'');
const section=(e:Row)=>e.done?'已完成':e.tentative?'暂占':e.kind==='task'?phases[e.phase]||'项目':e.kind==='order'?e.proposed?'变更中':e.pending?'待确认':e.incoming?'我承接':'我委托':e.kind==='personal'&&!e.busy?'不占档':e.detail||kinds[e.kind];
const errText=(e:any)=>e.message||'日历同步失败，请刷新重试。';
function useData(frozen:boolean,memory:Props['memory']){
 const [data,set]=useState<State|null>(()=>memory?.current||null),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const ticket=useRef(0);
 const refresh=useCallback(async(quiet=false)=>{
  const number=++ticket.current;
  if(!quiet)setLoading(true);
  try{
   const next=await api('/state');
   if(ticket.current===number){
     if(memory)memory.current={...next,screen:null};
     set(next);setError('');
   }
   }catch(e:any){
   if(ticket.current===number){
    if(e?.status===401||e?.status===403){if(memory)memory.current=null;set(null)}
    setError(errText(e));
   }
  }
  finally{if(ticket.current===number)setLoading(false)}
 },[memory]);
 useEffect(()=>{
   if(frozen)return;
   void refresh(true);
   const update=()=>{if(!document.hidden)void refresh(true)};
   const afterSave=()=>void refresh(true);
   window.addEventListener('biin-mobile-saved',afterSave);
   window.addEventListener('focus',update);const timer=setInterval(update,90000);
   return()=>{
    ticket.current++;
    clearInterval(timer);
    window.removeEventListener('focus',update);
    window.removeEventListener('biin-mobile-saved',afterSave);
   }
 },[refresh,frozen]);
 return {data,refresh,loading,error};
}
function CalendarModal({close,title,children,busy}:{close:()=>void,title:string,children:React.ReactNode,busy:boolean}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const el=ref.current!;el.showModal();return()=>el.close()},[]);
 return <dialog className="ac-dlg" ref={ref} onCancel={e=>{e.preventDefault();if(!busy)close()}}>
   <header><h3>{title}</h3><button className="ac-btn" type="button" disabled={busy} onClick={close} aria-label="关闭日历弹窗"><X size={16}/></button></header>
   {children}</dialog>
}
type Alias={id:string;name:string;code:string;shortName:string;custom:boolean};
type AliasData={list:Alias[];token:string};
function AliasEditor({initial,finish,active}:{initial:AliasData;finish:()=>void;active:boolean}){
 const [items,setItems]=useState(initial),[query,setQuery]=useState(''),[page,setPage]=useState(0);
 const [edits,change]=useState<Record<string,string>>({}),[checked,select]=useState<string[]>([]);
 const [busy,setBusy]=useState(''),[error,setError]=useState(''),[notice,say]=useState('');
 const base=items.list,view=base.filter(p=>[p.name,p.code,p.shortName].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
 const count=Math.max(1,Math.ceil(view.length/12)),show=view.slice(page*12,page*12+12);
 const pending=base.filter(p=>Object.hasOwn(edits,p.id)&&edits[p.id]!==p.shortName&&!!(p.custom||edits[p.id]));
 const all=show.length>0&&show.every(p=>checked.includes(p.id));
 function close(){if(!busy&&(!pending.length||confirm('放弃尚未保存的简称调整？')))finish()}
 const requested=useRef(new Set<string>());
 const aiReady=!!(window as any).BAICE_AI;
 const visible=show.map(p=>p.id).join('|');
 useEffect(()=>{
  if(!aiReady||busy||query)return;
  const fresh=show.filter(p=>!p.custom&&!Object.hasOwn(edits,p.id)&&!requested.current.has(p.id)).map(p=>p.id);
  if(!fresh.length)return;
  const timer=setTimeout(()=>{fresh.forEach(id=>requested.current.add(id));void suggest(fresh)},525);
  return()=>clearTimeout(timer);
 },[visible,query,busy,edits,aiReady]);
 async function suggest(ids:string[]=checked){
  if(!ids.length||ids.length>24||busy)return;
  setBusy('ai');setError('');say('');
  try{
   const next=await api('/names/suggest',{ids,token:items.token,consent:true});
   const received:Record<string,string>={};
   for(const item of next.items)received[item.id]=item.shortName;
   change({...edits,...received});
   say('已得到 '+next.items.length+' 项豆包建议，请逐一核对后保存。');
  }catch(e){setError(errText(e))}
  finally{setBusy('')}
 }
 async function save(){
  if(busy||!pending.length)return;
  setBusy('save');say('');setError('');
  try{
   const updated=await api('/names',{changes:pending.map(e=>({id:e.id,shortName:edits[e.id]})),token:items.token});
   setItems(updated);select([]);change({});setQuery('');setPage(0);
   say('已保存 '+pending.length+' 个简称。项目原名和对外委托名保持不变。');
  }catch(e){setError(errText(e))}
  finally{setBusy('')}
 }
 return <CalendarModal close={close} busy={!!busy} title="项目简称">
  <div className="ac-names">
   <p>默认本地生成 2 至 3 个字。可以直接修改，清空后保存即还原自动简称。更改只用于本工作台日历和已授权的日历大屏。</p>
   {active&&<p className="ac-warning">现有大屏已显示简称。保存后，下次刷新将同步更新。</p>}
   <input type="search" aria-label="查找项目或委托" placeholder="搜索项目、编号或简称" disabled={!!busy} value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}}/>
   <div className="ac-head">
    <label className="ac-consent"><input type="checkbox" checked={all} disabled={!show.length||!!busy} onChange={()=>{const ids=show.map(p=>p.id);select(all?checked.filter(k=>!ids.includes(k)):[...new Set([...checked,...ids])])}}/>选中本页</label>
    <button className="ac-btn" disabled={!aiReady||!checked.length||checked.length>24||!!busy} onClick={()=>void suggest()}><Sparkles size={15}/>{busy==='ai'?'豆包生成中…':'豆包建议 · '+checked.length}</button>
   </div>
   <div className="ac-names-list" key={page+'-'+query}>
    {show.map(p=><div key={p.id} className="ac-name">
     <label className="ac-consent"><input type="checkbox" disabled={!!busy} checked={checked.includes(p.id)} onChange={e=>select(e.target.checked?[...checked,p.id]:checked.filter(k=>k!==p.id))}/>
      <span><b>{p.name}</b><small>{p.code}　{Object.hasOwn(edits,p.id)&&edits[p.id]!==p.shortName?'待保存':p.custom?'已指定':'自动'}</small></span>
     </label>
     <input disabled={!!busy} type="text" aria-label={p.name+' 的简称'} title="2 至 3 个汉字、字母或数字" maxLength={6} value={edits[p.id]??p.shortName} placeholder="自动" onChange={e=>{change({...edits,[p.id]:e.target.value});say('');setError('')}}/>
    </div>)}
    {!show.length&&<p>{base.length?'没有匹配结果。':'还没有项目或委托。'}</p>}
   </div>
   {count>1&&<div className="ac-head"><button className="ac-btn" disabled={!!busy||page===0} onClick={()=>setPage(page-1)}>上一页</button>{page+1} / {count}<button className="ac-btn" disabled={!!busy||page===count-1} onClick={()=>setPage(page+1)}>下一页</button></div>}
   <p>{aiReady?'本页尚未指定的简称由豆包自动建议。只用名称，不上传排期、资料或预算。选中可重新生成。':'可以直接编辑简称。连接豆包后自动生成建议。'}每次最多保存 24 项。</p>
   {notice&&<p role="status">{notice}</p>}
   {(error||pending.length>24||checked.length>24)&&<p role="alert" className="ac-warning">{error||'最多 24 项，请分批处理。'}</p>}
   <footer>
    {checked.length>0&&<button type="button" disabled={!!busy} onClick={()=>select([])}>清除勾选</button>}
    <button className="ac-btn" disabled={!!busy} onClick={close}>返回</button>
    <button className="ac-btn ac-primary" disabled={!!busy||pending.length===0||pending.length>24} onClick={save}>{busy==='save'?'保存中…':'保存简称'+(pending.length?' · '+pending.length:'')}</button>
   </footer>
  </div>
 </CalendarModal>
}


function Screen({data,finish}:{data:State,finish:()=>void}){
 const current=data.screen||{};
 const [theme,setTheme]=useState(current.theme||'auto'),[label,setLabel]=useState(current.label||'工作日历'),[detail,setDetail]=useState(current.detail||'busy'),[days,setDays]=useState('7'),[link,setLink]=useState<Row|null>(null),[confirmed,setConfirmed]=useState(false);
 const [error,setError]=useState(''),[busy,setBusy]=useState(false),[copied,setCopied]=useState(false);
 async function save(revoke=false){
  if(busy)return;
  if((revoke||data.screen||link)&&!confirm(revoke?'撤销后，旧大屏下次刷新就会停止显示。确定撤销？':'生成新链接会让旧链接失效，确定继续？'))return;
  setBusy(true);setError('');
  try{
   const result=await api('/screen',revoke?{revoke:true}:{theme,detail,days,label,confirmTitles:confirmed});
   if(revoke)finish();else{setLink(result);setCopied(false)}
  }catch(e){setError(errText(e))}finally{setBusy(false)}
 }
 return <CalendarModal close={finish} title="日历大屏" busy={busy}>
  {link?<><div className={'ac-swatch ac-'+theme}><span>{label||'工作日历'}</span><strong>链接已生成</strong></div>
    <p>{link.local?'此链接只在本机有效。其他设备访问需部署 HTTPS 域名。':'在展示屏浏览器打开链接即可全屏查看。'} 链接仅展示一次，请及时复制。</p>
    <div className="ac-controls"><input aria-label="大屏链接" readOnly value={link.url} onFocus={e=>e.target.select()}/>
    <button className="ac-btn" disabled={busy} onClick={async()=>{try{await navigator.clipboard.writeText(link.url);setCopied(true)}catch{setError('请选中链接手动复制。')}}}>{copied?<Check size={16}/>:<Copy size={16}/>}{copied?'已复制':'复制'}</button></div>
    <p>{fmt(link.expiresAt)} 到期</p></>:<>
    <label>大屏标题<input maxLength={32} value={label} onChange={e=>setLabel(e.target.value)}/></label>
    <div className="ac-themes">{Object.entries({auto:'随时间',morning:'日出',sea:'晴海',forest:'森林',sunset:'落日',night:'夜幕'}).map(([key,v])=><button key={key} className={'ac-swatch ac-'+key} onClick={()=>setTheme(key)} aria-pressed={theme===key}>{v}{theme===key&&<Check size={16}/>}</button>)}</div>
    <div className="ac-fields"><label>可见内容<select value={detail} onChange={e=>{setDetail(e.target.value);setConfirmed(false)}}>
     <option value="busy">仅空忙</option><option value="phase">显示制作阶段</option><option value="short">项目简称与制作阶段</option><option value="title">显示项目和委托标题</option></select></label>
     <label>有效期<select value={days} onChange={e=>setDays(e.target.value)}>{[1,7,30,90].map(n=><option value={n} key={n}>{n} 天</option>)}</select></label></div>
    {detail==='short'&&<p>仅展示 2 至 3 字简称与标准阶段，例如「夏日 · 拍摄」。不会显示原名或具体工作标题。新建或改名的项目也会显示自动简称。可在全局日历顶部调整「项目简称」。</p>}
    {detail==='title'&&<p>格内显示简称与工作标题。鼠标悬停可见项目全名。若有保密项目，请改选其他模式。</p>}
    {['title','short'].includes(detail)&&<label className="ac-consent"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>我已检查{detail==='short'?'项目简称':'原名、简称和工作标题'}，无客户、预算及保密信息。</label>}
    <p>持有链接的人无需登录，可看本月已占用的日期及近期安排。个人标题、商务节点、客户跟进和财务数据不会展示。每分钟刷新，自动主题参考上海时段。</p>
    {data.screen&&<p className="ac-warning">现有链接于 {fmt(current.expiresAt)} 到期，重建将使旧链接失效。</p>}
  </>}
  {error&&<div className="ac-warning" role="alert">{error}</div>}
  <footer>{(link||data.screen)&&<button disabled={busy} className="ac-btn ac-danger" onClick={()=>save(true)}>撤销链接</button>}
   {link?<a className="ac-btn ac-primary" href={link.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={16}/>打开大屏</a>:<button disabled={busy||['title','short'].includes(detail)&&!confirmed} onClick={()=>save()} className="ac-btn ac-primary">{data.screen?'重建大屏链接':'生成大屏链接'}</button>}</footer>
 </CalendarModal>
}
function EditEvent({initial,data,close,commit,onOrders,onProject,onTax}:{onTax?:(id:string)=>void,initial:Row,data:State,close:()=>void,commit:(message:string,date:string)=>void,onOrders?:()=>void,onProject?:(id:string)=>void}){
 const isNew=!initial.id;
 const [form,setForm]=useState<Row>({...initial}),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const patch=(data:Row)=>{setForm(old=>({...old,...data}));setError('')};
 const {kind,start,end,scope='one',due,payDue}=form,task=kind==='task',order=kind==='order',personal=kind==='personal',follow=kind==='follow';
 const canEdit=isNew||initial.editable;
 const current=initial.original||initial;
 const duration=current.start?betweenDays(current.start,current.end):0;
 const valid=!!start&&end>=start;
 const moveStart=(s:string,scopeChange=scope)=>{
  let e=follow?s:s&&scopeChange!=='one'?shiftDay(s,duration):s&&start&&end>=start?shiftDay(s,betweenDays(start,end)):s;
  const auto=order&&s&&start?{due:shiftDay(due||end,betweenDays(start,s)),payDue:shiftDay(payDue||due||end,betweenDays(start,s))}:{};
  patch({start:s,end:e,scope:scopeChange,...auto});
 };
 const targets=useMemo(()=>!valid?[]:task&&!isNew?shiftProposal(data.events,current,start,end,scope):[{...form,busy:personal?form.reserve!==false&&!form.done:task||order}], [data.events,form,current,valid]);
 const conflicts=useMemo(()=>{const source=new Set(targets.map((t:Row)=>t.id));return data.events.filter(r=>!source.has(r.id)&&targets.some((t:Row)=>timeOverlap(t,r)))},[targets,data.events]);
 const [ack,setAck]=useState(false);
 useEffect(()=>setAck(false),[start,end,scope,form.fromTime,form.toTime,form.reserve,form.done]);
 async function save(remove=false){
  if(busy||!canEdit)return;
  if(remove&&!confirm('确定移除这个个人日程？'))return;
  setBusy(true);setError('');
  try{
   if(order){
    if(!confirm('确认向对方发送改期提议？双方确认后生效。'))return;
    await (window as any).filmledger.opc('/action',{action:'propose',id:form.orderId,version:form.version,requestId:crypto.randomUUID(),deltaCents:0,workStart:start,workEnd:end,due,payDue,note:form.reason||'调整委托工作日期'});
   }else if(task)await api('/task',{revision:data.revision,id:form.ref,projectId:form.projectId,phase:form.phase,title:form.title,start,end,scope,...(data.participants?.length?{assigneeId:form.assigneeId||''}:{}),tentative:!!form.tentative});
   else if(personal)await api('/personal',{personalVersion:data.personalVersion,id:form.ref,title:form.title,note:form.note,busy:form.reserve!==false,done:!!form.done,fromTime:form.fromTime,toTime:form.toTime,start,end,remove});
   else if(follow)await api('/follow',{id:form.ref,source:form.source,crmVersion:data.crmVersion,start});
   commit(remove?'日程已移除':order?'改期已提议，待对方确认':task?'已写入项目全周期排期':follow?'跟进日期已同步至 CRM':'已保存个人日程',order?current.start:start);
  }catch(e){setError(errText(e))}
  finally{setBusy(false)}
 }
 const title=isNew?'新增日程':order&&canEdit?'提议调整委托档期':canEdit?(personal?'编辑个人日程':task?'调整项目排期':'调整跟进时间'):'日程详情';
 return <CalendarModal title={title} close={close} busy={busy}>
 <form onSubmit={ev=>{ev.preventDefault();void save()}}>
 {isNew&&<div className="ac-switch">{[['personal','个人日程'],['task','项目节点']].map(([k,v])=><button type="button" key={k} disabled={k==='task'&&!data.projects.length} aria-pressed={kind===k} onClick={()=>patch({kind:k})}>{v}</button>)}</div>}
 {kind==='tax'&&<p>{initial.detail}。{initial.note} 请在「税务与月结」核对和登记。</p>}
 {task&&isNew&&<div className="ac-fields"><label>关联项目<select required value={form.projectId||''} onChange={e=>patch({projectId:e.target.value})}><option value="">选择进行中的项目</option>{data.projects.map(p=><option value={p.id} key={p.id}>{p.code} {p.name}</option>)}</select></label>
 <label>制作阶段<select value={form.phase} onChange={e=>patch({phase:e.target.value})}>{Object.keys(phases).map(k=><option key={k} value={k}>{phases[k]}</option>)}</select></label></div>}
 {isNew||personal?<label>日程名称<input required maxLength={96} placeholder={personal?'例如，摄影棚勘景':'例如，主视觉拍摄'} value={form.title||''} onChange={e=>patch({title:e.target.value})}/></label>:<div className="ac-edit-head"><small>{section(initial)} · {period(current)}</small><h4>{titles(initial)}</h4></div>}
 {task&&!isNew&&canEdit&&current.start&&<label>改期范围<select value={scope} onChange={e=>moveStart(start,e.target.value)}><option value="one">只调整这个节点</option><option value="tail">该日及以后的未完成节点</option><option value="all">平移整个项目的未完成排期</option></select></label>}
 {canEdit&&<div className="ac-fields">
  <label>{follow?'下次跟进':'开始日期'}<input required type="date" min="2000-01-01" max="2099-12-31" value={start} onChange={e=>moveStart(e.target.value)}/></label>
  {!follow&&<label>结束日期<input type="date" required disabled={scope!=='one'} min={start} max="2099-12-31" value={end} onChange={e=>patch({end:e.target.value,...(personal&&e.target.value!==start?{fromTime:'',toTime:''}:{})})}/></label>}
 </div>}
 {task&&canEdit&&<div className="ac-fields">{!!data.participants?.length&&<label>节点负责人<select value={form.assigneeId||''} onChange={e=>patch({assigneeId:e.target.value})}><option value="">暂未指定</option>{data.participants.map(person=><option key={person.id} value={person.id}>{person.name}</option>)}</select></label>}
   <label>档期状态<select value={form.tentative?'hold':'confirmed'} onChange={e=>patch({tentative:e.target.value==='hold'})}><option value="confirmed">已确认</option><option value="hold">暂占</option></select></label></div>}
 {task&&canEdit&&<><p>保存后同步到项目全周期，按日期推算的节点会重算。已完成、实际发生日和固定合同约定不变。</p>
 {scope!=='one'&&valid&&<div className="ac-review"><b>将调整 {targets.length} 个制作节点</b>{targets.map((t:Row)=><p key={t.id}>{titles(t)} · {period(t)}</p>)}</div>}</>}
 {personal&&<>{start===end&&<div className="ac-fields"><label>开始时刻（可选）<input type="time" value={form.fromTime||''} onChange={e=>patch({fromTime:e.target.value})}/></label>
 <label>结束时刻（可选）<input type="time" value={form.toTime||''} onChange={e=>patch({toTime:e.target.value})}/></label></div>}
 <label>备注<input maxLength={360} value={form.note||''} onChange={e=>patch({note:e.target.value})}/></label>
 <label className="ac-consent"><input type="checkbox" checked={form.reserve!==false} onChange={e=>patch({reserve:e.target.checked})}/>占用档期，接单时提醒我</label>
 {!isNew&&<label className="ac-consent"><input type="checkbox" checked={form.done} onChange={e=>patch({done:e.target.checked})}/>已完成，释放档期</label>}</>}
 {order&&canEdit&&<><div className="ac-fields"><label>约定交付日<input required type="date" min={end} max="2099-12-31" value={due||''} onChange={e=>patch({due:e.target.value})}/></label><label>约定付款日<input required type="date" min={due} max="2099-12-31" value={payDue||''} onChange={e=>patch({payDue:e.target.value})}/></label></div>
 <label>给对方的说明<input maxLength={220} value={form.reason||''} onChange={e=>patch({reason:e.target.value})} placeholder="调整委托工作日期"/></label>
 <p>不会修改金额。只有在对方同意后，新的档期和交付约定才生效。</p></>}
 {order&&!canEdit&&<p>{form.proposed?'已有变更待对方确认。':'请在协作单查看邀约或已完成的记录。'}</p>}
 {canEdit&&conflicts.length>0&&<div className="ac-warning"><CalendarConflicts rows={conflicts}/>
  <label className="ac-consent"><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)}/>已核对档期，仍可安排</label></div>}
 {error&&<div className="ac-warning" role="alert">{error}</div>}
 <footer>
 {personal&&!isNew&&<button type="button" className="ac-btn ac-danger" disabled={busy} onClick={()=>save(true)}><Trash2 size={15}/>移除</button>}
 {!isNew&&initial.projectId&&onProject&&<button className="ac-btn" type="button" onClick={()=>{close();onProject(initial.projectId)}}>项目全周期<ArrowUpRight size={14}/></button>}
 {kind==='tax'&&onTax&&<button type="button" className="ac-btn ac-primary" onClick={()=>{close();onTax(initial.ref)}}>查看税务提醒<ArrowUpRight size={14}/></button> }
 {form.orderId&&onOrders&&<button className="ac-btn" type="button" onClick={()=>{close();onOrders()}}>协作单<ArrowUpRight size={14}/></button>}
 {canEdit?<button className="ac-btn ac-primary" disabled={busy||!valid||conflicts.length>0&&!ack}>{busy?'保存中…':order?'发送改期提议':task?'保存到项目':follow?'更新跟进日期':'保存日程'}</button>:<button type="button" className="ac-btn" onClick={close}>关闭</button>}
 </footer></form></CalendarModal>
}

function Calendar({mini=false,...props}:Props&{mini?:boolean}){
 const today=calendarToday(),[key,setKey]=useState(()=>today),[mode,setMode]=useState(mini?'week':'month');
 const [filter,setFilter]=useState(''),[edit,setEdit]=useState<Row|null>(null),[showScreen,setShowScreen]=useState(false);
 const [showNames,setShowNames]=useState(false);
 useEffect(()=>{if(!mini&&props.focusDay?.day){setKey(props.focusDay.day);setFilter('')}},[mini,props.focusDay]);
 const {data:stored,loading,error,refresh}=useData(!!edit||showScreen||showNames,props.memory);
 const data=useMemo(()=>stored&&props.privateTax&&props.privateTax.revision>stored.revision?
   {...stored,events:props.privateTax.apply(stored.events)}:stored,[stored,props.privateTax]);
 const opened=useRef<Props['focusDay']>(undefined);
 useEffect(()=>{
  const target=props.focusDay;
  if(mini||!target?.event||opened.current===target||loading||!data||error||edit||showScreen||showNames)return;
  const row=data.events.find(e=>e.id===target.event&&e.kind==='task');
  opened.current=target;
  if(!row?.editable||!row.start){props.notify('节点已变化，请刷新日历。');return}
  setKey(row.start);setFilter('');setEdit(row);
 },[mini,props.focusDay,loading,data,error,edit,showScreen,showNames,props.notify]);
 const [over,setOver]=useState(''),drag=useRef<Row|null>(null);
 const dates=mode==='week'?week(key):gridDays(key);
 const events=data?.events||[];
 const selected=filter?events.filter(e=>e.kind===filter):events;
 const matches=(d:string)=>selected.filter(e=>e.start&&covers(e,d));
 const sameDay=(rows:Row[])=>rows.some((a,i)=>rows.slice(i+1).some(b=>timeOverlap(a,b)));
 const jump=(n:number)=>{
   const d=mode==='week'?shiftDay(key,n*7):new Date(Date.UTC(Number(key.slice(0,4)),Number(key.slice(5,7))-1+n,1)).toISOString().slice(0,10);
   if(d>='2000-01-01'&&d<='2099-12-31')setKey(d)
 };
 const add=()=>setEdit({kind:'personal',phase:'shoot',projectId:data?.projects.length===1?data.projects[0].id:'',start:key,end:key,reserve:true});
 const choose=(s:string)=>{if(s>='2000-01-01'&&s<='2099-12-31')setKey(s)};
 const done=(msg:string,day:string)=>{
  setEdit(null);choose(day);setFilter('');props.notify(msg);
  if(props.onReload)void Promise.resolve(props.onReload()).catch(()=>props.notify('已保存，请刷新工作台。'))
 };
 function drop(event:React.DragEvent<HTMLDivElement>,d:string){
  event.preventDefault();const old=drag.current;drag.current=null;setOver('');
  if(!old||old.start===d||!old.editable||d<'2000-01-01'||d>'2099-12-31')return;
  const delta=betweenDays(old.start,d);
  const changes=old.kind==='order'?{due:shiftDay(old.due,delta),payDue:shiftDay(old.payDue,delta)}:{};
  setEdit({...old,original:old,start:d,end:shiftDay(old.end,delta),...changes});
 }
 const rows=matches(key),upcoming=selected.filter(e=>e.start>key&&!e.done).slice(0,3),waiting=selected.filter(e=>!e.start&&e.editable);
 const involved=rows.filter(e=>rows.some(other=>timeOverlap(e,other))),days=dates.map(day=>({day,items:matches(day)}));
 const viewTitle=mode==='week'&&dates[0].slice(0,7)!==dates.at(-1)!.slice(0,7)
   ?short(dates[0])+' – '+short(dates[6]):key.slice(0,4)+' 年 '+Number(key.slice(5,7))+' 月';
 const display=useHomeText();
 const line=(r:Row)=><button key={r.id} className={'ac-line '+(r.done?'ac-done':'')} data-kind={r.kind} onClick={()=>setEdit(r)}>
   <span className="ac-dash"></span><span className="ac-line-copy"><small>{section(r)}　{period(r)}</small><strong title={display(titles(r))}>{display(mini&&r.shortName?r.shortName+' · '+r.title:titles(r))}</strong></span>
   {r.done?<Check size={15}/>:<ChevronRight size={15}/>}</button>;
 const nav=<div className="ac-controls">
  <button title="上一页" aria-label="上一页" className="ac-btn" onClick={()=>jump(-1)}><ChevronLeft size={15}/></button>
  <button className="ac-btn" onClick={()=>setKey(today)}>今天</button>
  <button title="下一页" aria-label="下一页" className="ac-btn" onClick={()=>jump(1)}><ChevronRight size={15}/></button>
 </div>;
 if(!data)return <section className="ac-calendar ac-empty">{loading?'正在读取全局排期…':error}<button className="ac-btn" disabled={loading} onClick={()=>refresh()}>刷新</button></section>;
 return <section className={'ac-calendar'+(mini?' ac-mini':'')} aria-label={mini?'本周排期':'工作日历'}>
 <div className="ac-heading"><div>{mini?<h2><CalendarDays size={18}/>工作排期</h2>:<h1>工作日历</h1>}
  {!mini&&<p>点日期查看当天工作，拖动日程可预览改期。制片节点与项目全周期同步。</p>}</div>
  <div className="ac-controls">
   {mini?<button className="ac-btn" onClick={props.onFull}>全部排期<ArrowUpRight size={16}/></button>:<>
    <button aria-label="刷新日历" className="ac-btn" disabled={loading} onClick={()=>refresh()}><RefreshCw size={15}/></button>
    {data.aliases&&<button className="ac-btn" onClick={()=>setShowNames(true)}><Tags size={15}/>项目简称</button>}
    <button className="ac-btn" onClick={()=>setShowScreen(true)}><Monitor size={16}/>日历大屏</button>
   </>}
   <button className="ac-btn ac-primary" onClick={add}><Plus size={16}/>新增日程</button>
  </div>
 </div>
  {loading&&<small role="status">正在同步排期…</small>}
 {(error||data.warning)&&<div className="ac-warning" role="status">{error?'正在显示上次排期。'+error:data.warning}</div>}
 <div className="ac-page">
  <section className="ac-main">
   <div className="ac-head"><div className="ac-controls">{!mini&&nav}<h3>{viewTitle}</h3></div>{mini?nav:
    <div className="ac-controls ac-view"><input aria-label="跳转日期" type="date" min="2000-01-01" max="2099-12-31" value={key} onChange={e=>choose(e.target.value)}/>
    <div className="ac-switch">{[['month','月'],['week','周'],['list','列表']].map(([v,t])=><button key={v} aria-pressed={mode===v} onClick={()=>setMode(v)}>{t}</button>)}</div></div>}
   </div>
   {!mini&&<div className="ac-categories">{['',...Object.keys(kinds)].map(k=><button key={k} data-kind={k} aria-pressed={filter===k} onClick={()=>setFilter(k)}>{k&&<i/>}{k?kinds[k]:'全部'}</button>)}<small><span className="ac-dot"/>同期有多项工作</small></div>}
   {mode==='list'?<div className="ac-list">
     {days.filter(d=>d.day.slice(0,7)===key.slice(0,7)&&d.items.length).map(({day,items})=><div className="ac-listrow" key={day}><button className="ac-day-tag" onClick={()=>choose(day)}>{format(day)} {dayOf(day)}</button><div>{items.map(line)}</div></div>)}
     {!days.some(d=>d.day.slice(0,7)===key.slice(0,7)&&d.items.length)&&<p className="ac-empty">本月暂无此类日程。</p>}
    </div>:<>
   {!mini&&<div className="ac-weekdays">{labels.map(d=><b key={d}>周{d}</b>)}</div>}
   <div className={'ac-grid'+(mode==='week'?' ac-week':'')}>
    {days.map(({day,items})=>{
      const clash=sameDay(items);
      return <div key={day} className={'ac-day'+(key===day?' ac-selected':'')+(day===today?' ac-today':'')+(mode==='month'&&day.slice(0,7)!==key.slice(0,7)?' ac-other':'')+(over===day?' ac-drop':'')}
       onClick={()=>choose(day)} onDragOver={e=>{if(drag.current){e.preventDefault();setOver(day)}}} onDrop={e=>drop(e,day)}>
       <button className="ac-day-select" aria-label={day+' '+items.length+' 项工作'} aria-pressed={day===key} onClick={e=>{e.stopPropagation();choose(day)}}>
        {mini&&<small>{dayOf(day)}</small>}<b>{Number(day.slice(8))}</b>{clash&&<span className="ac-dot" title="同期有多项工作"/>}
       </button>
       {mini?<div className="ac-pips">{items.slice(0,4).map(e=><i key={e.id} data-kind={e.kind}/>)}</div>:<>
        <div className="ac-tasks">{items.slice(0,mode==='week'?items.length:2).map(e=><button
          key={e.id} aria-label={titles(e)+' · '+period(e)} title={titles(e)+' · '+period(e)} className={'ac-event'+(e.done?' ac-done':'')+(e.pending?' ac-pending':'')}
          data-kind={e.kind} draggable={!!e.editable} onDragStart={ev=>{drag.current=e;ev.dataTransfer.setData('text/plain','日程');ev.dataTransfer.effectAllowed='move'}} onDragEnd={()=>{drag.current=null;setOver('')}}
          onClick={ev=>{ev.stopPropagation();setEdit(e)}}>{e.fromTime?e.fromTime+' ':''}{e.shortName?<><b className="ac-abbr">{e.shortName}</b><span className="ac-abbr-task">{e.title}</span></>:e.title}</button>)}
         {mode==='month'&&items.length>2&&<button className="ac-more" onClick={()=>choose(day)}>+{items.length-2} 项</button>}</div>
         <div className="ac-pips">{items.slice(0,4).map(e=><i key={e.id} data-kind={e.kind}/>)}</div>
       </>}
      </div>
    })}
   </div></>}
  </section>
  <aside className="ac-aside">
    <div className="ac-head"><h3>{key===today?'今天 ':''}{format(key)} <small>{dayOf(key)}</small></h3><button title="在当日新增" aria-label="在当日新增" className="ac-btn" onClick={add}><CalendarPlus size={15}/></button></div>
    {involved.length>0&&<div className="ac-warning"><CalendarConflicts key={key} rows={involved} onProject={props.onProject}/></div>}
    <div className="ac-today-list">{rows.length?rows.map(line):<p className="ac-empty"><Clock3 size={16}/> 这一天没有{filter?kinds[filter]:''}安排</p>}</div>
    {!mini&&<>
     {!!upcoming.length&&<><h4>接下来</h4>{upcoming.map(line)}</>}
     {!!waiting.length&&<details><summary>待排期 · {waiting.length} <ChevronDown size={14}/></summary>{waiting.map(line)}</details>}
     {data.orderSync&&<p>委托同步于 {fmt(data.orderSync)}</p>}
    </>}
  </aside>
 </div>
 {edit&&<EditEvent onTax={props.onTax} data={data} initial={edit} close={()=>setEdit(null)} commit={done} onProject={props.onProject} onOrders={props.onOrders}/>}
 {showNames&&data.aliases&&<AliasEditor initial={data.aliases} active={['short','title'].includes(data.screen?.detail)} finish={()=>setShowNames(false)}/>}
 {showScreen&&<Screen data={data} finish={()=>setShowScreen(false)}/>}
 </section>
}
export function CalendarMini(props:Props){return <Calendar {...props} mini/>}
export default function CalendarDesk(props:Props){return <Calendar {...props}/>}
