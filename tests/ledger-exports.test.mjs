import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {LocalStore,OWNER} from '../desktop/store.mjs';
import {restoreBackup,inspectBackup} from '../desktop/backup.mjs';
import {createLedgerExports} from '../desktop/ledger-exports.mjs';
import {useServer,png} from './reimbursement-fixture.mjs';

const actor={id:'fixture-owner',source:'local',permissions:['finance.read','settings.manage']};
async function ready(read){
 const deadline=Date.now()+15000;
 while(Date.now()<deadline){
  const job=await read();
  if(job.state!=='running')return job;
  if(job.percent!=null)assert.ok(job.percent>=0&&job.percent<100);
  await delay(15);
 }
 assert.fail('后台导出超时');
}
function fixture(t,options={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'test-ledger-exports-'));
 const store=new LocalStore(path.join(dir,'data'));
 const manager=createLedgerExports({directory:store.directory,...options});
 t.after(async()=>{await manager.shutdown();store.close();fs.rmSync(dir,{recursive:true,force:true})});
 return {dir,store,manager};
}

test('账务导出使用已登录账号生成、刷新续查、隔离不同账号并可下载恢复，旧接口仍生成新快照',async()=>useServer(async h=>{
 const route='/api/backup/export';
 const companion={Authorization:'Bearer companion'};
 for(const path of [route,'/api/backup/download?id=unknown','/api/backup']){
  assert.equal((await h.request(path,{headers:{}})).status,401);
  assert.equal((await h.request(path,{headers:companion})).status,403);
 }
 assert.equal((await h.post(route,{},companion)).status,403);
 assert.equal((await h.post(route,{}, {...h.web,Origin:'https://other.invalid'})).status,403);
 assert.equal((await h.request(route,{method:'POST',body:'{}'})).status,415);
 const upload=await h.upload('test.png',8);
 const start=await h.post(route,{});
 assert.equal(start.status,202);
 const job=await start.json();
 assert.equal(job.state,'running');
 const download='/api/backup/download?id='+job.id;
 const done=await ready(async()=>h.ok(await h.request(route)));
 assert.equal(done.id,job.id);
 assert.equal(done.state,'ready');
 assert.equal(done.files,1);
 assert.ok(done.records>0&&done.size>png.length);
 assert.ok(!JSON.stringify(done).includes(h.dir));
 assert.ok(!JSON.stringify(done).includes('test.png'));
 assert.deepEqual(await h.ok(await h.request(route,{headers:h.phone})),{state:'idle'});
 assert.equal((await h.request(download,{headers:h.phone})).status,404);
 assert.equal((await h.request(download+'-different')).status,404);
 const response=await h.request(download);
 assert.equal(response.status,200);
 assert.match(response.headers.get('cache-control'),/no-store/);
 assert.match(response.headers.get('content-disposition'),/attachment.*\.flbackup/);
 assert.equal(Number(response.headers.get('content-length')),done.size);
 const output=path.join(h.dir,'export.flbackup');
 fs.writeFileSync(output,Buffer.from(await response.arrayBuffer()));
 const target=new LocalStore(path.join(h.dir,'restored'));
 try{
  const result=restoreBackup(target,output);
  assert.equal(result.files,1);
  assert.equal(result.records,done.records);
  assert.deepEqual(fs.readFileSync(target.filePath(OWNER+'/'+upload.id)),Buffer.concat([png,Buffer.from([8])]));
 }finally{target.close()}
 await h.put({id:'later',kind:'contact',name:'导出后新增'});
 const old=await h.request('/api/backup');
 assert.equal(old.status,200);
 fs.writeFileSync(output,Buffer.from(await old.arrayBuffer()));
 const inspect=inspectBackup(output);
 try{assert.ok(inspect.data.records.some(row=>row.id==='later'))}
 finally{inspect.zip.close()}
 assert.equal((await h.ok(await h.request(route))).id,job.id);
}));

test('并发导出不重复执行，账号来源也参与授权，超时清除临时包',async t=>{
 const {manager,store}=fixture(t,{ttl:400});
 const other={id:actor.id,source:'xiaobai',role:'admin'};
 const before=store.sqlite.prepare('PRAGMA data_version').get().data_version;
 const job=manager.start(actor);
 assert.equal(manager.start(actor).id,job.id);
 assert.throws(()=>manager.start(other),{status:409});
 assert.equal(manager.status(other).state,'idle');
 assert.throws(()=>manager.status({...actor,permissions:['finance.read']}),{status:403});
 const done=await ready(()=>manager.status(actor));
 assert.equal(done.state,'ready');
 assert.equal(store.sqlite.prepare('PRAGMA data_version').get().data_version,before);
 assert.throws(()=>manager.download(other,null,done.id),{status:404});
 await delay(460);
 assert.equal(manager.status(actor).state,'idle');
 assert.throws(()=>manager.download(actor,null,done.id),{status:404});
});

test('桌面版在用户指定位置保存，拒绝写入账套目录，失败时保留原有文件且不泄露附件名',async t=>{
 const {manager,dir,store}=fixture(t,{desktop:true});
 const dest=path.join(dir,'saved.flbackup');
 assert.throws(()=>manager.start(actor,path.join(store.directory,'data.flbackup')),/目录之外/);
 assert.throws(()=>manager.start(actor,path.join(dir,'db.sqlite')),/flbackup/);
 manager.start(actor,dest);
 const result=await ready(()=>manager.status(actor));
 assert.equal(result.path,dest);
 const inspected=inspectBackup(dest);
 inspected.zip.close();
 const original=fs.readFileSync(dest);
 const id=randomUUID();
 store.sqlite.prepare('INSERT INTO ledger_uploads(id,owner,name,mime,size,object_key,at) VALUES(?,?,?,?,?,?,?)').run(id,OWNER,'private.png','image/png',1,OWNER+'/'+id,new Date().toISOString());
 manager.start(actor,dest);
 const failed=await ready(()=>manager.status(actor));
 assert.equal(failed.state,'failed');
 assert.doesNotMatch(JSON.stringify(failed),/private.png|saved.flbackup/);
 assert.deepEqual(fs.readFileSync(dest),original);
 await manager.shutdown();
 assert.deepEqual(fs.readdirSync(dir).sort(),['data','saved.flbackup']);
});
