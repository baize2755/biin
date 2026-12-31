import {addMonth,monthEnd} from './ledger.mjs';
import {referenceDeadline} from './tax-preparation.mjs';
import {taxEvidence} from './tax-evidence.mjs';
import {taxToday,taxProfile,taxProfileForMonth,periodRules,taxCalendar} from './tax-profile.mjs';
export {taxToday,taxProfile,taxProfileForMonth};

// Service, browser and clients share one set of relative dates, in China standard time.
// A fallback is only a planning date. No inference from missing local receipts.
export function taxTimeline(records,today=taxToday()){
 const p=taxProfile(records,today),current=today.slice(0,7);
 if(p.vatType==='unknown')return [];
 const start=records.find(r=>r.kind==='settings')?.startDate?.slice(0,7)||'2000-01';
 const items=[],calendar=taxCalendar(records);
 function add(key,month,period,title,date,source,detail){
  const id=key+'-'+month,manual=p.dates[id],dueDate=manual||date;
  const days=Math.round((Date.parse(dueDate)-Date.parse(today))/86400000),done=!!p.done[id];
  if(!manual&&!done&&((days< -31&&(!p.since||dueDate<p.since))||days>395))return;
  if(!dueDate.startsWith('20'))return;
  const calendarSelected=calendar.enabled&&calendar.kinds.includes(key.split('-')[0]);
  items.push({id,title,period,dueDate,calendarSelected,source:manual?(source==='内部催票节点'?'内部催票节点（手填）':'主管机关核定（手填）'):source,detail,days,done,
   status:done?'done':days<0?'overdue':days===0?'today':days<=p.leadDays?'soon':'later'});
 }
 const months=new Set(Array.from({length:17},(_,i)=>addMonth(current,i-3)));
 // Keep unconfirmed obligations since activation; no year of backlogged alerts for a new account.
 if(p.since)for(let m=addMonth(p.since.slice(0,7),-1);m<current;m=addMonth(m,1))months.add(m);
 // A changed due date or completed item must survive the usual rolling window.
 for(const id of [...Object.keys(p.dates),...Object.keys(p.done)])months.add(id.slice(-7));
 const active=p;
 for(const m of months){
  const p=periodRules(active,m);
  if(m<start||!m.startsWith('20'))continue;
  const n=Number(m.slice(-2)),y=Number(m.slice(0,4));
  const quarter=n%3===0,period=y+' 年第 '+Math.ceil(n/3)+' 季度';
  const notified=referenceDeadline(m),fallback=addMonth(m,1)+'-15';
  const due=notified||fallback;
  const file=(key,cycle,title,detail)=>{
   if(cycle==='off'||cycle==='quarter'&&!quarter)return;
   add(key,m,cycle==='quarter'?period:m,title,due,notified?'税务总局 2026':'预计日期 · 待核实',
    detail+(notified?' 按全国统一期限提醒，另有通知以当地为准。':' 暂按次月 15 日安排，未核实节假日和当地调整。请按电子税务局实际期限修改。'));
  };
  file('vat-'+p.vatType+'-'+p.vatCycle,p.vatCycle,'增值税及附加税费申报缴款',
   p.vatType==='general'?'核对销项、抵扣用途确认、进项转出、留抵及附加减免。':'核对简易计税销售额、专票和适用减免。小规模不按进项抵扣。');
  file('cit-'+p.citCycle,p.citCycle,'企业所得税预缴','按核定周期核对累计实际利润额、以前年度亏损、优惠资格和已预缴额。');
  if(p.pit)file('pit','month','个人所得税扣缴申报','按实际支付月核对工资、劳务报酬及已扣税款，核对申报和缴款回执。');
  if(p.stamp)file('stamp','quarter','印花税申报（按季）','按核定税目核对应税合同及计税依据。按次或按年计征的税目另行办理。');
  if(p.ad)file('ad-'+p.vatCycle,p.vatCycle,'文化事业建设费','仅限适用的广告服务等业务。单纯制片不自动认定为广告发布，核对可扣除价款凭证。');
  if(p.vatType==='general'&&(p.vatCycle==='month'||quarter))
   add('input',m,p.vatCycle==='quarter'?period:m,'进项票催收与用途确认',monthEnd(m),'内部催票节点',
    '尽早向实际供应商收票，核对用途、可抵扣资格和所属期。月底是内部检查日，迟到票据需核实可抵扣期间，并非自动失效。');
  if(n===12)add('yearend',m,y+' 年','年末成本凭证盘点',y+'-12-20','内部催票节点',
   '按已发生交易核对合同、交付、付款和税前扣除凭证。盘点日不等于税前扣除截止日。');
 }
 {
  const years=new Set([Number(current.slice(0,4))-1,Number(current.slice(0,4))]);
  if(p.since)for(let y=Number(p.since.slice(0,4))-1;y<Number(current.slice(0,4));y++)years.add(y);
  for(const id of [...Object.keys(p.dates),...Object.keys(p.done)])years.add(Number(id.slice(-7,-3)));
  for(const year of years){
   const m=year+'-12';
   if(m<start||year>=2099||periodRules(p,m).citCycle==='off')continue;
   add('annual',m,year+' 年度','企业所得税汇算清缴',(year+1)+'-05-31','年度汇算参考',
    '按公历年度终了后五个月内安排，注意当地顺延及特殊情形。核对纳税调整、优惠、预缴额与汇算回执。');
   add('evidence',m,year+' 年度','汇算前复核成本凭证',(year+1)+'-04-30','内部催票节点',
    '向实际交易对方补取或换取合规凭证。汇算期结束前仍缺凭证的项目，核实替代证据、纳税调增及后续追补条件。');
  }
 }
 return items.sort((a,b)=>Number(a.done)-Number(b.done)||a.days-b.days||a.id.localeCompare(b.id));
}
// Authenticated finance view only. Public screens and availability never use this projection.
export function withPrivateTaxRows(events,records,today=taxToday()){
 const rows=events.filter(e=>e.kind!=='tax');
 for(const item of taxTimeline(records,today))if(item.calendarSelected)rows.push({
  id:'tax:'+item.id,kind:'tax',ref:item.id,title:item.title,start:item.dueDate,end:item.dueDate,
  detail:item.period+' · '+item.source,note:item.detail,done:item.done,busy:false,editable:false
 });
 return rows.sort((a,b)=>(a.start||'9999').localeCompare(b.start||'9999'));
}

export function taxTodoItems(events){
 return events.filter(e=>e.calendarSelected&&!e.done&&['overdue','today','soon'].includes(e.status)).map(e=>({
  id:'tax:'+e.id,kind:'tax',target:e.id,title:e.title,day:e.dueDate,date:e.dueDate,status:e.status,
  detail:e.period+' · '+e.source+(e.days<0?' · 待核实':'')
 }));
}
export function taxTips(p,e){
 const tips=[];
 if(p.vatType==='unknown')tips.push('先按电子税务局的税费种认定设置增值税身份和申报周期。');
 if(e.missingCount)tips.push('按真实业务向供应商催收，核对合同、验收和付款凭据。符合条件的其他扣除凭证无需重复索票。');
 if(p.vatType==='general')tips.push(e.pendingCount?'先核对已取得的待确认进项。核实用途、转出和留抵后，再比较本期资金占用。':'未到票不估进项税额。跨期取得时按实际可抵扣期间核实。');
 if(p.vatType==='small')tips.push('按月或季汇总实际销售额，分别核对专票、普通发票及未开票收入，复核适用的减免政策。');
 if(p.citCycle!=='off')tips.push('汇算前核对实际发生的成本和扣除凭证。缺票金额不能直接当作补税额，所得税优惠资格须另行核实。');
 return tips;
}
/** @param {any[]} records
 * @param {{month?:string,today?:string,calc?:object}} [options]
 */
export function taxDashboard(records,{today=taxToday(),month=today.slice(0,7),calc=undefined}={}){
 const profile=taxProfile(records,today),events=taxTimeline(records,today);
 const periodProfile=taxProfileForMonth(records,month,today);
 const {vatType,vatCycle}=periodProfile;
 let vatSince;
 for(const previous of profile.history||[]){
  if(previous.before>month)break;
  if(previous.vatType!==vatType||previous.vatCycle!==vatCycle)vatSince=previous.before;
 }
 const evidence=taxEvidence(records,{month,today,vatCycle,vatType,vatSince,calc});
 return {today,month,profile,periodProfile,calendar:taxCalendar(records),events,evidence,tips:taxTips(periodProfile,evidence)};
}
