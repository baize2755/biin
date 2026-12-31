// Calendar rows and conflict details are for the local studio only.
import {validDate,resolveNode} from './project-lifecycle.mjs';
export const CAL_PHASES=Object.freeze({creative:'创意脚本',preproduction:'前期筹备',shoot:'拍摄',edit:'剪辑',finish:'后期制作',delivery:'交付',custom:'其他制作'});
export const CAL_KINDS=Object.freeze({task:'项目',order:'委托',personal:'个人',follow:'跟进',milestone:'节点',tax:'税务'});
export const calendarToday=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
export const betweenDays=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/86400000);
export function shiftDay(day,n){
 const value=new Date(Date.parse(day)+86400000*n);
 return Number.isFinite(value.getTime())?value.toISOString().slice(0,10):'';
}
export const covers=(e,day)=>e.start<=day&&e.end>=day;
export const spanIntersects=(event,start,end)=>event.start<=end&&event.end>=start;
export function gridDays(day) {
  const first=day.slice(0,7)+'-01',offset=(new Date(first).getUTCDay()+6)%7;
  const grid=Array.from({length:42},(_,n)=>shiftDay(first,n-offset));
  return grid[35].slice(0,7)===first.slice(0,7)?grid:grid.slice(0,35);
}
function item(title,kind,ref,start,end,extra){
 return {id:JSON.stringify([kind,extra.projectId||'',ref]),kind,ref,title,start,end,done:false,busy:true,...extra};
}
export function calendarRows(records=[],orders=[],meCode='',personal=[],includeNotes=true,crm=null){
 const rows=[],projects=new Map(records.filter(p=>p.kind==='project'&&p.status!=='已归档').map(p=>[p.id,p]));
 for(const plan of records.filter(r=>r.kind==='projectPlan')){
   const p=projects.get(plan.projectId);
   if(!p)continue;
   const projectId=plan.projectId,projectName=p.name,active=p.status!=='已完工';
   for(const t of plan.tasks||[]){
     if(t.archived)continue;
     const start=t.startDate||t.endDate||'',end=t.endDate||start,done=!!(t.done||t.actualDate);
     if((start&&!validDate(start))||(end&&!validDate(end))||!start&&!includeNotes)continue;
     rows.push(item(t.title,'task',t.id,start,end,{...(includeNotes&&t.assigneeId?{assigneeId:t.assigneeId}:{}),...(includeNotes&&t.tentative?{tentative:true}:{}),phase:t.phase,projectId,projectName,done,editable:active&&!done,busy:active&&!done&&!!start}));
   }
   if(includeNotes)for(const n of plan.nodes||[]){
     if(n.status==='cancelled')continue;
     const day=resolveNode(n,plan,records).dueDate;
     if(validDate(day))rows.push(item(n.title,'milestone',n.id,day,day,{projectId,projectName,done:n.status==='done',busy:false,editable:false,detail:'商务节点按项目全周期规则计算'}));
   }
 }
 for(const j of orders){
   if(!meCode||!j?.id||j.to!==meCode&&j.from!==meCode||['declined','cancelled'].includes(j.status))continue;
   const incoming=j.to===meCode;
   const start=j.workStart||j.due,end=j.workEnd||start;
   const pending=j.status==='invited',done=['approved','paid','settled'].includes(j.status);
   const busy=incoming&&['accepted','revision','delivered'].includes(j.status);
   if(!validDate(start)||!validDate(end)||end<start||!busy&&!includeNotes)continue;
   const order={orderId:j.id,projectId:j.projectId||'',projectName:projects.get(j.projectId)?.name||j.projectView?.name||j.sharedName||'',incoming,done,
      status:j.status,pending,editable:['accepted','revision','delivered'].includes(j.status)&&!j.change,
      proposed:!!j.change,version:j.version,partner:incoming?j.fromName:j.toName,due:j.due,payDue:j.payDue};
   rows.push(item(j.title,'order',j.id,start,end,{...order,busy}));
   if(includeNotes&&validDate(j.due)&&j.due!==end)rows.push(item('交付 · '+j.title,'milestone','due:'+j.id,j.due,j.due,{...order,editable:false,busy:false,detail:'交期需通过委托变更确认'}));
 }
 for(const e of personal){
   if(!validDate(e.start)||!validDate(e.end))continue;
   rows.push(item(e.title,'personal',e.id,e.start,e.end,{...(includeNotes&&e.assigneeId?{assigneeId:e.assigneeId}:{}),editable:true,done:!!e.done,busy:e.busy!==false&&!e.done,
     fromTime:e.fromTime||'',toTime:e.toTime||'',note:e.note||'',reserve:e.busy!==false}));
 }
 if(includeNotes&&crm){
   for(const [type,list] of [['lead',crm.leads||[]],['opportunity',crm.opportunities||[]]]){
     for(const c of list){
       if(type==='lead'?c.status!=='open':['won','lost'].includes(c.stage))continue;
       const d=c.followUpDate;if(!validDate(d))continue;
       rows.push(item(c.title||c.company||c.person||'客户跟进','follow',c.id,d,d,{id:JSON.stringify(['follow',type,c.id]),source:type,busy:false,editable:c.canEdit!==false,detail:type==='lead'?'线索跟进':'商机跟进'}));
     }
   }
 }
 return rows.sort((a,b)=>a.start.localeCompare(b.start)||(a.fromTime||'').localeCompare(b.fromTime||'')||a.title.localeCompare(b.title,'zh'));
}
export function calendarConflicts(records,orders,meCode,start,end=start,excludeOrderId='',personal=[]){
 if(!validDate(start)||!validDate(end)||end<start)return [];
 return calendarRows(records,orders,meCode,personal,false).filter(e=>e.busy&&(!excludeOrderId||e.orderId!==excludeOrderId)&&spanIntersects(e,start,end));
}
export function calendarBusy(records,orders,meCode,personal=[]){
 const start=calendarToday(),end=shiftDay(start,179);
 const periods=[];
 for(const row of calendarConflicts(records,orders,meCode,start,end,'',personal)){
   const lo=row.start<start?start:row.start,hi=row.end>end?end:row.end;
   const prev=periods.at(-1);
   if(prev&&betweenDays(prev.end,lo)<=1){if(hi>prev.end)prev.end=hi}
   else periods.push({start:lo,end:hi});
 }
 return periods;
}
export function timeOverlap(a,b){
 if(!a.busy||!b.busy||a.id===b.id||!spanIntersects(b,a.start,a.end))return false;
 if(a.fromTime&&b.fromTime&&a.start===a.end&&b.start===b.end)return a.fromTime<b.toTime&&b.fromTime<a.toTime;
 return true;
}
export function shiftProposal(rows,event,start,end,scope='one'){
 const isGroup=scope==='tail'||scope==='all';
 const targets=isGroup?rows.filter(e=>e.kind==='task'&&e.projectId===event.projectId&&e.editable&&e.start&&(scope==='all'||e.start>=event.start)):[event];
 const delta=betweenDays(event.start,start);
 return targets.map(e=>({...e,start:isGroup?shiftDay(e.start,delta):start,end:isGroup?shiftDay(e.end,delta):end}));
}
