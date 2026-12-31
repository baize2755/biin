import {ReviewButton} from './IncomingReview';
import AttachmentPeek from './AttachmentPeek';
import {CompanyField} from './CompanyServices';
import {AssetAccess,AssetButton,adoptedFile} from './AssetButton';
import React,{useEffect,useRef,useState} from 'react';
import {FileText,Plus,Upload,Download,Search,Settings2,X,Check,Link2,ArrowUpRight,ArrowDownLeft,FolderOpen,Sparkles,ShieldCheck,Trash2,ChevronRight,Clock,Paperclip,Copy,RefreshCw,Archive,ArchiveRestore} from 'lucide-react';
import {PARTY_KEYS,templateUsage,nextContractCode,contractTotals,invoiceAvailableCents,mappedValue,PAY_IN,PAY_OUT,REFUND_IN,REFUND_OUT} from '../lib/contracts.mjs';
type R=Record<string,any>;const uid=()=>crypto.randomUUID();const day=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});const fmt=(n:number)=>new Intl.NumberFormat('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2}).format((n||0)/100);const bridge=()=>window.filmledger?.contracts;
function Btn({children,onClick,primary=false,disabled=false,...p}:any){return <button type="button" className={'button '+(primary?'primary':'')} disabled={disabled} onClick={onClick} {...p}>{children}</button>}
function F({label,value,onChange,type='text',options,wide=false,tip,required=false,...props}:any){return <label className={'field '+(wide?'full':'')}><span>{label}{required&&<em> *</em>}</span>{options?<select value={value??''} onChange={e=>onChange(e.target.value)} aria-label={label} {...props}>{options.map((x:any)=><option key={Array.isArray(x)?x[0]:x} value={Array.isArray(x)?x[0]:x}>{Array.isArray(x)?x[1]:x}</option>)}</select>:type==='textarea'?<textarea value={value??''} onChange={e=>onChange(e.target.value)} aria-label={label} {...props}/>:<input type={type} step={type==='number'?'0.01':undefined} value={value??''} onChange={e=>onChange(e.target.value)} aria-label={label} {...props}/>} {tip&&<small>{tip}</small>}</label>}
function Modal({title,sub,children,close,wide=false}:any){return <div className="contract-overlay"><section className={'contract-modal '+(wide?'wide':'')} role="dialog" aria-modal="true" aria-label={title}><header><div><small>{sub}</small><h2>{title}</h2></div><button className="icon-button" aria-label="关闭合同窗口" onClick={close}><X size={21}/></button></header><div className="contract-modal-body">{children}</div></section></div>}
const standalone=typeof window!=='undefined'&&!!(window as any).BAICE_STANDALONE;
const contractStates=['草稿','待签署','已签署','履约中','已完结','已终止'];
const signatureApi=()=>(window.filmledger as any)?.contracts;
const bindings=[['','手工填写'],...['partyA','partyB'].flatMap(p=>Object.entries(PARTY_KEYS).map(([k,v])=>[p+'.'+k,(p==='partyA'?'甲方':'乙方')+' · '+v])),['project.name','项目名称'],['contract.name','合同名称'],['contract.bodyNumber','合同正文编号（手填）'],['contract.signDate','签约日期'],...Object.entries({gross:'含税总价',net:'不含税总价',grossUpper:'含税大写',netUpper:'不含税大写',taxRate:'税率（含%）',depositRate:'首款比例（含%）',deposit:'首款金额',depositUpper:'首款大写',balanceRate:'尾款比例（含%）',balance:'尾款金额',balanceUpper:'尾款大写'}).map(([k,v])=>['finance.'+k,'金额助手 · '+v])];

export default function ContractCenter({reviewAccess,onAddon,onLifecycle,initialProject='',route=null,records,settings,mutate,reload,notify,open,mode,saving}:any){
 const [tab,setTab]=useState('contracts'),[q,setQ]=useState(''),[project,setProject]=useState(initialProject),[role,setRole]=useState(''),[status,setStatus]=useState(''),[selected,setSelected]=useState(''),[editor,setEditor]=useState<R|null>(null),[template,setTemplate]=useState<R|null>(null),[info,setInfo]=useState<R|null>(null),[aiOpen,setAiOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[event,setEvent]=useState<R|null>(null);
 const [templateBaseline,setTemplateBaseline]=useState<R|null>(null);
 const [templateError,setTemplateError]=useState('');
 const [templateQuery,setTemplateQuery]=useState(''),[templateScope,setTemplateScope]=useState('active'),[templateRole,setTemplateRole]=useState(''),[templateDelete,setTemplateDelete]=useState<R|null>(null);
 const contracts=records.filter((r:R)=>r.kind==='contract'),templates=records.filter((r:R)=>r.kind==='contractTemplate'),projects=records.filter((r:R)=>r.kind==='project'),contacts=records.filter((r:R)=>r.kind==='contact');const current=contracts.find((r:R)=>r.id===selected);const name=(id:string)=>records.find((r:R)=>r.id===id)?.name||'—';
 const openedRoute=useRef<R|null>(null);
 useEffect(()=>{
  if(!route||openedRoute.current===route)return;
  const addon=records.find((row:R)=>row.kind==='projectAddon'&&row.id===route.addonId);
  const contract=records.find((row:R)=>row.kind==='contract'&&row.id===route.contractId);
  if(route.contractId&&!contract||!route.contractId&&!addon)return;
  openedRoute.current=route;
  if(contract)setSelected(contract.id);
  else editContract(undefined,addon);
 },[route,records]);
 const [signatureChecks,setSignatureChecks]=useState<R[]>([]),[signatureEpoch,refreshSignatures]=useState(0);
 useEffect(()=>{
  setSignatureChecks([]);
  if(!selected||mode!=='real'||!signatureApi()?.signatureJobs)return;
  let stopped=false, timer:ReturnType<typeof setTimeout>|undefined;
  let refreshed=false, pending=false, checking=false;
  async function check(){
   clearTimeout(timer);
   if(stopped||checking||document.hidden)return;
   checking=true;
   try{
    const result=await signatureApi().signatureJobs(selected);
    if(stopped)return;
    setSignatureChecks(result.jobs);
    pending=result.jobs.some((job:R)=>['queued','running'].includes(job.state));
    if(!refreshed&&result.jobs.some((job:R)=>job.verification?.statusUpdated)){
      refreshed=true;await reload();
    }
   }catch{}finally{
    checking=false;
    if(!stopped&&pending&&!document.hidden)timer=setTimeout(check,3000);
   }
  }
  check();
  document.addEventListener('visibilitychange',check);
  return()=>{stopped=true;clearTimeout(timer);document.removeEventListener('visibilitychange',check);};
 },[selected,mode,signatureEpoch]);

 function archiveMessage(r:R,active:string){
  if(r.signatureJob)return active;
  return r.signatureMessage||(standalone?'原件已归档。可在「合同历史与凭据」查看签章核验状态。':'签署原件已归档');
 }
 function signatureStatus(event:R){
  const job=signatureChecks.find(row=>row.eventId===event.id);
  if(!signatureApi()?.signatureJobs||mode!=='real')return null;
  return <div className="contract-signature-status">
   <small>{!job?(standalone?'原件已归档，尚未核验签章。':'待核验签章'):job.state==='failed'?job.error:
    job.state==='ready'?(job.verification?.verified?'已识别双方签章':'签章证据不足，请查看原件'):'豆包正在核验签章'}</small>
   {(job?.verification?.marks||[]).map((mark:R,i:number)=><small key={i}>{mark.party} · 原件第{mark.page}处 · {mark.evidence}</small>)}
   {(!job||job.state==='failed')&&<button className="text-button" disabled={busy} onClick={()=>run(async()=>{
    if(job)await signatureApi().retrySignature(job.id);else await signatureApi().checkSignature(event.contractId,event.id);
    refreshSignatures(epoch=>epoch+1);
   })}>{job?'继续核验':'核验签章'}</button>}
  </div>;
 }
 async function changeStatus(value:string){
  if(!current||!contractStates.includes(value)||current.status===value)return;
  if(value==='已终止'&&!window.confirm('确认将合同状态设为已终止？'))return;
  await run(async()=>{
   if(await mutate([{action:'save',record:{...current,status:value,statusChangedAt:new Date().toISOString()}}],'调整合同履约状态'))notify('履约状态已更新');
  });
 }
 async function run(fn:()=>Promise<any>){if(busy)return;setBusy(true);setError('');try{return await fn()}catch(e:any){setError(e.message);notify(e.message)}finally{setBusy(false)}}
 function editContract(existing?:R,addon?:R,source?:R){
  if(source&&(editor||template||templateDelete||busy||saving||source.archived||!templates.includes(source)))return;
  const projectId=addon?.projectId||project;
  const linkedProject=records.find((row:R)=>row.kind==='project'&&row.id===projectId);
  const draft=existing?structuredClone(existing):{
   id:uid(),kind:'contract',code:nextContractCode(records,day()),name:addon?addon.name+' · 增补合同':'',
   role:'乙方',status:'草稿',projectId,contactId:addon?(linkedProject?.contactId||''):'',templateId:'',
   amount:addon?.quotedAmount||'',rate:linkedProject?.rate??6,depositRate:addon?'':20,
   signDate:'',bodyNumber:'',values:{},milestones:[],note:'',...(addon?{addonId:addon.id}:{})
  };
  if(source){
   draft.role=source.role==='甲方'?'甲方':'乙方';
   draft.templateId=source.id;
   draft.values=Object.fromEntries((source.fields||[]).map((f:R)=>[f.id,f.original]));
  }
  setEditor(draft);setError('');
 }
 async function analyzeTemplate(source:R){
  setTemplateError('');
  try{
   const result=await bridge().analyze(source);
   setTemplate(current=>{
    if(!current||current.id!==source.id)return current;
    const fields=[...current.fields];
    for(const item of result.fields){
     if(!fields.some(f=>f.part===item.part&&f.paragraph===item.paragraph&&f.start<item.start+item.original.length&&item.start<f.start+f.original.length))fields.push(item);
    }
    return {...current,fields,recognition:result.model};
   });
   notify(`豆包识别 ${result.fields.length} 项，${result.rejected} 项定位不明确未采用，请人工核对`);
  }catch(e){
   if(!standalone)throw e;
   setTemplateError(((e as Error).message||'豆包暂时没有返回结果。')+' 模板已保留，可重试或手动标记字段。');
  }
 }
 async function upload(file?:File){
  if(mode==='demo'){notify('合同原件请在正式账套导入，练习账套不接收真实文件');return;}
  await run(async()=>{
   const r=await (bridge() as any).uploadTemplate(file);
   if(r.canceled)return;
   setTemplateBaseline(null);setTemplateError('');setTemplate(r.record);setInfo(r.info);setTab('templates');
   if(standalone&&(window as any).BAICE_AI)await analyzeTemplate(r.record);
  });
 }
 async function saveTemplate(){
  if(!template||busy||saving)return;
  setBusy(true);setTemplateError('');
  try{
   if(template.textEdits?.length){
    await bridge().saveText({template,baseline:templateBaseline});
    setTemplate(null);setInfo(null);notify('已保存修订版 Word 模板');await reload();
   }else{
    if(templateBaseline && JSON.stringify(records.find((r:R)=>r.id===template.id))!==JSON.stringify(templateBaseline)) throw Error('模板已在另一处修改，请重新打开并核对');
    await bridge().checkFields(template);
    if(await mutate([{action:'save',record:template}])){setTemplate(null);setInfo(null);notify('模板已保存')}
   }
  }catch(e){setTemplateError((e as Error).message)}
  finally{setBusy(false)}
 }
 async function editTemplate(t:R){await run(async()=>{setInfo(await bridge().templateInfo(t.id));setTemplateBaseline(structuredClone(t));setTemplateError('');setTemplate(structuredClone(t))})}
 const reviewEditor=(id:string)=>{const t=templates.find((r:R)=>r.id===id);setTab('templates');if(t)void editTemplate(t);else void reload()};
 const visibleTemplates=templates.filter((t:R)=>(templateScope==='all'||(templateScope==='archived'?!!t.archived:!t.archived))&&(!templateRole||t.role===templateRole)&&(!templateQuery.trim()||String((t.name||'')+' '+(t.screening?.note||'')).toLocaleLowerCase().includes(templateQuery.trim().toLocaleLowerCase())));
 const canSyncTemplates=React.useContext(AssetAccess)&&mode==='real'&&!!(bridge() as any)?.syncTemplates;
 const [syncing,setSyncing]=useState(false);
 function syncTemplates(){
  return run(async()=>{
   setSyncing(true);
   try{
    const {added,total,remaining}=await (bridge() as any).syncTemplates();
    if(added){await reload();setTemplateQuery('');setTemplateScope('active');setTemplateRole('');}
    notify(remaining?`已新增 ${added} 份，还有 ${remaining} 份可继续同步。`:added?`已新增 ${added} 份中台模板，可用于新建合同。`:total?'中台模板均已同步，已归档的模板可在「已归档」中恢复。':'中台暂未发布合同模板。');
   }finally{setSyncing(false)}
  });
 }
 async function archiveTemplate(t:R,archived=true){return run(async()=>{const record={...t,archived,archivedAt:archived?new Date().toISOString():''};const ok=await mutate([{action:'save',record}],archived?'整理模板库：归档模板':'恢复常用模板');if(ok)notify(archived?'模板已归档，可在“已归档”中恢复；历史合同仍可使用':'模板已恢复到常用列表');return ok;})}
 function requestTemplateDelete(t:R){setTemplateDelete(t);setError('');}
 async function deleteTemplate(){if(!templateDelete)return;await run(async()=>{const count=templateUsage(templateDelete,records).length;if(count)throw Error('该模板已关联'+count+'份合同，请归档以保留历史记录');if(await mutate([{action:'delete',record:templateDelete}],'整理模板库：删除未使用的合同模板')){setTemplateDelete(null);notify('模板已删除。原件保留用于审计恢复，可在“公司与设置 → 操作记录”找回。')}})}
 const shown=contracts.filter((r:R)=>(!q||[r.code,r.name,name(r.projectId),name(r.contactId),r.bodyNumber,r.addonId?name(r.addonId):''].join('|').includes(q))&&(!project||r.projectId===project)&&(!role||r.role===role)&&(!status||r.status===status));
 const due=contracts.flatMap((c:R)=>(c.milestones||[]).filter((m:R)=>!m.done&&m.dueDate&&m.dueDate<day()&&!['已完结','已终止'].includes(c.status)).map((m:R)=>({c,m})));
 const stats=contracts.reduce((s:R,c:R)=>{const t=contractTotals(c,records);s[c.role==='乙方'?'income':'expense']+=Math.round(Number(c.amount)*100);s.remaining+=Math.max(0,t.remaining);return s},{income:0,expense:0,remaining:0});
 return <div className="contract-center">
  <div className="contract-hero"><div><span className="contract-eyebrow">PROJECTS / AGREEMENTS</span><h2>每个项目，都有据可循。</h2><p>甲方模板原样保留 · 双方资料自动带入 · 开票收付长期关联</p></div><div className="contract-hero-icon"><FileText size={48}/><ShieldCheck size={24}/></div></div>
  <div className="contract-metrics">{[['收入类合同',stats.income,'我方乙方 · 含税'],['支出类合同',stats.expense,'我方甲方 · 含税'],['待履约收付',stats.remaining,'按已关联流水计算'],['待处理节点',due.length,'仅统计已填写的到期日']].map(([l,n,s],i)=><div key={String(l)}><small>{l}</small><strong>{i===3?n:'¥ '+fmt(Number(n))}</strong><span>{s}</span></div>)}</div>
  <div className="contract-toolbar"><div className="contract-tabs">{[['contracts','合同台账'],['templates','模板库'],['tasks','履约节点']].map(([v,l])=><button key={v} className={tab===v?'active':''} onClick={()=>setTab(v)}>{l}</button>)}</div><div><Btn onClick={()=>setAiOpen(true)}><Settings2 size={15}/>{standalone?'豆包助手':'豆包设置'}</Btn>{reviewAccess&&<ReviewButton reload={reload} edit={reviewEditor} disabled={busy||saving}/>}<Btn onClick={()=>upload()} disabled={busy}><Upload size={15}/>上传模板</Btn><AssetButton label="云盘模板" accept=".docx" onFile={upload} disabled={busy}/><Btn primary onClick={()=>editContract()}><Plus size={15}/>新建合同</Btn></div></div>
  {standalone&&(window as any).BAICE_AI&&<p className="panel-note">上传或从云盘选取模板后，豆包助手会自动提取待填字段。签署原件的核验结果可在「合同历史与凭据」查看。</p>}
  {!settings.profileVerified&&<div className="note warn"><ShieldCheck size={17}/><div>公司地址开头的“所”及银行名称中重复的“银行”待核验。核验前，自动填充会跳过我方地址和开户行。<button className="text-button" onClick={()=>open('settings')}>核对公司资料</button></div></div>}
  {error&&<div className="form-error" role="alert">{error}</div>}
  {tab==='contracts'&&<section className="panel"><div className="contract-filters"><div className="contract-search"><Search size={16}/><input placeholder="搜索合同、编号、项目或合作方" value={q} onChange={e=>setQ(e.target.value)} aria-label="搜索合同"/></div><select aria-label="按项目筛选合同" value={project} onChange={e=>setProject(e.target.value)}><option value="">全部项目</option>{projects.map((p:R)=><option value={p.id} key={p.id}>{p.name}</option>)}</select><select aria-label="我方角色筛选" value={role} onChange={e=>setRole(e.target.value)}><option value="">全部角色</option><option>甲方</option><option>乙方</option></select><select aria-label="合同状态筛选" value={status} onChange={e=>setStatus(e.target.value)}><option value="">全部状态</option>{['草稿','待签署','已签署','履约中','已完结','已终止'].map(s=><option key={s}>{s}</option>)}</select></div>
   {shown.length?<div className="table-scroll"><table className="contract-table"><thead><tr>{['合同 / 内部编号','所属项目 / 合作方','我方角色','合同金额','开票净额','收付净额','状态',''].map((x,i)=><th key={i}>{x}</th>)}</tr></thead><tbody>{shown.map((c:R)=>{const t=contractTotals(c,records);return <tr key={c.id}><td><button className="contract-title-link" onClick={()=>setSelected(c.id)}>{c.name}</button><small className="mono">{c.code}</small>{c.addonId&&<small className="addon33-badge">增补 · {name(c.addonId)}</small>}</td><td>{name(c.projectId)}<small>{name(c.contactId)}</small></td><td><span className={'badge '+(c.role==='乙方'?'violet':'blue')}>我方{c.role}</span></td><td>¥ {fmt(Math.round(Number(c.amount)*100))}</td><td>¥ {fmt(t.invoiced)}</td><td>¥ {fmt(t.paid)}</td><td><span className="badge">{c.status}</span></td><td><button className="icon-button" aria-label={'查看'+c.name} onClick={()=>setSelected(c.id)}><ChevronRight size={17}/></button></td></tr>})}</tbody></table></div>:<div className="empty"><FileText size={38}/><h3>{contracts.length?'没有匹配的合同':'从第一份合同开始'}</h3><p>先建项目与合作方，再选我方角色和Word模板。</p><div className="contract-inline"><Btn onClick={()=>open('contact')}>登记合作方</Btn><Btn onClick={()=>open('project')}>建立项目</Btn><Btn primary onClick={()=>editContract()}>新建合同</Btn></div></div>}
   <p className="panel-note">内部编号只用于系统检索，不自动写入Word。开票净额来自合同发票登记，收付净额来自原账务流水的分摊；登记合同本身不会重复记账。</p></section>}
  {tab==='templates'&&<><section className="panel template-library-tools"><div className="contract-filters">{canSyncTemplates&&<Btn disabled={busy||saving} onClick={syncTemplates} title="只导入新版本，保留本地模板和历史合同"><RefreshCw size={15}/>{syncing?'同步中…':'同步中台模板'}</Btn>}<div className="contract-search"><Search size={16}/><input aria-label="搜索合同模板" placeholder="搜索模板名称，例如：虚构样例、制作委托" value={templateQuery} onChange={e=>setTemplateQuery(e.target.value)}/></div><select aria-label="模板列表范围" value={templateScope} onChange={e=>setTemplateScope(e.target.value)}><option value="active">常用模板（{templates.filter((t:R)=>!t.archived).length}）</option><option value="archived">已归档（{templates.filter((t:R)=>t.archived).length}）</option><option value="all">全部模板（{templates.length}）</option></select><select aria-label="模板我方角色筛选" value={templateRole} onChange={e=>setTemplateRole(e.target.value)}><option value="">全部角色</option><option value="甲方">我方甲方</option><option value="乙方">我方乙方</option><option value="通用">通用模板</option></select></div><p className="template-library-summary">显示 {visibleTemplates.length} 份 · {canSyncTemplates?'同步只新增版本，不覆盖本地模板或历史合同。':'不常用的模板可以归档，未被合同使用的模板可以删除。'}</p></section><div className="contract-template-grid">{visibleTemplates.map((t:R)=>{const used=templateUsage(t,records).length;return <section className={'panel contract-template-card'+(t.archived?' is-archived':'')} key={t.id}><span className="contract-file-icon"><FileText size={27}/></span><span className="badge">我方{t.role}</span><h3>{t.name}</h3>{t.screening&&<div className="cr-source"><b>{t.screening.confirmedAt?'已核对':'来稿待核对'}</b><small>{t.screening.note}</small></div>}<p>{t.fields?.length||0} 个可填项 · {used?'已关联 '+used+' 份合同':'尚未关联任何合同'}{t.archived&&<span className="badge orange template-archive-badge">已归档</span>}</p><div className="contract-inline">{reviewAccess&&t.screening&&<ReviewButton reload={reload} templateId={t.id} disabled={busy||saving} edit={reviewEditor}/>}{!t.archived&&(!t.screening||t.screening.confirmedAt)&&<Btn primary onClick={()=>editContract(undefined,undefined,t)} disabled={busy||saving||!!editor||!!template||!!templateDelete}><Plus size={15}/>用此模板</Btn>}<Btn onClick={()=>editTemplate(t)} disabled={busy||saving}>查看与配置字段</Btn><AttachmentPeek id={t.fileId} name={t.name || "合同模板"}><Btn onClick={()=>window.filmledger.saveAttachment(t.fileId)}><Download size={15}/>{t.originalFileId?'修订版模板':'原件'}</Btn></AttachmentPeek>{t.originalFileId&&<AttachmentPeek id={t.originalFileId} name={t.name || "合同模板"}><Btn onClick={()=>window.filmledger.saveAttachment(t.originalFileId)}>上传原件</Btn></AttachmentPeek>}</div><div className="template-card-actions"><Btn onClick={()=>archiveTemplate(t,!t.archived)} disabled={busy||saving}>{t.archived?<ArchiveRestore size={15}/>:<Archive size={15}/>} {t.archived?'恢复到常用':'归档'}</Btn><button type="button" className="button danger-text" disabled={busy||saving} onClick={()=>requestTemplateDelete(t)} aria-label={'删除模板：'+t.name}><Trash2 size={15}/>删除</button></div></section>})}</div>{!visibleTemplates.length&&<section className="panel"><div className="empty"><Archive size={32}/><h3>{templateQuery.trim()||templateRole?'没有匹配的模板':templateScope==='archived'?'暂时没有归档模板':'常用模板库已整理好'}</h3><p>{templateScope==='archived'?'归档后的模板会显示在这里，随时可以恢复。':'可以上传新模板，或切换到“已归档”查看历史模板。'}</p></div></section>}<p className="panel-note">归档后不出现在新合同的模板选项中，已有关联合同仍可沿用。删除只移除模板台账；原件和历史版本保留，用于审计与备份恢复。甲方、乙方模板均支持按名称和角色筛选。</p></>}
  {tab==='tasks'&&<section className="panel"><div className="panel-head"><h2>履约与跟进</h2>{project&&onLifecycle&&<button className="button" onClick={()=>onLifecycle(project)}>项目联动履约规则</button>}<span className="badge orange">{due.length} 项超期</span></div>{contracts.flatMap((c:R)=>(c.milestones||[]).map((m:R,i:number)=><div className="contract-task" key={c.id+'-'+i}><input type="checkbox" aria-label={'完成'+m.name} checked={!!m.done} onChange={async e=>{await mutate([{action:'save',record:{...c,milestones:c.milestones.map((x:R,k:number)=>k===i?{...x,done:e.target.checked}:x)}}]);}}/><div><button className="text-button" onClick={()=>setSelected(c.id)}>{c.name} · {m.name}</button><p>{m.condition||'无额外触发条件'} · {m.dueDate?'到期 '+m.dueDate:'待条件满足后填写到期日'}</p></div><b>¥ {fmt(Math.round(Number(m.amount)*100))}</b>{!m.done&&m.dueDate&&m.dueDate<day()&&<span className="badge orange">超期</span>}</div>))}{!contracts.some((c:R)=>c.milestones?.length)&&<div className="empty"><Clock size={32}/><h3>还没有履约节点</h3><p>在合同中登记首款、验收、尾款条件；未确认触发日期时不推算到期日。</p></div>}<p className="panel-note">勾选代表跟进事项完成，不代表银行已收付。请另外关联真实流水。</p></section>}

  {template&&info&&<TemplateEditor value={template} info={info} busy={busy||saving} close={()=>{if(busy||saving)return;if(window.confirm('关闭模板编辑？请先保存需要保留的修改。')){setTemplate(null);setInfo(null)}}} error={templateError} onEditText={async (change:R)=>{
    setBusy(true);setTemplateError('');
    try{const result=await bridge().editText({template,change});setTemplate(result.record);setInfo(result.info);}
    finally{setBusy(false)}
  }} onChange={setTemplate} onAI={()=>run(()=>analyzeTemplate(template))} onSave={saveTemplate}/>}
  {editor&&<ContractEditor value={editor} onChange={setEditor} records={records} company={settings} templates={templates} busy={busy||saving} close={()=>{if(window.confirm('关闭合同编辑？未保存的内容将丢弃。'))setEditor(null)}} onSave={async(generate=false)=>{await run(async()=>{if(await mutate([{action:'save',record:editor}])){if(generate){const r=await bridge().generate(editor.id);await reload();notify(r.canceled?'填写版已归档，可从合同历史重新下载':'填写版Word已保存并归档')}else notify('合同已保存');setSelected(editor.id);setEditor(null)}})}}/>}
  {current&&!editor&&<Modal title={current.name} sub={current.code+' · '+(current.addonId?'增补合同 · ':'')+'我方'+current.role+' · '+name(current.projectId)} close={()=>setSelected('')} wide><div className="contract-detail-top"><div><select className="contract-status-picker" aria-label="调整履约状态" disabled={busy||saving} value={current.status} onChange={e=>changeStatus(e.target.value)}>{contractStates.map(state=><option key={state}>{state}</option>)}</select><p>合作方：{name(current.contactId)} · 正文编号：{current.bodyNumber||'未填写'}</p></div><Btn onClick={()=>editContract(current)}>编辑合同与填充内容</Btn></div>{current.addonId&&<div className="addon33-related">
   <strong>所属增项 · {name(current.addonId)}</strong>
   {onAddon&&<button className="text-button" type="button" onClick={()=>onAddon(current.projectId,current.addonId)}>查看项目增项 <ChevronRight size={14}/></button>}
   {current.baseContractId&&<button className="text-button" type="button" onClick={()=>setSelected(current.baseContractId)}>主合同 · {name(current.baseContractId)} <ChevronRight size={14}/></button>}
  </div>}
  {!current.addonId&&contracts.some((c:R)=>c.baseContractId===current.id)&&<div className="addon33-related"><strong>本合同的增补</strong>
    {contracts.filter((c:R)=>c.baseContractId===current.id).map((c:R)=><button key={c.id} className="text-button" type="button" onClick={()=>setSelected(c.id)}>{c.name} <ChevronRight size={14}/></button>)}
   </div>}<div className="contract-detail-money">{[['合同含税额',Math.round(Number(current.amount)*100)],['已开票净额',contractTotals(current,records).invoiced],['已收付净额',contractTotals(current,records).paid],['尚待收付',contractTotals(current,records).remaining]].map(([l,v])=><div key={String(l)}><small>{l}</small><b>¥ {fmt(Number(v))}</b></div>)}</div><div className="contract-inline"><Btn primary onClick={()=>setEvent({id:uid(),kind:'contractEvent',contractId:current.id,eventType:'invoice',date:day(),number:'',amount:'',color:'蓝字',status:'有效'})}><Plus size={15}/>登记{current.role==='乙方'?'已开':'已收'}发票</Btn><Btn onClick={()=>setEvent({id:uid(),kind:'contractEvent',contractId:current.id,eventType:'payment',date:day(),entryId:'',amount:''})}><Link2 size={15}/>关联{current.role==='乙方'?'收款':'付款'}流水</Btn><Btn onClick={()=>run(async()=>{const r=await bridge().signed(current.id);if(!r.canceled){await reload();refreshSignatures(epoch=>epoch+1);notify(archiveMessage(r,'签署原件已归档，豆包正在后台核验签章'))}})} disabled={busy}><Upload size={15}/>上传签署原件</Btn><AssetButton label="云盘签署件" accept=".pdf,.docx,.jpg,.jpeg,.png" disabled={busy} confirmAI={!standalone} onFile={file=>run(async()=>{const r=await (bridge() as any).signed(current.id,file);if(!r.canceled){await reload();refreshSignatures(epoch=>epoch+1);notify(archiveMessage(r,'签署原件已归档，正在核验签章'))}})}/><Btn onClick={()=>{setSelected('');open('entry',{projectId:current.projectId,contactId:current.contactId,contractId:current.id,addonId:current.addonId,type:current.role==='乙方'?'receive_advance':'prepay_vendor'})}}>登记新收付款</Btn></div><h3 className="contract-section-title">合同历史与凭据</h3><div className="contract-history">{contractTotals(current,records).events.slice().sort((a:R,b:R)=>b.date.localeCompare(a.date)).map((e:R)=><div key={e.id}><span className="contract-history-icon">{e.eventType==='invoice'?<FileText size={18}/>:e.eventType==='payment'?<Link2 size={18}/>:<Paperclip size={18}/>}</span><div><b>{({invoice:(current.role==='乙方'?'开票':'收票')+'登记',payment:'流水关联',version:'填写版归档',signed:'签署原件',note:'跟进备注'} as any)[e.eventType]} {e.number||''} {e.amount?'¥ '+fmt(Math.round(Number(e.amount)*100)):''}</b><p>{e.date} · {e.note||''}{e.color?' · '+e.color+' / '+e.status:''}{e.entryId?' · 原单据 '+(records.find((r:R)=>r.id===e.entryId)?.doc||e.entryId):''}</p>{e.eventType==='signed'&&signatureStatus(e)}{e.outputHash&&<small className="mono">SHA256 {e.outputHash.slice(0,20)}…</small>}</div><div>{(e.attachments||[]).map((f:R)=><AttachmentPeek id={f.id} name={f.name} key={f.id}><Btn onClick={()=>window.filmledger.saveAttachment(f.id)}><Download size={14}/>{f.name}</Btn></AttachmentPeek>)}{['invoice','payment','note'].includes(e.eventType)&&<button className="icon-button" aria-label="更正或撤销此登记" onClick={async()=>{const reason=window.prompt('撤销这条管理登记的原因（不会删除原账务流水）');if(reason?.trim())await mutate([{action:'delete',record:e}],reason)}}><Trash2 size={15}/></button>}</div></div>)}</div><p className="panel-note">发票登记是履约信息，不自动确认收入、成本或税额；请继续在原收支模块按真实业务记账。版本和签署原件只新增、不覆盖。</p></Modal>}
  {event&&current&&<EventEditor value={event} onChange={setEvent} contract={current} records={records} busy={saving} close={()=>setEvent(null)} save={async()=>{if(await mutate([{action:'save',record:event}])){setEvent(null);notify('已关联到合同，原账务未重复记账')}}}/>}
  {templateDelete&&<Modal title={templateUsage(templateDelete,records).length?'这个模板已有合同使用':'确认删除这个模板？'} sub="整理合同模板库" close={()=>{if(!busy&&!saving)setTemplateDelete(null)}}><div className="template-delete-name"><FileText size={24}/><b>{templateDelete.name}</b></div>{templateUsage(templateDelete,records).length?<><p>已被 <b>{templateUsage(templateDelete,records).length} 份合同</b>使用。为保留合同来源，当前不能删除；可以归档，从常用列表隐藏，之后随时恢复。</p><div className="contract-footer"><Btn disabled={busy||saving} onClick={()=>setTemplateDelete(null)}>取消</Btn><Btn primary disabled={busy||saving} onClick={async()=>{if(templateDelete.archived||await archiveTemplate(templateDelete,true))setTemplateDelete(null)}}><Archive size={15}/>{templateDelete.archived?'保持归档并关闭':'归档并隐藏'}</Btn></div></>:<><p>这份模板尚未用于合同，可以从模板库删除。原始文件保留用于审计恢复；已有合同、发票、收付款记录不受影响。</p><p className="panel-note">如误删，可在“公司与设置 → 查看操作记录”找到删除记录并恢复。</p><div className="contract-footer"><Btn disabled={busy||saving} onClick={()=>setTemplateDelete(null)}>取消</Btn><button type="button" className="button danger-solid" disabled={busy||saving} onClick={deleteTemplate}><Trash2 size={15}/>确认删除</button></div></>}</Modal>}
  {aiOpen&&<AIEditor close={()=>setAiOpen(false)} notify={notify}/>}
 </div>;
}

function TemplateEditor({value:t,info,busy,onChange,onAI,onSave,onEditText,close,error}:any){
 const [clause,setClause]=useState<string|null>(null),[clauseError,setClauseError]=useState('');
 async function applyClause(){
  if(!p||clause===null)return;
  try{await onEditText({part:p.part,index:p.index,before:p.text,after:clause});setClause(null);setClauseError('');setStart(-1);setOriginal('')}
  catch(e){setClauseError((e as Error).message)}
 }
const [para,setPara]=useState(info.paragraphs.find((p:R)=>p.text.trim())?.index||0),[part,setPart]=useState('word/document.xml'),[original,setOriginal]=useState(''),[label,setLabel]=useState(''),[start,setStart]=useState(-1),[binding,setBinding]=useState(''),[err,setErr]=useState('');const p=info.paragraphs.find((p:R)=>p.index===para&&p.part===part);const occurrences:number[]=[];if(original&&p){let i=p.text.indexOf(original);while(i>=0){occurrences.push(i);i=p.text.indexOf(original,i+Math.max(1,original.length))}}
 function add(){const at=start>=0?start:occurrences[0];if(!p||at===undefined||!original||!label.trim()){setErr('先选段落，填入原文中的连续文字及字段名称');return;}const f={id:uid(),part,paragraph:para,start:at,original,label,binding,enabled:true};if(t.fields.some((x:R)=>x.part===part&&x.paragraph===para&&at<x.start+x.original.length&&at+original.length>x.start)){setErr('与已有字段重叠，请先移除重复项');return;}onChange({...t,fields:[...t.fields,f]});setOriginal('');setLabel('');setStart(-1);setErr('')}
 return <Modal title="配置合同模板" sub="条款文字与填充字段" close={close} wide><div className="contract-template-head"><F label="模板名称" value={t.name} onChange={(name:string)=>onChange({...t,name})}/><F label="适用我方角色" value={t.role} options={['甲方','乙方','通用']} onChange={(role:string)=>onChange({...t,role})}/><Btn primary disabled={busy||clause!==null} onClick={onAI}><Sparkles size={16}/>{busy?'正在处理…':standalone?(t.recognition?'重新识别模板':'豆包识别模板'):'豆包识别模板（需联网）'}</Btn></div><div className="note"><ShieldCheck size={16}/><div>{standalone?'豆包助手会读取模板中的文字。':'点击识别会将这份合同的文字发给豆包。'}结果需逐项核对，旧示例值也可能成为字段。勾选的字段参与自动填充。修改固定条款时，点选右侧段落。</div></div><div className="template-workspace"><div><h3>待填字段 <span className="badge">{t.fields.length}</span></h3><div className="template-fields">{t.fields.map((f:R,i:number)=><div className="template-field" key={f.id}><div><input aria-label={'启用字段'+(i+1)} type="checkbox" checked={f.enabled!==false} onChange={e=>onChange({...t,fields:t.fields.map((x:R,k:number)=>k===i?{...x,enabled:e.target.checked}:x)})}/><input aria-label={'字段名称'+(i+1)} value={f.label} onChange={e=>onChange({...t,fields:t.fields.map((x:R,k:number)=>k===i?{...x,label:e.target.value}:x)})}/><button className="icon-button" aria-label={'移除字段'+(i+1)} onClick={()=>onChange({...t,fields:t.fields.filter((_:R,k:number)=>k!==i)})}><X size={14}/></button></div><blockquote>原文：{f.original||'空白'}</blockquote><select aria-label={'自动填充映射'+(i+1)} value={f.binding||''} onChange={e=>onChange({...t,fields:t.fields.map((x:R,k:number)=>k===i?{...x,binding:e.target.value}:x)})}>{bindings.map(([v,l])=><option value={v} key={v}>{l}</option>)}</select><small>段落 {f.paragraph} · 位置 {f.start}</small></div>)}</div></div><div><h3>原文定位预览 <small>非Word排版预览</small></h3><div className="template-document">{info.paragraphs.filter((x:R)=>x.text.trim()||t.textEdits?.some((e:R)=>e.index===x.index&&e.part===x.part)).map((x:R)=><p className={x.index===para&&x.part===part?'active':''} key={x.part+x.index} tabIndex={0} role="button" onKeyDown={e=>{if((e.key==='Enter'||e.key===' ')&&clause===null&&!busy){e.preventDefault();setPara(x.index);setPart(x.part);setStart(-1)}}} onClick={()=>{if(clause===null&&!busy){setPara(x.index);setPart(x.part);setStart(-1)}}}><small>{x.part.replace('word/','')} / {x.index}</small>{x.text||'（空段落）'}</p>)}</div><div className="manual-field">{p&&<section className="clause-editor"><h4>条款文字</h4>{clause===null?<><p>{p.text}</p><Btn disabled={busy} onClick={()=>{setClause(p.text);setClauseError('')}}>修改本段文字</Btn></>:<><F label="本段文字" type="textarea" value={clause} rows={5} disabled={busy} onChange={setClause}/>{clauseError&&<p className="form-error" role="alert">{clauseError}</p>}<div className="contract-inline"><Btn disabled={busy} onClick={()=>setClause(null)}>取消</Btn><Btn primary disabled={busy} onClick={applyClause}>应用到模板草稿</Btn></div></>}</section>}<h4>补充填充字段</h4><p>点选上方段落，将其中需要替换的原文复制到下框。</p><F label="原文连续文字" value={original} onChange={(v:string)=>{setOriginal(v);setStart(-1)}}/><F label="字段名称" value={label} onChange={setLabel}/>{occurrences.length>1&&<F label="选择原文出现位置" value={start<0?occurrences[0]:start} options={occurrences.map(i=>[i,'第 '+(i+1)+' 个字符起'])} onChange={(v:string)=>setStart(Number(v))}/>}<F label="自动带入来源" value={binding} options={bindings} onChange={setBinding}/>{err&&<p className="form-error">{err}</p>}<Btn onClick={add} disabled={busy||clause!==null}><Plus size={15}/>添加字段</Btn></div></div></div><div className="contract-footer"><span>{clause!==null?'请先应用本段文字或取消编辑':t.textEdits?.length?'有 '+t.textEdits.length+' 段文字待保存':'保存时核对字段位置'}</span>{error&&<span className="form-error" role="alert">{error}</span>}<Btn primary disabled={busy||clause!==null} onClick={onSave}><Check size={16}/>保存模板</Btn></div></Modal>
}

function ContractEditor({value:c,onChange,records,company,templates,busy,close,onSave}:any){const [stage,setStage]=useState('base'),[missing,setMissing]=useState('');const patch=(k:string,v:any)=>onChange({...c,[k]:v});const t=templates.find((t:R)=>t.id===c.templateId),project=records.find((r:R)=>r.id===c.projectId),contact=records.find((r:R)=>r.id===c.contactId);const fields=(t?.fields||[]).filter((f:R)=>f.enabled!==false);const candidateTemplates=templates.filter((t:R)=>(!t.screening||t.screening.confirmedAt||t.id===c.templateId)&&(!t.archived||t.id===c.templateId)&&(t.role==='通用'||t.role===c.role));
 function autofill(){const safeCompany=company.profileVerified?company:{...company,address:'',bank:''};const values={...c.values};let n=0;for(const f of fields){let v=mappedValue(f.binding,{company:safeCompany,contact,project,role:c.role,contract:c});if(v!==''&&v!==undefined){v=String(v);if(/^(￥|¥|人民币)/.test(f.original)&&!v.startsWith('人民币')&&!v.startsWith('￥')&&!v.startsWith('¥'))v=f.original.match(/^(￥|¥|人民币)/)[0]+v;values[f.id]=v;n++;}}patch('values',values);setMissing(`已带入 ${n} 处。请核对仍保留的旧值、项目描述、日期及大写金额。`)}
 const addons=records.filter((row:R)=>row.kind==='projectAddon'&&row.projectId===c.projectId);
 const mainContracts=records.filter((row:R)=>row.kind==='contract'&&!row.addonId&&row.id!==c.id&&row.projectId===c.projectId&&row.contactId===c.contactId&&row.role===c.role);
 const changeTemplate=(id:string)=>{const t=templates.find((t:R)=>t.id===id);onChange({...c,templateId:id,values:Object.fromEntries((t?.fields||[]).map((f:R)=>[f.id,f.original]))})};
 return <Modal title={records.some((r:R)=>r.id===c.id)?'编辑合同':c.addonId?'新建增补合同':'建立项目合同'} sub="内部编号仅供系统管理，不自动写进Word正文" close={close} wide><div className="contract-editor-tabs">{[['base','1 · 合同资料'],['fill','2 · 填写与核对'],['milestones','3 · 履约计划']].map(([k,l])=><button className={stage===k?'active':''} onClick={()=>setStage(k)} key={k}>{l}</button>)}</div>
  {stage==='base'&&<div className="form-grid"><F label="内部合同编号（系统自动生成）" value={c.code} onChange={()=>{}} readOnly tip="不写入Word，保存时校验唯一；若编号冲突请关闭后重新新建。"/><F label="合同名称" value={c.name} onChange={(v:string)=>patch('name',v)} required/><F label="我方角色" value={c.role} options={['甲方','乙方']} onChange={(v:string)=>onChange({...c,role:v,baseContractId:'',templateId:'',values:{}})} tip="选择我方签约角色后，可用同角色或通用模板。切换角色会重置模板和填写内容。"/><F label="履约状态" value={c.status} options={['草稿','待签署','已签署','履约中','已完结','已终止']} onChange={(v:string)=>patch('status',v)}/><F label="所属项目" value={c.projectId} options={[["","请选择项目"],...records.filter((r:R)=>r.kind==='project').map((r:R)=>[r.id,r.name])]} onChange={(v:string)=>onChange({...c,projectId:v,addonId:'',baseContractId:''})} required/>
  <CompanyField caption={<>对方合作单位<em> *</em></>} lookup={contact?{scene:'verify',keyword:contact.name,creditCode:contact.taxId,label:'核验签约主体'}:undefined}>
   <select aria-label="对方合作单位" value={c.contactId??''} onChange={e=>onChange({...c,contactId:e.target.value,baseContractId:''})} required>
    <option value="">请选择合作方</option>{records.filter((r:R)=>r.kind==='contact').map((r:R)=><option key={r.id} value={r.id}>{r.name}</option>)}
   </select>
  </CompanyField>
  {addons.length>0&&<F label="所属增项" value={c.addonId} options={[["","主项目合同"],...addons.map((row:R)=>[row.id,row.name])]} onChange={(v:string)=>onChange({...c,addonId:v,baseContractId:''})}/>}
  {c.addonId&&mainContracts.length>0&&<F label="关联主合同（选填）" value={c.baseContractId} options={[["","暂不关联"],...mainContracts.map((row:R)=>[row.id,row.name])]} onChange={(v:string)=>patch('baseContractId',v)}/>}
  <F label={c.addonId?'本次增补含税金额（元）':'合同含税总额（元）'} value={c.amount} type="number" min="0" onChange={(v:string)=>patch('amount',v)} required/><F label="实际合同税率（%）" value={c.rate} type="number" min="0" max="100" onChange={(v:string)=>patch('rate',v)} tip="原模板是3%，新业务请按实际约定核对，系统不擅自沿用。"/><F label="首款比例（%）" value={c.depositRate} type="number" min="0" max="100" onChange={(v:string)=>patch('depositRate',v)}/><F label="签约日期（选填）" type="date" value={c.signDate} onChange={(v:string)=>patch('signDate',v)}/><F label="合同正文编号（原文需要时手填）" value={c.bodyNumber} onChange={(v:string)=>patch('bodyNumber',v)} tip="独立于内部编号；模板没有此字段时不会增加编号。"/><F label="使用的Word模板" value={c.templateId} options={[["","可先只建台账，之后选模板"],...candidateTemplates.map((r:R)=>[r.id,r.name+(r.archived?'（已归档，当前合同沿用）':'')])]} onChange={changeTemplate}/><F label="跟进说明" value={c.note} type="textarea" wide onChange={(v:string)=>patch('note',v)}/></div>}
  {stage==='fill'&&<>{!t?<div className="empty"><FileText size={30}/><h3>请先在合同资料选择Word模板</h3></div>:<><div className="contract-fill-head"><div><h3>{t.name}</h3><p>表单初始值来自原件。带入双方资料后，请检查每一处旧值。</p></div><Btn primary onClick={autofill}><Sparkles size={15}/>带入双方资料与金额</Btn></div>{missing&&<div className="note">{missing}</div>}<div className="contract-value-grid">{fields.map((f:R)=><div className="contract-value" key={f.id}><F label={f.label} value={c.values?.[f.id]??f.original} onChange={(v:string)=>patch('values',{...c.values,[f.id]:v})}/><small>原文：<span>{f.original||'空白'}</span></small><span className={'contract-change '+((c.values?.[f.id]??f.original)!==f.original?'changed':'')}>{(c.values?.[f.id]??f.original)!==f.original?'已修改':'沿用原文，请核对'}</span></div>)}</div><p className="panel-note">金额助手只处理已映射的字段；比例、大小写和金额均应核对。长文字可能自然换行或跨页，下载后请在Word检查排版；空值表示清空选中的原文。</p></>}</>}
  {stage==='milestones'&&<><label className="field"><span>添加常用履约节点</span><select value="" onChange={e=>{if(e.target.value)patch('milestones',[...(c.milestones||[]),{id:uid(),name:e.target.value,amount:'0',dueDate:'',condition:'',done:false}]);}}><option value="">请选择预设或继续自定义</option>{['客户预付款','客户尾款','供应商预付款','供应商尾款','交付验收','开票','自定义节点'].map(v=><option key={v}>{v}</option>)}</select></label><div className="note"><Clock size={17}/><div>将“收到甲方回款后通知开票、收到发票后30工作日”等条件写清楚。条件未触发时先留空到期日，系统不会当作签约后30天。</div></div>{(c.milestones||[]).map((m:R,i:number)=><div className="contract-milestone-form" key={i}><F label={'节点'+(i+1)+'名称'} value={m.name} onChange={(v:string)=>patch('milestones',c.milestones.map((x:R,k:number)=>k===i?{...x,name:v}:x))}/><F label="该节点金额（元）" type="number" min="0" value={m.amount} onChange={(v:string)=>patch('milestones',c.milestones.map((x:R,k:number)=>k===i?{...x,amount:v}:x))}/><F label="明确到期日（选填）" type="date" value={m.dueDate} onChange={(v:string)=>patch('milestones',c.milestones.map((x:R,k:number)=>k===i?{...x,dueDate:v}:x))}/><F label="付款条件 / 跟进事项" value={m.condition} onChange={(v:string)=>patch('milestones',c.milestones.map((x:R,k:number)=>k===i?{...x,condition:v}:x))}/><Btn onClick={()=>patch('milestones',c.milestones.filter((_:R,k:number)=>k!==i))}><Trash2 size={15}/>移除节点</Btn></div>)}<Btn onClick={()=>patch('milestones',[...(c.milestones||[]),{name:'',amount:'',dueDate:'',condition:'',done:false}])}><Plus size={15}/>添加履约节点</Btn></>}
  <div className="contract-footer"><span>选择模板不会改变原合同文件；生成的填写版另行归档。</span><Btn disabled={busy} onClick={()=>onSave(false)}>保存合同</Btn><Btn primary disabled={busy||!t} onClick={()=>{setStage('fill');if(window.confirm('请确认所有字段已核对。系统会保存合同并生成新的填写版Word，原件保持不变。'))onSave(true)}}><Download size={15}/>{busy?'正在处理…':'保存并生成Word'}</Btn></div></Modal>
}

function EventEditor({value:e,onChange,contract:c,records,busy,close,save}:any){const isInvoice=e.eventType==='invoice';const types=c.role==='乙方'?[...PAY_IN,...REFUND_OUT]:[...PAY_OUT,...REFUND_IN];const sources=records.filter((r:R)=>r.kind==='entry'&&r.projectId===c.projectId&&r.contactId===c.contactId&&types.includes(r.type));const patch=(k:string,v:any)=>onChange({...e,[k]:v});return <Modal title={isInvoice?'登记实际发票':'关联已有收付款流水'} sub={c.name} close={close}><div className="form-grid">{isInvoice?<><F wide label="关联已入账的发票业务（选填）" value={e.invoiceEntryId} options={[["","独立登记履约发票，不重复记账"],...records.filter((r:R)=>r.kind==='entry'&&r.projectId===c.projectId&&r.contactId===c.contactId&&r.invoice).map((r:R)=>[r.id,r.date+' / '+r.invoice+' / ¥'+r.amount])]} onChange={(id:string)=>{const r=records.find((x:R)=>x.id===id);onChange({...e,invoiceEntryId:id,number:r?.invoice||'',date:r?.date||e.date,
 amount:r?(invoiceAvailableCents(r,records,e.id)/100).toFixed(2):'',attachments:r?.attachments||[]})}}/><F label="发票号码（文本）" value={e.number} onChange={(v:string)=>patch('number',v)}/><F label="发票开具日期" type="date" value={e.date} onChange={(v:string)=>patch('date',v)}/><F label="红蓝字" value={e.color} options={['蓝字','红字']} onChange={(v:string)=>patch('color',v)}/><F label="发票状态" value={e.status} options={['有效','作废']} onChange={(v:string)=>patch('status',v)}/></>:<F wide label="选择同项目、同合作方的流水" value={e.entryId} options={[["","请选择实际收付流水"],...sources.map((s:R)=>{const used=records.filter((x:R)=>x.kind==='contractEvent'&&x.eventType==='payment'&&x.entryId===s.id).reduce((n:number,x:R)=>n+Math.round(Number(x.amount)*100),0);return [s.id,s.date+' / '+s.doc+' / ¥'+s.amount+' / 可分摊 ¥'+fmt(Math.round(Number(s.amount)*100)-used)]})]} onChange={(v:string)=>{const s=sources.find((x:R)=>x.id===v);onChange({...e,entryId:v,date:s?.date||day()})}}/>}<F label={isInvoice?'本合同对应价税合计（正数元）':'分摊至本合同的金额（正数元）'} type="number" min="0.01" value={e.amount} onChange={(v:string)=>patch('amount',v)}/><F label="备注 / 关联说明" value={e.note} onChange={(v:string)=>patch('note',v)}/></div>
 {isInvoice&&e.invoiceEntryId&&<div className="contract-signature-status">
  <small>{e.attachments?.length?'沿用入账发票附件':'关联发票业务暂无附件'}</small>
  {(e.attachments||[]).map((file:R)=><AttachmentPeek id={file.id} name={file.name} key={file.id}><button className="text-button" onClick={()=>window.filmledger.saveAttachment(file.id)}>{file.name}</button></AttachmentPeek>)}
 </div>}<p className="panel-note">{isInvoice?'同一张发票涉及多个合同时只登记本合同的实际分摊部分；红字填正数，系统反向汇总。':'不新增银行收支；同一流水可分摊多个合同，但合计不能超过流水金额。退款按原流水类型反向汇总。'}</p><div className="contract-footer"><Btn primary disabled={busy} onClick={save}><Check size={15}/>保存关联</Btn></div></Modal>}

function AIEditor({close,notify}:any){const [c,setC]=useState<R>({mode:'agent_plan',model:'doubao-seed-2.1-lite',key:''}),[status,setStatus]=useState<R>({}),[busy,setBusy]=useState(false),[error,setError]=useState(''),[loaded,setLoaded]=useState(false),[loadFailed,setLoadFailed]=useState(false);useEffect(()=>{bridge()?.aiStatus().then((r:R)=>{setStatus(r);setC({...c,mode:r.mode,model:r.model})}).catch((e:Error)=>{setError(e.message);setLoadFailed(true)}).finally(()=>setLoaded(true))},[]);async function run(fn:()=>Promise<any>){setBusy(true);setError('');try{await fn()}catch(e:any){setError(e.message)}finally{setBusy(false)}}if(!loaded)return <Modal title="豆包模型设置" sub="读取当前合同识别配置" close={close}><p role="status">正在读取模型配置…</p></Modal>;
 if(loadFailed)return <Modal title="豆包模型设置" sub="配置暂未读取" close={close}><div className="form-error">{error}</div><p className="panel-note">{standalone?'请在「公司与设置 → 豆包助手」检查连接和使用权限。':'请检查小柏与账本是否已完整升级，再关闭此窗口重新打开。'}</p></Modal>;
 if(status.source==='workspace'||standalone)return <Modal title="豆包助手" sub="合同识别" close={close}><div className="note"><ShieldCheck size={17}/><div>{status.configured?'已使用工作台的豆包助手':'请先在「公司与设置」连接豆包助手'}。识别模板时会发送所选模板中的文字，识别后请逐项核对。</div></div><div className="contract-footer"><Btn primary onClick={()=>{close();window.dispatchEvent(new Event('open-assistant-settings'))}}>打开豆包助手设置</Btn></div></Modal>;
 if(status.managed)return <Modal title="豆包合同识别" sub="使用小柏统一模型配置" close={close}><div className="note"><ShieldCheck size={17}/><div>合同字段识别已连接小柏现有的 Agent Plan / 方舟配置。只发送所选模板的文字，沿用整理与总结模型以及现有调用预算。</div></div><p className="contract-ai-status">{status.configured?'● 已读取小柏模型配置':'○ 小柏模型尚未配置'}</p><div className="note"><div>当前模型：<strong>{status.model||'未设置'}</strong><br/>配置来源：小柏管理页 → 连接与设置 → Agent Plan 与模型<br/>预算记录：与小柏共用，调用分类为合同识别。</div></div>{error&&<div className="form-error">{error}</div>}<div className="contract-footer"><a className="button" href="/" target="_blank" rel="noopener noreferrer"><Settings2 size={15}/>打开小柏管理页</a><Btn primary disabled={busy||!status.configured} onClick={()=>run(async()=>{await bridge().aiTest();notify('已读取小柏模型配置；实际授权与识别效果以本次识别结果为准')})}><RefreshCw size={15}/>{busy?'正在读取…':'检查配置'}</Btn></div><p className="panel-note">此处无需再导入配置或填写 API Key。检查配置不会调用付费模型；点识别合同字段才实际发送模板文字。已保存的独立合同凭据继续沿用。</p></Modal>;
 return <Modal title="豆包模型设置" sub="联网识别 · 密钥在本机系统加密保存" close={close}><div className="note"><ShieldCheck size={17}/><div>你的小柏使用 Agent Plan 专属Key，默认模型 doubao-seed-2.1-lite。可直接选小柏 config.json 或小型 cloud-doubao.zip 导入。此处设置用于合同模板识别。发票与凭证沿用小柏管理页的图片分析模型及预算。密钥不写进程序、合同和账套备份。</div></div><p className="contract-ai-status">{status.configured?'● 已配置本机加密凭据':'○ 尚未配置本机凭据'} {status.error||''}</p><Btn onClick={()=>run(async()=>{const s=await bridge().aiImport();if(!s.canceled){setStatus(s);setC({...c,mode:s.mode,model:s.model,key:''});notify('小柏模型配置已导入并加密保存')}})} disabled={busy}><Upload size={15}/>从小柏配置 / 云端包导入</Btn><div className="form-grid contract-ai-form"><F label="API类型" value={c.mode} options={[["agent_plan","Agent Plan 专属Key"],["ark","普通方舟API Key"]]} onChange={(mode:string)=>setC({...c,mode})}/><F label="模型名称（票据识别需支持图片）" value={c.model} onChange={(model:string)=>setC({...c,model})}/><F wide label="API Key（选填；导入后无需重填）" type="password" value={c.key} autoComplete="off" onChange={(key:string)=>setC({...c,key})}/></div>{error&&<div className="form-error">{error}</div>}<div className="contract-footer"><Btn disabled={busy||!c.model||(!c.key&&!status.configured)} onClick={()=>run(async()=>{setStatus(await bridge().aiSave(c));setC({...c,key:''});notify('API设置已加密保存')})}>保存模型与Key</Btn><Btn primary disabled={busy||!status.configured} onClick={()=>run(async()=>{const r=await bridge().aiTest();notify('豆包连接成功：'+r.model)})}><RefreshCw size={15}/>{busy?'正在处理…':'测试基本连接'}</Btn></div><p className="panel-note">合同识别只发送所选模板文字，不发送完整账套。票据识别的模型与预算请在小柏管理页设置；发票上传页会说明图片发送范围。</p></Modal>}
