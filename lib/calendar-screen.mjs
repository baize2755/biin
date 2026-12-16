import {calendarName} from './calendar-names.mjs';
import {calendarToday,gridDays,shiftDay,covers,CAL_PHASES} from './calendar.mjs';
const esc=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const days=['一','二','三','四','五','六','日'];
const hm=v=>new Date(v).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hour12:false});
const themeNames={morning:'日出',forest:'森林',sea:'晴海',sunset:'落日',night:'夜幕'};
export function screenHTML(rows,config,synced=''){
 const now=new Date(),day=calendarToday(),month=day.slice(0,7),week=gridDays(day);
 const hour=Number(hm(now).slice(0,2));
 const theme=Object.hasOwn(themeNames,config.theme)?config.theme:hour<5||hour>=20?'night':hour<9?'morning':hour<13?'sea':hour<17?'forest':'sunset';
 const visible=rows.filter(e=>e.busy&&e.start&&e.end&&['task','personal','order'].includes(e.kind));
 function list(d){
   const result=visible.filter(e=>covers(e,d));
   if(config.detail==='busy')return result.length?[{text:'已占用'}]:[];
   return result.map(e=>{
    const label=e.kind==='personal'?'个人安排':e.kind==='order'?'合作委托':CAL_PHASES[e.phase]||'项目制作';
    if(!['short','title'].includes(config.detail)||e.kind==='personal')return {text:label};
    const name=e.shortName||calendarName(e.projectName||e.title);
    if(config.detail==='short')return {name,text:label};
    const title=e.projectName&&e.title.startsWith(e.projectName)?e.title.slice(e.projectName.length).replace(/^[\s:\-·：|—]+/u,'')||label:e.title;
    return {name,text:title,full:[e.projectName,e.title].filter(Boolean).join(' · ')};
   });
 }
 const next=Array.from({length:8},(_,i)=>shiftDay(day,i)).flatMap(d=>list(d).map(t=>({d,t})));
 const subtitle=config.detail==='busy'?'仅显示忙碌日期':config.detail==='phase'?'按工作类型展示':config.detail==='short'?'仅显示简称与阶段':'工作标题可见';
 const tag=({name,text,full})=>'<span class="slot"'+(full?' title="'+esc(full)+'"':'')+'>'+(name?'<mark>'+esc(name)+'</mark>':'')+'<span class="work">'+esc(text)+'</span></span>';
 const shortDay=d=>d===day?'今天':d===shiftDay(day,1)?'明天':d.slice(5).replace('-','/');
 const monthCells=week.map(d=>{
   const items=list(d),isToday=d===day;
   return '<div class="cell '+(isToday?'today':d.slice(0,7)===month?'':'muted')+'"><b>'+Number(d.slice(8))+(isToday?'<em>今天</em>':'')+(items.length>2?'<em>+'+(items.length-2)+'</em>':'')+'</b>'+items.slice(0,2).map(tag).join('')+'</div>';
 }).join('');
 const upcoming=next.slice(0,6).map(({t,d})=>'<div class="item"><small>'+shortDay(d)+'</small><strong>'+tag(t)+'</strong></div>').join('');
 return '<!DOCTYPE html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="refresh" content="60"><title>'+esc(config.label)+'</title><style>'+css+'</style><body class="'+theme+'"><div class="ridge"></div><div class="sun"></div><div class="sea"></div><main><header><div><p><i></i> '+esc(config.label)+' · '+themeNames[theme]+'</p><h1>'+month.slice(0,4)+' 年 '+Number(month.slice(5))+' 月</h1></div><div class="right"><time>'+hm(now)+'</time><p>'+day.slice(5).replace('-',' 月 ')+' 日　星期'+days[(new Date(day).getUTCDay()+6)%7]+'</p></div></header><section><article><div class="week">'+days.map(x=>'<div>'+x+'</div>').join('')+'</div><div class="grid" style="grid-template-rows:repeat('+week.length/7+',1fr)">'+monthCells+'</div></article><aside><div><p>接下来</p><h2>'+(list(day).length?'今天有安排':'今天暂无安排')+'</h2></div><div class="agenda">'+(upcoming||'<p>未来七天没有已登记的工作安排。</p>')+'</div><footer>'+subtitle+'<br>上海时间 · 每分钟刷新'+(synced?'<br>委托上次同步 '+esc(new Date(synced).toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'}))+' '+hm(synced):'')+'</footer></aside></section></main></body></html>';
}
const css=`
*{box-sizing:border-box}body{--sky:#a2bcd9;--haze:#ffd5b9;--water:#c08773;--hill:#975e56;--sun:#fff3cc;--ink:#3c2828;--glow:#ffcb97;--day:#994d3b;margin:0;min-height:100vh;overflow-x:hidden;font:clamp(13px,1.15vw,28px)/1.5 system-ui,'Microsoft YaHei',sans-serif;color:var(--ink);background:linear-gradient(175deg,var(--sky),var(--haze) 51%,var(--water));font-variant-numeric:tabular-nums}
.forest{--sky:#9bc5b1;--haze:#eaf0c7;--water:#437e76;--hill:#29584e;--glow:#f5f6b9;--ink:#0c3832;--day:#16604b}
.sunset{--sky:#da9eaa;--haze:#ffbe86;--water:#7c6084;--hill:#67475b;--glow:#ff915d;--ink:#4c273d;--day:#973c47}
body.sea{--sky:#8bc6e6;--haze:#d1eff3;--water:#327aab;--hill:#417199;--glow:#dcffff;--ink:#0e3850;--day:#0c637d}
.night{--sky:#131e37;--haze:#485576;--water:#1f2942;--hill:#131b33;--ink:#e3ecff;--glow:#89acdf;--day:#b1cffc;--sun:#e9eeff}
.sun{position:absolute;width:10vw;height:10vw;left:59%;top:4.8vh;background:var(--sun);border-radius:100%;box-shadow:0 0 100px 65px var(--glow);opacity:.72;animation:float 18s ease-in-out infinite alternate;z-index:-2}
@keyframes float{to{transform:translate(3vw,-2.1vh)}}@media(prefers-reduced-motion:reduce){.sun{animation:none}}
.ridge,div.sea{position:fixed;inset:0;pointer-events:none;z-index:-1;opacity:.4;background:var(--hill);clip-path:polygon(0 31%,10% 42%,17% 39%,31% 47%,45% 44%,57% 53%,73% 43%,86% 41%,92% 35%,100% 30%,100% 100%,0 100%)}
div.sea{clip-path:polygon(0 54%,100% 52%,100% 100%,0 100%);background:linear-gradient(var(--water),var(--hill));opacity:.7}
main{padding:3.6vh 3.9vw 4vh;height:100vh;display:flex;flex-direction:column;gap:2.8vh}header{display:flex;justify-content:space-between;align-items:center}h1,h2,p{margin:0}h1{font-size:2.5em;line-height:1.3;letter-spacing:-.04em}h2{font-size:1.42em}p,footer{opacity:.8}header i{display:inline-block;width:.58em;height:.58em;margin-right:.35em;background:var(--day);border-radius:50%}time{font-size:3.05em;line-height:1.08;letter-spacing:-.055em;font-weight:550}.right{text-align:right}
section{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,1fr);gap:1.5vw;flex:1;min-height:0}article,aside{display:flex;flex-direction:column;padding:1.35vw;border:1px solid #ffffff8a;border-radius:1.65vw;background:#ffffffc2;box-shadow:0 1vw 4vw #14254311;min-height:0;overflow:hidden}
.night :is(article,aside){background:#101a35bf;border-color:#e4f0ff40}.night .today{color:#102345}.week,.grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr))}.week{padding:0 0 1vh;opacity:.65;text-align:center}.grid{flex:1;gap:.28vw;min-height:0}
.cell{display:flex;flex-direction:column;gap:.14vh;padding:.4vw .6vw;border-radius:.7vw;background:#ffffff47;overflow:hidden}.night .cell{background:#ffffff08}.muted{opacity:.46}.cell b{font-size:1.08em;line-height:1.3;font-weight:600}.cell.today{background:var(--day);color:white}.night .cell.today{color:#0e1932}.cell em{float:right;font-size:.68em;font-style:normal;margin-top:.3em}.slot{display:flex;gap:.4em;min-width:0;align-items:baseline;font-weight:500;line-height:1.55}.cell .slot{font-size:.76em;flex-shrink:0;gap:.2em}.slot mark{color:inherit;background:transparent;font-weight:700;flex:none}.slot mark:after{content:"·";opacity:.56;margin-left:.18em}.slot .work{display:block;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.cell .slot .work:only-child:before{content:"";width:.43em;height:.43em;border-radius:50%;background:currentColor;margin-right:.4em;display:inline-block;vertical-align:middle}.cell{min-height:0;min-width:0}.item strong{min-width:0}.item .slot{display:flex;flex-wrap:wrap;align-items:center;column-gap:.45em;row-gap:0}.item .slot .work{min-width:0;max-width:100%;flex:auto}.item .slot mark{line-height:1.3}.item .slot mark:after{display:none}.item .slot mark+.work{flex:1}.item .slot .work{font-weight:530}
aside{padding:2vw;gap:2vh}.agenda{flex:1;overflow:hidden;min-height:0}.item{display:flex;align-items:center;gap:.5em;border-top:1px solid #89989f4d;padding:1.65vh 0}.item small{width:3.5em;flex:none;opacity:.76}.item strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:530}footer{font-size:.78em}
@media(min-aspect-ratio:19/10){body{font-size:2vh}header{font-size:.9em}.cell{padding:.5vh .5vw}aside,article{padding:1.5vh 1.2vw}}
@media(max-aspect-ratio:6/5){main{height:auto;min-height:100vh}section{grid-template-columns:1fr;gap:2vh}.cell{min-height:7.8vh;padding:.45em .36em}.cell em{display:none}article,aside{padding:14px;border-radius:20px}.grid{gap:3px}.sun{top:9vh;left:48%}}
@media(max-width:650px){h1{font-size:1.72em}time{font-size:2em}header p{font-size:12px}.cell .slot{height:.58em;max-width:.58em;background:currentColor;border-radius:50%;color:inherit;white-space:nowrap;text-indent:15px;margin-top:.3em}.cell{min-height:6.2vh;align-items:center}}
`;
