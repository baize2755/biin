// A studio stores the link to its CRM. Only a random reference and explicitly
// confirmed collaboration fields cross the signed hub boundary.
import {randomUUID} from 'node:crypto';
import {cleanPitch,pitch} from '../network/partnerships.mjs';
import {digest,fail,obj,str} from '../network/protocol.mjs';
import {presentPitch,formValues,pitchText,stages} from './pitch-present.mjs';

const schema=`
 CREATE TABLE IF NOT EXISTS agency_pitch_sources (
   identity TEXT NOT NULL, lead TEXT NOT NULL REFERENCES agency_crm_leads(id),
   alias TEXT NOT NULL UNIQUE, binding TEXT NOT NULL UNIQUE,
   PRIMARY KEY(identity,lead)
 );
`;
const leadQuery=`SELECT l.id,l.data AS lead,o.data AS opportunity
 FROM agency_crm_leads l LEFT JOIN agency_crm_opportunities o
 ON o.id=json_extract(l.data,'$.opportunityId') `;
function sourceLead(row){
  if(!row)return null;
  const l=JSON.parse(row.lead),o=row.opportunity?JSON.parse(row.opportunity):null;
  return {id:row.id,title:l.title,owner:l.owner,status:l.status,category:l.categoryId,stage:o?.stage||l.phase||'brief',
    followUpDate:o?.followUpDate||l.followUpDate,projectId:o?.stage==='won'&&o.approvedQuoteId&&o.leadId===l.id?o.projectId:''};
}
const aliasFor=(db,identity,id)=>db.prepare('SELECT * FROM agency_pitch_sources WHERE identity=? AND lead=?').get(identity,id);
const getLead=(db,id)=>sourceLead(db.prepare(leadQuery+' WHERE l.id=?').get(id));
export async function studioPitch({body,store,c,send,current}){
  const db=store.sqlite;
  obj(body);
  db.exec(schema);
  const connected=c?.code&&!c.revoked;
  const available=connected?c.code:'';
  if(body.kind==='sources'){
    const search=str(body.search??'','关键词',80,false);
    const offset=Number.isInteger(body.offset)&&body.offset>0?body.offset:0;
    const list=db.prepare(leadQuery+" WHERE json_extract(l.data,'$.status')<>'archived' AND instr(lower(json_extract(l.data,'$.title')),lower(?))>0 ORDER BY l.updated_at DESC,l.id LIMIT 31 OFFSET ?")
      .all(search,offset);
    return {available,items:list.slice(0,30).map(sourceLead),more:list.length>30};
  }
  const local=body.audience==='local';
  if(!local&&body.audience!=='network') fail('请选择工作室自用或协作网络。');
  if(!local&&!connected)fail('请先加入协作网络。可独立使用本工作室的投入记录。',409);
  const code=local?'local':available;
  const identity=local?'local':digest(JSON.stringify([c.origin,c.code]));
  let leadId=body.leadId;
  if(body.projectId){
    const project=str(body.projectId,'项目',120);
    leadId=db.prepare("SELECT json_extract(data,'$.leadId') AS id FROM agency_crm_opportunities WHERE project_id=? AND stage='won'").get(project)?.id;
    if(!leadId)return {available,code,items:[],more:false};
  }
  const lead=leadId?getLead(db,str(leadId,'线索',100)):null;
  if(leadId&&!lead)fail('请刷新线索。',404);
  let mapping=lead?aliasFor(db,identity,lead.id):null;
  const read=['list','detail'].includes(body.kind);
  if(!read&&body.expectedCode!==code) fail('工作室已变化，请刷新后重新确认。',409);
  if(body.kind==='create'){
    if(!lead||lead.status==='archived')fail('请先选择有效的线索。');
    if(!mapping){
      db.prepare('INSERT INTO agency_pitch_sources(identity,lead,alias,binding) VALUES (?,?,?,?)')
        .run(identity,lead.id,randomUUID(),randomUUID());
      mapping=aliasFor(db,identity,lead.id);
    }
  }
  if(body.kind==='list'&&lead&&!mapping)return {available,code,lead,items:[],more:false,
    forms:presentPitch(null,code,lead)};
  const sendData=async x=>{
    if(!local){
      const result=await send(x);
      if(!current()||result?.code!==code)fail('协作身份已变化，请刷新。',409);
      return result;
    }
    db.exec('BEGIN IMMEDIATE');
    try{
      const result=pitch(db,code,x,undefined,true);
      db.exec('COMMIT');
      return result;
    } catch(error){db.exec('ROLLBACK');throw error}
  };
  // The client never controls the binding ID, even on a retried request.
  if(body.kind==='link'){
    if(!lead?.projectId||!mapping||!store.snapshot().records.some(r=>r.kind==='project'&&r.id===lead.projectId))
      fail('请先通过原商机批准报价并赢单立项。',409);
    const before=await sendData(cleanPitch({kind:'detail',id:body.id}));
    if(before.item?.owner!==code||before.item.source!==mapping.alias)fail('中选线索与项目不匹配。',409);
  }
  const q=cleanPitch({...body,...formValues(body),source:mapping?.alias||'',project:mapping?.binding||''});
  if(local&&(q.invitees?.length||q.type==='member'))fail('私有记录不能邀请网络伙伴。');
  const result=await sendData(q);
  const resolve=item=>{
    const row=item.owner===code&&item.source?db.prepare('SELECT lead,binding FROM agency_pitch_sources WHERE identity=? AND alias=?').get(identity,item.source):null;
    const origin=row?getLead(db,row.lead):null;
    const linked=!!origin?.projectId&&row.binding===item.project;
    return {...item,stageText:stages[item.stage],source:origin?.id||'',project:linked?origin.projectId:'',
      linkedProject:origin?.projectId||'',audience:body.audience,
      ...(item.rounds?{forms:presentPitch(item,code,origin),display:pitchText(item)}:{})};
  };
  if(q.kind==='list'){
    if(!Array.isArray(result.items)||q.board&&!result.board)fail('请升级协作中台后再查看线索。',409);
    const items=result.items.map(resolve);
    return {code,available,lead,items,more:result.more,forms:lead&&!items.length?presentPitch(null,code,lead):[]};
  }
  if(!result.item)fail('请核对协作中台版本。',409);
  return {code,available,item:resolve(result.item)};
}

