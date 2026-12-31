import {Worker} from 'node:worker_threads';

// PDFium executes only in a disposable worker, with private memory, no inherited
// credentials and no temporary copies in a shared directory.
const failure=(message,status=422)=>Object.assign(Error(message),{status,receiptSafe:true});
let active=0;
export async function readPortablePdf(bytes,{mode='receipt',type='',page=1}={}){
 if(!Buffer.isBuffer(bytes)||bytes.length>24*1024*1024||bytes.subarray(0,5).toString()!=='%PDF-')
  throw failure('PDF 内容无效或文件过大，请检查原件。');
 if(!['receipt','images','project','text','contract','preview'].includes(mode))throw failure('PDF 读取方式无效。');
 if(active>=4)throw failure('正在读取其他 PDF，请稍后再试。',429);
 active++;
 try{
  const result=await new Promise((resolve,reject)=>{
   const w=new Worker(new URL('./portable-pdf-worker.mjs',import.meta.url),{
    workerData:{bytes,mode,type,page},env:{},execArgv:[],stdout:true,stderr:true,
    resourceLimits:{maxOldGenerationSizeMb:160,maxYoungGenerationSizeMb:24}
   });
   let done=false;
   const finish=(error,value)=>{
    if(done)return;
    done=true;clearTimeout(timer);
    void w.terminate();
    error?reject(error):resolve(value);
   };
   const timer=setTimeout(()=>finish(failure('PDF 处理超时，请分成更少页或改上传清晰截图。')),mode==='project'?65000:25000);
   w.stdout.resume();w.stderr.resume();
   w.on('error',()=>finish(failure('内置 PDF 组件启动失败，请确认已完整解压工作台或上传清晰图片。')));
   w.on('exit',()=>finish(failure('PDF 处理意外结束，请重新导出原件或上传清晰图片。')));
   w.once('message',msg=>finish(msg.error?failure(msg.error):null,msg));
  });
  return {...result,pages:result.pages.map(({text,image})=>({text,image:image?{...image,bytes:Buffer.from(image.bytes)}:null}))};
 }finally{active--}
}
