import React,{useMemo,useState} from 'react';
import {ChevronRight,Plus,Link2} from 'lucide-react';
import {ADDON_STATES,PROJECT_ADDON,addonCandidates,linkAddonContract} from '../lib/project-addons.mjs';
import {projectPosition} from '../lib/business-view.mjs';
import {money,cents} from '../lib/ledger.mjs';

type Row=Record<string,any>;
type Props={totals?:Row;initialAddon?:string;projectId:string;records:Row[];saving:boolean;
  onSave:(row:Row)=>Promise<boolean>;onContract:(addon:Row,contract?:Row)=>void;onEntry:(addonId:string)=>void;};
const day=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
const cash=(value:number)=>'¥ '+money(value);


export function ContractAmount({project,totals}:{project:Row;totals?:Row}){
  const extra=(totals?.signedCents||0)+(totals?.provisionalCents||0);
  return <div className="project-contract-value">
    <small>合同含税额{totals?.provisionalCents?' · 含暂估':''}</small>
    <b>{cash(totals?.totalCents??cents(project.contract))}</b>
    {extra>0&&<small className="addon-included">含增项 {cash(extra)}</small>}
    {!!totals?.pendingCents&&<small>待确认 {cash(totals.pendingCents)}，未计</small>}
  </div>;
}

const sourceLabels:Record<string,string>={
  signed:'按已签客户增补计入',provisional:'按增项报价暂计',pending:'待确认，未计入',
  cancelled:'已取消，未计入',terminated:'客户增补已终止，未计入',future:'尚未生效，未计入'
};
export default function ProjectAddons({totals,initialAddon='',projectId,records,saving,onSave,onContract,onEntry}:Props){
  const [editor,setEditor]=useState<Row|null>(null);
  const [baseline,setBaseline]=useState('');
  const [selected,select]=useState(initialAddon);
  const [picker,choose]=useState(''),[picked,pick]=useState(''),[base,main]=useState(''),[warning,warn]=useState('');
  const labels=new Map(records.filter(r=>r.kind==='contact').map(r=>[r.id,r.name]));
  const summaryLabel=(c:Row)=>[c.name,labels.get(c.contactId),'我方'+c.role,cash(Math.round(Number(c.amount)*100)),c.code].filter(Boolean).join(' · ');
  function show(id:string){choose(id);pick('');main('');warn('');select(id);}
  async function connect(addon:Row){
    if(saving)return;
    try{
      const row=linkAddonContract(records,addon.id,picked,base);
      if(await onSave(row)){choose('');select(addon.id);}
      else warn('未保存关联，请核对合同状态并刷新。')
    }catch(e:any){warn(e.message)}
  }
  const focus=React.useRef<HTMLElement|null>(null);
  React.useEffect(()=>{
    if(!initialAddon)return;
    select(initialAddon);
    const frame=requestAnimationFrame(()=>focus.current?.scrollIntoView({block:'center'}));
    return ()=>cancelAnimationFrame(frame);
  },[initialAddon]);
  const today=day();
  const position=useMemo(()=>projectPosition(records,projectId,today),[records,projectId,today]);
  const addons=records.filter(row=>row.kind===PROJECT_ADDON&&row.projectId===projectId).sort((a,b)=>b.requestedOn.localeCompare(a.requestedOn));
  const contracts=records.filter(row=>row.kind==='contract'&&row.projectId===projectId);
  function edit(row?:Row){
    choose('');
    const draft=row||{id:crypto.randomUUID(),kind:PROJECT_ADDON,projectId,name:'',requestedOn:today,status:'待确认',quotedAmount:'',note:''};
    setBaseline(JSON.stringify(draft));setEditor(draft);
  }
  function close(){
    if(JSON.stringify(editor)!==baseline&&!window.confirm('放弃本次增项修改？'))return;
    setEditor(null);
  }
  const change=(key:string,value:string)=>setEditor(state=>state&&{...state,[key]:value});
  return <section className="position-panel addon-panel" aria-label="项目增项">
    <div className="position-heading"><h3>项目增项</h3>{!editor&&<button className="button" onClick={()=>edit()}><Plus size={15}/>新增增项</button>}</div>
    {totals&&addons.length>0&&<div className="addon-amount-breakdown" aria-label="合同含税额明细">
      <div><span>项目合同含税额{totals.provisionalCents?'（含暂估）':''}</span><b>{cash(totals.totalCents)}</b></div>
      <div><span>原项目</span><span>{cash(totals.baseCents)}</span></div>
      <div><span>已签客户增补</span><span>{cash(totals.signedCents)}</span></div>
      {!!totals.provisionalCents&&<div><span>未签约增项 · 按报价暂计</span><span>{cash(totals.provisionalCents)}</span></div>}
      {!!totals.pendingCents&&<small>待确认 {cash(totals.pendingCents)}，未计入。</small>}
    </div>}
    {editor&&<form aria-label="增项资料" className="addon-form" onSubmit={async event=>{
      event.preventDefault();
      const updated:Row={...editor,name:editor.name.trim(),note:editor.note.trim()};
      if(await onSave(updated)){select(updated.id);setEditor(null);}
    }}>
      <label className="field"><span>增项名称</span><input required maxLength={120} value={editor.name} onChange={e=>change('name',e.target.value)}/></label>
      <div className="form-grid">
        <label className="field"><span>客户提出日期</span><input required type="date" value={editor.requestedOn} onChange={e=>change('requestedOn',e.target.value)}/></label>
        <label className="field"><span>进展</span><select value={editor.status} onChange={e=>change('status',e.target.value)}>{ADDON_STATES.map(state=><option key={state}>{state}</option>)}</select></label>
        <label className="field"><span>增项报价（元）</span><input type="number" min={0} max={10000000000} step="0.01" value={editor.quotedAmount||''} onChange={e=>change('quotedAmount',e.target.value)}/></label>
      </div>
      <small>进行中、已完成的增项按含税报价暂计。签约后按已签客户增补金额计算，报价不再累加。待确认的报价和已取消的增项不计入。</small>
      <label className="field"><span>新增范围与确认事项</span><textarea maxLength={4000} value={editor.note||''} onChange={e=>change('note',e.target.value)}/></label>
      <div className="addon-actions"><button type="button" className="button" disabled={saving} onClick={close}>取消</button><button className="button primary" disabled={saving||!editor.name.trim()}>保存增项</button></div>
    </form>}
    {!editor&&!addons.length&&<p>暂无增项。客户追加拍摄或交付内容时，可在这里跟进。</p>}
    {addons.map(addon=>{
      const linked=contracts.filter(row=>row.addonId===addon.id);
      const candidates=picker===addon.id?addonCandidates(records,addon):[];
      const candidate=candidates.find((c:Row)=>c.id===picked);
      const mainOptions=candidate?contracts.filter(c=>c.id!==picked&&!c.addonId&&c.role===candidate.role&&c.contactId===candidate.contactId&&c.status!=='已终止'):[];
      const included=totals?.addons.get(addon.id);
      const summary=position?.addons.find((row:Row)=>row.id===addon.id);
      return <article key={addon.id} ref={addon.id===initialAddon?focus:undefined} className="addon-record">
        <button className="case-row" type="button" aria-expanded={selected===addon.id} onClick={()=>{choose('');select(selected===addon.id?'':addon.id)}}>
          <span><strong>{addon.name}</strong><small>{addon.requestedOn} · {linked.length} 份增补合同</small></span><span className="case-sum">{addon.status}<ChevronRight size={16}/></span>
        </button>
        {!editor&&<div className="addon33-actions">
          <button type="button" className="button" disabled={saving} onClick={()=>show(addon.id)}><Link2 size={15}/>关联已有合同</button>
          <button type="button" className="button primary" disabled={saving} onClick={()=>onContract(addon)}><Plus size={15}/>新建增补合同</button>
        </div>}
        {selected===addon.id&&<div className="addon-detail">
          {picker===addon.id&&!editor&&<div className="addon33-picker" aria-label="从合同中心关联">
            <b>从合同中心关联</b>
            <p>选取这次增补对应的合同，合同金额将全额归属于本增项。不会重复建合同或写入流水。</p>
            {!candidates.length?<p>该项目没有可关联的独立合同。已有子合同的主合同、已归属其他增项或已终止的合同不能直接选用。</p>:<>
              <label className="field"><span>选择已有增补合同</span>
              <select value={picked} onChange={e=>{pick(e.target.value);main('');warn('')}}>
               <option value="">选择同项目下的合同</option>
               {candidates.map((c:Row)=><option key={c.id} value={c.id}>{summaryLabel(c)}</option>)}
              </select></label>
              {candidate&&<p>{candidate.status} · 归入本增项 {cash(Math.round(Number(candidate.amount)*100))}，请确认选中的是补充协议。</p>}
              {!!mainOptions.length&&<label className="field"><span>关联主合同（选填）</span><select value={base} onChange={e=>main(e.target.value)}>
               <option value="">暂不指定主合同</option>
               {mainOptions.map(c=><option key={c.id} value={c.id}>{summaryLabel(c)}</option>)}
              </select></label>}
            </>}
            {warning&&<p role="alert">{warning}</p>}
            <div className="addon33-actions">
              <button type="button" className="button" disabled={saving} onClick={()=>choose('')}>取消</button>
              <button type="button" className="button primary" disabled={saving||!candidate} onClick={()=>connect(addon)}>确认关联</button>
            </div>
          </div>}
          {addon.note&&<p>{addon.note}</p>}
          {summary?.hasQuote&&<p>增项报价 {cash(summary.quotedCents)}</p>}
          {included&&<p>{sourceLabels[included.source]}{['signed','provisional'].includes(included.source)&&' '+cash(included.cents)}{included.source==='cancelled'&&summary?.signedCents>0?'。仍有关联的已签协议，请在合同中心核对其履约状态。':''}</p>}
          <dl className="case-measures">{[['已签客户增补',summary?.signedCents],['客户净收',summary?.receivedCents],['已入账成本',summary?.costCents]].map(([label,value])=><div key={String(label)}><dt>{label}</dt><dd>{cash(Number(value)||0)}</dd></div>)}</dl>
          {linked.map(contract=><button className="addon-contract" key={contract.id} onClick={()=>onContract(addon,contract)}><span>{contract.name}<small>{contract.status} · {cash(Math.round(Number(contract.amount)*100))} · {contract.code}</small></span><ChevronRight size={15}/></button>)}
          <div className="addon-actions">
            <button className="text-button" onClick={()=>onEntry(addon.id)}>记一笔增项业务</button><button className="text-button" onClick={()=>edit(addon)}>编辑增项</button></div>
        </div>}
      </article>;
    })}
  </section>;
}
