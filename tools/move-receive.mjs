// Only the unprivileged workspace account reads BACKUP, the one-time password
// and the archive. Leave the recipient hold under the installer's control.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {entry,DB,restore,safeData,inventory} from '../lib/safecopy.mjs';

function requireValid(ok){if(!ok)throw Error('迁移接收校验失败。')}
function syncDir(dir){
 const fd=fs.openSync(dir,'r');
 try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
function line(input,max){
 const buf=Buffer.alloc(max+1);
 try{
  for(let i=0;i<=max;i++){
   requireValid(fs.readSync(input,buf,i,1,null)===1);
   if(buf[i]===10)return buf.toString('latin1',0,i);
  }
  throw Error('迁移指令过长。');
 }finally{buf.fill(0)}
}

function receiveBackup(input,temp,stage){
 const fields=/^BACKUP ([1-9][0-9]{0,14}) ([a-f0-9]{64}) ([a-zA-Z0-9_-]{16,2048})$/.exec(line(input,2200));
 requireValid(fields);
 const size=Number(fields[1]),password=Buffer.from(fields[3],'base64url');
 const archive=path.join(temp,'incoming.baice');
 try{
  requireValid(password.toString('base64url')===fields[3]&&Buffer.from(password.toString()).equals(password));
  const {bsize,bavail}=fs.statfsSync(temp);
  requireValid(bsize*bavail>=2*size+64*1024*1024);
  const digest=createHash('sha256'),buf=Buffer.allocUnsafe(256*1024);
  const fd=fs.openSync(archive,'wx',0o600);
  try{
   for(let left=size;left>0;){
    const n=fs.readSync(input,buf,0,Math.min(left,buf.length),null);
    requireValid(n>0);
    digest.update(buf.subarray(0,n));
    for(let i=0;i<n;){
     const count=fs.writeSync(fd,buf,i,n-i);
     requireValid(count>0);
     i+=count;
    }
    left-=n;
   }
   fs.fsyncSync(fd);
  }finally{fs.closeSync(fd)}
  requireValid(digest.digest('hex')===fields[2]);
  // The sender already trial-restored this exact backup. Here we authenticate
  // every frame again, restore outside the live path and invalidate sessions.
  restore({archive,password:password.toString(),destination:stage});
  fs.unlinkSync(archive);
 }finally{password.fill(0)}
}

async function inspect(stage){
 const digests=safeData(stage);
 for(const [name,expected] of digests){
  const hash=createHash('sha256');
  for await(const chunk of fs.createReadStream(path.join(stage,name)))hash.update(chunk);
  requireValid(hash.digest('hex')===expected);
 }
 const db=new DatabaseSync(path.join(stage,DB),{readOnly:true,allowExtension:false});
 try{
  db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON');
  requireValid(db.prepare('PRAGMA user_version').get().user_version===1&&!db.prepare('PRAGMA foreign_key_check').get());
  const first=db.prepare("SELECT account_id FROM agency_account_audit WHERE actor_id='system-first-run' AND action='invite' ORDER BY at LIMIT 1").get();
  const owner=first?db.prepare('SELECT * FROM agency_accounts WHERE id=?').get(first.account_id):
   db.prepare("SELECT * FROM agency_accounts WHERE username='admin'").get();
  requireValid(owner?.status==='active'&&owner.password_hash&&JSON.parse(owner.roles).includes('admin'));
  requireValid(!db.prepare('SELECT 1 FROM agency_account_sessions LIMIT 1').get());
 }finally{db.close()}
 requireValid(!entry(path.join(stage,'.running')));
 const files=inventory(stage);
 for(const row of files.toReversed())if(row.dir)syncDir(path.join(stage,row.name));
 syncDir(stage);
 return JSON.stringify(files);
}

export async function receiveMove({home,input,output}){
 const root=path.join(home,'data');
 requireValid(!entry(root));
 const temp=fs.mkdtempSync(path.join(home,'.incoming-')),stage=path.join(temp,'workspace');
 try{
  receiveBackup(input,temp,stage);
  const snapshot=await inspect(stage);
  requireValid(!entry(root));
  fs.writeSync(output,'VERIFIED\n');
  requireValid(line(input,8)==='ACTIVATE');
  requireValid(!entry(path.join(stage,'.running'))&&JSON.stringify(inventory(stage))===snapshot);
  // Reserve exclusively, then replace our own still-empty directory in one
  // rename. A crash at either step leaves systemd blocked by transfer.hold.
  fs.mkdirSync(root,{mode:0o700});
  fs.renameSync(stage,root);
  syncDir(root);
  syncDir(home);
 }finally{fs.rmSync(temp,{recursive:true,force:true,maxRetries:2})}
}

if(import.meta.main){
 process.umask(0o077);
 try{
  const home='/var/lib/biin-opc',stat=fs.lstatSync(home);
  requireValid(process.argv.length===2&&process.getuid()>0&&process.getgid()>0);
  requireValid(stat.isDirectory()&&stat.uid===process.getuid()&&!(stat.mode&0o077));
  await receiveMove({home,input:0,output:1});
 }catch{process.exitCode=1}
}
