import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {randomUUID} from 'node:crypto';
import {LocalStore,OWNER} from '../desktop/store.mjs';
import {cloudSecretStorage} from '../cloud/secrets.mjs';
import {createDrive} from '../cloud/drive.mjs';
import {createDriveNaming} from '../cloud/drive-naming.mjs';
import {initWorkspaceAI,workspaceAIStatus} from '../cloud/workspace-ai.mjs';
import {schemaVersion} from '../cloud/drive-topics.mjs';

const actor={id:'owner',source:'local',username:'admin',roles:['admin']};
const staff={id:'another',source:'local',username:'staff',roles:['admin']};
const mock=async({text})=>({schemaVersion,items:JSON.parse(text).files.map(x=>({id:x.id,subject:'草地分镜脚本',tags:['草地','分镜脚本','前期']}))});
async function settle(check){
 for(let i=0;i<125;i++){const val=check();if(val)return val;await wait(20)}
 throw Error('未等到任务完成')
}
function setup(t,options={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'drive-library-')),store=new LocalStore(root);
 const db=store.sqlite,safe=cloudSecretStorage(randomUUID());
 const projectId='project-A';
 db.prepare('INSERT INTO ledger_records VALUES(?,?,?,?,?)').run(OWNER,projectId,'project',JSON.stringify({name:'橙子汽水',code:'P001'}),new Date().toISOString());
 const drive=createDrive({store,root});
 const input={store,drive,safe,ask:mock,status:()=>({available:true,configured:true}),delay:15,...options};
 let queue=createDriveNaming(input);
 const send=(data={action:'status'},who=actor)=>queue.handle(who,data);
 const finish=()=>settle(()=>{const head=send().jobs[0];return head&&!['running','queued'].includes(head.status)&&head});
 const put=(name,notes='草地分镜脚本，黄昏逆光。',opts={})=>drive.put({name,bytes:Buffer.from(notes),projectId,private:false,actor,...opts});
 t.after(()=>{queue.shutdown();store.close();fs.rmSync(root,{recursive:true,force:true})});
 return {drive,store,projectId,db,queue,put,send,finish,restart(){queue.shutdown();queue=createDriveNaming(input)}}
}
test('豆包整理只发送有权限的短摘录，服务端拼装项目名、版本号、标签并保留原件',async t=>{
 let calls=0;
 const f=setup(t,{ask:async opt=>{
  calls++;
  assert.equal(opt.responseFormat.json_schema.strict,true);
  const assets=JSON.parse(opt.text).files;
  assert.equal(assets.length,2);assert.equal(assets[0].project,'橙子汽水');assert.match(assets[0].excerpt,/草地/);
  assert.ok(assets[0].excerpt.length<=520);assert.doesNotMatch(opt.text,/私有资料|特殊费用|不外发|印章|无权限|666666/);
  assert.deepEqual(opt.images,[]);
  return mock(opt)
 }});
 const a=f.put('copy_v2.TXT','草地分镜脚本。'.repeat(190)),b=f.put('IMG_5443_V2.TXT');
 f.put('私有资料.txt','不外发',{private:true});f.put('合同.txt','印章');f.put('abc.txt','特殊费用，账户 666666');
 const no=f.put('无权限.txt','不外发',{addToPackage:true,stage:'中期'});
 f.db.prepare('UPDATE drive_project_materials SET ai=0 WHERE fileId=?').run(no.id);
 const before=fs.readFileSync(f.drive.filePath(a.id));
 assert.equal(f.send({action:'start',all:true,mode:'ai'}).queued,4);
 const result=await f.finish();
 assert.equal(result.status,'done');assert.equal(calls,1);assert.equal(result.skipped,1);assert.equal(result.tagged,3);
 assert.doesNotMatch(JSON.stringify(result),/黄昏逆光|特殊费用/);
 const file=f.drive.namingSource(a.id),duplicate=f.drive.namingSource(b.id);
 assert.equal(file.namedBy,'豆包');assert.notEqual(file.name,duplicate.name);assert.match(file.name,/橙子汽水_草地分镜脚本_V2.*\.TXT/);
 assert.equal(file.originalName,'copy_v2.TXT');assert.ok(file.autoTags.includes('草地'));assert.ok(file.autoTags.includes('分镜脚本'));
 assert.deepEqual(fs.readFileSync(f.drive.filePath(a.id)),before);
 assert.equal(f.drive.namingSource(no.id).namedBy,'本地规则');
 assert.equal(f.send({action:'start',all:true}).queued,1);
 const enc=f.db.prepare('SELECT payload FROM drive_naming_jobs WHERE id=?').get(result.id);
 assert.equal(Buffer.from(enc.payload).includes('草地分镜脚本'),false);
 f.restart();assert(f.send().jobs.some(x=>x.id===result.id&&x.status==='done'))
});
test('自动整理只处理启用后的主账号新增文件，支持停用、重启与不变名标签',async t=>{
 const f=setup(t,{status:()=>({available:true,configured:false}),ask:async()=>assert.fail('离线时不应请求模型')});
 const old=f.put('old.txt');
 assert(!f.send().enabled);
 assert.throws(()=>f.send({action:'settings',enabled:true},staff),{status:403});
 f.send({action:'settings',enabled:true});f.restart();assert(f.send().enabled);
 const a=f.put('草地.txt'),b=f.put('成员.txt','草地分镜脚本',{actor:staff});
 const result=await f.finish();
 assert.equal(result.total,1);assert.equal(result.status,'done');assert.equal(result.renamed,1);
 assert.equal(f.drive.namingSource(old.id).name,old.name);assert.equal(f.drive.namingSource(b.id).name,b.name);
 assert.equal(f.drive.namingSource(a.id).name,'橙子汽水_分镜脚本.txt');
 f.send({action:'settings',enabled:false});
 const next=f.put('off.txt');
 const newer=f.send({action:'start',ids:[a.id]}).jobs[0];assert.notEqual(newer.id,result.id);
 const unchanged=await f.finish();
 assert.equal(unchanged.renamed,0);assert.equal(unchanged.tagged,1);assert.equal(unchanged.items[0].status,'tagged');
 await wait(50);assert.equal(f.drive.namingSource(next.id).name,'off.txt')
});
test('整理过程中禁用、权限变化、取消、重复启动与删除历史',async t=>{
 let calls=0,resolve;
 const f=setup(t,{ask:async opt=>{calls++;await new Promise(r=>resolve=r);return mock(opt)}});
 const a=f.put('old.txt');
 const j=f.send({action:'start',projectId:f.projectId,mode:'ai'}).jobs[0];
 assert.equal(f.send({action:'start',ids:[a.id]}).queued,0);
 await settle(()=>resolve);
 f.db.prepare('UPDATE drive_files SET private=1 WHERE id=?').run(a.id);resolve();
 const result=await f.finish();assert.equal(result.skipped,1);assert.equal(result.tagged,0);
 assert.equal(f.db.prepare('SELECT name FROM drive_files WHERE id=?').get(a.id).name,'old.txt');
 const b=f.put('pending.txt');
 const item=f.send({action:'start',all:true,mode:'ai'}).jobs[0];
 await settle(()=>calls===2);
 f.send({action:'cancel',id:item.id});resolve();await wait(20);
 assert.equal(f.drive.describe(b.id).name,'pending.txt');assert.equal(f.send().jobs[0].status,'cancelled');
 f.send({action:'remove',id:j.id});assert(!f.send().jobs.some(x=>x.id===j.id));
 assert.throws(()=>f.send({action:'start',ids:[a.id],all:true}),{status:400})
});
test('限定线上格式，拒绝多余标识、重复代号和路径，原有业务识别可免调用写标签',async t=>{
 let calls=0;
 const f=setup(t,{ask:async opt=>{calls++;return {schemaVersion,items:[{id:'F01',subject:'../危险.exe',tags:['个人姓名','无关标签']},{id:'F01',subject:'乱入',tags:['无关标签']}]}}});
 const a=f.put('拍摄通告.txt','拍摄通告');
 const b=f.put('前期脚本.txt');
 f.send({action:'start',all:true,mode:'ai'});const job=await f.finish();
 assert.equal(job.status,'done');assert.equal(calls,1);assert.doesNotMatch(JSON.stringify(job),/危险|无关标签|个人姓名/);
 const target=f.drive.namingSource(a.id);
 assert.equal(target.namedBy,'本地规则');assert.match(target.name,/橙子汽水_中期_拍摄通告/);
 assert(f.queue.onAnalyzed(actor.id,{id:b.id,kind:'planning',text:'三维制作，外景拍摄，联系人张三',source:'豆包'}));
 const tags=f.drive.namingSource(b.id).autoTags;
 assert.ok(tags.includes('三维制作'));assert.ok(tags.includes('组队参考'));assert.ok(!JSON.stringify(tags).includes('张三'));assert.equal(calls,1)
});
test('后端取对应工作室本人上下文，未重放旧文件',async t=>{
 let ready=false;
 const f=setup(t,{status:workspaceAIStatus,ask:async opt=>{ready=workspaceAIStatus().configured;return mock(opt)}});
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'naming-owner-'));
 t.after(()=>fs.rmSync(root,{force:true,recursive:true}));
 const safe=cloudSecretStorage(randomUUID());
 fs.writeFileSync(path.join(root,'workspace-plan.json'),JSON.stringify({data:safe.encryptString(JSON.stringify({mode:'agent_plan',owner:actor.id,key:randomUUID()})).toString('base64')}));
 initWorkspaceAI(root,safe,id=>id===actor.id);
 assert.equal(f.send().configured,true);
 f.put('test.txt');f.send({action:'start',all:true,mode:'ai'});
 const result=await f.finish();assert.ok(ready);assert.equal(result.source,'豆包');
 assert.throws(()=>f.send({action:'status'},{...actor,id:'another'}),{status:403});
});

test('业务分析使用受控类型词，主账号和其他上传者都不会触发二次请求',async t=>{
 let n=0;
 const f=setup(t,{ask:async()=>{n++;throw Error('不应运行模型')}});
 const a=f.put('已归档票据.txt','从未发往模型',{private:true});
 assert(f.queue.onAnalyzed(actor,{id:a.id,kind:'invoice',source:'豆包',tags:['发票','铁路电子客票','交通','电子票据']}));
 const row=f.db.prepare('SELECT tags,source FROM drive_auto_tags WHERE fileId=?').get(a.id);
 assert.deepEqual(JSON.parse(row.tags),['发票','铁路电子客票','交通','电子票据']);assert.equal(row.source,'豆包');
 assert(f.queue.onAnalyzed(actor,{id:a.id,kind:'planning',source:'豆包',tags:['组队参考','拍摄']})); 
 assert.equal(f.drive.namingSource(a.id),null);
 const all=f.db.prepare('SELECT tags FROM drive_auto_tags WHERE fileId=?').all(a.id).flatMap(row=>JSON.parse(row.tags));
 assert.ok(all.includes('铁路电子客票')&&all.includes('组队参考'));
 assert.equal(f.queue.onAnalyzed(actor,{id:a.id,kind:'unknown',tags:['其他']}),false);
 assert.equal(n,0);assert.deepEqual(f.queue.list(actor),[])
});
test('多个文件按独立代号配对，模型不可改动目录、扩展名或覆盖手工阶段',async t=>{
 const f=setup(t,{ask:async opt=>{
  const out=await mock(opt);out.items[0].subject='C:\\new\\file.exe';out.items[0].tags=['秘密'];
  out.items.reverse();return out
 }});
 const a=f.put('乱名_V02.txt','前期草地分镜脚本'),b=f.put('IMG_0081.txt','草地分镜脚本');
 assert.equal(f.send({action:'start',ids:[a.id,b.id,a.id],mode:'ai'}).queued,2);
 const result=await f.finish();
 assert.equal(result.renamed,2);
 assert.equal(f.drive.namingSource(a.id).namedBy,'本地规则');
 assert.equal(f.drive.namingSource(b.id).namedBy,'豆包');
 assert.match(f.drive.namingSource(a.id).name,/分镜脚本_V02\.txt$/);
 assert.doesNotMatch(JSON.stringify(result),/file\.exe|秘密/);
});

test('默认在工作台整理，不向已连接的豆包发送文件。视频保留机位编号，大文档和图片不读正文',async t=>{
 let calls=0;
 const f=setup(t,{ask:async()=>{calls++;throw Error('unexpected model call')}});
 const vid=f.put('VID_3568.mov',Buffer.from('0000ftyp1234'));
 const still=f.put('IMG_20261221_091745.jpg',Buffer.from([255,216,255,1]));
 const large=f.put('分镜_v3.pdf',Buffer.concat([Buffer.from('%PDF-'),Buffer.alloc(8*1024*1024)]));
 const small=f.put('文档.txt');
 const read=f.drive.readForNaming,ids=[];
 f.drive.readForNaming=(id,r)=>{ids.push(id);return read(id,r)};
 const started=f.send({action:'start',all:true});
 assert.equal(started.queued,4);assert.equal(started.localFirst,true);
 const done=await f.finish();
 assert.equal(done.mode,'local');assert.equal(done.renamed,4);assert.equal(calls,0);assert.deepEqual(ids,[small.id]);
 assert.equal(f.drive.namingSource(vid.id).name,'橙子汽水_视频_VID-3568.mov');
 assert.equal(f.drive.namingSource(still.id).name,'橙子汽水_图片_IMG-20261221-091745.jpg');
 assert.match(f.drive.namingSource(large.id).name,/分镜脚本_V3\.pdf$/);
 assert.equal(f.drive.namingSource(small.id).name,'橙子汽水_分镜脚本.txt');
 f.send({action:'settings',enabled:true});f.restart();
 const auto=f.put('另一个文件.txt');
 await settle(()=>f.drive.namingSource(auto.id).autoNamed);
 assert.equal(calls,0);
});
test('仅内部的普通上传可按元数据整理，不读取、外传或解除内部权限，敏感和被采用的资料保持原状',async t=>{
 let calls=0,reads=0;
 const f=setup(t,{ask:async()=>{calls++;throw Error('unexpected model call')}});
 const doc=f.put('未命名.txt','不得写入任务的内部内容',{private:true});
 const locked=f.put('费用合同.txt','财务',{private:true});
 const adopted=f.put('从前的图.txt','图',{private:true});
 f.queue.onAnalyzed(actor.id,{kind:'invoice',id:adopted.id,source:'豆包',tags:['发票','交通']});
 const linked=f.put('外出材料.txt','附件',{private:true});
 f.db.prepare('INSERT INTO ledger_records VALUES(?,?,?,?,?)').run(OWNER,'linked','entry',JSON.stringify({attachments:[{id:linked.id}]}),new Date().toISOString());
 const input={action:'start',all:true,includePrivate:true};
 assert.throws(()=>f.send({...input,mode:'ai'}),{status:400});
 assert.throws(()=>f.send({...input,includePrivate:'true'}),{status:400});
 assert.throws(()=>f.send(input,staff),{status:403});
 const old=f.send({action:'start',mode:'ai',all:true});
 assert.equal(old.queued,0);assert.equal(old.excluded.internal,1);assert.equal(old.excluded.protected,3);
 assert.match(old.message,/仅内部/);assert.equal(f.drive.namingSource(doc.id),null);
 const internal=f.drive.namingSource(doc.id,true);
 assert.equal(internal.allowContent,false);
 assert.throws(()=>f.drive.readForNaming(doc.id,internal.revision),{status:409});
 f.drive.readForNaming=()=>{reads++;throw Error('unexpected read')};
 const started=f.send(input);assert.equal(started.queued,1);
 const done=await f.finish();assert.equal(done.renamed,1);
 assert.equal(calls,0);assert.equal(reads,0);
 assert.doesNotMatch(JSON.stringify(done),/不得写入任务/);
 const after=f.drive.namingSource(doc.id,true);
 assert.equal(after.originalName,doc.name);assert.equal(after.name,'橙子汽水_文本.txt');assert.equal(after.private,true);
 for(const file of [locked,adopted,linked])assert.equal(f.drive.namingSource(file.id,true),null);
});
test('准确区分空范围、正在处理、已命名、手工名称、业务原件和原件缺失；可重整自动命名而不覆盖手工名称',async t=>{
 const f=setup(t);
 const empty=f.send({action:'start',folderId:'unrelated'});
 assert.equal(empty.queued,0);assert.match(empty.message,/切换/);
 const a=f.put('IMG_5432.jpg',Buffer.from([255,216,255]));
 const manual=f.put('我的名字.txt');
 const missing=f.put('找不到的.txt');
 fs.unlinkSync(f.drive.filePath(missing.id));
 f.db.prepare('INSERT INTO drive_names VALUES(?,?,?,?,?)').run(manual.id,'原名.txt','manual','',randomUUID());
 f.db.prepare('INSERT INTO ledger_uploads(id,owner,name,mime,size,object_key,at) VALUES(?,?,?,?,?,?,?)').run(randomUUID(),OWNER,'原件.txt','text/plain',5,'legacy',new Date().toISOString());
 const active=f.send({action:'start',all:true});
 assert.equal(active.queued,1);assert.equal(active.excluded.unavailable,1);
 assert.equal(active.excluded.legacy,1);assert.equal(active.excluded.manual,1);
 const pending=f.send({action:'start',all:true});
 assert.equal(pending.excluded.pending,1);assert.match(pending.message,/正在整理/);
 await f.finish();
 const next=f.send({action:'start',all:true});
 assert.equal(next.queued,0);assert.equal(next.excluded.auto,1);assert.match(next.message,/重新整理已自动命名/);
 f.db.prepare('UPDATE ledger_records SET data=? WHERE kind=?').run(JSON.stringify({name:'新项目'}),'project');
 const again=f.send({action:'start',all:true,includeAuto:true});
 assert.equal(again.queued,1);await f.finish();
 assert.match(f.drive.namingSource(a.id).name,/新项目_图片_IMG-5432/);
 assert.equal(f.drive.namingSource(manual.id).name,manual.name);
 assert.equal(f.drive.namingSource(a.id).originalName,a.name);
});
test('仅内部资料入队后被业务引用时，写入前重查并停止命名',async t=>{
 const f=setup(t);
 const doc=f.put('草地.txt','不要外发',{private:true});
 assert.equal(f.send({action:'start',all:true,includePrivate:true}).queued,1);
 f.db.prepare('INSERT INTO ledger_records VALUES(?,?,?,?,?)').run(OWNER,'book','entry',JSON.stringify({attachments:[{id:doc.id}]}),new Date().toISOString());
 const job=await f.finish();assert.equal(job.skipped,1);assert.equal(job.renamed,0);
 assert.equal(f.db.prepare('SELECT name FROM drive_files WHERE id=?').get(doc.id).name,doc.name);
});
