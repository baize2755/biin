import fs from 'node:fs';
import path from 'node:path';
import {createConnection} from 'node:net';
import {createHash,randomUUID} from 'node:crypto';
import {Worker} from 'node:worker_threads';
import {pipeline} from 'node:stream';
import {ownerOnly} from './windows-private.mjs';

const fail=(message,status=409)=>{throw Object.assign(Error(message),{status})};
const unavailable=()=>fail('迁移助手未连接，请先由运维核对目标服务器并完成配对。');
const idle={status:'unpaired',target:'',message:'尚未配对目标服务器。'};
const conflict=new Set(['copying','prepared','switching','blocked']);
const transferSocket=root=>path.join(path.dirname(root),'.opc-transfer.sock');

function lastTransfer(root){
  try {
    const file=path.join(path.dirname(root),'.opc-transfer-result');
    const stat=fs.lstatSync(file);
    if(stat.isFile()&&stat.size<128&&Date.now()-stat.mtimeMs<86400000){
      const [workspace,status]=fs.readFileSync(file,'utf8').split(' ');
      if(workspace===createHash('sha256').update(root).digest('hex')){
        if(status==='completed')return {...idle,status,message:'已接收并通过本机 HTTPS 检查。请核对公网入口和最新业务。'};
        if(status==='failed')return {...idle,status,message:'上次迁移未完成或配对已过期。请让运维核对两端后重新配对。'};
      }
    }
  }catch{}
  return idle;
}
const span={scan:[0,0],snapshot:[0,10],encrypt:[10,50],verify:[60,39]};

// The RPC socket is in the service's private parent directory. Neither a host,
// a command nor a credential supplied by the browser is used to open a connection.
export async function requestTransfer(root,request) {
  const socket=transferSocket(root);
  if(!fs.existsSync(socket))return request.action==='status'?lastTransfer(root):unavailable();
  return new Promise((resolve,reject)=>{
    const client=createConnection(socket);
    let response='';
    const stop=()=>{client.destroy();reject(Object.assign(Error('迁移助手暂不可用，请检查配对状态。'),{status:409}))};
    client.setTimeout(3000,stop);
    client.on('error',stop);
    client.on('connect',()=>client.write(JSON.stringify({...request,workspace:createHash('sha256').update(root).digest('hex')})+'\n'));
    client.on('data',b=>{response+=b;if(response.length>4096)stop()});
    client.on('end',()=>{
      try {
        const result=JSON.parse(response);
        if(!result.status||result.error)return stop();
        resolve(result);
      } catch {stop()}
    });
  });
}

export function createMaintenance({root,cloud,ttl=3600000,now=Date.now,transfer=requestTransfer}){
  const directory=path.dirname(root);
  const prefix='.biin-export-'+createHash('sha256').update(root).digest('hex').slice(0,24)+'-';
  let job=null,worker=null,authorizing=false,closing=false,expiry;
  const remove=folder=>{
    try{fs.rmSync(folder,{recursive:true,force:true,maxRetries:2})}
    catch{setTimeout(()=>remove(folder),60000).unref()}
  };
  // start.mjs owns the workspace lock. Recover only our private temporary jobs.
  if(fs.existsSync(path.join(root,'.running')))try{
    for(const name of fs.readdirSync(directory)){
      if(name.startsWith(prefix)&&/^[A-Za-z0-9]{6}$/.test(name.slice(prefix.length))){
        const entry=path.join(directory,name);
        if(fs.lstatSync(entry).isDirectory())remove(entry);
      }
    }
  }catch{/* Failure to enumerate stale exports must not prevent a studio from starting. */}
  function drop(){
    clearTimeout(expiry);
    if(job?.readers){job.discard=true;return}
    if(job?.folder)remove(job.folder);
    job=null;
  }
  function visible(owner,identity){
    if(job?.view.expiresAt<=now())drop();
    return job?.owner===owner&&!job.discard&&(job.view.purpose!=='reset'||identity===job.identity)?{...job.view}:null;
  }
  function launch(owner,password,purpose,identity){
    if(job?.readers)fail('还有备份正在下载，请稍后再试。');
    drop();
    let folder;
    try{folder=fs.mkdtempSync(path.join(directory,prefix))}
    catch{fail('未能准备临时文件，请检查可用空间和权限。')}
    const view={id:randomUUID(),status:'running',phase:'scan',done:0,total:0,files:0,
      percent:null,etaSeconds:null,startedAt:now(),...(purpose?{purpose,downloaded:false}:{})};
    const archive=path.join(folder,'workspace.baice');
    const current=job={owner,folder,archive,view,readers:0,identity};
    let start=now(),ready=false,space=false,changed=false;
    function finish(){
      if(job!==current)return;
      worker=null;
      view.etaSeconds=null;
      if(ready&&fs.existsSync(archive)){
        view.size=fs.statSync(archive).size;
        view.percent=100;view.status='ready';
      }else{
        view.status='failed';
        view.error=changed?'备份时工作台有更新，请等大家保存并退出后重新备份。':space?'临时磁盘空间不足，请清理空间后重试。':'未能生成可校验的备份，请检查原件、可用空间或稍后重试。';
        remove(folder);
      }
      view.expiresAt=now()+ttl;
      expiry=setTimeout(drop,ttl);expiry.unref();
    }
    try{
      ownerOnly(folder,true);
      worker=new Worker(new URL('./backup-job.mjs',import.meta.url),{workerData:{root,archive,password,purpose,owner}});
      worker.on('message',m=>{
        if(m.ready){current.stamp=m.stamp;view.files=m.files;ready=true;return}
        if(m.failed){space=m.space;changed=m.changed;return}
        if(!Object.hasOwn(span,m.phase))return;
        if(m.phase!==view.phase)start=now();
        const {phase,done,total,files}=m;
        const [base,width]=span[phase];
        const percent=total?base+Math.floor(width*Math.min(done/total,1)):null;
        // Infer remaining I/O from this pass only. Encryption has a second read pass.
        const left=total-done+(phase==='encrypt'?total:0);
        const etaSeconds=done>=Math.min(1024*1024,total*0.1)&&done>0&&left>0&&now()-start>=500&&['encrypt','verify'].includes(phase)?
          Math.max(1,Math.ceil(left*(now()-start)/done/1000)):null;
        Object.assign(view,{phase,done,total,files,percent,etaSeconds});
      });
      worker.once('error',()=>{ready=false});
      worker.once('exit',code=>{if(code!==0)ready=false;finish()});
    }catch{finish()}
  }

  async function handle(owner,body,reauthenticate,options={}){
    if(!body){
      const migration=cloud?await transfer(root,{action:'status'}).catch(()=>({...idle,status:'blocked',message:'迁移状态暂不可用，请联系运维核对。'})):null;
      return {backup:visible(owner,options.identity),migration};
    }
    if(closing||worker||authorizing)fail('正在执行维护任务，请稍后查看进度。');
    authorizing=true;
    try {
      const {action,password,target,id,confirm,purpose}=body;
      if(action==='resume'&&options.resume){
        await reauthenticate(body.currentPassword);
        if(closing||job?.readers)fail('请等文件下载结束。');
        options.resume();
        drop();
        return {backup:null,migration:idle};
      }
      if(purpose!==undefined&&(!options.beforeBackup||!['move','reset'].includes(purpose)||action!=='backup'))fail('备份用途无效。',400);
      if(!['backup','prepare','switch'].includes(action))fail('请选择支持的操作。',400);
      let migration=cloud?await transfer(root,{action:'status'}):null;
      if(action==='backup'){
        if(conflict.has(migration?.status))fail('迁移尚未结束，暂不能开始新备份。');
        if(typeof password!=='string'||Array.from(password.trim()).length<12||password.length>512||
           password===body.currentPassword||password.includes('\0'))fail('请使用与登录密码不同的独立备份密码，至少 12 个字符。',400);
        await reauthenticate(body.currentPassword);
        if(closing)fail('工作台正在关闭。');
        if(purpose){
          if(job?.readers||cloud&&fs.existsSync(transferSocket(root)))fail('请先完成下载或已有的配对迁移。');
          options.beforeBackup(purpose);
        }
        launch(owner,password,purpose,options.identity);
      }else{
        if(!migration?.target||migration.target!==target)unavailable();
        if(job?.readers)fail('请先完成本机备份下载，避免切换时中断。');
        if(action==='prepare'){
          if(migration.status!=='idle')fail('迁移已在进行，请查看当前进度。');
          await reauthenticate(body.currentPassword);
        }else if(migration.status!=='prepared'||!id||id!==migration.id||confirm!==true){
          fail('请核对预同步结果，并确认暂停旧站写入。');
        }
        if(closing)fail('工作台正在关闭。');
        migration=await transfer(root,{action,target,id: migration.id,owner});
      }
      return {backup:visible(owner,options.identity),migration};
    }finally{authorizing=false}
  }

  function download(owner,id,req,res,identity){
    const view=visible(owner,identity);
    if(!view||view.status!=='ready'||view.id!==id)fail('备份不存在或已经到期，请重新生成。',404);
    const current=job;
    const {size}=view;
    const headers={'Content-Type':'application/octet-stream','Accept-Ranges':'bytes','X-Content-Type-Options':'nosniff',
      'Cache-Control':'private, no-store','Cross-Origin-Resource-Policy':'same-origin','Referrer-Policy':'no-referrer',
      'Content-Disposition':'attachment; filename="BIIN-'+new Date(view.startedAt).toISOString().slice(0,10)+'-'+id.slice(0,8)+'.baice"'};
    let start=0,end=size-1;
    const range=req.headers.range;
    if(range){
      const match=/^bytes=(\d+)-(\d*)$/.exec(range);
      start=Number(match?.[1]);if(match?.[2])end=Math.min(end,Number(match[2]));
      if(!Number.isSafeInteger(start)||start>end){res.writeHead(416,{...headers,'Content-Range':'bytes */'+size});return res.end()}
      headers['Content-Range']='bytes '+start+'-'+end+'/'+size;
    }
    current.readers++;
    res.writeHead(range?206:200,{...headers,'Content-Length':end-start+1});
    pipeline(fs.createReadStream(current.archive,{start,end}),res,error=>{
      if(!error&&res.writableFinished&&start===0&&end===size-1&&view.purpose)current.view.downloaded=true;
      current.readers--;
      if(!current.readers&&current.discard&&job===current)drop();
    });
  }
  function protection(owner,id,identity){
    const view=visible(owner,identity);
    if(!view||view.id!==id||view.purpose!=='reset'||job.identity!==identity||!job.stamp||
       view.status!=='ready'||!view.downloaded||job.readers)fail('请在本次登录中先生成并完整下载重置备份。');
    return job.stamp;
  }
  return {handle,download,protection,busy:()=>Boolean(worker||authorizing||job?.readers||cloud&&fs.existsSync(transferSocket(root))),async shutdown(){
    closing=true;
    if(worker)await worker.terminate();
    drop();
  }};
}
