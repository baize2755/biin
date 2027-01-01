// Studio dates are calendar days in Shanghai. Strict validation avoids silent
// JS date rollover (e.g. February 31) and partial matches inside project codes.
import {shiftDay} from '../lib/calendar.mjs';
import {validDate} from '../lib/project-lifecycle.mjs';
import {addMonth,monthEnd} from '../lib/ledger.mjs';
import {fail} from '../network/protocol.mjs';

const two=v=>String(Number(v)).padStart(2,'0');
const checked=d=>{
  if(!validDate(d))fail('请核对日期。可以问「2027 年 1 月 3 日有没有安排」。');
  return d;
};
const span=(from,to=from,period=from===to?from:from+' 至 '+to)=>{
  checked(from);checked(to);
  if(from>to)fail('结束日期早于开始日期，请一并写明起止年月日。');
  return {from,to,period};
};
const month=m=>span(m+'-01',monthEnd(m),m);
const relYear=(s,year)=>year+(/明年|来年/.test(s)?1:s.includes('去年')?-1:0);
const relMonth=(s,today)=>addMonth(today.slice(0,7),/上(一|个)?月/.test(s)?-1:/下(一|个)?月/.test(s)?1:0);
const relMonths=/[上下](?:一|个)?月|本月|这(?:个)?月|当月/;
const intervalMonth=/(?:(?:20\d{2}年|今年|去年|明年)?\d{1,2}月|20\d{2}[./-]\d{1,2}|[上下这本]个?月)/;
const betweenMonths=new RegExp('(?<![0-9A-Za-z])('+intervalMonth.source+')份?(?:到|至|~|—|–|-)('+intervalMonth.source+')(?![0-9])');
const specificMonth=/(?<![\dA-Za-z])(?:(20\d{2})年)?(\d{1,2})月|(?<![\dA-Za-z])(20\d{2})[-./](\d{1,2})(?!\d)/;
const isoDay=/(?<![\dA-Za-z])(?:(20\d{2})[年./-])?(\d{1,2})[月./-](\d{1,2})(?!\d|[元万千百亿%点份个项笔])(?:日|号)?/;
const dayOfMonth=/(?<![\dA-Za-z.])(\d{1,2})[号日]/;
const byWeek=/([本这上下]?(?:个)?)(?:周(?!期|转|边|岁|年)|星期|礼拜)([一二三四五六日天末]?)/;
const yearToken=/(20\d{2})年|今年|明年|去年|本年|全年|来年/;
const relDays=[['前天',-2],['昨天',-1],['昨日',-1],['今天',0],['今日',0],['明天',1],['明日',1],['大后天',3],['后天',2]];
const comparison=/(?:相比|对比|比|相较于?|较|跟|和)/;
const normal=q=>q.normalize('NFKC').replace(/\s/g,'')
 .replace(/([上下这])一个?(?=月|周|星期|礼拜|季度)/g,'$1')
 .replace(/二[〇零][〇零一二三四五六七八九]{2}(?=年)/g,year=>[...year].map(c=>'零一二三四五六七八九'.indexOf(c.replace('〇','零'))).join(''))
 .replace(/(?<=近|接下来|未来)两(?=天|周)/g,'2')
 .replace(/[一二三四五六七八九十]{1,3}(?=月|日|号|天|周)/g,(s,offset,whole)=>{
  if(!s.includes('十')&&s.length>1||offset&&/[第周拜期]/.test(whole[offset-1]))return s;
  const digit=c=>c?'一二三四五六七八九'.indexOf(c)+1:0;
  return String(s.includes('十')?(digit(s.split('十')[0])||1)*10+digit(s.split('十')[1]):digit(s));
});
function bounds(first,rest,today){
 const relative=rest.match(/^(?:到|至|~|—|–|-)(今天|今日|昨天|昨日|明天|明日|前天|大后天|后天|现在|今(?!年))/);
 if(relative)return span(first,shiftDay(today,relDays.find(([name])=>name===relative[1])?.[1]??0));
 rest=rest.replace(/^(到|至|~|—|–|-)(今年|去年|明年|来年)/,(_,join,year)=>join+relYear(year,Number(today.slice(0,4)))+'年');
 const end=rest.match(/^(?:到|至|~|—|–|-)(?:(20\d{2})[年./-])?(?:(\d{1,2})[月./-])?(\d{1,2})(?:日|号)?(?!\d|月|年)/);
 if(!end)return span(first);
 const [,year,m,d]=end;
 return span(first,(year||first.slice(0,4))+'-'+two(m||first.slice(5,7))+'-'+two(d));
}
const weekly=(week,today)=>{
  const start=shiftDay(today,-((new Date(today).getUTCDay()+6)%7)+(week[1].startsWith('上')?-7:week[1].startsWith('下')?7:0));
  if(week[2]==='末')return span(shiftDay(start,5),shiftDay(start,6));
  if(week[2])return span(shiftDay(start,'一二三四五六日'.indexOf(week[2].replace('天','日'))));
  return span(start,shiftDay(start,6));
};
const mKey=(s,today)=>{
 const match=s.match(specificMonth);
 if(match)return (match[1]||match[3]||relYear(s,Number(today.slice(0,4))))+'-'+two(match[2]||match[4]);
 if(relMonths.test(s))return relMonth(s,today);
};
export function dateMentioned(q){
 const s=normal(q);
 return relDays.some(([a])=>s.includes(a))||byWeek.test(s)||isoDay.test(s)||dayOfMonth.test(s)||
   specificMonth.test(s)||relMonths.test(s)||yearToken.test(s)||/季度|第[1-4一二三四]季|(?:未来|接下来|近)\d+天|第[二三]天|[前后下]一天/.test(s);
}
// A short period on its own keeps the preceding subject and metric. An
// explicit new subject, e.g. “本月工作室回款”, must not inherit a project.
export function onlyPeriod(q){
 const s=normal(q).replace(/^(?:那(?:么)?|然后)[,、]?/,'').replace(/^(?:看看|查下|看下|换成|换到|换个|改成)/,'').replace(/[吗呢吧了的呀?。！!]*$/,'');
 return dateMentioned(s)&&/^(?:\d|[一二三四五六七日天周末这上本全个下当年月号季第度份前后今明昨去大来至到近最接未来〇零.~—–/-]|星期|礼拜|现在)+$/.test(s);
}
export function queryRange(q,today,prior,topic){
  const s=normal(q),anchor=prior?.from||today,year=Number(today.slice(0,4));
  if(/第二天|下一天|后一天|前一天|第三天/.test(s))return span(shiftDay(anchor,s.includes('前一天')?-1:s.includes('第三天')?2:1));
  const explicit=s.match(isoDay);
  if(explicit){
    const [,y,m,d]=explicit,parts='-'+two(m)+'-'+two(d),rest=s.slice(explicit.index+explicit[0].length);
    const day=(y||relYear(s,year))+parts;
    const range=bounds(checked(day),rest,today);
    if(!y&&!yearToken.test(s)&&Math.abs(Number(m)-Number(today.slice(5,7)))>=10){
      const second=(year+(day<today?1:-1))+parts;
      if(validDate(second)&&validDate(day))return {choices:[day,second].sort((a,b)=>Math.abs(Date.parse(a)-Date.parse(today))-Math.abs(Date.parse(b)-Date.parse(today))),
        suffix:s.replace(explicit[0],'')};
    }
    return range;
  }
  const recent=s.match(/(最近|近|接下来|未来)(\d{1,3})(天|周)/);
  if(recent){
    const n=Number(recent[2])*(recent[3]==='周'?7:1);
    if(n<1||n>366)fail('请按 1 到 366 天查询。');
    return recent[1].includes('近')?span(shiftDay(today,1-n),today):span(today,shiftDay(today,n-1));
  }
  const weekdays=s.match(byWeek);
  if(weekdays){
    const start=weekly(weekdays,today);
    const rest=s.slice(weekdays.index+weekdays[0].length);
    const end=rest.match(/^(?:到|至|~|—|–|-)(?:([上下本这]个?)?(?:周|星期|礼拜))?([一二三四五六日天末])/);
    return end?span(start.from,weekly(['',end[1]||weekdays[1],end[2]],today).to):start;
  }
  const named=s.match(/大后天|前天|昨天|昨日|今天|今日|明天|明日|后天/);
  if(named){
    const first=shiftDay(today,relDays.find(([name])=>name===named[0])[1]);
    return bounds(first,s.slice(named.index+named[0].length),today);
  }
  const numbered=s.match(dayOfMonth);
  if(numbered){
    const day=(mKey(s,today)||anchor.slice(0,7))+'-'+two(numbered[1]);
    return bounds(day,s.slice(numbered.index+numbered[0].length),today);
  }
  // An inclusive span is one reporting period. "和/比" below explicitly compares two.
  const interval=s.match(betweenMonths);
  if(interval){
    const from=mKey(interval[1],today);
    const to=/^\d{1,2}月$/.test(interval[2])?from.slice(0,5)+two(interval[2].slice(0,-1)):mKey(interval[2],today);
    return span(from+'-01',monthEnd(to));
  }
  if(topic==='money'&&comparison.test(s)){
    const periods=s.split(comparison).map(x=>mKey(x,today)).filter(Boolean);
    if(periods.length===2&&periods[0]!==periods[1]){
      const [m,base]=periods;
      month(base);
      return {...month(m),compare:base};
    }
  }
  const key=mKey(s,today);
  if(key)return month(key);
  const quarter=s.match(/(?:第?([1-4一二三四])|([上本这下])个?)季(?:度)?/);
  if(quarter){
    let first;
    if(quarter[1]){
      const k=Number(quarter[1])||'一二三四'.indexOf(quarter[1])+1;
      first=(s.match(yearToken)?.[1]||relYear(s,year))+'-'+two(k*3-2);
    }else{
      const off=quarter[2]==='上'?-3:quarter[2]==='下'?3:0;
      first=addMonth(today.slice(0,7),off-(Number(today.slice(5,7))-1)%3);
    }
    return span(first+'-01',monthEnd(addMonth(first,2)));
  }
  const annual=s.match(yearToken);
  if(annual){
    const y=annual[1]||relYear(s,year);
    const through=topic==='money'&&+y===year&&!/全年/.test(s)?monthEnd(today.slice(0,7)):y+'-12-31';
    return span(y+'-01-01',through);
  }
  if((/^(那|再|然后|为什么|分析|建议)|呢[?。]?$/.test(s))&&prior?.from&&prior.topic===topic)
    return {from:prior.from,to:prior.to,period:prior.period};
  return topic==='calendar'?span(today):month(today.slice(0,7));
}
