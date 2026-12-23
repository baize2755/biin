import {covers} from '../lib/calendar.mjs';
import {validDate} from '../lib/project-lifecycle.mjs';

const fail=(message,status)=>{throw Object.assign(Error(message),{status})};
const dayFormat=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'});
const hourFormat=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Shanghai',hour:'2-digit',hourCycle:'h23'});
const greeting=hour=>hour<6?'夜深了':hour<11?'早上好':hour<14?'中午好':hour<18?'下午好':'晚上好';

// Only aggregate, fixed keys ever reach the model. The binding of its suggestion
// to individual events and the factual sentence stay on the workspace.
export function todayFacts(events,records,now){
 const date=dayFormat.format(now),hello=greeting(+hourFormat.format(now));
 const projects=records.filter(p=>p.kind==='project'&&!['已归档','已完工'].includes(p.status)&&!validDate(p.completionDate));
 const today=events.filter(e=>covers(e,date)).sort((a,b)=>Number(!!a.done)-Number(!!b.done)||
   (a.fromTime||'24:00').localeCompare(b.fromTime||'24:00'));
 const pending=today.filter(e=>!e.done);
 const facts={时段:hello,在做项目:projects.length,今日安排:today.length,已完成:today.length-pending.length,
   待跟进:pending.filter(e=>e.kind==='follow').length,待交付:pending.filter(e=>e.phase==='delivery').length,
   待拍摄:pending.filter(e=>e.phase==='shoot').length,待办税:pending.filter(e=>e.kind==='tax').length,
   已过期排期:events.filter(e=>e.kind==='task'&&!e.done&&validDate(e.end)&&e.end<date).length};
 const first=pending[0];
 const intro=today.length?'今天有 '+today.length+' 项安排'+(facts.已完成?'，已完成 '+facts.已完成+' 项':'')+'。':'今天暂无排期。';
 const caption=first?.title?.trim().replace(/\s+/g,' ');
 const hint=caption?(first.fromTime?first.fromTime+' ':'还有')+'「'+caption.slice(0,22)+(caption.length>22?'…':'')+'」待办。':
   facts.已过期排期?'还有 '+facts.已过期排期+' 项过期排期，记得核对进度。':
   today.length?'今天的安排都完成了，辛苦啦。':projects.length?'有 '+projects.length+' 个项目在进行，可以看看接下来的节点。':'可以留点时间整理新线索。';
 return {date,greeting:hello,intro,hint,facts,
   projects:projects.slice(0,3).map(({id,code,name,status})=>({id,code,name,status})),
   agenda:today.slice(0,12).map(({id,title,start,end,fromTime,toTime,kind,done,ref,projectName,phase})=>
     ({id,title,start,end,fromTime,toTime,kind,done,ref,projectName,phase}))};
}

export function createHomeBrief({ask,clock=Date.now}){
 let cached,active,next=0;
 return async ({owner,connection,events,records,generate=false,verify})=>{
  const {intro,hint,facts,...view}=todayFacts(events,records,new Date(clock()));
  const canAsk=!!connection;
  const key=JSON.stringify([owner,connection,view.date,facts]);
  const render=tip=>({...view,summary:intro+(tip||hint),ai:!!tip,canAsk});
  if(canAsk&&cached?.key===key&&cached.expires>clock())return render(cached.tip);
  if(!generate)return render();
  if(!canAsk)fail('仅已连接豆包的工作台主账号可生成简报。',403);
  if(active||clock()<next)fail('请稍后再生成简报。',429);
  active=true;
  next=clock()+30000;
  try{
   const result=await ask({system:'你是制片工作室的助理。根据当天汇总选择最值得关注的事，在已有日程数量摘要后，写一句温和、具体的工作建议或收工问候。仅返回 {"tip":"一句话"}。不复述数字，不编造项目、金额、人名、时间或完成状态，不用英文、链接或 Markdown，最多四十八个汉字。',
    text:JSON.stringify(facts),timeout:12000});
   const tip=typeof result?.tip==='string'&&Object.keys(result).length===1?result.tip.trim():'';
   if(!tip||!/^[\p{Script=Han}，。、！：？“”\s]{3,48}$/u.test(tip)||/[\r\n]/.test(tip))fail('简报内容未通过核对，请稍后重试。',422);
   await verify();
   cached={key,tip,expires:clock()+30*60000};
   return render(tip);
  }finally{active=false}
 };
}
