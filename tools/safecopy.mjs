// Offline full backup for the local workspace. No third-party modules or external services.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';

const MAGIC=Buffer.from('BAICEB01');
const CHUNK=1024*1024, TAG=16, HEADER=MAGIC.length+16+8;
const LOCK='.running', DB='data/filmledger.sqlite3';
const label='密码错误、备份不完整或内容已损坏。';
const stamp=()=>new Date().toISOString().replace(/[:.]/g,'-');
const here=()=>path.resolve(process.env.LEDGER_DATA_DIR||path.join(os.homedir(),'BaiceData'));
const entry=p=>fs.lstatSync(p,{throwIfNoEntry:false});
const count32=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b};
const check=(ok,message=label)=>{if (!ok) throw Error(message)};
const inside=(root,dest)=>{
  const rel=path.relative(root,dest);
  return !rel||(!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep));
};
function checkName(rel){
  check(typeof rel==='string' && rel.length>0 && rel.length<=8192 && rel.toLowerCase()!==LOCK);
  for(const part of rel.split('/')){
    check(part && !/[. ]$|[\\<>:"|?*\x00-\x1F]/.test(part) &&
      !/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i.test(part),
      '发现不安全或不兼容的文件名，请检查目录。');
  }
}
function file(p){
  const s=entry(p);
  check(s?.isFile()&&s.nlink===1,'缺少必要文件，或发现链接、特殊文件。请检查数据目录。');
  return s;
}
function checkPassword(password){
  check(typeof password==='string' && Array.from(password.trim()).length>=12 && password.length<=512,
    '单独设置备份密码，至少 12 个字符，最长 512 个字符。');
}
function derive(password,header){
  checkPassword(password);
  return scryptSync(password,header.subarray(MAGIC.length,MAGIC.length+16),32,
    {N:131072,r:8,p:1,maxmem:192*1024*1024});
}
function writeAll(fd,buf){
  for(let offset=0;offset<buf.length;){
    const n=fs.writeSync(fd,buf,offset,buf.length-offset);
    check(n>0,'文件无法写入。请检查磁盘空间。');
    offset+=n;
  }
}
function readN(fd,size){
  const buffer=Buffer.allocUnsafe(size);
  for(let offset=0;offset<size;){
    const n=fs.readSync(fd,buffer,offset,size-offset,null);
    check(n>0);
    offset+=n;
  }
  return buffer;
}
// Each independently authenticated frame binds the header, frame index and payload length.
// A mandatory encrypted end marker and EOF check prevent truncation and suffixes.
function codec(fd,header,key){
  let index=0;
  function params(length){
    const seq=count32(index++);
    return [Buffer.concat([header.subarray(HEADER-8),seq]),Buffer.concat([header,seq,length])];
  }
  function seal(chunk){
    check(chunk.length>0&&chunk.length<=CHUNK);
    const size=count32(chunk.length), [nonce,aad]=params(size);
    const c=createCipheriv('aes-256-gcm',key,nonce,{authTagLength:TAG});
    c.setAAD(aad);
    writeAll(fd,Buffer.concat([size,c.update(chunk),c.final(),c.getAuthTag()]));
  }
  function open(max){
    const size=readN(fd,4), length=size.readUInt32BE();
    check(length>0 && length<=max);
    const [nonce,aad]=params(size), c=createDecipheriv('aes-256-gcm',key,nonce,{authTagLength:TAG});
    c.setAAD(aad);
    const bytes=readN(fd,length);
    c.setAuthTag(readN(fd,TAG));
    try{return Buffer.concat([c.update(bytes),c.final()])}catch{throw Error(label)}
  }
  return {seal,open,put:obj=>seal(Buffer.from(JSON.stringify(obj))),get:()=>JSON.parse(open(65536).toString('utf8'))};
}
function lock(root){
  const marker=path.join(root,LOCK), prev=entry(marker);
  if(prev){
    check(prev.isFile() && prev.nlink===1 && prev.size<64,'运行锁异常，请检查工作台是否已退出。');
    const raw=fs.readFileSync(marker,'utf8').trim();
    check(/^[1-9]\d{0,9}$/.test(raw),'运行锁异常，请先正常退出工作台。');
    let stopped=false;
    try{process.kill(Number(raw),0)}catch(e){stopped=e.code==='ESRCH'}
    check(stopped,'工作台正在运行或无法检查状态。请先正常关闭程序，再备份。');
    check(entry(marker)?.ino===prev.ino && fs.readFileSync(marker,'utf8').trim()===raw,'运行状态已变化，请重试。');
    fs.unlinkSync(marker);
  }
  fs.writeFileSync(marker,String(process.pid),{flag:'wx',mode:0o600});
  function mine(){ return fs.readFileSync(marker,'utf8')===String(process.pid) }
  return {verify:()=>check(mine(),'运行状态已变化，本次备份已取消。'),
    release:()=>{if(entry(marker)?.isFile()&&mine())fs.unlinkSync(marker)}};
}
function safeData(root,restoring=false){
  const source=path.join(root,DB);
  check(entry(path.join(root,'data'))?.isDirectory() && file(source).size>0,'未发现可用账套。请先启动并完成初始设置。');
  check(file(path.join(root,'bridge.secret')).size>=32,'缺少有效私密配置 bridge.secret，无法完整备份。');
  const db=new DatabaseSync(source,{readOnly:!restoring,allowExtension:false});
  try{
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON;');
    const tables=new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r=>r.name));
    check(tables.has('ledger_records')&&tables.has('ledger_uploads'),'无法识别柏策账套。');
    check(db.prepare('PRAGMA integrity_check').get()?.integrity_check==='ok','账套完整性检查失败，请检查原始数据。');
    for(const row of db.prepare('SELECT object_key,size FROM ledger_uploads').iterate()){
      check(/^local-owner\/[a-f0-9-]{36}$/.test(row.object_key),'有无法识别的附件编号。');
      const p=path.join(root,'data','attachments',row.object_key.split('/')[1]);
      check(file(p).size===row.size,'账套中有附件大小与登记不一致，请先检查附件。');
    }
    if(!restoring)return;
    db.exec('PRAGMA secure_delete=ON; BEGIN IMMEDIATE');
    try{
      if(tables.has('agency_account_sessions'))db.exec('DELETE FROM agency_account_sessions');
      if(tables.has('agency_account_activations'))db.exec('DELETE FROM agency_account_activations');
      if(tables.has('ledger_external_invites')){
        db.prepare('UPDATE ledger_external_invites SET revoked_at=? WHERE revoked_at IS NULL AND received_at IS NULL').run(Date.now());
      }
      db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e}
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    check(db.prepare('PRAGMA integrity_check').get()?.integrity_check==='ok','恢复后的账套校验失败。');
  }finally{db.close()}
}
function inventory(root,prefix='',entries=[]){
  for(const name of fs.readdirSync(path.join(root,prefix)).sort()){
    if(!prefix&&name===LOCK)continue;
    const rel=prefix?prefix+'/'+name:name;checkName(rel);
    const p=path.join(root,rel), s=fs.lstatSync(p,{bigint:true});
    check(s.isDirectory()||(s.isFile()&&s.nlink===1n),'数据目录含有链接或特殊文件。请将原件另行存放后再备份。');
    const dir=s.isDirectory();
    entries.push({name:rel,dir,size:dir?0:Number(s.size),mark:[s.dev,s.ino,s.mtimeNs,s.ctimeNs].join('-')});
    if(dir)inventory(root,rel,entries);
  }
  return entries;
}
function writeArchive(fd,root,files,password){
  const head=Buffer.concat([MAGIC,randomBytes(24)]);
  const key=derive(password,head);
  try{
    const c=codec(fd,head,key);
    writeAll(fd,head);
    c.put({created:new Date().toISOString(),items:files.length});
    for(const {name,dir,size} of files){
      c.put({name,dir,size});
      if(dir)continue;
      const source=path.join(root,name);
      file(source);
      const input=fs.openSync(source,'r');
      const hash=createHash('sha256');
      try{
        for(let left=size;left>0;left-=CHUNK){
          const bytes=readN(input,Math.min(left,CHUNK)); hash.update(bytes);c.seal(bytes);
        }
        check(fs.readSync(input,Buffer.alloc(1),0,1,null)===0,'备份期间文件发生变化。');
      }finally{fs.closeSync(input)}
      c.put({sha256:hash.digest('hex')});
    }
    c.put({end:true});fs.fsyncSync(fd);
  }finally{key.fill(0)}
}
function readArchive(archive,password,stage=null){
  const fd=fs.openSync(archive,'r');
  let key;
  try{
    const head=readN(fd,HEADER);
    check(head.subarray(0,MAGIC.length).equals(MAGIC),'无法识别备份格式。请选择完整 .baice 文件。');
    key=derive(password,head);
    const c=codec(fd,head,key), meta=c.get();
    check(Number.isSafeInteger(meta.items)&&meta.items>=2);
    const visited=new Set();
    let sizeTotal=0, fileCount=0;
    for(let i=0;i<meta.items;i++){
      const {name,dir,size}=c.get();
      checkName(name);
      const canonical=name.toLowerCase().normalize('NFC');
      check(!visited.has(canonical),'存在重名或大小写冲突的路径。');
      visited.add(canonical);
      check(typeof dir==='boolean'&&Number.isSafeInteger(size)&&size>=0&&(!dir||!size));
      const p=stage&&path.join(stage,name);
      if(stage)check(inside(stage,p));
      if(dir){if(stage)fs.mkdirSync(p,{mode:0o700});continue}
      const hash=createHash('sha256');
      const output=stage?fs.openSync(p,'wx',0o600):null;
      try{
        for(let left=size;left>0;left-=CHUNK){
          const expected=Math.min(left,CHUNK),bytes=c.open(expected);
          check(bytes.length===expected);hash.update(bytes);
          if(stage)writeAll(output,bytes);
        }
        check(c.get().sha256===hash.digest('hex'));
        if(stage)fs.fsyncSync(output);
      }finally{if(stage)fs.closeSync(output)}
      fileCount++;sizeTotal+=size;
    }
    check(c.get().end===true&&fs.readSync(fd,Buffer.alloc(1),0,1,null)===0);
    check(visited.has(DB)&&visited.has('bridge.secret'));
    return {files:fileCount,bytes:sizeTotal,created:meta.created};
  }finally{key?.fill(0);fs.closeSync(fd)}
}
function newPath(candidate){
  const resolved=path.resolve(candidate), name=path.basename(resolved);
  checkName(name);
  const dest=path.join(fs.realpathSync.native(path.dirname(resolved)),name);
  check(!entry(dest),'该路径已经存在。请选择全新的文件名或目录，原数据不会被覆盖。');
  return dest;
}
export function backup({root=here(),archive,password,pausedProcess}={}){
  checkPassword(password);
  root=fs.realpathSync.native(root);
  if(!archive){
    const folder=path.join(path.dirname(root),'BaiceBackups');
    check(!inside(root,folder),'备份位置不能在工作台数据目录内。');
    fs.mkdirSync(folder,{recursive:true,mode:0o700});
    archive=path.join(folder,'Baice-'+stamp()+'.baice');
  }
  archive=newPath(archive);
  check(!inside(root,archive),'备份位置不能在工作台数据目录内。');
  const ownedLock=()=>check(fs.readFileSync(path.join(root,LOCK),'utf8').trim()===String(process.pid),'工作台没有独占数据目录。');
  const marker=pausedProcess===process.pid?{verify:ownedLock,release:()=>{}}:lock(root);
  marker.verify();
  let owned=false;
  try{
    inventory(root); // Reject symlinks before opening database sidecars.
    safeData(root);
    const files=inventory(root);
    const fd=fs.openSync(archive,'wx',0o600);owned=true;
    try{writeArchive(fd,root,files,password)}finally{fs.closeSync(fd)}
    marker.verify();
    check(JSON.stringify(files)===JSON.stringify(inventory(root)),'数据在备份期间发生变化，请停机后重试。');
    return {archive,...readArchive(archive,password)};
  }catch(e){if(owned)fs.unlinkSync(archive);throw e}
  finally{marker.release()}
}
export function verify({archive,password}){
  file(archive);
  return readArchive(archive,password);
}
export function restore({archive,destination,password}){
  check(typeof destination==='string'&&destination.trim(),'请选择一个尚不存在的恢复目录。');
  const target=newPath(destination);
  for(let ancestor=path.dirname(target);;ancestor=path.dirname(ancestor)){
    check(!entry(path.join(ancestor,'bridge.secret')) || !entry(path.join(ancestor,DB)),
      '请在已有工作台数据目录之外选择新目录。');
    if(path.dirname(ancestor)===ancestor)break;
  }
  verify({archive,password}); // First pass authenticates every frame before creating plaintext.
  // Reserve exclusively. A non-numeric lock keeps start.mjs from opening an incomplete restore,
  // even if a crash or a full disk interrupts this second pass.
  fs.mkdirSync(target,{mode:0o700});
  const block=path.join(target,LOCK);
  fs.writeFileSync(block,'restore-incomplete',{flag:'wx',mode:0o600,flush:true});
  try{
    const result=readArchive(archive,password,target);
    safeData(target,true);
    fs.unlinkSync(block);
    return {destination:target,...result};
  }catch(e){throw Error('恢复未完成，请勿使用或解锁此新目录。原账套未被修改。'+e.message)}
}

function unquote(value){
  const s=value.trim();
  return /^(['"]).*\1$/.test(s)?s.slice(1,-1):s;
}
async function cli(){
  const [mode,archivePath,restorePath]=process.argv.slice(2);
  if(!['backup','restore','verify'].includes(mode))throw Error('用法：node tools/safecopy.mjs backup | restore | verify');
  if(!(process.stdin.isTTY&&process.stdout.isTTY))throw Error('请使用交互式终端，备份密码不能从命令行或管道传入。');
  let muted=false;
  const output=new Writable({write(chunk,_enc,done){if(muted)done();else process.stdout.write(chunk,done)}});
  output.columns=process.stdout.columns||80;
  const rl=createInterface({input:process.stdin,output,terminal:true,historySize:0});
  rl.on('SIGINT',()=>{rl.close();process.exitCode=1});
  async function password(question){
    process.stdout.write(question);muted=true;
    try{return await rl.question('')}finally{muted=false;process.stdout.write('\n')}
  }
  try{
    console.log('柏策 · 工作台全量备份与恢复\n请先退出工作台，数据与访问凭据须妥善保管。');
    let archive=archivePath, dest=restorePath;
    if(mode==='backup'){
      console.log('数据目录　'+here());
      console.log('默认备份到同级 BaiceBackups 文件夹。密码至少 12 个字符，遗失后无法找回。');
    }else{
      archive=archive||unquote(await rl.question('拖入 .baice 文件或输入完整路径后回车　'));
      check(archive&&entry(archive)?.isFile(),'未找到该备份文件。');
      if(mode==='restore'){
        const suggested=entry(here())?here()+'-Restore-'+stamp():here();
        if(!dest){
          console.log('默认恢复到　'+suggested);
          dest=unquote(await rl.question('可输入新目录的完整路径，父目录须存在。直接回车使用默认位置　'))||suggested;
        }
        newPath(dest);
      }
    }
    const pass=await password('输入备份密码（输入时无显示）　');
    checkPassword(pass);
    if(mode==='backup'){
      check(pass===await password('再次输入相同的备份密码　'),'两次密码不同，未生成备份。');
      console.log('正在备份并逐份核验，请保留窗口…');
      const info=backup({archive,password:pass});
      console.log('备份已核验，包含 '+info.files+' 个文件。\n保存位置　'+info.archive);
    }else if(mode==='restore'){
      console.log('正在验证密码、文件与数据库，请保留窗口…');
      const info=restore({archive,destination:dest,password:pass});
      console.log('恢复完成，共 '+info.files+' 个文件，登录会话已清除。\n恢复位置　'+info.destination);
      if(path.relative(here(),info.destination)==='')console.log('用 start.cmd 启动并重新登录。');
      else console.log('尚未切换工作台。确认旧服务保持关闭，再按 docs/备份恢复.md 设置 LEDGER_DATA_DIR 启用新目录。');
    }else{
      const info=verify({archive,password:pass});
      console.log('备份通过校验，包含 '+info.files+' 个文件，创建于 '+new Date(info.created).toLocaleString('zh-CN')+'。');
    }
  }finally{rl.close()}
}
if(import.meta.main)cli().catch(e=>{console.error('未完成　'+e.message);process.exitCode=1});
