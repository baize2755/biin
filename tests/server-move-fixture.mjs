// Test-only module loader. No env or flag in the application enables a mock.
// Replace only the infrastructure adapters for an isolated process, keeping
// the real owner gates, backup worker, streams, activation and durable holds.
import {registerHooks} from 'node:module';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {receiveMove} from '../tools/move-receive.mjs';

const fixture='workspace-move:mock',url=new URL('../cloud/server-move.mjs',import.meta.url).href;
const checksum=b=>createHash('sha256').update(b).digest('hex');
const bytes=Buffer.from('BIIN runner for test only');
const fingerprint='SHA256:'+'Q'.repeat(43);
function packetLine(){
 const buf=Buffer.alloc(1024);
 for(let i=0;i<buf.length;i++){
  if(fs.readSync(0,buf,i,1,null)!==1)throw Error();
  if(buf[i]===10)return buf.toString('utf8',0,i);
 }
 throw Error();
}
async function receiver(){
 const home=process.argv[2],header=packetLine().split(' ');
 if(header[0]!=='new.example.test'||header[4]!==checksum(bytes))throw Error();
 fs.writeSync(1,'READY\n');
 if(packetLine()!=='INSTALL '+bytes.length)throw Error();
 const data=Buffer.alloc(bytes.length);
 if(fs.readSync(0,data,0,data.length,null)!==data.length||!data.equals(bytes))throw Error();
 fs.mkdirSync(home,{mode:0o700});
 fs.writeSync(1,'INSTALLED\n');
 await receiveMove({home,input:0,output:1});
 fs.writeSync(1,'ACTIVE\n');
}
if(import.meta.main){
 try{await receiver()}catch{process.exitCode=1}
}else{
 registerHooks({
  resolve(name,ctx,next){
   if(name==='./server-move.mjs'&&ctx.parentURL?.endsWith('/cloud/server.mjs'))return {shortCircuit:true,url:fixture};
   return next(name,ctx);
  },
  load(name,ctx,next){
   if(name!==fixture)return next(name,ctx);
   return {shortCircuit:true,format:'module',source:`import {createServerMove as real} from '${url}';
     import {adapters} from '${import.meta.url}';
     export const createServerMove=options=>real({...options,...adapters(options.root)});`};
  }
 });
}
export function adapters(root){
 const home=path.join(path.dirname(root),'receiver');
 return {
  enabled:true,
  loadTransport:async()=>({
   async resolveDestination(input){
    if(input.domain!=='new.example.test')throw Error('Unexpected host');
    return {...input,ip:'192.0.2.53'};
   },
   async inspectHost(){return fingerprint},
   async openDestination(_,pin,password){
    if(pin!==fingerprint||!password)throw Error();
    const proc=spawn(process.execPath,[fileURLToPath(import.meta.url),home],{stdio:['pipe','pipe','ignore']});
    return {stdin:proc.stdin,stdout:proc.stdout,stop:()=>proc.kill()};
   }
  }),
  async bundle(job){
   fs.writeFileSync(path.join(job.folder,'program.tar.gz'),bytes);
   return {size:bytes.length,digest:checksum(bytes),requiredBytes:8388608};
  },
  async verifyHealth(){
   if(!fs.existsSync(path.join(home,'data','data','filmledger.sqlite3')))throw Error();
  }
 };
}
