import {useEffect,useRef,useState,type CSSProperties} from 'react';
import {useNavigationRail} from './useNavigationRail';
import {
 ArrowLeftRight, Banknote, BookUser, BriefcaseBusiness, Calculator, CalendarDays, ChartNoAxesCombined,
 CircleHelp, Clapperboard, FileText, FolderOpen, HardDrive, LayoutDashboard, LockKeyhole, Network,
 Package, PanelLeftClose, PanelLeftOpen, ReceiptText, Settings2, X, type LucideIcon
} from 'lucide-react';

type Destination = [id:string,icon:LucideIcon];
const GROUPS:{label:string;items:Destination[]}[]=[
 {label:'日常',items:[['overview',LayoutDashboard],['calendar',CalendarDays]]},
 {label:'业务与协作',items:[['crm',BriefcaseBusiness],['projects',FolderOpen],['network',Network],['contracts',FileText],['contacts',BookUser]]},
 {label:'财务管理',items:[['entries',ArrowLeftRight],['invoices',ReceiptText],['people',Banknote],['assets',Package],['reports',ChartNoAxesCombined],['tax',Calculator]]},
 {label:'成员',items:[['accounts',LockKeyhole]]}
];
const TOOLS:Destination[]=[['drive',HardDrive],['settings',Settings2],['guide',CircleHelp]];
interface Props {
 page:string; home:string; titles:Record<string,string[]>; cloud:boolean; logo?:string;
 name:string; allowed:string[]; move:(id:string)=>void;
 pending:number; checks:number; mobileOpen:boolean; onClose:()=>void;
 switchMode?:()=>void; demo:boolean;
}
export default function WorkspaceNavigation({page,home,titles,cloud,logo,name,allowed,move,pending,checks,mobileOpen,onClose,switchMode,demo}:Props){
 const rail=useNavigationRail();
 const [hint,setHint]=useState<{top:number;label:string}|null>(null);
 function describe(target:EventTarget|null){
  if(!rail.compact||mobileOpen||rail.dragging||!(target instanceof Element))return;
  const button=target.closest('button');
  const label=button?.getAttribute('aria-label');
  if(!button||!label)return;
  const rect=button.getBoundingClientRect();
  const count=button.querySelector('[hidden]')?.textContent;
  setHint({top:Math.max(22,Math.min(window.innerHeight-22,rect.top+rect.height/2)),label:count?label+' · '+count:label});
 }
 useEffect(()=>setHint(null),[mobileOpen,rail.compact,rail.dragging,page]);
 const drawer=useRef<HTMLElement>(null);
 const close=useRef<HTMLButtonElement>(null);
 const groups=GROUPS.map(g=>({...g,items:g.items.filter(([id])=>allowed.includes(id))})).filter(g=>g.items.length);
 const tools=TOOLS.filter(([id])=>allowed.includes(id));
 useEffect(()=>{
   if(!mobileOpen)return;
   const previous=document.activeElement as HTMLElement|null;
   const previousOverflow=document.body.style.overflow;
   const query=window.matchMedia('(max-width:760px)');
   if(!query.matches){onClose();return}
   const resized=()=>{if(!query.matches)onClose()};
   const keydown=(event:KeyboardEvent)=>{
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();onClose();return}
    if(event.key!=='Tab'||!drawer.current)return;
    const nodes=drawer.current.querySelectorAll<HTMLElement>('button:not([disabled]),a[href]');
    const first=nodes[0],last=nodes[nodes.length-1];
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus()}
    if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus()}
   };
   document.body.style.overflow='hidden';
   query.addEventListener('change',resized);
   document.addEventListener('keydown',keydown,true);
   close.current?.focus({preventScroll:true});
   return()=>{
    query.removeEventListener('change',resized);
    document.removeEventListener('keydown',keydown,true);
    document.body.style.overflow=previousOverflow;
    if(query.matches&&previous?.isConnected)previous.focus({preventScroll:true});
   };
 },[mobileOpen,onClose]);
 useEffect(()=>{
   const box=drawer.current?.querySelector('.ws34-list');
   const current=box?.querySelector('button[aria-current="page"]');
   if(box&&current){
    const a=box.getBoundingClientRect(),b=current.getBoundingClientRect();
    if(b.top<a.top||b.bottom>a.bottom)current.scrollIntoView({block:'nearest'});
   }
 },[page,mobileOpen,rail.compact]);
 return <>
  <aside id="workspace-navigation" className={'sidebar ws34'+(mobileOpen?' open':'')} ref={drawer}
   style={{'--rail-width':rail.width+'px'} as CSSProperties} data-compact={rail.compact} data-dragging={rail.dragging}
   aria-label="工作台导航" role={mobileOpen?'dialog':undefined} aria-modal={mobileOpen||undefined}>
   <div className="ws34-heading">
    <a className="brand" aria-label={name} title={name} href={'#'+home} onClick={e=>{e.preventDefault();move(home)}}>
     <span className={'brand-mark'+(logo?' custom-logo':'')}>{logo?<img src={logo} alt=""/>:cloud?<svg width="27" height="27" viewBox="0 0 40 40" aria-hidden="true"><path d="M4 29 13 8 M14 33 25 5 M27 26 33 14" fill="none" stroke="currentColor" strokeWidth="5.1" strokeLinecap="round"/></svg>:<Clapperboard size={23}/>}</span>
     <div>{name}<small>{cloud?'广告公司经营工作台':'FILMLEDGER'}</small></div>
    </a>
    <button type="button" className="rail-toggle" aria-controls="workspace-sections" aria-expanded={!rail.compact}
      title={rail.compact?'展开侧栏':'收起侧栏'} aria-label={rail.compact?'展开侧栏':'收起侧栏'} onClick={rail.toggle}>
     {rail.compact?<PanelLeftOpen size={18}/>:<PanelLeftClose size={18}/>}
    </button>
    <button type="button" className="ws34-close" ref={close} onClick={onClose} aria-label="关闭导航"><X size={18}/></button>
   </div>
   <nav id="workspace-sections" aria-label="工作空间"
    onPointerOver={event=>describe(event.target)} onPointerOut={()=>setHint(null)}
    onFocus={event=>describe(event.target)} onBlur={()=>setHint(null)}
    onKeyDown={event=>{if(event.key==='Escape')setHint(null)}}>

    <div className="ws34-list" onScroll={()=>setHint(null)}>
     {groups.map(({label,items})=>
      <div key={label} role="group" aria-label={label} className={'ws34-group'+(label==='成员'?' ws34-members':'')}>
       {!(label==='日常'||label==='成员')&&<span className="ws34-label" aria-hidden="true">{label}</span>}
       {items.map(([id,Icon])=>{
         const count=id==='network'?pending:id==='tax'?checks:0;
         const note=count>0?count+(id==='network'?' 项协作待处理':' 项账务提醒'):'';
         return <button type="button" key={id} onClick={()=>move(id)} aria-label={titles[id][0]}
          aria-describedby={count>0?'ws34-count-'+id:undefined} className={page===id?'active':''} aria-current={page===id?'page':undefined}>
          <Icon size={17} aria-hidden="true"/><span>{titles[id][0]}</span>
          {count>0&&<><span className={'nav-count'+(id==='network'?' ws34-urgent':'')} title={note} aria-hidden="true">{count>99?'99+':count}</span><span hidden id={'ws34-count-'+id}>{note}</span></>}
         </button>
       })}
      </div>)}
    </div>
    {switchMode&&<button type="button" className="ws34-switch" aria-label={demo?'回到正式账套':'切换账套'} onClick={()=>{onClose();switchMode()}}><ArrowLeftRight size={15}/><span>{demo?'回到正式账套':'切换账套'}</span></button>}
    {tools.length>0&&<div role="group" aria-label="常用工具" className="sidebar-bottom baice-sidebar-tools ws34-tools">
     {tools.map(([id,Icon])=>{
       const current=id===page||(id==='settings'&&page==='website');
       return <button type="button" key={id} onClick={()=>move(id)}
        aria-label={titles[id][0]} className={current?'side-tool selected':'side-tool'}
        aria-current={current?(id===page?'page':'location'):undefined}>
        <Icon size={19} aria-hidden="true"/><span>{titles[id][0]}</span>
       </button>
     })}
    </div>}
   </nav>
   <div className="rail-grip" role="separator" tabIndex={0} aria-orientation="vertical"
    aria-controls="workspace-navigation" aria-label="调整侧栏宽度"
    aria-describedby="rail-help" title="拖动调整宽度，双击恢复默认" {...rail.separator}/>
   <span hidden id="rail-help">左右方向键调整宽度，回车收起或展开，双击恢复默认。</span>
  </aside>
  {hint&&<span className="rail-hint" aria-hidden="true" style={{top:hint.top}}>{hint.label}</span>}
  {mobileOpen&&<div className="nav-scrim" onClick={onClose} aria-hidden="true"/>}
 </>;
}
