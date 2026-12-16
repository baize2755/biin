import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {OWNER} from '../desktop/store.mjs';
import {driveReferences} from '../cloud/drive-refs.mjs';

function dbFor(t){
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE ledger_records(owner,id,kind,data,updated,PRIMARY KEY(owner,id));');
 t.after(()=>db.close());
 return db;
}
function add(db,kind,id,data,owner=OWNER){
 db.prepare('INSERT INTO ledger_records VALUES(?,?,?,?,?)').run(owner,id,kind,JSON.stringify(data),'2026-12-16');
}
test('仅当前项目资料包、线索和未过期的分享有引用，忽略文件夹和历史事件',t=>{
 const db=dbFor(t);
 add(db,'project','p1',{name:'宣传片',code:'P001',contract:3156728});
 add(db,'project','p2',{name:'短视频',code:'P002'});
 db.exec("CREATE TABLE drive_files(id,projectId);INSERT INTO drive_files VALUES('loose','p1');"+
 "CREATE TABLE drive_project_materials(fileId,projectId,stage);INSERT INTO drive_project_materials VALUES('art','p1','前期'),('art','p2','需求'),('loose','deleted-project','商务');"+
 "CREATE TABLE drive_material_events(fileId,projectId,action);INSERT INTO drive_material_events VALUES('loose','p2','移出资料包');"+
 "CREATE TABLE agency_crm_leads(id,data);CREATE TABLE drive_shares(id,fileId,at,expiresAt,revoked,digest);"+
 "INSERT INTO drive_shares VALUES('s1','art','2026-12-01','2027-01-01','','redacted'),('s2','loose','2026-12-01','2027-01-01','2026-12-08','redacted'),"+
 "('s3','loose','2026-12-01','2026-12-10','','redacted'),('s4','art','2026-12-01','2026-12-28','','redacted');"+
 "CREATE TABLE drive_order_shares(shareId,recipient,title);INSERT INTO drive_order_shares VALUES('s4','663322','摄影委托')");
 db.prepare('INSERT INTO agency_crm_leads VALUES(?,?)').run('l',JSON.stringify({title:'春季广告',company:'青柠',notes:'redacted',status:'converted',materials:[{id:'art'}]}));
 const found=driveReferences({db,now:'2026-12-16'}),refs=found.get('art');
 assert.equal(found.size,1);
 assert.deepEqual(refs.map(r=>r.kind).sort(),['lead','order','project','project','share']);
 assert.match(refs.find(r=>r.kind==='lead').detail,/转商机/);
 assert.match(refs.find(r=>r.kind==='order').detail,/663322/);
 assert.match(refs.find(r=>r.id==='p1').title,/P001.*宣传片/);
 assert.doesNotMatch(JSON.stringify(refs),/3156728|redacted/);
 db.exec("DELETE FROM drive_project_materials; UPDATE drive_shares SET revoked='2026-12-17'; DELETE FROM agency_crm_leads");
 assert.equal(driveReferences({db,now:'2026-12-18'}).size,0);
});
test('网站草稿与发布清单分别计入，旧版本撤下后放行。隐藏模块、公司标识及预览逐项可查',t=>{
 const db=dbFor(t);
 db.exec("CREATE TABLE agency_brand(id,logo);INSERT INTO agency_brand VALUES(1,'x');CREATE TABLE agency_website(id,draft,manifest,published_at,token)");
 db.prepare('INSERT INTO agency_website VALUES(1,?,?,?,?)').run(JSON.stringify({
  name:'青柠工作室',logoId:'x',heroId:'cover',avatarId:'avatar',showreelId:'film',blocks:[{fileId:'ppt',pdfId:'pdf',type:'deck',title:'业务介绍',hidden:true}],
  portfolio:[{title:'纸舟短片',fileId:'film'}],solutions:[{name:'活动跟拍',fileId:'photo'}]
 }),JSON.stringify([{id:'prev',key:'DO-NOT-SHARE'},{id:'x',key:'DO-NOT-SHARE'}]),'2026-12-16','DO-NOT-SHARE');
 const all=driveReferences({db});
 assert.equal(all.size,8);assert.equal(all.get('film').length,2);
 assert.deepEqual(all.get('x').map(v=>v.kind).sort(),['brand','published','website']);
 assert.match(all.get('pdf')[0].detail,/已隐藏.*PDF/);
 assert.doesNotMatch(JSON.stringify([...all]),/DO-NOT-SHARE/);
 db.exec('UPDATE agency_website SET token=NULL');
 assert(!driveReferences({db}).has('prev'));
 db.exec("UPDATE agency_website SET draft='bad json'");
 assert.throws(()=>driveReferences({db}),{status:409});
});
test('业务副本关联回真实来源，保留合同版本、报销明细和账务凭证，不按同名、备注和历史识别推断',t=>{
 const db=dbFor(t);
 db.exec("CREATE TABLE drive_adoptions(fileId,uploadId PRIMARY KEY);INSERT INTO drive_adoptions VALUES('source','copy'),('empty','other-copy')");
 add(db,'project','p',{name:'品牌广告',code:'P005'});
 add(db,'contract','c',{name:'拍摄合同',code:'HT-2026',projectId:'p'});
 add(db,'contractEvent','e',{contractId:'c',eventType:'signed',attachments:[{id:'copy',name:'发票.pdf'}]});
 add(db,'contractTemplate','m',{fileId:'copy',name:'标准模板',attachments:[{id:'copy'}]});
 add(db,'entry','j',{doc:'YW-002',attachments:[{id:'copy'}],memo:'other-copy',receiptRecognitions:[{fileId:'other-copy'}]});
 add(db,'projectReimbursement','b',{projectId:'p',code:'BX-01',lines:[{attachments:[{id:'copy'},{id:'copy'}]}]});
 add(db,'entry','j2',{doc:'别家业务',attachments:[{id:'other-copy'}]},'another-owner');
 const refs=driveReferences({db});
 assert.equal(refs.size,2);
 assert.deepEqual(refs.get('source').map(v=>v.kind).sort(),['contract','contract','entry','reimbursement']);
 assert(refs.get('source').every(v=>v.detail.includes('业务副本')));
 assert.match(refs.get('source').find(v=>v.id==='e').title,/HT-2026.*拍摄合同/);
 assert.equal(driveReferences({db,ids:['source']}).get('source').length,4);
 assert(!driveReferences({db,ids:['source']}).has('copy'));
 db.exec("DELETE FROM ledger_records WHERE kind<>'project'");
 assert.equal(driveReferences({db}).size,0);
});
test('项目识别和应用任务分别关联，原始链接及回包不能进入列表',t=>{
 const db=dbFor(t);
 add(db,'project','p',{name:'广告',code:'P001'});
 db.exec("CREATE TABLE project_recognition_jobs(id,project_id,file_id,type,state);INSERT INTO project_recognition_jobs VALUES('task','p','old','timeline','saved'),('task2','p','next','quote','ready')");
 const extra=()=>[{fileId:'next',id:'job',title:'拍摄方案',kind:'assistant',detail:'组队草稿',payload:'DO-NOT-SHARE'}];
 const refs=driveReferences({db,extra});
 assert.equal(refs.size,1);assert.equal(refs.get('next').length,2);
 assert.doesNotMatch(JSON.stringify([...refs]),/DO-NOT-SHARE/);
});
