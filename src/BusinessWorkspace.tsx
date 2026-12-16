import React,{useEffect,useMemo,useState} from 'react';
import {ChevronDown,ChevronRight,Search} from 'lucide-react';
import {businessCases,linkCandidates,matchCase,projectPosition} from '../lib/business-view.mjs';
import {money} from '../lib/ledger.mjs';

type Row=Record<string,any>;
const cash=(n:number)=>'¥ '+money(n);
const late=new Set(['待回款','待付款','待还款','未匹配到账']);
const good=new Set(['已收齐','已收款','已付清','已还清','票据齐备','已开票','已核清','已核销','已用备用金核销']);
const caution=new Set(['部分回款','部分支付','部分开票','有待补票','回款待匹配','付款待匹配','退款待核对','已收款，待匹配']);
const tone=(state:string)=>late.has(state)?'attention':good.has(state)?'settled':caution.has(state)?'caution':'neutral';
type Props={records:Row[],onEntry:(seed:Row,rootId:string)=>void,onEdit:(row:Row)=>void,onBill:(id:string)=>void,
  onLink:(root:string,entry:string)=>Promise<boolean>,onUnlink:(id:string)=>Promise<boolean>,busy:boolean};
export function BusinessWorkspace({records,onEntry,onEdit,onBill,onLink,onUnlink,busy}:Props){
  const groups:Row[]=useMemo(()=>businessCases(records),[records]);
  const [query,setQuery]=useState(''),[project,setProject]=useState(''),[open,setOpen]=useState(''),[more,setMore]=useState(false);
  const [candidate,setCandidate]=useState(''),[type,setType]=useState(''),[limit,setLimit]=useState(40);
  const matches=groups.filter(g=>matchCase(g,{q:query,project}));
  useEffect(()=>{setLimit(40);},[query,project]);
  function expand(g:Row){setOpen(open===g.id?'':g.id);setMore(false);setCandidate('');setType('');}
  function add(g:Row,t:string){
    const base=records.find(r=>r.id===g.id);
    const remainder=t===g.next&&['receive_ar','pay_vendor','repay_employee'].includes(t)?g.remaining:0;
    onEntry({projectId:g.projectId,contactId:g.contactId,contractId:g.contractId,addonId:g.addonId,type:t,amount:remainder?(remainder/100).toFixed(2):'',...(base?.rate?{rate:base.rate}:{})},g.id);
  }
  return <section className="panel case-list" aria-label="业务清单">
    <div className="table-toolbar"><div className="table-search"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="搜索业务、票号、项目或往来方" aria-label="搜索业务"/></div>
    <select aria-label="筛选业务项目" value={project} onChange={e=>setProject(e.target.value)}><option value="">全部项目</option>{records.filter(r=>r.kind==='project').map(p=><option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}</select></div>
    <p className="case-count">共 {matches.length} 笔业务 · 跨月跟踪</p>
    {matches.slice(0,limit).map(g=><article key={g.id} className="case-item">
      <button type="button" className="case-row" aria-expanded={open===g.id} onClick={()=>expand(g)}>
        <span><strong>{String(g.title).replace(/^\*[^*]{1,36}\*\s*/,'')||g.title}</strong><small>{[g.projectName,g.addonName,g.family==='bill'?'':g.contactName,g.latest].filter(Boolean).join(' · ')}</small>
        <span className="case-tags"><em className={tone(g.state)}>{g.state}</em>{g.invoiceStatus&&<em className={tone(g.invoiceStatus)}>{g.invoiceStatus}</em>}</span></span>
        <span className="case-sum">{cash(g.amount)}{open===g.id?<ChevronDown size={16}/>:<ChevronRight size={16}/>}</span>
      </button>
      {open===g.id&&<div className="case-detail">
        <dl className="case-measures">{g.measures.map((m:Row)=><div key={m.label}><dt>{m.label}</dt><dd>{m.text}</dd></div>)}</dl>
        {g.advanceBills.map((bill:Row)=><div className="case-event" key={bill.id}>
          <button className="text-button" onClick={()=>onBill(bill.id)}><span><b>项目报销单</b><small>{bill.code}</small></span></button><b>{bill.amountText}</b>
        </div>)}
        {g.events.map((e:Row)=><div className="case-event" key={e.id}><button className="text-button" onClick={()=>{const record=records.find(r=>r.id===e.id);if(record)onEdit(record);}}><span><b>{e.title}</b><small>{e.date} · {e.doc}{e.invoice?' · '+e.invoice:''}</small></span></button><b>{cash(e.amount)}</b>
        {more&&e.linkId&&<button disabled={busy} className="text-button" onClick={()=>{if(window.confirm('解除这条流水的业务关联？原始账务仍可查询。'))void onUnlink(e.linkId);}}>解除关联</button>}</div>)}
        <div className="case-actions">{g.family==='bill'?<button className="button primary" onClick={()=>onBill(g.id)}>打开报销单 · {g.detailCount} 条费用</button>:<>
          {g.next&&<button className="button primary" onClick={()=>add(g,g.next)}>{g.actions.find((a:Row)=>a.type===g.next)?.label}</button>}
          {!!g.actions.length&&<button className="button" onClick={()=>setMore(!more)}>{more?'收起操作':'登记或关联流水'}</button>}</>}
        </div>
        {more&&g.family!=='bill'&&<div className="case-tools">
          <label>新增业务环节<select aria-label="新增业务环节" value={type} onChange={e=>setType(e.target.value)}><option value="">选择实际发生的事项</option>{g.actions.map((a:Row)=><option key={a.type} value={a.type}>{a.label}</option>)}</select></label>
          <button className="button" disabled={!type||busy} onClick={()=>add(g,type)}>开始登记</button>
          <label>关联已有流水<select aria-label="关联已有流水" value={candidate} onChange={e=>setCandidate(e.target.value)}><option value="">选择同一业务的原流水</option>{linkCandidates(g,groups).map((c:Row)=><option key={c.id} value={c.id}>{c.latest} · {c.title} · {cash(c.amount)} · {c.code}</option>)}</select></label>
          <button className="button" disabled={!candidate||busy} onClick={async()=>{if(await onLink(g.id,candidate))setCandidate('');}}>确认关联</button></div>}
      </div>}
    </article>)}
    {!matches.length&&<p className="case-count">暂无符合条件的业务。</p>}{matches.length>limit&&<button className="button" onClick={()=>setLimit(limit+40)}>显示更多业务</button>}
  </section>;
}

export function ProjectPosition({id,records,extraBudget=0}:{id:string,records:Row[],extraBudget?:number}){
  const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
  const orig=useMemo(()=>projectPosition(records,id,today),[id,records,today]);
  const data=orig&&extraBudget?{...orig,budget:orig.budget+extraBudget,available:orig.available+extraBudget,budgetLabel:orig.budgetLabel+'（含委托）'}:orig;
  const [focus,setFocus]=useState('');if(!data)return null;
  const metric=data.metrics.find((m:Row)=>m.key===focus);
  const sourceTitle=focus==='contract'?'已签合同待收':focus==='deposit'?'客户预付款':metric?.label;
  const sources:string[]=metric?.sources||(focus==='deposit'?data.depositSources:focus==='contract'?data.contractWait?.sources||[]:[]);
  return <section className="position-panel"><div className="position-heading"><h3>项目经营概况</h3><small>截至 {data.asOf}</small></div>
    <button className="position-deposit" onClick={()=>setFocus(focus==='deposit'?'':'deposit')}><b>{data.status}</b><small>预付款净到账 {cash(data.advance)} · 目标 {data.target===null?'待确认':cash(data.target)}</small></button>
    {focus==='deposit'&&data.targets.map((t:Row)=><p className="case-count" key={t.id}>{t.title} · 已匹配 {cash(t.received)} / {t.planned==null?'待定':cash(t.planned)}</p>)}
    <div className="position-metrics">{data.metrics.map((m:Row)=><button key={m.key} aria-pressed={focus===m.key} onClick={()=>setFocus(focus===m.key?'':m.key)}><small>{m.label}</small><b>{m.text}</b></button>)}
      {data.contractWait&&<button aria-pressed={focus==='contract'} onClick={()=>setFocus(focus==='contract'?'':'contract')}><small>已签合同待收</small><b>{data.contractWait.text}</b>{data.contractWait.unmatched&&<small>有客户来款或退款尚未关联合同</small>}</button>}</div>
    {focus&&<div className="position-sources"><b>{sourceTitle} · 来源</b>{sources.length?sources.map(id=>{const r=records.find(x=>x.id===id);return <p key={id}>{[r?.date||r?.signDate||r?.month||r?.useDate,r?.doc||r?.name||id,r?.memo].filter(Boolean).join(' · ')}</p>}):<p>暂无对应入账记录</p>}</div>}
    <p>{data.budget>0?data.budgetLabel+' '+cash(data.budget)+' · '+(data.available<0?'超预算 ':'剩余预算 ')+cash(Math.abs(data.available)):'尚未设置制作预算'}</p>
    <p>制片排期　{data.task?data.task+' · '+data.taskDate:'暂无待进行排期'}</p><p>商务履约　{data.nextNode?data.nextNode+' · '+data.dueDate:'暂无已定日期的待办'}</p>
  </section>;
}
