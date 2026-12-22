// Only used by the separately paired Linux operator process. stdin/stdout are
// a dedicated SSH channel. There are no public listener or remote path options.
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import {createHash,randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import {inventory,safeData,DB,entry} from '../lib/safecopy.mjs';
import {transient} from '../lib/online-backup.mjs';
import {VERSION} from '../lib/ledger.mjs';

const ensure=condition=>{if(!condition)throw Error('迁移校验未通过。')};
const sha=()=>createHash('sha256');
const mark=s=>[s.dev,s.ino,s.mtimeNs,s.ctimeNs].join('-');
const durable=(name,dir)=>name===DB+'-wal'||name===DB+'-journal'?false:transient(name,dir);
const total=rows=>rows.reduce((sum,r)=>sum+r.size,0);
const space=(folder,bytes)=>{
  const {bavail,bsize}=fs.statfsSync(folder);
  ensure(bavail*bsize>=bytes+64*1024*1024);
};
const syncDir=dir=>{const fd=fs.openSync(dir,'r');try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}};
const same=(a,b)=>a?.mark===b.mark&&a?.size===b.size;
const protocol='biin-opc-transfer-1';

// No extraction of remote archives, response buffering or user-supplied URLs.
// Each control record has a bounded length, followed by exactly size raw bytes.
export function channel(input,output){
  const iterator=input[Symbol.asyncIterator]();
  // A disconnected remote can close stdout while we read the next source file.
  // Handle EPIPE as a failed transfer so pre-commit recovery can still run.
  let broken=false;
  output.on('error',()=>{broken=true});
  let buf=Buffer.alloc(0);
  async function read(length){
    const result=Buffer.allocUnsafe(length);
    let offset=0;
    while(offset<length){
      if(!buf.length){
        const next=await iterator.next();
        ensure(!next.done);buf=next.value;
      }
      const n=buf.copy(result,offset,0,Math.min(length-offset,buf.length));
      offset+=n;buf=buf.subarray(n);
    }
    return result;
  }
  async function write(bytes){
    ensure(!broken&&!output.destroyed);
    if(!output.write(bytes))await once(output,'drain');
  }
  async function send(message){
    const data=Buffer.from(JSON.stringify(message));
    ensure(data.length<=16384);
    const head=Buffer.alloc(4);head.writeUInt32BE(data.length);
    await write(Buffer.concat([head,data]));
  }
  async function get(){
    const size=(await read(4)).readUInt32BE();
    ensure(size>0&&size<=16384);
    return JSON.parse((await read(size)).toString());
  }
  return {send,get,write,read};
}

function validateName(name){
  ensure(typeof name==='string'&&name.length<=4096&&name!=='.running'&&
    name.split('/').every(s=>s&&s!=='.'&&s!=='..'&&!/[\x00-\x1f\\:]/.test(s)));
}

async function upload(wire,root,row,advance){
  const input=fs.createReadStream(path.join(root,row.name),{flags:fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW,highWaterMark:256*1024});
  const hash=sha();
  let size=0;
  for await(const bytes of input){
    size+=bytes.length;
    ensure(size<=row.size);
    hash.update(bytes);
    await wire.write(bytes);advance(bytes.length);
  }
  ensure(size===row.size&&mark(fs.lstatSync(path.join(root,row.name),{bigint:true}))===row.mark);
  await wire.send({digest:hash.digest('hex')});
}

async function receiveFile(wire,file,size){
  const fd=fs.openSync(file,'wx',0o600);
  try{
    for(let left=size;left>0;){
      const bytes=await wire.read(Math.min(left,256*1024));
      for(let i=0;i<bytes.length;){
        const n=fs.writeSync(fd,bytes,i,bytes.length-i);
        ensure(n>0);i+=n;
      }
      left-=bytes.length;
    }
    fs.fsyncSync(fd);
  }finally{fs.closeSync(fd)}
  const {digest}=await wire.get();
  const hash=sha();
  for await(const chunk of fs.createReadStream(file))hash.update(chunk);
  ensure(hash.digest('hex')===digest);
  return {file,digest,size,mark:mark(fs.lstatSync(file,{bigint:true}))};
}

function verifyTarget(stage,files,owner){
  const expected=safeData(stage);
  for(const [name,digest] of expected)ensure(files.get(name)?.digest===digest);
  const db=new DatabaseSync(path.join(stage,DB),{allowExtension:false});
  try{
    db.exec('PRAGMA trusted_schema=OFF');
    // The exact account authorizing this handoff must remain usable on the new host.
    ensure(typeof owner==='string'&&owner&&db.prepare(
      "SELECT 1 FROM agency_accounts WHERE id=? AND status='active' AND length(password_hash)>0"
    ).get(owner));
    // Preserve credentials, activation state and business links. Require new logins.
    db.exec('DELETE FROM agency_account_sessions; PRAGMA wal_checkpoint(TRUNCATE)');
    ensure(db.prepare('PRAGMA integrity_check').get().integrity_check==='ok');
  }finally{db.close()}
}

export async function receive({wire,root,origin,build,activate}){
  ensure(!entry(root));
  const parent=path.dirname(root);
  const temp=fs.mkdtempSync(path.join(parent,'.incoming-'));
  const stage=path.join(temp,'work');
  const files=new Map();
  try{
    const hello=await wire.get();
    ensure(hello.protocol===protocol&&hello.build===build&&hello.origin===origin&&hello.version===VERSION);
    await wire.send({ok:'paired'});
    for(const phase of ['copy','final']){
      if(phase==='final'){
        const probe=await wire.get();
        ensure(!entry(root)&&Number.isSafeInteger(probe.checkSpace)&&probe.checkSpace>=0);
        space(temp,probe.checkSpace);
        await wire.send({ok:'available'});
      }
      const header=await wire.get();
      ensure(header.phase===phase&&Number.isSafeInteger(header.bytes)&&header.bytes>=0&&!entry(root));
      ensure(Number.isSafeInteger(header.required)&&header.required>=header.bytes);
      space(temp,header.required);
      await wire.send({ok:phase});
      const seen=new Set();
      let left=header.bytes;
      if(phase==='final')fs.mkdirSync(stage,{mode:0o700});
      for(;;){
        const item=await wire.get();
        if(item.end===true)break;
        const {name,size,kind}=item;
        validateName(name);
        ensure(!seen.has(name)&&Number.isSafeInteger(size)&&size>=0);
        seen.add(name);
        const to=path.join(stage,name);
        if(kind==='directory'){
          ensure(phase==='final'&&size===0);
          fs.mkdirSync(to,{mode:0o700});continue;
        }
        if(kind==='upload'){
          ensure((left-=size)>=0);
          files.set(name,await receiveFile(wire,path.join(temp,randomUUID()),size));
        }else ensure(kind==='reuse'&&phase==='final');
        if(phase==='final'){
          const row=files.get(name);
          ensure(row?.size===size&&mark(fs.lstatSync(row.file,{bigint:true}))===row.mark);
          fs.renameSync(row.file,to);
        }
      }
      ensure(left===0);
      if(phase==='final'){
        verifyTarget(stage,files,header.owner);
        // Flush new directory entries before signalling readiness.
        for(const row of inventory(stage).reverse())if(row.dir)syncDir(path.join(stage,row.name));
        syncDir(stage);
      }
      await wire.send({ok:phase+'-checked'});
    }
    ensure((await wire.get()).commit===true&&!entry(root));
    // Reserve an absent path exclusively. A crash leaves the startup guard intact.
    fs.mkdirSync(root,{mode:0o700});
    for(const name of fs.readdirSync(stage))fs.renameSync(path.join(stage,name),path.join(root,name));
    syncDir(root);syncDir(parent);
    await activate();
    await wire.send({ok:'active'});
  }finally{fs.rmSync(temp,{recursive:true,force:true})}
}

function gate(root,state,waitMs){
  let next,owner;
  const socket=path.join(path.dirname(root),'.opc-transfer.sock');
  const server=net.createServer(client=>{
    let text='';
    client.setTimeout(3000,()=>client.destroy());
    client.on('error',()=>{});
    client.on('data',chunk=>{
      text+=chunk;
      if(text.length>2048)return client.destroy();
      if(!text.endsWith('\n'))return;
      try{
        const req=JSON.parse(text);
        ensure(req.workspace===sha().update(root).digest('hex'));
        if(req.action==='status')return client.end(JSON.stringify(state));
        ensure(next&&req.target===state.target&&req.id===state.id&&typeof req.owner==='string'&&req.owner);
        if(req.action==='prepare'&&state.status==='idle'){
          owner=req.owner;
          Object.assign(state,{status:'copying',message:'正在清点并预传云盘与附件，原工作台可继续使用。'});
        }else{
          ensure(req.action==='switch'&&state.status==='prepared'&&req.owner===owner);
          Object.assign(state,{status:'switching',message:'即将暂停旧站并校验最后的变更。'});
        }
        const release=next;next=null;
        client.end(JSON.stringify(state),release);
      }catch{client.end('{"error":true}')}
    });
  });
  const wait=()=>new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>{next=null;reject(Error('配对过期。'))},waitMs);
    next=()=>{clearTimeout(timeout);resolve()};
  });
  return {async open(){ensure(!entry(socket));server.listen(socket);await once(server,'listening')},
    wait,owner:()=>owner,close(){server.close()}};
}

export async function sendWorkspace({wire,root,origin,build,target,freeze,resume,waitMs=1800000}){
  const state={id:randomUUID(),target,status:'idle',message:'已配对。请核对目标名称，先将整套备份下载到本机。'};
  const control=gate(root,state,waitMs);
  let frozen=false,committed=false,initialSize=0;
  const prior=new Map();
  async function transfer(phase,rows){
    const moves=rows.filter(r=>!r.dir&&!same(prior.get(r.name),r));
    const bytes=total(moves);
    await wire.send({phase,bytes,required:phase==='copy'?initialSize:bytes,owner:phase==='final'?control.owner():undefined});
    ensure((await wire.get()).ok===phase);
    const start=Date.now();
    Object.assign(state,{done:0,total:bytes,etaSeconds:null});
    const advance=n=>{
      state.done+=n;
      const elapsed=Date.now()-start;
      if(elapsed>=500&&state.done>0)state.etaSeconds=Math.ceil((bytes-state.done)*elapsed/state.done/1000);
    };
    for(const row of rows){
      const kind=row.dir?'directory':same(prior.get(row.name),row)?'reuse':'upload';
      await wire.send({kind,name:row.name,size:row.size});
      if(kind==='upload'){
        await upload(wire,root,row,advance);
        prior.set(row.name,row);
      }
    }
    await wire.send({end:true});
    ensure((await wire.get()).ok===phase+'-checked');
  }
  await wire.send({protocol,origin,version:VERSION,build});
  ensure((await wire.get()).ok==='paired');
  await control.open();
  try{
    await control.wait();
    const rows=inventory(root,durable);
    ensure(rows.some(row=>row.name===DB)&&rows.some(row=>row.name==='bridge.secret'));
    initialSize=total(rows);
    await transfer('copy',rows.filter(r=>!r.dir&&(r.name.startsWith('drive/')||r.name.startsWith('data/attachments/'))));
    Object.assign(state,{status:'prepared',message:'预同步已校验。请保存所有编辑，30 分钟内确认切换。'});
    await control.wait();
    // Let the accepted HTTP response leave the old gateway before stopping it.
    await new Promise(resolve=>setTimeout(resolve,1200));
    // The target may have disconnected or filled up while the owner was deciding.
    const pending=inventory(root,durable).filter(r=>!r.dir&&!same(prior.get(r.name),r));
    await wire.send({checkSpace:total(pending)});
    ensure((await wire.get()).ok==='available');
    await freeze();frozen=true;
    ensure(!entry(path.join(root,'.running')));
    const final=inventory(root,durable);
    await transfer('final',final);
    ensure(!entry(path.join(root,'.running'))&&JSON.stringify(final)===JSON.stringify(inventory(root,durable)));
    // Once a commit may have reached the peer, never automatically resume the old writer.
    committed=true;
    await wire.send({commit:true});
    ensure((await wire.get()).ok==='active');
  }catch(e){
    if(frozen&&!committed)await resume();
    throw e;
  }finally{control.close()}
}
