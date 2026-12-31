// Project management metadata never creates accounting journals.

export const LIFECYCLE_KINDS=['projectPlan','projectDocument'];
export const PHASES=['creative','preproduction','shoot','edit','finish','delivery','custom'];
export const ANCHORS=['shootStart','shootEnd','editLock','plannedDelivery','actualDelivery','acceptedAt','invoiceAt','signedAt','manual'];
export const PRESETS=[
 {id:'client_deposit',name:'客户预付款（开拍前）',category:'receivable',anchor:'shootStart',offsetDays:-1},
 {id:'client_balance',name:'客户尾款（交付后）',category:'receivable',anchor:'actualDelivery',offsetDays:30},
 {id:'acceptance_balance',name:'客户尾款（验收后）',category:'receivable',anchor:'acceptedAt',offsetDays:30},
 {id:'invoice_acceptance',name:'验收且收票后付款',category:'receivable',anchor:'acceptedAt',conditions:['invoiceAt'],offsetDays:30},
 {id:'supplier_deposit',name:'供应商预付款',category:'payable',anchor:'shootStart',offsetDays:-1},
 {id:'supplier_balance',name:'供应商尾款',category:'payable',anchor:'acceptedAt',offsetDays:30},
 {id:'issue_invoice',name:'交付后开票',category:'invoice',anchor:'actualDelivery',offsetDays:0},
 {id:'acceptance',name:'交付与验收确认',category:'acceptance',anchor:'plannedDelivery',offsetDays:0},
 {id:'custom',name:'自定义履约节点',category:'custom',anchor:'manual',offsetDays:0}
];
const clone=x=>JSON.parse(JSON.stringify(x)),txt=(v,n=400)=>typeof v==='string'?v.trim().slice(0,n):'',fail=m=>{throw Object.assign(Error(m),{status:400})};
export const validDate=d=>typeof d==='string'&&/^20\d{2}-\d{2}-\d{2}$/.test(d)&&!isNaN(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
export function moneyCents(v,{optional=false}={}){if(optional&&(v===null||v===undefined||v===''))return null;const s=String(v??'');if(!/^\d+(\.\d{1,2})?$/.test(s)||Number(s)>1e10)fail('金额须为非负数，最多两位小数');const [a,b='']=s.split('.');return Number(a)*100+Number((b+'00').slice(0,2));}
const centOK=n=>Number.isSafeInteger(n)&&n>=0&&n<=1e12;
export function emptyPlan(projectId){return {id:'plan-'+projectId,kind:'projectPlan',projectId,tasks:[],nodes:[],activeDocuments:{timeline:'',quote:'',costs:{},terms:{}},anchors:{},contractAnchors:{},calendar:{holidays:[],workdays:[]},budget:{revision:0,basis:'book_cost',lines:[],history:[],etcCents:0},commitments:[],allocations:[],remindersEnabled:true,mutations:[]};}
export function addDays(day,offset,mode='calendar',calendar={}){if(!validDate(day)||!Number.isInteger(offset)||Math.abs(offset)>3660)return '';let d=new Date(day+'T12:00:00Z'),left=Math.abs(offset),step=Math.sign(offset);for(let i=0;left&&i<20000;i++){d.setUTCDate(d.getUTCDate()+step);const key=d.toISOString().slice(0,10);const working=(calendar.workdays||[]).includes(key)||(![0,6].includes(d.getUTCDay())&&!(calendar.holidays||[]).includes(key));if(mode!=='working'||working)left--;}return left?'':d.toISOString().slice(0,10);}
function taskKey(t,index=0){const value=[txt(t.title).toLowerCase().replace(/\s/g,''),t.phase,txt(t.location),index].join('|');let a=2166136261,b=5381;for(let i=0;i<value.length;i++){a=Math.imul(a^value.charCodeAt(i),16777619);b=Math.imul(b,33)^value.charCodeAt(i);}return (a>>>0).toString(16).padStart(8,'0')+(b>>>0).toString(16).padStart(8,'0');}
export const MAX_EXPENSE_ITEMS = 4000;
export const MAX_PROJECT_RECORD_CHARS = 1800000;
export const MAX_PROJECT_RECORD_BYTES = 2400000;

function cleanText(value, limit = 400) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

function parseContainer(value) {
  if (typeof value !== 'string') return value;
  const source = value.trim();
  if (source.length > 2000000 || !(source.startsWith('{') || source.startsWith('['))) return value;
  try { return JSON.parse(source); } catch { return value; }
}

// Models sometimes return a single object, a named map, or a JSON-encoded list.
export function extractionRows(value, fields, labelField) {
  const parsed = parseContainer(value);
  if (Array.isArray(parsed)) return parsed.filter(row => row && typeof row === 'object' && !Array.isArray(row));
  if (!parsed || typeof parsed !== 'object') return [];
  if (fields.some(key => Object.hasOwn(parsed, key))) return [parsed];
  return Object.entries(parsed).flatMap(([key, row]) => {
    if (row && typeof row === 'object' && !Array.isArray(row)) return [{[labelField]: key, ...row}];
    return [];
  });
}

export function extractionWarnings(value) {
  const result = [];
  function visit(item, depth) {
    if (result.length >= 40 || depth > 3) return;
    const parsed = parseContainer(item);
    if (typeof parsed === 'string') {
      const line = cleanText(parsed, 600);
      if (line) result.push(line);
    } else if (Array.isArray(parsed)) {
      for (const child of parsed.slice(0, 40)) visit(child, depth + 1);
    } else if (parsed && typeof parsed === 'object') {
      for (const child of Object.values(parsed).slice(0, 40)) visit(child, depth + 1);
    }
  }
  visit(value, 0);
  return [...new Set(result)];
}

function optionalNumber(value, maximum = 1000000) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const source = String(value).trim();
  if (!/^\d+(?:\.\d+)?$/.test(source)) return null;
  const number = Number(source);
  return Number.isFinite(number) && number <= maximum ? number : null;
}

function sourceMoney(value, allowMissing) {
  if (typeof value === 'string') {
    value = value.trim().replace(/^(?:人民币|RMB|CNY|[¥￥])\s*/i, '').replace(/\s*元$/, '');
    if (/^\d{1,3}(?:[,，]\d{3})+(?:\.\d{1,2})?$/.test(value)) value = value.replace(/[,，]/g, '');
  }
  try { return moneyCents(value, {optional: allowMissing}); } catch { return null; }
}

const anchorLabels = new Map([
  ['开拍','shootStart'], ['开始拍摄','shootStart'], ['拍摄结束','shootEnd'],
  ['实际交付','actualDelivery'], ['交付','actualDelivery'], ['交片','actualDelivery'],
  ['验收','acceptedAt'], ['验收通过','acceptedAt'], ['通过验收','acceptedAt'], ['验收合格','acceptedAt'],
  ['实际验收','acceptedAt'], ['签约','signedAt'], ['合同签署','signedAt'], ['签订合同','signedAt'],
  ['收票','invoiceAt'], ['收到发票','invoiceAt']
]);

function recognizedAnchor(value) {
  const label = cleanText(value, 160);
  return ANCHORS.includes(label) ? label : anchorLabels.get(label) || '';
}

function clauseConditions(value) {
  const parsed = parseContainer(value);
  const entries = Array.isArray(parsed) ? parsed : typeof parsed === 'string' ? parsed.split(/[,，、;；\n]/) : [];
  return [...new Set(entries.map(v => cleanText(v, 160)).filter(Boolean))].slice(0, 10);
}

export function extractionInput(payload) {
  const input = clone(payload);
  const yuan = cents => cents == null ? null : (cents / 100).toFixed(2);
  if (input.items) {
    input.items = input.items.map(row => ({...row, unitPrice: yuan(row.unitPriceCents), amount: yuan(row.amountCents)}));
  }
  if (input.totals) input.totals = input.totals.map(row => ({...row, amount: yuan(row.amountCents)}));
  if (input.clauses) input.clauses = input.clauses.map(row => ({...row, amount: yuan(row.amountCents)}));
  return input;
}

export function normalizeExtraction(raw, type, {modelResult = false} = {}) {
  raw = parseContainer(raw);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !['timeline','quote','cost','terms'].includes(type)) {
    fail('豆包未返回可核对的项目资料');
  }
  if (modelResult && raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data)) {
    raw = {...raw, ...raw.data};
  }
  const result = {
    documentType: type, title: cleanText(raw.title, 240),
    warnings: extractionWarnings(raw.warnings ?? raw.warning), sourceNote: cleanText(raw.sourceNote, 2000)
  };
  if (type === 'timeline') {
    const tasks = extractionRows(raw.tasks ?? raw.milestones, ['title','name','startDate'], 'title');
    if (!tasks.length || tasks.length > 300) fail('排期需有1—300个节点，请核对原件后重试');
    const seen = new Map();
    result.tasks = tasks.map((row, index) => {
      const title = cleanText(row.title ?? row.name, 240);
      if (!title) fail('排期节点缺少名称，请核对原件');
      const phase = PHASES.includes(row.phase) ? row.phase : 'custom';
      let startDate = cleanText(row.startDate, 10);
      let endDate = cleanText(row.endDate, 10) || startDate;
      if ((startDate && !validDate(startDate)) || (endDate && !validDate(endDate)) || (startDate && endDate < startDate)) {
        if (!modelResult) fail('排期日期无效，请核对来源');
        result.warnings.push(title + '的日期需要确认');
        startDate = '';
        endDate = '';
      }
      const base = {title, phase, location: cleanText(row.location, 200)};
      const key = taskKey(base);
      const ordinal = seen.get(key) || 0;
      seen.set(key, ordinal + 1);
      return {
        ...base, id: 'task-' + crypto.randomUUID(), sourceKey: taskKey(base, ordinal),
        startDate, endDate, source: cleanText(row.source, 1500), dateMeaning: 'planned_window',
        actualDate: '', done: false, archived: false, overrides: {}, order: index
      };
    });
    result.declaredShootDays = Number.isInteger(raw.declaredShootDays) && raw.declaredShootDays > 0 ? raw.declaredShootDays : null;
    result.warnings.push('日期范围为计划窗口，FA或交片节点需另行确认实际交付和验收。');
  } else if (type === 'quote' || type === 'cost') {
    const items = extractionRows(raw.items ?? raw.lineItems ?? raw.details, ['name','item','amount'], 'name');
    if (items.length > MAX_EXPENSE_ITEMS) fail('单份资料支持最多' + MAX_EXPENSE_ITEMS + '条费用明细');
    if (!modelResult && (!Array.isArray(raw.items) || items.length !== raw.items.length)) {
      fail('费用明细未完整载入，请重新打开资料核对');
    }
    result.currency = cleanText(raw.currency, 12) || 'CNY';
    if (result.currency !== 'CNY') result.warnings.push('非人民币资料须人工换算后才能建立人民币预算。');
    const ids = new Set();
    result.items = items.map((row, index) => {
      const name = cleanText(row.name ?? row.item, 240);
      if (!name) {
        if (!modelResult) fail('费用行缺少名称');
        result.warnings.push('有费用行缺少名称，已保留供人工核对。');
      }
      let id = cleanText(row.id, 80) || 'line-' + (index + 1);
      if (ids.has(id)) id = 'line-' + (index + 1) + '-' + crypto.randomUUID();
      ids.add(id);
      const amount = modelResult ? sourceMoney(row.amount, true) : moneyCents(row.amount, {optional: true});
      const unitPrice = modelResult ? sourceMoney(row.unitPrice, true) : moneyCents(row.unitPrice, {optional: true});
      const taxRate = optionalNumber(row.taxRate, 100);
      if (!modelResult && row.taxRate != null && row.taxRate !== '' && taxRate === null) fail('费用税率无效，请核对来源');
      return {
        id, category: cleanText(row.category, 100) || '未分类',
        categoryCode: cleanText(row.categoryCode, 12), sheet: cleanText(row.sheet, 80),
        name: name || '待核对费用行 ' + (index + 1), unit: cleanText(row.unit, 24),
        quantity: optionalNumber(row.quantity), days: optionalNumber(row.days),
        unitPriceCents: unitPrice, amountCents: amount, taxRate,
        source: cleanText(row.source, 500), note: cleanText(row.note, 800)
      };
    });
    result.totals = extractionRows(raw.totals ?? raw.summary, ['label','amount'], 'label').slice(0, 80)
      .flatMap((row, index) => {
        const amount = modelResult ? sourceMoney(row.amount, true) : moneyCents(row.amount, {optional:true});
        if (amount === null) {
          result.warnings.push('有汇总金额需要人工核对。');
          return [];
        }
        return [{
          id: 'total-' + index, label: cleanText(row.label, 140) || '原文金额',
          amountCents: amount, taxIncluded: typeof row.taxIncluded === 'boolean' ? row.taxIncluded : null,
          source: cleanText(row.source, 500)
        }];
      });
    if (!result.items.length) result.warnings.push('本次没有找到费用明细，请核对原件。');
    if (!result.totals.length) result.warnings.push('请核对原件并补充采用总额。');
  } else {
    const clauses = extractionRows(raw.clauses ?? raw.paymentTerms ?? raw.terms ?? raw['付款条款'],
      ['title','source','text','evidence','clause','原文'], 'title');
    if (clauses.length > 120) fail('合同节点过多，请核对需要管理的履约条款');
    result.clauses = clauses.flatMap((row, index) => {
      const source = cleanText(row.source ?? row.evidence ?? row.text ?? row.clause ?? row['原文'], 3000);
      if (!source) return [];
      const rawAnchor = cleanText(row.anchor ?? row['日期基准'], 160);
      const anchor = recognizedAnchor(rawAnchor) || 'manual';
      const conditions = clauseConditions(row.conditions);
      const resolved = [...new Set(conditions.map(recognizedAnchor).filter(key => key && key !== 'manual' && key !== anchor))];
      const unresolved = conditions.filter(value => !recognizedAnchor(value));
      const reviewNote = [...new Set([cleanText(row.reviewNote, 600),
        rawAnchor && !recognizedAnchor(rawAnchor) ? '核对日期基准：' + rawAnchor : '', ...unresolved].filter(Boolean))]
        .join('；').slice(0, 600);
      const offset = /^-?\d+$/.test(String(row.offsetDays ?? '').trim()) ? Number(row.offsetDays) : null;
      const percent = optionalNumber(typeof row.percent === 'string' ? row.percent.replace(/[%％]$/, '').trim() : row.percent, 100);
      return [{
        id: 'clause-' + index, title: cleanText(row.title ?? row['名称'], 200) || '履约条款 ' + (index + 1),
        source, preset: PRESETS.some(preset => preset.id === row.preset) ? row.preset : 'custom',
        anchor, conditions: resolved, offsetDays: offset !== null && Math.abs(offset) <= 3660 ? offset : null,
        calendarMode: row.calendarMode === 'working' ? 'working' : 'calendar',
        percent, amountCents: sourceMoney(row.amount, true), reviewNote,
        reviewRequired: true
      }];
    });
    if (!result.clauses.length) result.warnings.push('原件中未识别到明确的履约条款，可查看原件并手动添加节点。');
    result.warnings.push('请核对条款原文。缺失的期限、付款比例和前提需手动确认。');
  }
  result.warnings = [...new Set(result.warnings)].slice(0, 60);
  return result;
}

export function reconcileDocument(payload) {
  const warnings = extractionWarnings(payload.warnings);
  const items = payload.items || [];
  let known = 0;
  let unknown = 0;
  let mismatches = 0;
  for (const row of items) {
    if (!Number.isFinite(row.amountCents)) unknown++;
    else known += row.amountCents;
    if (![row.amountCents, row.quantity, row.days, row.unitPriceCents].every(Number.isFinite)) continue;
    const expected = Math.round(row.quantity * row.days * row.unitPriceCents);
    if (Math.abs(expected - row.amountCents) <= 1) continue;
    if (++mismatches <= 12) warnings.push(row.name + '的数量×天数×单价与金额不一致。');
  }
  if (mismatches > 12) warnings.push('另有' + (mismatches - 12) + '条金额与乘积不同，请对照原表。');
  const totals = payload.totals || [];
  if (new Set(totals.map(t => t.amountCents)).size > 1) warnings.push('请选择适用的合计金额及税口径。');
  if (unknown) warnings.push('有' + unknown + '条费用金额待核对。');
  return {lineSumCents: known, unknownLines: unknown, totalCandidates: totals, warnings: [...new Set(warnings)]};
}
export function mergeTimeline(plan,payload,{replaceManual=false}={}){
 const old=plan.tasks||[],byKey=new Map(old.filter(t=>!t.archived&&t.sourceKey).map(t=>[t.sourceKey,t])),used=new Set(),diff={added:[],changed:[],removed:[],conflicts:[]};
 const tasks=payload.tasks.map(src=>{const previous=byKey.get(src.sourceKey);if(!previous){diff.added.push(src);return clone(src);}used.add(previous.id);const next={...clone(previous),archived:false};for(const k of ['title','phase','location','startDate','endDate','source']){if(previous[k]===src[k])continue;if(previous.overrides?.[k]&&!replaceManual){diff.conflicts.push({id:previous.id,title:previous.title,field:k,kept:previous[k],proposed:src[k]});}else{diff.changed.push({id:previous.id,title:previous.title,field:k,before:previous[k],after:src[k]});next[k]=src[k];}}return next;});
 for(const t of old){if(used.has(t.id)||tasks.some(x=>x.id===t.id))continue;if(t.manual||Object.keys(t.overrides||{}).length){tasks.push(clone(t));if(!t.manual&&!t.archived)diff.conflicts.push({id:t.id,title:t.title,field:'removed',kept:'保留人工调整节点',proposed:'新版本未出现'});}else{tasks.push({...clone(t),archived:true});if(!t.archived)diff.removed.push(t);}}
 return {tasks,diff};
}
export function anchorsFor(plan,records=[]){
 const tasks=(plan.tasks||[]).filter(t=>!t.archived),min=a=>a.filter(validDate).sort()[0]||'',max=a=>a.filter(validDate).sort().at(-1)||'';
 return {shootStart:min(tasks.filter(t=>t.phase==='shoot').map(t=>t.startDate)),shootEnd:max(tasks.filter(t=>t.phase==='shoot').map(t=>t.endDate||t.startDate)),editLock:max(tasks.filter(t=>t.phase==='edit'&&/定剪|锁画|锁剪/.test(t.title)).map(t=>t.endDate||t.startDate)),plannedDelivery:max(tasks.filter(t=>t.phase==='delivery').map(t=>t.endDate||t.startDate)),...plan.anchors};
}
export function resolveNode(node,plan,records=[]){
 const contract=records.find(r=>r.kind==='contract'&&r.id===node.contractId),anchors={...anchorsFor(plan,records),...(plan.contractAnchors?.[node.contractId]||{})};
 if(contract?.signDate)anchors.signedAt=contract.signDate;
 const invoices=records.filter(r=>r.kind==='contractEvent'&&r.contractId===node.contractId&&r.eventType==='invoice'&&r.status==='有效'&&r.color!=='红字').map(r=>r.date).filter(validDate).sort();if(invoices.length)anchors.invoiceAt=invoices.at(-1);
 let dueDate=node.dueOverride||'',waiting=[];const required=[node.anchor,...(node.conditions||[])].filter(x=>x&&x!=='manual');
 if(!dueDate){if(node.anchor==='manual')dueDate=node.manualDate||'';else{waiting=required.filter(k=>!validDate(anchors[k]));if(!waiting.length){const latest=required.map(k=>anchors[k]).sort().at(-1);dueDate=addDays(latest,node.offsetDays||0,node.calendarMode,plan.calendar);}}}
 let amountCents=node.amountCents??null;if(node.amountMode==='percent')amountCents=contract?Math.round(moneyCents(contract.amount)*Math.round(Number(node.percent)*100)/10000):null;
 const refundTypes=node.category==='receivable'?['refund_client','refund_advance']:['refund_vendor'];
 const refunds=records.filter(r=>r.kind==='entry'&&r.projectId===plan.projectId&&refundTypes.includes(r.type)&&(!contract||r.contactId===contract.contactId));
 const refundReview=refunds.some(r=>(plan.nodes||[]).flatMap(n=>n.entryAllocations||[]).filter(a=>a.entryId===r.id).reduce((s,a)=>s+a.amountCents,0)<moneyCents(r.amount));
 const allocated=(node.entryAllocations||[]).reduce((s,x)=>s+(refundTypes.includes(records.find(r=>r.id===x.entryId)?.type)?-1:1)*x.amountCents,0),financial=['receivable','payable'].includes(node.category);
 return {...node,dueDate:validDate(dueDate)?dueDate:'',waiting,amountCents,allocatedCents:allocated,refundReview,settlementStatus:refundReview&&financial?'review_refund':financial&&amountCents!==null?(allocated>=amountCents?'paid':allocated>0?'partial':'unmatched'):'not_applicable',dateBasis:node.dueOverride?'manual_override':required.some(k=>['actualDelivery','acceptedAt','invoiceAt'].includes(k))?'actual_condition':'planned',overdue:!!dueDate&&dueDate<new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'})&&node.status!=='done'};
}
export function lifecycleReminders(records){const dated=[],unscheduled=[];for(const p of records.filter(r=>r.kind==='projectPlan'&&r.remindersEnabled!==false)){const project=records.find(r=>r.kind==='project'&&r.id===p.projectId);if(!project||project.status==='已归档')continue;for(const n of p.nodes||[]){if(n.status==='cancelled'||n.remindersMuted)continue;const r=resolveNode(n,p,records),financial=['receivable','payable'].includes(n.category);if(financial?r.settlementStatus==='paid':n.status==='done')continue;const row={key:'project:'+p.projectId+':business:'+n.id,recordId:p.id,type:n.category,title:project.name+' · '+n.title,dueDate:r.dueDate,note:['商务履约（与制片排期分开）',r.amountCents!==null?'节点金额 ¥'+(r.amountCents/100).toFixed(2):'金额待确认',r.waiting.length?'等待条件：'+r.waiting.join('、'):'',n.source||'',r.refundReview?'存在退款，请重新核对收付款分配':'',n.status==='done'&&financial?'已完成跟进，但实际收付款尚未匹配':''].filter(Boolean).join('；')};(r.dueDate?dated:unscheduled).push(row);}for(const t of p.tasks||[]){if(t.archived||t.done||!t.remind)continue;const row={key:'project:'+p.projectId+':production:'+t.id,recordId:p.id,type:'production',title:project.name+' · '+t.title,dueDate:t.endDate||t.startDate,note:'制片排期计划窗口；不代表实际交付或收付款。'};(validDate(row.dueDate)?dated:unscheduled).push(row);}}return {dated,unscheduled};}
export function costEvidenceCents(r,records=[]){if(!r)return 0;if(r.kind==='asset'){const dates=records.flatMap(x=>['entry','labor','adjustment'].includes(x.kind)?[x.date]:x.kind==='payroll'?[x.month+'-01',x.payDate]:x.kind==='asset'?[x.useDate]:x.kind==='project'?[x.completionDate]:x.kind==='taxPeriod'?[x.month+'-01']:[]).filter(validDate).sort();const last=(dates.at(-1)||new Date().toISOString().slice(0,10)).slice(0,7);const index=d=>Number(d.slice(0,4))*12+Number(d.slice(5,7));const months=Math.max(0,Math.min(Number(r.life)||36,index(last)-index(r.useDate),r.disposeDate?index(r.disposeDate)-index(r.useDate):Infinity));const base=moneyCents(r.original)-moneyCents(r.residual||0);return Math.min(base,Math.round(base/(Number(r.life)||36))*months); }if(r.kind==='labor')return moneyCents(r.gross||0);if(r.kind==='payroll')return moneyCents(r.gross||0)+moneyCents(r.employerSocial||0)+moneyCents(r.employerFund||0);if(r.kind==='adjustment')return (r.lines||[]).filter(l=>l.account==='1405').reduce((s,l)=>s+moneyCents(l.debit||0)-moneyCents(l.credit||0),0);if(r.kind==='entry'){if(r.type==='transfer_vat')return moneyCents(r.amount);if(!['vendor_ap','vendor_bank','settle_prepay','producer_expense','employee_expense','expense_bank'].includes(r.type))return 0;const amount=moneyCents(r.amount),vat=r.vat!==''&&r.vat!==undefined?moneyCents(r.vat):Math.round(amount*(Number(r.rate)||0)/(100+(Number(r.rate)||0)));return amount-(r.deductible?vat:0);}return 0;}
export function validateLifecycle(record,records=[]){
 if(!LIFECYCLE_KINDS.includes(record.kind))return [];const errors=[],need=(yes,m)=>{if(!yes)errors.push(m);};
 need(records.some(r=>r.kind==='project'&&r.id===record.projectId),'全周期资料必须关联有效项目');
 if(record.kind==='projectDocument'){
  need(['timeline','quote','cost','terms'].includes(record.documentType),'项目资料类型无效');need(record.payload?.documentType===record.documentType,'项目资料内容类型不符');need(/^[a-f0-9]{64}$/.test(record.sha256||''),'原件校验值缺失');need(record.attachments?.length===1,'请保留项目资料原件');need(typeof record.model==='string'&&record.model.length>0,'需记录豆包识别来源');need(Number.isInteger(record.version)&&record.version>0,'资料版本无效');
  if(record.documentType==='timeline')need(Array.isArray(record.payload.tasks)&&record.payload.tasks.length<=300,'排期节点无效');
  if(['quote','cost'].includes(record.documentType)){need(centOK(record.acceptedTotalCents),'请确认本次采用的总金额');need(record.payload.items?.length<=MAX_EXPENSE_ITEMS,'费用行过多');}
  if(record.previousId)need(records.some(r=>r.kind==='projectDocument'&&r.projectId===record.projectId&&r.id===record.previousId&&r.documentType===record.documentType&&(r.contactId||'')===(record.contactId||'')&&(r.contractId||'')===(record.contractId||'')),'上一版本不属于当前项目和资料类型');
  if(record.documentType==='cost')need(!!record.contactId,'成本表需关联供应商');if(record.documentType==='terms')need(records.some(r=>r.kind==='contract'&&r.projectId===record.projectId&&r.id===record.contractId),'付款条款需关联合同');
  if(record.contactId)need(records.some(r=>r.kind==='contact'&&r.id===record.contactId),'供应商不存在');
   try{const normalized=normalizeExtraction(extractionInput(record.payload),record.documentType);if(normalized.items)need(normalized.items.length===record.payload.items.length,'费用明细无效');}catch(e){errors.push(e.message);}
 }else{
  need(record.id==='plan-'+record.projectId,'项目全周期记录编号不匹配');for(const key of ['tasks','nodes','commitments','allocations'])need(Array.isArray(record[key]),'项目计划列表缺失：'+key);
  need((record.tasks||[]).length<=600&&(record.nodes||[]).length<=100,'排期或商务节点过多');
  const ids=new Set();for(const t of record.tasks||[]){need(t.id&&!ids.has(t.id),'制片节点编号重复');ids.add(t.id);need(txt(t.title,240)===t.title&&!!t.title,'制片节点名称无效');need(t.assigneeId==null||typeof t.assigneeId==='string'&&t.assigneeId.length<=120,'负责人编号无效');need(t.tentative==null||typeof t.tentative==='boolean','排期确认状态无效');need(PHASES.includes(t.phase),'制片阶段无效');need((!t.startDate||validDate(t.startDate))&&(!t.endDate||validDate(t.endDate))&&(!t.startDate||!t.endDate||t.startDate<=t.endDate),'制片节点日期无效');need(!t.actualDate||validDate(t.actualDate),'实际节点日期无效');}
  const nodeIds=new Set(),allocations=new Map();
  for(const n of record.nodes||[]){need(n.id&&!nodeIds.has(n.id),'商务节点编号重复');nodeIds.add(n.id);need(!!txt(n.title,240),'商务节点名称缺失');need(ANCHORS.includes(n.anchor),'商务日期基准无效');need(['receivable','payable','invoice','acceptance','custom'].includes(n.category),'商务节点类型无效');need(Number.isInteger(n.offsetDays)&&Math.abs(n.offsetDays)<=3660,'商务日期偏移无效');need(['calendar','working'].includes(n.calendarMode),'请选择自然日或工作日');need(['open','done','cancelled'].includes(n.status),'商务节点状态无效');need((n.conditions||[]).length<=5&&(n.conditions||[]).every(k=>ANCHORS.includes(k)&&k!=='manual'),'商务前提无效');for(const d of [n.manualDate,n.dueOverride])need(!d||validDate(d),'商务截止日期无效');if(n.contractId)need(records.some(c=>c.kind==='contract'&&c.projectId===record.projectId&&c.id===n.contractId),'履约合同不属于当前项目');need(n.amountCents===null||centOK(n.amountCents),'商务金额无效');if(n.amountMode==='percent')need(n.contractId&&Number.isFinite(n.percent)&&n.percent>=0&&n.percent<=100,'比例节点需关联合同和有效比例');
   need(['fixed','percent'].includes(n.amountMode),'金额口径无效');need(Array.isArray(n.entryAllocations)&&n.entryAllocations.length<=100,'匹配流水过多');
   const contract=records.find(c=>c.kind==='contract'&&c.id===n.contractId);for(const a of n.entryAllocations||[]){const entry=records.find(r=>r.kind==='entry'&&r.id===a.entryId),types=n.category==='receivable'?['sale_bank','receive_ar','receive_advance','refund_client','refund_advance']:['vendor_bank','pay_vendor','prepay_vendor','refund_vendor'];need(entry&&entry.projectId===record.projectId&&types.includes(entry.type)&&(!contract||entry.contactId===contract.contactId),'收付款匹配需与项目、方向及合同合作方一致');need(centOK(a.amountCents)&&a.amountCents>0,'收付款匹配金额无效');allocations.set(a.entryId,(allocations.get(a.entryId)||0)+a.amountCents);}
  }
  for(const [id,amount]of allocations){const e=records.find(x=>x.id===id);need(e&&amount<=moneyCents(e.amount),'商务节点累计匹配超过实际收付款');}
  for(const [id,events]of Object.entries(record.contractAnchors||{})){need(records.some(r=>r.kind==='contract'&&r.projectId===record.projectId&&r.id===id),'实际事件关联合同无效');for(const [key,value]of Object.entries(events||{}))need(['actualDelivery','acceptedAt','invoiceAt','signedAt'].includes(key)&&(!value||validDate(value)),'合同实际事件日期无效');}
  for(const [key,value]of Object.entries(record.anchors||{}))need(ANCHORS.includes(key)&&(!value||validDate(value)),'项目实际基准日期无效');
  if(record.removedDocumentIds!==undefined){
   const ids=record.removedDocumentIds;
   need(Array.isArray(ids)&&ids.length<=2000&&new Set(ids).size===ids.length&&
    ids.every(id=>records.some(doc=>doc.kind==='projectDocument'&&doc.projectId===record.projectId&&doc.id===id)),
    '删除的资料版本编号无效');
  }
  for(const ref of [record.activeDocuments?.timeline,record.activeDocuments?.quote,...Object.values(record.activeDocuments?.costs||{}),...Object.values(record.activeDocuments?.terms||{})].filter(Boolean))need((!Array.isArray(record.removedDocumentIds)||!record.removedDocumentIds.includes(ref))&&records.some(d=>d.kind==='projectDocument'&&d.id===ref&&d.projectId===record.projectId),'当前资料版本不存在或不属于本项目');
  for(const k of ['holidays','workdays'])need(Array.isArray(record.calendar?.[k])&&record.calendar[k].length<=2000&&record.calendar[k].every(validDate),'工作日历日期无效');
  need((record.commitments||[]).length<=500&&(record.allocations||[]).length<=1000,'成本承诺或归集过多');
  if(record.activeDocuments?.timeline)need(records.some(d=>d.id===record.activeDocuments.timeline&&d.documentType==='timeline'),'当前排期资料类型不符');if(record.activeDocuments?.quote)need(records.some(d=>d.id===record.activeDocuments.quote&&d.documentType==='quote'),'当前报价类型不符');for(const [contactId,id]of Object.entries(record.activeDocuments?.costs||{}))need(records.some(d=>d.id===id&&d.documentType==='cost'&&d.contactId===contactId),'当前成本资料与供应商不符');for(const [contractId,id]of Object.entries(record.activeDocuments?.terms||{}))need(records.some(d=>d.id===id&&d.documentType==='terms'&&d.contractId===contractId),'当前条款资料与合同不符');
  need(record.budget?.basis==='book_cost','费控须使用一致的账务成本口径');const lines=record.budget?.lines||[];need(lines.length<=MAX_EXPENSE_ITEMS,'预算行过多');const budgetIds=new Set();for(const l of lines){need(l.id&&!budgetIds.has(l.id)&&!!txt(l.name,240),'预算行编号或名称无效');budgetIds.add(l.id);need(centOK(l.amountCents),'预算金额无效');}need(centOK(record.budget?.etcCents||0),'剩余未承诺估算无效');
  const commitmentIds=new Set();for(const c of record.commitments||[]){need(c.id&&!commitmentIds.has(c.id)&&!!txt(c.name,240),'成本承诺编号或名称无效');commitmentIds.add(c.id);if(c.contactId)need(records.some(r=>r.kind==='contact'&&r.id===c.contactId),'成本承诺供应商不存在');need(c.id&&['approved','draft','cancelled'].includes(c.status)&&centOK(c.amountCents)&&centOK(c.settledCents||0)&&(c.settledCents||0)<=c.amountCents,'成本承诺金额或状态无效');if(c.lineId)need(budgetIds.has(c.lineId),'成本承诺对应预算行不存在');}
  const allocIds=new Set();for(const a of record.allocations||[]){need(a.id&&!allocIds.has(a.id),'费用归集编号重复');allocIds.add(a.id);if(a.commitmentId)need(record.commitments.some(c=>c.id===a.commitmentId&&c.lineId===a.lineId),'费用归集对应承诺无效');need(records.some(r=>r.id===a.entryId&&r.projectId===record.projectId)&&budgetIds.has(a.lineId)&&centOK(a.amountCents)&&a.amountCents>0,'费用归集对象或金额无效');}
  const sums=new Map();for(const a of record.allocations||[])sums.set(a.entryId,(sums.get(a.entryId)||0)+a.amountCents);for(const [id,total]of sums){const r=records.find(r=>r.id===id);need(total>0&&total<=costEvidenceCents(r,records),'费用归集超过真实已入账制作成本，预付款不能作为成本');}
  need((record.mutations||[]).length<=100,'幂等操作记录过多');
 }
 return [...new Set(errors)];
}
