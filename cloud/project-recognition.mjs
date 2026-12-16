import crypto from 'node:crypto';
import {scheduleDate,productionPhase} from './project-timeline.mjs';
import {PHASES} from '../lib/project-lifecycle.mjs';
import {extractionRows, extractionWarnings, normalizeExtraction, MAX_PROJECT_RECORD_BYTES, MAX_PROJECT_RECORD_CHARS} from '../lib/project-lifecycle.mjs';

const expenseType = type => type === 'quote' || type === 'cost';
const providerFailure = message => Object.assign(Error(message), {status:502});

function recognitionParts(prepared, type) {
  if (prepared.parts) return prepared.parts;
  // Each page of a PDF quotation has its own source evidence and token budget.
  if (expenseType(type) && prepared.pdf && prepared.images.length > 1) {
    const pages = prepared.text.split('\f');
    return prepared.images.map((image, index) => ({
      mode:'quote-lines', label:'第' + (index + 1) + '页',
      text:'原件第' + (index + 1) + '页\n' + (pages[index] || '').trim(),
      images:[image]
    }));
  }
  if (expenseType(type) && !prepared.images.length && prepared.text.length > 10500) {
    const parts = [];
    let lines = [];
    let size = 0;
    const flush = () => {
      if (lines.length) parts.push({mode:'quote-lines', label:'第' + (parts.length + 1) + '段', text:lines.join('\n'), images:[]});
      lines = [];
      size = 0;
    };
    for (const line of prepared.text.split('\n')) {
      if (lines.length >= 32 || size + line.length > 10500) flush();
      lines.push(line);
      size += line.length;
    }
    flush();
    return parts;
  }
  return [{...prepared, label:'原件'}];
}

function batchKey(part, type) {
  const hash = crypto.createHash('sha256');
  hash.update(JSON.stringify([3, type, part.mode || '', part.label, part.text, part.scheduleYear]));
  for (const image of part.images) hash.update(image.bytes);
  return hash.digest('hex');
}

function sourceReference(value) {
  return String(value || '').replace(/[\s'“”"\$]/g, '').replace(/！/g, '!').toLowerCase();
}

function amountKey(value) {
  const number = Number(String(value ?? '').replace(/[¥￥,，元\s]/g,''));
  return Number.isFinite(number) ? number.toFixed(2) : '';
}

function applyQuoteSummary(raw, part, combined) {
  const groupNames = extractionRows(raw.groups, ['code','categoryCode','label'], 'code');
  for (const group of groupNames) {
    const code = String(group.code ?? group.categoryCode ?? '').toUpperCase();
    if (!/^[A-Z]$/.test(code) || typeof group.label !== 'string' || !group.label.trim()) continue;
    const sheet = typeof group.sheet === 'string' ? group.sheet.trim() : part.sheet;
    for (const item of combined.items) {
      if (item.sheet === sheet && item.categoryCode === code) item.category = group.label.trim().slice(0, 100);
    }
  }
  for (const total of extractionRows(raw.totals, ['label','amount'], 'label')) {
    const ref = sourceReference(total.source);
    const source = combined.totals.find(candidate => sourceReference(candidate.source) === ref && amountKey(candidate.amount) === amountKey(total.amount));
    if (source && typeof total.taxIncluded === 'boolean') source.taxIncluded = total.taxIncluded;
  }
}

function mergeQuoteParts(parts, responses, workbook) {
  const combined = {
    title:'', currency:'', items:(workbook?.items || []).map(item => ({...item})),
    totals:(workbook?.totals || []).map(total => ({...total})), warnings:[...(workbook?.warnings || [])], sourceNote:''
  };
  const notes = [];
  const currencies = new Set();
  responses.forEach((response, index) => {
    const raw = response.result;
    const part = parts[index];
    if (!combined.title && typeof raw.title === 'string') combined.title = raw.title;
    if (typeof raw.currency === 'string' && raw.currency.trim()) currencies.add(raw.currency.trim().toUpperCase());
    combined.warnings.push(...extractionWarnings(raw.warnings ?? raw.warning));
    if (typeof raw.sourceNote === 'string' && raw.sourceNote.trim()) notes.push(raw.sourceNote.trim());
    if (part.mode === 'quote-summary') {
      applyQuoteSummary(raw, part, combined);
      return;
    }
    const items = raw.items ?? raw.lineItems ?? raw.details;
    const totals = raw.totals ?? raw.summary;
    if (items == null && totals == null) throw providerFailure(part.label + '缺少可核对的费用明细或汇总，可从任务列表重试。');
    const partItems = extractionRows(items, ['name','item','amount'], 'name');
    combined.items.push(...partItems.map((row, rowIndex) => ({
      ...row, id:'batch-' + (index + 1) + '-' + (rowIndex + 1),
      sheet:part.sheet || row.sheet || '',
      source:row.source || part.label
    })));
    for (const total of extractionRows(totals, ['label','amount'], 'label')) {
      if (combined.totals.some(t => amountKey(t.amount) === amountKey(total.amount) &&
          (sourceReference(t.source) === sourceReference(total.source) || t.label === total.label))) continue;
      combined.totals.push({...total, source:total.source || part.label});
    }
  });
  combined.currency = currencies.size > 1 ? 'MIXED' : [...currencies][0] || 'CNY';
  if (currencies.size > 1) combined.warnings.push('多张表的币种不一致，建立预算前请核对。');
  combined.sourceNote = [...new Set(notes)].join('\n');
  return combined;
}

function resultObject(result) {
  if (typeof result === 'string') {
    try { result=JSON.parse(result); } catch { return null; }
  }
  if (!result || Array.isArray(result) || typeof result !== 'object') return null;
  for (const key of ['data','result']) {
    if (result[key] && !Array.isArray(result[key]) && typeof result[key] === 'object') return {...result,...result[key]};
  }
  return result;
}

function timelineRows(raw) {
  return extractionRows(raw.tasks ?? raw.milestones, ['title','name','startDate'], 'title');
}

function mergeTimelineResponses(prepared,parts,responses,scheduleYear) {
  const warnings=responses.flatMap(({result})=>extractionWarnings(result.warnings??result.warning));
  if (prepared.grid) {
    const annotations=new Map();
    for (const response of responses) {
      for (const row of extractionRows(response.result.cells, ['id','phase'], 'id')) {
        if (typeof row.id==='string') annotations.set(row.id,row);
      }
    }
    const tasks=prepared.grid.tasks.map(task=>{
      const review=annotations.get(task.id);
      const phase=task.phase==='custom'&&PHASES.includes(review?.phase)?review.phase:task.phase;
      // The PDF columns determine dates and the task text. Models annotate the phase only.
      return {...task,phase};
    });
    return {tasks,warnings:[...prepared.grid.warnings,...warnings],sourceNote:prepared.grid.basis};
  }
  const tasks=new Map();
  for (const [index,{result}] of responses.entries()) {
    for (const row of timelineRows(result)) {
      const title=String(row.title??row.name??'').trim();
      if (!title) continue;
      const startDate=scheduleDate(row.startDate??row.date,scheduleYear);
      const endDate=scheduleDate(row.endDate,scheduleYear) || startDate;
      if (!startDate && (row.startDate || row.date)) warnings.push('节点「'+title.slice(0,80)+'」的日期需要核对。');
      const key=title.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')+'|'+startDate+'|'+endDate;
      tasks.set(key,{...row,title,startDate,endDate,
        phase:PHASES.includes(row.phase)?row.phase:productionPhase(title),
        source:row.source||parts[index].label});
    }
  }
  for (const row of prepared.linearTasks||[]) {
    const name=row.title.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
    const key=name+'|'+row.startDate+'|'+row.endDate;
    if (!tasks.has(key)) {
      const equivalent=[...tasks].find(([,task])=>task.title.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')===name &&
        (!task.startDate || task.startDate===row.startDate));
      if (equivalent) tasks.delete(equivalent[0]);
      tasks.set(key,{...row,phase:equivalent?.[1].phase||row.phase});
    }
  }
  const declaredShootDays=responses.map(({result})=>result.declaredShootDays).find(Number.isInteger);
  return {tasks:[...tasks.values()],warnings,declaredShootDays};
}

function mergeTermResponses(responses,parts) {
  const seen=new Set();
  const warnings=[];
  const clauses=[];
  responses.forEach(({result},index)=>{
    warnings.push(...extractionWarnings(result.warnings??result.warning));
    for (const row of extractionRows(result.clauses??result.paymentTerms??result.terms??result['付款条款'],
      ['source','evidence','text','clause','原文','title'],'title')) {
      const evidence=row.source??row.evidence??row.text??row.clause??row['原文'];
      if (typeof evidence!=='string'||!evidence.trim()) continue;
      const key=evidence.replace(/\s/g,'');
      if(seen.has(key))continue;
      seen.add(key);
      const source=parts.length>1?parts[index].label+' · '+evidence:evidence;
      clauses.push({...row,source});
    }
  });
  return {clauses,warnings};
}

function signatureResult(responses,parts) {
  const marks=[];
  const warnings=[];
  responses.forEach(({result},index)=>{
    warnings.push(...extractionWarnings(result.warnings??result.warning));
    const rows=Array.isArray(result.marks)?result.marks:[];
    for (const row of rows.slice(0,12)) {
      if (!row || !['甲方','乙方'].includes(row.party) || !['seal','signature'].includes(row.kind) ||
          row.visibility!=='clear'||row.location!=='signature_block') continue;
      const partyName=typeof row.partyName==='string'?row.partyName.trim().slice(0,180):'';
      const evidence=typeof row.evidence==='string'?row.evidence.trim().slice(0,260):'';
      if (partyName&&evidence.length>=3) marks.push({party:row.party,kind:row.kind,partyName,evidence,page:parts[index].page||1});
    }
  });
  return {marks:marks.slice(0,80),warnings:[...new Set(warnings)].slice(0,20)};
}

export async function recognizeProjectDocument({bytes, file, type, provider, headers, worker, render, checkpoint, scheduleYear = null}) {
  const prepared = await render(bytes, file.name, file.mime, {type,scheduleYear});
  const parts = recognitionParts(prepared, type).map(part=>({...part,scheduleYear}));
  if (type==='signature' && !parts.length) return {signature:{marks:[],warnings:['原件中没有可供核对的签章图。']},model:'',usage:{}};
  if (!parts.length) throw providerFailure('未找到可识别的资料内容。');
  const responses = [];
  checkpoint?.progress(0, parts.length, '准备识别');
  for (const [index, part] of parts.entries()) {
    const key = batchKey(part, type);
    let response = checkpoint?.read(key);
    if (!response) {
      checkpoint?.progress(index, parts.length, part.label);
      response = await provider.recognize(part, type, headers, worker);
      if (response?.provider !== 'doubao' || !['xiaobai','workspace'].includes(response.source) || !response.model) {
        throw providerFailure('豆包项目识别连接返回的来源无效，请检查模型配置。');
      }
      const result=resultObject(response.result);
      if (!result) throw providerFailure(part.label + '未返回可核对的识别结果。');
      response={...response,result};
      // Check the part before saving it as a retry checkpoint.
      if (expenseType(type) && part.mode !== 'quote-summary' && response.result.items == null &&
          response.result.lineItems == null && response.result.details == null &&
          response.result.totals == null && response.result.summary == null) {
        throw providerFailure(part.label + '返回的费用结构不完整，可从任务列表重试。');
      }
      if (type==='signature' && !Array.isArray(result.marks)) {
        throw providerFailure(part.label+'签章核验格式异常，可在合同详情重试。');
      }
      if (type==='terms' && [result.clauses,result.paymentTerms,result.terms,result['付款条款']].every(value=>value==null)) {
        throw providerFailure(part.label+'未返回付款条款字段，可从任务列表继续识别。');
      }
      if (type==='timeline' && !prepared.grid && !prepared.linearTasks?.length && result.tasks==null && result.milestones==null) {
        throw providerFailure(part.label+'未返回排期字段，可从任务列表继续识别。');
      }
      checkpoint?.save(key, response);
    }
    responses.push(response);
    checkpoint?.progress(index + 1, parts.length, part.label);
  }
  const model=[...new Set(responses.map(response=>response.model))].join(' / ');
  const usage={};
  for (const response of responses) {
    for (const key of ['prompt_tokens','completion_tokens','total_tokens']) {
      if (Number.isFinite(response.usage?.[key])) usage[key]=(usage[key]||0)+response.usage[key];
    }
  }
  if (type==='signature') return {signature:signatureResult(responses,parts),model,usage};
  const raw = expenseType(type) ? mergeQuoteParts(parts,responses,prepared.workbook)
    : type==='terms' ? mergeTermResponses(responses,parts) : mergeTimelineResponses(prepared,parts,responses,scheduleYear);
  const payload = normalizeExtraction({...raw,title:''}, type, {modelResult:true});
  const encoded = JSON.stringify(payload);
  if (encoded.length > MAX_PROJECT_RECORD_CHARS - 4000 || Buffer.byteLength(encoded) > MAX_PROJECT_RECORD_BYTES - 10000) {
    throw Object.assign(Error('本份资料的明细和备注过大，请按工作表分成几份资料。'), {status:413});
  }
  return {payload,model,usage};
}
