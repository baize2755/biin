import {createContext,useContext,useEffect,useRef,useState,type FormEvent} from 'react';
import {createPortal} from 'react-dom';
import {Building2,ChevronRight,Search,ShieldCheck,X} from 'lucide-react';
export const CompanyAccess=createContext(false);

const scenarios={
 search:['工商基础查询','日常登记用 410 查看企业工商信息。只有简称或品牌时，先在本工作台免费查找。','410'],
 fuzzy:['企业模糊搜索','本地找不到时，可用简称、品牌等关键词查找候选企业。每页最多 5 家，翻页也可能收费。','886'],
 verify:['企业信息核验','签约、开票前使用 2001。由所选服务端核对企业全称和统一社会信用代码。','2001'],
 identity:['客户身份识别','仅在需要深入尽调时使用 2003 客户身份识别（KYC）。日常建档用 410 即可。','2003'],
 risk:['合作风险排查','选定合伙人、供应商或垫资前，使用 2006 排查企业经营和税务风险。','2006'],
 report:['综合调查报告','用 2006 的一次风险排查生成报告。与合作风险排查共用有效结果，缺项不另查。','2006']
} as const;
type Scene=keyof typeof scenarios;
// Keep partial names out of exact queries. Sending a keyword requires a separate 886 opt-in.
function fullNameHint(value:string){
 const name=value.trim();
 return /(?:公司|企业|事务所|工作室|合作社|研究院|分行|支行|商行|中心|经营部|有限公司[（(].+[)）])$/.test(name)?name:'';
}
type Company={
 name:string;creditCode?:string;status?:string;legalPerson?:string;address?:string;
 startDate?:string;registrationNo?:string;businessRegistrationNo?:string;
};
type Report={
 scene:Scene;source:string;asOf:string;companies:Company[];summary:string;
 insured?:string;taxRisk?:string;risks:string[];missing:string[];cached:boolean;
 pageIndex?:number;pageSize?:number;totalRecords?:number|null;hasNext?:boolean;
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
const validPage=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=1&&v<=2147483647;
function validReport(report:Report,scene:Scene,pageIndex:number){
 const text=(value:unknown)=>typeof value==='string';
 return report?.scene===scene&&[report.asOf,report.summary,report.source].every(text)&&
  (!report.insured||text(report.insured))&&(!report.taxRisk||text(report.taxRisk))&&
  [report.risks,report.missing].every(rows=>Array.isArray(rows)&&rows.every(text))&&
  Array.isArray(report.companies)&&report.companies.length<=100&&
  (scene!=='fuzzy'||(report.pageIndex===pageIndex&&validPage(report.pageSize)&&report.pageSize<=5&&
   report.companies.length<=report.pageSize&&typeof report.hasNext==='boolean'&&
   (report.totalRecords===null||report.totalRecords===0||validPage(report.totalRecords))))&&
  report.companies.every(c=>text(c?.name)&&[c.creditCode,c.address,c.legalPerson,c.status,
   c.startDate,c.registrationNo,c.businessRegistrationNo].every(v=>v===undefined||text(v)));
}
// Business registration and company registration numbers are display-only.
function candidate(c:Company):Company{
 const creditCode=!c.businessRegistrationNo&&/^[0-9A-HJ-NPQRTUWXY]{18}$/.test(c.creditCode||'')?c.creditCode:undefined;
 return {name:c.name,creditCode};
}
const errorText=(e:unknown)=>e instanceof Error&&e.message?e.message:'服务暂不可用，请检查工作台版本和权限。';
type LookupProps={
 scene:Scene;keyword?:string;creditCode?:string;label?:string;
 onPick?:(company:Company)=>void;localNames?:string[];
 localBrands?:{brand:string;company:string}[];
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

function CompanyDialog({scene:initial,keyword='',creditCode='',localNames=[],localBrands=[],close,onPick}:LookupProps&{close:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),lock=useRef(false);
 const [scene,setScene]=useState(initial),[name,setName]=useState(()=>fullNameHint(keyword)),[code,setCode]=useState(creditCode);
 const [filter,setFilter]=useState(()=>fullNameHint(keyword)?'':keyword);
 const [status,setStatus]=useState<Service>(),[error,fail]=useState(''),[pending,setPending]=useState(false);
 const [confirmed,confirmQuery]=useState(false),[result,setResult]=useState<Report>();
 const [requestedPage,requestPage]=useState<number>();
 const fuzzy=scene==='fuzzy';
 const query=(fuzzy?filter:name).trim();
 useEffect(()=>{
  const node=dialog.current!;
  node.showModal();
  let active=true;
  providers({action:'status'}).then(s=>{if(active)setStatus(s.qcc)}).catch(e=>{if(active)fail(errorText(e))});
  return()=>{active=false;node.close()};
 },[]);
 function invalidate(){confirmQuery(false);setResult(undefined);requestPage(undefined);if(status)fail('')}
 function select(c:Company){
  invalidate();setName(c.name);setCode(c.creditCode||'');setScene('verify');
 }
 function run(e:FormEvent){
  e.preventDefault();e.stopPropagation();
  if(confirmed)void queryPage(1);
 }
 async function queryPage(pageIndex:number){
  if(lock.current||!status||query.length<2||query.length>160||!validPage(pageIndex))return;
  lock.current=true;setPending(true);invalidate();
  try{
   const report:Report=await window.filmledger.opc('/company',{
    scene,keyword:query,expectedSource:status.source,...(fuzzy?{pageIndex}:scene==='search'?{}:{companyName:query}),
    ...(scene==='verify'?{creditCode:code.trim().toUpperCase()}:{}),confirmed:true
   });
   if(!validReport(report,scene,pageIndex))throw Error('未能读取查询结果，请先核对调用记录。');
   setResult(report);
  }catch(err){fail(errorText(err))}
  finally{lock.current=false;setPending(false)}
 }
 const match=filter.trim().toLowerCase();
 const local=match?Array.from(new Set([
  ...localNames.filter(n=>n?.toLowerCase().includes(match)),
  ...localBrands.filter(b=>b.brand.toLowerCase().includes(match)).map(b=>b.company)
 ])).filter(Boolean).slice(0,5):[];
 const apiCode=scenarios[scene][2];
 const configured=status?.source==='hub'||status?.configured;
 const page=result?.pageIndex??1;
 const via=status?.source==='hub'?'通过柏应中台':'使用工作台自有凭据';
 return <dialog ref={dialog} className="qcc-dialog" data-biin-panel="company-query" aria-label="企业查询" onCancel={e=>{e.stopPropagation();e.preventDefault();if(!lock.current)close()}}>
  <header><h2>企业查询</h2><button type="button" disabled={pending} onClick={close} aria-label="关闭企业查询"><X size={20}/></button></header>
  {(scene==='search'||fuzzy)&&<section className="qcc-local">
   <label>{fuzzy?'企业搜索词':'本地查找 · 免费'}<input type="search" maxLength={160} autoComplete="off" placeholder="输入简称、品牌或企业名称" value={filter} disabled={pending}
    onChange={e=>{invalidate();setFilter(e.target.value);setName('');setCode('')}}/></label>
   {local.map(n=><button type="button" key={n} disabled={pending} onClick={()=>{
    if(onPick){onPick({name:n});close()}else{invalidate();setName(n);setFilter('');setCode('');setScene('search')}
   }}>{n}</button>)}
   <small>{local.length?onPick?'选择已有企业可直接带入草稿，无须外查。':'选择本地记录可填入企业全称，不发起外查。':match?'本地未匹配。':'输入时免费匹配本地资料，确认查询后才会发送给企查查。'}</small>
   {!fuzzy&&match.length>=2&&<button type="button" disabled={pending} onClick={()=>{invalidate();setScene('fuzzy')}}>改用企业模糊搜索 · 886</button>}
  </section>}
  <form onSubmit={run} autoComplete="off">
   <fieldset disabled={pending}>
    <label>查询用途<select value={scene} onChange={e=>{invalidate();setScene(e.target.value as Scene)}}>
     {Object.entries(scenarios).map(([id,[title,,number]])=><option key={id} value={id}>{number} · {title}</option>)}
    </select></label>
    <p>{scenarios[scene][1]}</p>
    {!fuzzy&&<label>企业全称<input value={name} required maxLength={160} minLength={2} onChange={e=>{invalidate();setName(e.target.value);setFilter('');if(scene!=='verify')setCode('')}} placeholder="按营业执照填写，请勿输入品牌或简称"/></label>}
    {scene==='verify'&&<label>统一社会信用代码<input required maxLength={18} pattern="[0-9A-HJ-NPQRTUWXY]{18}" value={code} placeholder="18 位字母和数字" onChange={e=>{invalidate();setCode(e.target.value.trim().toUpperCase())}}/></label>}
    {status&&configured?<div className="qcc-confirm">
     <label><input type="checkbox" checked={confirmed} onChange={e=>confirmQuery(e.target.checked)}/>
      <span>{fuzzy?'同意'+via+'向企查查 886 提交搜索词，查询第 1 页':'已核对企业全称，同意'+via+'调用企查查 '+apiCode}{scene==='verify'&&'，由'+(status.source==='hub'?'中台':'本工作台')+'核对信用代码'}，本次查询可能收费。</span>
     </label>
     <small>优先复用 24 小时内的有效结果，最多调用一次。价格以当前账号的企查查套餐为准。</small>
    </div>:status?<p>请在「公司与设置 → 企业核验与服务来源」配置企查查或选择中台授权。</p>:!error&&<p>正在读取服务来源…</p>}
    <button type="submit" className="qcc-query" disabled={!confirmed||!configured||query.length<2||query.length>160}><Search size={16}/>{pending?'正在查询…':'查询企查查 · '+apiCode}</button>
   </fieldset>
  </form>
  {error&&<p role="alert">{error}</p>}
  {result&&<QueryResult result={result} onPick={onPick?c=>{onPick(c);close()}:undefined} select={select}/>}
  {fuzzy&&result&&(page>1||result.hasNext)&&<nav className="qcc-pages" aria-label="企业搜索翻页">
   {requestedPage?<div className="qcc-confirm">
    <p>{via}查询「{query}」第 {requestedPage} 页，企查查 886 可能另行收费。价格以当前套餐为准。</p>
    <button type="button" className="qcc-query" onClick={()=>void queryPage(requestedPage)}>确认查询第 {requestedPage} 页</button>
    <button type="button" onClick={()=>requestPage(undefined)}>取消翻页</button>
   </div>:<>
    {page>1&&<button type="button" onClick={()=>{confirmQuery(false);requestPage(page-1)}}>上一页</button>}
    {result.hasNext&&page<2147483647&&<button type="button" onClick={()=>{confirmQuery(false);requestPage(page+1)}}>下一页</button>}
   </>}
  </nav>}
 </dialog>;
}

function QueryResult({result:r,onPick,select}:{result:Report;onPick?:LookupProps['onPick'];select:(c:Company)=>void}){
 const heading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{heading.current?.focus();heading.current?.scrollIntoView({block:'start'})},[]);
 const when=Number.isFinite(Date.parse(r.asOf))?new Date(r.asOf).toLocaleString('zh-CN'):'时间未提供';
 const report=r.scene==='risk'||r.scene==='report';
 return <section className="qcc-result" aria-live="polite">
  <h3 ref={heading} tabIndex={-1}>{scenarios[r.scene][2]} · {scenarios[r.scene][0]}{r.scene==='report'?'':'结果'}</h3>
  <small>{r.source||'企查查'} · {when} · {r.cached?'复用已有结果':'本次查询'}</small>
  {r.scene==='fuzzy'&&<strong>第 {r.pageIndex} 页 · {r.totalRecords===null?'总数未提供':'共 '+r.totalRecords+' 家'}</strong>}
  {r.totalRecords===null&&r.hasNext&&<small>可以尝试查询下一页，可能没有更多结果。</small>}
  {r.summary&&<p>{r.summary}</p>}
  {!r.companies.length&&!r.summary&&<p>未返回匹配企业，请核对名称和已购接口。</p>}
  {r.companies.map((c,i)=><article key={i}>
   <strong>{c.name}</strong>
   <p>{[c.status,c.legalPerson&&'法定代表人 '+c.legalPerson,c.startDate&&'成立于 '+c.startDate].filter(Boolean).join(' · ')}</p>
   {candidate(c).creditCode&&<p>统一社会信用代码 {c.creditCode}</p>}
   {c.registrationNo&&<p>注册号 {c.registrationNo}</p>}
   {c.businessRegistrationNo&&<p>商业登记号 {c.businessRegistrationNo}（仅供参考）</p>}
   {c.address&&<p>{c.address}</p>}
   <div className="qcc-actions">
    {onPick&&c.name&&['search','fuzzy','identity'].includes(r.scene)&&<button type="button" onClick={()=>onPick(candidate(c))}>带入草稿</button>}
    {['search','fuzzy'].includes(r.scene)&&<button type="button" onClick={()=>select(candidate(c))}>填写核验资料 · 2001</button>}
   </div>
  </article>)}
  {!['search','fuzzy'].includes(r.scene)&&<dl>
   <dt>参保人数</dt><dd>{r.insured||'未提供'}</dd>
   {(report||r.taxRisk&&r.taxRisk!=='未提供')&&<><dt>税务风险</dt><dd>{r.taxRisk||'未提供'}</dd></>}
  </dl>}
  {r.risks?.length>0?<ul>{r.risks.map((v,i)=><li key={i}>{v}</li>)}</ul>:report&&<p>暂无可展示的风险明细。</p>}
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
        '我有权查询相关企业，同意已确认的搜索词、企业名称及核验所需的信用代码由柏应中台处理。':
       '确认切换到本工作台的自有凭据。若尚未配置，请在切换后补充。'}调用失败时不会自动切换来源。</span>
     </label>
     <div className="wa33-actions"><button type="button" className="button primary" disabled={!consent||busy} onClick={()=>change({action:'source',...pendingSource,confirmed:true},services[id]+'已切换到'+sourceNames[pendingSource.source]+'。')}>确认切换{services[id]}</button>
      <button type="button" className="button" disabled={busy} onClick={()=>setPendingSource(undefined)}>取消</button></div>
    </div>}
    {grants&&<p>{limit?'中台今日已用 '+used+' / '+limit+' 次':'中台未授权'}{id==='qcc'&&!!limit&&' · '+grants.scenes.map(v=>scenarios[v][2]+' '+scenarios[v][0]).join('、')}</p>}
    {id==='qcc'?<>
     {!edit?<div className="wa33-actions">
      <button type="button" className="button" disabled={busy||!!pendingSource} onClick={()=>setEdit(true)}>{s.configured?'更换':'配置'}自有企查查</button>
      {s.configured&&<button type="button" className="button" disabled={busy} onClick={()=>{if(window.confirm('清除本工作台的企查查凭据？'))void change({action:'clear'},'已清除工作台自有企查查凭据。')}}>清除凭据</button>}
     </div>:<form className="qcc-credentials" onSubmit={save} autoComplete="off">
      {['key','secret'].map(k=><label key={k}>{k==='key'?'企查查 API Key':'企查查 Secret'}<input name={k} type="password" autoComplete="new-password" spellCheck={false} required maxLength={512} disabled={busy}/></label>)}
      <div className="wa33-actions"><button className="button primary" disabled={busy} type="submit">保存凭据</button><button className="button" type="button" disabled={busy} onClick={()=>setEdit(false)}>取消</button></div>
     </form>}
     <small>先免费查找本地资料。只有简称或品牌时可选 886 模糊搜索，按页确认。日常建档优先 410，签约核验用 2001，深入尽调用 2003，风险排查与报告共用 2006。单价以自己的企查查套餐为准。</small>
    </>:<small>自有密钥在上方「豆包助手」配置。工作台自动识别和项目预算共用这里的来源。</small>}
   </section>;
  })}
  {busy&&<small>处理中…</small>}
  {message&&<p role="status">{message}</p>}{error&&<p role="alert">{error}</p>}
  <small>使用中台时，必要数据会经过柏应。密钥由各自服务端保管。授权到期或额度不足时，需手动切换来源。</small>
 </div>;
}
