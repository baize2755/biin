import {useEffect,useRef,useState,type ReactNode,type MutableRefObject} from 'react';
import {ArrowUp,ArrowUpRight,ArrowLeft,ChevronDown,Settings2,Square,Trash2,X,BookOpen,ShieldCheck,CalendarDays,WalletCards,ListChecks,AlignLeft,PanelsTopLeft} from 'lucide-react';

export type Source={page:string;label:string;id:string;pitch?:boolean;timeline?:boolean;month?:string};
type Choice={projectId?:string;label:string;text:string};
export type Scope={page:string;projectId?:string;leadId?:string;pitch?:{audience:string;id:string}};
type InsightCard={kind:'date'|'amount'|'count';label:string;value:string;detail:string;tone:'ink'|'attention'};
type Reply={
 cards?:InsightCard[];
 id:string;topic:string;scope:string;period?:string;summary:string;lines:string[];notice:string;
 prompts:string[];sources:Source[];choices:Choice[];used:string;shared?:string[];asOf:string;canAnalyze:boolean;
 analysis?:string;running:boolean;
};
type Turn={query:string;id:string;reply?:Reply;analysis?:string;warning?:string;context:Scope};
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
   <p>询问原因、建议或点「进一步分析」时，只发送所选模块的汇总指标。原问题、客户名和单据明细留在工作台。可能消耗服务额度，不影响已有识别功能。</p>
   {settings.enabled&&<>
     <label><input type="checkbox" disabled={busy} checked={settings.financial} onChange={e=>change({financial:e.target.checked,
       modules:e.target.checked?[...new Set([...settings.modules,...privateData])]:settings.modules.filter(k=>!privateData.includes(k))})}/>允许分析金额和财税状态</label>
     <div className="is-modules">{options.map(([key,label])=>{
      const locked=privateData.includes(key)&&!settings.financial;
      return <label key={key}><input type="checkbox" disabled={busy||locked} checked={!locked&&settings.modules.includes(key)}
       onChange={e=>change({modules:e.target.checked?[...settings.modules,key]:settings.modules.filter(k=>k!==key)})}/>{label}</label>
     })}</div>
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
function InsightFacts({result:r}:{result:Reply}){
 const [plain,setPlain]=useState(false);
 const cards=r.cards??[],show=cards.length>0&&!plain;
 return <div className="is-facts">
   {show?<div className="is-board" role="group" aria-label="关键数据">
    {cards.map(({kind,label,value,detail,tone},index)=>{
      const Icon=kind==='date'?CalendarDays:kind==='amount'?WalletCards:ListChecks;
      return <div className={'is-tile '+kind+(tone==='attention'?' alert-tone':'')+(value.length>12?' long':'')} key={index}>
       <span><Icon size={index===0?16:14} aria-hidden="true"/>{label}</span>
       <b>{value}</b>
       {detail&&<small>{detail}</small>}
      </div>;
    })}
   </div>:<strong>{r.summary}</strong>}
   {!show?r.lines.map((line,i)=><p key={i}>{line}</p>):<>
     {['leads','projects','calendar','tax'].includes(r.topic)&&r.lines.length>0&&
       <div className="is-events">{r.lines.slice(0,3).map((line,i)=><p key={i}>{line}</p>)}</div>}
   </>}
   {cards.length>0&&<button type="button" className="is-toggle-facts" onClick={()=>setPlain(v=>!v)}>
     {plain?<PanelsTopLeft size={13} aria-hidden="true"/>:<AlignLeft size={13} aria-hidden="true"/>}{plain?'查看卡片':'查看原文'}
   </button>}
 </div>;
}

export type Thread={turns:Turn[];at:number};
const hints=(scope:Scope)=>scope.pitch||scope.leadId?['我方承担多少？','我方垫付了多少？','我方服务费多少？']:
 scope.projectId?['这个项目的进度？','这单还有多少钱没回来？','本周排期？']:
 scope.page==='tax'?['本月税务还要核对什么？','本月要催哪些票？']:
 scope.page==='crm'?['这周跟进哪些线索？','按客户看中选率','按业务类型看中选率']:['明天我有活吗？','本月回款多少？','线索进展怎么样？'];

export function InsightPanel({cache,scope,scopeLabel,account,go,children}:{
 cache:MutableRefObject<Thread>;scope:Scope;scopeLabel:string;account:string;go?:(source:Source,period?:string)=>void;children:ReactNode
}){
 const [turns,render]=useState<Turn[]>([]),[busy,spin]=useState(false),[config,settings]=useState(false),[help,explain]=useState(false);
 const [draft,input]=useState(''),[unscoped,reset]=useState(false),[error,report]=useState(''),[restoring,restore]=useState(!!cache.current.turns.length);
 const area=useRef<HTMLDivElement>(null),live=useRef<{id:string;ctrl:AbortController}|null>(null);
 const [masked,hide]=useState(()=>{try{return localStorage.getItem('biin.home.hideAmounts.'+account)==='1'}catch{return false}});
 const target=unscoped?{page:scope.page}:scope;
 const latest=turns.at(-1),previous=!unscoped?[...turns].reverse().find(t=>t.reply)?.id:undefined;
 function update(change:(prior:Turn[])=>Turn[]){
  const next=change(cache.current.turns).slice(-16);
  cache.current={turns:next,at:Date.now()};render(next);
 }
 function stop(detach=false){
   const current=live.current;
   if(!current)return;
   live.current=null;
   current.ctrl.abort();
   void request({action:'stop',id:current.id}).catch(()=>{});
   const rows=cache.current.turns.filter(t=>!!t.reply).map(t=>t.id===current.id?{...t,warning:'已停止。'}:t);
   cache.current.turns=rows;
   if(!detach){render(rows);spin(false)}
 }
 function clear(){
   stop();update(()=>[]);input('');report('');reset(false);hide(readPrivacy());
   void request({action:'forget'}).catch(()=>{});
 }
 function readPrivacy(){try{return localStorage.getItem('biin.home.hideAmounts.'+account)==='1'}catch{return false}}
 useEffect(()=>{
  let current=true;
  const saved=cache.current;
  if(saved.turns.length){
   void request<{valid:boolean}>({action:'resume',ids:saved.turns.map(t=>t.id)}).then(r=>{
    if(!current)return;
    if(r.valid&&saved===cache.current&&Date.now()-saved.at<600000)render(saved.turns);else update(()=>[]);
   }).catch(()=>{if(current)update(()=>[])}).finally(()=>{if(current)restore(false)});
  }
  window.addEventListener('biin-insights-reset',clear);
  return ()=>{current=false;stop(true);window.removeEventListener('biin-insights-reset',clear)};
 },[]);
 useEffect(()=>{
   if(!turns.length)return;
   const timer=setTimeout(clear,Math.max(0,600000-(Date.now()-cache.current.at)));
   return ()=>clearTimeout(timer);
 },[turns]);
 useEffect(()=>{
  const root=area.current;
  if(!root||!turns.length||config||help)return;
  const last=root.lastElementChild as HTMLElement|null;
  if(last&&(!latest?.analysis||last.getBoundingClientRect().bottom<root.getBoundingClientRect().bottom+90))
   root.scrollTop=last.offsetTop-root.offsetTop;
 },[turns,config,help]);
 async function ask(query:string,analyze?:boolean,override?:Scope){
  const text=query.trim();
  if(!text||restoring||live.current)return;
  const id=crypto.randomUUID(),ctrl=new AbortController(),context=override||target;
  live.current={id,ctrl};
  const patch=(changes:Partial<Turn>)=>update(prior=>prior.map(t=>t.id===id?{...t,...changes}:t));
  update(prior=>[...prior,{query:text,id,context}]);
  spin(true);report('');input('');settings(false);explain(false);
  try{
   const reply=await request<Reply>({action:'ask',id,text,analyze,previous,context},ctrl.signal);
   if(ctrl.signal.aborted)return;
   patch({reply,analysis:reply.analysis});reset(false);
   if(!reply.running)return;
   let value=reply.analysis||'',offset=value.length;
   while(!ctrl.signal.aborted){
    const part=await request<{chunk:string;offset:number;done:boolean;warning?:string;stopped:boolean}>({action:'read',id,offset},ctrl.signal);
    if(ctrl.signal.aborted)return;
    value+=part.chunk;offset=part.offset;
    patch({analysis:value,warning:part.warning|| (part.stopped?'已停止。':'')});
    if(part.done)break;
   }
  }catch(e:any){
   if(ctrl.signal.aborted)return;
   if([401,403,409].includes(e.status))update(()=>[]);
   else update(items=>items.filter(t=>t.reply));
   report(e.status?e.message:'工作台连接中断，请重新核对。');
   input(text);
   void request({action:'stop',id}).catch(()=>{});
  }finally{if(live.current?.id===id){live.current=null;spin(false)}}
 }
 const guide=turns.length?help:true;
 const last=latest?.reply;
 const prompts=last?last.prompts:hints(target);
 return <div className="is-chat">
  <div className="is-tools">
   <button type="button" aria-label={config?'返回对话':'经营问答设置'} onClick={()=>settings(!config)} disabled={busy}>
    {config?<ArrowLeft size={18}/>:<Settings2 size={18}/>}{config?'返回':'设置'}
   </button>
   {!config&&<button type="button" className="is-context" disabled={!scopeLabel&&!previous||busy} onClick={()=>reset(!unscoped)}>{unscoped||!scopeLabel&&!previous?'工作室':scopeLabel||last?.scope||'工作室'}{!unscoped&&(scopeLabel||previous)&&<X size={13}/>}</button>}
   {turns.length>0&&!config&&<button type="button" title="这页怎么用" aria-label="这页怎么用" onClick={()=>explain(!help)}><BookOpen size={17}/></button>}
   <button type="button" title="清空对话" aria-label="清空对话" disabled={restoring||!turns.length} onClick={clear}><Trash2 size={16}/></button>
  </div>
  {config?<div className="is-scroll"><InsightSettings inline/></div>:<>
   {guide&&<div className="is-scroll">{!turns.length&&<div className="is-intro">
    <span className="is-orb" aria-hidden="true"/><strong>想了解什么？</strong>
    <span>查排期、算回款、看线索进展</span>
   </div>}<div className="is-guide">{children}</div></div>}
   {!guide&&<div className="is-scroll" ref={area} role="log" aria-label="经营问答记录" aria-live="polite">
    {turns.map(({id,query,reply:r,analysis,warning,context})=>{
     const privateReply=masked&&(!!r&&(privateData.includes(r.topic)||!!r.cards?.some(c=>c.kind==='amount'))||
       /[¥￥$€£]|\d[\d,，]*(?:\.\d+)?\s*[万亿千]?元/.test(query+' '+(r?.lines??[]).join(' ')));
     return <article key={id}>
       <div className="is-q">{privateReply?'金额已隐藏':query}</div>
       {!r?<div className="is-thinking"><span className="is-orb"/>正在核对工作台…</div>:privateReply?
         <button className="is-hint" type="button" onClick={()=>hide(false)}>本次显示经营金额</button>:<>
         <small>{r.scope} · {r.period||'本次查询'} · {new Date(r.asOf).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})} 核对</small>
         <InsightFacts result={r}/>
         {r.choices.length>0&&<div className="is-links">{r.choices.map((c,i)=><button key={i} type="button" disabled={busy}
          onClick={()=>void ask(c.text,undefined,c.projectId?{...target,projectId:c.projectId}:target)}>{c.label}</button>)}</div>}
         {r.notice&&<small>{r.notice}</small>}
         {r.sources.length>0&&<div className="is-links">{r.sources.map((s,i)=>go?
          <button key={i} type="button" disabled={busy} onClick={()=>go(s,r.period)}>{s.label}<ArrowUpRight size={15}/></button>:<small key={i}>来源 · {s.label}</small>)}</div>}
         {r.shared&&<div className="is-advice"><b><span className="is-orb"/>智能分析 · 供参考</b><p>{analysis||(!warning&&busy&&id===latest?.id?'正在整理建议…':'')}</p></div>}
         {warning&&<small role="status">{warning}</small>}
         <details className="is-use"><summary>本次用到了什么</summary><small>{r.used}</small>{r.shared?.map(x=><small key={x}>{x}</small>)}</details>
         {r.canAnalyze&&!r.shared&&id===latest?.id&&<button type="button" className="is-hint" disabled={busy} onClick={()=>void ask(query,true,context)}>进一步分析</button>}
       </>}
     </article>
    })}
   </div>}
   {error&&<p role="alert">{error}</p>}
   {!busy&&!restoring&&<div className="is-suggestions">{prompts.map(p=><button key={p} type="button" onClick={()=>void ask(p)}>{p}</button>)}</div>}
   <form onSubmit={e=>{e.preventDefault();void ask(draft)}}>
    <input aria-label="问小星星" disabled={restoring} value={draft} maxLength={600} autoComplete="off"
      placeholder={restoring?'正在核对会话…':'问问工作台…'} onChange={e=>input(e.target.value)}/>
    {busy?<button type="button" className="is-send" aria-label="停止回答" onClick={()=>stop()}><Square size={16}/></button>:
      <button className="is-send" type="submit" disabled={!draft.trim()||restoring} aria-label="发送问题"><ArrowUp size={19}/></button>}
   </form>
  </>}
 </div>;
}
