import {useEffect,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {ChevronDown,ChevronRight,Clock3,FileText,History,ShieldCheck,Sparkles,X} from 'lucide-react';

type Field={label:string;value:string};
type Section={title:string;fields:Field[];records?:Field[][]};
type Match={id:string;name:string;role?:string};
export type ReportExtras={sections?:Section[];reportId?:string;matches?:Match[]};
type Evidence={
 scene:string;source:string;summary:string;sections?:Section[];risks:string[];missing:string[];
 companies:{name:string;status?:string;creditCode?:string;legalPerson?:string;address?:string}[];
 insured?:string;taxRisk?:string;
};
type Entry={id:string;contactId:string;name:string;asOf:string;generatedAt:string};
type SavedReport=Entry&{analysis:{overview:string;focus:string[];steps:string[]};evidence:Evidence};

const text=(v:unknown):v is string=>typeof v==='string';
const present=(v:unknown)=>text(v)&&v.trim().length>0;
const strings=(v:unknown)=>Array.isArray(v)&&v.every(text);
const fields=(v:unknown)=>Array.isArray(v)&&v.every(f=>present(f?.label)&&text(f?.value));
export function validExtras(r:ReportExtras){
 return (r.sections===undefined||Array.isArray(r.sections)&&r.sections.every(s=>present(s?.title)&&fields(s.fields)&&
    (s.records===undefined||Array.isArray(s.records)&&s.records.every(fields))))&&
  (r.reportId===undefined||present(r.reportId))&&
  (r.matches===undefined||Array.isArray(r.matches)&&r.matches.every(m=>present(m?.id)&&present(m?.name)&&(m.role===undefined||text(m.role))));
}
function validEntry(entry:Entry){
 return [entry?.id,entry?.contactId,entry?.name,entry?.generatedAt,entry?.asOf].every(present);
}
function checkReport(report:SavedReport,contactId:string,id?:string){
 const a=report?.analysis,e=report?.evidence;
 if(!validEntry(report)||report.contactId!==contactId||(id!==undefined&&report.id!==id)||
    !present(a?.overview)||!strings(a.focus)||!strings(a.steps)||!e||!validExtras(e)||
    !text(e.source)||!text(e.summary)||!strings(e.risks)||!strings(e.missing)||
    ![e.insured,e.taxRisk].every(v=>v===undefined||text(v))||
    !Array.isArray(e.companies)||!e.companies.every(c=>present(c?.name)&&
     [c.status,c.creditCode,c.legalPerson,c.address].every(v=>v===undefined||text(v)))) {
  throw Error('报告资料不完整或与往来方不符。请返回历史报告核对。');
 }
 return report;
}

const failure=(e:unknown)=>e instanceof Error&&e.message?e.message:'暂时无法获取报告，请稍后再试。';
export function dateText(value:string){
 return Number.isFinite(Date.parse(value))?new Date(value).toLocaleString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Shanghai'}):'时间未提供';
}
export function QueryAge({asOf}:{asOf:string}){
 const minutes=Math.floor((Date.now()-Date.parse(asOf))/60000);
 const age=!Number.isFinite(minutes)||minutes<0?'查询时间待核实':minutes===0?'刚刚查询':
   '距查询 '+(minutes<60?minutes+' 分钟':minutes<1440?Math.floor(minutes/60)+' 小时':Math.floor(minutes/1440)+' 天');
 return <small className="qcc-age"><Clock3 size={13} aria-hidden="true"/>{age} · 合作前建议重新核查</small>;
}

function Fields({items}:{items:Field[]}){
 return <dl className="qcc-data">{items.map((f,i)=><div key={i}><dt>{f.label}</dt><dd>{f.value||'未提供'}</dd></div>)}</dl>;
}
function groupTitle(title:string){
 if(['失信被执行人','被执行人','限制高消费','股权冻结','司法拍卖','破产重整'].includes(title))return '法律风险';
 if(['行政处罚','经营异常','动产抵押','清算信息','股权出质','严重违法','环保处罚','公安通告'].includes(title))return '经营风险';
 if(['纳税信用','欠税公告','税收违法','税务非正常户','税务催缴','税务催报'].includes(title))return '税务信用';
 return '企业资料';
}
const total=(s:Section)=>s.fields.find(f=>f.label==='总条数')?.value;
const flagged=(s:Section)=>/^[1-9]/.test(total(s)||'')||(total(s)==='未提供'&&!!s.records?.length)||
 s.fields.some(f=>f.label==='清算资料'||(f.label==='明细说明'&&f.value.includes('不符')));
export function EvidenceSections({sections}:{sections?:Section[]}){
 const [selection,select]=useState('');
 if(!sections?.length)return null;
 const groups=['法律风险','经营风险','税务信用','企业资料'].map(title=>({
  title,rows:sections.filter(s=>groupTitle(s.title)===title)
 })).filter(g=>g.rows.length);
 const current=groups.find(g=>g.title===selection)||groups.find(g=>g.rows.some(flagged))||groups[0];
 return <div className="qcc-sections">
  <h4>分类核查</h4>
  <div className="qcc-switch" role="group" aria-label="资料分类">
   {groups.map(g=><button type="button" key={g.title} aria-description={g.rows.some(flagged)?'有记录':undefined} aria-pressed={g===current} onClick={()=>select(g.title)}>
    {g.title}{g.rows.some(flagged)&&<i aria-hidden="true"/>}
   </button>)}
  </div>
  {current.rows.map((s,i)=>{
   const count=total(s);
   return <details key={s.title} open={flagged(s)||!count&&i===0}>
    <summary><span>{s.title}</span>
     {count&&<strong className={flagged(s)?'qcc-alert':''}>{count}</strong>}<ChevronDown size={17} aria-hidden="true"/>
    </summary>
    {s.fields.length>0&&<Fields items={s.fields}/>}
    {s.records?.map((record,j)=><div className="qcc-record" key={j}>
     <strong>记录 {j+1}</strong><Fields items={record}/>
    </div>)}
    {!s.fields.length&&!s.records?.length&&<p>本次未提供明细。</p>}
   </details>;
  })}
 </div>;
}

// Host the report in the browser's top layer, including when a query was launched from a drawer.
function ReportSheet({title,pending,close,back,children}:{
 title:string;pending:boolean;close:()=>void;back?:()=>void;children:ReactNode;
}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const node=ref.current!;node.showModal();return()=>node.close()},[]);
 useEffect(()=>{
  const node=ref.current!;
  node.scrollTop=0;node.querySelector<HTMLElement>('h2')?.focus({preventScroll:true});
 },[title]);
 return createPortal(<dialog className="qcc-dialog qcc-sheet" ref={ref} aria-label={title}
   onCancel={event=>{event.preventDefault();event.stopPropagation();if(!pending)(back||close)()}}>
  <header>
   <h2 tabIndex={-1}>{title}</h2>
   <button type="button" disabled={pending} aria-label="关闭信息报告" onClick={close}><X size={20}/></button>
  </header>
  <div className="qcc-paper">{children}</div>
 </dialog>,document.body);
}

function ReportPage({report:r}:{report:SavedReport}){
 const e=r.evidence;
 return <>
  <div className="qcc-cover">
   <p><ShieldCheck size={17}/>企业核查 · {e.source.replace(/(?:410|886|2001|2003|2006) (?=[\u4e00-\u9fff])/g,'')||'企查查'}</p>
   <h3>{r.name}</h3>
   <p>查询于 {dateText(r.asOf)}　生成于 {dateText(r.generatedAt)}</p>
   <QueryAge asOf={r.asOf}/>
  </div>
  <section className="qcc-analysis">
   <h3><Sparkles size={18}/>豆包摘要</h3>
   <p>{r.analysis.overview}</p>
   {r.analysis.focus.length>0&&<><h4>重点关注</h4><ul>{r.analysis.focus.map((v,i)=><li key={i}>{v}</li>)}</ul></>}
   {r.analysis.steps.length>0&&<><h4>合作前建议</h4><ol>{r.analysis.steps.map((v,i)=><li key={i}>{v}</li>)}</ol></>}
   <small>AI 整理的内容仅供参考。签约或付款前，请对照下方查询资料和原始凭据。</small>
  </section>
  <section className="qcc-snapshot">
   <h3><FileText size={18}/>本次查询资料</h3>
   {e.summary&&<p>{e.summary}</p>}
   {e.companies.map((c,i)=><Fields key={i} items={[
    {label:'企业名称',value:c.name},{label:'登记状态',value:c.status||''},{label:'统一社会信用代码',value:c.creditCode||''},
    {label:'法定代表人',value:c.legalPerson||''},{label:'地址',value:c.address||''}
   ].filter(f=>f.value)}/>)}
   {e.risks.length>0&&<ul>{e.risks.map((v,i)=><li key={i}>{v}</li>)}</ul>}
   {(e.insured||e.taxRisk)&&<Fields items={[
    {label:'参保人数',value:e.insured||''},{label:'税务风险',value:e.taxRisk||''}
   ]}/>}
   <EvidenceSections sections={e.sections}/>
   {e.missing.length>0&&<small>本次未提供 {e.missing.join('、')}。缺失信息仍需核实。</small>}
  </section>
 </>;
}

export function CreateCompanyReport({result,viaHub,preferred,charge}:{result:ReportExtras;charge?:string;viaHub:boolean;preferred?:string}){
 const matches=result.matches||[];
 const [open,setOpen]=useState(false),[contactId,choose]=useState(matches.length===1?matches[0].id:matches.find(m=>m.id===preferred)?.id||'');
 const [pending,busy]=useState(false),[error,fail]=useState(''),[saved,show]=useState<SavedReport>();
 const lock=useRef(false);
 if(!result.reportId&&result.matches===undefined)return null;
 if(!matches.length)return <p className="qcc-no-match">没有匹配的往来方。请先在「合作方」核对全称和信用代码，保存后再打开查询。系统会优先复用有效缓存。</p>;
 async function generate(){
  if(lock.current||!result.reportId||!matches.some(m=>m.id===contactId))return;
  lock.current=true;busy(true);fail('');
  try{
   const reply=await window.filmledger.opc('/company',{action:'generate',contactId,reportId:result.reportId,expectedAiSource:viaHub?'hub':'local',confirmed:true});
   show(checkReport(reply?.report,contactId));setOpen(true);
  }catch(e){fail(failure(e)+' 请先检查历史报告，再决定是否重试。')}
  finally{lock.current=false;busy(false)}
 }
 return <div className="qcc-generate">
  {saved?<small>已保存到「合作方 → {saved.name} → 信息报告」。</small>:<>
   {matches.length>1&&<label>保存到往来方<select disabled={pending} value={contactId}
    onChange={e=>{choose(e.target.value);fail('')}}>
    <option value="">请选择本次核查的企业</option>
    {matches.map(m=><option key={m.id} value={m.id}>{m.name}{m.role?' · '+m.role:''} · 编号尾号 {m.id.slice(-6)}</option>)}
   </select></label>}
   <small>点击即同意将脱敏企业资料{viaHub?'经柏应中台':''}发给豆包，{charge||'可能收费'}。报告保存到{matches.length===1?'「'+matches[0].name+'」':'所选往来方'}，仅主账号可见。</small>
  </>}
  <button type="button" className="qcc-query" disabled={pending||!contactId} onClick={()=>{if(saved)setOpen(true);else void generate()}}>
   <Sparkles size={17}/>{saved?'查看已保存的信息报告':pending?'正在生成并保存…':'生成并保存报告'}
  </button>
  {error&&<p role="alert">{error}</p>}
  {pending&&<ReportSheet title="生成信息报告" pending close={()=>{}}>
   <p role="status">正在整理企业资料并保存报告，请稍候…</p>
  </ReportSheet>}
  {open&&saved&&<ReportSheet title="企业信息报告" pending={false} close={()=>setOpen(false)}>
   <ReportPage report={saved}/>
  </ReportSheet>}
 </div>;
}

export function ReportHistory({name,contactId,query}:{name:string;contactId?:string;query?:()=>void}){
 const [unavailable,setUnavailable]=useState(0);
 const [open,setOpen]=useState(false),[items,list]=useState<Entry[]>([]),[reading,show]=useState<SavedReport>();
 const [pending,busy]=useState(false),[error,fail]=useState('');
 const lock=useRef(false);
 async function read(entry:Entry){
  const reply=await window.filmledger.opc('/company',{action:'read',contactId:entry.contactId,id:entry.id});
  show(checkReport(reply?.report,entry.contactId,entry.id));
 }
 async function load(entry?:Entry){
  if(lock.current||!name)return;
  lock.current=true;busy(true);fail('');
  if(!entry){setOpen(true);list([]);show(undefined);setUnavailable(0)}
  try{
   if(entry){
    await read(entry);
   }else{
    const reply=await window.filmledger.opc('/company',contactId?{action:'history',contactId}:{action:'lookupHistory',name});
    if(!Array.isArray(reply?.items))throw Error('无法读取历史报告，请检查工作台版本。');
    const unavailable=Number.isSafeInteger(reply.unavailable)&&reply.unavailable>0?reply.unavailable:0;
    setUnavailable(unavailable);
    const rows:Entry[]=reply.items.map((row:Entry)=>({...row,contactId:contactId||row?.contactId}));
    if(!rows.every(validEntry))throw Error('历史报告信息不完整，请稍后刷新。');
    rows.sort((a,b)=>Date.parse(b.generatedAt)-Date.parse(a.generatedAt));
    list(rows);
    if(rows.length)await read(rows[0]);
    else if(!unavailable&&query){setOpen(false);query()}
   }
  }catch(e){fail(failure(e))}
  finally{lock.current=false;busy(false)}
 }
 return <>
  <button type="button" className="qcc-trigger qcc-history-button" aria-haspopup="dialog"
    title={contactId?'查看信息报告':'查看历史报告'} aria-label={contactId?name+'的信息报告':'查看历史报告'} onClick={()=>void load()}>
   {contactId?<FileText size={17} aria-hidden="true"/>:<><History size={15} aria-hidden="true"/>查看历史报告</>}
  </button>
  {open&&<ReportSheet title={reading?'企业信息报告':'历史报告'} pending={pending} close={()=>setOpen(false)}
    back={reading?()=>show(undefined):undefined}>
   {unavailable>0&&<p role="status">{unavailable} 份历史报告暂时无法读取，请核对工作台备份与密钥。{items.length?'以下仅展示可读取的报告。':''}</p>}
   {reading?<><div className="qcc-toolbar">
    <button type="button" onClick={()=>show(undefined)}><History size={15}/>历史报告</button>
    <button type="button" onClick={()=>{setOpen(false);query?.()}}>{query?'重新核查':'返回企业核查'}</button>
   </div><ReportPage report={reading}/></>:<>
    <div className="qcc-cover">
     <p><History size={17}/>本工作室已保存的报告</p>
     <h3>{name}</h3>
     <p>查看历史不会发起新查询或调用豆包。</p>
    </div>
    <div className="qcc-list">
     {error&&<p role="alert">{error}</p>}
     {pending?<p role="status">正在读取报告…</p>:!items.length&&!error&&!unavailable&&<p>暂无已保存的报告。返回核查企业后，点「生成并保存报告」。</p>}
     {items.map(row=><button type="button" key={row.id} disabled={pending} onClick={()=>void load(row)}>
      <FileText size={19}/><span>
       <strong>{row.name}</strong>
       <span>查询于 {dateText(row.asOf)}　生成于 {dateText(row.generatedAt)}</span>
       <QueryAge asOf={row.asOf}/>
      </span><ChevronRight size={17}/>
     </button>)}
    </div>
    <button type="button" className="qcc-query" disabled={pending} onClick={()=>{setOpen(false);query?.()}}>{query?'打开企业核查':'返回企业核查'}</button>
   </>}
  </ReportSheet>}
 </>;
}
