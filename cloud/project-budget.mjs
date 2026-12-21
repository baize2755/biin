import {fail,list,number,obj,str} from '../network/protocol.mjs';
import {PARTY_KEYS} from '../lib/contracts.mjs';
import {askWorkspaceAI} from './workspace-ai.mjs';
const prompt='根据已立项项目的线索与 Brief 分析实际制作环节，给出可编辑费用结构。允许按任务、制作阶段、物料或媒介组合，不强制分成三段。金额单位为人民币分，输入的非零共担上限不可改动。若未填写，建议一个合理的估算并列明假设，不得冒充报价。用 1 到 12 个不重名的费用项，name 最长 24 字，bps 为正整数，合计必须是 10000。提示外采、成本遗漏与亏损风险，summary 最长 800 字。仅返回 {"summary":"依据和风险","budgetCents":1000000,"stages":[{"name":"筹备","bps":3000},{"name":"执行","bps":7000}]}。';
export function budgetComponents(input){
  const rows=list(input,12,1).map(r=>({name:str(obj(r).name,'费用项',24),bps:number(r.bps,'费用比例',1,10000)}));
  if(new Set(rows.map(r=>r.name)).size!==rows.length||rows.reduce((sum,r)=>sum+r.bps,0)!==10000)fail('费用项须有独立名称，比例合计须为 100%。');
  return rows;
}
// Shared allowlist for manual budget drafts and automatic assessments. Do not
// forward a CRM record, material, client name or contact list to the model.
export function excerpt(value,privateTerms=[]){
  if(typeof value!=='string')return '';
  let text=value.slice(0,4096).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,' ')
    .replace(/(?:https?:\/\/|www\.)\S+|[\w.+-]+@[\w.-]+\.[a-z]+|(?:ark|sk)-[a-z0-9_-]{10,}|(?:\+?86[ -]?)?1[3-9](?:[ -]?\d){9}|0\d{2,3}[- ]?\d{7,8}|\d{15,}[xX]?|(?:电话|微信号?|手机号?|邮箱|联系人|开户行|账号|密钥|密码|password|token|api[ _-]?key)\s*[:：=]?\s*[^\s,，。;；]+/gi,'[已省略]');
  for(const term of privateTerms){
    if(typeof term==='string'&&term.trim().length>=2)text=text.replaceAll(term.trim(),'[已省略]');
  }
  return text.slice(0,2000);
}
export function projectBrief(db,project,contact,matchClient=false){
  const row=db.prepare("SELECT data FROM agency_crm_opportunities WHERE project_id=? AND stage='won'").get(project.id);
  const linked=row?JSON.parse(row.data):{};
  const opportunity=matchClient&&linked.clientId!==project.contactId?{}:linked;
  const lead=opportunity.leadId&&db.prepare('SELECT data FROM agency_crm_leads WHERE id=?').get(opportunity.leadId);
  const source=lead?JSON.parse(lead.data):{};
  const privateTerms=[source.person,source.company,source.contact,source.owner,
    ...Object.keys(PARTY_KEYS).map(key=>contact?.[key])];
  const scrub=text=>excerpt(text,privateTerms);
  const brief={};
  for(const k of ['objective','audience','deliverables','channels','timing','budgetNotes','notes']){
    if(opportunity.brief?.[k])brief[k]=scrub(opportunity.brief[k]);
  }
  const context={project:scrub(project.name),lead:scrub(source.title),requirements:scrub(source.notes),brief};
  return {context,scrub,opportunity};
}

export function projectBudgets(store,ask=askWorkspaceAI){
  const db=store.sqlite;
  db.exec(`CREATE TABLE IF NOT EXISTS project_budget_drafts(
    project_id TEXT PRIMARY KEY, revision INTEGER NOT NULL, data TEXT NOT NULL, updated TEXT NOT NULL)`);
  function read(id){
    const row=db.prepare('SELECT revision,data FROM project_budget_drafts WHERE project_id=?').get(id);
    return row?{...JSON.parse(row.data),version:row.revision}:{version:0};
  }
  return async raw=>{
    const body=obj(raw),id=str(body.projectId,'项目',160);
    const project=store.snapshot().records.find(r=>r.kind==='project'&&r.id===id);
    if(!project)fail('请选择已保存的项目。',404);
    if(body.action==='read')return read(id);
    const revenueCents=number(body.revenueCents,'预计收入'),budgetCents=number(body.budgetCents,'共担预算',body.action==='save'?1:0);
    if(body.action==='save'){
      const version=number(body.version,'预算版本');
      const data=JSON.stringify({revenueCents,budgetCents,summary:str(body.summary??'','建议',1000,false),stages:budgetComponents(body.stages)});
      const time=new Date().toISOString();
      const updated=version===0?
        db.prepare('INSERT OR IGNORE INTO project_budget_drafts VALUES(?,1,?,?)').run(id,data,time):
        db.prepare('UPDATE project_budget_drafts SET revision=revision+1,data=?,updated=? WHERE project_id=? AND revision=?').run(data,time,id,version);
      if(!updated.changes)fail('项目预算已在其他终端修改，请重新打开核对。',409);
      return read(id);
    }
    if(![undefined,'analyze'].includes(body.action)||body.confirmed!==true)fail('请确认向已选择的豆包服务发送项目摘要与预算。');
    const input={...projectBrief(db,project).context,supplement:excerpt(str(body.brief??'','补充说明',2000,false)),revenueCents,budgetCents};
    const proposal=await ask({system:prompt,text:JSON.stringify(input),max:4096});
    try{
      return {budgetCents:budgetCents||number(proposal.budgetCents,'建议金额',1),
        summary:str(proposal.summary,'建议',1000),stages:budgetComponents(proposal.stages)};
    }catch{fail('豆包建议的费用项或金额不完整，未改动预算。可手动调整或重新分析。',422)}
  };
}
