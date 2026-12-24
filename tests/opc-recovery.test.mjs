import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {openHub,hubServer} from '../network/hub.mjs';
import {createOpcNetwork} from '../cloud/opc-network.mjs';
import {cloudSecretStorage} from '../cloud/secrets.mjs';

const actor={source:'local',roles:['admin']},name='合成工作室';
async function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'biin-opc-recovery-')),servers=[];
 t.after(async()=>{
  for(const {server,hub} of servers){
   server.closeAllConnections();await new Promise(done=>server.close(done));hub.close();
  }
  fs.rmSync(root,{recursive:true,force:true});
 });
 async function start(){
  const wire={traffic:[],offline:false,loseReceipt:false};
  const server=hubServer({process(op,msg,req){
   wire.traffic.push(op);
   if(wire.offline){req.socket.destroy();throw Error('不可达')}
   if(op==='join'&&wire.legacy&&msg.data.restore&&!msg.data.name)
    throw Object.assign(Error('请核对展示名，最多 50 字。'),{status:400});
   const result=hub.process(op,msg,req);
   if(op==='join'&&wire.incomplete)delete result.me.portfolio;
   if(op==='join'&&wire.loseReceipt){wire.loseReceipt=false;req.socket.destroy()}
   return result;
  }}).listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const hub=openHub(path.join(root,'hub-'+servers.length),{origin});
  servers.push({server,hub});
  return {wire,hub,origin};
 }
 const {hub,wire,origin}=await start();
 const bridgeToken=randomBytes(32).toString('hex'),safe=cloudSecretStorage(bridgeToken);
 const file=path.join(root,'opc-connection.bin');
 const read=()=>JSON.parse(safe.decryptString(fs.readFileSync(file)));
 const restart=()=>createOpcNetwork({root,bridgeToken,store:{snapshot:()=>({records:[]})}});
 let opc=restart();
 const call=(op,body,as=actor,method=body?'POST':'GET')=>opc.handle({path:'/opc/'+op,method,actor:as,body:body||{}});
 const {me:{code}}=await call('join',{name,invitation:hub.invite({reserve:'123456'})});
 // Seed encrypted local references independently of the remote member profile.
 const refs={links:{order:'project'},financeLinks:{settlement:'entry'}};
 fs.writeFileSync(file,safe.encryptString(JSON.stringify({...read(),...refs,budgets:{project:{committed:900}}})));
 const checkLinks=()=>{
  assert.deepEqual(read().links,refs.links);
  assert.deepEqual(read().financeLinks,refs.financeLinks);
 };
 return {wire,hub,origin,code,call,read,start,checkLinks,reopen:()=>{opc=restart()},identity:()=>opc.providerIdentity()};
}

test('中台解除后不可达，工作台仅本地断开，预算标为旧数据，原号接回项目和资金关联',async t=>{
 const {hub,origin,call,code,wire,checkLinks,reopen,identity}=await fixture(t);
 const original=identity();
 hub.revoke(code);wire.offline=true;
 await assert.rejects(call('state'));
 wire.traffic.length=0;
 const info=await call('connection');
 assert.deepEqual(Object.keys(info).sort(),['code','origin','revision']);
 assert.equal(info.code,code);assert.equal(info.origin,origin);
 assert.ok(typeof info.revision==='string'&&info.revision);
 assert.equal((await call('forget',{confirm:true,revision:info.revision})).connected,false);
 assert.equal(identity(),'');
 reopen();
 assert.equal(await call('connection'),null);
 assert.equal((await call('state')).connected,false);
 const cache=await call('partners');
 assert.ok(cache.stale);assert.equal(cache.budgets.project.committed,900);
 assert.deepEqual(wire.traffic,[]);
 wire.offline=false;
 assert.equal((await call('join',{name,invitation:hub.invite({restore:code})})).me.code,code);
 assert.ok(identity()&&identity()!==original);
 checkLinks();
});

test('本地操作要求工作室管理员、正确请求方式、显式确认和当前身份，断开不向中台撤号',async t=>{
 const {call,hub,wire}=await fixture(t);
 const info=await call('connection'),confirm={revision:info.revision,confirm:true};
 const invite={name,invitation:hub.invite()};
 wire.traffic.length=0;
 await assert.rejects(call('connection',{}),{status:405});
 for(const as of [{source:'local',roles:[]},{source:'external',roles:['admin']}]){
  await assert.rejects(call('connection',undefined,as),{status:403});
  for(const op of ['forget','replace'])await assert.rejects(call(op,{...confirm,...invite},as),{status:403});
 }
 for(const op of ['forget','replace']){
  await assert.rejects(call(op),{status:405});
  const base=op==='forget'?{}:invite;
  for(const bad of [{confirm:'true',revision:info.revision},{confirm:true},{...confirm,revision:'stale'}]){
   await assert.rejects(call(op,{...base,...bad}));
  }
 }
 assert.deepEqual(await call('connection'),info);
 await call('forget',confirm);
 assert.equal(hub.list()[0].revoked,0);
 assert.deepEqual(wire.traffic,[]);
});

test('旧连接保留到新邀请成功，领取后回执丢失可重启重试，同域同号换钥后旧弹窗不可操作',async t=>{
 const {call,hub,code,wire,reopen,checkLinks,read}=await fixture(t);
 const info=await call('connection'),confirm={revision:info.revision,confirm:true};
 const invalid=hub.invite();hub.cancelInvites();
 await assert.rejects(call('replace',{...confirm,name,invitation:invalid}),{status:410});
 assert.deepEqual(await call('connection'),info);
 assert.equal((await call('state')).me.code,code);
 hub.revoke(code);
 const body={...confirm,name,invitation:hub.invite({restore:code})};
 wire.loseReceipt=true;
 await assert.rejects(call('replace',body));
 assert.equal(hub.list()[0].revoked,0);
 assert.ok(!JSON.stringify(read()).includes(body.invitation.split('#join=')[1]));
 reopen();
 assert.deepEqual(await call('connection'),info);
 assert.equal((await call('replace',body)).me.code,code);
 checkLinks();
 assert.notEqual((await call('connection')).revision,info.revision);
 await assert.rejects(call('forget',confirm));
 await assert.rejects(call('replace',{...confirm,name,invitation:hub.invite()}));
 assert.equal((await call('state')).me.code,code);
 assert.equal(hub.list().length,1);
});

for(const other of [false,true])test((other?'异域同号':'同域异号')+'不能继承旧项目及资金关联',async t=>{
 const {hub,start,wire,call,read,code}=await fixture(t);
 const {revision}=await call('connection');
 const target=other?(await start()).hub:hub;
 const reserve=other?code:'654321';
 wire.offline=other;wire.traffic.length=0;
 const next=await call('replace',{name,invitation:target.invite({reserve}),revision,confirm:true});
 assert.equal(next.me.code,reserve);
 assert.deepEqual(wire.traffic,other?[]:['join']);
 assert.deepEqual(read().links,{});
 assert.deepEqual(read().financeLinks||{},{});
 assert.equal((await call('partners')).budgets.project,undefined);
});

test('暂停接入的 403 不会误解绑，已知撤销后离线重启仍允许重新加入',async t=>{
 const {hub,code,wire,call,reopen}=await fixture(t);
 hub.db.prepare('INSERT INTO by_permissions(code,suspended) VALUES(?,1)').run(code);
 await assert.rejects(call('state'),{status:403});
 await assert.rejects(call('disconnect',{confirm:true}),{status:403});
 assert.equal((await call('connection')).code,code);
 hub.revoke(code);
 assert.equal((await call('state')).revoked,true);
 wire.offline=true;wire.traffic.length=0;
 reopen();
 assert.equal(await call('connection'),null);
 for(const op of ['state','partners'])assert.equal((await call(op)).revoked,true);
 assert.deepEqual(wire.traffic,[]);
});

test('恢复邀请已领取但回执丢失，旧连接随后刷新为已撤销，正常加入仍可复用同一邀请',async t=>{
 const {call,hub,code,wire,reopen,checkLinks}=await fixture(t);
 const {revision}=await call('connection');
 hub.revoke(code);
 const invitation=hub.invite({restore:code});
 wire.loseReceipt=true;
 await assert.rejects(call('replace',{confirm:true,revision,name,invitation}));
 assert.equal(hub.list()[0].revoked,0);
 assert.equal((await call('state')).revoked,true);
 reopen();
 assert.equal((await call('join',{name,invitation})).me.code,code);
 assert.equal(hub.list().length,1);
 checkLinks();
});

test('仅恢复原号在领取前拦截普通邀请、别人的恢复邀请及其他中台，重启重试保留号码和名片',async t=>{
 const {hub,code,call,start,wire,reopen,checkLinks}=await fixture(t);
 const info=await call('connection'),initial=await call('state');
 const incoming=await start();
 hub.revoke(code);wire.offline=true;
 await assert.rejects(call('state'));
 const original=hub.invite({restore:code});
 const restore=(invitation,revision=info.revision)=>call('restore',{invitation,revision,confirm:true});
 await assert.rejects(restore(incoming.hub.invite({reserve:code})),{status:409});
 assert.deepEqual(incoming.wire.traffic,[]);
 await assert.rejects(restore(original,'old'),{status:409});
 await assert.rejects(call('restore',{invitation:original,revision:info.revision}));
 wire.offline=false;
 // The other member is real and revoked, so a mistaken restore must not consume its valid invitation.
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'biin-043-other-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const other=createOpcNetwork({root:dir,bridgeToken:randomBytes(32).toString('hex'),store:{snapshot:()=>({records:[]})}});
 const saved=await other.handle({path:'/opc/join',method:'POST',actor,body:{name:'另一家',invitation:hub.invite()}});
 hub.revoke(saved.me.code);
 const wrong=hub.invite({restore:saved.me.code}),ordinary=hub.invite();
 const unclaimed=()=>hub.db.prepare('SELECT count(*) n FROM invites WHERE claimed IS NULL').get().n;
 const n=unclaimed();
 for(const invitation of [ordinary,wrong])await assert.rejects(restore(invitation),{status:409});
 assert.equal(unclaimed(),n);
 assert.ok(hub.list().every(m=>m.revoked));
 wire.loseReceipt=true;
 await assert.rejects(restore(original));
 await assert.rejects(restore(ordinary),{status:409});
 reopen();
 const result=await restore(original);
 assert.deepEqual(result.me,initial.me);
 checkLinks();
 assert.equal(unclaimed(),n-1);
 await assert.rejects(restore(original),{status:409});
 assert.equal(hub.list().length,2);
});

test('仅本地断开后，贴错邀请再重试无需刷新，工作台保留原号，旧确认不能断开新连接',async t=>{
 const {hub,code,call,reopen,checkLinks}=await fixture(t);
 const {revision}=await call('connection');
 hub.revoke(code);
 const {previous}=await call('forget',{revision,confirm:true});
 const retry={revision:previous.revision,confirm:true};
 await assert.rejects(call('restore',{...retry,invitation:hub.invite()}),{status:409});
 reopen();
 assert.deepEqual((await call('state')).previous,previous);
 assert.equal((await call('restore',{...retry,invitation:hub.invite({restore:code})})).me.code,code);
 checkLinks();
 await assert.rejects(call('disconnect',{revision,confirm:true}),{status:409});
 assert.equal((await call('state')).me.code,code);
});

test('旧中台无法核对原号时不回退为普通邀请，不完整回执不替换本地身份',async t=>{
 const {hub,code,call,wire,reopen,checkLinks}=await fixture(t);
 const info=await call('connection');
 hub.revoke(code);
 const payload={revision:info.revision,confirm:true,invitation:hub.invite({restore:code})};
 wire.legacy=true;
 await assert.rejects(call('restore',payload),/请先更新中台/);
 assert.ok(hub.list()[0].revoked);
 wire.legacy=false;wire.incomplete=true;
 await assert.rejects(call('restore',payload),{status:503});
 reopen();
 assert.deepEqual(await call('connection'),info);
 wire.incomplete=false;
 assert.equal((await call('restore',payload)).me.code,code);
 checkLinks();
});

test('明确换号后又接回同一中台的原号，项目与财务关联只跟各自的号走',async t=>{
 const {hub,code,call,read,reopen,checkLinks}=await fixture(t);
 const replace=async invitation=>call('replace',{name,invitation,confirm:true,revision:(await call('connection')).revision});
 const next=await replace(hub.invite({reserve:'654321'}));
 assert.deepEqual(read().links,{});
 assert.equal(next.me.code,'654321');
 hub.revoke(code);
 reopen();
 assert.equal((await replace(hub.invite({restore:code}))).me.code,code);
 checkLinks();
 hub.revoke('654321');
 const {previous}=await call('forget',{confirm:true,revision:(await call('connection')).revision});
 await call('replace',{name,invitation:hub.invite({restore:'654321'}),confirm:true,revision:previous.revision});
 assert.deepEqual(read().links,{});
 assert.deepEqual(read().financeLinks||{},{});
});
