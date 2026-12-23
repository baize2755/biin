// The model ranks applicable checks and chooses a reason. No free text, raw
// documents, notes, names, identifiers or agent instructions leave the ledger.
function fail(message,status=422){throw Object.assign(Error(message),{status})}
const yuan=fen=>(fen/100).toFixed(2)+' 元';
function candidates({profile:p,evidence:e,events}){
 const options=[];
 function add(code,topic,action){options.push({code,topic,action})}
 const next=events.find(item=>!item.done&&!item.source.startsWith('内部催票节点'));
 if(next)add('filing','申报缴款时点',next.period+' 的'+next.title+'，'+next.dueDate+'（'+next.source+'）。核对电子税务局待办、申报回执和扣款结果。');
 if(e.missingCount)add('collect','真实成本凭证缺口',e.missingCount+' 笔待补凭证，涉及 '+yuan(e.missingFen)+'。从大额开始向实际交易方补取，核对验收、付款与税前扣除年度。');
 if(p.vatType==='general'){
  if(e.pendingCount)add('confirm','待确认进项及资金占用','逐票核对用途及所属期，候选税额合计 '+yuan(e.pendingFen)+'。'+
   (e.possibleSavingFen==null?'完整申报数据未齐，暂不估算税差。':'若本期全部符合抵扣条件，相比暂不抵扣，本期增值税测算最多相差 '+yuan(e.possibleSavingFen)+'。'));
  add('reconcile','销项核对与进项转出','对照未开票收入、销项红冲、不可抵扣用途和留抵余额。跨期到票按实际资格确认，不能把暂时少抵直接算成永久税负。');
 }else if(p.vatType==='small'){
  add('simplified','小规模简易计税及减免','按'+(p.vatCycle==='quarter'?'季':'月')+'核对销售额、免税项目、专票以及放弃减免的适用范围。按实际业务检查优惠资格，进项不作抵扣。');
 }
 if(p.citCycle!=='off'){
  add('annual','汇算与成本归属','复核成本对应项目完工与结转时点。汇算前核实可用扣除凭证，仍不符合条件的请财务核对调增与以后追补。');
  add('benefits','企业所得税优惠核实','分别核实从业人数、资产总额、行业和应纳税所得额。比较预缴与年度汇算，核实可弥补亏损，勿用增值税身份推定所得税优惠。');
 }
 if(p.ad)add('advertising','广告服务计费范围','按合同实质区分制作与发布，核对合规的发布费扣除凭证和当地减征政策。');
 if(p.pit)add('withholding','个税扣缴','核实真实用工关系、支付日期与代扣金额，对照工资、劳务申报记录。');
 return options;
}
const reasons={
 deadline:'临近节点先核对回执',cash:'优先核对本期现金占用',proof:'先补足真实业务依据',policy:'先确认政策适用条件'
};
const exact=(obj,names)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===names.length&&names.every(k=>Object.hasOwn(obj,k));
export async function analyzeTax(dashboard,ask){
 const {periodProfile:p,evidence:e,month,events}=dashboard;
 if(p.vatType==='unknown')fail('请先确认增值税纳税人身份。',409);
 const options=candidates({...dashboard,profile:p}),size=Math.min(3,options.length);
 const format={type:'json_schema',json_schema:{name:'biin_tax_review_v1',strict:true,schema:{
  type:'object',additionalProperties:false,required:['priorities'],properties:{priorities:{type:'array',items:{
   type:'object',additionalProperties:false,required:['code','reason'],properties:{
    code:{type:'string',enum:options.map(o=>o.code)},reason:{type:'string',enum:Object.keys(reasons)}
   }
  }}}
 }}};
 const text=JSON.stringify({month,vatType:p.vatType,vatCycle:p.vatCycle,citCycle:p.citCycle,
  missingCount:e.missingCount,missingFen:e.missingFen,pendingCount:e.pendingCount,pendingFen:e.pendingFen,
  dueFen:e.dueFen,possibleSavingFen:e.possibleSavingFen,
  checkpoints:events.filter(x=>!x.done&&x.days<=30).slice(0,12).map(x=>({title:x.title,days:x.days,source:x.source})),
  options:options.map(({code,topic})=>({code,topic})),reasons});
 let answer;
 try{
  answer=await ask({system:'按中国境内企业的真实业务分析税务核对优先级，金额单位是分。只在 options 中为本账期选出 '+size+
    ' 项不同的合规操作并排序，优先处理临近或未核对的申报、实际凭证缺口、可核实的进项差额。综合纳税身份、金额、时点、可补救性。年度汇算和增值税分开。禁止建议虚构交易、购票或规避申报。不确定的日期与税额只供复核。按 JSON 返回 priorities，每项只含 code 及匹配的 reason 枚举。',text,responseFormat:format,timeout:55000});
 }catch(error){fail('税务分析未完成，请检查豆包连接与授权。账务和申报状态未改变。',error?.status===429?429:422)}
 if(!exact(answer,['priorities'])||!Array.isArray(answer.priorities)||answer.priorities.length!==size)fail('分析结果不完整，请重试。');
 const seen=new Set();
 const lines=answer.priorities.map((row,i)=>{
  const option=options.find(x=>x.code===row?.code);
  if(!option||!exact(row,['code','reason'])||typeof row.reason!=='string'||!Object.hasOwn(reasons,row.reason)||seen.has(row.code))fail('分析结果未通过核对，请重试。');
  seen.add(row.code);
  return (i+1)+'．'+option.topic+' · '+reasons[row.reason]+'\n'+option.action;
 });
 return {analysis:lines.join('\n\n')+'\n\n以上为合规核对建议，实际税额及期限以申报资料和主管机关要求为准。'};
}
