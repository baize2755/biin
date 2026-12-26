import {Worker} from 'node:worker_threads';
import fs from 'node:fs/promises';
import path from 'node:path';
import {OWNER} from '../desktop/store.mjs';
import {readPortablePdf} from './portable-pdf.mjs';

const fail=(status=422)=>Object.assign(Error('暂无小图，请点开查看原件。'),{status});
const stores=new WeakMap();
const maxBytes=24*1024*1024;
function render(bytes,kind){
 return new Promise((resolve,reject)=>{
  const worker=new Worker(new URL('./thumbnail-worker.mjs',import.meta.url),{
   workerData:{bytes,kind},env:{},execArgv:[],stdout:true,stderr:true,
   resourceLimits:{maxOldGenerationSizeMb:180,maxYoungGenerationSizeMb:24}
  });
  const timer=setTimeout(()=>end(null),12000);
  let done=false;
  function end(result){
   if(done)return;
   done=true;clearTimeout(timer);void worker.terminate();
   if(result)resolve(result);else reject(fail());
  }
  worker.stdout.resume();worker.stderr.resume();
  worker.once('error',()=>end(null)).once('exit',()=>end(null)).once('message',end);
 });
}
async function generate(source,size,kind){
 const bytes=await fs.readFile(source);
 if(bytes.length!==size)throw fail(409);
 if(kind==='pdf'){
  const result=await readPortablePdf(bytes,{mode:'preview',page:1,type:'thumbnail'});
  const {bytes:image,mime}=result.pages[0].image;
  return {previewKind:'image',mime,base64:image.toString('base64')};
 }
 return render(bytes,kind);
}
// Authorization is enforced by the same route policy as originals before any cache access.
// Never persist derived documents or mix two workspaces' entries.
export async function attachmentThumbnail(store,id){
 if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))throw fail(400);
 const row=store.sqlite.prepare('SELECT name,mime,size,object_key FROM ledger_uploads WHERE owner=? AND id=?').get(OWNER,id);
 if(!row)throw fail(404);
 const ext=path.extname(row.name).toLowerCase();
 const kind=ext==='.pdf'||row.mime==='application/pdf'?'pdf':ext==='.docx'?'docx':
  /\.(?:png|jpe?g|webp)$/.test(ext)||/^image\/(png|jpeg|webp)$/.test(row.mime)?'image':'';
 if(!kind)throw fail(415);
 if(row.size>maxBytes)throw fail(413);
 const source=store.filePath(row.object_key);
 const stat=await fs.lstat(source).catch(()=>null);
 if(!stat?.isFile()||stat.size!==row.size)throw fail(409);
 let state=stores.get(store);
 if(!state){state={items:new Map(),pending:new Map(),queue:[],active:0};stores.set(store,state)}
 const key=[id,row.object_key,kind,stat.ino,stat.ctimeMs,stat.size].join(':');
 const hit=state.items.get(key);
 if(hit&&hit.until>Date.now())return hit.value;
 if(state.pending.has(key))return state.pending.get(key);
 if(state.pending.size>=24)throw fail(429);
 const job=(async()=>{
  if(state.active>=2)await new Promise(resolve=>state.queue.push(resolve));
  else state.active++;
  try{
   const value=await generate(source,row.size,kind);
   state.items.delete(key);
   if(state.items.size>=40)state.items.delete(state.items.keys().next().value);
   state.items.set(key,{value,until:Date.now()+300000});
   return value;
  }catch(e){throw fail(e?.status===429?429:422)}
  finally{
   state.pending.delete(key);
   if(state.queue.length)state.queue.shift()();else state.active--;
  }
 })();
 state.pending.set(key,job);
 return job;
}
