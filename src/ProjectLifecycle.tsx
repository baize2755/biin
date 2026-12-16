import {AssetButton,adoptedFile} from './AssetButton';
import React,{useEffect,useRef,useState} from 'react';
import {ArrowLeft,CalendarDays,Check,ChevronRight,FileText,MoreHorizontal,Plus,RefreshCw,Upload,X} from 'lucide-react';
import {money} from '../lib/ledger.mjs';
import {ProjectSchedule, QuoteBreakdown} from './ProjectViews';
import {scheduleDayLabel} from './ProjectDisplay';
type Row=Record<string,any>;
const standalone=typeof window!=='undefined'&&!!(window as any).BAICE_STANDALONE;
const PHASES:Row={creative:'创意脚本',preproduction:'前期筹备',shoot:'拍摄',edit:'剪辑',finish:'后期制作',delivery:'交付',custom:'自定义'};
const ANCHORS:Row={shootStart:'计划开拍',shootEnd:'计划拍摄结束',editLock:'计划定剪',plannedDelivery:'计划交付',actualDelivery:'实际交付',acceptedAt:'实际验收',invoiceAt:'实际收票/开票',signedAt:'合同签署',manual:'指定日期'};
const TYPES:Row={timeline:'制片排期',quote:'客户报价单',cost:'供应商成本表',terms:'合同付款条款'};
const CATEGORY:Row={receivable:'客户应收',payable:'供应商应付',invoice:'开票',acceptance:'交付验收',custom:'其他履约'};
const api=()=>{const p=(window.filmledger as any)?.projects;if(!p?.startJob)throw Error('此功能需要云端2.0.2，请先升级云端并刷新页面');return p;};
const rawMoney=(n:any)=>n===null||n===undefined?'':(n/100).toFixed(2);
export async function uploadProjectFile(file:File){if(file.size>24*1024*1024)throw Error('文件须小于24MB');const r=await window.filmledger.attach({bytes:new Uint8Array(await file.arrayBuffer()),name:file.name,mime:file.type||({'pdf':'application/pdf','doc':'application/msword','docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','png':'image/png','jpg':'image/jpeg','jpeg':'image/jpeg','webp':'image/webp'} as Row)[file.name.split('.').at(-1)?.toLowerCase()||'']||'application/octet-stream'});if(r.status!==200)throw Error(r.body.error||'上传未完成');return r.body;}
function Field({label,value,onChange,type='text',options,hint}:any){return <label className="lc-field"><span>{label}</span>{options?<select aria-label={label} value={value??''} onChange={e=>onChange(e.target.value)}>{options.map((o:any)=><option key={o[0]} value={o[0]}>{o[1]}</option>)}</select>:type==='textarea'?<textarea aria-label={label} value={value??''} onChange={e=>onChange(e.target.value)}/>:<input aria-label={label} type={type} value={value??''} step={type==='number'?'0.01':undefined} onChange={e=>onChange(e.target.value)}/>} {hint&&<small>{hint}</small>}</label>}
function Tick({label,value,onChange}:any){return <label className="lc-tick"><input type="checkbox" checked={!!value} onChange={e=>onChange(e.target.checked)}/><span>{label}</span></label>}
function Empty({title,description}:any){return <div className="lc-empty"><CalendarDays size={28}/><h3>{title}</h3><p>{description}</p></div>}
function jobStatus(job:Row) {
  if (job.state==='queued') return '排队中';
  if (job.state==='ready') return '待核对';
  if (job.state==='failed') return '识别中断';
  return [job.stage||'读取原件',job.total>0&&job.completed+'/'+job.total].filter(Boolean).join(' · ');
}

function SavedDocumentBody({projectId, doc, onClause}: {
  projectId:string; doc:Row; onClause?:(clause:Row)=>void
}) {
  const [opened,setOpened]=useState(false), [body,setBody]=useState<Row|null>(null), [error,setError]=useState('');
  useEffect(()=>{
    if (!opened || body) return;
    let active=true;
    setError('');
    api().document(projectId,doc.id).then((record:Row)=>{
      if(active)setBody(record.payload);
    }).catch((failure:Error)=>{if(active)setError(failure.message);});
    return()=>{active=false;};
  },[opened,projectId,doc.id]);
  return <details className="lc-document-details" onToggle={e=>setOpened(e.currentTarget.open)}>
    <summary>{['quote','cost'].includes(doc.documentType)?'查看分类明细':'查看识别内容与依据'}</summary>
    {opened && (error ? <p role="alert">{error}。可关闭后再展开。</p> : body ? <>
      {body.sourceNote&&<p>{body.sourceNote}</p>}
      {(body.warnings||[]).map((w:string,i:number)=><p className="lc-warning" key={i}>{w}</p>)}
      {doc.documentType==='timeline'&&<ProjectSchedule tasks={body.tasks||[]}/>}
      {['quote','cost'].includes(doc.documentType)&&<QuoteBreakdown rows={body.items||[]}/>}
      {(body.clauses||[]).map((c:Row)=><div className="lc-card" key={c.id}>
        <b>{c.title}</b><p>{c.source}</p>
        {c.reviewNote&&<p className="lc-warning">{c.reviewNote}</p>}
        {onClause&&<button className="text-button" onClick={()=>onClause(c)}>据此建立履约规则</button>}
      </div>)}
    </> : <p role="status">读取资料版本…</p>)}
  </details>;
}

export default function ProjectLifecycle({projectId,pendingFileId='',limited=false,canEdit=true,onClose,onChanged}:any){
 const [data,setData]=useState<Row|null>(null),[tab,setTab]=useState('timeline'),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[form,setForm]=useState<Row|null>(null),[preview,setPreview]=useState<Row|null>(null),[draft,setDraft]=useState<Row>({}),[options,setOptions]=useState<Row>({}),[menu,setMenu]=useState(false);
 const [jobs,setJobs]=useState<Row[]>([]),[jobsEpoch,refreshJobs]=useState(0),[reviewEdit,setReviewEdit]=useState<{key:string;id:string}|null>(null);
 const editRef=useRef<HTMLDivElement>(null);
 const alive=useRef(true),fileRef=useRef<HTMLInputElement>(null),started=useRef(false),reviewRef=useRef<HTMLDivElement>(null);
 async function load(){const d=await api().overview(projectId);if(alive.current)setData(d);return d;}
 async function run(fn:()=>Promise<void>){if(busy)return;setBusy(true);setError('');try{await fn();}catch(e:any){if(alive.current)setError(e.message);}finally{if(alive.current)setBusy(false);}}
 useEffect(()=>{alive.current=true;run(async()=>{await load();if(!limited&&canEdit&&pendingFileId&&!started.current&&(!standalone||(window as any).BAICE_AI)){started.current=true;await recognize(pendingFileId,'timeline');}});return()=>{alive.current=false;};},[projectId]);
 useEffect(()=>{
   if(limited)return;
   let stopped=false, fetching=false;
   let timer:ReturnType<typeof setTimeout>|undefined;
   async function check(){
     clearTimeout(timer);
     if(stopped||fetching||document.hidden)return;
     fetching=true;
     let again=false;
     try{
       const result=await api().jobs(projectId);
       if(stopped)return;
       setJobs(result.jobs);
       again=result.jobs.some((job:Row)=>['queued','running'].includes(job.state));
     }catch{
       // The next focus or explicit refresh resumes status reads.
     }finally{
       fetching=false;
       if(!stopped&&again&&!document.hidden)timer=setTimeout(check,3000);
     }
   }
   check();
   document.addEventListener('visibilitychange',check);
   window.addEventListener('focus',check);
   return()=>{
     stopped=true;
     clearTimeout(timer);
     document.removeEventListener('visibilitychange',check);
     window.removeEventListener('focus',check);
   };
 },[projectId,jobsEpoch,limited]);
 useEffect(()=>{
   if(reviewEdit)editRef.current?.querySelector('input')?.focus();
 },[reviewEdit]);
 useEffect(()=>{if(!form&&!preview)return;const host=reviewRef.current;host?.querySelector<HTMLElement>('button,input,select')?.focus();const key=(e:KeyboardEvent)=>{if(e.key==='Tab'&&host){const els=Array.from(host.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled])'));if(e.shiftKey&&document.activeElement===els[0]){e.preventDefault();els.at(-1)?.focus();}else if(!e.shiftKey&&document.activeElement===els.at(-1)){e.preventDefault();els[0]?.focus();}}};host?.addEventListener('keydown',key);return()=>host?.removeEventListener('keydown',key);},[!!form,!!preview]);
 const plan=data?.plan||{},finance=data?.finance||{},docs:Row[]=data?.documents||[],nodes:Row[]=data?.nodes||[],tasks:Row[]=(plan.tasks||[]).filter((t:Row)=>!t.archived);
 const pendingTimeline=standalone&&!limited&&canEdit&&data&&data.project?.id===projectId
  ?(data.project.attachments||[]).find((file:Row)=>file.id===(pendingFileId||data.project.pendingTimelineFileId))
  :null;
 const offerTimeline=pendingTimeline&&!pendingFileId&&(window as any).BAICE_AI&&!jobs.some(job=>job.type==='timeline'&&job.fileId===pendingTimeline.id)
  &&!docs.some(doc=>doc.documentType==='timeline'&&doc.attachments?.some((file:Row)=>file.id===pendingTimeline.id));
 const activeDocument=(id:string)=>[plan.activeDocuments?.timeline,plan.activeDocuments?.quote,...Object.values(plan.activeDocuments?.costs||{}),...Object.values(plan.activeDocuments?.terms||{})].includes(id);
 const label=(id:string)=>data?.contacts.find((r:Row)=>r.id===id)?.name||data?.contracts.find((r:Row)=>r.id===id)?.name||'未关联';
 const p=(key:string,value:any)=>setForm(f=>({...f,[key]:value}));
 const input=(key:string,label:string,type='text',opts:Row={})=><Field key={key} label={label} value={form?.[key]} type={type} onChange={(v:any)=>p(key,v)} {...opts}/>;
 const select=(key:string,label:string,entries:Row[])=>input(key,label,'text',{options:[['','请选择'],...entries.map(r=>[r.id,r.name||r.title])]});
 function open(kind:string,seed:Row={}){if(!canEdit||(limited&&kind!=='task'))return;setError('');const defaults:Row={task:{phase:'custom',startDate:'',endDate:'',done:false,remind:false},node:{preset:'custom',category:'custom',anchor:'manual',offsetDays:'0',calendarMode:'calendar',amountMode:'fixed',status:'open',conditions:[]},import:{documentType:'timeline'},anchor:{anchor:'actualDelivery'},budget:{},commitment:{status:'draft'},allocation:{},payment:{allocations:[]},policy:{remindersEnabled:plan.remindersEnabled!==false,holidays:(plan.calendar?.holidays||[]).join('\n'),workdays:(plan.calendar?.workdays||[]).join('\n')}};setForm({...defaults[kind],...(kind==='node'&&seed.preset?data?.presets.find((r:Row)=>r.id===seed.preset):{}),...seed,kind,mutationId:crypto.randomUUID()});}
 async function command(action:string,input:Row,mutationId=crypto.randomUUID()){const d=await api().command({projectId,revision:data?.revision,action,input,mutationId});if(!alive.current)return;setData(d);setForm(null);setNotice(action==='deleteDocument'?'资料版本已删除':'已保存，关联日期与费控已更新');await onChanged();}
 function submitted(job:Row) {
   if(!alive.current)return;
   setJobs(rows=>[job,...rows.filter(row=>row.id!==job.id)]);
   setForm(null);
   setTab('documents');
   setNotice('识别任务已提交。你可以离开，回来在资料版本核对结果。');
   refreshJobs(epoch=>epoch+1);
 }
 async function recognize(fileId:string,type:string) {
   const result=await api().startJob({projectId,fileId,documentType:type});
   submitted(result.job);
 }
 async function chooseFile(file:File) {
   await run(async()=>{
     if(file.size>24*1024*1024)throw Error('文件须小于24MB');
     const type=form?.documentType||'timeline';
     const year=type==='timeline'?(form?.scheduleYear||''):'';
     if(year&&!/^20\d{2}$/.test(year))throw Error('请填写四位排期年份，或留空由原件判断');
     const result=await api().upload(file,projectId,type,year);
     submitted(result.job);
   });
 }
 async function openJob(job:Row) {
   await run(async()=>{
     const result=await api().preview(job.id);
     if(!alive.current)return;
     setPreview(result);
     setDraft(result.editable);
     setOptions({confirmed:false,contractId:data?.contractFiles?.find((file:Row)=>file.id===job.fileId)?.contractId||''});
     setReviewEdit(null);
     setNotice('');
   });
 }
 function changeReview(key:string,value:string) {
   if(!reviewEdit)return;
   setDraft(current=>({...current,[reviewEdit.key]:current[reviewEdit.key].map((row:Row)=>
     row.id===reviewEdit.id?{...row,[key]:value}:row)}));
 }
 function reviewEditor(key:string) {
   if(reviewEdit?.key!==key)return null;
   const row=(draft[key]||[]).find((entry:Row)=>entry.id===reviewEdit.id);
   if(!row)return null;
   return <div ref={editRef} className="lc-inline-editor">
     <header><b>{key==='tasks'?'核对制片节点':'核对费用明细'}</b>
       <button className="text-button" onClick={()=>setReviewEdit(null)}>完成调整</button></header>
     {key==='tasks'?<>
       <Field label="节点名称" value={row.title} onChange={(v:string)=>changeReview('title',v)}/>
       <Field label="制片阶段" value={row.phase} options={Object.entries(PHASES)} onChange={(v:string)=>changeReview('phase',v)}/>
       <div className="lc-form-grid">
         <Field label="计划开始" type="date" value={row.startDate} onChange={(v:string)=>changeReview('startDate',v)}/>
         <Field label="计划结束" type="date" value={row.endDate} onChange={(v:string)=>changeReview('endDate',v)}/>
       </div>
     </>:<>
       <Field label="费用名称" value={row.name} onChange={(v:string)=>changeReview('name',v)}/>
       <Field label="分类" value={row.category} onChange={(v:string)=>changeReview('category',v)}/>
       <Field label="金额（元，未知可留空）" type="number" value={row.amount} onChange={(v:string)=>changeReview('amount',v)}/>
     </>}
     <small>{row.source} {row.note}</small>
   </div>;
 }
 async function saveForm(){if(!form)return;const f=form;await run(async()=>{switch(f.kind){
 case 'task':await command('saveTask',{...f},f.mutationId);break;
 case 'node':if(!/^-?\d+$/.test(String(f.offsetDays??'')))throw Error('请按合同填写前后天数');await command('saveNode',{...f,offsetDays:Number(f.offsetDays),percent:Number(f.percent),amount:f.amount||''},f.mutationId);break;
 case 'anchor':await command('setAnchor',{anchor:f.anchor,date:f.date||'',contractId:f.contractId||''},f.mutationId);break;
 case 'budget':await command('saveBudgetLine',{...f},f.mutationId);break;
 case 'etc':await command('setEtc',{amount:f.amount},f.mutationId);break;
 case 'commitment':await command('saveCommitment',{...f},f.mutationId);break;
 case 'allocation':await command('allocateCost',{...f},f.mutationId);break;
 case 'payment':await command('matchPayment',{id:f.id,allocations:f.allocations},f.mutationId);break;
 case 'activate':await command('activateBudget',{...f},f.mutationId);break;
 case 'policy':await command('setPolicy',{remindersEnabled:f.remindersEnabled,calendar:{holidays:f.holidays.split(/[\s,，]+/).filter(Boolean),workdays:f.workdays.split(/[\s,，]+/).filter(Boolean)}},f.mutationId);break;
 }});}
 function usePreset(id:string){const preset=data?.presets.find((r:Row)=>r.id===id);if(preset)setForm(f=>({...f,...preset,preset:id,id:f?.id||'',title:preset.name,offsetDays:String(preset.offsetDays),conditions:preset.conditions||[]}));}
 async function confirmImport(){await run(async()=>{const d=await api().confirm({...options,projectId,importId:preview?.importId,revision:preview?.revision,editedPayload:draft});if(!alive.current)return;setData(d);setPreview(null);setReviewEdit(null);setTab('documents');setNotice('新版本已保存');refreshJobs(epoch=>epoch+1);await onChanged();});}
 const listCard=(title:string,sub:string,amount:any,onClick:()=>void,status='')=><button className="lc-card lc-row" onClick={onClick}><span><b>{title}</b><small>{sub}</small>{amount&&<strong>{amount}</strong>}</span><span className="lc-row-end">{status&&<em>{status}</em>}<ChevronRight size={19}/></span></button>;
 return <div className="lc-workspace" role="dialog" aria-modal="true" aria-label="项目全周期管理"><header className="lc-header"><button className="icon-button" aria-label="返回项目" disabled={busy} onClick={onClose}><ArrowLeft size={22}/></button><div><small>{data?.project.code||'项目'} · 全周期管理</small><h1>{data?.project.name||'正在读取项目'}</h1></div><button className="icon-button" title="刷新项目" disabled={busy} onClick={()=>{run(async()=>{await load();});refreshJobs(epoch=>epoch+1);}}><RefreshCw size={19}/></button>{!limited&&canEdit&&<div className="lc-more"><button className="icon-button" aria-label="更多项目操作" onClick={()=>setMenu(!menu)}><MoreHorizontal/></button>{menu&&<div className="lc-menu">{[['import','导入项目资料'],['anchor','记录交付 / 验收'],['policy','小柏提醒与工作日历']].map(([k,t])=><button key={k} onClick={()=>{setMenu(false);open(k);}}>{t}</button>)}</div>}</div>}</header>
 <div className="lc-content">{error&&<div className="lc-error" role="alert">{error} <button onClick={()=>run(async()=>{await load();if(preview){const r=await api().preview(preview.importId);setPreview(r);}})}>刷新数据并保留填写</button></div>}{notice&&<div className="lc-notice" role="status">{notice}<button aria-label="关闭提示" onClick={()=>setNotice('')}><X size={14}/></button></div>}
 <nav className="lc-tabs" aria-label="项目管理分区">{(limited?[['timeline','制片排期']]:[['timeline','制片排期'],['nodes','商务履约'],['finance','报价费控'],['documents','资料版本']]).map(([k,t])=><button key={k} aria-current={tab===k?'page':undefined} className={tab===k?'active':''} onClick={()=>{setTab(k);if(k==='documents')refreshJobs(epoch=>epoch+1);}}>{t}</button>)}</nav>
 {data&&<><div className="lc-section-head"><div><h2>{tab==='timeline'?'制片日历':tab==='nodes'?'商务履约':tab==='finance'?'报价与成本':'项目资料'}</h2><p>{tab==='timeline'?'制片计划独立保存；新版本会保留人工调整。':tab==='nodes'?'日期跟随规则；真实收付款需匹配账务。':tab==='finance'?'客户报价与供应商成本分别管理，统一按账务成本比较。':'豆包识别 → 人工核对 → 确认版本，原件始终保留。'}</p></div>{canEdit&&<button className="button primary" disabled={busy} onClick={()=>open(tab==='timeline'?'task':tab==='nodes'?'node':tab==='finance'?'import':'import',tab==='finance'?{documentType:'quote'}:{})}><Plus size={16}/>{tab==='timeline'?'添加制片节点':tab==='nodes'?'新建履约节点':'导入资料'}</button>}</div>
 {tab==='timeline'&&offerTimeline&&<article className="lc-card lc-job-card">
   <div style={{minWidth:0,overflowWrap:'anywhere'}}><h3>{pendingTimeline.name}</h3><small>原件已保存。点击识别会发送这份文件的内容给豆包助手，核对后再更新排期。</small></div>
   <button type="button" className="button" disabled={busy} onClick={()=>run(()=>recognize(pendingTimeline.id,'timeline'))}>豆包识别排期</button>
 </article>}
 {tab==='timeline'&&<><div className="lc-anchor-strip lc-schedule-anchors">{['shootStart','shootEnd','editLock','plannedDelivery'].map(k=><div key={k}><small>{ANCHORS[k]}</small><b>{data.anchors[k]?scheduleDayLabel(data.anchors[k]):'未确定'}</b></div>)}</div>
   {tasks.length?<ProjectSchedule tasks={tasks} onTask={canEdit?(task=>open('task',task)):undefined}/>:
     <Empty title="还没有制片排期" description="导入制片时间表，或手动添加节点。"/>}
 </>}
 {tab==='nodes'&&<><div className="lc-anchor-strip">{['actualDelivery','acceptedAt','invoiceAt'].map(k=><div key={k}><small>{ANCHORS[k]}</small><b>{data.anchors[k]||'尚未记录'}</b></div>)}</div>{nodes.length?nodes.map(n=><article className="lc-card" key={n.id}><div className="lc-card-top"><div><small>{CATEGORY[n.category]} · {n.contractId?label(n.contractId):'项目节点'}</small><h3>{n.title}</h3></div><details className="lc-more"><summary aria-label="节点操作"><MoreHorizontal size={20}/></summary><div className="lc-menu"><button onClick={()=>open('node',{...n,amount:rawMoney(n.amountCents)})}>编辑规则</button>{['receivable','payable'].includes(n.category)&&<button onClick={()=>open('payment',{id:n.id,allocations:(n.entryAllocations||[]).map((a:Row)=>({...a,amount:rawMoney(a.amountCents)})),title:n.title})}>匹配真实收付款</button>}<button onClick={()=>run(()=>command('setNodeState',{id:n.id,status:n.status==='done'?'open':'done',remindersMuted:n.remindersMuted}))}>{n.status==='done'?'继续跟进':'完成跟进'}</button><button onClick={()=>run(()=>command('setNodeState',{id:n.id,status:n.status==='cancelled'?'open':'cancelled'}))}>{n.status==='cancelled'?'恢复节点':'取消节点'}</button></div></details></div><div className="lc-node-facts"><b>{n.dueDate||'等待实际条件'}</b><strong>{n.amountCents!==null?'¥ '+money(n.amountCents):'金额待确认'}</strong></div><p>{ANCHORS[n.anchor]} {n.offsetDays>0?'+':''}{n.offsetDays||0} {n.calendarMode==='working'?'工作日':'自然日'}{n.conditions?.length?'；同时要求 '+n.conditions.map((k:string)=>ANCHORS[k]).join('、'):''}{n.dueOverride?' · 已人工指定日期':''}</p>{n.waiting?.length>0&&<p className="lc-warning">尚缺：{n.waiting.map((k:string)=>ANCHORS[k]).join('、')}</p>}<small>{n.status==='cancelled'?'已取消':n.refundReview?'有退款，需复核':n.settlementStatus==='paid'?'实际收付款已匹配':n.allocatedCents?'已匹配 ¥'+money(n.allocatedCents):n.status==='done'?'已跟进，实际款项仍待匹配':'等待跟进'} · {n.dateBasis==='planned'?'计划基准':'实际条件 / 人工日期'}</small>{n.source&&<details><summary>条款依据</summary><p>{n.source}</p></details>}</article>):<Empty title="从预设或合同条款开始" description="可选开拍前预付款、交付后尾款、验收且收票后付款，也可完全自定义。默认天数只是示例，需按合同确认。"/>}</>}
 {tab==='finance'&&<>{docs.filter(d=>['quote','cost'].includes(d.documentType)&&activeDocument(d.id)).map(d=><article className="lc-card" key={d.id}>
   <small>{TYPES[d.documentType]} · V{d.version}</small><h3>{d.title}</h3>
   <SavedDocumentBody projectId={projectId} doc={d}/>
 </article>)}{!!finance.networkBudgetCents&&<section className="lc-card"><b>执行预算含协作委托 ¥ {money(finance.networkBudgetCents)}</b><p>{finance.budgetSource==='approved_plan'?'已批准预算行':'原制作预算'} ¥ {money(finance.baseBudgetCents)} ＋ 已接单与已批准另计费用。委托仅增加预算额度，实际成本和成本承诺仍需按本地凭据记账、归集。</p></section>}<div className="lc-metrics">{[['项目参考含税额','quoteGrossCents'],['制作预算','budgetCents'],['已入账成本','actualCents'],['待履行承诺','committedCents'],['剩余未承诺估算','etcCents'],['完工成本预测','forecastCents']].map(([t,k])=><div className={k==='forecastCents'&&finance.varianceCents<0?'over':''} key={k}><small>{t}</small><strong>¥ {money(finance[k]||0)}</strong>{k==='quoteGrossCents'&&!!finance.provisionalAddonCents&&<small>含报价暂计 ¥ {money(finance.provisionalAddonCents)}</small>}</div>)}</div><div className="lc-card"><h3>{finance.varianceCents<0?'预计超预算':'预算剩余空间'} ¥ {money(Math.abs(finance.varianceCents||0))}</h3><p>完工预测 = 已入账成本 + 已批准且未被成本核销的承诺 + 剩余未承诺估算。</p><p className="lc-warning">未归集成本 ¥ {money(finance.unallocatedCents||0)}。如同一费用已入账但未关联承诺，预测可能暂时重复，先完成成本归集。</p><small>{finance.budgetSource==='project_reference'?'预算采用项目资料中的参考值；确认供应商成本表后，可建立费用分项。':'预算采用已编制费用分项。'} 客户报价不作为供应商预算。</small></div>
 <div className="lc-section-head"><h3>预算与成本归集</h3><details className="lc-more"><summary>编制预算 / 估算</summary><div className="lc-menu"><button onClick={()=>open('budget')}>增加预算行</button><button onClick={()=>open('etc',{amount:rawMoney(finance.etcCents)})}>更新剩余未承诺估算</button><button onClick={()=>open('allocation')}>归集已入账成本</button><button onClick={()=>open('activate',{taxHandling:'gross_as_cost',taxRate:'0'})}>从供应商成本表建立预算</button></div></details></div>
 <div className="lc-table-wrap"><table><thead><tr><th>预算分类</th><th>预算</th><th>实际成本</th><th>未履行承诺</th></tr></thead><tbody>{(finance.lines||[]).map((l:Row)=><tr key={l.id} onClick={()=>open('budget',{...l,amount:rawMoney(l.amountCents)})} tabIndex={0} onKeyDown={e=>e.key==='Enter'&&open('budget',{...l,amount:rawMoney(l.amountCents)})}><td><b>{l.name}</b><small>{l.category}</small></td><td>{money(l.amountCents)}</td><td>{money(l.actualCents)}</td><td>{money(l.remainingCommittedCents)}</td></tr>)}</tbody></table></div>
 <div className="lc-section-head"><h3>成本承诺</h3><button className="text-button" onClick={()=>open('commitment')}>登记承诺</button></div>{(finance.commitments||[]).map((c:Row)=><React.Fragment key={c.id}>{listCard(c.name,label(c.contactId)+' · '+(c.status==='approved'?'已批准':c.status==='draft'?'草稿':'已取消'),'¥ '+money(c.amountCents)+' · 未核销 ¥'+money(c.remainingCents),()=>open('commitment',{...c,amount:rawMoney(c.amountCents)}))}</React.Fragment>)}
 <details className="lc-card"><summary>已归集成本 · {(plan.allocations||[]).length} 笔</summary>{(plan.allocations||[]).map((a:Row)=><div className="lc-allocation" key={a.id}><span>{finance.costs.find((c:Row)=>c.entryId===a.entryId)?.record.doc||a.entryId} · {finance.lines.find((l:Row)=>l.id===a.lineId)?.name} · ¥{money(a.amountCents)}</span><button onClick={()=>run(()=>command('removeAllocation',{id:a.id}))}>撤销归集</button></div>)}</details></>}
 {tab==='documents'&&<>
   {!!jobs.length&&<div className="lc-job-list"><h3>识别任务</h3>{jobs.map(job=><article className="lc-card lc-job-card" key={job.id}>
     <div><h3>{job.fileName}</h3><small>{TYPES[job.type]} · {jobStatus(job)}</small>
       {job.error&&<p className="lc-warning">{job.error}</p>}</div>
     {job.state==='ready'&&<button className="button" disabled={busy} onClick={()=>openJob(job)}>核对结果</button>}
     {job.state==='failed'&&<button className="button" disabled={busy} onClick={()=>run(async()=>submitted((await api().retry(job.id)).job))}>继续识别</button>}
   </article>)}</div>}
   {!docs.length&&<Empty title="还没有确认的资料" description="同一类型的新版本会保留旧版本与原件；供应商成本表按供应商分别管理。"/>}{docs.map(d=><article className="lc-card" key={d.id}><div className="lc-card-top"><div><small>{TYPES[d.documentType]} · V{d.version} {activeDocument(d.id)?'· 当前采用':''} {d.contactId?'· '+label(d.contactId):''}</small><h3>{d.title}</h3></div><details className="lc-more"><summary aria-label="资料操作"><MoreHorizontal/></summary><div className="lc-menu"><button onClick={()=>window.filmledger.saveAttachment(d.attachments[0].id)}>下载原件</button>
 <button onClick={()=>{if(window.confirm('删除此资料版本？它会移出列表并取消当前采用。已确认的预算、人工排期和履约记录会保留。'))
   run(()=>command('deleteDocument',{documentId:d.id,confirmed:true}));}}>删除此版本</button><button onClick={()=>{if(window.confirm('切换至此历史版本？手动调整会继续保留，预算与真实交付不会自动变化。'))run(()=>command('restoreDocument',{documentId:d.id,confirmed:true}));}}>采用此版本</button>{d.documentType==='quote'&&plan.activeDocuments.quote===d.id&&<button onClick={()=>{if(window.confirm('采用本报价确认金额更新项目参考额？已签合同不会修改。'))run(()=>command('adoptQuoteAmount',{confirmed:true}));}}>采用报价为项目参考金额</button>}{d.documentType==='cost'&&<button onClick={()=>open('activate',{documentId:d.id,taxHandling:'gross_as_cost',taxRate:'0'})}>建立供应商预算</button>}</div></details></div><p>{d.acceptedTotalCents!==null?'确认金额 ¥'+money(d.acceptedTotalCents)+' · '+d.totalLabel:'已确认结构化资料'}</p><small>{d.createdAt.slice(0,16).replace('T',' ')} · 豆包 {d.model} · 原件 {d.attachments[0]?.name}</small><SavedDocumentBody projectId={projectId} doc={d} onClause={c=>open('node',{
   ...c,id:'',title:c.title,preset:c.preset,contractId:d.contractId,
   offsetDays:c.offsetDays==null?'':String(c.offsetDays),amountMode:c.percent==null?'fixed':'percent',
   amount:rawMoney(c.amountCents),percent:c.percent??'',status:'open'
 })}/></article>)}</>}
 </>}{busy&&!form&&!preview&&<div className="lc-notice" role="status">正在提交，请稍候。</div>}</div>
 {(form||preview)&&<div className="lc-sheet-overlay"><section ref={reviewRef} className={'lc-sheet '+(preview?'lc-review':'')} role="dialog" aria-modal="true" aria-label={preview?'核对豆包识别结果':'项目操作'}><header><div><small>{preview?'豆包识别 · 确认前不会改动计划':'项目全周期'}</small><h2>{preview?preview.title||'核对 '+TYPES[preview.type]:({task:'制片节点',node:'商务履约规则',import:'导入项目资料',anchor:'记录实际事件',budget:'预算费用行',etc:'剩余未承诺估算',commitment:'成本承诺',allocation:'归集实际成本',payment:'匹配真实收付款',activate:'从成本表建立预算',policy:'提醒与工作日历'} as Row)[form?.kind]}</h2></div><button className="icon-button" disabled={busy} aria-label="关闭表单" onClick={()=>{if(window.confirm('返回会放弃本次未保存的填写，确认返回？')){setForm(null);setPreview(null);}}}><X size={22}/></button></header><div className="lc-sheet-body">
 {error&&<div className="lc-error" role="alert">{error}<button disabled={busy} onClick={()=>run(async()=>{await load();if(preview)setPreview(await api().preview(preview.importId));})}>刷新版本并保留填写</button></div>}
 {preview?<><p>{preview.file.name} · 豆包 {preview.model}</p>
 <button className="text-button" onClick={()=>window.filmledger.saveAttachment(preview.file.id)}>下载原件</button>{!!preview.reconciliation.warnings?.length&&<details className="lc-card lc-document-details">
   <summary>核对提示 · {preview.reconciliation.warnings.length} 条</summary>
   {preview.reconciliation.warnings.map((w:string,i:number)=><p key={i} className="lc-warning">{w}</p>)}
 </details>}{preview.comparison&&<div className="lc-notice">新增 {preview.comparison.added.length} 项 · 变化 {preview.comparison.changed.length} 处 · 不再出现 {preview.comparison.removed.length} 项 · 保留人工调整 {preview.comparison.conflicts.length} 处{preview.comparison.changed.map((c:Row,i:number)=><p key={'change-'+i}>{c.title}：{c.field} {String(c.before)} → {String(c.after)}</p>)}{preview.comparison.removed.map((c:Row,i:number)=><p key={'removed-'+i}>{c.title}：新版本未出现，将归档来源节点</p>)}{preview.comparison.conflicts.map((c:Row,i:number)=><p key={i}>{c.title}：保留 {String(c.kept)}；新版建议 {String(c.proposed)}</p>)}</div>}
 {preview.type==='timeline'&&draft.sourceNote&&<p className="lc-muted">{draft.sourceNote}</p>}
 {preview.type==='timeline'&&<>{reviewEditor('tasks')}<ProjectSchedule tasks={draft.tasks||[]}
   onTask={task=>setReviewEdit({key:'tasks',id:String(task.id)})}/></>}
 {['quote','cost'].includes(preview.type)&&<><h3>选择采用金额</h3>{(draft.totals||[]).map((t:Row)=><label className="lc-tick" key={t.id}><input type="radio" name="accepted-total" checked={options.totalId===t.id} onChange={()=>setOptions({...options,totalId:t.id,acceptedTotal:''})}/><span>{t.label} · ¥ {t.amount}<small>{t.source} · {t.taxIncluded===true?'含税':t.taxIncluded===false?'未税':'税口径待核对'}</small></span></label>)}<Field label="或人工确认总额（元）" value={options.acceptedTotal} type="number" onChange={(v:string)=>setOptions({...options,totalId:'',acceptedTotal:v})}/>{preview.type==='cost'&&<Field label="对应供应商" value={options.contactId} options={[['','请选择供应商'],...(data?.contacts||[]).map((r:Row)=>[r.id,r.name])]} onChange={(v:string)=>setOptions({...options,contactId:v})}/>}<Field label="采用总额的税口径" value={options.totalTaxIncluded||'source'} options={[['source','沿用原文标识 / 待确认'],['gross','含税总额'],['net','未税金额']]} onChange={(v:string)=>setOptions({...options,totalTaxIncluded:v})}/>{reviewEditor('items')}<QuoteBreakdown rows={draft.items||[]}
   onItem={row=>setReviewEdit({key:'items',id:String(row.id)})}/></>}
 {preview.type==='terms'&&<><Field label="对应合同" value={options.contractId} options={[['','请选择本项目合同'],...(data?.contracts||[]).map((r:Row)=>[r.id,r.name])]} onChange={(v:string)=>setOptions({...options,contractId:v})}/>{(draft.clauses||[]).map((c:Row)=><div key={c.id} className="lc-card"><h3>{c.title}</h3><p>{c.source}</p>{c.reviewNote&&<p className="lc-warning">{c.reviewNote}</p>}<small>{ANCHORS[c.anchor]} · {c.offsetDays??'天数待确认'} · {c.calendarMode==='working'?'工作日':'自然日'} · {c.percent??'比例待确认'}</small></div>)}{!draft.clauses?.length&&<p>没有识别到可核对的付款条款。可查看原件，或在商务履约手动新建节点。</p>}</>}
 <Tick label="我已核对原件、日期、金额及不确定项，确认保存为新版本" value={options.confirmed} onChange={(v:boolean)=>setOptions({...options,confirmed:v})}/>
 </>:<>
 {form?.kind==='import'&&<>{input('documentType','资料用途','text',{options:Object.entries(TYPES)})}
 {form.documentType==='timeline'&&input('scheduleYear','排期年份（选填）','text',{hint:'文件只有月日时可指定年份，留空按原件依据判定。'})}{form.documentType==='terms'&&data?.contractFiles?.length>0&&<><Field label="或采用本项目已保存的合同原件" value={form.existingFileId} options={[["","请选择原件"],...(data?.contractFiles||[]).map((f:Row)=>[f.id,label(f.contractId)+' · '+f.name])]} onChange={(v:string)=>p('existingFileId',v)}/><button className="button" disabled={!form.existingFileId||busy} onClick={()=>run(()=>recognize(form.existingFileId,'terms'))}>识别所选合同条款</button></>}<p>{standalone?'上传后豆包助手将自动识别资料中的文字或图片，请核对后保存。支持 24 MB 内的 PDF、Word、XLSX 和常用图片，PDF 最多 40 页。':'使用小柏已连接的豆包模型与额度。支持24MB以内的 PDF、Word、XLSX、PNG/JPG/WebP；PDF最多40页。上传完成后可返回或锁屏。'}</p><button className="button primary" disabled={busy} onClick={()=>fileRef.current?.click()}><Upload size={17}/>选择文件并交给豆包</button> <AssetButton label="从云盘选取并识别" accept=".pdf,.doc,.docx,.xlsx,.png,.jpg,.jpeg,.webp" disabled={busy} internal={false} confirmAI={!standalone} onFile={chooseFile}/><input ref={fileRef} type="file" hidden accept=".pdf,.doc,.docx,.xlsx,.png,.jpg,.jpeg,.webp" onChange={e=>{const f=e.target.files?.[0];if(f)chooseFile(f);e.target.value='';}}/></>}
 {form?.kind==='task'&&<>{input('title','节点名称')}{input('phase','制片阶段','text',{options:Object.entries(PHASES)})}<div className="lc-form-grid">{input('startDate','计划开始','date')}{input('endDate','计划结束','date')}</div>{input('location','地点 / 说明')}{input('actualDate','实际完成日（选填）','date')}<Tick label="此节点已实际完成" value={form.done} onChange={(v:boolean)=>p('done',v)}/><Tick label="通过小柏提醒此制片节点" value={form.remind} onChange={(v:boolean)=>p('remind',v)}/><p>修改字段会成为人工调整，新版排期默认保留。记录完成不会自动设置项目实际交付或财务完工。</p>{form.id&&<button className="text-button" disabled={busy} onClick={()=>run(()=>command('archiveTask',{id:form.id},form.mutationId))}>归档这个制片节点</button>}</>}
 {form?.kind==='node'&&<><Field label="选择履约预设" value={form.preset} options={data?.presets.map((r:Row)=>[r.id,r.name])} onChange={usePreset}/><p className="lc-warning">预设中30天仅为填写示例，请按合同约定修改；没有合同依据的比例或天数需自行核对。</p>{input('title','履约名称')}{select('contractId','关联合同',data?.contracts||[])}{input('category','履约方向','text',{options:Object.entries(CATEGORY)})}{input('anchor','日期基准','text',{options:Object.entries(ANCHORS)})}{form.anchor==='manual'?input('manualDate','指定截止日','date'):<><div className="lc-form-grid">{input('offsetDays','前后天数（之前填负数）','number')}{input('calendarMode','计日方式','text',{options:[['calendar','自然日'],['working','工作日']]})}</div><details><summary>其他必须同时发生的前提</summary>{Object.entries(ANCHORS).filter(([k])=>k!=='manual'&&k!==form.anchor).map(([k,t])=><Tick key={k} label={t} value={(form.conditions||[]).includes(k)} onChange={(v:boolean)=>p('conditions',v?[...(form.conditions||[]),k]:(form.conditions||[]).filter((x:string)=>x!==k))}/>)}</details></>}{input('dueOverride','人工固定截止日（可留空）','date')}{input('amountMode','金额口径','text',{options:[['fixed','固定金额'],['percent','合同金额比例']]})}{form.amountMode==='percent'?input('percent','合同金额百分比','number'):input('amount','节点金额（元，可留空）','number')}{input('source','合同原文 / 设定依据','textarea')}<Tick label="暂停此节点提醒" value={form.remindersMuted} onChange={(v:boolean)=>p('remindersMuted',v)}/></>}
 {form?.kind==='anchor'&&<>{select('contractId','仅此合同（留空记录项目公共事件）',data?.contracts||[])}{input('anchor','实际发生的事件','text',{options:['actualDelivery','acceptedAt','invoiceAt','signedAt'].map(k=>[k,ANCHORS[k]])})}{input('date','实际发生日期（留空可撤回）','date')}<p>仅在事件真实发生后记录。日期清空后，依赖该条件的履约节点将恢复为等待条件。</p></>}
 {form?.kind==='budget'&&<>{input('name','预算行名称')}{input('category','费用分类')}{input('amount','账务成本口径预算（元）','number')}</>}
 {form?.kind==='etc'&&<>{input('amount','剩余尚未承诺费用估算（元）','number')}<p>仅填写尚未进入成本承诺、也未入账的预计费用，避免与承诺或实际重复。</p></>}
 {form?.kind==='commitment'&&<>{input('name','承诺内容')}{select('lineId','预算费用行',finance.lines||[])}{select('contactId','供应商',data?.contacts||[])}{input('amount','预计账务成本（元）','number')}{input('status','承诺状态','text',{options:[['draft','草稿'],['approved','批准计入预测'],['cancelled','取消']]})}{input('note','说明 / 超预算批准依据','textarea')}<Tick label="已核对并批准本次超预算承诺" value={form.overBudgetConfirmed} onChange={(v:boolean)=>p('overBudgetConfirmed',v)}/></>}
 {form?.kind==='allocation'&&<>{select('entryId','实际已入账成本',(finance.costs||[]).filter((r:Row)=>r.amountCents>0).map((r:Row)=>({id:r.entryId,name:(r.record.doc||r.record.name||'成本')+' · ¥'+money(r.amountCents)})))}{select('lineId','预算费用行',finance.lines||[])}{select('commitmentId','核销的承诺（选填）',(plan.commitments||[]).filter((c:Row)=>!form.lineId||c.lineId===form.lineId))}{input('amount','归集成本（元）','number')}<p>不改变账务，仅建立费用归属与承诺核销。预付款不属于实际成本。</p></>}
 {form?.kind==='payment'&&<><p>{form.title}。仅匹配真实业务，不会创建收付款。</p>{(form.allocations||[]).map((a:Row,i:number)=><div className="lc-review-row" key={i}><Field label="收付款流水" value={a.entryId} options={[['','请选择'],...(data?.entries||[]).filter((r:Row)=>['sale_bank','receive_ar','receive_advance','vendor_bank','pay_vendor','prepay_vendor','refund_client','refund_advance','refund_vendor'].includes(r.type)).map((r:Row)=>[r.id,r.date+' · '+r.doc+' · '+label(r.contactId)+' · ¥'+r.amount])]} onChange={(v:string)=>p('allocations',form.allocations.map((x:Row,k:number)=>i===k?{...x,entryId:v}:x))}/><Field label="本节点分配金额（元）" type="number" value={a.amount} onChange={(v:string)=>p('allocations',form.allocations.map((x:Row,k:number)=>i===k?{...x,amount:v}:x))}/><button className="text-button" onClick={()=>p('allocations',form.allocations.filter((_:Row,k:number)=>k!==i))}>移除此匹配</button></div>)}<button className="text-button" onClick={()=>p('allocations',[...form.allocations,{entryId:'',amount:''}])}>增加一笔流水匹配</button></>}
 {form?.kind==='activate'&&<>{select('documentId','已确认供应商成本表',docs.filter(d=>d.documentType==='cost').map(d=>({...d,name:label(d.contactId)+' · V'+d.version+' · ¥'+money(d.acceptedTotalCents)})))}{input('taxHandling','预算成本口径','text',{options:[['gross_as_cost','价税合计计入成本'],['net_of_recoverable_vat','剔除可抵扣增值税']]})}{input('taxRate','本成本表税率（%）','number')}{input('totalBasis','原件税口径未知时，明确本总额口径','text',{options:[['','请按原件确认'],['gross','含税总额'],['net','未税金额']]})}{input('reason','采用本版的原因') }<Tick label="若分项与确认总额不同，同意按费用行比例分配预算（可能含折扣/税额）" value={form.apportionConfirmed} onChange={(v:boolean)=>p('apportionConfirmed',v)}/><Tick label="已核对成本口径，采用此成本表建立供应商预算" value={form.confirmed} onChange={(v:boolean)=>p('confirmed',v)}/><p>已有成本归集或承诺的供应商预算不会被直接覆盖，请在费用行中手动修订。</p></>}
 {form?.kind==='policy'&&<><Tick label="允许已连接的小柏按节点提醒" value={form.remindersEnabled} onChange={(v:boolean)=>p('remindersEnabled',v)}/><p>沿用账本“提醒设置”的提前天数、时间与房间；没有配置连接时不会自动发出通知。工作日默认周一至周五，节假日与调休在此补充。</p>{input('holidays','额外休息日（每行 YYYY-MM-DD）','textarea')}{input('workdays','额外工作日（调休，每行 YYYY-MM-DD）','textarea')}</>}
 </>}
 </div>{(preview||form?.kind!=='import')&&<footer><button className="button primary" disabled={busy||!!preview&&!options.confirmed} onClick={preview?confirmImport:saveForm}>{busy?'正在处理…':preview?'确认保存新版本':'保存并更新'}<Check size={16}/></button></footer>}</section></div>}
 </div>;
}
