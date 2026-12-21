import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {Check,ChevronDown,LoaderCircle,Pencil,RefreshCw,Sparkles,Users} from 'lucide-react';
import type {Stage} from './PartnershipBudget';
import type {Plan,SavedPlan} from './ProjectPlanner';

type Overview={summary:string;steps:string[];roles:string[];risks:string[]};
export type Assessment={
 status:'idle'|'queued'|'running'|'done'|'failed'|'cancelled'|'unconfigured';
 version:number;taskId?:string;error?:string;overview?:Overview;draft?:SavedPlan;
 result?:{
  overview:Overview;budget:{summary:string;budgetCents:number;revenueCents:number;stages:Stage[]};
  planner:{input:{projectId:string;name:string;codes:string[];files:string[]};result:Plan}|null
 };
};
type Props={projectId:string};
const errorMessage=(e:unknown)=>e instanceof Error?e.message:'项目评估暂时不可用。';
const pending=(state?:string)=>state==='queued'||state==='running';
const setup='请在工作台设置中连接豆包，再重新评估。';
export function readAssessment(projectId:string):Promise<Assessment>{
 return window.filmledger.opc('/assessment',{action:'read',projectId});
}

// A single subscription to TaskCenter serves the whole project grid.
const subscribers=new Set<()=>void>();
let active=new Set<string>();
function onTasks(event:Event){
 const tasks=(event as CustomEvent<{kind:string;status:string;projectId:string}[]>).detail;
 active=new Set(tasks.filter(t=>t.kind==='assessment'&&pending(t.status)).map(t=>t.projectId));
 subscribers.forEach(update=>update());
}
function subscribe(update:()=>void){
 subscribers.add(update);
 if(subscribers.size===1){
  window.addEventListener('baice-task-list',onTasks);
  window.dispatchEvent(new Event('baice-tasks-change'));
 }
 return ()=>{
  subscribers.delete(update);
  if(!subscribers.size){window.removeEventListener('baice-task-list',onTasks);active.clear()}
 };
}
export function AssessmentAction({projectId,disabled=false}:Props&{disabled?:boolean}){
 const [sending,lock]=useState(false),[error,warn]=useState('');
 const running=useSyncExternalStore(subscribe,()=>active.has(projectId));
 const busy=running||sending||disabled;
 async function start(){
  if(busy)return;
  lock(true);warn('');
  try{
   const state:Assessment=await window.filmledger.opc('/assessment',{action:'start',projectId});
   if(state.status==='unconfigured')warn(setup);
   else if(state.error&&!pending(state.status))warn(state.error);
   window.dispatchEvent(new Event('baice-tasks-change'));
   window.dispatchEvent(new Event('baice-assessments-change'));
  }catch(e){warn(errorMessage(e))}finally{lock(false)}
 }
 return <div className="pa-action">
  <button type="button" disabled={busy} onClick={()=>void start()} aria-live="polite">
   {busy?<><LoaderCircle size={15}/>正在评估</>:<><RefreshCw size={15}/>重新评估该项目</>}
  </button>
  {error&&<small role="alert">{error}</small>}
 </div>
}
const rows=(text:string)=>text.split('\n').map(line=>line.trim()).filter(Boolean);
function editorState(overview:Overview,version:number){
 return {version,summary:overview.summary,steps:overview.steps.join('\n'),roles:overview.roles.join('\n'),risks:overview.risks.join('\n')};
}
function Content({value}:{value:Overview}){
 return <div className="pa-content">
  <p>{value.summary}</p>
  {value.roles.length>0&&<div className="pa-roles">{value.roles.map((r,i)=><span key={i}>{r}</span>)}</div>}
  {value.steps.length>0&&<ol>{value.steps.map((s,i)=><li key={i}>{s}</li>)}</ol>}
  {value.risks.length>0&&<div className="pa-risks"><b>需要留意</b>{value.risks.map((r,i)=><p key={i}>{r}</p>)}</div>}
 </div>
}
export function ProjectAssessment({projectId}:Props){
 const [state,show]=useState<Assessment>(),[error,warn]=useState(''),[saving,lock]=useState(false);
 const [draft,edit]=useState<ReturnType<typeof editorState>>();
 const request=useRef(0);
 useEffect(()=>{
  function refresh(){
   const id=++request.current;
   readAssessment(projectId).then(value=>{if(id===request.current)show(value)})
    .catch(e=>{if(id===request.current)warn(errorMessage(e))});
  }
  refresh();
  window.addEventListener('baice-assessments-change',refresh);
  return ()=>{request.current++;window.removeEventListener('baice-assessments-change',refresh)};
 },[projectId]);
 const result=state?.result,overview=state?.overview||result?.overview;
 const running=pending(state?.status);
 const plan=result?.planner?.result;
 const team=Array.isArray(state?.draft?.orders)?state.draft.orders:plan?.orders;
 const matched=team?.map(order=>plan?.partners.find(p=>p.code===order?.code)?.name).filter(Boolean);
 const changed=draft&&state&&state.version!==draft.version;
 const use=(value:Overview)=>{warn('');edit(editorState(value,state!.version))};
 async function save(){
  if(saving||!draft)return;
  const overview={summary:draft.summary.trim(),roles:rows(draft.roles),steps:rows(draft.steps),risks:rows(draft.risks)};
  if(!overview.summary||[overview.steps,overview.roles,overview.risks].some(group=>group.length>12||group.some(line=>line.length>250))){
   warn('请填写项目思路。岗位、执行步骤和风险各最多 12 行，每行不超过 250 字。');return;
  }
  lock(true);warn('');
  try{
   const updated=await window.filmledger.opc('/assessment',{action:'edit',projectId,version:draft.version,overview});
   request.current++;show(updated);edit(undefined);
   window.dispatchEvent(new Event('baice-assessments-change'));
  }catch(e){
   warn(errorMessage(e));
   window.dispatchEvent(new Event('baice-assessments-change'));
  }finally{lock(false)}
 }
 return <section className="pt-root pa-review" aria-label="项目评估">
  <div className="pt-row">
   <b className="pa-heading"><Sparkles/>项目总览</b>
   {overview&&!draft&&<button type="button" className="pt-btn pt-text" onClick={()=>use(overview)}><Pencil/>编辑总览</button>}
  </div>
  <div role="status">
   {running?<small>豆包正在整理预算和分工，可以先处理其他工作。</small>:
    state?.status==='unconfigured'?<small>{setup}</small>:
    state?.status==='failed'||state?.status==='cancelled'?<small>{state.error||'本次评估未完成。'}{result&&' 下方保留上次方案。'}</small>:
    !result&&state?<small>重新评估可按最新项目资料生成预算和分工草稿。</small>:null}
  </div>
  {draft?<fieldset className="pt-stack" disabled={saving}>
   <label>项目思路<textarea rows={4} maxLength={1500} value={draft.summary} onChange={e=>edit({...draft,summary:e.target.value})}/></label>
   <small>下列各项每行填写一条。</small>
   {([['roles','建议岗位'],['steps','执行步骤'],['risks','需要留意']] as const).map(([k,title])=>
    <label key={k}>{title}<textarea rows={3} value={draft[k]} onChange={e=>edit({...draft,[k]:e.target.value})}/></label>)}
   {changed&&state&&overview&&<details className="pt-ai" open>
    <summary>已有新版本，请核对后保存<ChevronDown/></summary>
    <Content value={overview}/>
    <button type="button" className="pt-btn pt-text" onClick={()=>{warn('');edit({...draft,version:state.version})}}>保留我的修改并更新版本</button>
   </details>}
   <div className="pt-actions">
    <button type="button" className="pt-btn pt-primary" disabled={changed} onClick={()=>void save()}><Check/>保存总览</button>
    <button type="button" className="pt-btn pt-text" onClick={()=>{warn('');edit(undefined)}}>取消</button>
   </div>
  </fieldset>:overview&&<Content value={overview}/>}
  {result&&state?.overview&&!draft&&<details className="pt-ai">
   <summary>查看豆包建议<ChevronDown/></summary>
   <Content value={result.overview}/>
   <button type="button" className="pt-btn pt-text" onClick={()=>use(result.overview)}>用建议编辑总览</button>
  </details>}
  {error&&<small role="alert">{error}</small>}
  {!draft&&<>
   {result&&<small>{matched?.length?'组队建议 · '+matched.join('、')+'。委托进度以协作单为准。':'暂未匹配到伙伴，可按建议岗位自行安排。'}</small>}
   <div className="pt-row pa-tools">
    <button type="button" className="pt-btn pt-text" onClick={()=>window.dispatchEvent(new CustomEvent('open-project-planner',{detail:{projectId}}))}><Users/>智能组队</button>
    <AssessmentAction projectId={projectId} disabled={running}/>
   </div>
  </>}
 </section>
}
