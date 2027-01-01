import {useEffect,useLayoutEffect,useRef,useState,type ReactNode,type MutableRefObject} from 'react';
import {ArrowUp,ArrowUpRight,ArrowLeft,ChevronDown,Settings2,Square,Trash2,X,BookOpen,ShieldCheck,CalendarDays,WalletCards,ListChecks,AlignLeft,PanelsTopLeft} from 'lucide-react';

export type Source={page:string;label:string;id:string;pitch?:boolean;timeline?:boolean;month?:string};
type Choice={projectId?:string;label:string;text:string};
export type Scope={page:string;projectId?:string;leadId?:string;pitch?:{audience:string;id:string}};
type InsightCard={kind:'date'|'amount'|'count';label:string;value:string;detail:string;tone:'ink'|'attention'};
type Reply={
 cards?:InsightCard[];
 id:string;topic:string;scope:string;period?:string;summary:string;lines:string[];notice:string;
 prompts:string[];sources:Source[];choices:Choice[];used:string;shared?:string[];asOf:string;canAnalyze:boolean;
 analysis?:string;running:boolean;warning?:string;
};
type Turn={query:string;id:string;at:number;plain?:boolean;used?:string;reply?:Reply;analysis?:string;warning?:string;context:Scope};
type Settings={revision:number;ready:boolean;canManage:boolean;origin:string;model:string;enabled:boolean;
 source:string;financial:boolean;modules:string[];charge:string;changed?:boolean};
const options=[['calendar','排期'],['projects','项目'],['leads','线索'],['money','收支'],['tax','税务'],['pitch','共担']];
const privateData=['money','tax','pitch'];
async function request<T>(body:Record<string,unknown>,signal?:AbortSignal):Promise<T>{
 if(!window.filmledger?.workspaceFetch)throw Error('请连接工作台。');
 const response=await window.filmledger.workspaceFetch('/ledger/api/mobile/insights',{
   method:'POST',mode:'same-origin',redirect:'error',cache:'no-store',signal,
   headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
 });
 const data=await response.json().catch(()=>null);
 if(!response.ok||!data)throw Object.assign(Error(data?.error||'暂时无法使用经营问答，请核对工作台版本与连接。'),{status:response.status});
 return data;
}
export function InsightSettings({inline=false}:{inline?:boolean}){
 const [open,show]=useState(inline),[settings,set]=useState<Settings>(),[busy,pending]=useState(false);
 const [error,note]=useState(''),[saved,say]=useState('');
 const loaded=useRef(0);
 useEffect(()=>{
  if(!open)return;
  function read(){
   const n=++loaded.current;
   pending(true);note('');say('');
   request<Settings>({action:'settings'}).then(value=>{if(loaded.current===n)set(value)})
    .catch(e=>{if(loaded.current===n)note(e.message)}).finally(()=>{if(loaded.current===n)pending(false)});
  }
  read();
  window.addEventListener('biin-doubao-local',read);
  return ()=>{loaded.current++;window.removeEventListener('biin-doubao-local',read)};
 },[open]);
 function change(changes:Partial<Settings>){
  if(settings)set({...settings,...changes});
  note('');say('');
 }
 async function save(){
  if(!settings||busy)return;
  const {enabled,financial,modules,revision,origin}=settings;
  const n=++loaded.current;
  pending(true);say('');note('');
  try{
   const value=await request<Settings>({action:'configure',enabled,financial,modules,revision,origin});
   window.dispatchEvent(new Event('biin-insights-reset'));
   if(loaded.current===n){set(value);say(value.enabled?'已保存。只有需要分析时才会发送所选摘要。':'已关闭智能分析。仍可在工作台内查数。')}
  }catch(e:any){if(loaded.current===n)note(e.message)}finally{if(loaded.current===n)pending(false)}
 }
 const content=<div className="is-policy">
  <b>经营问答</b><p>点小星星核对排期、项目和收支。只读已保存且你有权查看的记录。对话临时保留 10 分钟，退出后不再显示。</p>
  {settings?.canManage&&<>
   <div className="is-service"><ShieldCheck size={17}/><div>{settings.source}<small>{settings.model} · {settings.charge}</small></div></div>
   {settings.changed&&<p role="status">服务来源已有变化，智能分析暂停。请重新核对。</p>}
   {!settings.ready&&<p>当前连接不可用，仍可查数。请在「公司与设置 → 豆包助手」核对连接。</p>}
   <label className="is-switch"><input type="checkbox" checked={settings.enabled} disabled={busy||!settings.enabled&&!settings.ready} onChange={e=>change({enabled:e.target.checked})}/>开启智能分析</label>
   <p>询问原因、需要评估或点「进一步分析」时，只发送所选模块的汇总指标。原问题、客户名和单据明细留在工作台。可能消耗服务额度，不影响已有识别功能。</p>
   {settings.enabled&&<>
     <label><input type="checkbox" disabled={busy} checked={settings.financial} onChange={e=>change({financial:e.target.checked,
       modules:e.target.checked?[...new Set([...settings.modules,...privateData])]:settings.modules.filter(k=>!privateData.includes(k))})}/>允许分析金额和财税状态</label>
     <div className="is-modules">{options.map(([key,label])=>{
      const locked=privateData.includes(key)&&!settings.financial;
      return <label key={key}><input type="checkbox" disabled={busy||locked} checked={!locked&&settings.modules.includes(key)}
       onChange={e=>change({modules:e.target.checked?[...settings.modules,key]:settings.modules.filter(k=>k!==key)})}/>{label}</label>
     })}</div>
     <p>分析项目回款和开票，需允许金额和财税状态，并同时选择收支、税务。每条回复会标明是否收到方舟分析。</p>
   </>}
   <button className="is-save" type="button" disabled={busy} onClick={()=>void save()}>保存问答设置</button>
  </>}
  {settings&&!settings.canManage&&<p>当前账号仅支持工作台内查数。主账号可以为自己的对话配置智能分析。</p>}
  {busy&&<small role="status">正在核对设置…</small>}{error&&<p role="alert">{error}</p>}{saved&&<p role="status">{saved}</p>}
 </div>;
 if(inline)return content;
 return <details className="is-config" onToggle={e=>{if(e.target===e.currentTarget)show(e.currentTarget.open)}}>
  <summary><Settings2 size={17}/>经营问答<span>查数与智能分析</span><ChevronDown size={16}/></summary>
  {open&&content}
 </details>;
}
function InsightFacts({result:r,plain,flip}:{result:Reply;plain:boolean;flip:()=>void}){
 const cards=r.cards??[],show=cards.length>0&&!plain;
 return <div className="is-facts">
   <p className="is-narrative">{r.summary}</p>
   {show&&<div className="is-board" role="group" aria-label="关键数据">
    {cards.map(({kind,label,value,detail,tone},index)=>{
      const Icon=kind==='date'?CalendarDays:kind==='amount'?WalletCards:ListChecks;
      return <div className={'is-tile '+kind+(tone==='attention'?' alert-tone':'')+(value.length>12?' long':'')} key={index}>
       <span><Icon size={index===0?16:14} aria-hidden="true"/>{label}</span>
       <b>{value}</b>
       {detail&&<small>{detail}</small>}
      </div>;
    })}
   </div>}
   {!show?r.lines.map((line,i)=><p key={i}>{line}</p>):<>
     {['leads','projects','calendar','tax'].includes(r.topic)&&r.lines.length>0&&
       <div className="is-events">{r.lines.slice(0,3).map((line,i)=><p key={i}>{line}</p>)}</div>}
   </>}
   {cards.length>0&&<button type="button" className="is-toggle-facts" onClick={flip}>
     {plain?<PanelsTopLeft size={13} aria-hidden="true"/>:<AlignLeft size={13} aria-hidden="true"/>}{plain?'查看卡片':'查看原文'}
   </button>}
 </div>;
}

export type Thread={turns:Turn[]};
export const insightLifespan=595000;
export function pruneTurns(rows:Turn[],now=Date.now()){
 return rows.filter(t=>now>=t.at&&now-t.at<insightLifespan).slice(-16);
}
function isPrivate({query,reply:r,analysis}:Turn){
 return !!r&&(privateData.includes(r.topic)||!!r.cards?.some(c=>c.kind==='amount'))||
   /[¥￥$€£]|(?:RMB|CNY|人民币)\s*[\d０-９]|[\d０-９][\d０-９,.，．]*\s*(?:[亿万千]元?|元|块钱)/i
     .test([query,r?.summary,...(r?.lines??[]),analysis,r?.notice,...(r?.prompts??[])].join(' '));
}
const hints=(scope:Scope)=>scope.pitch||scope.leadId?['我方承担多少？','我方垫付了多少？','我方服务费多少？']:
 scope.projectId?['这个项目整体情况怎么样？','回款还差多少，需要开票吗？帮我评估一下','本周排期？']:
 scope.page==='tax'?['本月税务还要核对什么？','本月要催哪些票？']:
 scope.page==='crm'?['这周跟进哪些线索？','按客户看中选率','按业务类型看中选率']:['明天我有活吗？','本月回款多少？','线索进展怎么样？'];

export function InsightPanel({cache,scope,scopeLabel,account,go,children}:{
 cache:MutableRefObject<Thread>;scope:Scope;scopeLabel:string;account:string;go?:(source:Source,period?:string)=>void;children:ReactNode
}){
 const [turns,render]=useState<Turn[]>([]),[busy,spin]=useState(false),[config,settings]=useState(false),[help,explain]=useState(false);
 const [draft,input]=useState(''),[unscoped,reset]=useState(false),[error,report]=useState(''),[restoring,restore]=useState(!!cache.current.turns.length);
 const area=useRef<HTMLDivElement>(null),live=useRef<{id:string;ctrl:AbortController}|null>(null);
 const [masked,hide]=useState(readPrivacy);
 const [shown,reveal]=useState<string[]>([]);
 const [narrow,compact]=useState(()=>window.matchMedia('(max-width:640px)').matches);
 const composer=useRef<HTMLTextAreaElement>(null);
 useEffect(()=>{
   const size=window.matchMedia('(max-width:640px)');
   const resize=()=>compact(size.matches);
   size.addEventListener('change',resize);
   return ()=>size.removeEventListener('change',resize);
 },[]);
 useLayoutEffect(()=>{
   const field=composer.current;
   if(!field)return;
   field.style.height='auto';
   field.style.height=field.scrollHeight+'px';
 },[draft,narrow,config,help]);
 function display(id:string){reveal(ids=>ids.includes(id)?ids.filter(k=>k!==id):[...ids.slice(-15),id])}
 const concealed=(t:Turn)=>masked&&isPrivate(t)&&!shown.includes(t.id);
 const target=unscoped?{page:scope.page}:scope;
 const latest=turns.at(-1),previous=!unscoped?[...turns].reverse().find(t=>t.reply)?.id:undefined;
 function update(change:(prior:Turn[])=>Turn[]){
  const next=pruneTurns(change(cache.current.turns));
  cache.current={turns:next};render(next);
 }
 function stop(detach=false){
   const current=live.current;
   if(!current)return;
   live.current=null;
   current.ctrl.abort();
   void request({action:'stop',id:current.id}).catch(()=>{});
   const rows=cache.current.turns.filter(t=>!!t.reply).map(t=>t.id===current.id?{...t,warning:'已停止。',used:'工作台核对 · 分析已停止'}:t);
   cache.current.turns=rows;
   if(!detach){render(rows);spin(false)}
 }
 function clear(){
   stop();update(()=>[]);input('');report('');reset(false);reveal([]);hide(readPrivacy());
   void request({action:'forget'}).catch(()=>{});
 }
 function readPrivacy(){try{return localStorage.getItem('biin.home.hideAmounts.'+account)==='1'}catch{return true}}
 useEffect(()=>{
  const sync=(e:StorageEvent)=>{
   if(e.key===null||e.key==='biin.home.hideAmounts.'+account){hide(readPrivacy());reveal([])}
  };
  const cover=()=>{if(document.hidden)reveal([])};
  document.addEventListener('visibilitychange',cover);
  window.addEventListener('storage',sync);
  return ()=>{document.removeEventListener('visibilitychange',cover);window.removeEventListener('storage',sync)};
 },[account]);
 useEffect(()=>{
  let current=true;
  const saved=cache.current;
  saved.turns=pruneTurns(saved.turns);
  if(saved.turns.length){
   void request<{valid:boolean}>({action:'resume',ids:saved.turns.map(t=>t.id)}).then(r=>{
    if(!current)return;
    if(saved===cache.current)update(rows=>r.valid?rows:[]);
   }).catch(()=>{if(current)update(()=>[])}).finally(()=>{if(current)restore(false)});
  }
  else restore(false);
  window.addEventListener('biin-insights-reset',clear);
  return ()=>{current=false;stop(true);window.removeEventListener('biin-insights-reset',clear)};
 },[]);
 useEffect(()=>{
   if(!turns.length)return;
   const trim=()=>{if(pruneTurns(cache.current.turns).length!==turns.length)update(t=>t)};
   const timer=setTimeout(trim,Math.max(0,turns[0].at+insightLifespan+25-Date.now()));
   document.addEventListener('visibilitychange',trim);
   return ()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',trim)};
 },[turns]);
 useEffect(()=>{
  const root=area.current;
  if(!root||!turns.length||config||help)return;
  const last=root.lastElementChild as HTMLElement|null;
  if(last&&(!latest?.analysis||last.getBoundingClientRect().bottom<root.getBoundingClientRect().bottom+90))
   root.scrollTop=last.offsetTop-root.offsetTop;
 },[latest?.id,latest?.reply,latest?.analysis,config,help]);
 async function ask(query:string,analyze?:boolean,override?:Scope){
  const text=query.trim();
  if(!text||restoring||live.current)return;
  const id=crypto.randomUUID(),ctrl=new AbortController(),context=override||target;
  live.current={id,ctrl};
  const patch=(changes:Partial<Turn>)=>update(prior=>prior.map(t=>t.id===id?{...t,...changes}:t));
  update(prior=>[...prior,{query:text,id,context,at:Date.now()}]);
  spin(true);report('');input(v=>v.trim()===text?'':v);settings(false);explain(false);
  try{
   const reply=await request<Reply>({action:'ask',id,text,analyze,previous,context},ctrl.signal);
   if(ctrl.signal.aborted)return;
   patch({reply,analysis:reply.analysis,warning:reply.warning});
   if(!reply.running)return;
   let value=reply.analysis||'',offset=value.length;
   while(!ctrl.signal.aborted){
    const part=await request<{chunk:string;offset:number;done:boolean;warning?:string;stopped:boolean;used?:string}>({action:'read',id,offset},ctrl.signal);
    if(ctrl.signal.aborted)return;
    if(typeof part.chunk!=='string'||part.offset!==offset+part.chunk.length||part.offset>16000)throw Error();
    value+=part.chunk;offset=part.offset;
    patch({analysis:value,warning:part.warning|| (part.stopped?'已停止。':''),used:part.used});
    if(part.done)break;
   }
  }catch(e:any){
   if(ctrl.signal.aborted)return;
   if([401,403,409].includes(e.status))update(()=>[]);
   else update(items=>items.filter(t=>t.reply).map(t=>t.id===id?{...t,used:'工作台核对 · 分析未完成'}:t));
   report(e.status?e.message:'工作台连接中断，请重新核对。');
   input(v=>v||text);
   void request({action:'stop',id}).catch(()=>{});
  }finally{if(live.current?.id===id){live.current=null;spin(false)}}
 }
 const guide=help||(!turns.length&&!narrow);
 const last=latest?.reply;
 const prompts=latest&&concealed(latest)?[]:last&&!unscoped?last.prompts:hints(target);
 const promptText=restoring?'正在核对会话…':'问问工作台…';
 return <div className="is-chat">
  <div className="is-tools">
   <button type="button" aria-label={config?'返回对话':'经营问答设置'} onClick={()=>settings(!config)} disabled={busy}>
    {config?<ArrowLeft size={18}/>:<Settings2 size={18}/>}{config?'返回':'设置'}
   </button>
   {!config&&<button type="button" className="is-context" disabled={!scopeLabel&&!turns.some(t=>t.reply)||busy} aria-pressed={!unscoped&&!!(scopeLabel||previous)} onClick={()=>reset(!unscoped)}><span>{unscoped||!scopeLabel&&!previous?'工作室':scopeLabel||(latest&&concealed(latest)?'当前范围':last?.scope)||'工作室'}</span>{!unscoped&&(scopeLabel||previous)&&<X size={13}/>}</button>}
   {(turns.length>0||narrow)&&!config&&<button type="button" title={help?'返回问答':'这页怎么用'} aria-label={help?'返回问答':'这页怎么用'} onClick={()=>explain(!help)}>
     {help?<ArrowLeft size={17}/>:<BookOpen size={17}/>}{narrow&&(help?'问答':'指引')}
   </button>}
   <button type="button" title="清空对话" aria-label="清空对话" disabled={restoring||!turns.length} onClick={clear}><Trash2 size={16}/></button>
  </div>
  {config?<div className="is-scroll"><InsightSettings inline/></div>:<>
   {guide&&<div className="is-scroll">{!turns.length&&!narrow&&<div className="is-intro">
    <span className="is-orb" aria-hidden="true"/><strong>想了解什么？</strong>
    <span>查排期、算回款、看线索进展</span>
   </div>}<div className="is-guide">{children}</div></div>}
   {!guide&&<div className="is-scroll" ref={area} role="log" aria-label="经营问答记录" aria-live="polite">
    {!turns.length&&!restoring&&<div className="is-welcome">
      <div className="is-intro">
       <span className="is-orb" aria-hidden="true"/>
       <strong>想了解什么？</strong>
       <span>{target.projectId?'从当前项目的进度、回款和开票问起。':'查排期、算回款、看线索进展。'}</span>
      </div>
      {prompts.map(p=><button key={p} type="button" onClick={()=>void ask(p)}>{p}<ArrowUpRight size={18} aria-hidden="true"/></button>)}
      <small>先在工作台核对记录。智能分析只使用获准的摘要。</small>
    </div>}
    {turns.map(turn=>{
     const {id,query,reply:r,analysis,warning,context}=turn;
     const privateReply=concealed(turn);
     return <article key={id}>
       <div className="is-q">{privateReply?'金额已隐藏':query}</div>
       {!r?<div className="is-thinking"><span className="is-orb"/>正在核对工作台…</div>:privateReply?
         <button className="is-hint" type="button" onClick={()=>display(id)}>仅显示这条金额</button>:<>
         <small>{r.scope} · {r.period||'本次查询'} · {new Date(r.asOf).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})} 核对</small>
         <small className="is-origin">{turn.used||r.used}</small>
         <InsightFacts result={r} plain={!!turn.plain} flip={()=>update(all=>all.map(t=>t.id===id?{...t,plain:!t.plain}:t))}/>
         {masked&&isPrivate(turn)&&<button type="button" className="is-hint" onClick={()=>display(id)}>隐藏这条金额</button>}
         {r.choices.length>0&&<div className="is-links">{r.choices.map((c,i)=><button key={i} type="button" disabled={busy}
          onClick={()=>void ask(c.text,undefined,c.projectId?{...target,projectId:c.projectId}:target)}>{c.label}</button>)}</div>}
         {r.notice&&<small>{r.notice}</small>}
         {r.sources.length>0&&<div className="is-links">{r.sources.map((s,i)=>go?
          <button key={i} type="button" disabled={busy} onClick={()=>go(s,r.period)}>{s.label}<ArrowUpRight size={15}/></button>:<small key={i}>来源 · {s.label}</small>)}</div>}
         {r.shared&&<div className="is-advice"><b><span className="is-orb"/>智能分析 · 供参考</b><p>{analysis||(!warning&&busy&&id===latest?.id?'正在整理建议…':'')}</p></div>}
         {warning&&<small role="status">{warning}</small>}
         {!!r.shared?.length&&<details className="is-use"><summary>查看分析依据</summary>{r.shared.map(x=><small key={x}>{x}</small>)}</details>}
         {r.canAnalyze&&!r.shared&&id===latest?.id&&<button type="button" className="is-hint" disabled={busy} onClick={()=>void ask(query,true,context)}>进一步分析</button>}
       </>}
     </article>
    })}
   </div>}
   {error&&<p role="alert">{error}</p>}
   {!busy&&!restoring&&(!narrow||!!turns.length&&!help)&&prompts.length>0&&<div className="is-suggestions">{prompts.map(p=><button key={p} type="button" onClick={()=>void ask(p)}>{p}</button>)}</div>}
   <form onSubmit={e=>{e.preventDefault();void ask(draft)}}>
    {narrow?<textarea aria-label="问小星星" ref={composer} rows={1} disabled={restoring} value={draft} maxLength={600} autoComplete="off"
      placeholder={promptText} enterKeyHint="send" onKeyDown={e=>{
       if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&e.keyCode!==229){e.preventDefault();void ask(draft)}
      }} onChange={e=>input(e.target.value)}/>:<input aria-label="问小星星" disabled={restoring} value={draft} maxLength={600} autoComplete="off"
      placeholder={promptText} onChange={e=>input(e.target.value)}/>}
    {busy?<button type="button" className="is-send" aria-label="停止回答" onClick={()=>stop()}><Square size={16}/></button>:
      <button className="is-send" type="submit" disabled={!draft.trim()||restoring} aria-label="发送问题"><ArrowUp size={19}/></button>}
   </form>
  </>}
 </div>;
}
