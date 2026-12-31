import {useEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import {CalendarClock,ChevronDown,ChevronRight,Check,RefreshCw,Settings2,Sparkles} from 'lucide-react';
import {DEFAULTS} from '../lib/ledger.mjs';
import {configureTaxProfile,taxCalendar,taxCalendarLabels} from '../lib/tax-profile.mjs';
import {taxDashboard,taxProfile,taxTimeline,taxToday} from '../lib/tax-reminders.mjs';
import './tax-reminders.css';

type Row=Record<string,any>;
type Profile={
 since?:string;vatType:'general'|'small'|'unknown'; vatCycle:'month'|'quarter'; citCycle:'month'|'quarter'|'off';
 pit:boolean;stamp:boolean;ad:boolean;leadDays:number;dates:Record<string,string>;done:Record<string,string>;
};
type Item={
 id:string;title:string;period:string;dueDate:string;source:string;detail:string;
 status:'overdue'|'today'|'soon'|'later'|'done';days:number;done:boolean;
};
type EvidenceRow={
 id:string;billId:string;title:string;party:string;date:string;amountFen:number;taxFen:number|null;
 reason:string;missing:boolean;pending:boolean;
};
type Evidence={
 year:number;asOf:string;periodStart:string;quarterMissingCount:number;quarterMissingFen:number;
 missingCount:number;missingFen:number;pendingCount:number;pendingFen:number;note:string;
 dueFen:number|null;possibleSavingFen:number|null;rows:EvidenceRow[];
};
type Dashboard={calendar:CalendarChoice;today:string;month:string;profile:Profile;periodProfile:Profile;events:Item[];evidence:Evidence;tips:string[]};
type Access={records:Row[];mutate?:(ops:Row[],reason?:string)=>Promise<boolean>;notify:(message:string)=>void};
type Props=Access&{
 targetId?:string;month:string;calc:Row;canAnalyze?:boolean;canConfigure?:boolean;canWrite?:boolean;
 onEdit?:(row:Row)=>void;onBill?:(id:string)=>void;
};
type CalendarChoice={enabled:boolean;kinds:string[]};
type Save=(profile:Profile,reason:string,calendar?:CalendarChoice)=>Promise<boolean>;
const identities={general:'一般纳税人',small:'小规模纳税人',unknown:'纳税人身份待设置'};
const cycle={month:'按月',quarter:'按季',off:'不提醒'};
const profileLabel=(p:Profile)=>identities[p.vatType]+(p.vatType==='unknown'?'':' · 增值税'+cycle[p.vatCycle]);
const money=(n:number|null)=>n==null?'待核对':'¥ '+(n/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
function useToday(){
 const [today,set]=useState(()=>taxToday());
 useEffect(()=>{
  const refresh=()=>{if(!document.hidden)set(taxToday())};
  const timer=window.setInterval(refresh,60000);
  document.addEventListener('visibilitychange',refresh);
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',refresh)};
 },[]);
 return today;
}
function useSave({records,mutate,notify}:Access){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const locked=useRef(false);
 async function save(profile:Profile,reason:string,calendar?:CalendarChoice){
  if(!mutate||locked.current)return false;
  locked.current=true;setBusy(true);setError('');
  try{
   const settings=records.find(r=>r.kind==='settings')||{...DEFAULTS,kind:'settings',id:'settings'};
   const ok=await mutate([{action:'save',record:{...settings,taxReminders:profile,...(calendar?{taxCalendar:calendar}:{})}}],reason);
   if(ok)notify(reason+'，未修改分录或提交申报。');
   else setError('未能保存。请核对权限、账套版本及页面提示后重试。');
   return ok;
  }catch{
   setError('保存状态待核实。请刷新工作台并核对设置后再试。');
   return false;
  }finally{
   locked.current=false;setBusy(false);
  }
 }
 return {busy,error,save,clear:()=>setError('')};
}
const due=(item:Item)=>!item.done&&item.status!=='later';
function tone(item?:Item){
 if(!item)return '';
 if(item.done)return 'done';
 if(item.status==='overdue')return 'danger';
 return due(item)?'warm':'';
}
function relative(item:Item){
 if(item.done)return '已登记';
 if(item.days<0)return '已过 '+Math.abs(item.days)+' 天 · 待核实';
 if(item.days===0)return '今天';
 return '还有 '+item.days+' 天';
}
export function TaxReminderBadge({records,onOpen}:{records:Row[];onOpen:()=>void}){
 const today=useToday();
 const items=useMemo(()=>(taxTimeline(records,today) as Item[]).filter(due),[records,today]);
 const setup=taxProfile(records).vatType==='unknown';
 const text=items.length?'税务提醒 · '+items.length+' 项待核对，'+items[0].title+' '+items[0].dueDate:setup?'税务提醒 · 请设置纳税人身份':'税务提醒 · 查看申报日程';
 return <button type="button" className="tr29-alert" data-tone={tone(items[0])} aria-label={text} title={text} onClick={onOpen}>
  <CalendarClock size={17}/><span>税务提醒</span>{!!items.length&&<b>{items.length}</b>}
 </button>;
}

function CalendarOptions({value,change,busy}:{value:CalendarChoice;change:(v:CalendarChoice)=>void;busy:boolean}){
 const [open,expand]=useState(false);
 const {enabled,kinds}=value;
 const all=Object.keys(taxCalendarLabels);
 return <fieldset className="tr29-calendar" disabled={busy} aria-label="税务提醒显示范围">
  <div className="tr29-between">
   <label className="tr29-check"><input type="checkbox" role="switch" checked={enabled} onChange={e=>{
    const active=e.target.checked;
    change({enabled:active,kinds:active&&!kinds.length?all:kinds});
    expand(active);
   }}/>加入全局日历和待办</label>
   {enabled&&<button type="button" aria-expanded={open} onClick={()=>expand(!open)}>
    {open?'收起范围':'选择事项'} · 已选 {kinds.length} 类{open?<ChevronDown size={16}/>:<ChevronRight size={16}/>}
   </button>}
  </div>
  <p>{enabled?'有权限的成员可在日历查看所选事项。临近或逾期未登记的事项进入首页待办。':'仅在税务提醒中查看日程。重新开启会保留选择。'}</p>
  {enabled&&open&&<>
   <div className="tr29-grid">
    {Object.entries(taxCalendarLabels).map(([key,label])=><label key={key} className="tr29-check">
     <input type="checkbox" checked={kinds.includes(key)} onChange={e=>change({enabled,kinds:e.target.checked?[...kinds,key]:kinds.filter(k=>k!==key)})}/>{label}
    </label>)}
   </div>
   <div className="tr29-between">
    <small>只显示适用的事项，不会公开到大屏或占用档期。</small>
    <button type="button" onClick={()=>change({enabled,kinds:kinds.length===all.length?[]:all})}>{kinds.length===all.length?'清空选择':'全部选择'}</button>
   </div>
  </>}
  {enabled&&!kinds.length&&<p role="alert">请至少选择一类事项，或关闭开关。</p>}
 </fieldset>;
}

function ProfileForm({profile,initial,busy,save,onClose}:{initial:CalendarChoice;profile:Profile;busy:boolean;save:Save;onClose:()=>void}){
 const [values,set]=useState(profile);
 const [calendar,setCalendar]=useState(initial);
 const [days,lead]=useState(String(profile.leadDays));
 const valid=/^([1-9]|[12]\d|30)$/.test(days)&&values.vatType!=='unknown'&&(!calendar.enabled||calendar.kinds.length>0);
 const edit=(patch:Partial<Profile>)=>set(current=>({...current,...patch}));
 async function submit(e:FormEvent){
  e.preventDefault();
  if(!valid||busy)return;
  const next=configureTaxProfile(profile,{...values,leadDays:Number(days)});
  if(await save(next,'已保存税务提醒设置',calendar))onClose();
 }
 return <form className="tr29-form" onSubmit={submit}>
  <CalendarOptions value={calendar} change={setCalendar} busy={busy}/>
  <div><h3>按税务机关核定信息设置</h3>
   <p>增值税身份与所得税的「小型微利企业」资格分开设置。后续变更从本月起生效，不改历史账务和税率。</p>
  </div>
  <div className="tr29-grid">
   <label>增值税纳税人身份
    <select aria-label="增值税纳税人身份" value={values.vatType} disabled={busy} required onChange={e=>{
     const vatType=e.target.value as Profile['vatType'];
     edit({vatType,vatCycle:vatType==='small'?'quarter':'month'});
    }}>
     <option value="unknown" disabled>请选择</option>
     <option value="general">一般纳税人</option><option value="small">小规模纳税人</option>
    </select>
   </label>
   <label>增值税申报周期<select aria-label="增值税申报周期" disabled={busy||values.vatType==='unknown'} value={values.vatCycle} onChange={e=>edit({vatCycle:e.target.value as Profile['vatCycle']})}>
    <option value="month">按月</option><option value="quarter">按季</option>
   </select></label>
   <label>企业所得税预缴<select aria-label="企业所得税预缴" disabled={busy} value={values.citCycle} onChange={e=>edit({citCycle:e.target.value as Profile['citCycle']})}>
    <option value="quarter">按季</option><option value="month">按月</option><option value="off">不提醒</option>
   </select></label>
   <label>提前提醒天数<input aria-label="提前提醒天数" type="number" inputMode="numeric" required min={1} max={30} step={1} disabled={busy} value={days} onChange={e=>lead(e.target.value)}/></label>
  </div>
  <fieldset disabled={busy}>
   <legend>其他适用税费</legend>
   <div className="tr29-grid">
    {([['pit','个人所得税扣缴（按月）'],['stamp','印花税（按季）'],['ad','文化事业建设费']] as const).map(([key,label])=>
     <label className="tr29-check" key={key}><input type="checkbox" checked={values[key]} onChange={e=>edit({[key]:e.target.checked})}/>{label}</label>
    )}
   </div>
   <p>文化事业建设费随增值税周期提醒。请按主管税务机关核定勾选，单纯摄制服务和广告发布业务请分别核实。</p>
  </fieldset>
  {values.citCycle==='off'&&<p data-tone="warm" className="tr29-note">关闭企业所得税预缴提醒后，年度汇算和汇算前的凭证复核也不再提醒。</p>}
  <div className="tr29-between">
   <small>提前 1 至 30 天提醒。调整周期前请先核对已办事项。</small>
   <div className="tr29-controls">
    <button type="button" disabled={busy} onClick={onClose}>取消</button>
    <button type="submit" className="tr29-primary" disabled={!valid||busy}>{busy?'保存中…':'保存提醒设置'}</button>
   </div>
  </div>
 </form>;
}
export function TaxReminderSettings(props:Access){
 const profile=taxProfile(props.records) as Profile;
 const [editing,edit]=useState(false);
 const {save,busy,error,clear}=useSave(props);
 return <section className="tr29" aria-label="税务提醒设置">
  <div className="tr29-between">
   <div><h2>税务提醒</h2><p>{profileLabel(profile)} · 到「税务与月结」查看日程和催票清单</p></div>
   {!editing&&props.mutate&&<button type="button" className={profile.vatType==='unknown'?'tr29-primary':'tr29-light'} onClick={()=>edit(true)}><Settings2 size={16}/>提醒设置</button>}
  </div>
  {editing&&<ProfileForm initial={taxCalendar(props.records)} key={JSON.stringify([profile,taxCalendar(props.records)])} profile={profile} busy={busy} save={save} onClose={()=>{edit(false);clear()}}/>}
  {error&&<p role="alert">{error}</p>}
 </section>;
}

function EventRow({item,profile,busy,save,focused,expanded,toggle}:{item:Item;profile:Profile;busy:boolean;save?:Save;focused:boolean;expanded:boolean;toggle:(flag:boolean)=>void}){
 const [date,change]=useState(profile.dates[item.id]||item.dueDate);
 const row=useRef<HTMLElement>(null);
 useEffect(()=>{
  if(!focused)return;
  const frame=requestAnimationFrame(()=>row.current?.scrollIntoView({block:'center'}));
  return()=>cancelAnimationFrame(frame);
 },[focused]);
 const manual=profile.dates[item.id];
 async function update(action:'date'|'reset'|'done'){
  if(busy||!save)return;
  const dates={...profile.dates},done={...profile.done};
  let reason='';
  if(action==='done'){
   if(item.done)delete done[item.id];
   else done[item.id]=taxToday();
   reason=item.done?'已撤销完成记录':'已登记完成';
  }else if(action==='reset'){
   delete dates[item.id];reason='已恢复参考日期';
  }else{
   if(!date||date===manual)return;
   dates[item.id]=date;reason='已更新核定期限';
  }
  if(await save({...profile,dates,done},reason+' · '+item.title+' '+item.period))toggle(false);
 }
 return <article className="tr29-row tr65-event" data-priority={tone(item)} data-active={expanded} ref={row}>
  <div>
   <div className="tr29-inline"><strong>{item.title}</strong><span className="tr29-flag" data-tone={tone(item)}>{relative(item)}</span></div>
   <small className="tr29-deadline">
    <time dateTime={item.dueDate}>{item.dueDate}</time><span>{item.source.startsWith("内部")?"内部核对":item.source}</span><span>所属期 {item.period}</span>
   </small>
  </div>
  <button type="button" aria-label={(expanded?'收起':'查看')+item.title+' '+item.period} aria-expanded={expanded} disabled={busy} onClick={()=>toggle(!expanded)}>
   {expanded?'收起':'查看'}{expanded?<ChevronDown size={15}/>:<ChevronRight size={15}/>}
  </button>
  {expanded&&<div className="tr29-wide tr29-highlight">
   <p>{item.detail}</p>
   {item.done&&<p className="tr29-note"><Check size={14}/> {profile.done[item.id]} 已在工作台登记完成，请以实际回执为准。</p>}
   {save&&<>
    {!item.done&&<details className="tr65-reschedule"><summary>调整日期 · {item.source}</summary><form className="tr29-inline tr29-note" onSubmit={e=>{e.preventDefault();void update('date')}}>
     <label>{item.source.startsWith('内部催票节点')?'调整内部日期':'税务机关核定期限'}<input type="date" min="2000-01-01" max="2099-12-31" value={date} required disabled={busy} onChange={e=>change(e.target.value)}/></label>
     <button type="submit" className="tr29-light" disabled={busy||!date||date===manual}>保存期限</button>
     {manual&&<button type="button" disabled={busy} onClick={()=>void update('reset')}>恢复参考日期</button>}
    </form></details>}
    <div className="tr29-between tr29-note">
     <small>实际办结后再登记。此操作仅更新工作台提醒。</small>
     <button type="button" className={item.done?'tr29-light':'tr29-primary'} disabled={busy} onClick={()=>void update('done')}>
      {item.done?'撤销完成记录':'登记已完成'}
     </button>
    </div>
   </>}
  </div>}
 </article>;
}
function Schedule({today,events,profile,busy,save,targetId}:{targetId?:string;today:string;events:Item[];profile:Profile;busy:boolean;save?:Save}){
 const [completed,history]=useState(()=>!!events.find(e=>e.id===targetId)?.done);
 const [selected,select]=useState(targetId||'');
 const [filter,choose]=useState('all');
 const rows=events.filter(item=>item.done===completed&&(completed||filter==='all'||(filter==='late'?item.days<0:filter==='today'?item.days===0:item.days>0&&item.days<=7)));
 const [limit,setLimit]=useState(()=>Math.max(4,rows.findIndex(e=>e.id===targetId)+1));
 const count=events.filter(item=>item.done!==completed).length;
 const queue=events.filter(item=>!item.done);
 const items=[['late','已过期',queue.filter(item=>item.days<0).length],['today','今天到期',queue.filter(item=>item.days===0).length],['week','未来 7 天',queue.filter(item=>item.days>0&&item.days<=7).length]] as const;
 useEffect(()=>{if(targetId){choose('all');select(targetId);history(!!events.find(e=>e.id===targetId)?.done)}},[targetId]);
 const upcoming=rows.findIndex(item=>item.days>=0);
 if(profile.vatType==='unknown')return null;
 return <>
  {!completed&&<div className="tr65-strip" role="group" aria-label="按时间筛选">{items.map(([key,title,total])=>
   <button type="button" key={key} data-period={key} disabled={busy} aria-pressed={filter===key} onClick={()=>{choose(filter===key?'all':key);select('');setLimit(4)}}>
    <span>{title}</span><b>{total}</b>
   </button>)}</div>}
  <div className="tr29-between tr65-context">
   <p>{completed?'已登记的事项仅供工作台核对。':today+' · 按日历日排列，申报期限以主管税务机关通知为准。'}</p>
   {filter!=='all'&&!completed&&<button type="button" disabled={busy} onClick={()=>{choose('all');setLimit(4)}}>全部日程</button>}
   {(completed||count>0)&&<button type="button" disabled={busy} onClick={()=>{history(!completed);select('');choose('all');setLimit(4)}}>
    {completed?'查看待办':'已登记'} {count}
   </button>}
  </div>
  <div className="tr29-note">
   {!completed&&upcoming>=limit&&<p className="tr29-empty">下个节点 {rows[upcoming].dueDate} · {rows[upcoming].title}</p>}
   {rows.slice(0,limit).map(item=><EventRow expanded={selected===item.id} toggle={v=>select(v?item.id:'')} focused={item.id===targetId} key={item.id} item={item} profile={profile} busy={busy} save={save}/>)}
   {!rows.length&&<p className="tr29-empty">{completed?'暂无已登记事项。':filter!=='all'?'这段时间没有待办。':'当前未列出待办，请核对纳税身份和税费种认定。'}</p>}
   {rows.length>limit&&<button type="button" onClick={()=>setLimit(n=>n+8)}>更多日程 · 还有 {rows.length-limit} 项<ChevronDown size={15}/></button>}
  </div>
 </>;
}
function EvidenceList({data,records,month,canWrite,onEdit,onBill}:Props&{data:Dashboard}){
 const {evidence:e,profile}=data;
 const [limit,setLimit]=useState(6);
 const [filter,select]=useState<'all'|'pending'|'missing'>('all');
 const rows=e.rows.filter(r=>filter==='all'||r[filter]);
 const general=profile.vatType==='general';
 const quarter=Math.ceil(Number(month.slice(-2))/3);
 const index=useMemo(()=>new Map(records.map(row=>[row.id,row])),[records]);
 return <>
  <h3>截至 {e.asOf} 的账内业务</h3>
  <div className="tr29-stats tr29-note">
   <div><small>{e.year} 年待补凭证 · {e.missingCount} 笔</small><strong>{money(e.missingFen)}</strong></div>
   <div><small>其中第 {quarter} 季度 · {e.quarterMissingCount} 笔</small><strong>{money(e.quarterMissingFen)}</strong></div>
   {general&&<>
    <div><small>待确认进项 · {e.pendingCount} 笔</small><strong>{money(e.pendingFen)}</strong></div>
    <div><small>按现有资料测算增值税</small><strong>{money(e.dueFen)}</strong></div>
    <div><small>核实抵扣后本期最多减少</small><strong>{money(e.possibleSavingFen)}</strong></div>
   </>}
  </div>
  <p className="tr29-note">{e.note}</p>
  {general&&<p>{e.periodStart} 至 {e.asOf}，未及时确认进项可能增加当期现金支出。后续能否抵扣仍须核实。</p>}
  {!!e.rows.length&&<div className="tr29-inline tr29-note">
   {(['all','missing','pending'] as const).filter(k=>k!=='pending'||general).map(k=>
    <button type="button" key={k} aria-pressed={filter===k} onClick={()=>{select(k);setLimit(6)}}>
     {{all:'全部',missing:'待补凭证',pending:'待确认进项'}[k]}
    </button>)}
  </div>}
  <div className="tr29-note">
   {rows.slice(0,limit).map((item,i)=>{
    const record=index.get(item.id);
    const billId=item.billId||(record?.kind==='projectReimbursement'?record.id:'');
    const go=canWrite&&(billId?onBill&&(()=>onBill(billId)):record&&onEdit&&(()=>onEdit(record)));
    return <article className="tr29-row" key={item.id+'-'+i}>
     <div>
      <strong>{item.party||item.title}</strong>
      <small>{item.date} · {item.party&&item.title?item.title+' · ':''}{money(item.amountFen)}{item.taxFen!=null&&general?' · 税额 '+money(item.taxFen):''}</small>
      <p>{item.reason}</p>
     </div>
     {go&&<button type="button" onClick={go}>核对原单<ChevronRight size={15}/></button>}
    </article>;
   })}
   {!rows.length&&<p className="tr29-empty">当前范围未发现待核凭证。请同时核对尚未录入工作台的业务。</p>}
   {rows.length>limit&&<button type="button" onClick={()=>setLimit(limit+12)}>查看更多 · 还有 {rows.length-limit} 笔<ChevronDown size={15}/></button>}
  </div>
 </>;
}

function Analysis({month,enabled,tips}:{month:string;enabled:boolean;tips:string[]}){
 const [message,set]=useState(''),[error,warn]=useState(''),[loading,busy]=useState(false);
 const request=useRef<AbortController|null>(null);
 useEffect(()=>()=>{request.current?.abort();request.current=null},[]);
 async function analyze(){
  if(!enabled||request.current)return;
  const controller=new AbortController();
  request.current=controller;busy(true);warn('');set('');
  const timeout=window.setTimeout(()=>controller.abort(),75000);
  try{
   const response:Response=await window.filmledger.workspaceFetch('/ledger/api/mobile/tax-reminders',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'analyze',month}),
    credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal
   });
   const body=await response.json().catch(()=>null);
   if(request.current!==controller)return;
   if(response.ok&&typeof body?.analysis==='string'&&body.analysis.trim())set(body.analysis);
   else if(response.status===403||response.status===401)warn('请核对工作台账号和财务权限。');
   else if(response.status===409)warn('请刷新账套，并核对「公司与设置」中的豆包连接或中台授权。');
   else if(response.status===429)warn('分析任务忙或请求已达限制，请稍后再试。');
   else warn('暂时无法分析。请核对豆包连接、可用额度或中台授权，当前仍可使用账本提示。');
  }catch{
   if(request.current===controller)warn('暂时未收到结果。请检查连接，稍后再试。');
  }finally{
   window.clearTimeout(timeout);
   if(request.current===controller){busy(false);request.current=null}
  }
 }
 return <div className="tr29-ai">
  <section>
   <h3>先看账本提示 · {month}</h3>
   {tips.length?<ul className="tr29-bullets">{tips.map((tip,i)=><li key={i}>{tip}</li>)}</ul>:<p>暂无额外提示，请继续核对电子税务局的申报要求。</p>}
  </section>
  <div className="tr29-highlight">
   <div className="tr29-between">
    <h3>豆包税务分析</h3>
    {enabled&&<button className="tr29-primary" type="button" onClick={()=>void analyze()} disabled={loading}>
     {loading?<RefreshCw size={16}/>:<Sparkles size={16}/>}{loading?'分析中…':message?'重新分析':'请豆包分析'}
    </button>}
   </div>
   <p>{enabled?'点击后仅发送纳税身份、申报周期、临近事项和汇总金额等信息，供豆包排列核对优先级。可能消耗额度。':'请先设置纳税人身份，由已连接豆包的正式工作台主账号发起分析。'}</p>
   {error&&<p role="alert">{error}</p>}
   {message&&<p className="tr29-note" role="status">{message}</p>}
  </div>
  <small>请财务复核业务事实、优惠资格与申报期间。建议仅供参考，不会自动申报、抵扣或改账。</small>
 </div>;
}

export default function TaxReminderDesk(props:Props){
 const {records,month,calc,canAnalyze,canConfigure,mutate}=props;
 const today=useToday();
 const start=String(calc.settings.startDate).slice(0,7);
 const previous=(Number(today.slice(0,4))-1)+'-12';
 const [annual,reviewYear]=useState(false);
 const period=annual&&previous>=start?previous:month;
 const available=period>=start&&period<=today.slice(0,7);
 const dashboard=useMemo<Dashboard>(()=>taxDashboard(records,{month:period,today,calc}) as Dashboard,[records,calc,period,today]);
 const {profile,events,evidence,tips}=dashboard;
 const [tab,select]=useState<'schedule'|'evidence'|'analysis'>('schedule');
 const [editing,edit]=useState(false);
 const {save,busy,error,clear}=useSave(props);
 const configure=!!canConfigure&&!!mutate;
 useEffect(()=>{
   if(!props.targetId||editing)return;
   if(props.targetId==='settings'&&configure)edit(true);
   else select(props.targetId==='evidence'?'evidence':'schedule');
 },[props.targetId,configure]);
 const ai=!!canAnalyze&&!!canConfigure&&profile.vatType!=='unknown'&&!!window.filmledger?.workspaceFetch;
 const urgent=events.filter(due).length;
 const count=available?evidence.rows.length:0;
 return <section className="tr29" aria-label="智能税务提醒">
  <div className="tr29-head">
   <div>
    <h2><CalendarClock size={18}/>税务提醒</h2>
    <small>{profileLabel(profile)}</small>
   </div>
   {configure&&!editing&&<button type="button" className={profile.vatType==='unknown'?'tr29-primary':'tr29-light'} onClick={()=>{clear();edit(true)}}><Settings2 size={16}/>提醒设置</button>}
  </div>
  {editing&&configure?<ProfileForm initial={taxCalendar(records)} key={JSON.stringify([profile,taxCalendar(records)])} profile={profile} busy={busy} save={save} onClose={()=>{edit(false);clear()}}/>:<>
   {profile.vatType==='unknown'&&<p className="tr29-note" data-tone="warm">{configure?'请先在「提醒设置」选择纳税人身份和申报周期，工作台会列出申报日期和核对事项。':'请管理员按核定信息设置纳税人身份和申报周期。'}</p>}
   <div className="tr29-tabs" role="group" aria-label="税务提醒内容">
    {([['schedule','申报日程',urgent],['evidence','催票清单',count],['analysis','AI 分析',0]] as const).map(([id,title,total])=>
     <button key={id} type="button" disabled={busy} aria-pressed={tab===id} aria-label={title} onClick={()=>{clear();select(id)}}>
      {title}{!!total&&<span>{total}</span>}
     </button>)}
   </div>
   {tab==='schedule'&&<Schedule targetId={props.targetId} today={today} events={events} profile={profile} busy={busy} save={configure?save:undefined}/>}
   {tab!=='schedule'&&<>
    {previous!==month&&<div className="tr29-range">
     <label>核对范围<select aria-label="核对范围" value={period} onChange={e=>reviewYear(e.target.value===previous)}>
      <option value={month}>所选账月 · {month}</option>
      <option value={previous} disabled={previous<start}>上一年度 · {previous.slice(0,4)}{previous<start?'（启用前）':''}</option>
     </select></label>
     {period!==month&&<small>上年度凭证按全年汇总，进项按年末所属期复核。</small>}
    </div>}
    {available&&profileLabel(dashboard.periodProfile)!==profileLabel(profile)&&<p className="tr29-note">此账月适用{profileLabel(dashboard.periodProfile)}</p>}
    {!available?<p className="tr29-empty">{period<start?'所选月份早于账套启用日。':'所选月份尚未开始。'}请切换至已发生业务的月份。</p>:
     tab==='evidence'&&<EvidenceList key={profile.vatType+period} {...props} month={period} data={{...dashboard,profile:dashboard.periodProfile}}/>}
   </>}
   {available&&<div hidden={tab!=='analysis'}>
    <Analysis key={JSON.stringify([period,ai,profile,tips,evidence.missingFen,evidence.pendingFen,evidence.dueFen,evidence.possibleSavingFen])}
     month={period} enabled={ai} tips={tips}/>
   </div>}
  </>}
  {error&&<p role="alert">{error}</p>}
 </section>;
}
