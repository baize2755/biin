import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {randomBytes,randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {backup,restore,verify} from '../tools/safecopy.mjs';

function sample(t){
  const base=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'baice-test-safe-'));
  t.after(()=>{
    if(path.dirname(base)===fs.realpathSync.native(os.tmpdir())&&path.basename(base).startsWith('baice-test-safe-')&&
        fs.realpathSync.native(base)===base)fs.rmSync(base,{force:true,recursive:true});
  });
  const root=path.join(base,'柏策 工作台'),archive=path.join(base,'账本全量.baice');
  const destination=path.join(base,'工作台 新目录');
  const password=randomBytes(20).toString('base64url');
  fs.mkdirSync(path.join(root,'data','attachments'),{recursive:true});
  fs.mkdirSync(path.join(root,'empty'));
  const secret=randomBytes(32).toString('hex');
  fs.writeFileSync(path.join(root,'bridge.secret'),secret);
  fs.writeFileSync(path.join(root,'偏好.json'),'{"note":"只读备份测试"}');
  fs.writeFileSync(path.join(root,'empty.txt'),'');
  const attachment=randomUUID(), bytes=randomBytes(2*1024*1024+53);
  fs.writeFileSync(path.join(root,'data','attachments',attachment),bytes);
  const db=new DatabaseSync(path.join(root,'data','filmledger.sqlite3'));
  try{
    db.exec("PRAGMA journal_mode=WAL; CREATE TABLE ledger_records(id,kind); INSERT INTO ledger_records VALUES(1,'测试账单');");
    db.exec('CREATE TABLE ledger_uploads(object_key,size);');
    db.prepare('INSERT INTO ledger_uploads VALUES(?,?)').run('local-owner/'+attachment,bytes.length);
    db.exec('CREATE TABLE agency_account_sessions(id); INSERT INTO agency_account_sessions VALUES(11);');
    db.exec('CREATE TABLE agency_account_activations(id); INSERT INTO agency_account_activations VALUES(1);');
    db.exec('CREATE TABLE ledger_external_invites(received_at,revoked_at); INSERT INTO ledger_external_invites VALUES(NULL,NULL),(1234,NULL);');
  }finally{db.close()}
  return {root,archive,password,destination,base,attachment,bytes,secret};
}
function dbCheck(folder,old){
  const db=new DatabaseSync(path.join(folder,'data','filmledger.sqlite3'),{readOnly:true});
  try{
    assert.equal(db.prepare('SELECT kind FROM ledger_records').get().kind,'测试账单');
    for(const name of ['agency_account_sessions','agency_account_activations'])
      assert.equal(db.prepare('SELECT count(*) AS n FROM '+name).get().n,old?1:0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM ledger_external_invites WHERE revoked_at IS NULL').get().n,old?2:1);
  }finally{db.close()}
}
test('全量加密、校验、恢复、数据库与附件一致、原会话保持不变',t=>{
  const s=sample(t);
  const info=backup(s);
  assert.ok(info.files>=5);
  assert.equal(verify(s).files,info.files);
  const encrypted=fs.readFileSync(s.archive);
  for(const literal of [s.secret,'测试账单','偏好.json','bridge.secret',s.bytes.subarray(0,48)])
    assert.equal(encrypted.includes(literal),false);
  assert.equal(restore(s).files,info.files);
  dbCheck(s.root,true);dbCheck(s.destination,false);
  assert.equal(fs.readFileSync(path.join(s.destination,'bridge.secret'),'utf8'),s.secret);
  assert.deepEqual(fs.readFileSync(path.join(s.destination,'data','attachments',s.attachment)),s.bytes);
  assert.ok(fs.statSync(path.join(s.destination,'empty')).isDirectory());
  assert.equal(fs.statSync(path.join(s.destination,'empty.txt')).size,0);
  assert.equal(fs.existsSync(path.join(s.destination,'.running')),false);
  assert.throws(()=>restore(s),/已经存在/);
  assert.throws(()=>backup(s),/已经存在/);
  assert.throws(()=>restore({...s,destination:s.root}),/已经存在/);
  assert.throws(()=>restore({...s,destination:path.join(s.root,'nested')}),/之外/);
});
test('活跃进程和无效锁禁止热备，短密码、目录内备份被拒绝',t=>{
  const s=sample(t);
  assert.throws(()=>backup({...s,password:'abc'}),/至少 12/);
  assert.throws(()=>backup({...s,archive:path.join(s.root,'data','test.baice')}),/不能在/);
  for(const name of ['not a pid',String(process.pid)]){
    fs.writeFileSync(path.join(s.root,'.running'),name);
    assert.throws(()=>backup(s),/运行/);
    assert.equal(fs.readFileSync(path.join(s.root,'.running'),'utf8'),name);
    assert.equal(fs.existsSync(s.archive),false);
  }
});
test('拒绝错误密码、密文篡改、截断及尾部追加，不生成可打开的恢复目录',t=>{
  const s=sample(t);backup(s);
  assert.throws(()=>restore({...s,password:'wrong-password'}),/密码/);
  const bytes=fs.readFileSync(s.archive),bad=Buffer.from(bytes);
  bad[bad.length>>1]^=1;
  for(const damaged of [bad,bytes.subarray(0,bytes.length-1),Buffer.concat([bytes,Buffer.from('!')])]){
    fs.writeFileSync(s.archive,damaged);
    assert.throws(()=>restore(s),/损坏/);
    assert.equal(fs.existsSync(s.destination),false);
    assert.equal(fs.readdirSync(s.base).some(n=>n.startsWith('.baice-restore-')),false);
  }
});
test('缺少附件或存在目录链接时停止，不留下备份与锁',t=>{
  const s=sample(t);
  const external=path.join(s.base,'other');
  fs.mkdirSync(external);
  const link=path.join(s.root,'link');
  try{
    fs.symlinkSync(external,link,'junction');
    assert.throws(()=>backup(s),/链接/);
    fs.unlinkSync(link);
  }catch(e){
    if(!['EPERM','EACCES'].includes(e.code))throw e;
    t.diagnostic('本机无权建目录链接，模拟 lstat 返回链接。');
    fs.writeFileSync(link,'');
    const old=fs.lstatSync;
    const mocked=t.mock.method(fs,'lstatSync',(p,opts)=>path.basename(p)==='link'?
      {isDirectory:()=>false,isFile:()=>false,isSymbolicLink:()=>true}:old(p,opts));
    try{assert.throws(()=>backup(s),/链接/)}finally{mocked.mock.restore()}
    fs.unlinkSync(link);
  }
  fs.unlinkSync(path.join(s.root,'data','attachments',s.attachment));
  assert.throws(()=>backup(s),/缺少/);
  assert.equal(fs.existsSync(s.archive),false);
  assert.equal(fs.existsSync(path.join(s.root,'.running')),false);
});
test('默认使用 LEDGER_DATA_DIR，同级生成冷备',t=>{
  const s=sample(t);
  const prev=process.env.LEDGER_DATA_DIR;
  try{
    process.env.LEDGER_DATA_DIR=s.root;
    const b=backup({password:s.password});
    assert.equal(path.dirname(b.archive),path.join(fs.realpathSync.native(s.base),'BaiceBackups'));
    assert.ok(fs.existsSync(b.archive));
  }finally{
    if(prev===undefined)delete process.env.LEDGER_DATA_DIR;
    else process.env.LEDGER_DATA_DIR=prev;
  }
});
