import {createContext,useContext,useEffect,useRef,useState,type FormEvent} from 'react';
import {createPortal} from 'react-dom';
import {Building2,ChevronRight,Search,ShieldCheck,X} from 'lucide-react';
export const CompanyAccess=createContext(false);

const scenarios={
 search:['企业模糊搜索','只有简称或品牌时，先找候选企业，核对全称后再建档。'],
 identity:['客户身份识别','初次接洽或线索转商机时，确认客户主体和登记状态。'],
 verify:['企业信息核验','签约或开票前，核对企业全称与统一社会信用代码。'],
 risk:['合作风险排查','选择供应商、合伙人或垫付资金前，按需检查风险线索。'],
 report:['综合调查报告','重大合作前查询风险，报告复用已查工商资料。未提供的参保、税务信息会明确标注。']
} as const;
type Scene=keyof typeof scenarios;
type Company={name:string;creditCode?:string;status?:string;legalPerson?:string;address?:string};
type Report={
 scene:Scene;source:string;asOf:string;companies:Company[];summary:string;
 insured?:string;taxRisk?:string;risks:string[];missing:string[];cached:boolean;
};
type Source='hub'|'local';
type Provider='qcc'|'doubao';
type Service={configured:boolean;source:Source};
type Status={
 qcc:Service;doubao:Service;
 grants?:{qcc:number;doubao:number;usedQcc:number;usedDoubao:number;scenes:Scene[]};
};
const services:Record<Provider,string>={qcc:'企查查',doubao:'豆包'};
const sourceNames={hub:'柏应中台',local:'工作台自有'};
async function providers(body:Record<string,unknown>):Promise<Status>{
 const s:Status=await window.filmledger.opc('/providers',body);
 const options=[s?.qcc,s?.doubao],g=s?.grants;
 if(options.some(v=>!v||!['local','hub'].includes(v.source)||typeof v.configured!=='boolean')||
   (g&&(![g.qcc,g.doubao,g.usedQcc,g.usedDoubao].every(v=>Number.isInteger(v)&&v>=0)||
     !Array.isArray(g.scenes)||!g.scenes.every(scene=>typeof scene==='string'&&Object.hasOwn(scenarios,scene)))))
   throw Error('服务配置格式无效，请核对工作台和中台版本。');
 return s;
}
function validReport(report:Report,scene:Scene){
 const text=(value:unknown)=>typeof value==='string';
 return report?.scene===scene&&[report.asOf,report.summary,report.source].every(text)&&
  (!report.insured||text(report.insured))&&(!report.taxRisk||text(report.taxRisk))&&
  [report.risks,report.missing].every(rows=>Array.isArray(rows)&&rows.every(text))&&
  Array.isArray(report.companies)&&report.companies.length<=100&&report.companies.every(c=>
    text(c?.name)&&[c.creditCode,c.address,c.legalPerson,c.status].every(v=>v===undefined||text(v)));
}
const errorText=(e:unknown)=>e instanceof Error&&e.message?e.message:'服务暂不可用，请检查工作台版本和权限。';
type LookupProps={
 scene:Scene;keyword?:string;creditCode?:string;label?:string;
 onPick?:(company:Company)=>void;localNames?:string[];
};

// Approval is scoped to a single query. A selection only fills the draft.
export function CompanyLookup(props:LookupProps){
 const allowed=useContext(CompanyAccess);
 const [open,setOpen]=useState(false);
 if(!allowed||!window.filmledger?.opc)return null;
 return <>
  <button type="button" className="qcc-trigger" data-biin-open="company-query" onClick={()=>setOpen(true)}>
   <Building2 size={15}/>{props.label||scenarios[props.scene][0]}
  </button>
  {open&&createPortal(<CompanyDialog {...props} close={()=>setOpen(false)}/>,document.body)}
 </>;
}

function CompanyDialog({scene:initial,keyword='',creditCode='',localNames=[],close,onPick}:LookupProps&{close:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),lock=useRef(false);
 const [scene,setScene]=useState(initial),[name,setName]=useState(keyword),[code,setCode]=useState(creditCode);
 const [status,setStatus]=useState<Service>(),[error,fail]=useState(''),[pending,setPending]=useState(false);
 const [confirmed,confirmQuery]=useState(false),[result,setResult]=useState<Report>();
 useEffect(()=>{
  const node=dialog.current!;
  node.showModal();
  let active=true;
  providers({action:'status'}).then(s=>{if(active)setStatus(s.qcc)}).catch(e=>{if(active)fail(errorText(e))});
  return()=>{active=false;node.close()};
 },[]);
 function invalidate(){confirmQuery(false);setResult(undefined);if(status)fail('')}
 function select(c:Company){
  invalidate();setName(c.name);setCode(c.creditCode||'');setScene(c.creditCode?'verify':'identity');
 }
 async function run(e:FormEvent){
  e.preventDefault();e.stopPropagation();
  const query=name.trim();
  if(lock.current||!confirmed||!status||!query)return;
  lock.current=true;setPending(true);fail('');setResult(undefined);confirmQuery(false);
  try{
   const report:Report=await window.filmledger.opc('/company',{
    scene,keyword:query,expectedSource:status.source,...(scene!=='search'?{companyName:query}:{}),
    ...(scene==='verify'?{creditCode:code.trim().toUpperCase()}:{}),confirmed:true
   });
   if(!validReport(report,scene))throw Error('未能读取查询结果，请先核对调用记录。');
   setResult(report);
  }catch(err){fail(errorText(err))}
  finally{lock.current=false;setPending(false)}
 }
 const local=scene==='search'&&name.trim()?Array.from(new Set(localNames.filter(n=>n?.includes(name.trim())))).slice(0,5):[];
 const configured=status?.source==='hub'||status?.configured;
 return <dialog ref={dialog} className="qcc-dialog" data-biin-panel="company-query" aria-label="企业查询" onCancel={e=>{e.stopPropagation();e.preventDefault();if(!lock.current)close()}}>
  <header><h2>企业查询</h2><button type="button" disabled={pending} onClick={close} aria-label="关闭企业查询"><X size={20}/></button></header>
  <form onSubmit={run} autoComplete="off">
   <fieldset disabled={pending}>
    <label>查询用途<select value={scene} onChange={e=>{invalidate();setScene(e.target.value as Scene)}}>
     {Object.entries(scenarios).map(([id,[title]])=><option key={id} value={id}>{title}</option>)}
    </select></label>
    <p>{scenarios[scene][1]}</p>
    <label>{scene==='search'?'企业关键词':'企业全称'}<input value={name} required maxLength={160} minLength={2} onChange={e=>{invalidate();setName(e.target.value);if(scene!=='verify')setCode('')}} placeholder="仅填写企业名称，请勿输入个人信息"/></label>
    {local.length>0&&<section className="qcc-local"><small>本工作台已有记录 · 选择无需外查</small>{local.map(n=>
     <button type="button" key={n} onClick={()=>{if(onPick){onPick({name:n});close()}else select({name:n})}}>{n}</button>
    )}</section>}
    {scene==='verify'&&<label>统一社会信用代码<input required maxLength={18} pattern="[0-9A-HJ-NPQRTUWXY]{18}" value={code} placeholder="18 位字母和数字" onChange={e=>{invalidate();setCode(e.target.value.trim().toUpperCase())}}/></label>}
    {status&&configured?<div className="qcc-confirm">
     <label><input type="checkbox" checked={confirmed} onChange={e=>confirmQuery(e.target.checked)}/>
      <span>同意{status.source==='hub'?'通过柏应中台':'使用工作台自有凭据'}向企查查提交企业名称{scene==='verify'&&'，由'+(status.source==='hub'?'中台':'本工作台')+'核对信用代码'}，本次查询可能收费。</span>
     </label>
     <small>相同条件优先复用 24 小时内的结果。实际费用以企查查套餐为准。</small>
    </div>:status?<p>请在「公司与设置 → 企业核验与服务来源」配置企查查或选择中台授权。</p>:!error&&<p>正在读取服务来源…</p>}
    <button type="submit" className="qcc-query" disabled={!confirmed||!configured||name.trim().length<2}><Search size={16}/>{pending?'正在查询…':'查询企查查'}</button>
   </fieldset>
  </form>
  {error&&<p role="alert">{error}</p>}
  {result&&<QueryResult result={result} onPick={onPick?c=>{onPick(c);close()}:undefined} select={select}/>}
 </dialog>;
}

function QueryResult({result:r,onPick,select}:{result:Report;onPick?:LookupProps['onPick'];select:(c:Company)=>void}){
 const heading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{heading.current?.focus();heading.current?.scrollIntoView({block:'start'})},[]);
 const when=Number.isFinite(Date.parse(r.asOf))?new Date(r.asOf).toLocaleString('zh-CN'):'时间未提供';
 const report=r.scene==='risk'||r.scene==='report';
 return <section className="qcc-result" aria-live="polite">
  <h3 ref={heading} tabIndex={-1}>{scenarios[r.scene][0]}{r.scene==='report'?'':'结果'}</h3>
  <small>{r.source||'企查查'} · {when} · {r.cached?'复用已有结果':'本次查询'}</small>
  {r.summary&&<p>{r.summary}</p>}
  {!r.companies.length&&!r.summary&&<p>未返回匹配企业，请核对名称和已购接口。</p>}
  {r.companies.map((c,i)=><article key={i}>
   <strong>{c.name}</strong>
   <p>{[c.status,c.legalPerson&&'法定代表人 '+c.legalPerson,c.creditCode].filter(Boolean).join(' · ')}</p>
   {c.address&&<p>{c.address}</p>}
   {r.scene==='search'&&<button type="button" onClick={()=>select(c)}>用该企业继续核验</button>}
   {onPick&&c.name&&['search','identity'].includes(r.scene)&&<button type="button" onClick={()=>onPick(c)}>带入草稿</button>}
  </article>)}
  {report&&<>
   <dl><dt>参保人数</dt><dd>{r.insured??'未提供'}</dd><dt>税务风险</dt><dd>{r.taxRisk||'未提供'}</dd></dl>
   {r.risks?.length>0?<ul>{r.risks.map((v,i)=><li key={i}>{v}</li>)}</ul>:<p>暂无可展示的风险明细。</p>}
  </>}
  {r.missing?.length>0&&<p>本次未提供 {r.missing.join('、')}</p>}
  <small>未返回的信息仍需核实。查询结果只作参考，签约或付款前请复核主体和原始凭据。</small>
 </section>;
}

export default function CompanyServices({localNames=[]}:{localNames?:string[]}){
 const [open,setOpen]=useState(false);
 const allowed=useContext(CompanyAccess);
 if(!allowed)return null;
 return <details className="w31-entry company-services" id="company-services" onToggle={e=>setOpen(e.currentTarget.open)}>
  <summary><span><ShieldCheck size={17}/>企业核验与服务来源</span><small>企查查 · 豆包 · 中台授权</small><ChevronRight size={16}/></summary>
  {open&&<ServiceEditor localNames={localNames}/>}
 </details>;
}

function ServiceEditor({localNames}:{localNames:string[]}){
 const [status,setStatus]=useState<Status>(),[busy,setBusy]=useState(true),[edit,setEdit]=useState(false);
 const [pendingSource,setPendingSource]=useState<{provider:Provider;source:Source}>(),[consent,setConsent]=useState(false);
 const [message,say]=useState(''),[error,fail]=useState('');
 const lock=useRef(false);
 useEffect(()=>{
  let active=true;
  const refresh=()=>providers({action:'status'}).then(s=>{if(active&&!lock.current)setStatus(s)}).catch(e=>{if(active)fail(errorText(e))}).finally(()=>{if(active&&!lock.current)setBusy(false)});
  void refresh();
  window.addEventListener('biin-doubao-local',refresh);
  return()=>{active=false;window.removeEventListener('biin-doubao-local',refresh)};
 },[]);
 async function change(body:Record<string,unknown>,message:string){
  if(busy||lock.current)return;
  lock.current=true;setBusy(true);fail('');say('');
  try{
   const state=await providers(body);
   setStatus(state);setEdit(false);say(message);
   if(body.action==='source'){
    setPendingSource(undefined);setConsent(false);
    if(body.provider==='doubao')window.dispatchEvent(new Event('biin-doubao-source'));
   }
  }catch(e){fail(body.action==='save'?'保存失败，请核对凭据、工作台版本和权限。':errorText(e))}
  finally{lock.current=false;setBusy(false)}
 }
 function source(provider:Provider,next:Source){
  setConsent(false);say('');fail('');
  setPendingSource(status?.[provider].source===next?undefined:{provider,source:next});
 }
 function save(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  const f=e.currentTarget,data=new FormData(f);
  const key=String(data.get('key')).trim(),secret=String(data.get('secret')).trim();
  f.reset();
  if(!key||!secret){fail('请输入企查查的 Key 和 Secret。');return}
  void change({action:'save',key,secret},'企查查凭据已保存，尚未发起付费查询。');
 }
 const grants=status?.grants;
 return <div className="wa33-body" aria-busy={busy}>
  <div className="wa33-header"><CompanyLookup scene="search" label="查询企业" localNames={localNames}/>
   <button type="button" className="button" disabled={busy||edit} onClick={()=>change({action:'grants'},'已读取当前工作室的中台授权。')}>查看中台授权</button></div>
  {status&&(Object.keys(services) as Provider[]).map(id=>{
   const s=status[id],limit=grants?.[id],used=id==='qcc'?grants?.usedQcc:grants?.usedDoubao;
   return <section key={id} className="wa33-panel qcc-service">
    <div className="wa33-header"><h3>{services[id]}</h3><span className="wa33-label">当前用{sourceNames[s.source]} · 自有凭据{s.configured?'已保存':'未配置'}</span></div>
    <label>使用来源
     <select aria-label={services[id]+'使用来源'} disabled={busy||edit} value={pendingSource?.provider===id?pendingSource.source:s.source} onChange={e=>source(id,e.target.value as Source)}>
      <option value="local">工作台自有</option><option value="hub">柏应中台授权</option>
     </select>
    </label>
    {pendingSource?.provider===id&&<div className="qcc-change">
     <label className="qcc-consent"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>
      <span>{pendingSource.source==='hub'?
       id==='doubao'?'我有权共享这些资料，同意豆包助手和项目预算经柏应中台调用。后台自动识别可能不会逐次询问，材料中的文字、图片、合同、票据等也会经过中台发送给豆包。':
        '我有权查询相关企业，同意企业名称及核验所需的信用代码由柏应中台处理。':
       '确认切换到本工作台的自有凭据。若尚未配置，请在切换后补充。'}调用失败时不会自动切换来源。</span>
     </label>
     <div className="wa33-actions"><button type="button" className="button primary" disabled={!consent||busy} onClick={()=>change({action:'source',...pendingSource,confirmed:true},services[id]+'已切换到'+sourceNames[pendingSource.source]+'。')}>确认切换{services[id]}</button>
      <button type="button" className="button" disabled={busy} onClick={()=>setPendingSource(undefined)}>取消</button></div>
    </div>}
    {grants&&<p>{limit?'中台今日已用 '+used+' / '+limit+' 次':'中台未授权'}{id==='qcc'&&!!limit&&' · '+grants.scenes.map(v=>scenarios[v]?.[0]||v).join('、')}</p>}
    {id==='qcc'?<>
     {!edit?<div className="wa33-actions">
      <button type="button" className="button" disabled={busy||!!pendingSource} onClick={()=>setEdit(true)}>{s.configured?'更换':'配置'}自有企查查</button>
      {s.configured&&<button type="button" className="button" disabled={busy} onClick={()=>{if(window.confirm('清除本工作台的企查查凭据？'))void change({action:'clear'},'已清除工作台自有企查查凭据。')}}>清除凭据</button>}
     </div>:<form className="qcc-credentials" onSubmit={save} autoComplete="off">
      {['key','secret'].map(k=><label key={k}>{k==='key'?'企查查 API Key':'企查查 Secret'}<input name={k} type="password" autoComplete="new-password" spellCheck={false} required maxLength={512} disabled={busy}/></label>)}
      <div className="wa33-actions"><button className="button primary" disabled={busy} type="submit">保存凭据</button><button className="button" type="button" disabled={busy} onClick={()=>setEdit(false)}>取消</button></div>
     </form>}
     <small>查询按实际套餐收费。先查本工作台已有资料，确有需要再发起对应查询。</small>
    </>:<small>自有密钥在上方「豆包助手」配置。工作台自动识别和项目预算共用这里的来源。</small>}
   </section>;
  })}
  {busy&&<small>处理中…</small>}
  {message&&<p role="status">{message}</p>}{error&&<p role="alert">{error}</p>}
  <small>使用中台时，必要数据会经过柏应。密钥由各自服务端保管。授权到期或额度不足时，需手动切换来源。</small>
 </div>;
}
