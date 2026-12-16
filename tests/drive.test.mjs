import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import {randomBytes} from 'node:crypto';
import {LocalStore,OWNER} from '../desktop/store.mjs';
import {writeZip} from '../desktop/archive.mjs';
import {createDrive} from '../cloud/drive.mjs';

test('工作台云盘 · SQLite 与 HTTP 真实读写', async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'drive-check-'));
 const oldPort=process.env.LEDGER_PORT,oldOrigin=process.env.BAICE_PUBLIC_ORIGIN;
 delete process.env.BAICE_PUBLIC_ORIGIN;
 let store=new LocalStore(root),drive=createDrive({store,root});
 const server=http.createServer((req,res)=>{
  const route=new URL(req.url,'http://localhost').pathname.slice('/ledger'.length);
  const actor=req.headers.authorization==='admin'?{source:'local',roles:['admin']}:{source:'local',roles:['staff']};
  if(route.startsWith('/web/')){
   try{return drive.serve(req,res,route.slice(5))}catch(e){res.writeHead(e.status);return res.end()}
  }
  return drive.handle({req,res,path:route,actor});
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 process.env.LEDGER_PORT=String(server.address().port);
 const base='http://127.0.0.1:'+process.env.LEDGER_PORT;
 const auth={Authorization:'admin'};
 const request=(route,opt={})=>fetch(base+'/ledger/api/drive/'+route,{headers:auth,...opt});
 const get=async route=>{const response=await request(route);assert.equal(response.status,200);return response.json()};
 const post=async(route,obj,status=200)=>{
  const response=await request(route,{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify(obj)});
  const data=await response.json();assert.equal(response.status,status,data.error);return data;
 };
 const upload=async(name,bytes,options={},status=200)=>{
  const response=await request('upload?'+new URLSearchParams({name,...options}),{method:'POST',headers:{...auth,'Content-Type':'application/octet-stream'},body:bytes});
  const data=await response.json();assert.equal(response.status,status,data.error);return data;
 };
 t.after(async()=>{
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));store.close();fs.rmSync(root,{force:true,recursive:true});
  for(const [key,value] of [['LEDGER_PORT',oldPort],['BAICE_PUBLIC_ORIGIN',oldOrigin]])if(value===undefined)delete process.env[key];else process.env[key]=value;
 });
 const projectId='prj-1';
 const record=(id,kind,data)=>store.sqlite.prepare('INSERT INTO ledger_records VALUES(?,?,?,?,?)').run(OWNER,id,kind,JSON.stringify(data),new Date().toISOString());
 record(projectId,'project',{name:'宣传片',contract:123456});
 const folder=await post('folder',{name:'品牌物料'});
 const bytes=Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypisom'),randomBytes(1024*1024+10)]);
 const file=await upload('作品.MP4',bytes,{projectId,folderId:folder.id});
 await t.test('分块写盘、重启持久化、管理权限、范围与门户匿名名称',async()=>{
  store.close();store=new LocalStore(root);drive=createDrive({store,root});
  assert.deepEqual(fs.readFileSync(drive.filePath(file.id)),bytes);
  const state=await get('state');assert.equal(state.files[0].projectId,projectId);
  assert.equal(state.files[0].folderId,folder.id);assert.equal(JSON.stringify(state).includes('123456'),false);
  assert.equal((await request('state',{headers:{}})).status,403);
  assert.equal((await fetch(base+file.url)).status,403);
  assert.equal((await fetch(base+file.url,{headers:auth,method:'HEAD'})).headers.get('Content-Length'),String(bytes.length));
  const media=await fetch(base+'/ledger/web/'+file.id,{headers:{Range:'bytes=1-4'}});
  assert.equal(media.status,206);assert.match(media.headers.get('Content-Disposition'),/media\.mp4/);
  assert.deepEqual(Buffer.from(await media.arrayBuffer()),bytes.subarray(1,5));
  assert.equal((await fetch(base+file.url,{headers:{...auth,Range:'bytes=43210987654-'}})).status,416);
  assert.throws(()=>drive.readPrivate(file.id),{status:404});
 });
 await t.test('失效链接、跨文件校验及撤销只影响对应分享',async()=>{
  const id=file.id,s=await post('share',{id,days:7}),r=await post('share',{id,days:1});
  assert.equal(s.local,true);assert.match(s.url,/\/ledger\/share\/d\/[A-Za-z0-9_-]{43}$/);
  assert.equal(drive.isSharedFile(id,s.url),true);assert.equal(drive.isSharedFile('other',s.url),false);
  assert.equal((await fetch(s.url,{headers:{Range:'bytes=-10'}})).status,206);
  assert.ok(!JSON.stringify(await get('state')).includes(s.token));
  assert.ok(!JSON.stringify(store.sqlite.prepare('SELECT * FROM drive_shares').all()).includes(s.token));
  await post('revoke',{id:s.id});
  assert.equal((await fetch(s.url)).status,404);assert.equal(drive.isSharedFile(id,s.url),false);
  assert.equal((await fetch(r.url,{method:'HEAD'})).status,200);
  store.sqlite.prepare('UPDATE drive_shares SET expiresAt=? WHERE id=?').run('2001-01-01T00:00:00Z',r.id);
  assert.equal((await fetch(r.url)).status,404);
  await post('share',{id,days:366},400);
 });
 await t.test('外网地址来自配置，删除和恢复不恢复授权',async()=>{
  process.env.BAICE_PUBLIC_ORIGIN='https://work.example.org';
  const id=file.id,link=await post('share',{id,days:30});
  assert.equal(link.local,false);assert.equal(new URL(link.url).origin,'https://work.example.org');
  delete process.env.BAICE_PUBLIC_ORIGIN;
  await post('move',{id,name:'新名称.mp4',folderId:''});
  const blocker=await post('trash',{id},409);
  assert.equal(blocker.references[0].kind,'share');
  await post('revoke',{id:link.id});
  await post('trash',{id});
  assert.equal((await fetch(base+file.url,{headers:auth})).status,404);
  await post('restore',{id});
  assert.equal((await fetch(base+file.url,{headers:auth,method:'HEAD'})).status,200);
  assert.throws(()=>drive.describe(id),{status:404});
  assert.equal((await fetch(base+new URL(link.url).pathname)).status,404);
  await post('share',{id,days:3},404);
  assert.equal(drive.readPrivate(id).name,'新名称.mp4');
 });
 await t.test('报表、合同、既有业务附件及改名为敏感文件的保护',async()=>{
  const bytes=Buffer.from('日期,金额\n2026-01-01,1');
  const opening=drive.put({name:'期初.csv',bytes,private:true});
  assert.deepEqual(drive.readPrivate(opening.id).bytes,bytes);
  const contract=await upload('合同.pdf','%PDF-1.7\n');
  assert.equal(contract.private,true);
  const normal=await upload('策划.csv',bytes);
  const link=await post('share',{id:normal.id,days:1});
  await post('move',{id:normal.id,name:'财务报表.csv'});
  await post('move',{id:normal.id,name:'修改名称.csv'});
  assert.equal((await fetch(link.url)).status,404);
  const attachment=await post('adopt',{id:contract.id});
  assert.notEqual(attachment.id,contract.id);
  assert.equal((await post('adopt',{id:attachment.id})).id,attachment.id);
  record('r1','entry',{projectId,attachments:[attachment]});
  const item=(await get('state')).files.find(x=>x.id===attachment.id);
  assert.ok(item.legacy&&item.private);assert.equal(item.projectId,projectId);
  for(const f of [opening,normal,contract,item]){
   await post('share',{id:f.id,days:1},404);
   assert.throws(()=>drive.filePath(f.id),{status:404});
  }
  await post('trash',{id:item.id},404);
  assert.equal((await get('text/'+normal.id)).text,bytes.toString());
 });
 await t.test('DOCX 中文预览、拒绝扩展名伪装和无效目录',async()=>{
  const p=path.join(root,'story.docx');
  writeZip(p,[{name:'[Content_Types].xml',bytes:Buffer.from('<Types/>')},{name:'word/document.xml',bytes:Buffer.from('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>分镜计划</w:t></w:r></w:p></w:body></w:document>')}]);
  const f=await upload('分镜.docx',fs.readFileSync(p));
  assert.match((await get('text/'+f.id)).text,/分镜计划/);
  await upload('../x.txt','text',{},400);await upload('x.png','text',{},400);
  await upload('a.txt','a',{projectId:'missing'},400);await upload('a.txt','a',{folderId:'missing'},400);
  await post('move',{id:f.id,name:'hello.pdf'},400);
  await post('private',{id:f.id});assert.throws(()=>drive.filePath(f.id),{status:404});
  assert.equal(fs.readdirSync(path.join(root,'drive')).some(x=>x.endsWith('.part')),false);
 });
});
