import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {leadMatches,followSuggestion} from '../cloud/lead-guidance.mjs';
import {driveReferences} from '../cloud/drive-refs.mjs';
import {writeZip} from '../desktop/archive.mjs';
import {legacyWordText} from '../cloud/lead-word.mjs';
import {handleLeadIntake,localLead,material,recognizeLead} from '../cloud/lead-intake.mjs';
import {createAgencyCRM} from '../cloud/agency-crm.mjs';
import {createDrive} from '../cloud/drive.mjs';
import {initializeStore, OWNER} from '../desktop/store.mjs';
import {requireLocalCommand} from '../cloud/agency-authority.mjs';

const brief='客户：澄野饮品\n联系人：小顾\n需求：春季品牌 TVC，30 秒主片和 15 秒竖版\n预算：12 万元\n档期：3 月 16 日拍摄';
const admin={source:'local',roles:['admin'],id:'owner',permissions:['sales.read','sales.write','project.read','project.write','sales.approve','accounts.manage','settings.manage','finance.read','procurement.approve']};
const sales={...admin,id:'staff',roles:['seller'],permissions:['sales.read','sales.write','sales.approve']};
function setup(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'crm-intake-'));
 const store=initializeStore(dir);
 t.after(()=>{store.close();fs.rmSync(dir,{recursive:true,force:true})});
 const saveOps=async ops=>{for(const {record} of ops)store.sqlite.prepare('INSERT INTO ledger_records VALUES(?,?,?,?,?)').run(OWNER,record.id,record.kind,JSON.stringify(record),new Date().toISOString())};
 const drive=createDrive({store,root:dir}),crm=createAgencyCRM({store,saveOps,drive});
 const read=(who=admin)=>crm.read(who),command=(body,who=admin)=>crm.command(who,{revision:read(who).revision,...body});
 return {store,drive,crm,read,command}
}
test('客户材料仅生成草稿，范围报价不转为精确预算，AI 三维和晚会类型可识别',()=>{
 const {draft}=localLead(brief);
 assert.equal(draft.expectedCents,12000000);
 assert.equal(draft.company,'澄野饮品');assert.equal(draft.person,'小顾');assert.equal(draft.categoryId,'tvc');
 assert.equal(localLead('需求：AI 结合 Blender 三维动画\n预算：1-2 万').draft.categoryId,'ai_3d');
 assert.equal(localLead('需求：品牌跨年晚会\n预算：1万到2万元').draft.categoryId,'gala');
 for(const t of ['预算：1万到2万','预算：12-14万','预算1万左右','预算上限 20 万','预算：约 3000 元','预算 2 万港币','预算 55,5 万','预算 8 万\n预算 9 万'])assert.equal(localLead(t).draft.expectedCents,null,t);
});
test('云盘仅内部、未授权不调用模型，授权后只使用所选材料并剔除模型额外字段',async t=>{
 const {drive,store,read}=setup(t);
 const item=drive.put({name:'测试材料.txt',bytes:Buffer.from(brief),private:true});
 const normal=drive.put({name:'其他内容.txt',bytes:Buffer.from('OTHER MATERIAL'),private:false});
 await assert.rejects(recognizeLead({drive,ids:[normal.id]}),e=>e.status===404);
 let calls=0;
 const fetchImpl=async(url,options)=>{
   calls++;
   assert.equal(new URL(url).hostname,'ark.cn-beijing.volces.com');
   assert.ok(options.body.includes('澄野饮品'));assert.ok(!options.body.includes('OTHER MATERIAL'));
   return Response.json({choices:[{message:{content:JSON.stringify({title:'春日创意提案',categoryId:'tvc',company:'澄野饮品',budgetYuan:2222,untrusted:'bad',id:'lead2'})},finish_reason:'stop'}]});
 };
 const saved=[process.env.ARK_API_KEY,process.env.BAICE_LEAD_ARK_MODEL];
 process.env.ARK_API_KEY='stub-agent-key';process.env.BAICE_LEAD_ARK_MODEL='mock-vision';
 t.after(()=>['ARK_API_KEY','BAICE_LEAD_ARK_MODEL'].forEach((k,i)=>{if(saved[i]===undefined)delete process.env[k];else process.env[k]=saved[i]}));
 const opt={drive,ids:[item.id],fetchImpl};
 const local=await recognizeLead(opt);assert.equal(local.draft.categoryId,'tvc');assert.equal(calls,0);
 const result=await recognizeLead({...opt,allowAI:true});assert.equal(calls,1);assert.equal(result.source,'豆包');
 assert.equal(result.draft.title,'春日创意提案');assert.equal(result.draft.untrusted,undefined);assert.equal(result.draft.expectedCents,null);
 const fallback=await recognizeLead({...opt,allowAI:true,fetchImpl:()=>{throw Error('sensitive')}});
 assert.equal(fallback.source,'本地');assert.ok(!JSON.stringify(fallback).includes('sensitive'));
 assert.equal(store.snapshot().records.length,0);assert.equal(read().leads.length,0);
});
test('截图需要单独授权，模拟视觉识别在授权后提取内容，不会发送文件名和密钥到材料正文',async t=>{
 const {drive}=setup(t);
 const image=drive.put({name:'仅供测试-客户ABC.png',private:true,bytes:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/w8AAwMCAO+/Z4sAAAAASUVORK5CYII=','base64')});
 const fallback=await recognizeLead({drive,ids:[image.id]});assert.equal(fallback.source,'本地');assert.match(fallback.warnings[0],/图片/);
 const old=process.env;process.env={...old,ARK_API_KEY:'fake-local-key',BAICE_LEAD_ARK_MODEL:'fake-model'};t.after(()=>{process.env=old});
 const result=await recognizeLead({drive,ids:[image.id],allowAI:true,fetchImpl:async(url,options)=>{
  assert.match(options.body,/data:image\/png;base64/);assert.ok(!options.body.includes(image.name));assert.ok(!options.body.includes('fake-local-key'));
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({title:'AI 三维制作',categoryId:'ai_3d',person:'林老师'})}}]});
 }});
 assert.equal(result.source,'豆包');assert.equal(result.draft.person,'林老师');assert.equal(result.draft.categoryId,'ai_3d');
});
test('类型从线索延续到商机和项目，材料按角色隔离，日历改期不生成虚假联系记录',async t=>{
 const {drive,command,read,store}=setup(t);
 const item=drive.put({name:'客户材料.txt',bytes:Buffer.from(brief),private:true});
 const draft=localLead(brief).draft;
 const input={...draft,action:'save_lead',materialIds:[item.id]};
 await assert.rejects(command(input,sales),e=>e.status===403);
 await assert.rejects(command({...input,categoryId:'invalid ID'}),e=>e.status===400);
 const {id}=await command(input);
 assert.equal(read().leads[0].materials[0].name,item.name);
 assert.equal(read(sales).leads[0].materials,undefined);
 requireLocalCommand(admin,'crm',{action:'set_followup'});
 const reschedule={action:'set_followup',kind:'lead',id,followUpDate:'2027-03-10'};
 await command(reschedule);assert.equal(read().leads[0].followUpDate,'2027-03-10');assert.equal(read().leads[0].history.length,0);
 await assert.rejects(command({...reschedule,revision:1}),e=>e.status===409);
 const opp=await command({action:'convert_lead',id,company:draft.company});
 assert.equal(read().opportunities[0].categoryId,'tvc');assert.equal(read().opportunities[0].brief.notes,draft.notes);
 await assert.rejects(command({...reschedule}),e=>e.status===409);
 await command({...reschedule,id:opp.id,kind:'opportunity',followUpDate:'2027-03-15'});
 assert.equal(read().opportunities[0].followUpDate,'2027-03-15');assert.deepEqual(read().activities,[]);
 const quote=await command({action:'save_quote',opportunityId:opp.id,title:'制作报价',items:[{service:'拍摄',quantity:1,unit:'天',unitPriceCents:100000}]});
 await command({action:'submit_quote',id:quote.id});await command({action:'approve_quote',id:quote.id});await command({action:'mark_won',id:opp.id});
 assert.equal(store.snapshot().records.find(r=>r.kind==='project').categoryId,'tvc');
 await assert.rejects(command({...reschedule,id:opp.id,kind:'opportunity'}),e=>e.status===409);
});

test('聊天内容提取跟进、约定日期和联系方式，匹配仅使用当前可见记录',async t=>{
 const {drive,command,read}=setup(t);
 const own={...sales,permissions:['sales.read','sales.write']};
 const other=await command({action:'save_lead',title:'春季广告设计提案',company:'澄野饮品有限公司',contact:'+86 138-0000-0001'});
 const {id}=await command({action:'save_lead',title:'春季广告设计提案跟进',company:'澄野饮品'},own);
 const text='客户：澄野饮品\n请联系顾老师 13800000001\n项目：春季广告设计提案\n阶段：已提交\n下一步：确认印刷样张\n下次跟进：2027年3月16日';
 const form=new FormData();form.set('text',text);
 const args={req:{method:'POST'},path:'/api/leads/recognize',drive,actor:admin,multipart:async()=>form,send:(_,value)=>value};
 const before=read();
 const result=await handleLeadIntake({...args,visibleCRM:read});
 assert.equal(result.draft.person,'顾老师');
 assert.equal(result.draft.contact,'13800000001');
 assert.equal(result.follow.followUpDate,'2027-03-16');
 assert.equal(result.follow.next,'确认印刷样张');
 assert.equal(result.follow.phase,'submitted');
 assert.equal(result.matches[0].id,other.id);
 assert.match(result.matches[0].reason,/联系方式相同/);
 assert.equal(result.matches[1].id,id);
 assert.equal(read().revision,before.revision);
 assert.deepEqual(leadMatches(result.draft,read(own)).map(l=>l.id),[id]);
 assert.deepEqual(leadMatches(result.draft,{leads:before.leads.map(x=>({...x,status:'archived'}))}),[]);
 assert.equal(leadMatches(result.draft,{clients:[{name:'澄野饮品',id:'c1'}]})[0].type,'client');
 await assert.rejects(handleLeadIntake({...args,visibleCRM:()=>{throw Error('已退出')}}),/已退出/);
 assert.equal(localLead('微信号是 young_studio').draft.contact,'young_studio');
 assert.equal(localLead('电话：13800000000，电话：13800000001').draft.contact,'');
 assert.deepEqual(followSuggestion({notes:'改稿'},{phase:'won',followUpDate:'2027-02-29',next:{},note:123,id:'l1'}),
  {note:'改稿',next:'',phase:'',followUpDate:''});
 assert.equal(followSuggestion({notes:'改稿'},null,'交付日期：2027-03-01').followUpDate,'');
});
test('跟进附件按次隔离，保留最初需求和旧联系人，拒绝重复与失效写入，转商机不外带文件',async t=>{
 const {store,drive,command,read}=setup(t);
 const put=(name,internal=true)=>drive.put({name,bytes:Buffer.from(brief),private:internal});
 const first=put('需求.txt'),second=put('改稿.txt'),outside=put('公开.txt',false);
 const {id}=await command({action:'save_lead',title:'测试',company:'澄野饮品',materialIds:[first.id]});
 const touch={action:'touch_lead',id,requestId:'follow_01',note:'确认印刷样张',phase:'waiting',person:'顾老师',contact:'制作部',materialIds:[second.id]};
 const revision=read().revision;
 await assert.rejects(command(touch,sales),e=>e.status===403);
 await assert.rejects(command({...touch,materialIds:[outside.id]}),e=>e.status===404);
 await command(touch);
 await assert.rejects(command({...touch,revision}),e=>e.status===409);
 await assert.rejects(command(touch),e=>e.status===409);
 await command({...touch,requestId:'follow_02',person:'王老师',contact:'设计部',materialIds:[]});
 const lead=read().leads[0];
 assert.equal(lead.history.length,2);
 assert.equal(lead.person,'顾老师');assert.equal(lead.contact,'制作部');
 assert.equal(lead.history[0].person,'王老师');
 assert.equal(lead.materials[0].id,first.id);assert.equal(lead.history[1].materials[0].id,second.id);
 assert.ok(!JSON.stringify(read(sales)).includes('改稿.txt'));
 assert.match(driveReferences({db:store.sqlite}).get(second.id)[0].detail,/跟进/);
 await command({action:'convert_lead',id,company:'澄野饮品'});
 assert.equal(read().activities.length,2);
 assert.ok(!JSON.stringify(read().activities).includes('改稿.txt'));
 assert.ok(!JSON.stringify(read(sales)).includes(second.id));
 assert.equal(read().leads[0].history[1].materials[0].id,second.id);
});

function officeDoc(t,parts){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lead-office-')),name=path.join(dir,'sample.docx');
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 writeZip(name,Object.entries(parts).map(([name,bytes])=>({name,bytes:Buffer.from(bytes)})));
 return fs.readFileSync(name);
}
test('Word 聊天材料只读正文，授权时仅使用正文引用图片，预览、建档和跟进互不替代',async t=>{
 const {drive}=setup(t);
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/w8AAwMCAO+/Z4sAAAAASUVORK5CYII=','base64');
 const para=s=>'<w:p><w:r><w:t>'+s+'</w:t></w:r></w:p>';
 const pieces={'word/document.xml':'<w:document><w:body>'+para('联系人：顾老师')+
   '<w:tbl><w:tr><w:tc>'+para('下一步：确认样张')+'</w:tc></w:tr></w:tbl>'+
   '<a:blip r:embed="picture"/><a:blip r:embed="external"/></w:body></w:document>',
   'word/header1.xml':'<w:hdr>'+para('禁止外发的页眉')+'</w:hdr>',
   'word/_rels/document.xml.rels':'<Relationships><Relationship Target="media/brief.png" Id="picture"/>'+
     '<Relationship Id="logo" Target="/word/media/logo.png"/><Relationship Id="external" TargetMode="External" Target="media/remote.png"/></Relationships>',
   'word/media/brief.png':png,'word/media/logo.png':Buffer.from('unused'),'word/media/remote.png':Buffer.from('external')};
 const bytes=officeDoc(t,pieces);
 const input={name:'不应发送的原名.docx',private:true,bytes},doc=drive.put(input);
 const ids=[doc.id];
 const local=await recognizeLead({ids,drive,fetchImpl:()=>assert.fail('本地不调用模型')});
 assert.equal(local.draft.person,'顾老师');assert.equal(local.follow.next,'确认样张');
 assert.match(local.warnings.join(''),/图片/);assert.doesNotMatch(local.draft.notes,/页眉/);
 assert.equal(local.draft.notes.split('确认样张').length,2);
 const form=new FormData();form.set('id',doc.id);
 const preview={req:{method:'POST'},path:'/api/leads/read-text',drive,actor:admin,multipart:async()=>form,send:(_,x)=>x};
 assert.equal((await handleLeadIntake(preview)).text.normalize('NFKC').trim(),local.draft.notes);
 form.set('id',drive.put({...input,name:'外部.docx',private:false}).id);
 await assert.rejects(handleLeadIntake(preview));
 form.set('id',doc.id);form.append('id',doc.id);await assert.rejects(handleLeadIntake(preview));
 const old=process.env;process.env={...old,ARK_API_KEY:'isolated-model'};t.after(()=>{process.env=old});
 let calls=0;
 const result=await recognizeLead({ids,drive,allowAI:true,fetchImpl:async (_,options)=>{
  calls++;
  const content=JSON.parse(options.body).messages[1].content;
  assert.equal(content.filter(c=>c.type==='image_url').length,1);
  assert.ok(options.body.includes(png.toString('base64')));
  assert.doesNotMatch(options.body,/原名|页眉|remote\.png|logo\.png/);
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({title:'品牌画册',person:'顾老师',follow:{next:'确认样张'}})}}]});
 }});
 assert.equal(result.source,'豆包');assert.equal(calls,1);assert.equal(result.recognized,1);
 assert.equal(result.follow.next,'确认样张');
 const unsafe=officeDoc(t,{...pieces,'word/vbaProject.bin':'omitted'});
 await assert.rejects(material({...input,bytes:unsafe},true,{lead:true}),/宏或嵌入/);
});

// A small .doc fixture with one UTF-16 piece. No customer document required.
function word97(){
 const body='联系人：顾老师\r需求：季刊\x13HIDDEN\x14样张\x15\r';
 const bytes=Buffer.alloc(512*19),sector=n=>bytes.subarray(512*(n+1),512*(n+2));
 Buffer.from('d0cf11e0a1b11ae1','hex').copy(bytes);
 for(const [k,v] of [[26,3],[28,65534],[30,9],[32,6]])bytes.writeUInt16LE(v,k);
 for(const [k,v] of [[44,1],[48,1],[56,4096],[60,0xfffffffe],[68,0xfffffffe],[76,0]])bytes.writeUInt32LE(v,k);
 const fat=sector(0);fat.fill(255);
 fat.writeUInt32LE(0xfffffffd,0);
 for(let i=1;i<18;i++)fat.writeUInt32LE([1,9,17].includes(i)?0xfffffffe:i+1,4*i);
 const dir=sector(1);
 for(const [i,n,first] of [[0,'Root Entry',0xfffffffe],[1,'WordDocument',2],[2,'0Table',10]]){
  const e=dir.subarray(i*128,(i+1)*128);
  e.write(n,0,'utf16le');e.writeUInt16LE(n.length*2+2,64);e[66]=i?2:5;
  e.writeUInt32LE(0xffffffff,68);e.writeUInt32LE(i===1?2:0xffffffff,72);e.writeUInt32LE(i?0xffffffff:1,76);
  e.writeUInt32LE(first,116);e.writeUInt32LE(i?4096:0,120);
 }
 const doc=sector(2);for(const [k,v] of [[0,0xa5ec],[2,0xc1],[32,14],[62,22],[152,93]])doc.writeUInt16LE(v,k);
 doc.writeUInt32LE(4096,64);doc.writeUInt32LE(body.length,76);doc.writeUInt32LE(21,422);
 sector(3).write(body,0,'utf16le');
 const table=sector(10);table[0]=2;table.writeUInt32LE(16,1);table.writeUInt32LE(body.length,9);table.writeUInt32LE(512,15);
 return bytes;
}
test('Word 97 兼容读取仅取主文档正文，排除字段指令，不接收加密、损坏或循环链',()=>{
 assert.equal(legacyWordText(word97()),'联系人：顾老师\n需求：季刊样张');
 for(const modify of [b=>b.writeUInt16LE(0x100,512*3+10),b=>b.writeUInt32LE(2,512+8),
    b=>b.writeUInt32LE(80000,512*11+15),b=>b.fill(0,0,8)]){
   const b=word97();modify(b);assert.throws(()=>legacyWordText(b));
 }
});

test('粘贴按发言人识别客户，跟进日期与交付日期分离，设计线索不推荐拍摄动作',async t=>{
 const text='顾老师 10:15：想做一套春季画册设计\n顾老师：请在2027年3月16日再联系我，清明节前印刷。\n我：好的。';
 const r=await recognizeLead({text});
 assert.equal(r.draft.person,'顾老师');
 assert.equal(r.draft.title,'想做一套春季画册设计');
 assert.equal(r.follow.followUpDate,'2027-03-16');
 assert.ok(r.guide.execution.some(s=>s.includes('校样')));
 assert.equal(localLead(text+'\n唐经理：请跟我联系').draft.person,'');
 assert.equal(localLead('联系人：顾老师 13800000001').draft.person,'顾老师');
 assert.equal(followSuggestion({},null,'2027年3月16日交付画册').followUpDate,'');
 assert.equal(followSuggestion({},null,'2027年3月16日再联系我，2027年3月17日再联系他').followUpDate,'');
 const old=process.env;process.env={...old,ARK_API_KEY:'isolated-model'};t.after(()=>{process.env=old});
 const ai=await recognizeLead({text,allowAI:true,fetchImpl:async()=>Response.json({choices:[{finish_reason:'stop',message:{
   content:JSON.stringify({title:'设计',person:'吴老师',contact:'13811110001',follow:{followUpDate:'2027-04-19'}})}}]})});
 assert.equal(ai.source,'豆包');assert.equal(ai.draft.person,'');assert.equal(ai.draft.contact,'');
 assert.equal(ai.follow.followUpDate,'');
 assert.match(ai.warnings.join(''),/联系方式.*下次联系日期/);
});
