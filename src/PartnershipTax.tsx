import {useId, useMemo, useRef, useState} from 'react';
import {ChevronDown, RefreshCw, Scale} from 'lucide-react';
import {partnershipReconciliation} from '../lib/partnership-reconcile.mjs';

type RecordRow = Record<string, any>;
type Detail = {
  id:string; managed?:boolean; title:string; gross:number; tax:number; invoice:'pending'|'received'|'none';
  mine:number; state:'due'|'paid'|'verified'; notes:string[]; doc:string; date:string;
  invoiceNo:string; localGross:number|null; localTax:number|null;
};
type Review = {
  id:string; title:string; owner:boolean; settled:boolean; rows:Detail[]; bps:number; funded:number;
  paid:number; pending:number; due:number; expected:number; payout:number|null; profit:number|null; checks:number;
};
const money = (c:number|null) => c===null ? '待清分' :
  (c/100).toLocaleString('zh-CN',{style:'currency',currency:'CNY',minimumFractionDigits:2});
const invoice = {pending:'待补票',received:'已收票',none:'无需开票'};
const payment = {due:'待付款',paid:'付款待核实',verified:'已核实'};

function ReviewProject({data}:{data:Review}){
  return <details className="txd-profit-project">
    <summary>
      <span>{data.title} · {data.owner?'发起方':'参与方'} {data.bps/100}%</span>
      <small className={data.checks?'txd-orange':''}>{data.settled?'已清分':'执行中'} · {data.checks?data.checks+' 笔待核对':data.rows.length+' 笔共同开支'}</small>
    </summary>
    <div className="txd-profit-overview">
      <span>我方共担<strong>{money(data.funded)}</strong></span>
      <span>已核实付款<strong>{money(data.paid)}</strong></span>
      <span>待支付<strong>{money(data.due)}</strong></span>
      <span>{data.rows.some(r=>r.managed)?'待核对份额':'付款待核实'}<strong>{money(data.pending)}</strong></span>
      <span>应分回款<strong>{money(data.payout)}</strong></span>
      <span>{data.settled?'结算利润':'预计利润'}<strong className={(data.profit??data.expected)<0?'txd-orange':''}>{money(data.profit??data.expected)}</strong></span>
    </div>
    <p>{data.settled?'结算利润为应分回款减去已核实的我方共担款。应分金额仍须对照银行流水确认到账。':'预计利润按约定收入和预算试算。实际结算可能亏损。'}</p>
    <p>{data.owner?'按关联编号逐笔核对本工作室的费用流水和报销票据。':'仅展示我方往来和共同费用的票税状态。请单独核对本工作室收付款凭证和开票义务。'}</p>
    {data.rows.some(r=>r.managed)&&<p>共同付款和报销按份额列示。已垫付、抵扣及实际应汇差额，请在项目「资金与收益 → 往来」查看。</p>}
    {!data.rows.length&&<p>暂未登记共同费用。</p>}
    {data.rows.map(row=><div className="txd-profit-expense" key={row.id}>
      <strong>{row.title} · 我方 {money(row.mine)} · {row.managed&&row.state!=='verified'?'资金核对中':payment[row.state]}</strong>
      <p>共同费用 {money(row.gross)} · 其中税额 {money(row.tax)} · {invoice[row.invoice]}</p>
      {data.owner&&row.localGross!==null&&<p>
        本地流水 {row.date} {row.doc} · {money(row.localGross)}
        {row.invoiceNo&&' · 票号 '+row.invoiceNo}
        {row.localTax!==null&&' · 票面税额 '+money(row.localTax)}
      </p>}
      {!!row.notes.length&&<p className="txd-orange">{row.notes.join(' · ')}</p>}
    </div>)}
  </details>;
}

export default function PartnershipTax({records}:{records:RecordRow[]}){
  const panel = useId();
  const [expanded,setExpanded] = useState(false);
  const [items,setItems] = useState<RecordRow[]|null>(null);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const request = useRef(0);
  const reports = useMemo<Review[]|null>(() => {
    if (!items) return null;
    try {return partnershipReconciliation(records, items);}
    catch {return null;}
  },[records,items]);
  async function load(){
    const id = ++request.current;
    setBusy(true);setError('');setItems(null);
    try {
      const data = await window.filmledger.opc('/partnerships',{action:'list'});
      if (!Array.isArray(data?.items)) throw new Error();
      if (id === request.current) setItems(data.items);
    } catch {
      if (id === request.current) setError('无法读取合伙清单，请核对协作网络连接、管理权限和服务版本。');
    } finally {
      if (id === request.current) setBusy(false);
    }
  }
  function toggle(){
    if (expanded) {
      request.current++;
      setItems(null);setError('');setBusy(false);
    } else void load();
    setExpanded(!expanded);
  }
  return <section className="txd-profit" aria-label="项目合伙对账">
    <button className="txd-profit-toggle" type="button" aria-controls={panel} aria-expanded={expanded} onClick={toggle}>
      <Scale size={17}/>合伙对账<small>项目全期</small><ChevronDown size={16}/>
    </button>
    <div hidden={!expanded} id={panel}>
      <div className="txd-profit-head">
        <p>独立核对执行中、已清分的项目，跨全部账期。票面税额以合法凭证和归属主体为准，不能按份额直接抵扣。</p>
        <button type="button" className="txd-link" onClick={()=>void load()} disabled={busy}><RefreshCw size={14}/>刷新合伙清单</button>
      </div>
      <p>共担款用于核对往来。项目利润与应税所得须分别确认。此处只读，不改变分录、抵扣或申报数据，也不计入本月导出底稿。</p>
      {busy&&<p role="status">正在读取合伙清单…</p>}
      {(error||items&&!reports)&&<p role="alert" className="txd-orange">{error||'合伙明细缺失或与清分汇总不符，请刷新后复核。'}</p>}
      {reports?.length===0&&<p role="status">暂无执行中或已清分的合伙项目。</p>}
      {reports?.map(data=><ReviewProject key={data.id} data={data}/>)}
    </div>
  </section>;
}
