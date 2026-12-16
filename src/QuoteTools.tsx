import React,{useState,type ReactNode} from 'react';
import {Calculator,ChevronDown,Layers3,ArrowRight} from 'lucide-react';
import source from '../lib/services.json';
import {serviceTitle} from '../lib/service-tiers.mjs';
import {packages,pitchIds,defaultWork,packageQuote,unitEstimate,quoteAdvisory} from '../lib/quote-model.mjs';

type Service={parentId?:string;tier?:string;id:string;name:string;group:string;unit:string;priceCents:number;scope:string};
type Ordered=Service&{qty:number};
type QuoteRow={service:string;quantity:number;unit?:string;unitPriceCents:number;unitPriceInput?:string};
type Quote={rows:Ordered[];missing:string[];totalCents:number|null;subtotalCents:number};
type Entry=typeof packages[number];
const standards:Service[]=source.map(({id,name,group,unit,base,scope})=>({id,name,group,unit,priceCents:base*100,scope}));
const rate=new Map(standards.map(s=>[s.id,s]));
const money=(value:number)=>'¥'+(value/100).toLocaleString('zh-CN',{maximumFractionDigits:2});
const offerText=(s:Service)=>s.priceCents?money(s.priceCents)+' / '+s.unit:'待询价';
const numberText=(value:number)=>Number.isNaN(value)?'':String(value);
const parse=(text:string)=>text.trim()===''?NaN:Number(text);

function Scope({label,n,set}:{label:string;n:number;set:(value:number)=>void}){
 return <label className="qt-number"><span>{label}</span><input inputMode="decimal" type="text" value={numberText(n)} onChange={e=>set(parse(e.currentTarget.value))} onFocus={e=>e.currentTarget.select()} onKeyDown={e=>{if(e.key==='Enter')e.preventDefault()}}/></label>
}
function Assemble({choices,title,services,onApply,button,mode,extra}:{choices:Entry[];title:string;services:Service[];onApply:(rows:Ordered[])=>void;button:string;mode:'buyer'|'profile'|'crm';extra?:ReactNode}){
 const [plan,setPlan]=useState(choices[0]?.id||'');
 const custom=mode==='buyer';
 const [work,setWork]=useState({...defaultWork,
  pitch:services.some(s=>s.id===defaultWork.pitch)?defaultWork.pitch:(pitchIds.find(id=>services.some(s=>s.id===id))??defaultWork.pitch),
  assets:services.some(s=>s.id==='ai_asset')?1:0
 });
 const [message,setMessage]=useState('');
 const [expanded,setExpanded]=useState(false);
 const entry=choices.find(x=>x.id===plan)??choices[0];
 if(!entry)return null;
 const ai=['shoot','shots','controlled'].includes(entry.work);
 const timed=ai&&entry.work!=='shots';
 const change=(k:string,n:number|string)=>{setWork(x=>({...x,[k]:n}));setMessage('')};
 const updatePlan=(id:string)=>{setPlan(id);setMessage('')};
 const count=(key:'shots'|'seconds'|'assets'|'programs'|'variants',label:string)=><Scope label={label} n={work[key]} set={n=>change(key,n)}/>;
 let quote:Quote|undefined,error='';
 try{quote=packageQuote(entry.id,work,services) as Quote}catch(e:any){error=e.message}
 const comparisons=timed&&!error?choices.filter(p=>['shoot','controlled'].includes(p.work)).map(option=>{
  const q=packageQuote(option.id,work,services);
  return {id:option.id,name:option.name,total:q.totalCents};
 }).filter(option=>option.total!==null):[];
 const details=custom?'按伙伴已发布的首档单价计算，缺项不会自动补价。选择组合后，可以在服务中切换档位。':mode==='profile'?'使用你的现有单价，未选项目以试报价补齐。只添加服务，不覆盖已有单价与范围。':'采用工作台试报价。加入后可逐行调整，提交前请核对工时、算力、税费和授权。';
 return <div className={'qt-builder qt-'+mode}>
  <button type="button" className="qt-show" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}><Layers3 size={16}/><span>{title}</span><ChevronDown size={16}/></button>
  {expanded&&<div className="qt-board">
   <p className="qt-fine">{details}</p>
   <div className="qt-presets">{choices.map(p=><button key={p.id} type="button" aria-pressed={p.id===entry.id} onClick={()=>updatePlan(p.id)}>{p.name}</button>)}</div>
   <p>{entry.note}</p>
   {entry.work==='pitch'?<div className="qt-presets" aria-label="投标深度">{pitchIds.map((key,i)=>{
    const s=services.find(row=>row.id===key);if(!s)return null;
    return <button type="button" key={key} aria-pressed={work.pitch===key} onClick={()=>change('pitch',key)}>{['轻量','标准','深度'][i]} · {s.priceCents?money(s.priceCents):'面议'}</button>
   })}</div>:<div className="qt-fields">
    {timed&&count('seconds','交付时长（秒）')}
    {ai&&count('shots','制作镜数')}
    {entry.work==='controlled'&&count('assets','新建模型数')}
    {timed&&count('variants','追加版本数')}
    {entry.work==='program'&&count('programs','节目数')}
   </div>}
   {timed&&<p className="qt-fine">每镜按 5 秒内估算，整片 60 秒内。{entry.work==='controlled'?'已有模型可把新建数量调为 0。':''}成片默认含一个版本。</p>}
   {comparisons.length>1&&<div className="qt-compare">
    <p className="qt-fine">相同时长、镜数与版本下的不同制法。三维费用按当前新建模型数估算。</p>
    {comparisons.map(p=><button type="button" key={p.id} aria-pressed={p.id===entry.id} onClick={()=>updatePlan(p.id)}>
      <span>{p.name}</span><strong>{money(p.total as number)}</strong>
    </button>)}
   </div>}
   {error&&<p role="alert"  className="qt-warn">{error}</p>}
   {quote&&<>
    <div className="qt-breakdown">{quote.rows.map(s=><div key={s.id}>
      <span>{serviceTitle(s)}<small>{offerText(s)} × {s.qty}</small></span>
      <strong>{s.priceCents?money(s.priceCents*s.qty):'面议'}</strong>
    </div>)}</div>
    {entry.work==='pitch'&&quote.rows[0]&&<p>{quote.rows[0].scope}</p>}
    {!!quote.missing.length&&<p role="alert" className="qt-warn">伙伴未提供 {quote.missing.map(k=>rate.get(k)?.name).join('、')}。请另行确认或调整数量。</p>}
    <div className="qt-bottom">
     <strong aria-live="polite">{quote.totalCents===null?'有待确认项':(custom?'组合金额 ':'试算合计 ')+money(quote.totalCents)}</strong>
     <button type="button" disabled={!!quote.missing.length||!quote.rows.length} className="qt-apply" onClick={()=>{
      try{if(!quote||quote.missing.length)return;onApply(quote.rows);setExpanded(false);setMessage('')}
      catch(e:any){setMessage(e.message)}
     }}>{button}<ArrowRight size={15}/></button>
    </div>
   </>}
   {message&&<p role="alert" className="qt-warn">{message}</p>}
   {extra}
  </div>}
 </div>
}

export function BundleChooser({list,update,after}:{list:Service[];update:(rows:Service[])=>void;after:()=>void}){
 const selected=new Map(list.map(row=>[row.id,row]));
 return <Assemble title="按组合选服务 · AI 影片、可控三维、晚会及投标" mode="profile" choices={packages} button="加入我的服务" services={standards.map(s=>selected.get(s.id)??s)}
  onApply={rows=>{
   const added=rows.filter(s=>!selected.has(s.id)).map(({qty,...s})=>s);
   if(list.length+added.length>300)throw Error('最多发布 300 项服务，请先移除不用的服务。');
   update([...added,...list]);after()
  }}/>
}

export function BundlePicker({services,basket,setBasket}:{services:Service[];basket:Record<string,number>;setBasket:(rows:Record<string,number>)=>void}){
 const ids=new Set(services.map(s=>s.id));
 const choices=packages.filter(p=>p.id==='tvc'?pitchIds.some(id=>ids.has(id)):p.items.filter(id=>id!=='ai_asset').every(id=>ids.has(id)));
 const picked=Object.values(basket).some(q=>q>0);
 return <Assemble title="按制作方式与工作量选购" mode="buyer" services={services} choices={choices} button={picked?'替换已选服务':'按此组合选择'}
  onApply={rows=>{
   if(picked&&!window.confirm('用此组合替换已经勾选的服务与数量？'))throw Error('已保留原选择。');
   setBasket(Object.fromEntries(rows.map(r=>[r.id,r.qty])))
  }}/>
}

export function QuoteWorksheet({lines,setLines}:{lines:QuoteRow[];setLines:(rows:QuoteRow[])=>void}){
 return <Assemble title="组合试算 · AI、晚会与创意投标" mode="crm" choices={packages} button="加入报价明细" services={standards}
   onApply={rows=>{
    const keep=lines.filter(x=>x.service.trim()||x.unitPriceCents);
    if(keep.length+rows.length>50)throw Error('加入后超过 50 行。请先合并重复项目。');
    if(keep.some(x=>rows.some(row=>x.service.trim()===row.name))&&!window.confirm('明细内已有同名项目，仍要追加这些报价行吗？'))throw Error('保留原报价。');
    setLines([...keep,...rows.map(row=>({service:row.name,quantity:row.qty,unit:row.unit,unitPriceCents:row.priceCents}))])
   }}/>
}

export function QuoteTools({value,apply}:{value:Service;apply:(row:Service)=>void}){
 const [calc,setCalc]=useState({hours:'',hourly:'150',compute:'0',other:'0',margin:'20'});
 const [open,setOpen]=useState(false);
 const base=value.parentId||value.id;
 if(!base.startsWith('ai_')&&!base.startsWith('gala_')&&!base.startsWith('pitch_'))return null;
 let result:{costCents:number;priceCents:number}|undefined,err='';
 try{
  const inputs=Object.values(calc);
  if(inputs.some(x=>!/^\d{1,8}(\.\d{1,2})?$/.test(x)))throw Error('请输入预计工时，可填 0，各项最多两位小数。');
  result=unitEstimate({hours:+calc.hours,hourly:+calc.hourly,compute:+calc.compute,other:+calc.other,margin:+calc.margin})
 }catch(e:any){err=e.message}
 const field=(k:keyof typeof calc,name:string)=><label className="qt-number"><span>{name}</span><input inputMode="decimal" type="text" value={calc[k]} maxLength={11} placeholder="0" onFocus={e=>e.currentTarget.select()} onKeyDown={e=>{if(e.key==='Enter')e.preventDefault()}} onChange={e=>setCalc({...calc,[k]:e.currentTarget.value})}/></label>;
 return <div className="qt-cost">
  <button type="button" className="qt-show" aria-expanded={open} onClick={()=>setOpen(!open)}><Calculator size={15}/>按成本试算每{value.unit}报价<ChevronDown size={15}/></button>
  {open&&<div className="qt-board">
   <p>每{value.unit}单独核算。只写回你的单价，成本明细不保存、不外发。</p>
   <div className="qt-fields">
    {field('hours','投入工时')}{field('hourly','每小时成本（元）')}
    {field('compute',base.startsWith('ai_')?'算力与模型（元）':'设备与执行（元）')}{field('other','其他成本（元）')}{field('margin','目标毛利率 %')}
   </div>
   <p className="qt-fine">总成本 ÷（1 − 目标毛利率）。默认参数仅作演示，按同一含税或未税方式核算，未自动计税。</p>
   {err?<small role="status">{err}</small>:result&&<div className="qt-bottom">
    <span>成本 {money(result.costCents)}<br/><b>建议 {money(result.priceCents)} / {value.unit}</b></span>
    <button type="button" className="qt-apply" onClick={()=>apply({...value,priceCents:result!.priceCents})}>采用此单价</button>
   </div>}
  </div>}
 </div>
}

export function OrderEstimate({lines}:{lines:Ordered[]}){
 const notes=quoteAdvisory(lines.map(line=>({...line,id:line.parentId||line.id})));
 return notes.length?<div className="qt-advice"><b>发单前核对</b>{notes.map(text=><p key={text}>{text}</p>)}</div>:null
}
