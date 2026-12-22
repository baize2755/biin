// Root supervises only fixed systemd operations. All workspace and protocol
// handling runs as biin-opc. No request can supply SSH arguments, unit names,
// filesystem paths or commands to this controller.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync,fork,spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';

const home='/var/lib/biin-opc',root=home+'/data',config='/etc/biin-opc',hold=config+'/transfer.hold';
const command='/bin/bash /opt/biin-opc/app/tools/transfer-service.sh receive';
const units=['biin-opc.service','biin-opc-edge.service'];
const ensure=ok=>{if(!ok)throw Error('维护状态不符')};
const exists=file=>fs.lstatSync(file,{throwIfNoEntry:false});
const text=file=>fs.readFileSync(file,'utf8').trim();
const exec=(file,args,options={})=>execFileSync(file,args,{encoding:'utf8',timeout:120000,stdio:['ignore','pipe','ignore'],...options})?.trim();
const system=(...args)=>exec('/usr/bin/systemctl',args);
const checked=async retries=>{
  for(let n=0;n<retries;n++){
    try{
      // setup.sh reuses the deployment lock and checks TLS, login, 401 and 404.
      exec('/bin/bash',['/opt/biin-opc/setup.sh','status'],{stdio:['ignore','ignore','ignore','ignore','ignore','ignore','ignore','ignore','ignore',9],encoding:'utf8'});
      return;
    }catch{if(n+1<retries)await delay(1000)}
  }
  throw Error('本机验收失败');
};
function syncConfig(){
  const fd=fs.openSync(config,'r');
  try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
async function enable(role){
  ensure(text(hold)===role&&exists(root)?.isDirectory()&&exists(root+'/bridge.secret')?.isFile()&&exists(root+'/data/filmledger.sqlite3')?.isFile());
  fs.unlinkSync(hold);syncConfig();
  system('enable','--now',...units);
  await checked(15);
}
async function freeze(){
  await checked(1);
  fs.writeFileSync(hold,'source\n',{flag:'wx',mode:0o600,flush:true});syncConfig();
  try{
    system('stop',...units.toReversed());
    for(const unit of units)ensure(system('show','--property=ActiveState','--value',unit)==='inactive');
    ensure(system('show','--property=Result','--value',units[0])==='success'&&!exists(root+'/.running'));
  }catch(error){
    // No data handoff is possible before the freeze acknowledgement.
    await enable('source');throw error;
  }
}

function signature(){
  const hash=createHash('sha256');
  function walk(name){
    const stat=fs.lstatSync(name);
    ensure(stat.uid===0&&!(stat.mode&0o022));
    if(stat.isDirectory()){
      for(const part of fs.readdirSync(name).sort())walk(path.join(name,part));
    }else{
      ensure(stat.isFile());
      hash.update(JSON.stringify([name,stat.size])).update(fs.readFileSync(name));
    }
  }
  for(const file of ['start.mjs','cloud','desktop','network','lib','tools','/opt/biin-opc/front.mjs','/opt/biin-opc/preflight.mjs'])walk(file);
  return hash.digest('hex');
}

export async function operate({child,mode,stop=freeze,recover=()=>enable('source'),activate=()=>enable('recipient')}){
  let stage='initial';
  const allowed=mode==='send'?{initial:'freeze',freeze:'resume'}:{initial:'activate'};
  let busy=false;
  child.on('message',async op=>{
    if(busy||op!==allowed[stage]||typeof op!=='string'){child.kill();return}
    busy=true;
    try{
      if(op==='freeze')await stop();
      else if(op==='resume')await recover();
      else if(op==='activate')await activate();
      stage=op;
      if(child.connected)child.send('ok');
    }catch{if(child.connected)child.send('error')}
    finally{busy=false}
  });
  const [code]=await once(child,'exit');
  ensure(code===0&&!busy&&stage===(mode==='send'?'freeze':'activate'));
}

export async function worker({mode,root,origin,target,build}){
  const {channel,sendWorkspace,receive}=await import('./transfer.mjs');
  const wire=channel(process.stdin,process.stdout);
  async function request(op){
    const response=once(process,'message');
    process.send(op);
    ensure((await response)[0]==='ok');
  }
  const args={wire,root,origin,target,build};
  function report(status){
    try{
      const file=path.join(path.dirname(root),'.opc-transfer-result');
      const temp=file+'-'+process.pid;
      const hash=createHash('sha256').update(root).digest('hex');
      fs.writeFileSync(temp,hash+' '+status,{mode:0o600,flag:'wx'});
      fs.renameSync(temp,file);
    }catch{/* A receipt cannot reverse a completed handoff. */}
  }
  if(mode==='receive'){
    await receive({...args,activate:async()=>{await request('activate');report('completed')}});
  }else{
    try{await sendWorkspace({...args,freeze:()=>request('freeze'),resume:()=>request('resume')})}
    catch(e){report('failed');throw e}
  }
}

async function supervisor(mode,target){
  ensure(process.getuid()===0&&['send','receive'].includes(mode));
  ensure(process.cwd()==='/opt/biin-opc/app'&&text('/opt/biin-opc/.biin-350')==='biin-opc');
  ensure(fs.fstatSync(9).ino===fs.statSync('/run/biin-deploy.lock').ino);
  const origin=text(config+'/current/origin');
  ensure(new URL(origin).origin===origin&&origin.startsWith('https://'));
  const env=text(config+'/current/common').split('\n');
  ensure(env.includes('LEDGER_DATA_DIR='+root)&&env.includes('BAICE_PUBLIC_ORIGIN='+origin));
  ensure(text('start.mjs').includes('transfer.hold'));
  const uid=Number(exec('/usr/bin/id',['-u','biin-opc'])),gid=Number(exec('/usr/bin/id',['-g','biin-opc']));
  const base=fs.lstatSync(home);
  ensure(base.isDirectory()&&base.uid===uid&&!(base.mode&0o077)&&uid>0&&gid>0);
  // A newer OTA may live outside the installation tree. Require an operator to reconcile it first.
  for(const name of fs.readdirSync(home))if(name.startsWith('.BaiceVersions-'))ensure(!exists(path.join(home,name,'active.json')));
  const build=signature();
  let peer;
  if(mode==='send'){
    ensure(!exists(hold)&&exists(root)?.isDirectory()&&exists(root+'/.running')?.isFile());
    ensure(/^[a-z0-9][a-z0-9.-]{0,251}[a-z0-9]$/.test(target)&&!target.includes('..'));
    const profile=fs.lstatSync(config+'/transfer.ssh');
    ensure(profile.uid===0&&profile.isFile()&&!(profile.mode&0o077));
    await checked(1);
    peer=spawn('/usr/bin/ssh',['-F',config+'/transfer.ssh','-T','-a','-x','-S','none',
      '-oBatchMode=yes','-oIdentitiesOnly=yes','-oStrictHostKeyChecking=yes','-oClearAllForwardings=yes',
      '-oConnectTimeout=15','-oServerAliveInterval=15','-oServerAliveCountMax=3',target,command],
      {stdio:['pipe','pipe','ignore']});
    peer.on('error',()=>{});
  }else{
    ensure(text(hold)==='recipient'&&!exists(root));
    for(const unit of units)ensure(system('show','--property=ActiveState','--value',unit)==='inactive');
  }
  process.setgroups([]);
  const child=fork(new URL('./transfer-service.mjs',import.meta.url),['worker'],{
    uid,gid,env:{HOME:home,PATH:'/usr/bin:/bin'},execArgv:['--no-warnings'],
    stdio:[peer?.stdout??'inherit',peer?.stdin??'inherit','ignore','ipc']
  });
  if(peer){
    peer.stdout.destroy();peer.stdin.destroy();
  }
  child.send({mode,root,origin,target,build});
  try{await operate({child,mode})}
  finally{if(peer&&peer.exitCode===null)peer.kill()}
  if(mode==='send'){
    // Older systemd definitions may predate the additional hold condition.
    system('disable',...units);
    console.error('目标工作台已通过本机 HTTPS 验收。旧工作台保持停用，请切换入口并做公网验收。');
  }
}

if(import.meta.main){
  process.umask(0o077);
  try{
    if(process.argv[2]==='worker'){
      ensure(process.getuid()!==0&&process.send);
      await worker((await once(process,'message'))[0]);
      process.disconnect();process.stdin.destroy();
    }else await supervisor(process.argv[2],process.argv[3]);
  }catch{
    console.error('未确认迁移完成。请在两端核实服务、迁移保护和数据状态，避免双写。');
    process.exit(1);
  }
}
