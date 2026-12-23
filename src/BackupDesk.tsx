import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {Archive,CheckCircle2,ChevronRight,Copy,Download,FileArchive,LockKeyhole,RefreshCw,ServerCog,Upload} from 'lucide-react';
import FilmledgerImport from './FilmledgerImport';

const route='/ledger/api/maintenance';
const phases={scan:'清点文件',snapshot:'创建数据快照',encrypt:'加密打包',verify:'校验备份'};
type Progress={done?:number;total?:number;etaSeconds?:number|null};
type Backup=Progress&{
 id:string;status:'running'|'ready'|'failed';phase:keyof typeof phases;files:number;
 percent:number|null;startedAt:number;expiresAt?:number;size?:number;error?:string;
};
type Migration=Progress&{
 target:string;status:'unpaired'|'idle'|'copying'|'prepared'|'switching'|'failed'|'blocked'|'completed';
 id?:string;message:string;
};
type State={backup:Backup|null;migration:Migration|null};
type Action=
 | {action:'backup';currentPassword:string;password:string}
 | {action:'prepare';target:string;currentPassword:string}
 | {action:'switch';target:string;id:string;confirm:true};

function size(bytes:number){
 const index=Math.max(0,Math.min(4,Math.floor(Math.log2(Math.max(1,bytes))/10)));
 return (bytes/(1024**index)).toLocaleString('zh-CN',{maximumFractionDigits:1})+' '+['B','KB','MB','GB','TB'][index];
}
function duration(seconds:number){
 if(seconds<60)return Math.max(1,Math.ceil(seconds))+' 秒';
 if(seconds<3600)return Math.ceil(seconds/60)+' 分钟';
 return Math.floor(seconds/3600)+' 小时'+(seconds%3600?' '+Math.ceil(seconds%3600/60)+' 分钟':'');
}
function ProgressBar({title,progress,percent}:{title:string;progress:Progress;percent?:number|null}){
 const {done=0,total=0,etaSeconds}=progress;
 const value=percent??(total>0?done/total*100:undefined);
 const display=value==null?undefined:Math.min(99,Math.max(0,Math.floor(value)));
 return <div className="bkp-progress">
  <div className="bkp-row"><strong role="status">{title}</strong>{display!=null&&<b>总进度 {display}%</b>}</div>
  <progress aria-label={title} value={display} max={100}/>
  <div className="bkp-row"><span>{total>0?'本阶段 '+size(done)+' / '+size(total):'正在估算数据量'}</span>
   <span>{etaSeconds!=null&&Number.isFinite(etaSeconds)?'预计还需 '+duration(etaSeconds):'正在估算剩余时间'}</span></div>
 </div>;
}
function Ready({backup}:{backup:Backup}){
 const [now,setNow]=useState(Date.now);
 useEffect(()=>{
  const timer=window.setInterval(()=>setNow(Date.now()),1000);
  return()=>clearInterval(timer);
 },[]);
 const left=((backup.expiresAt??0)-now)/1000;
 const filename='BIIN-'+new Date(backup.startedAt).toISOString().slice(0,10)+'-'+backup.id.slice(0,8)+'.baice';
 if(left<=0)return <p role="status">临时文件已到期。下载到本机的备份仍可使用。</p>;
 return <div className="bkp-row bkp-ready">
  <div><strong role="status"><CheckCircle2 size={16}/>校验通过 · {size(backup.size??0)}</strong>
   <p>请点「下载到本机」保存。{duration(left)} 内可重复下载，进度见设备下载列表。</p>
  </div>
  <a className="button primary" href={route+'/download/'+encodeURIComponent(backup.id)} download={filename}><Download size={16}/>下载到本机</a>
 </div>;
}

function AccountPassword(){
 return <label>当前工作台登录密码<input name="currentPassword" type="password" autoComplete="current-password" required maxLength={256}/></label>;
}
function BackupForm({submit,busy,cancel,replace}:{submit:(input:Action)=>void;busy:boolean;cancel:()=>void;replace:boolean}){
 const [error,fail]=useState('');
 function start(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  const form=e.currentTarget,data=new FormData(form);
  const currentPassword=String(data.get('currentPassword')),password=String(data.get('password'));
  if(Array.from(password.trim()).length<12)return fail('备份密码至少需要 12 个字符。');
  if(password!==data.get('repeat'))return fail('两次输入的备份密码不一致。');
  if(password===currentPassword)return fail('请为备份设置与登录密码不同的密码。');
  fail('');form.reset();
  submit({action:'backup',currentPassword,password});
 }
 return <form className="bkp-form" onSubmit={start} method="post" autoComplete="off">
  <p><LockKeyhole size={15}/>请单独保管备份密码，遗失后无法还原。{replace&&'请先下载上次备份，新文件将替换上次的临时文件。'}</p>
  <div className="bkp-fields">
   <AccountPassword/>
   <label>设置备份密码<input name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={512} placeholder="至少 12 个字符"/></label>
   <label>再次输入备份密码<input name="repeat" type="password" autoComplete="new-password" required maxLength={512}/></label>
  </div>
  {error&&<p role="alert">{error}</p>}
  <div className="bkp-actions"><button type="submit" disabled={busy} className="button primary">{busy?'正在提交…':'开始后台备份'}</button>
   <button type="button" className="button" disabled={busy} onClick={cancel}>取消</button></div>
 </form>;
}

type LedgerExport=Progress&{state:'idle'|'running'|'ready'|'failed';id?:string;files?:number;size?:number;percent?:number;expiresAt?:number;message?:string};

function LedgerMove({disabled}:{disabled:boolean}){
 const [job,setJob]=useState<LedgerExport>(),[sending,send]=useState(false),[error,fail]=useState('');
 useEffect(()=>{
  if(sending)return;
  if(job?.state==='ready'){
   const expiry=window.setTimeout(()=>setJob(undefined),Math.min(60000,Math.max(1000,(job.expiresAt??0)-Date.now())));
   return()=>clearTimeout(expiry);
  }
  if(job&&job.state!=='running')return;
  let stopped=false;
  const timer=window.setTimeout(async()=>{
   try{
    const status=await window.filmledger.backupStatus();
    if(!stopped)setJob(status);
   }catch{
    if(!stopped)fail('暂时无法读取导出进度，请重新展开高级维护查看。');
   }
  },job?1000:0);
  return()=>{stopped=true;clearTimeout(timer)};
 },[job,sending]);
 async function start(){
  send(true);fail('');
  try{setJob(await window.filmledger.backup())}
  catch(e){fail(e instanceof Error?e.message:'暂时无法导出，请稍后重试。')}
  finally{send(false)}
 }
 const ready=job?.state==='ready',running=job?.state==='running';
 return <div>
  <strong><FileArchive size={16}/>只搬账套</strong>
  <p>先让同事暂停记账。在旧工作台导出文件，再登录新工作台，点上方的「导入片场账本」。核对后只在新站记账。</p>
  <p>.flbackup 未加密，请保存到私人设备。</p>
  {running&&<ProgressBar title="正在导出账套" progress={job} percent={job.percent}/>}
  {ready&&<p role="status">账套文件已生成，含 {job.files} 个附件，大小 {size(job.size??0)}。请尽快下载。</p>}
  {(error||job?.state==='failed')&&<p role="alert">{error||job?.message||'导出未完成，请重试。'}</p>}
  <div className="bkp-actions">
   {ready&&job.id&&<a className="button primary" href={'/ledger/api/backup/download?id='+encodeURIComponent(job.id)} download><Download size={15}/>下载账套文件</a>}
   {!running&&<button type="button" className="button" disabled={disabled||sending} onClick={start}>{sending?'正在提交…':ready?'重新导出账套':'导出账套文件'}</button>}
  </div>
 </div>;
}

const preparation=[
 '请协助我把柏应独立工作台迁移到新服务器，暂时只做准备。',
 '1. 核对整套加密备份可以还原。确认新服务器使用相同版本、全新数据目录，磁盘空间充足。',
 '2. 为原域名准备有效证书和切换、回退方案，按工作台迁移指引完成新旧服务器的安全配对。',
 '3. 请告诉我已配对的新服务器名称和预计停机时间。等我核对并确认后再切换，避免新旧工作台同时写入。'
].join('\n');

function WholeMove({cloud}:{cloud:boolean}){
 const [copied,mark]=useState<'copied'|'manual'>();
 async function copy(){
  try{await navigator.clipboard.writeText(preparation);mark('copied')}
  catch{mark('manual')}
 }
 return <div>
  <strong><ServerCog size={16}/>整套工作台</strong>
  <p>要保留账号、客户管理和云盘，请先在本页上方导出并下载 .baice 加密备份。</p>
  {cloud?<><p>将准备清单发给维护人员，请对方在两端完成安全配对。完成后刷新本页，由你确认切换。</p>
   {copied==='copied'&&<p role="status">准备清单已复制，可粘贴发给维护人员。</p>}
   {copied==='manual'&&<label>请手动复制准备清单<textarea readOnly rows={6} onFocus={e=>e.target.select()} value={preparation}/></label>}
   <div className="bkp-actions"><button type="button" className="button" onClick={copy}><Copy size={14}/>复制给维护人员</button></div></>:
   <p>当前环境不支持在线整站切换。请安排维护人员在全新的工作台目录恢复备份。</p>}
 </div>;
}

type MaintenanceProps={
 job:Migration|null;busy:boolean;submit:(input:Action)=>void;error?:string;waitForBackup:boolean;
 workspaceName?:string;importing:boolean;setImporting:(value:boolean)=>void;
};
function MigrationDesk({job,busy,submit,error,waitForBackup,workspaceName,importing,setImporting}:MaintenanceProps){
 const [open,setOpen]=useState(false),[confirmation,confirm]=useState('');
 const {status,target,id}=job??{status:'unpaired',target:''};
 useEffect(()=>confirm(''),[target,status,id]);
 const prepared=status==='prepared';
 const copying=status==='copying',switching=status==='switching';
 const allow=!!target&&!waitForBackup&&(status==='idle'||(prepared&&!!id));
 const available=status==='unpaired'||status==='completed'||status==='failed';
 const summary=copying?'预同步中':prepared?'等待确认':switching?'切换中':status==='blocked'?'请核对迁移状态':status==='completed'?'已接收':status==='failed'?'请核对上次迁移':'';
 function start(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  if(!allow||busy||confirmation.trim()!==target)return;
  const form=e.currentTarget,currentPassword=String(new FormData(form).get('currentPassword'));
  form.reset();confirm('');
  if(prepared&&id)submit({action:'switch',target,id,confirm:true});
  else if(!prepared)submit({action:'prepare',target,currentPassword});
 }
 return <details className="bkp-maintenance" onToggle={e=>{setOpen(e.currentTarget.open);confirm('')}}>
  <summary><ServerCog size={15}/>高级维护{summary&&<span>· {summary}</span>}<ChevronRight size={15}/></summary>
  {importing?<FilmledgerImport workspaceName={workspaceName} busy={busy||waitForBackup||!available} close={()=>setImporting(false)}/>:
   open&&<section>
   {available&&<div className="bkp-row fl-entry">
    <div><strong>已有片场账本备份？</strong><p>把 .flbackup 文件导入当前空账套，换了服务器也无需配对。</p></div>
    <button type="button" className="button primary" disabled={busy||waitForBackup} onClick={()=>setImporting(true)}><Upload size={16}/>导入片场账本</button>
   </div>}
   <h3>迁移到新服务器</h3>
   {waitForBackup&&<p>请先完成备份操作，再开始导入或迁移。</p>}
   {available&&<div className="fl-move"><LedgerMove disabled={busy||waitForBackup}/><WholeMove cloud={!!job}/></div>}
   {target&&<div className="bkp-row">
    <p>已配对的新服务器　<bdi>{target}</bdi></p>
    {allow&&!prepared&&<button type="button" className="button" onClick={()=>confirm(target)}>填入这个目标</button>}
   </div>}
   {job?.message&&status!=='unpaired'&&!copying&&<p role={status==='failed'||status==='blocked'?'alert':'status'}>{job.message}</p>}
   {copying&&job&&<ProgressBar title="预同步云盘与附件 · 工作台可继续使用" progress={job}/>}
   {switching&&<p>正在同步最后的变更。连接可能中断，请让维护人员核对目标服务和域名后再登录，切勿重复切换。</p>}
   {allow&&<form key={[target,id,status].join('/')} className={'bkp-form'+(prepared?' bkp-switch':'')} onSubmit={start} method="post" autoComplete="off">
    <p>{prepared?'第 2 步 · 确认后暂停原工作台，同步最后的变更。请先下载备份，核对维护人员提供的新服务器名称，通知同事保存并退出。':'第 1 步 · 核对新服务器名称，再输入当前工作台的登录密码。先复制云盘和附件，此时可以继续工作，切换前会再次确认。'}</p>
    <div className="bkp-fields"><label>{prepared?'再次输入目标主机名':'输入目标主机名'}<input value={confirmation} onChange={e=>confirm(e.target.value)} required spellCheck={false} autoCapitalize="none" autoComplete="off" placeholder="与上方新服务器名称一致"/></label>
     {!prepared&&<AccountPassword/>}</div>
    <div className="bkp-actions"><button type="submit" className="button primary" disabled={busy||confirmation.trim()!==target}>{busy?'正在提交…':prepared?'确认暂停并切换':'开始迁移'}</button></div>
   </form>}
   {error&&<p role="alert">{error}</p>}
  </section>}
 </details>;
}

export default function BackupDesk({workspaceName}:{workspaceName?:string}){
 const [importing,setImporting]=useState(false);
 const [state,setState]=useState<State>(),[editing,edit]=useState(false);
 const [pending,setPending]=useState<Action['action']>(),[failures,setFailures]=useState(0);
 const [error,setError]=useState<{action?:Action['action'];message:string}>();
 const lock=useRef(false),revision=useRef(0);
 const backup=state?.backup,migration=state?.migration;
 const running=backup?.status==='running';
 const moving=migration&&['copying','prepared','switching','blocked'].includes(migration.status);

 // Do not replay a write on timeout. A status read reconciles a lost response or a reopened page.
 const request=useCallback(async(input?:Action)=>{
  if(lock.current)return;
  const seq=++revision.current;
  if(input){lock.current=true;setPending(input.action);setError(undefined)}
  try{
   const response:Response=await (window as any).filmledger.workspaceFetch(route,{
    cache:'no-store',redirect:'error',credentials:'same-origin',signal:AbortSignal.timeout(15000),
    ...(input?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)}:{})
   });
   const dto=await response.json().catch(()=>null);
   if(seq!==revision.current)return;
   if(!response.ok){
    if(response.status>=500)throw Error();
    setError({action:input?.action,message:dto?.error||'请核对登录状态和工作台版本。'});
    if(!input)setState(undefined);
    setFailures(0);
    return;
   }
   if(!dto||!Object.hasOwn(dto,'backup')||!Object.hasOwn(dto,'migration'))throw Error();
   if(dto.backup?.status==='ready'){
    if(!Number.isSafeInteger(dto.backup.startedAt)||typeof dto.backup.id!=='string')throw Error();
    const serverNow=Date.parse(response.headers.get('date')??'');
    if(Number.isFinite(serverNow))dto.backup.expiresAt+=Date.now()-serverNow;
   }
   setState(dto);setFailures(0);
   setError(previous=>previous?.action?previous:undefined);
   if(input||dto.backup?.status==='running'||['copying','prepared','switching'].includes(dto.migration?.status))edit(false);
  }catch{
   if(seq!==revision.current)return;
   setFailures(n=>n+1);
   if(input)edit(false);
  }finally{
   if(input&&seq===revision.current){lock.current=false;setPending(undefined)}
  }
 },[]);
 useEffect(()=>{
  void request();
  const refresh=()=>{if(!document.hidden)void request()};
  window.addEventListener('online',refresh);
  document.addEventListener('visibilitychange',refresh);
  return()=>{
   revision.current++;
   window.removeEventListener('online',refresh);
   document.removeEventListener('visibilitychange',refresh);
  };
 },[request]);
 useEffect(()=>{
  if(pending)return;
  const poll=failures?Math.min(30000,2000*failures):running||moving?2000:0;
  if(!poll||migration?.status==='completed'||migration?.status==='blocked')return;
  const timer=window.setTimeout(()=>void request(),poll);
  return()=>clearTimeout(timer);
 },[state,failures,pending,request]);
 const switchPending=migration?.status==='switching'||migration?.status==='prepared';

 const busy=!!pending||!!failures;
 return <section className="bw-safe bkp" aria-label="工作台与备份">
  <div className="bkp-row">
   <div><h2><Archive size={17}/>工作台与备份</h2><p>账号、客户、项目、账务、云盘、门户和协作凭据将加密打包为 .baice 文件。</p></div>
   {state&&!editing&&!running&&!moving&&!importing&&<button type="button" className={'button'+(backup?.status==='ready'?'':' primary')} disabled={busy}
    onClick={()=>{setError(undefined);edit(true)}}>{backup?.status==='ready'?'重新备份':backup?.status==='failed'?'重试备份':'导出完整备份'}</button>}
  </div>
  {!state&&!error&&!failures&&<p role="status">正在读取后台任务…</p>}
  {backup?.status==='failed'&&!editing&&<p role="alert">{backup.error||'备份未完成。请检查可用空间后重试。'}</p>}
  {backup?.status==='ready'&&<Ready backup={backup} key={backup.id}/>}
  {backup?.status==='running'&&<>
   <ProgressBar progress={backup} percent={backup.percent} title={phases[backup.phase]}/>
   <p>可以离开此页，请保持工作台服务运行。完成后 1 小时内回到这里下载到本机。</p>
  </>}
  {editing&&!moving&&!running&&<BackupForm busy={busy} replace={backup?.status==='ready'} submit={request} cancel={()=>{edit(false);setError(undefined)}}/>}
  {error&&(!error.action||error.action==='backup'||!migration)&&<p role="alert">{error.message}</p>}
  {(!!failures||error&&!state)&&<div className="bkp-row">
   {!!failures&&<p role="alert">{switchPending?'切换期间可能暂时无法连接。请核对目标服务器和域名，勿重复提交。':'暂时无法确认后台状态。正在重连，请勿重复提交。'}</p>}
   <button type="button" className="button" disabled={!!pending} onClick={()=>void request()}><RefreshCw size={15}/>刷新状态</button>
  </div>}
  {state&&<MigrationDesk job={state.migration} workspaceName={workspaceName} importing={importing} setImporting={setImporting}
   busy={busy} waitForBackup={running||editing} submit={request} error={error?.action&&error.action!=='backup'?error.message:undefined}/>}
 </section>;
}
