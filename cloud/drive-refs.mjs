import {OWNER} from '../desktop/store.mjs';

// Only current object relationships, never human text, matching filenames,
// old audit entries or the folder a file happens to live in. This snapshot is
// also used inside the delete transaction. Don't await between checking and
// changing the file. Avoid exposing link tokens, financial values or raw rows.
const rows=value=>Array.isArray(value)?value:[];
const fileLists=new Set(['attachments','files','proofs','materials','fileIds','uploadIds','attachmentIds']);
const clip=(s,n=160)=>typeof s==='string'?s.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,n):'';
const join=(...parts)=>parts.map(x=>clip(x)).filter(Boolean).join(' · ');
const short=id=>String(id||'').slice(0,8);
function parse(value){
 try{
  const v=JSON.parse(value);
  if(v&&typeof v==='object')return v;
 }catch{}
 // Corrupted references must not make objects look safe to delete.
 throw Object.assign(Error('部分业务记录无法读取，暂时无法核对引用。请检查数据完整性后再操作。'),{status:409});
}
function collectLedgerFiles(record){
 const ids=new Set(),todo=[record];
 const take=value=>{
  const id=typeof value==='string'?value:value?.id;
  if(typeof id==='string'&&id)ids.add(id);
 };
 while(todo.length){
  const item=todo.pop();
  for(const [name,value] of Object.entries(item)){
   // Recognition history can outlive a removed attachment. It is an audit
   // trace, and is not used to open the original document.
   if(name==='receiptRecognitions'||name==='history')continue;
   if(/^(?:fileId|uploadId|driveId|attachmentId|[a-zA-Z]+(?:FileId|UploadId|AttachmentId))$/.test(name))take(value);
   if(name==='attachment'||name==='proof'||name==='file')take(value);
   if(fileLists.has(name))for(const entry of rows(value))take(entry);
   if(value&&typeof value==='object')todo.push(value);
  }
 }
 return ids;
}
const docs={timeline:'制片排期',quote:'项目报价',cost:'供应商成本',terms:'合同条款',signature:'合同签署核验'};
const accounts={settings:'公司资料',opening:'期初余额',contact:'合作方',employee:'员工',payroll:'工资',labor:'劳务',asset:'固定资产',adjustment:'调账',taxPeriod:'税务与月结',close:'月结',projectAddon:'项目增项'};
function businessRef(r,projects,contracts){
 const id=r.id,project=projects.get(r.projectId),code=clip(r.doc)||clip(r.code),description=clip(r.title)||clip(r.name);
 const ref=(kind,title,detail)=>({kind,id,title:title||detail+' '+short(id),detail});
 if(r.kind==='project')return ref('schedule',projects.get(id),'项目附件');
 if(r.kind==='projectPlan'||r.kind==='projectDocument'){
  const label=docs[r.documentType]||'项目全周期';
  return ref('schedule',project||description,join(label,r.version?'版本 '+r.version:'',description!==project?description:''));
 }
 if(r.kind==='contractTemplate')return ref('contract',description||code,'合同模板');
 if(r.kind==='contract'||r.kind==='contractEvent'){
  const c=contracts.get(r.contractId||id);
  const action=r.kind==='contract'?'合同附件':({signed:'合同签署原件',version:'合同版本'}[r.eventType]||'合同履约附件');
  return ref('contract',c?.name||join(code,description),join(action,c?.project||project,r.date));
 }
 if(r.kind==='projectReimbursement')return ref('reimbursement',code||description,join('项目报销单',project,r.date));
 if(r.kind==='entry')return ref('entry',code||description,join('记账凭证',project,r.date));
 const label=accounts[r.kind]||'业务附件';
 return ref('ledger',join(code,description)||project,join(label,project,r.date));
}
function websiteRefs(db,has,add){
 if(has('agency_brand')){
  const row=db.prepare('SELECT logo FROM agency_brand WHERE id=1').get();
  add(row?.logo,{kind:'brand',id:'brand',title:'公司与设置',detail:'公司 Logo'});
 }
 if(!has('agency_website'))return;
 const site=db.prepare('SELECT draft,manifest,published_at,length(token)>0 AS live FROM agency_website WHERE id=1').get();
 if(site?.draft){
  const d=parse(site.draft);
  const draft=(id,part)=>add(id,{kind:'website',id:'draft',title:clip(d.name)||'门户网站',detail:join('门户草稿',part)});
  draft(d.logoId,'网站 Logo');draft(d.avatarId,'头像');
  draft(d.heroId,'首页封面');draft(d.showreelId,'展示影片');
  for(const [i,x] of rows(d.solutions).entries())draft(x.fileId,join('业务方案',x.name||String(i+1)));
  for(const [i,x] of rows(d.portfolio).entries())draft(x.fileId,join('作品',x.title||String(i+1)));
  for(const [i,x] of rows(d.blocks).entries()){
   const name=join(x.type==='deck'?'公司介绍':'媒体模块',x.title||String(i+1),x.hidden?'已隐藏':'');
   draft(x.fileId,name);draft(x.pdfId,join(name,'PDF 预览'));
  }
 }
 // A newly saved draft may point at entirely different assets from the live
 // page. The exact publication manifest remains authoritative until withdrawn.
 if(site?.live&&site.manifest)for(const entry of rows(parse(site.manifest))){
  add(entry?.id,{kind:'published',id:'live',title:'已发布的门户网站',detail:join('客户可见版本',clip(site.published_at,10))});
 }
}
export function driveReferences({db,ids,now,extra}){
 const result=new Map(),seen=new Map();
 const selected=ids==null?null:new Set(typeof ids==='string'?[ids]:ids);
 if(selected&&!selected.size)return result;
 const tables=new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r=>r.name));
 const has=name=>tables.has(name);
 const adopted=new Map();
 if(has('drive_adoptions'))for(const r of db.prepare('SELECT fileId,uploadId FROM drive_adoptions').iterate()){
  if(!selected||selected.has(r.fileId))adopted.set(r.uploadId,r.fileId);
 }
 function put(fileId,ref){
  if(!fileId||typeof fileId!=='string'||selected&&!selected.has(fileId))return;
  if(!result.has(fileId)){result.set(fileId,[]);seen.set(fileId,new Set())}
  const key=JSON.stringify([ref.kind,ref.id,ref.detail]);
  if(seen.get(fileId).has(key))return;
  seen.get(fileId).add(key);
  result.get(fileId).push({kind:clip(ref.kind,40),id:clip(ref.id,180),title:clip(ref.title),detail:clip(ref.detail,280)});
 }
 function add(fileId,ref){
  put(fileId,ref);
  const parent=adopted.get(fileId);
  if(parent)put(parent,{...ref,detail:join(ref.detail,'业务副本')});
 }
 const projects=new Map(),contracts=new Map();
 if(has('ledger_records'))for(const row of db.prepare("SELECT id,data FROM ledger_records WHERE owner=? AND kind='project'").iterate(OWNER)){
  const r=parse(row.data);projects.set(row.id,join(r.code,r.name)||'项目 '+short(row.id));
 }
 if(has('drive_project_materials'))for(const r of db.prepare('SELECT projectId,fileId,stage FROM drive_project_materials').iterate()){
  if(projects.has(r.projectId))add(r.fileId,{kind:'project',id:r.projectId,title:projects.get(r.projectId),detail:join('项目资料包',r.stage)});
 }
 if(has('drive_shares')){
  const at=typeof now==='function'?now():now??Date.now();
  const iso=typeof at==='string'?at:new Date(at).toISOString();
  const query=has('drive_order_shares')
   ?'SELECT s.id,s.fileId,s.expiresAt,o.recipient,o.title FROM drive_shares s LEFT JOIN drive_order_shares o ON o.shareId=s.id'
   :'SELECT s.id,s.fileId,s.expiresAt FROM drive_shares s';
  for(const r of db.prepare(query+" WHERE s.revoked='' AND s.expiresAt>? ORDER BY s.at DESC").iterate(iso)){
   const expires='有效至 '+clip(r.expiresAt,10);
   add(r.fileId,r.recipient
    ?{kind:'order',id:r.id,title:r.title||'协作委托',detail:join('委托附件','接收方 '+r.recipient,expires)}
    :{kind:'share',id:r.id,title:'分享链接 '+short(r.id),detail:join('工作云盘',expires)});
  }
 }
 websiteRefs(db,has,add);
 if(has('agency_crm_leads'))for(const row of db.prepare('SELECT id,data FROM agency_crm_leads').iterate()){
  const lead=parse(row.data);
  for(const f of rows(lead.materials))add(f?.id,{kind:'lead',id:row.id,title:join(lead.company,lead.title)||'线索 '+short(row.id),
   detail:join('商务线索附件',lead.status==='converted'?'已转商机':lead.status==='archived'?'已归档':'')});
  for(const entry of rows(lead.history))for(const f of rows(entry.materials))add(f?.id,{
   kind:'lead',id:row.id,title:join(lead.company,lead.title)||'线索 '+short(row.id),detail:join('线索跟进附件',entry.date)});
 }
 if(has('ledger_records'))for(const row of db.prepare("SELECT id,data FROM ledger_records WHERE owner=? AND kind='contract'").iterate(OWNER)){
  const c=parse(row.data);contracts.set(row.id,{name:join(c.code,c.name||c.title),project:projects.get(c.projectId)});
 }
 if(has('ledger_records'))for(const row of db.prepare("SELECT id,kind,data FROM ledger_records WHERE owner=?").iterate(OWNER)){
  const r={...parse(row.data),id:row.id,kind:row.kind};
  const files=collectLedgerFiles(r);
  if(!files.size)continue;
  const ref=businessRef(r,projects,contracts);
  for(const id of files)add(id,ref);
 }
 if(has('project_recognition_jobs'))for(const r of db.prepare("SELECT file_id,id,project_id,type,state FROM project_recognition_jobs WHERE state IN ('queued','running','failed','ready')").iterate()){
  if(projects.has(r.project_id))add(r.file_id,{kind:'schedule',id:r.id,title:projects.get(r.project_id),
   detail:join('项目识别',docs[r.type],{queued:'等待中',running:'处理中',failed:'可重试',ready:'待确认'}[r.state])});
 }
 const more=typeof extra==='function'?extra():extra;
 for(const ref of more||[])add(ref.fileId,ref);
 return result;
}
