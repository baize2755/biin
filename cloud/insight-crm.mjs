// Read-only, actor-scoped projections. Aliases of shared leads are resolved by
// the studio. No client contact details, quotation text or CRM notes go to a model.
import {categoryName} from '../lib/categories.mjs';
import {cents} from '../lib/ledger.mjs';
import {PAY_IN,REFUND_OUT} from '../lib/contracts.mjs';
import {has} from './agency-authority.mjs';
import {fail} from '../network/protocol.mjs';

const localDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai'});
export const localDay=value=>{
  const d=new Date(value);
  return value&&Number.isFinite(+d)?localDate.format(d):'';
};
export const percent=(success,total)=>total?(success*100/total).toFixed(1)+'%':'样本不足';
export const closed=row=>row.phase==='won'||row.phase==='lost';

export function commercialRows(store,actor){
  const db=store.sqlite,all=Number(has(actor,'sales.approve'));
  const leads=db.prepare(
    "SELECT id,json_extract(data,'$.title') AS title,json_extract(data,'$.owner') AS owner,"+
    "json_extract(data,'$.followUpDate') AS due,COALESCE(json_extract(data,'$.phase'),'brief') AS phase,"+
    "json_extract(data,'$.next') AS next,json_extract(data,'$.company') AS company,"+
    "json_extract(data,'$.categoryId') AS category,json_extract(data,'$.status') AS status "+
    'FROM agency_crm_leads WHERE (? OR created_by=?) ORDER BY updated_at DESC,id').all(all,actor.id);
  const opps=db.prepare(
    "SELECT o.id,o.stage AS phase,o.client_id AS client,o.project_id AS project,json_extract(o.data,'$.leadId') AS lead,"+
    "json_extract(o.data,'$.title') AS title,json_extract(o.data,'$.owner') AS owner,json_extract(o.data,'$.closedAt') AS stamp,"+
    "json_extract(o.data,'$.followUpDate') AS due,json_extract(o.data,'$.categoryId') AS category,"+
    "json_extract(c.data,'$.name') AS company FROM agency_crm_opportunities o JOIN agency_crm_clients c ON c.id=o.client_id "+
    'WHERE (? OR o.created_by=?) ORDER BY o.updated_at DESC,o.id').all(all,actor.id)
    .map(x=>({...x,decision:localDay(x.stamp)}));
  return {leads,opps};
}
export function decisionGroups(opps,period,byType){
  const rows=opps.filter(x=>closed(x)&&(!period||x.decision&&x.decision>=period.from&&x.decision<=period.to));
  const groups=new Map();
  for(const r of rows){
    const id=(byType?r.category:r.client)||'';
    const name=byType?categoryName(id):r.company||'未标注客户';
    if(!groups.has(id))groups.set(id,{name,rows:[],won:0,lost:0});
    const g=groups.get(id);
    g.rows.push(r);g[r.phase]++;
  }
  return {rows,won:rows.filter(x=>x.phase==='won').length,lost:rows.filter(x=>x.phase==='lost').length,
    groups:[...groups.values()].sort((a,b)=>b.rows.length-a.rows.length||a.name.localeCompare(b.name,'zh-CN'))};
}

// Deliberately keep private and network expenses apart. They may refer to
// the same transaction. Supplier fees and internal valuations are not shares.
export async function ownPitches(readPitch,audience){
  const records=new Map(),ids=new Set();
  for(let offset=0;offset<800;){
    const page=await readPitch({kind:'list',audience,offset});
    for(const x of page.items){
      if(ids.has(x.id))fail('协作列表已变化，请稍后重新查询。',409);
      ids.add(x.id);
      if(x.partner&&x.source&&x.owner===x.code&&x.mine&&Number.isSafeInteger(x.mine.share))
        records.set(x.source,x);
    }
    if(!page.more)return records;
    if(!page.items.length)break;
    offset+=page.items.length;
  }
  fail('可核对的协作过多，未返回不完整的统计。请打开具体线索查看。',409);
}
export function linkOutcomes(records,groups,pitches,today){
  const income=new Map(),known=new Set();
  for(const r of records){
    if(r.kind==='project')known.add(r.id);
    if(r.kind!=='entry'||!r.projectId||r.date>today)continue;
    const sign=PAY_IN.includes(r.type)?1:REFUND_OUT.includes(r.type)?-1:0;
    if(sign)income.set(r.projectId,(income.get(r.projectId)||0)+sign*cents(r.amount));
  }
  let matched=0,unsuccessful=0,earned=0,projects=0;
  const counted=new Set();
  const rows=groups.map(g=>{
    let lostShare=0,received=0,matchedLost=0,linked=0;
    for(const row of g.rows){
      const pitch=pitches.get(row.lead);
      if(row.phase==='lost'&&pitch){
        matchedLost++;matched++;lostShare+=pitch.mine.share;
      }
      if(row.phase==='won'&&known.has(row.project)&&!counted.has(row.project)){
        linked++;projects++;counted.add(row.project);
        received+=income.get(row.project)||0;
      }
    }
    unsuccessful+=lostShare;
    earned+=received;
    return {...g,lostShare,received,matchedLost,linked};
  });
  return {rows,matched,unsuccessful,earned,projects};
}
