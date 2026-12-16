import {useState,useEffect,useRef,type FormEvent} from 'react';
import {categoryName} from '../lib/categories.mjs';
import {CalendarDays,ClipboardCheck,ChevronRight,CheckCircle2,Archive,PenLine,Plus,RotateCw,X} from 'lucide-react';

type Row=Record<string,any>;
type Assignment={project:Row;revision:number;plan?:{tasks:Row[]};clientName?:string;budgetCents?:number;scope:string};
const phases:Record<string,string>={creative:'创意脚本',preproduction:'前期筹备',shoot:'拍摄',edit:'剪辑',finish:'后期制作',delivery:'交付',custom:'其他'};
const api=()=>(window as any).filmledger.projects;
const today=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10);
function NodeEditor({task,change,close,busy,error}:{task:Row;change:(action:string,input:Row)=>void;close:()=>void;busy:boolean;error:string}){
 const ref=useRef<HTMLDialogElement>(null);
 const progress=task.mode==='progress';
 useEffect(()=>{ref.current?.showModal()},[]);
 const submit=(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();
  if(busy)return;
  const values=Object.fromEntries(new FormData(e.currentTarget));
  if(progress)change('updateProgress',{id:task.id,actualDate:values.actualDate,done:true});
  else change('saveTask',{...values,...(task.id?{id:task.id}:{}),title:String(values.title).trim()});
 };
 return <dialog ref={ref} className="aacc-dialog aacc-node" aria-label="制片节点" onCancel={e=>{e.preventDefault();if(!busy)close()}}>
  <header><h3>{progress?'更新完成状态':task.id?'编辑节点':'新增制片节点'}</h3><button type="button" aria-label="取消编辑" disabled={busy} onClick={close}><X size={18}/></button></header>
  <form className="aacc-editor" onSubmit={submit}>
   {progress?<><p>{task.title}</p><label>实际完成日期<input required type="date" name="actualDate" max="2100-12-31" defaultValue={today()}/></label></>:
   <><label>节点名称<input required type="text" name="title" maxLength={200} defaultValue={task.title||''}/></label>
    <label>阶段<select name="phase" defaultValue={task.phase||'shoot'}>{Object.entries(phases).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
    <div className="aacc-fields"><label>计划开始<input type="date" name="startDate" defaultValue={task.startDate||''}/></label>
     <label>计划结束<input type="date" name="endDate" defaultValue={task.endDate||''}/></label></div>
    <label>地点或说明<input type="text" name="location" maxLength={300} defaultValue={task.location||''}/></label>
   </>}
   {error&&<p role="alert" className="aacc-error">{error}</p>}
   <footer><button type="button" className="button" disabled={busy} onClick={close}>取消</button><button className="button primary" disabled={busy}>{busy?'保存中…':progress?'确认完成':'保存节点'}</button></footer>
  </form>
 </dialog>;
}

function AssignedDetail({id,permissions,onChanged}:{id:string;permissions:string[];onChanged:()=>void}){
 const [data,setData]=useState<Assignment>();
 const [edit,setEdit]=useState<Row>();
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 const [loading,setLoading]=useState(true);
 const [notice,setNotice]=useState('');
 const [epoch,reload]=useState(0);
 const lock=useRef(false);
 const allowed=(id:string)=>permissions.includes('project.'+id);
 useEffect(()=>{
  let active=true;setLoading(true);setError('');setData(undefined);setNotice('');
  api().overview(id).then((result:Assignment)=>{
   if(!active)return;
   if(result.scope!=='assigned'||result.project.id!==id)throw Error('项目权限已变化，请重新登录。');
   setData(result);
  }).catch((e:Error)=>{if(active)setError(e.message||'项目暂时无法读取。')}).finally(()=>{if(active)setLoading(false)});
  return ()=>{active=false};
 },[id,epoch]);
 const change=async(action:string,input:Row)=>{
  if(!data||lock.current)return;
  lock.current=true;setBusy(true);setError('');setNotice('');
  try{
   const next=await api().command({projectId:id,action,input,revision:data.revision,mutationId:crypto.randomUUID()});
   if(next.scope!=='assigned'||next.project.id!==id)throw Error('项目权限已变化，请重新登录。');
   setData(next);setEdit(undefined);setNotice('已同步到项目排期');onChanged();
  }catch(e:any){setError(e.message||'保存失败，请刷新项目后重试。')}finally{lock.current=false;setBusy(false)}
 };
 const tasks=(data?.plan?.tasks||[]).slice().sort((a,b)=>String(a.startDate||'9999').localeCompare(String(b.startDate||'9999')));
 const count=tasks.filter(t=>t.done).length;
 return <section className="assigned-main" aria-label="已分配的项目详情">
  <header><div><small>{data?.project.code}{data?.project.categoryId?' · '+categoryName(data.project.categoryId):''} · {data?.project.status||'项目详情'}</small><h2>{data?.project.name||'项目详情'}</h2></div>
   <button className="button" type="button" disabled={loading||busy} aria-label="刷新项目" onClick={()=>{reload(n=>n+1);onChanged()}}><RotateCw size={15}/></button>
  </header>
  {loading&&<p role="status">正在读取项目…</p>}
  {error&&!edit&&<p className="aacc-error" role="alert">{error}</p>}
  {notice&&<p className="assigned-good" role="status"><CheckCircle2 size={15}/>{notice}</p>}
  {data&&<>
   {(data.clientName!==undefined||data.budgetCents!==undefined)&&<div className="assigned-meta">
    {data.clientName!==undefined&&<div><small>客户</small><strong>{data.clientName||'尚未登记'}</strong></div>}
    {data.budgetCents!==undefined&&<div><small>执行预算</small><strong>{(data.budgetCents/100).toLocaleString('zh-CN',{style:'currency',currency:'CNY'})}</strong></div>}
   </div>}
   {data.plan?<><div className="assigned-head"><h3>制片排期 <small>已完成 {count} / {tasks.length}</small></h3>
    {allowed('createTask')&&<button className="button primary" disabled={busy} onClick={()=>{setError('');setEdit({})}}><Plus size={15}/>新增节点</button>}</div>
    {!tasks.length&&<p>暂未安排制片节点。</p>}
    {tasks.map(task=><article key={task.id} className="assigned-node">
     <div><small>{phases[task.phase]||'其他'} · {task.startDate||'待排期'}{task.endDate&&task.endDate!==task.startDate?' 至 '+task.endDate:''}</small>
      <h4>{task.title}</h4>{task.location&&<p>{task.location}</p>}
      {task.done&&<p className="assigned-good"><ClipboardCheck size={15}/>已完成 {task.actualDate}</p>}
     </div>
     <div className="assigned-buttons">
      {allowed('progress')&&<button className="button" disabled={busy} onClick={()=>{
       setError('');if(!task.done)setEdit({...task,mode:'progress'});
       else if(confirm('将「'+task.title+'」恢复为待完成，并清除实际完成日期？'))void change('updateProgress',{id:task.id,actualDate:'',done:false});
      }}>{task.done?'撤销完成':'标记完成'}</button>}
      {allowed('editTask')&&<button className="button" disabled={busy} onClick={()=>{setError('');setEdit(task)}}><PenLine size={14}/>编辑</button>}
      {allowed('archiveTask')&&<button className="button" disabled={busy} onClick={()=>{if(confirm('归档「'+task.title+'」？归档后该节点将从排期移除。'))void change('archiveTask',{id:task.id})}}><Archive size={14}/>归档</button>}
     </div>
    </article>)}
   </>:<p>已获授权查看项目基本信息。需要查看排期时请联系项目负责人。</p>}
  </>}
  {edit&&<NodeEditor task={edit} busy={busy} change={change} error={error} close={()=>{setEdit(undefined);setError('')}}/>}
 </section>;
}

export default function AssignedProjects({projects,permissions,onChanged}:{projects:Row[];permissions:string[];onChanged:()=>void}){
 const [selected,choose]=useState('');
 const id=projects.some(p=>p.id===selected)?selected:projects[0]?.id;
 return <section className="assigned-desk">
  <div className="assigned-list"><h2><CalendarDays size={19}/>我的项目 <small>{projects.length}</small></h2>
   {projects.map(p=><button type="button" key={p.id} aria-current={id===p.id?'true':undefined} onClick={()=>choose(p.id)}>
    <span><small>{p.code} · {p.status}</small><strong>{p.name}</strong></span><ChevronRight size={15}/>
   </button>)}
  </div>
  {id?<AssignedDetail key={id} id={id} permissions={permissions} onChanged={onChanged}/>:<p>没有符合条件的项目。请检查搜索条件或联系管理员分配项目。</p>}
 </section>;
}
