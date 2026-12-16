import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import {randomUUID} from 'node:crypto';
import {LocalStore,OWNER} from '../desktop/store.mjs';
import {createDrive} from '../cloud/drive.mjs';

test('项目资料包 · 空文件夹、跨项目复用和 AI 白名单',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'baice-pm-'));
 let store=new LocalStore(root),drive=createDrive({store,root});
 const server=http.createServer((req,res)=>{
  const actor={source:'local',id:'demo',roles:req.headers.authorization==='admin'?['admin']:['other']};
  drive.handle({req,res,actor,path:new URL(req.url,'http://localhost').pathname});
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));store.close()});
 const url='http://127.0.0.1:'+server.address().port+'/api/drive/';
 async function call(route,body,status=200,auth='admin'){
  const file=Buffer.isBuffer(body);
  const res=await fetch(url+route,{headers:{authorization:auth,'content-type':file?'application/octet-stream':'application/json'},...(body?{method:'POST',body:file?body:JSON.stringify(body)}:{})});
  const j=await res.json();assert.equal(res.status,status,j.error||route);return j
 }
 const save=(id,name)=>store.sqlite.prepare('INSERT OR REPLACE INTO ledger_records VALUES(?,?,?,?,?)').run(OWNER,id,'project',JSON.stringify({id,kind:'project',name,contract:831267}),new Date().toISOString());
 save('a','新产品 TVC');save('b','新产品 TVC');
 const from=async(name,pid='',extra={},status=200)=>call('upload?'+new URLSearchParams({name,projectId:pid,...extra}),Buffer.from('客户提出两条短片。'),status);
 const edit=(action,ids,fields={},status=200)=>call('materials',{projectId:'a',revision:drive.projectMaterials('a').revision,action,ids,...fields},status);
 const folder=await call('folder',{name:'原始资料'});
 const brief=await from('创意 Brief.txt','',{folderId:folder.id,private:'1'});
 const shot=await from('现场记录.txt','b',{material:'1',stage:'中期'});
 const budget=await from('成本清单.txt','a',{material:'1'});
 const extra=await from('品牌标志.txt','a');
 await t.test('旧、新、同名及更名项目的文件夹按原编号独立存在',async()=>{
  const before=await call('state');
  assert.equal(before.projectFolders.length,2);
  assert.deepEqual(before.stages,['需求','前期','中期','后期','交付','商务','其他']);
  assert.equal(JSON.stringify(before).includes('831267'),false);
  assert.equal(before.links.length,2);
  save('a','新产品 15 秒版');save('c','已承接的广告片');
  const after=await call('state');
  assert.equal(after.projectFolders.find(f=>f.id==='a').name,'新产品 15 秒版');
  assert.equal(after.projectFolders.length,3);
  assert.deepEqual((await call('project?projectId=c')).files,[]);
  assert.deepEqual((await call('project?projectId=a')).files.map(f=>f.id),[budget.id]);
  await call('project?projectId=b',undefined,403,'staff');
  await call('project?projectId=missing',undefined,404);
  await from('错误分类.txt','a',{material:'1',stage:'wrong'},400);
 });
 await t.test('全选为快照，多处复用不移动原件，阶段标签独立且版本冲突不覆盖',async()=>{
  const revision=drive.projectMaterials('a').revision;
  const result=await edit('add',[brief.id,shot.id,brief.id],{tags:['定稿','客户']});
  assert.equal(result.count,2);
  await edit('edit',[brief.id],{stage:'前期',tags:['脚本'],revision},409);
  await edit('label',[brief.id,shot.id],{stage:'前期',tags:['第1稿']});
  const file=drive.projectMaterials('a').files.find(f=>f.id===brief.id);
  assert.deepEqual(file.tags,['定稿','客户','第1稿']);assert.equal(file.source.folder,'原始资料');assert.equal(file.stage,'前期');
  assert.equal(drive.projectMaterials('b').files[0].stage,'中期');
  assert.equal(file.ai,false);assert.ok(file.private);assert.equal(file.folderId,folder.id);
  await call('share',{id:brief.id,days:1},404);
  await edit('add',[extra.id,randomUUID()],{},404);
  assert.ok(!drive.projectMaterials('a').files.some(f=>f.id===extra.id));
  await edit('edit',[brief.id],{stage:'交付',tags:['A'.repeat(32)]},400);
  await edit('edit',[brief.id],{stage:'需求',tags:['脚本']});
  assert.equal(drive.projectMaterials('a').files.find(f=>f.id===brief.id).stage,'需求')
 });
 await t.test('仅逐项允许后能读取，商务及凭证受保护，单个不合格则整批不写入',async()=>{
  assert.throws(()=>drive.readProjectMaterial('a',brief.id),{status:403});
  await edit('ai',[brief.id,budget.id],{ai:true},403);
  assert.throws(()=>drive.readProjectMaterial('a',brief.id),{status:403});
  await edit('ai',[brief.id],{ai:true});
  assert.match(drive.readProjectMaterial('a',brief.id).bytes.toString(),/两条/);
  assert.throws(()=>drive.readProjectMaterial('b',brief.id),{status:403});
  await call('move',{id:budget.id,name:'普通.txt'});
  await edit('label',[budget.id],{stage:'其他'});await edit('ai',[budget.id],{ai:true},403);
  const voucher=await call('adopt',{id:extra.id});await edit('add',[voucher.id]);await edit('ai',[voucher.id],{ai:true},403);
  await edit('ai',[shot.id],{ai:true});
  await edit('edit',[shot.id],{stage:'商务',tags:[]});
  assert.throws(()=>drive.readProjectMaterial('a',shot.id),{status:403});
 });
 await t.test('重启、改名、撤选、回收与恢复均保留来源记录，恢复不自动授权',async()=>{
  store.close();store=new LocalStore(root);drive=createDrive({store,root});
  assert.equal(drive.readProjectMaterial('a',brief.id).stage,'需求');
  await call('move',{id:brief.id,name:'客户最终版.txt',folderId:''});
  const file=drive.projectMaterials('a').files.find(f=>f.id===brief.id);
  assert.equal(file.source.name,'创意 Brief.txt');assert.equal(file.name,'客户最终版.txt');
  const blocked=await call('trash',{id:brief.id},409);
  assert.equal(blocked.references[0].kind,'project');
  await edit('remove',[brief.id]);
  await call('trash',{id:brief.id});assert.throws(()=>drive.readProjectMaterial('a',brief.id),{status:403});
  await call('restore',{id:brief.id});assert.throws(()=>drive.readProjectMaterial('a',brief.id),{status:403});
  assert.ok(!drive.projectMaterials('a').files.some(f=>f.id===brief.id));
  assert.ok(drive.readPrivate(brief.id).bytes.length);
  const events=(await call('material-events?projectId=a&fileId='+brief.id)).events;
  assert.equal(events[0].action,'移出资料包');assert.equal(events.at(-1).action,'加入资料包');
  assert.ok(events.every(e=>e.byId==='demo'));
  await call('material-events?projectId=a&fileId='+brief.id,undefined,403,'staff')
 });
 await t.test('线索材料与已立项商机关联后可供选择，默认不加入 AI 范围',async()=>{
  const db=store.sqlite;
  db.exec('CREATE TABLE IF NOT EXISTS agency_crm_leads(id TEXT,data TEXT);CREATE TABLE IF NOT EXISTS agency_crm_opportunities(project_id TEXT,data TEXT);');
  db.prepare('INSERT INTO agency_crm_leads(id,data) VALUES(?,?)').run('lead-1',JSON.stringify({materials:[{id:brief.id}]}));
  db.prepare('INSERT INTO agency_crm_opportunities(project_id,data) VALUES(?,?)').run('c',JSON.stringify({leadId:'lead-1'}));
  assert.deepEqual((await call('state')).briefs,[{projectId:'c',fileId:brief.id}]);
  assert.deepEqual(drive.projectMaterials('c').files,[]);
  assert.throws(()=>drive.readProjectMaterial('c',brief.id),{status:403})
 });
});