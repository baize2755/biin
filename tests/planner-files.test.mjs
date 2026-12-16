import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {randomBytes,randomUUID} from 'node:crypto';
import {createDrive} from '../cloud/drive.mjs';
import {LocalStore,OWNER} from '../desktop/store.mjs';
import {clean} from '../network/protocol.mjs';

function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'opc-attachments-'));
 const store=new LocalStore(root);
 const old=process.env.BAICE_PUBLIC_ORIGIN;
 delete process.env.BAICE_PUBLIC_ORIGIN;
 t.after(()=>{
  if(old===undefined)delete process.env.BAICE_PUBLIC_ORIGIN;else process.env.BAICE_PUBLIC_ORIGIN=old;
  store.close();fs.rmSync(root,{recursive:true,force:true});
 });
 const projectId='p-first',drive=createDrive({store,root});
 store.sqlite.prepare('INSERT INTO ledger_records VALUES(?,?,?,?,?)').run(OWNER,projectId,'project',JSON.stringify({name:'内部项目'}),new Date().toISOString());
 const add=name=>drive.put({name,bytes:Buffer.from('sample content'),private:false});
 const one=add('样片.txt'),two=add('分镜.txt'),hidden=add('内部报价.txt');
 const order=clean('order',{to:'131313',title:'拍摄',scope:'棚拍素材',amountCents:100000,lines:[{id:'camera',qty:1}],
  workStart:'2029-04-02',workEnd:'2029-04-03',due:'2029-04-04',payDue:'2029-04-06',requestId:randomUUID(),profileVersion:2,
  projectView:{name:'产品视频',files:[],timeline:null}});
 const actor={source:'local',roles:['admin'],id:'user'};
 const selection={to:order.to,confirmed:true,files:[one,two]};
 const args={order,actor,selection,projectId,network:'http://127.0.0.1:18670',sender:'111111',bridgeToken:randomBytes(40).toString('base64url')};
 const create=patch=>drive.orderShares({...args,...patch});
 const count=()=>store.sqlite.prepare('SELECT count(*) AS n FROM drive_shares').get().n;
 return {store,drive,order,actor,selection,projectId,one,two,hidden,create,count,add};
}
test('总览委托的附件只在确认后生成，权限、项目、接收人和文件需要逐项匹配',t=>{
 const {actor,selection,one,two,hidden,create,count,add,drive,projectId}=fixture(t);
 assert(hidden.private);
 assert.throws(()=>create({actor:{...actor,roles:['employee']}}),{status:403});
 assert.throws(()=>create({selection:{...selection,confirmed:false}}),{status:403});
 assert.throws(()=>create({projectId:'unknown'}),/项目/);
 assert.throws(()=>create({network:'https://hub.example.org'}),/HTTPS/);
 assert.throws(()=>create({selection:{...selection,to:'555555'}}),/接收方/);
 const attach=files=>create({selection:{...selection,files}});
 assert.throws(()=>attach([one,hidden]),{status:404});
 assert.throws(()=>attach([{...one,name:'新名称.txt'}]),{status:409});
 assert.throws(()=>attach([two,{...one,size:2}]),{status:409});
 assert.throws(()=>attach([two,two]),/12/);
 assert.throws(()=>attach(Array.from({length:13},(_,i)=>add('file-'+i+'.txt'))),/12/);
 assert.equal(count(),0);assert.equal(drive.projectMaterials(projectId).files.length,0);
});
test('跨伙伴独立撤销，重试沿用链接，拒绝过期、撤销后重新发放或复用编号换文件',t=>{
 const {one,two,drive,order,selection,projectId,create,count,store}=fixture(t);
 const first=create();
 assert.deepEqual(create(),first);assert.equal(count(),2);
 assert.equal(drive.isSharedFile(one.id,first[0].url),true);
 assert.deepEqual(Object.keys(first[0]).sort(),['expiresAt','name','url']);
 assert(!JSON.stringify(first).includes(one.id));
 assert.throws(()=>create({selection:{...selection,files:[two]}}),{status:409});
 const other=create({order:{...order,to:'161616',requestId:randomUUID()},selection:{...selection,to:'161616'}});
 assert.notEqual(other[0].url,first[0].url);assert.equal(count(),4);
 const materials=drive.projectMaterials(projectId).files;
 assert.equal(materials.length,2);assert(materials.every(f=>!f.ai&&f.tags.includes('委托附件')));
 store.sqlite.prepare("UPDATE drive_shares SET revoked='yes' WHERE id IN (SELECT shareId FROM drive_order_shares WHERE recipient=?)").run(order.to);
 assert(!drive.isSharedFile(one.id,first[0].url));
 assert(drive.isSharedFile(one.id,other[0].url));
 assert.throws(()=>create(),{status:409});assert.equal(count(),4);
 const more={order:{...order,requestId:randomUUID()}};
 create(more);
 store.sqlite.prepare("UPDATE drive_shares SET expiresAt='2001-01-01'").run();
 assert.throws(()=>create(more),{status:409});assert.equal(count(),6);
});
