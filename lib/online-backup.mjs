// Called only in a worker. Keep the SQLite read transaction short. Large media
// are immutable UUID objects, so never copy the entire drive into a staging area.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, backup as copyDatabase } from 'node:sqlite';
import { DB, check, checkPassword, newPath, inside, inventory, safeData, writeArchive, readArchive } from './safecopy.mjs';

const inPlace=name=>name.startsWith('drive/')||name.startsWith('data/attachments/');
export function transient(name,dir){
  if(dir)return name==='auto-backups'||/^(export|preview|upload|template-revision|contract-export)-[^/]+$/.test(name)
    ||/^data\/attachments\/\.filmledger-[a-zA-Z0-9]{6}$/.test(name)
    ||/^data\/restore-stage-[\da-f-]{36}$/.test(name);
  return /^data\/filmledger\.sqlite3-(wal|shm|journal)$/.test(name)
    ||/\.(?:baice|flbackup|part|tmp)$/i.test(name)
    ||/^(workspace-plan\.json|workspace-providers\.bin)\.[\da-f-]{36}$/.test(name);
}

function space(directory,bytes){
  const {bavail,bsize}=fs.statfsSync(directory);
  if(bavail*bsize<bytes+32*1024*1024)throw Object.assign(Error('磁盘空间不足。'),{code:'ENOSPC'});
}

function meter(progress){
  let last=-Infinity;
  return (phase,total,files)=>{
    let done=0;
    function emit(){
      last=performance.now();
      progress({phase,done,total,files});
    }
    emit();
    return bytes=>{
      done+=bytes;
      if(done===total||performance.now()-last>=200)emit();
    };
  };
}

function sameSnapshot(before,after){
  return before.length===after.length&&before.every((row,i)=>{
    const next=after[i];
    if(row.name!==next.name||row.dir!==next.dir)return false;
    if(row.dir||row.name===DB)return true;
    return row.mark===next.mark&&row.size===next.size;
  });
}

async function snapshot(root,stage,rows,files,phase){
  check(rows.some(r=>r.name===DB&&!r.dir),'未发现工作台账套。');
  const source=path.join(root,DB);
  const db=new DatabaseSync(source,{readOnly:true,allowExtension:false});
  try{
    // A pinned WAL read snapshot includes committed but uncheckpointed changes.
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; PRAGMA busy_timeout=5000; BEGIN;');
    db.prepare('SELECT count(*) FROM sqlite_schema').get();
    const pageSize=db.prepare('PRAGMA page_size').get().page_size;
    const databaseBytes=db.prepare('PRAGMA page_count').get().page_count*pageSize;
    let stageBytes=databaseBytes,mediaBytes=0;
    for(const row of rows){
      if(row.name===DB)continue;
      if(inPlace(row.name))mediaBytes+=row.size;
      else stageBytes+=row.size;
    }
    space(stage,2*stageBytes+mediaBytes+rows.length*512);
    const advance=phase('snapshot',stageBytes,files);
    for(const {name,dir,size} of rows){
      const target=path.join(stage,name);
      if(dir)fs.mkdirSync(target,{mode:0o700});
      else if(name!==DB&&!inPlace(name)){
        fs.copyFileSync(path.join(root,name),target,fs.constants.COPYFILE_EXCL);
        if(size)advance(size);
      }
    }
    // Only accept a set of configuration files and media that brackets the
    // pinned SQLite snapshot. Database/WAL writes can continue throughout.
    check(sameSnapshot(rows,inventory(root,transient)),
      '备份开始时文件发生变化，请稍后重试。');
    let done=0;
    await copyDatabase(db,path.join(stage,DB),{
      rate:256,
      progress({totalPages,remainingPages}){
        const next=(totalPages-remainingPages)*pageSize;
        if(next>done)advance(next-done);
        done=next;
      }
    });
    if(done<databaseBytes)advance(databaseBytes-done);
  }finally{db.close()}
}

export async function onlineBackup({root,archive,password,progress=()=>{}}){
  checkPassword(password);
  check(fs.lstatSync(root).isDirectory(),'请使用工作台原始数据目录。');
  root=fs.realpathSync.native(root);
  archive=newPath(archive);
  check(!inside(root,archive),'备份位置不能在工作台数据目录内。');
  const folder=path.dirname(archive),phase=meter(progress);
  progress({phase:'scan',done:0,total:0,files:0});
  // inventory rejects links and special files, including SQLite sidecars.
  const rows=inventory(root,transient);
  const files=rows.filter(r=>!r.dir).length;
  const stage=fs.mkdtempSync(path.join(folder,'.snapshot-'));
  let owned=false;
  try{
    let total=0;
    try{
      await snapshot(root,stage,rows,files,phase);
      const digests=safeData(stage,false,root);
      const captured=new Map(inventory(stage,transient).map(row=>[row.name,row]));
      const sources=rows.map(row=>{
        if(row.dir||inPlace(row.name))return row;
        const copy=captured.get(row.name);
        check(copy&&!copy.dir,'工作台快照不完整。');
        return {...copy,base:stage};
      });
      total=sources.reduce((sum,r)=>sum+r.size,0);
      space(folder,total+sources.length*512);
      const advance=phase('encrypt',total,files);
      let sinceCheck=0;
      const fd=fs.openSync(archive,'wx',0o600);
      owned=true;
      try{
        writeArchive(fd,root,sources,password,{digests,advance(bytes){
          sinceCheck+=bytes;
          if(sinceCheck>=16*1024*1024){space(folder,0);sinceCheck=0}
          advance(bytes);
        }});
      }finally{fs.closeSync(fd)}
    }finally{fs.rmSync(stage,{recursive:true,force:true})}
    const result=readArchive(archive,password,null,phase('verify',total,files));
    check(result.files===files&&result.bytes===total,'备份回读不一致。');
    return {files,bytes:total};
  }catch(error){
    if(owned)fs.unlinkSync(archive);
    throw error;
  }
}
