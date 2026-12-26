// Disposable worker. No network calls or client credentials, no shared temporary files.
import {parentPort,workerData} from 'node:worker_threads';
import {readFileSync} from 'node:fs';
import {inspectDocx} from '../desktop/docx.mjs';
import encode from '../desktop/vendor/jpeg-js/encoder.cjs';
import {decodeJpeg,decodePng,initWebp,decodeWebp} from '../desktop/vendor/thumbnail/decoders.mjs';

function checkSize(w,h){
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w*h>20000000||Math.max(w,h)>24000)throw Error();
}
async function decode(b){
 if(b[0]===255&&b[1]===216)return decodeJpeg(b,{maxResolutionInMP:20,maxMemoryUsageInMB:180,tolerantDecoding:false});
 if(b.subarray(0,8).toString('hex')==='89504e470d0a1a0a'){
  checkSize(b.readUInt32BE(16),b.readUInt32BE(20));
  return decodePng(b,{checkCRC:true});
 }
 if(b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP'){
  // Check the coded frame dimensions too, not only the optional canvas header.
  let frame=false;
  for(let i=12;i+8<=b.length;){
   const id=b.toString('ascii',i,i+4),n=b.readUInt32LE(i+4),p=i+8;
   if(n>b.length-p||id==='ANIM'||id==='ANMF')throw Error();
   if(id==='VP8X')checkSize(b.readUIntLE(p+4,3)+1,b.readUIntLE(p+7,3)+1);
   if(id==='VP8 '||id==='VP8L'){
    if(frame)throw Error();
    frame=true;
    if(id==='VP8 ')checkSize(b.readUInt16LE(p+6)&16383,b.readUInt16LE(p+8)&16383);
    else{const size=b.readUInt32LE(p+1);checkSize((size&16383)+1,((size>>>14)&16383)+1)}
   }
   i=p+n+(n&1);
  }
  if(!frame)throw Error();
  await initWebp({wasmBinary:readFileSync(new URL('../desktop/vendor/thumbnail/webp_dec.wasm',import.meta.url))});
  return decodeWebp(b);
 }
 throw Error();
}
// jpeg-js exposes the APP1 payload after "Exif" and the first NUL.
// Rotate the reduced pixels only. Never send EXIF (such as GPS) to the view.
function orientation(bytes){
 if(!bytes?.length)return 1;
 try{
  const view=new DataView(bytes.buffer,bytes.byteOffset+1,bytes.length-1);
  const le=view.getUint16(0)===0x4949;
  if((!le&&view.getUint16(0)!==0x4d4d)||view.getUint16(2,le)!==42)return 1;
  const start=view.getUint32(4,le),count=view.getUint16(start,le);
  for(let i=0;i<count;i++){
   const p=start+2+i*12;
   if(view.getUint16(p,le)===274&&view.getUint16(p+2,le)===3&&view.getUint32(p+4,le)===1){
    const value=view.getUint16(p+8,le);
    if(value>=1&&value<=8)return value;
   }
  }
 }catch{ /* An optional metadata block can be incomplete. */ }
 return 1;
}
function thumbnail(image){
 const {width:w,height:h,data}=image;
 checkSize(w,h);
 const scale=Math.min(1,880/Math.max(w,h));
 const width=Math.max(1,Math.round(w*scale)),height=Math.max(1,Math.round(h*scale));
 const turn=orientation(image.exifBuffer);
 const out=Buffer.alloc(width*height*4,255);
 // Average each footprint so small type and thin invoice rulings survive reduction.
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const x0=Math.floor(x*w/width),x1=Math.floor((x+1)*w/width);
  const y0=Math.floor(y*h/height),y1=Math.floor((y+1)*h/height);
  let r=0,g=0,b=0;
  for(let v=y0;v<y1;v++)for(let u=x0;u<x1;u++){
   const i=(v*w+u)*4,a=data[i+3]/255;
   r+=(255-data[i])*a;g+=(255-data[i+1])*a;b+=(255-data[i+2])*a;
  }
  const u=turn===2||turn===3||turn===7||turn===8?width-1-x:x;
  const v=turn===3||turn===4||turn===6||turn===7?height-1-y:y;
  const n=(x1-x0)*(y1-y0),j=(turn>=5?u*height+v:v*width+u)*4;
  out[j]=255-Math.round(r/n);out[j+1]=255-Math.round(g/n);out[j+2]=255-Math.round(b/n);
 }
 for(const quality of [78,52,30]){
  const bytes=encode({width:turn>=5?height:width,height:turn>=5?width:height,data:out},quality).data;
  if(bytes.length<=256*1024)return {previewKind:'image',mime:'image/jpeg',base64:bytes.toString('base64')};
 }
 throw Error();
}
try{
 const bytes=Buffer.from(workerData.bytes);
 if(workerData.kind==='docx'){
  const text=inspectDocx(bytes).paragraphs.filter(p=>p.part==='word/document.xml').map(p=>p.text.trim()).filter(Boolean).join('\n').slice(0,420);
  if(!text)throw Error();
  parentPort.postMessage({previewKind:'text',text});
 }else parentPort.postMessage(thumbnail(await decode(bytes)));
}catch{parentPort.postMessage(null)}
