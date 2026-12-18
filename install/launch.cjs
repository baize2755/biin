'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {pathToFileURL}=require('node:url');
const {spawn}=require('node:child_process');
const http=require('node:http');
const {parse,verify,bridge,listen,rand,diagnostic,json,reader}=require('./connection.cjs');
const {readName,setName,iconFor}=require('./branding.cjs');
const root=path.dirname(__dirname),kind=fs.readFileSync(path.join(__dirname,'product.txt'),'utf8').trim();
if(!['cloud','local','hub'].includes(kind))throw Error('Unknown installation');
const windows=process.platform==='win32',tray=process.env.BIIN_TRAY==='1';
const profileDir=path.join(os.homedir(),'.biin-desktop',kind);
const pref=path.join(profileDir,'server.json');
process.chdir(root);
let formServer,formOrigin,active,config,working=false,quitting=false,openLocal,started=false;
const key=rand();
function browse(u){
 if(quitting)return;
 if(!/^http:\/\/127\.0\.0\.1:\d+\//.test(u))throw Error('Local window required');
 if(!tray&&process.argv.includes('--check-ui'))return console.log('WINDOW '+u);
 const childEnv={...process.env};
 for(const k of Object.keys(childEnv))if(/ARK_|TOKEN|API_KEY|SECRET|PASSWORD|BIIN_|LEDGER_/i.test(k))delete childEnv[k];
 const opts={env:childEnv,shell:false,detached:true,stdio:'ignore',windowsHide:true};
 const open=()=>{const c=windows?spawn(path.join(process.env.SystemRoot,'System32','rundll32.exe'),['url.dll,FileProtocolHandler',u],opts):spawn('/usr/bin/open',[u],opts);c.once('error',()=>{console.error('无法打开系统浏览器。');process.exitCode=9;stop()});c.unref()};
 if(windows){
  const edge=path.join(process.env['ProgramFiles(x86)']||'C:\\Program Files (x86)','Microsoft','Edge','Application','msedge.exe');
  if(fs.existsSync(edge)){const c=spawn(edge,['--app='+u],{...opts,windowsHide:false});c.once('error',open);c.unref();return}
 }
 open()
}
function stop(){
 if(quitting)return;quitting=true;
 active?.close();formServer?.close();formServer?.closeAllConnections();
 process.stdin.pause();process.stdin.destroy();
 if(kind==='local'&&started){process.emit('SIGTERM');return}
 process.exit(process.exitCode||0)
}
function present(action){
 if(quitting)return;
 if(kind==='local'){if(openLocal)openLocal();return}
 if(!formOrigin)return;
 if(action==='settings'||!active)browse(formOrigin+'/#'+key);
 else browse(active.open())
}
async function connect(input,save){
 if(working)throw Object.assign(Error('正在连接，请稍候。'),{friendly:true});
 working=true;
 let next,client;
 try{
  const {profile,fragment}=parse(kind,input);
  client=await verify(profile);
  next=await bridge(client,iconFor(kind));
  if(quitting){next.close();throw Error('stopped')}
  if(save){try{
   fs.mkdirSync(profileDir,{recursive:true,mode:0o700});
   const tmp=pref+'.'+rand();
   fs.writeFileSync(tmp,JSON.stringify(profile),{mode:0o600,flag:'wx',flush:true});
   fs.renameSync(tmp,pref);
   if(kind!=='hub'&&profile.label)setName(kind,profile.label);
  }catch{throw Object.assign(Error('服务器验证成功，但本机无法保存连接。请检查用户目录的写入权限和磁盘空间。'),{friendly:true})}
  }
  config=profile;
  active?.close();active=next;
  return active.open(fragment);
 }catch(e){if(next)next.close();else client?.agent.destroy();throw e}
 finally{working=false}
}
async function remote(){
 let issue='',rewrite=false;
 if(fs.existsSync(pref)){
  try{
   const data=JSON.parse(fs.readFileSync(pref,'utf8'));
   if(data.kind!==kind)throw Error('kind');
   config=parse(kind,data).profile;
   rewrite=kind==='hub'&&(data.address!==config.address||Object.keys(data).some(field=>!['kind','address'].includes(field)));
  }catch{issue=kind==='hub'?'请重新连接，填写部署管理员提供的柏应 HTTPS 管理域名。':'旧连接无法识别，请核对地址后重新连接。'}
 }
 const assets={'/':['connect.html','text/html'],'/connect.js':['connect.js','text/javascript'],'/connect.css':['connect.css','text/css']};
 formServer=http.createServer(async(req,res)=>{
  if('http://'+req.headers.host!==formOrigin)return json(res,403,{});
  if(req.method==='GET'&&['/favicon.ico','/app-icon.png'].includes(req.url)){res.writeHead(200,{'content-type':'image/png','cache-control':'no-store','x-content-type-options':'nosniff'});return res.end(iconFor(kind))}
  const safe={'referrer-policy':'no-referrer','cache-control':'no-store','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"};
  if(req.method==='GET'&&Object.hasOwn(assets,req.url)){
   const [f,type]=assets[req.url];
   res.writeHead(200,{...safe,'content-type':type+'; charset=utf-8'});res.end(fs.readFileSync(path.join(__dirname,f)));return
  }
  if(req.method!=='POST'||req.headers.origin!==formOrigin||req.headers['x-biin-window']!==key||req.headers['content-type']!=='application/json')return json(res,403,{});
  try{
   if(req.url==='/info')return json(res,200,{kind,config,issue,brand:readName(kind),connected:!!active});
   if(req.url==='/connect'){
    const fields=await reader(req);
    const next=await connect(fields,true);issue='';
    return json(res,200,{next});
   }
   return json(res,404,{});
  }catch(e){json(res,400,{error:diagnostic(e,kind)})}
 });
 formOrigin=await listen(formServer);
 if(config){try{return browse(await connect(config,rewrite))}catch(e){issue=diagnostic(e,kind)}}
 present('settings');
}
async function local(){
 const base=path.join(os.homedir(),'BiinLocal','Workspace');
 const test=http.createServer();const origin=await listen(test);
 await new Promise(r=>test.close(r));
 // The local product cannot be redirected by variables inherited from another installation.
 for(const name of ['BAICE_PUBLIC_ORIGIN','BAICE_PRACTICE_STUDIO','ARK_API_KEY','LEDGER_BRIDGE_TOKEN','BAICE_DISABLE_OTA'])delete process.env[name];
 process.env.LEDGER_DATA_DIR=base;process.env.LEDGER_PORT=new URL(origin).port;
 process.env.BIIN_INSTALLED_LOCAL='1';
 process.argv.push('--no-open');
 await import(pathToFileURL(path.join(root,'start.mjs')).href);
 started=true;
 const entry=origin+'/ledger/access/';
 openLocal=()=>browse(entry);
 if(!tray&&process.argv.includes('--check-ui'))return openLocal();
 const {reissue}=await import(pathToFileURL(path.join(root,'tools','setup-entry.mjs')).href);
 const reply=await reissue(Number(new URL(origin).port),process.env.LEDGER_BRIDGE_TOKEN,origin).catch(()=>null);
 if(reply?.status===201)browse(entry+'#setup='+reply.token);
 else openLocal();
}
async function main(){
 process.once('SIGINT',()=>{if(kind!=='local')stop()});
 process.once('SIGTERM',()=>{if(kind!=='local')stop()});
 if(tray||process.argv.includes('--check-ui')){
  const lines=require('node:readline').createInterface({input:process.stdin});
  lines.on('line',s=>{if(s==='quit'){stop();lines.close()}else if(s==='open'||s==='settings')present(s)});
  lines.on('close',stop);
 }
 await(kind==='local'?local():remote());
}
main().catch(e=>{console.error('无法打开应用。请核对当前用户目录、数据完整性和端口占用。',e.code||'');process.exit(3)});
