import {createLedgerExports} from './ledger-exports.mjs';
import {isTaxPortal} from '../lib/tax-portals.mjs';
import {contractServices} from './contract-service.mjs';
import {seedUpgrade} from './seed-upgrade.mjs';
import {app,BrowserWindow,ipcMain,protocol,net,dialog,shell,session,Menu,safeStorage} from 'electron';
import fs from 'node:fs';import path from 'node:path';import {fileURLToPath,pathToFileURL} from 'node:url';
import {initializeStore,OWNER} from './store.mjs';import * as dataRoute from './data-route.mjs';import * as filesRoute from './files-route.mjs';import * as fileRoute from './file-route.mjs';import {makeBackup,inspectBackup,restoreBackup,dailyBackup} from './backup.mjs';
const dir=path.dirname(fileURLToPath(import.meta.url));protocol.registerSchemesAsPrivileged([{scheme:'filmledger',privileges:{standard:true,secure:true,supportFetchAPI:true,stream:true}}]);app.setName('FilmledgerOffline');if(process.platform==='win32')app.setAppUserModelId('work.biin.studio');
const testEndpoint=(value,fallback)=>{try{const url=new URL(value||fallback);if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error();return url.href}catch{return fallback}};
const testCloudURL=testEndpoint(process.env.BAICEWORK_TEST_CLOUD_URL,'http://127.0.0.1:3000/ledger/');
const testAssistantURL=testEndpoint(process.env.BAICEWORK_TEST_ASSISTANT_URL,new URL('/',testCloudURL).href);
const userRoot=path.join(process.platform==='win32'&&process.env.LOCALAPPDATA?process.env.LOCALAPPDATA:app.getPath('appData'),'BiinStudio');fs.mkdirSync(userRoot,{recursive:true});app.setPath('userData',userRoot);
let win,store,backupTimer,lastBackupError='',closing=false;let queue=Promise.resolve();const exclusive=fn=>{const run=queue.then(fn);queue=run.catch(()=>{});return run};
const request=(url,method='GET',body=null)=>new Request('https://filmledger.local'+url,{method,headers:{'oai-authenticated-user-id':OWNER,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:typeof body==='string'?body:JSON.stringify(body)}:{})});
function verify(event){if(closing)throw Error('正在关闭程序，请稍候');if(!win||event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame||!event.senderFrame.url.startsWith('filmledger://app/'))throw Error('不允许的操作来源');}
function register(channel,fn){ipcMain.handle(channel,(event,data)=>{verify(event);return exclusive(()=>fn(data));});}
function autoBackup(){clearTimeout(backupTimer);backupTimer=setTimeout(()=>exclusive(()=>{try{dailyBackup(store,userRoot,true);lastBackupError=''}catch(e){lastBackupError=e.message;}}),5000);}
function safeName(name){return String(name||'导出文件').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,180);}
async function saveBytes(bytes,name,filters){const d=await dialog.showSaveDialog(win,{title:'保存到电脑',defaultPath:path.join(app.getPath('documents'),safeName(name)),filters});if(d.canceled||!d.filePath)return {canceled:true};const tmp=d.filePath+'.writing';try{fs.writeFileSync(tmp,Buffer.from(bytes));fs.renameSync(tmp,d.filePath);}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}return {ok:true,path:d.filePath};}
const cloudMode=process.argv.includes('--cloud');
if(!cloudMode){
if(!app.requestSingleInstanceLock()){app.quit()}else{
 app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.show();win.focus()}});
 app.whenReady().then(async()=>{
 const exports=createLedgerExports({directory:path.join(userRoot,'data'),desktop:true});
 const owner={id:OWNER,source:'desktop',role:'admin'};
 store=initializeStore(path.join(userRoot,'data'));session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*','ftp://*/*']},(_details,callback)=>callback({cancel:true}));session.defaultSession.setPermissionRequestHandler((_wc,_perm,cb)=>cb(false));session.defaultSession.setPermissionCheckHandler(()=>false);
 protocol.handle('filmledger',async req=>{const u=new URL(req.url);if(u.host!=='app')return new Response('Not found',{status:404});const relative=decodeURIComponent(u.pathname);if(relative.includes('..')||relative.includes('\\'))return new Response('Invalid path',{status:400});
  if(relative.startsWith('/ledger/guide/')){
   const {guideAsset}=await import('../cloud/guide.mjs');
   const asset=await guideAsset(relative.slice('/ledger/guide/'.length));
   if(!asset||!['image/png','application/pdf'].includes(asset.mime))return new Response('Not found',{status:404});
   return net.fetch(asset.file.href);
  }
  const allowed=new Map([['/','index.html'],['/index.html','index.html'],['/app.js','app.js'],['/style.css','style.css']]);const file=allowed.get(relative);if(!file)return new Response('Not found',{status:404});return net.fetch(pathToFileURL(path.join(dir,'../renderer',file)).href);});
 const saveRecord=async record=>{const r=await dataRoute.POST(request('/api/data','POST',{revision:store.revision(),ops:[{action:'save',record}]}));const b=await r.json();if(!r.ok)throw Error(b.error);autoBackup();return b};
 const contracts=contractServices({register,store,root:userRoot,dialog,window:()=>win,safeStorage,saveBytes,saveRecord,autoBackup});
 await seedUpgrade(store,dir,saveRecord,contracts.putFile,userRoot);
 register('ledger:request',async data=>{if(!data||typeof data.route!=='string'||!/^\/api\/data(?:\?[^#]{0,500})?$/.test(data.route)||!['GET','POST'].includes(data.method))return {status:400,body:{error:'无效的本地操作'}};const response=await dataRoute[data.method](request(data.route,data.method,data.body));const result={status:response.status,body:await response.json()};if(data.method==='POST'&&response.ok)autoBackup();return result;});
 register('ledger:attach',async data=>{if(!data||typeof data.name!=='string'||!(data.bytes instanceof ArrayBuffer)||data.bytes.byteLength>8*1024*1024)return {status:400,body:{error:'附件不超过8MB'}};const form=new FormData();form.append('file',new File([data.bytes],safeName(data.name),{type:data.mime}));const req=new Request('https://filmledger.local/api/files',{method:'POST',headers:{'oai-authenticated-user-id':OWNER},body:form});const response=await filesRoute.POST(req);if(response.ok)autoBackup();return {status:response.status,body:await response.json()};});
 register('ledger:info',()=>({version:'1.3.0',root:userRoot,data:path.join(userRoot,'data'),database:path.join(userRoot,'data','filmledger.sqlite3'),attachments:path.join(userRoot,'data','attachments'),backups:path.join(userRoot,'auto-backups'),lastBackupError,records:store.snapshot().records.length,platform:process.platform}));
 register('ledger:open-cloud',()=>shell.openExternal(testCloudURL));
 register('ledger:open-data',()=>shell.openPath(path.join(userRoot,'data')));register('ledger:open-backups',()=>{fs.mkdirSync(path.join(userRoot,'auto-backups'),{recursive:true});return shell.openPath(path.join(userRoot,'auto-backups'))});
 register('ledger:backup-status',()=>exports.status(owner));
 register('ledger:backup',async()=>{if(exports.status(owner).state==='running')return exports.status(owner);const d=await dialog.showSaveDialog(win,{title:'导出完整备份（账务 + 凭证附件）',defaultPath:path.join(app.getPath('documents'),'片场账本_完整备份_'+new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'})+'.flbackup'),filters:[{name:'片场账本完整备份',extensions:['flbackup']}]});if(d.canceled||!d.filePath)return {canceled:true};return exports.start(owner,d.filePath);});
 register('ledger:restore',async()=>{const d=await dialog.showOpenDialog(win,{title:'选择片场账本完整备份',properties:['openFile'],filters:[{name:'片场账本完整备份',extensions:['flbackup']}]});if(d.canceled||!d.filePaths[0])return {canceled:true};const file=d.filePaths[0],i=inspectBackup(file);const description=i.records+'条账务记录、'+i.files+'个附件，备份时间：'+i.date;i.zip.close();const response=await dialog.showMessageBox(win,{type:'question',title:'恢复完整账套',message:'用此备份恢复当前正式账套？',detail:description+'\n恢复会替换当前正式数据。程序会先自动保留当前账套，方便恢复原来的状态。练习账套不受影响。',buttons:['取消','确认恢复'],defaultId:0,cancelId:0,noLink:true});if(response.response!==1)return {canceled:true};const before=path.join(userRoot,'auto-backups','before-restore-'+Date.now()+'.flbackup');makeBackup(store,before,{reason:'before-restore'});const result=restoreBackup(store,file);return {ok:true,...result,previousBackup:before};});
 register('ledger:thumbnail',async id=>(await import('../cloud/thumbnail.mjs')).attachmentThumbnail(store,id));
 register('ledger:save-attachment',async id=>{if(!/^[a-f0-9-]{36}$/.test(id||''))throw Error('附件编号无效');const f=store.sqlite.prepare('SELECT * FROM ledger_uploads WHERE owner=? AND id=?').get(OWNER,id);if(!f)throw Error('此附件尚未保存在本机，请重新添加原件');return saveBytes(fs.readFileSync(store.filePath(f.object_key)),f.name,[{name:'凭证附件',extensions:[path.extname(f.name).slice(1)||'pdf']}]);});
 register('ledger:save-report',async data=>{if(!data||typeof data.name!=='string'||typeof data.text!=='string'||data.text.length>100*1024*1024)throw Error('导出数据无效或过大');return saveBytes(Buffer.from(data.text,'utf8'),data.name,[{name:'账务导出',extensions:[path.extname(data.name).slice(1)||'csv']}]);});
 register('ledger:export-pdf',async()=>{const d=await dialog.showSaveDialog(win,{title:'保存当前报表为PDF',defaultPath:path.join(app.getPath('documents'),'片场账本_报表_'+new Date().toLocaleDateString('en-CA')+'.pdf'),filters:[{name:'PDF',extensions:['pdf']}]});if(d.canceled||!d.filePath)return {canceled:true};const pdf=await win.webContents.printToPDF({printBackground:true,pageSize:'A4',preferCSSPageSize:true});fs.writeFileSync(d.filePath,pdf);return {ok:true,path:d.filePath};});
 register('ledger:open-policy',url=>{try{if(isTaxPortal(url))return shell.openExternal(url);const u=new URL(url);if(u.protocol!=='https:'||!['fgk.chinatax.gov.cn','www.chinatax.gov.cn'].includes(u.hostname))throw Error('仅允许打开程序列出的官方政策页面');return shell.openExternal(u.href)}catch(e){throw Error('政策链接无效')}});
 register('ledger:get-ui',()=>{try{return JSON.parse(fs.readFileSync(path.join(userRoot,'ui.json'),'utf8'))}catch{return {}}});register('ledger:set-ui',data=>{if(!data||typeof data!=='object'||JSON.stringify(data).length>2000)return;const allowed={month:/^\d{4}-(0[1-9]|1[0-2])$/.test(data.month||'')?data.month:'2026-11'};fs.writeFileSync(path.join(userRoot,'ui.json'),JSON.stringify(allowed));});
 win=new BrowserWindow({title:'片场账本 · 离线版',width:1440,height:940,minWidth:1030,minHeight:700,show:false,backgroundColor:'#f6f7fb',icon:path.join(dir,'../build/icon.png'),webPreferences:{preload:path.join(dir,'preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,devTools:false,spellcheck:false,allowRunningInsecureContent:false}});Menu.setApplicationMenu(null);
 win.webContents.setWindowOpenHandler(({url})=>{if(isTaxPortal(url)||url.startsWith('https://fgk.chinatax.gov.cn/'))shell.openExternal(url);return {action:'deny'}});win.webContents.on('will-navigate',(event,url)=>{if(!url.startsWith('filmledger://app/'))event.preventDefault()});win.once('ready-to-show',()=>win.show());win.on('close',event=>{if(queue){event.preventDefault();if(closing)return;closing=true;clearTimeout(backupTimer);exclusive(async()=>{await exports.shutdown();try{dailyBackup(store,userRoot,true)}catch(e){dialog.showMessageBoxSync(win,{type:'warning',message:'自动备份未完成，原账务数据库仍保存在电脑上。',detail:e.message,buttons:['知道了']})}store.close();win.removeAllListeners('close');win.close();queue=null;});}});win.on('closed',()=>{win=null});await win.loadURL('filmledger://app/');
 }).catch(e=>{dialog.showErrorBox('片场账本无法启动',e.message+'\n数据目录：'+path.join(userRoot,'data')+'\n请保留此目录，不要删除原数据。');app.quit()});
 app.on('window-all-closed',()=>app.quit());
}

}else{
 app.setPath('userData',path.join(userRoot,'cloud-terminal'));
 if(!app.requestSingleInstanceLock())app.quit();
 else{
  let cloudWindow;
  const cloudURL=testCloudURL;
  app.whenReady().then(async()=>{
   session.defaultSession.setPermissionRequestHandler((_wc,p,cb)=>cb(p==='notifications'));
   cloudWindow=new BrowserWindow({title:'片场账本 · 云端终端 v1.3.0',width:1440,height:940,minWidth:390,minHeight:640,backgroundColor:'#f6f7fb',webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true}});
   Menu.setApplicationMenu(Menu.buildFromTemplate([{label:'工作台',submenu:[{label:'重新加载',role:'reload'},{label:'打开小柏AI',click:()=>shell.openExternal(testAssistantURL)},{label:'在浏览器打开',click:()=>shell.openExternal(cloudURL)},{type:'separator'},{label:'退出',role:'quit'}]}]));
   cloudWindow.webContents.setWindowOpenHandler(({url})=>{try{const u=new URL(url);if(isTaxPortal(url)||u.origin===new URL(testAssistantURL).origin || u.protocol==='https:'&&['fgk.chinatax.gov.cn','www.chinatax.gov.cn'].includes(u.hostname))shell.openExternal(url)}catch{}return {action:'deny'}});
   cloudWindow.webContents.on('will-navigate',(e,url)=>{if(new URL(url).origin!==new URL(cloudURL).origin)e.preventDefault()});
   await cloudWindow.loadURL(cloudURL);
  }).catch(e=>{dialog.showErrorBox('云端终端暂时不可用',e.message+'\n请先完成云端升级，或使用离线版。');app.quit()});
  app.on('second-instance',()=>{cloudWindow?.show();cloudWindow?.focus()});app.on('window-all-closed',()=>app.quit());
 }
}
