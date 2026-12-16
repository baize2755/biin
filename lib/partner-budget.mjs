// Original project budgets and posted costs remain untouched. These amounts are commitments in fen.
const active=new Set(['accepted','delivered','revision','approved','paid','settled']);
export const hasCommitment=o=>!!o&&active.has(o.status);
export const canSubmitSheet=o=>o?.projectView?.allowCost===true&&['accepted','delivered','revision'].includes(o.status)&&!o.change;
export function budgetSnapshot(orders,code){
 const seen=new Set(),index=new Map();
 for(const o of orders||[]){
   if(o.from!==code||!o.projectId||!hasCommitment(o)||seen.has(o.id))continue;
   seen.add(o.id);
   const r=index.get(o.projectId)||{committed:0,extras:0,paid:0,count:0,inside:0};
   r.count++; r.committed+=o.amountCents; r.paid+=o.paidCents||0;
   if(o.approvedCost?.mode==='extra')r.extras+=o.approvedCost.totalCents;
   if(o.approvedCost?.mode==='included')r.inside+=o.approvedCost.totalCents;
   index.set(o.projectId,r);
 }
 return Object.fromEntries(index);
}
export function partnerBudget(p,data){
 const base=Math.round((Number(p?.budget)||0)*100);
 const item=data?.budgets?.[p?.id]||{};
 const {committed=0,extras=0,paid=0,count=0,inside=0}=item;
 return {base:base/100,committed:committed/100,extras:extras/100,paid:paid/100,count,inside:inside/100,total:(base+committed+extras)/100};
}
