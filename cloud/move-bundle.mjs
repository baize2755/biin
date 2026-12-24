// Use the installed distribution and, if active, the verified OTA package.
// The archive never walks HOME, /etc, uploads, SSH state or the release cache.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {parentPort,workerData} from 'node:worker_threads';
import {inventory} from '../lib/safecopy.mjs';
import {transient} from '../lib/online-backup.mjs';
import {programFile} from '../lib/update-format.mjs';
import {moveRelease,verifiedMoveFiles,pinMoveInstaller} from './move-release.mjs';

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
export function stageRelease({base,folder,runtime,uid=0,trustRoot='/',root,program}){
 const app=path.join(base,'app'),stage=path.join(folder,'program');
 const output=path.join(folder,'program.tar.gz');
 for(const source of [app,runtime]){
  for(let dir=path.dirname(source);dir!=='/';dir=path.dirname(dir)){
   trusted(dir,uid,true);
   if(dir===trustRoot)break;
  }
 }
 trusted(app,uid,true);
 const release=root||program?moveRelease({base,root,program}):null;
 let files,installer;
 if(release){
  const ledger=path.join(app,'lib','ledger.mjs');
  trusted(path.dirname(ledger),uid,true);
  trusted(ledger,uid);
  const version=fs.readFileSync(ledger,'utf8').match(/^export const VERSION\s*=\s*['"]([\d.]+)['"]/m)?.[1];
  files=verifiedMoveFiles(release,version);
  const source=path.join(base,'move-setup.sh');
  trusted(source,uid);
  installer=pinMoveInstaller(fs.readFileSync(source,'utf8'),version,release.record.version);
 }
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
   else{
    // This packaging-only script is not part of the workspace runtime.
    if(file==='tools/android_release.py'){trusted(path.join(app,file),uid);continue}
    check(valid(file));
    // Never resurrect scripts that were removed by a later workspace build.
    // Keep installed non-OTA assets such as network/control.html.
    if(files&&programFile(file)){trusted(path.join(app,file),uid);continue}
    put(path.join(app,file),file);
   }
  }
 }
 for(const name of directories)tree(name);
 if(files){
  for(const [name,bytes] of files){
   check(programFile(name)&&valid(name));
   const target=path.join(stage,name);
   fs.mkdirSync(path.dirname(target),{recursive:true,mode:0o700});
   fs.writeFileSync(target,bytes,{flag:'wx',mode:0o644});
  }
 }
 put(path.join(app,'start.mjs'),'start.mjs');
 put(runtime,'runtime/node');
 for(const file of ['front.mjs','preflight.mjs','setup.sh']){
  if(file==='setup.sh'&&installer){
   fs.writeFileSync(path.join(stage,'deploy/cloud/setup.sh'),installer,{flag:'wx',mode:0o644});
  }else put(path.join(base,file==='setup.sh'?'move-setup.sh':file),'deploy/cloud/'+file);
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
  const program=path.dirname(import.meta.dirname);
  const file=stageRelease({base:'/opt/biin-opc',folder,runtime:process.execPath,root,program});
  const rows=inventory(root,(n,d)=>n.endsWith('.sqlite3-wal')?false:transient(n,d));
  const size=fs.statSync(file).size;
  const requiredBytes=3*rows.reduce((n,row)=>n+row.size+512,0);
  check(Number.isSafeInteger(requiredBytes)&&size>0&&size<=1024**3);
  parentPort.postMessage({size,digest:await digestFile(file),requiredBytes});
 }catch{parentPort.postMessage({error:true})}
}
