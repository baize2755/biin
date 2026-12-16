import {lifecycleReminders} from '../lib/project-lifecycle.mjs';
import crypto from 'node:crypto';
import {contractTotals} from '../lib/contracts.mjs';
const dateOK=d=>/^\d{4}-\d{2}-\d{2}$/.test(d||'')&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
export const DEFAULT_RULES={enabled:true,leadDays:[3,1,0],time:'09:00',room:''};
export function validateRules(r){
 if(!r||typeof r.enabled!=='boolean'||!Array.isArray(r.leadDays)||!r.leadDays.length||r.leadDays.length>5||new Set(r.leadDays).size!==r.leadDays.length||r.leadDays.some(d=>!Number.isInteger(d)||d<0||d>90)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time||'')||typeof r.room!=='string'||r.room.length>40)throw Error('提醒设置无效：提前天数0—90天，时间HH:MM，房间最多40字');
 return {enabled:r.enabled,leadDays:[...r.leadDays].sort((a,b)=>b-a),time:r.time,room:r.room};
}
export function businessNodes(records){
 const dated=[],unscheduled=[];
 for(const c of records.filter(r=>r.kind==='contract'&&!['草稿','待签署','已完结','已终止'].includes(r.status))){
  const totals=contractTotals(c,records);let cumulative=0;
  for(const [i,m] of (c.milestones||[]).entries()){
   const payment=/款|支付|收款|付款/.test(m.name||'')&&Number(m.amount)>0;
   if(payment)cumulative+=Math.round(Number(m.amount)*100);
   if(m.done||(payment&&totals.paid>=cumulative)||(/开票|发票/.test(m.name||'')&&totals.unbilled<=0))continue;
   const amount=payment?Math.max(0,Math.min(Math.round(Number(m.amount)*100),cumulative-totals.paid))/100:Number(m.amount||0);
   const n={key:'contract:'+c.id+':'+(m.id||i),recordId:c.id,type:payment?'payment':'milestone',title:c.name+' · '+m.name,dueDate:m.dueDate||'',note:[c.role==='乙方'?'我方为乙方':'我方为甲方',amount?'节点金额 ¥'+amount.toFixed(2):'',m.condition||''].filter(Boolean).join('；')};
   (dateOK(n.dueDate)?dated:unscheduled).push(n);
  }
 }
 for(const r of records.filter(r=>r.kind==='workReminder'&&!r.done)){
  const n={key:'custom:'+r.id,recordId:r.id,type:r.category||'custom',title:r.title,dueDate:r.dueDate,note:r.note||''};
  (dateOK(n.dueDate)?dated:unscheduled).push(n);
 }
 const lifecycle=lifecycleReminders(records);return {dated:dated.concat(lifecycle.dated),unscheduled:unscheduled.concat(lifecycle.unscheduled)};
}
export function reminderSnapshot(records,rules=DEFAULT_RULES,ts=Math.floor(Date.now()/1000)){
 rules=validateRules(rules);const {dated,unscheduled}=businessNodes(records),items=[];
 if(rules.enabled)for(const n of dated){
  const deadline=Math.floor(Date.parse(n.dueDate+'T'+rules.time+':00+08:00')/1000);
  const slots=rules.leadDays.map(lead=>({lead,at:deadline-lead*86400}));
  // One catch-up reminder for a missed deadline, rather than replaying every lead day.
  const missed=slots.filter(x=>x.at<ts);
  const selected=slots.filter(x=>x.at>=ts);
  if(missed.length)selected.push(missed.sort((a,b)=>b.at-a.at)[0]);
  for(const {lead,at} of selected)items.push({key:n.key+':lead:'+lead,title:('🧾 '+n.title+' · '+(lead?'提前'+lead+'天':'到期提醒')).slice(0,300),due_at:at,room:rules.room,note:[n.note,'账本到期日：'+n.dueDate,'请在片场账本查看并处理。'].join('\n').slice(0,7800)});
 }
 const id=crypto.createHash('sha256').update(JSON.stringify(items)).digest('hex');
 return {schema:1,complete:true,count:items.length,snapshot:id,generated_at:ts,items,unscheduled};
}
