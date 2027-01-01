import {createPageAssistant} from './page-assistant.mjs';
import {isGuideTopic} from '../lib/page-guides.mjs';
import {createHomeBrief} from './home-brief.mjs';
import {createWeather} from './home-weather.mjs';
import {taxTimeline,taxTodoItems} from '../lib/tax-reminders.mjs';
import {createTaxService} from './tax-reminders.mjs';
import {publicGuide} from './guide.mjs';
import {createDrive} from './drive.mjs';
import {createDriveNaming} from './drive-naming.mjs';
import {tagAnalysis,backfillAnalysisTags} from './analysis-tags.mjs';
import {createWebsite} from './website.mjs';
import {recognizeStatement,statementAIReady} from './statements.mjs';
import {projectAssessments} from './assessment-queue.mjs';
import {workspaceServices} from './workspace-services.mjs';
import {createOpcNetwork,opcProblem} from './opc-network.mjs';
import {businessCases,businessResponse,projectPosition} from '../lib/business-view.mjs';
import {projectContractAmounts} from '../lib/project-addons.mjs';
import {detailsKeys,disclosureValues,moneyFields,textFields} from '../lib/project-disclosure.mjs';
import {createProjectService} from './project-service.mjs';
import {createProjectProvider} from './project-documents.mjs';
import {attachmentThumbnail} from './thumbnail.mjs';
import {attachmentInfo,previewPdfPage} from './file-preview.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {initializeStore,OWNER} from '../desktop/store.mjs';
import * as dataRoute from '../desktop/data-route.mjs';
import * as filesRoute from '../desktop/files-route.mjs';
import {createFilmledgerImport,chunkSize as importChunkSize} from './filmledger-import.mjs';
import {parentPort,workerData} from 'node:worker_threads';
import {createWorkspaceChange,sourceHold} from './workspace-change.mjs';
import {createServerMove} from './server-move.mjs';
import {createMaintenance} from './maintenance.mjs';
import {createLedgerExports} from '../desktop/ledger-exports.mjs';
import {makeBackup,inspectBackup,restoreBackup,dailyBackup} from '../desktop/backup.mjs';
import {contractServices,syncContractTemplates} from '../desktop/contract-service.mjs';
import {contractTotals} from '../lib/contracts.mjs';
import {calculate,monthlyFlow,DEFAULTS,money,validateRecord,VERSION} from '../lib/ledger.mjs';
import {DEFAULT_RULES,validateRules,reminderSnapshot,businessNodes} from './reminders.mjs';
import {createAssistantTasks} from './assistant-tasks.mjs';
import {createReceiptService} from './receipts.mjs';
import {createReimbursementService} from './reimbursement-service.mjs';
import {createExternalReimbursements,externalBodyLimit,externalRecognitionBodyLimit} from './external-reimbursements.mjs';
import {createReimbursementBank} from './reimbursement-bank.mjs';
import {createExternalReceiptOCR} from './external-receipt-ocr.mjs';
import {createContractReview} from './contract-review.mjs';
import {createInsights} from './insights.mjs';
import {workspaceRequest,bindWorkspaceActor,dialogue,explainFacts} from './workspace-ai.mjs';
import {askWorkspaceAI,workspaceConnectionId,initWorkspaceAI,workspaceAIStatus,manageWorkspaceAI,workspaceProjects,workspaceReceipts,workspaceContacts,workspaceContractAI} from './workspace-ai.mjs';
import {AISettings} from '../desktop/doubao.mjs';
import {createContractProvider,cloudContractAI} from './contract-provider.mjs';
import {createReceiptProvider} from './receipt-provider.mjs';
import {createContactRecognition} from './contacts.mjs';
import {legacyReceipt} from '../lib/receipt-compat.mjs';
import {cloudSecretStorage} from './secrets.mjs';
import {createAgencyCRM} from './agency-crm.mjs';
import {createAgencyOperations} from './agency-operations.mjs';
import {createAgencyAccounts} from './agency-accounts.mjs';
import {createAgencySupplierPortal} from './agency-supplier-portal.mjs';
import {scopedStaff,staffCommand,checkProjectScope,has,inspectLedgerWrite,localActor,projectProductionView,projectWorkspaceData,requireLocalCommand,requireLocalPath} from './agency-authority.mjs';
const source=path.dirname(fileURLToPath(import.meta.url));
const root=path.resolve(process.env.LEDGER_DATA_DIR||path.join(source,'../../ledger-data'));
fs.mkdirSync(root,{recursive:true,mode:0o700});
const bridgeToken=process.env.LEDGER_BRIDGE_TOKEN||'';
if(bridgeToken.length<32)throw Error('LEDGER_BRIDGE_TOKEN must have at least 32 characters. Generate it on the deployment machine.');
const ai=(process.env.AI_INTERNAL_URL||(process.env.BAICE_STANDALONE==='1'?'http://127.0.0.1:0':'http://127.0.0.1:8765')).replace(/\/$/,'');
const store=initializeStore(path.join(root,'data'));
const ruleFile=path.join(root,'reminder-rules.json');
const readRules=()=>validateRules(store.snapshot().records.find(r=>r.kind==='settings')?.reminderRules||{...DEFAULT_RULES});
let queue=Promise.resolve(),backupError='',context={},stopping=false;
const exclusive=fn=>{const p=queue.then(fn);queue=p.catch(()=>{});return p};
function backup(){try{dailyBackup(store,root,true);backupError=''}catch{backupError='自动备份未完成，请检查服务器磁盘；正式账务仍保留'}}
let backupTimer;const autoBackup=()=>{clearTimeout(backupTimer);backupTimer=setTimeout(()=>exclusive(backup),3000);backupTimer.unref()};
const handlers=new Map();
const saveRecord=async record=>{const res=await dataRoute.POST(request('/api/data','POST',{revision:store.revision(),ops:[{action:'save',record}]}));const body=await res.json();if(!res.ok)throw Error(body.error);autoBackup();updateSharedPlan([{record}]);return body};
const saveOps=async(ops,revision,reason='',reimbursementCommand='',externalAdoption)=>{const response=await dataRoute.POST(request('/api/data','POST',{revision,ops,reason}),reimbursementCommand,externalAdoption);const body=await response.json();if(!response.ok)throw fail(body.error,response.status);autoBackup();updateSharedPlan(ops);return body;};
let extraReferences=()=>[];
const drive=createDrive({store,root,extraReferences:()=>extraReferences()});
const crm=createAgencyCRM({store,saveOps,drive,onProjectWon:(actor,id)=>assessments?.afterSave(actor,id,'won')});
const operations=createAgencyOperations({store});
const accounts=createAgencyAccounts({store});
const standalone=process.env.BAICE_STANDALONE==='1';
const taxService=createTaxService({store,saveOps,ask:askWorkspaceAI,status:workspaceAIStatus});
const maintenance=standalone?createMaintenance({root,cloud:process.platform==='linux'&&!!process.env.BAICE_PUBLIC_ORIGIN}):null;
const hold=standalone?sourceHold(root):null;
const workspaceSwapEnabled=standalone&&workerData?.workspaceSwapEnabled===true&&!!parentPort;
let swapPending=workerData?.workspaceSwapPending===true,swapResult=workerData?.workspaceSwap,inFlight=0;
function checkQuiet(allowed=1){
 if(inFlight>allowed||publishTimer||publishing||insights.busy()||reviewService.busy()||assistantTasks.busy()||driveNaming?.busy()||
    store.sqlite.prepare("SELECT 1 FROM project_recognition_jobs WHERE state IN ('queued','running') LIMIT 1").get())
  throw fail('还有请求或后台任务正在处理，请等大家保存并退出后重试。',409);
}
const serverMove=standalone?createServerMove({
 root,origin:process.env.BAICE_PUBLIC_ORIGIN,managed:workspaceSwapEnabled,hold,
 available:()=>!stopping&&!swapPending&&!updates?.busy?.()&&!maintenance.busy()&&!change.busy()&&!filmledgerImport.busy(),
 pause:()=>{checkQuiet(0);hold.pause()}
}):null;
const change=standalone?createWorkspaceChange({
 root,enabled:workspaceSwapEnabled,pending:swapPending,protect:maintenance.protection,
 available:()=>!stopping&&!serverMove.locked()&&!hold.active()&&!swapPending&&!updates?.busy?.()&&!maintenance.busy()&&!filmledgerImport.busy(),
 commit(message){
  checkQuiet();
  swapPending=true;
  // Send only after the handler has queued its 202 response. The parent closes
  // the listener and drains accepted requests before validating the old store.
  setImmediate(()=>parentPort.postMessage(message));
 }
}):null;
const filmledgerImport=standalone?createFilmledgerImport({
 root,store,exclusive,available:()=>!stopping&&!serverMove.locked()&&!hold.active()&&!swapPending&&!change.busy()&&!updates?.busy?.()&&!maintenance.busy(),
 afterImport:autoBackup
}):null;
const ledgerExports=createLedgerExports({directory:store.directory});

const opc=createOpcNetwork({store,root,bridgeToken,drive,saveOps,exclusive,analyzed:(actor,input)=>analyzed(actor,input)});
const website=createWebsite({store,root,drive,opc});
let publishTimer,publishing=0;
function updateSharedPlan(ops){
 if(!Array.isArray(ops)||!ops.some(o=>o?.action==='delete'||['project','projectPlan'].includes(o?.record?.kind)))return;
 clearTimeout(publishTimer);
 publishTimer=setTimeout(()=>{
  publishTimer=null;
  if(hold?.active()||swapPending)return;
  publishing++;
  opc.syncProjects().catch(()=>{}).finally(()=>publishing--);
 },250);
 publishTimer.unref();
}
async function statementUpload(req,res,actor){
 const limit=8*1024*1024;
 const form=await multipart(req,limit+65536);
 const id=form.get('id'),f=form.get('file'),allowAI=form.get('allowAI')==='true';
 if((!!id===!!f)||form.getAll('file').length>1||form.getAll('id').length>1)throw fail('请每次选择一份报表。');
 if(!id&&(!f?.name||!f.size||f.size>limit))throw fail('请上传非空报表，大小不超过 8 MB。');
 const source=id?drive.readPrivate(id):{name:f.name,mime:f.type,bytes:Buffer.from(await f.arrayBuffer())};
 if(!source.bytes.length||source.bytes.length>limit)throw fail('请上传非空报表，大小不超过 8 MB。');
 if(allowAI)await discoverServices(actor);
 const result=await recognizeStatement({...source,allowAI});
 const driveId=id||drive.put({...source,private:true}).id;
 tagAnalysis(analyzed,actor,driveId,'statement',result);
 return send(res,{...result,driveId});
}
const studioAdmin=actor=>!(!localActor(actor)||!actor.roles?.includes('admin')||!has(actor,'accounts.manage')||!has(actor,'settings.manage')||!has(actor,'finance.read')||!has(actor,'procurement.approve'));
// Native clients can call a tool before opening web settings. Only check grants
// after route authorization, and never as part of general login or ledger reads.
async function discoverServices(actor){
 if(standalone&&actor.isWorkspaceOwner&&studioAdmin(actor)&&!scopedStaff(actor))await services.defaults(actor.id);
}
async function mobileAIConnection(actor,generate){
 try{
  await discoverServices(actor);
  return workspaceConnectionId();
 }catch(error){
  // A damaged service config must not hide the local agenda or static guide.
  if(generate||error.status===403)throw error;
  return '';
 }
}
const recognitionRequests=new Set([
 'GET /api/projects/status','GET /api/receipts/status','POST /api/contacts/recognize',
 'POST /api/projects/recognize','POST /api/projects/jobs','POST /api/projects/retry',
 'POST /api/receipts/recognize','POST /api/contracts/signature-check',
 'POST /api/contracts/ai-status','POST /api/contracts/ai-test','POST /api/contracts/analyze'
]);
const pageAssistant=createPageAssistant({ask:askWorkspaceAI});
const homeWeather=createWeather(),homeBrief=createHomeBrief({ask:askWorkspaceAI});
let calendar,updates;
async function workspaceAPI(req,res,p,u,actor){
 try{
  const api=p.startsWith('/api/');
  if(api){
   const harmonyRead=standalone&&req.method==='GET'&&p.startsWith('/api/updates/harmony/')&&localActor(actor)&&
    ['project.read','sales.read','finance.read','accounts.manage'].some(permission=>has(actor,permission));
   if(!harmonyRead&&!studioAdmin(actor))throw fail('仅限本工作室的公司管理员',403);
   if(!['GET','HEAD'].includes(req.method))requireLocalOrigin(req);
  }else if(!['GET','HEAD'].includes(req.method))throw fail('不支持此请求',405);
  if(p==='/api/drive/naming'){
   if(!standalone||!workspaceAIStatus().available||!has(actor,'project.read')||!has(actor,'finance.write'))throw fail('仅本工作室主账号可以整理云盘。',403);
   const read=req.method==='GET';
   if(!read&&(req.method!=='POST'||!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||'')))throw fail('请通过工作台提交。',405);
   const body=read?{action:'status'}:await bodyJSON(req,64*1024);
   // A local naming job must work even when service discovery is offline.
   if(body.action==='start'&&body.mode==='ai')await discoverServices(actor);
   return send(res,await driveNaming.handle(actor,body));
  }
  if(p==='/api/project-planner'||p.startsWith('/api/assistant/')){
   if(!localActor(actor)||!has(actor,'settings.manage')||!has(actor,'accounts.manage')||!has(actor,'finance.read')||!has(actor,'procurement.approve'))throw fail('需要本工作台管理员权限。',403);
   if(p.startsWith('/api/assistant/')&&(!standalone||!workspaceAIStatus().available))throw fail('仅限本工作室主账号使用豆包助手。',403);
   if(p==='/api/assistant/tasks'){
    if(!has(actor,'project.read')||!has(actor,'finance.write'))throw fail('需要项目和财务权限。',403);
    if(req.method==='GET'){
     const batches=driveNaming.list(actor);
     if(!u.searchParams.has('id')){
      const {tasks}=assistantTasks.handle(actor,{action:'list'});
      return send(res,{tasks:[...tasks,...batches].sort((a,b)=>b.createdAt-a.createdAt)})
     }
     const id=u.searchParams.get('id'),naming=batches.find(t=>t.id===id);
     return send(res,naming||assistantTasks.handle(actor,{action:'detail',id}))
    }
    if(req.method!=='POST'||!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))throw fail('请通过工作台提交。',405);
    const task=await bodyJSON(req,1024*1024);
    if(!['start','draft','remove','seen','cancel','saved'].includes(task.action))throw fail('此操作不可用。');
    if(task.action==='start'){
     await discoverServices(actor);
     if(!workspaceAIStatus().configured)throw fail('此工作室的豆包连接已停用或不可用，请在公司与设置核对。',409);
    }
    if(['seen','cancel','remove'].includes(task.action)&&driveNaming.list(actor).some(x=>x.id===task.id))
     return send(res,await driveNaming.handle(actor,{id:task.id,action:task.action}));
    return send(res,assistantTasks.handle(actor,task))
   }
   if(req.method==='GET'&&p==='/api/assistant/status'){
    await discoverServices(actor);
    return send(res,workspaceAIStatus());
   }
   if(req.method!=='POST'||!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))throw fail('请通过工作台提交。',405);
   if(p==='/api/assistant/chat'){
    const body=await bodyJSON(req,64*1024);
    await discoverServices(actor);
    return send(res,await dialogue(body));
   }
   if(p==='/api/assistant/config'){
    const origin=requireLocalOrigin(req);
    if(process.env.BAICE_PUBLIC_ORIGIN?origin.origin!==process.env.BAICE_PUBLIC_ORIGIN:origin.hostname!=='127.0.0.1')throw fail('请在工作台的安全地址连接。',403);
    const change=await bodyJSON(req,4096);
    if(change.action==='test')await discoverServices(actor);
    const result=await manageWorkspaceAI(change);
    if(change.action==='clear'){insights.stopAll();reviewService.stopAll();assistantTasks.stopAll();driveNaming?.stopAll()}
    return send(res,result);
   }
   if(p==='/api/project-planner'){
    if(!has(actor,'project.read'))throw fail('没有查看项目的权限。',403);
    const {planProject}=await import('./project-planner.mjs');
    const body=await bodyJSON(req,128*1024);
    if(body.allowAI===true&&!['export','import'].includes(body.mode))await discoverServices(actor);
    return send(res,await planProject({body,actor,drive,store,opc,analyzed}));
   }
   throw fail('没有此操作。',404)
  }
  if(p.startsWith('/api/leads/')){
   if(!has(actor,'sales.read')||!has(actor,'sales.write'))throw fail('没有线索录入权限。',403);
   const {handleLeadIntake}=await import('./lead-intake.mjs');
   if(p==='/api/leads/status'&&req.method==='GET')await discoverServices(actor);
   return await handleLeadIntake({req,res,path:p,actor,drive,analyzed,multipart,send,visibleCRM:async()=>{
    // AI calls can outlive a login or a role change. Resolve access again before local matching.
    const current=await requestActor(req);
    if(!current||current.id!==actor.id||!studioAdmin(current)||!has(current,'sales.read')||!has(current,'sales.write'))throw fail('请重新登录并核对线索权限。',403);
    return crm.read(current);
   }});
  }
  if(p.startsWith('/api/calendar/')||p.startsWith('/share/c/')){
   if(api&&(!has(actor,'project.read')||(req.method==='POST'&&!has(actor,'project.write'))))throw fail('没有排期权限。',403);
   const {createCalendar}=await import('./calendar.mjs');
   calendar??=createCalendar({store,root,saveOps,opc,serial:exclusive,crm});
   return await calendar.handle({req,res,path:p,actor,query:u.searchParams});
  }
  if(p.startsWith('/api/updates/')){
   const {createUpdates}=await import('./updates.mjs');
   updates??=createUpdates({root,bridgeToken,send,bodyJSON,version:VERSION,maintenance:{busy:()=>maintenance?.busy()||serverMove?.locked()||change?.busy()||filmledgerImport?.busy()||swapPending||hold?.active()}});
   if(p==='/api/updates/install'&&(maintenance?.busy()||serverMove?.locked()||filmledgerImport?.busy()||change?.busy()))throw fail('请等备份或迁移结束再升级。',409);
   return await updates.handle({req,res,path:p,actor,query:u.searchParams});
  }
  if(p.startsWith('/api/opening/')){
   if(p==='/api/opening/status'&&req.method==='GET'){
    await discoverServices(actor);
    return send(res,{aiReady:statementAIReady()});
   }
   if(!has(actor,'finance.write'))throw fail('需要财务写入权限',403);
   if(p==='/api/opening/recognize'&&req.method==='POST')return await statementUpload(req,res,actor);
   throw fail('没有此操作',404);
  }
  if(p==='/api/drive/state'&&req.method==='GET'&&driveNaming&&studioAdmin(actor)&&workspaceAIStatus().available)backfillAnalysisTags(store,analyzed,actor,assistantTasks);
  const service=p.startsWith('/api/website/')||p.startsWith('/share/w/')?website:drive;
  return await service.handle({req,res,path:p,query:u.searchParams,actor});
 }catch(e){
  if(res.headersSent)return res.destroy();
  if(e?.arkSafe===true&&p.startsWith('/api/assistant/'))return send(res,{error:e.message},e.status);
  if(p==='/api/opening/recognize'&&[502,503,504].includes(e.status))return send(res,{error:'豆包识别未完成，请检查服务配置、模型和额度，或改用 XLSX、CSV 在本机读取。'},e.status);
  const valid=Number.isInteger(e.status)&&e.status>=400&&e.status<500;
  return send(res,{error:valid?e.message:'操作未完成，请核对文件、服务配置和可用空间后重试。'},valid?e.status:500);
 }
}
const installedLocal=standalone&&process.env.BIIN_INSTALLED_LOCAL==='1'&&!process.env.BAICE_PUBLIC_ORIGIN;
function writeFirstOwnerSettings({brand,month}){
 const db=store.sqlite;
 // This runs inside the same SQLite transaction as the account and login session.
 if(db.prepare('SELECT 1 FROM ledger_records WHERE owner=? LIMIT 1').get(OWNER))return false;
 const record={...DEFAULTS,id:'settings',kind:'settings',workspaceName:brand,name:brand,startDate:month+'-01'};
 const errors=validateRecord(record,[record]);
 if(errors.length)throw fail(errors.join('。'));
 const now=new Date().toISOString(),data=JSON.stringify(record);
 db.prepare('INSERT INTO ledger_meta(owner,revision,token) VALUES(?,1,?) ON CONFLICT(owner) DO UPDATE SET revision=revision+1,token=excluded.token')
  .run(OWNER,crypto.randomUUID());
 db.prepare('INSERT INTO ledger_records(owner,id,kind,data,updated) VALUES(?,?,?,?,?)')
  .run(OWNER,record.id,record.kind,data,now);
 db.prepare('INSERT INTO ledger_audit(id,owner,at,action,record_id,before,after) VALUES(?,?,?,?,?,NULL,?)')
  .run(crypto.randomUUID(),OWNER,now,'create',record.id,data);
 return true;
}
const agencyPortal=createAgencySupplierPortal({store,operations});
const safeStorage=cloudSecretStorage(bridgeToken);
const services=workspaceServices({store,root,safe:safeStorage,opc,canReport:id=>{
 const current=id&&accounts.currentActor(id);
 return !!(current?.isWorkspaceOwner&&studioAdmin(current)&&!scopedStaff(current));
}});
if(standalone)initWorkspaceAI(root,safeStorage,id=>{
 const row=store.sqlite.prepare("SELECT roles FROM agency_accounts WHERE id=? AND status='active'").get(id);
 return !!row&&accounts.isWorkspaceOwner(id)&&JSON.parse(row.roles).includes('admin');
},services);
const insights=createInsights({store,standalone,connection:workspaceConnectionId,status:workspaceAIStatus,
 terms:actor=>services.manage({action:'status'},actor.id),explain:explainFacts,
 calendar:async actor=>{
   const {createCalendar}=await import('./calendar.mjs');
   calendar??=createCalendar({store,root,saveOps,opc,serial:exclusive,crm});
   return calendar.state(actor,{sync:false});
 },
 readPitch:(actor,body)=>opc.handle({method:'POST',path:'/opc/pitches',body,actor})
});
const driveNaming=standalone?createDriveNaming({drive,store,safe:safeStorage}):null;
const analyzed=(actor,input)=>driveNaming?.onAnalyzed(actor,input);
const projectProvider=createProjectProvider(ai,{bridgeToken});
const projects=createProjectService({store,analyzed,getNetworkBudget:id=>opc.cachedBudget(id),provider:standalone?workspaceProjects():projectProvider,saveOps,serial:exclusive});
const recognizeContact=createContactRecognition(ai);
const billingBridge=createReceiptProvider(ai,{bridgeToken});
const receiptProvider=standalone?workspaceReceipts():billingBridge;
const receipts=createReceiptService({store,analyzed,bridge:receiptProvider});
function canAssess(actor){
 const current=actor?.source==='local'&&accounts.currentActor(actor.id);
 return !!(current?.isWorkspaceOwner&&studioAdmin(current)&&has(current,'project.read')&&has(current,'sales.read')&&has(current,'finance.write'));
}
const assistantTasks=createAssistantTasks({canAssess,root,safe:safeStorage,checkFile:(id,kind,usage)=>{
 if(kind==='receipt'){
  if(!store.sqlite.prepare('SELECT 1 FROM ledger_uploads WHERE owner=? AND id=?').get(OWNER,id))throw fail('附件已失效，请重新上传。',409);
 }else if(usage==='组队分析资料'){
  if(!store.sqlite.prepare('SELECT 1 FROM drive_files WHERE id=? AND trash=0').get(id)&&
     !store.sqlite.prepare('SELECT 1 FROM ledger_uploads WHERE owner=? AND id=?').get(OWNER,id))throw fail('项目资料已移除，请重新选择。',409);
 }else drive.describe(id)
},saveAssessment:(job,result,actor)=>assessments.publish(job,result,actor),run:(kind,input,actor,signal,id)=>workspaceRequest(async()=>{
 bindWorkspaceActor(actor);
 if(!workspaceAIStatus().configured)throw fail('请在公司与设置核对本工作室的豆包连接。',409);
 if(kind==='assessment')return assessments.run(input,actor,signal,id);
 if(kind==='receipt')return receipts.recognize(input,{headers:{},actor:actor.id});
 const {planProject}=await import('./project-planner.mjs');
 return planProject({body:input,actor,drive,store,opc,analyzed});
},signal)});
const assessments=standalone?projectAssessments({store,opc,tasks:assistantTasks,connection:workspaceConnectionId,ask:askWorkspaceAI,
 allowed:canAssess}):null;
extraReferences=()=>[...assistantTasks.fileReferences(),...opc.worksReferences()];
const bank=createReimbursementBank(root);
const reimbursements=createReimbursementService({store,saveOps,bank});
const externalReimbursements=createExternalReimbursements({store,reimbursements,bank,recognizeFile:createExternalReceiptOCR(standalone?{localOnly:true}:receiptProvider)});
const contractFiles=contractServices({register:(name,fn)=>handlers.set(name,fn),store,root,window:()=>null,safeStorage,contractAI:standalone?workspaceContractAI():cloudContractAI(new AISettings(root,safeStorage),createContractProvider(ai),()=>context.headers||{}),dialog:{async showOpenDialog(){return context.file?{canceled:false,filePaths:[context.file]}:{canceled:true}}},saveRecord,autoBackup,saveBytes:async(bytes,name)=>({ok:true,download:{name,base64:Buffer.from(bytes).toString('base64')}})});
const reviewService=createContractReview({store,exclusive,putFile:contractFiles.putFile,status:workspaceAIStatus,
 connection:workspaceConnectionId,terms:actor=>services.manage({action:'status'},actor.id),
 ask:(opts,signal,actor)=>workspaceRequest(()=>{bindWorkspaceActor(actor);return askWorkspaceAI(opts)},signal),
 save:async (record,command)=>{
  const response=await dataRoute.POST(request('/api/data','POST',{revision:store.revision(),ops:[{action:'save',record}]}),'',undefined,command);
  if(!response.ok)throw fail((await response.json()).error,response.status);
  autoBackup();
 }
});
function request(route,method='GET',body){return new Request('http://filmledger.local'+route,{method,headers:{'oai-authenticated-user-id':OWNER,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:typeof body==='string'?body:JSON.stringify(body)}:{})})}
function secureEqual(a,b){return typeof a==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b))}
function fail(message,status=400){return Object.assign(Error(message),{status})}
async function authorize(req){
 const a=req.headers.authorization||'';
 const cookie=req.headers.cookie||'';
 if((!a.startsWith('Bearer ')&&!cookie)||a.length>1000||cookie.length>8192)throw fail('请先登录管理中心，再打开账本。',401);
 const unsafe=!['GET','HEAD','OPTIONS'].includes(req.method);
 // Origin is checked against the browser-facing host in route(); internal auth uses its own host.
 const headers={...(a?{Authorization:a}:{}),...(cookie?{Cookie:cookie}:{}),
  ...(req.headers['x-csrf-token']?{'X-CSRF-Token':req.headers['x-csrf-token']}:{}),...(unsafe?{'Content-Type':'application/json'}:{})};
 let res;try{res=await fetch(ai+'/api/integrations/ledger/auth',{method:unsafe?'POST':'GET',headers,...(unsafe?{body:'{}'}:{}),signal:AbortSignal.timeout(5000),redirect:'error'})}catch{throw fail('小柏身份服务暂时不可达，请稍后重试。',503)}
 if(!res.ok){let detail;try{detail=await res.json()}catch{}throw fail(detail?.error||(res.status===403?'此设备没有账务权限。':'登录已过期，请重新登录。'),res.status===429?429:res.status===403?403:401)}
 const who=await res.json();if(!['admin','companion'].includes(who.role))throw fail('无账务权限',403);return who;
}
const sessionCookie=standalone?'baice_'+crypto.createHash('sha256').update(bridgeToken).digest('hex').slice(0,14):'baicework_session';
const setupCookie='baice_setup_'+sessionCookie.slice('baice_'.length);
const baseLegacyPermissions=['sales.read','sales.write','project.read','project.write','procurement.read','procurement.write','delivery.read','delivery.write','finance.read','finance.write'];
const legacyAdminPermissions=[...baseLegacyPermissions,'accounts.manage','sales.approve','procurement.approve','delivery.approve','settings.manage'];
function localSession(req,name=sessionCookie){
 const header=req.headers.cookie||'';
 if(header.length>8192)throw fail('登录已过期，请重新登录。',401);
 const entries=header.split(';').map(value=>value.trim()).filter(value=>value.startsWith(name+'='));
 if(!entries.length)return {present:false,token:null};
 const raw=entries.length===1?entries[0].slice(name.length+1):'';
 return {present:true,token:/^[A-Za-z\d_-]{16,256}$/.test(raw)?raw:null};
}
async function requestActor(req){
 const session=localSession(req);
 if(!session.present){if(standalone)throw fail('请先登录工作台。',401);return authorize(req);}
 let actor;
 try{actor=session.token?await accounts.authenticate(session.token):null}
 catch{throw fail('账号服务暂不可用，请稍后重试。',503)}
 if(!actor)throw fail('本地登录已过期，请重新登录。',401);
 req.baiceworkLocal=true;
 return actor;
}
function publicActor(actor){
 const isLocal=localActor(actor),name=actor.displayName||actor.name||actor.username||(actor.role==='admin'?'管理员':'配套端账户');
 return {id:actor.id,userId:actor.userId??actor.id,isWorkspaceOwner:isLocal&&actor.isWorkspaceOwner===true,username:actor.username,displayName:name,name,role:actor.role,
  roles:isLocal?actor.roles:[actor.role],permissions:isLocal?actor.permissions:actor.role==='admin'?legacyAdminPermissions:baseLegacyPermissions,
  supplierIds:isLocal?actor.supplierIds:[],clientIds:isLocal?actor.clientIds:[],source:isLocal?'local':'xiaobai'};
}
const forwardedProtocol=req=>String(req.headers['x-forwarded-proto']||'').split(',')[0].trim().toLowerCase();
function requireLocalOrigin(req){
 let origin;
 try{origin=new URL(req.headers.origin||'')}
 catch{throw fail('请在原柏策work页面操作。',403)}
 const forwarded=forwardedProtocol(req),sealed=req.socket.encrypted||forwarded==='https';
 if(origin.host!==req.headers.host||!['https:','http:'].includes(origin.protocol)||
   sealed&&origin.protocol!=='https:'||forwarded==='http'&&origin.protocol!=='http:')throw fail('请在原柏策work页面操作。',403);
 return origin;
}
function cookieHeader(req,token='',expiresAt=null,origin){
 const secure=req.socket.encrypted||forwardedProtocol(req)==='https'||origin?.protocol==='https:';
 const age=token?Math.max(1,Math.floor((new Date(expiresAt).getTime()-Date.now())/1000)):0;
 return sessionCookie+'='+token+'; Path=/ledger; HttpOnly; SameSite=Lax; Max-Age='+(Number.isFinite(age)?age:0)+(secure?'; Secure':'');
}
const loopbackHost=req=>'127.0.0.1:'+req.socket.localPort;
const fromLocalControl=req=>req.socket.remoteAddress==='127.0.0.1'&&req.headers.host===loopbackHost(req);
function requireSetupTransport(req){
 const publicOrigin=process.env.BAICE_PUBLIC_ORIGIN;
 if(publicOrigin){
  if(req.headers.host!==new URL(publicOrigin).host||(!req.socket.encrypted&&
    (req.socket.remoteAddress!=='127.0.0.1'||forwardedProtocol(req)!=='https')))
   throw fail('请通过配置的 HTTPS 工作台地址开通。',403);
  return publicOrigin;
 }
 if(!fromLocalControl(req))throw fail('请通过当前电脑的工作台地址开通。',403);
 return 'http://'+loopbackHost(req);
}
function setupCookieHeader(origin,token='',expiresAt=null){
 const age=token?Math.max(1,Math.ceil((Date.parse(expiresAt)-Date.now())/1000)):0;
 return setupCookie+'='+token+'; Path=/ledger/auth/setup; HttpOnly; SameSite=Strict; Max-Age='+age+
  (origin.startsWith('https:')?'; Secure':'');
}
function authRequestContext(req){
 const direct=req.socket.remoteAddress;
 const fromGateway=direct==='127.0.0.1'&&process.env.BAICE_PUBLIC_ORIGIN&&forwardedProtocol(req)==='https';
 return {ip:fromGateway&&isIP(req.headers['x-real-ip']||'')?req.headers['x-real-ip']:direct||'unknown'};
}
async function handleSetup(req,res,path,headers){
 const origin=requireSetupTransport(req);
 const setup=path==='/auth/setup';
 if(setup&&req.method==='GET'){
  const session=accounts.setupSession(localSession(req,setupCookie).token);
  return send(res,session?{active:true,...session}:{active:false},200,headers);
 }
 if(req.method!=='POST')return send(res,{error:'请使用提交方式操作。'},405,{...headers,allow:setup?'GET, POST':'POST'});
 if(req.headers.origin!==origin)throw fail('请在原工作台页面开通。',403);
 if(!/^application\/json(?:\s*;|$)/i.test(String(req.headers['content-type']||'')))throw fail('请使用 JSON 提交。',415);
 const body=await bodyJSON(req,16*1024);
 const context=authRequestContext(req);
 if(setup){
  const {token,expiresAt}=accounts.exchangeSetup(body.token,context);
  return send(res,{active:true,expiresAt},200,{...headers,'set-cookie':setupCookieHeader(origin,token,expiresAt)});
 }
 let wroteSettings=false;
 const result=await accounts.completeSetup(body,{...context,token:localSession(req,setupCookie).token,
  initializeWorkspace:settings=>{wroteSettings=writeFirstOwnerSettings(settings)}});
 if(wroteSettings)autoBackup();
 return send(res,{authenticated:true,actor:publicActor(result.actor)},200,{...headers,
  'set-cookie':[cookieHeader(req,result.sessionToken,result.expiresAt,new URL(origin)),setupCookieHeader(origin)]});
}
async function reissueSetup(req,res,u){
 if(!standalone||!fromLocalControl(req)||u.search||Object.keys(req.headers).some(name=>
  ['origin','cookie','referer','forwarded','x-real-ip','sec-fetch-site'].includes(name)||name.startsWith('x-forwarded-')))
  return send(res,{error:'Not found'},404);
 if(req.method!=='POST')return send(res,{error:'Method not allowed'},405,{allow:'POST'});
 if(!secureEqual(req.headers.authorization,'Bearer '+bridgeToken))return send(res,{error:'Unauthorized'},401);
 try{
  const body=await bodyJSON(req,1024);
  if(Object.hasOwn(body,'origin')&&body.origin!==(process.env.BAICE_PUBLIC_ORIGIN||'http://'+loopbackHost(req)))
   return send(res,{error:'工作台地址与运行配置不一致。'},400);
  return send(res,accounts.issueSetup(),201);
 }catch(error){
  const status=error?.status;
  return status===409?send(res,{error:error.message},409):
   send(res,{error:'未能签发开通链接。'},status===400||status===413?status:500);
 }
}
async function handleLocalAuth(req,res,path){
 const headers={'x-robots-tag':'noindex, nofollow, noarchive'};
 try{
  if(standalone&&['/auth/setup','/auth/setup/complete'].includes(path))return await handleSetup(req,res,path,headers);
  if(path==='/auth/me')return req.method==='GET'
   ?send(res,{authenticated:true,actor:publicActor(await requestActor(req))},200,headers)
   :send(res,{error:'此登录接口仅接受读取。'},405,{...headers,allow:'GET'});
  if(!['/auth/login','/auth/activate','/auth/logout'].includes(path))return send(res,{error:'此登录接口不存在。'},404,headers);
  if(req.method!=='POST')return send(res,{error:'请使用提交方式操作。'},405,{...headers,allow:'POST'});
  const origin=requireLocalOrigin(req);
  if(!/^application\/json(?:\s*;|$)/i.test(String(req.headers['content-type']||'')))throw fail('请使用 JSON 提交。',415);
  const body=await bodyJSON(req,16*1024);
  if(path==='/auth/logout'){
   const {token}=localSession(req);
   if(token)await accounts.logout(token);
   return send(res,{ok:true},200,{...headers,'set-cookie':cookieHeader(req,'',null,origin)});
  }
  const requestContext=authRequestContext(req);
  const result=path==='/auth/login' ? await accounts.login(body,requestContext) : await accounts.activate(body,requestContext);
  return send(res,{authenticated:true,actor:publicActor(result.actor)},200,{...headers,
   'set-cookie':cookieHeader(req,result.sessionToken,result.expiresAt,origin)});
 }catch(error){
  const status=Number.isInteger(error?.status)&&error.status>=400&&error.status<=599?error.status:500;
  return send(res,{error:status<500?error.message:'账号服务暂不可用，请稍后重试。'},status,
   status===429&&Number.isInteger(error.retryAfter)?{...headers,'retry-after':String(error.retryAfter)}:headers);
 }
}
async function bytes(req,max=25*1024*1024){const parts=[];let n=0;for await(const b of req){n+=b.length;if(n>max)throw fail('文件或请求过大',413);parts.push(b)}return Buffer.concat(parts)}
async function bodyJSON(req,max=3*1024*1024){try{const value=JSON.parse(await bytes(req,max));if(!value||typeof value!=='object'||Array.isArray(value))throw Error();return value}catch(e){if(e.status)throw e;throw fail('无效的JSON请求')}}
async function multipart(req,max){const raw=await bytes(req,max);try{return await new Request('http://filmledger.local',{method:'POST',headers:{'Content-Type':req.headers['content-type']||''},body:raw}).formData()}catch{throw fail('文件上传格式无效')}}
function send(res,value,status=200,headers={}){
 const b=Buffer.isBuffer(value)?value:Buffer.from(JSON.stringify(value));
 const result={'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY'};
 // Response.headers uses lowercase names. Normalize overrides so a PDF/image
 // never also receives the default JSON Content-Type as a duplicate header.
 for(const [name,value]of Object.entries(headers))result[name.toLowerCase()]=value;
 res.writeHead(status,result);res.end(b);
}
async function sendResponse(res,response){send(res,Buffer.from(await response.arrayBuffer()),response.status,Object.fromEntries(response.headers))}
async function handleAgency(req,res,actor,service,resource){
 try{
  if(req.method==='GET')return send(res,await service.read(actor));
  if(req.method!=='POST')return send(res,{error:'此接口仅接受读取或提交。'},405,{allow:'GET, POST'});
  if(!/^application\/json(?:\s*;|$)/i.test(String(req.headers['content-type']||'')))throw fail('请以 JSON 提交。',415);
  const input=await bodyJSON(req);
  if(resource)requireLocalCommand(actor,resource,input);
  return await exclusive(async()=>send(res,await service.command(actor,input)));
 }catch(error){
  // Legacy ledger writes wrap an unexpected SQLite failure as a 400; do not echo it via the new API.
  const legacyFailure=String(error?.message||'').startsWith('保存失败：');
  const status=!legacyFailure&&Number.isInteger(error?.status)&&error.status>=400&&error.status<=599?error.status:500;
  if(res.headersSent)return res.destroy();
  return send(res,{error:status<500?error.message:'柏策work暂未完成此操作，请稍后重试。'},status);
 }
}
// Keep business-side archives explicit and separate from the versioned legacy .flbackup format.
const businessArchiveTables={
 crm:['agency_crm_leads','agency_crm_state','agency_crm_clients','agency_crm_brands','agency_crm_departments','agency_crm_people','agency_crm_opportunities','agency_crm_quotes','agency_crm_activities','agency_crm_audit'],
 operations:['bwork_ops_bids','bwork_ops_orders','bwork_ops_deliveries','bwork_ops_portal_documents','bwork_ops_audit'],
};
function businessArchiveRows(table){
 const rows=store.sqlite.prepare('SELECT * FROM '+table).all();
 if(table!=='bwork_ops_deliveries')return rows;
 return rows.map(row=>{
  let link='';
  try{
   const url=new URL(row.link);
   if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error();
   url.search='';url.hash='';link=url.href;
  }catch{}
  return {...row,link};
 });
}
async function handleBusinessExport(req,res,actor){
 if(req.method!=='GET')return send(res,{error:'此接口仅接受读取。'},405,{allow:'GET'});
 if(!localActor(actor)&&actor.role!=='admin')return send(res,{error:'仅管理员可以导出经营数据。'},403);
 try{
  return await exclusive(()=>{
   const groups={};
   store.sqlite.exec('BEGIN');
   try{
    for(const [name,tables] of Object.entries(businessArchiveTables)){
     groups[name]=Object.fromEntries(tables.map(table=>[table,businessArchiveRows(table)]));
    }
    store.sqlite.exec('COMMIT');
   }catch(error){store.sqlite.exec('ROLLBACK');throw error}
   const generatedAt=new Date().toISOString(),name='柏策work_经营数据归档_'+generatedAt.slice(0,10)+'.json';
   return send(res,{format:'baicework-business-archive',schemaVersion:1,generatedAt,groups,deliveryLinkQueryOmitted:true},200,
    {'content-disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(name)});
  });
 }catch{if(res.headersSent)return res.destroy();return send(res,{error:'经营数据归档暂未完成，请稍后重试。'},500)}
}
const collaborationHeaders={'x-robots-tag':'noindex, nofollow, noarchive'};
const collaborationCSP="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'";
async function handleExternalAgency(req,res,query){
 if(req.method!=='POST')return send(res,{error:'请从协作页面提交。'},405,{...collaborationHeaders,allow:'POST'});
 try{
  if(query)throw fail('请从协作页面提交。');
  if(req.headers.origin){
   let origin;
   try{origin=new URL(req.headers.origin)}catch{throw fail('请在原协作页面操作。',403)}
   if(!['http:','https:'].includes(origin.protocol)||origin.host!==req.headers.host)throw fail('请在原协作页面操作。',403);
  }
  if(!/^application\/json(?:\s*;|$)/i.test(String(req.headers['content-type']||'')))throw fail('请从协作页面提交 JSON。',415);
  const limit=16*1024;
  if(Number(req.headers['content-length'])>limit)throw fail('提交内容过长。',413);
  const input=await bodyJSON(req,limit);
  return await exclusive(async()=>send(res,await operations.external(input),200,collaborationHeaders));
 }catch(error){
  if(res.headersSent)return res.destroy();
  const status=Number.isInteger(error?.status)&&error.status>=400&&error.status<500?error.status:500;
  return send(res,{error:status<500?error.message:'协作暂未完成，请稍后重试。'},status,collaborationHeaders);
 }
}
function streamOriginal(res,id) {
 const file=store.sqlite.prepare('SELECT name,mime,size,object_key FROM ledger_uploads WHERE owner=? AND id=?').get(OWNER,id);
 if (!file) throw fail('附件不存在',404);
 const source=store.filePath(file.object_key);
 const stat=fs.statSync(source,{throwIfNoEntry:false});
 if (!stat || stat.size!==file.size) throw fail('原件缺失或长度不符，请从备份核对',409);
 const stream=fs.createReadStream(source);
 stream.once('open',()=>{
  res.writeHead(200,{'Content-Type':file.mime,'Content-Length':stat.size,'Cache-Control':'private, no-store',
   'X-Content-Type-Options':'nosniff','Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(file.name)});
  stream.pipe(res);
 });
 stream.on('error',()=>{if(!res.headersSent) send(res,{error:'无法读取原件'},500);else res.destroy();});
 res.once('close',()=>stream.destroy());
}
function download(res,file,name,type='application/octet-stream'){send(res,fs.readFileSync(file),200,{'Content-Type':type,'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(name)})}
const projectFileTypes = {
 '.doc':'application/msword',
 '.docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
 '.pdf':'application/pdf',
 '.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
 '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp'
};
const previews=new Map();
function cleanPreviews(){for(const [id,p] of previews){if(p.expires<Date.now()){fs.rmSync(p.directory,{recursive:true,force:true});previews.delete(id)}}}
const externalPath='/external-reimbursement/';
const intakeAssets=new Map([
 [externalPath,['index.html','text/html; charset=utf-8']],
 [externalPath+'form.js',['form.js','application/javascript; charset=utf-8']],
 [externalPath+'form.css',['form.css','text/css; charset=utf-8']]
]);
async function handleExternal(req,res,p){
 const headers={'content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
  'x-robots-tag':'noindex, nofollow, noarchive'};
 if(p===externalPath.slice(0,-1)&&req.method==='GET')return send(res,Buffer.alloc(0),308,{...headers,location:'./external-reimbursement/'});
 const asset=intakeAssets.get(p);
 if(asset&&req.method==='GET')return send(res,fs.readFileSync(path.join(source,'public','intake',asset[0])),200,{...headers,'content-type':asset[1]});
 if(req.method!=='POST'||![externalPath+'context',externalPath+'submit',externalPath+'recognize'].includes(p))return send(res,{error:'页面不存在。'},404,headers);
 try{
  if(req.headers.origin&&(req.headers.origin==='null'||new URL(req.headers.origin).host!==req.headers.host))throw fail('请在原报销页面填写。',403);
  const token=req.headers['x-reimbursement-link'];
  if(p===externalPath+'context')return send(res,externalReimbursements.context(token),200,headers);
  if(!String(req.headers['content-type']||'').startsWith('multipart/form-data;'))throw fail('请从报销表单提交。',415);
  const recognition=p===externalPath+'recognize';
  const limit=recognition?externalRecognitionBodyLimit:externalBodyLimit;
  if(Number(req.headers['content-length'])>limit)throw fail(recognition?'单份票据不能超过 8 MB。':'单份报销的附件合计不能超过 24 MB。',413);
  req.setTimeout(45000,()=>req.destroy());
  const readForm=()=>multipart(req,limit);
  const result=recognition?await externalReimbursements.recognize(token,readForm):
   await externalReimbursements.submit(token,req.headers['x-submission-nonce'],readForm);
  return send(res,result,200,headers);
 }catch(error){return send(res,{error:error.status?error.message:'操作暂未完成，请稍后重试。'},error.status||503,headers);}
}
import {isIP} from 'node:net';
async function route(req,res){
 const u=new URL(req.url,'http://filmledger.local');
 if(swapPending||stopping)throw fail('工作台正在切换，请稍后重新登录。',503);
 if(hold?.active()&&u.pathname==='/ledger/internal/setup/reissue')throw fail('旧站已暂停。',423);
 if(u.pathname==='/ledger/internal/setup/reissue')return reissueSetup(req,res,u);
 if(standalone){
  const host=process.env.BAICE_PUBLIC_ORIGIN?new URL(process.env.BAICE_PUBLIC_ORIGIN).host:loopbackHost(req);
  const localManagement=fromLocalControl(req);
  if(req.headers.host!==host&&!localManagement)throw fail('请使用配置的工作台地址',403);
  if(localManagement)delete req.headers['x-forwarded-proto'];
  if(!process.env.BAICE_PUBLIC_ORIGIN)delete req.headers['x-forwarded-proto'];
  if(u.pathname==='/'||u.pathname==='/ledger')return send(res,Buffer.alloc(0),302,{location:'/ledger/'});
  if(['/account-session.js','/ledger/account-session.js'].includes(u.pathname)){
   if(localSession(req).present)try{bindWorkspaceActor(await requestActor(req))}catch{}
   return send(res,Buffer.from('window.BAICE_STANDALONE=true;window.BAICE_PUBLIC_ORIGIN='+JSON.stringify(process.env.BAICE_PUBLIC_ORIGIN||null)+';window.BAICE_AI='+workspaceAIStatus().configured+';'),200,{'content-type':'text/javascript'});
  }
  if(u.pathname==='/health')return send(res,{ok:true,version:VERSION});
  if(!u.pathname.startsWith('/ledger/'))throw fail('页面不存在',404);
  u.pathname=u.pathname.slice(7);
  if(u.pathname==='/'&&req.method==='GET'&&!localSession(req).present)return send(res,Buffer.alloc(0),302,{location:'/ledger/access/'});
 }
 const p=u.pathname;
 if(hold?.active()){
  if(req.method==='GET'&&['/','/index.html','/move-paused.js'].includes(p)){
   const js=p==='/move-paused.js';
   return send(res,fs.readFileSync(path.join(source,'public',js?'move-paused.js':'move-paused.html')),200,{
    'content-type':js?'text/javascript; charset=utf-8':'text/html; charset=utf-8',
    'content-security-policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
   });
  }
  const allowed=['/api/maintenance','/auth/login','/auth/logout'].includes(p)||
   req.method==='GET'&&(['/auth/me','/auth/setup','/health','/icon.png'].includes(p)||p.startsWith('/access/')||
     p.startsWith('/api/maintenance/download/')||p.startsWith('/guide/'));
  if(!allowed)throw fail('搬家期间旧站已暂停。请刷新页面查看搬家进度。',423);
 }
 if(p==='/guide'||p.startsWith('/guide/'))return publicGuide(req,res,p);
 if(p.startsWith('/share/d/')||p.startsWith('/share/w/')||p.startsWith('/share/c/'))return workspaceAPI(req,res,p,u,null);
 if(p.startsWith('/auth/'))return handleLocalAuth(req,res,p);
 if(p==='/external/agency')return handleExternalAgency(req,res,u.search);
 if(p===externalPath.slice(0,-1)||p.startsWith(externalPath))return handleExternal(req,res,p);
 if(req.method==='GET'&&p==='/health')return send(res,{ok:true,version:VERSION,...(swapResult&&req.headers['x-workspace-change']===swapResult.id?{workspaceChange:{id:swapResult.id,status:swapResult.status}}:{}),features:['joint-finance','tax-reminders','project-assessment','company-reference-prices','project-reimbursements','external-reimbursement-intake','external-reimbursement-bank','external-reimbursement-ocr','reimbursement-mixed-vouchers','reimbursement-pdf-text','reimbursement-advance-settlement','business-cases','project-position','project-addons','doubao-receipts','contract-textboxes','contract-multiline-docx','shared-contract-ai','native-contracts','doubao-contacts','shared-project-identifiers','attachment-preview','doubao-project-lifecycle','project-recognition-jobs','project-workbook-batches']});
 if(p.startsWith('/internal/')){
  if(req.method!=='GET'||!secureEqual((req.headers.authorization||'').replace(/^Bearer /,''),bridgeToken))throw fail('Unauthorized',401);
  const records=store.snapshot().records;
  if(p==='/internal/reminders')return send(res,reminderSnapshot(records,readRules()));
  if(p==='/internal/summary'){
   const q=(u.searchParams.get('query')||'').slice(0,200).toLowerCase();
   const contracts=records.filter(r=>r.kind==='contract').filter(r=>!q||[r.name,r.code,records.find(x=>x.id===r.projectId)?.name,records.find(x=>x.id===r.contactId)?.name].some(v=>String(v||'').toLowerCase().includes(q))).slice(0,100).map(c=>{const t=contractTotals(c,records);return {id:c.id,name:c.name,code:c.code,role:c.role,status:c.status,total_yuan:Number(c.amount),paid_yuan:t.paid/100,remaining_yuan:t.remaining/100,unbilled_yuan:t.unbilled/100,milestones:c.milestones||[]}});
   return send(res,{source:'片场账本当前正式账套',generated_at:new Date().toISOString(),revision:store.revision(),contracts,projects:records.filter(r=>r.kind==='project'&&(!q||String(r.name).toLowerCase().includes(q))).map(r=>({id:r.id,name:r.name,status:r.status,completionDate:r.completionDate,lifecycle: (()=>{const o=projects.overview(r.id);return {anchors:o.anchors,nodes:o.nodes,production:o.plan.tasks.filter(t=>!t.archived),finance:o.finance,documents:o.documents.map(d=>({title:d.title,documentType:d.documentType,version:d.version,acceptedTotalCents:d.acceptedTotalCents}))};})()})).slice(0,100),...businessNodes(records),note:'只读快照。未登记不代表未实际发生；不得把提醒完成视作财务收款。'});
  }
  throw fail('Not found',404);
 }
 if(p.startsWith('/api/')){
  if(req.method!=='GET'&&req.headers.origin){let origin;try{origin=new URL(req.headers.origin)}catch{throw fail('不允许跨站写入',403)}if(origin.host!==req.headers.host)throw fail('不允许跨站写入',403)}
  const actor=await requestActor(req);
  if(standalone)bindWorkspaceActor(actor);
  // Installed clients including iOS only accept direct same-origin API downloads.
  if(p==='/api/guide/manual.pdf')return publicGuide(req,res,'/guide/manual.pdf');
  const changing=p==='/api/workspace-change'||p==='/api/workspace-change/chunk';
  if(changing||p==='/api/maintenance'||p.startsWith('/api/maintenance/')){
   if(!maintenance||!studioAdmin(actor)||!accounts.isWorkspaceOwner(actor.id)||scopedStaff(actor))throw fail('仅限本工作台主账号。',403);
   const origin=requireSetupTransport(req);
   if(req.headers['sec-fetch-site']==='cross-site'||u.search)throw fail('请从工作台设置操作。',403);
   const identity=crypto.createHash('sha256').update(JSON.stringify([actor.id,localSession(req).token])).digest('hex');
   const file=/^\/api\/maintenance\/download\/([a-f0-9-]{36})$/.exec(p);
   if(file&&req.method==='GET')return maintenance.download(actor.id,file[1],req,res,identity);
   const automatic=p==='/api/maintenance/server-move';
   if(automatic||changing||p==='/api/maintenance/filmledger'||p==='/api/maintenance/filmledger/chunk'){
    if(req.method!=='POST')throw fail('仅支持提交。',405);
    if(req.headers.origin!==origin||!has(actor,'finance.write')||!has(actor,'finance.read'))throw fail('请由主账号在当前工作台操作。',403);
    const chunk=p.endsWith('/chunk');
    const type=chunk?/^application\/octet-stream$/i:/^application\/json(?:\s*;|$)/i;
    if(!type.test(req.headers['content-type']||''))throw fail('文件上传格式无效。',415);
    const input=chunk?{action:'chunk',id:req.headers['x-import-id'],offset:req.headers['x-import-offset']}:await bodyJSON(req,8192);
    const data=chunk?await bytes(req,importChunkSize):undefined;
    const session=localSession(req).token;
    const authenticate=()=>{
     const current=accounts.authenticate(session);
     if(!current||current.id!==actor.id||!studioAdmin(current)||scopedStaff(current)||!accounts.isWorkspaceOwner(current.id)||
        !has(current,'finance.write')||!has(current,'finance.read'))throw fail('请重新登录当前工作台主账号。',401);
    };
    authenticate();
    if(!input||typeof input!=='object'||(!chunk&&input.action==='chunk'))throw fail('请求格式无效。',400);
    if(automatic){
     const ip=authRequestContext(req).ip;
     return send(res,await serverMove.handle({input,identity,authenticate,
      reauthenticate:password=>accounts.verifyMaintenance(actor,password,ip,'server-move')}),202);
    }
    const result=await (changing?change:filmledgerImport).handle({owner:actor.id,session,input,bytes:data,authenticate,
     reauthenticate:(password,action)=>accounts.verifyMaintenance(actor,password,authRequestContext(req).ip,changing?action:'filmledger')});
    return send(res,result,changing&&result.accepted?202:200);
   }
   if(p!=='/api/maintenance')throw fail('操作不存在。',404);
   const status=result=>({...result,movePaused:hold.active(),workspaceSwapEnabled,serverMove:serverMove.view(identity)});
   if(req.method==='GET')return send(res,status(await maintenance.handle(actor.id,null,null,{identity})));
   if(req.method!=='POST')throw fail('仅支持读取或提交。',405);
   if(req.headers.origin!==origin)throw fail('请从工作台设置操作。',403);
   if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))throw fail('请使用 JSON 提交。',415);
   const body=await bodyJSON(req,8192);
   if(serverMove.locked())throw fail('整站搬家正在进行，或新站可能已启用。请核对搬家进度，勿重复提交。',409);
   if(hold.active()&&body.action!=='resume'&&!(body.action==='backup'&&body.purpose==='move'))throw fail('请先完成搬家或恢复旧站。',423);
   if(body.purpose==='reset'&&!workspaceSwapEnabled)throw fail('当前安装暂不支持重置，请先更新工作台启动服务。',409);
   if(filmledgerImport?.busy()||change.busy()||swapPending)throw fail('请等账套导入结束再操作。',409);
   if(updates?.busy?.())throw fail('请等工作台升级结束再操作。',409);
   const result=await maintenance.handle(actor.id,body,async password=>{
    await accounts.verifyMaintenance(actor,password,authRequestContext(req).ip,body.action);
    const current=accounts.authenticate(localSession(req).token);
    if(current?.id!==actor.id||!studioAdmin(current)||scopedStaff(current)||!accounts.isWorkspaceOwner(current.id))throw fail('请重新登录。',401);
   },{
    identity,
    beforeBackup(purpose){
     if(purpose==='move'){checkQuiet();hold.pause()}
    },
    resume(){hold.resume();serverMove.clear();projects.resumeJobs()}
   });
   return send(res,status(result),202);
  }
  if(p==='/api/mobile/tax-reminders'){
   if(!standalone||!localActor(actor)||!has(actor,'finance.read'))throw fail('需要独立工作台财务查看权限。',403);
   if(!['GET','POST'].includes(req.method))throw fail('仅支持读取和提交。',405);
   if(req.method==='POST'){
    requireLocalOrigin(req);
    if(req.headers['sec-fetch-site']==='cross-site'||u.search)throw fail('请从原工作台操作。',403);
    if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))throw fail('请使用 JSON 提交。',415);
   }
   const body=req.method==='POST'?await bodyJSON(req,8192):null;
   if(body?.action==='analyze'&&has(actor,'finance.write'))await discoverServices(actor);
   return send(res,await taxService({actor,body,month:u.searchParams.get('month'),authenticate:()=>requestActor(req)}));
  }
  if(p==='/api/mobile/contract-review'){
    if(!standalone||!localActor(actor)||!actor.isWorkspaceOwner||!studioAdmin(actor)||scopedStaff(actor)||
       req.headers['sec-fetch-site']==='cross-site'||u.search)throw fail('请从工作台主账号打开来稿审查。',403);
    if(req.method!=='POST')throw fail('请使用 POST 请求。',405);
    requireLocalOrigin(req);
    if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))throw fail('请使用 JSON 提交。',415);
    const body=await bodyJSON(req,17*1024*1024);
    return send(res,await reviewService.handle({actor,session:localSession(req).token,body,verify:()=>requestActor(req)}));
  }
  if(p==='/api/mobile/insights'){
    if(!localActor(actor)||req.headers['sec-fetch-site']==='cross-site'||u.search)throw fail('请从工作台内提问。',403);
    if(req.method!=='POST')throw fail('请使用 POST 请求。',405);
    requireLocalOrigin(req);
    if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))throw fail('请使用 JSON 提交。',415);
    const body=await bodyJSON(req,8192);
    const value=await insights.handle({actor,session:localSession(req).token,body,verify:()=>requestActor(req)});
    if(body?.action==='configure')autoBackup();
    return send(res,value);
  }
  if(p==='/api/mobile/guide'){
   if(!localActor(actor)||req.headers['sec-fetch-site']==='cross-site')throw fail('请从当前工作台查看。',403);
   if(!['GET','POST'].includes(req.method))throw fail('仅支持读取和生成。',405);
   const generate=req.method==='POST';
   const eligible=a=>standalone&&a.isWorkspaceOwner&&studioAdmin(a)&&!scopedStaff(a)&&has(a,'project.read')&&workspaceAIStatus().available;
   let topic;
   if(generate){
    requireLocalOrigin(req);
    if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))throw fail('请使用 JSON 提交。',415);
    if(u.search)throw fail('请只提交页面主题。',400);
    const body=await bodyJSON(req,128);
    if(Object.keys(body).length!==1||!Object.hasOwn(body,'topic'))throw fail('请只提交页面主题。',400);
    topic=body.topic;
   }else{
    if([...u.searchParams.keys()].length!==1)throw fail('请只选择一个页面主题。',400);
    topic=u.searchParams.get('topic');
   }
   const connection=eligible(actor)&&isGuideTopic(topic)?await mobileAIConnection(actor,generate):'';
   const verify=async()=>{
    const current=await requestActor(req);
    if(current.id!==actor.id||!eligible(current)||workspaceConnectionId()!==connection)throw fail('账号或服务已变化。',403);
   };
   return send(res,await pageAssistant({topic,owner:actor.id,connection,generate,verify}));
  }
  if(p==='/api/mobile/weather'||p==='/api/mobile/brief'){
   if(!localActor(actor)||!['project.read','finance.read','sales.read'].some(key=>has(actor,key))||
      req.headers['sec-fetch-site']==='cross-site')throw fail('请从自己的工作台查看。',403);
   if(p.endsWith('/weather')){
    if(req.method!=='GET')throw fail('天气仅支持读取。',405);
    return send(res,await homeWeather(u.searchParams.get('city')));
   }
   if(!['GET','POST'].includes(req.method))throw fail('仅支持读取和生成。',405);
   const generate=req.method==='POST';
   const full=studioAdmin(actor)&&!scopedStaff(actor)&&has(actor,'project.read');
   const eligible=standalone&&full&&actor.isWorkspaceOwner&&workspaceAIStatus().available;
   if(generate){
    requireLocalOrigin(req);
    if(!eligible)throw fail('请由主账号连接豆包后生成简报。',403);
    if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))throw fail('请使用 JSON 提交。',415);
    if(u.search||Object.keys(await bodyJSON(req,64)).length)throw fail('请通过工作台生成今日简报。');
   }
   const connection=eligible?await mobileAIConnection(actor,generate):'';
   if(generate&&!connection)throw fail('请由主账号连接豆包后生成简报。',403);
   // Only the same admins as /calendar/state can read the private calendar.
   // Use its last local snapshot without syncing the hub or writing order metadata.
   let events=[],records=[];
   if(full){
    const {createCalendar}=await import('./calendar.mjs');
    calendar??=createCalendar({store,root,saveOps,opc,serial:exclusive,crm});
    events=(await calendar.state(actor,{sync:false})).events;
    records=store.snapshot().records;
   }else if(has(actor,'project.read')){
    records=projectWorkspaceData(store,actor).records;
   }
   const verify=async()=>{
    const current=await requestActor(req);
    if(current.id!==actor.id||!current.isWorkspaceOwner||!studioAdmin(current)||!has(current,'project.read')||
       scopedStaff(current)||workspaceConnectionId()!==connection)throw fail('当前账号或连接已变化。',403);
   };
   const brief=await homeBrief({owner:actor.id,events,records,connection,generate,verify});
   if(!full)delete brief.agenda;
   if(!full)brief.summary=records.length?'可以从已授权的项目查看今天的进度。':'今天也从手头的工作开始吧。';
   return send(res,brief);
  }
  if(p==='/api/mobile/overview'){
   if(req.method!=='GET')throw fail('经营概况仅支持读取。',405);
   if(!localActor(actor)||!has(actor,'finance.read'))throw fail('没有查看经营数据的权限。',403);
   const month=u.searchParams.get('month')||'';
   if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))throw fail('请选择有效的核算月份。');
   const snapshot=store.snapshot();
   const result=calculate(snapshot.records,month);
   const receivable=result.projects.filter(project=>project.ar>0).map(project=>({
    id:'ar-'+project.id,target:project.id,title:project.name,detail:'应收余额 ¥'+money(project.ar),kind:'receivable'
   }));
   const issues=result.issues.filter(issue=>['error','warn'].includes(issue.level)).map((issue,index)=>({
    id:'issue-'+index,title:issue.text,detail:'月结核对 · '+month,kind:'issue'
   }));
   return send(res,{month,metrics:{...monthlyFlow(snapshot.records,month),receivable:result.balance.receivable,revenue:result.pl.revenue,
    grossProfit:result.pl.grossProfit,bank:result.balance.bank},items:[...receivable,...issues,...taxTodoItems(taxTimeline(snapshot.records))]});
  }
  if(p==='/api/project-planner'||/^\/api\/(assistant|drive|website|opening|calendar|leads|updates)\//.test(p))return workspaceAPI(req,res,p,u,actor);
  if(p==='/api/opc/enroll'&&req.method==='POST'&&localActor(actor)&&!studioAdmin(actor)){
   requireLocalOrigin(req);
   if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))throw fail('请求需为 JSON',415);
   const input=await bodyJSON(req,2048);
   if(input?.action!=='support')throw fail('仅限本工作室的公司管理员',403);
   try{return send(res,await opc.handle({method:'POST',path:'/opc/enroll',body:{action:'support',platform:input.platform},actor}))}
   catch(e){return send(res,{error:opcProblem(e)},503)}
  }
  if(p.startsWith('/api/opc/')){
   if(!localActor(actor)||!actor.roles?.includes('admin')||!has(actor,'settings.manage')||!has(actor,'accounts.manage')||!has(actor,'finance.read')||!has(actor,'procurement.approve'))throw fail('仅限本工作室的公司管理员',403);
   if(!['GET','POST'].includes(req.method))throw fail('不支持此请求',405);
   if(p==='/api/opc/project-options'){
    if(req.method!=='GET'||!has(actor,'project.read')||!has(actor,'finance.write')||scopedStaff(actor))
      throw fail('需要项目查看和财务记账权限。',403);
    return send(res,store.snapshot().records.filter(r=>r.kind==='project')
      .map(({id,name,code,status})=>({id,name,code,status})));
   }
   if(p==='/api/opc/disclosure'){
    if(req.method!=='GET')throw fail('共享预览仅支持读取。',405);
    const projectId=u.searchParams.get('projectId');
    const {records}=store.snapshot();
    if(!projectId||!records.some(record=>record.kind==='project'&&record.id===projectId))throw fail('没有找到该项目。',404);
    const details=disclosureValues(records,projectId,detailsKeys);
    const fields=detailsKeys.filter(key=>Object.hasOwn(details,key)).map(key=>({
     key,label:textFields[key]||moneyFields[key],value:details[key],amount:Object.hasOwn(moneyFields,key)
    }));
    return send(res,{fields,month:details.month||''});
   }
   if(req.method==='POST'){
    requireLocalOrigin(req);
    if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))throw fail('请求需为 JSON',415);
   }
   const billing=p==='/api/opc/billing';
   if((billing||p==='/api/opc/enroll'||p==='/api/opc/providers'||p==='/api/opc/templates')&&
     (req.headers['sec-fetch-site']==='cross-site'||u.search))throw fail('请从原工作台操作。',403);
   const joint=p==='/api/opc/finance';
   if(joint&&(!has(actor,'finance.write')||!has(actor,'project.read')))throw fail('需项目查看和财务记账权限。',403);
   const body=req.method==='GET'?{}:await bodyJSON(req,billing?16384:joint?6*1024*1024:p.endsWith('/enroll')?2300000:p.endsWith('/profile')?1048576:65536);
   try{
    if(billing){
      if(req.method!=='POST')throw fail('需要 POST 请求。',405);
      if(!accounts.isWorkspaceOwner(actor.id))throw fail('仅限工作室主账号查看服务点和订单。',403);
      const result=await opc.handle({method:'POST',path:'/opc/billing',body,actor});
      const current=await requestActor(req);
      if(current.id!==actor.id||!current.isWorkspaceOwner||!studioAdmin(current)||scopedStaff(current))
        throw fail('账号已变化，请重新登录。',403);
      return send(res,result);
    }
    if(p==='/api/opc/pitches'){
      if(req.method!=='POST')throw fail('需要 POST 请求。',405);
      const validate=current=>{
        if(!studioAdmin(current)||current.id!==actor.id||scopedStaff(current)||!has(current,'sales.read')||
          !has(current,'sales.approve')||!has(current,'project.read')||!has(current,'finance.write'))
          throw fail('需要本工作室管理员、商务审批及财务写入权限。',403);
      };
      validate(actor);
      const result=await opc.handle({method:'POST',path:'/opc/pitches',body,actor});
      validate(await requestActor(req));
      if(!['list','detail','sources'].includes(body.kind))autoBackup();
      return send(res,result);
    }
    if(p==='/api/opc/templates'){
      if(req.method!=='POST')throw fail('需要 POST 请求。',405);
      const verify=current=>{
        if(current.id!==actor.id||!studioAdmin(current)||scopedStaff(current)||!has(current,'finance.write'))
          throw fail('请由有财务写入权限的工作室管理员同步模板。',403);
      };
      verify(actor);
      return send(res,await syncContractTemplates({opc,store,exclusive,saveOps,authorize:async()=>verify(await requestActor(req))}));
    }
    if(p==='/api/opc/assessment'){
      if(req.method!=='POST')throw fail('需要 POST 请求。',405);
      if(!assessments)throw fail('请在独立工作台使用项目评估。',403);
      if(['read','start'].includes(body?.action)&&canAssess(actor))await discoverServices(actor);
      return send(res,assessments.handle(actor,body));
    }
    if(['/api/opc/providers','/api/opc/company','/api/opc/budget'].includes(p)){
      if(req.method!=='POST')throw fail('需要 POST 请求。',405);
      if(p==='/api/opc/providers'){
        if(!accounts.isWorkspaceOwner(actor.id))throw fail('仅限工作室主账号管理服务连接。',403);
        return send(res,await services.manage(body,actor.id));
      }
      if(p==='/api/opc/company'){
        if(!accounts.isWorkspaceOwner(actor.id))throw fail('仅限工作室主账号使用企业查询。',403);
        if(body?.action==='generate'&&!standalone)throw fail('请在独立工作台连接豆包助手后生成报告。',403);
        if(body?.action==='generate'||(body?.action===undefined&&body?.confirmed===true))await discoverServices(actor);
        const verify=async()=>{
         const current=await requestActor(req);
         if(current.id!==actor.id||!current.isWorkspaceOwner||!studioAdmin(current)||scopedStaff(current))
          throw fail('账号已变化，请重新登录。',403);
        };
        return send(res,await services.company(body,actor.id,verify));
      }
      if(!has(actor,'project.read')||!has(actor,'sales.read'))throw fail('查看和修改项目预算需要项目及商务读取权限。',403);
      if(!['read','save'].includes(body?.action)&&(!standalone||!accounts.isWorkspaceOwner(actor.id)))throw fail('请使用独立工作台主账号分析预算。',403);
      if([undefined,'analyze'].includes(body?.action)&&body?.confirmed===true)await discoverServices(actor);
      return send(res,await services.budget(body));
    }
    return send(res,await opc.handle({method:req.method,path:p.slice(4),body,actor}));
   }
   catch(e){const status=e.status>=400&&e.status<=599?e.status:503;return send(res,{error:opcProblem(e)},status)}
  }
  if(localActor(actor)){
   if(!['GET','HEAD','OPTIONS'].includes(req.method))requireLocalOrigin(req);
   requireLocalPath(actor,req.method,p,u.searchParams.get('kind'));
   if(p==='/api/info'&&req.method==='GET'&&!has(actor,'finance.read'))return send(res,{version:VERSION,cloud:true,
    data:'柏策work',role:actor.role,actor:actor.id,identity:publicActor(actor),localAccount:true});
   if(p==='/api/data'&&req.method==='GET'&&!has(actor,'finance.read')){
    if(u.searchParams.has('audit'))throw fail('当前账户没有财务审计权限。',403);
    return send(res,projectWorkspaceData(store,actor,u.searchParams.get('cursor')||''));
   }
  }
  if(p==='/api/backup'&&req.method==='GET')return await ledgerExports.legacy(actor,res);
  if(p==='/api/backup/export'&&req.method==='POST'){
   if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))throw fail('请使用 JSON 提交。',415);
   await bodyJSON(req,1024);
   return send(res,ledgerExports.start(actor),202);
  }
  if(p==='/api/backup/export'&&req.method==='GET')return send(res,ledgerExports.status(actor));
  if(p==='/api/backup/download'&&req.method==='GET')return ledgerExports.download(actor,res,u.searchParams.get('id'));
  if(p==='/api/accounts'){
   const accountActor=localActor(actor)?actor:{...actor,source:'bootstrap'};
   return handleAgency(req,res,accountActor,accounts);
  }
  if(p==='/api/crm')return handleAgency(req,res,actor,crm,'crm');
  if(p==='/api/crm/operations')return handleAgency(req,res,actor,operations,'operations');
  if(p==='/api/crm/portal')return handleAgency(req,res,actor,{
   read:current=>agencyPortal.read(current,u.searchParams.get('kind')),
   command:(current,input)=>agencyPortal.command(current,input),
  },'portal');
  if(p==='/api/crm/export')return handleBusinessExport(req,res,actor);
  if(p==='/api/business'&&req.method==='GET'){
   const snapshot=store.snapshot();
   return send(res,{revision:store.revision(),...businessResponse(businessCases(snapshot.records),u.searchParams)});
  }
  if(p==='/api/projects/position'&&req.method==='GET'){
   const projectId=u.searchParams.get('id');
   const records=store.snapshot().records;
   const asOf=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
   const position=projectPosition(records,projectId,asOf);
   if(!position)throw fail('项目不存在',404);
   const {addons,...amounts}=projectContractAmounts(records,asOf).get(projectId);
   position.contractAmounts={...amounts,addons:[...addons].map(([id,detail])=>({id,...detail}))};
   const network=studioAdmin(actor)?opc.cachedBudget(projectId):null;
   const addition=(network?.committed||0)+(network?.extras||0);
   return send(res,addition?{...position,budget:position.budget+addition,available:position.available+addition,networkBudgetCents:addition,budgetLabel:position.budgetLabel+'（含委托）'}:position);
  }
  if(p==='/api/reimbursements/external'&&req.method==='GET')return send(res,u.searchParams.has('id')?externalReimbursements.detail(u.searchParams.get('id'),actor):externalReimbursements.list(actor));
  if(p==='/api/reimbursements/external/file'&&req.method==='GET'){
   const voucher=externalReimbursements.file(u.searchParams.get('id'),u.searchParams.get('fileId'),actor);
   return send(res,Buffer.from(voucher.bytes),200,{'content-type':voucher.mime,'content-disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(voucher.name),
    'content-security-policy':"sandbox; default-src 'none'"});
  }
  if(p==='/api/reimbursements/external'&&req.method==='POST'){
   if(actor.role!=='admin')throw fail('请使用管理账号处理外部报销。',403);
   const input=await bodyJSON(req);
   return exclusive(async()=>{
    switch(input.action){
     case 'create':return send(res,externalReimbursements.create(input,actor));
     case 'revoke':return send(res,externalReimbursements.revoke(input.id,actor));
     case 'discard':return send(res,externalReimbursements.discard(input.id,actor));
     case 'adopt':return send(res,await externalReimbursements.adopt(input,actor));
     default:throw fail('外部报销操作无效。');
    }
   });
  }
  if(p==='/api/reimbursements'&&req.method==='GET')return send(res,reimbursements.detail(u.searchParams.get('id'),actor));
  if(p==='/api/reimbursements/bank-account'&&req.method==='POST'){
   if(actor.role!=='admin')throw fail('请使用管理账号查看收款账户。',403);
   const {intakeId,billId}=await bodyJSON(req);
   if(typeof intakeId==='string'&&billId===undefined)return send(res,externalReimbursements.bankAccount(intakeId,actor));
   if(typeof billId==='string'&&intakeId===undefined)return send(res,reimbursements.bankAccount(billId,actor));
   throw fail('请从对应报销单查看收款账户。');
  }
  if(p==='/api/reimbursements/export'&&req.method==='GET')return send(res,reimbursements.exportCsv(u.searchParams.get('id')));
  if(p==='/api/reimbursements/command'&&req.method==='POST'){
   const input=await bodyJSON(req);
   return exclusive(async()=>send(res,await reimbursements.command(input,actor)));
  }
  const legacyMatch=p.match(/^\/api\/files\/([a-f0-9-]{36})\/recognize$/);
  if(recognitionRequests.has(req.method+' '+p)||(legacyMatch&&req.method==='POST'))await discoverServices(actor);
  if(p==='/api/contacts/recognize'&&req.method==='POST')return send(res,standalone?await workspaceContacts(await bodyJSON(req)):await recognizeContact(await bodyJSON(req),req.headers,actor.id));
  const thumbMatch=p.match(/^\/api\/files\/([a-f0-9-]{36})\/thumbnail$/);
  if(thumbMatch&&req.method==='GET')return send(res,await attachmentThumbnail(store,thumbMatch[1]));
  const pageMatch=p.match(/^\/api\/files\/([a-f0-9-]{36})\/pages\/(\d{1,8})$/);
  if(pageMatch && req.method==='GET') return send(res,await previewPdfPage(store,pageMatch[1],Number(pageMatch[2])));
  const originalMatch=p.match(/^\/api\/files\/([a-f0-9-]{36})$/);
  if(originalMatch && req.method==='GET') return streamOriginal(res,originalMatch[1]);
  const infoMatch=p.match(/^\/api\/files\/([a-f0-9-]{36})\/info$/);
  if(infoMatch&&req.method==='GET')return send(res,await attachmentInfo(store,infoMatch[1]));
  // Recognition reads originals and returns suggestions; it never holds the write queue.
  if(p==='/api/projects/status'&&req.method==='GET')return send(res,await projects.status(req.headers));
  if(p==='/api/projects/jobs'&&req.method==='GET')return send(res,{jobs:projects.listJobs(u.searchParams.get('projectId'),actor.id)});
  if(p==='/api/projects/jobs'&&req.method==='POST'){
   if((req.headers['content-type']||'').startsWith('multipart/form-data')){
    const projectId=u.searchParams.get('projectId'),documentType=u.searchParams.get('documentType'),scheduleYear=u.searchParams.get('scheduleYear');
    projects.checkImportTarget(projectId,documentType);
    const form=await multipart(req),file=form.get('file');
    const mime=file instanceof File?projectFileTypes[path.extname(file.name).toLowerCase()]:'';
    if(!mime||!file.size)throw fail('请选择有内容的Word、PDF、XLSX或图片');
    if(file.type!==mime)form.set('file',new File([file],file.name,{type:mime}));
    return exclusive(async()=>{
     const uploaded=await filesRoute.POST(new Request('http://filmledger.local/api/files',{method:'POST',headers:{'oai-authenticated-user-id':OWNER},body:form}));
     if(!uploaded.ok)return sendResponse(res,uploaded);
     const attachment=await uploaded.json();autoBackup();
     const job=projects.startJob({projectId,documentType,fileId:attachment.id,scheduleYear},actor.id);
     return send(res,{job,file:attachment},202);
    });
   }
   return send(res,{job:projects.startJob(await bodyJSON(req),actor.id)},202);
  }
  if(p==='/api/projects/retry'&&req.method==='POST'){
   const body=await bodyJSON(req);return send(res,{job:projects.retryJob(body.jobId,actor.id)},202);
  }
  if(p==='/api/contracts/signature-jobs'&&req.method==='GET'){
   return send(res,{jobs:projects.signatureJobs(u.searchParams.get('contractId'),actor.id)});
  }
  if(p==='/api/contracts/signature-check'&&req.method==='POST'){
   const body=await bodyJSON(req);
   return send(res,{job:projects.startSignature(body.contractId,body.eventId,actor.id)},202);
  }
  if(p==='/api/projects/recognize'&&req.method==='POST')return send(res,await projects.recognize(await bodyJSON(req),{headers:req.headers,actor:actor.id}));
  if(p==='/api/receipts/status'&&req.method==='GET')return send(res,await receipts.status(req.headers));
  if(p==='/api/receipts/recognize'&&req.method==='POST')return send(res,await receipts.recognize(await bodyJSON(req),{headers:req.headers,actor:actor.id}));
  if(legacyMatch&&req.method==='POST'){const input=await bodyJSON(req);return send(res,legacyReceipt(await receipts.recognize({fileId:legacyMatch[1],kind:'entry',entryType:input.entryType,recordId:input.recordId},{headers:req.headers,actor:actor.id})));}
  return exclusive(async()=>{
   if(p==='/api/projects/overview'&&req.method==='GET'){
    checkProjectScope(actor,u.searchParams.get('projectId'));
    const data=projects.overview(u.searchParams.get('projectId'),{compact:u.searchParams.get('compact')==='1'});
    return send(res,localActor(actor)&&!has(actor,'finance.read')?projectProductionView(data,store,actor):data);
   }
   if(p==='/api/projects/document'&&req.method==='GET')return send(res,projects.document(u.searchParams.get('projectId'),u.searchParams.get('documentId')));
   if(p==='/api/projects/preview'&&req.method==='GET')return send(res,projects.preview(u.searchParams.get('importId'),actor.id,{compact:u.searchParams.get('compact')==='1'}));
   if(p==='/api/projects/confirm'&&req.method==='POST')return send(res,await projects.confirmImport(await bodyJSON(req),{actor:actor.id}));
   if(p==='/api/projects/command'&&req.method==='POST'){
    let body=await bodyJSON(req);
    if(scopedStaff(actor)){
     checkProjectScope(actor,body?.projectId);
     body=staffCommand(actor,body,projects.overview(body.projectId,{compact:true}));
    }else if(localActor(actor)&&!(has(actor,'finance.write')&&has(actor,'finance.read')))requireLocalCommand(actor,'project',body);
    const output=await projects.command(body,{actor:actor.id});
    return send(res,localActor(actor)&&!has(actor,'finance.read')?projectProductionView(output,store,actor):output);
   }
   if(p==='/api/mobile'&&req.method==='GET')return send(res,{version:VERSION,taxReminders:true,projectLifecycle:true,projectRecognitionJobs:true,signatureVerification:true,projectDocumentDeletion:true,projectRecognitionProvider:'doubao',nativeContracts:true,sharedProjectIdentifiers:true,projectReimbursements:true,projectAddons:true,contactRecognition:true,attachmentPreview:true,originalFileStreaming:true,templateTextEditing:true,contactEmail:true,defaults:{...DEFAULTS,id:'settings',kind:'settings'}});
   if(p==='/api/info'&&req.method==='GET')return send(res,{version:VERSION,cloud:!installedLocal,data:installedLocal?'本机正式账套':'云端正式账套',records:store.snapshot().records.length,revision:store.revision(),lastBackupError:backupError,role:actor.role,actor:actor.id,receiptRecognition:true,...(localActor(actor)?{identity:publicActor(actor),localAccount:true}:{})});
   if(p==='/api/data'&&['GET','POST'].includes(req.method)){
    const body=req.method==='POST'?await bodyJSON(req):undefined;
    if(body){
     if(Array.isArray(body.ops)&&body.ops.some(o=>o?.record?.kind==='opening'||o?.id==='opening'||o?.record?.id==='opening')){
      if(!studioAdmin(actor)||!has(actor,'finance.write'))throw fail('仅限有财务写入权限的工作室管理员操作期初。',403);
      requireLocalOrigin(req);
     }
     inspectLedgerWrite(actor,body);
    }
    const created=[];
    if(assessments&&body?.importing!==true&&Array.isArray(body?.ops)&&body.ops.length<=100&&actor.isWorkspaceOwner){
     for(const {action,record} of body.ops.filter(Boolean)){
      if(action==='save'&&record?.kind==='project'&&typeof record.id==='string'&&
        !store.sqlite.prepare('SELECT 1 FROM ledger_records WHERE owner=? AND id=?').get(OWNER,record.id))created.push(record.id);
     }
    }
    const response=await dataRoute[req.method](request(p+u.search,req.method,body));
    if(response.ok&&req.method==='POST'){
     autoBackup();updateSharedPlan(body?.ops);
     for(const id of created)assessments.afterSave(actor,id,'created');
    }
    return sendResponse(res,response);
   }
   if(p==='/api/files'&&req.method==='POST'){const f=await multipart(req);const response=await filesRoute.POST(new Request('http://filmledger.local/api/files',{method:'POST',headers:{'oai-authenticated-user-id':OWNER},body:f}));if(response.ok)autoBackup();return sendResponse(res,response)}
   if(p==='/api/rules'){
    if(req.method==='GET')return send(res,{rules:readRules(),snapshot:reminderSnapshot(store.snapshot().records,readRules())});
    if(req.method==='POST'){const b=await bodyJSON(req),r=validateRules(b);const old=store.snapshot().records.find(x=>x.kind==='settings')||{...DEFAULTS,id:'settings',kind:'settings'};await saveRecord({...old,reminderRules:r});return send(res,{ok:true,rules:r})}
   }
   if(p==='/api/backup/preview'&&req.method==='POST'){
    const form=await multipart(req,256*1024*1024),file=form.get('file');if(!(file instanceof File)||!file.name.endsWith('.flbackup'))throw fail('请选择含附件的.flbackup完整备份');
    const directory=fs.mkdtempSync(path.join(root,'preview-')),dest=path.join(directory,'upload.flbackup');
    try{fs.writeFileSync(dest,Buffer.from(await file.arrayBuffer()),{mode:0o600});const i=inspectBackup(dest);i.zip.close();const id=crypto.randomUUID();previews.set(id,{directory,file:dest,revision:store.revision(),actor:actor.id,expires:Date.now()+600000});return send(res,{confirmation:id,records:i.records,files:i.files,date:i.date,currentRecords:store.snapshot().records.length,expiresSeconds:600})}catch(e){fs.rmSync(directory,{recursive:true,force:true});throw e}
   }
   if(p==='/api/backup/restore'&&req.method==='POST'){
    if(maintenance?.busy()||serverMove?.locked()||filmledgerImport?.busy()||change?.busy())throw fail('请等备份或迁移结束再恢复账套。',409);
    const b=await bodyJSON(req),i=previews.get(b.confirmation);if(!i||i.expires<Date.now()||i.actor!==actor.id)throw fail('预览已过期，请重新上传',409);if(store.revision()!==i.revision)throw fail('账套在预览后有更新，请重新预览',409);
    const action=installedLocal?'替换本机账套':'替换云端账套';
    if(store.snapshot().records.length&&b.replace!==action)throw fail('已有数据，请输入“'+action+'”确认替换',409);
    const before=path.join(root,'auto-backups','before-restore-'+Date.now()+'.flbackup');makeBackup(store,before,{reason:'before-cloud-restore'});
    const r=restoreBackup(store,i.file);externalReimbursements.invalidateOutstanding();previews.delete(b.confirmation);fs.rmSync(i.directory,{recursive:true,force:true});autoBackup();return send(res,{ok:true,...r});
   }
   if(p.startsWith('/api/contracts/')&&req.method==='POST'){
    const name='contracts:'+p.slice('/api/contracts/'.length);if(!handlers.has(name))throw fail('接口不存在',404);
    let arg,directory,native=false;context={headers:req.headers};
    try{if((req.headers['content-type']||'').startsWith('multipart/form-data')){
      const f=(await multipart(req)).get('file');if(!(f instanceof File)||f.size>24*1024*1024)throw fail('文件不超过24MB');const allowed={'contracts:upload-template':['.docx'],'contracts:signed':['.pdf','.docx','.jpg','.jpeg','.png'],'contracts:ai-import':['.json','.zip']}[name];if(!allowed||!allowed.includes(path.extname(f.name).toLowerCase()))throw fail('上传文件类型不支持');directory=fs.mkdtempSync(path.join(root,'upload-'));const n=path.basename(f.name).replace(/[^\p{L}\p{N}._-]/gu,'_').slice(0,160)||'file.docx';context.file=path.join(directory,n);fs.writeFileSync(context.file,Buffer.from(await f.arrayBuffer()),{mode:0o600});arg=u.searchParams.get('id')||undefined;
     }else{const b=await bodyJSON(req);arg=b.arg;native=b.native===true}
     const r=await handlers.get(name)(arg);
     if(name==='contracts:analyze'&&r)tagAnalysis(analyzed,actor,arg?.fileId,'contract',r);
     if(standalone&&!workspaceAIStatus().configured&&name==='contracts:signed'&&r?.eventId)r.signatureMessage='原件已归档，需要签章核验时请在公司与设置连接豆包助手。';
     if((!standalone||workspaceAIStatus().configured)&&name==='contracts:signed'&&r?.eventId){
      try{r.signatureJob=projects.startSignature(arg,r.eventId,actor.id);}
      catch(error){r.signatureMessage=error?.status===429?'签章核验队列暂满，可在合同历史提交核验。':'原件已归档，可在合同历史重新提交核验。';}
     }
     if(native&&name==='contracts:generate'&&r?.download){const{name:filename}=r.download;return send(res,{...r,download:{name:filename}});}return send(res,r);
    }finally{context={};if(directory)fs.rmSync(directory,{recursive:true,force:true})}
   }
   throw fail('接口不存在',404);
  });
 }
 if(req.method!=='GET')throw fail('Method not allowed',405);
 const assets=new Map([['/access/','access.html'],['/access/access.js','access.js'],['/access/access.css','access.css'],['/','index.html'],['/index.html','index.html'],['/app.js','app.js'],['/style.css','style.css'],['/bridge.js','bridge.js'],['/panel.js','panel.js'],['/panel.css','panel.css'],['/manifest.webmanifest','manifest.webmanifest'],['/sw.js','sw.js'],['/icon.png','icon.png'],['/collaboration/','collaboration/index.html'],['/collaboration/index.html','collaboration/index.html'],['/collaboration/app.js','collaboration/app.js'],['/collaboration/style.css','collaboration/style.css'],['/portal/','portal/index.html'],['/portal/index.html','portal/index.html'],['/portal/portal.js','portal/portal.js'],['/portal/portal.css','portal/portal.css']]);
 const n=assets.get(p);if(!n)throw fail('Not found',404);
 const file=path.join(source,'public',n),types={html:'text/html; charset=utf-8',js:'application/javascript; charset=utf-8',css:'text/css; charset=utf-8',png:'image/png',webmanifest:'application/manifest+json'};
 const collaboration=n.startsWith('collaboration/')||n.startsWith('portal/');
 let output=fs.readFileSync(file);
 if(installedLocal&&['app.js','bridge.js','access.html','index.html','access.js'].includes(n)){
  let text=output.toString('utf8');
  const escaped=s=>s.replace(/[^\u0000-\u007f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).toUpperCase().padStart(4,'0'));
  const changes=[['正式账务和附件保存在云端','正式账务和附件保存在本机'],['账务与附件保存在云端','账务与附件保存在本机'],['云端数据与完整备份','本机数据与完整备份'],['云端账套','本机账套'],['云端已有','本机已有'],['云端操作未完成','本机操作未完成'],['片场账本_云端完整备份_','柏策_本机账套备份_'],['云端正式账套','本机正式账套'],['云端加密保存','本机加密保存'],['正式数据由云端数据库管理，手机与电脑共用同一账套。','此账套保存在这台电脑上。请定期备份项目、附件和凭据。'],['服务器在账务变更后自动备份','本机在账务变更后自动备份'],['独立工作台</span>','本地版 · 数据保存在本机</span>'],['客户、项目、协作与账务，都在自己的工作室。','客户、项目与账务保存在当前电脑。请定期备份。'],['工作室 · 登录','本地工作台 · 登录']];
  for(const [a,b] of changes)text=text.replaceAll(a,b).replaceAll(escaped(a),escaped(b));
  output=Buffer.from(text);
 }
 send(res,output,200,{'Content-Type':types[n.split('.').at(-1)]||'application/octet-stream','Content-Security-Policy':collaboration?collaborationCSP:"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",...(collaboration?collaborationHeaders:{}),...(n==='sw.js'?{'Service-Worker-Allowed':'/ledger/'}:{})});
}
async function dispatch(req,res){
 // Include reads that can trigger synchronization or background jobs.
 const count=!/^\/(?:ledger\/)?(?:health|api\/maintenance|auth\/me)$/.test(req.url)||req.method!=='GET';
 if(count)inFlight++;
 try{return await route(req,res)}
 finally{if(count)inFlight--}
}
export const server=http.createServer((req,res)=>workspaceRequest(()=>dispatch(req,res)).catch(e=>{
 if(e?.arkSafe||e?.receiptSafe===true)return send(res,{error:e.message},e.status||502);
 if(res.headersSent)return res.destroy();
 if(req.baiceworkLocal&&(!e.status||e.status>=500))return send(res,{error:'柏策work暂未完成此操作，请稍后重试。'},e.status||500);
 return send(res,{error:e.status?e.message:'操作未完成：'+String(e.message||'服务器错误').slice(0,180)},e.status||400);
}));
server.requestTimeout=600000;server.headersTimeout=15000;
if(workspaceSwapEnabled)parentPort.on('message',message=>{
 if(message?.type!=='workspace-swap-ready')return;
 swapPending=false;swapResult=message.workspaceSwap;
 if(!hold.active())projects.resumeJobs();
});
const timer=setInterval(()=>{if(hold?.active()||swapPending)return;cleanPreviews();exclusive(()=>{externalReimbursements.cleanup();dailyBackup(store,root);backupError='' }).catch(()=>{backupError='自动备份未完成'})},3600000);timer.unref();
server.listen(Number(process.env.LEDGER_PORT||8787),process.env.LEDGER_HOST||'127.0.0.1',()=>{if(!swapPending&&!hold?.active())projects.resumeJobs();console.log('Filmledger cloud v'+VERSION+' ready port='+server.address().port);});
export async function shutdownForUpdate(){
 if(stopping)return;
 stopping=true;serverMove?.shutdown();driveNaming?.shutdown();assistantTasks.shutdown();projects.stopJobs();clearInterval(timer);clearTimeout(backupTimer);clearTimeout(publishTimer);
 await new Promise(resolve=>server.close(resolve));await queue;
 filmledgerImport?.shutdown();change?.shutdown();
 await Promise.all([maintenance?.shutdown(),ledgerExports.shutdown()]);clearTimeout(backupTimer);clearTimeout(publishTimer);backup();store.close();
}
async function stop(){if(stopping)return;await shutdownForUpdate();process.exit(0)}
process.on('SIGTERM',stop);process.on('SIGINT',stop);
