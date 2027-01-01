// Question text and record labels never go into analysis. Only the numeric facts
// constructed in this file may leave a studio, and only after the owner's opt-in.
import {OWNER} from '../desktop/store.mjs';
import {has,scopedStaff,checkProjectScope} from './agency-authority.mjs';
import {calendarToday,calendarRows,spanIntersects} from '../lib/calendar.mjs';
import {validDate} from '../lib/project-lifecycle.mjs';
import {addMonth,calculate,cents,monthEnd,monthlyFlow,money} from '../lib/ledger.mjs';
import {PAY_IN,PAY_OUT,REFUND_IN,REFUND_OUT,contractTotals} from '../lib/contracts.mjs';
import {projectPosition} from '../lib/business-view.mjs';
import {projectContractAmounts} from '../lib/project-addons.mjs';
import {taxDashboard,taxProfileForMonth} from '../lib/tax-reminders.mjs';
import {splitExpense} from '../lib/partnership-money.mjs';
import {commercialRows,closed,localDay,percent,decisionGroups,ownPitches,linkOutcomes} from './insight-crm.mjs';
import {fail} from '../network/protocol.mjs';

import {dateMentioned,queryRange,onlyPeriod} from './insight-range.mjs';
export {queryRange};
const label=c=>'¥'+money(c);
const restricted=()=>fail('当前账号没有查看这部分数据的权限。',403);
const localAdmin=a=>a.roles?.includes('admin')&&has(a,'accounts.manage')&&has(a,'settings.manage')&&has(a,'finance.read')&&has(a,'procurement.approve')&&!scopedStaff(a);
const isMoney=q=>/收款|回款|收回|回了多少|没回来|收到|实收|营收|盈利|赚|亏|收入|利润|净利|毛利|应收|应付|未回|没收|付款|付了|实付|账面|流水|开支|花了|支出|现金流|逾期款|尾款|银行余额|谁欠|欠我|欠谁|欠了谁|没回款|剩多少款|没到账|没到帐|没收齐|还有多少款|未到账|款.*没回|收齐/.test(q);
const assessment=q=>/评估|分析|解读|复盘一下|点评|判断一下|优先|建议|怎么做|怎么办|为什么|原因|如何改善|怎么优化|风险|注意什么|需不需要|要不要|是否需要|需要.{0,8}吗/.test(q);
const overview=q=>/整体|综合|总览|概况|大致|总体|情况如何|情况怎样|怎么样|进展如何|什么情况|如何了|好不好|说说|总结|帮我看看|帮我看一下/.test(q);
const wantsAnalysis=q=>assessment(q)||overview(q)&&!/多少|几[笔个单次项]|哪[天些个]/.test(q);
// Only sales invoicing belongs with collections. Suppliers' receipts, input
// VAT and filing reminders use a separate query and authorization.
const salesInvoice=q=>!/进项|供应商|收票|收到.{0,5}发票|催票|催收.*票|缺票|催哪些票|补票|报销|抵扣|收.*发票.*凭证|申报|税负|报税|税务/.test(q)&&
  /开(?:具|出|过|了|完|齐|给客户)?(?:多少|几张|多大金额|多少金额|多少的|增值税|电子|增值税专用)?(?:发票|票|专票|普票)|销项|发票.*(?:开|出|差额|还差|还剩)|给客户.*票|(?:税票|专票|普票).{0,6}开/.test(q);
const collectionGap=q=>/没回来|未收|没收|待收|尾款|还差|未回|没回|没到[帐账]|未到账|剩多少款|还[有剩]多少.*款|收齐|回款.*(?:差|剩|还|情况|怎样|怎么样|到哪|进度)|合同.*(?:还欠|欠款|应收)|(?:还[有剩]|尚有).*应收|(?:客户|甲方).{0,6}(?:欠|未付|没付)/.test(q);
const projectReference=q=>/这单|这笔|这个项目|本项目|当前项目|该项目|这家项目|这份项目|这次项目/.test(q);
// A continuation never comes from a user-supplied scope or a model. These
// phrases reuse the server's previous subject, then run a fresh authorized read.
const again=q=>/^(?:(?:那么?|然后|再|接着|请|你|帮我|能不能|给我|继续|进一步|具体|详细|所以|这|是|一下)[,、]?){0,9}(?:为什么|为什么会这样|什么原因|分析|评估|建议|怎么办|怎么做|要注意什么|有什么风险|有什么建议|解释|解读|怎么回事)(?:一下|下|看看|呢|吗|吧|啊|呀|的|原因|[?!.。])*$/u.test(q);
const sameMeasure=q=>onlyPeriod(q)||again(q);
const followUp=q=>/^(那|再|然后|为什么|分析|建议|还有)|呢[?。]?$/.test(q)||sameMeasure(q);
const asksForService=q=>/服务费|服务款|我方酬劳|我的酬劳/.test(q);
const asksForPayment=q=>/垫付|垫了|先付|先出|已付|实际付/.test(q);
const asksForTotal=q=>/总投入|总成本|一共|已花|总共|合计|总计|花了多少|投了多少|投入多少|总支出/.test(q);
const asksRate=q=>/中选率|中标率|赢单率|成交率/.test(q);
const asksPitch=q=>/分担|共担|垫付|承担|投入|补款|试片费|服务费|预付了|比稿预算|提案预算|共摊|还剩多少预算|剩余预算|预算还|追加|再(投|做|花|加)|超过预算|超预算|报价.*执行成本/.test(q);
const retrospective=q=>/复盘|中标率|中选率|落选|未中选/.test(q)&&/前期投入|落选投入|未中选投入|投入.*回报|复盘.*投入|回款|实际回报|赢单投入/.test(q);
const leadCosts=q=>/线索|比稿|方案|提案|打样|投标/.test(q)&&/各投|分别投|各花|各自|各有多少/.test(q);
const askLead=q=>/线索|商机|跟进|回访|比稿|提案|中标|中选|打样|竞标|投标|交方案|交几份方案|交哪几份方案|待反馈|赢单/.test(q);
// A month can be a follow-up to any topic. Explicit tax questions outrank
// dates and the previous topic, while qualifiers such as 含税回款 stay financial.
const asksTax=q=>/税务|申报|催票|催哪些票|缺票|催收发票|补票|进项|待开票|未开票|税负|增值税|纳税|税金|凭证|发票|月结|交税|报税|催收.*票|开票|销项/.test(q)
  ||/税/.test(q.replace(/(?:含税|不含税|税[前后]|价税合计)/g,''));
function scopeOf(q,prior,context){
  const {page,pitch,leadId}=context;
  if(prior?.topic&&sameMeasure(q))return prior.topic;
  if(prior?.projectId&&['unbilled','collectionInvoice'].includes(prior.focus)&&/^那?(?:还|再|总共)?(?:要|需要|可以|能)?开多少(?:钱|金额|的)?[呢吗?。]*$/.test(q))return 'tax';
  if(salesInvoice(q))return /收款|回款|未收|待收|实收|应收|收回|没收|未回|没回|尾款|已收|收齐|欠款|还欠|未到账|到账|客户.*欠/.test(q)?'money':'tax';
  if(asksTax(q))return 'tax';
  if(retrospective(q)||leadCosts(q))return 'pitch';
  if(asksRate(q)||/复盘/.test(q)&&askLead(q))return 'leads';
  if(/前期成本|比稿成本|提案成本|投标成本|方案费|提案费|样片费|试片成本|垫了多少/.test(q))return 'pitch';
  if((pitch||leadId||prior?.pitch&&followUp(q))&&!/公司|账面|全工作室|全部项目/.test(q)&&
      (asksForTotal(q)||asksForPayment(q)||asksForService(q)||/成本|预算|付了多少/.test(q)))return 'pitch';
  if(asksPitch(q)&&!/成本投入|项目投入/.test(q))return 'pitch';
  if(isMoney(q)||collectionGap(q)||/项目投入|成本投入/.test(q))return 'money';
  if(/有活|有没有活|有工作|有事|排期|安排|有空|有没有空|哪天|空闲|档期|日历|忙吗|开会|日程|什么时候|几点|空不空|时间冲突|有没有工作|要交方案/.test(q)&&!/跟进|回访/.test(q))return 'calendar';
  if(askLead(q))return 'leads';
  if(/项目|进度|做到哪|延期|卡在哪|还有几单|交付|进展|完工|到哪了/.test(q))return 'projects';
  if(context.projectId&&(assessment(q)||overview(q)))return 'projects';
  if(prior?.topic&&(followUp(q)||dateMentioned(q)||/为什么|分析|建议|再说|另外|比较/.test(q)))return prior.topic;
  if(dateMentioned(q))return 'calendar';
  if(/怎么样|什么情况|要做什么|待办|怎么了|看一下/.test(q))return ({tax:'tax',project:'projects',projects:'projects',network:'pitch',crm:'leads',reports:'money',entries:'money'})[page]||'calendar';
  return '';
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
  if(/全(?:部|部的|部在做的)项目|全工作室|全公司|整个公司|各个项目|所有的?项目|整个工作室|工作室整体|公司整体/.test(q))return null;
  const keep=projectReference(q)||/它|这项|还有多少/.test(q)||followUp(q)||salesInvoice(q)||collectionGap(q);
  const ref=ctx?.projectId||(keep?prior?.projectId:'');
  const chosen=visible.find(p=>p.id===ref);
  if(ref&&!chosen)fail('当前项目不可用，请重新选择。',404);
  const codes=q.match(/(?<![a-z\d])p\d+(?![a-z\d])/ig)?.map(s=>s.toLowerCase())??[];
  if(codes.some(code=>!visible.some(p=>String(p.code||'').toLowerCase()===code)))
    fail('未匹配到有权查看的项目，请核对编号或从项目详情提问。',404);
  const match=visible.filter(p=>(codes.length?[p.code]:[p.name,p.code]).some(n=>{
    if(!n||String(n).length<2)return false;
    const key=String(n).normalize('NFKC').replace(/\s/g,'').toLowerCase();
    return /^p\d+$/.test(key)?codes.includes(key):q.toLowerCase().includes(key);
  }));
  if(match.length===1)return match[0];
  const partial=!match.length&&q.match(/[「《“](.{2,50})[」》”]/)?.[1];
  const candidates=partial?visible.filter(p=>p.name?.includes(partial)):match;
  if(candidates.length===1)return candidates[0];
  if(candidates.length>1||partial||!chosen&&projectReference(q))
    return {choices:(candidates.length?candidates:visible).slice(0,12)};
  return chosen;
}
// The follow-up carries the specific project ID. Do not re-run an ambiguous
// list of names/codes or keep the previous project when the user chooses one.
function clarifyProject(q,candidates){
  let ask=q.replace(/[「《“].+[」》”]/,'这个项目').replace(/(?<![a-z\d])p\d+(?![a-z\d])/ig,'');
  for(const p of candidates)if(p.name)ask=ask.replaceAll(p.name.replace(/\s/g,''),'');
  return ask.replace(/^(和|、|跟|以及|与)+/,'')||'这个项目进度怎么样？';
}
const monthHint=dateMentioned;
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
const stageNames={brief:'需求沟通',proposal:'准备方案',waiting:'待反馈',submitted:'已提交',paused:'暂停',won:'已中选',lost:'未中选',negotiation:'洽谈中',quote:'报价中'};
const safeStats=(topic,values)=>({主题:topic,...Object.fromEntries(Object.entries(values).filter(([,v])=>Number.isFinite(v)))});

export async function answerFacts({text,actor,context={},prior={},store,calendar,readPitch,today=calendarToday()}){
 const q=text.normalize('NFKC').replace(/(p\d+)\s+(?=\d)/ig,'$1·').replace(/\s/g,'');
 if(!q||q.length>600)fail('请用 600 字以内描述想了解的情况。');
 if(!actor?.id||actor.source!=='local')restricted();
 const topic=scopeOf(q,prior,context);
 const keepMeasure=prior?.topic===topic&&sameMeasure(q);
 const range=keepMeasure&&again(q)&&prior?.from?{from:prior.from,to:prior.to,period:prior.period}:queryRange(q,today,prior,topic);
 const result={topic,cards:[],scope:'工作室',summary:'',lines:[],notice:'',sources:[],prompts:[],choices:[],analyze:wantsAnalysis(q)||again(q),
   context:{topic},asOf:new Date().toISOString()};
 if(!topic||/请?帮我(发送|付款|发出|邀请|删除|提交|转账|代付|入账|修改)|替我(申报|支付|开票)/.test(q)){
   return {...result,summary:'我可以核对经营记录，不会替你改动账目或发出邀请。',prompts:['明天我有活吗？','项目进度怎么样？','本月回款多少？','这周要跟进哪些线索？']};
 }
 if(range.choices)return {...result,summary:'跨年了，你说的是哪一天？',choices:range.choices.map(day=>({label:day,text:day+' '+range.suffix}))};
 const {from,to,period}=range,month=to.slice(0,7);
 result.context={topic,from,to,period};result.period=period;
 if(prior?.topic===topic&&followUp(q))result.context.focus=prior.focus;
 const full=localAdmin(actor)&&has(actor,'project.read');
 if(topic==='pitch'){
   if(!full||!has(actor,'finance.write')||!has(actor,'sales.approve')||!has(actor,'sales.read'))restricted();
   if(retrospective(q)||leadCosts(q))return pitchReview({result,range,q,today,store,readPitch,actor});
   let ref=context.pitch;
   if(!ref&&(context.leadId||context.projectId)){
     const audience=/协作网络|联网|网络伙伴/.test(q)?'network':'local';
     const found=await readPitch({kind:'list',audience,...(context.leadId?{leadId:context.leadId}:{projectId:context.projectId})});
     if(found.items?.length)ref={id:found.items[0].id,audience};
     else return {...result,scope:audience==='local'?'工作室内部':'协作网络',summary:'这个范围还没有前期投入记录。',
       notice:'工作室内部与协作网络分别核对。',sources:[link('crm','线索池'),link('network','协作线索')],
       prompts:audience==='local'&&found.available?['协作网络里我方承担多少？']:['工作室内部承担多少？']};
   }else if(!ref)ref=prior.pitch;
   if(!ref?.id||!['local','network'].includes(ref.audience))
    return {...result,summary:'请打开一条线索的「前期投入与协作」，再问我的承担额或垫付款。',sources:[link('crm','线索池'),link('network','协作线索')]};
   const {item:p}=await readPitch({kind:'detail',id:ref.id,audience:ref.audience});
   const a=p.mine;
   result.context.pitch={id:p.id,audience:ref.audience};
   result.scope=p.title;
   result.period=localDay(p.updated);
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
   if(a&&(a.service||asksForService(q))){
     result.cards.push(amountCard('我方服务应收',a.service,'服务单列，已收 '+label(a.collected)));
     result.lines.push('我方服务应收 '+label(a.service)+'，已收 '+label(a.collected)+'。服务款单列，没有抵扣份额。');
   }
   result.notice='协作核对记录，不代表已记账。';
   result.sources=[{...link(ref.audience==='network'?'network':'crm','查看线索协作',p.id),pitch:true}];
   result.prompts=p.partner?['我方垫付了多少？','本轮还剩多少预算？','我方服务费多少？']:['我方服务费多少？'];
   if(p.partner&&/再(投|做|花|加)|追加|预算|执行成本/.test(q))return pitchForecast({q,result,p});
   if(a&&asksForService(q))result.cards.unshift(result.cards.pop());
   else if(p.partner&&asksForPayment(q))result.cards.unshift(...result.cards.splice(1,1));
   else if(p.partner&&(asksForTotal(q)||/成本/.test(q)))result.cards.unshift(amountCard('已确认投入',p.spent,'所有共担方合计 · 工时估值另列'));
   return result;
 }
 if(topic==='leads'){
   if(scopedStaff(actor)||!has(actor,'sales.read'))restricted();
   const all=has(actor,'sales.approve');
   const {leads,opps}=commercialRows(store,actor);
   result.scope=all?'获准查看的商务记录':'本人商务记录';
   const focused=!(asksRate(q)||/所有|全部|工作室|哪些|多少条/.test(q))&&(context.leadId||followUp(q)&&prior?.leadId);
   if(focused){
     const lead=leads.find(x=>x.id===focused);
     if(!lead)fail('当前线索不可用，请重新选择。',404);
     const row=opps.find(x=>x.lead===lead.id)||lead;
     result.scope=lead.title;
     result.period='截至 '+today;
     result.context.leadId=lead.id;
     const stage=lead.status==='archived'?'已归档':stageNames[row.phase]||'待确认';
     result.cards=[card('count','当前进展',stage,row.owner||'未指定负责人')];
     result.summary=lead.title+' · '+stage+' · '+(row.owner||'未指定负责人')+'。';
     if(!closed(row)&&lead.status!=='archived'){
       result.cards.push(dateCard('下次跟进',row.due,row.next||'',!!row.due&&row.due<today));
       result.lines.push('下次跟进 '+(row.due||'未排期')+(row.next?' · '+row.next:''));
     }
     if(row.decision)result.lines.push('结果登记于 '+row.decision);
     result.sources=[{...link('crm','推进时间线',lead.id),timeline:true}];
     result.prompts=['这周要跟进哪些线索？','商机中选率？'];
     return result;
   }
   const specific=monthHint(q);
   result.period=specific?period:'截至 '+today;
   if(asksRate(q)||/复盘/.test(q)||result.context.focus==='rate'&&!askLead(q)){
     result.context.focus='rate';
     const byType=/业务类型|分类|类别|品类|业务种类/.test(q);
     const total=decisionGroups(opps,specific?range:null,byType);
     result.summary=result.period+' 已决商机 '+total.rows.length+' 个，中选 '+total.won+' 个，未中选 '+total.lost+' 个。'+
       (total.rows.length?'中选率 '+percent(total.won,total.rows.length)+'。':'样本不足。');
     result.cards=[card('count',specific?'商机中选率':'累计中选率',percent(total.won,total.rows.length),'已决商机 '+total.rows.length+' 个'),
       countCard('中选',total.won),countCard('未中选',total.lost)];
     result.lines=items(total.groups,g=>g.name+' · 中选 '+g.won+' / '+g.rows.length+' · '+percent(g.won,g.rows.length));
     result.notice='按'+(byType?'业务类型':'客户')+'分组，只统计已登记结果的商机，按结果登记日归期。';
     result.stats=safeStats('商机中选情况',{已决:total.rows.length,中选:total.won,未中选:total.lost});
     result.prompts=['按客户看中选率','按业务类型看中选率',...(full&&all&&has(actor,'finance.write')?['按客户复盘未中选投入']:[])];
     result.sources=[link('crm','商机','opportunities')];
     return result;
   }
   const follow=/跟进|回访|先联系|先找/.test(q)||result.context.focus==='follow'&&!askLead(q);
   result.context.focus=follow?'follow':'';
   const includeOpp=/商机|跟进|回访|中标|中选|赢单|落选/.test(q)||follow;
   const group=[...(/商机/.test(q)&&!q.includes('线索')?[]:leads.filter(r=>r.status==='open')),...(includeOpp?opps:[])];
   const stage=/未中选|落选|没中标|未中标|流失/.test(q)?'lost':/中标|中选|赢单/.test(q)?'won':/提交/.test(q)?'submitted':/待反馈/.test(q)?'waiting':'';
   const outcome=stage==='won'||stage==='lost';
   const rows=group.filter(r=>(!stage||r.phase===stage)&&(!follow||!closed(r)&&r.phase!=='paused'))
     .map(r=>({...r,date:outcome?r.decision:r.due}))
     .filter(r=>specific?r.date&&r.date>=from&&r.date<=to:!follow||r.date&&r.date<=today)
     .sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999'));
   const next=rows.find(r=>r.due&&!closed(r)&&r.phase!=='paused');
   result.summary=(specific?period+(outcome?' 按结果登记日':' 按跟进日期'):follow?'截至今天需跟进':'当前符合条件')+'共 '+rows.length+' 条。';
   result.cards=[countCard(follow?'需要跟进':stage?stageNames[stage]:'符合条件',rows.length,result.period)];
   if(next)result.cards.push(dateCard(next.due<today?'已过跟进日':'最早跟进',next.due,[next.title,next.owner].filter(Boolean).join(' · '),next.due<today));
   if(!stage)result.cards.push(countCard('待反馈',rows.filter(r=>r.phase==='waiting').length));
   result.lines=items(rows,r=>[r.date||(outcome?'未标注结果日期':'未排期'),r.title,stageNames[r.phase||'brief']||r.phase,r.next,r.owner].filter(Boolean).join(' · '));
   if(!stage)result.summary+='待反馈 '+rows.filter(r=>r.phase==='waiting').length+' 项。';
   result.sources=[link('crm','线索池')];result.prompts=['这周要回访谁？','优先跟进哪些线索？','商机中选率？'];
   const active=rows.filter(r=>!closed(r)&&r.phase!=='paused');
   result.stats=safeStats('商务跟进',{范围内:rows.length,逾期:active.filter(x=>x.due&&x.due<today).length,当日到期:active.filter(x=>x.due===today).length,已提交:rows.filter(x=>x.phase==='submitted').length,待反馈:rows.filter(x=>x.phase==='waiting').length});
   return result;
 }
 if(['tax','money'].includes(topic)&&(!has(actor,'finance.read')||scopedStaff(actor)))restricted();
 // Resolve project references before selecting a studio-wide tax report.
 const billing=salesInvoice(q)||topic==='tax'&&(
   prior?.focus==='unbilled'&&followUp(q)&&!asksTax(q)||
   prior?.focus==='collectionInvoice'&&prior?.projectId&&q.includes('开多少')&&!asksTax(q));
 if(billing&&topic==='tax'){
   const scoped=context.projectId||prior?.projectId||/项目|这单|这笔|「|《|“|p\d+/i.test(q);
   if(scoped&&!has(actor,'project.read'))restricted();
   const selected=has(actor,'project.read')?selectProject(q,projectsFor(store,actor,false).visible,context,prior):null;
   if(selected?.choices)return projectChoices(result,q,selected.choices);
   result.context.focus='unbilled';
   if(selected){
     result.context.projectId=selected.id;
     result.scope=projectName(selected);
     result.context.issued=/已开|开了|开过|开出|开具了|开完|开齐/.test(q)||keepMeasure&&!!prior.issued;
     return projectCollection({store,result,selected,asOf:to<today?to:today,invoice:true,collection:false,issued:result.context.issued});
   }
   if(!/多少|哪些|几份|全部|所有|全工作室|公司|工作室|待开票|未开票/.test(q))
     return {...result,summary:'需要先核对哪一份合同？请打开项目详情，或告诉我项目编号。',sources:[link('contracts','合同中心')]};
   return signedContractGaps({records:store.snapshot().records,result,actor,today});
 }
 if(topic==='tax'){
    if(/发票|开票/.test(q)&&!/税|申报|月结|催|凭证|补票|缺票|进项|抵扣|未开票|待开票/.test(q)){
      if(/供应商|收到|收票|报销|费用/.test(q)){
        return {...result,summary:'是要核对供应商的来票吗？可以先查看工作室的催票清单，按业务核对凭证。',
          prompts:['本月要催哪些票？','进项还有哪些待核对？'],sources:[link('tax','催票清单','evidence')]};
      }
      const p=has(actor,'project.read')?selectProject(q,projectsFor(store,actor,false).visible,context,prior):null;
      if(p?.choices)return projectChoices(result,q,p.choices);
      return {...result,summary:'你想核对给客户开的发票，还是供应商应该提供的凭证？',
        choices:[{label:'给客户开票',text:p?'这个项目还有多少未开票？':'工作室有哪些合同待开票？',...(p?{projectId:p.id}:{})},
          {label:'向供应商催票',text:'本月要催哪些票？'}]};
    }
    result.scope='工作室 · 税务与月结';
    const records=store.snapshot().records;
    const focus=/待开票|未开票/.test(q)?'unbilled':/进项/.test(q)?'vat':/催票|催哪些票|催收.*票|缺票|补票|凭证/.test(q)?'evidence':
        /申报|税|提醒/.test(q)?'schedule':result.context.focus;
    result.context.focus=focus;
    if(focus==='unbilled')return signedContractGaps({records,result,actor,projectId:context.projectId,today});
    const {profile,events,evidence}=taxDashboard(records,{today,month});
    if(focus==='evidence'||focus==='vat'&&profile.vatType!=='unknown')
      return expenseProof({result,evidence,range,focus,q,today});
    if(profile.vatType==='unknown')return {...result,summary:'尚未设置纳税人身份，无法据此判断申报安排。',sources:[link('tax','提醒设置','settings')]};
    const filter=/个税|个人所得税/.test(q)?'pit':/企业所得税|企税/.test(q)?'cit':/印花税/.test(q)?'stamp':
      /增值税|附加税/.test(q)?'vat':/文化事业/.test(q)?'ad':keepMeasure?prior.taxType||'':'';
    result.context.taxType=filter;
    const relevant=filter?events.filter(e=>e.id.startsWith(filter+'-')):events;
    const active=relevant.filter(e=>e.dueDate>=from&&e.dueDate<=to);
    const pending=active.filter(e=>!e.done),overdue=relevant.filter(e=>!e.done&&e.days<0&&e.dueDate<=to);
    result.summary=period+' 期限内有 '+pending.length+' 项待核对，已登记 '+(active.length-pending.length)+' 项。';
    result.cards=[countCard('期限内待核对',pending.length,period+' · 已登记 '+(active.length-pending.length)+' 项'),countCard('已过参考日',overdue.length,'含以前期间',true),
        card('count','凭证待补',evidence.missingCount+' 笔',evidence.year+' 年截至 '+evidence.asOf)];
    if(pending.length)result.cards.push(dateCard('优先核对',pending[0].dueDate,pending[0].title+' · '+pending[0].source,pending[0].days<0));
    result.lines=items(pending,e=>e.dueDate+' · '+e.title+' · '+(e.days<0?'已过期，':'')+e.source,5);
    if(overdue.length)result.lines.unshift('截至 '+(today<to?today:to)+' 仍有 '+overdue.length+' 项已过参考日期（含以前期间）。');
    result.lines.push(evidence.year+' 年截至 '+evidence.asOf+' 凭证待补 '+evidence.missingCount+' 笔，待核对进项 '+evidence.pendingCount+' 笔。');
    result.notice='以税务提醒记录为准，登记完成不能代替申报回执。请向主管机关或专业人员核实。';
    result.sources=[{...link('tax','税务与月结',pending[0]?.id),month}];result.prompts=['本月要催哪些票？','下月有哪些申报提醒？'];
    const subject={pit:'个人所得税',cit:'企业所得税',stamp:'印花税',vat:'增值税及附加税费',ad:'文化事业建设费'}[filter]||'';
    if(subject)result.summary=subject+' · '+result.summary;
    if(!active.length)result.summary=period+' 没有查到'+subject+'到期提醒，请确认提醒设置和所属期。';
    else if(overview(q)&&pending.length)result.summary+='建议先看'+pending[0].dueDate+' 的'+pending[0].title+'。';
    result.stats=safeStats(subject+'税务提醒核对',{期限内待核对:pending.length,含历史逾期:overdue.length,缺凭证:evidence.missingCount,待核对进项:evidence.pendingCount});
    if(/交多少|缴多少|多少[钱元税]|多少钱|测算|估算|预估|税额|要交|应交|要缴|应缴|税.{0,4}(?:是|有|要|为)?多少(?:呢|吗|\?|$)|税.{0,5}(?:高|低|多了|少了)/.test(q)||result.context.focus==='estimate'){
      result.context.focus='estimate';
      return taxEstimate({records,month,today,from,to,result,filter});
    }
    // Combine period estimates and time-boxed reminders only for an overview.
    // A request about filing dates alone should not disclose additional amounts.
    if(!filter&&(overview(q)&&!/申报|期限|提醒|日程|滞纳|缴款|已交|交了|已缴|缴了/.test(q)||keepMeasure&&prior.focus==='taxOverview')){
      result.context.focus='taxOverview';
      const estimate=taxEstimate({records,month,today,from,to,result:{...result,cards:[],stats:undefined},filter});
      if(estimate.stats){
        result.summary+='账套测算与实际缴款要分开看。'+estimate.summary;
        result.cards=[result.cards[0],...estimate.cards.slice(0,2),...result.cards.filter(c=>c.kind==='date')];
        result.stats={...result.stats,...estimate.stats,主题:'税务提醒及账套测算（金额单位为分，非缴款金额）'};
        result.notice=estimate.notice+'登记完成不能代替申报回执。';
      }
      result.lines=result.lines.slice(0,3);
    }
    return result;
 }
 if(topic==='money'&&!has(actor,'project.read')){
   if(billing||context.projectId||prior.projectId||/这单|项目|这笔|「/.test(q))restricted();
   return financial({store,result,range,q,month,visible:[],today});
 }
 const {visible,plans}=projectsFor(store,actor);
 const selected=selectProject(q,visible,context,prior);
 if(selected?.choices)return projectChoices(result,q,selected.choices);
 const projectId=selected?.id;
 if(projectId){result.context.projectId=projectId;result.scope=projectName(selected)}
 if(topic==='money'){
   const combined=billing||prior?.focus==='collectionInvoice'&&keepMeasure;
   const checkBalance=combined||collectionGap(q)||prior?.focus==='collection'&&keepMeasure;
   if(combined&&!selected)
     return projectChoices(result,q,visible.slice(0,12));
   if(selected&&checkBalance){
     result.context.focus=combined?'collectionInvoice':'collection';
     return projectCollection({store,result,selected,asOf:to<today?to:today,invoice:combined,collection:true});
   }
 }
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
   if(overview(q)||assessment(q)||/项目进度/.test(q)&&!/几个|多少|何时|哪天|哪个/.test(q)){
     const next=milestones[0];
     const start=selected?projectName(selected)+(selected.status?'目前为“'+selected.status+'”':''):'当前有 '+projects.length+' 个符合条件的项目';
     const progress=!projects.length?'。':!tasks.length?'。暂时没有可见的排期节点，还不能判断进度。':
       '，已完成 '+(tasks.length-open.length)+' 个节点，共 '+tasks.length+' 个。'+
       (!open.length?'已登记的节点都已完成。':late.length?'有 '+late.length+' 个节点超过计划日期，建议先核对实际进展。':'没有发现超期未完成的节点。');
     result.summary=start+progress+(next?(next.endDate&&next.endDate<today?'优先核对':'下一项是')+'“'+next.title+'”'+(next.endDate?'，计划日期为 '+next.endDate:'，暂未排期')+'。':'');
     // A general progress question gets prose. Only a specific, actionable
     // overdue milestone warrants a highlight, with the narrative retained.
     result.cards=next?.endDate&&next.endDate<today?[dateCard('待核对的节点',next.endDate,next.title,true)]:[];
     result.lines=next&&milestones.length>1?result.lines.slice(1,4):[];
     if(!tasks.length&&!projects.length)result.analyze=false;
   }
   result.sources=[link('projects',projectId?'项目详情':'项目管理',projectId)];
   result.prompts=['这周有哪些交付？','哪些项目延期了？'];
   if(projectId&&has(actor,'finance.read'))result.prompts.push('这单还有多少钱没回来？');
   if(tasks.length||projects.length>1)result.stats=safeStats('项目进度',{项目数:projects.length,未完成节点:open.length,逾期:late.length,已完成节点:tasks.length-open.length});
   return result;
 }
 return financial({store,projectId,result,range,q,month,visible,today});
}

// Reuse the figures and reporting scopes displayed by Tax & Closing. Never
// turn a reminder, an accrual or a cumulative estimate into a bill to pay.
function taxEstimate({records,month,today,from,to,result,filter}){
 const start=records.find(r=>r.kind==='settings')?.startDate;
 const limited=reason=>({...result,summary:reason,cards:[],lines:[],stats:undefined,prompts:['本月还有哪些申报提醒？']});
 if(from!==month+'-01'||to!==monthEnd(month)||month>today.slice(0,7))
   return limited('税费测算按账套月份核对。请指定本月或以前一个完整月份。');
 if(start&&to<start)return limited('这段时间早于账套启用日，暂时没有可核对的测算。');
 if(filter&&!['vat','cit'].includes(filter))return limited('当前仅能核对这项税费的提醒，不能根据提醒推算应缴金额。请查看税务与月结及实际申报记录。');
 const p=taxProfileForMonth(records,month,today);
 const tax=calculate(records,month).tax;
 if(!tax)return limited('当前月份还没有可用的测算，请在税务与月结核对账套。');
 const parts=[],cards=[],values={};
 function entry(key,v,hint){
   if(!Number.isSafeInteger(v))return;
   parts.push(key+' '+label(v)+'（'+hint+'）');
   values[key]=v;
   if(v)cards.push(amountCard(key,v,hint));
 }
 if(filter!=='cit'){
   if(p.vatType==='general'){
     const basis=p.vatCycle==='quarter'?'仅本月计提，需另核对季度申报':'按当月已登记资料';
     entry('增值税测算',tax.due,basis);
     entry('附加税费测算',tax.surcharge,basis);
   }else parts.push('当前身份不适用工作台的一般计税测算');
 }
 if(filter!=='vat'&&p.citCycle!=='off')entry('企业所得税累计测算',tax.citCumulative,'从年初到月末，未扣已预缴额');
 if(!parts.length)return limited('这个月没有匹配的测算项目，请核对税务设置。');
 result.summary=month+'，'+parts.join('。')+'。';
 result.cards=cards;
 result.lines=[];
 result.sources=[{...link('tax','税务与月结'),month}];
 result.notice='测算受记账和参数影响，实际应缴及已缴金额请核对申报表和缴款回执。';
 result.stats=Object.keys(values).length?safeStats('账套税费测算（金额单位为分，非缴款金额）',values):undefined;
 return result;
}

function projectChoices(result,q,candidates){
 const text=clarifyProject(q,candidates);
 return {...result,summary:candidates.length?'请选要核对的项目。':'还没有可核对的项目。',
   choices:candidates.map(p=>({label:projectName(p),projectId:p.id,text}))};
}

// Reuse the project's own settlement, refund allocation and contract measures.
// Cash linked to a project is not necessarily allocated to a contract. Unknown
// invoice coverage must never be presented as an instruction to issue invoices.
function projectCollection({store,result,selected,asOf,invoice,collection,issued=false}){
 const {id}=selected,records=store.snapshot().records;
 const start=records.find(r=>r.kind==='settings')?.startDate;
 if(start&&asOf<start)return {...result,summary:'这段时间早于账套启用日 '+start+'，请核对期初资料。'};
 const position=projectPosition(records,id,asOf);
 if(!position)fail('当前项目不可用，请重新选择。',404);
 const contracts=records.filter(c=>c.kind==='contract'&&c.role==='乙方'&&c.projectId===id&&
    ['已签署','履约中','已完结'].includes(c.status)&&(!c.signDate||c.signDate<=asOf));
 const signed=contracts.reduce((n,c)=>n+cents(c.amount),0);
 const totals=projectContractAmounts(records,asOf).get(id);
 const target=totals.baseCents+totals.signedCents;
 const amount=Object.fromEntries(position.metrics.map(m=>[m.key,m.value]));
 result.period='截至 '+asOf;
 result.sources=[link('projects','项目详情',id)];
 result.prompts=['这个项目进度怎么样？'];
 const stats={},sentences=[],notices=[];
 if(collection){
   const wait=position.contractWait,net=amount.received;
   const known=wait&&!wait.unmatched;
   const expected=target||signed;
   const difference=expected-net;
   const balance=known?wait.value:difference;
   const comparable=known||expected>0;
   const name=known?'已签合同待收':'项目未收差额';
   const receiptInfo='项目累计净实收 '+label(net)+'。';
   if(!comparable){
     sentences.push(receiptInfo+'还缺少合同金额，暂时算不出剩余回款。');
   }else if(balance>0){
     sentences.push((known?'按已签合同分摊，尚待收款 ':'按项目金额与已登记收款估算，尚差 ')+label(balance)+'。'+receiptInfo);
     result.cards.push(amountCard(name,balance,known?'按合同分别核对，已扣退款':'估算值，未判断款项是否到期'));
     stats[name]=balance;
   }else{
     sentences.push(receiptInfo+(difference<0?'实收超过项目金额 '+label(-difference)+'，请核对分摊或退款。':
       known?'已签合同按现有分摊没有待收差额。':'按项目金额暂未发现未收差额。'));
     if(difference<0)stats.实收超过项目金额=-difference;
     stats[name]=0;
   }
   if(net||expected)result.cards.push(amountCard('客户净实收',net,'累计到账扣除退款'));
   if(amount.ar)result.cards.push(amountCard('账面应收',amount.ar,'以已登记的应收为准'));
   result.lines.push('客户净实收 '+label(net)+'，账面应收 '+label(amount.ar)+'。');
   if(expected)result.lines.push('项目参考金额 '+label(expected)+'，不含暂估报价。');
   if(target&&signed&&target!==signed)notices.push('项目金额与已签销售合同合计不一致，请核对增项及合同范围。');
   if(totals.provisionalCents)notices.push('未计入暂估增项 '+label(totals.provisionalCents)+'。');
   if(wait?.unmatched)notices.push('有回款或退款尚未分摊到合同，需先匹配。');
   if(!wait&&target)notices.push('未找到已签销售合同，按项目登记金额估算。');
   if(comparable)notices.push('未收差额不等于逾期欠款。');
   Object.assign(stats,{项目合同额:expected||null,累计净实收:net,账面应收:amount.ar,存在未分摊收付:wait?.unmatched?1:0});
   result.sources.push({...link('entries','核对收支',id),month:asOf.slice(0,7)});
   if(!invoice)result.prompts.push('这个项目需要开票吗？');
 }
 if(invoice){
   if(collection)result.requiredModules=['money','tax'];
   stats.已签销售合同数=contracts.length;
   if(!contracts.length){
     sentences.push('没有查到已签的销售合同，暂时无法确认开票差额。');
   }else{
     const events=records.filter(r=>r.kind==='contractEvent'&&r.date<=asOf&&r.eventType==='invoice'&&r.status==='有效');
     const amounts=contracts.map(c=>contractTotals(c,events));
     const net=amounts.reduce((s,t)=>s+t.invoiced,0);
     const gap=amounts.reduce((s,t)=>s+Math.max(0,t.unbilled),0);
     const excess=amounts.reduce((s,t)=>s+Math.max(0,-t.unbilled),0);
     const unmatched=records.some(r=>r.kind==='entry'&&r.projectId===id&&r.date<=asOf&&r.invoice&&
       ['sale_ar','sale_bank','early_invoice','advance_sale','discount'].includes(r.type)&&
       !amounts.some(t=>t.events.some(e=>e.invoiceEntryId===r.id||e.number===r.invoice)));
     if(issued){
       sentences.push('已签销售合同的有效开票净额为 '+label(net)+'。');
       result.cards.push(amountCard('有效开票净额',net,'已扣红字，不含作废发票'));
     }
     sentences.push(gap?'已签销售合同还有 '+label(gap)+' 的开票记录差额。':'已签销售合同暂未查到开票缺口。');
     if(gap)result.cards.splice(collection||issued?1:0,0,amountCard('合同开票差额',gap,'合同金额减有效发票净额'));
     if(!collection&&!issued&&net)result.cards.push(amountCard('有效开票净额',net,'已扣红字，不含作废发票'));
     if(excess)notices.push('部分合同开票净额超过合同金额 '+label(excess)+'，没有冲抵其他合同。');
     if(unmatched)notices.push('流水中还有未匹配合同的票号，先核对已有发票，避免重开。');
     result.lines.push('已签销售合同 '+contracts.length+' 份，合计 '+label(signed)+'，有效开票净额 '+label(net)+'。');
     Object.assign(stats,{销售合同合计:signed,有效开票净额:net,合同开票差额:gap,超过合同额开票:excess,存在未匹配票号:unmatched?1:0});
   }
   sentences.push('是否现在开票，还要核对合同约定、实际履约和已开票记录。');
   result.sources.push(link('contracts','合同中心'));
   if(!collection)result.prompts.push('这单还有多少没回来？');
 }
 result.summary=sentences.join('');
 result.notice=notices.join(' ');
 if(contracts.length||collection&&(target||amount.received||amount.ar)){
   result.stats=safeStats('当前项目'+(collection?(invoice?'回款与销售开票':'回款'):'销售开票')+'评估（金额单位为分）',stats);
 }
 return result;
}

function moneyFocus(q,prior){
  if(/没回来|应收|还差|没收|尾款|未回|谁欠|欠我|没回款/.test(q))return 'ar';
  if(/应付|欠谁|欠了谁/.test(q))return 'ap';
  if(/账面余额|银行余额|银行账面/.test(q))return 'bank';
  if(/毛利/.test(q))return 'gross';
  if(/利润|盈利|净利|赚|亏/.test(q))return 'profit';
  if(/收入|营收/.test(q))return 'revenue';
  if(/成本投入|项目投入/.test(q))return 'cost';
  if(/付了|实付|付款|花了|开支|支出/.test(q))return 'paid';
  if(isMoney(q))return 'received';
  if(prior==='collection'||prior==='collectionInvoice')return 'ar';
  return prior||'received';
}
function financial({store,projectId,result,range,q,month,visible,today}){
  const {from,to,period}=range;
  const focus=moneyFocus(q,result.context.focus);
  result.context.focus=focus;
  const fullMonth=from===month+'-01'&&to===monthEnd(month);
  const wholePeriods=from.endsWith('-01')&&to===monthEnd(month)&&from.slice(0,4)===to.slice(0,4);
  const wantProfit=['profit','gross','cost','revenue'].includes(focus);
  const wantPay=focus==='paid'||focus==='ap';
  const balance=['ar','ap','bank'].includes(focus);
  if(projectId&&['ap','bank'].includes(focus)){
    result.summary='当前项目没有独立的'+(focus==='bank'?'银行余额':'供应商应付汇总')+'口径，可以查看这单的实付或切回工作室。';
    result.prompts=['这个项目付了多少？','全工作室供应商应付多少？'];
    result.sources=[link('projects','核对项目',projectId)];
    return result;
  }
  if(!projectId&&wantProfit&&!wholePeriods){
    result.summary='收入和损益按完整的会计月核对。请选择月份，或查看指定日期的实际收付。';
    result.choices=[...new Set([from.slice(0,7),month])].map(m=>({label:m,text:m+' '+({profit:'净利润',gross:'毛利',cost:'成本投入',revenue:'确认收入'})[focus]}));
    result.prompts=['本月净利润多少？','今天回款多少？'];
    return result;
  }
  const records=store.snapshot().records;
  const entries=records.filter(r=>r.kind==='entry'&&(!projectId||r.projectId===projectId));
  const company=calculate(records,month);
  const project=company.projects.find(p=>p.id===projectId);
  if(projectId&&!project){
    result.summary='该期间找不到项目核算记录，请核对项目和统计月份。';
    result.sources=[link('projects','核对项目',projectId)];
    return result;
  }
  if(to<company.settings.startDate){
    result.summary='这段时间早于账套启用日 '+company.settings.startDate+'，请核对期初资料。';
    result.sources=[link('reports','财务报表')];
    return result;
  }
  const flow={customerReceived:0,supplierPaid:0},breakdown=new Map();
  const signs=Object.fromEntries([[PAY_IN,'customerReceived',1],[REFUND_OUT,'customerReceived',-1],
    [PAY_OUT,'supplierPaid',1],[REFUND_IN,'supplierPaid',-1]].flatMap(([types,field,n])=>types.map(t=>[t,[field,n]])));
  const names=new Map(visible.map(p=>[p.id,p.name]));
  for (const r of entries){
    if(r.date<from||r.date>to||r.date<company.settings.startDate||!Object.hasOwn(signs,r.type))continue;
    const [field,n]=signs[r.type],value=n*cents(r.amount);
    flow[field]+=value;
    if(field===(wantPay?'supplierPaid':'customerReceived')){
      const id=r.projectId||'';
      breakdown.set(id,(breakdown.get(id)||0)+value);
    }
  }
  const ar=project?project.ar:company.balance.receivable;
  // The general ledger closes monthly. Never infer daily profit from cash.
  let pl=company.pl;
  if(!project&&!fullMonth&&wholePeriods){
    const prev=from.endsWith('-01-01')?{}:calculate(records,addMonth(from.slice(0,7),-1)).ytd;
    pl=Object.fromEntries(Object.entries(company.ytd).map(([k,v])=>[k,v-(prev[k]||0)]));
  }
  const end=month+' 月末';
  const periodPL=project?'项目累计至 '+end:period;
  const metrics={
    received:['客户实收',flow.customerReceived,period+' · 已扣退款'],
    paid:['供应商实付',flow.supplierPaid,period+' · 已扣退款'],
    ar:['账面应收',ar,end],
    ap:['供应商应付',company.balance.payable,end],
    bank:['银行账面',company.balance.bank,end],
    revenue:['确认收入',project?project.revenue:pl.revenue,periodPL],
    cost:[project?'成本投入':'营业成本',project?project.cost:pl.cost,periodPL],
    gross:[project?'项目差额':'毛利',project?project.profit:pl.grossProfit,periodPL],
    profit:[project?'项目差额':'净利润',project?project.profit:pl.net,periodPL],
  };
  const keys=wantProfit?[...new Set([focus,'revenue',project?'cost':'gross','profit','cost'])]
    .filter(k=>!(project&&focus==='gross'&&k==='profit')).slice(0,3):
    [...new Set([focus,'received',wantPay?'paid':'ar','paid','ar'])].slice(0,3);
  const [title,total,detail]=metrics[focus];
  result.cards=keys.map(k=>amountCard(...metrics[k]));
  result.summary=(balance||wantProfit?detail:period)+' '+title+' '+label(total)+'。';
  if(focus==='received')result.summary+='供应商实付 '+label(flow.supplierPaid)+'。';
  else result.lines.push(period+' 客户实收 '+label(flow.customerReceived)+'。'+(focus==='paid'?'':'供应商实付 '+label(flow.supplierPaid)+'。'));
  if(focus!=='ar')result.lines.push(end+'账面应收 '+label(ar)+'。');
  if(project){
    result.lines.push('项目累计确认收入 '+label(project.revenue)+'，成本投入 '+label(project.cost)+'，项目差额 '+label(project.profit)+'。');
    result.notice='项目差额按月末累计口径，未扣全部公司费用。请按合同核对尚未确认的尾款。';
  }else{
    if(wholePeriods)result.lines.push('本期确认收入 '+label(pl.revenue)+' · 营业成本 '+label(pl.cost)+' · 毛利 '+label(pl.grossProfit)+' · 净利润 '+label(pl.net)+'。');
    result.notice='实收、实付已扣除对应退款。实际收款和确认收入按不同口径统计。';
    const top=focus==='ar'?company.projects.filter(p=>p.ar>0&&names.has(p.id)).map(p=>[p.id,p.ar]):
      !balance&&!wantProfit?[...breakdown].filter(([id])=>names.has(id)):[];
    result.lines.push(...items(top.sort((a,b)=>b[1]-a[1]),([id,v])=>names.get(id)+' · '+(focus==='ar'?'应收 ':wantPay?'实付 ':'实收 ')+label(v),4));
  }
  const stats={客户实收:flow.customerReceived,供应商实付:flow.supplierPaid,期末应收:ar,[title]:total};
  if(fullMonth&&(range.compare||/相比|对比|环比|为什么|原因|少了|更多|分析|下降|增加|减少|差多少/.test(q))){
    const before=range.compare||addMonth(month,-1);
    if(monthEnd(before)<company.settings.startDate){
      result.lines.push(before+' 在账套启用前，无法据此比较。');
      result.notice+=' 对比期没有可核对的数据。';
    }else{
      const previous=monthlyFlow(entries.filter(r=>r.date>=company.settings.startDate),before);
      const complete=m=>visible.filter(p=>(!projectId||p.id===projectId)&&stampDate(m,p.completionDate)).length;
      const old=calculate(records,before);
      const prev=projectId?old.projects.find(p=>p.id===projectId):null;
      const priorAR=projectId?prev?.ar:old.balance.receivable;
      const historical=projectId?{revenue:prev?.revenue,cost:prev?.cost,profit:prev?.profit,gross:prev?.profit}:
        {revenue:old.pl.revenue,cost:old.pl.cost,profit:old.pl.net,gross:old.pl.grossProfit,ap:old.balance.payable,bank:old.balance.bank};
      const value={...historical,ar:priorAR,received:previous.customerReceived,paid:previous.supplierPaid}[focus];
      if(Number.isSafeInteger(value)){
        const delta=total-value;
        const sub=before+' '+title+' '+label(value);
        result.cards.push(amountCard(title+'变化',delta,sub));
        result.lines.push(sub+'，本期相差 '+label(delta)+'。');
        stats['对比期'+title]=value;
      }else result.notice+=' 没有该项目的对比期记录。';
      if(visible.length)result.lines.push('完工日期落在本月的项目 '+complete(month)+' 个，'+before+' 有 '+complete(before)+' 个。交付与结款时间可能不同。');
      Object.assign(stats,{对比期实收:previous.customerReceived,对比期应收:priorAR,本期完工:complete(month),对比期完工:complete(before)});
    }
  }
  if(from<=today&&today<to)result.notice+=' 本期尚未结束，按已登记记录统计。';
  if(from<company.settings.startDate)result.notice+=' 账套自 '+company.settings.startDate+' 启用，启用前的流水需另核对。';
  if(!wholePeriods&&balance)result.notice+=' 余额按该月期末展示。';
  result.stats=safeStats('收付核对（金额单位为分）',stats);
  result.sources=[{...link('entries','核对收支',projectId),month},
    projectId?link('projects','项目详情',projectId):{...link('reports','财务报表'),month}];
  result.prompts=['那上月呢？','为什么回款变少了？','本月税务还要核对什么？'];
  return result;
}

function expenseProof({result,evidence,range,focus,q,today}){
  const pending=focus==='vat';
  const {from,to}=range;
  const dated=dateMentioned(q)||followUp(q)&&from!==today.slice(0,7)+'-01';
  const rows=evidence.rows.filter(x=>(pending?x.pending:x.missing)&&(!dated||x.date>=from&&x.date<=to))
    .sort((a,b)=>a.date.localeCompare(b.date));
  const sum=rows.reduce((v,x)=>v+(pending?x.taxFen:x.amountFen),0);
  const title=pending?'进项待核对':'凭证待补';
  const amount=pending?'待核对票面税额':'待补凭证发生额';
  if(!dated)result.period='截至 '+evidence.asOf;
  result.summary=result.period+'，'+title+' '+rows.length+' 笔，'+amount+' '+label(sum)+'。';
  result.cards=[card('count',title,rows.length+' 笔',dated?'按业务日期':'截至 '+evidence.asOf,rows.length?'attention':'ink'),
    amountCard(amount,sum,pending?'按票面税额汇总':'按含税金额汇总')];
  if(rows.length)result.cards.push(dateCard('最早一笔',rows[0].date,rows[0].party));
  result.lines=items(rows,x=>[x.date,x.party,x.title,label(pending?x.taxFen:x.amountFen),x.reason].filter(Boolean).join(' · '));
  if(rows.length>result.lines.length)result.lines.push('其余 '+(rows.length-result.lines.length)+' 笔可在催票清单逐项核对。');
  const prior=dated?evidence.rows.filter(x=>x.date<from&&(pending?x.pending:x.missing)).length:0;
  result.notice=[prior?'清单还包含往期 '+prior+' 笔。':'',to>today?'记录核对至 '+evidence.asOf+'。':'',
    pending?'进项资格和所属期请逐笔核对。':'按催票清单统计本年登记为待补的成本费用，金额不代表税额。',
    from.slice(0,4)!==to.slice(0,4)?'跨年仅显示 '+evidence.year+' 年清单，请分年核对。':''].filter(Boolean).join(' ');
  result.stats=safeStats('凭证核对（金额单位为分）',{[title]:rows.length,[amount]:sum,往期未核对:prior});
  result.sources=[{...link('tax','催票清单','evidence'),month:to.slice(0,7)}];
  result.prompts=['本月有哪些申报提醒？','有哪些进项待确认？','有哪些合同待开票？'];
  return result;
}
function signedContractGaps({records,result,actor,projectId,today}){
  if(projectId&&(!has(actor,'project.read')||!canSee(actor,projectId)))restricted();
  const project=projectId&&records.find(r=>r.kind==='project'&&r.id===projectId);
  if(projectId&&!project)fail('当前项目不可用，请重新选择。',404);
  if(project)result.scope=projectName(project);
  const contracts=records.filter(c=>c.kind==='contract'&&c.role==='乙方'&&(!projectId||c.projectId===projectId)&&
    ['已签署','履约中','已完结'].includes(c.status)&&(!c.signDate||c.signDate<=today));
  const invoices=records.filter(r=>r.kind==='contractEvent'&&r.eventType==='invoice'&&r.date<=today);
  const gaps=contracts.map(c=>({c,amount:contractTotals(c,invoices).unbilled})).filter(x=>x.amount>0).sort((a,b)=>b.amount-a.amount);
  const sum=gaps.reduce((s,x)=>s+x.amount,0);
  result.period='当前合同记录 · '+today;
  result.summary='我方为乙方的合同中，'+gaps.length+' 份有开票差额，合计 '+label(sum)+'。';
  result.cards=[amountCard('合同开票差额',sum,'当前已签约 · 我方为乙方'),card('count','需要核对',gaps.length+' 份')];
  result.lines=items(gaps,({c,amount})=>[c.code,c.name,label(amount)].join(' · '));
  result.notice='按当前合同总额减去有效蓝字和红字发票净额统计，没有按月份拆分。开票时点请按实际履约和开票约定核对。';
  result.sources=[link('contracts','合同中心')];
  result.prompts=['本月有哪些申报提醒？','本月要催哪些票？'];
  result.stats=safeStats('乙方合同核对（金额单位为分）',{合同数:gaps.length,开票差额:sum});
  return result;
}


// A scenario is local, never stored as a proposal, never sent for interpretation.
function scenarioAmount(q,prefix){
 const values=[...q.replace(/(\d),(?=\d{3}\b)/g,'$1').matchAll(new RegExp('(?:'+prefix+')[^\\d，,。；;？！]{0,10}?(?:[¥￥])?(\\d{1,9}(?:\\.\\d{1,2})?)(万|千)?(?:元|块钱|块|人民币)?(?![\\d.年月日号人次份个%])','g'))];
 if(values.length!==1)return null;
 const [,value,unit]=values[0];
 const fen=Math.round(Number(value)*100)*(unit==='万'?10000:unit==='千'?1000:1);
 return Number.isSafeInteger(fen)&&fen<=100_000_000_000?fen:null;
}
function pitchForecast({q,result,p}){
  const round=p.rounds.at(-1);
  const cost=scenarioAmount(q,'再投|再做|再花|再加|追加|新增');
  const price=scenarioAmount(q,'项目报价|报价|客户预算');
  const execution=scenarioAmount(q,'执行成本|执行预算|后期成本|后续执行');
  const locked=round.state!=='active'||p.issue||['paused','lost','won','cancelled'].includes(p.stage);
  result.summary='本轮预算剩余 '+label(p.remaining)+'，本轮上限 '+label(round.budgetCents)+'。';
  result.cards=[amountCard('本轮可用预算',p.remaining,'已扣除本轮承诺'),amountCard('累计已承诺',p.reserved,'含已确认'),
    amountCard('累计已确认',p.spent)];
  result.lines.unshift('本轮承诺 '+label(round.reserved)+'，已确认 '+label(round.spent)+'。');
  if(!cost&&price==null&&execution==null){
    result.notice=(locked?'当前不可新增现金承诺。':'')+'工时估值单列。试算时可问「再做 2000 元的样片会超预算吗？」';
    return result;
  }
  result.analyze=false;
  delete result.stats;
  const extra=cost||0,after=p.remaining-extra;
  const basis='按全部已承诺金额 '+label(p.reserved)+' 测算，含已确认部分。';
  result.notice=(locked?'当前不能新增支出。':after<0?'超出本轮上限，追加预算需重新约定。':'')+'只做试算，未改变约定或账目。';
  if(price!=null&&execution!=null){
    const available=price-execution-p.reserved;
    result.summary='项目整体预计剩余 '+label(available-extra)+'，追加前 '+label(available)+'。';
    result.cards=[amountCard('项目整体预计剩余',available-extra,'报价减后续执行及前期承诺'),
      amountCard('追加前预计剩余',available),amountCard('模拟新增投入',extra)];
    result.lines.unshift('报价 '+label(price)+' · 后续执行 '+label(execution)+' · 模拟新增 '+label(extra)+'。'+basis);
    result.notice+=' 假定金额口径一致且无重叠，未扣其他费用，不代表我方利润或现金。';
  }else if(cost){
    result.summary='新增 '+label(extra)+' 后，本轮'+(after<0?'超出预算 '+label(-after):'剩余预算 '+label(after))+'。';
    result.cards=[amountCard('模拟新增投入',extra,basis),amountCard('追加后累计承诺',p.reserved+extra)];
    result.lines.unshift('追加后累计承诺 '+label(p.reserved+extra)+'。');
  }else{
    result.notice+=' 请一并写明项目报价和后续执行成本。';
    return result;
  }
  result.cards.push(card('amount',after<0?'本轮预算缺口':'本轮预计剩余',label(Math.abs(after)),'',after<0?'attention':'ink'));
  result.lines.push('本轮'+(after<0?'预算缺口 ':'预计剩余 ')+label(Math.abs(after))+'。');
  const idx=round.shares.findIndex(s=>s.code===p.code);
  if(!locked&&idx>=0&&extra&&after>=0&&round.spent===round.reserved){
    const portion=splitExpense(extra,round.spent,round.budgetCents,round.shares,round.amounts)[idx];
    result.cards.push(amountCard('我方预计新增承担',portion,'按当前比例试算'));
    result.lines.push('按当前比例，我方预计新增承担 '+label(portion)+'。');
    if(round.loss==='owner')result.notice+=' 按本轮约定，未中选或取消由发起方承担。';
  }
  return result;
}


async function pitchReview({result,range,q,today,store,readPitch,actor}){
  const audience=/协作网络|联网|网络伙伴/.test(q)?'network':'local';
  const origin=audience==='network'?'协作网络':'工作室自用';
  const specific=monthHint(q);
  const {leads,opps}=commercialRows(store,actor);
  const pitches=await ownPitches(readPitch,audience);
  result.period=specific?range.period:'截至 '+today;
  result.sources=[link('crm','线索池'),link('network','协作线索')];
  if(leadCosts(q)){
    const active=leads.filter(r=>r.status==='open'&&!closed(r)&&r.phase!=='paused'&&
       (!specific||r.due&&r.due>=range.from&&r.due<=range.to)).sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999'));
    const links=active.map(r=>pitches.get(r.id)).filter(Boolean);
    const total=links.reduce((sum,p)=>sum+p.mine.share,0);
    const waiting=active.filter(r=>r.phase==='waiting'||r.phase==='submitted').length;
    result.summary=active.length+' 条进行中的线索，'+links.length+' 条有关联投入，我方已确认承担 '+label(total)+'。已提交或待反馈 '+waiting+' 条。';
    result.cards=[links.length?amountCard('我方已确认承担',total,origin+' · '+links.length+' 条有关联投入'):card('count','关联投入','未找到',origin),
      countCard('进行中',active.length),countCard('已提交或待反馈',waiting)];
    result.lines=items(active,r=>[r.due||'未排期',r.title,stageNames[r.phase],r.next,
      pitches.has(r.id)?'我方承担 '+label(pitches.get(r.id).mine.share):'未关联该类投入'].filter(Boolean).join(' · '));
    result.notice='按线索跟进日期核对，未必是正式交付日期。仅统计'+origin+'的记录。';
    result.prompts=['按客户看中选率','按业务类型复盘未中选投入'];
    result.stats=safeStats('前期承担核对（分）',{进行中:active.length,已关联:links.length,我方承担:total,已提交或待反馈:waiting});
    return result;
  }
  const byType=/业务类型|分类|类别|品类|业务种类/.test(q);
  const total=decisionGroups(opps,specific?range:null,byType);
  const outcome=linkOutcomes(store.snapshot().records,total.groups,pitches,today);
  const {matched,unsuccessful,earned,projects}=outcome;
  const rate=percent(total.won,total.rows.length);
  const share=matched?label(unsuccessful):'无关联记录';
  const actual=projects?label(earned):'无关联项目';
  result.scope='按'+(byType?'业务类型':'客户')+'复盘 · '+origin;
  result.summary='商机中选率 '+rate+'，中选 '+total.won+' / 已决 '+total.rows.length+'。未中选我方投入 '+share+'，中选项目累计实收 '+actual+'。';
  result.cards=[card('count','商机中选率',rate,'中选 '+total.won+' / 已决 '+total.rows.length),
    card('amount','未中选我方投入',share,'已关联 '+matched+' / '+total.lost+' 条'),
    card('amount','中选项目累计实收',actual,'已关联 '+projects+' / '+total.won+' 条')];
  result.lines=items(outcome.rows,g=>g.name+' · 中选 '+g.won+' / '+g.rows.length+' · '+
    (g.matchedLost?'未中选我方承担 '+label(g.lostShare):'未中选投入无关联记录')+' · '+
    (g.linked?'中选项目实收 '+label(g.received):'中选项目未关联'));
  if(total.groups.length>7)result.lines.push('明细仅列已决商机最多的 7 组。');
  result.notice='按商机结果登记日期筛选。只计'+origin+'中我方已确认承担的份额，未关联不按零成本处理。实收截至 '+today+'，已扣退款，未扣执行成本，不代表净利。';
  result.prompts=['按客户复盘未中选投入','按业务类型复盘未中选投入','按客户看中选率'];
  result.stats=safeStats('商机复盘（金额单位为分）',{中选:total.won,未中选:total.lost,未中选已关联:matched,未中选投入:matched?unsuccessful:null,
     中选已关联:projects,中选累计实收:projects?earned:null});
  return result;
}
