// Shared by the send preview and the signing service. Never serialize a local record.
const stages=['制作中','已完工','已归档'];
export const productionPhases=Object.freeze({
  creative:'创意',preproduction:'筹备',shoot:'拍摄',edit:'剪辑',finish:'后期',delivery:'交付'
});
export const milestoneLabels=Object.freeze({
  shootStart:'开拍',shootEnd:'杀青',editLock:'定剪',plannedDelivery:'计划交付',actualDelivery:'实际交付',acceptedAt:'验收'
});
function day(v){
  return typeof v==='string'&&/^20\d\d-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v?v:'';
}
export function publicTimeline(records,id){
  const project=records.find(p=>p.kind==='project'&&p.id===id);
  if(!project)return null;
  const plan=records.find(p=>p.kind==='projectPlan'&&p.projectId===id);
  const milestones={};
  for(const key of Object.keys(milestoneLabels)){
    const date=day(plan?.anchors?.[key]);
    if(date)milestones[key]=date;
  }
  // Only typed production windows. Custom tasks and contractual nodes may be financial.
  const tasks=(plan?.tasks||[]).filter(t=>!t.archived&&typeof t.phase==='string'&&Object.hasOwn(productionPhases,t.phase))
    .map(t=>({phase:t.phase,start:day(t.startDate),end:day(t.endDate)||day(t.startDate),done:t.done===true,...(t.done===true&&day(t.actualDate)?{actual:t.actualDate}:{})}))
    .sort((a,b)=>(a.start||'9999').localeCompare(b.start||'9999'));
  const shoots=tasks.filter(t=>t.phase==='shoot');
  const shootStart=shoots.find(t=>t.start)?.start;
  const shootEnd=shoots.map(t=>t.end).filter(Boolean).sort().at(-1);
  const delivery=tasks.filter(t=>t.phase==='delivery').map(t=>t.end).filter(Boolean).sort().at(-1);
  if(shootStart)milestones.shootStart??=shootStart;
  if(shootEnd)milestones.shootEnd??=shootEnd;
  if(delivery)milestones.plannedDelivery??=delivery;
  return {stage:stages.includes(project.status)?project.status:'制作中',milestones,tasks};
}
export function canSync(status){
  return ['invited','accepted','revision','delivered','approved','paid'].includes(status);
}
export function localShare(url){
  return /^http:\/\/127\.0\.0\.1:[0-9]{2,5}\/ledger\/share\/d\/[A-Za-z0-9_-]{43}$/.test(url);
}
