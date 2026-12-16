// Only the values selected by the owner; amounts in fen. No record identifiers.
import {calculate,cents} from './ledger.mjs';
import {categoryName} from './categories.mjs';
export const textFields=Object.freeze({category:'项目类别',customer:'客户名称'});
export const moneyFields=Object.freeze({
 contract:'项目合同额（含税）',budget:'制作预算',revenue:'已确认收入',
 cost:'制作投入',profit:'项目毛利',cash:'银行净收支',ar:'应收余额'
});
export const detailsKeys=Object.freeze([...Object.keys(textFields),...Object.keys(moneyFields)]);
export const financialMonth=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,7);
export function disclosureValues(records,id,keys,month=financialMonth()){
 const p=records.find(r=>r.kind==='project'&&r.id===id);
 if(!p)return {};
 const selected=detailsKeys.filter(k=>keys.includes(k));
 const out={};
 if(selected.includes('category'))out.category=categoryName(p.categoryId);
 if(selected.includes('customer')){
   const customer=records.find(r=>r.kind==='contact'&&r.id===p.contactId);
   if(customer?.name)out.customer=customer.name;
 }
 if(selected.includes('contract')&&p.contract!==''&&p.contract!=null)out.contract=cents(p.contract);
 if(selected.includes('budget')&&p.budget!==''&&p.budget!=null)out.budget=cents(p.budget);
 if(selected.some(k=>['revenue','cost','profit','cash','ar'].includes(k))){
  const stats=calculate(records,month).projects.find(r=>r.id===id);
  for(const key of ['revenue','cost','profit','cash','ar'])if(stats&&selected.includes(key)&&Number.isSafeInteger(stats[key]))out[key]=stats[key]||0;
 }
 if(selected.some(k=>Object.hasOwn(moneyFields,k)&&Object.hasOwn(out,k)))out.month=month;
 return out;
}
