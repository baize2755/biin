import fs from 'node:fs';import crypto from 'node:crypto';
import {COMPANY} from '../lib/contracts.mjs';
import {projectContractAmounts} from '../lib/project-addons.mjs';
import {OWNER} from '../desktop/store.mjs';import {VERSION,calculate,recordDates} from '../lib/ledger.mjs';
import {LIFECYCLE_KINDS,PRESETS,PHASES,ANCHORS,emptyPlan,normalizeExtraction,reconcileDocument,mergeTimeline,resolveNode,anchorsFor,validDate,moneyCents,validateLifecycle,extractionInput} from '../lib/project-lifecycle.mjs';
import {prepareProjectDocument} from './project-documents.mjs';
import {recognizeProjectDocument} from './project-recognition.mjs';
import {createProjectJobs} from './project-jobs.mjs';
import {tagAnalysis} from './analysis-tags.mjs';
const documentLabels={timeline:'制片排期',quote:'客户报价单',cost:'供应商成本表',terms:'合同付款条款'};
const documentTitle=(project,type)=>(String(project.name||'项目').slice(0,200)+' · '+documentLabels[type]);
const visibleDocument=(plan,documentId)=>!(plan.removedDocumentIds||[]).includes(documentId);
const displayDocument=(doc,project,compact=false)=>({...doc,title:documentTitle(project,doc.documentType),
 payload:compact?undefined:{...doc.payload,title:documentTitle(project,doc.documentType)},itemCount:doc.payload?.items?.length});
const partyKey=value=>String(value||'').normalize('NFKC').replace(/[^\p{L}\p{N}]/gu,'').toLowerCase();
const fail=(m,s=400)=>Object.assign(Error(m),{status:s}),copy=x=>JSON.parse(JSON.stringify(x));
export function financeSnapshot(project,plan,records,network=null){
 const contractAmounts=projectContractAmounts(records).get(project.id);
 const networkBudgetCents=(network?.committed||0)+(network?.extras||0);
 const dates=records.flatMap(recordDates).filter(validDate).sort(),month=(dates.at(-1)||new Date().toISOString().slice(0,10)).slice(0,7),calc=calculate(records,month),source=new Map();
 for(const j of calc.journals.filter(j=>j.projectId===project.id&&!j.source.startsWith('cost-'))){const cost=j.lines.filter(l=>l.account==='1405').reduce((s,l)=>s+l.amount,0);if(cost)source.set(j.source,(source.get(j.source)||0)+cost);}
 const costs=[...source].map(([entryId,amountCents])=>({entryId,amountCents,record:records.find(r=>r.id===entryId)||{}}));const actualCents=costs.reduce((s,x)=>s+x.amountCents,0),allocatedCents=(plan.allocations||[]).reduce((s,x)=>s+x.amountCents,0),lines=plan.budget?.lines||[];
 const commitments=(plan.commitments||[]).map(c=>{const matchedCents=(plan.allocations||[]).filter(a=>a.commitmentId===c.id).reduce((s,a)=>s+a.amountCents,0);return {...c,matchedCents,remainingCents:c.status==='approved'?Math.max(0,c.amountCents-matchedCents):0};});
 const committedCents=commitments.reduce((s,c)=>s+c.remainingCents,0),etcCents=plan.budget?.etcCents||0,baseBudgetCents=lines.length?lines.reduce((s,l)=>s+l.amountCents,0):moneyCents(project.budget||0),budgetCents=baseBudgetCents+networkBudgetCents,forecastCents=actualCents+committedCents+etcCents;
 return {basis:'book_cost',asOfMonth:month,baseBudgetCents,networkBudgetCents,budgetSource:lines.length?'approved_plan':'project_reference',budgetCents,actualCents,allocatedCents,unallocatedCents:actualCents-allocatedCents,committedCents,etcCents,forecastCents,varianceCents:budgetCents-forecastCents,utilization:budgetCents?forecastCents/budgetCents:null,quoteGrossCents:contractAmounts?.totalCents??moneyCents(project.contract||0),provisionalAddonCents:contractAmounts?.provisionalCents??0,costs,commitments,lines:lines.map(l=>({...l,actualCents:(plan.allocations||[]).filter(a=>a.lineId===l.id).reduce((s,a)=>s+a.amountCents,0),remainingCommittedCents:commitments.filter(c=>c.lineId===l.id).reduce((s,c)=>s+c.remainingCents,0)})),note:'报价/合同为含税参考，费控统一为账务成本口径。预付款不计实际成本；未归集实际成本可能与承诺预测重叠，请先匹配。'};
}
export function createProjectService({store,provider,saveOps,getNetworkBudget=()=>null,render=prepareProjectDocument,now=Date.now,serial=fn=>fn(),analyzed}){
 const previews=new Map(),pending=new Map(),cache=new Map();let busy=false;
 const rows=()=>store.snapshot().records;
 function context(projectId){const records=rows(),project=records.find(r=>r.kind==='project'&&r.id===projectId);if(!project)throw fail('请先保存项目基本资料，再导入全周期资料',404);const plan=copy(records.find(r=>r.kind==='projectPlan'&&r.projectId===projectId)||emptyPlan(projectId));return {records,project,plan};}
 function clean(){for(const map of [previews,cache])for(const [id,item]of map)if(item.expires<now())map.delete(id);}
 function overview(projectId,{compact=false}={}){const {records,project,plan}=context(projectId),documents=records.filter(r=>r.kind==='projectDocument'&&r.projectId===projectId&&visibleDocument(plan,r.id));return {ok:true,version:VERSION,revision:store.revision(),project,plan,anchors:anchorsFor(plan,records),nodes:plan.nodes.map(n=>resolveNode(n,plan,records)),documents:documents.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).map(doc=>displayDocument(doc,project,compact)),finance:financeSnapshot(project,plan,records,getNetworkBudget(projectId)),contractFiles:records.filter(r=>(r.kind==='contractEvent'&&['signed','version'].includes(r.eventType)||r.kind==='contract')&&records.some(c=>c.kind==='contract'&&c.projectId===projectId&&c.id===(r.contractId||r.id))).flatMap(r=>(r.attachments||[]).map(f=>({...f,contractId:r.contractId||r.id}))),presets:PRESETS,phases:PHASES,anchorTypes:ANCHORS,contacts:records.filter(r=>r.kind==='contact').map(r=>({id:r.id,name:r.name,role:r.role})),contracts:records.filter(r=>r.kind==='contract'&&r.projectId===projectId).map(r=>({id:r.id,name:r.name,amount:r.amount,role:r.role,status:r.status,depositRate:r.depositRate})),entries:records.filter(r=>r.kind==='entry'&&r.projectId===projectId)};}
 function document(projectId, documentId) {
  const {records,project,plan} = context(projectId);
  const value = records.find(row => row.kind === 'projectDocument' && row.projectId === projectId && row.id === documentId);
  if (!value || !visibleDocument(plan,documentId)) throw fail('找不到该资料版本', 404);
  return displayDocument(value,project);
 }

 function checkImportTarget(projectId, type) {
  context(projectId);
  if (!['timeline','quote','cost','terms'].includes(type)) throw fail('请选择有效的项目资料类型');
 }

 function readSource(projectId, fileId, type) {
  if(type==='signature')context(projectId);else checkImportTarget(projectId,type);
  if (typeof fileId !== 'string' || !/^[a-f0-9-]{36}$/.test(fileId)) {
   throw fail('请选择有效的项目资料类型和附件');
  }
  const file = store.sqlite.prepare('SELECT * FROM ledger_uploads WHERE owner=? AND id=?').get(OWNER, fileId);
  if (!file) throw fail('附件不存在，请先上传', 404);
  let bytes;
  try { bytes = fs.readFileSync(store.filePath(file.object_key)); }
  catch { throw fail('附件原件不可读取，请重新上传', 404); }
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  return {bytes, sha256, file:{id:file.id,name:file.name,mime:file.mime,size:file.size,at:file.at}};
 }

 async function configuredProvider(headers, worker = false) {
  const config = await provider.status(headers, worker);
  if (!config.configured || config.required_provider !== 'doubao') {
   throw fail(config.reason || '请在公司与设置连接豆包后继续识别', 409);
  }
  return config;
 }

 function scheduleYear(value) {
  if (value==='' || value==null) return null;
  if (!/^20\d{2}$/.test(String(value))) throw fail('排期年份请填写2000—2099之间的四位年份');
  return Number(value);
 }

 function contractTarget(contractId) {
  const contract=rows().find(row=>row.kind==='contract'&&row.id===contractId);
  if (!contract) throw fail('找不到要核验的合同',404);
  return contract;
 }

 function startSignature(contractId,eventId,actor) {
  const contract=contractTarget(contractId);
  const event=rows().find(row=>row.kind==='contractEvent'&&row.eventType==='signed'&&
   row.contractId===contractId&&row.id===eventId);
  if (!event?.attachments?.[0]?.id) throw fail('找不到该合同的签署原件',404);
  const {file,sha256}=readSource(contract.projectId,event.attachments[0].id,'signature');
  if (event.outputHash!==sha256) throw fail('原件校验不一致，请重新上传',409);
  return jobs.enqueue({actor,projectId:contract.projectId,file,sha256,type:'signature',
   input:{contractId,eventId,status:contract.status}});
 }

 async function applySignature(row,input,result) {
  return serial(async()=>{
   const records=rows();
   const contract=records.find(item=>item.kind==='contract'&&item.id===input.contractId);
   const latest=records.filter(item=>item.kind==='contractEvent'&&item.eventType==='signed'&&item.contractId===input.contractId)
    .sort((a,b)=>String(b.attachments?.[0]?.at||b.date).localeCompare(String(a.attachments?.[0]?.at||a.date)))[0];
   const owner=records.find(item=>item.kind==='settings')?.name||COMPANY.name;
   const counterparty=records.find(item=>item.kind==='contact'&&item.id===contract?.contactId)?.name;
   const expected=contract?.role==='甲方'?{'甲方':owner,'乙方':counterparty}:{'甲方':counterparty,'乙方':owner};
   const matched=['甲方','乙方'].filter(party=>partyKey(expected[party])&&
    result.signature.marks.some(mark=>mark.party===party&&partyKey(mark.partyName)===partyKey(expected[party])));
   const fullPage=/\.(pdf|jpe?g|png)$/i.test(row.filename);
   const verified=!!contract&&contract.projectId===row.project_id&&matched.length===2&&
    partyKey(owner)!==partyKey(counterparty)&&fullPage;
   let statusUpdated=false;
   if (verified && latest?.id===input.eventId && latest.outputHash===row.sha256 &&
       ['草稿','待签署'].includes(contract.status) && contract.status===input.status &&
       !(Date.parse(contract.statusChangedAt)>row.created_at)) {
    const next={...contract,status:'已签署',statusChangedAt:new Date(now()).toISOString()};
    await saveOps([{action:'save',record:next}],store.revision(),'豆包签章核验确认双方签署栏');
    statusUpdated=true;
   }
   return {...result,signature:{...result.signature,matched,verified,statusUpdated}};
  });
 }

 const jobs = createProjectJobs({store, now, manualRestart:!!provider?.runAsOwner, async execute(row, checkpoint) {
  const run=async()=>{
  const input=JSON.parse(row.input||'{}');
  const {bytes,file,sha256}=readSource(row.project_id,row.file_id,row.type);
  if (sha256!==row.sha256) throw fail('原件已更换，请从项目资料重新提交',409);
  await configuredProvider({},true);
  const result=await recognizeProjectDocument({bytes,file,type:row.type,provider,headers:{},worker:true,render,checkpoint,
   scheduleYear:input.scheduleYear||null});
  tagAnalysis(analyzed,row.actor,file.id,row.type,result);
  if (row.type==='signature') return applySignature(row,input,result);
  return {...result,actor:row.actor,importId:row.id,projectId:row.project_id,type:row.type,file,sha256};
  };
  return provider?.runAsOwner?provider.runAsOwner(row.actor,run):run();
 }});

 function startJob(input, actor) {
  const {projectId,fileId,documentType:type}=input;
  checkImportTarget(projectId,type);
  const {file,sha256}=readSource(projectId,fileId,type);
  return jobs.enqueue({projectId,actor,file,sha256,type,input:{pipeline:2,
   scheduleYear:type==='timeline'?scheduleYear(input.scheduleYear):null}});
 }

 function signatureJobs(contractId, actor) {
  const contract=contractTarget(contractId);
  return jobs.signatureJobs(contract.projectId,contract.id,actor);
 }

 function listJobs(projectId, actor) {
  context(projectId);
  return jobs.list(projectId, actor);
 }

 function preview(importId, actor, {compact = false} = {}) {
  clean();
  const item = previews.get(importId) || jobs.result(importId, actor);
  if (!item || item.actor !== actor || !item.payload) throw fail('识别草稿尚未就绪或已过期，请查看识别任务', 409);
  const {plan,project}=context(item.projectId);
  const title=documentTitle(project,item.type);
  const payload={...item.payload,title};
  return {...item,title,projectName:project.name,actor:undefined,expires:undefined,payload:compact?undefined:payload,
   revision:store.revision(),editable:extractionInput(payload),reconciliation:reconcileDocument(payload),
   comparison:item.type==='timeline'?mergeTimeline(plan,payload).diff:null};
 }

 // Retain the original synchronous API for clients already installed before 2.0.1.
 async function recognize(input, {headers, actor} = {}) {
  clean();
  const {projectId, fileId, documentType:type} = input;
  checkImportTarget(projectId,type);
  const {file, sha256, bytes} = readSource(projectId, fileId, type);
  const config = await configuredProvider(headers);
  const year=type==='timeline'?scheduleYear(input.scheduleYear):null;
  const key=sha256+':'+type+':'+actor+':'+config.connection_id+':'+year;
  let result = cache.get(key);
  const wasCached = !!result;
  if (result?.error) throw fail(result.error, 429);
  if (!result) {
   let job = pending.get(key);
   if (!job) {
    if (busy) throw fail('豆包正在识别另一份资料，请稍后重试', 429);
    busy = true;
    job = (async () => {
     try {
      const extracted = await recognizeProjectDocument({bytes, file, type, provider, headers, render, scheduleYear:year});
      const value = {...extracted, expires:now()+1800000};
      cache.set(key, value);
      return value;
     } catch (error) {
      cache.set(key, {error:'识别未完成：'+String(error.message).slice(0,200), expires:now()+60000});
      throw error;
     } finally {
      busy = false;
     }
    })();
    pending.set(key, job);
   }
   try { result = await job; }
   finally { if (pending.get(key) === job) pending.delete(key); }
  }
  tagAnalysis(analyzed,actor,file.id,type,result);
  if (previews.size >= 100) previews.delete(previews.keys().next().value);
  const importId = crypto.randomUUID();
  previews.set(importId, {importId, actor, projectId, type, file, sha256,
   payload:copy(result.payload), model:result.model, usage:result.usage, expires:now()+1800000});
  return {ok:true, ...preview(importId, actor), cached:wasCached, provider:'doubao'};
 }
 async function write(plan,records,revision,extra=[]){const all=[...records.filter(r=>r.id!==plan.id&&!extra.some(x=>x.id===r.id)),...extra,plan],errors=validateLifecycle(plan,all);for(const r of extra)errors.push(...validateLifecycle(r,all));const f=financeSnapshot(records.find(r=>r.kind==='project'&&r.id===plan.projectId),plan,records);for(const cost of f.costs){const sum=plan.allocations.filter(a=>a.entryId===cost.entryId).reduce((s,a)=>s+a.amountCents,0);if(sum>Math.max(0,cost.amountCents))errors.push('费用归集超过该业务的实际账务成本');}for(const a of plan.allocations)if(!f.costs.some(c=>c.entryId===a.entryId&&c.amountCents>0))errors.push('只能归集真实已入账制作成本，不能把预付款或单纯付款当成本');if(errors.length)throw fail([...new Set(errors)].join('；'));return saveOps([...extra.map(record=>({action:'save',record})),{action:'save',record:plan}],revision);}
 async function confirmImport(body,{actor}={}){
  const existing=rows().find(r=>r.kind==='projectDocument'&&r.importId===body.importId&&r.reviewedBy===actor);if(existing){jobs.applied(body.importId,actor);return {...overview(existing.projectId,{compact:body.compact===true}),alreadyApplied:true};}
  const item=preview(body.importId,actor);if(body.revision!==store.revision())throw fail('账套在识别后有更新，请刷新对比并再次确认；不会重新调用豆包',409);if(body.confirmed!==true)throw fail('请核对识别结果后确认');
  const {records,plan,project}=context(item.projectId);let payload=copy(item.payload);
  if (readSource(item.projectId,item.file.id,item.type).sha256 !== item.sha256) throw fail('原件已更换，请重新提交识别',409);
  if(body.editedPayload){payload=normalizeExtraction(body.editedPayload,item.type);}
  payload.title=documentTitle(project,item.type);
  const contactId=body.contactId||'',contractId=body.contractId||'';if(item.type==='cost'&&!records.some(r=>r.kind==='contact'&&r.id===contactId))throw fail('供应商成本表需选择对应供应商');if(item.type==='terms'&&!records.some(r=>r.kind==='contract'&&r.projectId===item.projectId&&r.id===contractId))throw fail('请将付款条款关联到本项目的合同');
  const group=records.filter(r=>r.kind==='projectDocument'&&r.projectId===item.projectId&&r.documentType===item.type&&(r.contactId||'')===contactId&&(r.contractId||'')===contractId),version=Math.max(0,...group.map(r=>r.version))+1;
  const doc={id:crypto.randomUUID(),kind:'projectDocument',projectId:item.projectId,documentType:item.type,title:payload.title,contactId,contractId,version,previousId:group.sort((a,b)=>b.version-a.version)[0]?.id||'',attachments:[item.file],sha256:item.sha256,model:item.model,importId:item.importId,reviewedBy:actor,createdAt:new Date(now()).toISOString(),payload,acceptedTotalCents:null};
  if(['quote','cost'].includes(item.type)){const selected=payload.totals.find(t=>t.id===body.totalId);doc.acceptedTotalCents=selected?.amountCents??moneyCents(body.acceptedTotal,{optional:true});if(doc.acceptedTotalCents===null)throw fail('请明确选择本次采用的总额');doc.totalLabel=selected?.label||'人工核对总额';doc.taxIncluded=body.totalTaxIncluded==='gross'?true:body.totalTaxIncluded==='net'?false:selected?.taxIncluded??null;}
  if(item.type==='timeline'){const merge=mergeTimeline(plan,payload);plan.tasks=merge.tasks;plan.activeDocuments.timeline=doc.id;}else if(item.type==='quote')plan.activeDocuments.quote=doc.id;else if(item.type==='cost')plan.activeDocuments.costs[contactId]=doc.id;else plan.activeDocuments.terms[contractId]=doc.id;
  await write(plan,records,body.revision,[doc]);previews.delete(body.importId);jobs.applied(body.importId,actor);return {...overview(item.projectId,{compact:body.compact===true}),appliedDocumentId:doc.id};
 }
 function nodeInput(input,old={}){if(input.offsetDays===''||input.offsetDays===null)throw fail('请按合同补充前后天数，空白不代表0天');const preset=PRESETS.find(p=>p.id===input.preset)||PRESETS.at(-1);return {...old,id:old.id||crypto.randomUUID(),preset:preset.id,title:String(input.title||preset.name).trim().slice(0,240),category:input.category||preset.category,contractId:input.contractId||'',anchor:input.anchor||preset.anchor,conditions:input.conditions||preset.conditions||[],offsetDays:Number(input.offsetDays??preset.offsetDays),calendarMode:input.calendarMode==='working'?'working':'calendar',manualDate:input.manualDate||'',dueOverride:input.dueOverride||'',amountMode:input.amountMode==='percent'?'percent':'fixed',amountCents:input.amountMode==='percent'?null:moneyCents(input.amount,{optional:true}),percent:Number(input.percent||0),source:String(input.source||old.source||'预设需按合同核对；日期和比例以人工确认内容为准').slice(0,3000),status:input.status||old.status||'open',entryAllocations:old.entryAllocations||[],remindersMuted:input.remindersMuted===true};}
 async function command(body,{actor}={}){
  const {records,project,plan}=context(body.projectId),input=body.input||{},mutationId=String(body.mutationId||'');if(!/^[\w-]{16,100}$/.test(mutationId))throw fail('缺少本次操作编号，请重新打开表单');
  const fingerprint=crypto.createHash('sha256').update(JSON.stringify([body.action,input])).digest('hex'),done=plan.mutations.find(m=>m.id===mutationId);if(done){if(done.hash!==fingerprint)throw fail('同一操作编号内容不同，请重新打开表单',409);return {...overview(body.projectId,{compact:body.compact===true}),alreadyApplied:true};}
  if(body.revision!==store.revision())throw fail('账套已更新，请刷新后核对再保存',409);
  let extra=[];
  switch(body.action){
   case 'saveTask':{const old=plan.tasks.find(t=>t.id===input.id),t=old?copy(old):{id:crypto.randomUUID(),manual:true,overrides:{},done:false,archived:false};t.overrides??={};for(const k of ['title','phase','startDate','endDate','location'])if(input[k]!==undefined){if(old&&old[k]!==input[k])t.overrides[k]=true;t[k]=String(input[k]).trim();}t.title=t.title||'未命名节点';t.phase=t.phase||'custom';t.startDate=t.startDate||'';t.endDate=t.endDate||t.startDate;t.actualDate=input.actualDate===undefined?t.actualDate||'':input.actualDate;t.done=input.done===true;t.remind=input.remind===true;if(old)plan.tasks=plan.tasks.map(x=>x.id===t.id?t:x);else plan.tasks.push(t);break;}
   case 'archiveTask':{const t=plan.tasks.find(t=>t.id===input.id);if(!t)throw fail('制片节点不存在');t.archived=true;break;}
   case 'setAnchor':if(!['actualDelivery','acceptedAt','invoiceAt','signedAt'].includes(input.anchor)||input.date&&!validDate(input.date))throw fail('请选择有效的实际事件与日期');if(input.contractId){if(!records.some(c=>c.kind==='contract'&&c.projectId===project.id&&c.id===input.contractId))throw fail('实际事件关联合同无效');plan.contractAnchors=plan.contractAnchors||{};plan.contractAnchors[input.contractId]={...(plan.contractAnchors[input.contractId]||{}),[input.anchor]:input.date||''};}else plan.anchors[input.anchor]=input.date||'';break;
   case 'saveNode':{const old=plan.nodes.find(n=>n.id===input.id),n=nodeInput(input,old);plan.nodes=plan.nodes.filter(x=>x.id!==n.id).concat([n]);break;}
   case 'setNodeState':{const n=plan.nodes.find(n=>n.id===input.id);if(!n)throw fail('商务节点不存在');n.status=input.status;n.remindersMuted=input.remindersMuted===true;break;}
   case 'matchPayment':{const n=plan.nodes.find(n=>n.id===input.id);if(!n)throw fail('商务节点不存在');n.entryAllocations=(input.allocations||[]).map(a=>({entryId:a.entryId,amountCents:moneyCents(a.amount)}));break;}
   case 'adoptQuoteAmount':{const d=records.find(r=>r.kind==='projectDocument'&&r.id===plan.activeDocuments.quote);if(!d)throw fail('请先确认客户报价单');if(d.taxIncluded!==true)throw fail('项目参考金额为含税口径，请先确认采用含税成交报价总额');if(input.confirmed!==true)throw fail('请确认更新项目参考合同金额，现有关联合同不会修改');extra=[{...project,contract:(d.acceptedTotalCents/100).toFixed(2)}];break;}
   case 'activateBudget':{const doc=records.find(r=>r.kind==='projectDocument'&&r.projectId===project.id&&r.id===input.documentId&&r.documentType==='cost'&&visibleDocument(plan,r.id));if(!doc||doc.payload.currency!=='CNY')throw fail('请先确认本项目人民币供应商成本表');if(!['gross_as_cost','net_of_recoverable_vat'].includes(input.taxHandling)||input.confirmed!==true)throw fail('请核对成本口径再采用预算');const rate=Number(input.taxRate||0);if(!Number.isFinite(rate)||rate<0||rate>100)throw fail('税率无效');const included=doc.taxIncluded===null?(input.totalBasis==='gross'?true:input.totalBasis==='net'?false:null):doc.taxIncluded;if(included===null)throw fail('成本表的确认总额税口径未知，请明确含税或未税');const total=input.taxHandling==='net_of_recoverable_vat'?(included?Math.round(doc.acceptedTotalCents*100/(100+rate)):doc.acceptedTotalCents):(included?doc.acceptedTotalCents:Math.round(doc.acceptedTotalCents*(100+rate)/100));const items=doc.payload.items.filter(i=>i.amountCents>0),sum=items.reduce((s,i)=>s+i.amountCents,0);if(!items.length||!sum)throw fail('成本表没有可用的费用行');if(sum!==doc.acceptedTotalCents&&!input.apportionConfirmed)throw fail('分项与确认总额不同，请明确同意同比分配预算或手工编制');const previous=copy(plan.budget);let used=0;const lines=items.map((item,i)=>{const amountCents=i===items.length-1?total-used:Math.floor(total*item.amountCents/sum);used+=amountCents;return {id:'budget-'+crypto.randomUUID(),name:item.name,category:item.category,amountCents,documentId:doc.id,contactId:doc.contactId,sourceItemId:item.id};});if(plan.commitments.some(c=>plan.budget.lines.some(l=>l.id===c.lineId&&l.contactId===doc.contactId))||plan.allocations.some(a=>plan.budget.lines.some(l=>l.id===a.lineId&&l.contactId===doc.contactId)))throw fail('原供应商预算已有承诺或实际成本归集，请先调整归集或手工修订预算，不能直接覆盖');plan.budget={...plan.budget,revision:plan.budget.revision+1,lines:plan.budget.lines.filter(l=>l.contactId!==doc.contactId).concat(lines),history:[...(plan.budget.history||[]),{revision:previous.revision,lines:previous.lines,at:new Date(now()).toISOString(),by:actor,reason:input.reason||'采用已确认供应商成本表'}].slice(-20),approvedAt:new Date(now()).toISOString(),approvedBy:actor};break;}
   case 'saveBudgetLine':{const old=plan.budget.lines.find(l=>l.id===input.id),line={...old,id:old?.id||'budget-'+crypto.randomUUID(),name:String(input.name||'').trim(),category:String(input.category||'其他'),amountCents:moneyCents(input.amount),manual:true};plan.budget.lines=plan.budget.lines.filter(l=>l.id!==line.id).concat(line);plan.budget.revision++;break;}
   case 'setEtc':plan.budget.etcCents=moneyCents(input.amount);break;
   case 'saveCommitment':{const old=plan.commitments.find(c=>c.id===input.id),c={...old,id:old?.id||crypto.randomUUID(),name:String(input.name||'').trim(),lineId:input.lineId||'',amountCents:moneyCents(input.amount),settledCents:0,status:input.status||'draft',contactId:input.contactId||'',note:String(input.note||'').slice(0,2000)};if(c.status==='approved'&&!input.overBudgetConfirmed){const current=financeSnapshot(project,plan,records,getNetworkBudget(project.id));if(current.budgetCents&&current.forecastCents+c.amountCents-(old?.status==='approved'?old.amountCents:0)>current.budgetCents)throw fail('该承诺预计超预算，请确认超支原因并再次批准');}if(input.overBudgetConfirmed&&!String(input.note||'').trim())throw fail('超预算批准需填写原因');plan.commitments=plan.commitments.filter(x=>x.id!==c.id).concat(c);break;}
   case 'allocateCost':{const a={id:input.id||crypto.randomUUID(),entryId:input.entryId,lineId:input.lineId,commitmentId:input.commitmentId||'',amountCents:moneyCents(input.amount)};if(a.commitmentId&&!plan.commitments.some(c=>c.id===a.commitmentId&&c.lineId===a.lineId))throw fail('成本归集对应的承诺与预算不一致');plan.allocations=plan.allocations.filter(x=>x.id!==a.id).concat(a);break;}
   case 'removeAllocation':plan.allocations=plan.allocations.filter(x=>x.id!==input.id);break;
   case 'setPolicy':plan.remindersEnabled=input.remindersEnabled!==false;if(input.calendar)plan.calendar=input.calendar;break;
   case 'deleteDocument': {
    const doc=records.find(r=>r.kind==='projectDocument'&&r.projectId===project.id&&r.id===input.documentId);
    if (!doc || input.confirmed!==true) throw fail('请选择并确认要删除的资料版本');
    const deleted=plan.removedDocumentIds||[];
    if (!deleted.includes(doc.id)) plan.removedDocumentIds=[...deleted,doc.id];
    if (plan.activeDocuments.timeline===doc.id) {
     plan.activeDocuments.timeline='';
     plan.tasks=plan.tasks.map(task=>{
      if (task.archived || task.manual) return task;
      if (task.done || task.actualDate || Object.keys(task.overrides||{}).length) return {...task,manual:true,sourceKey:''};
      return {...task,archived:true};
     });
    }
    if (plan.activeDocuments.quote===doc.id) plan.activeDocuments.quote='';
    for (const group of ['costs','terms']) {
     for (const [key,id] of Object.entries(plan.activeDocuments[group]||{})) {
      if (id===doc.id) delete plan.activeDocuments[group][key];
     }
    }
    break;
   }
   case 'restoreDocument':{const doc=records.find(r=>r.kind==='projectDocument'&&r.projectId===project.id&&r.id===input.documentId);if(!doc||!visibleDocument(plan,doc.id)||input.confirmed!==true)throw fail('请选择并确认本项目历史版本');if(doc.documentType==='timeline'){plan.tasks=mergeTimeline(plan,doc.payload).tasks;plan.activeDocuments.timeline=doc.id;}else if(doc.documentType==='quote')plan.activeDocuments.quote=doc.id;else if(doc.documentType==='cost')plan.activeDocuments.costs[doc.contactId]=doc.id;else plan.activeDocuments.terms[doc.contractId]=doc.id;break;}
   default:throw fail('项目管理操作不存在',404);
  }
  plan.updatedAt=new Date(now()).toISOString();plan.updatedBy=actor;plan.mutations=[...plan.mutations,{id:mutationId,hash:fingerprint}].slice(-100);await write(plan,records,body.revision,extra);return overview(body.projectId,{compact:body.compact===true});
 }
 return {overview,document,recognize,preview,checkImportTarget,confirmImport,command,startJob,listJobs,startSignature,signatureJobs,retryJob:jobs.retry,resumeJobs:jobs.resume,stopJobs:jobs.stop,status:headers=>provider.status(headers)};
}
