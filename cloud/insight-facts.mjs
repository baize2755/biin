// Question text and record labels never go into analysis. Only the numeric facts
// constructed in this file may leave a studio, and only after the owner's opt-in.
import {OWNER} from '../desktop/store.mjs';
import {has,scopedStaff,checkProjectScope} from './agency-authority.mjs';
import {calendarToday,calendarRows,spanIntersects,shiftDay} from '../lib/calendar.mjs';
import {validDate} from '../lib/project-lifecycle.mjs';
import {addMonth,calculate,cents,monthEnd,monthlyFlow,money} from '../lib/ledger.mjs';
import {PAY_IN,PAY_OUT,REFUND_IN,REFUND_OUT} from '../lib/contracts.mjs';
import {taxDashboard} from '../lib/tax-reminders.mjs';
import {fail} from '../network/protocol.mjs';

const label=c=>'¥'+money(c);
const monthRange=m=>({from:m+'-01',to:monthEnd(m),period:m});
const dayRange=d=>({from:d,to:d,period:d});
const two=v=>String(v).padStart(2,'0');
const testDate=date=>{if(!validDate(date))fail('请核对日期。可以问「2027 年 1 月 3 日有没有安排」。');return date};
const restricted=()=>fail('当前账号没有查看这部分数据的权限。',403);
const localAdmin=a=>a.roles?.includes('admin')&&has(a,'accounts.manage')&&has(a,'settings.manage')&&has(a,'finance.read')&&has(a,'procurement.approve')&&!scopedStaff(a);
const isMoney=q=>/收款|回款|收回|没回来|收到|实收|营收|盈利|赚|亏|收入|利润|毛利|应收|应付|未回|没收|付款|付了|实付|账面|流水|开支|花了|支出|现金流|逾期款|尾款/.test(q);
const wantsAnalysis=q=>/为什么|原因|怎么做|怎么办|帮我分析|分析一下|智能分析|建议|优先|应该先|如何改善|怎么优化/.test(q);
function scopeOf(q,prior,page){
  if(/税务|申报|催票|催哪些票|待开票|税负|增值税|纳税|税金|凭证|发票|月结|交税|报税/.test(q))return 'tax';
  if(/分担|共担|垫付|承担|投入|补款|试片费|服务费|预付了/.test(q))return 'pitch';
  if(isMoney(q))return 'money';
  if(/线索|商机|跟进|回访|比稿|提案|中标|未中选|打样|竞标|投标/.test(q))return 'leads';
  if(/有活|有没有活|有工作|有事|排期|安排|有空|有没有空|哪天|空闲|档期|日历|忙吗|开会|日程|什么时候|几点|第二天|后一天|空不空|时间冲突/.test(q))return 'calendar';
  if(/项目|进度|做到哪|延期|卡在哪|还有几单|交付|进展|进度|完工|到哪了/.test(q))return 'projects';
  if(prior?.topic&&/呢|那|昨天|明天|今天|后天|上月|上个月|前一天|第二天|下周|下个月|为什么|分析|建议|再说|另外|比较/.test(q))return prior.topic;
  if(/今天|明天|后天|这周|下周|\d月\d+日/.test(q))return 'calendar';
  if(/怎么样|什么情况|要做什么|待办|怎么了|看一下/.test(q))return ({tax:'tax',project:'projects',projects:'projects',network:'pitch',crm:'leads',reports:'money',entries:'money'})[page]||'calendar';
  return '';
}
export function queryRange(q,today,prior,topic){
  const anchor=prior?.from||today,year=Number(today.slice(0,4));
  if(/第二天|下一天|后一天|前一天|第三天/.test(q))return dayRange(testDate(shiftDay(anchor,q.includes('前')?-1:q.includes('第三')?2:1)));
  const explicit=q.match(/(?:(20\d{2})[年./-])?(\d{1,2})[月./-](\d{1,2})(?:日|号)?/);
  if(explicit){
    let y=Number(explicit[1])||year;
    if(!explicit[1]&&/明年|来年/.test(q))y++;
    if(!explicit[1]&&q.includes('去年'))y--;
    const day=testDate(y+'-'+two(explicit[2])+'-'+two(explicit[3]));
    if(!explicit[1]&&!/(今年|明年|来年|去年)/.test(q)&&Math.abs(+two(explicit[2])-Number(today.slice(5,7)))>=10){
      const second=(y+(day<today?1:-1))+day.slice(4);
      if(validDate(second))return {choices:[day,second].sort((a,b)=>Math.abs(Date.parse(a)-Date.parse(today))-Math.abs(Date.parse(b)-Date.parse(today)))};
    }
    return dayRange(day);
  }
  const weekdays=q.match(/([本这上下]?)周([一二三四五六日天]?)/);
  if(weekdays){
    const start=shiftDay(today,-((new Date(today).getUTCDay()+6)%7)+(weekdays[1]==='上'?-7:weekdays[1]==='下'?7:0));
    if(weekdays[2])return dayRange(shiftDay(start,'一二三四五六日'.indexOf(weekdays[2].replace('天','日'))));
    const end=shiftDay(start,6);return {from:start,to:end,period:start+' 至 '+end};
  }
  for(const [word,n] of [['前天',-2],['昨天',-1],['今天',0],['今日',0],['明天',1],['明日',1],['大后天',3],['后天',2]])
    if(q.includes(word))return dayRange(shiftDay(today,n));
  const specific=q.match(/(?:(20\d{2})年)?(\d{1,2})月/);
  if(specific){
    const m=(specific[1]||year)+'-'+two(specific[2]);testDate(m+'-01');return monthRange(m);
  }
  if(/上个?月|下个?月/.test(q))return monthRange(addMonth(today.slice(0,7),q.includes('上')?-1:1));
  if(/本月|这个?月|当月/.test(q))return monthRange(today.slice(0,7));
  if(/^(那|再|然后|为什么|分析|建议)|呢$/.test(q)&&prior?.from&&prior.topic===topic)
    return {from:prior.from,to:prior.to,period:prior.period};
  return topic==='calendar'?dayRange(today):monthRange(today.slice(0,7));
}

function projectsFor(store,actor,includeTasks=true) {
  if(!has(actor,'project.read'))restricted();
  const rows=store.sqlite.prepare("SELECT id,kind,data FROM ledger_records WHERE owner=? AND kind IN ('project','projectPlan')").all(OWNER);
  const records=rows.map(r=>({...JSON.parse(r.data),kind:r.kind,id:r.id}));
  const visible=records.filter(r=>r.kind==='project'&&canSee(actor,r.id));
  const ids=new Set(visible.map(p=>p.id));
  return {visible,plans:!includeTasks||scopedStaff(actor)&&!has(actor,'project.schedule')?[]:records.filter(r=>r.kind==='projectPlan'&&ids.has(r.projectId))};
}
function canSee(actor,id){try{checkProjectScope(actor,id);return true}catch{return false}}
const items=(rows,format,max=7)=>rows.slice(0,max).map(format);
const projectName=p=>[p.code,p.name].filter(Boolean).join(' · ');
function selectProject(q,visible,ctx,prior){
  if(/全部项目|全工作室|整个公司|所有项目/.test(q))return null;
  const ref=ctx?.projectId||(/这单|该项目|这个项目|它|这笔|这项|呢$|那|还有多少|为什么/.test(q)?prior?.projectId:'');
  const chosen=visible.find(p=>p.id===ref);
  if(ref&&!chosen)fail('当前项目不可用，请重新选择。',404);
  const match=visible.filter(p=>[p.name,p.code].some(n=>n&&String(n).length>1&&q.toLowerCase().includes(String(n).replace(/\s/g,'').toLowerCase())));
  if(match.length===1)return match[0];
  const partial=!match.length&&q.match(/[「《“](.{2,50})[」》”]/)?.[1];
  const candidates=partial?visible.filter(p=>p.name?.includes(partial)):match;
  if(candidates.length===1)return candidates[0];
  if(candidates.length>1||partial||!chosen&&/这单|这笔|这个项目|该项目|这家项目/.test(q))
    return {choices:(candidates.length?candidates:visible).slice(0,12)};
  return chosen;
}
const monthHint=q=>/今天|明天|昨天|后天|本周|这周|下周|上周|月|号|日/.test(q);
const link=(page,label,id='')=>({page,label,id});
const stampDate=(m,d)=>d?.startsWith(m);
// Presentation stays on the authenticated workspace. The model receives only safeStats,
// never a label, a date card, a customer's name, or text supplied with a question.
const card=(kind,label,value,detail='',tone='ink')=>({kind,label,value:String(value),detail,tone});
const countCard=(name,n,detail='',warn=false)=>card('count',name,n+' 项',detail,warn&&n?'attention':'ink');
const amountCard=(name,n,detail='')=>card('amount',name,Number.isSafeInteger(n)?label(n):'待核对',detail,n<0?'attention':'ink');
const dateCard=(name,date,detail='',warn=false)=>{
  const value=validDate(date)?Number(date.slice(5,7))+'月'+Number(date.slice(8))+'日 · 周'+'日一二三四五六'[new Date(date).getUTCDay()]:date||'未排期';
  return card('date',name,value,[validDate(date)?date.slice(0,4)+'年':'',detail].filter(Boolean).join(' · '),warn?'attention':'ink');
};
const stageNames={brief:'需求沟通',proposal:'准备方案',waiting:'待反馈',submitted:'已提交',paused:'暂停',won:'已中选',lost:'未中选'};
const safeStats=(topic,values)=>({主题:topic,...Object.fromEntries(Object.entries(values).filter(([,v])=>Number.isFinite(v)))});

export async function answerFacts({text,actor,context={},prior={},store,calendar,readPitch,today=calendarToday()}){
 const q=text.normalize('NFKC').replace(/\s/g,'');
 if(!q||q.length>600)fail('请用 600 字以内描述想了解的情况。');
 if(!actor?.id||actor.source!=='local')restricted();
 const topic=scopeOf(q,prior,context.page);
 const range=queryRange(q,today,prior,topic);
 const result={topic,cards:[],scope:'工作室',summary:'',lines:[],notice:'',sources:[],prompts:[],choices:[],analyze:wantsAnalysis(q),
   context:{topic},asOf:new Date().toISOString()};
 if(!topic||/请?帮我(发送|付款|发出|邀请|删除|提交|转账|代付|入账|修改)|替我(申报|支付|开票)/.test(q)){
   return {...result,summary:'我可以核对经营记录，不会替你改动账目或发出邀请。',prompts:['明天我有活吗？','项目进度怎么样？','本月回款多少？','这周要跟进哪些线索？']};
 }
 if(range.choices)return {...result,summary:'跨年了，你说的是哪一天？',choices:range.choices.map(day=>({label:day,text:day+' '+q.replace(/\d{1,2}月\d{1,2}(日|号)?/,'')}))};
 const {from,to,period}=range,month=to.slice(0,7);
 result.context={topic,from,to,period};result.period=period;
 const full=localAdmin(actor)&&has(actor,'project.read');
 if(topic==='pitch'){
   if(!full||!has(actor,'finance.write')||!has(actor,'sales.approve')||!has(actor,'sales.read'))restricted();
   let ref=context.pitch||prior.pitch;
   if(!ref&&context.leadId){
     const found=await readPitch({kind:'list',audience:'local',leadId:context.leadId});
     if(found.items?.length)ref={id:found.items[0].id,audience:'local'};
   }
   if(!ref?.id||!['local','network'].includes(ref.audience))
    return {...result,summary:'请打开一条线索的「前期投入与协作」，再问我的承担额或垫付款。',sources:[link('crm','线索池'),link('network','协作线索')]};
   const {item:p}=await readPitch({kind:'detail',id:ref.id,audience:ref.audience});
   const a=p.mine;
   result.context.pitch={id:p.id,audience:ref.audience};
   result.scope=p.title;
   result.period=p.updated.slice(0,10);
   result.summary=p.partner?'我方承担 '+label(a.share)+'，已垫付 '+label(a.paid)+'。':p.todo||'仅显示我方承接的服务。';
   if(p.partner){
    result.cards=[amountCard('我方承担',a.share,'已确认共担额'),amountCard('我方已垫付',a.paid),
      amountCard(a.due<0?'待收回垫款':'尚待承担',Math.abs(a.due))];
    result.lines.push('共担已确认 '+label(p.spent)+' · 已承诺 '+label(p.reserved)+' · 本轮可用 '+label(p.remaining),
      '工时估值 '+label(p.estimated)+'，未计入现金共担。','补款已付 '+label(a.sent)+' · 已收到 '+label(a.received)+'。'+
      (a.due<0?'垫款差额 '+label(-a.due):'待承担 '+label(a.due))+'，以实际收付为准。');
    result.lines.push(...p.display.headings.map(t=>t.title+' · '+t.text.split('\n')[0]));
    result.stats=safeStats('前期投入（分）',{已确认:p.spent,已承诺:p.reserved,我方承担:a.share,已垫付:a.paid,本轮可用:p.remaining});
   }
   if(a?.service)result.cards.push(amountCard('我方服务应收',a.service,'服务单列，已收 '+label(a.collected)));
   if(a?.service)result.lines.push('我方服务应收 '+label(a.service)+'，已收 '+label(a.collected)+'。服务款单列，没有抵扣份额。');
   result.notice='协作核对记录，不代表已记账。';
   result.sources=[link(ref.audience==='network'?'network':'crm','查看线索协作',p.id)];
   result.prompts=['我方垫付了多少？','我方服务费多少？'];
   return result;
 }
 if(topic==='leads'){
   if(scopedStaff(actor)||!has(actor,'sales.read'))restricted();
   const all=has(actor,'sales.approve');
   const leads=store.sqlite.prepare("SELECT id,json_extract(data,'$.title') AS title,json_extract(data,'$.owner') AS owner,json_extract(data,'$.followUpDate') AS due,json_extract(data,'$.phase') AS phase,json_extract(data,'$.next') AS next FROM agency_crm_leads WHERE json_extract(data,'$.status')='open' AND (? OR created_by=?) ORDER BY COALESCE(NULLIF(due,''),'9999'),id").all(Number(all),actor.id);
   const opps=store.sqlite.prepare("SELECT id,stage AS phase,json_extract(data,'$.title') AS title,json_extract(data,'$.owner') AS owner,json_extract(data,'$.followUpDate') AS due FROM agency_crm_opportunities WHERE (? OR created_by=?) ORDER BY COALESCE(NULLIF(due,''),'9999'),id").all(Number(all),actor.id);
   const follow=/跟进|回访|先联系|先找/.test(q),specific=monthHint(q);
   const includeOpp=/商机|跟进|回访|中选率/.test(q);
   const group=[...(/商机/.test(q)&&!q.includes('线索')?[]:leads),...(includeOpp?opps:[])];
   const stage=/未中选|落选|没中标|流失/.test(q)?'lost':/中标|中选了/.test(q)?'won':/提交/.test(q)?'submitted':/待反馈/.test(q)?'waiting':'';
   const rows=group.filter(r=>(!stage||r.phase===stage)&&(!follow||!['lost','won','paused'].includes(r.phase))&&
     (specific?r.due&&r.due>=from&&r.due<=to:!follow||r.due&&r.due<=today))
     .sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999'));
   const won=opps.filter(o=>o.phase==='won').length,lost=opps.filter(o=>o.phase==='lost').length;
   result.scope=all?'获准查看的商务记录':'本人商务记录';
   result.period=specific?period:'截至 '+today;
   result.summary=/中选率/.test(q)?'已决商机 '+(won+lost)+' 个，中选 '+won+' 个。'+(won+lost?'累计中选率 '+(won*100/(won+lost)).toFixed(1)+'%。':'样本不足。'):
     (specific?period+' 按跟进日期':follow?'截至今天需跟进':'当前符合条件')+'共 '+rows.length+' 条。';
   if(/中选率/.test(q)){
     result.cards=[card('count','累计中选率',won+lost?(won*100/(won+lost)).toFixed(1)+'%':'样本不足','已决商机 '+(won+lost)+' 个'),
       countCard('中选',won),countCard('未中选',lost)];
   }else{
     const next=rows.find(r=>r.due&&!['lost','won','paused'].includes(r.phase));
     result.cards=[countCard(follow?'需要跟进':'符合条件',rows.length,result.period)];
     if(next)result.cards.push(dateCard(next.due<today?'已过跟进日':'最早跟进',next.due,[next.title,next.owner].filter(Boolean).join(' · '),next.due<today));
     result.cards.push(countCard('待反馈',rows.filter(r=>r.phase==='waiting').length));
   }
   result.lines=items(rows,r=>[r.due||'未排期',r.title,stageNames[r.phase||'brief']||r.phase,r.next,r.owner].filter(Boolean).join(' · '));
   result.sources=[link('crm','线索池')];result.prompts=['这周要回访谁？','优先跟进哪些线索？','商机中选率？'];
   result.stats=safeStats('商务跟进',{范围内:rows.length,逾期:rows.filter(x=>x.due&&x.due<today).length,当日到期:rows.filter(x=>x.due===today).length,已提交:rows.filter(x=>x.phase==='submitted').length,待反馈:rows.filter(x=>x.phase==='waiting').length});
   return result;
 }
 if(['tax','money'].includes(topic)&&(!has(actor,'finance.read')||scopedStaff(actor)))restricted();
 if(topic==='tax'){
    const records=store.snapshot().records;
    const {profile,events,evidence}=taxDashboard(records,{today,month});
    if(profile.vatType==='unknown')return {...result,summary:'尚未设置纳税人身份，无法据此判断申报安排。',sources:[link('tax','提醒设置')]};
    const active=events.filter(e=>e.dueDate>=from&&e.dueDate<=to);
    const pending=active.filter(e=>!e.done),overdue=events.filter(e=>!e.done&&e.days<0&&e.dueDate<=to);
    result.summary=period+' 期限内有 '+pending.length+' 项待核对，已登记 '+(active.length-pending.length)+' 项。';
    result.cards=[countCard('期限内待核对',pending.length,period),countCard('已过参考日',overdue.length,'含以前期间',true),
        card('count','凭证待补',evidence.missingCount+' 笔',month)];
    if(pending.length)result.cards.push(dateCard('优先核对',pending[0].dueDate,pending[0].title+' · '+pending[0].source,pending[0].days<0));
    result.lines=items(pending,e=>e.dueDate+' · '+e.title+' · '+(e.days<0?'已过期，':'')+e.source,5);
    if(overdue.length)result.lines.unshift('截至 '+(today<to?today:to)+' 仍有 '+overdue.length+' 项已过参考日期（含以前期间）。');
    result.lines.push(month+' 凭证待补 '+evidence.missingCount+' 笔，待核对进项 '+evidence.pendingCount+' 笔。');
    result.notice='以税务提醒记录为准，登记完成不能代替申报回执。请向主管机关或专业人员核实。';
    result.sources=[link('tax','税务与月结',pending[0]?.id)];result.prompts=['本月要催哪些票？','下月有哪些申报提醒？'];
    result.stats=safeStats('税务提醒核对',{期限内待核对:pending.length,含历史逾期:overdue.length,缺凭证:evidence.missingCount,待核对进项:evidence.pendingCount});
    return result;
 }
 if(topic==='money'&&!has(actor,'project.read')){
   if(context.projectId||prior.projectId||/这单|项目|这笔|「/.test(q))restricted();
   return financial({store,result,range,q,month,visible:[],today});
 }
 const {visible,plans}=projectsFor(store,actor);
 const selected=selectProject(q,visible,context,prior);
 if(selected?.choices)return {...result,summary:'请选要核对的项目。',choices:selected.choices.map(p=>({label:projectName(p),projectId:p.id,text:q.replace(/[「《“].+[」》”]/,'这个项目')}))};
 const projectId=selected?.id;
 if(projectId){result.context.projectId=projectId;result.scope=projectName(selected)}
 if(topic==='calendar'){
   const details=full?await calendar():{events:calendarRows([...visible,...plans]).filter(e=>e.kind==='task'),warning:'当前权限只覆盖获准项目的节点，未核对私人日程和委托。'};
   const rows=details.events.filter(e=>e.start&&spanIntersects(e,from,to)&&(!projectId||e.projectId===projectId)&&
      (!e.projectId||canSee(actor,e.projectId))&&(!e.done||to<today||q.includes('已完成')));
   const mine=e=>e.assigneeId===actor.id;
   const assigned=rows.filter(e=>e.busy&&mine(e)&&!e.tentative);
   const holds=rows.filter(e=>e.busy&&mine(e)&&e.tentative);
   const work=rows.filter(e=>e.busy&&!mine(e)),notes=rows.filter(e=>!e.busy);
   result.summary=(assigned.length?period+'，你有 '+assigned.length+' 项已确认安排。':period+' 没查到明确指派给你的已确认安排。')+
     (holds.length?'另有 '+holds.length+' 项暂占。':'')+(work.length?'工作室另有 '+work.length+' 项安排。':'')+(notes.length?'还有 '+notes.length+' 项提醒或已完成记录。':'');
   const first=[...assigned,...holds,...work,...notes][0];
   const slot=first?[first.busy?(mine(first)?'本人':first.assigneeId?'其他成员':first.kind==='order'?'工作室委托':'未指定负责人'):'提醒',
        first.tentative?'暂占':'',first.start===first.end?[first.fromTime,first.toTime].filter(Boolean).join('–')||'全天':first.start+' 至 '+first.end,
        first.projectName,first.title].filter(Boolean).join(' · '):'未查到记录，仍需核对未登记的安排';
   result.cards=[dateCard(from===to?'查询日期':'查询区间',from===to?from:period,slot),
      countCard('本人已确认',assigned.length),countCard('本人暂占',holds.length)];
   if(work.length||notes.length)result.cards.push(countCard('工作室其他安排',work.length,notes.length?'另有 '+notes.length+' 项提醒或完成记录':''));
   result.lines=items([...assigned,...holds,...work,...notes],e=>[
     e.done?'已完成':e.busy?(mine(e)?'本人':e.assigneeId?'其他成员':e.kind==='order'?'工作室委托':'未指定负责人'):'提醒',
     e.tentative?'暂占':'',e.start===e.end?[e.start,e.fromTime,e.toTime].filter(Boolean).join(' '):e.start+' 至 '+e.end,e.projectName,e.title].filter(Boolean).join(' · '));
   result.notice=[details.warning,details.orderSync?'协作缓存更新于 '+new Date(details.orderSync).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}):full?'尚无协作同步时间。':'',
     '未登记的工作不在内，不据此判断一定有空。'].filter(Boolean).join(' ');
   result.sources=[link(full?'calendar':'projects',full?'全局日历':'授权项目',full?from:projectId)];
   result.prompts=['那第二天呢？','本周排期怎么样？','这周要跟进哪些线索？'];
   result.stats=safeStats('工作安排',{本人确认:assigned.length,本人暂占:holds.length,工作室其他安排:work.length,提醒或已完成:notes.length});
   return result;
 }
 if(topic==='projects'){
   const projects=selected?[selected]:visible.filter(p=>q.includes('归档')?p.status==='已归档':q.includes('完工')?p.status==='已完工':!['已完工','已归档'].includes(p.status));
   const projectIds=new Set(projects.map(p=>p.id));
   const tasks=plans.filter(p=>projectIds.has(p.projectId)).flatMap(p=>(p.tasks||[]).filter(t=>!t.archived).map(t=>({...t,project:p.projectId})));
   const open=tasks.filter(t=>!t.done&&!t.actualDate);
   const late=open.filter(t=>t.endDate&&t.endDate<today);
   const milestones=open.filter(t=>(!monthHint(q)||t.endDate>=from&&t.endDate<=to)&&(!/延期|逾期/.test(q)||late.includes(t))).sort((a,b)=>(a.endDate||'9999').localeCompare(b.endDate||'9999'));
   result.summary=(selected?projectName(selected)+' · '+selected.status:'当前符合条件的项目 '+projects.length+' 个')+'。'+(tasks.length?'已完成 '+(tasks.length-open.length)+' / '+tasks.length+' 个节点，逾期未完成 '+late.length+' 个。':'没有可见的排期节点。');
   result.cards=tasks.length?[card('count','已完成节点',(tasks.length-open.length)+' / '+tasks.length,
       selected?selected.status:projects.length+' 个项目'),countCard('逾期未完成',late.length,'',true)]:
       [card('count','符合条件',projects.length+' 个','当前可见项目')];
   if(milestones.length)result.cards.push(dateCard('优先核对',milestones[0].endDate,milestones[0].title,late.includes(milestones[0])));
   result.lines=milestones.length?items(milestones,t=>[t.endDate||'未排期',visible.find(p=>p.id===t.project)?.name,t.title,t.tentative?'暂占':''].filter(Boolean).join(' · ')):
     items(projects,p=>projectName(p)+' · '+p.status);
   result.sources=[link('projects',projectId?'项目详情':'项目管理',projectId)];
   result.prompts=['这周有哪些交付？','哪些项目延期了？'];
   if(projectId&&has(actor,'finance.read'))result.prompts.push('这单还有多少钱没回来？');
   result.stats=safeStats('项目进度',{项目数:projects.length,未完成节点:open.length,逾期:late.length,已完成节点:tasks.length-open.length});
   return result;
 }
 return financial({store,projectId,selected,result,range,q,month,visible,today});
}

function financial({store,projectId,selected,result,range,q,month,visible,today}){
  const records=store.snapshot().records;
  const {from,to,period}=range;
  const entries=records.filter(r=>r.kind==='entry'&&(!projectId||r.projectId===projectId));
  const company=calculate(records,month);
  const project=company.projects.find(p=>p.id===projectId);
  const flow={customerReceived:0,supplierPaid:0},breakdown=new Map();
  const signs=Object.fromEntries([[PAY_IN,'customerReceived',1],[REFUND_OUT,'customerReceived',-1],
    [PAY_OUT,'supplierPaid',1],[REFUND_IN,'supplierPaid',-1]].flatMap(([types,field,n])=>types.map(t=>[t,[field,n]])));
  const names=new Map(visible.map(p=>[p.id,p.name]));
  for (const r of entries){
    if(r.date<from||r.date>to||!Object.hasOwn(signs,r.type))continue;
    const [field,n]=signs[r.type],value=n*cents(r.amount);
    flow[field]+=value;
    if(field==='customerReceived'){
      const id=r.projectId||'';
      breakdown.set(id,(breakdown.get(id)||0)+value);
    }
  }
  const fullMonth=period===month;
  if(projectId&&!project){
    result.summary='该期间找不到项目核算记录，请核对项目和统计月份。';
    result.sources=[link('projects','核对项目',projectId)];
    return result;
  }
  const ar=project?project.ar:company.balance.receivable;
  const showReceivable=/没回来|应收|还差|没收|尾款|未回/.test(q);
  result.summary=showReceivable?month+' 月末账面应收 '+label(ar)+'。':period+' 客户实收 '+label(flow.customerReceived)+'，供应商实付 '+label(flow.supplierPaid)+'。';
  const received=amountCard('客户实收',flow.customerReceived,period+' · 已扣退款');
  const paid=amountCard('供应商实付',flow.supplierPaid,period+' · 已扣退款');
  const receivable=amountCard('账面应收',ar,month+' 月末');
  if(/利润|盈利|毛利|净利|赚|亏|收入|营收/.test(q)&&(project||fullMonth)){
    const revenue=project?project.revenue:company.pl.revenue;
    result.cards=project?[amountCard('项目差额',project.profit,'累计至 '+month+' 月末，未扣全部公司费用'),
      amountCard('确认收入',revenue),amountCard('成本投入',project.cost)]:
      [amountCard('净利润',company.pl.net,month),amountCard('确认收入',revenue),amountCard('毛利',company.pl.grossProfit)];
  }else if(!project&&/应付/.test(q))result.cards=[amountCard('供应商应付',company.balance.payable,month+' 月末'),paid,receivable];
  else result.cards=showReceivable?[receivable,received,paid]:/付了|实付|付款|花了|开支|支出/.test(q)?[paid,received,receivable]:[received,receivable,paid];
  if(showReceivable)result.lines.push(period+' 客户实收 '+label(flow.customerReceived)+'。');
  if(!showReceivable)result.lines.push(month+' 月末账面应收 '+label(ar)+'。');
  if(selected&&project){
    result.lines.push('项目累计确认收入 '+label(project.revenue)+'，成本投入 '+label(project.cost)+'，项目差额 '+label(project.profit)+'。');
    result.notice='项目口径截至该月末，未扣全部公司费用。请按合同核对尚未确认的尾款。';
  }else{
    if(fullMonth)result.lines.push('本期确认收入 '+label(company.pl.revenue)+' · 毛利 '+label(company.pl.grossProfit)+' · 净利润 '+label(company.pl.net)+'。');
    if(/应付/.test(q))result.lines.push('期末供应商应付 '+label(company.balance.payable)+'。');
    result.notice='实收、实付已扣除对应退款。实际收款和确认收入按不同口径统计。';
    const top=showReceivable?company.projects.filter(p=>p.ar>0&&names.has(p.id)).map(p=>[p.id,p.ar]):[...breakdown].filter(([id])=>names.has(id));
    result.lines.push(...items(top.sort((a,b)=>b[1]-a[1]),([id,v])=>names.get(id)+' · '+(showReceivable?'应收 ':'实收 ')+label(v),4));
  }
  const stats={客户实收:flow.customerReceived,供应商实付:flow.supplierPaid,期末应收:ar};
  if(fullMonth){
    const before=addMonth(month,-1),previous=monthlyFlow(entries,before);
    const complete=m=>visible.filter(p=>(!projectId||p.id===projectId)&&stampDate(m,p.completionDate)).length;
    if(/相比|对比|上个?月|环比|为什么|原因|少了|更多|分析|下降/.test(q)){
      const old=calculate(records,before);
      const priorAR=projectId?old.projects.find(p=>p.id===projectId)?.ar:old.balance.receivable;
      result.cards.push(amountCard('实收较上月',flow.customerReceived-previous.customerReceived,before+' 实收 '+label(previous.customerReceived)));
      result.lines.push('上期实收 '+label(previous.customerReceived)+'，本期相差 '+label(flow.customerReceived-previous.customerReceived)+'。');
      if(visible.length)result.lines.push('完工日期落在本月的项目 '+complete(month)+' 个，上月 '+complete(before)+' 个。交付与结款时间可能不同。');
      Object.assign(stats,{上期实收:previous.customerReceived,上期应收:priorAR,本期完工:complete(month),上期完工:complete(before)});
    }
  }
  if(from<=today&&today<to)result.notice+=' 本期尚未结束，按已登记记录统计。';
  result.stats=safeStats('收付核对（金额单位为分）',stats);
  result.sources=[link('entries','核对收支',projectId),link(projectId?'projects':'reports',projectId?'项目详情':'财务报表',projectId)];
  result.prompts=['那上月呢？','为什么回款变少了？','本月税务还要核对什么？'];
  return result;
}
