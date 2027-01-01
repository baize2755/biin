import React,{useEffect,useState,useRef} from 'react';
import {InsightPanel,insightLifespan,pruneTurns,type Scope,type Source,type Thread} from './InsightPanel';
import {createPortal} from 'react-dom';
import {X,CheckCircle2,Lightbulb,LoaderCircle} from 'lucide-react';
import {isGuideTopic,pageGuide} from '../lib/page-guides.mjs';

const aliases:Record<string,string>={
 reports:'report',invoices:'invoice',contact:'contactsForm',project:'projectForm',
 taxPeriod:'tax',employee:'people',payroll:'people',labor:'people',asset:'assets',adjustment:'entry'
};
function contextTopic(page:string,form?:string){
 if(form)return Object.hasOwn(aliases,form)?aliases[form]:form;
 return page==='reports'?'report':page==='invoices'?'invoice':page;
}
function starIcon(){
 return <svg viewBox="0 0 28 28" width="24" height="24" aria-hidden="true" fill="currentColor">
  <path d="M11.6 5.6Q12.8 15.1 22 16.4Q12.7 17.6 11.6 27Q10.3 17.6 1 16.4Q10.3 15.2 11.6 5.6" fill="#5763ce"/>
  <path d="M21 0Q21.9 5.3 27 6Q21.9 6.9 21 12Q20.2 6.9 15 6Q20.2 5.2 21 0" fill="#8d62df"/>
  <path d="M5 1Q5.5 4 8.5 4.5Q5.5 5 5 8Q4.5 5 1.5 4.5Q4.5 4 5 1" fill="#039ca2"/>
 </svg>
}

// Only stable screen identifiers are used. Never inspect field values, selected text or dialog titles.
function surface(){
 const dialogs=Array.from(document.querySelectorAll<HTMLElement>(
  'dialog[open]:not(.biin-star-panel), [role="dialog"][aria-modal="true"]'
 )).filter(node=>node.getClientRects().length);
 const target=dialogs.filter(node=>node.tagName==='DIALOG').at(-1)||dialogs.at(-1);
 if(!target)return null;
 // The trigger lives in the active header so a modal focus trap never makes help unreachable.
 return target.querySelector<HTMLElement>([
  ':scope > header',':scope > .drawer-header',':scope > .dialog-header',':scope > .acrm-dialog-head',
  ':scope > .gv-bar',':scope > .op-sheet-head',':scope > .wb-line',':scope > .bw-label',
  ':scope > .drv36-inner > header',':scope > .at-body > header',':scope > .drv > .drv-head > .drv-actions',
  ':scope > .pm > .pm-heading > .drv-actions',':scope > form > header',':scope > .modal-header'
 ].join(','));
}
const dialogTopics: [string,string][]=[
 ['.sl-modal','leadForm'],['.contract-modal','contracts'],['.reimburse-dialog','reimbursements'],
 ['.lc-workspace,.lc-sheet,.aacc-node','lifecycle'],['.qcc-dialog','contacts'],
 ['.bw-places','weather'],['.at-dialog','tasks'],['.jf-dialog','funds'],
 ['.drv-dialog,.drv36-organize','drive'],['.gv','planning'],['.wb-modal','website'],['.op-sheet-head','network']
];
function contextual(anchor:HTMLElement|null,fallback:string){
 if(fallback==='network'&&document.querySelector('.op-net .op-recovery')&&(!anchor||anchor.closest('dialog')?.querySelector('.op-recovery-id')))return 'networkRecovery';
 const calendar=anchor?.closest('.ac-dlg');
 if(calendar)return calendar.querySelector('input[type="date"]')?'eventForm':'calendar';
 for(const [selector,topic] of dialogTopics)if(anchor?.closest(selector))return topic;
 if(fallback==='settings'&&document.querySelector('#service-billing[open]'))return 'billing';
 if(fallback==='settings'&&document.querySelector('.bkp .ws-wizard, .bkp .ws-move, .bkp details[open]'))return 'backup';
 if(fallback==='network'&&document.querySelector('[data-biin-panel="partnerships"]'))return 'partnerships';
 return isGuideTopic(fallback)?fallback:'general';
}

type Props={page:string,form?:string,remote:boolean;account:string;projectId?:string;projectName?:string;go:(s:Source,period?:string)=>void};
export default function WorkspaceStar({page,form,remote,account,projectId,projectName,go}:Props){
 const cache=useRef<Thread>({turns:[]});
 const [pitch,share]=useState<{id:string;audience:string;title:string}>();
 const [lead,focus]=useState<{id:string;title:string}>();
 useEffect(()=>{
  const shared=(e:Event)=>share((e as CustomEvent).detail),privateLead=(e:Event)=>focus((e as CustomEvent).detail);
  const reset=()=>{cache.current={turns:[]}};
  window.addEventListener('biin-pitch-context',shared);
  window.addEventListener('biin-lead-context',privateLead);
  window.addEventListener('biin-insights-reset',reset);
  return ()=>{
    window.removeEventListener('biin-pitch-context',shared);
    window.removeEventListener('biin-lead-context',privateLead);
    window.removeEventListener('biin-insights-reset',reset);
  };
 },[]);
 const scope:Scope={page,projectId,leadId:lead?.id,pitch:pitch?{id:pitch.id,audience:pitch.audience}:undefined};
 const [host,setHost]=useState<HTMLElement|null>(null);
 const [topic,setTopic]=useState('');
 const field=useRef<HTMLElement|null>(null);
 function close(){
  const previous=field.current;
  field.current=null;
  setTopic('');
  if(previous)requestAnimationFrame(()=>{if(previous.isConnected)previous.focus({preventScroll:true})});
 }
 useEffect(()=>{
  let frame=0;
  const find=()=>{frame=0;setHost(surface())};
  find();
  const observer=new MutationObserver(()=>{if(!frame)frame=requestAnimationFrame(find)});
  observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['open','aria-modal']});
  return()=>{observer.disconnect();cancelAnimationFrame(frame)};
 },[]);
 useEffect(()=>setTopic(''),[page,form,host]);
 useEffect(()=>{
  if(topic)return;
  let timer:ReturnType<typeof setTimeout>;
  const prune=()=>{
   const turns=pruneTurns(cache.current.turns);
   cache.current={turns};
   if(turns.length)timer=setTimeout(prune,Math.max(100,turns[0].at+insightLifespan-Date.now()));
  };
  prune();
  return ()=>clearTimeout(timer);
 },[topic]);
 const trigger=<button type="button" className="biin-star-trigger" aria-haspopup="dialog" aria-label="小星星操作提示"
  title="小星星 · 经营问答与操作提示" onPointerDown={()=>{
    const current=document.activeElement;
    field.current=current instanceof HTMLElement&&current.matches('input,textarea,select,[contenteditable=true]')?current:null;
  }} onClick={event=>{
    event.stopPropagation();
    setTopic(contextual(host,contextTopic(page,form)));
  }}>{starIcon()}</button>;
 return <>{host?createPortal(trigger,host):trigger}
  {topic&&createPortal(<GuidePanel key={topic} topic={topic} remote={remote&&topic!=='networkRecovery'&&topic!=='billing'} close={close}
  insights={remote?{cache,account,scope,scopeLabel:pitch?.title||lead?.title||projectName||(projectId?'当前项目':''),
    go:host||form||['project','lifecycle'].includes(page)?undefined:(s,period)=>{close();go(s,period)}}:undefined}/>,document.body)}
 </>;
}

function GuidePanel({topic,remote,close,insights}:{topic:string,remote:boolean,close:()=>void;insights?:Omit<React.ComponentProps<typeof InsightPanel>,'children'>}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [title,step,check]=topic==='billing'?['服务点与订单','先核对柏应号和服务单价。充值后可在「我的订单」核对付款和申请开票。','支付后暂未到账时请查询原订单。中台核验成功后自动入账，切勿重复付款。']:pageGuide(topic);
 const [canAsk,enable]=useState(false),[busy,wait]=useState(false),[example,setExample]=useState(''),[error,note]=useState('');
 const request=useRef<AbortController|null>(null);
 async function read(generate=false){
  if(!remote||request.current||!window.filmledger?.workspaceFetch)return;
  const controller=new AbortController();
  request.current=controller;
  wait(generate);note('');
  try{
   const url='/ledger/api/mobile/guide'+(generate?'':'?topic='+encodeURIComponent(topic));
   const response=await window.filmledger.workspaceFetch(url,{
    signal:controller.signal,mode:'same-origin',redirect:'error',cache:'no-store',
    ...(generate?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({topic})}:{})
   });
   if(!response.ok)throw new Error(response.status===429?'稍后再试':'不可用');
   const data=await response.json();
   if(controller.signal.aborted)return;
   enable(data.canAsk===true);
   if(generate){
    if(data.ai!==true||typeof data.summary!=='string'||!data.summary.trim())throw Error();
    setExample(data.summary);
   }
  }catch(e){
   if(generate&&!controller.signal.aborted)note((e as Error)?.message==='稍后再试'?'请求较频繁，稍后再试。':'暂时无法生成示例，可以继续使用上面的提示。');
  }finally{
   if(request.current===controller){request.current=null;wait(false)}
  }
 }
 useEffect(()=>{
  const panel=dialog.current!;
  panel.showModal();
  void read();
  // A fixed modal follows the layout viewport. Keep the composer above the phone keyboard.
  const viewport=insights?window.visualViewport:null;
  function fit(){
    if(!viewport)return;
    const visible=Math.max(0,window.innerHeight-viewport.height-viewport.offsetTop);
    panel.style.setProperty('--is-bottom',Math.ceil(visible)+'px');
    panel.style.setProperty('--is-height',Math.floor(viewport.height-12)+'px');
    panel.classList.toggle('is-short',viewport.height<475);
  }
  fit();
  viewport?.addEventListener('resize',fit);
  viewport?.addEventListener('scroll',fit);
  return()=>{
   viewport?.removeEventListener('scroll',fit);
   viewport?.removeEventListener('resize',fit);
   request.current?.abort();request.current=null;panel.close()
  };
 },[]);
 const guide=<>
   <h2 id="biin-star-heading">{title}</h2>
   <h3><Lightbulb/>怎么做</h3><p>{step}</p>
   <h3><CheckCircle2/>注意事项</h3><p>{check}</p>
   <div aria-live="polite">{example&&<section><b>AI 示例</b><p>{example}</p></section>}
    {error&&<p role="status">{error}</p>}</div>
   {canAsk&&!example&&<footer>
     <button type="button" disabled={busy} onClick={()=>void read(true)}>{busy?<><LoaderCircle className="spin"/>正在整理…</>:'生成 AI 示例'}</button>
     <small>只发送页面主题和通用提示，不读取你填写的内容。生成示例可能消耗豆包额度。</small>
   </footer>}
 </>;
 return <dialog className={'biin-star-panel'+(insights?' is-panel':'')} aria-labelledby={insights?'is-heading':'biin-star-heading'} ref={dialog}
  onCancel={e=>{e.preventDefault();close()}} onClick={e=>{e.stopPropagation();if(e.target===dialog.current)close()}}
  onKeyDown={e=>e.stopPropagation()}>
  <div className="biin-star-inner">
   <header>{starIcon()}<span id="is-heading">{insights?'小星星 · 经营问答':'小星星 · 操作提示'}</span>
    <button aria-label="关闭操作提示" type="button" onClick={close}><X size={19}/></button>
   </header>
   {insights?<InsightPanel {...insights}>{guide}</InsightPanel>:guide}
  </div>
 </dialog>
}
