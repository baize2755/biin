'use strict';
(()=>{
const nativeFetch=window.fetch.bind(window),prefix='/ledger';
let token=window.BAICE_STANDALONE?'':localStorage.getItem('xb_token')||'',readyResolve,revision=null,localMode=sessionStorage.getItem('bw_local_account')==='1';
let ready=new Promise(r=>readyResolve=r),authOpen=false;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000)}
async function raw(route,options={}){return nativeFetch(prefix+route,{...options,cache:'no-store',headers:{...(options.headers||{}),Authorization:'Bearer '+token}})}
async function call(route,body){await ready;const res=await raw(route,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const data=await res.json();if(!res.ok){if(res.status===401||res.status===403&&!localMode)showLogin(data.error);throw Error(data.error||'云端操作未完成')}return data}
const intakeRoute='/api/reimbursements/external';
async function intakeCall(query='',body){
 await ready;
 const response=await raw(intakeRoute+query,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const result=await response.json();
 if(!response.ok){if(response.status===401)showLogin();throw Error(result.error||'外部报销操作未完成');}
 return result;
}
async function agencyCall(route,body){
 await ready;
 const response=await raw(route,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const data=await response.json();
 if(!response.ok){
  if(response.status===401)showLogin(data.error);
  throw Object.assign(Error(data.error||'柏策work操作未完成'),{status:response.status});
 }
 return data;
}
async function exportAgencyData(){
 await ready;
 const response=await raw('/api/crm/export');
 if(!response.ok){
  const result=await response.json();
  if(response.status===401)showLogin(result.error);
  throw Error(result.error||'经营数据归档未完成');
 }
 const header=response.headers.get('Content-Disposition')||'';
 const encoded=header.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
 const name=encoded?decodeURIComponent(encoded):'柏策work_经营数据归档_'+new Date().toISOString().slice(0,10)+'.json';
 download(await response.blob(),name);
 return {ok:true};
}
function markLocalMode(local){
 localMode=local;
 if(local)sessionStorage.setItem('bw_local_account','1');else sessionStorage.removeItem('bw_local_account');
}
async function accountsSession(){
 const response=await raw('/auth/me');
 const result=await response.json();
 if(response.status===401)return {authenticated:false,actor:null};
 if(!response.ok)throw Error(result.error||'暂时无法读取账号');
 markLocalMode(result.actor?.source==='local');
 return result;
}
async function accountsLogout(){
 const response=await raw('/auth/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
 const result=await response.json();
 if(!response.ok)throw Error(result.error||'暂时无法退出');
 if(localMode){token='';localStorage.removeItem('xb_token');}
 markLocalMode(false);
 return result;
}
async function fileCall(route,file,id){await ready;const form=new FormData();form.append('file',file);const r=await raw(route+(id?'?id='+encodeURIComponent(id):''),{method:'POST',body:form});const b=await r.json();if(!r.ok)throw Error(b.error);return b}
function choose(accept){return new Promise(resolve=>{const i=document.createElement('input');i.type='file';i.accept=accept;i.onchange=()=>resolve(i.files[0]||null);i.oncancel=()=>resolve(null);i.click()})}
async function contract(name,arg){return call('/api/contracts/'+name,{arg})}
function saveDownload(r){if(r?.download){const bytes=Uint8Array.from(atob(r.download.base64),c=>c.charCodeAt(0));download(new Blob([bytes]),r.download.name);delete r.download;}return r}
async function pickContract(name,accept,id){const file=await choose(accept);return file?fileCall('/api/contracts/'+name,file,id):{canceled:true}}
// An accepted workspace change revokes every session. Let its receipt finish
// polling before a stale background request redirects the owner to login.
const switchingWorkspace=()=>window.BAICE_STANDALONE&&document.querySelector('[data-workspace-switching="true"]');
function showLogin(error=''){
 if(authOpen||switchingWorkspace())return;authOpen=true;
 localStorage.removeItem('xb_token');
 location.replace(window.BAICE_STANDALONE?'/ledger/access/':localMode?'/ledger/portal/':'/account/?next='+encodeURIComponent('/ledger/'));
}
function connectionError(message){
 const overlay=document.createElement('div');overlay.className='fl-auth';
 const card=document.createElement('div');card.className='fl-auth-card';
 const title=document.createElement('h1');title.textContent='暂时无法连接账本';
 const detail=document.createElement('p');detail.textContent=message;
 const retry=document.createElement('button');retry.className='fl-primary';retry.textContent='重新连接';retry.onclick=()=>location.reload();
 card.append(title,detail,retry);overlay.append(card);document.body.append(overlay);
}

window.filmledger=Object.freeze({cloud:true,workspaceFetch:nativeFetch,
 calendar:(route,body)=>agencyCall('/api/calendar'+route,body),
 updates:(route,body)=>agencyCall('/api/updates'+route,body),
 drive:(route,body)=>agencyCall('/api/drive'+route,body),
 website:(route,body)=>agencyCall('/api/website'+route,body),
 openingStatus:()=>agencyCall('/api/opening/status'),
 async recognizeOpening(file,allowAI=false){
  await ready;
  const form=new FormData();
  if(file instanceof File)form.append('file',file);else form.append('id',file.id);
  form.append('allowAI',String(allowAI===true));
  const response=await raw('/api/opening/recognize',{method:'POST',body:form});
  const data=await response.json();
  if(!response.ok)throw Error(data.error||'未能读取报表。');
  return data;
 },
 opc:(route,body)=>agencyCall('/api/opc'+route,body),
 async request(data){await ready;const method=data.method||'GET';const r=await raw(data.route,{method,...(method==='POST'?{headers:{'Content-Type':'application/json'},body:typeof data.body==='string'?data.body:JSON.stringify(data.body)}:{})});const b=await r.json();if(r.ok&&b.revision!==undefined)revision=b.revision;if(r.status===401||r.status===403&&!localMode)showLogin(b.error);return {status:r.status,body:b}},
 async attach(d){try{const b=await fileCall('/api/files',new File([d.bytes],d.name,{type:d.mime}));return {status:200,body:b}}catch(e){return {status:400,body:{error:e.message}}}},
 getInfo:()=>call('/api/info'),openDataFolder:async()=>{alert('正式账务和附件保存在云端。账务备份不包含客户关系、云盘或登录账号。')},
 async openBackups(){return window.filmledger.backup()},
 backup:()=>agencyCall('/api/backup/export',{}),
 backupStatus:()=>agencyCall('/api/backup/export'),
 async downloadBackup(id,onProgress){
  const route='/api/backup/download?id='+encodeURIComponent(id);
  if(localMode||!token){
   // Keep the authenticated stream in the browser's native download manager.
   const link=document.createElement('a');link.href=prefix+route;link.download='';link.click();return {requested:true};
  }
  // Older bearer-authenticated accounts cannot attach an Authorization header to a link.
  const name='工作台_账务备份_'+new Date().toISOString().slice(0,10)+'.flbackup';
  let target;
  if(window.showSaveFilePicker){
   try{target=await window.showSaveFilePicker({suggestedName:name})}
   catch(error){if(error.name==='AbortError')return {canceled:true};throw Error('无法选择保存位置。')}
  }
  const response=await raw(route);
  if(!response.ok)throw Error('下载未完成，请刷新后检查备份是否仍有效。');
  const size=Number(response.headers.get('content-length'));
  let transferred=0;
  const stream=response.body.pipeThrough(new TransformStream({transform(chunk,controller){
   transferred+=chunk.byteLength;onProgress?.(transferred,size);controller.enqueue(chunk);
  }}));
  if(target){await stream.pipeTo(await target.createWritable());return {saved:true}}
  download(await new Response(stream).blob(),name);
  return {requested:true};
 },
 async restore(){const file=await choose('.flbackup');if(!file)return {canceled:true};const p=await fileCall('/api/backup/preview',file);let replace='';
  if(!confirm('备份包含 '+p.records+' 条记录、'+p.files+' 个附件。\n'+(p.currentRecords?'云端已有 '+p.currentRecords+' 条记录。本次将替换云端账套，替换前自动备份。':'将导入至当前空云端账套。')+'\n请确认这是你要迁入的正式账套。'))return {canceled:true};
  if(p.currentRecords){replace=prompt('输入“替换云端账套”确认：')||'';if(replace!=='替换云端账套')return {canceled:true}}
  return call('/api/backup/restore',{confirmation:p.confirmation,replace});
 },
 async attachmentThumbnail(id){
  if(!/^[a-f0-9-]{36}$/.test(id))throw Error('附件编号无效');
  await ready;
  const response=await raw('/api/files/'+id+'/thumbnail');
  if(!response.ok)throw Error('暂无预览');
  return response.json();
 },
 async saveAttachment(id){await ready;const r=await raw('/api/files/'+id);if(!r.ok)throw Error('附件下载失败');const disposition=r.headers.get('Content-Disposition')||'';const match=disposition.match(/filename\*=UTF-8''(.*)/i);download(await r.blob(),match?decodeURIComponent(match[1]):'附件');return {ok:true}},
 openPolicy:async url=>{const u=new URL(url);if(u.protocol!=='https:'||!['fgk.chinatax.gov.cn','www.chinatax.gov.cn'].includes(u.hostname))throw Error('请使用程序列出的官方页面');window.open(u.href,'_blank','noopener,noreferrer')},
 async saveReport(d){download(new Blob([d.text],{type:'text/plain;charset=utf-8'}),d.name);return {ok:true}},exportPDF:async()=>{window.print();return {ok:true}},
 async getUI(){try{return JSON.parse(localStorage.getItem('fl-cloud-ui')||'{}')}catch{return {}}},async setUI(v){localStorage.setItem('fl-cloud-ui',JSON.stringify(v))},
 accounts:Object.freeze({session:accountsSession,list:()=>agencyCall('/api/accounts'),command:input=>agencyCall('/api/accounts',input),logout:accountsLogout}),
 agency:Object.freeze({
  overview:()=>agencyCall('/api/crm'),
  command:input=>agencyCall('/api/crm',input),
  operations:()=>agencyCall('/api/crm/operations'),
  operationsCommand:input=>agencyCall('/api/crm/operations',input),
  exportData:exportAgencyData
 }),
 projects:Object.freeze({
  overview:id=>call('/api/projects/overview?compact=1&projectId='+encodeURIComponent(id)),
  status:()=>call('/api/projects/status'),
  jobs:id=>call('/api/projects/jobs?projectId='+encodeURIComponent(id)),
  startJob:d=>call('/api/projects/jobs',d),
  upload:(file,id,type,year='')=>fileCall('/api/projects/jobs?projectId='+encodeURIComponent(id)+'&documentType='+encodeURIComponent(type)+'&scheduleYear='+encodeURIComponent(year),file),
  retry:jobId=>call('/api/projects/retry',{jobId}),
  document:(projectId,documentId)=>call('/api/projects/document?projectId='+encodeURIComponent(projectId)+'&documentId='+encodeURIComponent(documentId)),
  preview:id=>call('/api/projects/preview?compact=1&importId='+encodeURIComponent(id)),
  confirm:d=>call('/api/projects/confirm',{...d,compact:true}),
  command:d=>call('/api/projects/command',{...d,compact:true})
 }),
 reimbursements:Object.freeze({
  detail:id=>call('/api/reimbursements'+(id?'?id='+encodeURIComponent(id):'')),
  bankAccount:target=>call('/api/reimbursements/bank-account',target),
  command:input=>call('/api/reimbursements/command',input),
  exportCsv:id=>call('/api/reimbursements/export?id='+encodeURIComponent(id))
 }),
 externalReimbursements:Object.freeze({
  list:()=>intakeCall(),detail:id=>intakeCall('?id='+encodeURIComponent(id)),command:input=>intakeCall('',input),
  async download(id,fileId,name){
   await ready;
   const response=await raw(intakeRoute+'/file?id='+encodeURIComponent(id)+'&fileId='+encodeURIComponent(fileId));
   if(!response.ok){const data=await response.json();throw Error(data.error||'凭证下载未完成');}
   download(await response.blob(),name);
  }
 }),
 get receipts(){return window.BAICE_STANDALONE&&!window.BAICE_AI?undefined:Object.freeze({recognize:d=>call('/api/receipts/recognize',d),status:()=>call('/api/receipts/status')})},
 contracts:Object.freeze({syncTemplates:()=>call('/api/opc/templates',{}),signatureJobs:contractId=>call('/api/contracts/signature-jobs?contractId='+encodeURIComponent(contractId)),
 checkSignature:(contractId,eventId)=>call('/api/contracts/signature-check',{contractId,eventId}),
 retrySignature:jobId=>call('/api/projects/retry',{jobId}),uploadTemplate:file=>file instanceof File?fileCall('/api/contracts/upload-template',file):pickContract('upload-template','.docx'),templateInfo:id=>contract('template-info',id),editText:d=>contract('edit-text',d),saveText:d=>contract('save-text',d),checkFields:d=>contract('check-fields',d),analyze:d=>contract('analyze',d),aiStatus:()=>contract('ai-status'),aiSave:d=>contract('ai-save',d),aiImport:()=>pickContract('ai-import','.json,.zip'),aiTest:()=>contract('ai-test'),generate:async id=>saveDownload(await contract('generate',id)),signed:(id,file)=>file instanceof File?fileCall('/api/contracts/signed',file,id):pickContract('signed','.pdf,.docx,.jpg,.jpeg,.png',id)})
});
window.FLCloud={call,fileCall,choose,esc,raw,async aiCall(route,body){await ready;const r=await nativeFetch(route,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(body)});const b=await r.json();if(!r.ok)throw Error(b.error);return b},ready:()=>ready,showLogin};
async function boot(){const hash=new URLSearchParams(location.hash.slice(1));if(!window.BAICE_STANDALONE&&hash.get('token')){token=hash.get('token');history.replaceState(null,'',location.pathname)}
 try{const r=await raw('/api/info'),info=await r.json();if(!r.ok)return showLogin(info.error);markLocalMode(info.localAccount===true);if(!localMode)localStorage.setItem('xb_token',token);revision=info.revision;readyResolve();window.dispatchEvent(new CustomEvent('filmledger:cloud-ready'))}catch{connectionError('请检查网络连接，或稍后刷新页面重试。')}
}
document.addEventListener('DOMContentLoaded',boot);
setInterval(async()=>{if((!localMode&&!token&&!window.XBAccount?.authenticated)||authOpen||document.hidden||switchingWorkspace())return;try{const r=await raw('/api/info');if(r.status===401||r.status===403&&!localMode)return showLogin('此连接已失效，请重新连接');if(!r.ok)return;const info=await r.json();if(Number.isInteger(revision)&&Number.isInteger(info.revision)&&revision!==info.revision&&!document.getElementById('fl-remote-change')){const b=document.createElement('button');b.id='fl-remote-change';b.className='fl-refresh';b.textContent='另一台设备已更新账套，点此刷新';b.onclick=()=>location.reload();document.body.appendChild(b)}}catch{}},20000);
if('serviceWorker' in navigator)navigator.serviceWorker.register('/ledger/sw.js',{scope:'/ledger/'}).catch(()=>{});
})();
