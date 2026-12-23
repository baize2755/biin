// Only the installed, root-managed program is eligible. The archive never walks
// HOME, /etc, user uploads, SSH state, a release cache or the service's data.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {parentPort,workerData} from 'node:worker_threads';
import {inventory} from '../lib/safecopy.mjs';
import {transient} from '../lib/online-backup.mjs';

const directories=['cloud','desktop','lib','network','tools'];
const assets=new Set(['cloud/public/guide/core.json','cloud/public/guide/details.json','lib/services.json']);
const valid=name=>!name.split('/').some(n=>n.startsWith('.')||n==='node_modules')&&
 (/\.(?:mjs|cjs|js|css|html|ts|png|webmanifest|wasm|sh|sql|md|txt)$/.test(name)||
 name.endsWith('/LICENSE')||name==='cloud/public/guide/manual.pdf'||assets.has(name));
function check(ok){if(!ok)throw Error('程序文件不匹配')}
export async function digestFile(file){
 const hash=createHash('sha256');
 for await(const part of fs.createReadStream(file,{flags:fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW}))hash.update(part);
 return hash.digest('hex');
}
function trusted(name,uid,dir=false){
 const stat=fs.lstatSync(name);
 check(stat.uid===uid&&(stat.mode&0o022)===0&&(dir?stat.isDirectory():stat.isFile()));
}
export function stageRelease({base,folder,runtime,uid=0,trustRoot='/'}){
 const app=path.join(base,'app'),stage=path.join(folder,'program');
 const output=path.join(folder,'program.tar.gz');
 for(const source of [app,runtime]){
  for(let dir=path.dirname(source);dir!=='/';dir=path.dirname(dir)){
   trusted(dir,uid,true);
   if(dir===trustRoot)break;
  }
 }
 trusted(app,uid,true);
 fs.mkdirSync(stage,{mode:0o700});
 function put(source,relative){
  trusted(source,uid);
  const dest=path.join(stage,relative);
  fs.mkdirSync(path.dirname(dest),{recursive:true,mode:0o700});
  fs.copyFileSync(source,dest,fs.constants.COPYFILE_EXCL);
  fs.chmodSync(dest,relative==='runtime/node'?0o755:0o644);
 }
 function tree(relative){
  const source=path.join(app,relative);
  trusted(source,uid,true);
  for(const name of fs.readdirSync(source)){
   const file=relative+'/'+name;
   check(!name.startsWith('.')&&name!=='node_modules'&&!/[\x00-\x1f\\]/.test(name));
   if(fs.lstatSync(path.join(app,file)).isDirectory())tree(file);
   else{check(valid(file));put(path.join(app,file),file)}
  }
 }
 for(const name of directories)tree(name);
 put(path.join(app,'start.mjs'),'start.mjs');
 put(runtime,'runtime/node');
 for(const file of ['front.mjs','preflight.mjs','setup.sh']){
  put(path.join(base,file==='setup.sh'?'move-setup.sh':file),'deploy/cloud/'+file);
 }
 execFileSync('/usr/bin/tar',['--sort=name','--mtime=@0','--owner=0','--group=0','--numeric-owner',
  '-czf',output,'--','start.mjs',...directories,'deploy','runtime'],{
   cwd:stage,env:{PATH:'/usr/bin:/bin',LC_ALL:'C'},stdio:'ignore',timeout:180000
  });
 return output;
}
if(parentPort&&workerData?.task==='move-bundle'){
 try{
  const {root,folder}=workerData;
  const file=stageRelease({base:'/opt/biin-opc',folder,runtime:process.execPath});
  const rows=inventory(root,(n,d)=>n.endsWith('.sqlite3-wal')?false:transient(n,d));
  const size=fs.statSync(file).size;
  const requiredBytes=3*rows.reduce((n,row)=>n+row.size+512,0);
  check(Number.isSafeInteger(requiredBytes)&&size>0&&size<=1024**3);
  parentPort.postMessage({size,digest:await digestFile(file),requiredBytes});
 }catch{parentPort.postMessage({error:true})}
}
