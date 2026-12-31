import fs from 'node:fs';
import {randomUUID,createHmac,randomBytes} from 'node:crypto';
import {OWNER} from '../desktop/store.mjs';
import {sha256} from '../desktop/archive.mjs';
import {inspectDocx,validateAnchors} from '../desktop/docx.mjs';
import {prepareIncoming,reviewPrompt,normalizeReview,DOCX_MIME} from './contract-screen.mjs';
import {sourceInfo} from './insights.mjs';
import {has,scopedStaff} from './agency-authority.mjs';

const fail=(message,status=400)=>{throw Object.assign(Error(message),{status})};
const eligible=a=>a?.source==='local'&&a.isWorkspaceOwner&&a.roles?.includes('admin')&&!scopedStaff(a)&&
 ['accounts.manage','finance.read','finance.write','settings.manage','project.read'].every(p=>has(a,p));
const safeName=s=>s.replace(/[\x00-\x1F\u202A-\u202E<>:"/\\|?*]/g,'_').trim().slice(0,148);
const identity=value=>sha256(Buffer.from(JSON.stringify(value)));
const digestTemplate=t=>identity([t.id,t.role,t.fileId,t.sha256,t.fields]);
const summary=t=>({
 id:t.id,name:t.name,role:t.role,projectId:t.screening.projectId,project:t.screening.project,
 from:t.screening.from,createdAt:t.screening.at,high:t.screening.risks.filter(r=>r.level==='high').length,
 total:t.screening.risks.length,fields:t.fields.length,pending:!t.screening.confirmedAt,archived:!!t.archived
});
const view=(t,reused=false)=>({
 ...summary(t),reused,review:t.screening,digest:digestTemplate(t),fileId:t.fileId,originalFileId:t.originalFileId||t.fileId,
 revised:t.sha256!==t.screening.wordSha,slots:t.fields.map(f=>({label:f.label,original:f.original,binding:f.binding,paragraph:f.paragraph,enabled:f.enabled!==false}))
});

// Only the source and reviewed template are persisted, after a successful,
// verified response. In-flight requests and service bindings never enter backups.
export function createContractReview({store,exclusive,save,putFile,terms,connection,status,ask}){
 const jobs=new Map(),nonce=randomBytes(32);
 const proof=(actor,session)=>createHmac('sha256',nonce).update(JSON.stringify([actor.id,session,connection(),status().origin])).digest('hex');
 const rows=()=>store.snapshot().records;
 const projectFor=id=>{
   if(!id)return null;
   const project=rows().find(t=>t.kind==='project'&&t.id===id);
   if(!project)fail('关联项目已变化，请重新选择。',409);
   return project;
 };
 const existing=key=>rows().find(t=>t.kind==='contractTemplate'&&t.screening?.key===key);
 const template=id=>{
   const t=rows().find(t=>t.kind==='contractTemplate'&&t.id===id&&t.screening);
   if(!t)fail('未找到审查记录。',404);
   return t;
 };
 const requireOwner=(session,a,id)=>{
   if(!session||!eligible(a)||a.id!==id)fail('请由有合同管理权限的工作台主账号操作。',403);
 };
 function discard(uploads){
   for(const f of uploads){
    if(rows().some(t=>t.attachments?.some?.(a=>a.id===f.id)))continue;
    store.sqlite.prepare('DELETE FROM ledger_uploads WHERE owner=? AND id=?').run(OWNER,f.id);
    fs.rmSync(store.filePath(OWNER+'/'+f.id),{force:true});
   }
 }
 const currentFile=t=>{
   const row=store.sqlite.prepare('SELECT object_key FROM ledger_uploads WHERE owner=? AND id=?').get(OWNER,t.fileId);
   if(!row)fail('缺少模板文件，请从完整备份恢复。',409);
   const info=inspectDocx(fs.readFileSync(store.filePath(row.object_key)));
   if(info.sha256!==t.sha256)fail('模板原件已变化。',409);
   validateAnchors(info,t.fields);
 };
 async function publish({material,review,projectId,from,role,filename,key,bytes,actor,check}){
  await check();
  const same=existing(key);
  if(same)return {templateId:same.id,reused:true};
  const project=projectFor(projectId),label=project?.name||'未关联项目';
  const at=new Date().toISOString(),files=[];
  try{
   const original=putFile(bytes,filename,material.pdf?'application/pdf':DOCX_MIME);
   files.push(original);
   const word=material.pdf?putFile(material.word,safeName(review.name)+'_文字版.docx',DOCX_MIME):original;
   if(material.pdf)files.push(word);
   const note='来源项目 · '+label+'　'+from+'来稿 · 我方'+role+(review.note?'\n'+review.note:'');
   const name=(project?label.slice(0,42)+' · ':'')+review.name.slice(0,50)+'（'+from+'来稿）';
   const record={id:randomUUID(),kind:'contractTemplate',role,name,note,createdAt:at,fields:review.fields,
    attachments:files,fileId:word.id,sha256:material.info.sha256,...(material.pdf?{originalFileId:original.id}:{}),
    screening:{key,projectId,project:label,role,from,note,at,by:actor.id,sha:material.sha,wordSha:material.info.sha256,
      filename,pdf:material.pdf,risks:review.risks,discarded:review.discarded,unmatched:review.unmatched,
      checkedParagraphs:material.rows.length,source:sourceInfo(status()).source,model:status().model}};
   if(JSON.stringify(record).length>179000)fail('审查结果过长，请拆分合同后重试。',413);
   await save(record,'create');
   return {templateId:record.id,reused:false};
  }catch(e){discard(files);throw e}
 }
 async function handle({actor,session,body,verify}){
   const owner=actor.id;
   requireOwner(session,actor,owner);
   const action=body.action;
   const verifyNow=async()=>requireOwner(session,await verify(),owner);
   if(action==='status'){
     const billing=await terms(actor);
     await verifyNow();
     const info=sourceInfo(status(),billing);
     const all=rows();
     const reviews=all.filter(t=>t.kind==='contractTemplate'&&t.screening&&(!body.projectId||t.screening.projectId===body.projectId))
       .sort((a,b)=>String(b.screening.at).localeCompare(a.screening.at));
     const start=Number.isSafeInteger(body.start)&&body.start>=0?body.start:0;
     return {...info,proof:info.ready?proof(actor,session):'',projects:all.filter(t=>t.kind==='project').map(t=>({id:t.id,name:t.name,code:t.code})),
       recent:reviews.slice(start,start+10).map(summary),more:reviews.length>start+10,total:reviews.length};
   }
   if(action==='detail')return view(template(body.id));
   if(action==='confirm')return exclusive(async()=>{
     await verifyNow();
     const t=template(body.id);
     if(body.confirmed!==true||body.digest!==digestTemplate(t))fail('请核对当前版本的字段和条款后再启用。',409);
     if(t.screening.confirmedAt)return view(t);
     if(!t.fields.some(f=>f.enabled!==false))fail('模板暂无有效待填项，请先到模板库配置字段。');
     currentFile(t);
     const updated={...t,screening:{...t.screening,confirmedAt:new Date().toISOString(),confirmedBy:owner}};
     await save(updated,'confirm');
     return view(updated);
   });
   const scope=identity([owner,session]);
   const id=body.id;
   if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{12,84}$/.test(id))fail('审查编号无效。');
   const jobId=scope+':'+id;
   const job=jobs.get(jobId);
   const result=j=>{
     if(j.error)fail(j.error.message,j.error.status);
     if(j.finished)return {id,done:true,item:view(template(j.finished.templateId),j.finished.reused)};
     return {id,done:false,step:j.step};
   };
   if(action==='read'||action==='stop'){
     if(!job)fail('审查已结束或已过期，请刷新模板库。',404);
     if(action==='stop'&&!job.finished){
       job.controller.abort();return {id,stopped:true};
     }
     return result(job);
   }
   if(action!=='start'||body.confirmed!==true)fail('请先确认来稿来源、发送范围与费用。');
   const {role,from,projectId='',content}=body;
   if(!['甲方','乙方'].includes(role)||!['客户','供应商'].includes(from))fail('请核对我方合同角色和来稿方。');
   if(typeof projectId!=='string'||projectId.length>100||typeof body.name!=='string')fail('请核对项目和文件。');
   projectFor(projectId);
   const filename=safeName(body.name);
   if(!/\.(pdf|docx)$/i.test(filename))fail('请选择 DOCX 或文字版 PDF。');
   if(typeof content!=='string'||!content.length||content.length>16777216||/[^A-Za-z0-9+/=]/.test(content))fail('请上传不超过 12 MB 的原件。',413);
   const bytes=Buffer.from(content,'base64');
   if(bytes.toString('base64')!==content)fail('文件传输不完整，请重选原件。');
   const key=identity([sha256(bytes),role,from,projectId]);
   if(job){
     if(job.key!==key)fail('请重新选择文件。',409);
     return result(job);
   }
   const same=existing(key);
   if(same)return {id,done:true,item:view(same,true)};
   const twin=[...jobs.values()].find(j=>j.key===key&&!j.done);
   if(twin){
     if(twin.scope!==scope)fail('这份合同正在审查中，请稍后查看模板库。',409);
     return {id:twin.id,done:false,step:twin.step};
   }
   if(busy()||jobs.size>=80)fail('正在核对其他来稿，请稍后再试。',429);
   const j={key,id,scope,controller:new AbortController(),step:'核对原件',done:false};
   const signed=body.proof;
   function checkSource(){
     if(j.controller.signal.aborted)fail('审查已停止。',409);
     if(!status().configured||!connection()||proof(actor,session)!==signed)fail('智能服务未连接或来源已变化，请刷新后确认。',409);
   }
   checkSource();
   jobs.set(jobId,j);
   const check=async()=>{await verifyNow();checkSource()};
   const run=async()=>{
     const material=await prepareIncoming(bytes,filename);
     const prompt=reviewPrompt(material,role,from);
     await check();
     j.step='筛查条款与定位字段';
     const answer=await ask(prompt,j.controller.signal,actor);
     await check();
     j.step='逐字核对原文';
     const review=normalizeReview(material,answer);
     j.finished=await exclusive(()=>publish({material,review,projectId,from,role,filename,key,bytes,actor,check}));
   };
   void run().catch(e=>{
     const known=e.workspaceSafe||e.receiptSafe||e.arkSafe||[400,403,409,429].includes(e.status);
     j.error={message:known?e.message:'审查未完成，原件未被改写。请核对连接与文件。',status:known&&e.status<500?e.status:422};
   }).finally(()=>{
     j.done=true;
     setTimeout(()=>jobs.delete(jobId),15*60000).unref();
   });
   return result(j);
 }
 function busy(){return [...jobs.values()].some(j=>!j.done)}
 function stopAll(){for(const j of jobs.values())if(!j.done)j.controller.abort()}
 return {busy,stopAll,handle};
}
