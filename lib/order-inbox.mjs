import {canSubmitSheet} from './partner-budget.mjs';

// One decision per order across the sidebar, workspace and collaboration desk.
// Optional actions (withdraw, change, cancel) never create a reminder by themselves.
export function availableActions(o, code){
 if(!o||!code||o.from===o.to||!(o.from===code||o.to===code))return [];
 const receiving=o.to===code;
 if(o.status==='invited'){
  if(receiving)return o.quote?['withdrawQuote']:['accept','quote','decline'];
  return o.quote?['acceptQuote','rejectQuote','cancel']:['cancel'];
 }
 if(['accepted','revision','delivered'].includes(o.status)){
  if(o.change)return o.change.by===(receiving?o.from:o.to)?['acceptChange','rejectChange']:[];
  if(!receiving&&o.pendingCost&&canSubmitSheet(o))return ['costApprove','costReject','propose'];
  if(o.status==='delivered')return receiving?['propose']:['approve','revise','propose'];
  return receiving?['deliver','propose']:['propose'];
 }
 if(!receiving&&o.status==='approved')return ['pay'];
 if(receiving&&o.status==='paid')return ['receipt'];
 return [];
}

const primary={
 accept:'处理委托',acceptQuote:'确认报价',acceptChange:'确认变更',costApprove:'核对制作成本',
 deliver:'提交成果',approve:'验收成果',pay:'登记付款',receipt:'核实到账'
};
export function pendingLabel(o,code){
 const action=availableActions(o,code)[0];
 return action==='deliver'&&o.status==='revision'?'修改交付':primary[action]||'';
}
export const pending=(o,code)=>!!pendingLabel(o,code);
export function uniqueOrders(rows){
 const latest=new Map();
 for(const o of rows||[]){
  if(!o?.id)continue;
  const old=latest.get(o.id);
  if(!old||(o.version??0)>=(old.version??0))latest.set(o.id,o);
 }
 return [...latest.values()];
}
export function pendingOrders(data){
 if(!data?.connected||data.stale||data.revoked||!data.me?.code)return [];
 return uniqueOrders(data.orders).filter(o=>pending(o,data.me.code));
}
export function compareInbox(a,b){
 return Number(b.type==='协作')-Number(a.type==='协作')||(a.day||'9999').localeCompare(b.day||'9999');
}
