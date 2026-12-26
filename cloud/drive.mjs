// Private library. New media is outside the legacy account zip so a 1 GB video
// never enters the in-memory ledger snapshot. Cold backups cover both stores.
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID,randomBytes,createHash,createHmac} from 'node:crypto';
import {driveLibrary} from './drive-library.mjs';
import {projectDrive} from './project-materials.mjs';
import {OWNER} from '../desktop/store.mjs';
import {inspectDocx} from '../desktop/docx.mjs';
const MB=1024*1024,MAX=2048*MB;
const TYPES={
 jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif',avif:'image/avif',
 mp4:'video/mp4',mov:'video/quicktime',webm:'video/webm',m4v:'video/mp4',mp3:'audio/mpeg',wav:'audio/wav',m4a:'audio/mp4',
 pdf:'application/pdf',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
 xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',
 doc:'application/msword',xls:'application/vnd.ms-excel',ppt:'application/vnd.ms-powerpoint',
 txt:'text/plain',md:'text/markdown',csv:'text/csv',srt:'text/plain',zip:'application/zip',
 psd:'image/vnd.adobe.photoshop',tif:'image/tiff',tiff:'image/tiff',ai:'application/postscript'
};
const forced=/报价|合同|协议|开票|发票|结算|付款|薪资|薪酬|工资|个税|成本|预算|报销|利润表|负债表|现金流量表|科目余额|财务|报表|税务|税票|银行|回单|身份证|流水|invoice|salary|payroll|contract|balance.sheet|quotation/i;
const inline=new Set('jpg jpeg png webp gif avif mp4 mov webm m4v mp3 wav m4a pdf'.split(' ').map(x=>TYPES[x]));
const now=()=>new Date().toISOString(),hash=value=>createHash('sha256').update(value).digest('hex');
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status})};
const missing=()=>fail('文件不存在或访问授权已失效。',404);
const ext=name=>path.extname(name).slice(1).toLowerCase();
function validName(input,folder=false){
 const v=String(input??'').normalize('NFC').trim();
 if(!v||v.length>(folder?64:180)||/[\0-\x1f\x7f<>:"|?*\\/\u202a-\u202e\u2066-\u2069]|[.]$/u.test(v)||/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(v))fail('名称为空、过长或含不支持的字符。');
 if(!folder&&!Object.hasOwn(TYPES,ext(v)))fail('请上传常用图片、视频、音频、Office、PDF、文本、PSD、AI 或 ZIP 文件。');
 return v;
}
function validateSignature(h,mime){
 const bytes=h.toString('latin1');
 const valid={
  'image/png':h.subarray(0,8).toString('hex')==='89504e470d0a1a0a',
  'image/jpeg':h.subarray(0,3).toString('hex')==='ffd8ff',
  'image/webp':bytes.startsWith('RIFF')&&bytes.slice(8,12)==='WEBP',
  'image/gif':/^GIF8[79]a/.test(bytes),
  'image/avif':bytes.slice(4,8)==='ftyp'&&bytes.includes('avi'),
  'video/mp4':bytes.slice(4,8)==='ftyp','video/quicktime':/^(ftyp|moov|free|wide|mdat)$/.test(bytes.slice(4,8)),
  'video/webm':h.subarray(0,4).toString('hex')==='1a45dfa3',
  'audio/mp4':bytes.slice(4,8)==='ftyp','audio/wav':bytes.startsWith('RIFF')&&bytes.slice(8,12)==='WAVE',
  'audio/mpeg':bytes.startsWith('ID3')||h[0]===255&&(h[1]&224)===224,
  'application/pdf':bytes.startsWith('%PDF-')
 };
 if(valid[mime]===false||(mime.includes('openxmlformats')&&!bytes.startsWith('PK')))fail('文件内容与扩展名不匹配，请检查原件。');
}
function serveFile(req,res,info,file,download=false){
 const size=info.size;
 const mode=!download&&inline.has(info.mime)?'inline':'attachment';
 const headers={'Content-Type':info.mime||'application/octet-stream','Content-Length':size,'Accept-Ranges':'bytes',
  'Content-Disposition':mode+"; filename*=UTF-8''"+encodeURIComponent(info.name).replace(/['()*]/g,x=>'%'+x.charCodeAt(0).toString(16)),
  'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow','Cache-Control':'private, no-store',
  'Content-Security-Policy':"default-src 'none'; img-src 'self'; media-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'"};
 let start=0,end=size-1;
 const range=req.headers.range;
 if(range){
  const m=/^bytes=(\d*)-(\d*)$/.exec(range);
  if(m?.[1]){start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2]))}
  else if(m?.[2])start=Math.max(0,size-Number(m[2]));
  if(!m||(!m[1]&&!m[2])||start>end||start>=size||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)){
   res.writeHead(416,{'Content-Range':'bytes */'+size,'Cache-Control':'no-store'});return res.end()
  }
  headers['Content-Range']='bytes '+start+'-'+end+'/'+size;
  headers['Content-Length']=end-start+1;
 }
 res.writeHead(range?206:200,headers);
 if(req.method==='HEAD'||!size)return res.end();
 const source=fs.createReadStream(file,{start,end});
 source.on('error',()=>res.destroy());
 res.on('close',()=>source.destroy());
 source.pipe(res);
}
async function json(req,max=16384){
 if(!/^application\/json\b/i.test(req.headers['content-type']||''))fail('请使用 JSON。',415);
 const parts=[];let size=0;
 for await(const part of req){size+=part.length;if(size>max)fail('请求过大。',413);parts.push(part)}
 try{const x=JSON.parse(Buffer.concat(parts));if(x&&typeof x==='object'&&!Array.isArray(x))return x}catch{}
 fail('请求格式不正确。')
}
export function createDrive({store,root,extraReferences}){
 const db=store.sqlite,dir=path.join(root,'drive');
 const get=(q,...a)=>db.prepare(q).get(...a),all=(q,...a)=>db.prepare(q).all(...a),run=(q,...a)=>db.prepare(q).run(...a);
 const txn=fn=>{db.exec('BEGIN IMMEDIATE');try{const x=fn();db.exec('COMMIT');return x}catch(e){db.exec('ROLLBACK');throw e}};
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 if(fs.lstatSync(dir).isSymbolicLink())throw Error('云盘数据目录不能为链接。');
 db.exec('CREATE TABLE IF NOT EXISTS drive_files(id TEXT PRIMARY KEY,name TEXT,mime TEXT,size INTEGER,digest TEXT,at TEXT,projectId TEXT,folderId TEXT,private INTEGER,trash INTEGER DEFAULT 0);'+
  'CREATE TABLE IF NOT EXISTS drive_folders(id TEXT PRIMARY KEY,name TEXT UNIQUE,at TEXT);'+
  'CREATE TABLE IF NOT EXISTS drive_shares(id TEXT PRIMARY KEY,fileId TEXT,digest TEXT UNIQUE,at TEXT,expiresAt TEXT,revoked TEXT);'+
  'CREATE INDEX IF NOT EXISTS drive_by_file ON drive_shares(fileId);'+
  'CREATE TABLE IF NOT EXISTS drive_order_shares(shareId TEXT PRIMARY KEY,batch TEXT NOT NULL,position INTEGER NOT NULL,fingerprint TEXT NOT NULL,recipient TEXT NOT NULL,title TEXT NOT NULL,UNIQUE(batch,position));');
 const materials=projectDrive({db,find,fmt:item=>library.enhance(fmt(item)),forced,get,all,run});
 const library=driveLibrary({db,store,get,all,run,find,fmt,legacy,dir,materials,extraReferences,hash,ext,validName,forced,txn,fail,missing});
 function validateLocations(x){
  const projectId=x.projectId||'',folderId=x.folderId||'';
  if(projectId&&(typeof projectId!=='string'||!get("SELECT id FROM ledger_records WHERE id=? AND owner=? AND kind='project'",projectId,OWNER)))fail('请选择已保存的本地项目。');
  if(folderId&&(typeof folderId!=='string'||!get('SELECT id FROM drive_folders WHERE id=?',folderId)))fail('请重新选择文件夹。');
  return {projectId,folderId};
 }
 function fmt(r){
  if(!r)return missing();
  const {id,name,mime,size,at,folderId='',projectId='',legacy=0,trash=0}=r;
  return {id,name,mime,size,at,folderId,projectId,legacy:!!legacy,private:!!legacy||!!r.private,trash:!!trash,url:'/ledger/api/drive/file/'+id};
 }
 function legacy(id){
  return get('SELECT *,1 AS legacy FROM ledger_uploads WHERE id=? AND owner=?',id,OWNER);
 }
 function find(id,kind='any'){
  if(typeof id!=='string'||!/^[0-9a-f-]{36}$/.test(id))return missing();
  const r=get('SELECT * FROM drive_files WHERE id=?',id)||legacy(id);
  if(!r||r.trash||kind==='public'&&(r.private||r.legacy)||kind==='private'&&!(r.private||r.legacy))return missing();
  if(!r.legacy)library.checkDirectory();
  const file=r.legacy?store.filePath(r.object_key):path.join(dir,id);
  const stat=fs.lstatSync(file,{throwIfNoEntry:false});
  if(!stat?.isFile()||stat.size!==r.size)return missing();
  return {info:fmt(r),file};
 }
 function describe(id){return find(id,'public').info}
 function filePath(id){return find(id,'public').file}
 function serve(req,res,id){const {info,file}=find(id,'public');return serveFile(req,res,{...info,name:'media.'+ext(info.name)},file)}
 function readPrivate(id){
  const {info,file}=find(id,'private');
  if(info.size>32*MB)fail('识别文件不能超过 32 MB。',413);
  return {name:info.name,mime:info.mime,bytes:fs.readFileSync(file)};
 }
 function register(meta,tmp,head,size,digest){
  if(!size||size>MAX)fail('请上传非空且不超过 2 GB 的文件。',413);
  const name=validName(meta.name),mime=TYPES[ext(name)];
  validateSignature(head,mime);
  const {projectId,folderId}=validateLocations(meta);
  const id=randomUUID(),to=path.join(dir,id);
  const locked=!!meta.private||forced.test(name);
  fs.renameSync(tmp,to);
  try{
   db.exec('SAVEPOINT register_drive_file');
   try{
    run('INSERT INTO drive_files(id,name,mime,size,digest,at,projectId,folderId,private) VALUES(?,?,?,?,?,?,?,?,?)',id,name,mime,size,digest,now(),projectId,folderId,+locked);
    const info=fmt(get('SELECT * FROM drive_files WHERE id=?',id));
    materials.locked(info);
    if(meta.addToPackage&&projectId)materials.addFile(projectId,info,{stage:meta.stage},meta.actor,true);
    db.exec('RELEASE register_drive_file');
    if(!locked)library.uploaded(id,meta.actor);
    return info
   }catch(e){db.exec('ROLLBACK TO register_drive_file; RELEASE register_drive_file;');throw e}
  }catch(e){fs.rmSync(to,{force:true});throw e}
 }
 function put(meta){
  const bytes=Buffer.from(meta.bytes);
  if(bytes.length>32*MB)fail('请通过云盘上传大文件。',413);
  const tmp=path.join(dir,randomUUID()+'.part');
  try{
   fs.writeFileSync(tmp,bytes,{mode:0o600,flag:'wx',flush:true});
   return register({...meta,private:meta.private!==false},tmp,bytes.subarray(0,64),bytes.length,hash(bytes))
  }finally{fs.rmSync(tmp,{force:true})}
 }

 function shareBase(){
  const u=new URL(process.env.BAICE_PUBLIC_ORIGIN||'http://127.0.0.1:'+(process.env.LEDGER_PORT||8787));
  const local=['127.0.0.1','localhost','[::1]'].includes(u.hostname);
  if(u.username||u.password||u.protocol!=='https:'&&!(local&&u.protocol==='http:'))fail('请配置有效的 HTTPS 访问地址。');
  return {origin:u.origin,local};
 }
 function legacyRows(){
  const old=all('SELECT l.id,l.name,l.mime,l.size,l.at,l.object_key,a.fileId AS adopted,1 AS legacy FROM ledger_uploads l LEFT JOIN drive_adoptions a ON a.uploadId=l.id WHERE l.owner=?',OWNER);
  if(old.length){
   const index=new Map(old.map(x=>[x.id,x]));
   // Only link exact file ids. Nothing else from a project or transaction leaves the ledger.
   for(const row of db.prepare("SELECT id,kind,data FROM ledger_records WHERE owner=?").iterate(OWNER)){
    let r;try{r=JSON.parse(row.data)}catch{continue}
    const projectId=row.kind==='project'?row.id:r?.projectId;
    if(!projectId||typeof projectId!=='string')continue;
    const todo=[r];
    while(todo.length){
     const value=todo.pop();
     if(typeof value==='string'&&index.has(value))index.get(value).projectId=projectId;
     else if(value&&typeof value==='object')for(const v of Object.values(value))todo.push(v);
    }
   }
  }
  return old
 }
 function namingLegacyCount({ids,folderId,projectId}){
  if(folderId)return 0;
  if(!projectId&&!ids)return get('SELECT count(*) AS n FROM ledger_uploads WHERE owner=?',OWNER).n;
  if(ids)return all('SELECT id FROM ledger_uploads WHERE owner=?',OWNER).filter(r=>ids.has(r.id)).length;
  return legacyRows().filter(r=>r.projectId===projectId).length
 }
 function list(){
  const old=legacyRows();
  const files=library.describeAll([...all('SELECT * FROM drive_files'),...old].map(fmt),old).sort((a,b)=>b.at.localeCompare(a.at));
  const folders=all('SELECT id,name,at FROM drive_folders ORDER BY name COLLATE NOCASE');
  const shares=all('SELECT s.id,s.fileId,s.at,s.expiresAt,s.revoked,o.recipient,o.title FROM drive_shares s LEFT JOIN drive_order_shares o ON o.shareId=s.id ORDER BY s.at DESC')
    .map(({recipient,title,...r})=>recipient?{...r,recipient,title}:r);
  return {files,folders,shares,...materials.listIndex(files),...shareBase()};
 }
 async function upload(req,params,actor){
  if(!/^application\/octet-stream\b/i.test(req.headers['content-type']||''))fail('请使用文件上传。',415);
  const length=Number(req.headers['content-length']??0);
  if(length>MAX)fail('单个文件最多 2 GB。',413);
  const addToPackage=params.get('material')==='1';
  if(addToPackage&&!params.get('projectId'))fail('上传到项目资料包时必须指定项目。');
  const meta={name:validName(params.get('name')),private:params.get('private')==='1',actor,addToPackage,
    stage:addToPackage&&params.get('stage')?materials.validStage(params.get('stage')):'',
    ...validateLocations({folderId:params.get('folderId'),projectId:params.get('projectId')})};
  const tmp=path.join(dir,randomUUID()+'.part');
  try{
   const fd=await fs.promises.open(tmp,'wx',0o600);
   const sha=createHash('sha256');let head=Buffer.alloc(0),size=0;
   try{
    for await(const chunk of req){
     size+=chunk.length;
     if(size>MAX)fail('单个文件最多 2 GB。',413);
     if(head.length<64)head=Buffer.concat([head,chunk.subarray(0,64-head.length)]);
     sha.update(chunk);
     await fd.writeFile(chunk);
    }
    if(length&&length!==size||!req.complete)fail('文件未完整接收，请重试。');
    await fd.sync();
   }finally{await fd.close()}
   return register(meta,tmp,head,size,sha.digest('hex'));
  }finally{fs.rmSync(tmp,{force:true})}
 }
 function adopt(id){
  const {info,file}=find(id);
  if(info.size>24*MB||!['jpg','jpeg','png','webp','pdf','doc','docx','xlsx','txt','md','csv'].includes(ext(info.name)))fail('业务附件支持 PDF、图片、DOC/DOCX、XLSX 或文字，单个最多 24 MB。');
  const {name,mime,size}=info;
  if(info.legacy)return {id,name,mime,size};
  // A financial record keeps its own immutable copy, regardless of later media edits.
  const copy=randomUUID(),key=OWNER+'/'+copy,target=store.filePath(key);
  fs.copyFileSync(file,target,fs.constants.COPYFILE_EXCL);
  try{
   const fd=fs.openSync(target,'r+');try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
   run('INSERT INTO ledger_uploads(id,owner,name,mime,size,object_key,at) VALUES(?,?,?,?,?,?,?)',copy,OWNER,name,mime,size,key,now());
   run('INSERT INTO drive_adoptions(fileId,uploadId) VALUES(?,?)',id,copy);
  }catch(e){fs.rmSync(target,{force:true});throw e}
  return {id:copy,name,mime,size};
 }
 function mutate(action,x,actor){
  if(action==='materials')return materials.change(x,actor);
  const id=typeof x.id==='string'?x.id:'';
  if(action==='folder'){
   const name=validName(x.name,true),id=randomUUID(),at=now();
   if(get('SELECT 1 FROM drive_folders WHERE name=? COLLATE NOCASE',name))fail('文件夹名称重复。');
   run('INSERT INTO drive_folders(id,name,at) VALUES(?,?,?)',id,name,at);
   return {id,name,at};
  }
  if(action==='rename-folder'||action==='remove-folder'){
   if(!get('SELECT 1 FROM drive_folders WHERE id=?',id))missing();
   if(action==='remove-folder'){
    run("UPDATE drive_files SET folderId='' WHERE folderId=?",id);
    run('DELETE FROM drive_folders WHERE id=?',id);
   }else{
    const name=validName(x.name,true);
    if(get('SELECT 1 FROM drive_folders WHERE id<>? AND name=? COLLATE NOCASE',id,name))fail('文件夹名称重复。');
    run('UPDATE drive_folders SET name=? WHERE id=?',name,id);
   }
   return {ok:true};
  }
  if(action==='revoke'){
   if(!run("UPDATE drive_shares SET revoked=? WHERE id=? AND revoked=''",now(),id).changes)missing();
   return {ok:true};
  }
  if(action==='share'){
   describe(id);
   if(!Number.isInteger(x.days)||x.days<1||x.days>365)fail('分享时长可选 1 至 365 天。');
   const token=randomBytes(32).toString('base64url'),shareId=randomUUID();
   const expiresAt=new Date(Date.now()+x.days*86400000).toISOString();
   const {origin,local}=shareBase();
   run("INSERT INTO drive_shares(id,fileId,digest,at,expiresAt,revoked) VALUES(?,?,?,?,?,'')",shareId,id,hash(token),now(),expiresAt);
   return {id:shareId,url:origin+'/ledger/share/d/'+token,token,expiresAt,local};
  }
  if(action==='adopt')return adopt(id);
  if(action==='clear-auto-tags')return library.clearTags(id);
  const item=get('SELECT * FROM drive_files WHERE id=?',id);
  if(!item||!!item.trash!==(action==='restore'))missing();
  if(action==='trash')library.assertUnreferenced(id);
  if(action==='restore-name')return library.restoreName(item,actor);
  if(action==='restore')run('UPDATE drive_files SET trash=0 WHERE id=?',id);
  // Removing access also invalidates previous publications, including after restoring from trash.
  else if(action==='trash')run('UPDATE drive_files SET trash=1,private=1 WHERE id=?',id);
  else if(action==='private')run('UPDATE drive_files SET private=1 WHERE id=?',id);
  else if(action==='move'){
   const name=validName(x.name??item.name);
   if(ext(name)!==ext(item.name))fail('请保留原文件扩展名。');
   const {projectId,folderId}=validateLocations({...item,...x});
   materials.locked(item);
   if(name!==item.name)library.markName(item,'manual');
   run('UPDATE drive_files SET name=?,projectId=?,folderId=?,private=? WHERE id=?',name,projectId,folderId,+(!!item.private||forced.test(name)),id);
  }else missing();
  const result=fmt(get('SELECT * FROM drive_files WHERE id=?',id));
  materials.touch(result,action,actor);
  if(result.private)run("UPDATE drive_shares SET revoked=? WHERE fileId=? AND revoked=''",now(),id);
  return result;
 }

 // Planner drafts never create public URLs. A confirmed order gets one distinct,
 // revocable capability per attachment. Identical replays reconstruct the same URL
 // from the local secret without storing the plain token in the database.
 function orderShares({actor,selection,order,projectId,network,sender,bridgeToken}){
  if(actor?.source!=='local'||!actor.roles?.includes('admin')||selection?.confirmed!==true)fail('请由管理员确认本单附件。',403);
  if(order.projectView?.files?.length||!order.projectView||selection.to!==order.to||!order.requestId)fail('附件接收方或委托范围已变化，请重新核对。',409);
  const files=selection.files;
  if(!Array.isArray(files)||!files.length||files.length>12||new Set(files.map(f=>f?.id)).size!==files.length)fail('每单可选 1 至 12 份不同文件。');
  validateLocations({projectId});
  const {origin,local}=shareBase();
  if(local&&!network.startsWith('http://127.0.0.1:'))fail('本机云盘链接仅供同机测试。请先配置 HTTPS 工作台地址。');
  const batch=hash(JSON.stringify([network,sender,order.requestId]));
  return txn(()=>{
   const checked=files.map(f=>{
    if(!f||typeof f.id!=='string')fail('请重新选择要发送的资料。');
    const info=describe(f.id);
    if(info.name!==f.name||info.size!==f.size)fail('附件名称或大小已变更，请重新选择。',409);
    return info;
   });
   const fingerprint=hash(JSON.stringify([origin,projectId,order,checked.map(f=>[f.id,f.name,f.size])]));
   const prior=all('SELECT s.id,s.fileId,s.digest,s.expiresAt,s.revoked,o.fingerprint FROM drive_order_shares o JOIN drive_shares s ON s.id=o.shareId WHERE o.batch=? ORDER BY o.position',batch);
   if(prior.length&&(prior.length!==checked.length||prior.some(l=>l.fingerprint!==fingerprint)))fail('本单已生成另一组文件链接，请先核对原委托。',409);
   const at=now(),expiry=new Date(Date.now()+30*86400000).toISOString();
   return checked.map((f,i)=>{
    const old=prior[i],id=old?.id||randomUUID();
    const token=createHmac('sha256',bridgeToken).update('order-file/v1:'+id+':'+fingerprint).digest('base64url');
    if(old){
     if(old.revoked||old.expiresAt<=at||old.fileId!==f.id||old.digest!==hash(token))fail('附件已撤销或过期，请先核对原委托。',409);
    }else{
     run("INSERT INTO drive_shares(id,fileId,digest,at,expiresAt,revoked) VALUES(?,?,?,?,?,'')",id,f.id,hash(token),at,expiry);
     run('INSERT INTO drive_order_shares(shareId,batch,position,fingerprint,recipient,title) VALUES(?,?,?,?,?,?)',id,batch,i,fingerprint,order.to,order.title);
     if(!get('SELECT 1 FROM drive_project_materials WHERE projectId=? AND fileId=?',projectId,f.id))
      materials.addFile(projectId,f,{tags:['委托附件']},actor);
    }
    return {name:f.name,url:origin+'/ledger/share/d/'+token,expiresAt:old?.expiresAt||expiry};
   });
  });
 }
 function byToken(token){
  if(!/^[A-Za-z0-9_-]{43}$/.test(token))missing();
  const s=get("SELECT fileId FROM drive_shares WHERE digest=? AND revoked='' AND expiresAt>?",hash(token),now());
  if(!s)missing();
  return find(s.fileId,'public');
 }
 function isSharedFile(id,url){
  try{
   const base=shareBase().origin+'/ledger/share/d/';
   return typeof url==='string'&&url.startsWith(base)&&byToken(url.slice(base.length)).info.id===id;
  }catch{return false}
 }
 async function handle({req,res,path:route,actor}){
  const send=(data,status=200)=>{
   res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
   res.end(req.method==='HEAD'?undefined:JSON.stringify(data));
  };
  try{
   const params=new URL(req.url,'http://localhost').searchParams;
   const read=req.method==='GET'||req.method==='HEAD';
   if(route.startsWith('/share/d/')){
    if(!read)missing();
    const {info,file}=byToken(route.slice('/share/d/'.length));
    return serveFile(req,res,info,file,params.get('download')==='1');
   }
   if(actor?.source!=='local'||!actor?.roles?.includes('admin'))fail('仅工作台管理员可访问云盘。',403);
   if(!route.startsWith('/api/drive/'))missing();
   const action=route.slice('/api/drive/'.length);
   if(read&&action==='state')return send(list());
   if(read&&action==='references')return send(library.fileRefs(params.get('id')));
   if(read&&action==='project')return send(materials.pack(params.get('projectId')));
   if(read&&action==='material-events')return send(materials.history(params.get('projectId'),params.get('fileId')));
   if(read&&action.startsWith('file/')){
    const {info,file}=find(action.slice(5));
    return serveFile(req,res,info,file,params.get('download')==='1');
   }
   if(read&&action.startsWith('text/')){
    const {info,file}=find(action.slice(5)),type=ext(info.name);
    if(!['txt','md','srt','csv','docx'].includes(type)||info.size>8*MB)fail('请下载原件查看。');
    let text='';
    try{
     const bytes=fs.readFileSync(file);
     text=type==='docx'?inspectDocx(bytes).paragraphs.map(p=>p.text).join('\n'):bytes.toString('utf8');
    }catch{fail('无法提取正文，请下载原件查看。')}
    return send({text:text.slice(0,100000),truncated:text.length>100000});
   }
   if(req.method!=='POST')missing();
   if(action==='upload')return send(await upload(req,params,actor));
   const data=await json(req,action==='materials'?256*1024:16384);
   if(action==='purge')return send(library.purge(data));
   return send(txn(()=>mutate(action,data,actor)));
  }catch(e){
   if(res.headersSent)return res.destroy();
   return send({...(e.references?{references:e.references}:{}),error:e.status?e.message:e.code==='ENOSPC'?'磁盘空间不足。':'云盘操作未完成，请稍后重试。'},e.status||500);
  }
 }
 return {handle,describe,describeDraft:id=>find(id).info,filePath,serve,readPrivate,put,isSharedFile,orderShares,projectMaterials:materials.pack,readProjectMaterial:materials.aiRead,namingLegacyCount,...library.api};
}
