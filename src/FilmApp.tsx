import AttachmentPeek from './AttachmentPeek';
import LeadShareNotice from './LeadShare';
import WorkspaceStar from './WorkspaceStar';
import {TaxReminderBadge,TaxReminderSettings} from './TaxReminderDesk';
import {taxProfileForMonth,withPrivateTaxRows} from '../lib/tax-reminders.mjs';
import {JointFinance,FinanceHighlight} from './JointFinance';
import {TaxCityFields} from './TaxPortals';
import {taxPortalFor} from '../lib/tax-portals.mjs';
import CategoryField from './CategoryField';
import {categoryName} from '../lib/categories.mjs';
import BrandLogo,{useBrandLogo} from './BrandLogo';
import CalendarDesk,{CalendarMini} from './CalendarDesk';
import {ProjectPartners,usePartnerData,partnerBudget} from './ProjectPartners';
import ProjectMaterials from './ProjectMaterials';
import ProjectPlanner from './ProjectPlanner';
import {AssessmentAction,ProjectAssessment} from './ProjectAssessment';
import TaskCenter from './TaskCenter';
import {closeEntryTasks,type AITask} from './aiTasks';
import AssistantSettings from './AssistantSettings';
import CompanyServices,{CompanyField,CompanyAccess,ContactReports} from './CompanyServices';
import UpdateDesk from './UpdateDesk';
import BackupDesk from './BackupDesk';
import WorkspaceHome from './WorkspaceHome';
import {PitchButton,PitchDialog} from './PitchDesk';
import OpcNetwork from './OpcNetwork';
import {ProjectBudget,type BudgetDraft} from './PartnershipBudget';
import TaxDesk from './TaxDesk';
import Drive from './Drive';
import WebsiteBuilder from './WebsiteBuilder';
import OpeningDesk from './OpeningDesk';
import {AssetAccess,AssetButton,adoptedFile} from './AssetButton';
import {openingBlocked} from '../lib/opening.mjs';
import {openingBalance} from '../lib/ledger.mjs';
import {Network,LogOut,PanelsTopLeft} from 'lucide-react';
import WorkspaceNavigation from './WorkspaceNavigation';
import {SettingsIndex} from './SettingsIndex';
import './workbench-focus.css';
import OpcGuide from './OpcGuide';
import {pendingOrders} from '../lib/order-inbox.mjs';
const standalone=!!(window as any).BAICE_STANDALONE;
import ProjectAddons,{ContractAmount} from './ProjectAddons';
import {projectContractAmounts} from '../lib/project-addons.mjs';
import AgencyCRM from './AgencyCRM';
import AgencyAccounts from './AgencyAccounts';
import AssignedProjects from './AssignedProjects';
import {BusinessWorkspace,ProjectPosition} from './BusinessWorkspace';
import {projectBucket,projectStage} from './ProjectDisplay';
import ProjectLifecycle,{uploadProjectFile} from './ProjectLifecycle';
'use client';
import {ReviewButton,ReviewSheet} from './IncomingReview';
import ContractCenter from './ContractCenter';
import ReimbursementCenter from './ReimbursementCenter';
import {PARTY_KEYS} from '../lib/contracts.mjs';
import OfflineControls from './OfflineControls';
import ReceiptResult from './ReceiptResult';
import {startTask,waitTask,saveTaskDraft,removeTask} from './aiTasks';
import {restoreReceiptDraft,receiptIssue} from './receiptDraft';
import {mergeReceiptFields,receiptSuggestions} from '../lib/receipts.mjs';
import React,{useState,useEffect,useMemo,useRef} from 'react';
import { Clapperboard, FolderOpen, ArrowLeftRight, Users, ReceiptText, ChartNoAxesCombined, Plus, Search, ChevronDown, ChevronRight, ArrowUpRight, ArrowDownLeft, X, Check, CheckCircle2, CircleAlert, Info, Download, Upload, MoreHorizontal, Wallet, Landmark, TrendingUp, FileText, Copy, Trash2, Pencil, RefreshCw, LockKeyhole, UnlockKeyhole, CalendarDays, Play, ArrowRight, Paperclip, Layers, Menu, CloudCheck, CloudOff, LoaderCircle, Printer, Package, ShieldCheck, CheckCheck, Filter, ExternalLink, RotateCcw, Banknote, Calculator, Bell, Dot } from 'lucide-react';
import { VERSION,DEFAULTS,ACCOUNTS,TYPES,typeInfo,cents,yuan,money,monthOf,monthEnd,addMonth,calculate,validateRecord,demoRecords,recordDates } from '../lib/ledger.mjs';
type Row = Record<string,any>;
type MemberIdentity = {assignedProjects?:string[]; id?:string; source?:string; role?:string; roles?:string[]; permissions?:string[]; name?:string; displayName?:string; username?:string; isWorkspaceOwner?:boolean};
type Page = 'calendar'|'drive'|'website'|'network'|'accounts'|'crm'|'contracts'|'overview'|'projects'|'entries'|'contacts'|'people'|'invoices'|'assets'|'reports'|'tax'|'settings'|'guide';
const PAGE_TITLES:any={calendar:['全局日历','查看排期和项目档期'],drive:['工作云盘','作品、项目资料与私人文件'],website:['门户网站','用能力和作品搭建对外主页'],network:['协作网络','同伙伴直接发起委托，跟进交付和对账。'],accounts:['账号与权限','按职责授权，并为外部身份指定所属公司。'],crm:['商务与客户','客户、报价、制作和结算共享同一个项目。'],contracts:['合同中心','一份原件，一条项目线，管理每次签约与履约。'],overview:['工作台','把创作留给你，把账目理清楚。'],projects:['项目管理','从第一笔定金，到最后一笔结算。'],entries:['收支与报销','选对场景，剩下的交给账本。'],contacts:['合作方','谁欠公司，公司欠谁，一眼看清。'],people:['工资与劳务','正式员工与独立劳务，分别记录。'],invoices:['发票与凭证','发票、抵扣、附件，各有着落。'],assets:['固定资产','记录设备原值，按月自动计算折旧。'],reports:['财务报表','从真实业务，自动汇成每一张报表。'],tax:['税务与月结','先检查、再核对，最后锁定月份。'],settings:['公司与设置','管理品牌、门户、工作台偏好和账务设置。'],guide:['使用指南','查看工作台的常用操作。']};
const prettyMonth=(m:string)=>m.replace('-',' 年 ')+' 月';
function Badge({children,tone='neutral'}:{children:React.ReactNode,tone?:string}){return <span className={'badge '+tone}>{children}</span>}
function Empty({icon:Icon=FolderOpen,title,description,action,label}:{icon?:any,title:string,description?:string,action?:()=>void,label?:string}){return <div className="empty"><span className="empty-icon"><Icon size={25}/></span><h3>{title}</h3><p>{description}</p>{action&&<button className="button primary" onClick={action}><Plus size={15}/>{label||'立即添加'}</button>}</div>}
function Note({children,tone='info'}:{children:React.ReactNode,tone?:string}){return <div className={'note '+tone}><Info size={16}/><div>{children}</div></div>}
const balanceTitles=['客户应收','供应商预付','其他应收 / 备用金','供应商应付','客户预收','其他应付'];
function Amount({value,className=''}:{value:number,className?:string}){return <span className={'amount '+className}>{money(value)}</span>}
const newId=()=>typeof crypto.randomUUID==='function'?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
const nowDate=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
const today=(m:string)=>nowDate().startsWith(m)?nowDate():m+'-01';
function download(name:string,text:string,type='text/plain;charset=utf-8'){if(window.filmledger){return window.filmledger.saveReport({name,text}).catch((e:any)=>{window.alert(e.message);return {canceled:true}});}const url=URL.createObjectURL(new Blob([text],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function csv(name:string,headers:any[],rows:any[][]){const esc=(x:any)=>{let s=String(x??'');if(/^[=+@\t\r]/.test(s)||(/^\-/.test(s)&&!/^\-?\d+(\.\d+)?$/.test(s)))s="'"+s;return '"'+s.replaceAll('"','""')+'"'};download(name,'\uFEFF'+[headers,...rows].map(r=>r.map(esc).join(',')).join('\r\n'),'text/csv;charset=utf-8');}
function parseCSV(text:string){const out:string[][]=[];let row:string[]=[],s='',q=false;for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(q&&text[i+1]==='"'){s+='"';i++;}else q=!q;}else if(c===','&&!q){row.push(s);s='';}else if((c==='\n'||c==='\r')&&!q){if(c==='\r'&&text[i+1]==='\n')i++;row.push(s);if(row.some(Boolean))out.push(row);row=[];s='';}else s+=c;}if(q)throw Error('CSV引号未闭合');row.push(s);if(row.some(Boolean))out.push(row);return out;}
export default function FilmApp(){
 const [page,setPage]=useState<Page>(()=>window.filmledger?.cloud&&!standalone?'crm':'overview'),[month,setMonth]=useState(nowDate().slice(0,7)),[mode,setMode]=useState('real'),[formal,setFormal]=useState<Row[]>([]),[demo,setDemo]=useState<Row[]>([]),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[revision,setRevision]=useState(0),[syncError,setSyncError]=useState(''),[toast,setToast]=useState(''),[modal,setModal]=useState<Row|null>(null),[search,setSearch]=useState(''),[filterProject,setFilterProject]=useState(''),[filterType,setFilterType]=useState(''),[tab,setTab]=useState(''),[menuOpen,setMenuOpen]=useState(false),[mobileNav,setMobileNav]=useState(false),[detail,setDetail]=useState<Row|null>(null),[audit,setAudit]=useState<Row[]>([]),[confirm,setConfirm]=useState<Row|null>(null),[importing,setImporting]=useState<Row|null>(null),[noticeOpen,setNoticeOpen]=useState(false),[installPrompt,setInstallPrompt]=useState<any>(null);
 const [taxTarget,setTaxTarget]=useState('');
 useEffect(()=>{if(page!=='tax')setTaxTarget('')},[page]);
 function openTax(id:string){
  if(!canPage('tax'))return;
  setTaxTarget(id);
  setPage('tax');
 }
 const [caseMode,setCaseMode]=useState(true);
 const [caseRoot,setCaseRoot]=useState('');
 const [categoryFilter,setCategoryFilter]=useState('');
 const [orderTab,setOrderTab]=useState(false);
 const [projectFilter,setProjectFilter]=useState('进行中');
 const [driveProject,setDriveProject]=useState(''),[showProfile,setShowProfile]=useState(false);
 const [statementAI,setStatementAI]=useState(false);
 const [budgetSeed,carryBudget]=useState<BudgetDraft>();
 useEffect(()=>{if(page!=='network')carryBudget(undefined)},[page]);
 const [networkProject,setNetworkProject]=useState(''),[crmStart,setCrmStart]=useState<any>(undefined);
 const [agencyProject,setAgencyProject]=useState(''),[agencyBook,setAgencyBook]=useState('');
 const cloud=!!window.filmledger?.cloud;
 const [identity,setIdentity]=useState<MemberIdentity|null>(null);
 const [identityReady,setIdentityReady]=useState(!cloud);
 const native=identity?.source==='local';
 const nativeRights=native?(identity?.permissions||[]):undefined;
 const right=(id:string)=>!native||!!nativeRights?.includes(id);
 const manageAccounts=!!identity&&(native?right('accounts.manage'):identity.role==='admin');
 const seeFinance=right('finance.read'), writeFinance=seeFinance&&right('finance.write');
 const seeProject=right('project.read');
 const useCRM=right('sales.read')||right('procurement.read')||right('delivery.read');
 const canLink=!!(cloud&&mode==='real'&&native&&identity?.roles?.includes('admin')&&manageAccounts&&right('settings.manage')&&seeFinance&&right('procurement.approve'));
 // Session-local only. A new identity or a different access level gets an empty calendar.
 const scheduleMemory=useMemo(()=>({current:null}),[identity,canLink,seeProject]);
 // A committed settings change supersedes the tax rows of a warm agenda immediately.
 // Keep all other appointments and the original revision until the full refresh returns.
 const calendarTax=useMemo(()=>canLink&&seeProject&&!loading&&!syncError?
   {revision,apply:(events:Row[])=>withPrivateTaxRows(events,formal)}:undefined,
   [canLink,seeProject,loading,syncError,revision,formal]);
 const [modalTask,setModalTask]=useState<AITask>();
 const taskAccess=!!(canLink&&standalone&&(identity?.isWorkspaceOwner??identity?.username==='admin')&&writeFinance&&seeProject);
 useEffect(()=>{if(!modal)setModalTask(undefined)},[modal]);
 function viewTask(task:AITask){
  if(modal||saving)throw Error('请先收起当前表单，再查看其他任务。');
  if(task.kind==='assessment'){
   const project=calc.projects.find((p:Row)=>p.id===task.input?.projectId);
   if(!project)throw Error('请刷新项目列表，核对原项目是否仍然存在。');
   const planner=task.result?.planner;
   if(task.draft?.orders&&planner){
    const saved={...task,kind:'planner',input:planner.input,result:planner.result};
    setDetail(null);
    window.dispatchEvent(new CustomEvent('open-project-planner',{detail:{assessment:true,task:saved,taskId:task.id}}));
   }else setDetail(project);
   return
  }
  if(task.kind==='naming'){
   setDetail(null);
   const w=window as any;
   w.BAICE_OPEN_NAMING=true;w.BAICE_OPEN_NAMING_ID=task.id;
   if(page==='drive')window.dispatchEvent(new Event('open-drive-naming'));
   else{setDriveProject('');setPage('drive')}
   return
  }
  if(task.kind==='planner'){
   setDetail(null);
   window.dispatchEvent(new CustomEvent('open-project-planner',{detail:{task,taskId:task.id}}));return
  }
  const d=task.draft,r=d?.initial;
  if(!r||r.kind!=='entry'||r.id!==task.input.recordId)throw Error('未找到对应业务草稿。');
  const existing=formal.find(row=>row.id===r.id);
  const clean=(row:Row)=>JSON.stringify(Object.entries(row).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b)));
  if(d.existing?(!existing||clean(existing)!==clean(r)):!!existing)
    throw Error('这笔业务已保存、变更或删除。请到业务记录核对，旧草稿不会覆盖已有记录。');
  setDetail(null);setCaseRoot(d.caseRoot||'');setModalTask(task);setModal(r)
 }
 const logo=useBrandLogo(canLink);
 const addonRoute=useRef<Row|null>(null);
 const [studioSheet,showStudio]=useState<{review?:boolean;projectId?:string;leadId?:string;id?:string;network?:boolean}>();
 const [focusDay,focusCalendar]=useState<{day:string;event?:string}>();
 const [insightPitch,focusPitch]=useState(false);
 useEffect(()=>{if(page!=='calendar')focusCalendar(undefined);if(page!=='network')focusPitch(false)},[page]);
 const [materialProject,showMaterials]=useState(''),[openOrder,pickOrder]=useState('');
 const partnerData=usePartnerData(canLink,()=>load(true));
 const [openPartnership,pickPartnership]=useState('');
 const jumpPartnership=(id:string)=>{setNetworkProject('');setShowProfile(false);setOrderTab(false);pickOrder('');pickPartnership(id);setDetail(null);setPage('network')};
 const jumpOrder=(id:string)=>{setNetworkProject('');setShowProfile(false);setOrderTab(true);pickOrder(id);setDetail(null);setPage('network')};
 const plan=(id='')=>window.dispatchEvent(new CustomEvent('open-project-planner',{detail:{projectId:id}}));
 useEffect(()=>{if(page!=='network'){pickOrder('');pickPartnership('')}if(page!=='projects')showMaterials('')},[page]);
 useEffect(()=>{const e=()=>{if(canLink){setDetail(null);setPage('settings');setTimeout(()=>{const a=document.getElementById('assistant-settings') as HTMLDetailsElement|null;if(a){a.open=true;a.scrollIntoView({block:'center'})}},160)}};window.addEventListener('open-assistant-settings',e);return()=>window.removeEventListener('open-assistant-settings',e)},[canLink]);
 const customHome=cloud&&mode==='real'&&native&&writeFinance;
 useEffect(()=>{
  let fresh=true;
  const changed=(event:Event)=>{
   const available=(event as CustomEvent<boolean>).detail;
   if(typeof available==='boolean'){fresh=false;setStatementAI(available)}
  };
  if(standalone)window.addEventListener('baice-ai-changed',changed);
  if(canLink&&page==='settings')(window as any).filmledger.openingStatus().then((s:any)=>{if(fresh)setStatementAI(!!s.aiReady)}).catch(()=>{if(fresh)setStatementAI(false)});
  return()=>{fresh=false;window.removeEventListener('baice-ai-changed',changed)};
 },[canLink,page]);
 const projectDrive=(id:string)=>showMaterials(id);
 const collaborate=(id:string)=>{setShowProfile(false);setOrderTab(false);setNetworkProject(id);setDetail(null);setPage('network')};
 const canPage=(p:string)=>p==='calendar'?canLink&&seeProject:['network','drive','website'].includes(p)?canLink:p==='accounts'?manageAccounts:p==='crm'?cloud&&useCRM:p==='projects'?seeProject||seeFinance:p==='settings'?right('settings.manage')&&seeFinance:p==='guide'?true:seeFinance;
 const workspacePage:Page=customHome?'overview':useCRM?'crm':seeProject?'projects':seeFinance?'overview':'accounts';
 const portalAvailable=!!identity&&(native||manageAccounts);
 const limitedProject=native&&!seeFinance;
 const assignedStaff=native&&identity?.roles?.some(role=>role==='employee'||role==='contractor');
 const allowedPages=Object.keys(PAGE_TITLES).filter(canPage);
 const closeNavigation=React.useCallback(()=>setMobileNav(false),[]);
 function navigate(id:string){
  if(!allowedPages.includes(id))return;
  setAgencyProject('');setAgencyBook('');setCrmStart(undefined);pickOrder('');setNetworkProject('');
  setDriveProject('');setShowProfile(false);setOrderTab(false);setMobileNav(false);setPage(id as Page);
  setMenuOpen(false);setNoticeOpen(false);
  window.scrollTo({top:0,behavior:'instant'});
 }
 useEffect(()=>{
  if(!cloud)return;
  let live=true;
  const pull=()=>window.filmledger?.accounts?.session?.();
  Promise.resolve(pull()).then((session:any)=>{
    if(!live)return;
    if(session?.actor)setIdentity(session.actor);
  }).catch(()=>{}).finally(()=>{if(live)setIdentityReady(true);});
  return()=>{live=false;};
 },[cloud]);
 useEffect(()=>{
  if(!identityReady||!cloud)return;
  if(native&&!useCRM&&!seeProject&&!seeFinance&&!manageAccounts){window.location.replace('/ledger/portal/');return;}
  if(!canPage(page)){setDetail(null);setLifecycle(null);setPage(workspacePage);}
 },[identity,identityReady,page,cloud]);
 const [lifecycle,setLifecycle]=useState<Row|null>(null);
 const [reimbursements,setReimbursements]=useState<{id:string}|null>(null);
 const importRef=useRef<HTMLInputElement>(null);const busyRef=useRef(false);const formalRevision=useRef(0);const [contractVisit,newContractVisit]=useState(0);const [contractProject,setContractProject]=useState('');const [contractRoute,setContractRoute]=useState<Row|null>(null);
 const records=mode==='demo'?demo:formal;
 const currentDate=nowDate();
 const contractsByProject=useMemo(()=>projectContractAmounts(records,currentDate),[records,currentDate]);
 const calc:any=useMemo(()=>calculate(records as any,month),[records,month]);const settings=calc.settings;
 const vatProfile=useMemo(()=>taxProfileForMonth(records,month),[records,month]);
 const smallVat=vatProfile.vatType==='small';
 const quarterlyVat=vatProfile.vatType==='general'&&vatProfile.vatCycle==='quarter';
 const vatPeriod=quarterlyVat?'本月':'本期';
 useEffect(()=>{if(standalone)document.title=(settings.workspaceName||'独立工作台')+' · '+PAGE_TITLES[page][0]},[page,settings.workspaceName]);
 function bookOrder(job:Row){
  if(job.linkedEntry){
   const entry=records.find(r=>r.kind==='entry'&&r.id===job.linkedEntry&&r.projectId===job.projectId);
   if(entry)edit(entry);else notify('当前项目中未找到关联流水。');
   return;
  }
  const old=records.find(r=>r.kind==='entry'&&r.opcOrderId===job.id);
  if(old){notify('这笔委托已登记，已打开原记录。');edit(old);return}
  const found=records.find(r=>r.kind==='contact'&&r.name===job.partnerName);
  const draft=found?null:{kind:'contact',id:newId(),role:job.incoming?'客户':'供应商',name:job.partnerName};
  open('entry',{amount:(job.amountCents/100).toFixed(2),type:job.incoming?'sale_ar':'vendor_ap',projectId:records.find(r=>r.kind==='project'&&r.id===job.projectId)?.id||'',contactId:found?.id||draft?.id,contactDraft:draft,memo:'委托 '+job.title+' · '+job.partnerName+' ('+job.partnerCode+')',opcOrderId:job.id});
 }

 const opening:any=useMemo(()=>page==='reports'?openingBalance(records as any,month):null,[records,month,page]);
 const notify=(s:string)=>{setToast(s);setTimeout(()=>setToast(''),4200)};
 async function load(background:boolean=false){if(!background)setLoading(true);setSyncError('');try{let rows:Row[]=[],cursor='',rev:number|undefined;for(;;){const res=await fetch('/api/data'+(cursor?'?cursor='+encodeURIComponent(cursor):''),{cache:'no-store'});const data:any=await res.json();if(!res.ok)throw Error(data.error||'暂时无法连接');if(rev!==undefined&&rev!==data.revision)throw Error('读取期间账套有更新，请重新刷新。');rev=data.revision;rows.push(...data.records);if(!data.next)break;cursor=data.next;}const nextRevision=rev||0;if(nextRevision>=formalRevision.current){formalRevision.current=nextRevision;setFormal(rows);setRevision(nextRevision);}}catch(e:any){setSyncError(e.message);}finally{if(!background)setLoading(false);}}
 useEffect(()=>{
  if(!standalone)return;
  const refresh=(event:Event)=>{
   if((event as CustomEvent).detail==='markTax')void load(true);
  };
  window.addEventListener('biin-mobile-saved',refresh);
  return()=>window.removeEventListener('biin-mobile-saved',refresh);
 },[]);
 useEffect(()=>{window.filmledger?.getUI().then((x:any)=>{if(x.month)setMonth(x.month)});load();if(!standalone)try{const p=localStorage.getItem('filmledger-demo-v1');setDemo(p?JSON.parse(p):demoRecords());}catch{setDemo(demoRecords());}const h=window.location.hash.slice(1);if(PAGE_TITLES[h]&&(h!=='crm'||cloud))setPage(h as Page);},[]);
 useEffect(()=>{if(page!=='contracts')setContractRoute(null);window.location.hash=page;setSearch('');setFilterProject(page==='entries'?agencyBook:'');setFilterType('');setTab('');setMobileNav(false);setDetail(page==='projects'?addonRoute.current:null);addonRoute.current=null;},[page,agencyBook]);
 useEffect(()=>{if(demo.length)localStorage.setItem('filmledger-demo-v1',JSON.stringify(demo));},[demo]);
 useEffect(()=>{const listener=(e:KeyboardEvent)=>{if(e.key==='Escape'){if(document.querySelector('dialog[open]'))return;if(!saving&&modal?.kind==='entry'&&!confirm){window.dispatchEvent(new Event('dismiss-entry-task'));return}if(!saving){setModal(null);setDetail(null);setConfirm(null);setImporting(null);}setMenuOpen(false);setNoticeOpen(false);}if((e.ctrlKey||e.metaKey)&&e.key==='k'){e.preventDefault();document.querySelector<HTMLInputElement>('.global-search input')?.focus();}};window.addEventListener('keydown',listener);return()=>window.removeEventListener('keydown',listener);},[saving,modal,confirm]);
 async function mutate(ops:Row[],reason=''){if(native&&!writeFinance){notify('当前账号没有财务写入权限。');return false;}if(busyRef.current)return false;busyRef.current=true;setSaving(true);try{if(mode==='demo'){let n=[...demo];for(const op of ops){const r=op.record;if(op.action==='save'){const errs=validateRecord(r,[...n.filter(x=>x.id!==r.id),r]);if(errs.length)throw Error(errs.join('；'));}n=n.filter(x=>x.id!==r.id);if(op.action!=='delete')n.push(r);}setDemo(n);}else{if(syncError)throw Error('本机账套读取失败，请重新读取或从完整备份恢复。');const res=await fetch('/api/data',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ops,revision,reason})});const b:any=await res.json();if(!res.ok){if(res.status===409)await load(true);throw Error(b.error||'保存失败');}if(b.revision>=formalRevision.current){formalRevision.current=b.revision;setFormal(current=>{
 let updated=[...current];for(const op of ops){updated=updated.filter(x=>x.id!==op.record.id);if(op.action!=='delete')updated.push(b.records?.find((r:Row)=>r.id===op.record.id)||op.record);}
 return updated;
});setRevision(b.revision);}
 if(taskAccess&&ops.some(op=>op.action==='save'&&op.record?.kind==='project'))window.dispatchEvent(new Event('baice-tasks-change'));
 }return true;}catch(e:any){notify(e.message);return false;}finally{setSaving(false);busyRef.current=false;}}
 function open(kind:string,seed:Row={}){if(native&&!writeFinance){notify('当前账号没有录入财务资料的权限。');return;}setCaseRoot('');if(page==='entries'&&agencyBook&&kind==='entry'&&!seed.projectId)seed={...seed,projectId:agencyBook};let r:Row={kind,id:newId(),...seed};const doc='YW-'+month.replace('-','')+'-'+String(records.filter(x=>x.kind==='entry'||x.kind==='labor'||x.kind==='adjustment').length+1).padStart(4,'0');if(kind==='entry')r={date:today(month),doc,type:'sale_ar',amount:'',rate:settings.rate,vat:'',deductible:false,evidence:'待补',...r};if(kind==='project')r={code:'保存后自动分配',name:'',contract:'',rate:settings.rate,budget:'',status:'制作中',...r};if(kind==='contact')r={role:'客户',...r};if(kind==='employee')r={joinDate:today(month),resident:'居民个人',...r};if(kind==='payroll')r={month,payDate:'',gross:'',personalSocial:0,personalFund:0,special:0,otherDeduction:0,exempt:0,employerSocial:0,employerFund:0,relief:0,actualPit:'',...r};if(kind==='labor')r={date:today(month),doc,gross:'',invoiceVat:0,category:'项目',batch:month+'-连续摄影',actualPit:'',evidence:'待补',...r};if(kind==='asset')r={useDate:today(month),life:36,residual:0,...r};if(kind==='adjustment')r={date:today(month),doc,lines:[{account:'6602',debit:'',credit:''},{account:'2202',debit:'',credit:''}],...r};if(kind==='settings')r={...settings,id:'settings',kind};if(kind==='taxPeriod')r={month,adjustment:0,otherTaxes:0,priorLoss:'',vatSales:'',...records.find(x=>x.kind==='taxPeriod'&&x.month===month),...r,id:'tax-'+month};setModal(r);}
 // The mobile bridge can only navigate. Use the current workspace's records,
 // permission checks, draft protection and normal confirmation path.
 useEffect(()=>{
  if(!native||mode!=='real'||!identity?.id)return;
  function openProjectAction(event:Event){
   const {operation,id,actor}=(event as CustomEvent).detail||{};
   // These embedded editors retain drafts even after focus leaves the field.
   if(document.querySelector('.wa34-connect input[type="password"]:not(:placeholder-shown),[data-biin-draft="pending"]'))return;
   if(actor!==identity?.id||!actor||!event.cancelable||saving||loading||syncError||busyRef.current||
     modal||lifecycle||detail||importing||reimbursements||materialProject||!(window as any).BiinMobile?.canLeave())return;
   const project=records.find(row=>row.kind==='project'&&row.id===id);
   if(event.type==='biin-open-studio-action'){
    if(studioSheet||typeof id!=='string'||id.length>160)return;
    if(operation==='sourceProject'){
      if(!seeProject||!canPage('projects')||!project)return;
      navigate('projects');
      if(page==='projects'&&!agencyBook)setDetail(project);else addonRoute.current=project;
    }else if(operation==='opportunities'){
      if(!right('sales.read')||id!=='opportunities')return;
      navigate('crm');setCrmStart({view:'opportunities',stamp:crypto.randomUUID()});
    }else if(['sourceEntries','sourceTax','sourceReports'].includes(operation)){
      const dest=operation==='sourceEntries'?'entries':operation==='sourceTax'?'tax':'reports';
      const period=(event as CustomEvent).detail.period;
      if(!canPage(dest)||!seeFinance||typeof period!=='string'||!/^20\d\d-(0[1-9]|1[012])$/.test(period))return;
      if(dest==='entries'&&id&&(!seeProject||!project))return;
      navigate(dest);setMonth(period);
      if(dest==='entries'){setAgencyBook(id);setFilterProject(id);setCaseMode(false)}
      if(dest==='tax')openTax(id);
    }else if(operation==='day'){
      if(!canLink||!seeProject||!/^20\d\d-\d\d-\d\d$/.test(id))return;
      navigate('calendar');focusCalendar({day:id});
    }else if(operation==='proof'){
      if(!canPage('tax')||!/^20\d\d-(0[1-9]|1[012])$/.test(id))return;
      navigate('tax');setMonth(id);openTax('evidence');
    }else if(operation==='sharedPitch'||operation==='localPitch'){
      if(!canLink||!writeFinance||!seeProject||!right('sales.approve')||!right('sales.read')||!id)return;
      showStudio({id,network:operation==='sharedPitch'});
    }else if(operation==='schedule'){
      if(!canLink||!seeProject||!right('project.write')||!id)return;
      navigate('calendar');focusCalendar({day:'',event:id});
    }else if(operation==='lead'||operation==='timeline'){
      if(!id||!right('sales.read'))return;
      navigate('crm');setCrmStart({view:'leads',targetLead:id,timeline:operation==='timeline',stamp:crypto.randomUUID()});
    }else if(operation==='review'){
      if(!taskAccess||id&&!project)return;
      newContractVisit(n=>n+1);setContractProject(id);setContractRoute(null);navigate('contracts');
      showStudio({review:true,projectId:id});
    }else if(operation==='pitch'||operation==='projectPitch'){
      if(!canLink||!writeFinance||!seeProject||!right('sales.approve')||!right('sales.read')||!id)return;
      if(operation==='pitch'){navigate('crm');setCrmStart({view:'leads'});showStudio({leadId:id})}
      else {if(!project)return;navigate('projects');showStudio({projectId:id})}
    }else return;
    event.preventDefault();return;
   }
   if(operation!=='create'&&!project){void load(true);return}
   switch(operation){
    case 'entry':
     if(!writeFinance||!project)return;
     navigate('projects');
     open('entry',{projectId:project.id,contactId:project.contactId||''});
     break;
    case 'contracts':
     if(!seeFinance||!project)return;
     newContractVisit(count=>count+1);setContractProject(project.id);setContractRoute(null);navigate('contracts');
     break;
    case 'lifecycle':
     if(!(seeProject||seeFinance)||!project)return;
     navigate('projects');setLifecycle({projectId:project.id});
     break;
    case 'edit':
     if(!writeFinance||!project)return;
     navigate('projects');edit(project);
     break;
    case 'create':
     if(!writeFinance)return;
     navigate('projects');open('project');
     break;
    default:return;
   }
   event.preventDefault();
  }
  function focusNativePeriod(event:Event){
   const {section,month:target,id}=(event as CustomEvent).detail||{};
   if(!event.cancelable||!native||loading||saving||busyRef.current||syncError||modal||detail||studioSheet||lifecycle||
      !seeFinance||page!==section||!['entries','reports'].includes(page)||!canPage(page)||
      typeof target!=='string'||!/^20\d\d-(0[1-9]|1[012])$/.test(target)||typeof id!=='string')return;
   if(id&&(!seeProject||page!=='entries'||!records.some(r=>r.kind==='project'&&r.id===id)))return;
   setMonth(target);
   if(page==='entries'){setAgencyBook(id);setFilterProject(id);setCaseMode(false)}
   event.preventDefault();
  }
  window.addEventListener('biin-native-period',focusNativePeriod);
  window.addEventListener('biin-open-project-action',openProjectAction);
  window.addEventListener('biin-open-studio-action',openProjectAction);
  return()=>{window.removeEventListener('biin-native-period',focusNativePeriod);window.removeEventListener('biin-open-project-action',openProjectAction);window.removeEventListener('biin-open-studio-action',openProjectAction)};
 });
 function openReimbursements(id=''){setModal(null);setReimbursements({id});}
 function edit(r:Row){setCaseRoot('');
  const linked=r.reimbursementId||records.find(bill=>bill.kind==='projectReimbursement'&&bill.payment?.entryId===r.id)?.id;
  if(linked&&window.filmledger?.reimbursements){openReimbursements(linked);return;}
  setModal(structuredClone(r));
 }
 function remove(r:Row){setConfirm({title:'删除这条记录？',description:'对应分录与报表会重新计算。正式账套会保留删除记录；已月结的业务需先反结账。',reason:true,run:async(reason:string)=>{if(await mutate([{action:'delete',record:r}],reason)){if(taskAccess&&r.kind==='entry')void closeEntryTasks(r.id).catch(()=>{});setModal(null);setDetail(null);notify('记录已删除，相关报表已更新');}}});}
 async function save(r:Row,contact?:Row){const recognizeTimeline=r.kind==='project'&&r.pendingTimelineFileId&&formal.find(x=>x.id===r.id)?.pendingTimelineFileId!==r.pendingTimelineFileId;const link=caseRoot&&r.kind==='entry'&&!records.some(x=>x.id===r.id)?[{action:'save',record:{id:newId(),kind:'businessLink',rootId:caseRoot,entryId:r.id}}]:[];const ok=await mutate([...(contact?[{action:'save',record:contact}]:[]),{action:'save',record:r},...link]);if(ok){if(taskAccess&&r.kind==='entry')void closeEntryTasks(r.id).catch(()=>{});setCaseRoot('');setModal(null);if(recognizeTimeline&&mode==='real')setLifecycle({projectId:r.id,pendingFileId:r.pendingTimelineFileId});notify(mode==='demo'?'练习记录已保存 · 不影响正式账套':'已保存 · 分录与报表同步更新');}}
 function changeMode(){setAgencyBook('');setAgencyProject('');setMode(mode==='real'?'demo':'real');setMonth('2026-11');setPage('overview');setDetail(null);setModal(null);setMenuOpen(false);notify(mode==='real'?'已进入独立练习账套，里面都是示例数据':'已回到正式账套');}
 async function backup(){const outcome=await download(`片场账本_${mode==='demo'?'练习':'正式'}_${nowDate()}.json`,JSON.stringify({app:'filmledger',version:VERSION,mode,exportedAt:new Date().toISOString(),records},null,2),'application/json');if(outcome?.canceled)return;notify(standalone?'已导出账务 JSON。含附件的整套备份请由主账号在「工作台与备份」导出。':'已导出账务 JSON。含附件的完整备份请使用“本机数据与完整备份”。');setMenuOpen(false);}

 useEffect(()=>{if(window.filmledger)window.filmledger.setUI({month}).catch(()=>{});},[month]);
 const entries=records.filter(r=>r.kind==='entry'&&monthOf(r.date)===month&&(!agencyBook||page!=='entries'||r.projectId===agencyBook));
 const matches=(r:Row)=>!search||Object.values(r).some(v=>typeof v==='string'&&v.toLowerCase().includes(search.toLowerCase()))||[...records.filter(x=>x.kind==='project'||x.kind==='contact')].some(x=>[r.projectId,r.contactId].includes(x.id)&&x.name?.includes(search));
 const label=(id:string)=>records.find(r=>r.id===id)?.name||'—';
 function exportEntries(){csv(`收支明细_${month}.csv`,['日期','内部单据号','业务类型','项目','合作方','金额（元）','税率（%）','票面税额（空为自动）','可抵扣','发票号码','凭证状态','摘要'],entries.map(r=>[r.date,r.doc,typeInfo(r.type)?.[1],label(r.projectId),label(r.contactId),r.amount,r.rate,r.vat,r.deductible?'是':'否',r.invoice,r.evidence,r.memo]));}
 async function importFile(file:File){try{const text=await file.text();let incoming:Row[]=[];if(file.name.endsWith('.json')){const p=JSON.parse(text);if(p.app!=='filmledger'||!Array.isArray(p.records))throw Error('这不是片场账本的数据备份文件。');if(p.mode==='demo'&&mode==='real')throw Error('练习备份不能导入正式账套。请切换练习账套。');if(p.records.some((r:Row)=>r.kind==='opening'))throw Error('含期初余额的账套请通过完整备份还原，不能拆分导入。');if(p.records.some((r:Row)=>r.kind==='projectReimbursement'||r.reimbursementId))throw Error('项目报销单需使用含原件的完整备份.flbackup迁移。');if(p.records.some((r:Row)=>r.kind==='contractTemplate'||r.kind==='contractEvent'&&r.attachments?.length))throw Error('此JSON包含合同原件引用。请用包含原件的完整备份.flbackup迁移或恢复合同账套。');incoming=p.records.map((r:Row)=>({...r,...(r.attachments?.length?{attachments:[],note:[r.note,'从JSON迁移：凭证原件需在本机重新添加'].filter(Boolean).join('；')}: {})}));}else{const rows=parseCSV(text.replace(/^\uFEFF/,''));const headers=['日期','内部单据号','业务类型','项目编号','合作方','金额','税率','票面税额','可抵扣','发票号码','凭证状态','摘要'];if(rows[0]?.slice(0,6).join('|')!==headers.slice(0,6).join('|'))throw Error('请使用“收支导入模板”的列标题。');for(let i=1;i<rows.length;i++){const x=Object.fromEntries(headers.map((h,k)=>[h,rows[i][k]||'']));const type=TYPES.find(t=>t[1]===x.业务类型);if(!type)throw Error(`第${i+1}行：业务类型不匹配`);const p=records.find(r=>r.kind==='project'&&r.code===x.项目编号);const c=records.find(r=>r.kind==='contact'&&r.name===x.合作方);if(x.项目编号&&!p)throw Error(`第${i+1}行：请先建立项目 ${x.项目编号}`);if(!c)throw Error(`第${i+1}行：请先登记合作方 ${x.合作方}`);incoming.push({id:newId(),kind:'entry',date:x.日期,doc:x.内部单据号,type:type[0],projectId:p?.id||'',contactId:c.id,amount:x.金额,rate:x.税率,vat:x.票面税额,deductible:x.可抵扣==='是',invoice:x.发票号码,evidence:x.凭证状态||'待补',memo:x.摘要});}}
 const duplicateIds=new Set<string>();for(const r of incoming){if(duplicateIds.has(r.id))throw Error('导入文件内有重复记录编号');duplicateIds.add(r.id);}
 const skipped=incoming.filter(r=>records.some(x=>x.id===r.id));const fresh=incoming.filter(r=>!records.some(x=>x.id===r.id));const merged=[...records,...fresh];for(const r of fresh){const e=validateRecord(r,merged);if(e.length)throw Error((r.doc||r.name||r.kind)+'：'+e.join('；'));}const order:any={settings:0,contact:1,project:2,projectAddon:3,employee:3,contract:3,entry:4,labor:5,payroll:6,adjustment:7,asset:8,businessLink:9,taxPeriod:10,close:11};fresh.sort((a,b)=>(order[a.kind]||0)-(order[b.kind]||0));setImporting({fresh,skipped:skipped.length,name:file.name});
 }catch(e:any){notify(e.message);}finally{if(importRef.current)importRef.current.value='';}}
 async function runImport(){if(!importing)return;const list=importing.fresh;let done=0;try{if(mode==='demo'){setDemo([...demo,...list]);done=list.length;}else{let rev=revision;for(let i=0;i<list.length;i+=100){const chunk=list.slice(i,i+100);const res=await fetch('/api/data',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:rev,importing:true,ops:chunk.map((r:Row)=>({action:'save',record:r}))})});const b:any=await res.json();if(!res.ok)throw Error(b.error);rev=b.revision;done+=chunk.length;}await load();}setImporting(null);notify(`已导入${done}条新记录`);}catch(e:any){await load();setImporting(null);notify(`已导入${done}条，后续停止：${e.message}。可修正后重新导入，已存在编号会跳过。`);}finally{setSaving(false);}}
 const locked=records.some(r=>r.kind==='close'&&r.month===month&&r.locked);
 const projectOptions=records.filter(r=>r.kind==='project').map(r=>[r.id,r.code+' · '+r.name]);
 function reportExport(){const b=calc.balance;csv(`财务报表参考_${month}.csv`,['报表 / 项目','本月或期末（元）','本年累计（元）'],[['利润表','',''],...profitRows(calc.pl).map(([l,k]:any)=>[l,yuan(calc.pl[k]),yuan(calc.ytd[k])]),['资产负债表','',''],...balanceRows(b).map(([l,v]:any)=>[l,yuan(v),'']),['资产负债差额',yuan(b.diff),'']]);}
 const alerts=calc.issues.filter((i:Row)=>i.level!=='info');
 if(cloud&&(!identityReady||(native&&!canPage(page))))return <main className="baice-session-opening"><LoaderCircle size={19} className="spin"/>正在打开你的工作区</main>;
 return <CompanyAccess.Provider value={!!(canLink&&identity?.isWorkspaceOwner)}><AssetAccess.Provider value={canLink}><JointFinance records={formal} code={canLink&&writeFinance&&seeProject?partnerData?.me?.code||'':''} onPosted={()=>void load(true)}><div data-biin-studio={native&&mode==='real'&&standalone?'1':undefined} data-biin-projects={native&&mode==='real'?'1':undefined} className={'app-shell'+(cloud?' baice-shell':'')+(native?' baice-native':'')+(page==='accounts'||page==='crm'?' baice-focus':'')}>
 <WorkspaceNavigation page={page} home={cloud?workspacePage:'overview'} titles={PAGE_TITLES}
  cloud={cloud} logo={canLink?logo?.url:undefined} name={cloud?(settings.workspaceName||'独立工作台'):'片场账本'}
  allowed={allowedPages} move={navigate} pending={canLink?pendingOrders(partnerData).length+(partnerData?.partnershipTasks?.length||0)+(partnerData?.financeTasks?.length||0):0}
  checks={alerts.length} mobileOpen={mobileNav} onClose={closeNavigation}
  demo={mode==='demo'} switchMode={seeFinance&&!standalone?changeMode:undefined}/>
 <main className="main-shell">
 <header className="topbar"><button className="icon-button mobile-menu" aria-label="打开导航" aria-controls="workspace-navigation" aria-expanded={mobileNav} onClick={()=>setMobileNav(true)}><Menu size={21}/></button><div className="breadcrumb"><span>{page==='website'?'公司与设置':'工作空间'}</span><ChevronRight size={14} aria-hidden="true"/><b>{PAGE_TITLES[page][0]}</b></div>{['projects','entries','contacts','people','invoices','assets'].includes(page)&&<div className="global-search"><Search size={16}/><input aria-label="搜索当前页面" placeholder="搜索当前页面…" value={search} onChange={e=>setSearch(e.target.value)}/><kbd>Ctrl K</kbd></div>}{seeFinance&&!loading&&!syncError&&<TaxReminderBadge records={records} onOpen={()=>{navigate('tax');setTab('tax');requestAnimationFrame(()=>document.querySelector('.tr29')?.scrollIntoView({block:'start'}))}}/>}{taskAccess&&<TaskCenter open={viewTask}/>}<WorkspaceStar key={JSON.stringify([identity?.id,mode,identity?.roles,identity?.permissions,identity?.assignedProjects])} remote={native&&mode==='real'}
 account={identity?.id||''} projectId={lifecycle?.projectId||(detail?.kind==='project'?detail.id:undefined)}
 projectName={detail?.kind==='project'?detail.name:records.find(r=>r.kind==='project'&&r.id===lifecycle?.projectId)?.name}
 go={(source,period)=>{
   const {page:dest,id}=source;
   if(!allowedPages.includes(dest)){notify('当前账号无法打开此来源。');return}
   if(source.pitch&&id&&(dest==='crm'||dest==='network')){
    showStudio({id,network:dest==='network'});
    return;
   }
   const endMonth=source.month||period?.split(' 至 ').at(-1)?.slice(0,7);
   if(endMonth&&/^20\d\d-(0[1-9]|1[012])$/.test(endMonth)&&['entries','reports','tax'].includes(dest))setMonth(endMonth);
   navigate(dest);
   if(dest==='crm')setCrmStart({view:id==='opportunities'?'opportunities':'leads',
       ...(source.timeline&&id?{timeline:true,targetLead:id}:{}),stamp:crypto.randomUUID()});
   if(dest==='network')focusPitch(true);
   if(dest==='calendar'&&/^20\d\d-\d\d-\d\d$/.test(id))focusCalendar({day:id});
   if(dest==='tax')openTax(id);
   if(dest==='entries'&&id){setAgencyBook(id);setFilterProject(id);setCaseMode(false)}
   if(dest==='projects'&&id){
    const row=records.find(r=>r.kind==='project'&&r.id===id);
    if(row){if(page==='projects'&&!agencyBook)setDetail(row);else addonRoute.current=row}
    else setLifecycle({projectId:id});
   }
 }} page={lifecycle?'lifecycle':reimbursements?'reimbursements':detail?.kind==='project'?'project':page} form={modal?.kind}/>{seeFinance&&<button className="icon-button bell" title="待处理提醒" aria-expanded={noticeOpen} onClick={()=>setNoticeOpen(!noticeOpen)} aria-label="待处理提醒"><Bell size={19}/>{alerts.length>0&&<i/>}</button>}<span className="bw-spacer"/>{native&&<button className="icon-button bw-logout" title="退出账号" aria-label="退出账号" onClick={async()=>{try{await window.filmledger.accounts.logout();location.replace('/ledger/access/')}catch{notify('退出失败，请重试')}}}><LogOut size={17}/></button>}{portalAvailable&&!standalone&&<a className="baice-portal-link"  href="/ledger/portal/">门户</a>}<span className="avatar">{(identity?.name||'柏').slice(0,1)}</span></header>
 <div className="content">
 {cloud&&identityReady&&!!identity?.id&&mode==='real'&&<LeadShareNotice account={identity.id} allowed={canLink&&right('sales.read')&&right('sales.write')} open={()=>{
    navigate('crm');setCrmStart({view:'leads',quickAdd:true,stamp:crypto.randomUUID()});
 }}/>}
 {cloud&&(window as any).BAICE_PREVIEW&&<div className="baice-preview-banner" role="status"><Info size={15}/>独立演示环境 · 使用虚构客户和项目，不连接公司生产数据。</div>}
 {mode==='demo'&&<div className="demo-bar"><Play size={15}/><span><b>练习账套</b> · 10.6 万元宣传片案例，任何修改都不影响正式数据。</span><button onClick={changeMode}>回到正式账套 <ArrowRight size={14}/></button></div>}
 {mode==='real'&&syncError&&<div className="connection-error"><CloudOff size={18}/><span>{syncError}</span><button onClick={()=>load()}>重新读取</button>{!standalone&&<button onClick={changeMode}>先体验练习账套</button>}</div>}
 {page!=='guide'&&page!=='crm'&&page!=='accounts'&&page!=='network'&&page!=='drive'&&page!=='website'&&page!=='calendar'&&!(page==='overview'&&customHome)&&!(page==='projects'&&limitedProject)&&<div className="page-heading"><div><div className="eyebrow">YOUR PRODUCTION, IN BALANCE</div><h1>{PAGE_TITLES[page][0]}{locked&&<Badge tone="green"><LockKeyhole size={11}/>已月结</Badge>}</h1><p>{page==='invoices'&&smallVat?'按简易计税核对发票、凭证与附件。':PAGE_TITLES[page][1]}</p></div><div className="heading-actions"><label className="period"><CalendarDays size={16}/><input aria-label="查看月份" type="month" min={monthOf(settings.startDate)} max="2100-12" value={month} onChange={e=>{if(e.target.value)setMonth(e.target.value)}}/></label><div className="dropdown-wrap"><button className="button" onClick={()=>setMenuOpen(!menuOpen)}><Download size={15}/><span>数据管理</span><ChevronDown size={13}/></button>{menuOpen&&<div className="dropdown"><button onClick={backup}><Download size={15}/>导出完整数据备份</button><button onClick={()=>{importRef.current?.click();setMenuOpen(false)}}><Upload size={15}/>导入备份 / 收支 CSV</button><button onClick={()=>{csv('片场账本_收支导入模板.csv',['日期','内部单据号','业务类型','项目编号','合作方','金额','税率','票面税额','可抵扣','发票号码','凭证状态','摘要'],[]);setMenuOpen(false)}}><FileText size={15}/>下载收支导入模板</button><button onClick={()=>{load();setMenuOpen(false)}}><RefreshCw size={15}/>重新读取本机账套</button></div>}</div>{!['contracts','settings','guide','reports','tax','crm'].includes(page)&&(page!=='projects'||writeFinance)&&<button className={'button primary'+(page==='projects'?' biin-project-add':'')} aria-label={page==='projects'?'新建项目':undefined} onClick={()=>open(page==='projects'?'project':page==='contacts'?'contact':page==='assets'?'asset':page==='people'?(tab==='labor'?'labor':tab==='employee'?'employee':'payroll'):'entry')}><Plus size={17}/>{page==='projects'?'新建项目':page==='contacts'?'登记合作方':page==='assets'?'建立卡片':page==='people'?'新增记录':'记一笔'}</button>}</div></div>}
 {loading&&mode==='real'&&page!=='accounts'?<div className="loading"><LoaderCircle className="spin"/>正在读取你的账套…</div>:<>
 {native&&seeFinance&&!writeFinance&&['entries','contacts','people','invoices','assets','tax','records','reports','contracts'].includes(page)&&<Note>当前账号仅有财务查看权限。录入、修改、审批和月结由有权限的成员完成。</Note>}
 {page==='accounts'&&manageAccounts&&<AgencyAccounts/>}
 {canLink&&materialProject&&<ProjectMaterials projectId={materialProject} onClose={()=>showMaterials('')} notify={notify}/>}
 {canLink&&<ProjectPlanner records={records} onUpdated={()=>load(true)} createProject={async(input:{id:string,name:string,budget:number,categoryId:string})=>{
   if(!right('project.write')||!writeFinance)throw Error('没有创建项目的权限。');
   if(records.some(x=>x.id===input.id))throw Error('该项目编号已存在，请刷新后选择已有项目。');
   const record={id:input.id,kind:'project',code:'保存后自动分配',name:input.name.trim(),categoryId:input.categoryId,budget:input.budget,contactId:'',contract:0,rate:settings.rate||6,status:'制作中'};
   if(!await mutate([{action:'save',record}],'项目总览创建项目'))throw Error('项目未建立，请核对项目资料。');
   return record.id;
 }}/>}
 {page==='network'&&canLink&&<OpcNetwork initialPartnershipId={openPartnership} budgetSeed={budgetSeed?.projectId===networkProject?budgetSeed:undefined} initialOrderId={openOrder} onWebsite={()=>setPage('website')} initialTab={openPartnership?'partnerships':showProfile?'own':orderTab?'jobs':insightPitch?'pitches':undefined} workspaceName={settings.workspaceName||''} key={openPartnership||openOrder||networkProject||(insightPitch?'pitches':'all')} records={formal} initialProjectId={networkProject||undefined} notify={notify} onBook={bookOrder}/>}
 {page==='calendar'&&canLink&&seeProject&&<CalendarDesk focusDay={focusDay} memory={scheduleMemory} privateTax={calendarTax} key={identity?.id} onTax={openTax} notify={notify} onReload={()=>load(true)} onProject={(projectId:string)=>setLifecycle({projectId})} onOrders={()=>{setNetworkProject('');setShowProfile(false);setOrderTab(true);setPage('network')}}/>}
 {page==='drive'&&canLink&&<Drive taskAccess={taskAccess} key={driveProject||'all'} records={records} projectId={driveProject||undefined} notify={notify}/>}
 {page==='website'&&canLink&&<>
  <nav aria-label="门户导航"><button type="button" className="ws34-return" onClick={()=>navigate('settings')}><ChevronRight size={16}/>返回公司与设置</button></nav>
  <WebsiteBuilder records={records} notify={notify} onProfile={()=>{setNetworkProject('');setShowProfile(true);setPage('network')}}/></>}
 {page==='crm'&&(mode==='real'&&cloud?<AgencyCRM permissions={nativeRights} key={agencyProject||crmStart?.stamp||'agency'} onCollaborate={canLink?collaborate:undefined} initial={agencyProject?{projectId:agencyProject}:crmStart} records={formal}
  onOpenProject={(id:string)=>{if(!seeProject&&!seeFinance)return;setLifecycle({projectId:id});setDetail(null);}}
  onOpenContract={(id:string)=>{if(!seeFinance)return;setContractProject(id);setContractRoute(null);setPage('contracts');}}
  onOpenLedger={(id:string)=>{if(!seeFinance)return;setAgencyBook(id);setFilterProject(id);setCaseMode(false);setPage('entries');}}
  onRefresh={()=>{void load(true);}}/>:<section className="panel"><Empty title="广告经营在公司账套中使用" description="它使用已登录公司的客户和正式项目，不读取练习数据。"/></section>)}
 {page==='contracts'&&<ContractCenter reviewAccess={taskAccess} key={contractVisit} onAddon={(pid:string,aid:string)=>{const row=records.find(r=>r.id===pid&&r.kind==='project');if(row){setContractRoute(null);addonRoute.current={...row,_focusAddon:aid};setPage('projects')}}} onLifecycle={(id:string)=>{if(mode==='real')setLifecycle({projectId:id});else notify('全周期识别使用云端正式项目');}} initialProject={contractProject} route={contractRoute} records={records} settings={settings} mutate={mutate} reload={()=>load(true)} notify={notify} open={open} mode={mode} saving={saving}/> }
 {page==='overview'&&customHome&&<WorkspaceHome openTax={openTax} key={identity?.id} account={identity?.id} onPartnership={jumpPartnership} partnerData={partnerData} onOrder={jumpOrder} agenda={canLink&&seeProject?<CalendarMini memory={scheduleMemory} privateTax={calendarTax} onTax={openTax} key={identity?.id+JSON.stringify(records.filter((r:Row)=>r.kind==='projectPlan').map((r:Row)=>[r.id,r.updatedAt,r.tasks?.length]))} notify={notify} onFull={()=>setPage('calendar')} onReload={()=>load(true)} onProject={(projectId:string)=>setLifecycle({projectId})} onOrders={()=>{setNetworkProject('');setOrderTab(true);setShowProfile(false);setPage('network')}}/>:null} month={month} setMonth={setMonth} records={records} calc={calc} rights={right('sales.read')&&right('sales.write')} network={canLink} go={(p:Page)=>{setNetworkProject('');setDriveProject('');setShowProfile(false);setOrderTab(p==='network');setAgencyProject('');setCrmStart(undefined);setPage(p)}} open={open} detail={setDetail} collaborate={collaborate} sales={(start:any)=>{setAgencyProject('');setCrmStart(start);setPage('crm')}} bill={openReimbursements}/>}
 {page==='overview'&&!customHome&&<>
 <div className="welcome-banner"><div><Badge tone="light"><span className="live-dot"/>{mode==='demo'?'示例项目 · 随时探索':'从零开始 · 有条不紊'}</Badge><h2>好作品，<span>也要有本好账。</span></h2><p>{records.filter(r=>r.kind==='entry').length?`本月已记录 ${entries.length} 笔业务，${calc.projects.length} 个项目在这里汇总。`:'从建立第一个项目开始，把每一笔收入和支出放到对的地方。'}</p><button onClick={()=>open('entry')}>记录一笔业务 <ArrowUpRight size={16}/></button></div><div className="banner-visual" aria-hidden="true"><div className="visual-orbit o1"/><div className="visual-orbit o2"/><div className="mini-sheet"><span><Clapperboard size={19}/> PROJECT / 001</span><i/><i/><i/><div><Check size={17}/> EVERY FRAME COUNTS</div></div><span className="float-chip"><CheckCheck size={17}/>账目，心中有数</span></div></div>
 <div className="stats-grid"><Metric title="本月确认收入" value={calc.pl.revenue} icon={TrendingUp} sub="不含增值税 · 按收入确认" color="violet"/><Metric title="本月项目毛利" value={calc.pl.grossProfit} icon={ChartNoAxesCombined} sub="收入 − 已结转制作成本" color="green"/><Metric title="期末银行余额" value={calc.balance.bank} icon={Wallet} sub="账面余额 · 需与银行核对" color="blue"/><Metric title="客户待收款" value={calc.balance.receivable} icon={ArrowDownLeft} sub="截至本月底 · 含税应收" color="orange"/></div>
 <div className="dashboard-grid"><section className="panel trend-panel"><div className="panel-head"><div><h2>经营走势</h2><p>近六个月 · 收入与已结转成本</p></div><div className="chart-legend"><span><i className="violet-dot"/>收入</span><span><i className="soft-dot"/>制作成本</span></div></div><Trend records={records} month={month}/></section><section className="panel todo-panel"><div className="panel-head"><h2>待办与检查</h2><Badge>{calc.issues.length} 项</Badge></div><div className="todo-list">{calc.issues.slice(0,4).map((i:Row,k:number)=><button key={k} onClick={()=>{if(i.target)setPage(i.target);else {setPage('tax');setTab('checks')}}}><span className={'todo-icon '+i.level}>{i.level==='error'?<CircleAlert size={16}/>:i.level==='warn'?<CircleAlert size={16}/>:<Info size={16}/>}</span><div><b>{i.text}</b><small>{i.level==='error'?'请在月结前处理':i.level==='warn'?'核实后再完成月结':'点此查看与处理'}</small></div><ChevronRight size={14}/></button>)}{calc.issues.length===0&&<div className="all-good"><CheckCircle2 size={30}/><b>当前检查通过</b><p>月末仍需核对银行、凭证和申报数据。</p></div>}</div><button className="panel-link" onClick={()=>{setPage('tax')}}>查看全部检查 <ArrowRight size={14}/></button></section></div>
 <section className="panel"><div className="panel-head"><div><h2>我的项目 <span className="count">{calc.projects.length}</span></h2><p>每个项目的进度与投入，都有记录。</p></div><button className="text-button" onClick={()=>setPage('projects')}>全部项目 <ArrowRight size={14}/></button></div>{calc.projects.length?<ProjectTable contractsByProject={contractsByProject} projects={calc.projects.slice(0,5)} records={records} label={label} onClick={setDetail}/>:<Empty title="你的第一个项目，从这里开始" description="填好项目名称、客户和合同金额，即可开始记录收支。" action={()=>open('project')} label="新建第一个项目"/>}</section>
 <div className="quick-actions"><span>快速记录</span>{[['receive_advance','客户预付款',ArrowDownLeft],['prepay_vendor','制作预付款',ArrowUpRight],['producer_advance','制片备用金',Wallet],['producer_expense','报销核销',ReceiptText]].map(([key,title,Icon]:any)=><button key={key} onClick={()=>open('entry',{type:key})}><Icon size={17}/>{title}<Plus size={13}/></button>)}</div>
 </>}
 {page==='projects'&&assignedStaff&&<AssignedProjects projects={formal.filter(r=>r.kind==='project'&&matches(r))} permissions={nativeRights||[]} onChanged={()=>load(true)}/>}
 {page==='projects'&&limitedProject&&!assignedStaff&&<section className="baice-project-list panel">
   <div className="panel-head"><div><p className="baice-section-kicker">PRODUCTION</p><h1>项目与制作排期</h1><p>当前工作区不展示合同金额、成本或收付款明细。</p></div></div>
   <div className="baice-project-cards">{records.filter(r=>r.kind==='project'&&matches(r)).map(p=><article key={p.id}>
    <span>{p.code||'PROJECT'}</span><h2>{p.name}</h2><p>{p.status||'制作中'}</p>
    <button type="button" className="button" onClick={()=>setLifecycle({projectId:p.id})}><CalendarDays size={15}/>打开排期</button>
   </article>)}</div>
   {!records.some(r=>r.kind==='project')&&<Empty title="还没有可查看的项目"/>}
 </section>}
 {page==='projects'&&!limitedProject&&<><div className="section-toolbar"><div className="segmented">{['全部项目','进行中','已完工','已归档'].map(t=><button key={t} className={projectFilter===t?'active':''} onClick={()=>setProjectFilter(t)}>{t}</button>)}</div><CategoryField compact name="categoryFilter" label="项目类别筛选" placeholder="全部项目类别" value={categoryFilter} onChange={setCategoryFilter}/>{canLink&&<button className="button primary" onClick={()=>plan()}>项目总览 · 智能组队</button>}</div><div className="project-grid">{calc.projects.filter((p:Row)=>(!categoryFilter||p.categoryId===categoryFilter)&&matches(p)&&(projectFilter==='全部项目'||projectBucket(p)===projectFilter)).map((p:Row)=><div className="bw-card" key={p.id}><button className="project-card" onClick={()=>setDetail(p)}><div className="project-card-top"><span className="project-icon"><Clapperboard size={22}/></span><Badge tone={projectBucket(p)==='进行中'?'violet':'green'}>{projectBucket(p)==='进行中'?projectStage(p.id,records):projectBucket(p)}</Badge><ChevronRight size={16}/></div><small className="mono">{p.code}{p.categoryId&&' · '+categoryName(p.categoryId)}</small><h2>{p.name}</h2><p>{p.viaPartner?'来自协作委托':label(p.contactId)||'客户待补充'}</p>{partnerData&&partnerBudget(p,partnerData).count>0&&<span className="p33-committed">伙伴已接 {partnerBudget(p,partnerData).count} 单 · 合计预算 ¥ {money(cents(partnerBudget(p,partnerData).total))}</span>}<div className="project-amounts"><ContractAmount project={p} totals={contractsByProject.get(p.id)}/><div><small>实际制作投入</small><b>¥ {money(p.cost)}</b></div></div><div className="progress"><span style={{width:Math.min(100,p.cost/Math.max(1,cents(partnerData?partnerBudget(p,partnerData).total:p.budget))*100)+'%'}}/></div><div className="project-footer"><small>预算使用 {cents(partnerData?partnerBudget(p,partnerData).total:p.budget)?Math.round(p.cost/cents(partnerData?partnerBudget(p,partnerData).total:p.budget)*100):0}%</small><span className={p.profit<0?'negative':''}>项目毛利 ¥ {money(p.profit)}</span></div></button>{canLink&&<div className="w31-project-actions"><button className="bw-send" onClick={()=>projectDrive(p.id)}><FolderOpen size={15}/>项目资料</button><button className="bw-send" onClick={()=>collaborate(p.id)}><Network size={15}/>委托伙伴</button></div>}{taskAccess&&right('sales.read')&&projectBucket(p)!=='已归档'&&<AssessmentAction projectId={p.id}/>}</div>)}</div>{calc.projects.length===0&&<section className="panel"><Empty title="先建立一个宣传片项目" description="同一客户的不同项目分别建档，后续每笔业务选择对应项目。" action={()=>open('project')}/></section>}</>}
 {page==='entries'&&agencyBook&&<Note>当前收支按项目筛选。 <button type="button" className="text-button" onClick={()=>{setAgencyProject(agencyBook);setAgencyBook('');setPage('crm');}}>返回项目经营</button></Note>}
 {page==='entries'&&!agencyBook&&<div className="case-mode"><button className={'button '+(caseMode?'primary':'')} onClick={()=>setCaseMode(true)}>按业务</button><button className={'button '+(!caseMode?'primary':'')} onClick={()=>setCaseMode(false)}>原始流水</button>{caseMode&&mode==='real'&&window.filmledger?.reimbursements&&<button className="button" onClick={()=>openReimbursements()}>项目报销单</button>}</div>}
 {page==='entries'&&caseMode&&<BusinessWorkspace records={records} busy={saving} onEdit={edit} onBill={openReimbursements} onEntry={(seed,id)=>{open('entry',seed);setCaseRoot(id);}}
 onLink={(rootId,entryId)=>mutate([{action:'save',record:{kind:'businessLink',id:newId(),rootId,entryId}}],'确认同一笔业务')}
 onUnlink={(id)=>mutate([{action:'delete',record:{kind:'businessLink',id}}],'解除业务归集')}/>}
 {page==='entries'&&!caseMode&&<>{mode==='real'&&window.filmledger?.reimbursements&&<div className="section-toolbar"><button className="button" onClick={()=>openReimbursements()}><ReceiptText size={16}/>项目报销单</button></div>}<div className="mini-stats"><span>本月业务 <b>{entries.length} 笔</b></span><span>月末在制成本 <b>¥ {money(agencyBook?(calc.projects.find((x:Row)=>x.id===agencyBook)?.wip||0):calc.balance.wip)}</b></span><span>待补凭证 <b>{entries.filter(r=>r.evidence==='待补').length} 笔</b></span><button className="text-button" onClick={exportEntries}><Download size={14}/>导出本月明细</button></div><section className="panel"><div className="table-toolbar"><div className="table-search"><Search size={16}/><input aria-label="搜索收支" placeholder="搜索单据、摘要、合作方…" value={search} onChange={e=>setSearch(e.target.value)}/></div><select aria-label="按项目筛选" disabled={!!agencyBook} value={filterProject} onChange={e=>setFilterProject(e.target.value)}><option value="">全部项目</option>{projectOptions.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select><select aria-label="按业务类型筛选" value={filterType} onChange={e=>setFilterType(e.target.value)}><option value="">全部业务类型</option>{TYPES.map(t=><option key={t[0]} value={t[0]}>{t[1]}</option>)}</select></div><DataTable headers={['业务日期 / 单据号','业务场景','项目 / 合作方','含税或收付额（元）','凭证状态','']} rows={entries.filter(r=>matches(r)&&(!filterProject||r.projectId===filterProject)&&(!filterType||r.type===filterType)).sort((a,b)=>b.date.localeCompare(a.date)||b.doc.localeCompare(a.doc))} empty={<Empty icon={ArrowLeftRight} title="这个月还没有业务记录" description="先选实际业务场景，再填日期、合作方和金额。" action={()=>open('entry')} label="记第一笔"/>} render={(r:Row)=><tr key={r.id}><td><b>{r.date}</b><small className="mono">{r.doc}</small></td><td><span className="type-label"><i className={typeInfo(r.type)?.[2]==='客户收入'?'green':'violet'}/>{typeInfo(r.type)?.[1]}</span><small>{r.memo||'—'}</small></td><td><b>{label(r.projectId)}</b><small>{label(r.contactId)}</small></td><td className="numeric"><Amount value={cents(r.amount)}/></td><td><Badge tone={r.evidence==='齐全'?'green':r.evidence==='待补'?'orange':'neutral'}>{r.evidence||'待补'}</Badge>{r.attachments?.length>0&&<AttachmentPeek id={r.attachments[0].id} name={r.attachments[0].name}><span className="attachment-count" tabIndex={0} aria-label={"预览首个附件，共"+r.attachments.length+"个"}><Paperclip size={11}/>{r.attachments.length}</span></AttachmentPeek>}</td><td><button className="icon-button" aria-label={'编辑'+r.doc} onClick={()=>edit(r)}><Pencil size={15}/></button></td></tr>}/></section><Note>工资和劳务有专门录入入口，保存后已经自动记账，不要在这里重复录入其成本和实发付款。进项抵扣类业务填“税额”，其他业务按界面提示填写。</Note></>}
 {page==='contacts'&&<><Note>先登记往来方。旧账余额在「公司与设置」的「旧账启用」中按对象录入，启用后的增减根据日常业务计算。</Note><section className="panel balance-focus"><div className="panel-head"><h2>往来余额 <span className="count">{calc.contacts.length}</span></h2><Badge>截至 {calc.end}</Badge></div><DataTable headers={['对象 / 类型',...balanceTitles,...(canLink&&identity?.isWorkspaceOwner?['报告']:[]),'编辑']} rows={calc.contacts.filter(matches)} empty={<Empty icon={Users} title="先登记合作的人和公司" description="客户、制作单位、制片、股东分别登记，同一对象只需要登记一次。" action={()=>open('contact')}/>} render={(r:Row)=><tr key={r.id}><td><b>{r.name}</b><small>{r.role}</small></td>{['ar','prepay','otherAr','ap','advance','otherAp'].map((k,i)=><td key={k} className="numeric" data-label={balanceTitles[i]}><Amount value={r[k]}/></td>)}{canLink&&identity?.isWorkspaceOwner&&<td className="balance-report"><ContactReports id={r.id} name={r.name}/></td>}<td><button className="icon-button" aria-label={'编辑'+r.name} onClick={()=>edit(records.find(x=>x.id===r.id)!)}><Pencil size={15}/></button></td></tr>}/></section><Note>这里显示原科目的余额；负数代表相反方向。资产负债表会按各对象的借贷方向重分类，不把不同对象的欠款随意抵消。</Note></>}
 {page==='people'&&<><div className="section-toolbar"><div className="segmented">{[['payroll','工资与社保'],['labor','个人劳务'],['employee','员工名册']].map(([v,l])=><button className={(tab||'payroll')===v?'active':''} key={v} onClick={()=>setTab(v)}>{l}</button>)}</div><button className="text-button" onClick={()=>open('employee')}><Plus size={14}/>登记员工</button></div>{(!tab||tab==='payroll')&&<><Note>先登记正式员工。工资按“归属月”计提，个税和实际付款按“发薪日”处理；没有发放时留空发薪日。社保实际扣款在收支中另记总额。</Note><section className="panel"><DataTable headers={['员工','工资归属 / 发薪日','应发工资','个人社保公积金','单位社保公积金','本次个税','实发工资','']} rows={calc.people.payroll.filter((r:Row)=>(r.month===month||monthOf(r.payDate)===month)&&matches(r))} empty={<Empty icon={Banknote} title="还没有本月工资记录" description="尚未发工资、尚未开始参保时，不必提前填示例金额。" action={()=>open('payroll')} label="录入工资社保"/>} render={(r:Row)=><tr key={r.id}><td><b>{r.personName}</b><small>{label(r.projectId)==='—'?'管理费用':label(r.projectId)}</small></td><td><b>{r.month}</b><small>{r.payDate||'尚未发放'}</small></td><td className="numeric"><Amount value={r.grossCents}/></td><td className="numeric"><Amount value={cents(r.personalSocial)+cents(r.personalFund)}/></td><td className="numeric"><Amount value={cents(r.employerSocial)+cents(r.employerFund)}/></td><td className="numeric"><Amount value={r.tax}/></td><td className="numeric"><Amount value={r.payDate?r.net:0}/></td><td><button className="icon-button" aria-label={'编辑'+r.personName+'工资'} onClick={()=>edit(records.find(x=>x.id===r.id)!)}><Pencil size={15}/></button></td></tr>}/></section></>}{tab==='labor'&&<><Note>适用居民个人普通劳务预扣。金额填税前应付额，同人同月的连续同类劳务使用同一个批次。系统已记净额银行付款，不要重复录入。</Note><section className="panel"><DataTable headers={['收款人 / 付款日','计税批次 / 项目','税前劳务额','本笔个税','实际转账','凭证','']} rows={calc.people.labor.filter((r:Row)=>monthOf(r.date)===month&&matches(r))} empty={<Empty title="记录剧组的个人劳务" description="摄影、灯光等独立自然人服务，先确认身份和所得性质。" action={()=>open('labor')} label="录入个人劳务"/>} render={(r:Row)=><tr key={r.id}><td><b>{r.name}</b><small>{r.date}</small></td><td><b>{r.batch}</b><small>{label(r.projectId)}</small></td><td className="numeric"><Amount value={cents(r.gross)}/></td><td className="numeric"><Amount value={r.tax}/></td><td className="numeric"><Amount value={r.net}/></td><td><Badge tone={r.evidence==='齐全'?'green':'orange'}>{r.evidence}</Badge></td><td><button className="icon-button" aria-label={'编辑'+r.doc} onClick={()=>edit(records.find(x=>x.id===r.id)!)}><Pencil size={15}/></button></td></tr>}/></section></>}{tab==='employee'&&<section className="panel"><DataTable headers={['姓名','证件号码','实际入职日','税收身份','']} rows={records.filter(r=>r.kind==='employee'&&matches(r))} empty={<Empty icon={Users} title="登记真实任职受雇的员工" description="计划缴社保也先按实际入职日期登记。独立劳务人员无需建成员工。" action={()=>open('employee')}/>} render={(r:Row)=><tr key={r.id}><td><b>{r.name}</b><small>{r.note}</small></td><td className="mono">{r.document?.length>8?r.document.slice(0,3)+'••••••••'+r.document.slice(-4):'已填写'}</td><td>{r.joinDate}</td><td><Badge>{r.resident}</Badge></td><td><button className="icon-button" aria-label={'编辑'+r.name} onClick={()=>edit(r)}><Pencil size={15}/></button></td></tr>}/></section>}</>}
 {page==='invoices'&&<>
  {smallVat?<Note>所选账月按小规模纳税人核对，不按进项抵扣。原单和历史分录保留。</Note>:
   <div className="stats-grid three"><Metric title={vatPeriod+'销项税额'} value={calc.tax?.output||0} icon={ReceiptText} sub="按业务纳税时点记录" color="violet"/><Metric title={quarterlyVat?'月末待认证余额':'本期待认证余额'} value={calc.balance.pendingVat} icon={FileText} sub="尚未确认在本属期抵扣" color="orange"/><Metric title={vatPeriod+'确认抵扣进项'} value={calc.tax?.input||0} icon={ShieldCheck} sub="以实际确认抵扣属期为准" color="green"/></div>}
  <section className="panel"><div className="panel-head"><h2>发票与凭证台账</h2><div className="inline-actions">{window.filmledger?.receipts&&<button className="button primary" onClick={()=>open('entry',{type:'',receiptQuick:true})}><Upload size={15}/>上传发票 / 凭证</button>}{!smallVat&&<button className="button" onClick={()=>open('entry',{type:'deduct_vat'})}><CheckCheck size={15}/>登记进项抵扣</button>}</div></div><DataTable headers={['日期 / 单据','业务 / 合作方','发票号码','金额',...(smallVat?[]:['进项属性']),'附件','']} rows={entries.filter(r=>(r.invoice||['sale','cost'].includes(typeInfo(r.type)?.[4]||''))&&matches(r))} empty={<Empty icon={ReceiptText} title="发票随业务一起记录" description="在记一笔中填写发票号码、票面税额和凭证状态，台账自动汇总。" action={()=>open('entry')}/>} render={(r:Row)=><tr key={r.id}><td><b>{r.date}</b><small>{r.doc}</small></td><td><b>{typeInfo(r.type)?.[1]}</b><small>{label(r.contactId)}</small></td><td>{r.attachments?.length?<AttachmentPeek id={r.attachments[0].id} name={r.attachments[0].name}><span tabIndex={0} className="mono">{r.invoice||'未填写'}</span></AttachmentPeek>:<span className="mono">{r.invoice||'未填写'}</span>}<small>{r.evidence}</small></td><td className="numeric"><Amount value={cents(r.amount)}/></td>{!smallVat&&<td><Badge tone={r.deductible?'violet':'neutral'}>{r.deductible?'可抵扣 · 待确认':'不抵扣 / 销项'}</Badge></td>}<td>{r.attachments?.map((a:Row)=><AttachmentPeek id={a.id} name={a.name} key={a.id}><a className="file-link" href={'/api/files/'+a.id} target="_blank"><Paperclip size={13}/>{a.name}</a></AttachmentPeek>)||'—'}</td><td><button className="icon-button" aria-label={'编辑发票'+r.doc} onClick={()=>edit(r)}><Pencil size={15}/></button></td></tr>}/></section><Note>发票号码允许对应多行真实分摊业务，但内部单据号须唯一。程序不自动查验发票真伪，也不会代替电子税务局做勾选。</Note></>}
 {page==='assets'&&<><Note>先在收支中录入设备购置，再建立关联的折旧卡片。卡片只计算次月起直线折旧，不再记一次采购和付款。多台设备请拆分购置记录。</Note><section className="panel"><DataTable headers={['设备 / 启用日','入账原值','预计残值','折旧月数','归属','']} rows={records.filter(r=>r.kind==='asset'&&matches(r))} empty={<Empty icon={Package} title="相机、电脑和其他设备，都有一本账" description="先确认资本化口径、原值和折旧年限，再建立卡片。" action={()=>open('entry',{type:'asset_buy'})} label="记录设备购置"/>} render={(r:Row)=><tr key={r.id}><td><b>{r.name}</b><small>{r.useDate}</small></td><td className="numeric"><Amount value={cents(r.original)}/></td><td className="numeric"><Amount value={cents(r.residual)}/></td><td>{r.life} 个月</td><td>{label(r.projectId)==='—'?'管理费用':label(r.projectId)}</td><td><button className="icon-button" aria-label={'编辑'+r.name} onClick={()=>edit(r)}><Pencil size={15}/></button></td></tr>}/></section><button className="button" onClick={()=>open('asset')}><Plus size={15}/>已有购置记录，建立折旧卡片</button></>}
 {page==='reports'&&<><div className="section-toolbar"><div className="segmented wrap">{[['profit','利润表'],['balance','资产负债表'],['pit','个税明细'],['cash','银行流水'],['journal','自动分录'],['accounts','科目余额']].map(([v,l])=><button key={v} className={(tab||'profit')===v?'active':''} onClick={()=>setTab(v)}>{l}</button>)}</div><div className="inline-actions"><button className="button" onClick={reportExport}><Download size={14}/>导出财报 CSV</button><button className="button" onClick={async()=>{if(window.filmledger){try{await window.filmledger.exportPDF()}catch(e:any){notify(e.message)}}else window.print()}}><Printer size={14}/>导出 PDF</button></div></div>{!settings.taxConfirmed&&<Note tone="warn">税务参数尚待核实，报表包含暂估附加和所得税计提。请先在公司设置及本月税算中核实，再用于申报核对。</Note>}
 {(!tab||tab==='profit')&&<section className="panel report-paper"><ReportTitle title="利润表" name={settings.name} period={prettyMonth(month)} mode={mode}/><table className="report-table"><thead><tr><th>项目</th><th>本月金额（元）</th><th>本年累计（元）</th></tr></thead><tbody>{profitRows(calc.pl).map(([l,k]:any)=><tr key={k} className={['revenue','grossProfit','pretax','net'].includes(k)?'report-total':''}><td>{l}</td><td><Amount value={calc.pl[k]}/></td><td><Amount value={calc.ytd[k]}/></td></tr>)}</tbody></table><p className="report-footnote">参考小企业会计口径；备案口径待确认。收入按业务确认，制作投入在项目完工日结转。单纯收款、付款不直接等于收入、费用。</p></section>}
 {tab==='balance'&&<section className="panel report-paper"><ReportTitle title="资产负债表" name={settings.name} period={calc.end} mode={mode}/><div className={'balance-check '+(calc.balance.diff?'bad':'')}><CheckCircle2 size={16}/>{calc.balance.diff?'存在差额':'资产 = 负债 + 所有者权益'}<span>差额 ¥ {money(calc.balance.diff)}</span></div><table className="report-table"><thead><tr><th>项目</th><th>期末余额（元）</th><th>{records.some((r:Row)=>r.kind==='opening'&&r.month?.slice(0,4)===month.slice(0,4))?'启用期初余额':'年初余额'}（元）</th></tr></thead><tbody>{balanceRows(calc.balance).map(([l,v]:any,i:number)=><tr className={l.includes('合计')?'report-total':''} key={l}><td>{l}</td><td><Amount value={v}/></td><td><Amount value={balanceRows(opening||calc.balance)[i][1] as number}/></td></tr>)}</tbody></table><p className="report-footnote">迁入旧账的启用年度按启用月期初余额对比，其余年度按上年末余额对比。往来按对象方向重分类；进项留抵及待认证列为资产。期末余额包含累计损益及测算税费。</p></section>}
 {tab==='pit'&&<section className="panel"><div className="panel-head"><div><h2>个人所得税扣缴参考明细</h2><p>按实际发放月份筛选 · 证件号码在导出文件中完整显示</p></div><button className="button" onClick={()=>csv(`个税参考明细_${month}.csv`,['所得类型','姓名','证件号码','支付日期','应发/税前金额（元）','本次个税（元）','净支付（元）'],[...calc.people.payroll.filter((r:Row)=>monthOf(r.payDate)===month).map((r:Row)=>['工资薪金',r.personName,r.personDoc,r.payDate,yuan(r.grossCents),yuan(r.tax),yuan(r.net)]),...calc.people.labor.filter((r:Row)=>monthOf(r.date)===month).map((r:Row)=>['劳务报酬',r.name,r.document,r.date,r.gross,yuan(r.tax),yuan(r.net)])])}><Download size={14}/>导出扣缴参考 CSV</button></div><DataTable headers={['类型','姓名','实际支付日期','税前金额','本次个税','实发金额']} rows={[...calc.people.payroll.filter((r:Row)=>monthOf(r.payDate)===month).map((r:Row)=>({...r,pitType:'工资薪金',pitName:r.personName,pitDate:r.payDate,pitGross:r.grossCents})),...calc.people.labor.filter((r:Row)=>monthOf(r.date)===month).map((r:Row)=>({...r,pitType:'劳务报酬',pitName:r.name,pitDate:r.date,pitGross:cents(r.gross)}))]} empty={<Empty title="本月没有实际支付的工资或劳务" description="未发放工资仅计提成本，不生成本月扣缴参考明细。"/>} render={(r:Row)=><tr key={r.id}><td>{r.pitType}</td><td>{r.pitName}</td><td>{r.pitDate}</td><td className="numeric"><Amount value={r.pitGross}/></td><td className="numeric"><Amount value={r.tax}/></td><td className="numeric"><Amount value={r.net}/></td></tr>}/><div className="panel-bottom">本月应缴代扣个税合计 <b>¥ {money([...calc.people.payroll.filter((r:Row)=>monthOf(r.payDate)===month),...calc.people.labor.filter((r:Row)=>monthOf(r.date)===month)].reduce((s:number,r:Row)=>s+r.tax,0))}</b></div></section>}
 {tab==='cash'&&<section className="panel"><div className="panel-head"><h2>银行账面流水</h2><Badge>与实际银行回单逐笔核对</Badge></div><DataTable headers={['日期','业务摘要','项目','收入（元）','支出（元）']} rows={calc.journals.filter((j:Row)=>monthOf(j.date)===month&&j.lines.some((l:Row)=>l.account==='1002')).map((j:Row,i:number)=>({...j,id:i,bank:j.lines.filter((l:Row)=>l.account==='1002').reduce((s:number,l:Row)=>s+l.amount,0)}))} empty={<Empty icon={Landmark} title="本月还没有银行收付记录"/>} render={(r:Row)=><tr key={r.id}><td>{r.date}</td><td>{r.memo}</td><td>{label(r.projectId)}</td><td className="numeric positive">{r.bank>0?<Amount value={r.bank}/>:'—'}</td><td className="numeric">{r.bank<0?<Amount value={-r.bank}/>:'—'}</td></tr>}/></section>}
 {tab==='journal'&&<><section className="panel"><div className="panel-head"><div><h2>自动记账分录</h2><p>每笔业务、工资、劳务、折旧及月末计提的会计处理</p></div><div className="inline-actions"><button className="button" onClick={()=>open('adjustment')}><Plus size={14}/>调整凭证</button><button className="button" onClick={()=>csv(`会计分录_${month}.csv`,['日期','摘要','来源编号','项目','科目代码','科目','借方（元）','贷方（元）'],calc.journals.filter((j:Row)=>monthOf(j.date)===month).flatMap((j:Row)=>j.lines.map((l:Row)=>[j.date,j.memo,j.source,label(j.projectId),l.account,(ACCOUNTS as any)[l.account],yuan(Math.max(0,l.amount)),yuan(Math.max(0,-l.amount))])))}><Download size={14}/>导出</button></div></div><DataTable headers={['日期','摘要 / 来源','科目','借方（元）','贷方（元）']} rows={calc.journals.filter((j:Row)=>monthOf(j.date)===month).flatMap((j:Row)=>j.lines.map((l:Row,i:number)=>({...j,...l,id:j.source+j.memo+i})))} empty={<Empty title="业务录入后，这里会自动生成分录"/>} render={(r:Row)=><tr key={r.id}><td>{r.date}</td><td><b>{r.memo}</b><small className="mono">{String(r.source).slice(0,18)}</small></td><td><small className="mono">{r.account}</small>{(ACCOUNTS as any)[r.account]}</td><td className="numeric">{r.amount>0?<Amount value={r.amount}/>:'—'}</td><td className="numeric">{r.amount<0?<Amount value={-r.amount}/>:'—'}</td></tr>}/></section>{records.some(r=>r.kind==='adjustment')&&<section className="panel"><div className="panel-head"><h2>手工调整凭证</h2></div>{records.filter(r=>r.kind==='adjustment'&&monthOf(r.date)===month).map(r=><button className="list-row" key={r.id} onClick={()=>edit(r)}><FileText size={16}/>{r.date} · {r.doc} · {r.memo}<Pencil size={14}/></button>)}</section>}</>}
 {tab==='accounts'&&<section className="panel"><div className="panel-head"><h2>科目余额</h2><span className="muted">借方为正，贷方为负</span></div><DataTable headers={['代码','科目','本月借贷净额','期末借方余额','期末贷方余额']} rows={Object.entries(ACCOUNTS).map(([id,name])=>({id,name,move:calc.movement[id]||0,amount:calc.balances[id]||0})).filter(r=>r.amount||r.move)} empty={<Empty title="尚无科目余额"/>} render={(r:Row)=><tr key={r.id}><td className="mono">{r.id}</td><td>{r.name}</td><td className="numeric"><Amount value={r.move}/></td><td className="numeric"><Amount value={Math.max(0,r.amount)}/></td><td className="numeric"><Amount value={Math.max(0,-r.amount)}/></td></tr>}/></section>}
 <Note>以上为记账及申报核对资料，不是电子税务局或自然人扣缴端的专用导入模板。非居民、全年一次性奖金、跨年履约进度、特殊扣缴等业务需按实际另行处理。</Note></>}
 {page==='tax'&&<><TaxDesk targetId={taxTarget} canAnalyze={canLink&&!!identity?.isWorkspaceOwner} canLink={canLink} key={mode+month} canConfigure={canPage('settings')&&(!native||writeFinance)} records={records} calc={calc} month={month} settings={settings} notify={notify} onOpen={open} onEdit={edit} onBill={openReimbursements} onNavigate={(next:string)=>setPage(next as Page)} canWrite={(!native||writeFinance)&&!locked} mutate={mutate}/><div className="section-toolbar"><div className="segmented">{[['tax','本月税费'],['checks','月末检查'],['close','月结记录']].map(([v,l])=><button key={v} className={(tab||'tax')===v?'active':''} onClick={()=>setTab(v)}>{l}</button>)}</div><Badge tone={locked?'green':'orange'}>{locked?'本月已锁定':'本月未结账'}</Badge></div>
 {(!tab||tab==='tax')&&<><Note tone="warn">{quarterlyVat&&'以下增值税和附加税费仅供本月计提。季度申报请查看上方「催票清单」的季度测算。'}请按实际情况核实小微资格、附加减免、税目与纳税时点。工作台不会代为申报。</Note><div className="stats-grid three"> {smallVat?<Note tone="warn">小规模按简易计税核实销售额、征收率与减免。原账中一般计税的增值税与附加测算不适用。</Note>:<><Metric title={quarterlyVat?'本月增值税计提测算':'本期应纳增值税测算'} value={calc.tax?.due||0} icon={Calculator} sub={quarterlyVat?'本月销项 − 本月进项 − 月初留抵':'销项 − 本期进项 − 上期留抵'} color="violet"/><Metric title={quarterlyVat?'本月附加税费计提测算':'本期附加税费测算'} value={calc.tax?.surcharge||0} icon={ReceiptText} sub={settings.taxConfirmed?'按已核实参数计算':'参数待确认 · 含暂估'} color="orange"/></>}<Metric title="企业所得税累计测算" value={calc.tax?.citCumulative||0} icon={Landmark} sub="年初至本月底 · 未扣已预缴" color="blue"/></div><div className="two-columns">{!smallVat&&<section className="panel"><div className="panel-head"><h2>增值税核对</h2><Badge>{quarterlyVat?'仅本月计提':'一般计税'}</Badge></div><dl className="key-values">{[[vatPeriod+'增值税销售额',calc.tax?.sales],[vatPeriod+'销项税额',calc.tax?.output],[vatPeriod+'确认进项净额',calc.tax?.input],[quarterlyVat?'月初留抵':'期初留抵',calc.tax?.openingCarry],[quarterlyVat?'本月计提测算':'本期应纳税额',calc.tax?.due],[quarterlyVat?'月末留抵':'期末留抵',calc.tax?.carry],['待认证进项余额',calc.balance.pendingVat]].map(([l,v]:any)=><div key={l}><dt>{l}</dt><dd>¥ {money(v||0)}</dd></div>)}</dl><button className="panel-link" onClick={()=>open('entry',{type:'deduct_vat'})}>手工登记未逐票关联的抵扣 <ArrowRight size={14}/></button></section>}<section className="panel"><div className="panel-head"><h2>所得税与人工核实项</h2><button className="text-button" onClick={()=>open('taxPeriod')}>编辑核实项 <Pencil size={13}/></button></div><dl className="key-values">{[['本年累计税前利润',calc.ytd.pretax],['本月纳税调整（可正可负）',calc.tax?.adjustment],['累计应纳税所得额测算',calc.tax?.taxable],['累计所得税测算',calc.tax?.citCumulative],['本年已缴所得税',records.filter(r=>r.kind==='entry'&&r.type==='pay_cit'&&r.date<=calc.end&&r.date.startsWith(month.slice(0,4))).reduce((s,r)=>s+cents(r.amount),0)],['本月其他税费人工计提',calc.tax?.other]].map(([l,v]:any)=><div key={l}><dt>{l}</dt><dd>¥ {money(v||0)}</dd></div>)}</dl><p className="panel-note">所得税预缴按实际核定周期办理，季末以累计结果扣已预缴核对。印花税、文化事业建设费等不自动判定，核实后录入其他税费或调整凭证。</p></section></div><section className="panel"><div className="panel-head"><h2>本月税算核对状态</h2><Badge tone={calc.tax?.confirmed?'green':'orange'}>{calc.tax?.confirmed?'已人工核对':'等待人工核对'}</Badge></div><div className="action-strip"><p>核对税务参数、实际纳税属期、{smallVat?'简易计税销售额':'进项抵扣'}、工资劳务及其他税种后，记录核对结果。</p><button className="button primary" onClick={()=>open('taxPeriod')}><CheckCheck size={15}/>核对本月税算</button></div></section></>}
 {tab==='checks'&&<section className="panel"><div className="panel-head"><h2>月末检查清单</h2><Badge>{calc.issues.length} 项提示</Badge></div>{calc.issues.map((i:Row,k:number)=><div className="check-row" key={k}><span className={'check-symbol '+i.level}>{i.level==='error'?<CircleAlert size={20}/>:<Info size={20}/>}</span><div><b>{i.text}</b><small>{i.level==='error'?'影响账目正确性，请先处理':i.level==='warn'?'需要核实或补全资料':'往来提醒，请结合实际核对'}</small></div>{i.id&&records.find(r=>r.id===i.id)&&<button className="button" onClick={()=>edit(records.find(r=>r.id===i.id)!)}>查看记录</button>}{i.target&&<button className="button" onClick={()=>setPage(i.target)}>去设置</button>}</div>)}{calc.issues.length===0&&<Empty icon={CheckCircle2} title="当前自动检查通过" description="仍需人工确认银行余额、真实业务和税务申报依据。"/>}<div className="manual-checks"><h3>还需要你核对的三件事</h3><p>① 银行账面余额与实际对公银行余额是否一致。</p><p>② 合同、发票、成果、报销单、回单是否真实完整。</p><p>③ 增值税、个税及所得税参考金额是否与申报端核对一致。</p></div></section>}
 {tab==='close'&&<section className="panel"><div className="panel-head"><div><h2>{prettyMonth(month)} · 月结</h2><p>锁定后，影响当月及之前分录的改动会被阻止。</p></div><LockKeyhole size={22}/></div><div className="close-body"><div className={'close-illustration '+(locked?'done':'')}><LockKeyhole size={35}/></div><h2>{locked?'这个月，账已理好。':'核对完成后，给这个月收个尾。'}</h2><p>先完成税务参数和本月税算核对，处理自动检查错误，并确认银行、凭证、往来。</p><button className={'button '+(locked?'':'primary')} disabled={saving} onClick={()=>setConfirm({title:locked?'反结账并解锁本月？':'确认完成本月结账？',description:locked?'解锁后可修改当月记录，请填写原因，修改后重新核对报表。':'请确认银行余额、凭证、往来和申报参考已核对。月结会保留时间记录。',reason:locked,run:async(reason:string)=>{if(await mutate([{action:'save',record:{id:'close-'+month,kind:'close',month,locked:!locked,at:new Date().toISOString(),note:reason}}],reason))notify(locked?'本月已解锁':'本月已结账，历史数据已锁定')}})}>{locked?<UnlockKeyhole size={16}/>:<LockKeyhole size={16}/>} {locked?'反结账':'确认核对并月结'}</button></div>{records.filter(r=>r.kind==='close').map(r=><div className="list-row" key={r.id}><CalendarDays size={16}/><b>{r.month}</b><Badge tone={r.locked?'green':'orange'}>{r.locked?'已月结':'已反结账'}</Badge><span className="muted">{r.at?.slice(0,10)} {r.note}</span></div>)}</section>}</>}
 {page==='settings'&&<div className="settings-index">
  <SettingsIndex connected={canLink} company={settings.workspaceName||settings.name}/>
  {canLink&&<><h2 id="ws-public">品牌与门户</h2><BrandLogo records={records} notify={notify}/>
  <button type="button" aria-label="门户网站" className="ws34-site" onClick={()=>navigate('website')}>
   <span><PanelsTopLeft size={17}/>门户网站</span><small>编辑客户看到的公司介绍、业务与作品，管理对外发布</small><ChevronRight size={18}/>
  </button>
  <h2 id="ws-services">智能助手与企业服务</h2>
  <AssistantSettings/><CompanyServices localNames={records.filter(r=>r.kind==="contact").map(r=>r.name)}/></>}
  <h2 id="ws-finance">公司资料与税务</h2>
  {writeFinance&&<TaxReminderSettings records={records} mutate={mutate} notify={notify}/>}
  {canLink&&<details className="w31-entry"><summary><span>{records.some((r:Row)=>r.kind==='opening')?'期初余额':'旧账启用'}</span><small>{records.some((r:Row)=>r.kind==='opening')?'查看已迁入的余额与累计损益':openingBlocked(records)?'已有业务，期初已锁定':'从报表导入或手工录入，零余额起步可跳过'}</small><ChevronRight size={18}/></summary><OpeningDesk records={records} settings={settings} mutate={mutate} notify={notify} canWrite={canLink&&writeFinance} recognize={(window as any).filmledger.recognizeOpening} aiReady={statementAI} onMonthChange={setMonth} onOpen={open}/></details>}<div className="two-columns"><section className="panel"><div className="panel-head"><h2>公司资料与期初</h2><button className="button" onClick={()=>open('settings')}><Pencil size={14}/>编辑设置</button></div><dl className="key-values"><div><dt>公司名称</dt><dd>{settings.name}</dd></div><div><dt>纳税人识别号</dt><dd>{settings.taxId||'待填写'}</dd></div><div><dt>税务登记城市</dt><dd>{settings.city||'待填写'}</dd></div><div><dt>启用日期</dt><dd>{settings.startDate}</dd></div><div><dt>增值税身份</dt><dd>一般纳税人</dd></div><div><dt>会计制度备案</dt><dd>{settings.accounting}</dd></div><div><dt>期初余额</dt><dd><Badge tone="green">{records.some((r:Row)=>r.kind==='opening')?'已迁入旧账':'零余额起步'}</Badge></dd></div></dl><p className="panel-note">注册资本认缴不等于实缴。未实际发生工资、参保和业务时，无需提前生成记录。已经发生的业务按真实日期录入。</p></section><section className="panel"><div className="panel-head"><h2>税务测算参数</h2><Badge tone={settings.taxConfirmed?'green':'orange'}>{settings.taxConfirmed?'已人工核实':'待核实'}</Badge></div><dl className="key-values"><div><dt>默认制作服务税率</dt><dd>{settings.rate}%</dd></div><div><dt>城建 / 教育 / 地方教育</dt><dd>{settings.cityRate}% / {settings.eduRate}% / {settings.localRate}%</dd></div><div><dt>小型微利企业资格</dt><dd>{settings.small}</dd></div><div><dt>六税两费减半</dt><dd>{settings.half}</dd></div><div><dt>教育附加月销售额免征</dt><dd>{settings.eduExempt}</dd></div><div><dt>政策核查日期</dt><dd>2026-11-01</dd></div></dl><p className="panel-note">未确认优惠时暂按普通参数测算，不代表最终应纳税额。一般纳税人也可能符合小型微利企业条件；资格需单独判断。</p></section></div>
  <h2 id="ws-maintenance">版本、备份与数据</h2>
  {canLink&&<UpdateDesk notify={notify}/>}
  {standalone?(canLink&&identity?.isWorkspaceOwner&&!identity.roles?.some(r=>r==='employee'||r==='contractor')&&<BackupDesk workspaceName={settings.workspaceName||settings.name}/>):<OfflineControls onReload={load} notify={notify} mode={mode}/>}
  <section className="panel"><div className="panel-head"><h2>数据与操作记录</h2><Badge tone={mode==='demo'?'orange':'green'}>{mode==='demo'?'练习数据独立存于本机':'正式账套保存于本机'}</Badge></div><div className="settings-actions"><button className="setting-tile" onClick={backup}><Download size={22}/><b>导出数据备份</b><p>账务数据 JSON。含附件的备份请{standalone?'由主账号在「工作台与备份」导出':'使用“导出完整备份”'}。</p></button><button className="setting-tile" onClick={()=>importRef.current?.click()}><Upload size={22}/><b>导入已有数据</b><p>支持账务 JSON 和收支 CSV，导入前可预览。</p></button>{!standalone&&<button className="setting-tile" onClick={changeMode}><Play size={22}/><b>{mode==='demo'?'返回正式账套':'打开练习账套'}</b><p>10.6 万元完整项目示例，与正式数据独立。</p></button>}<button className="setting-tile" onClick={async()=>{if(mode==='demo'){notify('练习账套不记录正式审计历史');return;}try{const r=await fetch('/api/data?audit=1');const b:any=await r.json();if(!r.ok)throw Error(b.error);setAudit(b.audit);setTab('audit')}catch(e:any){notify(e.message)}}}><ShieldCheck size={22}/><b>查看操作记录</b><p>最近 200 次正式记录的新增、修改和删除。</p></button></div>{mode==='demo'&&<div className="panel-bottom"><button className="text-button" onClick={()=>setConfirm({title:'重置练习案例？',description:'只重置本设备的练习数据，正式账套不受影响。',run:()=>{setDemo(demoRecords());notify('练习案例已恢复')}})}><RotateCcw size={14}/>重置练习案例</button></div>}{tab==='audit'&&<DataTable headers={['时间','操作','记录编号','原记录 / 新记录']} rows={audit.map((r,i)=>({...r,id:i}))} empty={<Empty title="还没有操作历史"/>} render={(r:Row)=><tr key={r.id}><td>{new Date(r.at).toLocaleString('zh-CN')}</td><td>{r.action}</td><td className="mono">{String(r.recordId).slice(0,16)}</td><td><button className="text-button" onClick={()=>setDetail({kind:'audit',...r})}>查看变更</button></td></tr>}/>}</section><Note>本应用没有表格预设的 200 行、30 个项目等录入上限。实际容量仍受数据库、附件空间和设备性能影响；单笔金额不超过 100 亿元，附件单个不超过 8MB。适合本公司的日常项目账务，数据量很大时需进一步优化。</Note></div>}
 {page==='guide'&&<OpcGuide onNavigate={navigate} allowed={allowedPages}/>}
 </>}
 <footer className="app-footer"><span><span className={'status-dot '+(syncError&&mode==='real'?'offline':'')}/>{saving?'正在保存…':loading&&mode==='real'?'正在读取本机账套…':mode==='demo'?'练习数据 · 仅本设备':syncError?'本机账套尚未就绪':cloud?'公司账套 · 已连接':'本机数据库 · 已连接'}<span className="footer-divider">/</span>金额单位：人民币元</span><span>{cloud?(settings.workspaceName||'独立工作台'):'片场账本'} <span className="version">v{VERSION}</span> · 让每一笔，都有来处。</span></footer>
 </div></main>
 <input ref={importRef} type="file" accept=".json,.csv" hidden onChange={e=>{if(e.target.files?.[0])importFile(e.target.files[0])}}/>
 {toast&&<div className="toast" role="status"><Info size={17}/>{toast}<button aria-label="关闭提示" onClick={()=>setToast('')}><X size={14}/></button></div>}
 {studioSheet&&(studioSheet.review?<ReviewSheet projectId={studioSheet.projectId} close={()=>showStudio(undefined)} reload={()=>load(true)}/>:<PitchDialog link={studioSheet} close={()=>showStudio(undefined)}/>)}
 {modal&&<RecordForm key={modal.id+'-'+(modalTask?.id||'')} initial={modal} caseRoot={caseRoot} receiptTask={modalTask} taskAccess={taskAccess} records={records} calc={calc} mode={mode} saving={saving} close={()=>setModal(null)} onSave={save} onDelete={remove} notify={notify} onReimbursements={()=>openReimbursements()}/>}
 {reimbursements&&<ReimbursementCenter records={records} initialId={reimbursements.id} onClose={()=>setReimbursements(null)} onChanged={()=>load(true)}/>}
 {lifecycle&&<ProjectLifecycle {...lifecycle} limited={limitedProject} canEdit={right('project.write')||!native} onClose={()=>setLifecycle(null)} onChanged={()=>load(true)}/>}
 {detail&&detail.kind==='project'&&<ProjectDetail reviewReload={taskAccess?()=>load(true):undefined} writable={writeFinance} assess={taskAccess&&right('sales.read')&&projectBucket(detail)!=='已归档'} onPartner={canLink?(draft:BudgetDraft)=>{carryBudget(draft);collaborate(detail.id)}:undefined} totals={contractsByProject.get(detail.id)} initialAddon={detail._focusAddon} partnerData={partnerData} onOrder={jumpOrder} plan={plan} onDrive={canLink?()=>projectDrive(detail.id):undefined} onCollaborate={canLink?()=>collaborate(detail.id):undefined} onAgency={cloud&&mode==='real'?()=>{setAgencyProject(detail.id);setDetail(null);setPage('crm');}:undefined} onState={async(next:string)=>{
   const project=records.find((row:Row)=>row.kind==='project'&&row.id===detail.id);
   if(!project)return;
   const old=projectBucket(project);
   const action=next==='已归档'?'归档项目':old==='已归档'?'恢复到已完工':'完结项目';
   const message=next==='已归档'?'项目会移到「已归档」，可从那里恢复。':old==='已归档'?'项目会回到「已完工」。':'项目会移到「已完工」。成本结转日期可在财务资料单独填写。';
   if(window.confirm(action+'？\n'+message)){
    if(await mutate([{action:'save',record:{...project,status:next,statusChangedAt:new Date().toISOString()}}],action))notify(action+'成功');
   }
 }} onLifecycle={()=>{if(mode==='demo'){notify('全周期识别使用云端正式项目，请返回正式账套');return;}setLifecycle({projectId:detail.id});setDetail(null);}} project={calc.projects.find((p:Row)=>p.id===detail.id)||detail} calc={calc} records={records} label={label} close={()=>setDetail(null)} onEdit={()=>{edit(records.find(r=>r.id===detail.id)!);setDetail(null)}} onContracts={(addon?:Row,contract?:Row)=>{setContractProject(detail.id);setContractRoute(addon?{addonId:addon.id,contractId:contract?.id}:null);setPage('contracts');setDetail(null)}}
 onEntry={(type:string,addonId='')=>{open('entry',{projectId:detail.id,contactId:addonId?'':detail.contactId,type,addonId});setDetail(null)}}
 onSaveAddon={(record:Row)=>mutate([{action:'save',record}],'保存项目增项')} saving={saving}/>}
 {detail?.kind==='audit'&&<div className="modal-overlay" onClick={()=>setDetail(null)}><div className="dialog audit-dialog" role="dialog" aria-modal="true" aria-label="操作变更" onClick={e=>e.stopPropagation()}><div className="dialog-header"><h2>操作变更</h2><button className="icon-button" aria-label="关闭" onClick={()=>setDetail(null)}><X size={20}/></button></div><p>{detail.action} · {detail.at}</p><h3>修改前</h3><pre>{detail.before?JSON.stringify(JSON.parse(detail.before),null,2):'无'}</pre><h3>修改后</h3><pre>{detail.after?JSON.stringify(JSON.parse(detail.after),null,2):'已删除'}</pre>{detail.action?.startsWith('delete')&&detail.before&&!records.some(r=>r.id===detail.recordId)&&<button className="button primary" onClick={async()=>{if(await mutate([{action:'save',record:JSON.parse(detail.before)}],'恢复误删记录')){setDetail(null);notify('记录已恢复，相关报表已更新')}}}><RotateCcw size={15}/>恢复这条删除记录</button>}</div></div>}
 {confirm&&<ConfirmDialog data={confirm} busy={saving} close={()=>setConfirm(null)}/>}
 {importing&&<div className="modal-overlay"><div className="dialog" role="dialog" aria-modal="true" aria-label="确认导入"><div className="dialog-header"><h2>导入预览</h2><button className="icon-button" aria-label="取消导入" onClick={()=>setImporting(null)}><X size={20}/></button></div><p>{importing.name}</p><div className="import-summary"><b>{importing.fresh.length}</b> 条新记录 <span> / {importing.skipped} 条相同编号已跳过</span></div><Note>导入只追加新编号，不覆盖已有记录。请核对当前处于{mode==='demo'?'练习':'正式'}账套。超过100条分批保存，中途失败会保留已成功批次。JSON仅迁移账务数据；含凭证迁移请使用完整备份。来自在线版的JSON附件需在本机重新添加。</Note><div className="dialog-actions"><button className="button" onClick={()=>setImporting(null)}>取消</button><button className="button primary" disabled={saving||!importing.fresh.length} onClick={()=>{setSaving(true);runImport()}}>{saving?<LoaderCircle size={15} className="spin"/>:<Upload size={15}/>}确认导入</button></div></div></div>}
 {noticeOpen&&<div className="notification-panel"><div className="panel-head"><h2>待处理提醒</h2><button className="icon-button" aria-label="关闭提醒" onClick={()=>setNoticeOpen(false)}><X size={18}/></button></div>{calc.issues.length?calc.issues.map((i:Row,k:number)=><button className="notice-item" key={k} onClick={()=>{setPage(i.target||'tax');setNoticeOpen(false)}}><Info size={16}/>{i.text}<ChevronRight size={13}/></button>):<Empty icon={CheckCircle2} title="暂无待处理提醒"/>}</div>}
 </div></JointFinance></AssetAccess.Provider></CompanyAccess.Provider>;
}
function Metric({title,value,icon:Icon,sub,color}:any){return <section className="metric"><div><span>{title}</span><span className={'metric-icon '+color}><Icon size={18}/></span></div><h2><small>¥</small><Amount value={value}/></h2><p>{sub}</p></section>}
function Trend({records,month}:any){const ms=Array.from({length:6},(_,i)=>addMonth(month,i-5));const data=ms.map(m=>{const c=calculate(records,m);return {m,revenue:c.pl.revenue,cost:c.pl.cost}});const max=Math.max(1000000,...data.flatMap(d=>[d.revenue,d.cost]));return <div className="trend-chart"><div className="chart-y">{[1,.75,.5,.25,0].map(v=><span key={v}>{Number((max*v/1000000).toFixed(1))}万</span>)}</div><div className="chart-plot"><div className="chart-grid">{[1,2,3,4,5].map(i=><i key={i}/>)}</div><div className="chart-bars">{data.map(d=><div className="bar-group" key={d.m}><div className="bar-pair"><div className="bar bar-income" title={d.m+'收入 '+money(d.revenue)+'元'} style={{height:Math.max(2,Math.max(0,d.revenue)/max*100)+'%'}}/><div className="bar bar-cost" title={d.m+'成本 '+money(d.cost)+'元'} style={{height:Math.max(2,Math.max(0,d.cost)/max*100)+'%'}}/></div><span>{Number(d.m.slice(5))}月</span></div>)}</div></div></div>}
function ProjectTable({contractsByProject,projects,records,label,onClick}:any){return <div className="table-scroll"><table><thead><tr><th>项目名称</th><th>代理 / 客户</th><th>合同金额（含税）</th><th>制作投入</th><th>状态</th><th/></tr></thead><tbody>{projects.map((p:Row)=><tr key={p.id} className="clickable" onClick={()=>onClick(p)}><td><div className="project-cell"><span className="small-project-icon"><Clapperboard size={18}/></span><div><b>{p.name}</b><small className="mono">{p.code}</small></div></div></td><td>{label(p.contactId)}</td><td className="numeric"><Amount value={contractsByProject.get(p.id)?.totalCents??cents(p.contract)}/>{!!contractsByProject.get(p.id)?.provisionalCents&&<small>（含暂估）</small>}</td><td className="numeric"><Amount value={p.cost}/></td><td><Badge tone={projectBucket(p)==='进行中'?'violet':'green'}><span className="tiny-dot"/>{projectBucket(p)==='进行中'?projectStage(p.id,records):projectBucket(p)}</Badge></td><td><ChevronRight size={15}/></td></tr>)}</tbody></table></div>}
function DataTable({headers,rows,render,empty}:any){const [p,setP]=useState(0);const size=15;useEffect(()=>setP(0),[rows.length]);const last=Math.max(0,Math.ceil(rows.length/size)-1);return <>{rows.length?<><div className="table-scroll"><table><thead><tr>{headers.map((h:string,i:number)=><th key={i}>{h}</th>)}</tr></thead><tbody>{rows.slice(Math.min(p,last)*size,Math.min(p,last)*size+size).map(render)}</tbody></table></div><div className="pagination"><span>共 {rows.length} 条 · 每页 {size} 条</span><div><button className="icon-button" aria-label="上一页" disabled={!p} onClick={()=>setP(Math.max(0,p-1))}><ChevronRight className="rotate" size={15}/></button><span>{Math.min(p,last)+1} / {last+1}</span><button className="icon-button" aria-label="下一页" disabled={p>=last} onClick={()=>setP(p+1)}><ChevronRight size={15}/></button></div></div></>:empty}</>}
function ReportTitle({title,name,period,mode}:any){return <div className="report-title"><small>{mode==='demo'?'练习账套 · 不可用于申报':'财务报表参考'}</small><h2>{title}</h2><div><span>编制单位：{name}</span><span>{period} · 人民币元</span></div></div>}
function profitRows(_:any){return [['一、营业收入','revenue'],['减：营业成本','cost'],['项目毛利（辅助项）','grossProfit'],['税金及附加','surcharge'],['销售费用','selling'],['管理费用','management'],['财务费用','finance'],['二、利润总额','pretax'],['减：所得税费用（测算计提）','cit'],['三、净利润','net']];}
function balanceRows(b:any){return [['银行存款',b.bank],['应收及预收借方重分类',b.receivable],['预付及应付借方重分类',b.prepay],['其他应收及其他应付借方重分类',b.otherAr],['在制项目成本',b.wip],['固定资产净额',b.fixed],['待认证进项税额',b.pendingVat],['期末增值税留抵',b.vatCarry],['税费借方余额',b.taxAsset],['职工薪酬借方余额',b.socialAsset],['资产合计',b.assets],['应付及预付贷方重分类',b.payable],['预收及应收贷方重分类',b.advance],['其他应付及其他应收贷方重分类',b.otherAp],['应付职工薪酬与社保',b.social],['应交税费',b.tax],['负债合计',b.liabilities],['实收资本',b.capital],['未分配利润（含本期损益）',b.retained],['所有者权益合计',b.equity],['负债及所有者权益合计',b.liabilities+b.equity]];}
function ConfirmDialog({data,busy,close}:any){const [reason,setReason]=useState('');return <div className="modal-overlay"><div className="dialog" role="dialog" aria-modal="true" aria-label={data.title}><div className="dialog-symbol"><CircleAlert size={24}/></div><h2>{data.title}</h2><p>{data.description}</p>{data.reason&&<label className="field"><span>操作原因 <em>*</em></span><textarea autoFocus value={reason} onChange={e=>setReason(e.target.value)} placeholder="写明删除、修正或反结账的实际原因"/></label>}<div className="dialog-actions"><button className="button" disabled={busy} onClick={close}>取消</button><button className="button primary" disabled={busy||(data.reason&&!reason.trim())} onClick={async()=>{await data.run(reason);close();}}>{busy?<LoaderCircle size={15} className="spin"/>:<Check size={15}/>}确认</button></div></div></div>}
function RecordForm({initial,records,calc,mode,saving,close,onSave,onDelete,notify,onReimbursements,receiptTask,caseRoot='',taskAccess=false}:any){
 const [restoredTask]=useState<AITask|undefined>(()=>initial.kind==='entry'&&receiptTask?.kind==='receipt'&&receiptTask.input?.recordId===initial.id?receiptTask:undefined);
 const restored=restoredTask?.draft;
 const completed=restoredTask?.status==='done' && !!restoredTask.result && (restored?.status==='success'&&restored.review||restored?.status==='choose'||restored?.status==='idle');
 const [r,setR]=useState<Row>(()=>restoreReceiptDraft(initial,restored,records)),[error,setError]=useState(''),[uploading,setUploading]=useState(false);const panelRef=useRef<HTMLDivElement>(null),fileRef=useRef<HTMLInputElement>(null);const existing=records.some((x:Row)=>x.id===initial.id);const title:any={entry:'记一笔业务',project:'项目资料',contact:'合作方',employee:'员工资料',payroll:'工资与社保',labor:'个人劳务报酬',asset:'固定资产卡片',settings:'公司与税务设置',taxPeriod:'本月税算核实',adjustment:'手工调整凭证'};
 const [receiptStatus,setReceiptStatus]=useState<string>(completed?restored.status:restoredTask?'recognizing':'idle'),
 [receiptError,setReceiptError]=useState(''),[receiptResult,setReceiptResult]=useState<Row|null>(completed?restoredTask?.result:null),
 [receiptReview,setReceiptReview]=useState<Row|null>(completed?restored.review:null),[receiptSource,setReceiptSource]=useState<Row|null>(restored?.source||null),
 [autoRecognize,setAutoRecognize]=useState(true),[newContact,setNewContact]=useState<Row|null>(restored?.newContact??initial.contactDraft??null);
 const labelForSavedContact=r.kind==='contact'?records.find((row:Row)=>row.kind==='contact'&&row.id===r.id):undefined;
 const labelForCompany=records.find((row:Row)=>row.kind==='contact'&&row.id===r.contactId);
 const editedRef=useRef(new Set<string>(restored?.edited||[])),recordRef=useRef(r),busyUploadRef=useRef(false),aliveRef=useRef(true);recordRef.current=r;
 const taskId=useRef(restoredTask?.id||''),attempt=useRef(0),checkpointTimer=useRef<number|undefined>(undefined),leaving=useRef(false);
 const recordsRef=useRef(records);recordsRef.current=records;
 const recognizing=receiptStatus==='recognizing';
 const applyRecord=(next:Row)=>{recordRef.current=next;setR(next);};
 const patch=(key:string,value:any)=>{
  editedRef.current.add(key);
  const current=recordRef.current,next={...current,[key]:value};
  if(current.kind==='entry'){
   if(key==='projectId'&&value!==current.projectId){next.addonId='';next.contractId='';}
   if(key==='contactId'&&value!==current.contactId)next.contractId='';
   if(key==='contractId'){
    const contract=records.find((row:Row)=>row.kind==='contract'&&row.id===value);
    if(contract?.addonId)next.addonId=contract.addonId;
   }
   if(key==='addonId'&&records.some((row:Row)=>row.kind==='contract'&&row.id===current.contractId&&row.addonId&&row.addonId!==value))next.contractId='';
  }
  applyRecord(next);setError('');
 };
 useEffect(()=>{aliveRef.current=true;return()=>{aliveRef.current=false}},[]);
 function snapshot(){
  return {initial,caseRoot,existing,record:recordRef.current,newContact,source:receiptSource,edited:[...editedRef.current],status:receiptStatus,review:receiptReview};
 }
 // The queue keeps a draft, never an accounting entry. Only onSubmit can post it.
 useEffect(()=>{
  const id=taskId.current;
  if(!id)return;
  const value=snapshot();
  checkpointTimer.current=window.setTimeout(()=>{
   if(id===taskId.current&&!leaving.current)void saveTaskDraft(id,value).catch(()=>{});
  },450);
  return()=>window.clearTimeout(checkpointTimer.current);
 },[r,receiptSource,receiptStatus,receiptReview,newContact]);
 async function dismiss(){
  if(busyUploadRef.current||saving||leaving.current)return;
  const id=taskId.current;
  if(!id){
   if(JSON.stringify(recordRef.current)!==JSON.stringify(initial)&&!window.confirm('当前内容尚未保存，确认关闭吗？'))return;
   close();return;
  }
  leaving.current=true;
  window.clearTimeout(checkpointTimer.current);
  try{
   await saveTaskDraft(id,snapshot());
   if(!aliveRef.current||id!==taskId.current)return;
   notify(recognizing?'票据转入后台，可从 AI 任务继续填写':'已保留草稿，可从 AI 任务继续填写');
   close();
  }catch(e){
   if(!aliveRef.current)return;
   if(window.confirm('暂时无法保存后台草稿。关闭可能丢失刚才填写的内容，仍要关闭吗？'))close();
  }finally{leaving.current=false;}
 }
 useEffect(()=>{
  if(initial.kind!=='entry')return;
  const onEscape=()=>{void dismiss()};
  window.addEventListener('dismiss-entry-task',onEscape);
  return()=>window.removeEventListener('dismiss-entry-task',onEscape);
 });
 async function discardReceipt(){
  if(!taskId.current||leaving.current||saving||busyUploadRef.current||!window.confirm('放弃这笔未保存的修改并移除识别任务？已入账的记录不受影响。'))return;
  leaving.current=true;
  window.clearTimeout(checkpointTimer.current);
  try{await removeTask(taskId.current);taskId.current='';attempt.current++;if(aliveRef.current)close();}
  catch(e){if(aliveRef.current)notify('暂时无法移除任务，请稍后重试');}
  finally{leaving.current=false;}
 }
 useEffect(()=>{const p=panelRef.current;const el=p?.querySelector<HTMLElement>('input:not([disabled]),select');el?.focus();const handler=(e:KeyboardEvent)=>{if(e.key==='Tab'&&p){const els=Array.from(p.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href]'));if(e.shiftKey&&document.activeElement===els[0]){e.preventDefault();els.at(-1)?.focus()}else if(!e.shiftKey&&document.activeElement===els.at(-1)){e.preventDefault();els[0]?.focus();}}};p?.addEventListener('keydown',handler);return()=>p?.removeEventListener('keydown',handler)},[]);
 const projects=records.filter((x:Row)=>x.kind==='project').map((x:Row)=>[x.id,x.code+' · '+x.name]),contacts=[...records.filter((x:Row)=>x.kind==='contact'),...(newContact?[newContact]:[])].map((x:Row)=>[x.id,x.name+(x.id===newContact?.id?'（保存时新增）':'' )]),employees=records.filter((x:Row)=>x.kind==='employee').map((x:Row)=>[x.id,x.name]);
 const t=typeInfo(r.type),kind=r.kind;const candidates=[...records.filter((x:Row)=>x.id!==r.id),...(newContact?[newContact]:[]),r];
 let preview:any=null;try{preview=calculate(candidates,monthOf(r.date||r.payDate||r.month||calc.month)||calc.month)}catch{}
 const person=kind==='payroll'?preview?.people.payroll.find((x:Row)=>x.id===r.id):kind==='labor'?preview?.people.labor.find((x:Row)=>x.id===r.id):null;
 const lines=preview?.journals.filter((j:Row)=>j.source===r.id).flatMap((j:Row)=>j.lines)||[];
 function field(key:string,label:string,type='text',opts:Row={}){
  const control=type==='select'?<select aria-label={label} value={r[key]??''} required={opts.required} onChange={e=>patch(key,e.target.value)}><option value="">请选择{opts.blank||''}</option>{(opts.options||[]).map((o:any)=><option key={Array.isArray(o)?o[0]:o} value={Array.isArray(o)?o[0]:o}>{Array.isArray(o)?o[1]:o}</option>)}</select>:type==='textarea'?<textarea aria-label={label} value={r[key]??''} onChange={e=>patch(key,e.target.value)} placeholder={opts.placeholder} maxLength={1500}/>:<input aria-label={label} type={type} value={r[key]??''} onChange={e=>patch(key,e.target.value)} required={opts.required} min={opts.min} max={opts.max} step={type==='number'?'0.01':undefined} placeholder={opts.placeholder} disabled={opts.disabled} readOnly={opts.readOnly} maxLength={type==='text'?200:undefined}/>;
  if(key==='contactId'&&(kind==='entry'||kind==='project'))return <CompanyField className={'field '+(opts.full?'full':'')} caption={<>{label} {opts.required&&<em>*</em>}</>} hint={opts.tip}
   lookup={labelForCompany?{scene:'verify',keyword:labelForCompany.name,creditCode:labelForCompany.taxId,label:'核验企业信息'}:undefined}>{control}</CompanyField>;
  if(key==='name'&&(kind==='settings'||kind==='contact'))return <CompanyField className="field full" caption={<>{label} <em>*</em></>}
   lookup={{scene:r.taxId?'verify':'search',keyword:r.name,creditCode:r.taxId,label:kind==='settings'?'核验本企业':'查询或核验企业',
    localNames:records.filter((row:Row)=>row.kind==='contact').map((row:Row)=>row.name),
    onPick:c=>{patch('name',c.name);if(c.creditCode||r.name!==c.name)patch('taxId',c.creditCode||'');if(kind==='settings')patch('profileVerified',false)}}}>{control}</CompanyField>;
  return <label key={key} className={'field '+(opts.full?'full':'')}><span>{label} {opts.required&&<em>*</em>}</span><div className={'input-wrap '+(opts.suffix?'has-suffix':'')}>{control} {opts.suffix&&<small>{opts.suffix}</small>}</div>{opts.tip&&<small className="field-tip">{opts.tip}</small>}</label>
 }
 const projectField=field('projectId','归属项目','select',{options:projects,blank:'（非项目可留空）',tip:'留空通常归公司管理；制作成本业务须选项目。'}),contactField=field('contactId','合作方','select',{options:contacts,required:true,tip:contacts.length?'同一对象使用同一条登记。':'先到“合作方”登记客户、供应商或制片。'});
 const amountField=(key:string,label:string,required=false,tip='')=>field(key,label,'number',{required,min:0,suffix:'元',tip});
 function chooseReceipt(doc:Row,result:Row=receiptResult||{}){
  // The user may have changed the business scene while the model was running.
  doc={...doc,...receiptSuggestions({...doc,warnings:doc.extractionWarnings||[]},recordsRef.current,{entryType:recordRef.current.type,recordId:recordRef.current.id})};
  const before={...recordRef.current},fields={...doc.fields};let created:Row|null=null;
  if(!before.contactId&&!editedRef.current.has('contactId')&&doc.contactDraft?.name){const contact:Row={id:newId(),kind:'contact',...doc.contactDraft};created=contact;fields.contactId=contact.id;}
  const merged=mergeReceiptFields(before,fields,{baseline:initial,edited:editedRef.current,existing});
  if(created&&merged.record.contactId===created.id)setNewContact(created);
  const recognitionId=newId(),proof={id:recognitionId,fileId:result.fileId,documentKey:doc.key,model:result.model,at:new Date().toISOString(),appliedFields:merged.applied};
  applyRecord({...merged.record,receiptRecognitions:[...(before.receiptRecognitions||[]),proof].slice(-8)});
  const warnings=[...(result.warnings||[]),...(doc.warnings||[])];
  if(!merged.record.type)warnings.unshift('请选择这笔业务的实际场景；系统不会仅凭发票判断是否已付款或已验收');
  setReceiptReview({document:doc,before,recognitionId,applied:merged.applied,conflicts:merged.conflicts,warnings:[...new Set(warnings)]});setReceiptStatus('success');
 }
 function retireReceipt(){
  attempt.current++;
  window.clearTimeout(checkpointTimer.current);
  const previous=taskId.current;taskId.current='';
  if(previous)void removeTask(previous).catch(()=>{if(aliveRef.current)notify('之前的任务未能移除，请在 AI 任务中核对');});
 }
 async function recognizeAttachment(attachment:Row,resume?:AITask){
  if(!window.filmledger?.receipts||initial.kind!=='entry'||!attachment?.id)return;
  if(!resume)retireReceipt();
  const token=++attempt.current;
  const currentSource=()=>aliveRef.current&&token===attempt.current&&recordRef.current.attachments?.some((file:Row)=>file.id===attachment.id);
  setReceiptSource(attachment);setReceiptStatus('recognizing');setReceiptError('');setReceiptReview(null);setReceiptResult(null);
  try{
   const current=recordRef.current;
   const input={fileId:attachment.id,kind:'entry',entryType:current.type,recordId:current.id};
   let pending:Promise<any>;
   if(resume)pending=waitTask(resume.id);
   else if(taskAccess&&standalone&&(window as any).BAICE_AI){
    const draft={...snapshot(),source:attachment,review:null,status:'recognizing'};
    const task=startTask({kind:'receipt',title:attachment.name||'发票与凭证',input,draft});
    taskId.current=task.id;pending=task.result;
   }else pending=window.filmledger.receipts.recognize(input);
   const result=await pending;
   if(!currentSource())return;
   if(result?.fileId&&result.fileId!==attachment.id)throw Error('识别结果与当前附件不一致，已保留原有内容，请重试。');
   if(!Array.isArray(result?.documents)||!result.documents.length)throw Error('没有读到有效的票据字段，请检查原件是否清晰。');
   setReceiptResult(result);
   if(result.documents.length===1)chooseReceipt(result.documents[0],result);else setReceiptStatus('choose');
  }catch(e:any){
   if(!currentSource())return;
   if(e?.status&&!e.taskId&&!resume)taskId.current='';
   setReceiptError(receiptIssue(e));setReceiptStatus('error');
  }
 }
 useEffect(()=>{
  if(!restoredTask||completed)return;
  const source=recordRef.current.attachments?.find((file:Row)=>file.id===restoredTask.input?.fileId);
  if(source)void recognizeAttachment(source,restoredTask);
  else{setReceiptStatus('error');setReceiptError('找不到原始附件，请重新上传或从云盘选取。');}
 },[]);
 function retryReceipt(attachment:Row|null=receiptSource){
  if(attachment&&!busyUploadRef.current&&!recognizing&&!leaving.current)void recognizeAttachment(attachment);
 }
 function unlinkReceipt(attachment:Row){
  if(attachment.id===receiptSource?.id){
   retireReceipt();setReceiptSource(null);setReceiptReview(null);setReceiptResult(null);setReceiptError('');setReceiptStatus('idle');
  }
  patch('attachments',recordRef.current.attachments.filter((file:Row)=>file.id!==attachment.id));
 }
 function undoReceipt(){
  if(!receiptReview)return;const current={...recordRef.current};for(const name of receiptReview.applied){if(!editedRef.current.has(name)&&String(current[name]??'')===String(receiptReview.document.fields[name]??(name==='contactId'?newContact?.id:''))){current[name]=receiptReview.before[name]??'';}}
  current.receiptRecognitions=(current.receiptRecognitions||[]).filter((x:Row)=>x.id!==receiptReview.recognitionId);applyRecord(current);if(newContact&&current.contactId!==newContact.id)setNewContact(null);setReceiptReview(null);setReceiptResult(null);setReceiptStatus('idle');
 }
 function adoptReceipt(conflict:Row){patch(conflict.field,conflict.value);setReceiptReview(old=>old?{...old,conflicts:old.conflicts.filter((c:Row)=>c.field!==conflict.field)}:old);}
 function changeEntryType(value:string){
  if(value==='project-reimbursement'){
   if(taskId.current){
    if(!leaving.current&&!busyUploadRef.current){
     leaving.current=true;
     window.clearTimeout(checkpointTimer.current);
     saveTaskDraft(taskId.current,snapshot()).then(()=>{if(aliveRef.current)onReimbursements()}).catch(()=>notify('未能保留当前草稿，请稍后再试')).finally(()=>{leaving.current=false});
    }
   }else if(JSON.stringify(r)===JSON.stringify(initial)||window.confirm('当前内容尚未保存，确认打开项目报销单？'))onReimbursements();
   return;
  }
  patch('type',value);patch('deductible',false);
  if(!receiptReview){if(!editedRef.current.has('vat'))applyRecord({...recordRef.current,vat:''});return;}
  const doc=receiptReview.document,suggestions=receiptSuggestions({...doc,warnings:doc.extractionWarnings||[]},records,{entryType:value,recordId:r.id});
  if(!editedRef.current.has('amount')&&receiptReview.applied.includes('amount')&&String(recordRef.current.amount)===String(doc.fields.amount))applyRecord({...recordRef.current,amount:suggestions.fields.amount??''});
  setReceiptReview(old=>old?{...old,document:{...doc,...suggestions},warnings:[...new Set([...(receiptResult?.warnings||[]),...suggestions.warnings])],conflicts:old.conflicts.filter((c:Row)=>c.field!=='amount'||suggestions.fields.amount!==undefined).map((c:Row)=>c.field==='amount'?{...c,value:suggestions.fields.amount}:c)}:old);
 }
 async function attach(file:File){
  if(mode==='demo'){notify('练习账套不上传真实附件，请在正式账套使用。');return;}
  if(busyUploadRef.current||recognizing||leaving.current)return;
  if(file.size>8*1024*1024||!file.size||!['application/pdf','image/jpeg','image/png','image/webp'].includes(file.type)){notify('支持PDF、JPG、PNG、WebP，单个文件1字节至8MB');return;}
  busyUploadRef.current=true;setUploading(true);setReceiptError('');if(kind==='entry'&&window.filmledger?.receipts)setReceiptStatus('uploading');
  try{let b:any;const source=adoptedFile(file);if(source)b=await (window as any).filmledger.drive('/adopt',{id:source});else{const f=new FormData();f.append('file',file);const res=await fetch('/api/files',{method:'POST',body:f});b=await res.json();if(!res.ok)throw Error(b.error);}if(!aliveRef.current)return;applyRecord({...recordRef.current,attachments:[...(recordRef.current.attachments||[]),b]});
   if(kind==='entry'&&autoRecognize&&window.filmledger?.receipts)void recognizeAttachment(b);else{setReceiptStatus('idle');notify('附件已上传，保存业务后完成关联');}
  }catch(e:any){if(aliveRef.current){notify(e.message);setReceiptStatus('idle');}}
  finally{busyUploadRef.current=false;if(aliveRef.current){setUploading(false);if(fileRef.current)fileRef.current.value='';}}
 }
 async function fromTimelineDrive(file:File){
  if(busyUploadRef.current)return;busyUploadRef.current=true;setUploading(true);
  try{const uploaded=await (window as any).filmledger.drive('/adopt',{id:adoptedFile(file)});
   applyRecord({...recordRef.current,pendingTimelineFileId:uploaded.id,pendingTimelineName:uploaded.name,attachments:[...(recordRef.current.attachments||[]),uploaded]});
  }finally{busyUploadRef.current=false;setUploading(false)}
 }
 function onSubmit(e:React.FormEvent){e.preventDefault();if(busyUploadRef.current||leaving.current)return;
 if(r.kind==='settings'&&((editedRef.current.has('city')&&(r.city||r.taxConfirmed))||(r.taxConfirmed&&!initial.taxConfirmed))&&!taxPortalFor(r.city)){setError('请选择完整的税务登记省份和城市。');return;}
 if(r.kind==='taxPeriod'&&r.confirmed){for(const k of ['small','half','eduExempt','cityRate','eduRate','localRate'])if(r[k]===''||r[k]===undefined)r[k]=calc.settings[k];}const errors=validateRecord(r,candidates);if(errors.length){setError(errors.join('；'));return;}if(recognizing&&!window.confirm('票据正在识别。现在保存将直接按已填写的内容记账，不再自动填入后续结果。确认保存？'))return;const {receiptQuick,contactDraft,...clean}=r;onSave(clean,newContact&&r.contactId===newContact.id?newContact:undefined);}
 const attachments=<div className="form-section receipt-section"><h3><Paperclip size={15}/>{kind==='entry'&&window.filmledger?.receipts?'上传发票与凭证':'合同、发票与回单'}</h3><p className="field-tip">支持 PDF、JPG、PNG、WebP，单个不超过 8MB。{window.filmledger?.cloud?'原件随账务保存在本工作台。':'附件保存在本机，完整备份会一起打包。'}{kind==='entry'&&window.filmledger?.receipts?(standalone?' PDF 支持 1 至 6 页。新票据将由豆包助手自动识别，请核对后保存。':' PDF支持1至6页；上传后豆包自动识别并填表。'):''}</p>
 {!standalone&&kind==='entry'&&window.filmledger?.receipts&&<label className="receipt-auto"><input type="checkbox" checked={autoRecognize} disabled={uploading} onChange={e=>setAutoRecognize(e.target.checked)}/><span>上传后自动识别并填写<small>本次附件发送给小柏已连接的豆包视觉模型，计入现有预算</small></span></label>}
 {(r.attachments||[]).map((a:Row)=><div className="attached-file" key={a.id}><Paperclip size={14}/><AttachmentPeek id={a.id} name={a.name}><a href={'/api/files/'+a.id} target="_blank">{a.name}</a></AttachmentPeek>{kind==='entry'&&window.filmledger?.receipts&&<button type="button" className="text-button" disabled={uploading||recognizing} onClick={()=>retryReceipt(a)}>{recognizing&&receiptSource?.id===a.id?'识别中':'豆包识别'}</button>}<button type="button" className="icon-button" disabled={uploading} aria-label={'移除附件关联'+a.name} onClick={()=>unlinkReceipt(a)}><X size={13}/></button></div>)}
 <AssetButton adopt maxMB={8} accept=".pdf,.jpeg,.jpg,.png,.webp" confirmAI={!standalone&&kind==='entry'&&autoRecognize} onFile={attach} disabled={uploading||recognizing}/><input type="file" hidden accept="application/pdf,image/jpeg,image/png,image/webp" ref={fileRef} onChange={e=>{if(e.target.files?.[0])attach(e.target.files[0])}}/><button type="button" className="upload-zone" disabled={uploading||recognizing||mode==='demo'} onClick={()=>fileRef.current?.click()}>{uploading||recognizing?<LoaderCircle size={18} className="spin"/>:<Upload size={18}/>}<span>{mode==='demo'?'练习模式无需上传真实资料':uploading?'正在上传…':recognizing?'正在处理本次附件，可继续填写下方内容':kind==='entry'&&autoRecognize&&window.filmledger?.receipts?'上传发票 / 凭证，自动填入信息':'选择凭证附件'}</span></button>
 {kind==='entry'&&<ReceiptResult queued={!!taskId.current} onMinimize={dismiss} status={receiptStatus} error={receiptError} result={receiptResult} review={receiptReview} onChoose={chooseReceipt} onRetry={receiptSource?()=>retryReceipt():undefined} onAdopt={adoptReceipt} onUndo={undoReceipt} records={records} newContact={newContact&&r.contactId===newContact.id?newContact:null}/>}
 </div>;

 return <div className="drawer-overlay" onMouseDown={e=>{if(e.target===e.currentTarget&&!saving&&!uploading)dismiss()}}><div className={'record-drawer '+(['entry','payroll','labor','adjustment'].includes(kind)?'wide':'')} ref={panelRef} onKeyDown={e=>{if(e.key==='Escape'&&uploading){e.preventDefault();e.stopPropagation();}}} role="dialog" aria-modal="true" aria-label={title[kind]}><div className="drawer-header"><div><small>{existing?'编辑记录':'新增记录'} · {mode==='demo'?'独立练习账套':'正式账套'}</small><h2>{title[kind]}</h2></div><button className="icon-button" aria-label="关闭录入窗口" type="button" disabled={saving||uploading} onClick={dismiss}><X size={21}/></button></div><form onSubmit={onSubmit} className="drawer-form"><div className="form-body"><div className="form-main">
 {kind==='entry'&&<>{window.filmledger?.receipts&&attachments}<div className="form-section"><h3>这笔业务，发生了什么？</h3><label className="field full"><span>业务场景 <em>*</em></span><select aria-label="业务场景" required value={r.type} onChange={e=>changeEntryType(e.target.value)}><option value="">请选择实际业务场景</option>{Array.from(new Set(TYPES.map(t=>t[2]))).map(g=><optgroup label={g} key={g}>{g==='制片报销'&&mode==='real'&&window.filmledger?.reimbursements&&<option value="project-reimbursement">项目报销单</option>}{TYPES.filter(t=>t[2]===g).map(t=><option key={t[0]} value={t[0]}>{t[1]}</option>)}</optgroup>)}</select></label><div className="scenario-tip"><Info size={15}/>{t?.[3]}</div></div><div className="form-section"><h3>基本信息</h3><div className="form-grid">{field('contractId','关联合同（选填）','select',{options:records.filter((x:Row)=>x.kind==='contract'&&(!r.projectId||x.projectId===r.projectId)&&(!r.contactId||x.contactId===r.contactId)).map((x:Row)=>[x.id,x.code+' · '+x.name]),tip:'保存后仍需在合同详情中按实际金额关联流水，避免自动重复分摊。'})}{field('date','业务日期','date',{required:true})}{field('doc','内部单据号','text',{required:true,tip:'每笔唯一，区别于发票号码。'})}{projectField}{records.some((row:Row)=>row.kind==='projectAddon'&&row.projectId===r.projectId)&&field('addonId','所属增项（选填）','select',{options:records.filter((row:Row)=>row.kind==='projectAddon'&&row.projectId===r.projectId).map((row:Row)=>[row.id,row.name]),blank:'（主项目）'})}{contactField}{amountField('amount',t?.[4]==='tax'?'本次税额':'含税金额 / 实际收付额',true,t?.[4]==='tax'?'这里填税额，不是发票价税合计。':r.type==='discount'?'填正数；程序自动反向冲减。':'始终用元，例如10.6万元填106000。')}{field('memo','摘要','text',{placeholder:'例如：某品牌宣传片首款'})}</div></div>{['sale','cost'].includes(t?.[4]||'')&&<div className="form-section"><h3>税额与发票</h3><div className="form-grid">{field('rate','税率','select',{required:true,options:[[0,'0%'],[1,'1%'],[3,'3%'],[6,'6%'],[9,'9%'],[13,'13%'],...(![0,1,3,6,9,13].includes(Number(r.rate))&&r.rate!==''?[[r.rate,r.rate+'%（票面）']]:[])],tip:'按实际税目与票面填写。'})}{amountField('vat','本行票面税额（选填）',false,'留空自动换算；填0代表确认为0，多行分摊不要重复填整票税额。')}{field('invoice','发票号码','text',{full:true,placeholder:'按文本保存完整号码'})}{t?.[4]==='cost'&&<label className="check-field full"><input type="checkbox" checked={!!r.deductible} onChange={e=>patch('deductible',e.target.checked)}/><span><b>符合进项抵扣条件</b><small>先记待认证；属期确认后，另记“进项勾选抵扣”。</small></span></label>}</div></div>}{['advance_vat','defer_vat'].includes(r.type)&&<div className="form-grid">{field('rate','原适用税率','select',{required:true,options:[[1,'1%'],[3,'3%'],[6,'6%'],[9,'9%'],[13,'13%']],tip:'用于还原本月增值税销售额，按原业务填写。'})}{field('invoice','关联发票号码（选填）')}</div>}{field('evidence','凭证状态','select',{options:['齐全','待补','无需发票'],required:true})}{!window.filmledger?.receipts&&attachments}</>}
 {(kind==='project'||kind==='entry')&&<div className="bw-inline">
 {r.opcOrderId&&<Note>委托仅预填挂账信息。请核对签约主体、税率、金额和入账日，实际收付另行登记。</Note>}
 {newContact&&r.contactId===newContact.id?<CompanyField caption="新增合作方全称 · 保存时一并建档"
  lookup={{scene:'search',localNames:records.filter((row:Row)=>row.kind==="contact").map((row:Row)=>row.name),keyword:newContact.name,label:'查找企业',
   onPick:c=>setNewContact({...newContact,name:c.name,taxId:c.creditCode||(newContact.name===c.name?newContact.taxId:'')})}}>
  <input value={newContact.name} required onChange={e=>setNewContact({...newContact,name:e.target.value})}/>
 </CompanyField>:<button type="button" className="text-button" onClick={()=>{const c={kind:'contact',id:newId(),role:kind==='project'||r.type?.startsWith('sale')?'客户':'供应商',name:''};setNewContact(c);patch('contactId',c.id)}}><Plus size={15}/>同时新增{kind==='project'?'客户':'合作方'}</button>}
 </div>}
 {kind==='project'&&<>{taskAccess&&!records.some((row:Row)=>row.id===r.id)&&<Note>已连接豆包时，保存后会用项目摘要和金额自动评估，生成预算与组队草稿。使用中台授权时由中台转发，会消耗额度。</Note>}{!!window.filmledger?.receipts&&<section className="form-section"><h3>制片排期 timeline</h3><p>{standalone?'上传 Word、PDF 或 Excel。保存项目后，豆包助手会自动识别排期，核对后再更新日历。':'可先上传制片给你的 Word、PDF 或 Excel；保存项目后进入豆包识别核对，排期与商务履约分别管理。'}</p><AssetButton label="从云盘选择排期" accept=".pdf,.doc,.docx,.xlsx,.png,.jpg,.jpeg,.webp" disabled={uploading} adopt internal={false} confirmAI={!standalone} onFile={fromTimelineDrive}/><input type="file" accept=".pdf,.doc,.docx,.xlsx,.png,.jpg,.jpeg,.webp" disabled={uploading||mode==='demo'} onChange={async e=>{const f=e.target.files?.[0];if(!f)return;setUploading(true);busyUploadRef.current=true;try{const uploaded=await uploadProjectFile(f);patch('pendingTimelineFileId',uploaded.id);patch('pendingTimelineName',uploaded.name);patch('attachments',[...(recordRef.current.attachments||[]),uploaded]);}catch(error:any){setError(error.message);}finally{setUploading(false);busyUploadRef.current=false;}}}/>{r.pendingTimelineName&&<p>{r.pendingTimelineName} · 保存后核对识别结果</p>}</section>}<Note>合同和预算只用于管理，不自动生成收入、成本。完工日只结转已发生的制作投入，不自动确认收入。</Note><div className="form-grid">{field('code','项目编号','text',{readOnly:true,placeholder:'保存后自动分配 P001、P002…'})}{field('name','项目名称','text',{required:true})}<CategoryField value={r.categoryId||''} onChange={id=>patch('categoryId',id)}/>{field('contactId','代理 / 客户','select',{options:contacts,full:true})}{amountField('contract','合同含税金额',true,'只填原项目含税额。项目卡自动汇总客户增项，请勿重复加到这里。')}{field('rate','合同税率','select',{options:[[0,'0%'],[6,'6%'],[9,'9%'],[13,'13%']],required:true})}{amountField('budget','制作成本预算',true,'填预计制作投入，不含可抵扣进项税。')}{field('completionDate','完工成本结转日','date',{tip:'未完工先留空。填入后将投入转为营业成本。'})}{field('note','项目备注','textarea',{full:true})}</div></>}
 {kind==='contact'&&<>{labelForSavedContact&&<ContactReports id={labelForSavedContact.id} name={labelForSavedContact.name}/>}<Note>旧账的应收、预付、应付请到「公司与设置」录入期初。后续往来金额在收支中录入。</Note><div className="form-grid">{field('name','公司全称 / 个人姓名','text',{required:true,full:true})}{field('role','对象类型','select',{options:['客户','供应商','制片 / 员工','股东','其他'],required:true})}{Object.entries(PARTY_KEYS).filter(([k])=>k!=='name').map(([k,v])=>field(k,v as string,k==='email'?'email':'text'))}{field('note','备注','textarea',{full:true})}</div></>}
 {kind==='employee'&&<><Note>仅登记本公司真实任职受雇的员工。独立摄影、灯光等个人劳务在“个人劳务”登记，无需建成员工。</Note><div className="form-grid">{field('name','姓名','text',{required:true})}{field('joinDate','实际入职日期','date',{required:true})}{field('document','证件号码','text',{required:true,full:true,tip:'正式账套按本人真实证件填写，导出扣缴明细时会完整显示。'})}{field('resident','税收身份','select',{options:['居民个人'],required:true,full:true,tip:'本版仅支持居民个人普通扣缴计算。'})}{field('note','备注','textarea',{full:true})}</div></>}
 {kind==='payroll'&&<><Note>同一员工同一发薪月合并一行。空发薪日代表仅计提；填发薪日后自动记实发银行付款与代扣，不要再记一遍付款。</Note><div className="form-section"><h3>员工与工资</h3><div className="form-grid">{field('employeeId','员工','select',{options:employees,required:true,tip:employees.length?'':'请先关闭窗口，在员工名册登记员工。'})}{projectField}{field('month','工资归属月','month',{required:true})}{field('payDate','实际发薪日','date',{tip:'尚未发放时留空；个税按发薪所属月计算。'})}{amountField('gross','应发工资',true)}</div></div><div className="form-section"><h3>社保与公积金</h3><div className="form-grid">{amountField('personalSocial','个人社保')}{amountField('personalFund','个人公积金')}{amountField('employerSocial','单位社保')}{amountField('employerFund','单位公积金')}</div><p className="field-tip">填当地实际缴款单金额，不是缴费比例。社保机构实际扣款仍要另记“缴纳社保公积金”。</p></div><details className="form-details"><summary>其他扣除与实扣个税 <ChevronDown size={14}/></summary><div className="form-grid">{amountField('special','本次专项附加扣除')}{amountField('otherDeduction','其他依法扣除')}{amountField('exempt','免税收入')}{amountField('relief','本次减免税')}{amountField('actualPit','实扣个税覆盖（选填）',false,'空白自动算；填0即确认本次扣税0。仅在有核实依据时覆盖。')}{field('note','覆盖依据 / 备注','text')}</div></details></>}
 {kind==='labor'&&<><Note>适用于居民个人普通劳务预扣；不是工资、经营所得或非居民扣缴。税前应付不等于对方税后到手价。</Note><div className="form-grid">{field('date','实际付款日','date',{required:true})}{field('doc','内部单据号','text',{required:true})}{field('name','收款人姓名','text',{required:true})}{field('document','证件号码','text',{required:true})}{field('category','费用归属','select',{options:['项目','管理','销售'],required:true})}{projectField}{field('batch','连续同类劳务计税批次','text',{required:true,full:true,tip:'同一人同一月连续同类劳务用相同批次，例如2026-11-P001-摄影。'})}{amountField('gross','税前劳务应付额',true)}{amountField('invoiceVat','实际发票增值税',false,'不是个人所得税；无此税额时填0。劳务成本本版含该税额，不自动抵扣。')}{amountField('actualPit','实扣个税覆盖（选填）',false,'正常留空；经核实才覆盖，填0与留空不同。')}{field('evidence','凭证状态','select',{options:['齐全','待补','无需发票'],required:true})}{field('note','核实依据 / 备注','textarea',{full:true})}</div>{attachments}</>}
 {kind==='asset'&&<><Note>卡片不会再次确认设备采购。原值须与关联购置的入账价值一致，次月起直线折旧；处置需另做会计调整。</Note><div className="form-grid">{field('name','资产名称','text',{required:true,full:true})}<label className="field full"><span>关联购置记录 <em>*</em></span><select aria-label="关联购置记录" required value={r.purchaseId||''} onChange={e=>{const p=records.find((x:Row)=>x.id===e.target.value);if(p){const tax=p.vat!==''&&p.vat!==undefined?cents(p.vat):Math.round(cents(p.amount)*Number(p.rate)/(100+Number(p.rate)));setR(s=>({...s,purchaseId:p.id,original:yuan(cents(p.amount)-(p.deductible?tax:0))}));}else patch('purchaseId','')}}><option value="">请选择已登记的设备购置</option>{records.filter((x:Row)=>x.kind==='entry'&&['asset_buy','asset_ap'].includes(x.type)).map((x:Row)=><option key={x.id} value={x.id}>{x.date} · {x.doc} · {x.memo||money(cents(x.amount))}</option>)}</select></label>{amountField('original','入账原值',true)}{amountField('residual','预计净残值')}{field('useDate','达到可使用状态日期','date',{required:true})}{field('life','预计折旧月数','number',{required:true,min:1,max:600,suffix:'个月'})}{projectField}{field('disposeDate','停止使用 / 处置日（选填）','date',{tip:'当月及之前折旧按卡片规则计算，资产处置分录需另行调整。'})}</div></>}
 {kind==='settings'&&<><div className="form-section"><h3>公司资料</h3><div className="form-grid">{field('name','公司全称','text',{required:true,full:true})}{field('workspaceName','工作台名称')}{field('taxId','纳税人识别号')}
 <TaxCityFields value={r.city||''} onChange={value=>patch('city',value)} edited={editedRef.current.has('city')} confirming={!!r.taxConfirmed&&!initial.taxConfirmed}/>
 {Object.entries(PARTY_KEYS).filter(([k])=>!['name','taxId'].includes(k)).map(([k,v])=>field(k,v as string,k==='email'?'email':'text'))}<label className="check-field full"><input type="checkbox" checked={!!r.profileVerified} onChange={e=>patch('profileVerified',e.target.checked)}/><span>公司地址和开户银行已核对，可用于合同自动填充</span></label>{field('startDate','账套启用日期','date',{required:true,disabled:records.some((x:Row)=>['opening','entry','payroll','labor','adjustment'].includes(x.kind)),tip:'已有业务后不可直接修改，避免遗漏历史。'})}{field('accounting','会计制度备案','select',{options:['待核实','小企业会计准则','企业会计准则（需另行调整映射）'],required:true})}</div></div><div className="form-section"><h3>税费测算参数</h3><Note tone="warn">请根据实际税目、登记地及资格核实，不能只因系统有默认值就直接申报。优惠政策适用期至2027年底；以后年度需重新核查。</Note><div className="form-grid">{field('rate','默认服务税率','number',{min:0,max:100,suffix:'%'})}{field('cityRate','城建税率','select',{options:[[7,'7%'],[5,'5%'],[1,'1%']]})}{field('eduRate','教育费附加率','number',{min:0,max:100,suffix:'%'})}{field('localRate','地方教育附加率','number',{min:0,max:100,suffix:'%'})}{field('small','小型微利企业资格','select',{options:['待确认','是','否']})}{field('half','六税两费减半资格','select',{options:['待确认','是','否']})}{field('eduExempt','月销售额条件下教育附加免征','select',{options:['待确认','是','否'],tip:'按实际核定纳税周期、销售额及政策核实。'})}{amountField('priorLoss','启用年度可弥补以前年度亏损',false,'无可弥补亏损时保留 0。以后年度在本月税算核实项中填写。')}</div><label className="check-field"><input type="checkbox" checked={!!r.taxConfirmed} onChange={e=>patch('taxConfirmed',e.target.checked)}/><span><b>我已核实以上税务参数与资格</b><small>登记城市、会计备案和资格未确认前，请保留未勾选。</small></span></label></div></>}
 {kind==='taxPeriod'&&<><Note>这些是人工核实项，不替代各税种判断。纳税调整影响所得税测算，不直接改会计利润；其他税费计提会影响利润和应交税费。</Note><div className="form-grid">{field('month','所属月份','month',{required:true,disabled:true})}{field('adjustment','本月纳税调整净额','number',{suffix:'元',tip:'调增填正数，调减填负数；系统按年度累计汇总。'})}{amountField('otherTaxes','本月其他税费计提',false,'印花税等核实后填写。已用调整凭证计提的不要再填。')}{amountField('priorLoss','本年可弥补以前年度亏损（选填）',false,'同年沿用最近一次核实金额，空白不覆盖；新年默认0，不沿用上年。')}{field('vatSales','本月增值税销售额覆盖（选填）','number',{suffix:'元',tip:'正常留空按纳税时点业务算；调整凭证等特殊情况核实后覆盖，用于附加免征判断。'})}<details className="form-details full"><summary>本月税务政策参数（不改历史月份）<ChevronDown size={14}/></summary><div className="form-grid">{field('small','本月小型微利企业资格','select',{options:['是','否'],blank:'（沿用公司设置）'})}{field('half','本月六税两费减半','select',{options:['是','否'],blank:'（沿用公司设置）'})}{field('eduExempt','本月教育附加免征资格','select',{options:['是','否'],blank:'（沿用公司设置）'})}{field('cityRate','本月城建税率','select',{options:[[7,'7%'],[5,'5%'],[1,'1%']],blank:'（沿用公司设置）'})}{field('eduRate','本月教育附加率','number',{min:0,max:100,suffix:'%'})}{field('localRate','本月地方教育附加率','number',{min:0,max:100,suffix:'%'})}</div><p className="field-tip">资格改变时可在本月单独填写；留空沿用公司设置。勾选核对后会保留本月使用的参数。</p></details>{field('note','核对依据 / 其他税种说明','textarea',{full:true,placeholder:'记录申报端核对结果、税务调整和其他税种判断。'})}<label className="check-field full"><input type="checkbox" checked={!!r.confirmed} onChange={e=>patch('confirmed',e.target.checked)}/><span><b>已核对本月税算与实际申报依据</b><small>含纳税时点、进项确认属期、工资劳务、附加减免及其他税种。</small></span></label></div></>}
 {kind==='adjustment'&&<><Note tone="warn">用于会计人员处理特殊事项。先确定会计科目与借贷方向，不能用虚构凭证补平差额。</Note><div className="form-grid">{field('date','凭证日期','date',{required:true})}{field('doc','内部单据号','text',{required:true})}{projectField}{contactField}{field('memo','调整原因与依据','textarea',{required:true,full:true})}</div><h3>借贷分录</h3><div className="adjustment-lines">{(r.lines||[]).map((l:Row,i:number)=><div className="adjustment-row" key={i}><select aria-label={'分录'+(i+1)+'科目'} value={l.account} onChange={e=>patch('lines',r.lines.map((x:Row,k:number)=>i===k?{...x,account:e.target.value}:x))}>{Object.entries(ACCOUNTS).map(([v,n])=><option key={v} value={v}>{v} {n}</option>)}</select>{['debit','credit'].map(k=><input key={k} aria-label={'分录'+(i+1)+(k==='debit'?'借方':'贷方')} type="number" min="0" step="0.01" placeholder={k==='debit'?'借方':'贷方'} value={l[k]} onChange={e=>patch('lines',r.lines.map((x:Row,j:number)=>i===j?{...x,[k]:e.target.value}:x))}/>)}<button type="button" className="icon-button" aria-label={'移除分录'+(i+1)} onClick={()=>patch('lines',r.lines.filter((_:any,k:number)=>k!==i))}><X size={14}/></button></div>)}</div><button className="button" type="button" onClick={()=>patch('lines',[...r.lines,{account:'6602',debit:'',credit:''}])}><Plus size={14}/>增加一行</button></>}
 </div>{['entry','payroll','labor','adjustment'].includes(kind)&&<aside className="form-preview"><span className="preview-icon"><Calculator size={20}/></span><h3>这笔账，如何记录</h3><p>随输入自动预览，保存后同步更新项目与报表。</p>{person&&<dl className="preview-values"><div><dt>本次个税</dt><dd>¥ {money(person.tax)}</dd></div><div><dt>{kind==='payroll'&&!r.payDate?'预计实发（尚未支付）':'实际支付净额'}</dt><dd>¥ {money(person.net)}</dd></div>{kind==='payroll'&&<div><dt>公司人工成本</dt><dd>¥ {money(person.cost)}</dd></div>}</dl>}{lines.length>0?<div className="preview-lines">{lines.map((l:Row,i:number)=><div key={i}><Badge tone={l.amount>0?'violet':'neutral'}>{l.amount>0?'借':'贷'}</Badge><span>{(ACCOUNTS as any)[l.account]}<b>{money(Math.abs(l.amount))}</b></span></div>)}</div>:<div className="preview-empty"><Layers size={25}/><span>填好金额后<br/>这里会显示自动分录</span></div>}<div className="preview-reminder"><ShieldCheck size={15}/><span>{kind==='payroll'?'实际扣缴与自然人扣缴端核对，特殊规则按实处理。':kind==='labor'?'相同人、月、连续批次自动合并预扣；请确认所得性质。':'每笔业务独立登记，内部单据号不可重复。'}</span></div></aside>}</div>
 {error&&<div className="form-error" role="alert"><CircleAlert size={16}/>{error}</div>}<div className="drawer-actions">{existing&&kind!=='settings'&&<button className="button danger-text" type="button" disabled={saving} onClick={()=>onDelete(r)}><Trash2 size={15}/>删除</button>}{taskId.current?<button className="text-button danger-text" type="button" disabled={saving||uploading} onClick={discardReceipt}>放弃草稿</button>:<span className="save-note"><CloudCheck size={14}/>{mode==='demo'?'练习数据独立保存':'保存后自动更新账目'}</span>}<button className="button" type="button" disabled={saving||uploading} onClick={dismiss}>{taskId.current?recognizing?'转到后台':'保留草稿':'取消'}</button><button className="button primary" disabled={saving||uploading} type="submit">{saving?<LoaderCircle size={16} className="spin"/>:<Check size={16}/>}保存{kind==='entry'?'并记账':''}</button></div></form></div></div>;
}
function ProjectDetail({reviewReload,writable,assess,totals,onPartner,partnerData,onOrder,plan,initialAddon,onDrive,onCollaborate,onAgency,project:p,calc,records,label,close,onEdit,onEntry,onContracts,onLifecycle,onState,onSaveAddon,saving}:any){const js=calc.journals.filter((j:Row)=>j.projectId===p.id);return <div className="drawer-overlay" onMouseDown={e=>{if(e.target===e.currentTarget)close()}}><aside className="project-detail" role="dialog" aria-modal="true" aria-label={p.name}><div className="drawer-header"><div><small>{p.code} · 项目详情</small><h2>{p.name}</h2></div><button className="icon-button" aria-label="关闭项目详情" onClick={close}><X size={21}/></button></div><div className="project-detail-body"><div className="detail-title"><span className="project-icon"><Clapperboard size={25}/></span><div><h3>{p.viaPartner?'承接项目':label(p.contactId)||'客户待补充'}</h3><Badge tone={projectBucket(p)==='进行中'?'violet':'green'}>{projectBucket(p)} · {projectStage(p.id,records)}</Badge></div>{writable&&<button className="button biin-wide-action" onClick={onEdit}><Pencil size={14}/>编辑项目</button>}
 <button className="biin-project-life" onClick={onLifecycle}><CalendarDays size={16}/>全周期管理<ChevronRight size={15}/></button></div>{onDrive&&<button className="button" onClick={onDrive}><FolderOpen size={16}/>项目资料</button>} {onCollaborate&&<button className="button primary" onClick={onCollaborate}><Network size={16}/>委托伙伴</button>}{onCollaborate&&writable&&<PitchButton projectId={p.id}>前期投入</PitchButton>}{reviewReload&&<ReviewButton reload={reviewReload} projectId={p.id}/>} <div className="w32-category">项目类别 · {categoryName(p.categoryId)}</div><FinanceHighlight key={p.id} projectId={p.id} local={{profit:p.profit,cash:p.cash,cost:p.cost,month:calc.month}}/>{assess?<ProjectAssessment key={p.id} projectId={p.id}/>:onCollaborate&&<button className="button p33-action" onClick={()=>plan(p.id)}>项目总览 · 智能组队</button>}
 {onPartner&&<ProjectBudget key={p.id} projectId={p.id} contract={totals?.totalCents||0} cost={cents(partnerData?partnerBudget(p,partnerData).total:p.budget)} onPartner={partnerData?.connected?onPartner:undefined}/>}
 {partnerData&&<ProjectPartners data={partnerData} project={p} onOrder={onOrder}/>}
 <ProjectPosition id={p.id} records={records} extraBudget={partnerData?Math.round((partnerBudget(p,partnerData).committed+partnerBudget(p,partnerData).extras)*100):0}/><ProjectAddons totals={totals} initialAddon={initialAddon} projectId={p.id} records={records} saving={saving} onSave={onSaveAddon} onContract={onContracts} onEntry={id=>onEntry('sale_ar',id)}/><details><summary>所选月份财务摘要 · {calc.month}</summary><div className="detail-stats"><ContractAmount project={p} totals={monthEnd(calc.month)<nowDate()?projectContractAmounts(records,monthEnd(calc.month)).get(p.id):totals}/><div><small>已确认收入（不含税）</small><b>¥ {money(p.revenue)}</b></div><div><small>累计制作投入</small><b>¥ {money(p.cost)}</b></div><div><small>项目毛利参考</small><b>¥ {money(p.profit)}</b></div></div><div className="detail-progress"><span>项目卡预算使用</span><b>{cents(partnerData?partnerBudget(p,partnerData).total:p.budget)?Math.round(p.cost/cents(partnerData?partnerBudget(p,partnerData).total:p.budget)*100):0}%</b><div className="progress"><span style={{width:Math.min(100,p.cost/Math.max(1,cents(partnerData?partnerBudget(p,partnerData).total:p.budget))*100)+'%'}}/></div><small>预算 ¥ {money(cents(partnerData?partnerBudget(p,partnerData).total:p.budget))} · 在制成本 ¥ {money(p.wip)}</small></div></details><div className="detail-quick"><button onClick={()=>onEntry('receive_advance')}><ArrowDownLeft size={17}/>客户预付款</button><button onClick={()=>onEntry('vendor_ap')}><ReceiptText size={17}/>制作分包结算</button><button onClick={()=>onEntry('producer_advance')}><Wallet size={17}/>制片备用金</button></div><button className="button biin-wide-action" onClick={()=>onContracts()}><FileText size={16}/>查看项目合同（{records.filter((x:Row)=>x.kind==='contract'&&x.projectId===p.id).length}份）</button>{onAgency&&<button className="button" onClick={onAgency}><Users size={16}/>项目经营资料</button>}<button className="button primary biin-wide-action" onClick={onLifecycle}><CalendarDays size={16}/>项目全周期 · 排期 / 履约 / 费控</button><div className="project-state-action">
   {projectBucket(p)==='进行中'?<button className="text-button" onClick={()=>onState('已完工')}>完结项目</button>:
    projectBucket(p)==='已完工'?<button className="text-button" onClick={()=>onState('已归档')}>归档项目</button>:
      <button className="text-button" onClick={()=>onState('已完工')}>恢复到已完工</button>}
  </div><h3 className="section-label">业务时间线 <span>{js.length} 条记账事件</span></h3>{js.length?<div className="timeline">{js.slice().reverse().map((j:Row,i:number)=><div key={i}><span className="timeline-dot"/><small>{j.date}</small><b>{j.memo}</b><p>{j.lines.map((l:Row)=>(ACCOUNTS as any)[l.account]+' '+money(Math.abs(l.amount))).join(' · ')}</p></div>)}</div>:<Empty title="项目建立好了，开始记录第一笔业务吧"/>}<Note>项目毛利是已确认收入减累计制作投入，未扣公司管理、财务、销售和税费。银行余额与可分配利润不同。完工日不自动确认收入。</Note></div>
 <footer className="biin-project-actions">
  <button type="button" onClick={()=>onContracts()}><FileText size={18}/>合同</button>
  {writable&&<>
   <button type="button" className="biin-project-record" onClick={()=>onEntry('sale_ar')}><Plus size={19}/>记业务</button>
   <details onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))e.currentTarget.open=false}}
    onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();e.currentTarget.open=false;e.currentTarget.querySelector('summary')?.focus()}}}>
    <summary aria-label="更多项目操作"><MoreHorizontal size={21}/><span>更多</span></summary>
    <button type="button" onClick={onEdit}><Pencil size={17}/>编辑</button>
   </details>
  </>}
 </footer></aside></div>}
