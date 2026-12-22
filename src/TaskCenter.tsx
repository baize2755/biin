import {useCallback,useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Sparkles,FolderSync,ListChecks, X, CheckCircle2, Clock3, FileText, LoaderCircle, Users, OctagonAlert, ChevronRight, RefreshCw} from 'lucide-react';
import {listTasks,getTask,taskAction,removeTask,type AITask} from './aiTasks';


const statusText={running:'处理中',queued:'排队中',failed:'待处理',cancelled:'已停止',done:'已完成'};
const active=(t:AITask)=>t.status==='running'||t.status==='queued';
const time=(dt:number)=>new Date(dt).toLocaleString('zh-CN',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
function detail(t:AITask,now:number){
 if(t.kind==='assessment')return t.error||(active(t)?'自动整理项目总览、预算与组队建议。':'已填入项目草稿，可直接修改。');
 if(t.kind==='naming')return t.error||t.progress||(active(t)?'正在整理云盘文件与标签。':'整理已结束，打开云盘查看记录。');
 if(t.status==='queued')return '前面还有同类任务，轮到后自动开始。';
 if(t.status==='running'){
  const seconds=Math.max(0,Math.floor((now-(t.startedAt||now))/1000));
  return '已用 '+(seconds>=60?Math.floor(seconds/60)+' 分 ':'')+seconds%60+' 秒 · '+(seconds>=45?'仍在等待，可切换页面。':t.kind==='planner'?'正在整理分工、档期和报价':'正在提取票号、金额和税额');
 }
 if(t.kind==='planner'&&t.error&&/orders\[\d+\]\.code/.test(t.error))return '该草稿的伙伴编号重复或超出所选范围。请点「查看与重试」，确认候选伙伴后重试豆包。';
 if(t.error)return t.error;
 if(t.source==='pdf-text')return '已用 PDF 原文提取字段，未采用模型结果。请核对原件。';
 return t.kind==='planner'?'方案已生成，核对后再发出委托。':'识别已完成，等你核对后再记账。'
}
export default function TaskCenter({open}:{open:(t:AITask)=>void}){
 const dialog=useRef<HTMLDialogElement>(null),counter=useRef(0);
 const [show,toggle]=useState(false),[rows,update]=useState<AITask[]>([]),[filter,select]=useState('全部');
 const [error,warn]=useState(''),[offline,network]=useState(''),[pending,lock]=useState(''),[confirm,ask]=useState(''),[now,setNow]=useState(Date.now);
 const [tip,setTip]=useState('');
 const prior=useRef<Map<string,string>>(new Map());
 const refresh=useCallback(async()=>{
  const n=++counter.current;
  try{
   const items=await listTasks();if(n!==counter.current)return;
   const fresh=items.find(t=>['queued','running'].includes(prior.current.get(t.id)||'')&&!active(t)&&!t.seen);
   const changed=items.some(t=>t.kind==='assessment'&&prior.current.get(t.id)!==t.status);
   prior.current=new Map(items.map(t=>[t.id,t.status]));
   window.dispatchEvent(new CustomEvent('baice-task-list',{detail:items}));
   if(changed)window.dispatchEvent(new Event('baice-assessments-change'));
   update(items);network('');
   if(fresh&&fresh.kind!=='assessment')setTip((fresh.kind==='planner'?'协作方案':fresh.kind==='naming'?'云盘整理':'票据识别')+(fresh.status==='done'?'已完成':'需要处理'));
  }catch(e:any){if(n===counter.current)network(e.message||'连接暂时中断。')}
 },[]);
 const working=rows.filter(active).length,arrived=rows.filter(t=>!active(t)&&!t.seen).length;
 const reveal=useCallback(()=>{warn('');ask('');select('全部');setTip('');toggle(true);void refresh()},[refresh]);
 useEffect(()=>{
  const onChange=()=>void refresh();
  window.addEventListener('baice-open-tasks',reveal);window.addEventListener('baice-tasks-change',onChange);
  window.addEventListener('focus',onChange);window.addEventListener('online',onChange);
  onChange();
  return()=>{counter.current++;window.removeEventListener('baice-open-tasks',reveal);window.removeEventListener('baice-tasks-change',onChange);window.removeEventListener('focus',onChange);window.removeEventListener('online',onChange)}
 },[refresh,reveal]);
 useEffect(()=>{
  const handle=setInterval(()=>{if(!document.hidden)void refresh()},working?2100:show?6000:45000);
  return()=>clearInterval(handle)
 },[refresh,working,show]);
 useEffect(()=>{if(!tip)return;const h=setTimeout(()=>setTip(''),5500);return()=>clearTimeout(h)},[tip]);
 useEffect(()=>{
  if(!show)return;
  const el=dialog.current!;el.showModal();setNow(Date.now());
  const h=setInterval(()=>setNow(Date.now()),1000);
  return()=>{clearInterval(h);el.close()}
 },[show]);
 async function action(t:AITask,method:'open'|'cancel'|'remove'){
  if(pending)return;
  lock(t.id);warn('');
  try{
   if(method==='open'){
    const job=await getTask(t.id);
    open(job);toggle(false);setTip('');
    if(!active(job))void taskAction(t.id,'seen').catch(()=>{});
   }else if(method==='remove')await removeTask(t.id);
   else await taskAction(t.id,'cancel');
   ask('');void refresh()
  }catch(e:any){warn(e.message||'暂时无法操作，请稍后重试。')}
  finally{lock('')}
 }
 const sections=['全部','进行中','已完成','待处理'];
 const visible=rows.filter(t=>filter==='全部'||(filter==='进行中'?active(t):filter==='已完成'?t.status==='done':['failed','cancelled'].includes(t.status)));
 const Indicator=working?LoaderCircle:ListChecks;
 return <>
 <button type="button" aria-label="AI 任务" title="AI 任务" className={'at-open'+(working?' is-active':'')} onClick={reveal}><Indicator size={17} className={working?'spin':''}/><span>AI 任务</span>{(working+arrived)>0&&<b>{working+arrived}</b>}</button>
 {tip&&!show&&createPortal(<button className="at-tip" onClick={reveal} role="status"><ListChecks size={17}/>{tip}<ChevronRight size={15}/></button>,document.body)}
 {show&&createPortal(<dialog ref={dialog} aria-label="AI 任务队列" className="at-dialog" onCancel={e=>{e.preventDefault();toggle(false)}} onClick={e=>{if(e.target===dialog.current)toggle(false)}}>
 <div className="at-body"><header><div><h2>AI 任务</h2><p>可关闭业务窗口，完成后再回来核对。</p></div>
 <button title="刷新" aria-label="刷新任务" onClick={()=>{warn('');void refresh()}}><RefreshCw size={16}/></button>
 <button aria-label="关闭任务队列" onClick={()=>toggle(false)}><X size={19}/></button></header>
 <nav>{sections.map(s=><button key={s} aria-pressed={filter===s} onClick={()=>{select(s);ask('');warn('')}}>{s}{s==='进行中'&&working?' '+working:''}</button>)}</nav>
 {(error||offline)&&<div role="alert" className="at-error">{error||offline}</div>}
 <section>{!visible.length&&!offline?<div className="at-empty"><ListChecks size={28}/><strong>{filter==='全部'?'暂时没有任务':'暂无'+filter+'的任务'}</strong><span>项目评估、组队规划、票据识别和云盘整理会自动出现在这里。</span></div>:visible.map(t=>{
 const Icon=t.kind==='assessment'?Sparkles:t.kind==='planner'?Users:t.kind==='naming'?FolderSync:FileText,State=t.status==='done'?CheckCircle2:t.status==='failed'?OctagonAlert:Clock3;
 return <article key={t.id} data-state={t.status}>
 <div className="at-row"><div className="at-kind"><Icon size={18}/></div><div><small>{t.kind==='assessment'?'项目评估':t.kind==='planner'?'AI 组队':t.kind==='naming'?'云盘整理':'票据识别'} · {time(t.createdAt)}</small><strong>{t.title||'未命名任务'}</strong></div><span className="at-state"><State size={13}/>{statusText[t.status]}</span></div>
 <p>{detail(t,now)}</p>
 {confirm===t.id?<footer><span>{active(t)?'停止后可重新处理':t.kind==='naming'?'移除这条整理记录？文件保留。':t.kind==='assessment'?'移除任务记录及组队编辑草稿？项目总览和预算保留。':'移除任务及未保存的草稿？'}</span><button onClick={()=>ask('')}>返回</button><button className="at-remove" disabled={!!pending} onClick={()=>action(t,active(t)?'cancel':'remove')}>{active(t)?'确认停止':'确认移除'}</button></footer>:
 <footer><button disabled={!!pending} onClick={()=>ask(t.id)}>{active(t)?'停止':'移除'}</button>
 <button className="at-view" disabled={!!pending} onClick={()=>action(t,'open')}>{t.kind==='assessment'?'查看项目':t.kind==='naming'?(active(t)?'查看进度':'查看整理'):t.status==='done'?'查看结果':active(t)?'返回填写':'查看与重试'}<ChevronRight size={14}/></button></footer>}
 </article>
 })}</section><div className="at-note">任务记录保留 7 天，项目总览和预算随项目保留。请保持工作台服务运行，退出服务会中断处理。</div></div>
 </dialog>,document.body)}
 </>
}
