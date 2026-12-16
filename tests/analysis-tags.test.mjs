import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import {tagAnalysis,backfillAnalysisTags} from '../cloud/analysis-tags.mjs';
import {recognizeLead} from '../cloud/lead-intake.mjs';
import {recognizeCosts} from '../cloud/partner-projects.mjs';
import {createReceiptService} from '../cloud/receipts.mjs';
import {createProjectService} from '../cloud/project-service.mjs';
import {createDrive} from '../cloud/drive.mjs';
import {createDriveNaming} from '../cloud/drive-naming.mjs';
import {initializeStore,OWNER} from '../desktop/store.mjs';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64');
const actor={id:'current-owner',source:'local',roles:['admin'],username:'admin'};
function setup(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'business-tag-'));
 const store=initializeStore(root),db=store.sqlite;
 const drive=createDrive({store,root});
 const naming=createDriveNaming({drive,store,ask:()=>assert.fail('unexpected inference')});
 t.after(()=>{naming.shutdown();store.close();fs.rmSync(root,{recursive:true,force:true})});
 const record=r=>db.prepare('INSERT INTO ledger_records VALUES(?,?,?,?,?)').run(OWNER,r.id||randomUUID(),r.kind,JSON.stringify(r),new Date().toISOString());
 const file=()=>{
  const id=randomUUID(),key=OWNER+'/'+id;
  fs.writeFileSync(store.filePath(key),png);
  db.prepare('INSERT INTO ledger_uploads VALUES(?,?,?,?,?,?,?)').run(id,OWNER,'识别.png','image/png',png.length,key,'2026-11-03');
  return id;
 };
 const tags=id=>db.prepare('SELECT tags FROM drive_auto_tags WHERE fileId=?').all(id).flatMap(r=>JSON.parse(r.tags));
 return {store,db,drive,file,record,tags,analyzed:naming.onAnalyzed};
}

test('识别只写受控标签，跳过空结果，标签写入失败不影响业务',()=>{
 const records=[],analyzed=(a,info)=>records.push(info);
 tagAnalysis(analyzed,actor,'1','statement',{source:'CSV',lines:[{name:'假名'}],ytd:{private:135678}});
 tagAnalysis(analyzed,actor,'2','receipt',{source:'vision',documents:[{kind:'invoice',summary:'灯光器材租赁 假名 135678',invoiceType:'电子普通发票'}]});
 tagAnalysis(analyzed,actor,'3','terms',{});
 tagAnalysis(analyzed,actor,'4','contract',{model:'test'});
 tagAnalysis(analyzed,actor,'5','quote',{payload:{items:[{name:'住宿 假名 135678'}]}});
 assert.equal(records[0].source,'本地规则');
 assert.ok(records[0].tags.includes('利润表'));
 assert.equal(records[1].kind,'invoice');
 assert.deepEqual(records[1].tags,['发票','普通发票','电子票据','器材租赁']);
 assert.ok(records[2].tags.includes('付款条款'));
 assert.ok(records[3].tags.includes('合同模板'));
 assert.ok(records[4].tags.includes('住宿'));
 assert.doesNotMatch(JSON.stringify(records),/假名|135678/);
 assert.equal(tagAnalysis(analyzed,actor,'1','receipt',{documents:[]}),false);
 assert.equal(tagAnalysis(analyzed,actor,'1','signature',{model:''}),false);
 assert.equal(tagAnalysis(()=>{throw Error('disk')},actor,'1','contract',{}),false);
});

test('线索只标识实际进入识别的文件，截断、重复、不可读及模型失败的图片不误标',async t=>{
 const [a,b,c,d]=Array.from({length:4},()=>randomUUID());
 const map=new Map([[a,{name:'a.txt',bytes:Buffer.from('需求：春季品牌 TVC'+'文'.repeat(48005))}],[b,{name:'b.txt',bytes:Buffer.from('客户：测试\n想办晚会')}],[c,{name:'broken.xyz',bytes:Buffer.from('无法处理')}],[d,{name:'d.png',bytes:png,mime:'image/png'}]]);
 const old=process.env.ARK_API_KEY;process.env.ARK_API_KEY='test-model-local-only';
 t.after(()=>{if(old===undefined)delete process.env.ARK_API_KEY;else process.env.ARK_API_KEY=old});
 const rows=[];let requests=0;
 const common={drive:{readPrivate:id=>map.get(id)},actor,analyzed:(a,info)=>rows.push(info),allowAI:true};
 const out=await recognizeLead({...common,ids:[a,a,b,c],fetchImpl:async()=>{
  requests++;
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({title:'春日创意提案',categoryId:'tvc'})}}]})
 }});
 assert.equal(out.source,'豆包');assert.equal(requests,1);
 assert.deepEqual(rows.map(r=>r.id),[a]);
 assert.ok(rows[0].tags.includes('TVC 广告片'));
 await recognizeLead({...common,ids:[d,b],fetchImpl:async()=>{throw Error('test offline')}});
 assert.deepEqual(rows.map(r=>r.id),[a,b]);assert.equal(rows[1].source,'本地规则');
});

test('制作成本只为成功识别的报价文件打标签',async()=>{
 const rows=[],analyzed=(a,info)=>rows.push(info);
 const drive={readPrivate:id=>({name:'成本.txt',bytes:Buffer.from(id==='ok'?'灯光器材租赁,清风公司,1000':'无费用')})};
 await recognizeCosts(drive,{fileId:'ok',ai:false},undefined,{actor,analyzed});
 await assert.rejects(recognizeCosts(drive,{fileId:'bad',ai:false},undefined,{actor,analyzed}));
 assert.equal(rows.length,1);
 assert.equal(rows[0].source,'本地规则');assert.equal(rows[0].kind,'cost');
 assert.deepEqual(rows[0].tags,['制作成本','费用明细','器材租赁']);
});

test('后台票据、缓存副本和报销识别在各自云盘附件上持久化，不额外调用豆包',async t=>{
 const {store,tags,file,analyzed}=setup(t);
 const first=file(),copy=file(),voucher=file();let calls=0;
 const recognize=async()=>{
  calls++;
  return {model:'test-model',result:{documents:[{kind:'invoice',invoiceType:'电子发票',invoiceNumber:'00001234567890123456',issueDate:'2026-11-02',currency:'CNY',totalAmount:1060,netAmount:1000,taxAmount:60,taxRate:6,seller:{name:'测试器材公司'},buyer:{name:'测试影像公司'},summary:'灯光器材租赁',confidence:{summary:.98}}]}}
 };
 const bridge={status:async()=>({configured:true,connection_id:'current'}),recognize,recognizeAsWorker:recognize};
 const svc=createReceiptService({store,bridge,analyzed});
 const run=(fileId,kind='entry')=>svc.recognize({fileId,kind},{actor:actor.id});
 await run(first);assert.equal((await run(copy)).cached,true);
 assert.equal(calls,1);assert.ok(tags(first).includes('发票'));assert.deepEqual(tags(first),tags(copy));
 await run(voucher,'reimbursement');assert.equal(calls,2);assert.ok(tags(voucher).some(t=>t.includes('报销')));
 assert.doesNotMatch(JSON.stringify(tags(first)),/公司|00001|1060/);
});

test('同步识别和项目资料后台任务均写入对应附件，未出现识别的其他文件不受影响',async t=>{
 const {store,tags,file,record,analyzed,db}=setup(t);
 const first=file(),second=file(),other=file();
 record({kind:'project',id:'p',code:'P001',name:'测试项目',contract:168000,budget:90000,rate:6,status:'制作中'});
 const provider={status:async()=>({configured:true,required_provider:'doubao',connection_id:'existing-connection'}),
  recognize:async()=>({result:{title:'制作排期',tasks:[{title:'拍摄',phase:'shoot',startDate:'2026-11-27',endDate:'2026-12-04',source:'第1页'}]},model:'doubao-test-only',provider:'doubao',source:'xiaobai'})};
 const service=createProjectService({store,analyzed,provider,saveOps:()=>{},render:async()=>({text:'测试排期',images:[]})});
 const input={projectId:'p',fileId:first,documentType:'timeline'};
 try{
  await service.recognize(input,{actor:actor.id});
  assert.ok(tags(first).some(t=>t.includes('排期')));
  service.startJob({...input,fileId:second},actor.id);
  for(let i=0;i<100&&['running','queued'].includes(service.listJobs('p',actor.id)[0].state);i++)await wait(10);
  assert.equal(service.listJobs('p',actor.id)[0].state,'ready');
  assert.deepEqual(tags(first),tags(second));assert.deepEqual(tags(other),[]);
  db.prepare('DELETE FROM drive_auto_tags WHERE fileId=?').run(second);
  assert.equal(backfillAnalysisTags(store,analyzed,actor),1);
  assert.deepEqual(tags(second),tags(first));
 }finally{service.stopJobs()}
});

test('历史识别按主管理员首次访问一次补齐，保留已有标签及清空决定，跳过过期、失败、脱离的文件',t=>{
 const {db,store,record,file,tags,analyzed}=setup(t);
 const [p,e,h,f,c,x,m,d]=Array.from({length:8},file);
 record({kind:'projectDocument',documentType:'quote',model:'test-model',attachments:[{id:p}],payload:{items:[{name:'器材租赁'}]}});
 record({kind:'entry',attachments:[{id:e},{id:h}],receiptRecognitions:[{fileId:e,model:'pdf-text',appliedFields:['invoice']},{fileId:f,model:'test-model'},{fileId:h,model:'test-model'}]});
 record({kind:'contractTemplate',fileId:c,attachments:[{id:c}],recognition:'test-model'});
 record({kind:'contractTemplate',fileId:x,attachments:[{id:x}],recognition:'虚构测试资料，不用于商业合同'});
 record({kind:'contractTemplate',fileId:m,attachments:[{id:m}],recognition:'test-model'});
 analyzed(actor,{id:m,kind:'lead',tags:['客户需求'],source:'豆包'});
 const prior=tags(m);
 const tasks={handle:(who,input)=>{
  assert.equal(who.id,actor.id);
  if(input.action==='list')return {tasks:[{kind:'receipt',id:'draft',status:'done'},{kind:'receipt',id:'failed',status:'failed'}]};
  assert.equal(input.id,'draft');
  return {input:{fileId:d},result:{ok:true,model:'test',fileId:d,documents:[{kind:'invoice'}]}};
 }};
 assert.equal(backfillAnalysisTags(store,analyzed,{...actor,username:'other'},tasks),0);
 assert.equal(backfillAnalysisTags(store,analyzed,actor,tasks),5);
 assert.ok(tags(p).some(t=>t.includes('报价')));assert.ok(tags(e).includes('发票'));assert.ok(tags(h).some(t=>t.includes('票据')));
 assert.ok(tags(c).some(t=>t.includes('合同')));assert.ok(tags(d).includes('发票'));
 assert.deepEqual(tags(f),[]);assert.deepEqual(tags(x),[]);assert.deepEqual(tags(m),prior);
 db.prepare('DELETE FROM drive_auto_tags WHERE fileId=?').run(e);
 assert.equal(backfillAnalysisTags(store,analyzed,actor,tasks),0);assert.deepEqual(tags(e),[]);
});