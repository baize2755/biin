import {useContext, useEffect, useRef, useState, type ReactNode} from 'react';
import {readAssessment} from './ProjectAssessment';
import {CompanyAccess} from './CompanyServices';
import {Plus, Sparkles, Trash2, ArrowRight, ChevronDown} from 'lucide-react';

export type Stage={name:string;bps:number};
export type BudgetDraft={projectId:string;revenue:string;budget:string;stages:Stage[];summary?:string;version?:number};
type Suggestion={summary:string;budgetCents:number;stages:Stage[]};
const max=100_000_000_000;
export const money=(c:number)=>new Intl.NumberFormat('zh-CN',{style:'currency',currency:'CNY'}).format(c===0?0:c/100);
export const pct=(bps:number)=>bps/100+'%';
export const cents=(text:string)=>/^\d{1,10}(\.\d{1,2})?$/.test(text)&&Math.round(Number(text)*100)<=max?Math.round(Number(text)*100):NaN;
export function initialBudget(projectId:string,contract:number,cost:number):BudgetDraft{
 return {projectId,revenue:contract>0?String(contract/100):'',budget:cost>0?String(cost/100):'',
  stages:[{name:'前期筹备',bps:2000},{name:'拍摄执行',bps:5000},{name:'后期交付',bps:3000}]};
}

// Keep the edited row fixed. Allocate every residual cent / basis point deterministically.
export function distribute(total:number,weights:number[]){
 const sum=weights.reduce((a,b)=>a+b,0);
 if(!weights.length||!Number.isSafeInteger(total))return [];
 const divisor=sum||weights.length;
 const amounts=weights.map(w=>total*(sum?w:1));
 const result=amounts.map(n=>Math.floor(n/divisor));
 const left=total-result.reduce((a,b)=>a+b,0);
 amounts.map((n,i)=>({i,r:n%divisor})).sort((a,b)=>b.r-a.r||a.i-b.i).slice(0,left).forEach(({i})=>result[i]++);
 return result;
}
function adjust(rows:Stage[],index:number,bps:number){
 const shares=distribute(10000-bps,rows.filter((_,i)=>i!==index).map(r=>r.bps));
 shares.forEach((v,i)=>{if(!v){shares[shares.indexOf(Math.max(...shares))]--;shares[i]=1}});
 return rows.map((row,i)=>({...row,bps:i===index?bps:shares[i<index?i:i-1]}));
}
function validStages(rows:Stage[]){
 return Array.isArray(rows)&&rows.length>0&&rows.length<=12&&rows.every(r=>r&&typeof r.name==='string'&&r.name.trim()&&r.name.length<=24&&Number.isInteger(r.bps)&&r.bps>0&&r.bps<=10000)&&
   new Set(rows.map(r=>r.name.trim())).size===rows.length&&rows.reduce((n,r)=>n+r.bps,0)===10000;
}
export function validBudget(d:BudgetDraft){
 return !!d.projectId&&cents(d.revenue)>=0&&cents(d.budget)>0&&validStages(d.stages);
}
export function Ratio({label,bps,onChange,max=10000,min=0,disabled=false}:{label:string;bps:number;onChange:(v:number)=>void;max?:number;min?:number;disabled?:boolean}){
 // A separate text buffer lets users clear the value or type e.g. 0.25 before committing.
 const [text,setText]=useState<string|null>(null);
 const invalid=text!==null&&!(cents(text)>=min&&cents(text)<=max);
 return <div className="pt-ratio">
  <input type="range" min={min} max={max} step={1} aria-label={label} aria-valuetext={pct(bps)} disabled={disabled} value={bps} onChange={e=>{setText(null);onChange(Number(e.target.value))}}/>
  <span><input type="number" step=".01" aria-label={label+'（%）'} inputMode="decimal" min={min/100} max={max/100} disabled={disabled} value={text??String(bps/100)}
   aria-invalid={invalid} onChange={e=>{const input=e.target.value;setText(input);const n=cents(input);onChange(n>=min&&n<=max?n:bps)}}
   onBlur={()=>setText(null)}/>%</span>
  {invalid&&<small role="alert">有效范围 {pct(min)} 至 {pct(max)}，最多两位小数。无效输入不改变已选比例。</small>}
 </div>
}
export function Split({stages,total}:{stages:Stage[];total:number}){
 const parts=distribute(total,stages.map(s=>s.bps));
 return <div className="pt-breakdown">
  <div className="pt-bar" aria-hidden="true">{stages.map((s,i)=><i key={i} style={{width:pct(s.bps)}}/>)}</div>
  {stages.map((s,i)=><div className="pt-row" key={i}><span>{s.name} · {pct(s.bps)}</span><strong>{money(parts[i])}</strong></div>)}
 </div>
}
export function Amount({label,value,onChange,placeholder,readOnly=false}:{label:string;value:string;onChange:(s:string)=>void;placeholder?:string;readOnly?:boolean}){
 return <label>{label}<input inputMode="decimal" maxLength={13} value={value} readOnly={readOnly} onChange={e=>onChange(e.target.value)} placeholder={placeholder||'0.00'} aria-invalid={!!value&&!Number.isFinite(cents(value))}/></label>
}
type StoredBudget=Suggestion&{revenueCents:number;version:number;auto?:boolean};
export function BudgetEditor({value:d,change,children,onPending}:{onPending?:(busy:boolean)=>void;value:BudgetDraft;change:(d:BudgetDraft)=>void;children?:ReactNode}){
 const allowAI=useContext(CompanyAccess)&&!!(window as any).BAICE_STANDALONE;
 const [loaded,ready]=useState(false),[saving,writing]=useState(false),[notice,say]=useState('');
 const [automatic,preview]=useState<StoredBudget>(),[auto,markAuto]=useState(false);
 const dirty=useRef(d.version!==undefined),generation=useRef(0);
 const replace=(next:BudgetDraft)=>{dirty.current=true;markAuto(false);change(next)};
 const toDraft=(v:StoredBudget)=>({projectId:d.projectId,version:v.version,summary:v.summary,
  budget:String(v.budgetCents/100),revenue:String(v.revenueCents/100),stages:v.stages});
 useEffect(()=>{
  async function refresh(){
   const token=++generation.current;
   try{
    const v:StoredBudget=await window.filmledger.opc('/budget',{action:'read',projectId:d.projectId});
    if(token!==generation.current)return;
    if(!Number.isInteger(v?.version)||(v.version>0&&!validStages(v.stages)))throw Error('不兼容的预算版本。');
    // Never replace an unsaved adjustment, including a draft carried into partnership setup.
    if(!dirty.current){
     change(v.version?toDraft(v):{...d,version:0});
     markAuto(!!v.auto);
    }
    if(allowAI&&v.version>0){
     if(v.auto)preview(v);
     else{
      const assessment=await readAssessment(d.projectId).catch(()=>null);
      if(token!==generation.current)return;
      const budget=assessment?.result?.budget;
      preview(budget&&validStages(budget.stages)?{...budget,version:v.version}:undefined);
     }
    }
   }catch{
    if(token===generation.current)say('预算暂时无法读取，可先手动试算。');
   }finally{if(token===generation.current)ready(true)}
  }
  if(d.version!==undefined)ready(true);
  else void refresh();
  const reload=()=>void refresh();
  window.addEventListener('baice-assessments-change',reload);
  return ()=>{generation.current++;window.removeEventListener('baice-assessments-change',reload)};
 },[d.projectId,allowAI]);
 async function save(){
  if(saving||d.version===undefined||!validBudget(d))return;
  generation.current++;dirty.current=true;writing(true);say('');
  try{
   const v=await window.filmledger.opc('/budget',{action:'save',projectId:d.projectId,version:d.version,stages:d.stages.map(r=>({...r,name:r.name.trim()})),revenueCents:cents(d.revenue),budgetCents:cents(d.budget),summary:d.summary||''});
   if(!Number.isInteger(v?.version)||v.version<=d.version)throw Error('未能确认预算版本，请重新打开核实。');
   dirty.current=false;markAuto(false);change({...d,version:v.version});
   say('已保存项目预算 V'+v.version+'，不会修改已发出的合伙约定。');
  }catch(e){say(e instanceof Error?e.message:'保存失败，请重新打开核实。')}finally{writing(false)}
 }
 const [brief,describe]=useState(''),[busy,wait]=useState(false),[error,warn]=useState('');
 useEffect(()=>{onPending?.(!loaded||busy||saving)},[onPending,loaded,busy,saving]);
 useEffect(()=>{say('')},[d.budget,d.revenue,d.stages]);
 const [proposal,offer]=useState<{key:string;draft:Suggestion}|null>(null);
 const rows=d.stages;
 const revenue=cents(d.revenue),cost=cents(d.budget);
 const key=JSON.stringify([brief,d.revenue,d.budget,d.projectId]);
 const suggestion=proposal?.key===key?proposal.draft:undefined;
 const amounts=distribute(cost,rows.map(r=>r.bps));
 const update=(stages:Stage[])=>replace({...d,stages});
 const request=async()=>{
  if(busy)return;
  wait(true);warn('');offer(null);
  try{
   const draft:Suggestion=await window.filmledger.opc('/budget',{projectId:d.projectId,brief:brief.trim(),revenueCents:revenue||0,budgetCents:cost||0,confirmed:true});
   if(!validStages(draft?.stages)||!Number.isSafeInteger(draft.budgetCents)||draft.budgetCents<=0||draft.budgetCents>max||typeof draft.summary!=='string')throw Error('预算建议不完整，请手动调整或重试。');
   offer({key,draft});
  }catch(e){warn(e instanceof Error?e.message:'本次分析未完成，可以继续手动分配。')}finally{wait(false)}
 };
 const alternative=automatic&&(d.budget!==String(automatic.budgetCents/100)||automatic.auto&&automatic.version>(d.version??0)||d.revenue!==String(automatic.revenueCents/100)||
  JSON.stringify(d.stages)!==JSON.stringify(automatic.stages)||d.summary!==automatic.summary)?automatic:undefined;
 if(!loaded)return <small role="status">正在读取项目预算…</small>;
 return <fieldset className="pt-stack" disabled={saving||busy}>
  <div className="pt-pair">
   <Amount label="预计项目收入（元）" value={d.revenue} onChange={revenue=>replace({...d,revenue})}/>
   <Amount label="共担预算上限（元）" value={d.budget} onChange={budget=>replace({...d,budget})} placeholder="留空让豆包估算"/>
  </div>
  <small>预算含共同承担的采购与预计税费。已计入预算的委托无需再加一次。{children}</small>
  {Number.isFinite(cost)&&Number.isFinite(revenue)&&<div className="pt-row pt-total"><span>预计项目盈亏</span><strong data-loss={revenue<cost}>{money(revenue-cost)}</strong></div>}
  {auto&&d.summary&&<div><small>豆包已填入预算草稿，可直接修改。</small><p>{d.summary}</p></div>}
  {alternative&&<details className="pt-ai">
   <summary><Sparkles/>查看最新预算建议<ChevronDown/></summary>
   <div className="pt-stack">
    <p>{alternative.summary}</p>
    <small>预计收入 {money(alternative.revenueCents)} · 建议预算 {money(alternative.budgetCents)}</small>
    <Split total={alternative.budgetCents} stages={alternative.stages}/>
    <button className="pt-btn" type="button" onClick={()=>replace({...toDraft(alternative),version:alternative.auto?Math.max(alternative.version,d.version??0):d.version})}>用建议替换当前草稿</button>
    {alternative.auto&&alternative.version>(d.version??0)&&<button className="pt-btn pt-text" type="button" onClick={()=>replace({...d,version:alternative.version})}>保留我的修改并更新版本</button>}
   </div>
  </details>}
  {allowAI&&<details className="pt-ai">
   <summary><Sparkles/>补充说明，单独试算预算<ChevronDown/></summary>
   <div className="pt-stack">
    <label>补充情况（选填）<textarea value={brief} maxLength={2000} rows={2} onChange={e=>describe(e.target.value)} placeholder="例如，拍摄两天，含场租和三维制作"/></label>
    <small>试算会把项目与关联线索摘要、金额和补充说明发给已配置的豆包。使用网络授权时会经柏应中台处理，可能消耗额度。</small>
    <button className="pt-btn" type="button" onClick={()=>void request()} disabled={busy||!!d.revenue&&!Number.isFinite(revenue)||!!d.budget&&!Number.isFinite(cost)}>{busy?'正在分析…':'按说明试算'}</button>
    {error&&<span role="alert">{error}</span>}
    {suggestion&&<div className="pt-stack" role="status">
     <strong>豆包建议 · {money(suggestion.budgetCents)}</strong>
     <p>{suggestion.summary}</p><Split total={suggestion.budgetCents} stages={suggestion.stages}/>
     <button className="pt-btn pt-primary" type="button" onClick={()=>{replace({...d,budget:String(suggestion.budgetCents/100),stages:suggestion.stages,summary:suggestion.summary});offer(null)}}>采用建议并替换当前分项</button>
    </div>}
   </div>
  </details>}
  <div className="pt-row"><b>费用构成 · 100%</b><button type="button" className="pt-btn pt-text" disabled={rows.length>=12} onClick={()=>update(adjust([...rows,{name:'',bps:0}],rows.length,Math.round(10000/(rows.length+1))))}><Plus/>增加分项</button></div>
  <div className="pt-bar" aria-hidden="true">{rows.map((s,i)=><i key={i} style={{width:pct(s.bps)}}/>)}</div>
  {rows.map((row,i)=><div key={i} className="pt-stage">
   <div className="pt-row"><input aria-label={'费用分项 '+(i+1)} maxLength={24} value={row.name} onChange={e=>update(rows.map((r,j)=>j===i?{...r,name:e.target.value}:r))} placeholder="费用名称"/>
    <b>{Number.isFinite(cost)?money(amounts[i]):'—'}</b>
    <button type="button" className="pt-btn pt-icon" aria-label={'删除分项 '+(row.name||i+1)} disabled={rows.length===1} onClick={()=>{
     const next=rows.filter((_,j)=>j!==i),shares=distribute(10000,next.map(s=>s.bps));update(next.map((r,j)=>({...r,bps:shares[j]})));
    }}><Trash2/></button></div>
   <Ratio label={row.name+'预算占比'} min={1} max={10001-rows.length} bps={row.bps} disabled={rows.length===1} onChange={n=>update(adjust(rows,i,n))}/>
  </div>)}
  {!validStages(rows)&&<small role="alert">请填写不同的费用名称，最多 24 字。</small>}
  <small>拖动一项，其他分项按原比例调整。金额最多两位小数，试算不修改账套。</small>
  {!auto&&d.summary&&<details><summary>豆包原建议</summary><p>{d.summary}</p></details>}
  <div className="pt-row"><small>{d.version?'参考预算 V'+d.version:'独立预算草稿'}</small><button className="pt-btn" type="button" disabled={d.version===undefined||!validBudget(d)} onClick={()=>void save()}>{saving?'正在保存…':'保存项目预算'}</button></div>
  {notice&&<small role="status">{notice}</small>}
 </fieldset>
}

export function ProjectBudget({projectId,contract,cost,onPartner,fromQuote=false}:{projectId:string;contract:number;cost:number;onPartner?:(draft:BudgetDraft)=>void;fromQuote?:boolean}){
 const [draft,set]=useState(()=>initialBudget(projectId,contract,cost));
 const [locked,lock]=useState(true);
 return <details className="pt-root pt-project">
  <summary data-biin-open="project-budget"><Sparkles/>项目预算与合伙<ChevronDown/></summary>
  <div className="pt-stack">
   <BudgetEditor value={draft} change={set} onPending={lock}>{fromQuote?'首次按批准报价预填收入，未确认合同或入账。':'合同与增项为含税参考，请核对实际回款及可抵扣进项。'}</BudgetEditor>
   {onPartner&&<button type="button" className="pt-btn pt-primary" disabled={locked} onClick={()=>onPartner(draft)}>带入项目合伙<ArrowRight/></button>}
  </div>
 </details>
}
