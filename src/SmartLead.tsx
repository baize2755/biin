import {useEffect,useState,useRef,useContext} from 'react';
import {discardShare,useLeadShare} from './LeadShare';
import {Camera,MessagesSquare,ClipboardPaste,Upload,HardDrive,LoaderCircle,Sparkles,Check,Search,Paperclip,X,Lock,FileText,ArrowUpRight,ScanText} from 'lucide-react';
import {AssetAccess} from './AssetButton';
import {categoryName} from '../lib/categories.mjs';
import type {DriveFile} from './Drive';

type RecordFile=Pick<DriveFile,'id'|'name'|'mime'|'size'>;
export type LeadMaterial=RecordFile;
export type LeadValues={title:string;contact:string;company:string;person:string;notes:string;categoryId:string;expected:string;source:string;phase?:string;next?:string;note?:string;followUpDate?:string};
type Field=keyof LeadValues;
export type LeadMatch={id:string;type:'lead'|'client';title:string;company:string;reason:string;phase?:string};
type Suggestions={matches:LeadMatch[];automatic?:boolean;guide?:{nextSteps:string[];execution:string[];reply:string;assisted?:boolean};values:LeadValues;warnings:string[];source:string;preselected:Field[]};
type Props={files:RecordFile[];setFiles:(f:RecordFile[])=>void;draft:LeadValues;apply:(fields:Partial<LeadValues>,automatic?:boolean)=>void;
 follow:boolean;onVersion:(available:boolean)=>void;onMatch?:(match:LeadMatch,values:LeadValues)=>boolean;
 onLock:(locked:boolean)=>void;disabled:boolean};
const names:Record<Field,string>={title:'需求简述',categoryId:'项目类别',company:'客户或品牌',person:'联系人',contact:'联系方式',expected:'预算（元）',source:'来源',notes:'补充需求',phase:'建议阶段',note:'沟通记录',next:'下一步',followUpDate:'下次联系'};
const phaseNames:Record<string,string>={brief:'需求沟通',proposal:'准备方案',submitted:'已提交',waiting:'待反馈',paused:'暂停'};
const intakeKeys:Field[]=['title','company','person','contact','expected','categoryId','source','followUpDate','notes'];
const touchKeys:Field[]=['note','phase','next','followUpDate','company','person','contact'];
const MB=1024*1024;
const extensions='.txt,.md,.csv,.pdf,.docx,.doc,.xlsx,.pptx,.jpg,.jpeg,.png,.webp';
const fits=(f:RecordFile|File)=>f.size>0&&f.size<=8*MB&&extensions.split(',').some(e=>f.name.toLowerCase().endsWith(e));
const size=(n:number)=>n<MB?Math.ceil(n/1024)+' KB':(n/MB).toFixed(1)+' MB';
const bytes=(files:(File|RecordFile)[])=>files.reduce((sum,f)=>sum+f.size,0);
const getApi=()=>(window as any).filmledger;
const url=(f:RecordFile)=>'/ledger/api/drive/file/'+encodeURIComponent(f.id);
async function read(path:string,config?:RequestInit){
 const r=await getApi().workspaceFetch('/ledger/api/leads/'+path,{cache:'no-store',...config});
 const data=await r.json();if(!r.ok)throw Error(data.error||'读取失败。');return data
}
export function Materials({files}:{files?:RecordFile[]}){
 const access=useContext(AssetAccess);
 if(!access||!files?.length)return null;
 return <section className="sl-original"><b><Lock size={14}/>客户原件 · {files.length}</b>
 {files.map(f=><a key={f.id} href={url(f)} target="_blank" rel="noreferrer"><Paperclip size={13}/>{f.name}<ArrowUpRight size={14}/></a>)}
 </section>
}

function CloudSelection({existing,add,close}:{existing:RecordFile[],add:(files:DriveFile[])=>void,close:()=>void}){
 const [state,setState]=useState<DriveFile[]|null>(null),[query,setQuery]=useState(''),[error,setError]=useState(''),[chosen,toggle]=useState<DriveFile[]>([]);
 useEffect(()=>{
  let live=true;
  getApi().drive('/state').then((data:{files:DriveFile[]})=>{if(live)setState(data.files.filter(f=>fits(f)&&!f.trash))}).catch((e:Error)=>{if(live)setError(e.message)});
  return ()=>{live=false}
 },[]);
 const files=(state||[]).filter(f=>f.name.toLowerCase().includes(query.trim().toLowerCase()));
 const count=chosen.length+existing.length,weight=bytes(chosen)+bytes(existing);
 return <div className="sl-cloud">
   <label><Search size={14}/><input value={query} type="search" autoFocus placeholder="搜索聊天截图或 Brief" aria-label="查找客户材料" onKeyDown={e=>{if(e.key==='Enter')e.preventDefault()}} onChange={e=>setQuery(e.target.value)}/></label>
   <div className="sl-cloud-list">{files.slice(0,120).map(f=>{
    const on=chosen.includes(f),saved=existing.some(r=>r.id===f.id);
    return <button type="button" key={f.id} disabled={saved||(!on&&(count>=8||weight+f.size>24*MB))} aria-pressed={on||saved} onClick={()=>toggle(old=>on?old.filter(v=>v!==f):[...old,f])}>
     {(on||saved)?<Check size={16}/>:<FileText size={16}/>}<span>{f.name}</span><small>{saved?'已关联':(f.private?'仅内部':'复制到内部')+' · '+size(f.size)}</small>
    </button>
   })}</div>
   {files.length>120&&<small>仅列出前 120 条，可按文件名缩小范围。</small>}
   {!files.length&&<p>{error||(!state?'正在读取…':'没有匹配的 8 MB 以内材料。')}</p>}
   {chosen.some(f=>!f.private)&&<p>普通素材将在内部区留一份独立副本。原素材与原有分享链接保持不变。</p>}
   <div className="sl-actions"><button type="button" onClick={close}>取消选择</button><button type="button" className="sl-main" disabled={!chosen.length} onClick={()=>add(chosen)}>添加所选 {chosen.length} 份</button></div>
 </div>
}

export default function SmartLead({files,setFiles,draft,apply,onLock,disabled,follow,onVersion,onMatch}:Props){
 const share=useLeadShare();
 const [version,setVersion]=useState(0);
 const camera=useRef<HTMLInputElement>(null);
 const [collapsed,collapse]=useState(false);
 const keys=follow?touchKeys:intakeKeys;
 const [ready,setReady]=useState<boolean|null>(null),[local,setLocal]=useState(!!share&&!share.error),[clip,setClip]=useState(''),[panel,setPanel]=useState<'cloud'|'clip'|''>('');
 const [review,setReview]=useState<Suggestions|null>(null),[selected,setSelected]=useState<Field[]>([]);
 const [message,setMessage]=useState(''),[busy,setBusy]=useState(''),[drag,setDrag]=useState(false);
 const [progress,setProgress]=useState('');
 const matchedRef=useRef<{selection:Field[],review:Suggestions}|null>(null);
 const listStart=useRef<HTMLElement>(null);
 useEffect(()=>{
   // Switching back from a match must not drop the previously reviewed choices.
   const pending=matchedRef.current;
   if(follow||!pending)return;
   matchedRef.current=null;
   if(!review)return;
   setSelected(review===pending.review?pending.selection:review.preselected.filter(k=>intakeKeys.includes(k)&&!draft[k]));
   collapse(false);
 },[follow]);
 const input=useRef<HTMLInputElement>(null),lock=useRef(false);
 const current=useRef(0),timer=useRef<number|undefined>(undefined),request=useRef<AbortController|null>(null),alive=useRef(true);
 const latest=useRef(draft);latest.current=draft;
 const automatic=ready===true&&!local&&(!share||!!share.error),enabled=useRef(automatic);enabled.current=automatic;
 function invalidate(){
  current.current++;
  if(timer.current!==undefined)window.clearTimeout(timer.current);
  request.current?.abort();
  request.current=null;
 }
 function cancel(){
  invalidate();
  setProgress('');
  if(!lock.current)onLock(false);
 }
 useEffect(()=>{
  let check=true,mounted=true;alive.current=true;
  const config=(e:Event)=>{
   check=false;cancel();enabled.current=false;
   setReady((e as CustomEvent).detail===true);
  };
  window.addEventListener('baice-ai-changed',config);
  read('status',{signal:AbortSignal.timeout(6500)}).then(r=>{
   if(!mounted||!alive.current)return;
   setVersion(r.intakeVersion||1);onVersion(r.intakeVersion===2);
   if(check)setReady(!!r.aiReady);
  }).catch(()=>{if(check)setReady(false)});
  return ()=>{mounted=false;check=false;alive.current=false;invalidate();window.removeEventListener('baice-ai-changed',config)}
 },[]);
 const editing=!!busy||disabled||ready===null;
 const reset=()=>{cancel();setReview(null);collapse(false);setMessage('')};
 function queue(items:RecordFile[],text:string,delay:number){
  if(!enabled.current||!items.length&&!text.trim())return;
  invalidate();setProgress('正在整理材料…');onLock(true);
  const id=current.current;
  timer.current=window.setTimeout(()=>{
   if(alive.current&&enabled.current&&id===current.current)void recognize(items,text,true);
  },delay);
 }
 async function run(title:string,fn:()=>Promise<void>){
  if(lock.current||disabled)return;
  lock.current=true;setBusy(title);setMessage('');onLock(true);
  try{await fn();return true}catch(e:any){if(alive.current)setMessage(e?.message||'未能读取材料，请稍后重试。');return false}
  finally{lock.current=false;if(alive.current){setBusy('');onLock(false)}}
 }
 async function attach(items:(File|DriveFile)[],fromShare=false){
  if(!items.length)return;
  reset();
  if(files.length+items.length>8||items.some(f=>!fits(f))||bytes([...files,...items])>24*MB){setMessage('支持常用图片、文档和文字。最多 8 份，单份不超过 8 MB，合计不超过 24 MB。');return}
  setPanel('');
  const saved=[...files],version=current.current;
  const success=await run('正在归入云盘',async()=>{
   for(const item of items){
    if(!alive.current||version!==current.current)return;
    let file:RecordFile=item as DriveFile;
    if(item instanceof File||!item.private){
     let blob:Blob;
     if(item instanceof File)blob=item;
     else{
      const response=await getApi().workspaceFetch(url(item),{cache:'no-store'});
      if(!response.ok)throw Error(item.name+' 读取失败，请刷新云盘。');
      blob=await response.blob();
      if(blob.size!==item.size)throw Error('材料已变化，请重新选择。');
     }
     const res=await getApi().workspaceFetch('/ledger/api/drive/upload?private=1&name='+encodeURIComponent(item.name),{
      method:'POST',headers:{'Content-Type':'application/octet-stream'},body:blob
     });
     const data=await res.json();if(!res.ok)throw Error(data.error||'上传失败');
     if(!data.private)throw Error('材料未归入内部区，暂不读取。');
     file=data;
    }
    if(!saved.some(f=>f.id===file.id))saved.push({id:file.id,name:file.name,size:file.size,mime:file.mime});
    if(alive.current)setFiles([...saved]);
   }
  });
  if(!success||version!==current.current||!alive.current)return false;
  if(!fromShare)queue(saved,clip,350);
  return true;
 }
 async function importShare(){
  if(!share||editing||!share.files.length&&!share.text.trim())return;
  const combined=[clip.trimEnd(),share.text].filter(Boolean).join('\n');
  if(combined.length>16000){setMessage('聊天记录合计不能超过 16000 字，请分次导入。');return}
  reset();enabled.current=false;setLocal(true);
  if(share.files.length&&!await attach(share.files,true))return;
  if(!alive.current)return;
  setClip(combined);if(combined)setPanel('clip');discardShare();
  setMessage('已导入。本次先使用本地提取，需要识别截图时可切换到豆包。');
 }
 async function recognize(items:RecordFile[],text:string,useAI:boolean){
  if(!text.trim()&&!items.length||lock.current||disabled||useAI&&!enabled.current)return;
  invalidate();
  const id=current.current;
  const controller=new AbortController();request.current=controller;
  setProgress(useAI?'豆包正在读取材料…':'正在本地提取…');onLock(true);
  setMessage('');setReview(null);collapse(false);
  if(!useAI)setPanel('');
  try{
   const form=new FormData();
   items.forEach(f=>form.append('id',f.id));form.append('text',text.trim());form.append('allowAI',String(useAI));
   const r=await read('recognize',{method:'POST',body:form,signal:controller.signal});
   if(id!==current.current||!alive.current)return;
   if(follow&&r.intakeVersion!==2)throw Error('当前工作台版本不支持跟进识别。');
   const f=r.follow||{};
   const values:LeadValues={...r.draft,expected:r.draft.expectedCents==null?'':String(r.draft.expectedCents/100),
     note:f.note||r.draft?.notes||r.draft?.title||'',phase:Object.hasOwn(phaseNames,f.phase)?f.phase:'',
     next:f.next||'',followUpDate:f.followUpDate||''};
   const preselected=keys.filter(k=>!!values[k]&&!latest.current[k]);
   if(useAI){
     // Only the parent can distinguish retained fields, edits and previous auto-filled values.
     apply(Object.fromEntries(keys.map(k=>[k,values[k]])),true);setSelected([]);
   }else setSelected(preselected);
   setReview({matches:r.intakeVersion===2&&Array.isArray(r.matches)?r.matches.slice(0,5):[],guide:r.guide,values,source:r.source,warnings:r.warnings||[],preselected,automatic:useAI});
  }catch(e:any){
   if(id===current.current&&alive.current)setMessage(e?.message||'识别未完成，请稍后重试。')
  }finally{
   if(id===current.current&&alive.current){request.current=null;setProgress('');onLock(false)}
  }
 }
 const present=keys.filter(k=>!!review?.values[k]);
 const chosen=selected.filter(k=>present.includes(k));
 if(follow&&ready!==null&&version!==2)return <small className="acrm-full sl-legacy">当前工作台暂不支持跟进识别，仍可手动记录。</small>;
 const display=(field:Field,value:string)=>field==='phase'?phaseNames[value]:field==='categoryId'?categoryName(value):field==='expected'?'¥ '+Number(value).toLocaleString('zh-CN',{maximumFractionDigits:2}):value;
 return <section ref={listStart} className={'sl-card acrm-full'+(drag?' sl-drag':'')} onDragOver={e=>{e.preventDefault();setDrag(true)}} onDragLeave={e=>{if(!(e.relatedTarget instanceof Node)||!e.currentTarget.contains(e.relatedTarget))setDrag(false)}} onDrop={e=>{e.preventDefault();setDrag(false);if(!editing)void attach(Array.from(e.dataTransfer.files))}}>
  <div className="sl-head"><strong>{follow?<><MessagesSquare size={18}/>整理本次沟通</>:<><ScanText size={18}/>从客户材料提取需求</>}</strong>
    {review?<button type="button" aria-expanded={!collapsed} onClick={()=>collapse(!collapsed)}>{collapsed?'展开识别建议':'收起建议'}</button>:<small><Lock size={12}/>原件存入内部云盘</small>}</div>
  {share&&!share.error&&<div className="sl-shared">
   <strong>本机分享 · {location.host}</strong>
   {share.text&&<p>{share.text.slice(0,140)}{share.text.length>140?'…':''}</p>}
   {share.files.map((file,index)=><small key={index}>{file.name} · {size(file.size)}</small>)}
   <div className="sl-actions">
    <button type="button" className="sl-main" disabled={editing||!!progress} onClick={importShare}>{share.files.length?'上传到内部云盘并导入':'导入聊天文字'}</button>
    <button type="button" disabled={!!busy} onClick={discardShare}>忽略本组</button>
   </div>
   <small>当前仅在本机。导入后先在工作台提取，不会自动保存或发给豆包。</small>
  </div>}
  {!collapsed&&<>
  {ready===null?<small>正在检查识别设置…</small>:ready&&(!share||share.error)&&<div className="sl-route">
    <small>{automatic?'添加材料或粘贴后，文字和图片会发送给豆包，自动生成可编辑的草稿。':'仅在工作台提取可读文字，图片不会发送给豆包。'}</small>
    <button type="button" disabled={!!busy||disabled} onClick={()=>{
      reset();enabled.current=local;setLocal(!local);
      if(local)queue(files,clip,350);
    }}>{automatic?'仅本地':'切回豆包识别'}</button>
  </div>}
  <div className="sl-actions">
   <input hidden ref={input} type="file" multiple accept={extensions} onChange={e=>{const list=Array.from(e.target.files||[]);e.target.value='';void attach(list)}}/>
   <input hidden ref={camera} type="file" capture="environment" accept="image/jpeg,image/png,image/webp" onChange={e=>{const list=Array.from(e.target.files||[]);e.target.value='';void attach(list)}}/>
   <button type="button" className="sl-main" disabled={editing} onClick={()=>input.current?.click()}><Upload size={14}/>上传材料</button>
   <button type="button" className="sl-camera" disabled={editing} onClick={()=>camera.current?.click()}><Camera size={14}/>拍照</button>
   <button type="button" disabled={editing} aria-pressed={panel==='cloud'} onClick={()=>setPanel(panel==='cloud'?'':'cloud')}><HardDrive size={14}/>从云盘选择</button>
   <button type="button" disabled={editing} aria-pressed={panel==='clip'} onClick={()=>setPanel(panel==='clip'?'':'clip')}><ClipboardPaste size={14}/>{clip.trim()?'查看粘贴内容':'粘贴聊天'}</button>
  </div>
  {!files.length&&!clip&&<p>拖入截图、Word 或 PDF。最多 8 份，单份 8 MB，合计 24 MB。</p>}
  {panel==='cloud'&&<CloudSelection existing={files} add={attach} close={()=>setPanel('')}/>}
  {panel==='clip'&&<textarea rows={4} value={clip} aria-label="粘贴客户沟通文字" maxLength={16000} disabled={editing} placeholder={follow?"粘贴沟通原文，提取联系人、下一步和下次联系日期…":"粘贴聊天内容，或输入客户、需求、预算等…"} autoFocus onChange={e=>{reset();setClip(e.target.value);queue(files,e.target.value,900);if(!files.length&&!e.target.value.trim())apply({},true)}} onPaste={e=>{const imgs=Array.from(e.clipboardData.files);if(imgs.length){e.preventDefault();void attach(imgs)}}}/>}
  {!!files.length&&<><div className="sl-files">{files.map(f=><div key={f.id}>
   <a href={url(f)} target="_blank" rel="noreferrer"><Paperclip size={12}/><span>{f.name}</span></a>
   <button type="button" disabled={editing} title="仅取消本次关联，云盘原件保留" aria-label={'取消关联'+f.name} onClick={()=>{reset();const left=files.filter(x=>x.id!==f.id);setFiles(left);queue(left,clip,350);if(!left.length&&!clip.trim())apply({},true)}}><X size={14}/></button>
  </div>)}</div>
  <small>{files.length} / 8 份 · {size(bytes(files))} / 24 MB · 取消关联不会删除云盘原件</small></>}
  {(!!files.length||!!clip.trim())&&panel!=='cloud'&&<div className="sl-process">
    <small role="status">{progress?<><LoaderCircle size={13} className="spin"/> {progress}</>:automatic?'请核对识别内容后再保存。':'文字可本地提取。识别截图需要豆包。'}</small>
    {progress?<button type="button" onClick={cancel}>停止识别</button>:<button className="sl-main" type="button" disabled={editing} onClick={()=>void recognize(files,clip,automatic)}><Sparkles size={15}/>{automatic?'重新识别':'本地提取'}</button>}
  </div>}
  {busy&&<p role="status"><LoaderCircle size={13} className="spin"/> {busy}</p>}
  {message&&<p className="sl-warn" role={/^已(?:带入|导入)/.test(message)?"status":"alert"}>{message}</p>}
  </>}
  {review&&!collapsed&&onMatch&&review.matches.length>0&&<section className="sl-existing" aria-label="已有记录匹配">
   <div><strong>可能已有记录</strong><p>选择一条线索追加跟进，或继续新建。不会自动合并。</p></div>
   {review.matches.map(m=><article key={m.type+m.id}>
    <div><b>{m.title}</b><small>{[m.company!==m.title&&m.company,m.type==='lead'?phaseNames[m.phase||'']:'客户档案',m.reason].filter(Boolean).join(' · ')}</small></div>
    <button type="button" disabled={editing||!!progress} onClick={()=>{
     if(!onMatch(m,review.values)){setMessage('这条记录已变化，请刷新核对。');return}
     if(m.type==='lead'){matchedRef.current={selection:[...selected],review};setSelected([]);collapse(true);setPanel('');setMessage('')}
     else{setSelected(previous=>previous.filter(k=>k!=='company'));setMessage('已带入客户名称。')}
    }}>{m.type==='lead'?'追加跟进':'使用客户名称'}</button>
   </article>)}
  </section>}
  {review&&!collapsed&&<div className="sl-review">
   <strong>{review.source} · 核对{follow?'跟进':'线索'}建议</strong>
   {review.warnings.map((w,i)=><p key={i} className="sl-warn">{w}</p>)}
   {!!present.length&&<>
   <p>{review.automatic?'已自动填写可用的空白项。手工修改和原有内容会保留，勾选下方建议可单独替换。':'只带入勾选项。表单中已有内容的字段默认不覆盖。'}</p>
   {present.map(k=><label key={k} className="sl-row"><input type="checkbox" checked={selected.includes(k)} onChange={e=>setSelected(e.target.checked?[...selected,k]:selected.filter(f=>f!==k))}/>
    <small>{names[k]}</small><span>{display(k,review.values[k]||'')}</span></label>)}
   </>}
   {review.guide&&<details className="sl-advice">
    <summary>{review.guide.assisted?'豆包建议':'本地建议'} · 沟通建议与回复草稿</summary>
    <ol>{review.guide.nextSteps.map((s,i)=><li key={i}>{s}</li>)}</ol>
    <h4>怎么安排制作</h4><ol>{review.guide.execution.map((s,i)=><li key={i}>{s}</li>)}</ol>
    <h4>回复客户的草稿</h4><p>{review.guide.reply}</p>
    <div className="sl-actions"><button type="button" onClick={async()=>{try{await navigator.clipboard.writeText(review.guide!.reply);setMessage('已带入剪贴板，未发送给客户。')}catch{setMessage('请选中回复草稿复制。')}}}>复制回复</button>
    {!follow&&<button type="button" onClick={()=>{
     const x=review.guide!,lines=[draft.notes||review.values.notes,'跟进建议',...x.nextSteps,'执行安排',...x.execution].join('\n');
     if(lines.length>2000){setMessage('当前备注已接近上限。请精简后再添加建议。');return}
     apply({notes:lines});setSelected(s=>s.filter(k=>k!=='notes'));setMessage('已带入线索备注，确认后再保存。')
    }}>将建议加入备注</button>}</div></details>}
   <div className="sl-actions">
    <button type="button" onClick={()=>{collapse(true);listStart.current?.scrollIntoView({block:'start'})}}>收起，检查表单</button>
    {!!present.length&&(!review.automatic||chosen.length>0)&&<button type="button" className="sl-main" disabled={!chosen.length} onClick={()=>{
     apply(Object.fromEntries(chosen.map(k=>[k,review.values[k]])));setSelected([]);collapse(true);setMessage('');listStart.current?.scrollIntoView({block:'start'})
    }}>带入表单 · {chosen.length}</button>}
   </div>
  </div>}
  {collapsed&&<p>请核对下方表单。{files.length>0?'保存后将关联 '+files.length+' 份原件。':''}</p>}
 </section>
}
