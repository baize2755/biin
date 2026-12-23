// The console may only enqueue verified bytes. It never executes an installer or a shell.
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID,createPublicKey} from 'node:crypto';
import {fail} from './protocol.mjs';
import {HUB_VERSION,MAX_HUB_PACKAGE,verifyHubPackage} from './hub-update.mjs';

const stat=file=>fs.lstatSync(file,{throwIfNoEntry:false});
const conflict=()=>fail('已有升级操作，请刷新状态后再试。',409);
const unavailable='更新程序尚未就绪。请检查首次安装、公钥和定时服务。';
const queued={status:'queued',message:'升级已提交。请勿重复操作，服务重启后可重新登录查看结果。'};

async function readPackage(req){
 if(req.headers['content-type']!=='application/octet-stream'||req.headers['content-encoding'])
   fail('请直接上传中台专用的 .biinhub 文件。',415);
 const tooLarge=()=>fail('升级包不能超过 24 MiB。',413);
 if(Number(req.headers['content-length'])>MAX_HUB_PACKAGE)tooLarge();
 const parts=[];let size=0;
 for await(const chunk of req){
   if((size+=chunk.length)>MAX_HUB_PACKAGE)tooLarge();
   parts.push(chunk);
 }
 return Buffer.concat(parts,size);
}

export function createHubUpgrade({queue='/var/lib/biin-net-updates',keyFile='/opt/biin-net/updater/public.pem'}={}){
 const inbox=path.join(queue,'inbox'),ready=path.join(inbox,'ready.biinhub');
 const heartbeat=path.join(queue,'heartbeat'),report=path.join(queue,'status.json');
 let staged,uploading=false,pending;
 function key(){
  try{
   const pulse=stat(heartbeat),cert=stat(keyFile);
   if(!pulse?.isFile()||Math.abs(Date.now()-pulse.mtimeMs)>90000||!cert?.isFile()||cert.size>1024||!stat(inbox)?.isDirectory())return;
   fs.accessSync(inbox,fs.constants.W_OK|fs.constants.X_OK);
   const pem=fs.readFileSync(keyFile,'utf8');
   if(pem.startsWith('-----BEGIN PUBLIC KEY-----')&&createPublicKey(pem).asymmetricKeyType==='ed25519')return pem;
  }catch{}
 }
 function state(sessionKey){
  const currentVersion=HUB_VERSION;
  if(staged&&staged.until<=Date.now())staged=undefined;
  const base={currentVersion,enabled:!!key()};
  let result;
  try{
   const saved=stat(report);
   if(saved){
    if(!saved.isFile()||saved.size>4096)throw Error();
    const {status,version,sha256,message,updatedAt}=JSON.parse(fs.readFileSync(report,'utf8'));
    if(!['running','success','failed','rolledBack'].includes(status)||typeof message!=='string')throw Error();
    result={status,version,sha256,message,updatedAt};
    if(pending&&pending.reportId!==saved.ino+':'+saved.mtimeMs)pending=undefined;
   }
   if(!base.enabled)return {...base,status:'idle',message:result?.status==='failed'?result.message:unavailable};
   if(result?.status==='running')return {...base,...result};
   if(stat(ready)||pending)return {...base,...queued,version:pending?.version,sha256:pending?.sha256};
  }catch{return {...base,enabled:false,status:'idle',message:'无法读取更新程序状态，请联系部署人员核对。'}}
  if(staged?.sessionKey===sessionKey)return {...base,...staged.info,status:'staged',message:'验签通过。请在 15 分钟内核对版本与说明，再确认升级。'};
  if(staged||uploading)return {...base,enabled:false,status:'idle',message:'另一场会话正在准备升级，请稍后再试。'};
  return {...base,...(result||{status:'idle',message:'只接受签名有效、版本更高的中台专用升级包。'})};
 }
 function available(sessionKey){
  const current=state(sessionKey);
  if(!current.enabled||uploading||['running','queued'].includes(current.status))conflict();
 }
 function enqueue(bytes){
  const tmp=path.join(inbox,randomUUID()+'.part');
  try{
   fs.writeFileSync(tmp,bytes,{mode:0o600,flag:'wx',flush:true});
   // Single hub process, no await between availability check and atomic publication.
   if(stat(ready))conflict();
   fs.renameSync(tmp,ready);
   const fd=fs.openSync(inbox,'r');
   try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
  }finally{fs.rmSync(tmp,{force:true})}
 }
 return {
  forget(sessionKey){if(staged?.sessionKey===sessionKey)staged=undefined},
  async handle({req,action,sessionKey,authorize,readJson,record}){
   if(req.method==='GET'&&action==='status')return state(sessionKey);
   if(req.method!=='POST'||!['upload','apply','cancel'].includes(action))fail('没有此入口。',404);
   if(action==='upload'){
    available(sessionKey);
    if(staged)conflict();
    uploading=true;
    let bytes;
    try{bytes=await readPackage(req)}finally{uploading=false}
    authorize();
    available(sessionKey);
    const {version,notes,sha256}=verifyHubPackage(bytes,key(),HUB_VERSION);
    const info={version,notes,sha256,size:bytes.length};
    record('hub.update.upload',{version,sha256,size:bytes.length});
    staged={sessionKey,bytes,info,until:Date.now()+15*60000};
    const held=staged.until;
    setTimeout(()=>{if(staged?.until===held&&held<=Date.now())staged=undefined},15*60000+50).unref();
    return state(sessionKey);
   }
   const body=await readJson(req);
   authorize();
   if(!staged||staged.until<=Date.now()||staged.sessionKey!==sessionKey||
      !Object.hasOwn(body,'sha256')||body.sha256!==staged.info.sha256||Object.keys(body).length!==1)
     fail('预览已失效或升级包与确认内容不一致，请刷新并重新上传。',409);
   const {version,sha256}=staged.info;
   if(action==='cancel'){
     record('hub.update.cancel',{version,sha256});
     staged=undefined;
     return state(sessionKey);
   }
   available(sessionKey);
   verifyHubPackage(staged.bytes,key(),HUB_VERSION);
   const saved=stat(report);
   record('hub.update.apply',{version,sha256});
   enqueue(staged.bytes);
   pending={version,sha256,reportId:saved&&saved.ino+':'+saved.mtimeMs};
   staged=undefined;
   return {enabled:true,currentVersion:HUB_VERSION,version,sha256,...queued};
  }
 };
}
