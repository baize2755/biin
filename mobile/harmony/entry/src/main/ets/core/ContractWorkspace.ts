import { workbenchUrl } from './WebPolicy';

export interface WorkspaceSection {
  id: string;
  hash: string;
  title: string;
  hint: string;
  selector?: string;
}

const DEFAULT_SECTION: WorkspaceSection = {
  id: '', hash: '', title: '完整工作台', hint: '请核对网络后重试。'
};

// Match FilmApp's PAGE_TITLES. Additional native shortcuts select a screen inside
// that page after the current member's permissions have been applied by FilmApp.
const WORKSPACE_SECTIONS: WorkspaceSection[] = [
  { id: 'opc-network', hash: 'network', title: '柏应协作网络', hint: '请使用已获协作权限的工作室账号。', selector: '.op-net' },
  { id: 'crm', hash: 'crm', title: '商务与客户', hint: '请核对客户、采购或交付权限。', selector: '.acrm' },
  { id: 'leads', hash: 'crm', title: '线索池', hint: '请核对商务线索权限。登录后可在这里选择「从材料识别」。', selector: '.acrm' },
  { id: 'contracts', hash: 'contracts', title: '合同管理', hint: '请核对当前合同是否存在及账号的财务权限。', selector: '.contract-center' },
  { id: 'drive', hash: 'drive', title: '工作云盘', hint: '请核对工作室的云盘访问权限。', selector: '.drv:not(.drv-mini)' },
  { id: 'calendar', hash: 'calendar', title: '全局日历', hint: '请核对工作室的排期访问权限。', selector: '.ac-calendar:not(.ac-mini)' },
  { id: 'website', hash: 'website', title: '门户网站', hint: '请核对工作室的门户管理权限。', selector: '.wb-web' },
  { id: 'accounts', hash: 'accounts', title: '账号与权限', hint: '请使用具有账号管理权限的工作室账号。', selector: '.aacc' },
  { id: 'projects', hash: 'projects', title: '项目管理', hint: '请核对可查看的项目范围。' },
  { id: 'planner', hash: 'projects', title: '项目总览与智能组队', hint: '请使用具有协作和项目访问权限的工作室账号。' },
  { id: 'ai-tasks', hash: 'overview', title: 'AI 任务队列', hint: '请使用具备项目和财务权限的工作室所有者账号。' },
  { id: 'entries', hash: 'entries', title: '收支与报销', hint: '请核对工作室的财务访问权限。' },
  { id: 'contacts', hash: 'contacts', title: '合作方', hint: '请核对工作室的财务访问权限。' },
  { id: 'invoices', hash: 'invoices', title: '发票与凭证', hint: '请核对发票和账目查看权限。' },
  { id: 'people', hash: 'people', title: '工资与劳务', hint: '请核对工资和劳务账目查看权限。' },
  { id: 'assets', hash: 'assets', title: '固定资产', hint: '请核对资产账目查看权限。' },
  { id: 'reports', hash: 'reports', title: '财务报表', hint: '请核对财务报表查看权限。' },
  { id: 'tax', hash: 'tax', title: '税务与月结', hint: '请核对税务和月结权限。', selector: '.txd' },
  { id: 'settings', hash: 'settings', title: '公司与设置', hint: '请核对公司设置权限。', selector: '.settings-actions' },
  { id: 'updates', hash: 'settings', title: '版本与升级', hint: '请核对工作室升级权限和网络连接。', selector: 'details.w31-entry.up32' },
  { id: 'ai-settings', hash: 'settings', title: '豆包助手设置', hint: '请使用具有协作与工作台管理权限的账号。', selector: 'details#assistant-settings' },
  { id: 'guide', hash: 'guide', title: '使用指南', hint: '请核对网络后重试。' }
];

export function getWorkspaceSection(id: string): WorkspaceSection {
  return WORKSPACE_SECTIONS.find(section => section.id === id) || DEFAULT_SECTION;
}

export function workspaceUrl(origin: string, section: string): string {
  const url = workbenchUrl(origin);
  const hash = getWorkspaceSection(section).hash;
  return hash ? url + '#' + hash : url;
}

// Web dialog cancel handlers own save and busy-state decisions. Do not simulate
// clicks or force-close other editors when the native back button is used.
export function workspaceBackScript(): string {
  return `(function(){
var visible=Array.from(document.querySelectorAll('dialog[open], [role="dialog"][aria-modal="true"]')).filter(function(panel){
 return panel.getClientRects().length&&window.getComputedStyle(panel).visibility==='visible';
});
if(!visible.length)return 0;
if(visible.length!==1)return 2;
var dialog=visible[0];
if(!dialog.matches('dialog.gv[open][aria-label="项目总览"],dialog.at-dialog[open][aria-label="AI 任务队列"]'))return 2;
if(typeof dialog.requestClose==='function'){dialog.requestClose();return 1;}
return dialog.dispatchEvent(new Event('cancel',{cancelable:true}))?2:1;
})()`;
}

// Applied inside the existing authenticated ArkWeb page. No external scripts,
// credentials, additional APIs, or alternative accounting stores are introduced.
export const CONTRACT_MOBILE_CSS: string = `
.native-ledger .sidebar,.native-ledger .mobile-backdrop,.native-ledger .topbar,.native-ledger .page-heading,.native-ledger .app-footer,.native-ledger .fl-cloud-button{display:none!important}
.native-ledger .main-content{margin:0!important;width:100%!important;min-width:0!important;padding:18px!important}
.native-ledger .main-shell{margin-left:0!important;width:100%!important;min-width:0!important}
.native-ledger .content{padding:18px!important;max-width:none!important;min-width:0!important}
.native-ledger .contract-center{width:100%;min-width:0}
@media(max-width:760px){
.native-ledger .app-layout,.native-ledger .app-shell{display:block!important;min-width:0!important}
.native-ledger .main-content{padding:16px!important}
.native-ledger .content{padding:16px!important}
.native-ledger .contract-hero{padding:22px;border-radius:22px;gap:12px}
.native-ledger .contract-hero h2{font-size:23px;line-height:1.5}
.native-ledger .contract-hero p{font-size:12px;line-height:1.9}
.native-ledger .contract-hero-icon{display:none}
.native-ledger .contract-metrics{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.native-ledger .contract-metrics>div{padding:17px;min-width:0}
.native-ledger .contract-metrics strong{font-size:19px;overflow-wrap:anywhere}
.native-ledger .contract-toolbar{gap:14px;align-items:stretch}
.native-ledger .contract-toolbar>div{width:100%;display:flex;gap:8px;flex-wrap:wrap}
.native-ledger .contract-tabs button{padding:12px 10px;font-size:13px;flex:1;white-space:nowrap}
.native-ledger .contract-toolbar .button{flex:1;min-height:44px;justify-content:center;font-size:12px;padding:11px 9px}
.native-ledger .contract-filters{padding:16px;gap:12px}
.native-ledger .contract-search{flex:1 1 100%;min-width:0}
.native-ledger .contract-search input{min-width:0;font-size:14px}
.native-ledger .contract-filters select{min-width:0;flex:1 1 42%;font-size:13px;min-height:44px}
.native-ledger .contract-template-grid,.native-ledger .template-workspace,.native-ledger .contract-value-grid{grid-template-columns:minmax(0,1fr)}
.native-ledger .contract-table{min-width:850px}
.native-ledger .table-scroll{max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}
.native-ledger .contract-template-head{grid-template-columns:minmax(0,1fr)}
.native-ledger .contract-template-head>.button{grid-column:auto}
.native-ledger .contract-overlay{padding:8px;align-items:center}
.native-ledger .contract-modal,.native-ledger .contract-modal.wide{width:100%;max-width:100%;max-height:calc(100dvh - 16px);border-radius:22px;min-width:0}
.native-ledger .contract-modal>header{padding:20px;gap:12px}
.native-ledger .contract-modal header h2{font-size:20px;line-height:1.5;overflow-wrap:anywhere}
.native-ledger .contract-modal-body{padding:20px;min-width:0;overscroll-behavior:contain}
.native-ledger .contract-modal .form-grid{grid-template-columns:minmax(0,1fr);gap:20px}
.native-ledger .contract-modal .field{grid-column:1/-1;min-width:0}
.native-ledger .contract-modal .field>span{font-size:13px;line-height:1.7}
.native-ledger .contract-modal .field input,.native-ledger .contract-modal .field select,.native-ledger .contract-modal .field textarea{font-size:16px;min-height:46px;max-width:100%;box-sizing:border-box}
.native-ledger .contract-modal .field small{font-size:12px;line-height:1.8}
.native-ledger .contract-editor-tabs{gap:4px;overflow-x:auto;flex-wrap:nowrap}
.native-ledger .contract-editor-tabs button{padding:12px 8px;font-size:12px;white-space:nowrap;min-height:44px}
.native-ledger .contract-detail-top,.native-ledger .contract-fill-head{align-items:stretch;flex-direction:column;gap:15px}
.native-ledger .contract-detail-money{grid-template-columns:repeat(2,minmax(0,1fr));gap:22px;padding:20px}
.native-ledger .contract-detail-money b{font-size:18px;overflow-wrap:anywhere}
.native-ledger .contract-milestone-form{grid-template-columns:minmax(0,1fr);gap:20px}
.native-ledger .contract-inline{gap:10px}
.native-ledger .contract-inline .button{min-height:44px;font-size:12px;flex:1 1 44%;justify-content:center}
.native-ledger .contract-footer{flex-wrap:wrap;gap:12px}
.native-ledger .contract-footer>span{flex:1 1 100%;font-size:12px;line-height:1.8}
.native-ledger .contract-footer .button{flex:1;min-height:46px;font-size:13px;justify-content:center}
.native-ledger .contract-history>div{flex-wrap:wrap;gap:12px}
.native-ledger .contract-history>div>div:last-child{max-width:100%;width:100%}
.native-ledger .contract-task{padding:18px 16px;flex-wrap:wrap}
.native-ledger .contract-task>div{min-width:150px}
.native-ledger .template-fields{max-height:none;padding:0}
.native-ledger .template-document{max-height:350px;font-size:14px}
.native-ledger .template-field{padding:16px}
.native-ledger .template-field input:not([type=checkbox]){font-size:14px}
.native-ledger .template-field select{font-size:13px;min-height:44px}
.native-ledger .panel-note{font-size:12px;line-height:1.9}
}`;

export function workspaceReadyScript(section: string, projectId: string = '', contractCode: string = '', month: string = ''): string {
  const page = getWorkspaceSection(section);
  const target = JSON.stringify({
    section: page.id, hash: page.hash, selector: page.selector || '',
    projectId: page.id === 'contracts' || page.id === 'entries' ? projectId : '',
    month: (page.id === 'entries' || page.id === 'reports') && /^20\d\d-(0[1-9]|1[012])$/.test(month) ? month : '',
    contractCode: page.id === 'contracts' ? contractCode : ''
  });
  return `(function(){
var root=document.getElementById('root');if(!root||!root.children.length)return 0;
var target=${target};
if(target.hash&&(!document.querySelector('#root .app-shell.baice-native')||window.location.hash!=='#'+target.hash))return 0;
if(target.selector&&!document.querySelector(target.selector))return 0;
function lockCodes(){document.querySelectorAll('label.field').forEach(function(label){
 var title=label.querySelector('span');var input=label.querySelector('input');
 if(title&&input&&/^(内部单据号|项目编号|项目唯一编号|内部合同编号)/.test(title.textContent.trim())){input.readOnly=true;input.setAttribute('aria-readonly','true');}
});}
lockCodes();
if(!window.__nativeCodeObserver){window.__nativeCodeObserver=new MutationObserver(lockCodes);window.__nativeCodeObserver.observe(root,{childList:true,subtree:true});}
if(target.section==='leads'){
 var nav=document.querySelector('.acrm-nav');
 if(!nav)return 0;
 var tab=Array.from(nav.querySelectorAll('button')).find(function(button){return button.textContent.trim()==='线索池';});
 if(!tab||tab.disabled)return 0;
 if(tab.getAttribute('aria-current')!=='page'){tab.click();return 0;}
 return document.querySelector('.acrm input[aria-label="搜索线索"]')?1:0;
}
var shortcut=window.__nativeWorkspaceShortcut;
if(target.section==='planner'||target.section==='ai-tasks'){
 var planner=target.section==='planner';
 var dialog=planner?'dialog.gv[open][aria-label="项目总览"]':'dialog.at-dialog[open][aria-label="AI 任务队列"]';
 if(document.querySelector(dialog)){
  window.__nativeWorkspaceShortcut={section:target.section,ready:true};
  return 1;
 }
 if(shortcut&&shortcut.section===target.section&&shortcut.ready)return 1;
 var action=planner?Array.from(root.querySelectorAll('main .section-toolbar button.button.primary')).find(function(button){
  return button.textContent.trim()==='项目总览 · 智能组队';
 }):root.querySelector('.topbar button[aria-label="AI 任务"]');
 if(!action||action.disabled||!action.getClientRects().length||window.getComputedStyle(action).visibility!=='visible')return 0;
 // Let the rendered page finish registering its React effects before clicking.
 // If the dialog is not presented on the first attempt, try once more.
 if(!shortcut||shortcut.section!==target.section){
  window.__nativeWorkspaceShortcut={section:target.section,ready:false,attempts:0,lastAttempt:0};
  return 0;
 }
 var now=Date.now();
 if(shortcut.attempts>=2||(shortcut.attempts&&now-shortcut.lastAttempt<700))return 0;
 shortcut.attempts++;
 shortcut.lastAttempt=now;
 action.click();
 return 0;
}
if(target.section==='updates'||target.section==='ai-settings'){
 var details=document.querySelector(target.selector);
 if(!details.open){
  if(shortcut&&shortcut.section===target.section)return shortcut.ready?1:0;
  window.__nativeWorkspaceShortcut={section:target.section,ready:false};
  details.open=true;
  details.scrollIntoView({block:'start'});
  return 0;
 }
 if(!details.querySelector(target.section==='updates'?'.up32-in':'.wa33-body'))return 0;
 window.__nativeWorkspaceShortcut={section:target.section,ready:true};
 return 1;
}
if(target.month&&!window.__biinPeriodApplied){
 var accepted=!window.dispatchEvent(new CustomEvent('biin-native-period',{cancelable:true,detail:{section:target.section,month:target.month,id:target.projectId}}));
 if(!accepted)return 0;
 window.__biinPeriodApplied=true;
}
if(target.section!=='contracts')return 1;
document.body.classList.add('native-ledger');
if(!document.getElementById('native-contract-style')){var style=document.createElement('style');style.id='native-contract-style';style.textContent=${JSON.stringify(CONTRACT_MOBILE_CSS)};document.head.appendChild(style);}
if(target.projectId&&!window.__nativeProjectApplied){var select=document.querySelector('select[aria-label="按项目筛选合同"]');
 if(select&&Array.from(select.options).some(function(o){return o.value===target.projectId;})){select.value=target.projectId;select.dispatchEvent(new Event('change',{bubbles:true}));window.__nativeProjectApplied=true;return 0;}
}
if(target.contractCode&&!window.__nativeContractOpened){
 var row=Array.from(document.querySelectorAll('.contract-table tbody tr')).find(function(r){var code=r.querySelector('td:first-child small');return code&&code.textContent.trim()===target.contractCode;});
 var button=row&&row.querySelector('.contract-title-link');if(!button)return 0;
 button.click();window.__nativeContractOpened=true;
}
return 1;})()`;
}
