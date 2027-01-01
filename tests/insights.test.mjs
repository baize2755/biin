import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {initializeStore,OWNER} from '../desktop/store.mjs';
import {createAgencyCRM} from '../cloud/agency-crm.mjs';
import {answerFacts,queryRange} from '../cloud/insight-facts.mjs';
import {createInsights} from '../cloud/insights.mjs';
import {calendarRows} from '../lib/calendar.mjs';
import {taskChange} from '../cloud/calendar.mjs';
import {demoRecords,calculate} from '../lib/ledger.mjs';
const owner={id:'user1',source:'local',roles:['admin'],isWorkspaceOwner:true,permissions:['sales.read','sales.write','sales.approve','project.read','accounts.manage','settings.manage','finance.read','finance.write','procurement.approve']};
const today='2026-12-01';
async function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'biin-query-'));
 const store=initializeStore(dir);
 t.after(()=>{store.close();fs.rmSync(dir,{force:true,recursive:true})});
 const records=demoRecords(),p=records.find(r=>r.kind==='project');
 const crm=createAgencyCRM({store});
 const put=r=>store.sqlite.prepare('INSERT OR REPLACE INTO ledger_records VALUES(?,?,?,?,?)').run(OWNER,r.id,r.kind,JSON.stringify(r),new Date().toISOString());
 const project={kind:'project',id:'p-design',name:'山海设计',status:'制作中',code:'P202'};
 const other={kind:'project',id:'p-another',name:'隐藏设计',status:'制作中',code:'P203'};
 const tasks=taskChange([project],{projectId:project.id,title:'主视觉初稿',phase:'custom',start:'2026-12-01',end:'2026-12-03',assigneeId:owner.id});
 const hold=taskChange([other],{projectId:other.id,title:'隐藏提报',phase:'custom',start:'2026-12-02',end:'2026-12-02',tentative:true});
 for(const x of [...records,project,tasks,other,hold])put(x);
 const lead=(await crm.command(owner,{action:'save_lead',title:'不应传到外部的客户名',notes:'禁止发送的说明',followUpDate:'2026-12-02'})).id;
 const calendar=async()=>({events:calendarRows(store.snapshot().records,[],'',[],true,crm.read(owner))});
 const ask=(text,options={})=>answerFacts({text,calendar,actor:owner,store,today,...options});
 return {ask,store,crm,lead,project,p,calendar,put};
}
test('全局问答 · 跨天排期、本人和暂占、跟进、追问重查以及跨年澄清',async t=>{
 const {ask,store,put}=await fixture(t);
 const result=await ask('12月2号我有没有活？');
 assert.match(result.summary,/你有 1 项已确认/);
 assert.deepEqual(result.cards.slice(0,2).map(c=>[c.kind,c.value]),[['date','12月2日 · 周三'],['count','1 项']]);
 assert.match(result.cards[0].detail,/本人/);
 assert.equal(JSON.stringify(result.stats).includes('主视觉'),false);
 assert.match(result.summary,/另有 1 项安排/);
 assert.match(result.lines.join(' '),/未指定负责人.*暂占/);
 assert.match(result.lines.join(' '),/提醒.*客户名/);
 const plan=store.snapshot().records.find(r=>r.kind==='projectPlan'&&r.projectId==='p-design');
 plan.tasks[0].done=true;
 put(plan);
 const next=await ask('那第二天呢？',{prior:result.context});
 assert.equal(next.period,'2026-12-03');
 assert.match(next.summary,/没查到明确/);
 assert.match(next.notice,/不据此/);
 assert.deepEqual(queryRange('1月2号','2026-12-31',{},'calendar').choices,['2027-01-02','2026-01-02']);
 await assert.rejects(ask('2月31日有活吗'),/日期/);
 const shared=calendarRows(store.snapshot().records,[],'',[],false);
 assert.ok(shared.every(e=>!Object.hasOwn(e,'assigneeId')));
});
test('权限 · 受限员工仅能读取获派项目与获授权排期，不泄露其他项目和财税汇总',async t=>{
 const {ask}=await fixture(t);
 const actor={id:'staff',source:'local',roles:['employee'],permissions:['project.read','project.schedule'],assignedProjects:['p-design']};
 const day=await ask('12月2日有活吗？',{actor});
 assert.match(JSON.stringify(day),/主视觉/);
 assert.doesNotMatch(JSON.stringify(day),/隐藏|客户名/);
 const limited=await ask('进度怎么样',{actor:{...actor,permissions:['project.read']}});
 assert.doesNotMatch(JSON.stringify(limited),/主视觉|隐藏/);
 await assert.rejects(ask('项目进度',{actor,context:{projectId:'p-another'}}),{status:404});
 for(const q of ['回款','税务','线索','分担'])await assert.rejects(ask(q,{actor}),{status:403});
 const own=await ask('本月线索',{actor:{source:'local',id:'rep',permissions:['sales.read']}});
 assert.equal(own.lines.length,0);
});
test('金额 · 付款和收入不同口径，按日、按月、按项目与退款核算',async t=>{
 const {ask,p,put}=await fixture(t);
 const res=await ask('11月回款多少？');
 assert.match(res.summary,/106,000.00/);
 assert.equal(res.cards[0].value,'¥106,000.00');
 assert.equal(res.cards[1].label,'账面应收');
 assert.equal((await ask('11月利润')).cards[0].label,'净利润');
 assert.match(res.lines.join(' '),/100,000.00/);
 assert.match((await ask('11月2日收到多少钱')).summary,/53,000/);
 put({kind:'entry',id:'r',date:'2026-11-02',type:'refund_advance',amount:500,projectId:p.id,contactId:p.contactId});
 assert.match((await ask('11月回款多少',{context:{projectId:p.id}})).summary,/105,500/);
 assert.ok((await ask('这单还有多少钱没回来')).choices.length>0);
 assert.equal((await ask('这单还有多少钱没回来',{context:{projectId:p.id}})).scope.includes(p.code),true);
});
test('受控智能分析 · 默认零调用，授权绑定服务，流式、重放和会话隔离',async t=>{
 const {store,calendar}=await fixture(t);
 let calls=0,binding='local-1',posted,release;
 const gate=new Promise(r=>{release=r});
 const service=createInsights({store,calendar,connection:()=>binding,status:()=>({configured:true,origin:'workspace'}),terms:async()=>({}),
   explain:async({facts,onChunk})=>{calls++;posted=facts;await onChunk('先核对。');await gate;await onChunk('再跟进。')}});
 const session=randomUUID();
 const run=(body,actor=owner,token=session)=>service.handle({actor,session:token,body,verify:async()=>actor});
 const ask=text=>({action:'ask',text,id:randomUUID()});
 await run(ask('帮我分析线索'));
 const settings=await run({action:'settings'});
 assert.equal(settings.enabled,false);assert.equal(calls,0);
 const enabled=await run({...settings,action:'configure',enabled:true,modules:['leads','money']});
 assert.deepEqual(enabled.modules,['leads']);
 await run(ask('帮我分析11月收入'));assert.equal(calls,0);
 const req=ask('优先跟进哪些线索？不要传 12345678900 和备注里的内容');
 const r=await run(req);
 assert.equal(r.running,true);await new Promise(r=>setImmediate(r));
 assert.equal(calls,1);
 assert.doesNotMatch(JSON.stringify(posted),/电话|123456|客户名|说明|内容|工作室|owner/);
 assert.equal((await run(req)).id,req.id);assert.equal(calls,1);
 const read={action:'read',id:req.id,offset:0};
 await assert.rejects(run(read,owner,'another'),{status:404});
 const first=await run(read);assert.equal(first.chunk,'先核对。');assert.equal(first.done,false);
 release();
 const second=await run({...read,offset:first.offset});assert.equal(second.chunk,'再跟进。');
 binding='local-2';
 await assert.rejects(run(read),{status:403});
 assert.equal((await run({action:'settings'})).enabled,false);
 await run({action:'forget'});
 await assert.rejects(run(req),{status:409});
});
test('授权 · 撤权、停止与重新登录禁止读取进行中的内容',async t=>{
 const {store,calendar}=await fixture(t);
 const signals=[];
 const service=createInsights({store,calendar,connection:()=>'a',status:()=>({configured:true,origin:'hub'}),terms:async()=>({}),
   explain:({cancel})=>new Promise(r=>{signals.push(cancel);cancel.addEventListener('abort',r,{once:true})})});
 const session=randomUUID();
 const run=(body,actor=owner)=>service.handle({actor,session,body,verify:async()=>actor});
 const config={action:'configure',enabled:true,financial:true,origin:'hub',modules:['money'],revision:0};
 await assert.rejects(run(config,{...owner,isWorkspaceOwner:false}),{status:403});
 await run(config);
 const ask=async()=>{const id=randomUUID();await run({action:'ask',text:'请帮我分析回款',id});await new Promise(r=>setImmediate(r));return id};
 const first=await ask();await run({action:'stop',id:first});assert.ok(signals[0].aborted);
 const next=await ask();
 await assert.rejects(run({action:'read',id:next},{...owner,permissions:['project.read']}),{status:403});
 assert.ok(signals[1].aborted);
 const last=await ask();await run({...config,enabled:false,revision:1});assert.ok(signals[2].aborted);
 await assert.rejects(run({action:'read',id:last}),{status:404});
});

test('日期理解 · 年月、跨年、周末、中文日期、日区间、追问不丢失年份',async t=>{
 const {ask}=await fixture(t);
 const range=(q,a={})=>queryRange(q,today,a,'calendar');
 assert.deepEqual(range('2026-12'),{from:'2026-12-01',to:'2026-12-31',period:'2026-12'});
 assert.equal(range('十二月二十日').from,'2026-12-20');
 assert.equal(range('下个星期三').from,'2026-12-09');
 assert.equal(range('星期天').from,'2026-12-06');
 assert.equal(range('本周末').from,'2026-12-05');
 assert.equal(range('下个月5号').from,'2027-01-05');
 assert.equal(range('上一个月').period,'2026-11');
 assert.equal(range('下一月').period,'2027-01');
 assert.equal(range('二〇二七年一月五日').from,'2027-01-05');
 assert.equal(range('最近两周').period,'2026-11-18 至 2026-12-01');
 assert.equal(range('未来七天').period,'2026-12-01 至 2026-12-07');
 assert.equal(range('上周五到本周二').period,'2026-11-27 至 2026-12-01');
 assert.equal(range('下一个周一到周五').period,'2026-12-07 至 2026-12-11');
 assert.equal(range('去年十月至十一月').period,'2025-10-01 至 2025-11-30');
 assert.equal(range('上月到这个月').period,'2026-11-01 至 2026-12-31');
 assert.equal(range('11月20日到今天').to,today);
 assert.equal(range('从昨天到大后天').period,'2026-11-30 至 2026-12-04');
 assert.equal(range('去年12月20日至今年1月20日').period,'2025-12-20 至 2026-01-20');
 assert.throws(()=>range('12月到11月'),/早于/);
 assert.equal(range('12月1到3号').to,'2026-12-03');
 assert.equal(range('2026-12-30至2027-01-02').to,'2027-01-02');
 assert.equal(range('近7天').from,'2026-11-25');
 assert.equal(range('上季度').to,'2026-09-30');
 assert.throws(()=>range('2月3到2号'),/早于/);
 const selected=await ask('2027年1月2号有活吗？');
 assert.equal((await ask('那3号呢？',{prior:selected.context})).period,'2027-01-03');
 const ambiguous=await ask('一月二号有没有活');
 assert.equal(ambiguous.choices.length,2);
 assert.equal((await ask(ambiguous.choices[0].text)).period,'2027-01-02');
 await assert.rejects(ask('P20回款多少'),{status:404});
 await assert.rejects(ask('P202与P20的回款'),{status:404});
 const pick=await ask('P202和P203的进度');
 assert.equal(pick.choices.length,2);
 for(const choice of pick.choices) {
    const selected=await ask(choice.text,{context:{projectId:choice.projectId}});
    assert.equal(selected.scope,choice.label);
    assert.equal(selected.choices.length,0);
 }
 assert.equal((await ask('P202 12月2号有没有活')).period,'2026-12-02');
});
test('经营数字 · 原文、卡片与比较月份一致，区分月末余额、实收和净利',async t=>{
 const {ask}=await fixture(t);
 const res=await ask('本月比上月回款少了多少？');
 assert.equal(res.period,'2026-12');
 const diff=res.cards.find(c=>c.label==='客户实收变化');
 assert.equal(diff.value,'¥-106,000.00');
 assert.match(diff.detail,/2026-11/);
 assert.equal(res.stats.对比期实收,10600000);
 assert.equal((await ask('本月比上月利润变化？')).cards.at(-1).value,'¥-17,730.00');
 const profit=await ask('11月赚了多少？');
 assert.equal(profit.cards[0].label,'净利润');
 assert.match(profit.summary,/17,730.00/);
 assert.equal((await ask('那上月呢？',{prior:profit.context})).cards[0].label,'净利润');
 assert.equal((await ask('十二月',{prior:profit.context})).cards[0].label,'净利润');
 const byProject=await ask('P202 11月实付');
 const next=await ask('换成十二月',{prior:byProject.context});
 assert.equal(next.period,'2026-12');
 assert.equal(next.context.projectId,'p-design');
 assert.equal(next.context.focus,'paid');
 assert.equal((await ask('工作室整体回款呢？',{prior:byProject.context})).context.projectId,undefined);
 assert.equal((await ask('11月营业收入')).cards[0].label,'确认收入');
 assert.equal((await ask('本季度收入')).cards[0].value,'¥100,000.00');
 assert.equal((await ask('今天的利润')).cards.length,0);
 for(const q of ['11月应收','11月银行余额','11月应付','11月付款','11月毛利','本月比上月回款少了多少','这季度回了多少钱']){
    const r=await ask(q);
    assert.ok(r.cards.length>=3,q);
    const raw=[r.summary,...r.lines].join(' ');
    for(const c of r.cards)assert.ok(raw.includes(c.value),q+' 没有列出 '+c.label);
 }
});


test('催票 · 对照凭证日期和销售合同的有效票，原文有依据，分析不带对方名称',async t=>{
 const {ask,p,put,store}=await fixture(t);
 const s=store.snapshot().records.find(r=>r.kind==='settings');
 put({...s,taxReminders:{vatType:'general',vatCycle:'month',citCycle:'quarter',leadDays:7,pit:true,ad:false,stamp:false,dates:{},done:{}}});
 const missing={kind:'entry',id:'missing',date:today,type:'vendor_bank',doc:'提前制作',amount:7100,merchant:'仅在本地显示的供应商',evidence:'待补'};
 put(missing);put({...missing,id:'old',date:'2026-11-19'});
 const res=await ask('本月要催哪些票？');
 assert.equal(res.cards[0].value,'1 笔');
 assert.equal(res.cards[1].value,'¥7,100.00');
 assert.match(res.lines[0],/本地显示的供应商/);
 assert.doesNotMatch(JSON.stringify(res.stats),/供应商|提前制作/);
 assert.equal(res.sources[0].id,'evidence');
 assert.equal(res.sources[0].month,'2026-12');
 assert.match(res.notice,/往期/);
 const c={kind:'contract',role:'乙方',id:'sale',projectId:p.id,name:'包装设计',status:'已签署',amount:20000};
 put(c);put({...c,id:'draft',status:'草稿'});put({...c,id:'buyer',role:'甲方'});
 const inv={kind:'contractEvent',date:today,contractId:c.id,id:'i1',eventType:'invoice',color:'蓝字',status:'有效',amount:12500};
 put(inv);put({...inv,id:'i2',status:'作废'});put({...inv,id:'i3',color:'红字',amount:500});
 const gap=await ask('有多少合同待开票？');
 assert.equal(gap.cards[0].value,'¥8,000.00');
 assert.equal(gap.cards[1].value,'1 份');
 assert.match(gap.lines[0],/包装设计/);
 assert.doesNotMatch(JSON.stringify(gap.stats),/包装/);
});


test('商务复盘 · 按上海结果日期计算中选率，分组不泄露客户或重复加总投入',async t=>{
 const {ask,lead,store,p}=await fixture(t);
 const c={id:'brand',name:'私有品牌客户'};
 store.sqlite.prepare('INSERT INTO agency_crm_clients VALUES(?,?,?,?)').run(c.id,c.id,JSON.stringify(c),today);
 function opp(id,stage,closedAt,l,project=null){
   const data={title:id,stage,clientId:c.id,categoryId:'packaging',followUpDate:'2026-08-05',leadId:l,closedAt};
   store.sqlite.prepare('INSERT INTO agency_crm_opportunities VALUES(?,?,?,?,?,?,?)').run(id,c.id,owner.id,stage,project,JSON.stringify(data),today);
 }
 opp('old','lost','2026-11-30T12:00:00Z','oldLead');
 opp('lost','lost','2026-11-30T16:10:00Z',lead);
 opp('won','won','2026-12-01T03:00:00Z','converted',p.id);
 opp('open','proposal','','consider');
 const rate=await ask('本月中标率？');
 assert.equal(rate.cards[0].value,'50.0%');
 assert.match(rate.lines[0],/私有品牌客户/);
 assert.doesNotMatch(JSON.stringify(rate.stats),/私有/);
 assert.equal((await ask('那上月呢？',{prior:rate.context})).cards[0].value,'0.0%');
 const readPitch=async args=>{
   assert.equal(args.audience,'local');assert.equal(args.kind,'list');
   return {items:[{id:'p-shared',code:'local',owner:'local',partner:true,source:lead,mine:{share:600000,service:200000}}]};
 };
 const res=await ask('本月按业务类型复盘未中选投入',{readPitch});
 assert.match(res.lines[0],/包装设计/);
 assert.deepEqual(res.cards.map(x=>x.value),['50.0%','¥6,000.00','¥106,000.00']);
 assert.doesNotMatch(JSON.stringify(res.stats),/包装|私有/);
 const personal=await ask('这周要交哪几份方案，各投了多少钱？',{readPitch});
 assert.equal(personal.cards[0].value,'¥6,000.00');
 assert.doesNotMatch(JSON.stringify(personal.stats),/客户名/);
 const actor={source:'local',id:'other',permissions:['sales.read']};
 assert.equal((await ask('中选率',{actor})).cards[0].value,'样本不足');
 await assert.rejects(ask('按客户复盘未中选投入',{actor,readPitch}),{status:403});
 await assert.rejects(ask('线索进展',{context:{leadId:lead},actor}),{status:404});
});
test('投标试算 · 最多可再承诺的金额与合伙人承担分列，不写账也不外发假设值',async t=>{
 const {ask,store}=await fixture(t);
 const shares=[{code:'me',bps:6000},{code:'b',bps:1000},{code:'d',bps:3000}];
 const reel={state:'active',budgetCents:1000000,shares,amounts:[480000,80000,240000],spent:800000,reserved:800000};
 const item={id:'source',code:'me',title:'提案',updated:'2026-12-01T03:12:12Z',partner:true,stage:'waiting',rounds:[reel],
    estimated:70000,spent:800000,reserved:800000,remaining:200000,display:{headings:[]},
    mine:{share:480000,paid:0,due:480000,sent:0,received:0,service:0,collected:0}};
 const context={pitch:{id:'source',audience:'network'}};
 const readPitch=async x=>{assert.equal(x.kind,'detail');return {item}};
 const before=store.revision();
 const res=await ask('报价10万，执行成本6万，再做2000元样片，还有多少预算？',{context,readPitch});
 assert.deepEqual(res.cards.map(x=>x.value),['¥30,000.00','¥32,000.00','¥2,000.00','¥0.00','¥1,200.00']);
 assert.equal(res.stats,undefined);
 const high=await ask('再花3000块会超预算吗',{prior:res.context,readPitch});
 assert.equal(high.cards.at(-1).tone,'attention');
 assert.equal(high.cards.at(-1).value,'¥1,000.00');
 assert.equal((await ask('已经花了多少钱？',{context,readPitch})).cards[0].value,'¥8,000.00');
 assert.equal((await ask('我方承担多少？',{context,readPitch})).cards[0].value,'¥4,800.00');
 assert.equal((await ask('我方垫付了多少？',{context,readPitch})).cards[0].label,'我方已垫付');
 assert.equal((await ask('我方服务费多少？',{context,readPitch})).cards[0].value,'¥0.00');
 item.mine.service=200000;
 assert.equal((await ask('我方服务费多少？',{context,readPitch})).cards[0].value,'¥2,000.00');
 const noLocal=await ask('前期成本多少？',{context:{leadId:'lead'},readPitch:async()=>({items:[],available:true})});
 assert.equal(noLocal.cards.length,0);
 assert.match(noLocal.prompts[0],/协作网络/);
 assert.equal(store.revision(),before);
});

test('移动连续对话 · 排期之后问「我上个月的税怎么样」优先切到税务，同时校验财务权限',async t=>{
 const {ask,store,put}=await fixture(t);
 const prior=(await ask('今天有活吗？')).context;
 assert.equal(prior.topic,'calendar');
 const unknown=await ask('我上个月的税怎么样？',{prior});
 assert.equal(unknown.topic,'tax');
 assert.ok(!unknown.sources.some(s=>s.page==='calendar'));
 const settings=store.snapshot().records.find(r=>r.kind==='settings');
 put({...settings,kind:'settings',id:settings?.id||'settings',startDate:'2025-01-01',
  taxReminders:{vatType:'general',vatCycle:'month',citCycle:'quarter',leadDays:7,pit:true,ad:false,stamp:false,dates:{},done:{}}});
 const january='2027-01-01';
 for(const q of ['我上个月的税怎么样？','上个月税怎么样','那上个月的个税呢','上月的税','12月的所得税还有吗？']){
  const result=await ask(q,{prior,today:january,calendar:()=>assert.fail('should not look up schedules')});
  assert.equal(result.topic,'tax',q);
  if(!q.startsWith('12月'))assert.equal(result.period,'2026-12');
  assert.ok(result.cards.some(x=>x.label==='期限内待核对'));
  assert.equal(result.sources[0].page,'tax');
  assert.doesNotMatch(JSON.stringify(result),/本人暂占|本人已确认|工作室其他安排/);
 }
 const last=await ask('我上个月的税怎么样？',{prior,today:january});
 const next=await ask('那本月呢？',{prior:last.context,today:january});
 assert.equal(next.topic,'tax');assert.equal(next.period,'2027-01');
 assert.equal((await ask('明天有活吗？',{prior:next.context})).topic,'calendar');
 assert.equal((await ask('本月含税回款是多少？',{prior})).topic,'money');
 await assert.rejects(ask('我上个月的税怎么样？',{prior,actor:{...owner,permissions:['project.read']}}),{status:403});
});

const projectQuestion='你看一下这个项目的回款还有多少没回来？我需要开发票吗？你整体帮我评估一下吧';
function mockCollections(put,project){
 put({...project,contract:120000});
 const c={kind:'contract',role:'乙方',projectId:project.id,status:'履约中',amount:120000,id:'sale2',name:'绝不发送的合同名称',signDate:'2026-11-06'};
 const cash={kind:'entry',id:'pay2',type:'receive_advance',date:'2026-11-12',projectId:project.id,contractId:c.id,amount:81000};
 const invoice={kind:'contractEvent',id:'invoice2',eventType:'invoice',status:'有效',contractId:c.id,amount:52000,date:'2026-11-21',number:'ABS123',color:'蓝字'};
 for(const r of [c,cash,invoice,{...cash,id:'ref',type:'refund_advance',amount:1000},{...cash,id:'future',date:'2028-10-10'},
    {...invoice,id:'credit',color:'红字',amount:2000},{...invoice,id:'void',status:'作废'},{...invoice,id:'later',date:'2028-01-01'},
    {...c,id:'buyer2',role:'甲方'},{...c,id:'inactive2',status:'草稿'},{...c,id:'upcoming',signDate:'2028-01-01'}])put(r);
 return {cash,c,invoice};
}
test('同一项目同时问回款与开票，扣退款、红字，排除作废及未来记录，不跳去全公司税历',async t=>{
 const {ask,project,put}=await fixture(t);
 const {cash,c}=mockCollections(put,project);
 const context={page:'project',projectId:project.id};
 const f=await ask(projectQuestion,{context,prior:(await ask('今天有活吗？')).context});
 assert.equal(f.topic,'money');
 assert.equal(f.scope,'P202 · 山海设计');assert.equal(f.analyze,true);
 assert.deepEqual(f.requiredModules,['money','tax']);
 assert.equal(f.cards[0].value,'¥40,000.00');
 assert.equal(f.cards[1].value,'¥70,000.00');
 assert.equal(f.cards[2].value,'¥80,000.00');
 assert.match(f.summary,/尚待收款.*开票记录差额.*实际履约/);
 assert.doesNotMatch(JSON.stringify(f),/申报|印花税|山海之外|绝不发送/);
 assert.doesNotMatch(JSON.stringify(f.stats),/山海|2026|P202|ABS|合同名称|说明/);
 assert.equal(f.stats.有效开票净额,5000000);
 const inv=await ask('那我需要开发票吗？',{prior:f.context});
 assert.equal(inv.topic,'tax');assert.equal(inv.scope,f.scope);assert.equal(inv.cards[0].value,'¥70,000.00');
 const next=await ask('这单还有多少没回来？',{prior:inv.context});
 assert.equal(next.scope,f.scope);assert.equal(next.cards[0].value,'¥40,000.00');
 const plain=await ask('这个项目整体情况怎么样？',{context});
 assert.equal(plain.cards.length,0);assert.ok(plain.analyze);assert.match(plain.summary,/主视觉初稿/);
 assert.equal((await ask('待开票的合同有多少？')).cards[0].value,'¥70,000.00');
 assert.equal((await ask(projectQuestion)).choices.length>0,true);
 assert.equal((await ask('P202 要开票吗？')).scope,f.scope);
 assert.equal((await ask('工作室整体回款呢？',{prior:f.context})).scope,'工作室');
 put({...cash,contractId:''});
 const unlinked=await ask(projectQuestion,{context});
 assert.match(unlinked.notice,/分摊/);assert.match(unlinked.summary,/估算/);
 put({...c,status:'草稿'});
 const noContract=await ask(projectQuestion,{context});
 assert.match(noContract.summary,/没有查到已签/);
 assert.equal(noContract.cards.some(c=>c.label.includes('开票')),false);
 for(const permissions of [['project.read'],['finance.read']])
   await assert.rejects(ask(projectQuestion,{context,actor:{...owner,permissions}}),{status:403});
 await assert.rejects(ask(projectQuestion,{context:{projectId:'unknown'}}),{status:404});
});
test('问答来源 · 纯查询不消耗，评估授权完整才送出一次，返回、断流、空回复和本机结果分开',async t=>{
 const {store,calendar,project,put}=await fixture(t);
 mockCollections(put,project);
 const posted=[];
 let behavior='ok';
 const service=createInsights({store,calendar,connection:()=>'binding',status:()=>({configured:true,origin:'hub'}),terms:async()=>({}),
   explain:async({facts,onChunk})=>{posted.push(facts);
     if(behavior==='empty')return;
     await onChunk('先对照回款记录。');
     if(behavior==='fail')throw Error('not for the user');
     await onChunk('再复核开票条款。');}});
 const session=randomUUID();
 const run=body=>service.handle({actor:owner,session,body,verify:async()=>owner});
 const enable=async modules=>run({...await run({action:'settings'}),action:'configure',enabled:true,financial:true,modules});
 const ask=(text,opt={})=>run({action:'ask',id:randomUUID(),text,context:{projectId:project.id},...opt});
 const read=async r=>{
   let offset=0,text='',x;
   do{x=await run({action:'read',id:r.id,offset});text+=x.chunk;offset=x.offset}while(!x.done);
   return {...x,text};
 };
 const question=projectQuestion+'，电话 13912345678，备注绝不发送';
 await enable(['money','projects']);
 const denied=await ask(question);
 assert.equal(denied.analysisState,'local');assert.match(denied.used,/未授权分析税务/);assert.equal(posted.length,0);
 await enable(['money','projects','tax']);
 const simple=await ask('这单还剩多少应收？');
 assert.equal(simple.running,false);assert.equal(posted.length,0);
 const answer=await ask(question);
 assert.equal(answer.analysisState,'running');assert.doesNotMatch(answer.used,/已回复/);
 const result=await read(answer);
 assert.equal(result.analysisState,'complete');assert.match(result.used,/火山方舟 已回复.*柏应中台/);
 assert.match(result.text,/回款记录。再复核/);assert.equal(posted.length,1);
 assert.doesNotMatch(JSON.stringify(posted),/P202|山海|绝不发送|备注|139123|2026|ABS/);
 assert.equal(posted[0].合同开票差额,7000000);
 const replay=await ask(question,{id:answer.id});
 assert.equal(replay.analysisState,'complete');assert.equal(posted.length,1);
 const general=await ask('项目整体情况怎么样？');
 assert.ok(general.running);assert.equal((await read(general)).analysisState,'complete');
 assert.doesNotMatch(JSON.stringify(posted[1]),/回款|收款|账面|开票|项目名|山海|主视觉/);
 for(const mode of ['fail','empty']){
   behavior=mode;
   const r=await ask(question);
   const part=await read(r);
   assert.equal(part.analysisState,'failed');assert.match(part.warning,/未完成/);
   assert.doesNotMatch(JSON.stringify(part),/not for the user|已回复/);
 }
 const noAnswer=await ask('你好');
 assert.deepEqual(noAnswer.cards,[]);
 assert.equal(noAnswer.analysisState,'local');
});

test('口语化追问区分客户欠款、销项发票、进项和不确定的发票方向',async t=>{
 const {ask,put,project}=await fixture(t);
 mockCollections(put,project);
 const context={projectId:project.id};
 for(const q of ['这单还有多少没收？','甲方还欠多少？','目前回款进度呢？','项目还有多少尾款？']){
   const f=await ask(q,{context});
   assert.equal(f.cards[0]?.value,'¥40,000.00',q);
   assert.doesNotMatch(f.summary,/开票/);
 }
 for(const q of ['我们开票还差多少？','发票需要开吗？','要不要给客户开专票？']){
   const f=await ask(q,{context});
   assert.equal(f.cards[0]?.value,'¥70,000.00',q);
   assert.equal(f.topic,'tax',q);
   assert.doesNotMatch(f.summary,/实收|期限/);
 }
 const issued=await ask('给客户开了多少票？',{context});
 assert.equal(issued.cards[0]?.value,'¥50,000.00');
 assert.match(issued.summary,/有效开票净额为 ¥50,000/);
 const both=await ask('发票还差多少？还要收款吗？',{context});
 assert.deepEqual(both.requiredModules,['money','tax']);
 const unknown=await ask('这个项目发票情况怎么样？',{context});
 assert.deepEqual(unknown.choices.map(c=>c.label),['给客户开票','向供应商催票']);
 assert.equal(unknown.choices[0].projectId,project.id);
 assert.equal(unknown.stats,undefined);
 assert.match((await ask('供应商给我开发票了吗？',{context})).summary,/供应商/);
 assert.ok((await ask('所有的项目进度怎么样？',{context})).scope==='工作室');
});
test('财税 · 问期限、明确税种和账套测算走不同口径，未知与小规模不套用一般计税',async t=>{
 const {ask,put,store}=await fixture(t);
 const settings=store.snapshot().records.find(r=>r.kind==='settings');
 const q='上个月要交多少增值税？';
 const unknown=await ask(q);
 assert.equal(unknown.stats,undefined);
 const config={...settings,kind:'settings',id:settings?.id||'settings',startDate:'2025-01-01',
    taxReminders:{vatType:'general',vatCycle:'month',citCycle:'quarter',leadDays:7,pit:true,ad:false,stamp:false,dates:{},done:{}}};
 put(config);
 const f=await ask(q);
 assert.equal(f.stats.增值税测算,calculate(store.snapshot().records,'2026-11').tax.due);
 assert.match(f.summary,/增值税测算/);
 assert.match(f.notice,/申报表/);assert.doesNotMatch(f.summary,/企业所得税|应缴金额/);
 const pit=await ask('本月的个税还有几项申报提醒？');
 assert.match(pit.summary,/个人所得税/);assert.doesNotMatch(pit.lines.join(''),/增值税/);
 assert.match((await ask('本月还要缴多少个税？')).summary,/不能根据提醒推算/);
 put({...config,taxReminders:{...config.taxReminders,vatCycle:'quarter'}});
 assert.match((await ask(q)).summary,/仅本月计提/);
 put({...config,taxReminders:{...config.taxReminders,vatType:'small'}});
 const limited=await ask(q);
 assert.equal(limited.stats,undefined);assert.match(limited.summary,/不适用/);
 assert.equal((await ask('明年1月要交多少增值税？')).stats,undefined);
});

test('追问只延续上次主题和指标，重新读数，改问概况或切到工作室就释放该指标',async t=>{
 const {ask,put,project}=await fixture(t);
 const {cash}=mockCollections(put,project);
 const context={page:'project',projectId:project.id};
 const f=await ask(projectQuestion,{context});
 put({...cash,amount:86000});
 for(const q of ['为什么？','那帮我分析一下吧','那，上个月呢？','再评估一下','那怎么办？']){
   const next=await ask(q,{prior:f.context,context});
   assert.equal(next.topic,'money',q);
   assert.deepEqual(next.requiredModules,['money','tax'],q);
   assert.equal(next.context.projectId,project.id);
   assert.equal(next.cards[0].value,'¥35,000.00');
   if(q.includes('月'))assert.equal(next.period,'截至 2026-11-30');
   else assert.equal(next.analyze,true,q);
 }
 const n=await ask('这个项目整体情况怎么样？',{prior:f.context,context});
 assert.equal(n.topic,'projects');
 assert.ok(!n.stats.项目合同额&&!n.stats.合同开票差额);
 const m=await ask('那工作室整体回款呢？',{prior:f.context,context});
 assert.equal(m.scope,'工作室');assert.equal(m.context.focus,'received');
 const i=await ask('这个项目开过多少票？',{context});
 assert.equal(i.cards[0].value,'¥50,000.00');
 assert.equal((await ask('那上个月呢？',{prior:i.context})).cards[0].value,'¥50,000.00');
 const h=await ask('那还要开多少？',{prior:i.context});
 assert.equal(h.cards[0].value,'¥70,000.00');
 const pr=await ask('这笔钱还差多少？',{context});
 assert.equal((await ask('那全工作室呢？',{context,prior:pr.context})).scope,'工作室');
 await assert.rejects(ask('那为什么？',{prior:f.context,actor:{...owner,permissions:['project.read']}}),{status:403});
});
test('追问税种和时间时保留范围，改口问提醒不续用测算，明确换种类不沿用上次税种',async t=>{
 const {ask,put,store}=await fixture(t);
 const settings=store.snapshot().records.find(r=>r.kind==='settings');
 put({...settings,kind:'settings',id:settings?.id||'settings',startDate:'2025-01-01',
  taxReminders:{vatType:'general',vatCycle:'month',citCycle:'quarter',leadDays:7,pit:true,ad:false,stamp:false,dates:{},done:{}}});
 const prior=(await ask('本月的增值税要交多少？')).context;
 const vat=await ask('那上个月呢？',{prior});
 assert.equal(vat.period,'2026-11');assert.match(vat.summary,/增值税测算/);
 assert.doesNotMatch(vat.summary,/企业所得税/);
 const reason=await ask('为什么呢？',{prior:vat.context});
 assert.equal(reason.period,vat.period);assert.equal(reason.summary,vat.summary);
 const pit=await ask('这个月有几项个税提醒？',{prior:vat.context});
 assert.match(pit.summary,/个人所得税/);assert.doesNotMatch(pit.summary,/测算/);
 const follow=await ask('那上个月呢？',{prior:pit.context});
 assert.match(follow.summary,/个人所得税/);assert.doesNotMatch(follow.lines.join(''),/增值税/);
 const general=await ask('我上个月的税怎么样？',{prior:pit.context});
 assert.match(general.summary,/期限内/);assert.match(general.summary,/增值税测算/);
 assert.equal(general.stats.增值税测算,calculate(store.snapshot().records,'2026-11').tax.due);
 assert.ok(general.lines.length<=3);
});
