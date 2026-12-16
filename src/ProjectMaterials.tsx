import React,{useEffect,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {ArrowLeft,Check,ChevronRight,Cloud,Download,FolderOpen,History,Lock,RefreshCw,Search,Sparkles,Tags,Upload,X} from 'lucide-react';
import type {DriveFile} from './Drive';
import {Mark,Preview,date,sizeLabel} from './DrivePreview';

type Folder={id:string,name:string,code?:string};
type Link={projectId:string,fileId:string,stage:string,tags:string[],ai:boolean};
export type Shelf={files:DriveFile[],folders:Folder[],projectFolders:Folder[],links:Link[],briefs:{projectId:string,fileId:string}[],stages:string[]};
type Source={name:string,origin:string,folder:string,project:string,at:string};
type Item=DriveFile&{stage:string,tags:string[],ai:boolean,aiEligible:boolean,aiReason:string,source:Source,added:string,updated:string};
type Pack={project:Folder,files:Item[],stages:string[],revision:number};
type Event={seq:number,at:string,byId:string,action:string,info:{byName?:string,name?:string,tags?:string[],stage?:string,ai?:boolean}};
type Props={projectId:string,onClose:()=>void,notify?:(message:string)=>void};
type Change=(action:string,ids:string[],extra?:Record<string,unknown>)=>Promise<boolean>;
const drive=(route:string,body?:any)=>(window as any).filmledger.drive(route,body);
const fail=(e:any)=>e?.message||'未完成，请检查连接并重试。';
const labels:Record<string,string>={需求:'需求 Brief',前期:'前期',中期:'中期',后期:'后期',交付:'交付物',商务:'商务',其他:'其他'};
export const stageLabel=(key:string)=>labels[key]||key;
const parseTags=(s:string)=>[...new Set(s.split(/[,，;；#\s]+/).map(t=>t.trim()).filter(Boolean))];
const fullDate=(s:string)=>new Date(s).toLocaleString('zh-CN',{hour12:false});
export function projectIndex(s:Shelf,id:string){
 const links=new Map(s.links.filter(l=>l.projectId===id).map(l=>[l.fileId,l]));
 const briefs=new Set(s.briefs.filter(l=>l.projectId===id).map(l=>l.fileId));
 return {
  contains:(f:DriveFile)=>f.projectId===id||links.has(f.id)||briefs.has(f.id),
  stage:(f:DriveFile)=>links.get(f.id)?.stage||(briefs.has(f.id)?'需求':f.defaultStage||'其他'),
  tags:(f:DriveFile)=>links.get(f.id)?.tags||(briefs.has(f.id)?['线索原件']:[]),
  isBrief:(f:DriveFile)=>briefs.has(f.id)
 }
}
function Assignment({stages,stage,setStage,tags,setTags,add=false}:{stages:string[],stage:string,setStage:(s:string)=>void,tags:string,setTags:(s:string)=>void,add?:boolean}){
 return <>
  <select aria-label="归入阶段" value={stage} onChange={e=>setStage(e.target.value)}>
   {add&&<option value="">保留各自阶段</option>}
   {stages.map(v=><option key={v} value={v}>{stageLabel(v)}</option>)}
  </select>
  <input aria-label="自定义标签" value={tags} placeholder={add?'追加标签，用逗号分隔':'标签，用空格或逗号分隔'} maxLength={252} onChange={e=>setTags(e.target.value)}/>
 </>
}
function Side({file,close,busy,pack,change,ai}:{file:Item,close:()=>void,busy:boolean,pack:Pack,change:Change,ai:(items:Item[],value:boolean)=>void}){
 const [stage,setStage]=useState(file.stage),[tags,setTags]=useState(file.tags.join('，'));
 const [events,setEvents]=useState<Event[]>([]),[err,setErr]=useState('');
 const dirty=stage!==file.stage||JSON.stringify(parseTags(tags))!==JSON.stringify(file.tags);
 useEffect(()=>{
  let here=true;
  drive('/material-events?'+new URLSearchParams({projectId:pack.project.id,fileId:file.id})).then((v:any)=>{if(here)setEvents(v.events)}).catch((e:any)=>{if(here)setErr(fail(e))});
  return ()=>{here=false}
 },[pack.revision,file.id,pack.project.id]);
 return <aside className="drv-side pm-side">
  <div className="drv-line"><b>{file.name}</b><button type="button" disabled={busy} onClick={close} aria-label="关闭文件信息"><X size={15}/></button></div>
  <small>{sizeLabel(file.size)} · {file.private?'仅内部':'可作素材'}</small>
  {file.trash?<p>原件在回收站，已暂停读取。恢复后请重新设置 AI 用途。</p>:<>
   <Preview file={file}/>
   <div className="drv-line"><a className="drv-down" href={file.url+'?download=1'} download={file.name}><Download size={14}/>下载原件</a>
   {file.aiEligible&&<button disabled={busy||dirty} aria-pressed={file.ai} type="button" onClick={()=>ai([file],!file.ai)}><Sparkles size={14}/>{file.ai?'停用 AI 参考':'允许 AI 参考'}</button>}</div>
   {file.aiReason&&<p>{file.aiReason}</p>}
   {!!file.autoTags?.length&&<><h4><Sparkles size={14}/>{file.tagSource||'自动'}标签</h4><small>{file.autoTags.join(' · ')}</small></>}
   <h4><Tags size={14}/>阶段和标签</h4>
   <div className="pm-edit">
    <Assignment stages={pack.stages} stage={stage} setStage={setStage} tags={tags} setTags={setTags}/>
    {dirty&&<><button className="drv-main" type="button" disabled={busy} onClick={()=>void change('edit',[file.id],{stage,tags:parseTags(tags)})}>保存分类</button>
    {stage==='商务'&&file.ai&&<small>改为商务后会暂停 AI 参考。</small>}</>}
   </div>
  </>}
  <h4><FolderOpen size={14}/>原件来源</h4>
  <p>{[file.source.origin,file.source.project,file.source.folder,file.source.name].filter(Boolean).join(' / ')}</p>
  <small>存入云盘　{fullDate(file.source.at)}<br/>加入项目　{fullDate(file.added)}<br/><span title={file.id}>文件编号　{file.id.slice(0,8)}</span></small>
  <h4><History size={14}/>最近操作</h4>
  {err&&<p role="alert">{err}</p>}
  {events.map(e=><div className="pm-record" key={e.seq}><b>{e.action}</b>
   <small>{[e.info.name,e.info.stage,...(e.info.tags||[])].filter(Boolean).join(' · ')}</small><small title={e.byId}>{fullDate(e.at)} · {e.info.byName||'本地管理员'}</small></div>)}
  <button type="button" className="pm-out" disabled={busy} onClick={()=>void change('remove',[file.id])}>移出资料包</button>
 </aside>
}

export default function ProjectMaterials({projectId,onClose,notify}:Props){
 const dialog=useRef<HTMLDialogElement>(null),input=useRef<HTMLInputElement>(null),epoch=useRef(0),lock=useRef(false);
 const [pack,setPack]=useState<Pack>(),[shelf,setShelf]=useState<Shelf>(),[busy,setBusy]=useState(false);
 const [message,setMessage]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 const [picker,setPicker]=useState(false),[scope,setScope]=useState('p:'+projectId),[privateUpload,setPrivate]=useState(false);
 const [selected,setSelected]=useState<string[]>([]),[preview,setPreview]=useState(''),[q,setQ]=useState(''),[purpose,setPurpose]=useState(''),[stage,setStage]=useState('');
 const [tag,setTag]=useState(''),[editing,setEditing]=useState(false),[batchStage,setBatchStage]=useState(''),[batchTags,setBatchTags]=useState('');
 const [drag,setDrag]=useState(false);
 async function reload(){
  const turn=++epoch.current;
  try{
   const [data,all]=await Promise.all([drive('/project?'+new URLSearchParams({projectId})),drive('/state')]);
   if(turn===epoch.current){setPack(data);setShelf(all)}
  }catch(e){if(turn===epoch.current)setError(fail(e))}
  finally{if(turn===epoch.current)setLoading(false)}
 }
 useEffect(()=>{
  const el=dialog.current!;el.showModal();
  const previous=document.body.style.overflow;document.body.style.overflow='hidden';
  return ()=>{el.close();document.body.style.overflow=previous}
 },[]);
 useEffect(()=>{void reload();return ()=>{epoch.current++}},[projectId]);
 function resetSelection(){setSelected([]);setEditing(false);setBatchTags('');setBatchStage('');setPreview('')}
 function reset(){resetSelection();setTag('');setQ('');setStage('');setPurpose('')}
 function togglePicker(value:boolean){reset();setMessage('');setError('');setScope('p:'+projectId);setPicker(value)}
 function dismiss(){
  if(lock.current)return;
  if(preview)setPreview('');
  else if(picker)togglePicker(false);
  else onClose()
 }
 async function run(fn:()=>Promise<void>){
  if(lock.current)return false;
  lock.current=true;setBusy(true);setMessage('');setError('');
  try{await fn();return true}catch(e){setError(fail(e));return false}
  finally{await reload();lock.current=false;setBusy(false)}
 }
 const change:Change=async(action,ids,extra={})=>{
  if(!ids.length||!pack)return false;
  if(action==='remove'&&!confirm('从本项目资料包移出 '+ids.length+' 份资料？仅解除关联并停止本项目 AI 参考，原件及已有分享不变。'))return false;
  return run(async()=>{
   const r=await drive('/materials',{projectId,action,ids,...extra,revision:pack.revision});
   const title:Record<string,string>={add:'已加入资料包',remove:'已移出资料包',edit:'已更新分类',label:'已更新分类',ai:extra.ai?'已允许 AI 参考':'已停用 AI 参考'};
   if(action==='add'){togglePicker(false);if(ids.length===1)setPreview(ids[0])}
   else if(action==='edit'||action==='ai'){setSelected([]);setEditing(false)}
   else resetSelection();
   setMessage(title[action]+' · '+r.count+' 份');
  })
 };
 function useAI(items:Item[],value:boolean){
  const scope=items.filter(f=>f.aiEligible&&f.ai!==value);
  if(!scope.length)return;
  const privateCount=scope.filter(f=>f.private).length;
  if(value&&privateCount>0&&!confirm('允许本项目 AI 参考这 '+scope.length+' 份资料？'+(privateCount?'其中 '+privateCount+' 份仅内部可见，请确认允许提供给模型并已去除敏感信息。':'请先确认已去除敏感信息。')+'\n项目规划会使用选中的文件，不会自动发给伙伴。'))return;
  void change('ai',scope.map(f=>f.id),{ai:value})
 }
 function upload(files:File[]){
  if(!files.length||!pack||picker||busy)return;
  void run(async()=>{
   const errs:string[]=[];let count=0,id='';
   for(const [i,f] of files.entries()){
    try{
     if(f.size===0||f.size>2147483648)throw Error('文件为空或大于 2 GB。');
     setMessage('正在上传 '+(i+1)+' / '+files.length+' · '+f.name);
     const params=new URLSearchParams({name:f.name,projectId,material:'1',stage,private:privateUpload?'1':'0'});
     const res=await (window as any).filmledger.workspaceFetch('/ledger/api/drive/upload?'+params.toString(),{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:f});
     const result=await res.json();
     if(!res.ok)throw Error(result.error||'上传失败。');
     id=result.id;count++
    }catch(e){errs.push(f.name+' · '+fail(e))}
   }
   reset();if(count===1)setPreview(id);
   const msg='已上传 '+count+' 份资料，已存入项目文件夹。';
   setMessage(count?msg:'');if(errs.length)setError(errs.slice(0,3).join(' / '));else notify?.(msg)
  })
 }
 const cards=pack?.files||[];
 const selectedSet=new Set(selected),inside=new Map(cards.map(f=>[f.id,f]));
 const nameId=scope.startsWith('p:')?scope.slice(2):'';
 const index=useMemo(()=>shelf?projectIndex(shelf,nameId||projectId):undefined,[shelf,nameId,projectId]);
 const mine=useMemo(()=>shelf?projectIndex(shelf,projectId):undefined,[shelf,projectId]);
 const unused=shelf?.files.filter(f=>!f.trash&&!inside.has(f.id)&&mine?.contains(f)).length||0;
 const view=inside.get(preview);
 const rows:DriveFile[]=picker?(shelf?.files||[]).filter(f=>{
  if(f.trash||inside.has(f.id))return false;
  if(nameId)return index?.contains(f);
  if(scope.startsWith('f:'))return f.folderId===scope.slice(2);
  if(scope==='leads')return mine?.isBrief(f);
  if(scope==='private')return f.private;
  return true
 }):cards;
 const aiCount=cards.filter(f=>f.ai).length;
 const getStage=(f:DriveFile)=>inside.get(f.id)?.stage||index?.stage(f)||'其他';
 const getTags=(f:DriveFile)=>[...new Set([...(f.autoTags||[]),...(inside.get(f.id)?.tags||index?.tags(f)||[])])];
 const tags=[...new Set(rows.flatMap(getTags))].sort((a,b)=>a.localeCompare(b,'zh'));
 const scoped=rows.filter(f=>{
  if(purpose==='ai'&&!inside.get(f.id)?.ai||purpose==='private'&&!f.private||purpose==='trash'&&!f.trash)return false;
  if(tag&&!getTags(f).includes(tag))return false;
  return [f.name,f.originalName,getStage(f),...getTags(f),inside.get(f.id)?.source.name].join(' ').toLowerCase().includes(q.toLowerCase().trim())
 });
 const visible=scoped.filter(f=>!stage||getStage(f)===stage);
 const counts=new Map<string,number>();
 for(const f of scoped)counts.set(getStage(f),(counts.get(getStage(f))||0)+1);
 const isAll=visible.length>0&&visible.every(f=>selectedSet.has(f.id));
 const chosen=cards.filter(f=>selectedSet.has(f.id));
 const allowCount=chosen.filter(f=>f.aiEligible&&!f.ai).length;
 const stopCount=chosen.filter(f=>f.ai).length;
 function check(id:string){setSelected(ids=>ids.includes(id)?ids.filter(i=>i!==id):[...ids,id])}
 function pickAll(){
  const ids=visible.map(f=>f.id);
  setSelected(isAll?[]:ids);setEditing(false)
 }
 function add(){
  if(selected.length===0)return;
  const picked=visible.filter(f=>selectedSet.has(f.id));
  const fromOther=picked.filter(f=>f.projectId&&f.projectId!==projectId).length;
  if(fromOther&&!confirm('包含其他项目的 '+fromOther+' 份原件。确认关联到本项目？原文件位置、仅内部限制及已有外链均不变。'))return;
  void change('add',selected,{stage:batchStage,tags:parseTags(batchTags),autoBrief:!!(window as any).BAICE_AI})
 }

 return createPortal(<dialog ref={dialog} aria-label="项目资料" className="drv-dialog pm-dialog" onCancel={e=>{e.preventDefault();dismiss()}} onKeyDown={e=>e.stopPropagation()} onMouseDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();if(e.target===e.currentTarget)dismiss()}}>
  <div className={'drv pm'+(drag?' drv-drag':'')} onDragOver={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();if(!picker)setDrag(true)}}} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setDrag(false)}} onDrop={e=>{e.preventDefault();setDrag(false);upload(Array.from(e.dataTransfer.files))}}>
   <div className="pm-heading">
    <div className="pm-title">
     <small>{pack?.project.code||'项目'}　/　项目资料</small>
     <h2 title={pack?.project.name}>{picker?'从云盘选择':pack?.project.name||'项目资料'}</h2>
    </div>
    <div className="drv-actions">
     {picker?<button type="button" disabled={busy} onClick={()=>togglePicker(false)}><ArrowLeft size={15}/>返回资料包</button>:<>
      <button type="button" disabled={!pack||busy} onClick={()=>togglePicker(true)}><Cloud size={16}/>从云盘选择</button>
      <input type="file" multiple ref={input} hidden onChange={e=>{upload(Array.from(e.currentTarget.files||[]));e.currentTarget.value=''}}/>
      <button className="drv-main" type="button" disabled={!pack||busy} onClick={()=>input.current?.click()}><Upload size={15}/>上传资料</button>
     </>}
     <button type="button" className="pm-close" aria-label="关闭项目资料" disabled={busy} onClick={onClose}><X size={17}/></button>
    </div>
   </div>
   {error&&<div className="drv-note drv-error" role="alert">{error}</div>}
   {message&&<div className="drv-note" role="status">{message}</div>}
   {(!pack||!shelf)?<div className="drv-empty">{loading?'正在读取项目资料…':<button type="button" onClick={()=>void run(async()=>{})}>重试</button>}</div>:<>
    <div className="pm-context">
     {picker?<><b><FolderOpen size={15}/>{pack.project.name}</b><p>只列出未加入的文件。全选会关联当前筛选结果，之后上传的新文件需另行勾选。</p></>:
      <><div className="pm-overview"><b>资料包 {cards.length}</b>
       <button type="button" aria-pressed={purpose==='ai'} onClick={()=>{reset();setPurpose(purpose==='ai'?'':'ai')}}><Sparkles size={14}/>AI 可参考 {aiCount}</button>
       {unused>0&&<button type="button" onClick={()=>togglePicker(true)}><Cloud size={14}/>本项目另有 {unused} 份可选 <ChevronRight size={13}/></button>}</div>
       <p>{(window as any).BAICE_AI?'新加入的普通需求、前期资料默认用于本项目规划，可随时停用。仅内部、商务及敏感文件不会自动选用。':'仅在本项目整理资料，原有分享不变。'}</p>
      </>}
    </div>
    <div className={'pm-layout'+(view?' pm-has-side':'')}>
     <div className="pm-main">
      {picker&&<label className="pm-scope">选择文件夹
       <select aria-label="云盘文件夹" value={scope} onChange={e=>{reset();setScope(e.target.value)}}>
        <option value={'p:'+projectId}>本项目 · {pack.project.name}</option>
        <option value="leads">本项目线索原件</option>
        <option value="*">整个云盘</option>
        <option value="private">仅内部资料</option>
        <optgroup label="自定义文件夹">{shelf.folders.map(f=><option key={f.id} value={'f:'+f.id}>{f.name}</option>)}</optgroup>
        <optgroup label="其他项目">{shelf.projectFolders.filter(p=>p.id!==projectId).map(p=><option key={p.id} value={'p:'+p.id}>{p.code} {p.name}</option>)}</optgroup>
       </select>
      </label>}
      <div className="pm-categories">
       {['',...pack.stages].map(k=><button type="button" key={k} aria-pressed={k===stage} onClick={()=>{setStage(k);resetSelection()}}>{k?stageLabel(k):'全部'}<small>{k?counts.get(k)||0:scoped.length}</small></button>)}
      </div>
      <div className="drv-bar pm-find">
       <label><Search size={15}/><input aria-label="搜索资料" value={q} placeholder="搜索文件、原名或标签" onChange={e=>{setQ(e.target.value);resetSelection()}}/></label>
       {tags.length>0&&<select aria-label="筛选标签" value={tag} onChange={e=>{setTag(e.target.value);resetSelection()}}>
        <option value="">全部标签</option>
        {tags.map(t=><option key={t} value={t}>{t}</option>)}
       </select>}
       {!picker&&<select aria-label="筛选用途" value={purpose} onChange={e=>{setPurpose(e.target.value);resetSelection()}}>
        <option value="">全部用途</option>
        <option value="ai">AI 参考</option>
        <option value="private">仅内部</option>
        <option value="trash">回收站内</option>
       </select>}
       <button type="button" aria-label="刷新项目资料" disabled={busy} onClick={()=>{resetSelection();void run(async()=>{})}}><RefreshCw size={15}/></button>
      </div>
      <div className="pm-batch">
       <label><input type="checkbox" aria-label="全选当前结果" checked={isAll} disabled={!visible.length||busy} onChange={pickAll}/>{isAll?'取消全选':'全选'} · {selected.length||visible.length} 份</label>
       {selected.length>0?<div>
        <button type="button" disabled={busy||chosen.some(x=>x.trash)} onClick={()=>setEditing(v=>!v)}><Tags size={13}/>{editing?'收起分类':'批量分类'}</button>
        {!picker&&allowCount>0&&<button type="button" disabled={busy} onClick={()=>useAI(chosen,true)}>允许 AI 参考 {allowCount} 份</button>}
        {!picker&&stopCount>0&&<button type="button" disabled={busy} onClick={()=>useAI(chosen,false)}>停用 AI 参考</button>}
        {!picker&&<button type="button" disabled={busy} onClick={()=>void change('remove',selected)}>移出</button>}
       </div>:!picker&&<label title="启用后，本次上传文件将禁用外链与门户发布"><input type="checkbox" checked={privateUpload} disabled={busy} onChange={e=>setPrivate(e.target.checked)}/>上传仅内部</label>}
      </div>
      {editing&&selected.length>0&&<div className="pm-edit pm-bulk">
       <Assignment stages={pack.stages} stage={batchStage} setStage={setBatchStage} tags={batchTags} setTags={setBatchTags} add/>
       {!picker&&<button className="drv-main" type="button" disabled={busy||(!batchStage&&!parseTags(batchTags).length)} onClick={()=>void change('label',selected,{stage:batchStage,tags:parseTags(batchTags)})}>应用分类</button>}
      </div>}
      <div className="pm-list">
       {!visible.length&&<div className="drv-empty"><FolderOpen size={30}/>
        <b>{picker?'当前没有可加入的文件':!cards.length?'把这次项目要用的文件挑出来':'没有匹配的资料'}</b>
        {q||tag||stage||purpose?<button type="button" onClick={reset}>清空筛选</button>:picker?scope==='*'?<p>上传新文件后再来选择。</p>:<button type="button" onClick={()=>setScope('*')}>查看整个云盘</button>:<p>上传 Brief、脚本或样片。也可以在云盘按文件夹全选。</p>}
       </div>}
       {visible.map(f=>{
        const item=inside.get(f.id),name=shelf.folders.find(p=>p.id===f.folderId)?.name,other=shelf.projectFolders.find(p=>p.id===f.projectId&&p.id!==projectId)?.name;
        return <div className="pm-row" key={f.id} data-selected={selectedSet.has(f.id)||view?.id===f.id}>
         <input type="checkbox" aria-label={'选择 '+f.name} disabled={busy} checked={selectedSet.has(f.id)} onChange={()=>check(f.id)}/>
         <button className="pm-file" type="button" disabled={busy} onClick={()=>picker?check(f.id):setPreview(f.id)}>
          <span className="drv-icon"><Mark f={f}/></span>
          <span className="pm-filename"><b title={f.name}>{f.name}</b>
           <small>{[stageLabel(getStage(f)),...getTags(f),!item&&(mine?.isBrief(f)?'线索原件':other||name),sizeLabel(f.size),date(f.at)].filter(Boolean).join(' · ')}</small>
          </span>
          {f.trash?<em>已移除原件</em>:<>{f.private&&<Lock size={13} aria-label="仅内部"/>}{item?.ai&&<em><Sparkles size={12}/>AI</em>}</>}
          {!picker&&<ChevronRight size={14}/>}
         </button>
         {picker&&!f.trash&&<a href={f.url+'?download=1'} download={f.name} aria-label={'下载 '+f.name}><Download size={15}/></a>}
        </div>
       })}
      </div>
      <div className="pm-foot">
       {picker?<><small>已选 {selected.length} 份{batchStage?' · '+stageLabel(batchStage):''} · 不复制原件</small><button type="button" className="drv-main" onClick={add} disabled={busy||!selected.length}><Check size={15}/>加入资料包</button></>:
        <small>{drag?'松开鼠标上传到本项目':stage?'上传的文件会归到「'+stageLabel(stage)+'」':'将文件拖入此处上传，点文件可预览、加标签或查看操作记录。'}</small>}
      </div>
     </div>
     {view&&<Side key={view.id+view.updated} file={view} busy={busy} change={change} pack={pack} ai={useAI} close={()=>setPreview('')}/>}
    </div>
   </>}
  </div>
 </dialog>,document.body)
}
