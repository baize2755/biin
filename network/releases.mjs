import {generateKeyPairSync,createPrivateKey,createPublicKey,createHash,randomUUID} from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import {pipeline} from 'node:stream/promises';
import {platforms,hubOnly,goodVersion,compare,fingerprint,harmonyStoreUrl,readBundle,reject,signRecord,digest,maxPackage,validateRecord} from '../lib/update-format.mjs';
import {ownerOnly} from '../cloud/windows-private.mjs';
const MB=1024*1024;
function isHarmonyContainer(peek,ext,size){
 const tailStart=Math.max(0,size-65557),tail=peek(tailStart,size-tailStart);
 let end=-1;
 for(let i=tail.length-22;i>=0;i--){
  if(tail.readUInt32LE(i)===0x06054b50&&i+22+tail.readUInt16LE(i+20)===tail.length){end=i;break}
 }
 if(end<0||tail.readUInt16LE(end+4)||tail.readUInt16LE(end+6))return false;
 const count=tail.readUInt16LE(end+10),length=tail.readUInt32LE(end+12),start=tail.readUInt32LE(end+16);
 if(!count||count!==tail.readUInt16LE(end+8)||length>16*MB||start+length!==tailStart+end)return false;
 const directory=peek(start,length),names=new Set();
 let cursor=0;
 for(let i=0;i<count;i++){
  if(cursor+46>directory.length||directory.readUInt32LE(cursor)!==0x02014b50)return false;
  const nameLength=directory.readUInt16LE(cursor+28);
  const next=cursor+46+nameLength+directory.readUInt16LE(cursor+30)+directory.readUInt16LE(cursor+32);
  if(!nameLength||next>directory.length||(directory.readUInt16LE(cursor+8)&1)!==0)return false;
  const name=directory.toString('utf8',cursor+46,cursor+46+nameLength);
  if(/^[\/]|[\\\x00]/.test(name)||name.split('/').includes('..')||names.has(name))return false;
  names.add(name);cursor=next;
 }
 if(cursor!==length)return false;
 if(ext==='app')return names.has('pack.info')&&[...names].some(name=>/^[^/]+\.hap$/.test(name));
 if(!names.has('module.json')||start<32)return false;
 // HAP sign-block layout from OpenHarmony's hapsigner. The footer is a format
 // check only. DevEco/the target distribution channel still verifies the signature.
 const footer=peek(start-32,32),blocks=footer.readUInt32LE(0),bytes=footer.readBigUInt64LE(4);
 const magic=footer.toString('ascii',12,28),version=footer.readUInt32LE(28);
 return blocks>0&&bytes>32n&&bytes<=BigInt(start)&&
  (version<3?magic==='HAP Sig Block 42':magic==='<hap sign block>');
}
function checkContainer(file,ext,size){
 const fd=fs.openSync(file,'r');
 try{
  const peek=(at,n)=>{
   if(at<0||at+n>size)reject('安装包不完整。');
   const buf=Buffer.alloc(n);
   if(fs.readSync(fd,buf,0,n,at)!==n)reject('安装包读取失败。');
   return buf
  };
  // Container identification guards against accidental mislabelling. This is
  // distinct from confirming the publisher's OS signature on a recipient device.
  let valid=false;
  if(ext==='exe')valid=peek(0,2).toString()==='MZ'&&peek(peek(60,4).readUInt32LE(),4).toString('hex')==='50450000';
  else if(ext==='msi')valid=peek(0,8).toString('hex')==='d0cf11e0a1b11ae1';
  else if(ext==='pkg')valid=peek(0,4).toString()==='xar!';
  else if(ext==='dmg')valid=peek(size-512,4).toString()==='koly';
  else if(ext==='hap'||ext==='app')valid=peek(0,4).toString('hex')==='504b0304'&&isHarmonyContainer(peek,ext,size);
  else valid=peek(0,4).toString('hex')==='504b0304';
  if(!valid)reject('安装包格式与所选平台不符。');
 }finally{fs.closeSync(fd)}
}
async function json(req){
 const list=[];let n=0;
 for await(const b of req){if((n+=b.length)>16000)reject('请求太大。',413);list.push(b)}
 try{return JSON.parse(Buffer.concat(list).toString('utf8'))}catch{reject('请发送 JSON 对象。')}
}
function urlOf(value,platform){
 if(!value)return '';
 if(platform==='workspace')reject('工作台必须使用 .bup 文件发布。');
 let u;try{u=new URL(value)}catch{reject('请输入有效的 HTTPS 地址。')}
 if(u.protocol!=='https:'||u.username||u.password||u.href.length>1800||Array.from(u.searchParams.keys()).some(k=>/^(access_token|token|signature|x-amz-signature|password|key)$/i.test(k)))reject('请使用不包含账号、口令或临时凭证的 HTTPS 地址。');
 if(platform==='harmony'&&!harmonyStoreUrl(u.href))reject('请使用华为 AppGallery 官方应用详情链接。');
 return u.href;
}
export function createReleases({hub,directory}){
 const dir=path.join(directory,'releases'),keyPath=path.join(dir,'release-signing.pem'),index=path.join(dir,'catalog.json');
 let key,pub;
 function init(){
  if(key)return;
  if(!fs.existsSync(dir)){fs.mkdirSync(dir,{mode:0o700,recursive:true});ownerOnly(dir,true)}
  if(!fs.existsSync(keyPath)){
   if(fs.existsSync(index))reject('缺失发布签名密钥，请从备份还原。',409);
   fs.writeFileSync(keyPath,generateKeyPairSync('ed25519').privateKey.export({type:'pkcs8',format:'pem'}),{flag:'wx',mode:0o600,flush:true});
   ownerOnly(keyPath)
  }
  key=createPrivateKey(fs.readFileSync(keyPath));pub=createPublicKey(key).export({type:'spki',format:'der'}).toString('base64url')
 }
 const read=()=>fs.existsSync(index)?JSON.parse(fs.readFileSync(index,'utf8')):[];
 const save=items=>{const tmp=index+'.'+randomUUID();fs.writeFileSync(tmp,JSON.stringify(items),{flag:'wx',mode:0o600,flush:true});fs.renameSync(tmp,index)};
 function verified(row){
  const historical=(hub.legacyOrigin&&row.origin===hub.legacyOrigin)||hub.isPublicAlias?.(row.origin);
  return validateRecord(row,pub,historical?row.origin:hub.origin);
 }
 // Preserve the original catalog. Project only authenticated rows onto the selected identity.
 const list=(admin,v2=false,origin=hub.origin)=>({
  origin,publicKey:pub,fingerprint:fingerprint(pub),...(admin?{platforms}:{}),
  // Workspaces before 3.5 reject an entire list if a single unknown channel is present.
  items:read().filter(m=>admin||(!m.withdrawn&&!hubOnly(m.platform)&&
    (v2||['workspace','android','harmony','ios'].includes(m.platform))))
    .map(m=>m.origin===origin?verified(m):signRecord({...verified(m),origin},key))
 });
 async function ownerDownload(id,res){
  const row=read().find(m=>m.id===id&&!m.url&&!m.withdrawn);
  if(!row)reject('未找到可下载版本。',404);
  verified(row);
  const file=path.join(dir,row.id);
  const h=createHash('sha256');
  for await(const buf of fs.createReadStream(file))h.update(buf);
  if(h.digest('hex')!==row.sha256)reject('安装包与发布摘要不一致，下载已停止。',409);
  res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="'+row.name+'"','Content-Length':row.size,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
  await pipeline(fs.createReadStream(file),res);
 }
 function check(items,platform,version){
  if(items.some(m=>m.platform===platform&&m.version===version))reject('已发布过该版本。请分配全新版本号。',409);
  if(items.some(m=>m.platform===platform&&compare(version,m.version)<0))reject('新发布的版本号必须递增。',409)
 }
 async function publish(req,query,audit){
  const notesHeader=req.headers['x-biin-notes'];
  const notes=(notesHeader?Buffer.from(notesHeader,'base64').toString('utf8'):query.get('notes')||'').trim();
  const platform=query.get('platform'),version=query.get('version'),url=urlOf(query.get('url'),platform);
  if(!Object.hasOwn(platforms,platform)||!goodVersion(version)||!notes||notes.length>850)reject('选择平台，填写三段版本号、更新说明（850 字内）。');
  if(!/^application\/octet-stream\b/i.test(req.headers['content-type']||''))reject('请按二进制文件提交。',415);
  const {types:permitted,group}=platforms[platform],ext=url?'url':(query.get('name')||'').split('.').pop().toLowerCase();
  const expected=(query.get('sha256')||'').trim().toLowerCase();
  const externalDesktop=url&&group!=='mobile';
  if((expected||externalDesktop||!url&&platform==='harmony')&&!/^[a-f0-9]{64}$/.test(expected))reject('请填写安装包文件的完整 SHA-256。');
  if(url&&!externalDesktop&&expected)reject('应用商店链接无需填写文件摘要。');
  if(!url&&!permitted.includes(ext))reject('此平台要求 .'+permitted.join(' 或 .')+' 安装包。');
  check(read(),platform,version);
  const name=(hubOnly(platform)?'Biin-':'Baice-')+platform+'-'+version+'.'+ext,id=randomUUID(),dest=path.join(dir,id);
  const max=url?0:platform==='workspace'?maxPackage:512*MB;
  if(Number(req.headers['content-length'])>max)reject('超出安装包大小限制。',413);
  let size=0,ok=false;
  const hash=createHash('sha256'),fd=url?null:fs.openSync(dest,'wx',0o600);
  try{
   try{
    for await(const chunk of req){
     size+=chunk.length;if(size>max)reject('超出安装包大小限制。',413);
     hash.update(chunk);if(fd!==null)fs.writeFileSync(fd,chunk)
    }
    if(fd!==null)fs.fsyncSync(fd)
   }finally{if(fd!==null)fs.closeSync(fd)}
   if(!url){
    if(!size)reject('未收到文件。');
    if(platform==='workspace')readBundle(fs.readFileSync(dest),version);
    else checkContainer(dest,ext,size)
   }
   const items=read();check(items,platform,version);
   const sha256=url?(externalDesktop?expected:digest(url)):hash.digest('hex');
   if(!url&&expected&&sha256!==expected)reject('上传文件与所填 SHA-256 不符，发布已取消。',409);
   const row=signRecord({id,origin:hub.origin,platform,version,name,notes,at:new Date().toISOString(),size,sha256,url},key);
   audit('release.publish',{platform,version,id,sha256:row.sha256});save([row,...items]);ok=true;
  }finally{if(!ok&&fd!==null)fs.rmSync(dest,{force:true})}
 }
 return {async handle({req,res,path:p,query,admin,audit,reply}){
  try{
   if(p.startsWith('/admin/')){
    if(admin?.role!=='owner')reject('仅限超级管理员。',403);
    init();
    if(p==='/admin/releases/list'&&req.method==='GET')return reply(200,list(true));
    if(p==='/admin/releases/download'&&req.method==='GET')return await ownerDownload(query.get('id'),res);
    if(req.method!=='POST')reject('请求方式错误。',405);
    if(p==='/admin/releases/publish')await publish(req,query,audit);
    else if(p==='/admin/releases/withdraw'){
     const {id}=await json(req);const items=read(),row=items.find(x=>x.id===id);
     if(!row||row.withdrawn)reject('版本不存在或已撤回。',404);
     row.withdrawn=new Date().toISOString();audit('release.withdraw',{id,platform:row.platform,version:row.version});save(items);
    }else reject('没有此入口。',404);
    return reply(200,list(true));
   }
   if(req.method!=='POST'||!['/v1/releases/list','/v1/releases/file'].includes(p))reject('没有此入口。',404);
   const envelope=await json(req);
   const code=await hub.authenticate(p.slice(4),envelope,req);
   if(!code)reject('请先加入柏应。',403);
   init();
   if(p.endsWith('/list'))return reply(200,list(false,envelope.data?.catalog===2,hub.requestOrigin?.(req)));
   const {id,offset}=envelope.data||{};
   const row=read().find(x=>x.id===id&&!x.withdrawn&&!x.url&&!hubOnly(x.platform));
   if(!row)reject('版本不存在或已被撤回。',404);
   verified(row);
   if(!Number.isSafeInteger(offset)||offset<0||offset>=row.size)reject('下载位置无效。');
   // Legacy workspaces allow 12.5 s per base64 response and advance by the
   // actual bytes received. Keep other download clients on their existing size.
   const chunkSize=row.platform==='workspace'?512*1024:2*MB;
   const b=Buffer.alloc(Math.min(chunkSize,row.size-offset)),fd=fs.openSync(path.join(dir,row.id),'r');
   let n;try{n=fs.readSync(fd,b,0,b.length,offset)}finally{fs.closeSync(fd)}
   if(n!==b.length)reject('版本文件不完整。',409);
   return reply(200,{id,offset,base64:b.toString('base64')})
  }catch(e){if(!res?.headersSent)return reply(e.status||500,{error:e.status?e.message:'发布服务暂不可用，请检查存储与签名配置。'})}
 }}
}
