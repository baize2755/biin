import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {openHub} from '../network/hub.mjs';
import {readInvite,signedBytes,clean} from '../network/protocol.mjs';
import {spawnSync} from 'node:child_process';
const origin='http://127.0.0.1:18795';
function setup(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'by-check-'));const h=openHub(dir,{origin});
 t.after(()=>{h.close();fs.rmSync(dir,{recursive:true,force:true})});return h;
}
function worker(h){
 const keys=crypto.generateKeyPairSync('ed25519');
 const envelope=(op,data={})=>{
  const req={publicKey:keys.publicKey.export({format:'der',type:'spki'}).toString('base64url'),time:Date.now(),nonce:crypto.randomBytes(16).toString('base64url'),data};
  return {...req,signature:crypto.sign(null,signedBytes(origin,op,req),keys.privateKey).toString('base64url')};
 };
 const run=(op,data)=>h.process(op,envelope(op,data));
 const join=(invite,name='北双')=>run('join',{ticket:readInvite(invite).ticket,name});
 return {envelope,run,join};
}
test('六位号仅用于查找，一次性邀请只授权给一台设备，撤销后原号恢复',t=>{
 const h=setup(t),a=worker(h),b=worker(h),i=h.invite();const id=a.join(i).me.code;
 assert.match(id,/^[1-9]\d{5}$/);assert.throws(()=>b.join(i),{status:410});
 assert.throws(()=>a.run('invite'),{status:403});
 const frame=a.envelope('state');h.process('state',frame);
 assert.throws(()=>h.process('state',frame),{status:409});
 h.revoke(id);assert.throws(()=>a.run('state'),{status:401});
 const result=b.join(h.invite({restore:id}));assert.equal(result.me.code,id);
});
test('委托只供交易双方查看，报价版本冲突、重复提交和非当事人越权被拦截',t=>{
 const h=setup(t),a=worker(h),b=worker(h),c=worker(h);
 a.join(h.invite({admin:true}),'柏策');b.join(a.run('invite').invitation);c.join(h.invite(),'独立制片');
 const s=b.run('profile',{...b.run('state').me,services:[{id:'cam',name:'摄影',unit:'天',group:'制作',priceCents:100000}]});
 const order={to:s.me.code,title:'短片',scope:'交付两条',amountCents:200000,lines:[{id:'cam',qty:2}],profileVersion:1,due:'2027-01-01',payDue:'2027-02-01',requestId:crypto.randomUUID()};
 assert.throws(()=>a.run('order',order),{status:409});order.profileVersion=s.me.version;
 const sent=a.run('order',order).orders[0];
 assert.equal(a.run('order',order).orders.length,1);assert.equal(c.run('state').orders.length,0);
 const request={id:sent.id,version:1,action:'accept',requestId:crypto.randomUUID()};
 assert.throws(()=>c.run('action',request),{status:404});assert.throws(()=>a.run('action',request));
 assert.equal(b.run('action',request).orders[0].status,'accepted');
 assert.equal(b.run('action',request).orders[0].events.length,2);
 assert.equal(clean('order',{...order,projectId:'studio-secret',customer:'private'}).projectId,undefined);
 assert.throws(()=>b.run('action',{...request,requestId:crypto.randomUUID()}),{status:409});
});
test('运营工具可初始化、生成邀请、备份和打开独立快照',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'by-cli-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const cli=(...args)=>{const r=spawnSync(process.execPath,['network/operate.mjs',...args],{env:{...process.env,BAOYING_PORT:'18795',BAOYING_DATA_DIR:dir},encoding:'utf8',windowsHide:true});assert.equal(r.status,0,r.stderr);return r.stdout.trim()};
 const init=cli('init',origin).split('\n').at(-1);
 const h=openHub(dir);assert.equal(worker(h).join(init).canInvite,true);h.close();
 assert.match(cli('invite'),/#join=/);cli('backup');
 const target=path.join(dir,'recover');fs.mkdirSync(target);
 fs.copyFileSync(path.join(dir,fs.readdirSync(dir).find(x=>x.startsWith('baoying-')&&x.endsWith('.sqlite3'))),path.join(target,'baoying.sqlite3'));
 const restored=openHub(target);assert.equal(restored.list().length,1);restored.close();
});