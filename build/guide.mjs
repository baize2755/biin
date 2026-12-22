// One catalog produces the in-app help, anonymous web reader and downloadable PDF.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {VERSION} from '../lib/ledger.mjs';

const dir='cloud/public/guide/',receipt='docs/guide-version.json';
const check=process.argv.includes('--check'), pdf=process.argv.includes('--pdf');
const read=f=>fs.readFileSync(f);
const sha=data=>createHash('sha256').update(data).digest('hex');
const options={bundle:true,jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},legalComments:'eof'};
const output=(file,data)=>{
 if(check){
  if(!fs.existsSync(file)||!read(file).equals(Buffer.from(data)))throw Error('指南文件过期，请运行 npm run guide:pdf 并核对 '+file);
 }else fs.writeFileSync(file,data);
};
const reader=await build({...options,entryPoints:['src/GuideReader.tsx'],minify:true,platform:'browser',target:['chrome100'],format:'iife',write:false});
output(dir+'reader.js',reader.outputFiles[0].contents);
output(dir+'reader.css',read('src/opc-guide.css'));
const title='BIIN · OPC 工作台使用指南';
const html='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>'+title+'</title><link rel="icon" href="data:,"><link rel="stylesheet" href="./reader.css"><script defer src="./reader.js"></script></head><body class="gm-public"><main id="reader"><a href="./manual.pdf">下载完整使用指南 PDF</a></main></body></html>\n';
output(dir+'index.html',html);
if(!pdf&&!check){
 console.log('已构建公开指南。指南变动请同步运行 npm run guide:pdf 和 npm run guide:check。');
 process.exit(0);
}
const shotNames=['core','details'].flatMap(source=>Object.keys(JSON.parse(read(dir+source+'.json'))));
const images=shotNames.map(name=>name+'.png').sort();
if(new Set(images).size!==images.length||JSON.stringify(images)!==JSON.stringify(fs.readdirSync(dir).filter(s=>s.endsWith('.png')).sort()))throw Error('请检查截图与定位清单是否一致');
const printCss=read('src/guide-print.css');
const inputs=['src/GuideBook.tsx','src/guideContent.ts','src/guideData.ts','src/guideFigures.tsx','src/guide-print.css','src/OpcGuide.tsx','src/opc-guide.css','src/GuideReader.tsx','build/guide.mjs',...[...images,'core.json','details.json','reader.js','reader.css','index.html'].map(name=>dir+name)];
const sources=sha(JSON.stringify(inputs.map(name=>[name,sha(read(name))])));
const file='renderer/guide-book.mjs';
fs.mkdirSync('renderer',{recursive:true});
await build({...options,stdin:{contents:"export {default as Book} from './src/GuideBook';export {allTopics,chapters} from './src/guideData'",resolveDir:process.cwd()},platform:'node',packages:'external',format:'esm',outfile:file});
const {Book,allTopics,chapters}=await import(pathToFileURL(path.resolve(file)));
fs.unlinkSync(file);
const ids=new Set(allTopics.map(t=>t.id));
if(ids.size!==allTopics.length||!allTopics.every(t=>/^[a-zA-Z][a-zA-Z0-9]*$/.test(t.id)&&t.steps.every(s=>!s[2]||ids.has(s[2]))))throw Error('指南章节重复或关联章节不存在');
if(pdf){
 const {chromium}=await import('playwright');
 const executablePath=process.env.BROWSER_EXECUTABLE||(fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined);
 const browser=await chromium.launch({executablePath,headless:true});
 try{
  const printed=renderToStaticMarkup(createElement(Book,{version:VERSION})).replace(/<link[^>]+>/g,'');
  const document='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>'+title+'</title><style>'+read('src/opc-guide.css')+'\n'+printCss+'</style><body>'+printed+'</body></html>';
  const page=await browser.newPage();
  await page.emulateMedia({media:'print'});
  await page.route('**/*',r=>{
   const pathname=new URL(r.request().url()).pathname;
   if(pathname==='/')return r.fulfill({contentType:'text/html; charset=utf-8',body:document});
   const name=pathname.slice('/ledger/guide/'.length);
   if(images.includes(name))return r.fulfill({contentType:'image/png',body:read(dir+name)});
   return r.abort();
  });
  await page.goto('https://guide.invalid/');
  const overflow=await page.evaluate(async()=>{
   await document.fonts.ready;
   await Promise.all([...document.images].map(im=>im.decode()));
   const sheets=[...document.querySelectorAll('.leaf')];
   for(const sheet of sheets)if(sheet.scrollHeight>sheet.clientHeight+1)sheet.classList.add('compact');
   return sheets.filter(s=>s.scrollHeight>s.clientHeight+1||s.scrollWidth>s.clientWidth+1).map(s=>s.id);
  });
  if(overflow.length)throw Error('请调整图文分页 '+overflow.join(','));
  const bytes=await page.pdf({preferCSSPageSize:true,printBackground:true,tagged:true,outline:true});
  fs.writeFileSync(dir+'manual.pdf',bytes);
 }finally{await browser.close()}
}
const summary={version:VERSION,chapters:chapters.length,topics:ids.size,pages:ids.size+2,images:images.length,sources,pdf:sha(read(dir+'manual.pdf'))};
output(receipt,JSON.stringify(summary,null,2)+'\n');
console.log(summary);
