import {PitchButton,Stage,leadStages} from './PitchDesk';
import {CompanyField,CompanyLookup} from './CompanyServices';
import {AssetAccess} from "./AssetButton";
import SmartLead,{Materials,type LeadMatch,type LeadMaterial,type LeadValues} from "./SmartLead";
import {categoryName} from "../lib/categories.mjs";
import CategoryField from "./CategoryField";
import { useContext,useEffect, useRef, useState, type FormEvent } from "react";
import { ScanText, ArrowRight, CalendarDays, ChevronRight, CheckCircle2, Plus, X, Search, Archive, ArrowUpRight } from "lucide-react";

type Change={id:string;createdAt:string;summary:string;actorName:string;note:string};
export type Lead={
  id:string;title:string;categoryId?:string;materials?:LeadMaterial[];company:string;person:string;contact:string;source:string;notes:string;
  followUpDate:string;expectedCents:number|null;owner:string;status:"open"|"archived"|"converted";
  phase?:string;next?:string;createdAt?:string;updatedAt?:string;
  history:{id:string;createdAt?:string;materials?:LeadMaterial[];company?:string;person?:string;contact?:string;phase?:string;next?:string;date:string;note:string;actorName:string;followUpDate:string}[];
  opportunityId?:string;changes?:Change[];
};
type Crm={
  revision?:number;
  leads?:Lead[];
  opportunities?:{id:string;stage:string;projectId?:string;title:string;updatedAt?:string;changes?:Change[]}[];
  quotes?:{id:string;opportunityId:string;title:string;version:number;status:string;updatedAt?:string}[];
  activities?:{id:string;opportunityId:string;date:string;note:string;actorName?:string;createdAt?:string}[];
  brands?:{name:string;clientId:string}[];
  clients:{id:string;name:string;ledgerMissing?:boolean}[];
  people:{id:string;clientId:string;name:string;phone?:string}[];
};
type Mode="lead"|"touch"|"promote"|"archive"|"detail"|"timeline";
type Props={targetLead?:string;timeline?:boolean;crm:Crm;canPitch?:boolean;canWrite:boolean;canMaintain:boolean;today:string;error:string;saving:boolean;
  save:(cmd:{action:string;[key:string]:unknown})=>Promise<boolean>;jump:(id:string)=>void;clearError:()=>void;quickAdd?:boolean;dueOnly?:boolean};
const SOURCES=["客户复购","朋友转介绍","代理公司","微信","小红书","抖音","活动现场","主动开发","官网","其他"];
const format=new Intl.NumberFormat("zh-CN",{style:"currency",currency:"CNY",maximumFractionDigits:2});
const clean=(text:string)=>text.trim().normalize("NFKC").replace(/\s+/g," ").toLowerCase();

export function NextDate({today,initial,label="下次跟进",name="followUpDate",controlled,change}:{today:string;initial?:string;label?:string;name?:string;controlled?:string;change?:(s:string)=>void}){
  const date=(n:number)=>new Date(Date.parse(today+"T00:00:00Z")+n*86400000).toISOString().slice(0,10);
  const [local,setLocal]=useState(initial??date(1));
  const value=controlled??local,setValue=change??setLocal;
  return <div className="acrm-field acrm-full acrm-next">
    <label><span>{label}</span><input type="date" name={name} value={value} onChange={e=>setValue(e.target.value)}/></label>
    <div className="acrm-choices">{(["今天","明天","3 天后","一周后","暂不安排"] as const).map((title,i)=>{
      const option=i===4?"":date([0,1,3,7][i]);
      return <button key={title} type="button" aria-pressed={value===option} onClick={()=>setValue(option)}>{title}</button>;
    })}</div>
  </div>;
}
function ContactHistory({lead}:{lead:Lead}){
  return <><div className="acrm-personal">
    <span>{lead.company||"客户待补充"}</span>
    <span>{[lead.person,lead.contact].filter(Boolean).join(" · ")||"联系方式待补充"}</span>
    <span>{categoryName(lead.categoryId)} · {lead.source} · {lead.owner}</span>
    {lead.notes&&<p>{lead.notes}</p>}
  </div><Materials files={lead.materials}/>
  {lead.history.length>0&&<ol className="acrm-relation-list acrm-history">{lead.history.map(r=><li key={r.id}><div><strong>{r.date} · {r.actorName}</strong>
    <p>{r.note}</p>{(r.company||r.person||r.contact)&&<p>{[r.company,r.person,r.contact].filter(Boolean).join(' · ')}</p>}
    <Materials files={r.materials}/><small>{r.followUpDate?"下次联系 "+r.followUpDate:"未排期"}</small>
  </div></li>)}</ol>}</>;
}

function phaseOf(l:Lead,crm:Crm){
  if(l.status==='archived')return 'archived';
  if(l.status!=='converted')return l.phase||'brief';
  const stage=crm.opportunities?.find(o=>o.id===l.opportunityId)?.stage;
  return stage==='won'||stage==='lost'?stage:'converted';
}
function LeadTimeline({lead,crm}:{lead:Lead;crm:Crm}){
  const events=new Map<string,{stamp:string;title:string;note:string;contact?:string;materials?:LeadMaterial[]}>();
  events.set(lead.id,{stamp:lead.createdAt||'',title:'登记线索 · '+lead.owner,note:lead.title});
  for(const a of lead.history)events.set(a.id,{stamp:a.createdAt||a.date,title:(leadStages[a.phase||'']||'联系')+' · '+a.actorName,
    contact:[a.company,a.person,a.contact].filter(Boolean).join(' · '),materials:a.materials,
    note:[a.note,a.next&&'下一步 '+a.next,a.followUpDate&&'下次联系 '+a.followUpDate].filter(Boolean).join(' · ')});
  const o=crm.opportunities?.find(v=>v.id===lead.opportunityId);
  for(const c of [...(lead.changes||[]),...(o?.changes||[])])events.set(c.id,{stamp:c.createdAt,title:c.summary+' · '+c.actorName,note:c.note});
  if(o){
    events.set(o.id,{stamp:o.updatedAt||lead.updatedAt||'',title:o.projectId?'已赢单立项':o.stage==='lost'?'未中选':'跟进商机',note:o.title});
    for(const a of crm.activities||[])if(a.opportunityId===o.id&&!events.has(a.id))events.set(a.id,{stamp:a.createdAt||a.date,title:'商机跟进 · '+(a.actorName||lead.owner),note:a.note});
    for(const q of crm.quotes||[])if(q.opportunityId===o.id)events.set(q.id,{stamp:q.updatedAt||'',title:'报价 V'+q.version+' · '+(q.status==='approved'?'已批准':q.status==='submitted'?'待审批':'草稿'),note:q.title});
  }
  return <div className="pitch pitch-line">{[...events.entries()].sort((a,b)=>b[1].stamp.localeCompare(a[1].stamp)).map(([id,e])=><article key={id}>
   <small>{e.stamp?new Date(e.stamp).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):''}</small><strong>{e.title}</strong><p>{e.note}</p>{e.contact&&<p>{e.contact}</p>}<Materials files={e.materials}/></article>)}</div>;
}
function LeadModal({lead:original,mode:initialMode,change,close,props}:{lead?:Lead;mode:Mode;change:(mode:Mode)=>void;close:()=>void;props:Props}){
  const {crm,canWrite,canMaintain,today,error,saving,save,jump}=props;
  const dialog=useRef<HTMLDialogElement>(null);
  const [matched,choose]=useState<Lead|null>(null);
  const [extended,ready]=useState(false);
  const [baseRevision]=useState(crm.revision);
  const mode=matched?'touch':initialMode,lead=matched||original;
  const inForm=mode==='lead'||mode==='touch';
  const [phase,setPhase]=useState(original?.phase||'brief');
  const [next,setNext]=useState(original?.next||'');
  const [followUpDate,setDate]=useState(()=>original?.followUpDate??new Date(Date.parse(today+'T00:00:00Z')+86400000).toISOString().slice(0,10));
  const [contactOpen,showContact]=useState(false);
  const modified=crm.revision!==baseRevision&&inForm;
  const before=useRef<{company:string;person:string;contact:string;followUpDate:string;fixed:Set<keyof LeadValues>}|null>(null);
  const [requestId]=useState(()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,"0")).join(""));
  const access=useContext(AssetAccess);
  const [working,setWorking]=useState(false);
  const [title,setTitle]=useState(lead?.title||"");
  const [notes,setNotes]=useState(lead?.notes||"");
  const [expected,setExpected]=useState(lead?.expectedCents==null?"":String(lead.expectedCents/100));
  const [categoryId,setCategory]=useState(lead?.categoryId||"");
  const [files,setFiles]=useState<LeadMaterial[]>(mode==='lead'?lead?.materials||[]:[]);
  const [person,setPerson]=useState(mode==='touch'?'':lead?.person||'');
  const [company,setCompany]=useState(mode==='touch'?'':lead?.company||'');
  const [contact,setContact]=useState(mode==='touch'?'':lead?.contact||'');
  const [note,setNote]=useState("");
  const [source,setSource]=useState(lead?.source||"");
  type Field=keyof LeadValues;
  const setters={title:setTitle,notes:setNotes,expected:setExpected,categoryId:setCategory,person:setPerson,company:setCompany,
    contact:setContact,source:setSource,phase:setPhase,next:setNext,followUpDate:setDate,note:setNote};
  const fixed=useRef(new Set<Field>(Object.entries({title,notes,expected,categoryId,person,company,contact,source,phase,next,
    followUpDate:original?.followUpDate}).filter(([,v])=>!!v).map(([k])=>k as Field)));
  function setManual(field:Field,value:string){
    fixed.current.add(field);
    setters[field](value);
  }
  function applyLead(r:Partial<LeadValues>,automatic=false){
    for(const field of Object.keys(setters) as Field[]){
      if(automatic){
        if(field==='phase'||(field==='followUpDate'&&!r[field]))continue;
        if(!fixed.current.has(field)&& (mode==='touch'?['company','person','contact','note','next','followUpDate'].includes(field):
          !['phase','next','note'].includes(field)))setters[field](r[field]||'');
      }else if(r[field])setManual(field,r[field]!);
    }
    if(mode==='touch'&&(r.company||r.person||r.contact))showContact(true);
  }
  function match(m:LeadMatch,values:LeadValues){
    if(modified||mode!=='lead'||lead||!extended||working||saving)return false;
    if(m.type==='client'){
      const row=crm.clients.find(c=>c.id===m.id&&!c.ledgerMissing);
      if(!row)return false;
      setManual('company',row.name);
      return true;
    }
    const target=crm.leads?.find(row=>row.id===m.id&&row.status==='open'&&!['won','lost'].includes(row.phase||''));
    if(!target)return false;
    before.current={company,person,contact,followUpDate,fixed:new Set(fixed.current)};
    choose(target);props.clearError();
    setPhase(target.phase||'brief');setNext(target.next||values.next||'');
    setDate(fixed.current.has('followUpDate')?followUpDate:target.followUpDate||values.followUpDate||'');
    setNote(fixed.current.has('notes')?notes:values.note||values.notes||'');
    if(!fixed.current.has('company'))setCompany(values.company||'');
    if(!fixed.current.has('person'))setPerson(values.person||'');
    if(!fixed.current.has('contact'))setContact(values.contact||'');
    showContact(!!(person||contact||company||values.person||values.company||values.contact));
    if(target.next)fixed.current.add('next');
    if(target.followUpDate)fixed.current.add('followUpDate');
    if(fixed.current.has('notes'))fixed.current.add('note');
    dialog.current?.scrollTo({top:0});
    return true;
  }
  function restore(){
    const snapshot=before.current;if(!snapshot)return;
    choose(null);props.clearError();setNote('');setNext('');setPhase('brief');
    setCompany(snapshot.company);setContact(snapshot.contact);setPerson(snapshot.person);setDate(snapshot.followUpDate);
    fixed.current=snapshot.fixed;before.current=null;dialog.current?.scrollTo({top:0});
  }
  const companies=crm.clients.filter(client=>!client.ledgerMissing);
  const localBrands=(crm.brands||[]).map(b=>({brand:b.name,company:companies.find(c=>c.id===b.clientId)?.name||""}));
  const exact=companies.filter(c=>clean(c.name)===clean(company));
  const [clientId,setClientId]=useState(exact.length===1?exact[0].id:"");
  const candidates=crm.people.filter(p=>p.clientId===clientId);
  const existing=candidates.filter(p=>!!lead?.person&&clean(p.name)===clean(lead.person));
  const [personId,setPersonId]=useState("");
  const duplicate=(crm.leads||[]).filter(l=>l.id!==lead?.id&&l.status==="open"&&
    ((clean(contact)&&clean(l.contact)===clean(contact))||(clean(person)&&clean(company)&&clean(l.person)===clean(person)&&clean(l.company)===clean(company))));
  const caption=matched?"追加跟进":{lead:lead?"编辑线索":"记一条线索",touch:"记录跟进",detail:"线索详情",timeline:"推进时间线",promote:"转为商机",archive:lead?.status==="archived"?"恢复线索":"归档线索"}[mode];
  const go=(m:Mode)=>{props.clearError();change(m)};
  useEffect(()=>{dialog.current?.showModal()},[]);
  useEffect(()=>{
    if(!lead?.id)return;
    window.dispatchEvent(new CustomEvent('biin-lead-context',{detail:{id:lead.id,title:lead.title}}));
    return ()=>{window.dispatchEvent(new CustomEvent('biin-lead-context'))};
  },[lead?.id,lead?.title]);
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(saving||working||modified||mode==="detail"||mode==="timeline"||!canWrite)return;
    const v=Object.fromEntries(new FormData(e.currentTarget)) as Record<string,string>;
    const done=mode==="lead"?await save({action:"save_lead",id:lead?.id,requestId,title,categoryId,company,person,contact,source:source||"其他",notes,...(access&&(files.length||lead?.materials?.length)?{materialIds:files.map(f=>f.id)}:{}),followUpDate:v.followUpDate,expectedCents:v.expected===""?null:Math.round(Number(v.expected)*100)}):
      mode==="archive"?await save({action:"archive_lead",id:lead?.id,archived:lead?.status!=="archived"}):
      mode==="touch"?await save({action:"touch_lead",id:lead?.id,requestId,note,phase,next,followUpDate:phase==='lost'?'':followUpDate,
        ...(extended&&access?{company,person,contact,...(files.length?{materialIds:files.map(f=>f.id)}:{})}:{})}):
      await save({action:"convert_lead",id:lead?.id,title:v.title,categoryId,clientId,company:clientId?"":company,personId,createPerson:v.createPerson==="on",stage:v.stage,followUpDate:v.followUpDate});
    if(done)close();
  }
  return <dialog ref={dialog} className={"acrm-dialog"+(inForm?" sl-modal":"")} aria-label={caption} onCancel={e=>{e.preventDefault();if(!saving&&!working)close()}}>
    <div className="acrm-dialog-head"><h3>{caption}</h3><button className="acrm-icon-button" type="button" aria-label="关闭" disabled={saving||working} onClick={close}><X size={18}/></button></div>
    <form onSubmit={submit} className="acrm-edit">
      {mode!=="lead"&&lead&&<div className="acrm-lead-title"><strong>{lead.title}</strong>
        {mode!=="detail"&&<small>{[lead.company,lead.person,lead.contact].filter(Boolean).join(" · ")}</small>}</div>}
      {matched&&<div className="sl-target">
        <span>本次沟通单独记录，原线索的资料保留。</span>
        <button type="button" className="acrm-button" disabled={working||saving} onClick={restore}>返回新建，恢复原稿</button>
      </div>}
      {inForm&&access&&<SmartLead follow={mode==='touch'} files={files} setFiles={setFiles} onLock={setWorking} disabled={saving||modified}
        draft={{title,notes,expected,categoryId,person,contact,company,source,note,phase,next,followUpDate}} apply={applyLead}
        onVersion={ready} onMatch={mode==='lead'&&!lead?match:undefined}/>}
      {mode==="lead"&&<div className="acrm-fields">
        <label className="acrm-field acrm-full">需求简述 *<input name="title" required maxLength={160} autoFocus={!access} placeholder="例如，上海展会要拍两天，当天交快剪" value={title} onChange={e=>setManual('title',e.target.value)}/></label>
        <CategoryField className="acrm-full" value={categoryId} onChange={v=>setManual('categoryId',v)}/>
        <label className="acrm-field">联系人<input value={person} maxLength={140} onChange={e=>setManual('person',e.target.value)} placeholder="姓名或称呼"/></label>
        <label className="acrm-field">联系方式<input value={contact} maxLength={140} onChange={e=>setManual('contact',e.target.value)} placeholder="微信、电话或邮箱"/></label>
        <CompanyField className="acrm-field" caption="客户或品牌" lookup={{scene:"search",keyword:company,localNames:companies.map(c=>c.name),localBrands,onPick:c=>setManual("company",c.name)}}>
          <input value={company} list="acrm-company" maxLength={160} onChange={e=>setManual('company',e.target.value)} placeholder="暂不知道可留空"/>
        </CompanyField>
        <datalist id="acrm-company">{companies.map(c=><option value={c.name} key={c.id}/>)}</datalist>
        <label className="acrm-field">预估金额（元）<input name="expected" type="number" min={0} step="0.01" max="10000000000" placeholder="可后补" value={expected} onChange={e=>setManual('expected',e.target.value)}/></label>
        {duplicate.length>0&&<div className="acrm-full acrm-lead-warn">有同联系方式或姓名相同的在跟线索 · {duplicate.slice(0,2).map(l=>l.title).join("、")}。请确认这是新需求。</div>}
        <div className="acrm-field acrm-full"><span>来源</span><div className="acrm-choices">{SOURCES.map(s=><button key={s} type="button" aria-pressed={source===s} onClick={()=>setManual('source',source===s?'':s)}>{s}</button>)}</div></div>
        <NextDate today={today} controlled={followUpDate} change={d=>setManual('followUpDate',d)}/>
        <details className="acrm-full acrm-lead-notes" open={!!notes}><summary>补充需求与备注</summary><label className="acrm-field"><textarea name="notes" maxLength={2000} value={notes} onChange={e=>setManual('notes',e.target.value)} rows={3} aria-label="需求与备注"/></label></details>
      </div>}
      {mode==="touch"&&lead&&<div className="acrm-fields">
        <label className="acrm-field">当前阶段<select name="phase" value={phase} onChange={e=>setManual('phase',e.target.value)}>{Object.entries(leadStages).slice(0,7).map(([s,t])=><option value={s} key={s}>{t}</option>)}</select></label>
        <label className="acrm-field">下一步<input name="next" value={next} onChange={e=>setManual('next',e.target.value)} maxLength={120} placeholder="例如，提报第二版设计"/></label>
        <div className="acrm-choices acrm-full">{["已发案例","等待客户回复","已收到需求","已约沟通"].map(s=><button type="button" key={s} onClick={()=>setManual("note",note?note+"，"+s:s)}>{s}</button>)}</div>
        <label className="acrm-field acrm-full">这次沟通 *<textarea name="note" required rows={3} value={note} maxLength={2200} onChange={e=>setManual("note",e.target.value)} placeholder="接下来要做什么？"/></label>
        {phase==='lost'?<small className="acrm-full sl-legacy">未中选将移除下次提醒，前期成本仍按约定分担。</small>:
          <NextDate today={today} controlled={followUpDate} change={d=>setManual('followUpDate',d)}/>}
        {access&&extended&&<details className="acrm-full sl-contact" open={contactOpen} onToggle={e=>showContact(e.currentTarget.open)}>
          <summary>本次联系人{person?' · '+person:''}</summary>
          <div className="acrm-fields">
           <label className="acrm-field acrm-full">本次沟通的公司<input name="company" value={company} maxLength={160} onChange={e=>setManual('company',e.target.value)}/></label>
           <label className="acrm-field">联系人<input name="person" value={person} maxLength={140} onChange={e=>setManual('person',e.target.value)}/></label>
           <label className="acrm-field">联系方式<input name="contact" value={contact} maxLength={140} onChange={e=>setManual('contact',e.target.value)}/></label>
           <small className="acrm-full">保留在本次跟进中，只补充原线索中身份相符的空白项。</small>
          </div>
        </details>}
      </div>}
      {mode==="archive"&&lead&&<p className="acrm-form-note">{lead.status==="archived"?"恢复后会回到待跟进列表。":"归档后保留客户和跟进记录，可随时恢复。"}</p>}
      {mode==="promote"&&lead&&<div className="acrm-fields">
        <label className="acrm-field acrm-full">商机名称 *<input name="title" defaultValue={lead.title} required maxLength={160}/></label>
        <CategoryField className="acrm-full" value={categoryId} onChange={setCategory}/>
        <CompanyField className="acrm-field acrm-full" caption="客户公司 *" lookup={clientId?{scene:"search",keyword:companies.find(c=>c.id===clientId)?.name,localNames:companies.map(c=>c.name),localBrands}:undefined}>
          <select value={clientId} required={!canMaintain} onChange={e=>{setClientId(e.target.value);setPersonId("")}}><option value="">{canMaintain?"新建或关联账本客户":"请选择客户"}</option>{companies.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>
        </CompanyField>
        {!clientId&&canMaintain&&<CompanyField className="acrm-field acrm-full" caption="客户公司全称 *" hint="确认后同步建立客户档案及账本往来方。已有同名客户请在上方选择。"
          lookup={{scene:"search",keyword:company,localNames:companies.map(c=>c.name),localBrands,onPick:c=>setManual("company",c.name)}}>
          <input required value={company} onChange={e=>setCompany(e.target.value)} maxLength={160}/>
        </CompanyField>}
        {candidates.length>0&&<label className="acrm-field acrm-full">关联已有联系人<select value={personId} onChange={e=>setPersonId(e.target.value)}><option value="">暂不关联</option>{candidates.map(p=><option key={p.id} value={p.id}>{[p.name,p.phone].filter(Boolean).join(" · ")}</option>)}</select></label>}
        {existing.length>0&&!personId&&<small className="acrm-full">已有同名联系人，核对后可在上面直接选择。</small>}
        {canMaintain&&lead.person&&!personId&&!existing.length&&<label className="acrm-full acrm-lead-check"><input type="checkbox" name="createPerson" defaultChecked/>将 {lead.person} 和联系方式加入客户档案</label>}
        <label className="acrm-field acrm-full">商机阶段<select name="stage"><option value="brief">确认需求</option><option value="proposal">创意提案</option><option value="quote">报价</option><option value="negotiation">洽谈</option></select></label>
        <NextDate today={today} initial={lead.followUpDate}/>
        <p className="acrm-form-note acrm-full">需求、类别、预估金额和已有跟进记录将一并带入。完成后可准备报价，批准赢单后再立项。</p>
      </div>}
      {(mode==="timeline"||mode==="detail")&&lead&&<div className="pitch lead-next">
       <div className="pitch-row"><Stage stage={phaseOf(lead,crm)}/><span>{lead.owner} · {lead.followUpDate||"未排期"}</span></div>
       {lead.next&&<p>下一步 · {lead.next}</p>}
       <div className="pitch-actions"><button type="button" onClick={()=>go(mode==="timeline"?"detail":"timeline")}>{mode==="timeline"?"线索详情":"推进时间线"}</button>
         {mode==="timeline"&&canWrite&&lead.status==="open"&&<button type="button" className="pitch-primary" onClick={()=>go("touch")}>更新进展</button>}
         {props.canPitch&&<PitchButton leadId={lead.id}/>}</div></div>}
      {mode==="timeline"&&lead&&<LeadTimeline lead={lead} crm={crm}/>}
      {mode==="detail"&&lead&&<><ContactHistory lead={lead}/><CompanyLookup scene="search" keyword={lead.company} localNames={companies.map(c=>c.name)} localBrands={localBrands}/>{access&&canWrite&&lead.status==='open'&&<section className="sl-advice"><b>先推演这条需求怎么做</b><p>把标题、备注和预算带入项目总览。联系人与原件不会自动转发，确认前不会创建项目或向伙伴发送消息。</p><div className="sl-actions"><button type="button" onClick={()=>{
   close();window.dispatchEvent(new CustomEvent('open-project-planner',{detail:{name:lead.title,brief:lead.notes,categoryId:lead.categoryId,budget:lead.expectedCents?lead.expectedCents/100:0}}))
  }}>打开项目总览</button></div></section>}<div className="acrm-actions">
        {lead.opportunityId&&<button className="acrm-button acrm-primary" type="button" onClick={()=>jump(lead.opportunityId!)}>打开商机 <ArrowUpRight size={15}/></button>}
        {canWrite&&lead.status!=="converted"&&<button className="acrm-button" type="button" onClick={()=>go("archive")}><Archive size={15}/>{lead.status==="archived"?"恢复":"归档"}</button>}
        {canWrite&&lead.status==="open"&&<>
          <button type="button" className="acrm-button" onClick={()=>go("lead")}>编辑</button>
          <button type="button" className="acrm-button" onClick={()=>go("touch")}>记跟进</button>
          <button type="button" className="acrm-button acrm-primary" onClick={()=>go("promote")}>转商机 <ArrowRight size={14}/></button>
        </>}
      </div></>}
      {modified&&<p className="acrm-error" role="alert">线索已更新，请先核对最新内容，再重新填写。</p>}
      {error&&<p className="acrm-error" role="alert">{error}</p>}
      {mode!=="detail"&&mode!=="timeline"&&<footer><button className="acrm-button" type="button" disabled={saving||working} onClick={close}>取消</button><button className="acrm-button acrm-primary" type="submit" disabled={saving||working||modified}>{saving?"保存中…":matched?"保存跟进":mode==="promote"?"确认转为商机":mode==="archive"?caption:"保存"}</button></footer>}
    </form>
  </dialog>;
}

export default function LeadDesk(props:Props){
  const {crm,canWrite,today,clearError}=props;
  const [editor,setEditor]=useState<{lead?:Lead;mode:Mode}|null>(props.quickAdd?{mode:"lead"}:null);
  const [filter,setFilter]=useState<"open"|"archived"|"converted"|"due">(props.dueOnly?"due":"open");
  const [query,setQuery]=useState("");
  const access=useContext(AssetAccess);
  const [category,setCategory]=useState("");
  const [source,setSource]=useState("");
  const [phase,byPhase]=useState('');
  const [owner,byOwner]=useState('');
  const [deadline,byDate]=useState('');
  const [page,turn]=useState(0);
  useEffect(()=>turn(0),[filter,category,source,query,phase,owner,deadline]);
  const leads=crm.leads||[];
  const opened=useRef('');
  useEffect(()=>{
    if(!props.targetLead||opened.current===props.targetLead)return;
    const lead=leads.find(l=>l.id===props.targetLead);
    if(!lead)return;
    opened.current=lead.id;setFilter(lead.status);setEditor({lead,mode:props.timeline?'timeline':'detail'});
  },[leads,props.targetLead,props.timeline]);
  const due=(l:Lead)=>l.status==="open"&&!!l.followUpDate&&l.followUpDate<=today;
  const active=leads.filter(l=>l.status==="open");
  const shown=leads.filter(l=>filter==="due"?due(l):l.status===filter)
    .filter(l=>(!phase||phase===phaseOf(l,crm))&&(!owner||owner===l.owner)&&(!deadline||!!l.followUpDate&&l.followUpDate<=deadline))
    .filter(l=>(!category||category===l.categoryId)&&(!source||l.source===source)&&clean([categoryName(l.categoryId),l.title,l.person,l.company,l.contact,l.notes,l.owner,l.source].join(" ")).includes(clean(query)));
  if(filter==="open"||filter==="due")shown.sort((a,b)=>(a.followUpDate||"9999").localeCompare(b.followUpDate||"9999"));
  const open=(mode:Mode,lead?:Lead)=>{clearError();setEditor({mode,lead})};
  const filters=[["open","跟进中",active.length],["due","今天需联系",active.filter(due).length],["converted","已转商机",leads.filter(l=>l.status==="converted").length],["archived","已归档",leads.filter(l=>l.status==="archived").length]] as const;
  return <section className="acrm-panel">
    <header className="acrm-panel-heading"><div><h3>线索池</h3><p>只需写一句需求。确认客户后再转商机，之前不写进财务往来方。</p></div>
      {canWrite&&<div className="acrm-actions"><button className="acrm-button" type="button" onClick={()=>open("lead")}><Plus size={15}/>记线索</button>{access&&<button type="button" className="acrm-button acrm-primary" onClick={()=>open("lead")}><ScanText size={15}/>从材料识别</button>}</div>}</header>
    <div className="acrm-filter"><div className="acrm-choices">{filters.map(([k,t,total])=><button type="button" key={k} aria-pressed={k===filter} onClick={()=>setFilter(k)}>{t} {total}</button>)}</div>
      <label className="acrm-search"><Search size={15}/><input type="search" placeholder="客户、需求、电话或微信" aria-label="搜索线索" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <select aria-label="按线索阶段筛选" className="acrm-source" value={phase} onChange={e=>byPhase(e.target.value)}><option value="">全部阶段</option>{Object.entries(leadStages).filter(([s])=>s!=='cancelled').map(([s,t])=><option value={s} key={s}>{t}</option>)}</select>
      <select aria-label="按负责人筛选" className="acrm-source" value={owner} onChange={e=>byOwner(e.target.value)}><option value="">全部负责人</option>{Array.from(new Set(leads.map(l=>l.owner))).map(s=><option key={s}>{s}</option>)}</select>
      <label className="pitch-date">截止 <input type="date" aria-label="跟进截止日期" value={deadline} onChange={e=>byDate(e.target.value)}/></label>
      <CategoryField compact label="按线索类别筛选" value={category} onChange={setCategory}/><select aria-label="按线索来源筛选" value={source} onChange={e=>setSource(e.target.value)} className="acrm-source"><option value="">全部来源</option>{SOURCES.map(s=><option key={s}>{s}</option>)}</select>
    </div>
    {shown.length===0?<div className="acrm-empty"><span><CheckCircle2 size={20}/></span><strong>{filter==="due"?"没有待处理的联系安排":query||source||category?"没有匹配的线索":"这里还没有线索"}</strong><p>{query||source||category?"调整类别、来源或搜索词后再看看。":filter==="open"?"有新需求？先记标题，后续再补客户和排期。":"新记录会在这里显示。"}</p></div>:
      <div className="pitch-grid">{shown.slice(page*18,page*18+18).map(l=><article className="acrm-lead pitch-card" key={l.id}>
        <button className="pitch-face" type="button" aria-label={"查看线索 "+l.title} onClick={()=>open("detail",l)}>
          <strong>{l.title}</strong><span>{l.next||l.company||l.history[0]?.note||categoryName(l.categoryId)||"待补充"}</span>
          <small className={due(l)?"acrm-overdue":""}><CalendarDays size={13}/>{l.followUpDate||"未排期"} · {l.owner}</small></button>
        <Stage stage={phaseOf(l,crm)} open={()=>open("timeline",l)}/>
      </article>)}</div>}
    {(shown.length>18||page>0)&&<div className="pitch pitch-row"><button type="button" disabled={!page} onClick={()=>turn(p=>p-1)}>上一页</button><small>第 {page+1} 页 · {shown.length} 条</small><button type="button" disabled={shown.length<=(page+1)*18} onClick={()=>turn(p=>p+1)}>下一页</button></div>}
    {editor&&<LeadModal key={editor.mode} lead={editor.lead} mode={editor.mode} change={mode=>open(mode,editor.lead)}
      close={()=>{clearError();setEditor(null)}} props={{...props,save:async command=>{
        const ok=await props.save(command);
        if(ok&&command.action==="save_lead"&&!command.id){setFilter("open");setSource("");setCategory("");setQuery("")}
        if(ok&&command.action==="archive_lead"&&command.archived===false)setFilter("open");
        return ok;
      }}}/>}
  </section>;
}
