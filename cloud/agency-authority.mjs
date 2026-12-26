// Legacy endpoints never inherit elevated rights from a local role label.
const POLICY = Object.freeze({
  'GET /api/info': [],
  'GET /api/mobile': ['finance.read'],
  'GET /api/business': ['finance.read'],
  'GET /api/projects/position': ['finance.read'],
  'GET /api/reimbursements': ['finance.read'],
  'GET /api/reimbursements/export': ['finance.read'],
  'POST /api/reimbursements/command': ['finance.write'],
  'POST /api/reimbursements/bank-account': ['finance.read','settings.manage'],
  'GET /api/reimbursements/external': ['finance.read','settings.manage'],
  'GET /api/reimbursements/external/file': ['finance.read','settings.manage'],
  'POST /api/reimbursements/external': ['finance.write','settings.manage'],
  'POST /api/contacts/recognize': ['finance.write'],
  'POST /api/files': ['finance.write'],
  'GET /api/projects/status': ['finance.read'],
  'GET /api/projects/jobs': ['finance.read'],
  'POST /api/projects/jobs': ['finance.write'],
  'POST /api/projects/retry': ['finance.write'],
  'GET /api/projects/document': ['finance.read'],
  'GET /api/projects/preview': ['finance.read'],
  'POST /api/projects/recognize': ['finance.write'],
  'POST /api/projects/confirm': ['finance.write'],
  'GET /api/receipts/status': ['finance.read'],
  'POST /api/receipts/recognize': ['finance.write'],
  'GET /api/contracts/signature-jobs': ['finance.read'],
  'POST /api/contracts/signature-check': ['finance.write'],
  'POST /api/contracts/template-info': ['finance.read'],
  'POST /api/contracts/check-fields': ['finance.read'],
  'POST /api/contracts/upload-template': ['finance.write'],
  'POST /api/contracts/edit-text': ['finance.write'],
  'POST /api/contracts/save-text': ['finance.write'],
  'POST /api/contracts/analyze': ['finance.write'],
  'POST /api/contracts/generate': ['finance.write'],
  'POST /api/contracts/signed': ['finance.write'],
  'POST /api/contracts/ai-status': ['settings.manage'],
  'POST /api/contracts/ai-save': ['settings.manage'],
  'POST /api/contracts/ai-import': ['settings.manage'],
  'POST /api/contracts/ai-test': ['settings.manage'],
  'GET /api/rules': ['finance.read','settings.manage'],
  'POST /api/rules': ['finance.write','settings.manage'],
  'GET /api/backup': ['finance.read','settings.manage'],
  'GET /api/backup/export': ['finance.read','settings.manage'],
  'POST /api/backup/export': ['finance.read','settings.manage'],
  'GET /api/backup/download': ['finance.read','settings.manage'],
  'POST /api/backup/preview': ['finance.read','finance.write','settings.manage'],
  'POST /api/backup/restore': ['finance.read','finance.write','settings.manage'],
  'GET /api/crm/export': ['sales.read','procurement.read','delivery.read','settings.manage'],
  'GET /api/accounts': ['accounts.manage'],
  'POST /api/accounts': ['accounts.manage'],
  'GET /api/crm': ['sales.read'],
  'POST /api/data': ['finance.write'],
});
const WORKSPACE = [
 'accounts.manage','sales.read','sales.write','sales.approve','project.read','project.write',
 'procurement.read','procurement.write','procurement.approve','delivery.read','delivery.write','delivery.approve',
 'finance.read','finance.write','settings.manage',
];
const REAL_CRM_WRITES = new Set(['set_followup','save_client','save_brand','save_department','save_person','save_opportunity','save_brief','save_followup','save_quote','revise_quote','submit_quote','save_lead','touch_lead','archive_lead','convert_lead']);
const REAL_CRM_APPROVALS = new Set(['approve_quote','mark_won','mark_lost']);
const REAL_PROCUREMENT_WRITES = new Set(['save_bid','create_order']);
const REAL_PROCUREMENT_APPROVALS = new Set(['advance_order']);
const REAL_DELIVERY_WRITES = new Set(['publish_delivery']);
const REAL_DELIVERY_APPROVALS = new Set(['review_delivery']);

export const scopedStaff = actor=>actor?.source==='local'&&actor.roles?.some(r=>r==='employee'||r==='contractor');
export const localActor = actor => actor?.source === 'local';
export const has = (actor, permission) => Array.isArray(actor?.permissions) && actor.permissions.includes(permission);
const some = (actor, permissions) => permissions.some(permission=>has(actor,permission));
const every = (actor, permissions) => permissions.every(permission=>has(actor,permission));
const denied = () => Object.assign(Error('当前账户没有执行此操作的权限。'),{status:403});
export const canUseWorkspace = actor => some(actor,WORKSPACE);

export function requireLocalPath(actor, method, path, kind) {
 if(!localActor(actor))return;
 if(scopedStaff(actor)){
   if(method==='GET' && ['/api/data','/api/info','/api/projects/overview'].includes(path) && has(actor,'project.read'))return;
   if(method==='POST' && path==='/api/projects/command' && has(actor,'project.schedule') && some(actor,['project.createTask','project.editTask','project.archiveTask','project.progress']))return;
   throw denied();
 }
 if(path==='/api/data'&&method==='GET'){
  if(canUseWorkspace(actor))return;throw denied();
 }
 if(path==='/api/projects/overview'&&method==='GET'){
  if(some(actor,['project.read','finance.read']))return;throw denied();
 }
 if(path==='/api/projects/command'&&method==='POST'){
  if(has(actor,'project.write')||every(actor,['finance.write','finance.read']))return;throw denied();
 }
 if(path==='/api/crm'&&method==='POST'){
  if(some(actor,['sales.write','sales.approve']))return;throw denied();
 }
 if(path==='/api/crm/operations'){
  if(method==='GET'&&some(actor,['procurement.read','delivery.read']))return;
  if(method==='POST'&&some(actor,['procurement.write','procurement.approve','delivery.write','delivery.approve']))return;
  throw denied();
 }
 if(path==='/api/crm/portal'){
  if(method==='POST'&&some(actor,['portal.supplier','portal.client']))return;
  if(method==='GET'&&['supplier','client'].includes(kind)&&has(actor,'portal.'+kind))return;
  throw denied();
 }
 const policyKey=method+' '+path;
 if(Object.hasOwn(POLICY,policyKey)&&every(actor,POLICY[policyKey])){
  // Older financial writes often return the freshly edited record or related
  // details. A direct deny of finance.read must remain effective on those paths.
  if(POLICY[policyKey].includes('finance.write')&&!has(actor,'finance.read'))throw denied();
  return;
 }
 const attachment=/^\/api\/files\/[a-f0-9-]{36}(?:\/info|\/thumbnail|\/pages\/\d{1,8})?$/;
 if(method==='GET'&&attachment.test(path)&&has(actor,'finance.read'))return;
 if(method==='POST'&&/^\/api\/files\/[a-f0-9-]{36}\/recognize$/.test(path)&&every(actor,['finance.read','finance.write']))return;
 throw denied();
}

export function requireLocalCommand(actor, resource, input) {
 if(!localActor(actor))return;
 const action=input?.action;
 if(resource==='crm'){
  if(REAL_CRM_WRITES.has(action)&&has(actor,'sales.write'))return;
  if(REAL_CRM_APPROVALS.has(action)&&has(actor,'sales.approve'))return;
 }
 if(resource==='operations'){
  if(REAL_PROCUREMENT_WRITES.has(action)&&has(actor,'procurement.write'))return;
  if(REAL_PROCUREMENT_APPROVALS.has(action)&&has(actor,'procurement.approve'))return;
  if(REAL_DELIVERY_WRITES.has(action)&&has(actor,'delivery.write'))return;
  if(REAL_DELIVERY_APPROVALS.has(action)&&has(actor,'delivery.approve'))return;
  // Revocation deals with an existing opaque ID. Operations resolves that ID
  // and checks its real resource-specific permission, never a posted role.
  if(action==='revoke_share'&&some(actor,['procurement.approve','delivery.approve']))return;
  if(['share_document','publish_to_portal','revoke_portal_document'].includes(action)){
   const key=input.resource==='order'?'procurement.approve':input.resource==='delivery'?'delivery.approve':null;
   if(key&&has(actor,key))return;
  }
 }
 if(resource==='portal'&&['supplier','client'].includes(input?.kind)&&has(actor,'portal.'+input.kind))return;
 if(resource==='project'&&['saveTask','archiveTask'].includes(action)&&has(actor,'project.write'))return;
 throw denied();
}
const pick = (row,keys) => Object.fromEntries(keys.filter(key=>row?.[key]!==undefined).map(key=>[key,row[key]]));
export const safeProject = row => pick(row,['kind','id','name','code','contactId','status','date','startDate','endDate','dueDate','completionDate','productionDate']);
function safeContacts(records, actor){
 const client=some(actor,['sales.read','project.read']);
 const supplier=some(actor,['procurement.read','project.read']);
 return records.filter(r=>r.kind==='contact'&&(r.role==='客户'&&client||r.role==='供应商'&&supplier))
  .map(r=>pick(r,['kind','id','name','role']));
}
function assigned(actor,id){
 return has(actor,'project.read')&&typeof id==='string'&&((actor.roles.length===1&&actor.roles[0]==='employee'&&actor.assignedProjects==='all')||
  Array.isArray(actor.assignedProjects)&&actor.assignedProjects.includes(id));
}
export function checkProjectScope(actor,id){
 if(scopedStaff(actor)&&!assigned(actor,id))throw denied();
}
function staffProject(project){
 return pick(project,['kind','id','code','name','categoryId','status']);
}
export function projectWorkspaceData(store, actor, cursor='') {
 const records=store.snapshot().records;
 if(scopedStaff(actor)){
  const rows=records.filter(r=>r.kind==='project'&&r.id>cursor&&assigned(actor,r.id))
    .sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(staffProject);
  return {revision:store.revision(),records:rows.slice(0,500),next:rows.length>500?rows[499].id:null,scope:'workspace'};
 }
 const projects=some(actor,['sales.read','project.read','procurement.read','delivery.read'])?
  records.filter(r=>r.kind==='project').map(safeProject):[];
 const available=[...projects,...safeContacts(records,actor)].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).filter(r=>r.id>cursor);
 const rows=available.slice(0,500);
 return {revision:store.revision(),records:rows,next:available.length>500?rows.at(-1).id:null,scope:'workspace'};
}
export function projectProductionView(overview, store, actor){
 const tasks=Array.isArray(overview.plan?.tasks)?overview.plan.tasks:[];
 if(scopedStaff(actor)){
   checkProjectScope(actor,overview.project.id);
   const projected={ok:true,scope:'assigned',revision:overview.revision,project:staffProject(overview.project)};
   if(has(actor,'project.clientName')){
    projected.clientName=overview.contacts?.find(r=>r.role==='客户'&&r.id===overview.project.contactId)?.name||'';
   }
   if(has(actor,'project.budgetTotal'))projected.budgetCents=overview.finance?.budgetCents??0;
   if(has(actor,'project.schedule'))projected.plan={tasks:tasks.filter(t=>!t.archived).map(t=>
     pick(t,['id','title','phase','startDate','endDate','location','done','actualDate']))};
   return projected;
 }
 const anchors=Object.fromEntries(['shootStart','shootEnd','editLock','plannedDelivery'].flatMap(key=>{
  const value=overview.anchors?.[key];return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)?[[key,value]]:[];
 }));
 return {
  ok:true, version:overview.version, revision:overview.revision, project:safeProject(overview.project),
  plan:{tasks:tasks.map(task=>pick(task,['id','title','phase','startDate','endDate','actualDate','location','done','remind','archived','manual']))},
  anchors, phases:overview.phases, contacts:safeContacts(store.snapshot().records,actor),
  contracts:[],documents:[],presets:[],nodes:[],scope:'production',
  ...(overview.alreadyApplied ? {alreadyApplied:true} : {}),
 };
}
// Only explicit actions can change a scheduled task. Rebuild the input from
// whitelisted fields so an edit cannot silently reset completion or reminders.
export function staffCommand(actor,body,overview){
 checkProjectScope(actor,body?.projectId);
 if(!scopedStaff(actor)||body.projectId!==overview.project.id||!has(actor,'project.schedule'))throw denied();
 const {action,mutationId,revision,projectId}=body;
 const fields=body.input;
 if(!fields||typeof fields!=='object'||Array.isArray(fields))throw denied();
 const id=fields.id;
 const old=overview.plan?.tasks?.find(t=>t.id===id&&!t.archived);
 const requireFields=(right,allowed)=>{
  if(!has(actor,right)||Object.keys(fields).some(k=>!allowed.includes(k)))throw denied();
 };
 const common={projectId,revision,mutationId,compact:true};
 if(action==='archiveTask'&&old){
  requireFields('project.archiveTask',['id']);
  return {...common,action,input:{id}};
 }
 if(action==='updateProgress'&&old){
  requireFields('project.progress',['id','done','actualDate']);
  if(typeof fields.done!=='boolean'||typeof fields.actualDate!=='string'||
   (fields.done?!/^\d{4}-\d{2}-\d{2}$/.test(fields.actualDate):!!fields.actualDate))throw denied();
  return {...common,action:'saveTask',input:{id,done:fields.done,actualDate:fields.actualDate,remind:old.remind===true}};
 }
 if(action!=='saveTask'||(Object.hasOwn(fields,'id')&&!old))throw denied();
 const editable=['title','phase','startDate','endDate','location'];
 requireFields(old?'project.editTask':'project.createTask',old?['id',...editable]:editable);
 if(editable.some(key=>fields[key]!==undefined&&typeof fields[key]!=='string')||
  (!old&&!fields.title?.trim())||fields.title?.length>200||fields.location?.length>300)throw denied();
 return {...common,action:'saveTask',input:{...pick(fields,editable),...(old?{id,done:old.done===true,actualDate:old.actualDate||'',remind:old.remind===true}:{})}};
}
export function inspectLedgerWrite(actor, body){
 if(!localActor(actor)||has(actor,'settings.manage')||!Array.isArray(body?.ops))return;
 if(body.ops.some(op=>op?.record?.kind==='settings'))throw denied();
}
