import {Worker} from 'node:worker_threads';
import {pathToFileURL} from 'node:url';
import {assertWorkspaceOwner,beginWorkspaceSwap,commitWorkspaceSwap,recoverWorkspaceSwap,cleanupWorkspaceSwap,ownedWorkspace,swapResult,workspaceBridge} from '../lib/workspace-swap.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {randomBytes,randomUUID} from 'node:crypto';
import {backup} from './safecopy.mjs';
import {VERSION} from '../lib/ledger.mjs';
import {ownerOnly} from '../cloud/windows-private.mjs';
import {validateRecord,digest,readBundle,compare} from '../lib/update-format.mjs';
const mode={mode:0o600,flag:'wx',flush:true};
const loadJSON=p=>fs.existsSync(p)?JSON.parse(fs.readFileSync(p,'utf8')):null;
const saveJSON=(p,v)=>{const t=p+'.'+randomUUID();fs.writeFileSync(t,JSON.stringify(v),mode);fs.renameSync(t,p)};
const job=new URL('./workspace-worker.mjs',import.meta.url);
export async function manage(root,original,lastSwap=null){
 const cache=path.join(path.dirname(root),'.BaiceVersions-'+digest(fs.realpathSync.native(root)).slice(0,16));
 const pointer=path.join(cache,'active.json'),report=path.join(cache,'last.json');
 const builtin={program:original,version:VERSION};
 let current=builtin,live,quitting=false,busy=false;
 function ensure(){
  if(!fs.existsSync(cache)){fs.mkdirSync(cache,{mode:0o700});ownerOnly(cache,true)}
  if(!fs.lstatSync(cache).isDirectory())throw Error('升级存储不可用。');
 }
 function stage(m,bytes){
  const trust=loadJSON(path.join(root,'release-trust.json'));
  if(!trust)throw Error('缺少工作台的发布信任记录。');
  validateRecord(m,trust.key,trust.origin);
  if(m.platform!=='workspace'||m.sha256!==digest(bytes)||m.size!==bytes.length)throw Error('下载包与签名不一致。');
  const entries=readBundle(bytes,m.version);
  ensure();
  const dir=path.join(cache,m.id);
  if(!fs.existsSync(dir)){
   const temp=fs.mkdtempSync(path.join(cache,'staging-'));
   for(const [name,contents] of entries){
    const dest=path.join(temp,name);
    fs.mkdirSync(path.dirname(dest),{recursive:true,mode:0o700});
    fs.writeFileSync(dest,contents,mode)
   }
   fs.writeFileSync(path.join(temp,'package.bup'),bytes,mode);
   fs.renameSync(temp,dir);
  }else{
   if(!fs.lstatSync(dir).isDirectory())throw Error('版本目录类型不正确。');
   for(const [name,b] of entries){const full=path.join(dir,name);if(!fs.lstatSync(full).isFile()||!fs.readFileSync(full).equals(b))throw Error('程序文件完整性检查失败。')}
  }
  return {program:dir,version:m.version,record:m}
 }
 const active=loadJSON(pointer);
 if(active&&compare(active.version,VERSION)>0){
  if(!/^[a-f0-9-]{36}$/.test(active.id))throw Error('本机版本指针无效。');
  current=stage(active,fs.readFileSync(path.join(cache,active.id,'package.bup')));
 }
 function run(release,precheck=false,pending=false){
  if(!precheck){
   if(live&&!live.closed)throw Error('工作台服务尚未关闭。');
   assertWorkspaceOwner(root);
   process.env.LEDGER_BRIDGE_TOKEN=workspaceBridge(root);
  }
  let env=process.env;
  if(precheck){
   const temp=fs.mkdtempSync(path.join(cache,'check-'));
   env={SystemRoot:process.env.SystemRoot||'',PATH:process.env.PATH||'',TEMP:temp,TMP:temp,HOME:temp,USERPROFILE:temp,LEDGER_DATA_DIR:temp,LEDGER_HOST:'127.0.0.1',LEDGER_PORT:'0',LEDGER_BRIDGE_TOKEN:randomBytes(48).toString('hex'),BAICE_STANDALONE:'1'};
  }
  const worker=new Worker(job,{env,workerData:{
   baiceSupervisor:1,program:release.program,last:loadJSON(report),
   workspaceSwapEnabled:!precheck&&fs.lstatSync(root).isDirectory(),workspaceSwap:precheck?null:lastSwap,workspaceSwapPending:pending
  }});
  const handle={worker,closed:false,expected:false};
  if(!precheck)live=handle;
  return new Promise((resolve,reject)=>{
   let ready=false,failure;
   // Wait for exit on *every* startup failure before permitting a rollback.
   const abort=error=>{failure=error;handle.expected=true;worker.terminate()};
   const timer=setTimeout(()=>abort(Error('工作台启动超时。')),45000);
   worker.on('error',e=>{clearTimeout(timer);if(!ready)failure=e;else console.error('工作台服务异常，请查看启动记录。')});
   worker.on('exit',code=>{clearTimeout(timer);handle.closed=true;if(!ready)reject(failure||Error('程序启动未成功。'));else if(!handle.expected&&!quitting&&!precheck){console.error('工作台进程已停止。');process.exitCode=code||1}});
   worker.on('message',m=>{
    if(m.type==='ready'&&!ready&&!handle.expected){
     clearTimeout(timer);
     if(m.version!==release.version)return abort(Error('版本自检失败。'));
     ready=true;resolve(handle);
    }else if(ready&&!precheck&&handle===live&&!handle.expected&&!quitting){
     if(m.type==='workspace-swap'){
      if(busy)return worker.postMessage({type:'workspace-swap-ready',workspaceSwap:swapResult(m,'failed')});
      replace(m).catch(()=>{console.error('工作台切换未完成，请核对恢复记录和备份。');process.exitCode=1});
     }else if(m.type==='install'){
      if(busy)return worker.postMessage({type:'update-result',last:{status:'failed',note:'请等工作台切换完成后再升级。'}});
      apply(m).catch(()=>{console.error('无法恢复服务，请核对备份。');process.exitCode=1})
     }
    }
   })
  });
 }
 async function stop(h){
  if(!h||h.closed)return;
  h.expected=true;
  return new Promise((resolve,reject)=>{
   let expired=false;
   const timeout=setTimeout(()=>{expired=true;h.worker.terminate()},60000);
   h.worker.once('exit',code=>{clearTimeout(timeout);code||expired?reject(Error('服务未正常关闭，取消切换。')):resolve()});
   h.worker.postMessage('stop')
  })
 }
 async function replace({id,mode,owner,stamp}){
  const request={id,mode,owner,stamp};
  const failed=swapResult(request,'failed');
  busy=true;
  let originalStore;
  try{
   originalStore=ownedWorkspace(root);
   await stop(live);
   if(ownedWorkspace(root)!==originalStore)throw Error();
   const {verifyWorkspaceSwap}=await import(pathToFileURL(path.join(current.program,'lib','workspace-replacement.mjs')).href);
   if(quitting)throw Error();
   await beginWorkspaceSwap(root,request,verifyWorkspaceSwap);
   if(quitting)throw Error();
   const next=await run(current,false,true);
   if(quitting||next.closed)throw Error();
   lastSwap=commitWorkspaceSwap(root,request);
   next.worker.postMessage({type:'workspace-swap-ready',workspaceSwap:lastSwap});
  }catch{
   await stop(live).catch(()=>{});
   if(!live.closed)throw Error();
   const recovered=recoverWorkspaceSwap(root,request);
   lastSwap=recovered?.id===id?recovered:failed;
   if(lastSwap.status!=='completed'&&ownedWorkspace(root)!==originalStore)throw Error();
   cleanupWorkspaceSwap(root,id);
   if(!quitting)await run(current);
  }finally{
   busy=false;
   if(quitting)await stop(live).catch(()=>{process.exitCode=1});
  }
 }
 async function apply(m){
  busy=true;
  const previous=current;let phase='程序校验',archive='',paused=false;
  const record=(status,note)=>saveJSON(report,{status,note,version:m.record.version,at:new Date().toISOString(),archive});
  try{
   if(compare(m.record.version,current.version)<=0)throw Error();
   const candidate=stage(m.record,Buffer.from(m.bytes));
   phase='隔离启动自检';
   await stop(await run(candidate,true));
   phase='等候工作台关闭';paused=true;await stop(live);
   phase='加密备份与完整性验证';
   const result=backup({root,password:m.password,pausedProcess:process.pid});m.password=null;archive=result.archive;
   if(quitting)return;
   phase='切换版本';
   record('installed','已在升级前创建并校验加密备份。');
   saveJSON(pointer,m.record);
   current=candidate;
   await run(candidate);
   console.log('升级完成，版本 '+candidate.version+'，备份 '+archive);
  }catch{
   current=previous;
   if(fs.existsSync(cache)){
    saveJSON(pointer,previous.record||null);
    record('failed',phase+'未完成，已保留旧版本。请核对磁盘空间、权限和备份。')
   }
   console.error('未切换到新版本，失败步骤 '+phase);
   if(paused&&!quitting)await run(previous);
   else if(!quitting&&live&&!live.closed)live.worker.postMessage({type:'update-result',last:loadJSON(report)||{status:'failed',version:m.record.version,note:'版本自检未通过。'}});
  }finally{m.password=null;busy=false;if(quitting)await stop(live).catch(()=>{process.exitCode=1})}
 }
 const quit=async()=>{if(quitting)return;quitting=true;if(!busy)await stop(live).catch(()=>{process.exitCode=1});if(process.connected)process.disconnect();};
 process.on('SIGINT',quit);process.on('SIGTERM',quit);
 await run(current);
}
