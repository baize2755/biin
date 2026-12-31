import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {ArrowLeft,ArrowRight,ChevronDown,Download,FileCheck2,FileUp,LoaderCircle,RefreshCw,ShieldCheck,X} from 'lucide-react';
import {AssetButton} from './AssetButton';

type Props={reload:()=>unknown;projectId?:string;templateId?:string;edit?:(id:string)=>void;disabled?:boolean};
type Summary={id:string;name:string;pending:boolean;role:string;from:string;project:string;projectId:string;fields:number;total:number;high:number;createdAt:string};
type Result=Summary&{fileId:string;originalFileId:string;digest:string;reused:boolean;revised:boolean;
 slots:{label:string;original:string;binding:string;paragraph:number;enabled:boolean}[];
 review:{at:string;role:string;pdf:boolean;filename:string;source:string;model:string;note:string;checkedParagraphs:number;unmatched:number;discarded:number;
  risks:{level:string;location:string;quote:string;title:string;why:string;suggest:string}[]}};
type Status={projects:{id:string;name:string;code:string}[];total:number;recent:Summary[];more:boolean;source:string;charge:string;model:string;proof:string;ready:boolean};
type Job={id:string;step:string;done:boolean;item:Result};
const titles:Record<string,string>={high:'优先协商',medium:'建议修改',low:'注意',check:'待核对'};
async function post<T>(body:Record<string,unknown>,signal?:AbortSignal):Promise<T>{
 const r=await window.filmledger.workspaceFetch('/ledger/api/mobile/contract-review',{
  method:'POST',mode:'same-origin',redirect:'error',cache:'no-store',signal,
  headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
 });
 const data=await r.json().catch(()=>null);
 if(!r.ok||!data)throw Error(data?.error||'来稿审查暂不可用，请检查工作台版本和网络。');
 return data;
}
const asText=(file:File)=>new Promise<string>((resolve,reject)=>{
 const reader=new FileReader();
 reader.onload=()=>resolve(String(reader.result).split(',')[1]);
 reader.onerror=reader.onabort=()=>reject(Error('未能读取文件，请重新选择。'));
 reader.readAsDataURL(file);
});

export function ReviewSheet({reload,projectId='',templateId,edit,close}:Props&{close:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),upload=useRef<HTMLInputElement>(null),pending=useRef<AbortController|undefined>(undefined);
 const [from,by]=useState('客户'),[role,as]=useState('乙方'),[project,link]=useState(projectId),[accepted,agree]=useState(false);
 const [file,choose]=useState<File>(),[state,set]=useState<Status>(),[item,view]=useState<Result>(),[error,warn]=useState('');
 const [page,move]=useState(0),[running,busy]=useState(''),[jobId,track]=useState(''),[verified,verify]=useState(false);
 function pick(next:File){
   agree(false);warn('');
   if(!/\.(docx|pdf)$/i.test(next.name)||!next.size||next.size>12582912){
    choose(undefined);warn('请选用 12 MB 以内的 DOCX 或文字版 PDF。');return;
   }
   choose(next);
 }
 async function run(label:string,fn:(signal:AbortSignal)=>Promise<void>){
   const controller=new AbortController();
   if(pending.current)return;
   pending.current=controller;busy(label);warn('');
   try{await fn(controller.signal)}
   catch(e:any){if(!controller.signal.aborted)warn(e?.message||'请在模板库核对，避免重复提交。')}
   finally{if(pending.current===controller){pending.current=undefined;busy('');track('')}}
 }
 function history(n=0){
   agree(false);verify(false);view(undefined);
   return run('核对服务来源…',async signal=>{
    const data=await post<Status>({action:'status',projectId,start:n*10},signal);
    if(!signal.aborted){set(data);move(n)}
   });
 }
 function detail(id:string){
   return run('读取来稿…',async signal=>{
    const result=await post<Result>({action:'detail',id},signal);
    if(!signal.aborted){view(result);verify(false)}
   });
 }
 useEffect(()=>{
  dialog.current?.showModal();
  void (templateId?detail(templateId):history());
  return ()=>{pending.current?.abort();pending.current=undefined;dialog.current?.close()};
 },[]);
 useEffect(()=>{if(dialog.current)dialog.current.scrollTop=0},[item]);
 function cancel(){
  if(jobId&&!window.confirm('关闭后工作台会继续审查，完成后可在模板库查看。继续关闭？'))return;
  if(!jobId&&running&&item)return;
  close();
 }
 async function start(){
  if(!file||!accepted||!state?.ready||running)return;
  await run('正在读取原件…',async signal=>{
   const content=await asText(file);
   if(signal.aborted)return;
   let job=await post<Job>({action:'start',id:crypto.randomUUID(),projectId:project,from,role,name:file.name,confirmed:true,content,proof:state.proof},signal);
   while(!job.done&&!signal.aborted){
    track(job.id);busy(job.step+'…');
    await new Promise(resolve=>setTimeout(resolve,800));
    if(signal.aborted)return;
    job=await post<Job>({action:'read',id:job.id},signal);
   }
   if(signal.aborted)return;
   view(job.item);verify(false);choose(undefined);agree(false);void reload();
  });
 }
 async function approve(){
  if(!item||!verified||running)return;
  await run('正在启用…',async signal=>{
    const updated=await post<Result>({action:'confirm',id:item.id,confirmed:true,digest:item.digest},signal);
    if(!signal.aborted){view(updated);void reload()}
  });
 }
 return createPortal(<dialog className="cr-sheet" ref={dialog} aria-label="审查对方合同" onClick={e=>e.stopPropagation()}
   onCancel={e=>{e.preventDefault();cancel()}} onKeyDown={e=>e.stopPropagation()}>
   <header>
    {item&&!templateId?<button type="button" aria-label="返回来稿" onClick={()=>void history()} disabled={!!running}><ArrowLeft/></button>:<FileCheck2/>}
    <strong>{item?'来稿审查结果':'审查对方合同'}</strong>
    <button type="button" aria-label="关闭来稿审查" onClick={cancel}><X/></button>
   </header>
   <main>
    {item?<>
     <div className="cr-hero">
       <span>{item.reused?'已复用同一份来稿 · 未重复分析':'已存入模板库'}　·　{item.pending?'待核对':'已核对启用'}</span>
       <h2>{item.name}</h2>
       <p>{item.review.note}</p>
       <div className="cr-totals">
        <b>{item.high}<span>项优先协商</span></b><b>{item.total}<span>项提示</span></b><b>{item.fields}<span>处待填</span></b>
       </div>
     </div>
     <div className="cr-meta"><small>{item.review.filename} · 共 {item.review.checkedParagraphs} 段 · {item.createdAt.slice(0,10)}</small>
       <button type="button" onClick={()=>window.filmledger.saveAttachment(item.originalFileId)}><Download/>原件</button></div>
     <small>根据来稿可提取的文字初筛，未检查印章、图片或附件效力。重要条款请由专业人士复核。</small>
     {item.review.pdf&&<p className="cr-alert">已另排文字版 Word，请逐页核对原 PDF 的表格、版式和签章位置。</p>}
     {item.revised&&<p className="cr-alert">模板已有修订。以下风险和引用对应上传时的原件。</p>}
     {(item.review.discarded+item.review.unmatched)>0&&<p className="cr-alert">有 {item.review.discarded} 条建议、{item.review.unmatched} 个字段无法准确匹配，未采用。请核对原文。</p>}
     <h3>条款核对</h3>
     {!item.total&&<p>本次没有返回可列示的问题，仍需人工核对完整合同。</p>}
     {item.review.risks.map((r,i)=><details key={i} className={'cr-risk is-'+r.level} open={i===0}>
       <summary><span>{titles[r.level]}</span><strong>{r.title}</strong><ChevronDown/></summary>
       <div>
        <small>{r.location}</small>
        {r.quote&&<blockquote>{r.quote}</blockquote>}
        <p>{r.why}</p><b>协商建议</b><p>{r.suggest}</p>
       </div>
     </details>)}
     <details className="cr-fields"><summary><strong>待填字段 · {item.slots.length}</strong><ChevronDown/></summary>
       {item.slots.map((s,i)=><div key={i}><span>{s.label}<small>第 {s.paragraph+1} 段 · {s.enabled?s.binding?'自动关联':'手填':'已停用'}</small></span>
         <code>{s.original}</code></div>)}
       {!item.slots.length&&<p>未识别出可替换的文字，请在模板库手动配置。</p>}
     </details>
     <small>{item.review.source} · {item.review.model}。结果仅用于内部核对。</small>
     {item.pending&&<label className="cr-ack"><input type="checkbox" checked={verified} onChange={e=>verify(e.target.checked)}/>我已核对条款和待填内容，同意启用模板。不会签署或创建正式合同。</label>}
     <div className="cr-actions">
       {edit&&<button type="button" disabled={!!running} onClick={()=>{close();edit(item.id)}}>配置字段</button>}
       {item.pending?<button type="button" className="cr-primary" disabled={!!running||!verified||!item.slots.some(s=>s.enabled)} onClick={()=>void approve()}>核对并启用模板</button>:
         <button type="button" className="cr-primary" onClick={close}>完成</button>}
     </div>
    </>:!templateId&&<>
     <div className="cr-hero"><span>来稿初筛</span><h2>先看条款，再留作模板</h2><p>核对验收、回款、修改轮次和版权约定。保留原件，自动标出可替换内容。</p></div>
     <fieldset disabled={!!running}>
      <label>来源项目<select value={project} onChange={e=>{link(e.target.value);agree(false)}} disabled={!!projectId}>
       <option value="">暂不关联</option>{state?.projects.map(p=><option value={p.id} key={p.id}>{p.code} · {p.name}</option>)}
      </select></label>
      <div className="cr-duo">
       <label>来稿方<select value={from} onChange={e=>{by(e.target.value);as(e.target.value==='客户'?'乙方':'甲方');agree(false)}}>
        <option>客户</option><option>供应商</option>
       </select></label>
       <label>我方角色<select value={role} onChange={e=>{as(e.target.value);agree(false)}}><option>甲方</option><option>乙方</option></select></label>
      </div>
      <input type="file" ref={upload} hidden accept=".docx,.pdf" aria-label="来稿原件" onChange={e=>{const f=e.target.files?.[0];if(f)pick(f);e.target.value=''}}/>
      <div className="cr-file">
       <button type="button" onClick={()=>upload.current?.click()}><FileUp/>{file?.name||'选择来稿'}</button>
       <AssetButton onFile={pick} accept=".docx,.pdf" maxMB={12} label="从云盘选择"/>
      </div><small>支持 DOCX 或文字版 PDF，单份 12 MB 以内。PDF 将另排为文字版 Word。</small>
      <div className="cr-service"><ShieldCheck/><div>
       <b>{state?.ready?state.source:'需要连接豆包助手'}</b>
       <small>{state?.ready?state.model+' · '+state.charge:'请在「公司与设置 → 豆包助手」核对连接。'}</small>
      </div><button type="button" aria-label="刷新审查服务" onClick={()=>void history()}><RefreshCw/></button></div>
      <label className="cr-ack"><input type="checkbox" checked={accepted} onChange={e=>agree(e.target.checked)}/>确认有权处理来稿，同意将可提取的合同文字及双方角色发送至上述服务进行初筛。请先去除无关的敏感信息。</label>
      <button type="button" className="cr-primary" disabled={!accepted||!file||!state?.ready||!!running} onClick={()=>void start()}>审查并存入模板库 <ArrowRight/></button>
     </fieldset>
    </>}
    {running&&<div role="status"><LoaderCircle className="spin"/>{running}
      {jobId&&<button type="button" onClick={()=>void post({action:'stop',id:jobId}).catch(()=>warn('请稍后在模板库核对结果。'))}>停止</button>}</div>}
    {error&&<p role="alert">{error}</p>}
    {!item&&!templateId&&!!state?.recent.length&&<>
      <h3>历史来稿 · {state.total}</h3>
      {state.recent.map(t=><button key={t.id} className="cr-history" type="button" disabled={!!running} onClick={()=>void detail(t.id)}>
        <span>{t.name}<small>{t.createdAt.slice(0,10)} · {t.high} 项优先协商 · {t.pending?'待核对':'已启用'}</small></span><ArrowRight/>
      </button>)}
      {(state.more||!!page)&&<div className="cr-actions"><button disabled={!page||!!running} onClick={()=>void history(page-1)}>上一页</button>
        <button disabled={!state.more||!!running} onClick={()=>void history(page+1)}>下一页</button></div>}
    </>}
   </main>
 </dialog>,document.body);
}
export function ReviewButton(props:Props){
 const [open,show]=useState(false);
 return <><button className="button" disabled={props.disabled} type="button" onClick={()=>show(true)}>
  <FileCheck2 size={16}/>{props.templateId?'查看来稿审查':'审查对方合同'}
 </button>{open&&<ReviewSheet {...props} close={()=>show(false)}/>}</>;
}
