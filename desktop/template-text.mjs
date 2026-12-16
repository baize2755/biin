import {diffChars} from './vendor/jsdiff/character.mjs';
import {inspectDocx, paragraphs, unzipBytes, validateAnchors} from './docx.mjs';
import {writeZip} from './archive.mjs';

const key = p => p.part + ':' + p.index;
const same = (a, b) => a.part === b.part && a.index === b.index;
const validText = s => typeof s === 'string' && s.length <= 65000 && s.isWellFormed() && !/[\u0000-\u001f\ufffe\uffff]/u.test(s);
const escapeText = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

// Map UTF-16 offsets to the revised paragraph. Separate boundary affinities keep
// insertions beside an autofill field from silently becoming part of that field.
function offsets(before, after) {
  const chunks = diffChars(before, after, {timeout: 750});
  if (!chunks) throw Error('这一段同时改动的文字较多，请把修改分成较小的段内改动');
  const left = new Uint32Array(before.length + 1), right = new Uint32Array(before.length + 1);
  const changed = [];
  let at = 0, dest = 0;
  for (let i = 0; i < chunks.length;) {
    const c = chunks[i];
    if (!c.added && !c.removed) {
      for (let j = 1; j <= c.value.length; j++) left[at+j] = right[at+j] = dest+j;
      at += c.value.length; dest += c.value.length; i++;
      continue;
    }
    const start = at, target = dest;
    while (i < chunks.length && (chunks[i].added || chunks[i].removed)) {
      if (chunks[i].removed) at += chunks[i].value.length;
      else dest += chunks[i].value.length;
      i++;
    }
    changed.push({start, end:at});
    if (at === start) { right[at] = dest; continue; }
    // Distribute replacement text over the original Word runs, keeping styled
    // text on each side of the edit. Never cut a new surrogate pair in half.
    for (let j = start+1; j <= at; j++) {
      let pos = target + Math.round((j-start) * (dest-target) / (at-start));
      if (pos > target && pos < dest && /[\uDC00-\uDFFF]/.test(after[pos])) pos--;
      left[j] = right[j] = pos;
    }
  }
  return {left,right,changed};
}

export function editedInfo(info, edits = []) {
  if (!Array.isArray(edits) || edits.length > info.paragraphs.length) throw Error('条款修改清单无效');
  const byId = new Map();
  for (const edit of edits) {
    if (!edit || typeof edit.part !== 'string' || !Number.isInteger(edit.index) || !validText(edit.after) || byId.has(key(edit))) throw Error('请在单个段落内改字，换段与制表符请在 Word 中调整');
    byId.set(key(edit), edit);
  }
  let total = 0;
  const result = info.paragraphs.map(p => {
    const edit = byId.get(key(p));
    if (edit && (p.text !== edit.before || !p.text.length)) throw Error('段落原文已变化，请重新打开模板');
    byId.delete(key(p));
    const text = edit ? edit.after : p.text;
    total += text.length;
    return {...p, text};
  });
  if (byId.size || total > 65000) throw Error('段落不存在或修改后的模板超过 6.5 万字');
  return {...info, paragraphs: result};
}

export function editParagraph(info, template, change) {
  const edits = template.textEdits || [];
  const working = editedInfo(info, edits);
  validateAnchors(working, template.fields);
  const p = working.paragraphs.find(row => same(row, change));
  if (!p || p.text !== change.before) throw Error('当前段落内容已变化，请重新选择');
  if (!validText(change.after)) throw Error('请在一个段落内改字，保留原有分段');
  const original = info.paragraphs.find(row => same(row,p));
  const textEdits = edits.filter(row => !same(row,p));
  if (change.after !== original.text) textEdits.push({part:p.part, index:p.index, before:original.text, after:change.after});
  const next = editedInfo(info,textEdits);
  const map = offsets(p.text,change.after);
  const fields = template.fields.map(f => {
    if (f.part !== p.part || f.paragraph !== p.index) return f;
    const start = f.start, end = start + f.original.length;
    const crosses = map.changed.some(c => c.start < end && c.end > start && (c.start < start || c.end > end));
    const from = map.right[start], to = map.left[end];
    if (crosses || from >= to) throw Error('改动跨过或删去了填充字段「'+f.label+'」。请保留该字段或先移除映射，再修改本段。');
    return {...f, start:from, original:change.after.slice(from,to)};
  });
  validateAnchors(next,fields);
  const record={...template,fields};
  if (textEdits.length) record.textEdits=textEdits; else delete record.textEdits;
  return {record, info:next};
}

export function writeRevisedDocx(bytes, edits, fields, destination) {
  const info = editedInfo(inspectDocx(bytes),edits);
  validateAnchors(info,fields);
  const parts = unzipBytes(bytes);
  const byId = new Map(paragraphs(parts).map(p => [key(p),p]));
  const patches = new Map();
  for (const edit of edits) {
    const p = byId.get(key(edit)), map = offsets(p.text,edit.after);
    const byOffset = patches.get(p.part) || new Map();
    for (const run of [...p.runs,...p.mirrors.flatMap(m => m.runs)]) {
      if (run.start === run.end) continue;
      const from = run.start === 0 ? 0 : map.right[run.start];
      const text = edit.after.slice(from,map.right[run.end]);
      if (run.value === text) continue;
      let tag = run.raw.slice(0,run.innerOffset);
      if (/^\s|\s$/.test(text)) {
        tag = /xml:space\s*=/.test(tag) ? tag.replace(/xml:space\s*=\s*(["'])default\1/,'xml:space="preserve"') : tag.slice(0,-1)+' xml:space="preserve">';
      }
      byOffset.set(run.offset,{run,replacement:tag+escapeText(text)+'</w:t>'});
    }
    patches.set(p.part,byOffset);
  }
  for (const [part, byOffset] of patches) {
    const xml = parts.get(part).toString('utf8');
    const result = []; let pos = 0;
    for (const {run,replacement} of [...byOffset.values()].sort((a,b)=>a.run.offset-b.run.offset)) {
      result.push(xml.slice(pos,run.offset),replacement); pos=run.offset+run.raw.length;
    }
    result.push(xml.slice(pos)); parts.set(part,Buffer.from(result.join('')));
  }
  writeZip(destination,[...parts].map(([name,bytes])=>({name,bytes})),{compress:true});
}
