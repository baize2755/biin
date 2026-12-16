// Stable wire format, with opaque candidate/service aliases valid only in this request.
export const PLAN_SCHEMA_VERSION='baice.plan.v1';
const text={type:'string'},list=items=>({type:'array',items});
const record=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
export const planSchema=record({
 schemaVersion:{type:'string',enum:[PLAN_SCHEMA_VERSION]},
 summary:text,steps:list(text),gaps:list(text),orders:list(record({
  code:text,title:text,reason:text,scope:text,start:text,end:text,
  lines:list(record({id:text,qty:{type:'integer'}}))
 }))
});
export const plannerFormat={type:'json_schema',json_schema:{name:'baice_project_plan_v1',strict:true,schema:planSchema}};
const day=s=>/^20\d\d-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
function reject(field,reason){
 throw Object.assign(Error('豆包已响应，但项目方案的 '+field+' '+reason+'。请重试，暂未采用模型结果。'),{status:422,workspaceSafe:true})
}
function validate(data,shape,p){
 if(shape.type==='object'){
  if(!data||typeof data!=='object'||Array.isArray(data))reject(p,'应为对象');
  if(Object.keys(data).some(k=>!Object.hasOwn(shape.properties,k)))reject(p,'包含未约定字段');
  for(const k of shape.required)validate(data[k],shape.properties[k],p+'.'+k)
 }else if(shape.type==='array'){
  if(!Array.isArray(data)||data.length>40)reject(p,'应为最多 40 项的列表');
  data.forEach((v,i)=>validate(v,shape.items,p+'['+i+']'))
 }else if(shape.type==='integer'){
  if(!Number.isInteger(data)||data<1||data>9999)reject(p,'应为 1 至 9999 的整数')
 }else if(typeof data!=='string'||!data.trim()||data.length>1600||shape.enum&&!shape.enum.includes(data))reject(p,'格式不正确')
}
// Trust neither vendor schema enforcement nor a model's self-declared prices.
// Always check the same schema and business invariants locally, before mapping.
export function validatePlanResponse(data,context){
 validate(data,planSchema,'plan');
 if(!data.orders.length&&!data.gaps.length)reject('orders','没有可用分工或待补能力');
 const codes=new Set();
 for(const [i,o] of data.orders.entries()){
  const path='orders['+i+']',p=context.partners.find(v=>v.code===o.code);
  if(!p||codes.has(o.code))reject(path+'.code','重复或不在本次选择中');
  codes.add(o.code);
  if(!day(o.start)||!day(o.end)||o.start<context.start||o.end>context.end||o.start>o.end)reject(path,'日期超出本次档期');
  const groups=new Set();
  if(!o.lines.length)reject(path+'.lines','缺少服务');
  for(const l of o.lines){
   const item=p.services.find(v=>v.id===l.id);
   if(!item||item.unitCents<=0||groups.has(item.group)||!Number.isSafeInteger(item.unitCents*l.qty)||item.unitCents*l.qty>1e11)reject(path+'.lines','存在未发布、重复或金额异常的服务');
   groups.add(item.group);
  }
 }
 return data
}
