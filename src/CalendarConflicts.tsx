import {ChevronDown,ArrowUpRight} from 'lucide-react';
import {CAL_PHASES} from '../lib/calendar.mjs';

type Entry=Record<string,any>;
const phase=(r:Entry)=>r.kind==='task'?(CAL_PHASES as Entry)[r.phase]||'项目制作':r.kind==='personal'?'个人安排':'合作委托';
const display=(r:Entry)=>r.projectName||r.title;
const dateRange=(r:Entry)=>r.start+(r.end!==r.start?' 至 '+r.end:r.fromTime?'　'+r.fromTime+'–'+r.toTime:'');
export function CalendarConflicts({rows,onProject}:{rows:Entry[];onProject?:(id:string)=>void}){
 if(!rows.length)return null;
 const names=[...new Set(rows.map(display))];
 return <details className="ac-overlaps">
  <summary>
   <strong>档期重叠 · {rows.length} 项安排</strong>
   <span><span className="ac-open-hint">查看明细</span><span className="ac-close-hint">收起明细</span> <ChevronDown size={14}/></span>
   <small>{names.slice(0,2).join('、')}{names.length>2?' 等 '+names.length+' 项':''}</small>
  </summary>
  <div className="ac-match-list">
   {rows.map(row=>{
    const details=[row.projectName&&row.title!==row.projectName?row.title:'',row.partner].filter(Boolean).join(' · ');
    return <div key={row.id} className="ac-match">
     <div><em>{phase(row)}</em><b>{display(row)}</b></div>
     {details&&<p>{details}</p>}
     <time>{dateRange(row)}</time>
     {row.projectId&&onProject&&<button type="button" onClick={()=>onProject(row.projectId)}>查看项目排期<ArrowUpRight size={13}/></button>}
    </div>
   })}
  </div>
 </details>
}
