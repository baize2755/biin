import {CompanyField,CompanyLookup,CompanyAccess} from './CompanyServices';
import {ProjectAssessment} from './ProjectAssessment';
import {ProjectBudget} from './PartnershipBudget';
import {AssetAccess} from "./AssetButton";
import {Materials} from "./SmartLead";
import {QuoteWorksheet} from "./QuoteTools";
import {categoryName} from "../lib/categories.mjs";
import CategoryField from "./CategoryField";
import { useContext,useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowLeft, ArrowRight, Building2, CalendarDays, ChevronRight, CircleAlert, ClipboardList, Download,
  FileText, GitBranch, Inbox, Landmark, LoaderCircle, PackageCheck, Plus, RefreshCw,
  Search, ScanText, ShoppingBag, X,
} from "lucide-react";
import AgencyOperations from "./AgencyOperations";

import LeadDesk, {NextDate, type Lead} from "./LeadDesk";
import catalog from "../lib/services.json";

type LegacyRow = Record<string, any>;
type View = "leads" | "opportunities" | "clients" | "procurement" | "deliverables";
type Stage = "brief" | "proposal" | "quote" | "negotiation" | "won" | "lost";
type Client = { id: string; name: string; contactId?: string; notes?: string; ledgerMissing?:boolean };
type Affiliation = { id: string; clientId: string; name: string; brandId?: string; departmentId?: string; notes?: string; jobTitle?: string; email?: string; phone?: string };
type Project = { categoryId?:string;id:string; name:string; code?:string; clientId?:string; status?:string };
type BriefKey = "objective" | "audience" | "deliverables" | "channels" | "timing" | "budgetNotes" | "notes";
type Brief = Partial<Record<BriefKey,string>>;
type Opportunity = { categoryId?:string;leadId?:string;source?:string;
  id: string; title: string; clientId: string; brandId?: string; departmentId?: string; personId?: string;
  stage: Stage; owner?: string; ownerName?: string; ownerId?: string; followUpDate?: string;
  expectedCents?: number | null; closeDate?: string; probability?: number | null; lossReason?: string;
  brief?: Brief; projectId?: string; approvedQuoteId?: string; canEdit?: boolean; canApprove?:boolean; projectMissing?:boolean; ledgerMissing?:boolean;
};
type Activity={id:string;opportunityId:string;note:string;kind:"call"|"meeting"|"message"|"email"|"other";date:string;followUpDate?:string;actorName?:string;createdAt?:string};
type QuoteLine = { service: string; quantity: number; unit?: string; unitPriceCents: number; amountCents?: number; unitPriceInput?:string; quantityInput?:string };
type Quote = {
  id:string; opportunityId:string; title:string; version:number; status:"draft"|"submitted"|"approved";
  amountCents:number; items:QuoteLine[]; notes?:string; previousId?:string; approvedAt?:string;
};
type CRM = { leads?:Lead[];
  role:string; permissions?:string[]|null; actorId?:string; actorName?:string; revision:number; clients:Client[];
  brands:Affiliation[]; departments:Affiliation[]; people:Affiliation[];
  ledgerContacts:{id:string;name:string;role?:string}[]; projects:Project[]; opportunities:Opportunity[]; quotes:Quote[]; activities?:Activity[];
};
type Editor =
  | { kind:"client"; row?:Client }
  | { kind:"brand"|"department"|"person"; clientId:string; row?:Affiliation }
  | { kind:"opportunity"; row?:Opportunity;initialClientId?:string }
  | { kind:"brief"|"won"|"lost"|"followup"; row:Opportunity }
  | { kind:"quote"; opportunityId:string; row?:Quote }
  | { kind:"confirm"; title:string; description:string; action:Command };
type Command = { action:string; [key:string]: unknown };
type Outcome = { ok:boolean; revision?:number; id?:string; projectId?:string };
type Props = { permissions?:string[]; initial?:{targetLead?:string;timeline?:boolean;projectId?:string;view?:View;opportunityId?:string;quickAdd?:boolean;dueOnly?:boolean}; onCollaborate?:(id:string)=>void; records:LegacyRow[]; onOpenProject(id:string):void; onOpenContract(projectId:string):void; onOpenLedger(projectId:string):void; onRefresh():void };
type Browser = Window & {
  FLCloud?: {call(path:string, body?:Command):Promise<unknown>};
  filmledger?: {agency?:{overview?:()=>Promise<unknown>;command?:(action:Command)=>Promise<unknown>;exportData?:()=>Promise<unknown>}};
};

const STAGE:Record<Stage,string>={brief:"需求与 Brief",proposal:"创意提案",quote:"报价",negotiation:"洽谈",won:"已赢单",lost:"已失单"};
const OPEN:Stage[]=["brief","proposal","quote","negotiation"];
const STAGES:Stage[]=[...OPEN,"won","lost"];
const CONTACT_MODES={call:"电话",meeting:"会议",message:"即时消息",email:"邮件",other:"其他"};
const QUOTE_STATE:Record<Quote["status"],string>={draft:"草稿",submitted:"已提交审批",approved:"已批准"};
const BRIEF_FIELDS:[BriefKey,string][]=[["objective","项目目标"],["audience","目标人群"],["deliverables","预期交付"],["channels","发布渠道"],["timing","关键时间"],["budgetNotes","预算与限制"],["notes","沟通纪要"]];
const HEADINGS:Record<View,[string,string]> = {
  leads:["线索池","先留存客户需求和联系计划，确认后再进入商机。"],
  opportunities:["商机跟进","从客户需求、Brief 和报价走到签约立项。"],
  clients:["客户档案","把公司、品牌、部门和联系人放进同一档案。"],
  procurement:["供应商与采购","管理与项目关联的采购协作。"],
  deliverables:["交付与验收","查看归属于项目的交付和验收记录。"],
};
const RMB=new Intl.NumberFormat("zh-CN",{style:"currency",currency:"CNY",maximumFractionDigits:2});
const money=(value?:number|null)=>typeof value==="number"&&Number.isFinite(value)?RMB.format(value/100):"—";
const yuan=(value?:number|null)=>typeof value==="number"?(value/100).toFixed(2):"";
const chinaDate=(at=new Date())=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit"}).format(at);
const dash=(v?:string)=>v||"—";
const editorTitle=(editor:Editor)=>{
  if(editor.kind==="confirm")return editor.title;
  if(editor.kind==="brief")return "编辑客户 Brief";
  if(editor.kind==="won")return "赢单并关联项目";
  if(editor.kind==="lost")return "标记失单";
  if(editor.kind==="followup")return "记录客户跟进";
  const titles:Record<typeof editor.kind,string>={client:"客户公司",brand:"品牌",department:"部门",person:"客户联系人",opportunity:"商机",quote:"报价"};
  return (editor.row?"编辑":"新建")+titles[editor.kind];
};
async function cloud(body?:Command){
  const w=window as Browser;
  if(body&&w.filmledger?.agency?.command)return w.filmledger.agency.command(body);
  if(!body&&w.filmledger?.agency?.overview)return w.filmledger.agency.overview();
  if(w.FLCloud?.call)return w.FLCloud.call("/api/crm",body);
  throw Error("客户与商机需要连接正式云端工作台。");
}
function Button({children,onClick,primary=false,busy=false,disabled=false,type="button"}:{children:ReactNode;onClick?:()=>void;primary?:boolean;busy?:boolean;disabled?:boolean;type?:"button"|"submit"}){
  return <button type={type} className={`acrm-button${primary?" acrm-primary":""}`} disabled={busy||disabled} onClick={onClick}>{busy?<LoaderCircle size={15} className="acrm-spin"/>:null}{children}</button>;
}
function Empty({title,description}:{title:string;description?:string}){
  return <div className="acrm-empty"><span><Inbox size={25}/></span><strong>{title}</strong>{description&&<p>{description}</p>}</div>;
}
function Badge({children,tone=""}:{children:ReactNode;tone?:string}){
  return <span className={`acrm-badge ${tone}`}>{children}</span>;
}
function Alert({children}:{children:ReactNode}){return <p className="acrm-error" role="alert"><CircleAlert size={16}/>{children}</p>;}
function Table({label,headers,children}:{label:string;headers:string[];children:ReactNode}){
  return <div className="acrm-table-scroll"><table className="acrm-table" aria-label={label}><thead><tr>{headers.map((h,i)=><th key={i} scope="col">{h||<span className="acrm-sr">操作</span>}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}
function Panel({title,detail,action,children}:{title:string;detail?:string;action?:ReactNode;children:ReactNode}){
  return <section className="acrm-panel"><header className="acrm-panel-heading"><div><h3>{title}</h3>{detail&&<p>{detail}</p>}</div>{action}</header>{children}</section>;
}
function Field({label,name,initial="",required=false,type="text",full=false,hint,maxLength=160,min,max,step,readOnly=false}:{label:string;name:string;initial?:string;required?:boolean;type?:string;full?:boolean;hint?:string;maxLength?:number;min?:string;max?:string;step?:string;readOnly?:boolean}){
  return <label className={`acrm-field${full?" acrm-full":""}`}><span>{label}{required?" *":""}</span>
    {type==="textarea"?<textarea rows={3} name={name} defaultValue={initial} required={required} maxLength={maxLength}/>:
      <input name={name} defaultValue={initial} required={required} type={type} maxLength={maxLength} min={min} max={max} step={step} readOnly={readOnly}/>}
    {hint&&<small>{hint}</small>}
  </label>;
}
function Select({label,name,options,initial="",value,onChange,required=false,placeholder="请选择"}:{label:string;name:string;options:[string,string][];initial?:string;value?:string;onChange?:(v:string)=>void;required?:boolean;placeholder?:string}){
  return <label className="acrm-field"><span>{label}{required?" *":""}</span><select name={name} {...(value===undefined?{defaultValue:initial}:{value})} required={required} onChange={(e)=>onChange?.(e.target.value)}><option value="">{placeholder}</option>{options.map(([id,v])=><option key={id} value={id}>{v}</option>)}</select></label>;
}
function Dialog({title,children,close,locked}:{title:string;children:ReactNode;close:()=>void;locked:boolean}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{ref.current?.showModal();},[]);
  return <dialog className="acrm-dialog" ref={ref} aria-label={title} onCancel={e=>{e.preventDefault();if(!locked)close();}}>
    <div className="acrm-dialog-head"><h3>{title}</h3><button aria-label="关闭" type="button" className="acrm-icon-button" disabled={locked} onClick={close}><X size={20}/></button></div>{children}
  </dialog>;
}
function QuoteFields({lines,setLines}:{lines:QuoteLine[];setLines:(x:QuoteLine[])=>void}){
  const groups=[...new Set(catalog.map(c=>c.group))];
  const [group,setGroup]=useState(groups[0]);
  const [search,setSearch]=useState("");
  const items=catalog.filter(c=>search.trim()?(c.group+" "+c.name+" "+c.scope).toLowerCase().includes(search.trim().toLowerCase()):c.group===group);
  function addItem(c:typeof catalog[number]){
    const row={service:c.name,quantity:1,unit:c.unit,unitPriceCents:c.base*100,...(!c.base?{unitPriceInput:""}:{})};
    setLines(lines.length===1&&!lines[0].service&&!lines[0].unitPriceCents?[row]:[...lines,row]);
  }
  const patch=(index:number,fields:Partial<QuoteLine>)=>setLines(lines.map((line,i)=>i===index?{...line,...fields}:line));
  return <div className="acrm-lines acrm-full"><div className="acrm-line-bar"><strong>报价明细</strong><Button onClick={()=>setLines([...lines,{service:"",quantity:1,unit:"项",unitPriceCents:0}])} disabled={lines.length>=50}><Plus size={14}/>添加行</Button></div>
    <QuoteWorksheet lines={lines} setLines={setLines}/>
    <details className="acrm-services"><summary>从服务菜单添加项目</summary>
      <div className="acrm-filter"><select className="acrm-source" aria-label="服务分类" value={group} onChange={e=>{setGroup(e.target.value);setSearch("")}}>{groups.map(g=><option key={g}>{g}</option>)}</select>
        <label className="acrm-search"><Search size={14}/><input type="search" aria-label="搜索服务" placeholder="搜索全部服务" value={search} onChange={e=>setSearch(e.target.value)}/></label></div>
      <p>参考价仅供起草。数量、税费、服务范围和对客价格请逐项确认。</p>
      <div>{items.map(c=><button type="button" key={c.id} disabled={lines.length>=50} onClick={()=>addItem(c)}><span>{c.name}<small>{c.scope}</small></span><b>{c.base?money(c.base*100)+"/"+c.unit:"面议"}</b><Plus size={15}/></button>)}{!items.length&&<p>未匹配到服务，可直接填写下方明细。</p>}</div>
    </details>
    {lines.map((line,index)=><div className="acrm-line" key={index}>
      <label><span>服务</span><input aria-label={`第 ${index+1} 行服务`} value={line.service} maxLength={120} required onChange={e=>patch(index,{service:e.target.value})}/></label>
      <label><span>数量</span><input aria-label={`第 ${index+1} 行数量`} type="number" min="0.001" step="0.001" value={line.quantityInput??line.quantity} required onChange={e=>patch(index,{quantityInput:e.target.value,quantity:Number(e.target.value)})}/></label>
      <label><span>单位</span><input aria-label={`第 ${index+1} 行单位`} value={line.unit||""} maxLength={20} onChange={e=>patch(index,{unit:e.target.value})}/></label>
      <label><span>单价（元）</span><input aria-label={`第 ${index+1} 行单价`} type="number" min="0" step="0.01" value={line.unitPriceInput??yuan(line.unitPriceCents)} required onChange={e=>patch(index,{unitPriceInput:e.target.value,unitPriceCents:Math.round(Number(e.target.value)*100)})}/></label>
      <button type="button" className="acrm-icon-button" aria-label={`删除第 ${index+1} 行`} disabled={lines.length<2} onClick={()=>setLines(lines.filter((_,i)=>i!==index))}><X size={17}/></button>
    </div>)}
    <p>报价合计（预览） <strong>{money(lines.reduce((sum,line)=>sum+Math.round(line.unitPriceCents*line.quantity),0))}</strong></p>
  </div>;
}

function linkedProjects(data:CRM,o:Opportunity){
  const contactId=data.clients.find(c=>c.id===o.clientId)?.contactId;
  return data.projects.filter(p=>(p.clientId===o.clientId||!!contactId&&p.clientId===contactId)&&
    !data.opportunities.some(other=>other.id!==o.id&&other.projectId===p.id));
}
function EditorForm({editor,data,busy,error,close,save}:{editor:Editor;data:CRM;busy:boolean;error:string;close:()=>void;save:(x:Command)=>void}){
  const canAnalyze=useContext(CompanyAccess)&&!!(window as any).BAICE_STANDALONE;
  const initial = editor.kind==="opportunity"?editor.row:undefined;
  const [client,setClient]=useState(initial?.clientId||(editor.kind==="opportunity"?editor.initialClientId:"")||"");
  const [brand,setBrand]=useState(initial?.brandId||(editor.kind==="person"?editor.row?.brandId:"")||"");
  const [clientName,setClientName]=useState(editor.kind==="client"?editor.row?.name||"": "");
  const [ledgerContact,setLedgerContact]=useState(editor.kind==="client"?editor.row?.contactId||"":"");
  const [department,setDepartment]=useState(initial?.departmentId||(editor.kind==="person"?editor.row?.departmentId:"")||"");
  const [person,setPerson]=useState(initial?.personId||"");
  const [lines,setLines]=useState<QuoteLine[]>(editor.kind==="quote"&&editor.row?.items.length?editor.row.items:[{service:"",quantity:1,unit:"项",unitPriceCents:0}]);
  const [followNote,setFollowNote]=useState("");
  const [lineError,setLineError]=useState("");
  const selections=(rows:{id:string;name:string}[]):[string,string][]=>rows.map((r)=>[r.id,r.name]);
  let fields:ReactNode, note="";
  if(editor.kind==="client"){
    const linkedName=data.ledgerContacts.find(c=>c.id===ledgerContact)?.name;
    fields=<>{!editor.row&&<Select label="账本往来对象" name="contactId" options={data.ledgerContacts.map(c=>[c.id,[c.name,c.role].filter(Boolean).join(" · ")])} value={ledgerContact} onChange={setLedgerContact} placeholder="未关联时新建客户往来对象"/>}
      <CompanyField className="acrm-field acrm-full" caption="公司名称 *" lookup={{scene:"search",keyword:linkedName||clientName,localNames:data.clients.map(c=>c.name),
        localBrands:data.brands.map(b=>({brand:b.name,company:data.clients.find(c=>c.id===b.clientId)?.name||""})),onPick:ledgerContact?undefined:c=>setClientName(c.name)}}>
        <input name="name" value={linkedName||clientName} onChange={e=>setClientName(e.target.value)} required maxLength={160} readOnly={Boolean(ledgerContact)}/>
      </CompanyField>
      <Field label="公司备注" name="notes" type="textarea" initial={editor.row?.notes} maxLength={2400} full/></>;
    note=editor.row?"公司名称来自原账本往来对象。如需更名，请在原有合作方中修改。":"可关联已有账本往来对象。选择后将采用其正式名称。";
  } else if(editor.kind==="brand"||editor.kind==="department"||editor.kind==="person"){
    const row=editor.row;
    const clientBrands=data.brands.filter((r)=>r.clientId===editor.clientId);
    const clientDepartments=data.departments.filter((r)=>r.clientId===editor.clientId&&(!brand||!r.brandId||r.brandId===brand));
    fields=<><Field label={editor.kind==="brand"?"品牌名称":editor.kind==="department"?"部门名称":"联系人姓名"} name="name" initial={row?.name} required full/>
      {editor.kind!=="brand"&&<Select label="所属品牌" name="brandId" options={selections(clientBrands)} initial={row?.brandId} onChange={v=>{setBrand(v);setDepartment("");}} placeholder="公司级 / 未指定"/>}
      {editor.kind==="person"&&<><Select label="所属部门" name="departmentId" options={selections(clientDepartments)} value={department} onChange={setDepartment} placeholder="未指定"/><Field label="职务" name="jobTitle" initial={row?.jobTitle}/><Field label="邮箱" name="email" initial={row?.email} type="email"/><Field label="电话" name="phone" type="tel" initial={row?.phone}/></>}
      <Field label="备注" name="notes" type="textarea" initial={row?.notes} maxLength={2000} full/>
    </>;
  } else if(editor.kind==="opportunity"){
    const matchingBrands=data.brands.filter((r)=>r.clientId===client);
    const matchingDepartments=data.departments.filter((r)=>r.clientId===client&&(!brand||!r.brandId||r.brandId===brand));
    const matchingPeople=data.people.filter((r)=>r.clientId===client&&(!brand||!r.brandId||r.brandId===brand)&&(!department||!r.departmentId||r.departmentId===department));
    fields=<><Field name="title" label="商机名称" initial={initial?.title} required full/>
      <CategoryField initial={initial?.categoryId||""} className="acrm-full"/>
      <CompanyField className="acrm-field" caption="客户公司 *" lookup={client?{scene:"search",keyword:data.clients.find(c=>c.id===client)?.name,localNames:data.clients.map(c=>c.name)}:undefined}>
        <select name="clientId" value={client} onChange={e=>{setClient(e.target.value);setBrand("");setDepartment("");setPerson("");}} required>
          <option value="">请选择</option>{data.clients.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </CompanyField>
      <Select name="brandId" label="品牌" options={selections(matchingBrands)} value={brand} onChange={v=>{setBrand(v);setDepartment("");setPerson("");}} placeholder="未指定"/>
      <Select name="departmentId" label="部门" options={selections(matchingDepartments)} value={department} onChange={v=>{setDepartment(v);setPerson("");}} placeholder="未指定"/>
      <Select name="personId" label="联系人" options={selections(matchingPeople)} value={person} onChange={setPerson} placeholder="未指定"/>
      <Field name="owner" label="跟进负责人" initial={initial?.owner||data.actorName||""} readOnly={data.permissions ? !data.permissions.includes("sales.approve") : data.role!=="admin"} maxLength={120}/>
      <Select name="stage" label="销售阶段" options={OPEN.map(s=>[s,STAGE[s]])} initial={initial?.stage||"brief"} required/>
      <Field name="expected" label="预计金额（元）" type="number" min="0" step="0.01" initial={yuan(initial?.expectedCents)}/>
      <Field name="probability" label="成交概率（%）" type="number" min="0" max="100" step="1" initial={initial?.probability==null?"":String(initial.probability)}/>
      <NextDate today={chinaDate()} label="下次跟进日" initial={initial?.followUpDate}/>
      <Field name="closeDate" label="预计成交日" type="date" initial={initial?.closeDate}/>
    </>;
    note="预计金额用于跟进和漏斗判断，不会记入财务。";
  } else if(editor.kind==="brief"){
    fields=<>{BRIEF_FIELDS.map(([key,label])=><Field key={key} name={key} label={label} initial={editor.row.brief?.[key]} type="textarea" maxLength={2000} full={key==="notes"}/>)}</>;
    note="把客户口头需求落到文字。Brief 是内部记录，不会发送给客户。";
  } else if(editor.kind==="followup"){
    fields=<><Select name="kind" label="跟进方式" options={Object.entries(CONTACT_MODES)} initial="message" required/>
      <Field name="date" label="联系日期" type="date" initial={chinaDate()} max={chinaDate()} required/>
      <NextDate today={chinaDate()} label="下次跟进" initial={editor.row.followUpDate&&editor.row.followUpDate>chinaDate()?editor.row.followUpDate:undefined}/>
      <div className="acrm-choices acrm-full">{["已发提案","已发报价","预算待定","已约会面","等客户确认"].map(s=><button type="button" key={s} onClick={()=>setFollowNote(prev=>prev?prev+"，"+s:s)}>{s}</button>)}</div>
      <label className="acrm-field acrm-full">跟进记录 *<textarea name="note" maxLength={2200} rows={3} required value={followNote} onChange={e=>setFollowNote(e.target.value)}/></label>
    </>;
    note="联系日期和下次跟进日期分开保存。下次跟进日可留空。";
  } else if(editor.kind==="quote"){
    fields=<><Field name="title" label="报价名称" initial={editor.row?.title||(data.opportunities.find(o=>o.id===editor.opportunityId)?.title||"")+"报价单"} required full/><QuoteFields lines={lines} setLines={setLines}/><Field name="notes" label="服务范围、税费及对外说明（随报价单导出）" initial={editor.row?.notes} type="textarea" maxLength={2000} full/></>;
    note="报价与财务入账分开。提交后的版本保留记录，后续调价时新建修订。";
  } else if(editor.kind==="won"){
    fields=<><Select name="projectId" label="关联当前客户的现有项目" options={linkedProjects(data,editor.row).map(p=>[p.id,[p.code,p.name].filter(Boolean).join(" · ")])} placeholder="自动新建项目"/>
      {canAnalyze&&<small className="acrm-full">已连接豆包时，赢单后会自动评估。项目摘要、Brief 和金额将交给所选服务，使用中台授权时由中台转发，会消耗额度。</small>}</>;
    note="使用最新批准报价赢单。可进入同一个项目查看合同和现有账本，不会自动确认收入。";
  } else if(editor.kind==="lost"){
    fields=<Field name="lossReason" label="失单原因" initial={editor.row.lossReason} type="textarea" maxLength={1000} full required/>;
  } else {
    fields=null;
    note=editor.kind==="confirm"?editor.description:"";
  }
  function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();setLineError("");
    const values=Object.fromEntries(new FormData(e.currentTarget)) as Record<string,string>;
    let payload:Command;
    if(editor.kind==="confirm")payload=editor.action;
    else if(editor.kind==="brief")payload={action:"save_brief",id:editor.row.id,brief:values};
    else if(editor.kind==="followup")payload={...values,action:"save_followup",id:editor.row.id};
    else if(editor.kind==="lost")payload={action:"mark_lost",id:editor.row.id,lossReason:values.lossReason};
    else if(editor.kind==="won")payload={action:"mark_won",id:editor.row.id,...(values.projectId?{projectId:values.projectId}:{})};
    else if(editor.kind==="quote"){
      if(lines.some(r=>!r.service.trim()||r.quantity<=0||r.unitPriceCents<0)){setLineError("请核对报价明细的服务、数量和单价。");return;}
      payload={action:"save_quote",...values,opportunityId:editor.opportunityId,items:lines.map(({service,quantity,unit,unitPriceCents})=>({service,quantity,unit,unitPriceCents}))};
      if(editor.row)payload.id=editor.row.id;
    } else {
      payload={...values,action:`save_${editor.kind}`};
      if("row" in editor&&editor.row)payload.id=editor.row.id;
      if("clientId" in editor)payload.clientId=editor.clientId;
      if(editor.kind==="opportunity"){
        delete payload.expected;delete payload.probability;
        payload.expectedCents=values.expected===""?null:Math.round(Number(values.expected)*100);
        payload.probability=values.probability===""?null:Number(values.probability);
      }
    }
    save(payload);
  }
  return <Dialog title={editorTitle(editor)} close={close} locked={busy}><form className="acrm-edit" onSubmit={submit}>
    {note&&<p className="acrm-form-note">{note}</p>}<div className="acrm-fields">{fields}</div>
    {(error||lineError)&&<Alert>{error||lineError}</Alert>}
    <footer><Button onClick={close} disabled={busy}>取消</Button><Button type="submit" primary busy={busy}>{editor.kind==="confirm"?"确认":editor.kind==="won"?"确认赢单":"保存"}</Button></footer>
  </form></Dialog>;
}

export default function AgencyCRM({permissions,initial,records,onOpenProject,onOpenContract,onOpenLedger,onRefresh,onCollaborate}:Props){
  const viewOk=(v:View)=>!permissions||permissions.includes(v==="procurement"?"procurement.read":v==="deliverables"?"delivery.read":"sales.read");
  const preferred = ():View => initial?.view&&viewOk(initial.view)?initial.view:viewOk("opportunities")?"opportunities":viewOk("procurement")?"procurement":"deliverables";
  const [data,setData]=useState<CRM|null>(null);
  const [view,setView]=useState<View>(preferred);
  const [projectId,setProjectId]=useState(initial?.projectId||"");
  const [clientId,setClientId]=useState("");
  const [opportunityId,setOpportunityId]=useState("");
  const [query,setQuery]=useState("");
  const access=useContext(AssetAccess);
  const [category,setCategory]=useState("");
  const [filter,setFilter]=useState<"all"|"active"|"due"|"wait">(initial?.dueOnly?"due":"all");
  const [quickAdd,setQuickAdd]=useState(Boolean(initial?.quickAdd));
  const [stage,setStage]=useState<Stage|"">("");
  const [detail,setDetail]=useState<"overview"|"brief"|"quotes"|"followup">("overview");
  const [loadError,setLoadError]=useState("");
  const [error,setError]=useState("");
  const [saving,setSaving]=useState(false);
  const [exporting,setExporting]=useState(false);
  const [status,setStatus]=useState("");
  const [editor,setEditor]=useState<Editor|null>(null);
  const busyRef=useRef(false);
  const latestRead=useRef(0);
  async function refresh(){
    const generation=++latestRead.current;
    setLoadError("");
    try{
      const result=await cloud() as CRM & {ok?:boolean;error?:string};
      if(!result||result.error||result.ok===false)throw Error(result?.error||"暂时无法读取客户与商机。");
      if(generation===latestRead.current)setData(result);
      return result;
    }catch(e){
      const msg=e instanceof Error?e.message:"暂时无法读取客户与商机。";
      if(generation===latestRead.current)setLoadError(msg);
      return null;
    }
  }
  useEffect(()=>{
    if(!viewOk("opportunities"))return;
    void refresh();
    const onSaved=(event:Event)=>{
      if((event as CustomEvent).detail==="createLead")void refresh();
    };
    window.addEventListener("biin-mobile-saved",onSaved);
    return ()=>{
      latestRead.current++;
      window.removeEventListener("biin-mobile-saved",onSaved);
    };
  },[permissions?.join(",")]);
  useEffect(()=>{setView(preferred());setProjectId(initial?.projectId||"");setOpportunityId(initial?.opportunityId||"");setClientId("");setQuery("");setCategory("");setStage("");setDetail("overview");setFilter(initial?.dueOnly?"due":"all");setQuickAdd(Boolean(initial?.quickAdd));},[initial?.view,initial?.projectId,initial?.opportunityId,initial?.quickAdd,initial?.dueOnly,permissions?.join(",")]);
  function selectView(v:View){setView(v);setClientId("");setOpportunityId("");setDetail("overview");setQuery("");setCategory("");setStage("");setStatus("");setFilter("all");setQuickAdd(false);setError("");if(v==="leads")setProjectId("");}
  function edit(e:Editor){setError("");setStatus("");setEditor(e);}
  const assessments=useContext(CompanyAccess)&&!!(window as any).BAICE_STANDALONE;
  async function save(command:Command){
    if(busyRef.current||!data)return false;
    busyRef.current=true;setSaving(true);setError("");setStatus("");
    try{
      const outcome=await cloud({...command,revision:data.revision}) as Outcome & {error?:string};
      if(!outcome.ok)throw Error(outcome.error||"操作没有完成。");
      setEditor(null);
      if(command.action==="mark_won"&&outcome.projectId){
        window.dispatchEvent(new Event('baice-tasks-change'));
        setDetail("overview");
      }
      const fresh=await refresh();
      if(command.action==="mark_won"||command.action==="save_client"||command.action==="convert_lead"){
        try{await onRefresh();}catch{setStatus("已保存。原项目列表稍后可重新刷新。");return true;}
      }
      if((command.action==="save_opportunity"||command.action==="convert_lead")&&outcome.id){setProjectId("");selectView("opportunities");setOpportunityId(outcome.id);setDetail("overview");}
      if(command.action==="save_client"&&outcome.id)setClientId(outcome.id);
      if(command.action==="save_followup")setDetail("followup");
      if(command.action==="save_quote"||command.action==="revise_quote"||command.action==="submit_quote"||command.action==="approve_quote")setDetail("quotes");
      setStatus(fresh?(command.action==="mark_won"?"已赢单，可以打开关联项目。":"已保存。"):"已保存。重新读取未完成，可稍后刷新查看。");
      return true;
    }catch(e){setError(e instanceof Error?e.message:"操作没有完成。");return false;}
    finally{setSaving(false);busyRef.current=false;}
  }
  const matches=(...texts:(string|undefined)[])=>texts.join(" ").toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
  const search=(placeholder:string)=><label className="acrm-search"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} type="search" aria-label={placeholder} placeholder={placeholder}/></label>;
  const confirm=(title:string,description:string,action:Command)=>edit({kind:"confirm",title,description,action});
  const heading=HEADINGS[view];
  const nav:[View,string,typeof Building2][]=[["leads","线索池",Inbox],["opportunities","商机跟进",GitBranch],["clients","客户档案",Building2],["procurement","采购协作",ShoppingBag],["deliverables","交付验收",PackageCheck]];
  const scope=projectId?records.find(r=>r.kind==="project"&&r.id===projectId):undefined;
  const frames=<>{projectId&&<div className="acrm-scope"><span><ClipboardList size={15}/>项目视角 · {scope?.name||data?.projects.find(p=>p.id===projectId)?.name||projectId}</span><div className="acrm-actions">{onCollaborate&&<Button primary onClick={()=>onCollaborate(projectId)}>委托伙伴</Button>}<button type="button" className="acrm-text" onClick={()=>{setProjectId("");setOpportunityId("");}}>查看全部</button></div></div>}
    <nav className="acrm-nav" aria-label="客户与项目协作">{nav.filter(([id])=>viewOk(id)).map(([id,label,Icon])=><button key={id} type="button" aria-current={id===view?"page":undefined} onClick={()=>selectView(id)}><Icon size={16}/>{label}</button>)}</nav></>;
  if(view==="procurement"||view==="deliverables")return <div className="acrm">{frames}<AgencyOperations records={records as Array<{kind?:string;id?:string;name?:string;code?:string;role?:string}>} view={view} projectId={projectId||undefined} onOpenProject={onOpenProject}/></div>;
  if(!data)return <div className="acrm">{frames}<Panel title={heading[0]} detail={heading[1]} action={loadError?<Button onClick={()=>void refresh()}><RefreshCw size={15}/>重试</Button>:undefined}>
    {loadError?<Alert>{loadError}</Alert>:<p className="acrm-loading" role="status"><LoaderCircle className="acrm-spin" size={18}/>正在连接客户工作台</p>}
  </Panel></div>;

  const crm:CRM=data;
  const effective=crm.permissions??permissions;
  const admin=effective?effective.includes("sales.approve"):crm.role==="admin";
  const workspaceUser=effective?effective.includes("sales.write"):admin||crm.role==="companion";
  const masterUser=effective?workspaceUser:admin;
  const financeUser=effective?effective.includes("finance.read"):admin;
  const projectUser=effective?effective.includes("project.read"):true;
  const archiveUser=effective?effective.includes("settings.manage")&&effective.includes("sales.read")&&effective.includes("procurement.read")&&effective.includes("delivery.read"):admin;
  const lookup=(rows:{id:string;name:string}[],id?:string)=>rows.find(r=>r.id===id)?.name||"";
  const customer=(id:string)=>lookup(crm.clients,id);
  const currentQuotes=new Map<string,Quote>();
  for(const quote of crm.quotes)if(quote.version>(currentQuotes.get(quote.opportunityId)?.version||0))currentQuotes.set(quote.opportunityId,quote);
  const salesValue=(o:Opportunity)=>{
    const quote=currentQuotes.get(o.id);
    return quote?.status==="approved"?quote.amountCents:o.expectedCents;
  };
  const selected=crm.opportunities.find(o=>o.id===opportunityId&&(!projectId||o.projectId===projectId));
  const currentClient=crm.clients.find(c=>c.id===clientId);
  const exportData=(window as Browser).filmledger?.agency?.exportData;
  async function download(){
    if(!exportData||exporting)return;
    setExporting(true);setLoadError("");setStatus("");
    try{await exportData();setStatus("经营数据归档已下载。");}
    catch(e){setLoadError(e instanceof Error?e.message:"经营归档未下载完成。");}
    finally{setExporting(false);}
  }
  const dateToday=chinaDate();
  const late=(o:Opportunity)=>OPEN.includes(o.stage)&&o.followUpDate&&o.followUpDate<dateToday;
  const jumpTo=(id:string)=>{setOpportunityId(id);setDetail("overview");};
  const link=(name:string,action:()=>void,back=false)=><button type="button" className="acrm-text" onClick={action}>{back&&<ArrowLeft size={14}/>} {name}</button>;
  const relatedProject=(id:string)=><div className="acrm-actions">
    {onCollaborate&&projectUser&&!projectId&&<Button primary onClick={()=>onCollaborate(id)}>委托伙伴</Button>}
    {projectUser&&<Button onClick={()=>onOpenProject(id)}><ClipboardList size={15}/>项目排期</Button>}
    {financeUser&&<Button onClick={()=>onOpenContract(id)}><FileText size={15}/>项目合同</Button>}
    {financeUser&&<Button onClick={()=>onOpenLedger(id)}><Landmark size={15}/>项目收支</Button>}
  </div>;

  function clientDirectory(){
    const rows=crm.clients.filter(c=>matches(c.name,c.notes,...[...crm.brands,...crm.departments,...crm.people].filter(b=>b.clientId===c.id).flatMap(b=>[b.name,b.phone,b.email,b.notes])));
    if(!currentClient)return <Panel title="客户公司" detail="用同一客户关联商机、品牌与账本往来对象。" action={masterUser?<Button primary onClick={()=>edit({kind:"client"})}><Plus size={15}/>新建客户</Button>:null}>
      <div className="acrm-filter">{search("搜索客户、品牌、联系人、电话或邮箱")}</div>
      {rows.length?<Table label="客户公司" headers={["客户","品牌","部门","联系人",""]}>{rows.map(c=><tr key={c.id}>
        <td>{link(c.name,()=>setClientId(c.id))}{c.notes&&<small>{c.notes}</small>}</td>
        <td>{crm.brands.filter(r=>r.clientId===c.id).length}</td><td>{crm.departments.filter(r=>r.clientId===c.id).length}</td><td>{crm.people.filter(r=>r.clientId===c.id).length}</td>
        <td><button aria-label={`打开客户 ${c.name}`} type="button" className="acrm-icon-button" onClick={()=>setClientId(c.id)}><ChevronRight size={16}/></button></td>
      </tr>)}</Table>:<Empty title={query?"没有匹配的客户":"尚未建立客户档案"} description={query?"换一个搜索词试试。":"先建立一家公司，再添加品牌、部门和实际联系人。"}/>}
    </Panel>;
    const c=currentClient;
    const groups:[string,"brand"|"department"|"person",Affiliation[]][]=[["品牌","brand",crm.brands],["部门","department",crm.departments],["联系人","person",crm.people]];
    const pipeline=crm.opportunities.filter(o=>o.clientId===c.id);
    return <div className="acrm-stack"><div>{link("返回客户档案",()=>setClientId(""),true)}</div><Panel title={c.name} detail={c.notes||"客户公司总览"} action={masterUser?<Button onClick={()=>edit({kind:"client",row:c})}>编辑公司</Button>:null}>
      <CompanyLookup scene="search" localNames={crm.clients.map(item=>item.name)} keyword={c.name}/>
      <div className="acrm-facts"><div><small>财务往来对象</small><strong>{dash(lookup(crm.ledgerContacts,c.contactId))}</strong></div><div><small>在跟商机</small><strong>{crm.opportunities.filter(o=>o.clientId===c.id&&OPEN.includes(o.stage)).length}</strong></div></div>
    </Panel>
    <Panel title="这个客户的商机" detail={pipeline.length+" 条 · 有批准报价时显示报价，否则显示预估"} action={workspaceUser?<Button primary onClick={()=>edit({kind:"opportunity",initialClientId:c.id})}><Plus size={15}/>新增商机</Button>:null}>
      {pipeline.length?<div className="acrm-client-deals">{pipeline.map(o=><div key={o.id}>
        {link(o.title,()=>{setProjectId("");selectView("opportunities");jumpTo(o.id)})}<span>{STAGE[o.stage]}</span><strong className="acrm-num">{money(salesValue(o))}</strong>
        {o.projectId&&!o.projectMissing&&projectUser?<Button onClick={()=>onOpenProject(o.projectId!)}>打开项目</Button>:o.canEdit?<Button onClick={()=>edit({kind:"followup",row:o})}>记跟进</Button>:<span/>}
      </div>)}</div>:<Empty title="还没有相关商机"/>}
    </Panel><div className="acrm-client-grid">{groups.map(([label,kind,all])=>{const rows=all.filter(r=>r.clientId===c.id);return <Panel key={kind} title={label} action={masterUser?<Button onClick={()=>edit({kind,clientId:c.id})}><Plus size={15}/>新增</Button>:null}>
      {rows.length?<ul className="acrm-relation-list">{rows.map(r=><li key={r.id}><div><strong>{r.name}</strong><small>{[r.jobTitle,lookup(crm.brands,r.brandId),lookup(crm.departments,r.departmentId),r.email,r.phone].filter(Boolean).join(" · ")}</small>{r.notes&&<p>{r.notes}</p>}</div>{admin&&link("编辑",()=>edit({kind,clientId:c.id,row:r}))}</li>)}</ul>:<Empty title={`暂无${label}`}/>}
    </Panel>;})}</div></div>;
  }
  function exportQuote(o:Opportunity,q:Quote){
    if(q.status!=="approved")return;
    const text=(value:string|number)=>{
      const item=String(value??"");
      const safe=/^[\s\x00-\x1f]*[=+\-@]/.test(item)?"'"+item:item;
      return '"'+safe.replaceAll('"','""')+'"';
    };
    const rows=[
      ["报价名称",q.title],["客户",customer(o.clientId)],["版本","V"+q.version],["批准日期",q.approvedAt?chinaDate(new Date(q.approvedAt)):""],["币种","人民币（元）"],
      ["服务","数量","单位","单价","金额"],
      ...q.items.map(line=>[line.service,line.quantity,line.unit||"项",yuan(line.unitPriceCents),yuan(line.amountCents)]),
      ["合计","","","",yuan(q.amountCents)],["服务范围、税费与备注",q.notes||""]
    ];
    const csv=rows.map(row=>row.map(text).join(",")).join("\r\n");
    const url=URL.createObjectURL(new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8;"}));
    const title=q.title.replace(/[<>:"/\\|?*\x00-\x1f]/g,"-").slice(0,56)||"报价单";
    const a=document.createElement("a");a.download=title+"-V"+q.version+"-"+chinaDate()+".csv";
    a.href=url;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
    setStatus("已请求导出报价明细，请检查下载文件并复核对外说明。");
  }
  function winAction(o:Opportunity,enabled=true){
    if(!OPEN.includes(o.stage))return null;
    const choose=linkedProjects(crm,o).length>0;
    return <><Button primary busy={saving} disabled={!enabled} onClick={()=>choose?edit({kind:"won",row:o}):void save({action:"mark_won",id:o.id})}>赢单并立项 <ArrowRight size={16}/></Button>
      {enabled&&assessments&&!choose&&<small>连接豆包后，立项会自动用项目摘要、Brief 和金额评估，消耗所选服务额度。</small>}</>;
  }
  function quotePanel(o:Opportunity){
    const quotes=crm.quotes.filter(q=>q.opportunityId===o.id).sort((a,b)=>b.version-a.version);
    const current=quotes[0];
    const canEdit=Boolean(o.canEdit);
    return <Panel title="报价与版本" detail="每次提交后保留历史。只有最新批准版可用于赢单。" action={canEdit&&!current?<Button primary onClick={()=>edit({kind:"quote",opportunityId:o.id})}><Plus size={15}/>新建报价</Button>:null}>
      {quotes.length?<div className="acrm-quote-list">{quotes.map((q)=>{
        const latest=current.id===q.id;
        return <section className="acrm-quote-card" key={q.id}><div className="acrm-version-head"><div><span>V{q.version}{latest?" · 最新版":""}</span><h4>{q.title}</h4></div><div><Badge tone={q.status==="approved"?"green":q.status==="submitted"?"gold":""}>{QUOTE_STATE[q.status]}</Badge><strong>{money(q.amountCents)}</strong></div></div>
          <details open={latest}><summary>查看报价明细</summary><Table label={q.title+" 明细"} headers={["服务","数量","单价","金额"]}>{q.items.map((line,i)=><tr key={i}>
            <td>{line.service}</td><td>{line.quantity} {line.unit}</td><td className="acrm-num">{money(line.unitPriceCents)}</td><td className="acrm-num">{money(line.amountCents??Math.round(line.quantity*line.unitPriceCents))}</td>
          </tr>)}</Table>{q.notes&&<p className="acrm-quote-note">{q.notes}</p>}</details>
          {latest&&<div className="acrm-actions">
            {q.status==="approved"&&<Button onClick={()=>exportQuote(o,q)}><Download size={15}/>导出报价明细</Button>}
            {q.status==="approved"&&(o.canApprove??(admin&&canEdit))&&projectUser&&winAction(o)}
            {canEdit&&q.status==="draft"&&<><Button onClick={()=>edit({kind:"quote",opportunityId:o.id,row:q})}>编辑草稿</Button><Button primary onClick={()=>confirm("提交报价审批","提交后此版本不能直接编辑，可用修订建立新版本。",{action:"submit_quote",id:q.id})}>提交审批</Button></>}
            {(o.canApprove??admin)&&q.status==="submitted"&&<Button primary onClick={()=>confirm("批准报价",`批准报价 V${q.version}（${money(q.amountCents)}）。这不会通知客户或自动入账。`,{action:"approve_quote",id:q.id})}>批准此版</Button>}
            {canEdit&&q.status!=="draft"&&<Button onClick={()=>confirm("创建报价修订",`复制 V${q.version} 的明细生成新草稿，历史版本保留，赢单需先批准新版。`,{action:"revise_quote",id:q.id})}><GitBranch size={15}/>创建修订</Button>}
          </div>}
        </section>;
      })}</div>:<Empty title="尚无报价" description="用服务明细、数量和单价生成第一版报价。"/>}
    </Panel>;
  }
  function opportunityDetail(o:Opportunity){
    const canEdit=Boolean(o.canEdit);
    const latest=currentQuotes.get(o.id);
    const chosenProject=o.projectId;
    const originalLead=crm.leads?.find(l=>l.id===o.leadId);
    const contact=crm.people.find(r=>r.id===o.personId);
    const activities=(crm.activities||[]).filter(a=>a.opportunityId===o.id);
    const info=[["项目类别",categoryName(o.categoryId)],["客户公司",customer(o.clientId)],["来源",o.source||"直接建档"],["联系方式",contact?.phone||contact?.email||originalLead?.contact||""],["品牌",lookup(crm.brands,o.brandId)],["部门",lookup(crm.departments,o.departmentId)],["联系人",lookup(crm.people,o.personId)||originalLead?.person||""],
      ["跟进负责人",o.ownerName||o.owner||""],["下次跟进日",o.followUpDate||""],["预计成交日",o.closeDate||""],[latest?.status==="approved"?"批准报价":"预计金额",money(salesValue(o))],["成交概率",o.probability==null?"":o.probability+"%"]];
    return <div className="acrm-stack"><div>{link(projectId?"返回项目商机":"返回商机跟进",()=>setOpportunityId(""),true)}</div>
      <Panel title={o.title} detail={[customer(o.clientId),lookup(crm.brands,o.brandId)].filter(Boolean).join(" · ")}
        action={<Badge tone={o.stage==="won"?"green":o.stage==="lost"?"quiet":"gold"}>{STAGE[o.stage]}</Badge>}>
        <div className="acrm-detail-nav" aria-label="商机资料">{([["overview","商机总览"],["followup","跟进记录"],["brief","客户 Brief"],["quotes","报价版本"]] as const).map(([key,label])=><button type="button" key={key} aria-current={key===detail?"page":undefined} onClick={()=>setDetail(key)}>{label}</button>)}</div>
        {detail==="overview"&&<><div className="acrm-facts">{info.map(([key,value])=><div key={key}><small>{key}</small><strong>{dash(value)}</strong></div>)}</div>
          {o.lossReason&&<p className="acrm-caption">失单原因 · {o.lossReason}</p>}
          <div className="acrm-panel-actions">
            <CompanyLookup scene="search" localNames={crm.clients.map(item=>item.name)} keyword={customer(o.clientId)}/>
            <Button onClick={()=>{selectView("clients");setClientId(o.clientId)}}>客户档案</Button>
            {canEdit&&<><Button onClick={()=>edit({kind:"opportunity",row:o})}>编辑商机</Button><Button onClick={()=>edit({kind:"followup",row:o})}><CalendarDays size={15}/>记录跟进</Button>{!latest&&<Button primary onClick={()=>edit({kind:"quote",opportunityId:o.id})}>准备报价</Button>}</>}
            {(o.canApprove??(admin&&canEdit))&&<><Button onClick={()=>edit({kind:"lost",row:o})}>标记失单</Button>{winAction(o,latest?.status==="approved"&&projectUser)}{latest?.status!=="approved"&&<span>请先批准最新报价。</span>}</>}
          </div>
        </>}
      </Panel>
      {detail==="followup"&&<Panel title="跟进记录" detail="按记录时间查看沟通过程和下次跟进安排。" action={canEdit?<Button onClick={()=>edit({kind:"followup",row:o})}><Plus size={15}/>记录跟进</Button>:null}>
        {activities.length?<ol className="acrm-relation-list acrm-history">{activities.map(a=><li key={a.id}><div><strong>{a.date} · {CONTACT_MODES[a.kind]||a.kind}</strong><p>{a.note}</p><small>{[a.actorName,a.followUpDate?"下次跟进 "+a.followUpDate:""].filter(Boolean).join(" · ")}</small></div></li>)}</ol>:<Empty title="还没有跟进记录" description="记录这次沟通和下一步安排，方便交接。"/>}
      </Panel>}
      {detail==="brief"&&<Panel title="客户 Brief" detail="内部需求记录和创意交接。" action={canEdit?<Button onClick={()=>edit({kind:"brief",row:o})}>编辑 Brief</Button>:null}>
        <Materials files={originalLead?.materials}/>{BRIEF_FIELDS.some(([key])=>o.brief?.[key])?<div className="acrm-brief">{BRIEF_FIELDS.map(([key,label])=><div key={key}><h4>{label}</h4><p>{dash(o.brief?.[key])}</p></div>)}</div>:<Empty title="尚未填写 Brief" description="记录目标、人群、交付规格和关键日期。"/>}
      </Panel>}
      {detail==="quotes"&&quotePanel(o)}
      {assessments&&chosenProject&&!o.projectMissing&&<ProjectAssessment key={chosenProject} projectId={chosenProject}/>}
      {access&&chosenProject&&!o.projectMissing&&<ProjectBudget key={chosenProject} projectId={chosenProject}
       contract={salesValue(o)||0} cost={Math.round(Number(records.find(r=>r.id===chosenProject)?.budget||0)*100)} fromQuote/>}
      {chosenProject&&<Panel title="已关联项目" detail="在这里查看同一项目的排期、合同与收支。">
        <div className="acrm-linked"><strong>{lookup(crm.projects,chosenProject)||records.find(r=>r.id===chosenProject)?.name||chosenProject}</strong>{o.projectMissing?<span className="acrm-overdue">原项目已移除或不再匹配此客户，请核对原账本。</span>:relatedProject(chosenProject)}</div>
      </Panel>}
    </div>;
  }
  function opportunityList(){
    const all=crm.opportunities.filter(o=>!projectId||o.projectId===projectId);
    const active=all.filter(o=>OPEN.includes(o.stage));
    const due=(o:Opportunity)=>OPEN.includes(o.stage)&&!!o.followUpDate&&o.followUpDate<=dateToday;
    const latest=currentQuotes;

    const wait=(o:Opportunity)=>OPEN.includes(o.stage)&&latest.get(o.id)?.status==="submitted";
    const total=active.reduce((s,o)=>s+(salesValue(o)||0),0);
    const win=all.filter(o=>o.stage==="won");
    const quotes=win.reduce((s,o)=>s+(latest.get(o.id)?.amountCents||0),0);
    const filtered=all.filter(o=>(filter==="due"?due(o):filter==="active"?OPEN.includes(o.stage):filter==="wait"?wait(o):true));
    const contacts=new Map(crm.people.map(p=>[p.id,p]));
    const sources=new Map(crm.leads?.map(l=>[l.id,l]));
    const visible=filtered.filter(o=>{
      const person=contacts.get(o.personId||"");
      const lead=sources.get(o.leadId||"");
      return (!category||o.categoryId===category)&&(!stage||o.stage===stage)&&matches(categoryName(o.categoryId),o.title,customer(o.clientId),o.ownerName,o.owner,
        lookup(crm.brands,o.brandId),person?.name,person?.phone,person?.email,lead?.person,lead?.contact,o.source);
    })
      .sort((a,b)=>Number(OPEN.includes(b.stage))-Number(OPEN.includes(a.stage))||(OPEN.includes(a.stage)?(a.followUpDate||"9999").localeCompare(b.followUpDate||"9999"):0));
    const dueItems=active.filter(due);
    const toggle=(key:typeof filter)=>{setFilter(key===filter?"all":key);setStage("")};
    const remind=crm.leads?.filter(l=>l.status==="open"&&l.followUpDate&&l.followUpDate<=dateToday).length||0;
    const reset=()=>{setFilter("all");setStage("");setQuery("");setCategory("")};
    const hasFilter=!!query||!!category||!!stage||filter!=="all";
    return <div className="acrm-stack">
      <header className="acrm-queue-head">
        <div><h2>{projectId?"项目商机":"商机跟进"}</h2>
          <p>{dueItems.length?"今天有 "+dueItems.length+" 条商机需要联系":"今天暂无到期商机"}{!projectId&&remind>0&&<> · <button type="button" className="acrm-text" onClick={()=>{selectView("leads");setFilter("due")}}>{remind} 条线索待跟进 <ArrowRight size={13}/></button></>}</p>
        </div>
        {!projectId&&workspaceUser&&<div className="acrm-actions">
          {crm.clients.length>0&&<Button onClick={()=>edit({kind:"opportunity"})}><Plus size={15}/>新建商机</Button>}
          <Button primary={!access} onClick={()=>{selectView("leads");setQuickAdd(true)}}><Plus size={15}/>记线索</Button>
          {access&&<Button primary onClick={()=>{selectView("leads");setQuickAdd(true)}}><ScanText size={16}/>从材料识别</Button>}
        </div>}
      </header>
      <div className="acrm-totals">
        <button type="button" aria-pressed={filter==="due"} onClick={()=>toggle("due")}><span>今天需联系</span><strong>{dueItems.length}</strong><small>{active.filter(late).length} 条已逾期</small></button>
        <button type="button" aria-pressed={filter==="wait"} onClick={()=>toggle("wait")}><span>报价待审批</span><strong>{active.filter(wait).length}</strong><small>仅看当前版本</small></button>
        <button type="button" aria-pressed={filter==="active"} onClick={()=>toggle("active")}><span>在跟预计金额</span><strong>{money(total)}</strong><small>{active.length} 条在跟商机</small></button>
        <button type="button" aria-pressed={stage==="won"} onClick={()=>{setFilter("all");setStage(stage==="won"?"":"won")}}><span>赢单报价合计</span><strong>{money(quotes)}</strong><small>{win.length} 个项目 · 未计作收入</small></button>
      </div>
      <section className="acrm-panel acrm-pipe">
        <div className="acrm-filter">
          <label><span className="acrm-sr">商机阶段</span><select aria-label="按商机阶段筛选" className="acrm-source" value={stage} onChange={e=>{setStage(e.target.value as Stage|"");setFilter("all")}}>
            <option value="">全部阶段 · {all.length}</option>{STAGES.map(s=><option key={s} value={s}>{STAGE[s]} · {all.filter(o=>o.stage===s).length}</option>)}
          </select></label>
          <CategoryField compact label="按商机类别筛选" value={category} onChange={setCategory}/>{search("商机、客户、电话或负责人")}
          {hasFilter&&<Button onClick={reset}>清除筛选</Button>}
          {archiveUser&&exportData&&!projectId&&<Button busy={exporting} onClick={()=>void download()}><Download size={15}/>经营归档</Button>}
        </div>
        {visible.length?<Table label="商机跟进" headers={["客户与商机","阶段","下次跟进","预估 / 批准报价","负责人","操作"]}>{visible.map(o=>{
          const q=latest.get(o.id);
          return <tr key={o.id}>
            <td>{link(o.title,()=>jumpTo(o.id))}<small>{[o.categoryId?categoryName(o.categoryId):"",customer(o.clientId),lookup(crm.brands,o.brandId),lookup(crm.people,o.personId)].filter(Boolean).join(" · ")}</small></td>
            <td><Badge tone={o.stage==="won"?"green":o.stage==="lost"?"quiet":"gold"}>{STAGE[o.stage]}</Badge>{q&&<small>{QUOTE_STATE[q.status]} V{q.version}</small>}</td>
            <td className="acrm-num">{OPEN.includes(o.stage)?o.followUpDate===dateToday?"今天":dash(o.followUpDate):"—"}{late(o)&&<small className="acrm-overdue">已逾期</small>}</td>
            <td className="acrm-num">{money(salesValue(o))}</td>
            <td>{dash(o.ownerName||o.owner)}</td>
            <td><div className="acrm-actions">
              {o.canEdit&&<Button onClick={()=>edit({kind:"followup",row:o})}>记跟进</Button>}
              {wait(o)&&<Button onClick={()=>{setOpportunityId(o.id);setDetail("quotes")}}>看报价</Button>}
              {o.projectId&&!o.projectMissing&&projectUser&&<>
                {onCollaborate&&<Button onClick={()=>onCollaborate(o.projectId!)}>委托伙伴</Button>}
                <Button onClick={()=>onOpenProject(o.projectId!)}>看项目</Button>
              </>}
              <button type="button" aria-label={`打开商机 ${o.title}`} className="acrm-icon-button" onClick={()=>jumpTo(o.id)}><ChevronRight size={16}/></button>
            </div></td>
          </tr>;
        })}</Table>:<Empty title={hasFilter?"没有匹配的商机":"还没有商机"} description={hasFilter?"清除筛选后查看所有阶段。":projectId?"该项目暂未关联商机。":"刚拿到需求，可以先记线索。客户已确定时，可直接建档并报价。"}/>}
        {!crm.clients.length&&masterUser&&!projectId&&<div className="acrm-panel-actions"><Button onClick={()=>{selectView("clients");edit({kind:"client"});}}>建立第一家客户 <ArrowRight size={15}/></Button></div>}
      </section>
    </div>;
  }
  return <div className="acrm">
    {frames}{loadError&&<Alert>{loadError} <button type="button" className="acrm-text" onClick={()=>void refresh()}>重新读取</button></Alert>}
    {status&&<p role="status" className="acrm-status">{status}</p>}
    {view==="leads"?<LeadDesk targetLead={initial?.targetLead} timeline={initial?.timeline} crm={crm} canPitch={!!onCollaborate&&admin&&projectUser&&!!permissions?.includes("finance.write")} dueOnly={filter==="due"} quickAdd={quickAdd&&workspaceUser} canWrite={workspaceUser} canMaintain={masterUser} today={dateToday} error={error} saving={saving} clearError={()=>setError("")} save={save} jump={id=>{selectView("opportunities");jumpTo(id)}}/>:view==="clients"?clientDirectory():selected?opportunityDetail(selected):opportunityList()}
    {editor&&<EditorForm editor={editor} data={data} busy={saving} error={error} close={()=>{setEditor(null);setError("");}} save={x=>void save(x)}/>}
  </div>;
}
