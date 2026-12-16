import {CalendarConflicts} from './CalendarConflicts';
import {useMemo,useState} from 'react';
import {CalendarDays,ChevronLeft,ChevronRight,LockKeyhole,TriangleAlert} from 'lucide-react';
import {calendarConflicts,calendarToday,shiftDay} from '../lib/calendar.mjs';
import {detailsKeys,disclosureValues,moneyFields,textFields} from '../lib/project-disclosure.mjs';

type Details=Record<string,string|number>;
type Choices={allowCost?:boolean;fields:string[];timelineVisible:boolean;useName:boolean};
type Preview={name:string;brief:string;files:any[]}&Choices;
const labels:Record<string,string>={...textFields,...moneyFields};
const sensitive=(key:string)=>key==='customer'||Object.hasOwn(moneyFields,key);
const format=(key:string,value:string|number)=>Object.hasOwn(moneyFields,key)?'¥'+(Number(value)/100).toLocaleString('zh-CN',{maximumFractionDigits:2}):String(value);
export function prepareView(shared:Preview,records:any[],project:{id:string;name:string},title:string,timeline:any,party:string){
 const {fields}=shared;
 const name=shared.useName?project.name:shared.name.trim()||title.trim();
 const details:Details=disclosureValues(records,project.id,fields);
 const required=fields.some(sensitive);
 if(fields.some(k=>details[k]==null))throw Error('存在已移除的资料，请取消对应勾选或刷新工作台。');
 if(required&&!window.confirm('将以下敏感资料发送给 '+party+'，并保存在柏应的本单记录中？\n\n'+fields.filter(sensitive).map(k=>labels[k]+'　'+format(k,details[k])).join('\n')+'\n\n这些数值不会自动更新。请核实接收方和授权范围。'))return null;
 return {...(shared.allowCost?{allowCost:true}:{}),name,brief:shared.brief,files:shared.files,fields,details,confirmed:required,timeline:shared.timelineVisible?timeline:null};
}

export function DetailList({details}:{details?:Details}){
 if(!details||!detailsKeys.some(k=>Object.hasOwn(details,k)))return null;
 return <div className="ops-extra">
  {detailsKeys.filter(k=>Object.hasOwn(details,k)).map(key=><div className="op-line" key={key}><span>{labels[key]}</span><strong>{format(key,details[key])}</strong></div>)}
  {details.month&&<small>财务快照 · 截至 {details.month} 月，后续变化不自动同步</small>}
 </div>
}
export function DisclosurePicker({project,records,value,set,fallback}:{project:{id:string;name:string};records:any[];value:Preview;set:(v:Partial<Preview>)=>void;fallback:string}){
 const fields=value.fields;
 const values:Details=useMemo(()=>disclosureValues(records,project.id,detailsKeys),[records,project.id]);
 const shown:Details={};
 for(const k of fields)if(values[k]!=null)shown[k]=values[k];
 if(fields.some(k=>Object.hasOwn(moneyFields,k)))shown.month=values.month;
 const option=(key:string)=>(
  <label className="ops-check" key={key}><input type="checkbox" checked={fields.includes(key)} disabled={!fields.includes(key)&&values[key]==null}
    onChange={e=>set({fields:e.currentTarget.checked?[...fields,key]:fields.filter(k=>k!==key)})}/>
    <span>{labels[key]}<small>{values[key]!=null?format(key,values[key]):'尚未填写'}</small></span></label>
 );
 return <>
  <div className="ops-choices">
   <label className="ops-check"><input type="checkbox" checked={value.useName} onChange={e=>set({useName:e.currentTarget.checked})}/><span>显示原项目名称<small>{project.name}</small></span></label>
   <label className="ops-check"><input type="checkbox" checked={value.timelineVisible} onChange={e=>set({timelineVisible:e.currentTarget.checked})}/><span>共享排期与进度<small>自动同步阶段、日期和完成状态</small></span></label>
   {option('category')}{option('customer')}
   <label className="ops-check" style={{gridColumn:'1 / -1'}}><input type="checkbox" checked={!!value.allowCost} onChange={e=>set({allowCost:e.currentTarget.checked})}/><span>允许提交制作成本报价单<small>伙伴接单后可提交供应商及制作费用明细。另计费用经你确认才进入执行预算。</small></span></label>
  </div>
  {!value.useName&&<label className="op-field"><span>项目对外名称 <small>留空沿用委托名称</small></span><input value={value.name} maxLength={96} placeholder={fallback} onChange={e=>set({name:e.currentTarget.value})}/></label>}
  <details className="ops-money"><summary><LockKeyhole/> 项目财务 <span>{fields.some(k=>Object.hasOwn(moneyFields,k))?'已选择 '+fields.filter(k=>Object.hasOwn(moneyFields,k)).length+' 项':'默认隐藏'}</span></summary>
   <p>只发送勾选项的当前值。数据按当前月核算，收款及付款明细、发票和合同原件不会发送。</p>
   <div className="ops-choices">{Object.keys(moneyFields).map(option)}</div>
  </details>
  <div className="ops-review"><small>对方看到的项目名称</small><strong>{value.useName?project.name:value.name.trim()||fallback}</strong>
   <DetailList details={shown}/>
   {fields.some(sensitive)&&<p><TriangleAlert/>含客户或财务信息，发送前还需确认。</p>}
  </div>
 </>
}

type Window={start:string;end:string};
type Card={shareBusy?:boolean;busy?:Window[];busyAt?:string};
const range=(start:string,end:string)=>end&&end!==start?start+' 至 '+end:start;
export function PartnerAvailability({card,from='',to=''}:{card:Card;from?:string;to?:string}){
 const today=calendarToday();
 const [month,go]=useState(today.slice(0,7));
 if(!card.shareBusy)return from?<small>对方尚未公开档期，请先确认工作日期。</small>:null;
 const periods=card.busy||[];
 const at=card.busyAt?new Date(card.busyAt):null;
 const last=at?at.toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'}):today;
 const limit=shiftDay(last,179);
 const overlaps=from?periods.filter(w=>w.start<=to&&w.end>=from):[];
 if(from)return <div className={'ops-overlap '+(overlaps.length?'warn':'')}><CalendarDays/><span>{overlaps.length?'伙伴已有安排 · '+overlaps.map(w=>range(w.start,w.end)).join('、')+'。可先沟通或另选日期。':to>limit||from<today?'所选日期在已发布档期之外，请向伙伴确认。':'所选日期未见伙伴忙碌记录，仍需对方确认。'}</span></div>;
 const first=month+'-01';
 const days=Array.from({length:42},(_,i)=>shiftDay(first,i-(new Date(first+'T00:00:00Z').getUTCDay()+6)%7));
 const previous=shiftDay(first,-1).slice(0,7),next=shiftDay(first,32).slice(0,7);
 return <details className="ops-busy"><summary><CalendarDays/> 查看档期 <span>仅显示忙碌日期</span></summary>
   <div className="op-line">
    <button type="button" className="op-btn op-icon" aria-label="上个月" disabled={month<=today.slice(0,7)} onClick={()=>go(previous)}><ChevronLeft/></button>
    <strong>{month}</strong>
    <button type="button" className="op-btn op-icon" aria-label="下个月" disabled={next>limit.slice(0,7)} onClick={()=>go(next)}><ChevronRight/></button>
   </div>
   <div className="ops-days">{Array.from('一二三四五六日').map(t=><small key={t}>{t}</small>)}{days.map(d=>{
    const inactive=d<today||d>limit||!d.startsWith(month),busy=!inactive&&periods.some(w=>w.start<=d&&d<=w.end);
    return <span title={d+(inactive?' 未知':busy?' 忙碌':' 暂无忙碌记录')} key={d} className={inactive?'dim':busy?'booked':''}>{Number(d.slice(-2))}</span>
   })}</div>
   <small>琥珀色为已占用，灰色日期无数据。其余日期请再次向伙伴确认。{at?'更新于 '+at.toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}):''}</small>
 </details>
}
export function MyAgenda({records,orders,me,personal,start,end,exclude}:{records:any[];orders:any[];me:string;personal:any[];start:string;end:string;exclude:string}){
 if(!start||!end||end<start)return null;
 const current=orders.find(o=>o.id===exclude);
 const name=records.find(r=>r.kind==='project'&&r.id===current?.projectId)?.name||current?.projectView?.name||current?.title||'';
 const rows=calendarConflicts(records,orders,me,start,end,exclude,personal);
 return <div className={'ops-overlap '+(rows.length?'warn':'')}>
  <CalendarDays/>
  <div style={{flex:1}}>
   <strong>{name||'我的档期'}</strong>
   <p>{range(start,end)}</p>
   {rows.length?<CalendarConflicts rows={rows}/>:<strong>我的档期 · 暂无冲突</strong>}
   <small>{rows.length?'重叠仍可接单，请先核对时间和人手。':'请确认通勤、准备和交付时间。'} 仅自己可见</small>
  </div>
 </div>
}
