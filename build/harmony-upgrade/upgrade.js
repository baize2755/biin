'use strict';
const byID=id=>document.getElementById(id);
const say=msg=>{byID('msg').textContent=msg};
const verify=(ok,msg)=>{if(!ok)throw new Error(msg)};
const enc=new TextEncoder(),dec=new TextDecoder();
const raw64=t=>Uint8Array.from(atob(t),x=>x.charCodeAt(0));
const sha=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),c=>c.toString(16).padStart(2,'0')).join('');
const hash=(p,b)=>sha(p.endsWith('.png')?b:enc.encode(dec.decode(b).replace(/\r\n/g,'\n')));
const oldCode=__SOURCE_CODE__,oldName='__SOURCE_NAME__';
const main='entry/src/main/ets/entryability/EntryAbility.ets';
const app='AppScope/app.json5',mod='entry/src/main/module.json5';
async function manifest(){
 const stream=new Blob([raw64('__GZ__')]).stream().pipeThrough(new DecompressionStream('gzip'));
 const values=await new Response(stream).json();
 for(const v of values){
  verify(/^(?:entry\/src\/main\/|AppScope\/|(?:entry\/)?oh-package\.json5)/.test(v.path)&&!v.path.split('/').some(n=>!n||n==='..'||n==='.')&&!/build-profile|\.p12|\.cer/.test(v.path),'升级包路径无效。');
  v.data=raw64(v.bytes);
  verify(await hash(v.path,v.data)===v.hash,'升级包内容不完整。');
 }
 return values;
}
async function dirOf(root,path,create=false){
 const parts=path.split('/'),name=parts.pop();
 let dir=root;
 for(const part of parts)dir=await dir.getDirectoryHandle(part,{create});
 return [dir,name];
}
async function read(root,path){
 try{
  const [dir,name]=await dirOf(root,path);
  const file=await (await dir.getFileHandle(name)).getFile();
  verify(file.size<12000000,'文件过大，已停止。'+path);
  return new Uint8Array(await file.arrayBuffer());
 }catch(e){if(e.name==='NotFoundError')return null;throw e}
}
async function write(root,path,data){
 const [dir,name]=await dirOf(root,path,true);
 const file=await dir.getFileHandle(name,{create:true});
 const out=await file.createWritable();
 try{await out.write(data);await out.close()}catch(e){try{await out.abort()}catch{}throw e}
 verify(await sha(await read(root,path))===await sha(data),'写入后核对失败。'+path);
}
async function plan(root){
 // Never open signing profiles, keys, IDE caches, login/session or user data.
 const entry=await read(root,app);
 verify(entry,'请选择原工程中同时包含 AppScope 和 entry 的 harmony 文件夹。');
 let info;
 try{info=JSON.parse(dec.decode(entry)).app}catch{}
 verify(info?.bundleName==='com.biin.workspace','原工程配置不可读或应用包名不同，未写入。');
 verify(info.versionCode===oldCode||info.versionCode===505,'只支持 '+oldName+' 原工程。');
 verify(info.versionName===(info.versionCode===oldCode?oldName:'0.5.5'),'版本名称与版本号不一致，请核对原工程。');
 const har=await read(root,'entry/libs/dz-lpapi-2.2.0.har');
 verify(har&&await sha(har)==='84ec3db7f6b9068d06f9f08c3425da0fb74f7ccbd14006605851a4f85cd5b05f','没有找到原工程匹配的打印库，未写入。请使用原 '+oldName+' 完整工程。');
 const tasks=[],conflicts=[];
 for(const v of await manifest()){
  const p=v.path,before=await read(root,p),digest=before&&await hash(p,before);
  if(digest===v.hash)continue;
  if(p===main&&before&&!v.previous.includes(digest)){
   // Accept a different screenshot preference only if all other code matches.
   const enabled='main.setWindowPrivacyMode(true)',disabled='main.setWindowPrivacyMode(false)';
   const source=dec.decode(before),standard=source.replace(enabled,disabled);
   const standardHash=await hash(p,enc.encode(standard));
   if(standardHash===v.hash)continue;
   if(source===standard||!v.previous.includes(standardHash)){conflicts.push(p);continue}
   const target=dec.decode(v.data);
   verify(target.includes(disabled),'未能保留原截图策略，已停止。');
   v.data=enc.encode(target.replace(disabled,enabled));
  }else if(p===mod&&before&&!v.previous.includes(digest)){
   // Keep the local Client ID and all other metadata. Only merge the
   // new receiver into the known entry ability. Reject conflicting rules.
   let doc;
   try{doc=JSON.parse(dec.decode(before))}catch{conflicts.push(p);continue}
   const entries=doc.module?.abilities?.filter(a=>a.name==='EntryAbility')||[];
   const a=entries[0],target=JSON.parse(dec.decode(v.data)).module.abilities[0];
   const action='ohos.want.action.sendData',rule=target.skills.find(s=>s.actions.includes(action));
   if(entries.length!==1||a.srcEntry!==target.srcEntry||!a.exported||!Array.isArray(a.skills)||
      ![target.icon,'$media:app_icon'].includes(a.icon)||![target.startWindowIcon,'$media:app_icon'].includes(a.startWindowIcon)){
    conflicts.push(p);continue;
   }
   const same=a.skills.filter(s=>s.actions?.includes(action));
   if(same.length>1||same.length===1&&JSON.stringify(same[0])!==JSON.stringify(rule)){
    conflicts.push(p);continue;
   }
   if(same.length&&a.icon===target.icon&&a.startWindowIcon===target.startWindowIcon)continue;
   if(!same.length)a.skills.push(rule);
   a.icon=target.icon;a.startWindowIcon=target.startWindowIcon;
   v.data=enc.encode(JSON.stringify(doc,null,2)+'\n');
  }else if(p===app&&before&&!v.previous.includes(digest)){
   const doc=JSON.parse(dec.decode(before)),a=doc.app;
   if(!['$media:app_icon','$media:layered_image'].includes(a.icon)){conflicts.push(p);continue}
   if(a.versionCode===505&&a.icon==='$media:layered_image')continue;
   Object.assign(a,{versionCode:505,versionName:'0.5.5',icon:'$media:layered_image'});
   v.data=enc.encode(JSON.stringify(doc,null,2)+'\n');
  }else if(before?!v.previous.includes(digest):!v.added){
   conflicts.push(p);continue;
  }
  tasks.push({path:p,before,data:v.data});
 }
 verify(!conflicts.length,'检测到本地改动或文件缺失，未覆盖。请保留原工程。\n'+conflicts.slice(0,8).join('\n'));
 return tasks;
}
async function equalBytes(a,b){return a===null||b===null?a===b:await sha(a)===await sha(b)}
async function apply(root,tasks){
 const folder='BIIN-backup-'+oldCode+'-'+new Date().toISOString().replace(/\D/g,'')+'-'+crypto.randomUUID().slice(0,6);
 const backup=await root.getDirectoryHandle(folder,{create:true});
 for(const t of tasks)if(t.before)await write(backup,t.path+'.bak',t.before);
 await write(backup,'files.json',enc.encode(JSON.stringify(tasks.map(t=>[t.path,t.before?'replace':'add']))));
 await write(backup,'恢复说明.txt',enc.encode('只恢复工程源码。先关闭 IDE 并保留现有工程副本。files.json 中标记 replace 的文件取同名 .bak 去掉 .bak 后还原到工程相同目录。add 为本次新增文件，确认没有后续修改后可移走。签名和本机配置未在此备份中。'));
 const written=[];
 try{
  for(const t of tasks){
   verify(await equalBytes(await read(root,t.path),t.before),'写入中检测到其他编辑，已停止。'+t.path);
   written.push(t);
   await write(root,t.path,t.data);
   say('更新并核对中　'+written.length+' / '+tasks.length);
  }
  verify((await plan(root)).length===0,'部分文件尚未写入');
  return folder;
 }catch(e){
  const bad=[];
  for(const t of written.reverse()){
   try{
    const live=await read(root,t.path);
    if(await equalBytes(live,t.before))continue;
    verify(await equalBytes(live,t.data)||(!t.before&&live?.length===0),'另有编辑');
    if(t.before)await write(root,t.path,t.before);
    else {const [dir,n]=await dirOf(root,t.path);await dir.removeEntry(n)}
   }catch{bad.push(t.path)}
  }
  throw Error(e.message+'\n'+(bad.length?'请从备份人工检查以下文件。\n'+bad.join('\n'):'已回退本次写入。')+'\n备份在 '+folder);
 }
}
let active=false;
byID('pick').onclick=async()=>{
 if(active)return;
 if(!window.showDirectoryPicker||!window.DecompressionStream){say('请将本文件保存到电脑，在最新版 Chrome 或 Edge 中打开。');return}
 active=true;byID('pick').disabled=true;
 try{
  const root=await window.showDirectoryPicker({mode:'readwrite'});
  say('正在核对原版与本机文件…');
  const tasks=await plan(root);
  if(!tasks.length){say('源码已是 0.5.5。请在原工程同步后连接手机，点运行。');return}
  if(!confirm('原工程「'+root.name+'」将先在本地备份受影响的文件，再更新 '+tasks.length+' 个源码和资源文件。\n已保存并关闭工程后，点确定继续。')){say('已取消，未写入源码。');return}
  const folder=await apply(root,tasks);
  say('已核对 0.5.5 源码。重开原工程，同步后选手机，点绿色 ▶ 运行。请勿选择卸载。\n原文件备份在工程下的 '+folder);
 }catch(e){say(e.name==='AbortError'?'已取消选择。':e.message)}
 finally{active=false;byID('pick').disabled=false}
};
window.addEventListener('beforeunload',e=>{if(active){e.preventDefault();e.returnValue=''}});
