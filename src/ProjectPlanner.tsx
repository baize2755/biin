import {useContext,useEffect,useState,useRef,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {ArrowRight,ArrowLeft,Check,Plus,Search,X,Sparkles,FileText,AlertCircle,RefreshCw,ClipboardList,Users,BriefcaseBusiness,Send,ChevronRight,CalendarDays,Copy,Trash2} from 'lucide-react';
import {categoryName} from '../lib/categories.mjs';
import {publicTimeline} from '../lib/project-share.mjs';
import CategoryField from './CategoryField';
import PlannerFiles,{unionFiles,type Attachment} from './PlannerFiles';
import ProjectMaterials from './ProjectMaterials';
import {CompanyAccess} from './CompanyServices';
import {readAssessment} from './ProjectAssessment';
import {startTask,waitTask,getTask,saveTaskDraft,removeTask,openTaskList,type AITask} from './aiTasks';

type ProjectInput={id:string;name:string;budget:number;categoryId:string};
type Props={records:any[];createProject:(input:ProjectInput)=>Promise<string>;onUpdated?:()=>void};
type Seed={assessment?:boolean;task?:AITask;taskId?:string;projectId?:string;name?:string;categoryId?:string;budget?:number;brief?:string;codes?:string[]};
type Service={id:string;parentId?:string;tier?:string;name:string;priceCents:number;unit:string;group:string;scope:string};
type Member={name:string;code:string;version:number;available?:boolean;city:string;headline:string;services:Service[];shareBusy?:boolean;busy?:{start:string;end:string}[]};
type FileRef={size:number;private?:boolean;name:string;id:string;stage:string;ai:boolean;aiEligible:boolean};
type Line={id:string;qty:number};
type Proposal={code:string;title:string;scope:string;reason:string;lines:Line[];start?:string;end?:string};
type Order=Proposal&{files:Attachment[];start:string;end:string;due:string;pay:string;allowCost:boolean;requestId:string;sent?:boolean;error?:string;failed?:boolean};
export type Plan={source:string;amountCents:number;summary:string;steps:string[];gaps:string[];warnings:string[];orders:Proposal[];partners:Member[]};
export type SavedPlan={newId:string;orders?:Order[];shared?:Attachment[];showName?:boolean;publicBrief?:string;memo?:string;gaps?:string;frozen?:boolean;createdId?:string};
type DraftJob={id?:string;value?:Plan;local?:Plan;error?:string;draft?:SavedPlan;projectId:string};
const today=(d=0)=>new Date(Date.now()+28800000+d*86400000).toISOString().slice(0,10);
const plus=(date:string,d:number)=>new Date(Date.parse(date)+d*86400000).toISOString().slice(0,10);
const money=(c:number)=>'¥'+(c/100).toLocaleString('zh-CN',{maximumFractionDigits:2});
const message=(e:any)=>e?.message||'暂时无法完成操作，请重试。';
const label=(s:Service)=>s.tier&&!s.name.includes(s.tier)?s.name+' · '+s.tier:s.name;
const active=(p:any)=>p.kind==='project'&&p.status!=='已归档';
const bridge=()=>(window as any).filmledger;
const service=(p:Member,l:Line)=>p.services.find(s=>s.id===l.id)!;
const base=(s:Service)=>s.parentId||s.id;
const cost=(p:Member,o:Order)=>o.lines.reduce((n,l)=>n+service(p,l).priceCents*l.qty,0);
const overlap=(p:Member,a:string,b:string)=>p.shareBusy&&p.busy?.some(x=>x.start<=b&&x.end>=a);
const availability=(p:Member,a:string,b:string)=>!p.shareBusy?'档期待确认':overlap(p,a,b)?'有忙碌日':'区间未标忙';
const yuan=(s:string)=>Math.round(Number(s)*100);
function Warning({children}:{children:ReactNode}){return <div className="gv-warn"><AlertCircle size={16}/><div>{children}</div></div>}
function Dialog({children,onClose,busy}:{children:ReactNode;onClose:()=>void;busy:boolean}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const dialog=ref.current!;dialog.showModal();const old=document.body.style.overflow;document.body.style.overflow='hidden';return ()=>{dialog.close();document.body.style.overflow=old}},[]);
 return <dialog ref={ref} aria-label="项目总览" className="gv" onCancel={e=>{e.preventDefault();if(!busy)onClose()}}>{children}</dialog>
}
async function evaluatedSeed(detail:Seed):Promise<Seed>{
 if(!detail.projectId||detail.codes||detail.brief||detail.task||detail.taskId)return detail;
 const projectId=detail.projectId;
 const data=await readAssessment(projectId).catch(()=>null);
 if(!data?.result)return detail;
 const {planner,budget}=data.result;
 const overview=data.overview||data.result.overview;
 const brief=[...overview.roles,overview.summary,...overview.steps].join('\n').slice(0,4000);
 if(!planner||planner.input.projectId!==projectId)return {...detail,brief,budget:budget.budgetCents/100};
 // Use the assessed snapshot, never queue a second analysis on open. Expired task
 // storage still allows reviewing the saved proposal without inventing a job ID.
 const task:AITask={kind:'planner',status:'done',id:data.taskId||'',title:planner.input.name,createdAt:0,updatedAt:0,
  input:{...planner.input,brief},result:{...planner.result,summary:overview.summary,steps:overview.steps},draft:data.draft};
 return {assessment:true,task,taskId:data.taskId,projectId,codes:task.input.codes};
}
export default function ProjectPlanner(props:Props){
 const owner=useContext(CompanyAccess)&&!!(window as any).BAICE_STANDALONE;
 const [seed,open]=useState<Seed|null>(null);
 useEffect(()=>{
  let live=true;
  const start=async(e:Event)=>{
   const detail:Seed=(e as CustomEvent).detail||{};
   if(!detail.taskId){
    const next=owner?await evaluatedSeed(detail):detail;
    if(live)open(before=>before??next);
    return;
   }
   try{
    const task=detail.task||await getTask(detail.taskId);
    if(task.kind!=='planner'||task.id!==detail.taskId||!Array.isArray(task.input?.codes)||!Array.isArray(task.input?.files))throw Error('未找到协作方案。');
    if(live)open(before=>before??{assessment:detail.assessment,task,taskId:task.id,projectId:task.input.projectId,codes:task.input.codes});
   }catch(e){alert(message(e))}
  };
  window.addEventListener('open-project-planner',start);return()=>{live=false;window.removeEventListener('open-project-planner',start)};
 },[owner]);
 return seed?createPortal(<Workspace {...props} key={seed.projectId||''} seed={seed} restore={owner?open:undefined} close={()=>open(null)}/>,document.body):null;
}
function Workspace({records,createProject,onUpdated,seed,close,restore}:Props&{seed:Seed;close:()=>void;restore?:(seed:Seed)=>void}){
 const projects=records.filter(active),init=projects.find(r=>r.id===seed.projectId);
 const task=seed.task,prior=task?.input;
 const restoring=useRef(!!task);
 const [id,selectId]=useState<string>(init?.id||prior?.projectId||'');
 const [name,setName]=useState<string>(init?.name||prior?.name||seed.name||'');
 const [category,setCategory]=useState<string>(init?.categoryId||prior?.categoryId||seed.categoryId||'');
 const [brief,setBrief]=useState<string>(prior?.brief??seed.brief?.slice(0,4000)??'');
 const [limit,setLimit]=useState(prior?String(prior.capCents/100||''):String(seed.budget||''));
 const [start,setStart]=useState<string>(prior?.start||today(1)),[end,setEnd]=useState<string>(prior?.end||today(7));
 const [state,setState]=useState<any>(),[query,search]=useState(''),[selected,choose]=useState<string[]>([]);
 const seenRefs=useRef(new Set<string>());
 const [files,setFiles]=useState<FileRef[]>([]),[checked,check]=useState<string[]>(prior?.files||[]);
 const [reading,setReading]=useState(!!id),[onlineChecked,setOnlineChecked]=useState(false);
 const [fileError,setFileError]=useState(''),[fileDialog,showMaterials]=useState(false);
 const [ready,configure]=useState(false);
 const [shared,setShared]=useState<Attachment[]>([]);
 const [busy,working]=useState(''),[error,warn]=useState(''),[plan,setPlan]=useState<Plan>();
 const [copied,didCopy]=useState(false);
 const [editorTask,bindEditor]=useState(''),[openKey,focusWhenDone]=useState('');
 const [,redraw]=useState(0),[draftError,setDraftError]=useState('');
 const inFlight=useRef<{key:string;row:DraftJob}|undefined>(undefined),draftTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
 const [revision,markRevision]=useState('');
 const saved=useRef(''),drafts=useRef(new Map<string,DraftJob>());
 const [orders,update]=useState<Order[]>([]),[stage,setStage]=useState<'select'|'edit'|'review'|'result'>('select');
 const [showName,shareName]=useState(false),[publicBrief,setIntro]=useState('');
 const [ack,confirmReview]=useState(false),[newId]=useState<string>(()=>task?.draft?.newId||crypto.randomUUID());
 const [gaps,setGaps]=useState(''),[memo,setMemo]=useState(''),[frozen,setFrozen]=useState(false);
 const top=useRef<HTMLDivElement>(null),lock=useRef(false),created=useRef('');
 const scroll=()=>top.current?.scrollTo(0,0);
 const current=projects.find(r=>r.id===id);
 const members:Member[]=state?.members||[];
 const member=(o:Order)=>plan!.partners.find(p=>p.code===o.code)!;
 const attached=(state?.orders||[]).filter((o:any)=>id&&o.projectId===id&&o.from===state?.me?.code&&!['declined','cancelled'].includes(o.status));
 const previously=attached.reduce((sum:number,o:any)=>sum+o.amountCents,0);
 const cap=yuan(limit);
 const total=orders.reduce((n,o)=>n+cost(member(o),o),0);
 const excess=cap>0&&total>cap;
 const selectedCount=orders.filter(o=>!o.sent).length;
 const go=(s:typeof stage)=>{setStage(s);confirmReview(false);warn('');scroll()};
 const closeModal=async(list=false)=>{
  if(busy||lock.current)return;
  if(editorTask){
   if(!await persist()&&!confirm('未保存最近的修改。仍要关闭吗？'))return;
  }else if(orders.length&&selectedCount&&!confirm(frozen?'仍有未完成的委托。关闭后请先在协作单核对结果，避免重新发单。':'关闭后不会保留当前草稿，确定关闭吗？'))return;
  // Flush a settled, valid edit even when the user closes faster than the
  // automatic debounce. A restored task must never be enqueued a second time.
  if(canPreview&&!restoring.current&&!resume&&!drafts.current.has(selection))prepare();
  if(seed.assessment)window.dispatchEvent(new Event('baice-assessments-change'));
  close();if(list)openTaskList();
 };
 function setDateFrom(pid:string){
  const milestones=pid?publicTimeline(records,pid)?.milestones as any:null;
  const a=milestones?.shootStart>=today()?milestones.shootStart:today(1);
  setStart(a);setEnd(milestones?.plannedDelivery>=a?milestones.plannedDelivery:plus(a,6))
 }
 async function pick(pid:string){
  // Selecting an existing project in the blank planner is another entry point.
  // Never swap out a draft the user is already editing.
  if(restore&&!id&&!seed.task&&!brief&&!limit&&!selected.length&&!orders.length&&!inFlight.current&&pid){
   working('正在读取项目方案…');
   const next=await evaluatedSeed({projectId:pid});
   working('');
   if(next.task||next.brief){restore(next);return}
  }
  const r=projects.find(r=>r.id===pid);
  restoring.current=false;seenRefs.current.clear();setReading(!!pid);selectId(pid);setName(r?.name||'');setCategory(r?.categoryId||'');setLimit('');setBrief('');setDateFrom(pid);check([]);warn('');setFiles([]);markRevision('')
 }
 async function load(){
  working('正在核对伙伴和报价…');warn('');
  try{
   const s=await bridge().opc('/state');setState(s);
   if(!s.connected)throw Error('请先在协作网络连接柏应。');
   if(s.capabilities?.order===false)throw Error('本工作室暂未开通发单权限。');
   choose((old:string[])=>(old.length?old:seed.codes||[]).filter(c=>s.members.some((m:Member)=>m.code===c&&m.available&&m.services.length)));
  }catch(e){warn(message(e))}finally{working('')}
 }
 useEffect(()=>{if(!task)setDateFrom(id);void load();
  bridge().workspaceFetch('/ledger/api/assistant/status',{cache:'no-store'}).then((r:any)=>r.ok?r.json():null).then((s:any)=>{
   configure(!!s?.configured&&s.available!==false);

  }).catch(()=>{}).finally(()=>setOnlineChecked(true));
 },[]);
 useEffect(()=>{
  let stale=false;if(!id||fileDialog)return;
  setFileError('');setReading(true);
  bridge().drive('/project?projectId='+encodeURIComponent(id)).then((d:any)=>{
   if(stale)return;const allowed=d.files.filter((x:FileRef)=>x.ai&&x.aiEligible);
   markRevision(String(d.revision||''));setFiles(allowed);
   const fresh=restoring.current?[]:allowed.filter((x:FileRef)=>!x.private&&!seenRefs.current.has(x.id));
   seenRefs.current=new Set(allowed.map((x:FileRef)=>x.id));
   check(v=>{
    const picked=v.filter(cid=>allowed.some((x:FileRef)=>x.id===cid));
    let bytes=allowed.reduce((n:number,f:FileRef)=>n+(picked.includes(f.id)?f.size:0),0);
    for(const file of fresh){
     if(picked.length>=8)break;
     if(!picked.includes(file.id)&&bytes+file.size<=24*1024*1024){picked.push(file.id);bytes+=file.size}
    }
    return picked
   })
  }).catch((e:any)=>{if(!stale){check([]);setFiles([]);setFileError(message(e))}}).finally(()=>{if(!stale)setReading(false)});
  return ()=>{stale=true};
 },[id,fileDialog]);
 const payload={name:name.trim(),categoryId:category,projectId:id,brief,start,end,capCents:cap,codes:selected,files:checked,origin:state?.origin,code:state?.me?.code};
 const outgoing=(o:Order)=>unionFiles(shared,o.files);
 function commonFiles(next:Attachment[]){
  setShared(next);
  // Promoting a file to common moves that choice. Removing it from common later
  // must not expose it again via an earlier per-recipient selection.
  const ids=new Set(next.map(f=>f.id));
  update(old=>old.map(o=>({...o,files:o.files.filter(f=>!ids.has(f.id))})));
 }
 function valid(){
  if(!name.trim()||name.trim().length>100)return '项目名称请填写 1 至 100 字。';
  if(id&&!current)return '项目已变更，请重新选择。';
  if(!state?.connected||state.capabilities?.order===false)return '请先确认工作室的连接和发单权限。';
  if(!selected.length)return '请选择至少一家候选工作室。';
  if(selected.length>24)return '单次最多比较 24 家工作室。';
  if(!start||!end||start>end||start<today())return '请核对起止日期，开始日不能早于今天。';
  if(limit&&(!/^\d{1,10}(\.\d{1,2})?$/.test(limit)||cap<=0||cap>1e11))return '预算请填写大于零的金额，最多两位小数。暂无限额可留空。';
  if(checked.length>8)return '本次最多选择 8 份资料。';
  return '';
 }
 const selection=JSON.stringify([payload,ready,revision,selected.map(c=>members.find(m=>m.code===c)?.version)]);
 const latest=drafts.current.get(selection);
 const pending=!!latest&&!latest.error&&!latest.value;
 const canPreview=ready&&!valid()&&!fileDialog&&!reading&&stage==='select';
 const resume=!!plan&&selection===saved.current;
 // The queue stores the immutable input and model result. Editable order details
 // and file IDs are separate; a queued proposal can never send an order.
 function snapshot():SavedPlan{
  return {newId,orders,shared,showName,publicBrief,memo,gaps,frozen,createdId:created.current};
 }
 async function persist(extra?:Partial<SavedPlan>){
  if(!editorTask)return true;
  clearTimeout(draftTimer.current);
  try{await saveTaskDraft(editorTask,{...snapshot(),...extra});setDraftError('');return true}
  catch(e){setDraftError('最近的改动尚未存入任务。'+message(e));return false}
 }
 useEffect(()=>{
  if(!editorTask||busy||stage==='select')return;
  draftTimer.current=setTimeout(()=>void persist(),350);
  return ()=>clearTimeout(draftTimer.current);
 },[editorTask,orders,shared,showName,publicBrief,memo,gaps,stage,busy,frozen]);
 async function localPlan(){
  const res=await bridge().workspaceFetch('/ledger/api/project-planner',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,mode:'draft',allowAI:false})});
  const data=await res.json();
  if(!res.ok)throw Error(data.error||'暂时无法整理本地方案。');
  return data as Plan;
 }
 function track(row:DraftJob,result:Promise<Plan>){
  drafts.current.set(selection,row);
  inFlight.current={key:selection,row};redraw(n=>n+1);
  result.then(value=>{row.value=value},e=>{row.error=message(e);row.local=e?.result}).finally(()=>{
   if(drafts.current.get(selection)===row)redraw(n=>n+1)
  });
 }
 function prepare(ai=ready){
  const old=inFlight.current;
  // Retire superseded requests in this session only. Never discard an edited
  // proposal or a different project's result when the user changes their mind.
  if(old&&old.row.projectId===id&&old.key!==saved.current){
   if(old.row.id)void removeTask(old.row.id).catch(()=>{});
   drafts.current.delete(old.key);
  }
  try{
   if(!ai){track({projectId:id},localPlan());return}
   const input={...payload,mode:'draft',allowAI:true};
   const people=selected.slice(0,2).map(c=>members.find(m=>m.code===c)?.name||c).join('、');
   const job=startTask({kind:'planner',title:name.trim()+' · '+people+(selected.length>2?' 等 '+selected.length+' 家':''),input,draft:{newId}});
   track({id:job.id,projectId:id},job.result);
  }catch(e){drafts.current.set(selection,{error:message(e),projectId:id});redraw(n=>n+1)}
 }
 function adopt(p:Plan,row:DraftJob){
  const priorDraft=row.draft;
  const edited=Array.isArray(priorDraft?.orders)&&priorDraft.orders.every(o=>Array.isArray(o?.files)&&Array.isArray(o?.lines)&&p.partners.some(m=>m.code===o.code&&o.lines.every(l=>service(m,l))))?priorDraft:undefined;
  saved.current=selection;bindEditor(row.id||'');setDraftError('');
  setPlan(p);setGaps(edited?.gaps??p.gaps.join('\n'));setMemo(edited?.memo??p.summary);
  update(edited?.orders??p.orders.map(r=>({...r,files:[],start:r.start||start,end:r.end||end,due:end,pay:plus(end,7),allowCost:false,requestId:crypto.randomUUID()})));
  created.current=edited?.createdId||'';setFrozen(!!edited?.frozen);
  go(edited?.frozen?'result':'edit');didCopy(false);setIntro(edited?.publicBrief||'');shareName(!!edited?.showName);setShared(edited?.shared||[]);
 }
 // Wait for the selected workspace, material permissions and saved connection
 // before binding the restored result. Never submit a task just by viewing it.
 useEffect(()=>{
  if(!restoring.current||!task||!state||busy||reading||!onlineChecked)return;
  restoring.current=false;
  const row:DraftJob={id:task.id,projectId:id,draft:task.draft};
  if(state.me?.code!==prior.code||state.origin!==prior.origin||!state.connected||state.capabilities?.order===false||id&&!current){
   row.error='原工作室身份或项目已变更，请关闭后重新选择项目。';
   drafts.current.set(selection,row);warn(row.error);return;
  }
  if(task.status==='done'){row.value=task.result}
  else if(task.status==='failed'||task.status==='cancelled'){
   if(task.result&&task.draft?.orders)row.value=task.result;
   else{row.error=task.error||'上次规划未完成，可重试。';row.local=task.result}
  }else{
   track(row,waitTask(task.id));return
  }
  drafts.current.set(selection,row);inFlight.current={key:selection,row};
  if(row.value)adopt(row.value,row);
  else redraw(n=>n+1);
 },[state,busy,reading,onlineChecked]);
 // A settled selection starts once. Only an explicit foreground request may
 // advance into the editor, and only while the input still matches.
 useEffect(()=>{
  if(!canPreview||busy||resume||restoring.current||drafts.current.has(selection))return;
  const timer=setTimeout(()=>{
   if(!lock.current&&!drafts.current.has(selection))prepare()
  },1400);
  return ()=>clearTimeout(timer);
 },[canPreview,busy,selection,resume,latest]);
 useEffect(()=>{
  if(!openKey)return;
  if(selection!==openKey||stage!=='select'||fileDialog||latest?.error){focusWhenDone('');return}
  if(latest?.value&&!busy){focusWhenDone('');adopt(latest.value,latest)}
 },[selection,openKey,stage,fileDialog,latest?.value,latest?.error,busy]);
 function suggest(mode:'normal'|'local'='normal'){
  if(lock.current)return;
  const problem=valid();if(problem){warn(problem);return}
  if(resume){go('edit');return}
  if(orders.length&&saved.current&&!confirm('范围已改变，生成新方案将替换已编辑的分工和附件选择。云盘原件会保留。继续吗？'))return;
  warn('');
  if(mode==='local'&&latest?.local){adopt(latest.local,latest);return}
  if(mode==='normal'&&latest?.value){adopt(latest.value,latest);return}
  if(pending)return;
  focusWhenDone(selection);prepare(mode==='local'?false:ready)
 }

 function patch(i:number,o:Partial<Order>){update(v=>v.map((x,j)=>i===j?{...x,...o}:x))}
 function add(p:Member){
  const s=p.services.find(s=>s.priceCents>0);if(!s)return;
  update(v=>[...v,{files:[],code:p.code,title:label(s).slice(0,100),scope:'请确认工作内容、交付物及验收方式。\n'+s.scope,lines:[{id:s.id,qty:1}],start,end,due:end,pay:plus(end,7),reason:'手动添加',allowCost:false,requestId:crypto.randomUUID()}])
 }
 function problem(){
  if(!orders.length)return '请先添加至少一单。';
  if(excess)return '本批超出预算 '+money(total-cap)+'，请调整金额、档位或数量。';
  for(const o of orders){
   if(o.sent)continue;
   const p=member(o),m=p.name+' · ';
   if(outgoing(o).length>12)return m+'每单含共用文件最多 12 份。';
   if(!o.title.trim()||!o.scope.trim()||o.title.length>100||o.scope.length>1500)return m+'请填写委托名称和交付说明。';
   if(!o.start||!o.end||!o.due||!o.pay||o.start<today()||o.start>o.end||o.end>o.due||o.due>o.pay)return m+'请按开工、完工、交付、付款顺序填写日期。';
   if(!o.lines.length||o.lines.some(l=>!service(p,l)?.priceCents||!Number.isInteger(l.qty)||l.qty<1||l.qty>9999)||cost(p,o)>1e11)return m+'请选择有效服务和数量，单笔金额不可超过 10 亿元。';
   if(new Set(o.lines.map(l=>base(service(p,l)))).size!==o.lines.length)return m+'同一能力请选择一个档位。';
  }
  return '';
 }
 async function dispatch(){
  if(lock.current||(!ack&&!(stage==='result'&&frozen)))return;
  if(id&&!current){warn('原项目已不可用，未发出委托。');return}
  const issue=problem();if(issue){warn(issue);return}
  warn('');lock.current=true;working('核对最新报价…');
  try{
   const net=await bridge().opc('/state');
   if(!net.connected||net.me?.code!==state.me.code||net.origin!==state.origin||net.capabilities?.order===false)throw Error('发单身份或权限发生变化。请重新打开项目总览。');
   const waiting=orders.filter(o=>!o.sent);
   const stateById=(o:Order)=>net.orders.find((r:any)=>r.id===net.me.code+'-'+o.requestId);
   const stale=(o:Order)=>!stateById(o)&&!net.members.some((p:Member)=>p.code===o.code&&p.available&&p.version===member(o).version);
   if(!frozen&&waiting.some(stale))throw Error('有伙伴更新了报价或接单状态。请返回选择页重新生成方案。');
   if(!frozen&&waiting.some(o=>outgoing(o).length)){
    working('核对云盘文件…');
    const scope=await bridge().drive('/state');
    if(scope.local&&net.origin.startsWith('https:'))throw Error('本机文件不能发给远程伙伴。请配置 HTTPS 工作台地址后重试。');
    for(const o of waiting)for(const f of outgoing(o)){
     if(!scope.files.some((r:any)=>!r.private&&!r.trash&&!r.legacy&&r.id===f.id&&r.name===f.name&&r.size===f.size))
      throw Error('「'+f.name+'」已更改、仅内部可见或已删除。请继续调整，移除或重选该文件。');
    }
   }
   if(editorTask&&!await persist())throw Error('委托草稿未能保存，请核对任务后重试。');
   let pid=id||created.current;
   if(!pid){
    working('正在创建项目…');
    pid=await createProject({id:newId,name:name.trim(),budget:0,categoryId:category});
    if(!pid)throw Error('项目未创建，未发送委托。');
    created.current=pid;
   }
   setFrozen(true);
   const committed=orders.slice();
   if(editorTask&&!await persist({createdId:created.current,frozen:true}))throw Error('委托草稿暂时无法保存，请核对后再发。');
   for(const [i,o] of orders.entries()){
    if(o.sent)continue;
    working('核对并发送给'+member(o).name+'…');
    try{
     if(stale(o))throw Error('对方更新了报价或接单状态。请在协作单中核对，再单独重选。');
     const existing=stateById(o);
     const sendFiles=outgoing(o);
     const body={...(sendFiles.length?{orderMaterials:{to:o.code,confirmed:true,files:sendFiles}}:{}),projectId:pid,requestId:o.requestId,to:o.code,title:o.title.trim(),scope:o.scope.trim(),
      workStart:o.start,workEnd:o.end,due:o.due,payDue:o.pay,profileVersion:member(o).version,amountCents:cost(member(o),o),lines:o.lines,
      projectView:{name:showName?name.trim():o.title.trim(),brief:publicBrief.trim(),files:[],timeline:null,fields:[],allowCost:o.allowCost}};
     // If a previous response was lost, use the same operation ID so the
     // signed receipt can replay the original binding without a second order.
     const result=existing?.projectId===pid?net:await bridge().opc('/order',body);
     const signed=result.orders.find((r:any)=>r.id===net.me.code+'-'+o.requestId);
     if(!signed||signed.to!==o.code||signed.projectId!==pid)throw Error('暂未取得绑定回执。请先核对协作单。');
     committed[i]={...o,sent:true,error:'',failed:false};
     patch(i,{sent:true,error:'',failed:false})
    }catch(e){patch(i,{error:message(e),failed:true})}
   }
   go('result');
   if(editorTask){
    if(committed.every(o=>o.sent)){
     bindEditor('');clearTimeout(draftTimer.current);
     try{
      if(seed.assessment&&editorTask===seed.taskId){
       // Keep the original request IDs and final state on reopening this
       // assessment. Sending an order never resets it to an unsent proposal.
       await saveTaskDraft(editorTask,{...snapshot(),orders:committed,frozen:true,createdId:created.current});
      }else await removeTask(editorTask);
     }
     catch{await persist({orders:committed,frozen:true,createdId:created.current});warn('委托已发送，任务记录暂未移除，请勿重复发单。')}
    }else await persist({orders:committed,frozen:true,createdId:created.current});
   }
   window.dispatchEvent(new Event('baice-orders-changed'));
   onUpdated?.();
  }catch(e){warn(message(e))}finally{working('');lock.current=false}
 }
 const available=members.filter(m=>[m.name,m.city,m.headline,m.code,...m.services.map(s=>s.name)].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
 const action=stage==='select'?(resume?'继续调整':latest?.value?'调整方案':pending&&latest?.id?'在后台继续':pending?'正在整理…':latest?.error?(ready?'重试豆包':'重新生成方案'):'生成协作方案'):stage==='edit'?'核对委托':stage==='review'?(id?'确认发送 '+selectedCount+' 单':'确认建项目并发送 '+selectedCount+' 单'):selectedCount?'只重试未完成的委托':'完成';
 const primary=()=>{
  if(stage==='select'){if(pending&&latest?.id)void closeModal();else suggest()}
  else if(stage==='edit'){const x=problem();if(x){warn(x);return}go('review')}
  else if(stage==='review'||selectedCount)void dispatch();
  else close()
 };
 const personTotal=(p:Member)=>p.services.filter(s=>s.priceCents).length;
 const diff=plan?.partners.filter(p=>!orders.some(o=>o.code===p.code))||[];
 const checkbox=(v:boolean,set:(v:boolean)=>void,text:ReactNode,disabled=false)=><label className="gv-check"><input type="checkbox" disabled={disabled} checked={v} onChange={e=>set(e.target.checked)}/><span>{text}</span></label>;
 const pickFiles=id&&!fileDialog&&<div className="gv-docs">
  <div className="gv-line"><b><FileText/> 分析用资料 · {checked.length}/8</b><button type="button" onClick={()=>showMaterials(true)}>管理项目资料 <ChevronRight/></button></div>
  <p>仅供本次规划，不随委托发送。要给伙伴发文件，请在下一步单独选择。</p>
  {fileError&&<Warning>{fileError}</Warning>}
  {!files.length&&<p>可在项目资料中加入需求和前期文件，符合条件的参考资料会自动选入。</p>}
  {files.map(f=><div key={f.id}>{checkbox(checked.includes(f.id),v=>check(a=>v?[...a,f.id]:a.filter(x=>x!==f.id)),f.stage+' · '+f.name)}</div>)}
 </div>;
 function changeLines(i:number,o:Order,p:Member,lines:Line[]){
  const names=(ls:Line[],sep:string)=>ls.map(x=>label(service(p,x))).join(sep);
  const example=(ls:Line[])=>('本次委托包含'+names(ls,'、')+'。开工前请确认执行清单、时间和交付格式。\n'+ls.map(l=>{const s=service(p,l);return '· '+label(s)+' × '+l.qty+s.unit+'。'+s.scope}).join('\n').slice(0,1080)+'\n交付时请附文件清单和待确认事项。若需新增成本或延期，请先取得书面确认。').trim().slice(0,1500);
  patch(i,{lines,...(o.title===names(o.lines,' / ').slice(0,100)?{title:names(lines,' / ').slice(0,100)}:{}),...(o.scope===example(o.lines)?{scope:example(lines)}:{})});
 }
 const editor=(o:Order,i:number)=>{
  const p=member(o),warning=overlap(p,o.start,o.end);
  const b=<div className="gv-service-list">{o.lines.map((l,j)=>{
   const svc=service(p,l);
   const set=(line:Line)=>changeLines(i,o,p,o.lines.map((x,k)=>j===k?line:x));
   const free=(s:Service)=>s.priceCents>0&&!o.lines.some((x,k)=>j!==k&&base(service(p,x))===base(s));
   return <div key={j} className="gv-service">
    {stage==='edit'?<>
     <select aria-label={p.name+' 服务与档位 '+(j+1)} value={l.id} onChange={e=>set({id:e.target.value,qty:l.qty})}>{p.services.filter(free).map(s=><option key={s.id} value={s.id}>{label(s)} · {money(s.priceCents)}/{s.unit}</option>)}</select>
     <input type="number" aria-label={p.name+' 数量 '+(j+1)} min="1" max="9999" value={l.qty||''} onChange={e=>set({...l,qty:Number(e.target.value)})}/>
    </>:<span>{label(svc)} · {money(svc.priceCents)}/{svc.unit} × {l.qty}</span>}
    <strong>{money(l.qty*svc.priceCents)}</strong>
    {stage==='edit'&&<button type="button" aria-label={'移除 '+svc.name} onClick={()=>changeLines(i,o,p,o.lines.filter((_,k)=>j!==k))}><X/></button>}
   </div>
  })}</div>;
  const more=p.services.find(s=>s.priceCents>0&&!o.lines.some(l=>base(service(p,l))===base(s)));
  return <article className="gv-panel gv-order" key={o.requestId}>
   <header><div className="gv-avatar">{p.name.slice(0,1)}</div><div><h3>{p.name}</h3><small>{p.code} · {availability(p,o.start,o.end)}</small></div><strong>{money(cost(p,o))}</strong>{stage==='edit'&&<button type="button" aria-label={'移除委托 '+p.name} onClick={()=>update(v=>v.filter((_,j)=>i!==j))}><Trash2/></button>}</header>
   {stage==='edit'?<>
    {o.reason&&<p>{o.reason}</p>}
    {b}
    {more&&o.lines.length<40&&<button type="button" className="gv-text" onClick={()=>changeLines(i,o,p,[...o.lines,{id:more.id,qty:1}])}><Plus/>添加服务</button>}
    <label>委托名称<input value={o.title} maxLength={100} onChange={e=>patch(i,{title:e.target.value})}/></label>
    <label>发给{p.name}的工作说明<textarea rows={4} value={o.scope} maxLength={1500} onChange={e=>patch(i,{scope:e.target.value})}/></label>
    <div className="gv-dates">{([['start','工作开始'],['end','工作结束'],['due','交付日'],['pay','付款日']] as const).map(([k,t])=><label key={k}>{t}<input type="date" min={today()} value={o[k]} onChange={e=>patch(i,{[k]:e.target.value})}/></label>)}</div>
    {checkbox(o.allowCost,v=>patch(i,{allowCost:v}),'允许 '+p.name+' 提交供应商制作成本报价')}
   </>:<>
    {stage==='result'&&<div className={'gv-result '+(o.sent?'is-ok':'')}>{o.sent?'已发送 · 等待伙伴确认':'未完成 · '+o.error}</div>}
    <h4>{o.title}</h4>{b}<p className="gv-preserve">{o.scope}</p>
    <div className="gv-read">工作 {o.start} 至 {o.end}　交付 {o.due}　付款 {o.pay}<br/>对方看到的项目名为「{showName?name:o.title}」 · {o.allowCost?'允许':'未授权'}提交制作报价</div>
   </>}
   <PlannerFiles title={'随单文件 · '+(shared.length?'发给':'仅发给')+p.name} scope="single" projectId={id} files={o.files} common={shared} edit={stage==='edit'?files=>patch(i,{files}):undefined} busy={working} lock={lock} local={location.protocol==='http:'}/>
   {stage==='edit'&&o.lines.some(l=>/^(?:人)?天$/.test(service(p,l).unit)&&l.qty!==1+(Date.parse(o.end)-Date.parse(o.start))/86400000)&&<Warning>计价天数与连续工作天数不同，请核对是否为间歇工作或多人分工。</Warning>}
   {warning&&<Warning>该伙伴在本段时间有已排工作，请确认能否兼顾。{p.busy?.filter(x=>x.start<=o.end&&x.end>=o.start).map(x=>x.start+(x.start===x.end?'':' 至 '+x.end)).join('、')}</Warning>}
   {stage!=='result'&&attached.some((a:any)=>a.to===p.code)&&<Warning>已向这家伙伴发送过该项目的委托，请核对本单是否重复。</Warning>}
  </article>;
 };
 return <Dialog onClose={closeModal} busy={!!busy}>
  <div className="gv-bar"><div className="gv-brand"><BriefcaseBusiness/></div><div><h2>项目总览</h2><small>{stage==='select'?'组建团队':name}</small></div>
   <div className="gv-path">{['选择伙伴','调整方案','确认发送'].map((x,i)=><span key={x} aria-current={Math.min(['select','edit','review','result'].indexOf(stage),2)===i?'step':undefined}>{'0'+(i+1)}　{x}</span>)}</div>
   <button type="button" aria-label="关闭项目总览" disabled={!!busy} onClick={()=>void closeModal()}><X/></button>
  </div>
  <div ref={top} className="gv-body">
   <fieldset disabled={!!busy}>
    {stage==='select'?<>
     <div className="gv-intro"><h3>这次交给谁来做？</h3><p>先圈定合作伙伴，再按他们的报价和本批预算组合服务。生成方案不会建项目或发出委托。</p></div>
     <div className="gv-grid">
      <div className="gv-panel"><h3><ClipboardList/> 工作范围</h3>
       <label>关联项目<select value={id} onChange={e=>pick(e.target.value)}><option value="">新建项目 · 最后确认时创建</option>{projects.map(p=><option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}</select></label>
       {id?<p>{categoryName(category)}　·　原预算 {money(Math.round((current?.budget||0)*100))}</p>:<>
        <label>项目名称<input placeholder="例如 夏日气泡水广告片" value={name} maxLength={100} onChange={e=>setName(e.target.value)}/></label>
        <CategoryField value={category} onChange={setCategory}/>
       </>}
       <label>本批可用预算（元）<input inputMode="decimal" value={limit} maxLength={13} onChange={e=>setLimit(e.target.value)} placeholder="留空不设上限"/></label>
       {!id&&<p>采购上限仅供本次试算。新项目自有预算为 0，接单后计入委托预算。</p>}
       {id&&<p>按本批金额单独比较。项目已发出 {attached.length} 单，共 {money(previously)}，含待接单。请扣除其他成本后填写可用额。</p>}
       <div className="gv-dates gv-two"><label>工作开始<input type="date" value={start} min={today()} onChange={e=>setStart(e.target.value)}/></label><label>期望交付<input type="date" value={end} min={start} onChange={e=>setEnd(e.target.value)}/></label></div>
       <label>需求与交付目标 · 仅供规划<textarea rows={4} placeholder="例如 棚拍 1 天，30 秒 TVC 和两版竖屏，产品需要可控三维，导演由本方负责。" value={brief} maxLength={4000} onChange={e=>setBrief(e.target.value)}/></label>
       {pickFiles}
      </div>
      <div className="gv-panel"><div className="gv-line"><h3><Users/> 候选伙伴 · 已选 {selected.length}</h3><button type="button" onClick={load}><RefreshCw/>刷新</button></div>
       <label className="gv-find"><Search/><input type="search" placeholder="搜名称、柏应号或服务" value={query} onChange={e=>search(e.target.value)}/></label>
       <div className="gv-members">{available.map(p=>{
        const on=selected.includes(p.code);
        return <button key={p.code} type="button" className="gv-member" aria-pressed={on} disabled={!p.available||!p.services.length||(!on&&selected.length>=24)} onClick={()=>choose(a=>on?a.filter(c=>c!==p.code):[...a,p.code])}>
         <span className="gv-avatar">{p.name.slice(0,1)}</span>
         <span><strong>{p.name}</strong><small>{p.code} · {p.city||'城市未填'} · {!p.available?'暂不接单':!p.services.length?'未发布能力':availability(p,start,end)}</small>
          <em>{p.services.map(s=>label(s)).slice(0,4).join(' / ')}{p.services.length>4?' 等 '+p.services.length+' 项':''}</em></span>
         <i>{on&&<Check/>}</i>
        </button>
       })}{!available.length&&!busy&&<p>{query?'没有找到相关伙伴。':'还没有可选的伙伴，请先在协作网络核对成员。'}</p>}</div>
       {selected.length>0&&<div className="gv-tags">{selected.map(c=><button type="button" key={c} onClick={()=>choose(a=>a.filter(x=>x!==c))}>{members.find(p=>p.code===c)?.name}<X/></button>)}</div>}
       <div className="gv-consent">
        <b><Sparkles/>{ready?'豆包自动规划':'本地规划'}</b>
        <p>{ready?'填好项目和候选伙伴后，豆包会根据需求、日期、预算、勾选的分析资料和候选服务自动整理草案。仅选择有权使用的资料。':'根据需求、档期与公开价格整理初稿。在公司与设置接入豆包后将自动规划。'}</p>
        {stage==='select'&&(canPreview||latest)&&<div className={'gv-auto'+(latest?.error?' gv-auto-failed':'')} role="status">
         {resume?'已保留你调整过的方案。':latest?.error?<><b>未能完成规划</b>{latest.local?'已根据伙伴公开报价保留本地参考，可先用这份方案调整。':'可核对需求和资料，或重试本次规划。'}</>:latest?.value?<><b>{latest.value.source} · {latest.value.orders.length} 份委托 · {money(latest.value.amountCents)}</b><span>{latest.value.summary}</span></>:latest?.id?'已加入任务队列。可以继续修改条件，或关闭窗口后从「AI 任务」查看。':pending?'正在整理本地方案。':'条件完整，稍后将自动生成。'}
        </div>}
       </div>
      </div>
     </div>
    </>:plan&&<>
     <div className="gv-totals">
      <div><small>{stage==='result'?'已发送 '+orders.filter(o=>o.sent).length+' / '+orders.length+' 单':plan.source+' · '+orders.length+' 份委托'}</small><strong>{money(total)}</strong></div>
      <div><small>本批可用预算</small><strong>{cap?money(cap):'未设置'}</strong></div><div><small>{excess?'超出预算':'本批结余'}</small><strong>{cap?money(Math.abs(cap-total)):'待核定'}</strong></div>
     </div>
     {stage==='edit'&&<p>预算按选择的档位 × 数量实时计算。调整服务后请同步核对工作说明、档期和缺口。未包含第三方询价与新增成本。</p>}
     {stage==='edit'&&plan.warnings.map(t=><Warning key={t}>{t}</Warning>)}
     {stage==='result'&&<div className="gv-panel"><h3>{selectedCount?'部分委托未取得回执':'全部委托已发出'}</h3><p>{created.current?'新项目已创建。':''}请在项目详情查看接单情况。{selectedCount?'重试会沿用同一委托编号，跳过已发送的单。':''}</p></div>}
     <div className="gv-board">
      <div className="gv-stack">
       {orders.map(editor)}
       {stage==='edit'&&diff.length>0&&<div className="gv-panel"><b>其余候选伙伴</b><p>面议项目请先向伙伴询价，再单独委托。</p><div className="gv-tags">{diff.map(p=><button type="button" key={p.code} disabled={!personTotal(p)} onClick={()=>add(p)}><Plus/>{p.name}{!personTotal(p)&&' · 面议'}</button>)}</div></div>}
      </div>
      <div className="gv-stack">
       {stage==='edit'&&<div className="gv-panel"><h3>所有接收方可见</h3>
        <PlannerFiles title="共用文件" scope="common" projectId={id} files={shared} recipients={orders.length} edit={commonFiles} busy={working} lock={lock}/>
        {checkbox(showName,shareName,'展示项目原名「'+name+'」')}
        <label>对外项目简介 · 可选<textarea value={publicBrief} rows={4} placeholder="只填写可以同时发给这些伙伴的内容" maxLength={800} onChange={e=>setIntro(e.target.value)}/></label>
        <p>按单发送 30 天云盘链接，持链接者可下载。{location.protocol==='http:'?'本机链接仅在本电脑可用。':''}可在云盘文件详情中逐条撤销。</p>
       </div>}
       {stage==='edit'&&<div className="gv-panel gv-notes" ><h3>执行建议 <small>仅本方</small></h3>
        <label>项目思路<textarea value={memo} rows={4} onChange={e=>setMemo(e.target.value)}/></label>
        {!!plan.steps.length&&<ol>{plan.steps.map((s,i)=><li key={i}>{s}</li>)}</ol>}
        <label>缺口与第三方安排<textarea value={gaps} rows={4} placeholder="暂未列出缺口，请复核需要另行采购的工作。" onChange={e=>setGaps(e.target.value)}/></label>
        <p>暂存于本次方案，不会联系第三方。请把确认需采购的工作另行委托。</p>
        <button type="button" onClick={async()=>{try{await navigator.clipboard.writeText([memo,...plan.steps,gaps].join('\n'));didCopy(true)}catch{warn('复制失败，请手动复制内部计划。')}}}><Copy/>{copied?'已复制':'复制内部计划'}</button>
       </div>}
       {stage!=='edit'&&<div className="gv-panel"><h3>所有接收方可见</h3>
        <p className="gv-preserve">{publicBrief||'未附项目简介'}</p>
        <p>共用文件 {shared.length} 份，每单已分别列明。只发送确认的委托内容与附件。客户、项目财务和完整排期默认隐藏。</p>
        {orders.some(o=>outgoing(o).length>0)&&<p>链接可在工作台云盘的「文件详情 → 限时分享」中按伙伴编号撤销。撤销不会删除对方已下载的文件。</p>}
       </div>}
       {stage==='review'&&<Warning>{id?'沿用已有项目。':'本次会新建项目「'+name+'」。采购上限仅供本次试算，新项目自有预算为 0，接单后计入委托预算。'}请重点检查工作说明，有无不应公开的客户、成本与内部信息。</Warning>}
      </div>
     </div>
    </>}
   </fieldset>
  </div>
  <div className="gv-bottom">
   {draftError&&<div role="alert"><Warning>{draftError}</Warning></div>}
   {!!error&&<div role="alert"><Warning>{error}</Warning></div>}
   {stage==='review'&&checkbox(ack,confirmReview,'已核对接收方、工作说明、价格、档期、随单文件及共享范围，同意按以上内容逐单发送。')}
   <div className="gv-line">
    {!frozen&&stage!=='select'?<button type="button" disabled={!!busy} onClick={()=>go(stage==='edit'?'select':'edit')}>{stage==='edit'?'重新选择':'继续调整'}</button>:<button type="button" disabled={!!busy} onClick={()=>void closeModal(stage==='select'&&!!latest?.id&&pending)}>{stage==='select'&&latest?.id&&pending?'查看任务':'关闭'}</button>}
    {canPreview&&!resume&&!latest&&!busy&&<div className="gv-job" role="status">即将自动规划，关闭后也会继续</div>}
    {stage==='select'&&!resume&&pending&&latest?.id&&<div className="gv-job" role="status"><span/>后台规划中，仍可编辑</div>}
    {stage==='select'&&!resume&&latest?.error&&<div className="gv-job-error" role="alert">{latest.error}</div>}
    {stage==='select'&&!resume&&latest?.error&&(ready||latest.local)&&<button type="button" disabled={!!busy} onClick={()=>suggest('local')}>使用本地方案</button>}
    <button className="gv-primary" type="button" disabled={!!busy||(stage==='select'&&(reading||pending&&!latest?.id))||(stage==='review'&&!ack)} onClick={primary}>{busy||action}{stage==='review'?<Send/>:<ArrowRight/>}</button>
   </div>
  </div>
  {fileDialog&&<ProjectMaterials projectId={id} onClose={()=>showMaterials(false)}/>}
 </Dialog>
}
