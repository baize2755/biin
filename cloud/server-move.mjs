import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {Worker,workerData} from 'node:worker_threads';
import {setTimeout as delay} from 'node:timers/promises';
import {VERSION} from '../lib/ledger.mjs';
import {moveRelease} from './move-release.mjs';
import {digestFile} from './move-bundle.mjs';

const fail=(message,status=409)=>{throw Object.assign(Error(message),{status})};
const issue=code=>Object.assign(Error('工作台搬迁未完成'),{code});
const timeout=10*60000;
const messages={
 SSH_DESTINATION:'请使用新站独立域名和服务器登录账号，检查登录端口。',
 SSH_DNS:'请检查新域名是否仅有一条指向新服务器公网 IPv4 的 A 记录，暂时不要开启代理或 IPv6。不要填旧站地址。',
 SSH_CONNECT:'无法连接新服务器，请核对新域名、登录端口和云平台的访问设置。',
 SSH_IDENTITY:'服务器身份不匹配。已停止连接，请回云平台核对，切勿继续输入密码。',
 SSH_LOGIN:'登录或权限检查未通过。请核对服务器密码、登录账号和管理员权限。',
 INPUT:'两端迁移组件不匹配。请检查工作台安装版本。',
 SYSTEM:'新服务器需使用支持 systemd 的 Ubuntu 或 Debian 系统。',
 CPU:'两台服务器的处理器架构不同，请选择与旧站相同的机型架构。',
 TARGET:'新机上已有工作台、相关服务或不匹配的安装记录。请换用专用空白服务器。',
 PORT:'新机的 80、443 或 8787 端口已被使用。请检查新机是否空白。',
 DISK:'服务器空间不足。请增加可用空间后重试。',
 PROGRAM:'未能核对当前工作台程序。请检查安装文件、OTA 升级包和磁盘空间。',
 PACKAGES:'新服务器未能安装运行组件，请检查系统软件源和外网连接。',
 TLS:'申请 HTTPS 证书未通过。请核对新域名解析和新机公网 80 端口。',
 INSTALL:'新机安装未完成。请检查系统环境，勿覆盖已有工作台。',
 BACKUP:'备份或试还原未完成，请检查原件和两台服务器的可用空间。',
 QUIET:'旧站仍有操作或后台任务。请让大家保存工作并退出，稍后再试。',
 EXPIRED:'本次核对已过期，请重新核对服务器身份。',
 AUTH:'主账号登录状态或权限变化，请重新登录后再试。',
 NETWORK:'连接中断，请核对服务器和网络后重试。'
};
const uncertain='新站可能已启用。旧站保持暂停，请先登录新站核对资料，切勿重复搬家或在两边记账。';
const completed='新站已通过检查。请用原账号登录新站，核对账务、项目和附件。旧站保持暂停。';
const beforeStart=new Set(['identifying','identity','checking','ready']);
const terminal=new Set(['failed','uncertain','completed']);
const hash=value=>createHash('sha256').update(value).digest('hex').slice(0,24);
const base='/opt/biin-opc';
const program=path.dirname(import.meta.dirname);
// SSH and askpass are part of the immutable host installation, not the OTA.
const transportPath='/opt/biin-opc/app/tools/move-ssh.mjs';
const validDomain=s=>typeof s==='string'&&s.length<=253&&/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/.test(s);
export function installedSource(root,origin,managed){
 if(!managed||!origin||!origin.startsWith('https://')||process.platform!=='linux'||!['x64','arm64'].includes(process.arch)||
    root!=='/var/lib/biin-opc/data'||workerData?.baiceSupervisor!==1||workerData.program!==program)return false;
 try{
  for(const dir of ['/opt',base,base+'/app',base+'/app/tools']){
   const info=fs.lstatSync(dir);
   if(!info.isDirectory()||info.uid!==0||(info.mode&0o022))return false;
  }
  for(const name of ['/usr/bin/ssh','/usr/bin/tar',base+'/move-setup.sh',transportPath,
   '/opt/biin-opc/app/tools/move-askpass.mjs','/opt/biin-opc/app/tools/move-target.sh','/opt/biin-opc/app/tools/move-receive.mjs']){
   const info=fs.lstatSync(name);
   if(!info.isFile()||info.uid!==0||(info.mode&0o022))return false;
   fs.accessSync(name,fs.constants.R_OK);
  }
  moveRelease({base,root,program});
  return true;
 }catch{return false}
}

// A bounded line reader on a single authenticated SSH session. No response
// text from the remote machine is ever displayed or logged.
export function moveWire(peer){
 const iterator=peer.stdout[Symbol.asyncIterator]();
 let pending=Buffer.alloc(0);
 peer.stdin.on('error',()=>{});
 peer.stdout.on('error',()=>{});
 async function expect(expected){
  const code=expected==='READY'?'SSH_LOGIN':'NETWORK';
  for(;;){
   const end=pending.indexOf(10);
   if(end>=0){
    const line=pending.subarray(0,end).toString('utf8');
    pending=pending.subarray(end+1);
    if(line===expected)return;
    const key=/^ERROR ([A-Z_]{1,24})$/.exec(line)?.[1];
    throw issue(key&&Object.hasOwn(messages,key)?key:code);
   }
   const {value,done}=await iterator.next();
   if(done||value.length+pending.length>128)throw issue(code);
   pending=Buffer.concat([pending,value]);
  }
 }
 function write(b){
  return new Promise((resolve,reject)=>{
   if(peer.stdin.destroyed||!peer.stdin.writable)return reject(issue('NETWORK'));
   peer.stdin.write(b,error=>error?reject(issue('NETWORK')):resolve());
  });
 }
 async function sendFile(file,size,progress=()=>{}){
  let sent=0;
  for await(const part of fs.createReadStream(file,{flags:fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW,highWaterMark:256*1024})){
   if(sent+part.length>size)throw issue('NETWORK');
   await write(part);sent+=part.length;progress(sent);
  }
  if(sent!==size)throw issue('NETWORK');
 }
 return {expect,sendFile,line:line=>write(line+'\n')};
}
function runWorker(job,name,workerData,code){
 return new Promise((resolve,reject)=>{
  const worker=job.worker=new Worker(new URL(name,import.meta.url),{workerData});
  let result;
  worker.on('message',m=>{if(m?.ready||m?.digest)result=m});
  worker.on('error',()=>{result=null});
  worker.once('exit',status=>{
   job.worker=undefined;
   if(!status&&result)return resolve(result);
   reject(issue(code));
  });
 });
}
async function prepareProgram(job,root){
 return runWorker(job,'./move-bundle.mjs',{task:'move-bundle',folder:job.folder,root},'PROGRAM');
}
async function backup(job,root,archive,password){
 await runWorker(job,'./backup-job.mjs',{root,archive,password,purpose:'move'},'BACKUP');
 return {digest:await digestFile(archive),size:fs.statSync(archive).size};
}
function publicHealth({domain,ip}){
 return new Promise((resolve,reject)=>{
  const req=https.get({hostname:ip,servername:domain,headers:{Host:domain},path:'/ledger/health',
   agent:false,rejectUnauthorized:true,timeout:12000},res=>{
   let body='';
   res.on('data',bytes=>{body+=bytes;if(body.length>8192)res.destroy()});
   res.on('error',reject);
   res.on('end',()=>{try{
    const health=JSON.parse(body);
    if(res.statusCode===200&&health.ok===true&&health.version===VERSION)return resolve();
   }catch{}
   reject(issue('NETWORK'))});
  });
  req.once('timeout',()=>req.destroy(issue('NETWORK')));
  req.on('error',reject);
 });
}

function recordFile(root){
 const parent=path.dirname(root),file=path.join(parent,'.biin-server-move-'+hash(root));
 function sync(){
  const fd=fs.openSync(parent,'r');
  try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
 }
 return {
  read(){
   const stat=fs.lstatSync(file,{throwIfNoEntry:false});
   if(!stat)return null;
   if(!stat.isFile()||stat.nlink!==1||stat.size>600)return {};
   try{return JSON.parse(fs.readFileSync(file,'utf8'))||{}}catch{return {}}
  },
  write({id,domain},stage){
   const tmp=file+'-'+randomUUID();
   fs.writeFileSync(tmp,JSON.stringify({stage,id,domain}),{flag:'wx',mode:0o600,flush:true});
   fs.renameSync(tmp,file);sync();
  },
  remove(){fs.rmSync(file,{force:true});sync()}
 };
}

// Production adapters are selected solely from the installed distribution.
// Tests inject local stream peers, never network addresses or shell fragments.
export function createServerMove({root,origin,managed,hold,available,pause,
 enabled=installedSource(root,origin,managed),loadTransport=()=>import(transportPath),
 bundle=prepareProgram,makeBackup=backup,verifyHealth=publicHealth}){
 const journal=recordFile(root),prefix='.biin-outgoing-'+hash(root)+'-',parent=path.dirname(root);
 let job=null,closing=false,authorizing=false;
 if(enabled)try{
  for(const name of fs.readdirSync(parent)){
   if(name.startsWith(prefix)&&/^[a-zA-Z0-9]{6}$/.test(name.slice(prefix.length))){
    const dir=path.join(parent,name);
    if(fs.lstatSync(dir).isDirectory())fs.rmSync(dir,{recursive:true,force:true});
   }
  }
 }catch{/* Failure to enumerate old scratch space cannot authorize another move. */}
 const last=hold.active()?journal.read():null;
 if(last){
  const done=last.stage==='completed',before=last.stage==='backup';
  job={view:{stage:done?'completed':before?'failed':'uncertain',
   message:done?completed:before?'搬家在启用新站前中断，旧站仍暂停。可取消搬家恢复使用。':uncertain,
   ...(validDomain(last.domain)?{domain:last.domain}:{})}};
 }
 const busy=()=>!!(authorizing||job&&!terminal.has(job.view.stage));
 const locked=()=>busy()||['completed','uncertain'].includes(job?.view.stage);
 function view(identity){
  if(!job)return {enabled,stage:'idle',...(!enabled?{message:'请使用标准 Linux 云端工作台。若已安装，请检查搬家组件及当前版本的发布记录。'}:{})};
  if(job.identity&&identity!==job.identity&&beforeStart.has(job.view.stage))return {enabled,stage:'busy',message:'另一个登录窗口正在准备搬家，请回到原窗口操作。'};
  return {enabled,...job.view,paused:hold.active()};
 }
 function cleanup(current){
  clearTimeout(current.timer);
  current.abort?.abort();
  current.peer?.stop();
  current.worker?.terminate().catch(()=>{});
  if(current.folder)try{fs.rmSync(current.folder,{recursive:true,force:true,maxRetries:2})}catch{}
  current.peer=null;current.wire=null;current.check=null;
 }
 function error(current,cause){
  if(job!==current||terminal.has(current.view.stage))return;
  current.closed=true;
  const code=Object.hasOwn(messages,cause?.code)?cause.code:'NETWORK';
  if(current.commit){
   current.view={stage:'uncertain',domain:current.view.domain,message:uncertain};
  }else{
   if(current.paused){
    try{hold.resume();journal.remove()}catch{/* Never claim the old site is live if still held. */}
   }
   current.view={stage:'failed',message:messages[code]+(hold.active()?'旧站暂时仍暂停。':'旧站可继续使用。')};
  }
  cleanup(current);
 }
 function guard(current){
  if(job!==current||current.closed||closing)throw issue('EXPIRED');
 }
 function limit(current,ms,code){
  clearTimeout(current.timer);
  current.timer=setTimeout(()=>error(current,issue(code)),ms).unref();
 }
 function launch(current,fn){
  void fn().catch(e=>error(current,e));
 }
 function authorize(current){
  guard(current);
  try{current.check()}catch{throw issue('AUTH')}
  if(!available())throw issue('QUIET');
 }
 async function identify(current,config){
  const transport=await loadTransport();
  const dest=await transport.resolveDestination(config,origin);
  guard(current);
  const fingerprint=await transport.inspectHost(dest,current.abort.signal);
  authorize(current);
  current.dest=dest;
  current.view={...current.view,...dest,fingerprint,stage:'identity',expiresAt:Date.now()+timeout};
  limit(current,timeout,'EXPIRED');
 }
 async function resolveAgain(current){
  const transport=await loadTransport();
  const dest=await transport.resolveDestination(current.dest,origin);
  guard(current);
  if(dest.ip!==current.dest.ip||dest.domain!==current.dest.domain||dest.port!==current.dest.port||
   dest.username!==current.dest.username)throw issue('SSH_IDENTITY');
  return {transport,dest};
 }
 async function check(current,password){
  const {transport,dest}=await resolveAgain(current);
  authorize(current);
  current.folder=fs.mkdtempSync(path.join(parent,prefix));
  const build=await bundle(current,root);
  authorize(current);
  current.build=build;
  const peer=await transport.openDestination(dest,current.view.fingerprint,password,current.abort.signal);
  password=null;
  if(job!==current||current.closed){peer.stop();return}
  current.peer=peer;
  const wire=current.wire=moveWire(peer);
  await wire.line([dest.domain,current.region,process.arch,build.requiredBytes,build.digest].join(' '));
  await wire.expect('READY');
  authorize(current);
  current.view={...current.view,stage:'ready',version:VERSION,expiresAt:Date.now()+timeout};
  limit(current,timeout,'EXPIRED');
 }
 async function deploy(current){
  const {wire,build}=current;
  await resolveAgain(current);authorize(current);
  await wire.line('INSTALL '+build.size);
  await wire.sendFile(path.join(current.folder,'program.tar.gz'),build.size);
  await wire.expect('INSTALLED');
  await resolveAgain(current);
  // No business pause until the new host has an installed, stopped, certified site.
  for(let n=0;;n++){
   authorize(current);
   try{pause();break}catch(e){
    if(hold.active()||n>=20||e.status!==409)throw issue('QUIET');
    await delay(500);
   }
  }
  current.paused=true;
  const {id,domain}=current.view;
  const receipt={id,domain};
  journal.write(receipt,'backup');
  current.view={stage:'backup',domain,id};
  limit(current,24*3600000,'NETWORK');
  const archive=path.join(current.folder,'workspace.baice');
  const password=randomBytes(32).toString('base64url');
  const pack=await makeBackup(current,root,archive,password);
  authorize(current);
  current.view={stage:'sending',domain,id,done:0,total:pack.size};
  await wire.line('BACKUP '+pack.size+' '+pack.digest+' '+Buffer.from(password).toString('base64url'));
  await wire.sendFile(archive,pack.size,n=>{current.view.done=n});
  guard(current);
  current.view={stage:'verifying',domain,id};
  await wire.expect('VERIFIED');
  await resolveAgain(current);
  authorize(current);
  if(!hold.active())throw issue('QUIET');
  // Persist uncertainty BEFORE a single byte of activation can reach the peer.
  journal.write(receipt,'activating');
  current.commit=true;
  current.view={stage:'activating',domain,id};
  limit(current,180000,'NETWORK');
  await wire.line('ACTIVATE');
  await wire.expect('ACTIVE');
  await verifyHealth(current.dest);
  guard(current);
  journal.write(receipt,'completed');
  current.view={stage:'completed',domain,id,message:completed};
  cleanup(current);
 }
 async function handle({input,identity,authenticate,reauthenticate}){
  if(!enabled)fail('当前安装暂不支持直接搬到空白服务器。');
  if(closing||authorizing||hold.active())fail('工作台正在维护，请稍后查看进度。');
  const {action,id}=input;
  if(!identity)fail('请重新登录主账号。',401);
  if(action==='cancel'){
   if(!job||job.identity!==identity||id!==job.view.id||!beforeStart.has(job.view.stage))fail('当前阶段不能取消。');
   job.closed=true;cleanup(job);job=null;
   return {serverMove:view(identity)};
  }
  if(!available())fail('请先结束其他备份、迁移或升级任务。');
  if(action==='identify'){
   if(locked())fail('请先结束当前搬家任务。');
   const domain=typeof input.domain==='string'?input.domain.trim().toLowerCase().replace(/^https:\/\//,'').replace(/\/$/,''):'';
   if(!validDomain(domain))fail(messages.SSH_DESTINATION,400);
   authorizing=true;
   try{
    await reauthenticate(input.currentPassword,'server-move');
    authenticate();
    if(closing||!available()||hold.active())fail('维护状态已改变。');
    const current=job={identity,abort:new AbortController(),check:authenticate,view:{stage:'identifying',domain,id:randomUUID()}};
    limit(current,60000,'SSH_CONNECT');
    const config={domain,username:input.username,port:input.port};
    launch(current,()=>identify(current,config));
   }finally{authorizing=false}
  }else{
   const current=job;
   if(!current||!current.view.id||current.view.id!==id||current.identity!==identity)fail('请从发起搬家的登录窗口继续。');
   const state=current.view;
   if(action==='check'&&state.stage==='identity'){
    if(input.verified!==true||!['outside','mainland'].includes(input.region))fail('请核实新服务器身份和所在地区。',400);
    if(typeof input.password!=='string'||!input.password||Buffer.byteLength(input.password)>512||/[\0\r\n]/.test(input.password))fail('请填写有效的服务器登录密码。',400);
    current.region=input.region;state.stage='checking';delete state.expiresAt;
    limit(current,240000,'SSH_CONNECT');
    const password=input.password;input.password=null;
    launch(current,()=>check(current,password));
   }else if(action==='start'&&state.stage==='ready'){
    if(input.confirm!==true||input.agreeTls!==true)fail('请核对搬迁范围并同意证书申请后再开始。',400);
    authorizing=true;
    try{
     await reauthenticate(input.currentPassword,'server-move');
     authenticate();guard(current);
     if(!available()||hold.active()||current.view.stage!=='ready')fail('请重新检查服务器。');
     state.stage='installing';delete state.expiresAt;
     limit(current,30*60000,'INSTALL');
     launch(current,()=>deploy(current));
    }finally{authorizing=false}
   }else fail('步骤已改变，请刷新状态，不要重复提交。');
  }
  return {serverMove:view(identity)};
 }
 return {handle,view,busy,locked,clear(){if(!locked()){journal.remove();job=null}},
  shutdown(){closing=true;if(job){job.closed=true;cleanup(job)}}};
}
