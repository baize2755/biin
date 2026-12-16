import React,{useEffect,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Cloud,FolderOpen,FolderPlus,Search,Upload,FileText,Trash2,Lock,Link2,Download,Play,Music,X,Copy,Check,RotateCcw,RefreshCw,ChevronRight,ExternalLink,Image as Picture} from 'lucide-react';


import {References,Purge,type DriveReference} from './DriveProtection';
import DriveNaming from './DriveNaming';
export type DriveFile={id:string,name:string,mime:string,size:number,projectId:string,folderId:string,private:boolean,url:string,at:string,trash:boolean,legacy:boolean,references?:DriveReference[],copies?:DriveReference[],originalName?:string,autoNamed?:boolean,autoTags?:string[],tagSource?:string,namedBy?:string,defaultStage?:string,shareUrl?:string,expiresAt?:string};
type Folder={name:string,id:string};
type Share={id:string,fileId:string,at:string,expiresAt:string,revoked:string,recipient?:string,title?:string};
type State=Shelf&{shares:Share[],local:boolean,origin:string};
type Props={taskAccess?:boolean,records?:Record<string,any>[],notify?:(s:string)=>void,projectId?:string,accept?:string,privateOnly?:boolean,allowPrivate?:boolean,shareDays?:number;batch?:{limit:number;accept:(files:DriveFile[])=>void;label:string;exclude:string[]}};
type Picker=Props&{onPick:(f:DriveFile)=>unknown,onClose:()=>void};
type Link={id:string,url:string,expiresAt:string,local:boolean};
const bridge=()=>(window as any).filmledger;
const call=(route:string,body?:any)=>bridge().drive(route,body);
const errorText=(e:any)=>e?.message||'操作未完成，请重试。';
import {Mark,Preview,sizeLabel,date,image,suffix} from './DrivePreview';
import ProjectMaterials,{projectIndex,stageLabel} from './ProjectMaterials';
import type {Shelf} from './ProjectMaterials';
function match(f:{name:string,mime:string},accept=''){
 const a=accept.trim().toLowerCase();if(!a||a==='*/*')return true;
 const type=suffix(f.name);
 return a.split(/[\s,]+/).filter(Boolean).some(x=>{
  const group=x.replace(/\/\*$/,'');
  if(group==='image')return image(f.mime)||!f.mime&&/^(gif|jpg|jpeg|webp|avif|png)$/.test(type);
  if(group==='video')return f.mime.startsWith('video/')||!f.mime&&/^(mov|mp4|webm|m4v)$/.test(type);
  return f.mime===x||f.mime.startsWith(group+'/')||x.replace(/^\./,'')===type
 });
}
function Details({file:f,state,projects,run,close,pick,asLink,busy,showProject,selectTag}:{showProject:(id:string)=>void;selectTag:(tag:string)=>void;file:DriveFile,state:State,projects:Folder[],run:(task:()=>Promise<any>)=>Promise<void>,close:()=>void,pick?:(file:DriveFile)=>void,asLink?:number,busy:boolean}){
 const [typed,setName]=useState<string>(),[newFolder,setFolder]=useState<string>(),[newProject,setProject]=useState<string>();
 const name=typed??f.name,folder=newFolder??f.folderId,project=newProject??f.projectId;
 const manual=state.links.filter(x=>x.fileId===f.id&&x.tags.length);
 const locked=f.legacy||!Array.isArray(f.references)||f.references.length>0;
 const reset=()=>{setName(undefined);setFolder(undefined);setProject(undefined)};
 const [days,setDays]=useState(7),[link,setLink]=useState<Link>(),[copied,setCopied]=useState(false);
 const links=state.shares.filter(x=>x.fileId===f.id&&!x.revoked&&Date.parse(x.expiresAt)>Date.now());
 function update(route:string,extra:any={}){void run(async()=>{await call(route,{id:f.id,...extra});if(route==='/trash'||route==='/restore'||route==='/purge')close();if(route==='/move'||route==='/restore-name')reset()})}
 function copy(){
  if(!link)return;
  navigator.clipboard?.writeText(link.url).then(()=>setCopied(true)).catch(()=>{});
 }
 const changed=name!==f.name||folder!==f.folderId||project!==f.projectId;
 return <aside className="drv-side">
  <div className="drv-line"><b>{f.name}</b><button type="button" onClick={close} aria-label="关闭详情"><X size={16}/></button></div>
  <small>{sizeLabel(f.size)} · {date(f.at)} · {f.legacy?'业务附件':f.private?'仅限内部':'可选作素材'}</small>
  {!pick&&<>
   <References file={f} busy={busy} showProject={showProject} openTasks={()=>window.dispatchEvent(new Event('baice-open-tasks'))}
    revoke={id=>{if(confirm('立即撤销这个链接？这不会收回已下载的副本。'))void run(()=>call('/revoke',{id}))}}/>
   {!!f.copies?.length&&<details className="drv36-copies"><summary>{f.copies.length} 处同内容副本</summary><p>以下记录使用独立副本，不影响本文件的删除。</p>{f.copies.map((r,i)=><p key={i}>{r.title} · {r.detail}</p>)}</details>}
  </>}
  {(f.originalName&&f.originalName!==f.name)&&<div className="drv36-origin"><small>{f.autoNamed?'由'+(f.namedBy||'智能整理')+'命名 · ':''}原名 {f.originalName}</small>
   {!pick&&!f.trash&&!f.legacy&&<button type="button" disabled={busy||changed} onClick={()=>{if(confirm('恢复为「'+f.originalName+'」？同名会自动追加序号。'))update('/restore-name')}}><RotateCcw size={13}/>恢复原名</button>}
  </div>}
  {(!!f.autoTags?.length||manual.length>0)&&<div className="drv36-tag-detail">
   {!!f.autoTags?.length&&<><div className="drv-line"><small>{f.tagSource||'自动'}标签</small>
    {!pick&&!f.trash&&<button type="button" disabled={busy} title="保留项目资料中的手动标签" onClick={()=>{if(confirm('清除这个文件的全部自动标签？保留原名和手动标签。'))update('/clear-auto-tags')}}>清除自动标签</button>}</div>
    <div>{f.autoTags.map(t=><button type="button" key={t} onClick={()=>selectTag(t)}>{t}</button>)}</div></>}
   {manual.map(row=><div key={row.projectId}><small>项目标签 · {projects.find(x=>x.id===row.projectId)?.name}</small>
    {row.tags.map(t=><button className="drv36-manual" type="button" key={t} onClick={()=>selectTag(t)}>{t}</button>)}</div>)}
  </div>}
  {f.trash?<><p>恢复到云盘后仅内部可用。永久删除后无法恢复。</p><div className="drv-line drv36-bin"><button type="button" disabled={busy} onClick={()=>update('/restore')}><RotateCcw size={15}/>恢复到云盘</button>
   <Purge file={f} busy={busy} purge={()=>update('/purge',{confirmed:true})}/></div></>:<>
   <Preview file={f}/>
   <div className="drv-line"><a className="drv-down" href={f.url+'?download=1'} download={f.name}><Download size={15}/>下载原件</a>
   {pick&&<button type="button" className="drv-main" disabled={busy} onClick={()=>pick(f)}>{asLink?'生成链接并选用':'使用此文件'}<Check size={15}/></button>}</div>
   {pick?asLink&&<p>选用后生成 {asLink} 天访问链接，可到云盘撤销。{state.local?'仅这台电脑可打开。':'持链接者均能访问。'}</p>:<>
   {f.legacy?<p>此附件随业务记录保存。原件受保护，不能外发或修改。</p>:<>
    <div className="drv-fields">
     <label>文件名<input value={name} onChange={e=>setName(e.target.value)}/></label>
     <label>文件夹<select value={folder} onChange={e=>setFolder(e.target.value)}><option value="">未归类</option>{state.folders.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
     <label>关联项目<select value={project} onChange={e=>setProject(e.target.value)}><option value="">不关联项目</option>{projects.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
     {changed&&<div className="drv-line"><button type="button" disabled={busy} onClick={reset}>放弃修改</button>
      <button type="button" className="drv-main" disabled={busy} onClick={()=>update('/move',{name,folderId:folder,projectId:project})}>保存修改</button></div>}
    </div>
    {!f.private&&<div className="drv-links">
     <b>限时分享</b>
     <p>{state.local?'本机模式 · 链接仅能在此电脑打开。':'持链接者都能访问原文件，请先检查内容和元数据。'}</p>
     <div className="drv-line"><select aria-label="分享期限" value={days} onChange={e=>setDays(Number(e.target.value))}>{[1,3,7,15,30,90].map(d=><option key={d} value={d}>{d} 天</option>)}</select>
     <button type="button" disabled={busy||changed} onClick={()=>{if(window.confirm('生成「'+f.name+'」的 '+days+' 天访问链接？持有者可以下载原文件。'))void run(async()=>{setLink(await call('/share',{id:f.id,days}));setCopied(false)})}}><Link2 size={14}/>生成链接</button></div>
     {link&&links.some(x=>x.id===link.id)&&<><div className="drv-line"><input aria-label="分享链接" readOnly value={link.url} onFocus={e=>e.target.select()}/><button type="button" onClick={copy}><Copy size={14}/>{copied?'已复制':'复制'}</button></div><small>仅显示一次，请及时复制。</small></>}
     {links.map(l=><div className="drv-line" key={l.id}><small title={'创建于 '+date(l.at)}>{l.recipient?'委托给 '+l.recipient+' · '+l.title+' · ':''}{l.id.slice(0,5)} · {date(l.expiresAt)} 到期</small><button type="button" disabled={busy} onClick={()=>{if(confirm('立即撤销该链接？'))void run(()=>call('/revoke',{id:l.id}))}}>撤销</button></div>)}
    </div>}
    <div className="drv-line drv-bottom">
     {f.private?<small><Lock size={13}/> 永久仅内部</small>:<button type="button" disabled={busy} onClick={()=>{if(confirm('永久设为内部资料？所有分享和门户展示将立即失效。'))update('/private')}}><Lock size={14}/>设为仅内部</button>}
     <button type="button" title={locked?'请先解除所有引用':undefined} disabled={busy||locked} onClick={()=>{if(confirm('将「'+f.name+'」移入回收站？恢复后仅内部可用。'))update('/trash')}}><Trash2 size={14}/>移入回收站</button>
    </div>
   </>}
   </>}
  </>}
 </aside>
}

function Library({taskAccess=false,records=[],projectId='',notify,privateOnly=false,allowPrivate=false,shareDays,accept='',onPick,onClose,batch}:Props&Partial<Picker>){
 const input=useRef<HTMLInputElement>(null),sequence=useRef(0);
 const [tag,setTag]=useState(''),[recheck,signal]=useState(0);
 const [chosen,chooseIds]=useState<string[]>([]);
 const toggle=(id:string)=>chooseIds(old=>old.includes(id)?old.filter(x=>x!==id):[...old,id]);
 const picker=!!onPick,publicOnly=picker&&!privateOnly&&(!allowPrivate||!!shareDays);
 const [state,setState]=useState<State>({files:[],folders:[],shares:[],local:true,origin:'',projectFolders:[],links:[],briefs:[],stages:[]});
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [filter,setFilter]=useState('all'),[q,setQ]=useState(''),[project,setProject]=useState(projectId),[id,setId]=useState('');
 const [lock,setLock]=useState(privateOnly),[drag,setDrag]=useState(false),[category,setCategory]=useState('all');
 const [showPack,setShowPack]=useState(''),[stage,setStage]=useState('');
 const projects=useMemo(()=>state.projectFolders.length?state.projectFolders:records.filter(x=>x.kind==='project').map(x=>({name:String(x.name||x.code||x.id),id:String(x.id)})),[records,state.projectFolders]);
 const index=useMemo(()=>projectIndex(state,project),[state,project]);
 const current=projects.find(p=>p.id===project);
 const folder=state.folders.find(x=>x.id===filter);
 const selected=state.files.find(x=>x.id===id);
 const manualTags=useMemo(()=>{
  const map=new Map<string,string[]>();
  for(const row of state.links)if(row.tags.length)map.set(row.fileId,[...(map.get(row.fileId)||[]),...row.tags]);
  return map
 },[state.links]);
 function tags(f:DriveFile){return [...new Set([...(f.autoTags||[]),...(manualTags.get(f.id)||[])])]}
 function selectTag(value:string){setId('');setTag(value);setQ('')}
 function inspect(fileId:string){
  const f=state.files.find(x=>x.id===fileId);
  navigate(f?.trash?'trash':'all');setId(fileId)
 }
 async function refresh(){
  const current=++sequence.current;
  try{const next=await call('/state');if(sequence.current===current)setState(next)}
  catch(e){if(sequence.current===current)setError(errorText(e))}
  finally{if(sequence.current===current)setLoading(false)}
 }
 useEffect(()=>{void refresh();return ()=>{sequence.current++}},[]);
 useEffect(()=>{setProject(projectId);setId('');setStage('');setTag('')},[projectId]);
 async function run(task:()=>Promise<any>){
  if(busy)return;
  setError('');setMessage('');setBusy(true);
  try{await task()}catch(e){setError(errorText(e))}
  finally{await refresh();setBusy(false)}
 }
 const activeShares=new Set(state.shares.filter(s=>!s.revoked&&Date.parse(s.expiresAt)>Date.now()).map(s=>s.fileId));
 const candidates=state.files.filter(f=>(!publicOnly||!f.private)&&(!privateOnly||f.private)&&match(f,accept));
 const checked=batch?candidates.filter(f=>chosen.includes(f.id)&&!f.trash):[];
 const visible=candidates.filter(f=>{
  if(f.trash!==(filter==='trash')||project&&!index.contains(f))return false;
  if(folder&&folder.id!==f.folderId||filter==='private'&&!f.private||filter==='shared'&&!activeShares.has(f.id))return false;
  if(category==='photos'&&!image(f.mime)||category==='clips'&&!/^(video|audio)\//.test(f.mime)||category==='docs'&&/^(image|video|audio)\//.test(f.mime))return false;
  const group=index.stage(f);
  if(project&&stage&&group!==stage)return false;
  if(tag&&!tags(f).includes(tag))return false;
  return [f.name,f.originalName,...tags(f),...(project?[group,...index.tags(f)]:[])].join(' ').toLowerCase().includes(q.trim().toLowerCase())
 });
 function navigate(key:string,pid=''){setTag('');setProject(pid);setStage('');setCategory('all');setFilter(key);setId('');setQ('');setError('');setMessage('')}
 function addFolder(){
  const name=prompt('新建文件夹，例如「品牌素材」')?.trim();
  if(name)void run(async()=>{const f=await call('/folder',{name});navigate(f.id)});
 }
 function upload(files:File[]){
  if(!files.length||busy)return;
  void run(async()=>{
   const failures:string[]=[];let last:DriveFile|undefined,done=0;
   const privateMode=privateOnly||filter==='private'||(!publicOnly&&lock);
   for(const [i,f] of files.entries()){
    try{
     if(f.size===0||f.size>2147483648)throw Error('文件为空或大于 2 GB。');
     if(!match({name:f.name,mime:f.type},accept))throw Error('格式不符合本次选择范围。');
     setMessage('正在上传 '+(i+1)+' / '+files.length+' · '+f.name+' · '+sizeLabel(f.size));
     const params=new URLSearchParams({name:f.name,projectId:project,folderId:folder?.id||'',private:privateMode?'1':'0',...(project&&!picker?{material:'1',stage}:{})});
     const res=await bridge().workspaceFetch('/ledger/api/drive/upload?'+params.toString(),{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:f});
     const data=await res.json();
     if(!res.ok)throw Error(data.error||'上传失败。');
     if(publicOnly&&data.private)throw Error('已保存到仅内部区，不能对外使用。');
     last=data as DriveFile;done++;
    }catch(e){failures.push(f.name+' · '+errorText(e))}
   }
   if(last){
    if(filter==='shared'||filter==='trash')setFilter('all');
    setCategory('all');setQ('');setTag('');signal(n=>n+1);if(!batch)setId(last.id);
   }
   const msg=done?'已保存 '+done+' 个文件。':'';
   setMessage(msg);
   if(failures.length)setError(failures.slice(0,3).join(' / '));
   else if(!picker&&msg)notify?.(msg);
  })
 }
 async function choose(file:DriveFile){
  if(!onPick||busy)return;
  if(shareDays&&!confirm('为「'+file.name+'」生成 '+shareDays+' 天分享链接？任何拿到链接的人都可以下载原文件。'+(state.local?'本机模式下只在本电脑有效。':'')))return;
  setBusy(true);setError('');
  try{
   if(shareDays){
    const link:Link=await call('/share',{id:file.id,days:shareDays});
    await onPick({...file,shareUrl:link.url,expiresAt:link.expiresAt});
   }else await onPick(file)
  }catch(e){setError(errorText(e))}finally{setBusy(false)}
 }
 const hint=batch?batch.label+' · 请选择可分享素材。只有确认发单后才会创建链接。':privateOnly?'仅内部资料，禁止外发。':publicOnly?shareDays?'只显示可分享的文件，选用前确认有效期。':'只显示可展示的素材。上传后默认不对外开放。':'合同、票据和财务报表归入仅内部区。单个文件最多 2 GB。';
 const filters=[['all','全部文件',Cloud],...(!publicOnly&&!privateOnly?[['private','仅内部',Lock]]:[]),...(!picker?[['shared','分享中',Link2],['trash','回收站',Trash2]]:[])] as const;
 const used=state.files.reduce((a,b)=>a+b.size,0);
 return <div className={'drv'+(picker?' drv-mini':'')+(drag?' drv-drag':'')}
 onDragOver={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();setDrag(true)}}}
 onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setDrag(false)}}
 onDrop={e=>{e.preventDefault();setDrag(false);upload(Array.from(e.dataTransfer.files))}}>
  <div className="drv-head">
   <div><h2><Cloud size={23}/>{picker?'从云盘选择':'工作台云盘'}</h2><p>{hint}</p></div>
   <div className="drv-actions">
    {!privateOnly&&!publicOnly&&filter!=='trash'&&<label title="仅内部文件不能用于分享和门户"><input type="checkbox" checked={lock||filter==='private'} disabled={filter==='private'} onChange={e=>setLock(e.target.checked)}/> 仅内部</label>}
    {!picker&&taskAccess&&<DriveNaming files={state.files} projects={projects} folders={state.folders} project={current} folder={folder} file={selected} refresh={refresh} recheck={recheck} inspect={inspect}/>}
    {!picker&&filter!=='trash'&&<button type="button" onClick={addFolder} disabled={busy}><FolderPlus size={15}/>新建文件夹</button>}
    {batch&&<button type="button" className="drv-main" onClick={()=>batch.accept(checked)} disabled={!checked.length||checked.length>batch.limit||busy}>选用 {checked.length} 份文件</button>}
    <input type="file" multiple hidden ref={input} onChange={e=>{upload(Array.from(e.target.files||[]));e.target.value=''}} accept={accept.split(',').filter(Boolean).map(t=>/^(image|video|audio)$/.test(t)?t+'/*':t).join(',')}/>
    {filter!=='trash'&&<button type="button" className="drv-main" disabled={busy} onClick={()=>input.current?.click()}><Upload size={15}/>上传文件</button>}
    {onClose&&<button type="button" aria-label="关闭云盘" onClick={onClose}><X size={17}/></button>}
   </div>
  </div>
  {message&&<div className="drv-note" role="status">{message}</div>}
  {error&&<div className="drv-note drv-error" role="alert">{error}</div>}
  <div className={'drv-body'+(selected?' drv-open':'')}>
   <div className="drv-nav">
    {filters.map(([key,label,Icon]:any)=><button key={key} type="button" aria-pressed={!project&&filter===key} onClick={()=>navigate(key)}><Icon size={16}/>{label}</button>)}
    {!picker&&projects.length>0&&<>
     <div className="drv-cap">项目文件夹 · {projects.length}</div>
     {projects.map(p=><button type="button" className="pm-project-folder" key={p.id} title={p.name} aria-pressed={project===p.id} onClick={()=>navigate('all',p.id)}><FolderOpen size={15}/><span>{p.name}</span></button>)}
    </>}
    <div className="drv-cap">自定义文件夹</div>
    {state.folders.map(f=><button type="button" key={f.id} aria-pressed={filter===f.id} onClick={()=>navigate(f.id)}><FolderOpen size={15}/><span>{f.name}</span></button>)}
    {!picker&&<small>{state.files.length} 个文件 · {sizeLabel(used)}<br/>{state.local?'本机存储':'工作台服务器'} · 含回收站</small>}
   </div>
   <div className="drv-center">
    {!picker&&current&&<div className="pm-drive-title"><b><FolderOpen size={16}/><span title={current.name}>{current.name}</span></b>
      <button type="button" disabled={busy} onClick={()=>setShowPack(project)}>整理项目资料 <ChevronRight size={14}/></button></div>}
    {project&&<div className="pm-drive-stages" aria-label="资料阶段">
      {['',...state.stages].map(k=><button key={k} type="button" aria-pressed={stage===k} onClick={()=>{setStage(k);setId('')}}>{k?stageLabel(k):'全部阶段'}</button>)}
    </div>}
    <div className="drv-bar">
     <label><Search size={16}/><input aria-label="搜索云盘文件" placeholder="搜索文件名、原名或标签"  value={q} onChange={e=>{setId('');setQ(e.target.value)}}/></label>
     <select aria-label="按项目筛选" value={project} onChange={e=>{setId('');setProject(e.target.value);setStage('');setTag('')}}><option value="">全部项目</option>{projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
     {!accept&&<select aria-label="文件类型" value={category} onChange={e=>{setId('');setCategory(e.target.value)}}><option value="all">全部类型</option><option value="photos">图片</option><option value="clips">影音</option><option value="docs">文档</option></select>}
     <button type="button" aria-label="刷新" disabled={busy} onClick={()=>void run(async()=>{})}><RefreshCw size={15}/></button>
    </div>
    {tag&&<div className="drv36-filter"><button type="button" onClick={()=>setTag('')} aria-label={'清除标签筛选 '+tag}>{tag}<X size={13}/></button><span>标签筛选</span></div>}
    <div className="drv-meta"><small>{folder?.name||filters.find(x=>x[0]===filter)?.[1] as string} · {visible.length} 项</small>
     {!picker&&folder?<div><button type="button" onClick={()=>{const name=prompt('重命名文件夹',folder.name)?.trim();if(name)void run(()=>call('/rename-folder',{id:folder.id,name}))}}>改名</button>
     <button type="button" onClick={()=>{if(confirm('移除该文件夹？其中的文件将保留在「全部文件」。'))void run(async()=>{await call('/remove-folder',{id:folder.id});navigate('all')})}}>移除</button></div>:<small>{filter==='trash'?'选择文件恢复或永久删除':'可拖入文件上传'}</small>}</div>
    <div className="drv-list">
     {!visible.length?<div className="drv-empty"><Picture size={29}/><b>{loading?'正在读取云盘…':filter==='trash'?'回收站为空':'没有匹配的文件'}</b><small>{q||project||tag?'可调整筛选条件。':filter==='trash'?'移入回收站的文件会显示在这里。':'点击「上传文件」或拖入文件'}</small></div>:visible.map(f=><div className="drv36-row" key={f.id}><button type="button" className="drv-file" aria-pressed={batch?chosen.includes(f.id):id===f.id}
      disabled={!!batch&&(busy||batch.exclude.includes(f.id)||(!chosen.includes(f.id)&&chosen.length>=batch.limit))}
      onClick={()=>batch?toggle(f.id):setId(f.id)}>
      {batch&&<span className="drv-batch-check" aria-hidden="true">{(batch.exclude.includes(f.id)||chosen.includes(f.id))&&<Check size={14}/>}</span>}
      <span className="drv-icon"><Mark f={f}/></span>
      <span className="drv-title"><b title={f.name}>{f.name}</b><small>{sizeLabel(f.size)} · {project?[stageLabel(index.stage(f)),...index.tags(f)].join(' · '):projects.find(p=>p.id===f.projectId)?.name||date(f.at)}</small></span>
      {!picker&&!!f.references?.length&&<span className="drv36-ref-count" title="打开详情查看引用位置"><Link2 size={12}/>{f.references.length} 处引用</span>}
      {f.legacy?<span className="drv-tag">业务附件</span>:f.private?<Lock size={14} aria-label="仅内部"/>:picker&&activeShares.has(f.id)?<Link2 size={15} aria-label="分享中"/>:null}{!batch&&<ChevronRight size={14}/>}
     </button>
     {!batch&&!!tags(f).length&&<div className="drv36-chips">
      {tags(f).slice(0,4).map(t=><button key={t} type="button" className={f.autoTags?.includes(t)?'':'drv36-manual'} onClick={()=>selectTag(t)} title={(f.autoTags?.includes(t)?(f.tagSource||'自动'):'项目')+'标签 · 筛选 '+t} aria-pressed={tag===t}>{t}</button>)}
      {tags(f).length>4&&<button type="button" onClick={()=>setId(f.id)} title="查看全部标签">+{tags(f).length-4}</button>}
     </div>}
     </div>)}
    </div>
   </div>
   {selected&&<Details showProject={setShowPack} selectTag={selectTag} key={selected.id} file={selected} state={state} projects={projects} run={run} busy={busy} pick={picker?choose:undefined} asLink={shareDays} close={()=>setId('')}/>}
  </div>
  {showPack&&<ProjectMaterials projectId={showPack} notify={notify} onClose={()=>{setShowPack('');signal(n=>n+1);void refresh()}}/>}
 </div>
}
export default function Drive(props:Props){return <Library {...props}/>}
export function DrivePicker(props:Picker){
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const d=dialog.current!;d.showModal();return ()=>d.close()},[]);
 return createPortal(<dialog className="drv-dialog" aria-label="从云盘选择" ref={dialog} onCancel={e=>{e.preventDefault();props.onClose()}} onKeyDown={e=>e.stopPropagation()} onMouseDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();if(e.target===e.currentTarget)props.onClose()}}>
  <Library {...props}/>
 </dialog>,document.body)
}
