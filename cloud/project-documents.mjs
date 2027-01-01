import {readPortablePdf} from './portable-pdf.mjs';
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {execFile} from 'node:child_process';import {promisify} from 'node:util';
import {paragraphs as wordParagraphs,unzipBytes} from '../desktop/docx.mjs';
import {workbookText,prepareWorkbookQuote} from './project-workbook.mjs';
import {calendarTasks,datedTextRows} from './project-timeline.mjs';
export {workbookText};
const exec=promisify(execFile),text=s=>String(s||'').replace(/<[^>]*>/g,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&').replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n)));
const PDF_LIMIT = 40;
const PDF_IMAGE_LIMIT = 256 * 1024;
const cliOptions = {timeout:18000,maxBuffer:6*1024*1024,env:{...process.env,LC_ALL:'C'}};
export async function pdfPage(source, dir, page, wide = false) {
 const target = path.join(dir,'page-'+page);
 for (const [scale,quality] of [[wide?2100:1800,76],[1450,64],[1150,55],[880,48]]) {
  await exec('pdftoppm',['-f',String(page),'-l',String(page),'-singlefile','-scale-to',String(scale),
    '-jpeg','-jpegopt','quality='+quality,source,target],cliOptions);
  const bytes = fs.readFileSync(target+'.jpg');
  if (bytes.length <= PDF_IMAGE_LIMIT) return {mime:'image/jpeg',bytes};
 }
 throw Error('PDF第'+page+'页压缩后仍过大，请尝试重新导出扫描件。');
}

async function preparePdf(bytes, source, dir, type, scheduleYear) {
 // Keep installed Poppler's table coordinates for calendar PDFs. In the
 // portable Windows package the executables are optional.
 try{return await preparePopplerPdf(bytes,source,dir,type,scheduleYear)}
 catch(error){if(error?.code!=='ENOENT')throw error}
 const {pages}=await readPortablePdf(bytes,{mode:'project',type});
 const readable=pages.map(p=>p.text).join('\f');
 const linearTasks=type==='timeline'?datedTextRows(readable):[];
 const parts=pages.map(({text,image},index)=>({
  label:'第'+(index+1)+'页',page:index+1,mode:['quote','cost'].includes(type)?'quote-lines':'',
  text:'PDF 第'+(index+1)+'页\n'+text,images:image?[image]:[]
 }));
 return {parts,linearTasks,pdf:true,text:'',images:[]};
}

async function preparePopplerPdf(bytes, source, dir, type, scheduleYear) {
 if (bytes.subarray(0,5).toString() !== '%PDF-') throw Error('PDF内容无效');
 const info = (await exec('pdfinfo',['-isodates',source],cliOptions)).stdout;
 const count = Number(info.match(/^Pages:\s+(\d+)/m)?.[1]);
 if (!count || count>PDF_LIMIT) throw Error('单份PDF支持1—'+PDF_LIMIT+'页，可分段上传。');
 if (/^Encrypted:\s+yes/m.test(info)) throw Error('请上传可直接打开的PDF。');
 const creationDate=info.match(/^CreationDate:\s+(20\d{2}-\d{2}-\d{2})/m)?.[1] || '';
 let readable='';
 try { readable=(await exec('pdftotext',['-layout',source,'-'],cliOptions)).stdout; } catch(e){if(e.code==='ENOENT')throw e}
 const pages=readable.split('\f');
 if (type==='timeline') {
  let bbox='';
  try { bbox=(await exec('pdftotext',['-bbox-layout',source,'-'],cliOptions)).stdout; } catch {}
  const grid=calendarTasks(bbox,{scheduleYear,creationDate});
  if (grid && Array.from({length:count},(_,i)=>i+1).every(page=>grid.tasks.some(task=>task.id.startsWith('p'+page+'r')))) {
   const parts=[];
   for (let page=1;page<=count;page++) {
    const cells=grid.tasks.filter(task=>task.id.startsWith('p'+page+'r'));
    if (!cells.length) continue;
    const visual=await pdfPage(source,dir,page,true);
    for (let offset=0;offset<cells.length;offset+=45) {
     const rows=cells.slice(offset,offset+45);
     parts.push({label:'第'+page+'页日期列 '+(offset+1)+'–'+(offset+rows.length),page,mode:'timeline-grid',
      text:JSON.stringify(rows.map(({id,title,source})=>({id,title,source}))),images:[visual]});
    }
   }
   return {parts,grid,pdf:true,text:'',images:[]};
  }
 }
 const linearTasks=type==='timeline'?datedTextRows(readable):[];
 const parts=[];
 for (let page=1;page<=count;page++) {
  const sourceText=(pages[page-1] || '').trim().slice(0,16000);
  const hasText=sourceText.replace(/\s/g,'').length;
  const useImage=type==='signature'||(type==='timeline'&&!datedTextRows(sourceText).length)||hasText<80;
  const images=useImage?[await pdfPage(source,dir,page,type==='timeline')]:[];
  const label='第'+page+'页';
  const part={label,page,mode:['quote','cost'].includes(type)?'quote-lines':'',
    text:'PDF '+label+'\n'+sourceText,images};
  const prior=parts.at(-1);
  if (type==='terms' && !images.length && prior && !prior.images.length &&
      prior.text.length+part.text.length<12000) {
   prior.text+='\n\n'+part.text;
   prior.label+=' / '+label;
  } else parts.push(part);
 }
 return {parts,linearTasks,pdf:true,text:'',images:[]};
}

export async function prepareProjectDocument(bytes,name,mime,{type='',scheduleYear=null}={}){
 if(!bytes.length||bytes.length>24*1024*1024)throw Error('项目资料支持24MB以内的文件');const ext=path.extname(name).toLowerCase();
 if(ext==='.xlsx')return ['quote','cost'].includes(type) ? prepareWorkbookQuote(bytes) : {text:workbookText(bytes),images:[]};
 if (ext === '.docx') {
  const parts = unzipBytes(bytes);
  if ([...parts.keys()].some(name => /vbaProject|activeX|embeddings\//i.test(name))) {
   throw Error('Word资料包含宏或嵌入对象，请转为PDF');
  }
  const document = parts.get('word/document.xml')?.toString() || '';
  const tables = [...document.matchAll(/<w:tbl\b[^>]*>([\s\S]*?)<\/w:tbl>/g)];
  const expense = type === 'quote' || type === 'cost';
  const paragraphs = wordParagraphs(parts).filter(paragraph => paragraph.text.trim()).filter(paragraph => {
   if(type==='lead')return paragraph.part==='word/document.xml';
   // Quotations use the table rows below for those cells. Keep headings and notes outside the tables.
   if (!expense || paragraph.part !== 'word/document.xml') return true;
   return !tables.some(table => paragraph.runs.every(run => run.offset >= table.index &&
    run.offset < table.index + table[0].length));
  }).map(p => p.part + ' 段' + (p.index + 1) + ': ' + p.text);
  const grid = tables.flatMap((table, tableIndex) =>
   [...table[1].matchAll(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g)].map((row, rowIndex) => {
    const cells = [...row[1].matchAll(/<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g)].map((cell, column) => {
     const value = [...cell[1].matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)].map(run => text(run[1])).join(' ');
     const span = cell[1].match(/<w:gridSpan[^>]*w:val="(\d+)"/)?.[1] || '1';
     const vertical = /<w:vMerge/.test(cell[1]) ? '，纵向合并' : '';
     return '列' + (column + 1) + '(跨' + span + '列' + vertical + ') ' + value;
    });
    return '表' + (tableIndex + 1) + ' 行' + (rowIndex + 1) + ': ' + cells.join(' | ');
   })
  );
  // For customer briefs, read pictures actually referenced in the body.
  // Never send unused Word media, templates, headers or linked external URLs.
  const bodyMedia = type==='lead' ? new Set() : null;
  if(bodyMedia) {
   const references=new Set([...document.matchAll(/<(?:a:blip|v:imagedata)\b[^>]*\br:(?:embed|id)=["']([^"']+)["']/g)].map(m=>m[1]));
   const rels=parts.get('word/_rels/document.xml.rels')?.toString()||'';
   for(const [rel] of rels.matchAll(/<Relationship\b[^>]*>/g)){
    const id=rel.match(/\bId=["']([^"']+)["']/)?.[1];
    const file=rel.match(/\bTarget=["'](?:\/word\/)?(media\/[^\/\\:"'?#]+)["']/)?.[1];
    if(file&&references.has(id)&&!/\bTargetMode=["']External["']/i.test(rel))bodyMedia.add('word/'+file);
   }
  }
  const images = [];
  let size = 0;
  for (const [name, data] of parts) {
   if(bodyMedia&&!bodyMedia.has(name))continue;
   if (!name.startsWith('word/media/')) continue;
   const mime = /\.png$/i.test(name) ? 'image/png' : /\.jpe?g$/i.test(name) ? 'image/jpeg'
    : /\.webp$/i.test(name) ? 'image/webp' : '';
   if (!mime) continue;
   size += data.length;
   if (images.length >= 12 || data.length >= 10 * 1024 * 1024 || size > 24 * 1024 * 1024) {
    throw Error('Word内嵌图片过多或过大，请导出PDF拆分识别');
   }
   images.push({mime, bytes:data});
  }
  const result = (type==='lead'?paragraphs:paragraphs.concat(grid)).join('\n');
  if (result.length > 85000) throw Error('Word资料超过8.5万字，请拆分');
  if (!result.trim() && !images.length) throw Error('Word没有可读取的文字或图片，请导出PDF后识别');
  if (type==='signature') {
   if (!images.length) return {parts:[],text:'',images:[]};
   return {parts:images.map((image,index)=>({label:'Word 内嵌图 '+(index+1),page:index+1,
    text:result.slice(-6500),images:[image]})),text:'',images:[]};
  }
  return {text:result, images};
 }
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'filmledger-project-'));fs.chmodSync(dir,0o700);
 try{
  const source=path.join(dir,'source'+ext);fs.writeFileSync(source,bytes,{mode:0o600});
  if(ext==='.doc'){const r=await exec('antiword',[source],{timeout:20000,maxBuffer:512000});if(r.stdout.length>85000)throw Error('DOC内容过长，请拆分');return {text:r.stdout,images:[]};}
  if(ext==='.pdf')return await preparePdf(bytes,source,dir,type,scheduleYear);
  if(['.jpg','.jpeg','.png','.webp'].includes(ext))return {text:'',images:[{mime,bytes}]};throw Error('项目资料支持PDF、DOC/DOCX、XLSX或图片');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
export function createProjectProvider(ai, {fetchImpl = fetch, bridgeToken = ''} = {}) {
  const base = ai.replace(/\/$/, '');
  async function call(route, body, headers = {}, worker = false) {
    const authentication = worker
      ? {'X-Ledger-Bridge': bridgeToken}
      : {
          ...(headers.cookie ? {Cookie:headers.cookie} : {}),
          ...(headers.authorization ? {Authorization:headers.authorization} : {}),
          ...(headers['x-csrf-token'] ? {'X-CSRF-Token':headers['x-csrf-token']} : {})
        };
    let response;
    try {
      response = await fetchImpl(base + route, {
        method: body ? 'POST' : 'GET',
        headers: {...authentication, ...(body ? {'Content-Type':'application/json'} : {})},
        ...(body ? {body:JSON.stringify(body)} : {}),
        signal: AbortSignal.timeout(body ? 180000 : 8000), redirect:'error'
      });
    } catch {
      throw Object.assign(Error('豆包项目识别暂时不可达或超时，可从任务列表重试。'), {status:503});
    }
    let result;
    try { result = await response.json(); }
    catch { throw Object.assign(Error('豆包项目识别服务返回了无法读取的结果。'), {status:502}); }
    if (!response.ok) {
      const status = worker && [401,403,404].includes(response.status) ? 503 : response.status;
      throw Object.assign(Error(status === 503 && worker ? '请核对小柏与片场账本配套版本和连接配置。'
        : result.error || '豆包项目识别未完成'), {status});
    }
    return result;
  }
  return {
    status: (headers, worker = false) => call('/api/integrations/ledger/project-status', undefined, headers, worker),
    recognize: (prepared, type, headers, worker = false) => call('/api/integrations/ledger/projects', {
      documentType: type, text: prepared.text, mode: prepared.mode || '', schemaVersion:2, scheduleYear:prepared.scheduleYear || null,
      images: prepared.images.map(image => ({mime:image.mime, data:image.bytes.toString('base64')}))
    }, headers, worker)
  };
}
