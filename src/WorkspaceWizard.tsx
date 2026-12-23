import {useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react';
import {ArrowRight,Check,CheckCircle2,Copy,Download,FileArchive,RotateCcw,ServerCog,Upload} from 'lucide-react';

export type WizardMode='move'|'restore'|'reset';
type EntryProps={disabled:boolean;open:(mode:WizardMode)=>void};
type Preview={workspaceName:string;records:number;projects:number;accounts:number;files:number};
type UploadJob={id?:string;abort:AbortController};
type Backup={id:string;downloaded?:boolean;expiresAt?:number};
type Props={
 mode:WizardMode;workspaceName?:string;busy:boolean;paused:boolean;backup?:Backup;children:ReactNode;
 close:()=>void;retry:()=>void;resume:(password:string)=>void;changing:(pending:boolean)=>void;
};

const preparation=[
 '请帮我准备一套空白的柏应独立工作台，用于从旧站搬家。先核对新服务器、可用空间与费用，任何收费或变更先等我授权。',
 '请在新服务器上使用已核实支持「新站导入」的最新稳定版本，独立存放数据，启用支持整站导入与重置的启动服务。请用新的 HTTPS 地址，确认浏览器可安全访问。',
 '把新站地址和我需要亲自完成的开通步骤告诉我。由我自己设置账号密码、搬迁和核对资料。请勿索取开通链接、密码、私钥或备份文件。',
 '保持旧站和原域名不变。等我确认新站可用后，如需沿用原网址，再单独约定域名切换与回退方案，获得我授权后再执行。'
].join('\n');

export function CopyBrief({text,label}:{text:string;label:string}){
 const [result,show]=useState<'copied'|'manual'>();
 async function copy(){
  try{await navigator.clipboard.writeText(text);show('copied')}
  catch{show('manual')}
 }
 return <>
  <div className="bkp-actions"><button type="button" className="button" onClick={copy}><Copy size={14}/>{label}</button></div>
  {result==='copied'&&<p role="status">已复制准备清单。只需粘贴这段文字，请勿发送密码或备份。</p>}
  {result==='manual'&&<label>请手动复制准备清单<textarea readOnly rows={6} onFocus={e=>e.target.select()} value={text}/></label>}
 </>;
}

export function MoveEntry({disabled,open,enabled}:EntryProps&{enabled:boolean}){
 return <div className="ws-move">
  <div className="bkp-row">
   <div><strong><ServerCog size={17}/>整套工作台搬家</strong>
    <p>用一个加密的 .baice 文件带走账号、客户、项目、账务和云盘，无需配对。</p></div>
   <CopyBrief text={preparation} label="复制给 ChatGPT Work"/>
  </div>
  <p>先准备新站。请用新的 HTTPS 地址开通空白工作台，登录后确认能点「新站导入」。需要帮助时，把上面的清单发给 ChatGPT Work。</p>
  <div className="ws-options">
   <div><button className="button" type="button" disabled={disabled} onClick={()=>open('move')}><Download size={16}/>旧站打包</button>
    <p>在旧站暂停工作，下载加密文件。</p></div>
   {enabled?<div><button className="button primary" type="button" disabled={disabled} onClick={()=>open('restore')}><Upload size={16}/>新站导入</button>
    <p>在空白新站选文件，核对后启用。</p></div>:<p>这里可以打包。要在这里导入整站或重置，请先让 ChatGPT Work 升级工作台启动服务。</p>}
  </div>
 </div>;
}

export function ResetEntry({disabled,open}:EntryProps){
 return <div className="bkp-row ws-reset">
  <div><strong>清空后重新开始</strong><p>先下载完整备份，再决定是否清空。保留工作台名称和主账号。</p></div>
  <button className="button" type="button" disabled={disabled} onClick={()=>open('reset')}><RotateCcw size={15}/>重置工作台</button>
 </div>;
}

export function AccountPassword(){
 return <label>当前工作台登录密码<input name="currentPassword" type="password" autoComplete="current-password" required maxLength={256}/></label>;
}

function Paused({busy,resume,children}:{busy:boolean;resume:Props['resume'];children:ReactNode}){
 const [canceling,cancel]=useState(false);
 if(!canceling)return <>{children}<div className="bkp-actions">
  <button type="button" className="button" disabled={busy} onClick={()=>cancel(true)}>取消搬家</button>
 </div></>;
 return <form className="bkp-form bkp-switch" method="post" autoComplete="off" onSubmit={e=>{
  e.preventDefault();
  if(busy)return;
  const password=String(new FormData(e.currentTarget).get('currentPassword'));
  e.currentTarget.reset();resume(password);
 }}>
  <p>恢复后，同事就能在旧站继续工作。若新站已启用，请保持旧站暂停，避免两边分别记账。只有确认新站没有投入使用时，才恢复旧站。</p>
  <div className="bkp-fields"><AccountPassword/></div>
  <div className="bkp-actions">
   <button type="submit" className="button primary" disabled={busy}>恢复旧站使用</button>
   <button type="button" className="button" disabled={busy} onClick={()=>cancel(false)}>保持暂停</button>
  </div>
 </form>;
}

const endpoint='/ledger/api/workspace-change';
class ChangeError extends Error{}
async function request(path:string,options:RequestInit){
 const response:Response=await window.filmledger.workspaceFetch(endpoint+path,{
  method:'POST',cache:'no-store',credentials:'same-origin',redirect:'error',...options
 });
 const data=await response.json().catch(()=>null);
 if(response.status>=400&&response.status<500){
  throw new ChangeError(data?.error||'请核对工作台和登录状态，再试一次。');
 }
 if(!response.ok||!data)throw Error();
 return {status:response.status,data};
}
function action(body:object,signal=AbortSignal.timeout(15000)){
 return request('',{body:JSON.stringify(body),headers:{'Content-Type':'application/json'},signal});
}
function release(job:UploadJob|null){
 if(!job)return;
 job.abort.abort();
 if(job.id)void action({action:'cancel',id:job.id}).catch(()=>{});
}
function Summary({summary}:{summary:Preview}){
 const counts:[string,number][]=[['账套记录',summary.records],['其中项目',summary.projects],['账号',summary.accounts],['文件',summary.files]];
 return <>
  <strong role="status"><CheckCircle2 size={17}/>检查通过，尚未启用</strong>
  <p>备份里的工作台　<bdi>{summary.workspaceName}</bdi></p>
  <dl className="fl-counts">{counts.map(([label,n])=><div key={label}><dt>{label}</dt><dd>{n.toLocaleString('zh-CN')}</dd></div>)}</dl>
 </>;
}

function Result({id,reset}:{id?:string;reset:boolean}){
 const [status,setStatus]=useState<'waiting'|'unknown'|'completed'|'failed'>(id?'waiting':'unknown');
 useEffect(()=>{
  if(!id||status!=='waiting')return;
  let stopped=false,timer:number;
  const deadline=Date.now()+5*60*1000;
  async function read(){
   try{
    const res:Response=await window.filmledger.workspaceFetch('/ledger/health',{
     headers:{'X-Workspace-Change':id!},cache:'no-store',credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(5000)
    });
    const change=(await res.json()).workspaceChange;
    if(stopped)return;
    if(res.ok&&change?.id===id&&(change.status==='completed'||change.status==='failed')){
     setStatus(change.status);return;
    }
   }catch{/* A service restart can interrupt the connection. Only retry the read. */}
   if(stopped)return;
   if(Date.now()>=deadline)setStatus('unknown');
   else timer=window.setTimeout(read,1500);
  }
  void read();
  return()=>{stopped=true;clearTimeout(timer)};
 },[id,status]);
 if(status==='waiting')return <div className="bkp-progress">
  <strong role="status">正在等待工作台重新启动，请勿重复提交。</strong>
  <progress aria-label="等待工作台重启"/>
 </div>;
 return <>
  {status==='completed'?<>
   <strong role="status"><CheckCircle2 size={18}/>{reset?'重置完成':'搬家完成'}</strong>
   {reset?<p>用保留的主账号重新登录。若要带入旧资料，先别修改公司资料或记账。回到「公司与设置 → 工作台与备份 → 高级维护」，.flbackup 选「导入片场账本」，.baice 选「新站导入」。</p>:
    <p>用旧站账号和密码登录新站，核对最近的项目、余额和附件。请保持旧站暂停，只在新站工作。如需沿用原网址，核对无误后再安排切换域名。</p>}
  </>:<p role="alert">{status==='failed'?'工作台未能完成切换。':'暂时无法确认结果，请勿重复提交。'}请暂停记账，保留备份，重新登录核对工作台和最近的业务。</p>}
  <div className="bkp-actions">
   <a className="button primary" href="/ledger/access/">重新登录<ArrowRight size={15}/></a>
   {status==='unknown'&&id&&<button className="button" type="button" onClick={()=>setStatus('waiting')}>再查一次结果</button>}
  </div>
 </>;
}

const titles={move:'旧站打包',restore:'新站导入',reset:'重置工作台'};
const amount=(bytes:number)=>bytes<1048576?Math.ceil(bytes/1024)+' KB':
 (bytes/1048576).toLocaleString('zh-CN',{maximumFractionDigits:1})+' MB';

export default function WorkspaceWizard({mode,workspaceName,busy,paused,backup,children,close,retry,resume,changing}:Props){
 const [file,select]=useState<File>(),[done,progress]=useState(0),[error,fail]=useState('');
 const [step,go]=useState<'choose'|'upload'|'inspect'|'preview'|'commit'|'result'>('choose');
 const [summary,show]=useState<Preview>(),[receipt,setReceipt]=useState<string>();
 const [checked,check]=useState(false),[expires,setExpiry]=useState(0),[expired,expire]=useState(false);
 const heading=useRef<HTMLHeadingElement>(null),picker=useRef<HTMLInputElement>(null);
 const active=useRef<UploadJob|null>(null),committing=useRef(false);
 const reset=mode==='reset',pending=step==='upload'||step==='inspect';
 const confirming=step==='preview'||reset&&backup?.downloaded===true;
 const labels=mode==='move'?['暂停','下载','去新站']:reset?['备份','下载','确认重置']:['选备份','核对','启用'];
 const current=step==='commit'||step==='result'||backup?.downloaded?3:confirming||backup||paused?2:1;

 useEffect(()=>()=>{
  if(!committing.current)release(active.current);
  active.current=null;
 },[]);
 useEffect(()=>{heading.current?.focus()},[current]);
 useEffect(()=>{
  if(step!=='preview')return;
  const timer=window.setTimeout(()=>expire(true),Math.max(0,expires-Date.now()));
  return()=>clearTimeout(timer);
 },[expires,step]);
 useEffect(()=>{
  if(!pending&&step!=='commit')return;
  const warn=(e:BeforeUnloadEvent)=>e.preventDefault();
  window.addEventListener('beforeunload',warn);
  return()=>window.removeEventListener('beforeunload',warn);
 },[pending,step]);
 useEffect(()=>{check(false);fail('');expire(false)},[backup?.id]);

 function choose(file?:File){
  select(undefined);fail('');
  if(!file)return;
  if(!/\.baice$/i.test(file.name))return fail(/\.flbackup$/i.test(file.name)?
   '这是片场账本备份。请点「取消」，在高级维护中选择「导入片场账本」。':'请选择以 .baice 结尾的完整备份，无需解压或改名。');
  if(!file.size)return fail('文件是空的，请重新下载完整备份。');
  select(file);
 }
 function back(){
  release(active.current);active.current=null;
  show(undefined);check(false);fail('');expire(false);progress(0);go('choose');
 }
 async function inspect(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  if(!file||busy||active.current)return;
  const password=String(new FormData(e.currentTarget).get('password'));
  e.currentTarget.reset();
  const job:UploadJob={abort:new AbortController()};
  const deadline=(ms:number)=>AbortSignal.any?AbortSignal.any([job.abort.signal,AbortSignal.timeout(ms)]):job.abort.signal;
  active.current=job;fail('');progress(0);go('upload');
  try{
   const {data:{id,chunkSize}}=await action({action:'start',size:file.size});
   if(typeof id!=='string'||!id)throw Error();
   job.id=id;
   if(active.current!==job)return release(job);
   if(!Number.isSafeInteger(chunkSize)||chunkSize<=0||chunkSize>4*1024*1024)throw Error();
   for(let offset=0;offset<file.size;){
    const end=Math.min(offset+chunkSize,file.size);
    const {data}=await request('/chunk',{
     headers:{'Content-Type':'application/octet-stream','X-Import-Id':id,'X-Import-Offset':String(offset)},
     body:file.slice(offset,end),signal:deadline(120000)
    });
    if(active.current!==job)return;
    if(data.offset!==end)throw Error();
    offset=end;progress(end);
   }
   go('inspect');
   const {data}=await action({action:'preview',id,password},deadline(14*60*1000));
   if(active.current!==job)return;
   const s=data.summary;
   if(data.id!==id||typeof s?.workspaceName!=='string'||
    ![s.records,s.projects,s.accounts,s.files].every(n=>Number.isSafeInteger(n)&&n>=0))throw Error();
   if(!Number.isSafeInteger(data.expiresSeconds)||data.expiresSeconds<=0)throw Error();
   show(s);setExpiry(Date.now()+data.expiresSeconds*1000);go('preview');
  }catch(e){
   if(active.current!==job)return;
   back();fail(e instanceof ChangeError?e.message:'检查中断，工作台未改动。请检查网络后重试。');
  }
 }
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  if(!confirming||!checked||busy||committing.current)return;
  const id=reset?backup?.id:active.current?.id;
  if(!id)return;
  if(Date.now()>=(reset?backup?.expiresAt??0:expires))return expire(true);
  const currentPassword=String(new FormData(e.currentTarget).get('currentPassword'));
  e.currentTarget.reset();check(false);fail('');
  committing.current=true;changing(true);go('commit');
  try{
   const payload=reset?{action:'reset',backupId:id}:{action:'restore',id};
   const {status,data}=await action({...payload,currentPassword,confirm:true},AbortSignal.timeout(14*60*1000));
   if(status!==202||typeof data.id!=='string'||!data.id||!reset&&data.id!==id)throw Error();
   setReceipt(data.id);go('result');
  }catch(e){
   if(e instanceof ChangeError){
    committing.current=false;changing(false);fail(e.message);go(reset?'choose':'preview');
   }else{
    // A lost response may mean the change was accepted. Never repeat the write.
    if(!reset)setReceipt(id);
    go('result');
   }
  }
 }

 return <section className="ws-wizard fl-import" aria-label={titles[mode]}
   data-workspace-switching={step==='commit'||step==='result'?true:undefined}>
  <div className="bkp-row">
   <h3 ref={heading} tabIndex={-1}>{titles[mode]}</h3>
   <div className="fl-steps">{labels.map((label,index)=>
    <span key={label} aria-current={index+1===current?'step':undefined}>
     <i>{index<current-1?<Check size={13}/>:index+1}</i>{label}
    </span>)}</div>
  </div>
  <p>当前工作台　<bdi>{workspaceName||'本工作台'}</bdi>　{window.location.protocol==='https:'&&<bdi>{window.location.host}</bdi>}</p>
  {step==='commit'?<div className="bkp-progress">
   <strong role="status">{reset?'正在重置':'正在启用备份'}，请保持页面打开。</strong><progress aria-label="正在切换工作台"/>
  </div>:step==='result'?<Result id={receipt} reset={reset}/>:<>
   {mode==='move'&&<>
    {paused?<p className="ws-notice" role="status">旧站已暂停，重启后也会保持暂停。请保留旧站，确认新站正常前不要让同事继续工作。</p>:
     <p>请先确认空白新站能登录，并通知同事保存工作、退出旧站。打包时会暂停旧站的所有业务修改，防止遗漏新记录。需要继续用旧站时，可在这里取消搬家。</p>}
    {paused?<Paused busy={busy} resume={resume}>
     {children}
     {backup?<p>等下载完成后，登录新工作台，打开「公司与设置 → 工作台与备份 → 高级维护 → 新站导入」。选择刚下载的 .baice 文件，输入备份密码。请勿将文件或密码发给他人。</p>:
      !busy&&<p>如果之前的临时文件已到期，请重新打包。</p>}
    </Paused>:children}
   </>}
   {reset&&<>
    <div className="ws-notice">
     <strong>只保留工作台名称和主账号</strong>
     <p>当前工作台的其他账号、客户、项目、账务、附件、云盘、门户和协作配置都将清空。所有设备会退出登录。服务端会保留一份私有副本供回退，重置不会彻底抹除磁盘上的资料。</p>
    </div>
    <p>请先通知同事保存并退出。下载备份后仍需确认才会清空数据。临时文件过期后请重新备份。重置后可导入 .flbackup 或 .baice。</p>
    {children}
    {backup&&!backup.downloaded&&<p role="status">下载完成后才可确认重置。如已下载但未能继续，请重新下载完整文件。</p>}
    {backup&&!confirming&&<div className="bkp-actions"><button className="button" type="button" onClick={close}>取消</button></div>}
   </>}
   {mode==='restore'&&step==='choose'&&<>
    <p>请核对新站地址和名称。这里只能导入空白工作台。检查期间仅分段上传到本站，确认后才会启用。请让旧站保持暂停。</p>
    <div className="fl-picker">
     <FileArchive size={24}/>
     <div>{file?<><bdi>{file.name}</bdi><p>{amount(file.size)}</p></>:<><b>整套工作台备份 · .baice</b><p>使用旧站下载的原文件，无需解压</p></>}</div>
     <input ref={picker} type="file" aria-label="整站备份文件" accept=".baice" hidden onChange={e=>{choose(e.target.files?.[0]);e.target.value=''}}/>
     <button type="button" className="button" onClick={()=>picker.current?.click()}><Upload size={15}/>{file?'更换文件':'选择备份文件'}</button>
    </div>
    <form className="bkp-form" method="post" autoComplete="off" onSubmit={inspect}>
     <div className="bkp-fields"><label>备份密码<input type="password" name="password" placeholder="旧站打包时设置的密码" autoComplete="off" required minLength={12} maxLength={512}/></label></div>
     {error&&<p role="alert">{error}</p>}
     <div className="bkp-actions">
      <button type="submit" className="button primary" disabled={busy||!file}>检查整站备份</button>
      <button type="button" className="button" onClick={close}>取消</button>
     </div>
    </form>
   </>}
   {pending&&file&&<>
    <div className="bkp-progress">
     <div className="bkp-row"><strong role="status">{step==='upload'?'正在上传备份':'正在解密并检查工作台和文件'}</strong>
      {step==='upload'&&<b>{Math.floor(done/file.size*100)}%</b>}</div>
     <progress aria-label="检查整站备份" value={step==='upload'?done:undefined} max={file.size}/>
     <p>{amount(done)} / {amount(file.size)}　请保持页面打开。取消检查不会改动工作台。</p>
    </div>
    <div className="bkp-actions"><button type="button" className="button" onClick={back}>取消检查</button></div>
   </>}
   {step==='preview'&&summary&&<>
    <p><bdi>{file?.name}</bdi></p>
    <Summary summary={summary}/>
    <p>启用后，新站会使用备份里的工作台名称、账号和密码，刚开通的临时账号将被替换。请在 {new Date(expires).toLocaleTimeString('zh-CN',{hour12:false})} 前确认。</p>
   </>}
   {confirming&&(expired?<div className="bkp-actions">
    <p role="alert">本次检查已过期，请重新开始。</p>
    <button type="button" className="button" onClick={reset?retry:back}>上一步</button>
   </div>:<form className="bkp-form bkp-switch" method="post" autoComplete="off" onSubmit={submit}>
    <p>{reset?'请在设备上确认 .baice 文件已完整保存。确认重置后将清空上面列出的数据。':'请输入当前新站主账号的登录密码。启用后，改用旧站账号和密码登录。'}</p>
    <div className="bkp-fields"><AccountPassword/></div>
    <label className="fl-confirm"><input type="checkbox" required checked={checked} onChange={e=>check(e.target.checked)}/>{reset?'我已保存备份，确认清空业务数据':'我已核对备份和目标工作台'}</label>
    {error&&<p role="alert">{error}</p>}
    <div className="bkp-actions">
     <button type="submit" className="button primary" disabled={busy||!checked}>{reset?'确认重置':'确认启用'}</button>
     <button type="button" className="button" onClick={reset?retry:back}>{reset?'重新备份':'上一步'}</button>
     <button type="button" className="button" onClick={close}>取消</button>
    </div>
   </form>)}
  </>}
 </section>;
}
