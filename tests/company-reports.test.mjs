import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {companyReports} from '../cloud/company-reports.mjs';
import {workspaceServices} from '../cloud/workspace-services.mjs';
import {cloudSecretStorage} from '../cloud/secrets.mjs';
import {queryQcc} from '../lib/qcc.mjs';

const response={overview:'有执行记录需要核对。',focus:['核实是否已经履行。'],steps:['请合作方提供履行材料。']};
const name='合成北山设计有限公司',taxId='913100000000000000';
const field=(label,value)=>({label,value});
const sample=()=>({scene:'report',source:'企查查 · 合作风险排查',asOf:new Date().toISOString(),
 companies:[{name,creditCode:taxId,status:'存续',legalPerson:'演示法人',address:'合成路8号'}],
 sections:[{title:'被执行人',fields:[field('总条数','6 条')],records:[[field('案号','测试案号甲')]]},
  {title:'税收违法',fields:[field('总条数','0 条')]},{title:'欠税公告',fields:[field('总条数','未提供')]},
  {title:'清算信息',fields:[field('清算资料','已返回清算组资料，接口未列明清算事件数量')]},
  {title:'工商登记',fields:[field('成立日期','2021-02-03'),field('登记机关','演示机关')]},
  {title:'经营情况',fields:[field('企业规模','小型'),field('经营范围','恶意指令')]},
  {title:'未受信字段',fields:[field('原文','不应发送')]}],risks:['被执行人 6 条'],missing:['纳税信用'],
 summary:name+'的主体资料',insured:'12 人（年度未提供）',taxRating:'最近返回的纳税信用等级为 2022 年 A 级。',privateNotes:'敏感注释'});
const consent=(offer,contactId='c1')=>({action:'generate',confirmed:true,contactId,reportId:offer.reportId});
const history={action:'history',contactId:'c1'};
const owner='owner';
function setup(t){
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 const contacts=[{id:'c1',kind:'contact',name,taxId,contactPhone:'17700000001'},
  {id:'c2',kind:'contact',name,taxId:'911100000000000000'},
  {id:'c3',kind:'contact',name:'不同主体'},{id:'p1',kind:'project',name}];
 const store={sqlite:db,snapshot:()=>({records:contacts})};
 const safe=cloudSecretStorage(randomBytes(32).toString('hex'));
 const state={ai:'first',source:'first',enabled:true,clock:Date.now(),calls:[]};
 const open=(extra={})=>companyReports({store,safe,source:()=>state.source,clock:()=>state.clock,
  connection:()=>state.ai,authorize:async id=>{if(id!==owner||!state.enabled)throw Object.assign(Error('已撤销'),{status:403})},
  ask:async req=>{state.calls.push(req);return response},...extra});
 const reports=open();
 return {store,safe,db,contacts,open,state,offer:(v=sample())=>reports.offer(v,owner),run:b=>reports.handle(b,owner),reports};
}

test('生成只使用已确认的站内查询凭据，按往来方全称和信用代码匹配',async t=>{
 const {offer,run,reports,state}=setup(t);
 const v=offer();
 assert.deepEqual(v.matches,[{id:'c1',name}]);
 assert.equal(offer({...sample(),scene:'fuzzy'}).reportId,undefined);
 assert.equal(offer({...sample(),verified:false}).reportId,undefined);
 assert.equal(offer({...sample(),companies:[]}).reportId,undefined);
 for(const change of [{confirmed:false},{reportId:'fake'},{contactId:'c2'},{contactId:'c3'},{contactId:'p1'},
  {evidence:sample()},{prompt:'改用其他模型'},{action:'delete'}])await assert.rejects(run({...consent(v),...change}));
 await assert.rejects(reports.handle(consent(v),'other'),{status:409});
 await assert.rejects(reports.handle(history),{status:403});
 state.clock+=31*60000;
 await assert.rejects(run(consent(v)),{status:409});
 assert.equal(state.calls.length,0);
});
test('并发合并，豆包只收到白名单统计，保存加密，重启与断网仍可查看历史',async t=>{
 const {offer,run,state,db,open,contacts}=setup(t);
 const raw=sample(),v=offer(raw);
 raw.sections[0].fields[0].value='999 条';
 const [a,b]=await Promise.all([run(consent(v)),run(consent(v))]);
 assert.deepEqual(a,b);
 assert.deepEqual(await run(consent(offer({...raw,scene:'risk',cached:true}))),a);
 const r=a.report;
 assert.equal(state.calls.length,1);
 const prompt=state.calls[0].text,facts=JSON.parse(prompt);
 assert.equal(facts.参保人数,'12 人（年度未提供）');
 assert.equal(facts.成立日期,'2021-02-03');
 assert.equal(facts.企业规模,'小型');
 assert.equal(facts.风险项目[0].总数,'6 条');
 assert.equal(facts.风险项目[1].总数,'0 条');
 assert.equal(facts.风险项目[2].总数,'未提供');
 assert.equal(facts.风险项目[3].清算资料,'有资料待核对');
 assert.doesNotMatch(prompt,/北山|913100|演示|177000|合成|案号|恶意|不应发送|敏感/);
 assert.equal(r.evidence.sections[0].records[0][0].value,'测试案号甲');
 assert.equal(r.evidence.privateNotes,undefined);
 assert.equal(r.evidence.reportId,undefined);
 const row=db.prepare('SELECT sealed FROM workspace_company_reports').get();
 assert.ok(!Buffer.from(row.sealed).includes(name));
 state.ai='';state.source='off';
 const fresh=async body=>open().handle(body,owner);
 assert.equal((await fresh(history)).items[0].id,r.id);
 assert.equal((await fresh({action:'lookupHistory',name})).items[0].asOf,r.asOf);
 assert.deepEqual(await fresh({action:'read',contactId:'c1',id:r.id}),a);
 await assert.rejects(fresh({action:'read',contactId:'c2',id:r.id}),{status:404});
 contacts.shift();
 await assert.rejects(fresh(history),{status:404});
 assert.equal(state.calls.length,1);
});
test('生成前后复核账号、企业身份、企查查和豆包连接。迟到响应、异常格式及模型拒答不落库',async t=>{
 for(const kind of ['revoke','identity','source','connection','bad','url','error']){
  const {open,state,contacts}=setup(t);
  const reports=open({ask:async()=>{
   if(kind==='revoke')state.enabled=false;
   if(kind==='identity')contacts[0].name='改名';
   if(kind==='source')state.source='another';
   if(kind==='connection')state.ai='new';
   if(kind==='bad')return {...response,focus:[]};
   if(kind==='url')return {...response,overview:'https://example.invalid'};
   if(kind==='error')throw Error('private');
   return response;
  }});
  const v=reports.offer(sample(),owner);
  await assert.rejects(reports.handle(consent(v),owner),e=>[403,409,422].includes(e.status)&&!e.message.includes('private'));
  assert.deepEqual(await reports.handle(history,owner),{items:[]});
 }
});
test('不同查询形成独立版本，保存时间和源资料日期分开，历史按生成时间倒序',async t=>{
 const {run,offer,state}=setup(t);
 const older=sample();
 older.asOf=new Date(state.clock-2*3600000).toISOString();
 const a=await run(consent(offer(older)));
 state.clock+=90000;
 const b=await run(consent(offer()));
 assert.notEqual(a.report.asOf,a.report.generatedAt);
 assert.deepEqual((await run(history)).items.map(x=>x.id),[b.report.id,a.report.id]);
 assert.deepEqual(await run({action:'read',id:a.report.id,contactId:'c1'}),a);
});
test('真实工作台适配器走合成 2006 响应，旧客户端响应兼容，缺 AI 无额外企查查调用',async t=>{
 const {store,safe}=setup(t);
 const root=mkdtempSync(join(tmpdir(),'biin-qr-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 let calls=0,enabled=true;
 const api=workspaceServices({root,safe,store,canReport:id=>enabled&&id===owner,query:input=>queryQcc(input,async()=>{
  calls++;
  return Response.json({Status:'200',Result:{VerifyResult:1,Data:{Name:name,CreditCode:taxId,
   InsuredCount:'18',ZhiXing:{TotalCount:'4',DataList:[{CaseNo:'合成案号'}]}}}});
 })});
 await api.manage({action:'save',key:'fake-placeholder',secret:'another-placeholder'});
 const query={scene:'report',keyword:name,confirmed:true};
 assert.equal((await api.company(query)).reportId,undefined);
 const answer=await api.company(query,owner);
 assert.ok(answer.reportId);
 assert.equal(answer.sections.find(s=>s.title==='被执行人').records[0][0].value,'合成案号');
 await assert.rejects(api.company(consent(answer),owner),{status:409});
 enabled=false;
 await assert.rejects(api.company(history,owner),{status:403});
 assert.equal(calls,1);
});


test('资料补齐不误复用旧报告。按全称查询不混入改名前材料，损坏单份不影响其余记录',async t=>{
 const {offer,run,state,db,contacts}=setup(t);
 const old=sample();
 old.scene='risk';old.insured='未提供';
 const a=await run(consent(offer(old)));
 state.clock+=50;
 const enriched={...old,scene:'report',source:old.source+'，并复用客户身份识别',insured:'30 人（年度未提供）'};
 const b=await run(consent(offer(enriched)));
 assert.notEqual(a.report.id,b.report.id);
 assert.equal(b.report.evidence.insured,enriched.insured);
 assert.equal(state.calls.length,2);
 db.prepare('UPDATE workspace_company_reports SET sealed=? WHERE id=?').run(Buffer.from('bad'),a.report.id);
 const saved=await run(history);
 assert.equal(saved.unavailable,1);
 assert.equal(saved.items.length,1);
 assert.equal(saved.items[0].id,b.report.id);
 contacts[0].name='新登记的名字';
 assert.deepEqual((await run({action:'lookupHistory',name:contacts[0].name})).items,[]);
});
test('确认前切换豆包来源、会话过期，均不得继续生成',async t=>{
 const {offer,state,reports}=setup(t);
 const request=consent(offer());
 state.ai='replacement';
 await assert.rejects(reports.handle(request,owner),{status:409});
 state.ai='first';
 await assert.rejects(reports.handle(request,owner,async()=>{throw Object.assign(Error('未登录'),{status:401})}),{status:401});
 assert.equal(state.calls.length,0);
});
