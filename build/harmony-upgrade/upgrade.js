'use strict';
const byID=id=>document.getElementById(id);
const say=msg=>{byID('msg').textContent=msg};
const verify=(ok,msg)=>{if(!ok)throw new Error(msg)};
const enc=new TextEncoder(),dec=new TextDecoder();
const raw64=t=>Uint8Array.from(atob(t),x=>x.charCodeAt(0));
const sha=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),c=>c.toString(16).padStart(2,'0')).join('');
const hash=(p,b)=>sha(p.endsWith('.png')?b:enc.encode(dec.decode(b).replace(/\r\n/g,'\n')));
const app='AppScope/app.json5',mod='entry/src/main/module.json5';
async function manifest(){
 const stream=new Blob([raw64('__GZ__')]).stream().pipeThrough(new DecompressionStream('gzip'));
 const values=await new Response(stream).json();
 for(const v of values){
  verify(/^(?:entry\/src\/main\/|AppScope\/|(?:entry\/)?oh-package\.json5)/.test(v.path)&&!v.path.split('/').some(n=>!n||n==='..'||n==='.')&&!/EntryAbility\.ets|build-profile|\.p12|\.cer/.test(v.path),'升级包路径无效。');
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
 const text=dec.decode(entry);
 verify(/"bundleName"\s*:\s*"com\.biin\.workspace"/.test(text),'应用包名不同，未写入。');
 verify(/"versionCode"\s*:\s*(407|504)\b/.test(text),'只支持 0.4.7 原工程。');
 const har=await read(root,'entry/libs/dz-lpapi-2.2.0.har');
 verify(har&&await sha(har)==='84ec3db7f6b9068d06f9f08c3425da0fb74f7ccbd14006605851a4f85cd5b05f','没有找到原工程匹配的打印库，未写入。请使用原 0.4.7 完整工程。');
 const tasks=[],conflicts=[];
 // Reject mismatched version fields before planning any writes.
 verify(/"versionCode"\s*:\s*407\b/.test(text)
  ? /"versionName"\s*:\s*"0\.4\.7"/.test(text)
  : /"versionName"\s*:\s*"0\.5\.4"/.test(text),'版本名称与版本号不一致，请核对原工程。');
 for(const v of await manifest()){
  const p=v.path,before=await read(root,p),digest=before&&await hash(p,before);
  if(digest===v.hash)continue;
  if(p===mod&&before){
   const source=dec.decode(before);
   if(!/"name"\s*:\s*"EntryAbility"/.test(source)||!/"startWindowIcon"\s*:\s*"\$media:(app_icon|launch_mark)"/.test(source)||!/"icon"\s*:\s*"\$media:(app_icon|layered_image)"/.test(source)){conflicts.push(p);continue}
   const changed=source.replace(/("icon"\s*:\s*")\$media:app_icon"/,'$1$$media:layered_image"')
    .replace(/("startWindowIcon"\s*:\s*")\$media:app_icon"/,'$1$$media:launch_mark"');
   if(source===changed)continue;
   v.data=enc.encode(changed);
  }else if(p===app&&before&&!v.previous.includes(digest)){
   // Local app metadata can differ after DevEco signing. Change only the three known fields.
   const source=dec.decode(before);
   const changed=source.replace(/("versionCode"\s*:\s*)407\b/,(_,prefix)=>prefix+'504')
    .replace(/("versionName"\s*:\s*")0\.4\.7"/,(_,prefix)=>prefix+'0.5.4"')
    .replace(/("icon"\s*:\s*")\$media:app_icon"/,'$1$$media:layered_image"');
   let from,to;
   try{from=JSON.parse(source);to=JSON.parse(changed)}catch{conflicts.push(p);continue}
   if(from.app?.bundleName!=='com.biin.workspace'||!['$media:app_icon','$media:layered_image'].includes(from.app.icon)){
    conflicts.push(p);continue;
   }
   Object.assign(from.app,{versionCode:504,versionName:'0.5.4',icon:'$media:layered_image'});
   if(JSON.stringify(from)!==JSON.stringify(to)){conflicts.push(p);continue}
   if(source===changed)continue;
   v.data=enc.encode(changed);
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
 const folder='BIIN-backup-407-'+new Date().toISOString().replace(/\D/g,'')+'-'+crypto.randomUUID().slice(0,6);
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
  if(!tasks.length){say('源码已是 0.5.4。请在原工程同步后连接手机，点运行。');return}
  if(!confirm('原工程「'+root.name+'」将先在本地备份受影响的文件，再更新 '+tasks.length+' 个源码和资源文件。\n已保存并关闭工程后，点确定继续。')){say('已取消，未写入源码。');return}
  const folder=await apply(root,tasks);
  say('已核对 0.5.4 源码。重开原工程，同步后选手机，点绿色 ▶ 运行。请勿选择卸载。\n原文件备份在工程下的 '+folder);
 }catch(e){say(e.name==='AbortError'?'已取消选择。':e.message)}
 finally{active=false;byID('pick').disabled=false}
};
window.addEventListener('beforeunload',e=>{if(active){e.preventDefault();e.returnValue=''}});
