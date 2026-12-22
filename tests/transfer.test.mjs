import {test} from 'node:test';
import {fork} from 'node:child_process';
import {operate} from '../tools/transfer-service.mjs';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {PassThrough} from 'node:stream';
import {setTimeout as delay} from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {channel,receive,sendWorkspace} from '../tools/transfer.mjs';
import {createMaintenance,requestTransfer} from '../cloud/maintenance.mjs';
import {createAgencyAccounts} from '../cloud/agency-accounts.mjs';
import {createDrive} from '../cloud/drive.mjs';
import {LocalStore,OWNER} from '../desktop/store.mjs';

const linux={skip:process.platform!=='linux'&&'Linux 工作台迁移',timeout:25000};
const target='qa-destination',origin='https://opc.example.test:8443';
const pdf=()=>Buffer.concat([Buffer.from('%PDF-1.4\n'),randomBytes(330000)]);
const account={username:'qa-old-owner',password:'A1'+randomBytes(20).toString('hex')};

async function fixture(t){
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'biin-move-'));
  const root=path.join(tmp,'old','data'),destination=path.join(tmp,'new','data');
  const lock=path.join(root,'.running');
  fs.mkdirSync(path.dirname(destination));
  const open=()=>new LocalStore(path.join(root,'data'));
  let live=open();
  t.after(()=>{live?.close();fs.rmSync(tmp,{recursive:true,force:true})});
  fs.writeFileSync(lock,String(process.pid));
  const secret=randomBytes(48).toString('hex');
  fs.writeFileSync(path.join(root,'bridge.secret'),secret);
  const store=live,accounts=createAgencyAccounts({store});
  const setup=accounts.exchangeSetup(accounts.issueSetup().token);
  const session=await accounts.completeSetup({...account,brand:'迁移测试',month:'2026-12'},{token:setup.token});
  const owner=session.actor.id;
  const drive=createDrive({root,store,extraReferences:()=>[]});
  const media=pdf(),retained=drive.put({name:'保留.pdf',bytes:media}).id;
  const attachment=bytes=>{
    const id=randomUUID(),key=OWNER+'/'+id;
    fs.writeFileSync(store.filePath(key),bytes);
    store.sqlite.prepare('INSERT INTO ledger_uploads(id,owner,name,mime,size,object_key,at) VALUES(?,?,?,?,?,?,?)')
      .run(id,OWNER,'合成回单.pdf','application/pdf',bytes.length,key,new Date().toISOString());
    return id;
  };
  const events=[];
  function freeze(){
    events.push('freeze');
    live.close();live=null;
    fs.unlinkSync(lock);
  }
  function resume(){
    events.push('resume');
    fs.writeFileSync(lock,String(process.pid),{flag:'wx'});
    live=open();
  }
  function activate(){
    assert.equal(live,null);
    assert.equal(fs.existsSync(lock),false);
    assert.equal(fs.existsSync(path.join(destination,'.running')),false);
    events.push('activate');
  }
  const maintenance=createMaintenance({root,cloud:true});
  t.after(()=>maintenance.shutdown());
  const call=async body=>(await maintenance.handle(owner,body,
    password=>accounts.verifyMaintenance(session.actor,password,'127.0.0.1',body.action))).migration;
  async function waitFor(status){
    for(let i=0;i<400;i++){
      const state=await call();
      if(state.status===status)return state;
      await delay(10);
    }
    assert.fail('Did not reach transfer phase '+status);
  }

  // Use real framed byte streams in both directions. Closing stdout also
  // releases the other side on receive errors, as a terminated SSH peer does.
  function connect({onSend=()=>{},loseAck=false,otherBuild=false}={}){
    const up=new PassThrough({highWaterMark:4194304}),down=new PassThrough();
    const source=channel(down,up),receiver=channel(up,down);
    const build=randomBytes(32).toString('hex');
    const peer=receive({root:destination,origin,build:otherBuild?'different':build,activate,
      wire:{...receiver,async send(message){
        if(loseAck&&message.ok==='active')return;
        return receiver.send(message);
      }}
    }).finally(()=>down.end());
    const sender=sendWorkspace({root,origin,build,target,freeze,resume,waitMs:8000,
      wire:{...source,async send(message){
        onSend(message);
        return source.send(message);
      }}
    }).finally(()=>up.end());
    const result=Promise.allSettled([sender,peer]);
    t.after(async()=>{await result;up.destroy();down.destroy()});
    return result;
  }
  async function prepare(){
    await waitFor('idle');
    const started=await call({action:'prepare',target,currentPassword:account.password});
    assert.equal(started.status,'copying');
    const prepared=await waitFor('prepared');
    assert.equal(prepared.id,started.id);
    assert.ok(prepared.total>=media.length&&prepared.done===prepared.total);
    assert.deepEqual(events,[]);
    return {action:'switch',target,id:prepared.id,confirm:true};
  }
  return {root,destination,events,store,secret,owner,session,retained,media,attachment,call,connect,prepare,waitFor,lock,freeze,resume,activate};
}

test('配对后预传不中断写入，确认切换后只传变更，保留账号、云盘和新业务，旧会话失效',linux,async t=>{
  const x=await fixture(t);
  const {store,root,destination,retained,media}=x;
  const replaced=x.attachment(pdf()),removed=x.attachment(pdf());
  const replacement=pdf(),extra=pdf();
  fs.writeFileSync(path.join(root,'drive','pending.part'),'excluded');
  fs.mkdirSync(path.join(root,'auto-backups'));
  fs.writeFileSync(path.join(root,'auto-backups','old.flbackup'),'excluded');
  let phase,added;
  const actions={copy:new Map(),final:new Map()};
  const result=x.connect({onSend(message){
    if(message.phase)phase=message.phase;
    if(message.kind)actions[phase].set(message.name,message.kind);
    if(phase==='copy'&&message.end){
      // Finish edits while the pre-copy is still open and before confirmation.
      assert.ok(fs.existsSync(x.lock));
      fs.writeFileSync(store.filePath(OWNER+'/'+replaced),replacement);
      fs.unlinkSync(store.filePath(OWNER+'/'+removed));
      store.sqlite.prepare('DELETE FROM ledger_uploads WHERE id=?').run(removed);
      added=x.attachment(extra);
      store.sqlite.prepare('INSERT INTO ledger_records(owner,id,kind,data,updated) VALUES(?,?,?,?,?)')
        .run(OWNER,'latest','contact',JSON.stringify({name:'预传期间新增客户'}),new Date().toISOString());
      fs.writeFileSync(path.join(root,'opc-connection.bin'),'synthetic');
    }
  }});
  await x.waitFor('idle');
  await assert.rejects(x.call({action:'prepare',target:'unknown'}),{status:409});
  await assert.rejects(x.call({action:'prepare',target,currentPassword:'Not-the-old-password-111'}),{status:401});
  await assert.rejects(x.call({action:'switch',target,id:randomUUID(),confirm:true}),{status:409});
  const confirm=await x.prepare();
  assert.equal(fs.existsSync(destination),false);
  assert.ok(added);
  await assert.rejects(x.call({...confirm,confirm:false}),{status:409});
  await assert.rejects(x.call({...confirm,id:randomUUID()}),{status:409});
  await assert.rejects(requestTransfer(root,{...confirm,owner:'other'}),{status:409});
  await assert.rejects(x.call({action:'backup',password:randomUUID()}),{status:409});
  assert.deepEqual(x.events,[]);
  assert.equal((await x.call(confirm)).status,'switching');
  const results=await result;
  for(const r of results)assert.ifError(r.reason);
  assert.deepEqual(x.events,['freeze','activate']);
  assert.equal(actions.copy.has('bridge.secret'),false);
  assert.equal(actions.copy.has('data/filmledger.sqlite3'),false);
  assert.equal(actions.copy.get('drive/'+retained),'upload');
  assert.equal(actions.final.get('drive/'+retained),'reuse');
  assert.equal(actions.final.get('data/attachments/'+replaced),'upload');
  assert.equal(actions.final.get('data/attachments/'+added),'upload');
  assert.equal(actions.final.has('data/attachments/'+removed),false);
  assert.equal(fs.existsSync(path.join(destination,'data','attachments',removed)),false);
  assert.equal(fs.existsSync(path.join(destination,'drive','pending.part')),false);
  assert.equal(fs.existsSync(path.join(destination,'auto-backups')),false);
  assert.equal(fs.readFileSync(path.join(destination,'bridge.secret'),'utf8'),x.secret);
  assert.equal(fs.readFileSync(path.join(destination,'opc-connection.bin'),'utf8'),'synthetic');
  assert.deepEqual(fs.readdirSync(path.dirname(destination)),['data']);
  const moved=new LocalStore(path.join(destination,'data'));
  try{
    const accounts=createAgencyAccounts({store:moved});
    assert.equal(accounts.authenticate(x.session.sessionToken),null);
    assert.equal((await accounts.login(account)).actor.id,x.owner);
    assert.throws(()=>accounts.issueSetup(),{status:409});
    assert.equal(moved.snapshot().records.find(r=>r.id==='latest').name,'预传期间新增客户');
    const drive=createDrive({root:destination,store:moved,extraReferences:()=>[]});
    assert.deepEqual(drive.readPrivate(retained).bytes,media);
    assert.deepEqual(fs.readFileSync(moved.filePath(OWNER+'/'+replaced)),replacement);
    assert.deepEqual(fs.readFileSync(moved.filePath(OWNER+'/'+added)),extra);
  }finally{moved.close()}
});

test('提交前目标校验失败只恢复原站，清理中间目录且不启动目标',linux,async t=>{
  const x=await fixture(t);
  let phase,damaged=false;
  const result=x.connect({onSend(message){
    if(message.phase)phase=message.phase;
    if(phase==='final'&&message.digest&&!damaged){
      damaged=true;message.digest='invalid';
    }
  }});
  await x.call(await x.prepare());
  assert.deepEqual((await result).map(r=>r.status),['rejected','rejected']);
  assert.ok(damaged);
  assert.deepEqual(x.events,['freeze','resume']);
  assert.ok(fs.existsSync(x.lock));
  assert.deepEqual(fs.readdirSync(path.dirname(x.destination)),[]);
});

test('目标已启动但回执丢失时保持旧站停写，避免双写',linux,async t=>{
  const x=await fixture(t);
  const result=x.connect({loseAck:true});
  await x.call(await x.prepare());
  assert.deepEqual((await result).map(r=>r.status),['rejected','fulfilled']);
  assert.deepEqual(x.events,['freeze','activate']);
  assert.equal(fs.existsSync(x.lock),false);
  assert.ok(fs.existsSync(path.join(x.destination,'data','filmledger.sqlite3')));
});

test('迁移拒绝覆盖已有目标数据，程序校验不符时不启动预传',linux,async t=>{
  const x=await fixture(t);
  assert.deepEqual((await x.connect({otherBuild:true})).map(r=>r.status),['rejected','rejected']);
  assert.deepEqual(fs.readdirSync(path.dirname(x.destination)),[]);
  fs.mkdirSync(x.destination);
  const old=path.join(x.destination,'customer-data');
  fs.writeFileSync(old,'keep');
  assert.deepEqual((await x.connect()).map(r=>r.status),['rejected','rejected']);
  assert.deepEqual(fs.readdirSync(x.destination),['customer-data']);
  assert.equal(fs.readFileSync(old,'utf8'),'keep');
  assert.deepEqual(x.events,[]);
  assert.ok(fs.existsSync(x.lock));
});

test('预传按整套容量预检，空间不足拒绝继续且不停源站',linux,async t=>{
  const x=await fixture(t);
  let checked=false;
  const result=x.connect({onSend(message){
    if(message.phase==='copy'){
      assert.ok(message.required>message.bytes);
      checked=true;
      message.required=Number.MAX_SAFE_INTEGER;
    }
  }});
  await x.waitFor('idle');
  await x.call({action:'prepare',target,currentPassword:account.password});
  assert.deepEqual((await result).map(r=>r.status),['rejected','rejected']);
  assert.ok(checked);
  assert.ok(fs.existsSync(x.lock));
  assert.deepEqual(x.events,[]);
  assert.deepEqual(fs.readdirSync(path.dirname(x.destination)),[]);
});

test('目标副本找不到实际发起人时拒绝切换，即使库中有其他可登录账号',linux,async t=>{
  const x=await fixture(t);
  const result=x.connect({onSend(message){
    if(message.phase==='final'){
      assert.equal(message.owner,x.owner);
      message.owner=randomUUID();
    }
  }});
  await x.call(await x.prepare());
  assert.deepEqual((await result).map(r=>r.status),['rejected','rejected']);
  assert.deepEqual(x.events,['freeze','resume']);
  assert.ok(fs.existsSync(x.lock));
  assert.equal(fs.existsSync(x.destination),false);
});

test('两个非特权迁移子进程通过复制的管道传输，主进程只确认停写与启用',linux,async t=>{
  if(process.getuid()===0){t.skip('迁移子进程必须以非特权账号运行');return}
  const x=await fixture(t);
  const build=randomBytes(32).toString('hex');
  const service=new URL('../tools/transfer-service.mjs',import.meta.url);
  const options={execArgv:['--no-warnings'],env:{PATH:'/usr/bin:/bin'}};
  const peer=fork(service,['worker'],{...options,stdio:['pipe','pipe','ignore','ipc']});
  const child=fork(service,['worker'],{...options,stdio:[peer.stdout,peer.stdin,'ignore','ipc']});
  // Match the supervisor. The duplicated descriptors must sustain both directions
  // after the parent relinquishes its own copies.
  peer.stdout.destroy();peer.stdin.destroy();
  const simulated={stop:x.freeze,recover:x.resume,activate:x.activate};
  const result=Promise.allSettled([
    operate({child,mode:'send',...simulated}),
    operate({child:peer,mode:'receive',...simulated})
  ]);
  try{
    peer.send({mode:'receive',root:x.destination,origin,build});
    child.send({mode:'send',root:x.root,origin,target,build});
    const confirm=await x.prepare();
    assert.equal((await x.call(confirm)).status,'switching');
    for(const r of await result)assert.ifError(r.reason);
    assert.deepEqual(x.events,['freeze','activate']);
    assert.deepEqual(fs.readFileSync(path.join(x.destination,'drive',x.retained)),x.media);
  }finally{
    for(const task of [child,peer])if(task.exitCode===null)task.kill();
    await result;
  }
});
