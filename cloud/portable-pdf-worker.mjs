import {parentPort,workerData} from 'node:worker_threads';
import {readFileSync} from 'node:fs';
import {crc32,deflateSync} from 'node:zlib';
import {PDFiumLibrary} from '../desktop/vendor/pdfium/index.esm.mjs';
import jpeg from '../desktop/vendor/jpeg-js/encoder.cjs';

const fail=message=>{throw Object.assign(Error(message),{safe:true})};
const {bytes,mode,type,page:requested}=workerData;
const MB=1024*1024;

function pngChunk(name,data){
 const chunk=Buffer.alloc(data.length+12);
 chunk.writeUInt32BE(data.length);
 chunk.write(name,4,4,'ascii');
 chunk.set(data,8);
 chunk.writeUInt32BE(crc32(chunk.subarray(4,data.length+8)),data.length+8);
 return chunk;
}
// Grayscale is sufficient for receipt OCR. Format 0 has no alpha or palette.
function png({width,height,data}){
 const header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;
 const rows=Buffer.alloc((width+1)*height);
 for(let i=0;i<height;i++)rows.set(data.subarray(i*width,(i+1)*width),i*(width+1)+1);
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),pngChunk('IHDR',header),
  pngChunk('IDAT',deflateSync(rows,{level:4})),pngChunk('IEND',Buffer.alloc(0))]);
}
async function raster(page,project,count){
 const {originalWidth:w,originalHeight:h}=page.getOriginalSize();
 const span=Math.max(w,h);
 if(!Number.isFinite(span)||Math.min(w,h)<1||span>1e6)fail('PDF 页面尺寸无效，请重新导出后上传。');
 // Keep enough detail for small invoice numbers. Project/preview uses JPEG to
 // preserve seal color and to remain compatible with the existing HTTP limits.
 const sizes=type==='thumbnail'&&mode==='preview'?[[880,78],[700,63],[520,50]]:project?[[type==='timeline'?2100:1800,76],[1450,64],[1150,55],[880,48]]:[[2050],[1680],[1300]];
 for(const [size,quality] of sizes){
  const width=Math.max(1,Math.round(w/span*size)),height=Math.max(1,Math.round(h/span*size));
  const bitmap=await page.render({width,height,colorSpace:project?'RGBA':'Gray'});
  const data=project?jpeg(bitmap,quality).data:png(bitmap);
  if(data.length<=(project?256*1024:Math.min(8*MB,18*MB/count)))return {mime:project?'image/jpeg':'image/png',bytes:data};
 }
 fail('PDF 页图过大，请拆分或降低扫描分辨率后上传。');
}
function usableText(text){
 const compact=text.normalize('NFKC').replace(/\s/g,'');
 if(compact.length<18||/[\uFFFD\uE000-\uF8FF]/u.test(compact)||!/(?:\d{8}|\d+[.]\d{1,2}|[¥$]\d|\d元)/.test(compact))return false;
 return /发票|价税合计|收款|付款|交易金额|实付|支付|电子客票|小票|应付|合计|票价|receipt|total|invoice/i.test(compact);
}
function pageText(page){
 try{return page.getText().replace(/\r\n?/g,'\n').replace(/[\0-\x08\x0b-\x1f\x7f]/g,'').trim()}
 catch{return ''}
}
async function run(){
 let library,doc;
 try{
  library=await PDFiumLibrary.init({wasmBinary:readFileSync(new URL('../desktop/vendor/pdfium/pdfium.wasm',import.meta.url))});
  doc=await library.loadDocument(bytes);
  const count=doc.getPageCount(),pages=[];
  if(mode==='preview'){
   if(!Number.isSafeInteger(requested)||requested<1||requested>count)fail('所选页码超出 PDF 范围。');
   const p=doc.getPage(requested-1);
   try{return {count,pages:[{text:'',image:await raster(p,true,1)}]}}finally{p.close()}
  }
  const max=mode==='project'||mode==='contract'?40:6;
  if(count<1||count>max)fail('PDF 自动识别支持1至'+max+'页，请拆分后上传。');
  for(let i=0;i<count;i++){
   const page=doc.getPage(i);
   try{
    const text=mode==='images'?'':pageText(page);
    if(text.length>80000&&mode!=='project')fail('PDF 文字过多，请拆分或仅上传票据所在页。');
    pages.push({text:text.slice(0,mode==='project'?16000:80000),image:null});
   }finally{page.close()}
  }
  const textOnly=mode==='contract'||mode==='text'||(mode==='receipt'&&pages.every(p=>usableText(p.text))&&pages.reduce((n,p)=>n+p.text.length,0)<=100000);
  if(!textOnly)for(let i=0;i<count;i++){
   // If one receipt page is a scan, send all pages as images in one request.
   // Never drop pages silently, and never share the raw PDF.
   if(mode==='project'&&!['signature','timeline'].includes(type)&&pages[i].text.replace(/\s/g,'').length>=80)continue;
   const page=doc.getPage(i);
   try{pages[i].image=await raster(page,mode==='project',count)}
   finally{page.close()}
  }
  return {count,pages};
 }finally{doc?.destroy();library?.destroy()}
}
try{parentPort.postMessage(await run())}
catch(e){parentPort.postMessage({error:e?.safe?e.message:'PDF 无法读取，可能已加密或损坏。请另存可打开的 PDF 或上传清晰截图。'})}
