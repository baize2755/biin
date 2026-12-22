import {CompanyField,CompanyLookup} from './CompanyServices';
import {AssetAccess} from "./AssetButton";
import SmartLead,{Materials,type LeadMaterial,type LeadValues} from "./SmartLead";
import {categoryName} from "../lib/categories.mjs";
import CategoryField from "./CategoryField";
import { useContext,useEffect, useRef, useState, type FormEvent } from "react";
import { ScanText, ArrowRight, CalendarDays, ChevronRight, CheckCircle2, Plus, X, Search, Archive, ArrowUpRight } from "lucide-react";

export type Lead={
  id:string;title:string;categoryId?:string;materials?:LeadMaterial[];company:string;person:string;contact:string;source:string;notes:string;
  followUpDate:string;expectedCents:number|null;owner:string;status:"open"|"archived"|"converted";
  history:{id:string;date:string;note:string;actorName:string;followUpDate:string}[];
  opportunityId?:string;
};
type Crm={
  leads?:Lead[];
  brands?:{name:string;clientId:string}[];
  clients:{id:string;name:string;ledgerMissing?:boolean}[];
  people:{id:string;clientId:string;name:string;phone?:string}[];
};
type Mode="lead"|"touch"|"promote"|"archive"|"detail";
type Props={crm:Crm;canWrite:boolean;canMaintain:boolean;today:string;error:string;saving:boolean;
  save:(cmd:{action:string;[key:string]:unknown})=>Promise<boolean>;jump:(id:string)=>void;clearError:()=>void;quickAdd?:boolean;dueOnly?:boolean};
const SOURCES=["客户复购","朋友转介绍","代理公司","微信","小红书","抖音","活动现场","主动开发","官网","其他"];
const format=new Intl.NumberFormat("zh-CN",{style:"currency",currency:"CNY",maximumFractionDigits:2});
const clean=(text:string)=>text.trim().normalize("NFKC").replace(/\s+/g," ").toLowerCase();

export function NextDate({today,initial,label="下次跟进",name="followUpDate"}:{today:string;initial?:string;label?:string;name?:string}){
  const date=(n:number)=>new Date(Date.parse(today+"T00:00:00Z")+n*86400000).toISOString().slice(0,10);
  const [value,setValue]=useState(initial??date(1));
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
    <p>{r.note}</p><small>{r.followUpDate?"下次联系 "+r.followUpDate:"未排期"}</small>
  </div></li>)}</ol>}</>;
}

function LeadModal({lead,mode,change,close,props}:{lead?:Lead;mode:Mode;change:(mode:Mode)=>void;close:()=>void;props:Props}){
  const {crm,canWrite,canMaintain,today,error,saving,save,jump}=props;
  const dialog=useRef<HTMLDialogElement>(null);
  const [requestId]=useState(()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,"0")).join(""));
  const access=useContext(AssetAccess);
  const [working,setWorking]=useState(false);
  const [title,setTitle]=useState(lead?.title||"");
  const [notes,setNotes]=useState(lead?.notes||"");
  const [expected,setExpected]=useState(lead?.expectedCents==null?"":String(lead.expectedCents/100));
  const [categoryId,setCategory]=useState(lead?.categoryId||"");
  const [files,setFiles]=useState<LeadMaterial[]>(lead?.materials||[]);
  const [person,setPerson]=useState(lead?.person||"");
  const [company,setCompany]=useState(lead?.company||"");
  const [contact,setContact]=useState(lead?.contact||"");
  const [note,setNote]=useState("");
  const [source,setSource]=useState(lead?.source||"");
  type Field=keyof LeadValues;
  const setters={title:setTitle,notes:setNotes,expected:setExpected,categoryId:setCategory,person:setPerson,company:setCompany,contact:setContact,source:setSource};
  const fixed=useRef(new Set<Field>(Object.entries({title,notes,expected,categoryId,person,company,contact,source}).filter(([,v])=>!!v).map(([k])=>k as Field)));
  function setManual(field:Field,value:string){
    fixed.current.add(field);
    setters[field](value);
  }
  function applyLead(r:Partial<LeadValues>,automatic=false){
    for(const field of Object.keys(setters) as Field[]){
      if(automatic){
        if(!fixed.current.has(field))setters[field](r[field]||'');
      }else if(r[field])setManual(field,r[field]!);
    }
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
  const caption={lead:lead?"编辑线索":"记一条线索",touch:"记录跟进",detail:"线索详情",promote:"转为商机",archive:lead?.status==="archived"?"恢复线索":"归档线索"}[mode];
  const go=(m:Mode)=>{props.clearError();change(m)};
  useEffect(()=>{dialog.current?.showModal()},[]);
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(saving||working||mode==="detail"||!canWrite)return;
    const v=Object.fromEntries(new FormData(e.currentTarget)) as Record<string,string>;
    const done=mode==="lead"?await save({action:"save_lead",id:lead?.id,requestId,title,categoryId,company,person,contact,source:source||"其他",notes,...(access&&(files.length||lead?.materials?.length)?{materialIds:files.map(f=>f.id)}:{}),followUpDate:v.followUpDate,expectedCents:v.expected===""?null:Math.round(Number(v.expected)*100)}):
      mode==="archive"?await save({action:"archive_lead",id:lead?.id,archived:lead?.status!=="archived"}):
      mode==="touch"?await save({action:"touch_lead",id:lead?.id,note,followUpDate:v.followUpDate}):
      await save({action:"convert_lead",id:lead?.id,title:v.title,categoryId,clientId,company:clientId?"":company,personId,createPerson:v.createPerson==="on",stage:v.stage,followUpDate:v.followUpDate});
    if(done)close();
  }
  return <dialog ref={dialog} className={"acrm-dialog"+(mode==="lead"?" sl-modal":"")} aria-label={caption} onCancel={e=>{e.preventDefault();if(!saving&&!working)close()}}>
    <div className="acrm-dialog-head"><h3>{caption}</h3><button className="acrm-icon-button" type="button" aria-label="关闭" disabled={saving||working} onClick={close}><X size={18}/></button></div>
    <form onSubmit={submit} className="acrm-edit">
      {mode!=="lead"&&lead&&<div className="acrm-lead-title"><strong>{lead.title}</strong>
        {mode!=="detail"&&<small>{[lead.company,lead.person,lead.contact].filter(Boolean).join(" · ")}</small>}</div>}
      {mode==="lead"&&<div className="acrm-fields">
        {access&&<SmartLead files={files} setFiles={setFiles} onLock={setWorking} disabled={saving} draft={{title,notes,expected,categoryId,person,contact,company,source}} apply={applyLead}/>}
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
        <NextDate today={today} initial={lead?.followUpDate}/>
        <details className="acrm-full acrm-lead-notes" open={!!notes}><summary>补充需求与备注</summary><label className="acrm-field"><textarea name="notes" maxLength={2000} value={notes} onChange={e=>setManual('notes',e.target.value)} rows={3} aria-label="需求与备注"/></label></details>
      </div>}
      {mode==="touch"&&lead&&<div className="acrm-fields">
        <div className="acrm-choices acrm-full">{["已发案例","等待客户回复","已收到需求","已约沟通"].map(s=><button type="button" key={s} onClick={()=>setNote(old=>old?old+"，"+s:s)}>{s}</button>)}</div>
        <label className="acrm-field acrm-full">这次沟通 *<textarea name="note" required rows={3} value={note} maxLength={2200} onChange={e=>setNote(e.target.value)} placeholder="接下来要做什么？"/></label>
        <NextDate today={today} initial={lead.followUpDate>today?lead.followUpDate:undefined}/>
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
      {error&&<p className="acrm-error" role="alert">{error}</p>}
      {mode!=="detail"&&<footer><button className="acrm-button" type="button" disabled={saving||working} onClick={close}>取消</button><button className="acrm-button acrm-primary" type="submit" disabled={saving||working}>{saving?"保存中…":mode==="promote"?"确认转为商机":mode==="archive"?caption:"保存"}</button></footer>}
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
  const leads=crm.leads||[];
  const due=(l:Lead)=>l.status==="open"&&!!l.followUpDate&&l.followUpDate<=today;
  const active=leads.filter(l=>l.status==="open");
  const shown=leads.filter(l=>filter==="due"?due(l):l.status===filter)
    .filter(l=>(!category||category===l.categoryId)&&(!source||l.source===source)&&clean([categoryName(l.categoryId),l.title,l.person,l.company,l.contact,l.notes,l.owner,l.source].join(" ")).includes(clean(query)));
  if(filter==="open"||filter==="due")shown.sort((a,b)=>(a.followUpDate||"9999").localeCompare(b.followUpDate||"9999"));
  const open=(mode:Mode,lead?:Lead)=>{clearError();setEditor({mode,lead})};
  const filters=[["open","跟进中",active.length],["due","今天需联系",active.filter(due).length],["converted","已转商机",leads.filter(l=>l.status==="converted").length],["archived","已归档",leads.filter(l=>l.status==="archived").length]] as const;
  return <section className="acrm-panel">
    <header className="acrm-panel-heading"><div><h3>线索池</h3><p>只需写一句需求。确认客户后再转商机，之前不写进财务往来方。</p></div>
      {canWrite&&<div className="acrm-actions"><button className="acrm-button" type="button" onClick={()=>open("lead")}><Plus size={15}/>记线索</button>{access&&<button type="button" className="acrm-button acrm-primary" onClick={()=>open("lead")}><ScanText size={15}/>从材料识别</button>}</div>}</header>
    <div className="acrm-filter"><div className="acrm-choices">{filters.map(([k,t,total])=><button type="button" key={k} aria-pressed={k===filter} onClick={()=>setFilter(k)}>{t} {total}</button>)}</div>
      <label className="acrm-search"><Search size={15}/><input type="search" placeholder="客户、需求、电话或微信" aria-label="搜索线索" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <CategoryField compact label="按线索类别筛选" value={category} onChange={setCategory}/><select aria-label="按线索来源筛选" value={source} onChange={e=>setSource(e.target.value)} className="acrm-source"><option value="">全部来源</option>{SOURCES.map(s=><option key={s}>{s}</option>)}</select>
    </div>
    {shown.length===0?<div className="acrm-empty"><span><CheckCircle2 size={20}/></span><strong>{filter==="due"?"没有待处理的联系安排":query||source||category?"没有匹配的线索":"这里还没有线索"}</strong><p>{query||source||category?"调整类别、来源或搜索词后再看看。":filter==="open"?"刚有人来问拍摄档期？可以先记在这里。":"新记录会在这里显示。"}</p></div>:
      <div className="acrm-lead-list">{shown.map(l=><div className="acrm-lead" key={l.id}>
        <div><button className="acrm-text" type="button" onClick={()=>open("detail",l)}>{l.title}</button><small>{[l.categoryId?categoryName(l.categoryId):"",l.company,l.person,l.contact,l.materials?.length?l.materials.length+" 份材料":""].filter(Boolean).join(" · ")||"待补客户信息"}</small>
          {l.history.length>0&&<small className="acrm-last">{l.history[0].note}</small>}</div>
        <div><span className="acrm-badge">{l.source}</span><small>{l.owner}</small></div>
        <div className="acrm-num"><strong>{l.expectedCents==null?"待询价":format.format(l.expectedCents/100)}</strong><small className={due(l)?"acrm-overdue":""}>{l.status==="converted"?"已转商机":l.status==="archived"?"已归档":l.followUpDate===today?"今天联系":l.followUpDate?l.followUpDate+(due(l)?" · 已到期":""):"待安排"}</small></div>
        <div className="acrm-actions">{l.status==="open"&&canWrite&&<>
          <button type="button" className="acrm-button" onClick={()=>open("touch",l)}><CalendarDays size={14}/>记跟进</button>
          <button type="button" className="acrm-text" onClick={()=>open("promote",l)}>转商机 <ArrowRight size={14}/></button></>}
          {l.opportunityId&&<button type="button" className="acrm-text" onClick={()=>props.jump(l.opportunityId!)}>查看商机</button>}
          <button type="button" aria-label={"查看线索 "+l.title} className="acrm-icon-button" onClick={()=>open("detail",l)}><ChevronRight size={17}/></button></div>
      </div>)}</div>}
    {editor&&<LeadModal key={editor.mode} lead={editor.lead} mode={editor.mode} change={mode=>open(mode,editor.lead)}
      close={()=>{clearError();setEditor(null)}} props={{...props,save:async command=>{
        const ok=await props.save(command);
        if(ok&&command.action==="save_lead"&&!command.id){setFilter("open");setSource("");setCategory("");setQuery("")}
        if(ok&&command.action==="archive_lead"&&command.archived===false)setFilter("open");
        return ok;
      }}}/>}
  </section>;
}
