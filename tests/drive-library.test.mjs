import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {LocalStore,OWNER} from '../desktop/store.mjs';
import {createDrive} from '../cloud/drive.mjs';

async function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'cloud-media-'));
 const store=new LocalStore(root),db=store.sqlite,extra=[];
 const actor={id:'manager',username:'admin',roles:['admin'],source:'local'};
 const drive=createDrive({store,root,extraReferences:()=>extra});
 const server=http.createServer((req,res)=>{
  const route=new URL(req.url,'http://localhost').pathname;
  return drive.handle({req,res,path:route,actor:req.headers.authorization==='admin'?actor:{source:'local',roles:['staff']}});
 });
 await new Promise(done=>server.listen(0,'127.0.0.1',done));
 t.after(async()=>{
  server.closeAllConnections();await new Promise(done=>server.close(done));store.close();
  fs.rmSync(root,{recursive:true,force:true});
 });
 const base='http://127.0.0.1:'+server.address().port+'/api/drive/';
 const call=async(route,body,status=200,auth='admin')=>{
  const file=Buffer.isBuffer(body);
  const r=await fetch(base+route,{headers:{authorization:auth,'content-type':file?'application/octet-stream':'application/json'},...(body?{method:'POST',body:file?body:JSON.stringify(body)}:{})});
  const data=await r.json();assert.equal(r.status,status,data.error||route);return data
 };
 const object=id=>path.join(root,'drive',id);
 const upload=(name,query={},text='样例脚本文字')=>call('upload?'+new URLSearchParams({name,...query}),Buffer.from(text));
 const file=async id=>(await call('state')).files.find(f=>f.id===id);
 const save=(id,kind,data)=>db.prepare('INSERT OR REPLACE INTO ledger_records VALUES(?,?,?,?,?)').run(OWNER,id,kind,JSON.stringify({...data,id,kind}),new Date().toISOString());
 return {store,db,actor,extra,call,drive,root,object,upload,file,save};
}
test('永久删除仅限已回收的无引用原件，校验管理员及确认，移除文件与私有元数据',async t=>{
 const {drive,call,object,upload,file,extra,db}=await fixture(t);
 const {id}=await upload('原片.txt'),other=await upload('原片.txt');
 const purged=[];drive.onPurged(x=>purged.push(x));
 await call('purge',{id,confirmed:true},409);
 await call('purge',{id:'../attachments/u',confirmed:true},404);
 await call('trash',{id});await call('purge',{id},400);
 await call('purge',{id,confirmed:true},403,'staff');
 await call('references?id='+id,undefined,403,'staff');
 assert.equal((await file(id)).trash,true);
 extra.push({fileId:id,kind:'assistant',id:'mock',title:'项目组队',detail:'待审核草稿'});
 const linked=await call('purge',{id,confirmed:true},409);
 assert.equal(linked.references[0].kind,'assistant');
 assert.equal((await call('references?id='+id)).references[0].title,'项目组队');
 assert(fs.existsSync(object(id)));assert.equal(purged.length,0);
 extra.length=0;
 await call('restore',{id});
 await call('move',{id,name:'已恢复.txt'});
 await call('trash',{id});await call('purge',{id,confirmed:true});
 assert.deepEqual(purged,[id]);assert(!fs.existsSync(object(id)));assert(fs.existsSync(object(other.id)));
 assert(!await file(id));await call('restore',{id},404);await call('purge',{id,confirmed:true},404);
 assert.deepEqual((await file(other.id)).references,[]);
 assert.equal(db.prepare('SELECT count(*) AS n FROM drive_names').get().n,0);
});
test('云盘原件被替换成目录、链接时拒绝永久删除，保留回收状态',async t=>{
 const {root,call,upload,file,object}=await fixture(t);
 const {id}=await upload('片尾.txt');await call('trash',{id});
 const copy=path.join(root,'keep.txt');fs.renameSync(object(id),copy);fs.mkdirSync(object(id));
 await call('purge',{id,confirmed:true},409);
 fs.rmdirSync(object(id));
 try{fs.symlinkSync(copy,object(id),'file')}
 catch(e){if(!['EPERM','EACCES'].includes(e.code))throw e;fs.mkdirSync(object(id))}
 await call('purge',{id,confirmed:true},409);assert.equal((await file(id)).trash,true);
 assert.equal(fs.readFileSync(copy,'utf8'),'样例脚本文字');
});
test('按实际引用阻止删除：业务副本、项目资料、组队草稿及分享链接，业务库的独立副本保留',async t=>{
 const {store,drive,db,extra,call,object,upload,file,save}=await fixture(t);
 save('a','project',{name:'春日新片',code:'P001'});
 const {id}=await upload('脚本.txt',{projectId:'a',material:1,stage:'前期'});
 const adopted=await call('adopt',{id});
 const share=await call('share',{id,days:1});
 save('bill','entry',{memo:'道具租赁',projectId:'a',attachments:[adopted]});
 extra.push({fileId:id,id:'fake',title:'AI 待处理',kind:'assistant',detail:'识别中'});
 const row=await file(id);
 assert.deepEqual(new Set(row.references.map(r=>r.kind)),new Set(['entry','assistant','project','share']));
 assert(!drive.namingSource(id));
 await call('trash',{id},409);await call('revoke',{id:share.id});
 await call('materials',{projectId:'a',ids:[id],action:'remove',revision:drive.projectMaterials('a').revision});
 extra.length=0;assert.equal((await call('trash',{id},409)).references[0].kind,'entry');
 db.prepare('DELETE FROM ledger_records WHERE id=?').run('bill');
 await call('trash',{id});await call('purge',{id,confirmed:true});
 assert(fs.existsSync(store.filePath(OWNER+'/'+adopted.id)));assert(!fs.existsSync(object(id)));
});
test('旧版无关联 ID 的业务副本只在名称、字节数、摘要全部匹配时给出独立提示',async t=>{
 const {db,call,upload,file,save}=await fixture(t);
 const {id}=await upload('脚本.txt',{},'aaa'),other=await upload('脚本.txt',{},'bbb');
 const copy=await call('adopt',{id});
 save('old','entry',{attachments:[copy]});
 db.exec('DELETE FROM drive_adoptions');
 const row=await file(id);assert.equal(row.copies[0].kind,'entry');assert.equal(row.references.length,0);
 assert.equal((await file(other.id)).copies,undefined);
});
test('命名基于项目、目录、阶段及授权；改名、还原与防重使用原有文件编号，保留人工标签和字节',async t=>{
 const {drive,actor,call,upload,file,save,object}=await fixture(t);
 save('p','project',{name:'北岸广告片',code:'P003'});
 const folder=await call('folder',{name:'参考素材'});
 const uploads=[];drive.onUploaded((fileId,who)=>uploads.push([fileId,who?.id]));
 const {id}=await upload('IMG-003.txt',{projectId:'p',folderId:folder.id,material:1,stage:'需求'});
 await upload('发票.txt');await upload('内部.txt',{private:'1'});
 assert.deepEqual(uploads,[[id,actor.id]]);assert.equal(drive.listForNaming().length,1);
 let f=drive.namingSource(id);
 assert.equal(f.allowContent,false);assert.equal(drive.readForNaming(id,f.revision).bytes,null);
 const change=(action,params)=>call('materials',{projectId:'p',ids:[id],action,revision:drive.projectMaterials('p').revision,...params});
 await change('ai',{ai:true});await change('edit',{stage:'前期',tags:['甲方确认']});
 assert.throws(()=>drive.applyName(id,f.revision,'意外改名.txt',actor),{status:409});
 f=drive.namingSource(id);
 assert.deepEqual(drive.listForNaming().find(x=>x.id===id),f);
 assert.equal(f.stage,'前期');assert.equal(f.folderName,'参考素材');assert.equal(f.projectName,'北岸广告片');
 assert.equal(drive.readForNaming(id,f.revision).bytes.toString(),'样例脚本文字');
 const original=fs.readFileSync(object(id));
 const shared=await call('share',{id,days:1});
 await upload('北岸广告片-分镜脚本.txt',{projectId:'p',folderId:folder.id});
 assert.throws(()=>drive.applyName(id,f.revision,'换扩展名.jpg',actor),{status:400});
 assert.throws(()=>drive.applyName(id,f.revision,'发票合同.txt',actor),{status:409});
 const result=drive.applyName(id,f.revision,'北岸广告片-分镜脚本.txt',actor,'豆包',['分镜','脚本','分镜'],'豆包');
 assert.equal(result.name,'北岸广告片-分镜脚本 (2).txt');assert.equal(result.originalName,'IMG-003.txt');
 assert(result.autoNamed);assert.deepEqual(result.autoTags,['分镜','脚本']);assert.equal(result.tagSource,'豆包');
 const item=drive.projectMaterials('p').files[0];assert.deepEqual(item.tags,['甲方确认']);assert.deepEqual(item.autoTags,result.autoTags);
 assert.equal(item.name,result.name);assert.equal(item.source.name,'IMG-003.txt');
 assert(drive.isSharedFile(id,shared.url));assert.deepEqual(fs.readFileSync(object(id)),original);
 assert.throws(()=>drive.readForNaming(id,f.revision),{status:409});
 await call('clear-auto-tags',{id});assert.deepEqual((await file(id)).autoTags,[]);
 assert.deepEqual(drive.projectMaterials('p').files[0].tags,['甲方确认']);
 await call('restore-name',{id});assert.equal((await file(id)).name,'IMG-003.txt');
 assert((await file(id)).manualName);assert(drive.isSharedFile(id,shared.url));
 await call('move',{id,name:'手动.txt'});await call('restore-name',{id});
 assert.equal((await file(id)).name,'IMG-003.txt');
});
test('业务识别标签与命名标签共存，原件与被采用的凭证副本可分别清空',async t=>{
 const {drive,call,upload,file,actor}=await fixture(t);
 const {id}=await upload('收据.txt',{private:'1'});
 const copy=await call('adopt',{id});
 drive.applyAutoTags(copy.id,['器材','租赁'],'豆包 · 票据识别',actor);
 assert.deepEqual((await file(id)).autoTags,['器材','租赁']);assert.deepEqual((await file(copy.id)).autoTags,['器材','租赁']);
 await call('clear-auto-tags',{id:copy.id});assert.deepEqual((await file(copy.id)).autoTags,[]);
 assert.deepEqual((await file(id)).autoTags,['器材','租赁']);
 await call('trash',{id});assert.equal(drive.applyAutoTags(id,['票据'],'豆包',actor),null);
 await call('restore',{id});assert.equal(drive.namingSource(id),null);
});
