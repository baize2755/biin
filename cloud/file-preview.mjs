import {readPortablePdf} from './portable-pdf.mjs';
import {pdfPage} from './project-documents.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {OWNER} from '../desktop/store.mjs';
import {unzipBytes} from '../desktop/docx.mjs';
const exec=promisify(execFile),fail=(message,status=400)=>Object.assign(Error(message),{status});
const decode=s=>s.replace(/&(?:amp|lt|gt|quot|apos);|&#(?:x[0-9a-f]+|[0-9]+);/gi,x=>{
 const names={'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'"};if(names[x])return names[x];const n=x[2].toLowerCase()==='x'?parseInt(x.slice(3,-1),16):Number(x.slice(2,-1));return n>=0&&n<=0x10ffff?String.fromCodePoint(n):'';
});
function textNodes(xml){return [...xml.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(m=>decode(m[1])).join('');}
export async function attachmentInfo(store,id){
 if(!/^[a-f0-9-]{36}$/.test(id))throw fail('附件编号无效');
 const file=store.sqlite.prepare('SELECT * FROM ledger_uploads WHERE owner=? AND id=?').get(OWNER,id);if(!file)throw fail('附件不存在',404);
 if(file.size>24*1024*1024)throw fail('附件超过24MB，请保存原件后查看',413);
 const ext=path.extname(file.name).toLowerCase(),result={id:file.id,name:file.name,size:file.size,mime:file.mime,previewKind:'unsupported',text:'',notice:''};
 if(file.mime==='application/pdf'||ext==='.pdf'){result.previewKind='pdf';return result;}
 if(['image/png','image/jpeg','image/webp'].includes(file.mime)||['.jpg','.jpeg','.png','.webp'].includes(ext)){result.previewKind='image';return result;}
 const bytes=fs.readFileSync(store.filePath(file.object_key));
 if(ext==='.docx'||ext==='.xlsx'){
  const parts=unzipBytes(bytes);if([...parts.keys()].some(n=>/vbaProject|activeX|embeddings\//i.test(n)))throw fail('包含宏或嵌入程序的Office文件请保存原件，在受信任的办公软件查看');
  if(ext==='.docx'){
   if(!parts.has('word/document.xml')||!parts.has('[Content_Types].xml'))throw fail('不是有效的DOCX');
   result.previewKind='docx';result.notice='本地版式预览，复杂浮动对象与字体可能有差异；原件保持不变。';return result;
  }
  const strings=parts.get('xl/sharedStrings.xml')?.toString('utf8')||'';
  const shared=[...strings.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(m=>textNodes(m[1]));
  const output=[];
  for(const[name,content]of [...parts].filter(([n])=>/^xl\/worksheets\/sheet\d+\.xml$/.test(n)).slice(0,10)){
   output.push('【'+name.split('/').at(-1)+'】');
   for(const row of [...content.toString('utf8').matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].slice(0,1000)){
    const cells=[];for(const c of [...row[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)].slice(0,80)){
     const at=/\br="([^"]+)"/.exec(c[1])?.[1]||'';let value=decode(/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(c[2])?.[1]||'');
     if(/\bt="s"/.test(c[1]))value=shared[Number(value)]||'';else if(/\bt="inlineStr"/.test(c[1]))value=textNodes(c[2]);
     cells.push(at+' '+value);
    }output.push(cells.join('  |  '));
   }
  }
  result.previewKind='text';result.text=output.join('\n').slice(0,500000);result.notice='表格内容预览：最多10个工作表、每表1000行；数字格式、图表和公式请以原件为准。';return result;
 }
 if(['.txt','.md','.csv'].includes(ext)){
  if(bytes.length>1024*1024)throw fail('文字预览不超过1MB，请保存原件查看',413);
  result.previewKind='text';result.text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);return result;
 }
 if(ext==='.doc'){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ledger-doc-preview-'));
  try{const target=path.join(dir,'source.doc');fs.writeFileSync(target,bytes,{mode:0o600});let parsed;
   try{parsed=await exec('antiword',['-m','UTF-8.txt','-w','0',target],{timeout:15000,maxBuffer:1024*1024});}
   catch(error){throw fail(error.code==='ENOENT'?'旧版Word预览组件未安装，请先按本次云端指令重建账本容器':'旧版Word无法提取文字，可能加密或损坏；可保存原件后查看',409);}
   result.previewKind='text';result.text=parsed.stdout;result.notice='旧版 .doc 为纯文字预览，不包含原始排版与图片。';return result;
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
 }
 result.notice='此格式暂不支持嵌入预览，可保存原件后用系统应用打开。';return result;
}

let activeRenders=0;
export async function previewPdfPage(store,id,page) {
 const file=store.sqlite.prepare('SELECT name,mime,size,object_key FROM ledger_uploads WHERE owner=? AND id=?').get(OWNER,id);
 if(!file)throw fail('附件不存在',404);
 if(file.mime!=='application/pdf' && path.extname(file.name).toLowerCase()!=='.pdf')throw fail('请选择 PDF 文件');
 if(file.size>24*1024*1024 || !Number.isSafeInteger(page) || page<1)throw fail('文件大小或页码无效');
 if(activeRenders>=2)throw fail('其他页面正在生成，请稍后重试',429);
 const source=store.filePath(file.object_key), dir=fs.mkdtempSync(path.join(os.tmpdir(),'ledger-pdf-page-'));
 activeRenders++;
 try{
  const meta=await exec('pdfinfo',[source],{timeout:10000,maxBuffer:512*1024,env:{...process.env,LC_ALL:'C'}});
  const pages=Number(/^Pages:\s+(\d+)/m.exec(meta.stdout)?.[1]);
  if(!pages || page>pages)throw fail('所选页码超出 PDF 范围');
  const {bytes}=await pdfPage(source,dir,page);
  return {page,pages,base64:bytes.toString('base64')};
 }catch(error){
  if(error.code==='ENOENT'){
   const rendered=await readPortablePdf(fs.readFileSync(source),{mode:'preview',page});
   return {page,pages:rendered.count,base64:rendered.pages[0].image.bytes.toString('base64')};
  }
  if(error.status)throw error;
  if(/password|encrypted/i.test(error.stderr||''))throw fail('这份 PDF 需要打开密码，请保存原件后在支持密码的阅读器中打开');
  throw fail('这一页暂时无法生成图片，可以保存 PDF 原件',422);
 }finally{activeRenders--;fs.rmSync(dir,{recursive:true,force:true});}
}
