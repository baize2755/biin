import React,{useEffect,useMemo,useState} from 'react';
import {Check,Search,Undo2,ChevronRight} from 'lucide-react';
import {confirmVat,reverseVat,vatChoices} from '../lib/vat-choice.mjs';
type Row=Record<string,any>;
type Props={records:Row[],month:string,calc:Row,disabled:boolean,mutate?:(ops:Row[],reason?:string)=>Promise<boolean>,notify:(msg:string)=>void,onEdit?:(r:Row)=>void,onBill?:(id:string)=>void};
const fmt=(c:number)=>'¥ '+(c/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const norm=(v:string)=>String(v||'').normalize('NFKC').replace(/\s/g,'').toLowerCase();
export default function InvoiceRecon({records,month,calc,disabled,mutate,notify,onEdit,onBill}:Props){
 const list=useMemo(()=>vatChoices(records,month,calc as any),[records,month,calc]);
 const [mode,setMode]=useState<'pending'|'checked'|'review'>('pending'),[q,search]=useState(''),[busy,setBusy]=useState(''),[limit,setLimit]=useState(5);
 const [message,say]=useState(''),[manual,setManual]=useState(false),[canUndo,offerUndo]=useState(false);
 const lock=records.find(r=>r.kind==='close'&&r.locked&&r.month>=month);
 const readOnly=disabled||!!lock||!mutate;
 const rows=list[mode].filter((v:Row)=>[v.invoice,v.source.doc,v.seller,v.project,v.tax/100,v.row?.doc,v.row?.date].some(s=>norm(s).includes(norm(q))));
 const manualState=JSON.stringify(list.manual.map(r=>[r.id,r.date,r.lines,r.amount]));
 useEffect(()=>{setManual(false)},[manualState,month]);
 const verified=(r:Row)=>manual||!list.manual.some(x=>x.date>=r.source.date);
 function tab(key:typeof mode){setMode(key);setLimit(5)}
 async function adjust(v:Row){
  if(busy||readOnly||!mutate)return;
  const undo=!!v.row;
  if(undo&&!window.confirm('撤销本工作台 '+month+' 对 '+v.invoice+' 的 '+fmt(v.tax)+' 抵扣记录？原始费用和发票保留。电子税务局的记录不会改变。'))return;
  setBusy(v.source.id);say('');offerUndo(false);
  try{
   const ops=undo?reverseVat(records,month,v.source.id):confirmVat(records,month,v.source.id,manual);
   const result=await mutate(ops,(undo?'撤销':'确认')+'本地逐票抵扣 '+v.invoice+' · '+month);
   if(result){
    const msg='已'+(undo?'撤销':'确认')+' '+v.invoice+' · '+fmt(v.tax)+'，所属期 '+month+(ops.length>1?'。请重新核对受影响月份的税算。':'。');
    say(msg);offerUndo(!undo);
   }else say('未保存，请核对提示或刷新账套。');
  }catch(e:any){say(e.message);notify(e.message)}finally{setBusy('')}
 }
 return <section className="vat33" aria-label="逐票抵扣">
  <div className="vat33-head">
   <h3>逐票抵扣 <span>{month}</span></h3>
   <div>本期逐票确认 <b>{fmt(list.confirmed)}</b>　待认证余额 <b>{fmt(calc.balance.pendingVat)}</b></div>
  </div>
  <p>先在<a href="https://fgk.chinatax.gov.cn/zcfgk/c100015/c5236070/content.html" target="_blank" rel="noreferrer">税务数字账户核实用途</a>、所属期和可抵扣税额。仅整张票全额一致时确认。只记入本地账本，不会提交申报。</p>
  <div className="vat33-toolbar">
   <div className="vat33-filter">{(['pending','checked','review'] as const).map(k=><button key={k} type="button" aria-pressed={mode===k} onClick={()=>tab(k)}>{({pending:'待确认',checked:'已确认',review:'需核对'})[k]} {list[k].length}</button>)}</div>
   <label className="vat33-find"><Search size={15}/><input type="search" aria-label="搜索进项发票" placeholder="票号、商家、项目或税额" value={q} onChange={e=>{search(e.target.value);setLimit(5)}}/></label>
  </div>
  {!!list.manual.length&&mode==='pending'&&<details className="vat33-note">
   <summary>有 {list.manual.length} 份未逐票关联的手工凭证，点击核对后可操作相关发票</summary>
   <p>{list.manual.map((r:Row)=>r.date+' · '+r.doc+(r.amount?' '+fmt(Math.round(Number(r.amount)*100)):'')).join('，')}</p>
   <label><input type="checkbox" checked={manual} disabled={readOnly||!!busy} onChange={e=>setManual(e.target.checked)}/>已核对原凭证，接下来勾选的票据未含在这些手工抵扣或调整中</label>
  </details>}
  {lock&&<p className="vat33-note">{lock.month} 及以前已锁账，只能查看。</p>}
  {message&&<div className="vat33-result" role="status">{message}{mode==='pending'&&canUndo&&<button type="button" onClick={()=>tab('checked')}>查看已确认 <ChevronRight size={14}/></button>}</div>}
  {rows.slice(0,limit).map((v:Row)=><article key={v.source.id} className="vat33-item">
    <div><strong>{v.invoice||'缺少票号'}</strong><small>{v.seller} · {v.project}</small><small>{v.source.date} · {v.source.doc} · 含税 {fmt(Math.round(Number(v.source.amount)*100))}</small>
     {v.issue&&<p className="vat33-warning">{v.issue}</p>}
     {v.fromCost&&!v.issue&&<p>{v.row?'已冲减':'确认会冲减'}本期报销成本 {fmt(v.tax)}，不改还款</p>}
     {v.row&&<small>已记入 {v.row.date.slice(0,7)} · {v.row.doc}</small>}
    </div>
    <div className="vat33-sum"><small>{v.derived?'按税率推算，请核对':'票面税额'}</small><b>{fmt(v.tax)}</b></div>
    {v.issue?<button type="button" className="vat33-alt" disabled={!!busy||disabled} onClick={()=>v.billId?onBill?.(v.billId):onEdit?.(v.source)}>核对原单<ChevronRight size={14}/></button>
     :v.row&&v.row.date.slice(0,7)!==month?<small>切至 {v.row.date.slice(0,7)} 查看</small>
     :<button className={v.row?'vat33-alt':'txd-main'} type="button" disabled={readOnly||!!busy||!verified(v)} onClick={()=>adjust(v)}>
      {busy===v.source.id?'保存中…':v.row?<><Undo2 size={14}/>撤销抵扣</>:<><Check size={15}/>确认抵扣</>}
     </button>}
   </article>)}
  {!rows.length&&<p className="vat33-empty">{q?'未找到匹配项。请查看其他页签或清空搜索。':mode==='pending'?'暂无待确认发票。采购入账时选「可抵扣」并填齐票号和税额。报销单请先核实进项资格。':mode==='checked'?'暂无逐票确认记录。历史汇总抵扣可在流水中核对。':'暂无待核对的票据。'}</p>}
  {rows.length>limit&&<button type="button" className="vat33-alt" onClick={()=>setLimit(limit+20)}>再看 {Math.min(20,rows.length-limit)} 张</button>}
 </section>
}
