// Local detailed diagnosis. Return only enumerated check names and result
// categories. Never serialize IDs, names, values, arbitrary keys or messages.
import {legacyEmptyDelete,receiptCheck} from '../lib/filmledger-portable.mjs';
import {validateRecord,calculate,recordDates,DEFAULTS} from '../lib/ledger.mjs';
import {validateAdvanceCapacity} from '../lib/reimbursement-advances.mjs';
import {vatChoiceErrors} from '../lib/vat-choice.mjs';

function shape(value){
 if(value===null)return 'null';
 if(value===undefined)return 'absent';
 if(Array.isArray(value))return 'array';
 if(typeof value!=='string')return typeof value;
 if(!value)return 'empty';
 if(value.includes('\0'))return 'nul';
 if(value.length>100)return 'long';
 if(/^[\w-]+$/.test(value))return Object.hasOwn(Object.prototype,value)?'reserved':'plain';
 if(/^[\w.:-]+$/.test(value))return 'qualified';
 if(/[\u4e00-\u9fff]/.test(value))return 'unicode';
 return 'other';
}
const rules=[
 [/编号无效/,'id'],[/单据号已存在/,'duplicateDocument'],[/已登记|已存在/,'duplicate'],
 [/业务日期早于/,'startDate'],[/日期|年月|月份|有效期/,'date'],[/往来|合作方/,'contact'],
 [/附件|原件|凭证/,'file'],[/项目类别/,'category'],[/项目/,'project'],[/税/,'tax'],
 [/模板|合同/,'contract'],[/分录|借贷/,'posting'],[/金额|合计/,'amount'],[/填写|请选择/,'mandatory']
];
const known=new Set(['projectPlan','projectDocument','contractTemplate','contract','contractEvent',
 'projectAddon','businessLink','projectReimbursement','workReminder','entry','project','contact',
 'employee','payroll','labor','asset','settings','adjustment','taxPeriod','close','opening']);
const validText=(s,max)=>typeof s==='string'&&!!s&&s.length<=max&&!s.includes('\0');
export function diagnose(data){
 const flags=new Set(),alarm=s=>flags.add(s);
 const seen=new Set(),receipts=receiptCheck();
 const hasId=(key,s)=>{
  const type=shape(s);
  if(type!=='plain')alarm(key+'.'+type);
 };
 const list=key=>Array.isArray(data?.[key])?data[key]:[];
 const records=list('records');
 for(const a of list('audit')){
  hasId('audit.id',a?.id);
  if(seen.has(a?.id))alarm('audit.duplicate');
  seen.add(a?.id);
  if(!validText(a?.at,64)||!Number.isFinite(Date.parse(a.at)))alarm('audit.time.'+shape(a?.at));
  if(!validText(a?.action,8192))alarm('audit.action.'+shape(a?.action));
  hasId('audit.reference',a?.record_id);
  if(!a?.record_id&&a?.recordId)alarm('audit.camelCase');
  if(a?.id?.startsWith?.('finlink_')||/^fin_[a-f0-9]{64}$/.test(a?.record_id))alarm('external.link');
  if(legacyEmptyDelete(a))continue;
  for(const side of ['before','after']){
   const value=a?.[side];
   if(value===null)continue;
   if(!validText(value,4000000)){alarm('audit.'+side+'.'+shape(value));continue}
   try{
    const parsed=JSON.parse(value,(key,v)=>{
     if(['__proto__','constructor','prototype'].includes(key)||typeof v==='number'&&!Number.isFinite(v))alarm('audit.unsafe');
     return v;
    });
    if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))alarm('audit.'+side+'.json-'+shape(parsed));
    if(!receipts.accept(parsed,a?.record_id))alarm('external.envelope');
   }catch{alarm('audit.'+side+'.nonJson')}
  }
 }
 seen.clear();
 const attachments=new Set(list('uploads').map(x=>x?.id));
 for(const r of records){
  const family=known.has(r?.kind)?r.kind:'unknown';
  hasId('row.'+family+'.id',r?.id);
  if(seen.has(r?.id))alarm('row.duplicate');
  seen.add(r?.id);
  if(!validText(r?.kind,50))alarm('row.kind.'+shape(r?.kind));
  if(family==='unknown')alarm('row.unknown');
  if((r?.kind==='settings')!==(r?.id==='settings'))alarm('row.settings.key');
  if(r?.kind==='taxPeriod'&&r.id!=='tax-'+r.month||r?.kind==='close'&&r.id!=='close-'+r.month)alarm('row.month.key');
  if(r?.kind==='projectReimbursement'&&!Array.isArray(r.lines))alarm('row.lines.'+shape(r?.lines));
  if(r?.opcOrderId||r?.crmOpportunityId||r?.driveId||r?.driveFileId||!receipts.accept(r,r?.id)||/^fin_[a-f0-9]{64}$/.test(r?.id))alarm('external.link');
  if(Array.isArray(r?.attachments)&&r.attachments.some(a=>!attachments.has(a?.id)))alarm('row.attachment');
  try{
   for(const error of validateRecord(r,records)){
    const category=rules.find(([pattern])=>pattern.test(error))?.[1]||'other';
    alarm('business.'+family+'.'+category);
   }
  }catch{alarm('business.'+family+'.shape')}
 }
 if(!records.some(r=>r?.kind==='settings'))alarm('row.noSettings');
 if(records.some(r=>r?.kind==='settings'&&r.id!=='settings'))alarm('row.settings.alternate');
 try{
  if(validateAdvanceCapacity(records).length)alarm('business.advance');
  if(vatChoiceErrors([],records,[]).length)alarm('business.vat');
  const latest=records.flatMap(recordDates).sort().at(-1)||DEFAULTS.startDate;
  const {people}=calculate(records,latest.slice(0,7));
  if([...people.payroll,...people.labor].some(r=>!Number.isSafeInteger(r.net)||r.net<0))alarm('business.net');
 }catch{alarm('business.calculation')}
 return [...flags].sort();
}
