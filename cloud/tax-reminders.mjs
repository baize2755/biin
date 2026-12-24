import {taxTimeline,taxDashboard,taxToday,taxProfile} from '../lib/tax-reminders.mjs';
import {configureTaxProfile,profileKeys,validTaxProfile,validTaxDate,validTaxCalendar} from '../lib/tax-profile.mjs';
import {analyzeTax} from './tax-advice.mjs';

function fail(message,status=400){throw Object.assign(Error(message),{status})}
function fields(obj,allowed){
 if(!obj||typeof obj!=='object'||Array.isArray(obj)||Object.keys(obj).some(k=>!allowed.includes(k)))fail('税务提醒参数无效。');
}
function monthFor(value){
 if(typeof value!=='string'||!/^20\d\d-(0[1-9]|1[012])$/.test(value))fail('请核对所属期。');
 return value;
}
export function createTaxService({store,saveOps,ask,status,now=taxToday}){
 let analyzing=false;
 return async function handle({actor,body,month,authenticate}){
  const canRead=a=>a?.source==='local'&&a.permissions?.includes('finance.read');
  if(!canRead(actor))fail('需要工作台财务查看权限。',403);
  const canConfigure=['finance.write','settings.manage'].every(k=>actor.permissions.includes(k));
  const canAnalyze=canConfigure&&!!actor.isWorkspaceOwner&&status().configured===true;
  const today=now();
  const selected=monthFor(body?.month??month??today.slice(0,7));
  const snapshot=store.snapshot();
  const records=snapshot.records,revision=store.revision();
  const dashboard=(s)=>({...taxDashboard(s.records,{month:selected,today}),revision:store.revision(),canConfigure,canAnalyze});
  if(!body)return dashboard(snapshot);
  if(!canConfigure)fail('需要公司设置和财务写入权限。',403);
  if(body.action==='analyze'){
   fields(body,['action','month']);
   if(!actor.isWorkspaceOwner)fail('仅工作台主账号可发起分析。',403);
   if(!canAnalyze)fail('请先在公司与设置连接豆包或选用已授权的服务。',409);
   if(analyzing)fail('已有税务分析任务，请稍后再试。',429);
   analyzing=true;
   try{
    const result=await analyzeTax(dashboard(snapshot),ask);
    const current=await authenticate();
    if(!canRead(current)||current.id!==actor.id||!current.isWorkspaceOwner||!current.permissions.includes('finance.write')||!current.permissions.includes('settings.manage'))fail('会话已变化，请重新登录。',403);
    if(store.revision()!==revision)fail('账套已更新，请刷新后重新分析。',409);
    return result;
   }finally{analyzing=false}
  }
  if(body.revision!==revision)fail('工作台已更新，请刷新后再操作。',409);
  const settings=records.find(r=>r.kind==='settings');
  if(!settings)fail('请先完善公司资料。',409);
  let profile=taxProfile(records,today);
  const updatesCalendar=Object.hasOwn(body,'calendar');
  if(updatesCalendar&&!validTaxCalendar(body.calendar))fail('请核对日历范围，开启时至少选择一项税务提醒。');
  if(body.action==='calendar'){
   fields(body,['action','calendar','month','revision']);
   if(!updatesCalendar)fail('请选择加入全局日历的税务事项。');
   if(profile.vatType==='unknown')fail('请先完成税务提醒设置。',409);
  }else if(body.action==='configure'){
   fields(body,['action','profile','month','revision','calendar']);
   fields(body.profile,profileKeys);
   if(!profileKeys.every(k=>Object.hasOwn(body.profile,k)))fail('请补全税务提醒设置。');
   profile=configureTaxProfile(profile,body.profile,today);
  }else if(['mark','date'].includes(body.action)){
   const {id,action}=body;
   fields(body,['action','id','month','revision',action==='mark'?'done':'dueDate']);
   if(!taxTimeline(records,today).some(item=>item.id===id))fail('事项已变化，请刷新核对。',409);
   if(action==='mark'){
    if(typeof body.done!=='boolean')fail('请确认登记状态。');
    if(body.done)profile.done[id]=today;
    else delete profile.done[id];
   }else{
    if(body.dueDate==='')delete profile.dates[id];
    else if(validTaxDate(body.dueDate))profile.dates[id]=body.dueDate;
    else fail('请填写有效日期。');
   }
  }else fail('无法识别的税务提醒操作。');
  if(!validTaxProfile(profile))fail('请检查纳税人身份、周期和提醒日期。');
  await saveOps([{action:'save',record:{...settings,taxReminders:profile,...(updatesCalendar?{taxCalendar:body.calendar}:{})}}],revision,'维护税务提醒，不代表实际申报');
  return dashboard(store.snapshot());
 };
}
