// Semantic controls shared by web, Android, SwiftUI and ArkUI. Values are converted
// at the studio. The hub validates the resulting typed command independently.
import {fail,obj,str,memberCode} from '../network/protocol.mjs';
export const stages={brief:'需求沟通',proposal:'准备方案',submitted:'已提交',waiting:'待反馈',paused:'暂停',won:'已中选',lost:'未中选',cancelled:'已取消'};
const states={invited:'待接单',accepted:'进行中',rejected:'已拒绝',delivered:'待验收',revision:'待修改',approved:'已验收',estimated:'工时估值',void:'已取消'};
const kinds={member:'网络伙伴',vendor:'外部采购',staff:'内部酬劳',time:'工时估值'};
const operations={create:'发起',terms:'重新约定',approveTerms:'接受约定',declineTerms:'拒绝约定',stage:'更新阶段',comment:'记进展',
  dispute:'提出异议',resolve:'解除异议',link:'关联项目',task:'登记投入',accept:'接单',reject:'拒绝任务',deliver:'提交成果',revise:'要求修改',
  approve:'验收通过',void:'申请取消',pay:'登记付款',refund:'登记退款',transfer:'登记补款',receipt:'确认收付',deny:'退回核对'};
const currency=c=>'¥'+(c/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const input=(key,label,kind='text',value='',required=true,options=[])=>({key,label,kind,value,required,options});
const select=(key,label,options,value)=>input(key,label,'choice',value,true,Object.entries(options).map(([value,label])=>({value,label})));
const flag=label=>input('confirmed',label,'check');
const reason=(name='依据或说明')=>input('note',name,'long');
const due=(key='due',label='日期',date='')=>input(key,label,'date',date,false);
const amount=(v='')=>input('amount','金额（元）','amount',v);
const decimals=(v,label)=>{
  const s=str(v,label,16);
  if(!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,2})?$/.test(s))fail('请核对'+label+'，最多两位小数。');
  const [whole,fraction='']=s.split('.');
  return Number(whole)*100+Number(fraction.padEnd(2,'0'));
};
export function formValues(body){
  if(!body.values)return {};
  const q=obj(body.values),out={};
  for(const key of ['note','title','next','due','stage','assignee','label','scope','vendor','loss']){
    if(q[key]!==undefined)out[key]=q[key];
  }
  for(const key of ['amount','budgetCents','fee'])if(q[key]!=null)out[key]=decimals(q[key],'金额');
  if(q.hours!=null)out.hours=Number(str(q.hours,'工时',5));
  if(q.confirmed!=null)out.confirmed=q.confirmed==='true'||q.confirmed===true;
  if(q.people!=null)out.invitees=str(q.people,'合伙人',400,false).split(/[\n,，;；]+/).filter(s=>s.trim()).map(s=>{
    const m=s.trim().match(/^(\d{6})[\s:：]+(\d+(?:\.\d{1,2})?)%?$/);
    if(!m)fail('每行填柏应号和承担比例，例如 123456 10。');
    return {code:memberCode(m[1]),bps:decimals(m[2],'比例')};
  });
  return out;
}

export function presentPitch(p,code,lead){
  const local=code==='local',creator=!p||p.owner===code,last=p?.rounds.at(-1);
  const group = (kind,label,fields=[],extra={},hint='',section='overview',subject='')=>
    ({kind,label,fields,extra,hint,section,subject});
  const terms=()=>{
    const used=last&&p.tasks.some(t=>t.round===last.id);
    const fields=[];
    if(!p)fields.push(input('title',local?'内部名称':'共享标题（请用代称）','text',local?lead.title.slice(0,100):''));
    fields.push(input('budgetCents',used?'本次追加上限（元）':'现金预算上限（元）','amount',!used&&last?String(last.budgetCents/100):''));
    if(!local)fields.push(input('people','伙伴柏应号及比例，每行一位，例如 123456 10','long',last?.shares.slice(1).map(s=>s.code+' '+s.bps/100).join('\n')||'',false),
      select('loss','未中选或取消时',{'shared':'按比例共担已确认投入','owner':'发起方独自承担'},last?.loss||'shared'));
    if(!p)fields.push(input('next','下一步','text','',false),due('due','截止日期',lead.followUpDate||''));
    fields.push(flag(local?'已核对预算，仅本工作室可见':'已核对共担比例、上限、未中选规则及对外内容'));
    return group(p?'terms':'create',p?used?'追加预算':'调整约定':local?'登记内部投入':'邀请协作',fields,
      local?{loss:'shared',invitees:[]}: {},
      (used?'新约定只适用后续任务，原投入保留。':'')+
      (local?'工时估值与实际采购分开。后续对外协作请勿重复录入。':
        '剩余比例归发起方。只分享此处填写的内容，客户库和内部跟进留在工作室。全部接受后才可支出，服务收款另计。'),'agreement');
  };
  if(!p)return lead&&lead.status!=='archived'?[terms()]:[];
  const partner=p.partner;
  const open=!['won','lost','cancelled'].includes(p.stage);
  const actions=[];
  const add=(...args)=>actions.push(group(...args));
  const pending=p.entries.filter(e=>e.state==='pending');
  const own=p.owner===code;
  const unfinished=p.tasks.some(t=>!['estimated','void','rejected','approved'].includes(t.state));
  const frozen=!!p.issue;
  if(last?.state==='pending'&&p.inviteState==='pending'&&open){
    const i=last.shares.findIndex(s=>s.code===code);
    add('approveTerms','接受约定',[flag('我已核对本轮预算、本人上限和未中选处理方式')],{},
      '本方承担 '+last.shares[i].bps/100+'%，上限 '+currency(last.caps[i])+'。'+
      (last.loss==='shared'?'未中选或取消仍按比例承担。':'未中选或取消由发起方承担。'),'agreement');
    add('declineTerms','拒绝邀请',[reason('拒绝原因')],{},'拒绝后发起方需重新安排。','agreement');
  }
  if(creator&&open&&!frozen){
    if(!unfinished&&!pending.length)actions.push(terms());
    const fields=[select('stage','推进到',stages,p.stage),reason('推进说明'),input('next','下一步','text',p.next,false),due('due','截止日期',p.due)];
    if(!local&&last.state==='active')fields.push(select('assignee','负责人',Object.fromEntries(last.shares.map(s=>[s.code,s.code===code?'我方':s.code])),p.assignee));
    add('stage','更新阶段',fields,{},'中选、未中选或取消会锁定结果。请先处理在途任务，再确认最终结果。','timeline');
    if(last.state==='active'&&p.stage!=='paused'){
      for(const type of ['vendor','member','staff','time']){
        if(type==='member'&&local)continue;
        const fields=[input('label','任务名称'),input('vendor',type==='member'?'承接方柏应号':'人员或供应商代称'),
          input('fee',type==='time'?'估值（元）':'约定服务费（元）','amount')];
        if(type==='time')fields.push(input('hours','用时（分钟）','number'));
        fields.push(input('scope',type==='time'?'工作内容':'交付内容与验收标准','long'),due('due','交付日期'));
        add('task',kinds[type],fields,{type},type==='time'?'只作内部估值，不增加现金共担。':
          '本轮可用 '+currency(p.remaining)+'。交付并验收后纳入分担。'+(type==='member'?'将发给承接方。':''),'tasks');
      }
    }
  }
  if(creator&&p.stage==='won'&&lead?.projectId&&!p.project&&!frozen)
    add('link','确认关联已立项项目',[],{},'沿用批准报价对应的项目。保留原始投入，不自动记账。','overview');
  if(partner&&last?.state==='active'){
    add('comment','记进展',[reason(local?'内部记录':'伙伴可见的进展')],{},'','timeline');
    if(!local){
      if(p.issue?.code===code)add('resolve','解除异议',[reason('处理结果')],{},'','agreement');
      else if(!frozen)add('dispute','提出异议',[reason('需要核对的问题')],{},'核对中暂停任务及收付变更。','agreement');
    }
  }
  for(const t of p.tasks){
    const vendor=t.type==='member'?t.vendor===code:own;
    const task=(kind,label,fields,hint='')=>add(kind,label,fields,{task:t.id},hint,'task',t.id);
    if(frozen||['estimated','void','rejected'].includes(t.state))continue;
    if(t.state==='invited'&&vendor){
      task('accept','接受任务',[],'承接此项服务，验收金额与合伙份额分别核对。');
      task('reject','拒绝任务',[reason()]);
    }
    if(['accepted','revision'].includes(t.state)&&vendor)task('deliver',t.type==='member'?'提交成果':'登记交付',[reason('交付内容或依据')]);
    const busy=pending.some(e=>e.task===t.id||e.kind==='transfer');
    if(t.state==='delivered'&&own&&!busy){
      task('approve','确认验收',[reason('验收依据')],'确认 '+currency(t.fee)+' 纳入约定共担。');
      task('revise','退回修改',[reason('修改要求')]);
    }
    if((own||vendor&&t.state!=='invited')&&t.state!=='approved'&&!t.paid&&!busy&&t.cancelBy!==code)
      task('void',t.cancelBy?'同意取消':'取消任务',[reason('取消原因')],t.state!=='invited'&&t.type==='member'?'接单后取消需双方确认。':'');
    if(partner&&t.state!=='invited'&&!busy&&(t.type!=='member'||t.vendor!==code)){
      const remaining=t.fee-t.paid-t.refunded;
      if(remaining>0)task('pay',t.state==='approved'?'登记垫付':'登记预付',[amount(String(remaining/100)),reason('支付凭据或备注')],'仅登记已发生的付款。网络承接方确认后生效。');
      if(t.paid)task('refund','登记退款',[amount(),reason('退回依据')],t.state==='approved'?'将按退回后的金额重新计算各方分担。':'退回预付款，不改变约定服务费。');
    }
  }
  for(const e of pending.filter(e=>e.to===code)){
    const hint=e.from+' · '+currency(e.amount)+' · '+e.note;
    if(!frozen)add('receipt',e.kind==='refund'?'确认已退回':'确认收到',[reason('确认依据')],{entry:e.id},hint,'payment',e.id);
    add('deny','退回核对',[reason()],{entry:e.id},hint,'payment',e.id);
  }
  if(!local&&partner&&!pending.length&&!frozen&&!p.prepaid&&p.mine?.due>0){
    for(const m of p.people.filter(m=>m.due<0))
      add('transfer','补给 '+m.code,[amount(String(Math.min(p.mine.due,-m.due)/100)),reason('补款凭据')],{to:m.code},'只登记实际垫款的补偿，不重复计算采购。','payments');
  }
  return actions;
}
export function pitchText(p){
  const who=c=>c===p.code?'我方':c;
  const headings=p.rounds.map((r,i)=>({title:'第 '+(i+1)+' 轮 · '+currency(r.budgetCents),
    text:(r.loss==='owner'?'未中选或取消由发起方承担':'未中选或取消仍按比例共担')+'\n'+
      r.shares.map((s,j)=>who(s.code)+'  '+(r.solo?'原比例 ':'')+s.bps/100+'%  '+
        ({pending:'待确认',accepted:'已确认',declined:'已拒绝',cancelled:'已取消'}[s.state])+' · '+(r.state==='active'?'本轮 '+currency(r.amounts[j]):'上限 '+currency(r.caps[j]))).join('\n')}));
  return {
    headings,
    statement:p.people.map(m=>({title:who(m.code)+' · 承担 '+currency(m.share),
      text:'已垫 '+currency(m.paid)+'  已补 '+currency(m.sent)+'  已收补款 '+currency(m.received)+'\n'+
        (m.due<0?'待收回 ':'待承担 ')+currency(Math.abs(m.due))+'  服务费另收 '+currency(m.service)+'  实收 '+currency(m.collected)})),
    tasks:p.tasks.map(t=>({id:t.id,title:t.label+' · '+states[t.state],text:kinds[t.type]+' · '+who(t.vendor)+'  '+currency(t.fee)+
      (t.hours?' · '+t.hours+' 分钟':' · 已付 '+currency(t.paid)+' · 已退 '+currency(t.refunded))+
      (t.due?' · '+t.due:'')+'\n'+t.scope+(t.delivery?'\n交付 · '+t.delivery:'')+(t.proof?'\n验收 · '+t.proof:'')+(t.cancelBy&&t.state!=='void'?'\n待对方确认取消':'')})),
    entries:p.entries.map(e=>({id:e.id,title:({pay:'付款',refund:'退款',transfer:'补款'}[e.kind])+' · '+currency(e.amount),
      text:who(e.from)+(e.kind==='refund'?' ← ':' → ')+(e.to?who(e.to):'线下服务方')+' · '+({pending:'待确认',confirmed:'已确认',denied:'已退回'}[e.state])+'\n'+e.note+(e.response?' · '+e.response:'')})),
    events:p.log.slice().reverse().map(e=>({title:who(e.code)+' · '+(operations[e.kind]||'更新')+(e.stage?' · '+stages[e.stage]:''),
      text:new Date(e.at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})+'  '+(p.tasks.find(t=>t.id===e.task)?.label||'')+
        (e.note?'\n'+e.note:'')+(e.next?'\n下一步 · '+e.next:'')+(e.due?' · '+e.due:'')}))
  };
}
