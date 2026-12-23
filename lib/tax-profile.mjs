// A filing reminder is separate from the enterprise-income-tax "small" preference.
export function taxToday(now=Date.now()){
 return new Date(now+8*3600000).toISOString().slice(0,10);
}
export function validTaxDate(value){
 return typeof value==='string'&&/^20\d\d-(0[1-9]|1[012])-(0[1-9]|[12]\d|3[01])$/.test(value)
  &&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
}
const object=value=>value&&typeof value==='object'&&!Array.isArray(value);
export const profileKeys=['vatType','vatCycle','citCycle','pit','stamp','ad','leadDays'];
const eventId=/^(?:vat-(?:general|small)-(?:month|quarter)|input|cit-(?:month|quarter)|pit|stamp|ad-(?:month|quarter)|evidence|annual|yearend)-20\d\d-(?:0[1-9]|1[012])$/;
function validDates(map){
 return object(map)&&Object.keys(map).length<=1200&&Object.entries(map).every(([key,date])=>eventId.test(key)&&validTaxDate(date));
}
function validOptions(p){
 return ['general','small'].includes(p.vatType)&&['month','quarter'].includes(p.vatCycle)
  &&['month','quarter','off'].includes(p.citCycle)&&['pit','stamp','ad'].every(k=>typeof p[k]==='boolean')
  &&Number.isInteger(p.leadDays)&&p.leadDays>=1&&p.leadDays<=30;
}
function validHistory(rows){
 return rows===undefined||Array.isArray(rows)&&rows.length<=1200&&rows.every((r,i)=>
  object(r)&&Object.keys(r).every(k=>k==='before'||profileKeys.includes(k))&&validOptions(r)
  &&typeof r.before==='string'&&validTaxDate(r.before+'-01')&&(!i||rows[i-1].before<r.before));
}
export function validTaxProfile(p){
 return !!(object(p)&&Object.keys(p).every(k=>[...profileKeys,'dates','done','since','history'].includes(k))
  &&(p.since===undefined||validTaxDate(p.since))&&validOptions(p)&&validHistory(p.history)&&validDates(p.dates)&&validDates(p.done));
}
const options=p=>Object.fromEntries(profileKeys.map(k=>[k,p[k]]));
// Keep the rules for closed periods. A second correction this month replaces
// this month's choice, without inserting another interval for the same month.
export function configureTaxProfile(p,values,today=taxToday()){
 const history=[...(p.history||[])],before=today.slice(0,7);
 if(p.vatType!=='unknown'&&profileKeys.some(k=>k!=='leadDays'&&values[k]!==p[k])
    &&(!history.length||history.at(-1).before<before))history.push({...options(p),before});
 return {...p,...options(values),history};
}
export function periodRules(p,month){
 return p.history?.find(row=>month<row.before)||p;
}
export function taxProfileForMonth(records,month,today=taxToday()){
 return options(periodRules(taxProfile(records,today),month));
}
export function taxProfile(records,today=taxToday()){
 const p=records.find(r=>r.kind==='settings')?.taxReminders;
 return validTaxProfile(p)?{...p,dates:{...p.dates},done:{...p.done}}:
  {since:today,vatType:'unknown',vatCycle:'month',citCycle:'quarter',pit:true,stamp:false,ad:false,leadDays:7,dates:{},done:{}};
}
