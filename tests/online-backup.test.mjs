import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomBytes, randomUUID } from 'node:crypto';
import { LocalStore, OWNER } from '../desktop/store.mjs';
import { createAgencyAccounts } from '../cloud/agency-accounts.mjs';
import { createDrive } from '../cloud/drive.mjs';
import { cloudSecretStorage } from '../cloud/secrets.mjs';
import { onlineBackup } from '../lib/online-backup.mjs';
import { restore } from '../tools/safecopy.mjs';

function fixture(t){
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'biin-online-test-'));
  const root=path.join(base,'live'),archive=path.join(base,'test.baice');
  const store=new LocalStore(path.join(root,'data'));
  t.after(()=>{store.close();fs.rmSync(base,{recursive:true,force:true})});
  const secret=randomBytes(48).toString('hex');
  fs.writeFileSync(path.join(root,'bridge.secret'),secret);
  fs.writeFileSync(path.join(root,'.running'),String(process.pid));
  const drive=createDrive({root,store,extraReferences:()=>[]});
  const media=Buffer.concat([Buffer.from('%PDF-1.4\n'),randomBytes(2*1024*1024)]);
  const file=drive.put({bytes:media,name:'报价单.pdf'});
  const attachment=randomUUID();
  fs.writeFileSync(store.filePath(OWNER+'/'+attachment),media);
  store.sqlite.prepare('INSERT INTO ledger_uploads(id,owner,name,mime,size,object_key,at) VALUES(?,?,?,?,?,?,?)')
    .run(attachment,OWNER,'回单.pdf','application/pdf',media.length,OWNER+'/'+attachment,new Date().toISOString());
  return {root,store,secret,archive,media,attachment,base,password:randomBytes(24).toString('hex'),file};
}

test('在线整套备份含已提交 WAL、云盘、财务附件和协作凭据，原工作台可以继续记账，恢复后原主账号可登录',async t=>{
  const x=fixture(t);
  const {root,store,password,secret,archive,media,file,attachment}=x;
  const login={username:'qa-studio',password:'B9'+randomBytes(20).toString('hex')};
  const accounts=createAgencyAccounts({store});
  const first=accounts.exchangeSetup(accounts.issueSetup().token);
  const session=await accounts.completeSetup({...login,brand:'合成工作室',month:'2026-12'},{token:first.token});
  const config='opc-connection.bin',value=randomUUID();
  fs.writeFileSync(path.join(root,config),cloudSecretStorage(secret).encryptString(value));
  for(const dir of ['auto-backups','preview-Temp01','upload-Temp02','data/attachments/.filmledger-Test01']){
    fs.mkdirSync(path.join(root,dir));
    fs.writeFileSync(path.join(root,dir,'private'),'exclude');
  }
  fs.writeFileSync(path.join(root,'drive','probe.part'),'temporary');
  fs.writeFileSync(path.join(root,'history.baice'),'omit');
  store.sqlite.exec('CREATE TABLE example(info TEXT); INSERT INTO example VALUES (\'已写入\');');
  const events=[];
  const info=await onlineBackup({...x,progress:update=>{
    events.push(update);
    if(update.phase==='snapshot'&&!update.done){
      store.sqlite.exec('INSERT INTO example VALUES (\'备份后记账\');');
    }
    if(update.phase==='encrypt'&&!update.done){
      fs.writeFileSync(path.join(root,config),'newer');
    }
  }});
  assert.equal(store.sqlite.prepare('SELECT count(*) n FROM example').get().n,2);
  assert.equal(accounts.authenticate(session.sessionToken).id,session.actor.id);
  assert.equal(fs.readFileSync(path.join(root,'.running'),'utf8'),String(process.pid));
  const encrypted=fs.readFileSync(archive);
  for(const plaintext of [password,secret,config,media.subarray(0,48)])assert.equal(encrypted.includes(plaintext),false);
  assert.deepEqual([...new Set(events.map(e=>e.phase))],['scan','snapshot','encrypt','verify']);
  for(const event of events){
    assert.deepEqual(Object.keys(event).sort(),['done','files','phase','total']);
    assert.ok(event.done>=0&&event.done<=event.total);
  }
  for(const phase of ['snapshot','encrypt','verify']){
    const group=events.filter(e=>e.phase===phase);
    assert.ok(group.length>=2);
    assert.equal(group[0].done,0);
    assert.equal(group.at(-1).done,group[0].total);
    assert.equal(group.at(-1).files,info.files);
  }
  assert.equal(events.at(-1).done,info.bytes);
  const destination=path.join(x.base,'new');
  const restored=restore({archive,password,destination});
  assert.equal(restored.files,info.files);
  for(const name of ['.running','auto-backups','preview-Temp01','upload-Temp02','data/attachments/.filmledger-Test01','drive/probe.part','history.baice']){
    assert.equal(fs.existsSync(path.join(destination,name)),false);
  }
  const fresh=new LocalStore(path.join(destination,'data'));
  try{
    const next=createAgencyAccounts({store:fresh});
    assert.equal(next.authenticate(session.sessionToken),null);
    assert.equal((await next.login(login)).actor.id,session.actor.id);
    assert.throws(()=>next.issueSetup(),{status:409});
    assert.deepEqual(fresh.sqlite.prepare('SELECT * FROM example').all().map(r=>r.info),['已写入']);
    const replacement=createDrive({root:destination,store:fresh,extraReferences:()=>[]});
    assert.deepEqual(replacement.readPrivate(file.id).bytes,media);
    assert.deepEqual(fs.readFileSync(fresh.filePath(OWNER+'/'+attachment)),media);
    const saved=fs.readFileSync(path.join(destination,'bridge.secret'),'utf8');
    assert.equal(cloudSecretStorage(saved).decryptString(fs.readFileSync(path.join(destination,config))),value);
  }finally{fresh.close()}
  assert.equal(fs.readdirSync(x.base).some(n=>n.startsWith('.snapshot-')),false);
});

test('线上快照拒绝链接、覆盖、弱密码和空间不足，失败不改变运行锁和已有备份',async t=>{
  const x=fixture(t);
  await assert.rejects(onlineBackup({...x,password:'short'}),/至少 12/);
  await assert.rejects(onlineBackup({...x,archive:path.join(x.root,'nested.baice')}),/不能在/);
  fs.writeFileSync(x.archive,'preexisting');
  await assert.rejects(onlineBackup(x),/已经存在/);
  assert.equal(fs.readFileSync(x.archive,'utf8'),'preexisting');
  const second={...x,archive:path.join(x.base,'new.baice')};
  const link=path.join(x.root,'alias');
  fs.linkSync(path.join(x.root,'bridge.secret'),link);
  await assert.rejects(onlineBackup(second),/链接/);
  fs.unlinkSync(link);
  const mock=t.mock.method(fs,'statfsSync',()=>({bavail:0,bsize:4096}));
  try{await assert.rejects(onlineBackup(second),{code:'ENOSPC'})}finally{mock.mock.restore()}
  assert.equal(fs.readFileSync(path.join(x.root,'.running'),'utf8'),String(process.pid));
  assert.deepEqual(fs.readdirSync(x.base).sort(),['live','test.baice']);
});

test('线上快照发现云盘内容与登记摘要不符、附件缺失或备份时被改动，销毁未完成副本',async t=>{
  const x=fixture(t);
  const driveFile=path.join(x.root,'drive',x.file.id);
  fs.writeFileSync(driveFile,Buffer.alloc(x.media.length));
  await assert.rejects(onlineBackup(x),/云盘原件/);
  fs.writeFileSync(driveFile,x.media);
  const attachment=x.store.filePath(OWNER+'/'+x.attachment);
  await assert.rejects(onlineBackup({...x,progress:({phase,done})=>{
    if(phase==='encrypt'&&!done)fs.writeFileSync(attachment,Buffer.alloc(x.media.length));
  }}),/文件发生变化/);
  fs.unlinkSync(attachment);
  await assert.rejects(onlineBackup(x),/缺少/);
  assert.deepEqual(fs.readdirSync(x.base),['live']);
});

test('完整备份只供发起人下载，满一小时拒绝新请求，已开始的传输结束后清理临时文件',async t=>{
  const {createMaintenance}=await import('../cloud/maintenance.mjs');
  const {Writable}=await import('node:stream');
  const {setTimeout:wait}=await import('node:timers/promises');
  const {root,base,password}=fixture(t);
  const owner=randomUUID();
  let clock=Date.now();
  let prepared=false;
  const service=createMaintenance({root,cloud:true,now:()=>clock,
    transfer:async()=>({status:prepared?'prepared':'idle',target:'qa-new',id:'qa-id'})});
  // An idle pair can start a backup. Mark it prepared only after the transfer begins.
  t.after(()=>service.shutdown());
  const run=await service.handle(owner,{action:'backup',currentPassword:randomUUID(),password},async()=>{});
  const id=run.backup.id;
  let view;
  for(let i=0;i<300;i++){
    view=(await service.handle(owner)).backup;
    if(view.status!=='running')break;
    await wait(50);
  }
  assert.equal(view.status,'ready');
  assert.equal(view.expiresAt,clock+3600000);
  const folder=()=>fs.readdirSync(base).some(name=>name.startsWith('.biin-export-'));
  assert.ok(folder());
  const stranger=randomUUID();
  assert.equal((await service.handle(stranger)).backup,null);
  assert.throws(()=>service.download(stranger,id),{status:404});
  clock=view.expiresAt-1;
  let downloaded=0;
  const res=new Writable({write(bytes,_,callback){downloaded+=bytes.length;callback()}});
  res.writeHead=status=>assert.equal(status,200);
  service.download(owner,id,{headers:{}},res);
  prepared=true;
  await assert.rejects(service.handle(owner,{action:'switch',target:'qa-new',id:'qa-id',confirm:true}),/下载/);
  clock++;
  assert.throws(()=>service.download(owner,id),{status:404});
  assert.equal((await service.handle(owner)).backup,null);
  assert.ok(folder());
  for(let i=0;i<200&&folder();i++)await wait(10);
  assert.equal(downloaded,view.size);
  assert.ok(!folder());
  assert.ok(fs.existsSync(path.join(root,'bridge.secret')));
});
