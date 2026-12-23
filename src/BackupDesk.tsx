import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {Archive,CheckCircle2,ChevronRight,Download,FileArchive,LockKeyhole,RefreshCw,ServerCog,Upload} from 'lucide-react';
import ServerMove,{type ServerMoveState,type ServerMoveAction,isMovingServer} from './ServerMove';
import FilmledgerImport from './FilmledgerImport';
import WorkspaceWizard,{AccountPassword,MoveEntry,ResetEntry,type WizardMode} from './WorkspaceWizard';

const route='/ledger/api/maintenance';
const phases={scan:'清点文件',snapshot:'创建数据快照',encrypt:'加密打包',verify:'校验备份'};
type Progress={done?:number;total?:number;etaSeconds?:number|null};
type Backup=Progress&{
 id:string;status:'running'|'ready'|'failed';phase:keyof typeof phases;files:number;
 percent:number|null;startedAt:number;expiresAt?:number;size?:number;error?:string;
 purpose?:'move'|'reset';downloaded?:boolean;
};
type Migration=Progress&{
 target:string;status:'unpaired'|'idle'|'copying'|'prepared'|'switching'|'failed'|'blocked'|'completed';
 id?:string;message:string;
};
type State={backup:Backup|null;migration:Migration|null;movePaused?:boolean;workspaceSwapEnabled?:boolean;serverMove?:ServerMoveState};
type Action=ServerMoveAction
 | {action:'backup';currentPassword:string;password:string;purpose?:Backup['purpose']}
 | {action:'resume';currentPassword:string}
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
function Ready({backup,download}:{backup:Backup;download?:()=>void}){
 const [now,setNow]=useState(Date.now);
 useEffect(()=>{
  const timer=window.setInterval(()=>setNow(Date.now()),1000);
  return()=>clearInterval(timer);
 },[]);
 const left=((backup.expiresAt??0)-now)/1000;
 const filename='BIIN-'+new Date(backup.startedAt).toISOString().slice(0,10)+'-'+backup.id.slice(0,8)+'.baice';
 if(left<=0)return <p role="status">临时文件已到期。已下载的备份仍可使用。如需继续操作，请重新备份。</p>;
 return <div className="bkp-row bkp-ready">
  <div><strong role="status"><CheckCircle2 size={16}/>校验通过 · {size(backup.size??0)}</strong>
   <p>{backup.downloaded?'文件已发送，请在设备下载列表确认已保存。':'请点「下载到本机」保存，进度见设备下载列表。'}{duration(left)} 内可重复下载。</p>
  </div>
  <a className="button primary" href={route+'/download/'+encodeURIComponent(backup.id)} download={filename} onClick={download}><Download size={16}/>下载到本机</a>
 </div>;
}

function BackupForm({submit,busy,cancel,replace,purpose,paused}:{submit:(input:Action)=>void;busy:boolean;cancel?:()=>void;replace:boolean;purpose?:Backup['purpose'];paused?:boolean}){
 const [error,fail]=useState('');
 const label=purpose==='move'?(paused?'重新打包':'暂停并打包'):purpose==='reset'?'备份后再重置':'开始后台备份';
 function start(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  const form=e.currentTarget,data=new FormData(form);
  const currentPassword=String(data.get('currentPassword')),password=String(data.get('password'));
  if(Array.from(password.trim()).length<12)return fail('备份密码至少需要 12 个字符。');
  if(password!==data.get('repeat'))return fail('两次输入的备份密码不一致。');
  if(password===currentPassword)return fail('请为备份设置与登录密码不同的密码。');
  fail('');form.reset();
  submit({action:'backup',currentPassword,password,purpose});
 }
 return <form className="bkp-form" onSubmit={start} method="post" autoComplete="off">
  <p><LockKeyhole size={15}/>请单独保管备份密码，遗失后无法还原。{replace&&'新文件将替换上次的临时备份。'}</p>
  <div className="bkp-fields">
   <AccountPassword/>
   <label>设置备份密码<input name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={512} placeholder="至少 12 个字符"/></label>
   <label>再次输入备份密码<input name="repeat" type="password" autoComplete="new-password" required maxLength={512}/></label>
  </div>
  {error&&<p role="alert">{error}</p>}
  <div className="bkp-actions"><button type="submit" disabled={busy} className="button primary">{busy?'正在提交…':label}</button>
   {cancel&&<button type="button" className="button" disabled={busy} onClick={cancel}>取消</button>}</div>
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

type MaintenanceProps={
 job:Migration|null;busy:boolean;submit:(input:Action)=>void;error?:string;waitForBackup:boolean;
 workspaceName?:string;importing:boolean;setImporting:(value:boolean)=>void;
 enabled:boolean;canPack:boolean;hidden:boolean;openWizard:(mode:WizardMode|'server')=>void;
};
function MigrationDesk({job,busy,submit,error,waitForBackup,workspaceName,importing,setImporting,enabled,canPack,hidden,openWizard}:MaintenanceProps){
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
 return <details hidden={hidden} className="bkp-maintenance" onToggle={e=>{setOpen(e.currentTarget.open);confirm('')}}>
  <summary><ServerCog size={15}/>高级维护{summary&&<span>· {summary}</span>}<ChevronRight size={15}/></summary>
  {!hidden&&(importing?<FilmledgerImport workspaceName={workspaceName} busy={busy||waitForBackup||!available} close={()=>setImporting(false)}/>:
   open&&<section>
   {available&&<div className="bkp-row fl-entry">
    <div><strong>已有片场账本备份？</strong><p>把 .flbackup 文件导入当前空账套，换了服务器也无需配对。</p></div>
    <button type="button" className="button" disabled={busy||waitForBackup} onClick={()=>setImporting(true)}><Upload size={16}/>导入片场账本</button>
   </div>}
   <h3>迁移到新服务器</h3>
   {waitForBackup&&<p>请先完成备份操作，再开始导入或迁移。</p>}
   {available&&<MoveEntry direct={()=>openWizard('server')} canPack={canPack} enabled={enabled} disabled={busy||waitForBackup} open={openWizard}/>}
   {available&&<div className="fl-move"><LedgerMove disabled={busy||waitForBackup}/></div>}
   {available&&enabled&&<ResetEntry disabled={busy||waitForBackup} open={openWizard}/>}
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
  </section>)}
 </details>;
}

export default function BackupDesk({workspaceName}:{workspaceName?:string}){
 const [importing,setImporting]=useState(false);
 const [wizard,setWizard]=useState<WizardMode|'server'>(),[downloading,download]=useState<string>();
 const [changing,setChanging]=useState(false);
 const [state,setState]=useState<State>(),[editing,edit]=useState(false);
 const [pending,setPending]=useState<Action['action']>(),[failures,setFailures]=useState(0);
 const [error,setError]=useState<{action?:Action['action'];message:string}>();
 const lock=useRef(false),revision=useRef(0);
 const backup=state?.backup,migration=state?.migration;
 const paused=state?.movePaused===true;
 const server=state?.serverMove;
 const direct=state&&(isMovingServer(server)||wizard==='server'&&!paused);
 const mode=direct?undefined:paused?'move':state&&wizard!=='server'?wizard:undefined;
 const running=backup?.status==='running';
 const moving=migration&&['copying','prepared','switching','blocked'].includes(migration.status);

 // Do not replay a write on timeout. A status read reconciles a lost response or a reopened page.
 const request=useCallback(async(input?:Action)=>{
  if(lock.current)return;
  const seq=++revision.current;
  if(input){lock.current=true;setPending(input.action);setError(undefined)}
  try{
   const directPost=input&&['identify','check','start','cancel'].includes(input.action);
   const response:Response=await window.filmledger.workspaceFetch(directPost?route+'/server-move':route,{
    cache:'no-store',redirect:'error',credentials:'same-origin',signal:AbortSignal.timeout(15000),
    ...(input?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)}:{})
   });
   const dto=await response.json().catch(()=>null);
   if(seq!==revision.current)return;
   if(!response.ok){
    if(response.status>=500)throw Error();
    setError({action:input?.action,message:dto?.error||'请核对登录状态和工作台版本。'});
    if(!input){setState(undefined);setWizard(undefined)}
    setFailures(directPost&&response.status===409?1:0);
    return;
   }
   if(dto?.serverMove?.expiresAt){
    const serverNow=Date.parse(response.headers.get('date')??'');
    if(Number.isFinite(serverNow))dto.serverMove.expiresAt+=Date.now()-serverNow;
   }
   if(directPost){
    if(response.status!==202||!dto?.serverMove?.stage)throw Error();
    setState(s=>s&&{...s,serverMove:dto.serverMove,movePaused:dto.serverMove.paused===true});
    if(input.action==='cancel'&&dto.serverMove.stage==='idle')setWizard(undefined);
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
   if(isMovingServer(dto.serverMove)){
    setWizard('server');setImporting(false);edit(false);
   }else if(dto.movePaused||input?.action==='resume'){setWizard(undefined);setImporting(false)}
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
  if(changing)return;
  void request();
  const refresh=()=>{if(!document.hidden)void request()};
  window.addEventListener('online',refresh);
  document.addEventListener('visibilitychange',refresh);
  return()=>{
   revision.current++;
   window.removeEventListener('online',refresh);
   document.removeEventListener('visibilitychange',refresh);
  };
 },[request,changing]);
 useEffect(()=>{
  if(pending||changing)return;
  const waiting=mode&&backup&&backup.id===downloading&&!backup.downloaded;
  const polling=server&&isMovingServer(server)&&!['completed','uncertain','failed'].includes(server.stage);
  const poll=failures?Math.min(30000,2000*failures):polling||running||waiting||moving&&migration.status!=='blocked'?2000:0;
  if(!poll)return;
  const timer=window.setTimeout(()=>void request(),poll);
  return()=>clearTimeout(timer);
 },[state,failures,pending,request,mode,downloading,changing]);
 useEffect(()=>{
  if(!mode||changing||backup?.status!=='ready'||!backup.expiresAt)return;
  const timer=window.setTimeout(()=>void request(),Math.max(1000,backup.expiresAt-Date.now()+1000));
  return()=>clearTimeout(timer);
 },[mode,changing,backup,request]);
 const switchPending=migration?.status==='switching'||migration?.status==='prepared';

 const busy=!!pending||!!failures;
 // A replacement must not present the previous download as the new protection copy.
 const matching=!editing&&backup?.purpose===mode&&(mode!=='move'||paused);
 const shown=!mode||matching?backup:null;
 const needsBackup=editing||mode&&(shown==null||shown.status==='failed');
 const close=()=>{setWizard(undefined);edit(false);setError(undefined);download(undefined)};
 const controls=<>
  {shown?.status==='failed'&&!editing&&<p role="alert">{shown.error||'备份未完成。请检查可用空间后重试。'}</p>}
  {shown?.status==='ready'&&<Ready backup={shown} key={shown.id} download={mode?()=>download(shown.id):undefined}/>}
  {running&&backup&&<>
   <ProgressBar progress={backup} percent={backup.percent} title={phases[backup.phase]}/>
   <p>可以离开此页，请保持工作台服务运行。完成后 1 小时内回到这里下载到本机。</p>
  </>}
  {needsBackup&&mode!=='restore'&&!moving&&!running&&
   <BackupForm busy={busy} replace={backup?.status==='ready'} purpose={mode} paused={paused}
    submit={request} cancel={paused?undefined:close}/>}
  {error&&(!error.action||error.action==='backup')&&<p role="alert">{error.message}</p>}
 </>;
 return <section className="bw-safe bkp" aria-label="工作台与备份">
  <div className="bkp-row">
   <div><h2><Archive size={17}/>工作台与备份</h2>{!mode&&!direct&&<p>账号、客户、项目、账务、云盘、门户和协作凭据将加密打包为 .baice 文件。</p>}</div>
   {state&&!direct&&!mode&&!editing&&!running&&!moving&&!importing&&<button type="button" className={'button'+(backup?.status==='ready'?'':' primary')} disabled={busy}
    onClick={()=>{setError(undefined);edit(true)}}>{backup?.status==='ready'?'重新备份':backup?.status==='failed'?'重试备份':'导出完整备份'}</button>}
  </div>
  {!state&&!error&&!failures&&<p role="status">正在读取后台任务…</p>}
  {direct?<ServerMove move={server} workspaceName={workspaceName} busy={busy} error={error?.message}
   close={close} submit={request} refresh={()=>void request()} resume={currentPassword=>void request({action:'resume',currentPassword})}/>:mode?<WorkspaceWizard key={mode} mode={mode} workspaceName={workspaceName} busy={busy||!!moving||running} paused={paused}
   backup={shown?.status==='ready'?shown:undefined} close={close} retry={()=>edit(true)} changing={setChanging}
   resume={currentPassword=>void request({action:'resume',currentPassword})}>{controls}</WorkspaceWizard>:controls}
  {error?.action==='resume'&&<p role="alert">{error.message}</p>}
  {(!!failures||error&&!state)&&<div className="bkp-row">
   {!!failures&&<p role="alert">{switchPending?'切换期间可能暂时无法连接。请核对目标服务器和域名，勿重复提交。':'暂时无法确认后台状态。正在重连，请勿重复提交。'}</p>}
   <button type="button" className="button" disabled={!!pending} onClick={()=>void request()}><RefreshCw size={15}/>刷新状态</button>
  </div>}
  {state&&<MigrationDesk job={state.migration} workspaceName={workspaceName} importing={importing} setImporting={setImporting}
   hidden={!!mode||!!direct} enabled={state.workspaceSwapEnabled===true} canPack={typeof state.movePaused==='boolean'} openWizard={mode=>{setWizard(mode);setError(undefined)}}
   busy={busy} waitForBackup={running||editing} submit={request} error={error?.action==='prepare'||error?.action==='switch'?error.message:undefined}/>}
 </section>;
}
