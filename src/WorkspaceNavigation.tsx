import {useEffect,useRef} from 'react';
import {
 ArrowLeftRight, Banknote, BookUser, BriefcaseBusiness, Calculator, CalendarDays, ChartNoAxesCombined,
 CircleHelp, Clapperboard, FileText, FolderOpen, HardDrive, LayoutDashboard, LockKeyhole, Network,
 Package, ReceiptText, Settings2, X, type LucideIcon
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
 },[page,mobileOpen]);
 return <>
  <aside id="workspace-navigation" className={'sidebar ws34'+(mobileOpen?' open':'')} ref={drawer}
   aria-label="工作台导航" role={mobileOpen?'dialog':undefined} aria-modal={mobileOpen||undefined}>
   <div className="ws34-heading">
    <a className="brand" title={name} href={'#'+home} onClick={e=>{e.preventDefault();move(home)}}>
     <span className={'brand-mark'+(logo?' custom-logo':'')}>{logo?<img src={logo} alt=""/>:cloud?<svg width="24" height="24" viewBox="0 0 40 40" aria-hidden="true"><path d="m20 6-8 12h5l-7 9h20l-7-9h5L20 6zm0 13v15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/><circle cx="31" cy="8" r="1.8" fill="#d2ad6f"/></svg>:<Clapperboard size={23}/>}</span>
     <div>{name}<small>{cloud?'广告公司经营工作台':'FILMLEDGER'}</small></div>
    </a>
    <button type="button" className="ws34-close" ref={close} onClick={onClose} aria-label="关闭导航"><X size={18}/></button>
   </div>
   <nav aria-label="工作空间">
    <div className="ws34-list">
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
    {switchMode&&<button type="button" className="ws34-switch" aria-label="切换账套" onClick={()=>{onClose();switchMode()}}><ArrowLeftRight size={15}/>{demo?'回到正式账套':'切换账套'}</button>}
    {tools.length>0&&<div role="group" aria-label="常用工具" className="sidebar-bottom baice-sidebar-tools ws34-tools">
     {tools.map(([id,Icon])=>{
       const current=id===page||(id==='settings'&&page==='website');
       return <button type="button" key={id} onClick={()=>move(id)}
        title={titles[id][0]} aria-label={titles[id][0]} className={current?'side-tool selected':'side-tool'}
        aria-current={current?(id===page?'page':'location'):undefined}>
        <Icon size={19} aria-hidden="true"/><span>{titles[id][0]}</span>
       </button>
     })}
    </div>}
   </nav>
  </aside>
  {mobileOpen&&<div className="nav-scrim" onClick={onClose} aria-hidden="true"/>}
 </>;
}
