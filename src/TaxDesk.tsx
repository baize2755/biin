import React,{useEffect,useMemo,useState} from 'react';
import {ArrowUpRight,ChevronDown,Download,CheckCircle2,TriangleAlert} from 'lucide-react';
import {taxReview,reconciliations,adServiceFee,mergeReview,taxWorkbook} from '../lib/tax-preparation.mjs';
import './tax-desk.css';
import TaxReminderDesk from './TaxReminderDesk';
import {taxProfileForMonth} from '../lib/tax-reminders.mjs';
import {TaxPortals} from './TaxPortals';
import InvoiceRecon from './InvoiceRecon';
import PartnershipTax from './PartnershipTax';
type Row=Record<string,any>;
type Props={
 targetId?:string;
 records:Row[];calc:Row;month:string;settings:Row;notify:(message:string)=>void;
 onOpen?:(kind:string,seed?:Row)=>void;onEdit?:(row:Row)=>void;
 onBill?:(id:string)=>void;onNavigate?:(page:string)=>void;
 canConfigure?:boolean;canLink?:boolean;canAnalyze?:boolean;canWrite?:boolean;mutate?:(ops:Row[],reason?:string)=>Promise<boolean>;
};
const amount=(n:number|null|undefined)=>n==null?'—':(n/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const tabs=[['issues','查漏补缺'],['compare','账实核对'],['quarter','季度汇总'],['ad','文化事业建设费']];
function AdFee(){
 const [v,set]=useState<Row>({gross:'',eligible:'',reduction:''});
 let result=null,error='';
 try{result=adServiceFee(v as {gross:string;eligible:string;reduction:string});}catch(e:any){error=e.message;}
 return <div className="txd-ad">
  <p>涉及广告代理或发布等业务时，先核实主体和收费范围。单纯制作费用请按合同实质单独判断。适用 3% 费率时，可按下方已核实的数据试算。</p>
  <div className="txd-figures">{[['gross','计费业务含税价款及价外费用（元）'],['eligible','凭证齐备的可扣广告发布费（元）'],['reduction','适用减征比例（%）']].map(([k,label])=><label key={k}>{label}<input inputMode="decimal" placeholder={k==='reduction'?'按属地核实，未减征填 0':'无则填 0'} value={v[k]} onChange={e=>set({...v,[k]:e.target.value})}/></label>)}</div>
  <div className="txd-foot" aria-live="polite">{error||(!result?'填完三项后显示试算结果。脚本制作费、摄影费等不能直接填入发布费。':'计费销售额 ¥'+amount(result.net)+'　减征前 ¥'+amount(result.raw)+'　减征后约 ¥'+amount(result.estimate))}</div>
  <p>此处仅供试算，切换标签时清空。请查 <a href="https://fgk.chinatax.gov.cn/zcfgk/c102416/c5194625/content.html" target="_blank" rel="noreferrer">计费范围</a> 与 <a href="https://fgk.chinatax.gov.cn/zcfgk/c102416/c5238338/content.html" target="_blank" rel="noreferrer">2025–2027 年减征政策</a>。不写入账本。</p>
 </div>
}
export default function TaxDesk({targetId,records,calc,month,settings,canConfigure,canLink,canAnalyze,notify,onOpen,onEdit,onBill,onNavigate,canWrite=false,mutate}:Props){
 const data=useMemo(()=>taxReview(records,calc,month),[records,calc,month]);
 const saved=JSON.stringify(data.review);
 const [fields,setFields]=useState<Row>(()=>({...data.review}));
 const [expanded,setExpanded]=useState(''),[level,setLevel]=useState('全部'),[limit,setLimit]=useState(8),[busy,setBusy]=useState(false);
 useEffect(()=>{setFields(JSON.parse(saved));},[saved,month]);
 const changed=JSON.stringify(fields)!==saved;
 useEffect(()=>{
   if(!changed)return;
   const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};
   window.addEventListener('beforeunload',warn);
   return ()=>window.removeEventListener('beforeunload',warn);
 },[changed]);
 const rows=reconciliations(data.totals,fields);
 const errors=rows.some(r=>r.error),differences=rows.filter(r=>r.diff!=null&&r.diff!==0).length;
 const matched=rows.filter(r=>r.diff===0).length;
 const items=data.issues.filter((i:Row)=>level==='全部'||level===i.level);
 const readOnly=!canWrite||!data.monthActive||!mutate||busy;
 const q=data.quarterToDate;
 const tax=data.tax;
 function direct(item:Row){
   const r=records.find(x=>x.id===item.recordId);
   if(!canWrite)return;
   if(r?.kind==='projectReimbursement'&&onBill)return onBill(r.id);
   if(r&&onEdit)return onEdit(r);
   if(item.target==='settings'||item.target==='tax')return onOpen?.(item.target==='tax'?'taxPeriod':'settings');
   onNavigate?.(item.target==='bill'?'entries':item.target);
 }
 async function save(){
   if(readOnly||!mutate)return;
   try{
    const row=mergeReview(records,month,fields);
    setBusy(true);
    if(await mutate([{action:'save',record:row}],'保存本期账实核对参考值')){
      setFields({...data.review,...row.deskReview});
      notify('已保存本期核对数据，未更改分录。');
    }
   }catch(e:any){notify(e.message)}finally{setBusy(false)}
 }
 function exportBook(){
  try{
   const bytes=taxWorkbook(data,fields);
   const link=document.createElement('a');
   const href=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
   link.href=href;link.download='财税核对底稿-'+month+'.xlsx';
   document.body.appendChild(link);link.click();link.remove();
   setTimeout(()=>URL.revokeObjectURL(href),60000);notify('已请求导出 9 表工作簿，请妥善保管。');
  }catch(e:any){notify(e.message)}
 }
 const vatProfile=taxProfileForMonth(records,month);
 const smallVat=vatProfile.vatType==='small';
 const quarterlyVat=vatProfile.vatType==='general'&&vatProfile.vatCycle==='quarter';
 return <>
  <TaxReminderDesk targetId={targetId} records={records} calc={calc} month={month} canAnalyze={canAnalyze} canConfigure={canConfigure} canWrite={canWrite}
   onEdit={onEdit} onBill={onBill} mutate={mutate} notify={notify}/>
  <section className="txd" aria-label="申报准备">
   <div className="txd-top"><div>
    <h2>申报准备 <span>{month}</span></h2>
    <p>{data.monthActive?'按所选账月核对，实际申报周期和期限请查看上方日程。':'本月早于账套启用日。'}</p>
    {quarterlyVat&&<p className="txd-orange">以下增值税核对和导出底稿仅反映本月计提。季度申报请先在页面顶部切换到季末账月，再打开上方「催票清单」复核季度测算。</p>}
    {smallVat&&<p className="txd-orange">已按小规模纳税人提醒。下方账本、核对值和导出底稿的一般计税测算不适用于简易计税。</p>}
   </div>
   <button className="txd-main" type="button" onClick={exportBook} disabled={!data.monthActive||errors} title="包含当期核对值、发票、报销等 9 张表，不包含身份证、银行卡或附件"><Download size={16}/>导出核对底稿</button></div>
   <TaxPortals city={settings.city||''} onConfigure={canConfigure&&onOpen?()=>onOpen('settings'):undefined}/>
   {data.monthActive&&!smallVat&&<InvoiceRecon records={records} month={month} calc={calc} disabled={readOnly} mutate={mutate} notify={notify} onEdit={onEdit} onBill={onBill}/>}
   {canLink&&window.filmledger?.opc&&<PartnershipTax records={records}/>}
   <div className="txd-tabs">{tabs.map(([k,title])=><button key={k} type="button" aria-expanded={expanded===k} onClick={()=>setExpanded(expanded===k?'':k)}>
    {title}{k==='issues'&&<b className={data.issues.length?'txd-warn':''}>{data.issues.length}</b>}
    {k==='compare'&&<b className={differences?'txd-warn':''}>{differences?differences+' 项差额':matched+'/6'}</b>}<ChevronDown size={14}/>
   </button>)}</div>
   {expanded&&<div className="txd-content">
   {expanded==='issues'&&<>
     <div className="txd-actions">{['全部','检查','补证','核对'].map(l=><button type="button" key={l} aria-pressed={level===l} onClick={()=>{setLevel(l);setLimit(8)}}>{l} {l==='全部'?data.issues.length:data.issues.filter((i:Row)=>i.level===l).length}</button>)}</div>
     {!items.length&&<p className="txd-empty"><CheckCircle2 size={17}/> 未发现这类提示，请继续核对税务端和银行数据。</p>}
     {items.slice(0,limit).map((i:Row,n:number)=><div className="txd-item" key={n}>
       <span className={i.level==='核对'?'txd-pill':'txd-pill txd-warn'}>{i.level}</span>
       <div><strong>{i.title}</strong><p>{i.source} · {i.detail}</p></div>
       {canWrite&&(onOpen||onNavigate||onEdit)&&<button type="button" className="txd-link" onClick={()=>direct(i)}>查看<ArrowUpRight size={14}/></button>}
     </div>)}
     {items.length>limit&&<button className="txd-link" type="button" onClick={()=>setLimit(limit+12)}>继续查看 · 另 {items.length-limit} 项</button>}
   </>}
   {expanded==='compare'&&<>
     <p>对照相同期间、相同范围的申报端或银行数字。留空代表未核对，差额按外部数字减账本计算。</p>
     <div className="txd-grid txd-cols"><span>项目</span><span>账本（元）</span><span>外部核对值（元）</span><span>差额（元）</span></div>
     {rows.map(r=><div className="txd-grid txd-row" key={r.key}>
       <div>{r.label}<small>{r.hint}</small></div><span>{amount(r.ledger)}</span>
       <input aria-label={r.label+'外部核对值'} inputMode="decimal" aria-invalid={!!r.error} disabled={readOnly} placeholder="待填" value={fields[r.key]||''} onChange={e=>setFields({...fields,[r.key]:e.target.value})}/>
       <span className={r.diff||r.error?'txd-orange':''}>{r.error?'检查金额':r.diff===0?'一致':amount(r.diff)}</span></div>)}
     <label>差异说明或回执编号<input aria-label="差异说明或回执编号" disabled={readOnly} maxLength={300} placeholder="例如开票时间不同，已核对所涉项目" value={fields.note||''} onChange={e=>setFields({...fields,note:e.target.value})}/></label>
     <div className="txd-end"><p>{errors?'请填写有效金额，最多保留两位小数。':readOnly?'本期只读。':'修改核对金额后，须重新确认本月税算。保存不改分录，不发起申报。'}</p>
     {!readOnly&&<button type="button" className="txd-main" onClick={save} disabled={!changed||errors}>保存核对值</button>}</div>
   </>}
   {expanded==='quarter'&&<><p>第 {q.quarter} 季度 · {q.from} 至 {data.end}。{q.complete?'已覆盖本季月份。':'当前未覆盖完整季度。'} 下方年内金额截至所选月末。</p>
     <div className="txd-summary">{[['本季账面收入',q.qTurnover],['本季已结转营业成本',q.qCost],['年内账面利润总额',tax?.profit],['年内累计所得税测算',tax?.citCumulative]].map(([label,n]:any)=><div key={label}>{label}<strong>¥ {amount(n)}</strong></div>)}</div>
     <p>累计所得税测算仍需核对实际利润额、纳税调整、以前年度亏损、优惠资格和已预缴金额。仅作计提参考。纳税人类型、所属期有差异时，以实际申报资料为准。</p></>}
   {expanded==='ad'&&<AdFee/>}
   </div>}
   {changed&&<div className="txd-alert" role="status"><TriangleAlert size={15}/>核对值尚未保存，离开当前账期前请保存。导出包含本页当前输入。</div>}
 </section>
 </>
}
