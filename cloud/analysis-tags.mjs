import {OWNER} from '../desktop/store.mjs';
import {categoryById} from '../lib/categories.mjs';

// Recognition has already happened. Project names, people, invoice numbers,
// raw prompts, amounts and arbitrary model text must not become search tags.
const expenses=[
 ['器材租赁',/设备租赁|灯光器材|器材租赁|租赁.*器材/],
 ['拍摄场地',/场地|影棚|棚租/],
 ['器材',/相机|器材|摄影设备|灯光设备/],
 ['道具',/道具|美术材料/],
 ['交通',/铁路|交通|网约车|出租车|机票|车票|通行费|地铁|航班|客运/],
 ['住宿',/住宿|房费|酒店客房/],
 ['餐饮',/餐饮|餐费|工作餐/],
 ['后期制作',/后期|剪辑|调色|混音|录音|动画|视效/],
 ['拍摄',/摄影|拍摄|摄像|摄影师/],
 ['策划',/创意|策划|文案/]
];
const array=x=>Array.isArray(x)?x:[];
const short=x=>typeof x==='string'?x.slice(0,260):'';
const expenseTag=raw=>expenses.find(([,pattern])=>pattern.test(short(raw)))?.[0];
const phases=new Map([['creative','创意'],['preproduction','前期筹备'],['shoot','拍摄'],['edit','剪辑'],['finish','后期制作'],['delivery','交付']]);

// Never allow the diagnostic/metadata path to fail an import or trigger a
// second inference. The drive validates file identity again at write time.
export function tagAnalysis(analyzed,actor,id,kind,result){
 if(!id||!actor||typeof analyzed!=='function'||!result)return false;
 try{
  const tags=new Set();
  const add=(...words)=>{for(const w of words)if(w&&tags.size<5)tags.add(w)};
  let source='豆包';
  switch(kind){
   case 'lead':{
    const category=categoryById(result.categoryId)?.name?.split(' / ')[0];
    add('客户需求',category,result.image?'图片资料':'需求文档');
    if(result.source!=='豆包')source='本地规则';
    break;
   }
   case 'receipt':{
    const documents=array(result.documents);
    if(!documents.length)return false;
    if(result.source==='pdf-text')source='本地规则';
    const invoices=documents.filter(d=>d.kind==='invoice');
    if(invoices.length){kind='invoice';add('发票')}
    if(documents.some(d=>d.kind==='receipt'))add('付款凭证');
    if(!tags.size)add(result.historical?'业务票据':'票据待核对');
    if(documents.length>1)add('多张票据');
    if(invoices.some(d=>d.redInvoice))add('红字发票');
    for(const doc of documents){
     const type=short(doc.invoiceType);
     if(/铁路电子客票|铁路客票/.test(type))add('铁路电子客票');
     else if(/专用发票|专票/.test(type))add('专用发票');
     else if(/普通发票|普票/.test(type))add('普通发票');
     if(/电子|数电/.test(type))add('电子票据');
     add(expenseTag(doc.summary));
    }
    break;
   }
   case 'reimbursement':{
    if(result.source==='pdf-text')source='本地规则';
    add('报销凭证');
    const labels=['铁路电子客票','发票','铁路行程凭证','收据 / 小票','付款凭证','订单'];
    if(labels.includes(result.label))add(result.label.split(' / ')[0]);
    if(result.label==='同一附件有多张票据')add('多张票据');
    add(expenseTag(result.fields?.purpose)||expenseTag(result.fields?.category));
    break;
   }
   case 'cost':
   case 'quote':{
    if(result.source==='本地提取')source='本地规则';
    add(kind==='cost'?'制作成本':'项目报价','费用明细');
    for(const item of array(result.rows||result.payload?.items)){
     add(expenseTag(short(item?.category)+' '+short(item?.name)));
     if(tags.size>=5)break;
    }
    break;
   }
   case 'timeline':
    add('制片排期');
    for(const row of array(result.payload?.tasks))add(phases.get(row.phase));
    break;
   case 'terms':add('合同','付款条款');break;
   case 'signature':
    if(!result.model)return false;
    add('合同','签署原件','签章核验');break;
   case 'contract':add('合同模板','字段识别');break;
   case 'statement':
    if(result.source!=='豆包视觉识别')source='本地规则';
    add('财务报表','旧账启用');
    if(result.lines?.length)add('期初余额');
    if(result.ytd)add('利润表');
    break;
   default:return false;
  }
  const saved=analyzed(actor,{id,kind,source,tags:[...tags]});
  if(typeof saved?.catch==='function')saved.catch(()=>{});
  return saved!==false;
 }catch{return false}
}

// Backfill once, on the owner's first visit. No model or attachment reads.
// Accept only explicit successful extraction records tied to an exact file,
// never a matching filename, inferred project relationship or model text.
export function backfillAnalysisTags(store,analyzed,actor,assistantTasks){
 if(!actor?.id||!(actor.isWorkspaceOwner??(actor.username==='admin'))||actor.source!=='local'||!actor.roles?.includes('admin')||typeof analyzed!=='function')return 0;
 const db=store.sqlite;
 let count=0,started=false;
 try{
  const exists=name=>db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
  if(!exists('drive_auto_tags'))return 0;
  const migration='analysis-tags-v1';
  if(exists('drive_migrations')&&db.prepare('SELECT 1 FROM drive_migrations WHERE name=?').get(migration))return 0;
  db.exec('SAVEPOINT backfill_business_tags');started=true;
  const has=db.prepare('SELECT 1 FROM drive_auto_tags WHERE fileId=? LIMIT 1');
  const adopted=exists('drive_adoptions')&&db.prepare('SELECT fileId FROM drive_adoptions WHERE uploadId=?');
  const model=s=>typeof s==='string'&&s.trim()&&!/虚构|测试资料|手动|人工|未识别/.test(s);
  const parse=s=>{try{return JSON.parse(s)}catch{return null}};
  const apply=(id,type,result)=>{
   if(!id||typeof id!=='string'||has.get(id))return;
   const parent=adopted&&adopted.get(id)?.fileId;
   if(parent&&has.get(parent))return;
   if(tagAnalysis(analyzed,actor,id,type,result))count++;
  };
  // Read completed, unsaved invoice results before the more compact proofs.
  if(assistantTasks)try{
   for(const job of assistantTasks.handle(actor,{action:'list'}).tasks){
    if(job.status!=='done'||job.kind!=='receipt')continue;
    const {input,result}=assistantTasks.handle(actor,{action:'detail',id:job.id});
    if(result?.ok&&input?.fileId===result.fileId&&model(result.model))apply(result.fileId,'receipt',result);
   }
  }catch{/* Legacy drafts may already have expired. */}
  if(exists('project_recognition_jobs')){
   const jobs=db.prepare("SELECT file_id,type,result FROM project_recognition_jobs WHERE actor=? AND state='ready' AND result IS NOT NULL ORDER BY updated_at DESC");
   for(const row of jobs.iterate(actor.id)){
    const result=parse(row.result);
    if(model(result?.model)&&['signature','quote','cost','timeline','terms'].includes(row.type))apply(row.file_id,row.type,result);
   }
  }
  const rows=db.prepare("SELECT kind,data FROM ledger_records WHERE owner=? AND (kind IN ('contractTemplate','projectDocument') OR (kind='entry' AND instr(data,'receiptRecognitions')>0))");
  for(const {kind,data} of rows.iterate(OWNER)){
   const record=parse(data);
   if(!record)continue;
   const files=array(record.attachments);
   if(kind==='projectDocument'&&model(record.model)&&files.length===1&&['quote','cost','timeline','terms'].includes(record.documentType))
    apply(files[0]?.id,record.documentType,record);
   if(kind==='contractTemplate'&&model(record.recognition)&&files.some(f=>f?.id===record.fileId))
    apply(record.fileId,'contract',record);
   if(kind==='entry')for(const proof of array(record.receiptRecognitions)){
    if(!model(proof?.model)||!files.some(f=>f?.id===proof.fileId))continue;
    // Saved receipts retain field names, not per-file OCR fields. A generic
    // tag is more accurate than inferring the type from a merged transaction.
    const type=array(proof.appliedFields).includes('invoice')?'invoice':'unknown';
    apply(proof.fileId,'receipt',{source:proof.model,documents:[{kind:type}],historical:true});
   }
  }
  // This marker must survive clearing tags and restarting the workbench.
  db.exec('CREATE TABLE IF NOT EXISTS drive_migrations(name TEXT PRIMARY KEY,appliedAt TEXT NOT NULL)');
  db.prepare('INSERT INTO drive_migrations(name,appliedAt) VALUES(?,?)').run(migration,new Date().toISOString());
  db.exec('RELEASE backfill_business_tags');
  return count;
 }catch{
  if(started)try{db.exec('ROLLBACK TO backfill_business_tags; RELEASE backfill_business_tags')}catch{}
  return 0
 }
}
