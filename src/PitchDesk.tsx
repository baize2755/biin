import {useEffect,useRef,useState,type FormEvent} from 'react';
import {createPortal} from 'react-dom';
import {splitCents} from '../lib/partnership-money.mjs';
import {ArrowLeft,ArrowRight,ArrowUpRight,CalendarDays,ChevronRight,FileClock,Plus,RefreshCw,Users,X} from 'lucide-react';

export const leadStages:Record<string,string>={brief:'需求沟通',proposal:'准备方案',submitted:'已提交',waiting:'待反馈',paused:'暂停',won:'已中选',lost:'未中选',cancelled:'已取消',converted:'已转商机',archived:'已归档'};
type Audience='local'|'network';
type Member={code:string;name:string};
type Link={leadId?:string;projectId?:string;id?:string;network?:boolean;timeline?:boolean;members?:Member[]};
type Field={key:string;label:string;kind:string;value:string;required:boolean;options:{label:string;value:string}[]};
type Action={kind:string;label:string;hint:string;fields:Field[];extra:Record<string,string>;section:string;subject:string};
type TextRow={title:string;text:string;id?:string};
type Pitch={
  id:string;version:number;source:string;title:string;code:string;owner:string;partner:boolean;inviteState:string;assignee:string;
  stage:string;next:string;due:string;todo:string;agreement:string;issue?:{note:string};linkedProject:string;
  mine?:{share:number;paid:number;due:number;service:number;collected:number};
  reserved:number;spent:number;paid:number;outstanding:number;remaining:number;estimated:number;prepaid:number;
  forms:Action[];rounds:{state:string;budgetCents:number;loss:string;solo:boolean;shares:{code:string;bps:number;state:string}[];amounts:number[];caps:number[];lines:{id:string;cents:number[]}[]}[];
  display:{tasks:TextRow[];headings:TextRow[];statement:TextRow[];entries:TextRow[];events:TextRow[]};
};
type Result={available:string;code:string;forms?:Action[];item?:Pitch;items?:Pitch[];lead?:{title:string;id:string};more:boolean};
const request=(data:Record<string,unknown>):Promise<Result>=>window.filmledger.opc('/pitches',data);
const money=(n:number)=>'¥'+(n/100).toLocaleString('zh-CN',{maximumFractionDigits:2});
const tabs={overview:'投入概况',tasks:'服务任务',agreement:'共担约定',payments:'收付核对',timeline:'推进时间线'};
type Tab=keyof typeof tabs;
const labels:Record<string,string>={pending:'待确认',active:'约定生效',declined:'已拒绝',accepted:'已接受',cancelled:'已取消'};
export function Stage({stage,open}:{stage:string;open?:()=>void}){
 const text=leadStages[stage]||stage;
 return open?<button type="button" className="pitch-stage" data-phase={stage} aria-label={text+'，查看推进时间线'} onClick={open}>{text}<ChevronRight size={12}/></button>:<span className="pitch-stage" data-phase={stage}>{text}</span>;
}
function memberName(code:string,self:string,members:Member[]){
 if(code===self)return '我方';
 const name=members.find(m=>m.code===code)?.name;
 return name&&name!==code?name+' · '+code:code;
}
type Plan={left:number;rows:string[][];caps:number[];error:string;solo:boolean};
function preview(values:Record<string,string>,self:string):Plan{
 const rows=values.people?values.people.split('\n').map(s=>s.split(' ')):[];
 const shares=rows.map(r=>({bps:Math.round(Number(r[1])*100)}));
 const left=10000-shares.reduce((v,m)=>v+m.bps,0);
 const budget=/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(values.budgetCents)?Math.round(Number(values.budgetCents)*100):0;
 const codes=rows.map(row=>row[0]).filter(Boolean);
 const error=codes.includes(self)?'我方份额会自动计算，无需填写自己的柏应号。':
   new Set(codes).size!==codes.length?'同一位伙伴只需添加一次。':
   left<=0?'请为发起方保留份额，伙伴比例合计须低于 100%。':
   rows.some(r=>r[0]&&!/^[1-9]\d{5}$/.test(r[0]))?'请填写 6 位柏应号。':
   rows.some(r=>r[1]&&(!/^(?:0|[1-9]\d?)(?:\.\d{1,2})?$/.test(r[1])||Number(r[1])<=0))?'比例应大于 0，最多两位小数。':
   values.budgetCents&&!budget?'请填写大于 0 的金额，最多九位整数和两位小数。':'';
 const caps=!error&&budget&&rows.every(([code,share])=>code&&share)?splitCents(budget,[{bps:left},...shares]):[];
 return {rows,left,caps,error,solo:values.loss==='owner'};
}
function PartnerLines({plan,members,onChange}:{plan:Plan;members:Member[];onChange:(v:string)=>void}){
 const {rows,left,caps,error,solo}=plan;
 function apply(next:string[][]){onChange(next.map(r=>r.join(' ')).join('\n'))}
 return <div className="pitch-people">
  <div className="pitch-row"><strong>合伙人</strong><button type="button" disabled={rows.length>=12} onClick={()=>apply([...rows,['','']])}><Plus size={14}/> 添加伙伴</button></div>
  {rows.map(([code,share],i)=><div className="pitch-party" key={i}>
    <div className="pitch-row">
      <input aria-label={'伙伴柏应号 '+(i+1)} list="pitch-members" maxLength={6} placeholder="6 位柏应号" required pattern="[1-9][0-9]{5}" inputMode="numeric" value={code} onChange={e=>apply(rows.map((r,j)=>i===j?[e.target.value.trim(),share]:r))}/>
      <input type="number" aria-label={'承担比例 '+(i+1)} min=".01" max="99.99" step=".01" inputMode="decimal" required placeholder="承担比例" value={share} onChange={e=>apply(rows.map((r,j)=>i===j?[code,e.target.value]:r))}/><span>%</span>
      <button type="button" aria-label={'移除伙伴 '+(i+1)} onClick={()=>apply(rows.filter((_,j)=>i!==j))}><X size={15}/></button>
    </div>
    <div className="pitch-row"><small>{members.find(m=>m.code===code)?.name||'伙伴 '+(i+1)}</small>
      {!!caps.length&&<span>{solo?'中选后上限':'承担上限'} {money(caps[i+1])}</span>}</div>
  </div>)}
  <datalist id="pitch-members">{members.map(m=><option key={m.code} value={m.code}>{m.name}</option>)}</datalist>
  <div className="pitch-estimate" aria-live="polite">
   {error?<p role="alert">{error}</p>:<>
    <div className="pitch-row"><b>我方承担 {left/100}%</b>{!!caps.length&&<strong>{solo?'中选后上限':'承担上限'} {money(caps[0])}</strong>}</div>
    <p>{!rows.length?'暂未邀请合伙人，仍可单独采购伙伴的服务。':solo?'未中选或取消时由我方承担全部已确认投入'+(caps.length?'，上限 '+money(caps.reduce((a,b)=>a+b,0)):'')+'。':'未中选也按上述比例分担。实际金额以验收为准。'}</p>
   </>}
  </div>
 </div>;
}
function PitchForm({action,back,submit,busy,members,self}:{action:Action;back:()=>void;submit:(values:Record<string,string>)=>void;busy:boolean;members:Member[];self:string}){
 const [values,change]=useState(()=>Object.fromEntries(action.fields.map(f=>[f.key,f.value])));
 const plan=preview(values,self);
 const send=(e:FormEvent)=>{e.preventDefault();e.stopPropagation();if(!plan.error)submit(values)};
 return <form className="pitch-form" onSubmit={send}>
  <h3>{action.label}</h3>
  {action.hint&&<p>{action.hint}</p>}
  {action.fields.map(f=>{
    const update=(v:string)=>change({...values,...('confirmed' in values?{confirmed:'false'}:{}),[f.key]:v});
    const common={required:f.required,value:values[f.key]||'',name:f.key};
    if(f.key==='people')return <PartnerLines key={f.key} members={members} plan={plan} onChange={update}/>;
    return <label key={f.key} className={'pitch-'+f.kind}>
      {f.kind!=='check'&&<span>{f.label}</span>}
      {f.kind==='check'?<><input type="checkbox" required name={f.key} checked={values[f.key]==='true'} onChange={e=>update(String(e.target.checked))}/>{f.label}</>:
       f.kind==='long'?<textarea rows={3} {...common} onChange={e=>update(e.target.value)}/>:
       f.kind==='choice'?<select {...common} onChange={e=>update(e.target.value)}>{f.options.map(a=><option key={a.value} value={a.value}>{(f.key==='assignee'||f.key==='to')&&a.value===a.label?memberName(a.value,self,members):a.label}</option>)}</select>:
       <input {...common} list={f.label.includes('柏应号')?'pitch-members':undefined} autoComplete="off" type={f.kind==='amount'?'number':f.kind} min={f.kind==='amount'?0.01:f.kind==='number'?1:undefined} step={f.kind==='amount'?.01:undefined} onChange={e=>update(e.target.value)}/>}
    </label>;
  })}
  {!action.fields.some(f=>f.key==='people')&&<datalist id="pitch-members">{members.map(m=><option key={m.code} value={m.code}>{m.name}</option>)}</datalist>}
  <div className="pitch-actions"><button type="button" onClick={back} disabled={busy}>返回</button><button className="pitch-primary" disabled={busy||!!plan.error}>{busy?'正在提交…':'确认 · '+action.label}</button></div>
 </form>;
}
function Content({p,tab,select,show,members}:{p:Pitch;members:Member[];tab:Tab;select:(t:Tab)=>void;show:(a:Action)=>void}){
 const labelsOf=(section:string,id='')=>p.forms.filter(a=>a.section===section&&a.subject===id);
 const actions=(section:string,id='')=>labelsOf(section,id).length>0&&<div className="pitch-actions">{labelsOf(section,id).map((a,i)=><button type="button" className={i===0?'pitch-primary':''} onClick={()=>show(a)} key={a.label}>{a.label}</button>)}</div>;
 const rows=(items:TextRow[],section='')=>items.map((e,i)=><article key={e.id||i}><strong>{e.title}</strong><p>{e.text}</p>{section&&actions(section,e.id)}</article>);
 const own=p.mine,has=p.partner;
 const scope=p.code==='local';
 const title=scope?'本工作室投入':p.rounds.length?labels[p.agreement]:'服务任务';
 const person=(code:string)=>memberName(code,p.code,members);
 return <>
  <div className="pitch-hero"><div className="pitch-row"><Stage stage={p.stage}/><span>{title}</span></div>
    <h3>{p.title}</h3><div>{[p.next,p.due,p.assignee&&p.assignee!=='local'?'负责人 '+person(p.assignee):''].filter(Boolean).join(' · ')||'暂无下一步安排'}</div>
    {p.todo&&<b>{p.todo}</b>}{p.issue&&<strong>异议核对中 · {p.issue.note}</strong>}
  </div>
  <nav aria-label="线索详情">{(Object.keys(tabs) as Tab[]).filter(t=>t!=='agreement'||p.rounds.length).map(t=><button type="button" aria-pressed={tab===t} key={t} onClick={()=>select(t)}>{tabs[t]}</button>)}</nav>
  {tab==='overview'&&<>
    {p.inviteState==='pending'&&p.agreement==='pending'&&<button type="button" className="pitch-primary" onClick={()=>select('agreement')}>查看并确认共担约定 <ArrowRight size={15}/></button>}
    {has&&<div className="pitch-summary">{[['已确认投入',p.spent],['我方承担',own?.share||0],['已承诺',p.reserved],['本轮可用',p.remaining],['已付（含预付）',p.paid],['验收后待付',p.outstanding]].map(([k,v])=><div key={k}>{k}<b>{money(Number(v))}</b></div>)}</div>}
    {has&&<p>工时估值 {money(p.estimated)}，未计入现金共担。预付 {money(p.prepaid)}。{!p.remaining&&'本轮预算已用满。'}</p>}
    {own&&own.service>0&&<article><strong>我方服务应收 {money(own.service)}</strong><p>实收 {money(own.collected)} · 合伙份额另算</p></article>}
    {actions('overview')}
    {p.linkedProject&&<p>已按原商机追溯至正式项目。前期投入单列，不会重复写入流水。</p>}
    {p.owner===p.code&&p.stage==='won'&&!p.linkedProject&&<p>在本地线索转商机、批准报价并赢单立项后，可关联原项目。</p>}
    {p.todo&&<button type="button" onClick={()=>select(p.todo==='确认收付'?'payments':p.todo.includes('约定')||p.issue?'agreement':'tasks')}>{p.todo} <ChevronRight size={15}/></button>}
    {p.display.events.length>0&&<><h4>最近进展</h4>{rows(p.display.events.slice(0,2))}</>}
  </>}
  {tab==='tasks'&&<>{actions('tasks')}{!p.display.tasks.length&&<p>尚无任务。可先登记提案、初稿、打样等投入。</p>}{rows(p.display.tasks,'task')}</>}
  {tab==='agreement'&&<>
    {p.rounds.map((r,i)=><article key={i}><div className="pitch-row"><strong>{p.display.headings[i].title}</strong><span>{labels[r.state]}</span></div>
     <p>{r.loss==='owner'?'未中选或取消由发起方独自承担':'未中选或取消仍按比例共担已确认投入'}</p>
     {r.shares.map((s,j)=><div className="pitch-row pitch-share" key={s.code}><b>{person(s.code)} · {r.solo?'原比例 ':''}{s.bps/100}%</b><span>{labels[s.state]}</span><strong>{r.state==='active'?money(r.amounts[j]):'上限 '+money(r.caps[j])}</strong></div>)}
     {r.solo&&<p>原约定为中选后按比例分担。当前按约定由发起方承担全部已确认投入。</p>}
     {r.lines.map(l=><details key={l.id}><summary>{p.display.tasks.find(t=>t.id===l.id)?.title} · 分担明细</summary>
       {l.cents.map((v,k)=><div key={k}>{person(r.shares[k].code)} · {money(v)}</div>)}</details>)}</article>)}
     {actions('agreement')}<p>接受前请核对各方比例与上限。补充约定只适用于后续支出。</p>
  </>}
  {tab==='payments'&&<><p>仅用于协作对账。正数待承担，垫付款、补款和服务费分别核对。不会自动付款或入账。</p>
    {rows(p.display.statement)}{actions('payments')}<h4>收付记录</h4>{!p.display.entries.length&&<p>暂无收付记录</p>}{rows(p.display.entries,'payment')}</>}
  {tab==='timeline'&&<>{actions('timeline')}<div className="pitch-line">{rows(p.display.events)}</div></>}
 </>;
}

export function PitchDialog({link,close}:{link:Link;close:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [scope,setScope]=useState<Audience>(link.network?'network':'local');
 const [data,set]=useState<Result>();
 const [tab,select]=useState<Tab>(link.timeline?'timeline':'overview');
 const [form,show]=useState<Action>();
 const [error,warn]=useState('');
 const [busy,spin]=useState(false);
 const [refresh,force]=useState(0);
 const last=useRef({body:'',requestId:''});
 const [partners,people]=useState<Member[]>(link.members||[]);
 useEffect(()=>{dialog.current?.showModal()},[]);
 useEffect(()=>{
   let live=true;
   spin(true);warn('');set(undefined);
   (async()=>{
     const args={leadId:link.leadId,projectId:link.projectId,audience:scope};
     const collection=link.id?null:await request({...args,kind:'list'});
     const id=link.id||collection?.items?.[0]?.id;
     const result=id?await request({kind:'detail',id,audience:scope}):collection!;
     if(live)set(result);
   })().catch(e=>{if(live)warn(e.message)}).finally(()=>{if(live)spin(false)});
   return ()=>{live=false};
 },[scope,refresh,link.id,link.leadId,link.projectId]);
 useEffect(()=>{
   if(!form||scope!=='network'||partners.length||!['create','task','terms'].includes(form.kind))return;
   let alive=true;
   window.filmledger.opc('/state').then((d:{members:Member[]})=>{if(alive)people(d.members||[])}).catch(()=>{});
   return ()=>{alive=false};
 },[form,scope]);
 const p=data?.item;
 useEffect(()=>{
   if(!p)return;
   window.dispatchEvent(new CustomEvent('biin-pitch-context',{detail:{id:p.id,audience:scope,title:p.title}}));
   return ()=>{window.dispatchEvent(new CustomEvent('biin-pitch-context'))};
 },[p,scope]);
 useEffect(()=>{if(dialog.current)dialog.current.scrollTop=0},[form,tab]);
 function back(){
   if(busy&&form)return;
   if(form){if(!confirm('放弃本次填写的内容？'))return;show(undefined);warn('');return}
   close();
 }
 async function submit(values:Record<string,string>){
   if(!form||busy||!data)return;
   const payload={audience:scope,kind:form.kind,expectedCode:data.code,...form.extra,id:p?.id,version:p?.version,values,
     leadId:p?.source||link.leadId||data.lead?.id};
   const body=JSON.stringify(payload);
   if(last.current.body!==body)last.current={body,requestId:crypto.randomUUID()};
   warn('');spin(true);
   try{
     const r=await request({...payload,requestId:last.current.requestId});
     set(r);show(undefined);if(form.kind==='create')select('agreement');
   }catch(e){warn((e as Error).message)}finally{spin(false)}
 }
 return createPortal(<dialog ref={dialog} className="pitch pitch-dialog" aria-label="线索协作" onCancel={e=>{e.preventDefault();back()}} onClick={e=>e.stopPropagation()}>
   <header className="pitch-row"><strong><Users size={17}/> 线索协作</strong>
     <div className="pitch-actions">{!form&&<button type="button" aria-label="刷新线索" disabled={busy} onClick={()=>force(x=>x+1)}><RefreshCw size={16}/></button>}<button type="button" onClick={back} aria-label={form?'返回':'关闭线索协作'}><X size={18}/></button></div>
   </header>
   {!form&&!link.id&&<nav aria-label="投入范围"><button type="button" aria-pressed={scope==='local'} onClick={()=>setScope('local')}>工作室内部</button><button type="button" aria-pressed={scope==='network'} onClick={()=>setScope('network')}>协作网络</button></nav>}
   {busy&&!form&&<p role="status">正在读取线索…</p>}
   {form?<PitchForm action={form} self={data?.code||''} busy={busy} members={partners} back={back} submit={submit}/>:p?<Content p={p} members={partners} tab={tab} select={select} show={show}/>:data&&<>
    <div className="pitch-hero"><h3>{data.lead?.title||'前期投入'}</h3><p>{!data.lead?'此项目没有关联已立项的原线索。':scope==='local'?'外部采购、内部酬劳或只记工时。这里的记录留在本工作室。':'与伙伴分担提案、设计或打样成本。接受邀请前不产生共担义务。'}</p>
     {data.forms?.map(f=><button type="button" className="pitch-primary" onClick={()=>show(f)} key={f.kind}>{f.label}<ArrowUpRight size={16}/></button>)}</div>
    {scope==='local'&&data.available&&<button type="button" onClick={()=>setScope('network')}>查看协作网络投入 <ChevronRight size={15}/></button>}
   </>}
   {error&&<p role="alert">{error}</p>}
 </dialog>,document.body);
}

export function PitchButton({children, ...link}:Link&{children?:string}){
 const [show,open]=useState(false);
 return <><button className="button pitch-launch" type="button" onClick={()=>open(true)}><FileClock size={15}/>{children||'前期投入与协作'}</button>{show&&<PitchDialog link={link} close={()=>open(false)}/>}</>;
}
export default function PitchBoard({members}:{members:Member[]}){
 const [result,set]=useState<Result>(),[offset,page]=useState(0),[reload,refresh]=useState(0);
 const [selected,open]=useState<Link>(),[filter,choose]=useState(''),[search,find]=useState('');
 const [error,warn]=useState(''),[picking,pick]=useState(false);
 const [view,showView]=useState(''),[through,byDate]=useState('');
 const clear=()=>{find('');page(0);choose('');showView('');byDate('')};
 useEffect(()=>{
   let live=true;set(undefined);warn('');
   request({kind:picking?'sources':'list',audience:'network',offset,...(picking?{search}:{board:{stage:filter,view,through}})})
    .then(d=>{if(live)set(d)}).catch(e=>{if(live)warn(e.message)});
   return ()=>{live=false};
 },[offset,reload,picking,picking?search:'',filter,view,through]);
 const list=(result?.items||[]).filter(p=>picking||[p.title,p.owner,memberName(p.owner,p.code,members),p.next,
   p.assignee&&memberName(p.assignee,p.code,members)].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
 return <section className="pitch pitch-board">
   <div className="pitch-row"><h3>{picking?'选择工作室线索':'协作线索'}</h3>
    <div className="pitch-actions"><button type="button" aria-label="刷新协作线索" onClick={()=>refresh(r=>r+1)}><RefreshCw size={15}/></button>
    <button type="button" className="pitch-primary" onClick={()=>{pick(!picking);clear()}}>{picking?<ArrowLeft size={15}/>:<Plus size={15}/>}{picking?'返回协作线索':'邀请协作'}</button></div></div>
   <p>{picking?'此处仅本人可见。确认共享内容后才发出邀请。':'仅显示已共享的线索。点阶段看进展，点卡片核对任务、投入和共担。'}</p>
   <div className="pitch-actions"><input type="search" aria-label="查找线索" value={search} maxLength={80} onChange={e=>{find(e.target.value);if(picking)page(0)}} placeholder={picking?'查找本地线索':'在本页搜索标题或柏应号'}/>
    {!picking&&<>
      <select aria-label="按阶段筛选" value={filter} onChange={e=>{choose(e.target.value);page(0)}}><option value="">全部阶段</option>{Object.entries(leadStages).slice(0,8).map(([s,t])=><option value={s} key={s}>{t}</option>)}</select>
      <select aria-label="按参与方式筛选" value={view} onChange={e=>{showView(e.target.value);page(0)}}><option value="">全部协作</option><option value="todo">待我处理</option><option value="mine">我方负责</option><option value="owner">我发起的</option></select>
      <label className="pitch-date">截至<input type="date" aria-label="截止日期及以前" value={through} onChange={e=>{byDate(e.target.value);page(0)}}/></label>
      {!!(search||filter||view||through)&&<button type="button" onClick={clear}>清除筛选</button>}
    </>}</div>
   {error?<p role="alert">{error}</p>:!result?<p>正在读取…</p>:!list.length?<p>{picking?'请先在「商务与客户」中记一条线索。':'暂无符合条件的协作线索。'}</p>:
    <div className="pitch-grid">{list.map(p=><article className="pitch-card" key={p.id}>
      <button type="button" className="pitch-face" onClick={()=>open(picking?{leadId:p.id,network:true,members}:{id:p.id,network:true,members})}>
        <strong>{p.title}</strong>
        <span>{picking?p.owner:p.todo||p.next||'查看详情'}</span>
        {!picking&&<small><CalendarDays size={13}/>{p.due||'未排期'} · {p.assignee?'负责人 '+memberName(p.assignee,p.code,members):p.owner===p.code?'我发起':memberName(p.owner,p.code,members)}</small>}
      </button>
      {!picking&&<Stage stage={p.stage} open={()=>open({id:p.id,network:true,timeline:true,members})}/>}
    </article>)}</div>}
   {(!!offset||result?.more)&&<div className="pitch-row"><button type="button" disabled={!offset} onClick={()=>page(offset-(picking?30:40))}>上一页</button><small>第 {Math.floor(offset/(picking?30:40))+1} 页</small><button type="button" disabled={!result?.more} onClick={()=>page(offset+(picking?30:40))}>下一页</button></div>}
   {selected&&<PitchDialog link={selected} close={()=>{open(undefined);refresh(n=>n+1)}}/>}
 </section>;
}
