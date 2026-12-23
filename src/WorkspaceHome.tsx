import {taxDashboard,taxToday} from '../lib/tax-reminders.mjs';
import {useOpenFunds} from './JointFinance';
import React,{useEffect,useRef,useState} from 'react';
import {ArrowRight,CalendarDays,UserRoundPlus,Plus,FolderOpen,ArrowUpRight,Check,Wallet,Handshake,ChevronRight,Settings2,RefreshCw} from 'lucide-react';
import {pendingLabel,pendingOrders,compareInbox} from '../lib/order-inbox.mjs';
import {cents,money} from '../lib/ledger.mjs';
import {projectBucket,projectStage} from './ProjectDisplay';
type Row=Record<string,any>;
export default function WorkspaceHome({agenda,month,setMonth,records,calc,rights,network,partnerData,onOrder,onPartnership,go,open,detail,collaborate,sales,bill}:any){
 const [crm,setCrm]=useState<Row|null>(null),[loading,setLoading]=useState(true),[cycle,reload]=useState(0);
 const [filter,setFilter]=useState('全部');
 const todoPanel=useRef<HTMLElement>(null);
 const net=network?partnerData:null;
 const waiting:Row[]=pendingOrders(net);
 const shares:Row[]=net?.connected&&!net.stale&&Array.isArray(net.partnershipTasks)?net.partnershipTasks:[];
 const openFunds=useOpenFunds();
 const funds:Row[]=net?.connected&&!net.stale&&Array.isArray(net.financeTasks)?net.financeTasks:[];
 const pendingCount=waiting.length+shares.length+funds.length;
 function showPending(){
  setFilter('协作');
  requestAnimationFrame(()=>{
    const list=todoPanel.current?.querySelector('.bw-list');
    if(list)list.scrollTop=0;
    todoPanel.current?.scrollIntoView({block:'start'});
    todoPanel.current?.querySelector<HTMLButtonElement>('.bw-filter button[aria-pressed=true]')?.focus({preventScroll:true});
  })
 }
 const projects:Row[]=calc.projects.filter((p:Row)=>projectBucket(p)==='进行中');
 useEffect(()=>{
   let live=true;
   const poll=async()=>{if(document.hidden||!live)return;
    const fl=window.filmledger;
    if(rights)await fl.agency.overview().then((v:Row)=>{if(live)setCrm(v)}).catch(()=>{if(live)setCrm({error:true})});
    if(live)setLoading(false)
   };
   setLoading(true);poll();const t=setInterval(poll,120000);document.addEventListener('visibilitychange',poll);return()=>{live=false;clearInterval(t);document.removeEventListener('visibilitychange',poll)}
 },[rights,cycle]);
 const leads=(crm?.leads||[]).filter((r:Row)=>r.status==='open');
 const opp=(crm?.opportunities||[]).filter((r:Row)=>!['won','lost'].includes(r.stage));
 const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
 const inbox:{type:string,text:string,desc:string,day:string,run:()=>void,id?:string}[]=[];
 const push=(type:string,text:string,desc:string,day:string,run:()=>void)=>inbox.push({type,text,desc,day,run});
 for(const r of leads)push('商务',r.title||r.person||'未命名线索','跟进线索 · '+r.source,r.followUpDate,()=>sales({view:'leads'}));
 for(const r of opp)push('商务',r.title,'跟进商机 · '+r.owner,r.followUpDate,()=>sales({view:'opportunities',opportunityId:r.id}));
 for(const item of funds)inbox.push({type:'协作',id:'finance-'+item.id,text:item.title,desc:'资金与收益 · '+item.label,day:'',run:()=>openFunds(item.id,/待汇款|核对到账/.test(item.label)?'往来':'费用')});
 for(const item of shares){
   inbox.push({type:'协作',id:'partnership-'+item.id,text:item.title,desc:'项目合伙 · '+item.label,day:'',run:()=>onPartnership(item.id)});
 }
 for(const j of waiting){
   const incoming=j.to===net.me.code;
   const needed=pendingLabel(j,net.me.code);
   const project=calc.projects.find((p:Row)=>p.id===j.projectId)?.name||j.projectView?.name;
   const name=j.title||project||'未命名委托';
   const desc=[needed,incoming?j.fromName:j.toName,project!==name?project:''].filter(Boolean).join(' · ');
   const day=['paid','approved'].includes(j.status)?j.payDue:j.due;
   inbox.push({type:'协作',id:j.id,text:name,desc,day,run:()=>onOrder(j.id)});
 }
 for(const r of records.filter((v:Row)=>v.kind==='projectPlan'))for(const task of r.tasks||[]){
   if(task.done||task.archived)continue;
   const p=projects.find(p=>p.id===r.projectId);if(p)push('项目',task.title,p.name,task.endDate||task.startDate,()=>detail(p))
 }
 for(const p of calc.projects)if(p.ar>0)push('财务',p.name,'应收余额 ¥'+money(p.ar),'',()=>detail(p));
 for(const r of calc.issues.filter((i:Row)=>i.level==='error'||i.level==='warn'))push('财务',r.text,'月结核对 · '+month,'',()=>go('tax'));
 const chinaDay=taxToday();
 const tax=React.useMemo(()=>calc.settings.taxReminders?taxDashboard(records,{month,today:chinaDay,calc}):null,[records,calc,month,chinaDay]);
 if(tax&&month<=chinaDay.slice(0,7)){
  const {missingCount,missingFen,pendingCount}=tax.evidence;
  if(missingCount)push('财务',missingCount+' 笔成本待补凭证 · ¥'+money(missingFen),'截至 '+tax.evidence.asOf+' · 查看催票清单','',()=>go('tax'));
  if(pendingCount)push('财务',pendingCount+' 笔进项待确认',month+' · 核对抵扣资格和税差','',()=>go('tax'));
 }
 for(const item of tax?.events||[]){
  if(item.done||item.status==='later')continue;
  inbox.push({id:'tax-'+item.id,type:'财务',text:item.title,desc:item.period+' · '+item.source+(item.days<0?' · 待核实':''),day:item.dueDate,run:()=>go('tax')});
 }
 inbox.sort(compareInbox);
 const todos=inbox.filter(i=>filter==='全部'||filter===i.type);
 const incomplete=records.length<2||!calc.settings.taxConfirmed;
 const helpItems=[
   {title:'完善公司资料',text:'有旧账请先在此迁入期初，再录入业务',ok:!!calc.settings.taxConfirmed,fn:()=>go('settings')},
   ...(rights?[{title:'记下客户线索',text:'先记需求，赢单时再建立正式项目',ok:!!crm?.leads?.length||!!crm?.opportunities?.length,fn:()=>sales({view:'leads',quickAdd:true})}]:[]),
   {title:'建立制作项目',text:'选择客户，填入项目名称与预算',ok:!!calc.projects.length,fn:()=>open('project')},
   ...(network?[{title:'连接协作网络',text:'选填 · 收到邀请后再加入即可',ok:net?.connected,fn:()=>go('network')}]:[])
 ];
 const items=[['期末应收',calc.balance.receivable,'contacts'],['本月确认收入',calc.pl.revenue,'reports'],['本月项目毛利',calc.pl.grossProfit,'reports'],['期末银行账面',calc.balance.bank,'entries']];
 return <div className="bw-home">
 <div className="bw-hd"><div><div className="bw-date">{today.replaceAll('-',' / ')}　{new Date().toLocaleDateString('zh-CN',{weekday:'long',timeZone:'Asia/Shanghai'})}</div><div className="bw-heading-line"><h1>工作台</h1>{pendingCount>0&&<button className="bw-count-alert" type="button" aria-controls="bw-todo-panel" onClick={showPending}><Handshake aria-hidden="true"/>协作待处理 {pendingCount}</button>}</div></div>
 <div className="bw-actions">{rights&&<button onClick={()=>sales({view:'leads',quickAdd:true})}><UserRoundPlus/>记线索</button>}<button onClick={()=>open('entry')}><Wallet/>记收支</button><button className="accent" onClick={()=>open('project')}><Plus/>新建项目</button></div></div>
 <section className="bw-bar">
 <div className="bw-label"><b>经营概况</b><label><CalendarDays/><input type="month" aria-label="核算月份" max="2100-12" min={calc.settings.startDate.slice(0,7)} value={month} onChange={e=>e.target.value&&setMonth(e.target.value)}/></label></div>
 <div className="bw-kpis">{items.map(([name,value,page])=><button onClick={()=>go(page)} key={name}><span>{name}<ArrowUpRight/></span><strong><em>¥</em>{money(value||0)}</strong></button>)}</div>
 </section>
 {incomplete&&calc.projects.length===0?<section className="bw-box bw-steps"><div className="bw-label"><h2>开始使用</h2><span>资料可分次完善</span></div><div>{helpItems.map((i,k)=><button key={i.title} onClick={i.fn}><i>{i.ok?<Check/>:k+1}</i><b>{i.title}</b><span>{i.text}</span></button>)}</div></section>:null}
 {agenda}<div className="bw-columns">
 <section className="bw-box" id="bw-todo-panel" ref={todoPanel}><div className="bw-label"><h2>待处理 <small>{inbox.length}</small></h2><button aria-label="刷新待办" title="刷新待办" onClick={()=>{reload(id=>id+1);net?.reload?.()}}><RefreshCw className={loading||net?.pending?'spin':''}/></button></div>
 <div className="bw-filter">{['全部','协作','商务','项目','财务'].filter(x=>x!=='商务'||rights).filter(x=>x!=='协作'||network).map(x=><button aria-pressed={x===filter} key={x} onClick={()=>setFilter(x)}>{x}{x==='协作'&&pendingCount>0&&<span className="bw-count-number">{pendingCount}</span>}</button>)}</div>
 {crm?.error&&<p className="bw-msg">商务数据暂时无法刷新。</p>}
 {(net?.error||net?.stale)&&<p className="bw-msg" role="status">协作待办暂未同步，请检查网络后刷新。</p>}
 <div className="bw-list" key={filter}>{todos.map((t,i)=><button className={t.type==='协作'?'bw-order-task':undefined} key={t.id||i} type="button" onClick={t.run}><i>{t.type}</i><div><b>{t.text}</b><small>{t.desc}</small></div><span className={t.day&&t.day<today?'bw-late':''}>{t.day===today?'今天':t.day?.slice(5)||''}</span><ChevronRight/></button>)}{!todos.length&&<p className="bw-empty">{loading||net?.pending?'正在同步待办…':(net?.error||net?.stale)&&(filter==='协作'||filter==='全部')?'等待协作数据更新':'当前没有待处理事项'}</p>}</div>
 </section>
 <section className="bw-box"><div className="bw-label"><h2>进行中的项目 <small>{projects.length}</small></h2><button onClick={()=>go('projects')}>全部项目 <ArrowRight/></button></div>
 <div className="bw-list">{projects.map(p=><div key={p.id} className="bw-project"><button onClick={()=>detail(p)}><div><b>{p.name}</b><small>{p.code} · {projectStage(p.id,records)} · 预算 {cents(p.budget)?Math.round(p.cost/cents(p.budget)*100)+'% 已用':'待定'}</small></div></button>{network&&<button className="bw-send" onClick={()=>collaborate(p.id)}>委托伙伴</button>}</div>)}
 {!projects.length&&<div className="bw-first"><FolderOpen size={26}/><b>还没有进行中的项目</b><p>从商机赢单转入，也可以直接新建。</p><button onClick={()=>open('project')}>新建项目 <ArrowRight/></button></div>}</div></section>
 </div>
 <div className="bw-footer">{network&&<><button onClick={()=>go('drive')}>工作云盘 <ChevronRight/></button></>}{rights&&<button onClick={()=>sales({view:'opportunities'})}>商机 {opp.length} · 待跟进线索 {leads.length} <ChevronRight/></button>}<button onClick={()=>bill()}>项目报销单 <ChevronRight/></button>{network&&<button onClick={()=>go('network')}><Handshake/>{net?.connected?'我的协作 · '+net.me.code:'协作网络'}<ChevronRight/></button>}<button onClick={()=>go('tax')}>税务与月结 <ChevronRight/></button></div>
 </div>
}