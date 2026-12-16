'use strict';
const {app,BrowserWindow,session,Menu,shell,dialog}=require('electron');
const path=require('path');
const {trust,origin,ours}=require('./trust.cjs');
app.setName('柏策云端');
app.setAppUserModelId('work.biin.baice.cloud');
const profile=path.join(process.env.LOCALAPPDATA||app.getPath('appData'),'BiinCloud','Client');
require('fs').mkdirSync(profile,{recursive:true});
app.setPath('userData',profile);
const home=origin+'/ledger/';
const icon=path.join(__dirname,'icon.png');
let main,cloud,certStatus='';
function explain(w,code,detail){
 const reason=String(detail||code).replace(/^net::/,'');
 const safe=/^ERR_[A-Z0-9_]+$/.test(reason)?reason:'LOAD_FAILED';
 const n=Number.isInteger(code)?code:0;
 const identity=safe.includes('CERT')||certStatus.startsWith('REJECT');
 offline(w,identity?'identity':'network',[safe,n||'',certStatus].filter(Boolean).join(' · '));
}
function openElsewhere(raw){
 try{
  const url=new URL(raw);
  if(url.protocol!=='https:'||url.username||url.password||url.hostname===new URL(origin).hostname)return;
  if(!/(^|\.)chinatax\.gov\.cn$/i.test(url.hostname)){
   if(dialog.showMessageBoxSync(main,{type:'question',message:'在默认浏览器打开外部网站？',detail:url.hostname,buttons:['取消','打开'],cancelId:0,defaultId:0})!==1)return;
  }
  shell.openExternal(url.href).catch(()=>{});
 }catch{}
}
function makeWindow(parent){
 const w=new BrowserWindow({width:parent?1150:1460,height:parent?815:942,minWidth:430,minHeight:580,
    icon,show:false,title:'柏策 · 云端工作台',backgroundColor:'#f6f8f7',autoHideMenuBar:true,
    webPreferences:{session:cloud,nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,webviewTag:false,devTools:false,allowRunningInsecureContent:false}});
 const c=w.webContents;
 c.on('did-fail-load',(_e,code,reason,url,top)=>{if(top&&code!==-3&&ours(url))explain(w,code,reason)});
 w.once('ready-to-show',()=>w.show());
 w.on('page-title-updated',e=>e.preventDefault());
 if(!parent)w.on('closed',()=>app.quit());
 const nav=(e,url)=>{
  if(typeof url==='object')url=url.url;
  if(ours(url))return;
  e.preventDefault();if(url==='biin-retry://open/'){load(w,home);return}
  if(url)openElsewhere(url);
 };
 c.on('will-navigate',nav);
 c.on('will-redirect',(e,url)=>{if(!ours(typeof url==='object'?url.url:url))e.preventDefault()});
 c.on('will-attach-webview',e=>e.preventDefault());
 c.setWindowOpenHandler(({url})=>{
  if(ours(url)||url.startsWith('blob:'+origin+'/')){const n=makeWindow(true);load(n,url)}
  else if(url==='about:blank')return {action:'allow',overrideBrowserWindowOptions:{webPreferences:{session:cloud,nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true}}};
  else openElsewhere(url);
  return {action:'deny'};
 });
 c.on('before-input-event',(e,k)=>{if(k.type==='keyDown'&&k.key==='F5'&&c.getURL().startsWith('file:')){e.preventDefault();load(w,home)}});
 return w
}
function offline(w,reason,code){
 if(w.isDestroyed())return;
 if(w.__showing)return;w.__showing=true;w.loadFile(path.join(__dirname,'offline.html'),{query:{reason,code}}).catch(()=>{}).finally(()=>w.__showing=false);w.show()
}
async function load(w,url){
 try{await w.loadURL(url)}catch(e){if(e.code!=='ERR_ABORTED')explain(w,e.errno,e.code)}
}
if(!app.requestSingleInstanceLock()){app.quit()}else{
app.on('second-instance',()=>{if(main&&!main.isDestroyed()){if(main.isMinimized())main.restore();main.show();main.focus()}});
app.whenReady().then(()=>{
 cloud=session.fromPartition('cloud-workspace',{cache:false});
 cloud.setPermissionRequestHandler((wc,p,cb)=>cb(p==='clipboard-sanitized-write'&&ours(wc.getURL())));
 cloud.setPermissionCheckHandler((wc,p,requesting)=>p==='clipboard-sanitized-write'&&ours(requesting));
 cloud.setCertificateVerifyProc((request,done)=>{
  const decision=trust(request);
  if(request.hostname===new URL(origin).hostname)certStatus=(decision===-2?'REJECT':'TLS')+' '+(Number.isInteger(request.errorCode)?request.errorCode:'?');
  done(decision);
 });
 cloud.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*','ftp://*/*']},(d,cb)=>cb({cancel:!ours(d.url)}));
 cloud.on('will-download',(e,item)=>{
  const u=item.getURL();if(!ours(u)&&!u.startsWith('blob:'+origin+'/')&&!u.startsWith('data:'))e.preventDefault()
 });
 Menu.setApplicationMenu(Menu.buildFromTemplate([
  {label:'柏策',submenu:[{label:'返回工作台',click:()=>load(main,home)},{label:'刷新页面',accelerator:'CmdOrCtrl+R',click:()=>{const w=BrowserWindow.getFocusedWindow()||main;if(ours(w.webContents.getURL()))w.reload();else load(w,home)}},{type:'separator'},{label:'关闭云端工作台',role:'quit'}]},
  {label:'编辑',submenu:[{role:'undo'},{role:'redo'},{type:'separator'},{role:'cut'},{role:'copy'},{role:'paste'},{role:'selectAll'}]},
  {label:'视图',submenu:[{role:'resetZoom'},{role:'zoomIn'},{role:'zoomOut'},{role:'togglefullscreen'}]}]));
 main=makeWindow(false);load(main,home);
}).catch(()=>{dialog.showErrorBox('柏策','启动未完成，请确认本机用户目录可用。');app.quit()});
app.on('window-all-closed',()=>app.quit())
}
