import {useEffect,useRef,useState,type FormEvent} from 'react';
import {ShieldCheck,Check,CheckCircle2,FileArchive,RefreshCw,Upload} from 'lucide-react';

const endpoint='/ledger/api/maintenance/filmledger';
type Preview={records:number;projects:number;entries:number;files:number;audit:number;date:string;expiresSeconds:number;contacts?:number;contracts?:number;settings?:boolean;encryptedBills?:number};
type Step='choose'|'upload'|'inspect'|'preview'|'commit'|'done'|'unknown';
type Job={id?:string;abort:AbortController;committing?:boolean};
type Props={workspaceName?:string;busy:boolean;close:()=>void};
class ImportError extends Error{
 constructor(message:string,readonly status:number){super(message)}
}
function deadline(job:Job,timeout:number){
 return AbortSignal.any?AbortSignal.any([job.abort.signal,AbortSignal.timeout(timeout)]):job.abort.signal;
}

async function request(path:string,options:RequestInit){
 const res:Response=await window.filmledger.workspaceFetch(endpoint+path,{
  method:'POST',cache:'no-store',redirect:'error',credentials:'same-origin',...options
 });
 const data=await res.json().catch(()=>null);
 if(res.status>=400&&res.status<500){
  throw new ImportError(data?.error||'请核对登录状态和工作台版本，再试一次。',res.status);
 }
 if(!res.ok||!data)throw Error();
 return data;
}
function action(body:object,signal=AbortSignal.timeout(15000)){
 return request('',{body:JSON.stringify(body),headers:{'Content-Type':'application/json'},signal});
}
function release(job:Job|null){
 if(!job||job.committing)return;
 job.abort.abort();
 if(job.id)void action({action:'cancel',id:job.id}).catch(()=>{}); // The server also expires abandoned uploads.
}
const amount=(bytes:number)=>bytes<1048576?Math.ceil(bytes/1024)+' KB':
 (bytes/1048576).toLocaleString('zh-CN',{maximumFractionDigits:1})+' MB';
const count=(n:number)=>n.toLocaleString('zh-CN');

function Summary({data}:{data:Preview}){
 const metrics:[string,number][]=[['账套记录',data.records],['其中项目',data.projects],['其中流水',data.entries]];
 if(data.contacts)metrics.push(['往来单位',data.contacts]);
 if(data.contracts)metrics.push(['合同',data.contracts]);
 metrics.push(['凭证及附件',data.files],['操作记录',data.audit]);
 return <>
  <p>备份时间　{new Date(data.date).toLocaleString('zh-CN',{hour12:false})}</p>
  <dl className="fl-counts">{metrics.map(([label,n])=><div key={label}><dt>{label}</dt><dd>{count(n)}</dd></div>)}</dl>
  {!!data.encryptedBills&&<p className="fl-encrypted" role="note">
   <ShieldCheck size={17} aria-hidden="true"/>
   <span><strong>{count(data.encryptedBills)} 张报销单含加密收款资料</strong>
   报销记录和付款状态会保留。备份不含旧服务器的解密密钥，新工作台可能无法查看收款账号。请保留旧系统，付款前另行核实账号。</span>
  </p>}
 </>;
}

export default function FilmledgerImport({workspaceName,busy,close}:Props){
 const [step,go]=useState<Step>('choose'),[file,select]=useState<File>(),[error,fail]=useState('');
 const [done,progress]=useState(0),[preview,show]=useState<Preview>(),[checked,check]=useState(false);
 const [expires,setExpiry]=useState(0),[expired,expire]=useState(false);
 const active=useRef<Job|null>(null),picker=useRef<HTMLInputElement>(null),heading=useRef<HTMLHeadingElement>(null);
 const confirming=step==='commit';
 const pending=step==='upload'||step==='inspect';
 const current=step==='done'?3:step==='preview'||confirming||step==='unknown'?2:1;
 useEffect(()=>()=>{release(active.current);active.current=null},[]);
 useEffect(()=>{heading.current?.focus()},[current]);
 useEffect(()=>{
  if(step!=='preview')return;
  const timer=window.setTimeout(()=>expire(true),Math.max(0,expires-Date.now()));
  return()=>clearTimeout(timer);
 },[step,expires]);
 useEffect(()=>{
  if(!pending&&!confirming)return;
  const warn=(e:BeforeUnloadEvent)=>e.preventDefault();
  window.addEventListener('beforeunload',warn);
  return()=>window.removeEventListener('beforeunload',warn);
 },[pending,confirming]);

 function choose(file?:File){
  select(undefined);fail('');
  if(!file)return;
  if(!/\.flbackup$/i.test(file.name))return fail(/\.baice$/i.test(file.name)?
   '这是柏应的整套备份。请返回「迁移到新服务器」，查看整套工作台的搬迁方式。':
   '请选择以 .flbackup 结尾的片场账本完整备份。请勿解压或修改扩展名。');
  if(!file.size)return fail('文件是空的，请重新下载完整备份。');
  select(file);
 }
 function reset(){
  release(active.current);active.current=null;
  show(undefined);check(false);expire(false);fail('');progress(0);go('choose');
 }
 async function inspect(){
  if(!file||busy||active.current)return;
  const job:Job={abort:new AbortController()};
  active.current=job;fail('');progress(0);go('upload');
  try{
   const {id,chunkSize}=await action({action:'start',size:file.size});
   if(typeof id!=='string'||!id)throw Error();
   job.id=id;
   if(active.current!==job)return release(job);
   if(!Number.isSafeInteger(chunkSize)||chunkSize<=0)throw Error();
   // Only one slice is in transit. A mismatched offset must never advance the upload.
   for(let offset=0;offset<file.size;){
    const end=Math.min(offset+chunkSize,file.size);
    const slice=await request('/chunk',{
     headers:{'Content-Type':'application/octet-stream','X-Import-Id':id,'X-Import-Offset':String(offset)},
     body:file.slice(offset,end),signal:deadline(job,120000)
    });
    if(active.current!==job)return;
    if(slice.offset!==end)throw Error();
    offset=end;progress(end);
   }
   go('inspect');
   const data:Preview=await action({action:'preview',id},deadline(job,14*60*1000));
   if(active.current!==job)return;
   if(![data.records,data.projects,data.entries,data.files,data.audit,data.expiresSeconds,data.encryptedBills??0].every(n=>Number.isSafeInteger(n)&&n>=0)
      ||!Number.isFinite(Date.parse(data.date)))throw Error();
   show(data);setExpiry(Date.now()+data.expiresSeconds*1000);go('preview');
  }catch(e){
   if(active.current!==job)return;
   reset();fail(e instanceof ImportError?e.message:'备份检查中断，账套未改动。请检查网络后重试。');
  }
 }
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  const job=active.current;
  if(busy||step!=='preview'||!checked||!job?.id||job.committing)return;
  if(Date.now()>=expires)return expire(true);
  const form=e.currentTarget,currentPassword=String(new FormData(form).get('currentPassword'));
  form.reset();check(false);fail('');job.committing=true;go('commit');
  try{
   const result=await action({action:'confirm',id:job.id,confirm:true,currentPassword},AbortSignal.timeout(14*60*1000));
   if(!result.ok||!Number.isSafeInteger(result.revision)||result.records!==preview?.records||result.files!==preview?.files)throw Error();
   active.current=null;go('done');
  }catch(e){
   // A lost response may mean the write succeeded. Never replay it automatically.
   if(e instanceof ImportError)fail(e.message);
   if(e instanceof ImportError&&e.status===401){
    job.committing=false;go('preview');
   }else go('unknown');
  }
 }

 return <section className="fl-import" aria-label="导入片场账本">
  <div className="bkp-row">
   <h3 ref={heading} tabIndex={-1}>导入片场账本</h3>
   <div className="fl-steps" aria-label="导入步骤">{['选备份','核对','完成'].map((label,index)=>
    <span key={label} aria-current={index+1===current?'step':undefined}>
     <i>{index<current-1?<Check size={13}/>:index+1}</i>{label}
    </span>)}</div>
  </div>
  <p>导入到　<bdi>{workspaceName||'当前工作台'}</bdi>　{!['127.0.0.1','[::1]','localhost'].includes(window.location.hostname)&&window.location.host}</p>
  {step==='choose'&&<>
   <p>选择从旧系统下载的 .flbackup 完整备份。新旧服务器无需配对。检查时只上传到当前工作台，确认后才会写入空账套。请选刚开通、还没修改公司资料的工作台。</p>
   <div className="fl-picker">
    <FileArchive size={24}/>
    <div>{file?<><bdi>{file.name}</bdi><p>{amount(file.size)}</p></>:<><b>片场账本完整备份</b><p>保留原文件，无需解压</p></>}</div>
    <input ref={picker} type="file" aria-label="备份文件" accept=".flbackup" hidden onChange={e=>{choose(e.target.files?.[0]);e.target.value=''}}/>
    <button type="button" className="button" onClick={()=>picker.current?.click()}><Upload size={15}/>{file?'更换文件':'选择备份文件'}</button>
   </div>
   <p>可带入项目、账务、操作记录和附件。账号、客户管理和云盘不随这个文件迁移。</p>
  </>}
  {pending&&file&&<div className="bkp-progress">
   <div className="bkp-row"><strong role="status">{step==='upload'?'正在上传备份':'正在临时账套中试导入并检查附件'}</strong>
    {step==='upload'&&<b>{Math.floor(done/file.size*100)}%</b>}</div>
   <progress aria-label={step==='upload'?'备份上传进度':'检查备份'} value={step==='upload'?done:undefined} max={file.size}/>
   <p>{amount(done)} / {amount(file.size)}　请保持页面打开。取消检查不会写入账套。</p>
  </div>}
  {step==='preview'&&preview&&<>
   <strong role="status"><CheckCircle2 size={17}/>检查通过，尚未写入</strong>
   <p><bdi>{file?.name}</bdi></p>
   <Summary data={preview}/>
   {expired?<p role="alert">本次预览已过期。请返回上一步重新检查备份。</p>:
    <form className="bkp-form" method="post" autoComplete="off" onSubmit={submit}>
     <p>导入前会自动备份当前账套。{preview.settings&&'公司资料和财税设置将沿用原账本。'}工作台名称和登录账号保持不变。请在 {new Date(expires).toLocaleTimeString('zh-CN',{hour12:false})} 前确认。</p>
     <div className="bkp-fields"><label>当前工作台登录密码<input type="password" name="currentPassword" maxLength={256} required autoComplete="current-password"/></label></div>
     <label className="fl-confirm"><input type="checkbox" required checked={checked} onChange={e=>check(e.target.checked)}/>我已核对备份和目标工作台</label>
     {error&&<p role="alert">{error}</p>}
     <div className="bkp-actions">
      <button className="button primary" type="submit" disabled={busy||!checked}>确认导入</button>
      <button className="button" type="button" onClick={reset}>上一步</button>
      <button className="button" type="button" onClick={close}>取消</button>
     </div>
    </form>}
  </>}
  {confirming&&<div className="bkp-progress">
   <strong role="status">正在备份当前账套并导入，请勿关闭页面。</strong><progress aria-label="正在导入"/>
  </div>}
  {step==='done'&&preview&&<>
   <strong role="status"><CheckCircle2 size={18}/>导入完成</strong>
   <Summary data={preview}/>
   <p>刷新后，请对照旧账检查最近的项目、收支余额和附件原件。确认无误后，只在新工作台记账，旧备份请妥善保存。</p>
  </>}
  {step==='unknown'&&<p role="alert">{error||'暂时没有收到导入结果。'}请勿再次提交，先刷新工作台并核对项目、流水和操作记录。</p>}
  {step==='choose'&&error&&<p role="alert">{error}</p>}
  {!confirming&&(step!=='preview'||expired)&&<div className="bkp-actions">
   {step==='choose'&&error.startsWith('此工作台已有业务')&&<p>想清空这里再导入？先点「取消」，回到「高级维护」选择「重置工作台」。先备份，再核对清空范围。已有资料需要保留时，请另开空白工作台。</p>}
   {step==='done'||step==='unknown'?<button type="button" className="button primary" onClick={()=>window.location.reload()}><RefreshCw size={15}/>刷新工作台</button>:<>
    {step==='choose'&&<button type="button" className="button primary" disabled={!file||busy} onClick={inspect}>检查备份</button>}
    {step==='preview'&&<button type="button" className="button primary" onClick={reset}>上一步</button>}
    <button type="button" className="button" onClick={close}>{pending?'取消检查':'取消'}</button>
   </>}
  </div>}
 </section>;
}
