import {cloneElement,createContext,useContext,useEffect,useId,useRef,useState,type FormEvent,type ReactElement,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {SearchCheck,ChevronRight,Search,ShieldCheck,X} from 'lucide-react';
import {CreateCompanyReport,EvidenceSections,QueryAge,ReportHistory,validExtras,dateText,type ReportExtras} from './CompanyReports';
import ServiceBilling,{type ServiceRates} from './ServiceBilling';
export const CompanyAccess=createContext(false);

const scenarios={
 search:['工商基础查询','用企业全称查登记状态、法定代表人和注册地址。'],
 fuzzy:['企业模糊搜索','只有简称或品牌时，可查找候选企业。每页最多 5 家。'],
 verify:['企业信息核验','签约或开票前，核对企业全称和统一社会信用代码。'],
 identity:['客户身份识别','深入了解重要客户的登记信息、股东和实际控制人。'],
 risk:['合作风险排查','选择伙伴、供应商或垫资前，了解经营和税务风险。'],
 report:['综合调查报告','汇总风险、参保和税务信息。与风险排查共用查询结果。']
} as const;
type Scene=keyof typeof scenarios;
const billedScenes=['search','fuzzy','verify','identity','risk'] as const;
type Prices=Partial<Record<Source,Partial<Record<typeof billedScenes[number],number>>>>;
function priceText(status:Service,scene:Scene){
 const tariff=status.source==='hub'&&status.billing;
 if(tariff){
  const points=tariff.rates[scene==='report'?'risk':scene];
  if(points==null)return '此项未获授权或定价已暂停，请联系运营方核对「服务与计费」。';
  if(tariff.free)return '本工作室使用中台服务免扣点';
  if(!tariff.enabled)return '计费服务已暂停，请联系中台运营方。';
  return points+' 点 / '+(scene==='fuzzy'?'页':'次')+' · '+(tariff.accepted?'可用 '+tariff.balance+' 点':'请主账号在「服务点与订单」确认单价');
 }
 const price=status.prices?.[status.source]?.[scene==='report'?'risk':scene];
 const unit=scene==='fuzzy'?'页':'次';
 return typeof price==='number'&&Number.isFinite(price)&&price>=0?
  '参考价 ¥'+price.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:4})+' / '+unit+' · 以实际套餐为准':
  '按'+unit+'计费 · 暂未填写参考价，以企查查套餐为准';
}
// Keep partial names out of exact queries. Sending a keyword requires a separate 886 opt-in.
function fullNameHint(value:string){
 const name=value.trim();
 return /(?:公司|企业|事务所|工作室|合作社|研究院|分行|支行|商行|中心|经营部|有限公司[（(].+[)）])$/.test(name)?name:'';
}
type Company={
 name:string;creditCode?:string;status?:string;legalPerson?:string;address?:string;
 startDate?:string;registrationNo?:string;businessRegistrationNo?:string;
};
type Report=ReportExtras&{
 scene:Scene;source:string;asOf:string;companies:Company[];summary:string;
 insured?:string;taxRisk?:string;risks:string[];missing:string[];cached:boolean;
 pageIndex?:number;pageSize?:number;totalRecords?:number|null;hasNext?:boolean;
};
type Source='hub'|'local';
type Provider='qcc'|'doubao';
type Service={billing?:{enabled:boolean;free:boolean;accepted:boolean;balance:number;rates:ServiceRates};configured:boolean;source:Source;prices?:Prices;problem?:string};
type Status={
 qcc:Service;doubao:Service;notice?:string;billing?:Service['billing'];
 recovery?:{origin:string;code:string;revision:string;providers:Provider[]};
 grants?:{qcc:number;doubao:number;usedQcc:number;usedDoubao:number;scenes:Scene[];readiness?:Partial<Record<Provider,string>>};
};
const services:Record<Provider,string>={qcc:'企查查',doubao:'豆包'};
const sourceNames={hub:'柏应中台',local:'工作台自有'};
function aiCharge(billing:NonNullable<Service['billing']>){
 const n=billing.rates.doubao;
 if(n==null)return '豆包暂未开放';
 if(billing.free)return '本工作室免扣点';
 if(n===0)return '豆包免费使用，受每日授权额度限制';
 if(!billing.enabled)return '豆包计费服务已暂停';
 return '豆包每次成功调用扣 '+n+' 点，自动识别可能多次调用';
}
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
 return report?.scene===scene&&validExtras(report)&&[report.asOf,report.summary,report.source].every(text)&&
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
 scene:Scene;keyword?:string;creditCode?:string;label?:string;preferred?:string;
 onPick?:(company:Company)=>void;localNames?:string[];
 localBrands?:{brand:string;company:string}[];
};

// Keep the trigger outside the input label so it cannot activate a form control.
export function CompanyField({caption,className='field',children,hint,lookup}:{
 caption:ReactNode;className?:string;children:ReactElement<{id?:string}>;hint?:ReactNode;lookup?:LookupProps;
}){
 const id=useId();
 return <div className={className}>
  <span><label htmlFor={id}>{caption}</label></span>
  <div className="qcc-control">
   {cloneElement(children,{id})}
   {lookup&&<CompanyLookup {...lookup} iconOnly/>}
  </div>
  {hint&&<small className="field-tip">{hint}</small>}
 </div>;
}

// Approval is scoped to a single query. A selection only fills the draft.
export function CompanyLookup({iconOnly=false,...props}:LookupProps&{iconOnly?:boolean}){
 const allowed=useContext(CompanyAccess);
 const [open,setOpen]=useState(false);
 if(!allowed||!window.filmledger?.opc)return null;
 const label=props.label||'核查企业';
 return <>
  <button type="button" className="qcc-trigger" aria-label={label} title={label} aria-haspopup="dialog"
   data-biin-open="company-query" onClick={()=>setOpen(true)}>
   <SearchCheck size={iconOnly?18:16} aria-hidden="true"/>{!iconOnly&&label}
  </button>
  {open&&createPortal(<CompanyDialog {...props} close={()=>setOpen(false)}/>,document.body)}
 </>;
}

export function ContactReports({id,name}:{id:string;name:string}){
 const allowed=useContext(CompanyAccess);
 const [query,open]=useState(false);
 if(!allowed||!window.filmledger?.opc||!id||!name)return null;
 return <>
  <ReportHistory contactId={id} name={name} query={()=>open(true)}/>
  {query&&createPortal(<CompanyDialog scene="report" keyword={name} preferred={id} close={()=>open(false)}/>,document.body)}
 </>;
}

function CompanyDialog({scene:initial,keyword='',creditCode='',localNames=[],localBrands=[],close,onPick,preferred}:LookupProps&{close:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),lock=useRef(false);
 const [scene,setScene]=useState(initial),[name,setName]=useState(()=>initial==='report'?keyword.trim():fullNameHint(keyword)),[code,setCode]=useState(creditCode);
 const [filter,setFilter]=useState(()=>fullNameHint(keyword)?'':keyword);
 const [aiViaHub,setAiViaHub]=useState(false);
 const [status,setStatus]=useState<Service>(),[error,fail]=useState(''),[pending,setPending]=useState(false);
 const [confirmed,confirmQuery]=useState(false),[result,setResult]=useState<Report>();
 const [requestedPage,requestPage]=useState<number>();
 const fuzzy=scene==='fuzzy';
 const query=(fuzzy?filter:name).trim();
 useEffect(()=>{
  const node=dialog.current!;
  node.showModal();
  let active=true;
  providers({action:'status'}).then(s=>{if(active){setStatus({...s.qcc,billing:s.billing});setAiViaHub(s.doubao.source==='hub')}}).catch(e=>{if(active)fail(errorText(e))});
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
 const tariff=status?.source==='hub'?status.billing:undefined;
 const closed=!!tariff&&tariff.rates[scene==='report'?'risk':scene]==null;
 const configured=status?.source==='hub'?!status.problem&&!closed:status?.configured;
 const page=result?.pageIndex??1;
 const via=status?.source==='hub'?'通过柏应中台':'使用工作台自有凭据';
 return <dialog ref={dialog} className="qcc-dialog" data-biin-panel="company-query" aria-label="企业查询" onCancel={e=>{e.stopPropagation();e.preventDefault();if(!lock.current)close()}}>
  <header><h2>企业查询</h2><button type="button" disabled={pending} onClick={close} aria-label="关闭企业查询"><X size={20}/></button></header>
  <div className="qcc-purpose">
   <label>查询用途<select value={scene} disabled={pending} onChange={e=>{
    invalidate();
    if(e.target.value==='fuzzy'&&!filter)setFilter(name);
    setScene(e.target.value as Scene);
   }}>
    {Object.entries(scenarios).map(([id,[title]])=><option key={id} value={id}>{title}</option>)}
   </select></label>
   <p>{scenarios[scene][1]}</p>
   <small aria-live="polite" className="qcc-price">{status&&priceText(status,scene)}</small>
  </div>
  {(scene==='search'||fuzzy)&&<section className="qcc-local">
   <label>{fuzzy?'企业搜索词':'本地查找 · 免费'}<input type="search" maxLength={160} autoComplete="off" placeholder="输入简称、品牌或企业名称" value={filter} disabled={pending}
    onChange={e=>{invalidate();setFilter(e.target.value);setName('');setCode('')}}/></label>
   {local.map(n=><button type="button" key={n} disabled={pending} onClick={()=>{
    if(onPick){onPick({name:n});close()}else{invalidate();setName(n);setFilter('');setCode('');setScene('search')}
   }}>{n}</button>)}
   <small>{local.length?onPick?'选择已有企业可直接带入草稿，无须外查。':'选择本地记录可填入企业全称，不发起外查。':match?'本地未匹配。':'输入时免费匹配本地资料，确认查询后才会发送给企查查。'}</small>
   {!fuzzy&&match.length>=2&&<button type="button" disabled={pending} onClick={()=>{invalidate();setScene('fuzzy')}}>改用企业模糊搜索</button>}
  </section>}
  <form onSubmit={run} autoComplete="off">
   <fieldset disabled={pending}>
    {!fuzzy&&<label>企业全称<input value={name} required maxLength={160} minLength={2} onChange={e=>{invalidate();setName(e.target.value);setFilter('');if(scene!=='verify')setCode('')}} placeholder="按营业执照填写，请勿输入品牌或简称"/></label>}
    {!fuzzy&&query.length>=2&&<ReportHistory key={query} name={query}/>}
    {scene==='verify'&&<label>统一社会信用代码<input required maxLength={18} pattern="[0-9A-HJ-NPQRTUWXY]{18}" value={code} placeholder="18 位字母和数字" onChange={e=>{invalidate();setCode(e.target.value.trim().toUpperCase())}}/></label>}
    {status&&configured?<div className="qcc-confirm">
     <label><input type="checkbox" checked={confirmed} onChange={e=>confirmQuery(e.target.checked)}/>
      <span>{fuzzy?'同意'+via+'向企查查提交搜索词，查询第 1 页':'已核对企业全称，同意'+via+'调用企查查'}{scene==='verify'&&'，由'+(status.source==='hub'?'中台':'本工作台')+'核对信用代码'}，{status.source==='hub'&&status.billing?.free?'本工作室免扣点。':'本次查询可能收费。'}</span>
     </label>
     <small>优先复用 24 小时内的有效结果，最多调用一次。</small>
    </div>:status?(status.problem||!closed)&&<p>{status.problem||'请在「公司与设置 → 企业核验与服务来源」配置企查查或选择中台授权。'}</p>:!error&&<p>正在读取服务来源…</p>}
    <button type="submit" className="qcc-query" disabled={!confirmed||!configured||query.length<2||query.length>160}><Search size={16}/>{pending?'正在查询…':'确认查询'}</button>
   </fieldset>
  </form>
  {error&&<p role="alert">{error}</p>}
  {result&&<QueryResult result={result} preferred={preferred} aiViaHub={aiViaHub} billing={status?.billing} onPick={onPick?c=>{onPick(c);close()}:undefined} select={select}/>}
  {fuzzy&&result&&(page>1||result.hasNext)&&<nav className="qcc-pages" aria-label="企业搜索翻页">
   {requestedPage?<div className="qcc-confirm">
    <p>{via}查询「{query}」第 {requestedPage} 页，可能另行收费。</p><small>{status&&priceText(status,scene)}</small>
    <button type="button" className="qcc-query" onClick={()=>void queryPage(requestedPage)}>确认查询第 {requestedPage} 页</button>
    <button type="button" onClick={()=>requestPage(undefined)}>取消翻页</button>
   </div>:<>
    {page>1&&<button type="button" onClick={()=>{confirmQuery(false);requestPage(page-1)}}>上一页</button>}
    {result.hasNext&&page<2147483647&&<button type="button" onClick={()=>{confirmQuery(false);requestPage(page+1)}}>下一页</button>}
   </>}
  </nav>}
 </dialog>;
}

function QueryResult({result:r,onPick,select,aiViaHub,billing,preferred}:{result:Report;billing?:Service['billing'];aiViaHub:boolean;preferred?:string;onPick?:LookupProps['onPick'];select:(c:Company)=>void}){
 const heading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{heading.current?.focus();heading.current?.scrollIntoView({block:'start'})},[]);
 const when=dateText(r.asOf);
 const report=r.scene==='risk'||r.scene==='report';
 return <section className="qcc-result" aria-live="polite">
  <h3 ref={heading} tabIndex={-1}>{scenarios[r.scene][0]}{r.scene==='report'?'':'结果'}</h3>
  <small>{r.source.replace(/(?:410|886|2001|2003|2006) (?=[\u4e00-\u9fff])/g,'')||'企查查'} · {when} · {r.cached?'复用已有结果':'本次查询'}</small>
  {r.scene!=='fuzzy'&&<QueryAge asOf={r.asOf}/>}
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
    {['search','fuzzy'].includes(r.scene)&&<button type="button" onClick={()=>select(candidate(c))}>填写核验资料</button>}
   </div>
  </article>)}
  {r.scene!=='fuzzy'&&<CreateCompanyReport result={r} viaHub={aiViaHub} preferred={preferred} charge={aiViaHub&&billing?aiCharge(billing):undefined}/>}
  {!['search','fuzzy'].includes(r.scene)&&<dl>
   <dt>参保人数</dt><dd>{r.insured||'未提供'}</dd>
   {(report||r.taxRisk&&r.taxRisk!=='未提供')&&<><dt>税务风险</dt><dd>{r.taxRisk||'未提供'}</dd></>}
  </dl>}
  {r.risks?.length>0?<ul>{r.risks.map((v,i)=><li key={i}>{v}</li>)}</ul>:report&&<p>暂无可展示的风险明细。</p>}
  <EvidenceSections sections={r.sections}/>
  {report&&!r.sections&&<small>当前结果只有摘要。使用中台服务时，更新运营中台后可查看更多分类资料。</small>}
  {r.missing?.length>0&&<p>本次未提供 {r.missing.join('、')}</p>}
  <small>未返回的信息仍需核实。查询结果只作参考，签约或付款前请复核主体和原始凭据。</small>
 </section>;
}

export default function CompanyServices({localNames=[]}:{localNames?:string[]}){
 const [open,setOpen]=useState(false);
 const allowed=useContext(CompanyAccess);
 if(!allowed)return null;
 return <><ServiceBilling/><details className="w31-entry company-services" id="company-services" onToggle={e=>setOpen(e.currentTarget.open)}>
  <summary><span><ShieldCheck size={17}/>企业核验与服务来源</span><small>企查查 · 豆包 · 中台授权</small><ChevronRight size={16}/></summary>
  {open&&<ServiceEditor localNames={localNames}/>}
 </details></>;
}

function PriceEditor({prices,busy,save}:{prices:Prices;busy:boolean;save:(value:Prices)=>void}){
 function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const values=new FormData(event.currentTarget);
  const next:Prices={local:{},hub:{}};
  for(const source of ['local','hub'] as const){
   for(const scene of billedScenes){
    const value=values.get(source+'-'+scene);
    if(typeof value==='string'&&value!=='')next[source]![scene]=Number(value);
   }
  }
  save(next);
 }
 return <details className="qcc-price-editor">
  <summary>设置查询参考价</summary>
  <p>按自己的套餐填写参考价。留空表示未知，填 0 表示免费。新版中台的扣点以「服务点与订单」为准，此处无法修改。</p>
  <form onSubmit={submit}>
   <fieldset disabled={busy}>
    <span>查询用途</span><span>工作台自有</span><span>旧版中台参考</span>
    {billedScenes.map(scene=>{
     const name=scene==='risk'?'风险排查与报告':scenarios[scene][0];
     const unit=scene==='fuzzy'?'元/页':'元/次';
     return <div className="qcc-price-row" key={scene}>
      <span>{name}<small>{unit}</small></span>
      {(['local','hub'] as const).map(source=><input key={source} type="number" inputMode="decimal" min={0}
       max={999999} step="0.0001" placeholder="—" aria-label={sourceNames[source]+' '+name+'（'+unit+'）'}
       name={source+'-'+scene} defaultValue={prices[source]?.[scene]??''}/>)}
     </div>;
    })}
   </fieldset>
   <button type="submit" className="button" disabled={busy}>保存参考价</button>
  </form>
 </details>;
}

function ServiceEditor({localNames}:{localNames:string[]}){
 const [status,setStatus]=useState<Status>(),[busy,setBusy]=useState(true),[edit,setEdit]=useState(false);
 const [managing,manage]=useState<Provider>();
 const [pendingSource,setPendingSource]=useState<{provider:Provider;source:Source}>(),[consent,setConsent]=useState(false);
 const [message,say]=useState(''),[error,fail]=useState('');
 const lock=useRef(false);
 useEffect(()=>{
  let active=true;
  const refresh=()=>providers({action:'status'}).then(s=>{if(active&&!lock.current){setStatus(s);if(s.doubao.source==='hub')window.dispatchEvent(new Event('biin-doubao-source'))}}).catch(e=>{if(active)fail(errorText(e))}).finally(()=>{if(active&&!lock.current)setBusy(false)});
  void refresh();
  window.addEventListener('biin-doubao-local',refresh);
  return()=>{active=false;window.removeEventListener('biin-doubao-local',refresh)};
 },[]);
 async function change(body:Record<string,unknown>,message:string){
  if(busy||lock.current)return;
  lock.current=true;setBusy(true);fail('');say('');
  try{
   const state=await providers(body);
   setStatus(previous=>({...state,grants:state.grants??(body.action==='grants'?undefined:previous?.grants)}));setEdit(false);say(message);
   if(body.action==='source'||body.action==='reconnect'||body.action==='grants'){
    setPendingSource(undefined);setConsent(false);
    if(body.action!=='source'||body.provider==='doubao')window.dispatchEvent(new Event('biin-doubao-source'));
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
 const grants=status?.grants,recovery=status?.recovery;
 return <div className="wa33-body" aria-busy={busy}>
  <div className="wa33-header"><CompanyLookup scene="search" label="查询企业" localNames={localNames}/>
   <button type="button" className="button" disabled={busy||edit} onClick={()=>change({action:'grants'},'已读取当前工作室的中台授权。')}>查看中台授权</button></div>
  {status?.notice&&<p role="status">{status.notice}</p>}
  {recovery&&<section className="wa33-panel qcc-recovery" aria-label="恢复中台授权">
   <h3>核对柏应号 {recovery.code}</h3>
   <small>{recovery.origin}</small>
   <p>连接身份已更新。确认后，{recovery.providers.map(p=>services[p]).join('和')}将继续通过这个中台处理资料。恢复授权不扣额度。</p>
   <button type="button" className="button primary" disabled={busy||edit||!!pendingSource}
    onClick={()=>change({action:'reconnect',confirmed:true,revision:recovery.revision,providers:recovery.providers},'已恢复当前柏应号的中台授权。')}>确认并恢复授权</button>
  </section>}
  {status&&(Object.keys(services) as Provider[]).map(id=>{
   const s=status[id],limit=grants?.[id],used=id==='qcc'?grants?.usedQcc:grants?.usedDoubao;
   const active=managing===id,hub=s.source==='hub';
   const granted=!!limit&&(id!=='qcc'||!!grants?.scenes.length);
   const invalid=granted&&grants?.readiness&&grants.readiness[id]!=='ready';
   const current=hub?(!grants?'待核对':!granted?'中台未授权':invalid?'凭据异常':s.problem?'待恢复':'中台授权'):s.configured?'工作台自有':'未连接';
   return <section key={id} className="wa33-panel qcc-service">
    <div className="qcc-provider-heading">
     <h3>{id==='qcc'?'企业查询':'豆包助手'}</h3>
     <span className="qcc-source" data-enabled={hub?granted&&!s.problem:s.configured}>{current}</span>
     <button className="qcc-manage" type="button" aria-label={(active?'收起':'管理')+services[id]} aria-expanded={active}
       disabled={busy||edit} onClick={()=>{manage(active?undefined:id);setPendingSource(undefined);setConsent(false);fail('');say('')}}>
       {active?'收起':'管理'}</button>
    </div>
    {s.problem&&!recovery?.providers.includes(id)&&<small role="status">{s.problem}</small>}
    {invalid&&!hub&&<small>中台凭据不可用，请运营方检查服务配置。</small>}
    {granted&&limit!==undefined&&used!==undefined?<div className="qcc-allowance">
     <span>中台今日已用 {used} 次</span><strong>剩余 {Math.max(0,limit-used)} 次</strong>
    </div>:hub&&!grants&&<small>中台用量暂不可用，请刷新授权。</small>}
     {hub&&granted&&status.billing&&<small>{id==='doubao'?aiCharge(status.billing):status.billing.free?'已设置服务免扣点':!status.billing.enabled?'中台暂未开放计费服务':'查看「服务点与订单」核对单价和余额'}</small>}
    {granted&&grants&&<small>中台授权用途 · {id==='qcc'?grants.scenes.map(v=>scenarios[v][0]).join('、'):'工作台助手与报告分析'}</small>}
    {active&&<div className="qcc-options">
    <label>使用来源
     <select aria-label={services[id]+'使用来源'} disabled={busy||edit} value={pendingSource?.provider===id?pendingSource.source:s.source} onChange={e=>source(id,e.target.value as Source)}>
      <option value="local">工作台自有</option><option value="hub">柏应中台授权</option>
     </select>
    </label>
    {pendingSource?.provider===id&&<div className="qcc-change">
     <label className="qcc-consent"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>
      <span>{pendingSource.source==='hub'?
       id==='doubao'?'我有权共享这些资料，同意豆包助手和项目自动评估经柏应中台调用。'+
        (status.billing?aiCharge(status.billing)+'。':'按量计费时，后台自动识别按成功调用次数扣点。')+
        '自动识别可能不会逐次询问，材料中的文字、图片、合同、票据等也会经过中台发送给豆包。':
        '我有权查询相关企业，同意已确认的搜索词、企业名称及核验所需的信用代码由柏应中台处理。':
       '确认切换到本工作台的自有凭据。若尚未配置，请在切换后补充。'}调用失败时不会自动切换来源。</span>
     </label>
     <div className="wa33-actions"><button type="button" className="button primary" disabled={!consent||busy} onClick={()=>change({action:'source',...pendingSource,confirmed:true},services[id]+'已切换到'+sourceNames[pendingSource.source]+'。')}>确认切换{services[id]}</button>
      <button type="button" className="button" disabled={busy} onClick={()=>setPendingSource(undefined)}>取消</button></div>
    </div>}
    {id==='qcc'?<>
     {!edit?<div className="wa33-actions">
      <button type="button" className="button" disabled={busy||!!pendingSource} onClick={()=>setEdit(true)}>{s.configured?'更换':'配置'}自有企查查</button>
      {s.configured&&<button type="button" className="button" disabled={busy} onClick={()=>{if(window.confirm('清除本工作台的企查查凭据？'))void change({action:'clear'},'已清除工作台自有企查查凭据。')}}>清除凭据</button>}
     </div>:<form className="qcc-credentials" onSubmit={save} autoComplete="off">
      {['key','secret'].map(k=><label key={k}>{k==='key'?'企查查 API Key':'企查查 Secret'}<input name={k} type="password" autoComplete="new-password" spellCheck={false} required maxLength={512} disabled={busy}/></label>)}
      <div className="wa33-actions"><button className="button primary" disabled={busy} type="submit">保存凭据</button><button className="button" type="button" disabled={busy} onClick={()=>setEdit(false)}>取消</button></div>
     </form>}
     <small>本地查找免费。品牌和简称可用模糊搜索，按页确认。签约前核验企业信息，风险排查和报告共用有效结果。</small>
     {s.prices&&<PriceEditor key={JSON.stringify(s.prices)} prices={s.prices} busy={busy||edit||!!pendingSource}
      save={prices=>void change({action:'prices',prices},'已更新查询参考价。')}/>}
    </>:<small>自有密钥在上方「豆包助手」配置。工作台自动识别和项目自动评估共用这里的来源。</small>}
    </div>}
   </section>;
  })}
  {busy&&<small>处理中…</small>}
  {message&&<p role="status">{message}</p>}{error&&<p role="alert">{error}</p>}
  <small>初次连接默认使用已授权的中台服务。必要资料会经柏应处理。额度用完不会自动改用自有服务。</small>
 </div>;
}
