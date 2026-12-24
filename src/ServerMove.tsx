import {useEffect,useRef,useState,type FormEvent} from 'react';
import {ArrowRight,Check,CheckCircle2,Fingerprint,Globe,LockKeyhole,RefreshCw,Server,ShieldCheck} from 'lucide-react';
import {AccountPassword,Paused} from './WorkspaceWizard';

const progress={
 identifying:'正在查找新域名并读取服务器指纹',
 checking:'正在核对工作台版本、登录权限和新机环境',
 installing:'正在安装工作台并申请 HTTPS 证书',
 backup:'正在备份旧站并试恢复',
 sending:'正在传输工作台资料',
 verifying:'正在校验新站资料',
 activating:'正在启用新站'
};
export type ServerMoveState={
 enabled:boolean;stage:keyof typeof progress|'idle'|'identity'|'ready'|'completed'|'failed'|'uncertain'|'busy';
 id?:string;domain?:string;ip?:string;port?:number;username?:string;fingerprint?:string;
 message?:string;version?:string;done?:number;total?:number;paused?:boolean;expiresAt?:number;
};
export type ServerMoveAction=
 | {action:'identify';domain:string;port:number;username:string;currentPassword:string}
 | {action:'check';id:string;verified:true;password:string;region:'outside'|'mainland'}
 | {action:'start';id:string;confirm:true;currentPassword:string;agreeTls:true}
 | {action:'cancel';id:string};
type Props={
 move?:ServerMoveState;workspaceName?:string;busy:boolean;error?:string;
 submit:(data:ServerMoveAction)=>void;close:()=>void;refresh:()=>void;resume:(password:string)=>void;
};
export function isMovingServer(move?:ServerMoveState){
 return !!move&&move.stage!=='idle'&&(move.stage!=='failed'||!!move.paused);
}

function Requirements(){
 return <div className="ws-requirements">
  <p><Server size={16}/><span><b>专用空机</b>　准备一台自己管理的 Ubuntu 或 Debian 云服务器。无需事先安装柏应。</span></p>
  <p><Globe size={16}/><span><b>新域名</b>　在域名控制台打开「域名解析」，只添加一条 A 记录，把新域名指向新机的公网 IPv4 地址。保留原域名和旧站。</span></p>
  <p><LockKeyhole size={16}/><span><b>登录权限</b>　新机支持 SSH 远程密码登录。下一步先核对新机身份，再填写服务器密码。</span></p>
  <details>
   <summary>查看系统、账号和端口要求</summary>
   <p>新机使用 systemd，处理器和旧站同为 x64 或同为 ARM64。旧站能通过 SSH 登录新机，账号为 root 或能免密执行 sudo。</p>
   <p>新域名不使用 CDN 或 IPv6。新机的 80、443 端口须空闲且公网可达，8787 端口须空闲。</p>
  </details>
 </div>;
}

function Destination({move}:{move:ServerMoveState}){
 return <div className="ws-target">
  <span>新站　<bdi>{move.domain}</bdi></span>
  {move.ip&&<span>公网地址　<bdi>{move.ip}</bdi></span>}
  {move.username&&<span>登录账号　<bdi>{move.username}</bdi></span>}
  {move.port&&<span>SSH 端口　<bdi>{move.port}</bdi></span>}
 </div>;
}

function MoveForm({move,busy,error,submit,close}:Pick<Props,'busy'|'error'|'submit'|'close'>&{move:ServerMoveState}){
 const {stage,id,expiresAt}=move;
 const [verified,verify]=useState(false),[agreeTls,agree]=useState(false),[confirm,authorize]=useState(false);
 const [validation,invalid]=useState('');
 const identity=stage==='identity',ready=stage==='ready',initial=!identity&&!ready;
 const expired=!initial&&!!expiresAt&&Date.now()>=expiresAt;
 const incomplete=!initial&&(!id||!move.domain||identity&&!move.fingerprint);
 const disabled=busy||expired||incomplete||identity&&!verified||ready&&(!agreeTls||!confirm);
 function send(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  if(disabled)return;
  const form=e.currentTarget;
  const data=new FormData(form);
  // Keep credentials out of React state and clear the field before starting the request.
  const secret=form.querySelector<HTMLInputElement>('input[type=password]')!;
  secret.value='';
  invalid('');
  if(identity&&id){
   const region=data.get('region');
   if(region!=='outside'&&region!=='mainland')return invalid('请选择新服务器所在地。');
   submit({action:'check',id,verified:true,region,password:String(data.get('password'))});
  }else if(ready&&id){
   submit({action:'start',id,confirm:true,agreeTls:true,currentPassword:String(data.get('currentPassword'))});
  }else if(initial){
   const port=Number(data.get('port')),username=String(data.get('username')).trim();
   const domain=String(data.get('domain')).trim().replace(/^https:\/\//i,'').replace(/\/$/,'').toLowerCase();
   if(!/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$/.test(domain))return invalid('请填写新站的完整域名，例如 studio.example.com。');
   if(!/^[a-z_][a-z0-9_-]{0,31}$/.test(username))return invalid('请核对服务器账号，使用小写字母或下划线开头。');
   if(port!==22&&port<1024)return invalid('SSH 端口可填 22，或 1024 到 65535 之间的数字。');
   submit({action:'identify',domain,port,username,currentPassword:String(data.get('currentPassword'))});
  }
 }
 return <>
  {initial?<Requirements/>:<Destination move={move}/>}
  <form className="bkp-form" method="post" autoComplete="off" onSubmit={send}>
   {expired||incomplete?<p role="alert">{expired?'本次检查已过期':'未能取得完整的服务器信息'}，请取消后重新核对。</p>:initial?<>
    <div className="bkp-fields ws-address">
     <label>新域名<input name="domain" autoComplete="off" autoCapitalize="none" spellCheck={false} required maxLength={262} placeholder="studio.example.com"/></label>
     <label>服务器登录账号<input name="username" autoComplete="off" autoCapitalize="none" spellCheck={false} required maxLength={32} defaultValue="root"/></label>
     <label>SSH 端口<input name="port" type="number" inputMode="numeric" required min={1} max={65535} defaultValue={22}/></label>
    </div>
    <div className="bkp-fields"><AccountPassword/></div>
    <p>用主账号密码授权读取服务器指纹。此时不会安装程序或暂停旧站。</p>
   </>:identity?<>
    <strong><Fingerprint size={18}/>SSH 主机指纹 · ED25519</strong>
    <code className="ws-fingerprint" dir="ltr">{move.fingerprint}</code>
    <p>请到云服务商控制台或通过其官方支持独立取得新机的 ED25519 主机指纹，逐字核对。查不到或有任何差异，请取消搬家，切勿输入密码。</p>
    <label className="fl-confirm"><input name="verified" type="checkbox" required checked={verified} onChange={e=>verify(e.target.checked)}/>我已独立核对，指纹完全一致</label>
    <div className="bkp-fields">
     <label>服务器所在地<select name="region" required defaultValue="">
      <option value="" disabled>请选择</option>
      <option value="outside">中国大陆以外</option>
      <option value="mainland">中国大陆，域名已完成 ICP 备案</option>
     </select></label>
     <label>服务器登录密码<input key={String(verified)} name="password" type="password" autoComplete="off" required disabled={!verified} placeholder={verified?'新服务器账号的密码':'先核对上方指纹'}/></label>
    </div>
    <p>服务器密码仅用于本次连接，工作台不会保存。请勿通过聊天发送密码。</p>
   </>:<>
    <strong><ShieldCheck size={18}/>新服务器检查通过</strong>
    <p>新机将安装与旧站相同的工作台{move.version?' '+move.version:''}，并为新域名申请 HTTPS 证书。完成后才会暂停旧站写入，备份、试恢复并传输资料。启用后会再次核对版本。</p>
    <div className="ws-notice"><p>开始后无法在此取消。请先通知所有同事保存并退出。启用后旧站保持暂停，大家只在新站工作。</p></div>
    <div className="bkp-fields"><AccountPassword/></div>
    <label className="fl-confirm"><input name="agreeTls" type="checkbox" required checked={agreeTls} onChange={e=>agree(e.target.checked)}/>
     <span>我同意 <a href="https://letsencrypt.org/repository/" target="_blank" rel="noopener noreferrer">Let's Encrypt 订户协议</a>，授权为新域名申请证书</span></label>
    <label className="fl-confirm"><input name="confirm" type="checkbox" required checked={confirm} onChange={e=>authorize(e.target.checked)}/>
     我已核对目标并通知同事退出，确认安装、暂停旧站写入并搬家</label>
   </>}
   {!initial&&expiresAt&&!expired&&<p>请在 {new Date(expiresAt).toLocaleTimeString('zh-CN',{hour12:false})} 前完成此步。</p>}
   {(validation||error)&&<p role="alert">{validation||error}</p>}
   <div className="bkp-actions">
    {!expired&&!incomplete&&<button type="submit" className="button primary" disabled={disabled}>
     {initial?'核对新服务器':identity?'检查新服务器':'确认搬家'}<ArrowRight size={15}/>
    </button>}
    <button type="button" className="button" disabled={busy} onClick={close}>{stage==='failed'?'返回':'取消搬家'}</button>
   </div>
  </form>
 </>;
}

export default function ServerMove({move={enabled:false,stage:'idle'},workspaceName,busy,error,submit,close,refresh,resume}:Props){
 const heading=useRef<HTMLHeadingElement>(null);
 const {stage,id,paused,domain,message,done,total}=move;
 const finished=stage==='completed',failed=stage==='failed',unknown=stage==='uncertain';
 const initial=stage==='idle'||failed&&!paused;
 const step=initial||stage==='identifying'?0:stage==='identity'||stage==='checking'?1:stage==='ready'?2:3;
 const cancel=()=>{if(id&&!initial)submit({action:'cancel',id});else close()};
 const progressTitle=Object.hasOwn(progress,stage)?progress[stage as keyof typeof progress]:undefined;
 const percent=total&&total>0&&done!=null?Math.min(100,Math.max(0,Math.floor(done/total*100))):undefined;
 const url=domain&&/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$/i.test(domain)?'https://'+domain+'/ledger/access/':undefined;
 useEffect(()=>{heading.current?.focus()},[step,finished,unknown,failed]);
 return <section className="ws-wizard ws-server-move fl-import" aria-label="搬到空白服务器" data-stage={stage}
  data-workspace-switching={step===3&&stage!=='busy'?true:undefined}>
  <div className="bkp-row">
   <h3 tabIndex={-1} ref={heading}>搬到空白服务器</h3>
   {stage!=='busy'&&!unknown&&!(failed&&paused)&&<div className="fl-steps">
    {['新地址','核对身份','确认','搬家'].map((label,index)=>
     <span key={label} aria-current={index===step?'step':undefined}>
      <i>{index<step||finished?<Check size={13}/>:index+1}</i>{label}
     </span>)}
   </div>}
  </div>
  {stage!=='busy'&&<p>旧站　<bdi>{workspaceName||'当前工作台'}</bdi>　<bdi>{window.location.host}</bdi></p>}
  {stage==='busy'?<p role="status">{message||'其他登录会话正在搬家，请在发起搬家的页面查看进度。'}</p>:
   finished?<>
    <strong role="status"><CheckCircle2 size={18}/>搬家完成</strong>
    <p>旧站已暂停。用原账号和密码登录新站，核对最近的项目、余额和附件，再通知同事使用新地址。</p>
    {url?<div className="bkp-row bkp-ready"><bdi>{url}</bdi>
     <a className="button primary" href={url} rel="noreferrer">新站登录<ArrowRight size={15}/></a>
    </div>:<p role="alert">暂时无法显示新地址，请核实新域名后登录。</p>}
   </>:failed&&paused?<Paused busy={busy} resume={resume} confirm>
    <p className="ws-notice" role="alert">{message||'搬家中断，旧站仍暂停。请先核实新站没有启用，再恢复旧站使用。'}</p>
   </Paused>:unknown?<>
    <div className="ws-notice" role="alert">
     <strong>旧站保持暂停</strong>
     <p>{message||'请先核实新站是否启用。确认前请勿在两站记账、重复搬家或恢复旧站。'}</p>
     {url&&<p>请核对新站地址　<bdi>{url}</bdi></p>}
    </div>
    <div className="bkp-actions"><button type="button" className="button" disabled={busy} onClick={refresh}><RefreshCw size={15}/>刷新搬家状态</button></div>
   </>:initial&&!move.enabled?<>
    <p role="alert">{message||'当前工作台未提供自动搬家服务。旧站需使用含搬家组件的 Linux 标准安装版。'}</p>
    <Requirements/>
    <div className="bkp-actions"><button type="button" className="button" onClick={close}>返回</button></div>
   </>:progressTitle?<>
    {domain&&<Destination move={move}/>}
    <div className="bkp-progress">
     <div className="bkp-row"><strong role="status">{progressTitle}</strong>{percent!=null&&<b>{percent}%</b>}</div>
     <progress aria-label={progressTitle} value={percent} max={100}/>
     {message&&<p>{message}</p>}
     <p>{paused?'旧站已暂停写入。':''}请保持两台服务器运行。刷新或重新打开「公司与设置」可查看进度，无需重复提交。</p>
    </div>
    {error&&<p role="alert">{error}</p>}
    {step<2&&id&&<div className="bkp-actions"><button type="button" className="button" disabled={busy} onClick={cancel}>取消搬家</button></div>}
   </>:<>
    {failed&&<p role="alert">{message||'搬家未完成。'} 请核对新服务器后再试。</p>}
    <MoveForm key={[stage,id,domain,move.fingerprint,move.ip,move.username,move.port].join('|')}
     move={move} busy={busy} error={error} submit={submit} close={cancel}/>
   </>}
 </section>;
}
