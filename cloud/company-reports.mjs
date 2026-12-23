// Only the owner can open this service. Query receipts stay in this workspace
// process. An explicit generation saves a sealed snapshot, never the raw payload.
import {randomUUID} from 'node:crypto';
import {digest,fail,obj,str} from '../network/protocol.mjs';
import {askWorkspaceAI,workspaceConnectionId} from './workspace-ai.mjs';

const day=86400000;
const list=x=>Array.isArray(x)?x:[];
const text=x=>typeof x==='string'?x.trim():'';
const records=store=>store.snapshot().records.filter(r=>r.kind==='contact');
const code=x=>text(x).toUpperCase();
const matches=(r,c)=>text(r.name)===c.name&&(!code(r.taxId)||!code(c.creditCode)||code(r.taxId)===code(c.creditCode));
const validDate=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const invalid=()=>fail('请先核对往来方和本次查询资料。',409);
const expired=()=>fail('本次查询凭据已失效，请重新核对资料。已保存的报告仍可查看。',409);
const exact=(raw,keys)=>{if(Object.keys(raw).some(k=>!keys.includes(k)))fail('请使用报告页面的原始操作。')};
const riskTitles=new Set(['失信被执行人','被执行人','行政处罚','经营异常','动产抵押','清算信息','股权出质','严重违法',
  '股权冻结','司法拍卖','破产重整','限制高消费','环保处罚','公安通告','欠税公告','税收违法','税务非正常户','税务催缴','税务催报']);
const scenes={search:'企业工商信息',identity:'客户身份识别',verify:'企业核验',risk:'合作风险排查',report:'合作风险排查'};

// Build a small closed input instead of redacting arbitrarily nested text.
// Company names, codes, addresses, notes, case files and people stay local.
export function reportFacts(e){
 const status=text(e.companies[0].status);
 const facts={查询范围:scenes[e.scene],资料日期:new Date(Date.parse(e.asOf)+8*3600000).toISOString().slice(0,10),
  登记状态:/^(?:存续|在业|在营|开业|迁出|迁入|注销|吊销|停业|清算|撤销|歇业|存续（在营、开业、在册）)$/.test(status)?status:'请核对工商原文',
  参保人数:/^\d{1,12} 人（(?:年度未提供|\d{4} 年)）$/.test(e.insured)?e.insured:'未提供',
  纳税信用:/^最近返回的纳税信用等级为 \d{4} 年 [A-DM] 级。$/.test(e.taxRating)?e.taxRating:'未提供',
  风险项目:[]};
 for(const section of e.sections){
  const get=label=>section.fields.find(f=>f.label===label)?.value;
  if(section.title==='工商登记'){
   for(const key of ['成立日期','核准日期','注销日期','吊销日期']){
    const date=get(key);
    if(/^\d{4}-\d{2}-\d{2}$/.test(date))facts[key]=date;
   }
  }
  if(section.title==='经营情况'&&['大型','中型','小型','微型'].includes(get('企业规模')))facts.企业规模=get('企业规模');
  if(!riskTitles.has(section.title))continue;
  const total=get('总条数'),amount=get('累计新发生欠税');
  const row={项目:section.title,总数:/^\d{1,12} 条$/.test(total)?total:'未提供',已展示明细:list(section.records).length};
  if(section.title==='清算信息')row.清算资料=get('清算资料')?.startsWith('已返回清算组资料')?'有资料待核对':'未提供';
  if(section.title==='欠税公告'&&/^\d{1,16}(?:\.\d{1,8})? ?万元$/.test(amount))row.累计新发生欠税=amount;
  facts.风险项目.push(row);
 }
 return facts;
}

const system='请为广告工作室整理合作前的核对报告。只依据下方脱敏统计，返回 {"overview":"一段简明概览","focus":["需关注的事项"],"steps":["按优先级列出的可执行核对步骤"]}。'+
 '每个列表一至四条，每条最多120字，概览不超过240字。重点写有记录的类别、资料缺口及应向对方核对的材料。不要添加企业名称、个人资料、案号或链接。'+
 '未提供不等于零，条数不可跨类相加，示例明细可能不全，累计发生额不是未缴余额。未查询的项目不得推断，不能作出法律定性、信用评级或替用户作合作决定。';
function analysis(value){
 const bad=()=>fail('豆包返回的报告格式或内容不完整，未保存。请核对资料后再试。',422);
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['overview','focus','steps'].includes(k)))bad();
 function line(x,max){
  if(!text(x)||x.length>max||/[\p{Cc}\p{Cf}<>]|https?:\/\/|(?:ark|sk)-[a-z0-9-]{12,}|保证安全|不存在任何风险|可放心合作|肯定违法/i.test(x))bad();
  return x.trim();
 }
 const lines=x=>list(x).length>0&&x.length<=4?x.map(s=>line(s,120)):bad();
 return {overview:line(value.overview,240),focus:lines(value.focus),steps:lines(value.steps)};
}

function snapshot(response){
 const e={};
 for(const key of ['scene','asOf','source','summary','verified','insured','taxRisk','taxRating','risks','missing','cached']){
  if(Object.hasOwn(response,key))e[key]=response[key];
 }
 const company=response.companies[0];
 e.companies=[Object.fromEntries(['name','creditCode','status','legalPerson','address','startDate','registrationNo','businessRegistrationNo']
  .filter(key=>typeof company[key]==='string').map(key=>[key,text(company[key])]))];
 const fields=raw=>list(raw).slice(0,60).filter(f=>text(f?.label)&&text(f?.value)).map(f=>({label:text(f.label),value:text(f.value)}));
 e.sections=list(response.sections).slice(0,50).filter(s=>text(s?.title)).map(s=>({title:text(s.title),fields:fields(s.fields),
  records:list(s.records).slice(0,12).map(fields).filter(r=>r.length)}));
 return structuredClone(e);
}

export function companyReports({store,safe,source,authorize,connection=workspaceConnectionId,ask=askWorkspaceAI,clock=Date.now}){
 const db=store.sqlite,available=new Map(),running=new Map();
 // Same database lifecycle as project_budget_drafts. No writes to ledger_records,
 // no inclusion in contact exports, project disclosures or the public portal.
 db.exec(`CREATE TABLE IF NOT EXISTS workspace_company_reports(
  contact_id TEXT NOT NULL, id TEXT NOT NULL, generated_at TEXT NOT NULL, sealed BLOB NOT NULL,
  PRIMARY KEY(contact_id,id))`);
 function contact(id){
  const target=records(store).find(row=>row.id===id);
  if(!target)fail('往来方不存在或已删除。',404);
  return target;
 }
 function offer(response,owner){
  if(!owner||!Object.hasOwn(scenes,response?.scene)||list(response.companies).length!==1||
    !text(response.companies[0]?.name)||!validDate(response.asOf)||response.verified===false)return response;
  const evidence=snapshot(response);
  const expires=Math.min(clock()+30*60000,Date.parse(evidence.asOf)+day);
  if(expires<=clock()||Buffer.byteLength(JSON.stringify(evidence))>384000)return response;
  const choices=records(store).filter(r=>matches(r,evidence.companies[0])).map(r=>({id:r.id,name:text(r.name),...(text(r.role)?{role:text(r.role)}:{})}));
  if(!choices.length)return {...response,matches:[]};
  for(const [k,v] of available)if(v.expires<=clock())available.delete(k);
  if(available.size>=64)available.delete(available.keys().next().value);
  const reportId=randomUUID();
  available.set(reportId,{owner,evidence,expires,source:source(),ai:connection(),contacts:choices.map(r=>r.id)});
  return {...response,reportId,matches:choices};
 }
 function open(contactId,row){
  if(!row)fail('未找到这份企业报告。',404);
  try{
   const report=JSON.parse(safe.decryptString(Buffer.from(row.sealed)));
   if(report.id!==row.id||report.contactId!==contactId||report.generatedAt!==row.generated_at||
     !validDate(report.asOf)||!validDate(report.generatedAt)||!text(report.name))throw Error();
   return report;
  }catch{fail('无法读取这份报告，请核对工作台备份和密钥。',409)}
 }
 const existing=(id,key)=>db.prepare('SELECT * FROM workspace_company_reports WHERE contact_id=? AND id=?').get(id,key);
 function history(ids,name=''){
  const items=[];
  let unavailable=0;
  const query=db.prepare('SELECT * FROM workspace_company_reports WHERE contact_id=? ORDER BY generated_at DESC,rowid DESC');
  for(const id of ids){
   for(const row of query.iterate(id)){
    try{
     const report=open(id,row);
     if(name&&report.name!==name)continue;
     items.push({id:row.id,contactId:id,name:report.name,asOf:report.asOf,generatedAt:report.generatedAt});
    }catch{unavailable++}
   }
  }
  items.sort((a,b)=>b.generatedAt.localeCompare(a.generatedAt));
  return {items,...(unavailable?{unavailable}:{})};
 }
 async function handle(raw,owner,verify){
  const body=obj(raw),action=body.action;
  if(!owner)fail('仅限工作室主账号查看企业报告。',403);
  if(action==='lookupHistory'){
   exact(body,['action','name']);
   const name=str(body.name,'企业全称',160);
   return history(records(store).filter(c=>text(c.name)===name).map(c=>c.id),name);
  }
  const contactId=str(body.contactId,'往来方',256);
  contact(contactId);
  if(action==='history'){
   exact(body,['action','contactId']);
   return history([contactId]);
  }
  if(action==='read'){
   exact(body,['action','contactId','id']);
   return {report:open(contactId,existing(contactId,str(body.id,'报告编号',80)))};
  }
  if(action!=='generate'||body.confirmed!==true)fail('请先同意使用脱敏查询资料生成并保存报告，豆包调用可能消耗额度。');
  exact(body,['action','contactId','confirmed','reportId','expectedAiSource']);
  const receipt=available.get(body.reportId);
  if(!receipt||receipt.owner!==owner||receipt.expires<=clock())expired();
  const {evidence}=receipt;
  function check(){
   if(source()!==receipt.source||receipt.expires<=clock())expired();
   if(!receipt.contacts.includes(contactId)||!matches(contact(contactId),evidence.companies[0]))invalid();
  }
  check();
  const id=digest(JSON.stringify([contactId,evidence.companies[0].name,evidence.asOf,scenes[evidence.scene],evidence.source,receipt.source]));
  const previous=existing(contactId,id);
  if(previous)return {report:open(contactId,previous)};
  if(running.has(id))return running.get(id);
  if(running.size>=3)fail('正在处理其他报告，请稍后再试。',429);
  async function generate(){
   if(!safe.isEncryptionAvailable())fail('工作台安全存储不可用，未调用豆包。',409);
   const ai=connection();
   if(!ai)fail('请先在公司与设置连接豆包助手。',409);
   if(receipt.ai!==ai)fail('豆包连接已变化，请重新核对来源后再生成。',409);
   await authorize(owner,evidence,body.expectedAiSource);
   if(verify)await verify();
   check();
   if(ai!==connection())fail('豆包连接已变化，请重新确认。',409);
   let result;
   try{
    result=await ask({system,text:JSON.stringify(reportFacts(evidence)),max:4096,timeout:95000});
   }catch(error){
    if(error?.workspaceSafe||error?.arkSafe)throw error;
    fail('豆包暂未生成报告，请检查服务连接和额度。',422);
   }
   const parsed=analysis(result);
   await authorize(owner,evidence,body.expectedAiSource);
   if(verify)await verify();
   check();
   if(ai!==connection())fail('豆包连接已变化，未保存报告。',409);
   const report={id,contactId,asOf:evidence.asOf,generatedAt:new Date(clock()).toISOString(),
     name:evidence.companies[0].name,analysis:parsed,evidence};
   const sealed=safe.encryptString(JSON.stringify(report));
   db.prepare('INSERT INTO workspace_company_reports(contact_id,id,generated_at,sealed) VALUES(?,?,?,?)')
    .run(contactId,id,report.generatedAt,sealed);
   return {report};
  }
  const task=generate().finally(()=>running.delete(id));
  running.set(id,task);
  return task;
 }
 return {offer,handle};
}
