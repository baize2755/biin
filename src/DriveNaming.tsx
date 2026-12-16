import {useCallback,useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {ArrowDown,ArrowUpRight,CheckCircle2,ChevronDown,ChevronRight,Clock3,FolderOpen,LoaderCircle,RefreshCw,Sparkles,X} from 'lucide-react';
import type {DriveFile} from './Drive';
import {date} from './DrivePreview';

type Item={id:string;before:string;after:string;source:string;tags?:string[];tagSource?:string;status:'renamed'|'tagged'|'skipped'|'failed';note:string};
type Job={id:string;title:string;status:'queued'|'running'|'done'|'failed'|'cancelled';total:number;processed:number;renamed:number;tagged?:number;skipped:number;failed:number;createdAt:number;updatedAt:number;items:Item[]};
type State={enabled:boolean;configured:boolean;available:boolean;jobs:Job[];queued?:number};
type Folder={id:string;name:string};
type Props={files:DriveFile[];projects:Folder[];folders:Folder[];project?:Folder;folder?:Folder;file?:DriveFile;refresh:()=>Promise<void>;recheck:number;inspect:(id:string)=>void};
const running=(j:Job)=>j.status==='running'||j.status==='queued';
const text=(e:any)=>e?.message||'暂时无法读取整理任务。';
const api=(body?:any):Promise<State>=>(window as any).filmledger.drive('/naming',body);
const descriptions={queued:'排队中',running:'整理中',done:'已完成',failed:'待处理',cancelled:'已停止'};
const jobDate=(job:Job)=>date(new Date(job.createdAt).toISOString());
const activeVersion=(s:State)=>s.jobs.map(j=>j.id+'/'+j.processed+'/'+j.status).join(',');
function target(scope:string){
 if(scope.startsWith('p:'))return {projectId:scope.slice(2)};
 if(scope.startsWith('f:'))return {folderId:scope.slice(2)};
 if(scope.startsWith('i:'))return {ids:[scope.slice(2)]};
 return {all:true};
}

export default function DriveNaming({files,folder,project,projects,folders,file,refresh,recheck,inspect}:Props){
 const box=useRef<HTMLDialogElement>(null);
 const [shown,show]=useState(false),[status,setStatus]=useState<State>(),[scope,select]=useState('all'),[focus,look]=useState(''),[error,warn]=useState(''),[saving,busy]=useState(false),[message,setMessage]=useState('');
 const previous=useRef<string|undefined>(undefined),order=useRef(0),acting=useRef(false),scrollTo=useRef('');
 const current=useRef({folder,project,refresh});
 current.current={folder,project,refresh};
 const update=useCallback(async(body?:any)=>{
  if(acting.current)return;
  const attempt=++order.current;
  if(body){acting.current=true;busy(true);setMessage('')}
  try{
   const value=await api(body);if(attempt!==order.current)return;
   setStatus(value);warn('');
   const stamp=activeVersion(value);
   if(previous.current!==undefined&&previous.current!==stamp){
    void current.current.refresh();
    window.dispatchEvent(new Event('baice-tasks-change'))
   }
   previous.current=stamp;
   if(body){
    window.dispatchEvent(new Event('baice-tasks-change'));
    if(body.action==='start'){
     const latest=value.queued===0?'':(value.jobs[0]?.id||'');look(latest);scrollTo.current=latest;
     setMessage(latest?'已开始整理，可以关闭窗口继续工作。':'当前范围没有可整理的文件。');
    }else if(body.action==='settings')setMessage(value.enabled?'已开启，新上传的文件会自动整理。':'已关闭并停止自动整理，手动发起的任务不受影响。');
    else if(body.action==='remove'){look('');setMessage('已移除任务记录，保留现有文件名和标签。')}
   }
  }catch(e){if(attempt===order.current)warn(text(e))}
  finally{if(body){acting.current=false;busy(false)}}
 },[]);
 const active=status?.jobs.filter(running)||[];
 const reveal=useCallback(()=>{
  const w=window as any,id=String(w.BAICE_OPEN_NAMING_ID||'');
  delete w.BAICE_OPEN_NAMING;delete w.BAICE_OPEN_NAMING_ID;
  const src=current.current;
  select(src.project?'p:'+src.project.id:src.folder?'f:'+src.folder.id:'all');
  scrollTo.current=id;look(id);setMessage('');warn('');show(true);void update()
 },[update]);
 useEffect(()=>{
  window.addEventListener('open-drive-naming',reveal);
  if((window as any).BAICE_OPEN_NAMING)reveal();
  return()=>{order.current++;window.removeEventListener('open-drive-naming',reveal)}
 },[reveal]);
 useEffect(()=>{
  void update();
  // Automatic uploads are grouped briefly on the server before the job becomes visible.
  if(!recheck)return;
  const timer=setTimeout(()=>void update(),1450);
  return()=>clearTimeout(timer);
 },[recheck,update]);
 useEffect(()=>{
  if(!shown&&!active.length&&!status?.enabled)return;
  const handle=setInterval(()=>{if(!document.hidden)void update()},active.length?2200:shown?6500:14000);
  const sync=()=>void update();
  window.addEventListener('focus',sync);
  return()=>{window.removeEventListener('focus',sync);clearInterval(handle)}
 },[shown,active.length,status?.enabled,update]);
 useEffect(()=>{
  if(!shown)return;
  const el=box.current!;el.showModal();
  return()=>el.close();
 },[shown]);
 useEffect(()=>{
  if(shown&&scrollTo.current&&status?.jobs.some(j=>j.id===scrollTo.current)){
   const row=box.current?.querySelector('[aria-expanded="true"]');
   if(row){row.scrollIntoView({block:'nearest'});scrollTo.current=''}
  }
 },[shown,status,focus]);
 const canOne=file&&!file.trash&&!file.legacy&&!file.private;
 const single=scope.startsWith('i:');
 const currentScope=scope==='all'||scope==='p:'+project?.id||scope==='f:'+folder?.id||single&&canOne&&scope==='i:'+file.id||projects.some(p=>scope==='p:'+p.id)||folders.some(f=>scope==='f:'+f.id);
 function submit(){
  if(!currentScope){warn('所选文件或文件夹已变更，请重新选择范围。');return}
  if(single&&!confirm('重新整理「'+file?.name+'」？这会替换它当前的文件名，包括手动编辑的名称。可在详情恢复最初原名。'))return;
  void update({action:'start',...target(scope)})
 }
 const openFile=(id:string)=>{show(false);inspect(id)};
 return <>
  <button type="button" className="drv36-entry" onClick={reveal} title={active.length?'后台正在整理，点击查看':'设置新文件自动整理，查看历史命名'}>
   {active.length?<LoaderCircle size={15} className="spin"/>:<Sparkles size={15}/>}智能整理
   {!!active.length&&<span>{active.reduce((a,t)=>a+t.processed,0)}/{active.reduce((a,t)=>a+t.total,0)}</span>}
   {!active.length&&status?.enabled&&<i aria-label="已开启自动整理"/>}
  </button>
  {shown&&createPortal(
   <dialog ref={box} className="drv36-organize" aria-label="云盘智能整理" onCancel={e=>{e.preventDefault();show(false)}} onClick={e=>{if(e.target===box.current)show(false)}}>
    <div className="drv36-inner">
     <header><i><Sparkles size={20}/></i><div><h2>智能整理</h2><small>统一文件名与标签，保留原件和现有引用</small></div>
      <button onClick={()=>show(false)} type="button" aria-label="关闭智能整理"><X size={18}/></button></header>
     {(error||message)&&<aside role={error?'alert':'status'}>{error||message}</aside>}
     <div className="drv36-scroll">
      {status?.available?<><section className="drv36-enable">
       <div><h3>自动整理新上传的文件</h3>
        <button role="switch" aria-label="自动整理新上传的文件" type="button" aria-checked={status.enabled} disabled={saving} onClick={()=>void update({action:'settings',enabled:!status.enabled})}><i/></button>
       </div>
       <p>你在本工作室新上传的普通文件，按项目或文件夹、阶段、主题和版本自动命名，并添加检索标签。</p>
       <div className="drv36-example"><span>IMG_3568.jpg</span><ChevronRight size={13}/><b>夏日气泡水_前期_棚拍参考.jpg</b></div>
       <small>{status.configured?'豆包已连接。':'当前使用本地规则。连接豆包后，'}整理时会向豆包提供文件名、文件夹名、项目名和可读取的内容摘要。图片和视频不发送原件。仅内部、财务、合同和委托保护文件跳过。</small>
      </section>
      <section className="drv36-batch">
       <h3>整理已有文件</h3>
       <div>
        <select value={scope} aria-label="整理范围" disabled={saving} onChange={e=>{select(e.target.value);setMessage('');warn('')}}>
         <option value="all">整个工作台云盘</option>
         {canOne&&<option value={'i:'+file.id}>仅当前文件 · {file.name}</option>}
         {projects.length>0&&<optgroup label="项目文件夹">{projects.map(p=><option value={'p:'+p.id} key={p.id}>{p.name}</option>)}</optgroup>}
         {folders.length>0&&<optgroup label="自定义文件夹">{folders.map(f=><option value={'f:'+f.id} key={f.id}>{f.name}</option>)}</optgroup>}
        </select>
        <button className="drv36-start" disabled={saving||!currentScope} type="button" onClick={submit}>{single?'重新整理':'开始整理'}</button>
       </div>
       <small>{single?'选中单个文件会重新命名。':'按所选范围整理，不受搜索条件影响，保留已整理和手动修改的名称。'}同名自动加序号，原名仍可搜索。</small>
      </section></>:!status?(error?null:<p>正在读取整理进度…</p>):<p>仅工作室主账号可使用智能整理。</p>}
      <section className="drv36-jobs">
       <div><h3>整理记录</h3><button type="button" onClick={()=>void update()} disabled={saving} aria-label="刷新整理记录"><RefreshCw size={14}/></button></div>
       {!status?.jobs.length&&<div className="drv36-empty"><FolderOpen size={22}/><small>整理后在这里查看新旧名称、标签和跳过原因。</small></div>}
       {status?.jobs.map(j=>{
        const expanded=j.id===focus,inflight=running(j);
        const Mark=inflight?LoaderCircle:j.status==='done'&&!j.failed?CheckCircle2:Clock3;
        return <article key={j.id}>
         <button type="button" onClick={()=>look(expanded?'':j.id)} aria-expanded={expanded}>
          <Mark size={16} className={inflight?'spin':''}/><div><b>{j.title}</b>
           <small>{jobDate(j)} · {descriptions[j.status]} · {j.processed}/{j.total}</small>
          </div>
          <span>改名 {j.renamed} · 标签 {j.tagged||0}</span><ChevronDown size={14}/>
         </button>
         {inflight&&<progress max={Math.max(1,j.total)} value={j.processed}/>}
         {expanded&&<div className="drv36-log">
          <div><small>跳过 {j.skipped} 份 · 失败 {j.failed} 份</small>
           {inflight?<button type="button" disabled={saving} onClick={()=>void update({action:'cancel',id:j.id})}>停止整理</button>:
           <button type="button" disabled={saving} onClick={()=>{if(confirm('移除这条整理记录？已整理的名称和标签会保留。'))void update({action:'remove',id:j.id})}}>移除记录</button>}
          </div>
          {j.items.map((item,i)=>{
           const changed=item.after&&item.after!==item.before;
           const exists=files.some(f=>f.id===item.id);
           return <div className="drv36-log-row" key={item.id+i}>
            <div>
             <small>{item.before}</small>{changed&&<b><ArrowDown size={12}/>{item.after}</b>}
             <small>{[item.tagSource||item.source,item.tags?.join(' · '),item.note].filter(Boolean).join(' · ')}</small>
            </div>
            {exists&&<button type="button" onClick={()=>openFile(item.id)}>查看<ArrowUpRight size={12}/></button>}
           </div>
          })}
         </div>}
        </article>
       })}
      </section>
     </div>
    </div>
   </dialog>,document.body)}
 </>
}