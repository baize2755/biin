import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculate,openingBalance,validateRecord,DEFAULTS} from '../lib/ledger.mjs';
import {openingTransition} from '../lib/opening.mjs';
const settings={...DEFAULTS,kind:'settings',id:'settings',startDate:'2026-11-01'};
const contact={kind:'contact',id:'c',name:'测试客户'};
const project={kind:'project',id:'p',name:'测试项目',code:'P1',completionDate:'2026-12-18',contract:1000,rate:6,budget:200};
const base=[settings,contact,project];
const opening={kind:'opening',id:'opening',month:'2026-11',confirmed:true,
  lines:[
    {account:'1002',debit:1000},
    {account:'1122',debit:200,contactId:'c',projectId:'p'},
    {account:'2202',credit:150,contactId:'c'},
    {account:'1405',debit:100,projectId:'p'},
    {account:'2221i',debit:10},
    {account:'4104',credit:160},
    {account:'4001',credit:1000}
  ],ytd:{6001:500,6401:200,6403:0,6601:0,6602:100,6603:0,6801:50}};
const records=[...base,opening];
const entry=(id,type,amount,rate=0)=>({kind:'entry',id,doc:id,type,amount,date:'2026-11-10',contactId:'c',projectId:'p',rate});
test('期初独立于流水，损益单列，跨年归零，资产负债保持平衡',()=>{
 assert.deepEqual(validateRecord(opening,records),[]);
 const c=calculate(records,'2026-11');
 assert.equal(c.journals.length,0);
 assert.equal(c.balance.bank,100000);
 assert.equal(c.balance.retained,16000);
 assert.equal(c.balance.diff,0);
 assert.equal(c.pl.revenue,0);
 assert.equal(c.pl.cit,0);
 assert.equal(c.ytd.net,15000);
 assert.equal(c.tax.citCumulative,5000);
 assert.equal(c.tax.openingCarry,1000);
 assert.equal(c.tax.input,0);
 assert.equal(c.projects[0].wip,10000);
 assert.equal(c.projects[0].cash,0);
 assert.equal(c.contacts[0].ar,20000);
 assert.equal(c.contacts[0].ap,15000);
 assert.deepEqual(c.balance,openingBalance(records,'2026-11'));
 assert.equal(calculate(records,'2026-10').balance.bank,0);
 const dec=calculate(records,'2026-12');
 assert.equal(dec.pl.cost,10000);
 assert.equal(dec.projects[0].wip,0);
 assert.equal(dec.balance.diff,0);
 assert.equal(dec.balance.retained,8500);
 assert.deepEqual(openingBalance(records,'2027-01'),dec.balance);
 const jan=calculate(records,'2027-01');
 assert.equal(jan.ytd.net,0);
 assert.equal(jan.balance.retained,8500);
 assert.equal(jan.balance.diff,0);
});
test('历史应收应付可核销，不冲入当月收入；留抵可抵后续销项',()=>{
 const c=calculate([...records,entry('r','receive_ar',200),entry('p1','pay_vendor',150)]);
 assert.equal(c.contacts[0].ar,0);
 assert.ok(c.contacts[0].ap===0);
 assert.equal(c.balance.bank,105000);
 assert.equal(c.pl.revenue,0);
 assert.equal(c.projects[0].ar,0);
 const t=calculate([...records,entry('s','sale_bank',212,6)]);
 assert.equal(t.tax.output,1200);
 assert.equal(t.tax.due,200);
 assert.equal(t.balance.vatCarry,0);
 assert.equal(t.pl.revenue,20000);
 assert.equal(t.ytd.revenue,70000);
 assert.equal(t.balance.diff,0);
});
test('历史测算差异不自动倒挤本月费用',()=>{
 const c=calculate([...base,{...opening,ytd:{...opening.ytd,6801:19}}]);
 assert.equal(c.tax.openingCitGap,3100);
 assert.equal(c.pl.cit,0);
 assert.equal(c.ytd.cit,1900);
 assert.equal(c.issues.some(i=>i.text.includes('差额')),true);
});
test('禁止错误精度、方向、重复和缺失明细，禁用期前资金和损益串月',()=>{
 const change=(p)=>validateRecord({...opening,...p},records);
 for(const line of [{account:'1122',debit:20},{account:'1123',credit:10,contactId:'c'},{account:'1002',debit:0.001},{account:'1405',debit:10},{account:'6001',credit:1},{account:'4104',credit:1,debit:1}])assert.ok(change({lines:[line,{account:'4001',credit:1}]}).length);
 assert.ok(change({lines:[...opening.lines,...opening.lines]}).some(s=>s.includes('合并')));
 assert.ok(change({lines:opening.lines.slice(1)}).some(s=>s.includes('借贷不平衡')));
 assert.ok(change({confirmed:false}).length);
 assert.ok(change({month:'2026-01'}).some(s=>s.includes('1 月')));
 assert.ok(change({ytd:{6001:12}}).length);
 assert.ok(change({month:'2027-01'}).length);
 assert.ok(validateRecord({...settings,startDate:'2026-12-01'},records).length);
 assert.ok(validateRecord({...entry('x','receive_ar',20),date:'2026-10-29'},records).length);
});
test('服务端保护期初引用，已有业务、已结账和混合删除均不可覆盖',()=>{
 const ops=[{record:opening}];
 assert.deepEqual(openingTransition(base,records,ops),[]);
 assert.ok(openingTransition(records,base,ops).length);
 assert.ok(openingTransition(records,records.filter(x=>x!==contact),[]).length);
 assert.ok(openingTransition(records,records.filter(x=>x!==project),[]).length);
 for(const kind of ['entry','payroll','taxPeriod','projectReimbursement','close']){
   const previous=[...base,{kind,id:'lock',locked:true}];
   assert.ok(openingTransition(previous,records,ops,'更正').length);
   assert.ok(openingTransition(base,[...records,{kind,id:'x'}],ops).length);
 }
 assert.ok(openingTransition(records,records,ops).length);
 assert.deepEqual(openingTransition(records,records,ops,'更正原表'),[]);
});
test('已完工的历史项目可挂应收，不可重复结转在制成本',()=>{
 const completed={...project,completionDate:'2026-10-29'};
 const archived=[settings,contact,completed,opening];
 assert.deepEqual(validateRecord(completed,archived),[]);
 assert.ok(validateRecord(opening,archived).some(s=>s.includes('启用前已完工')));
 const fixed={...opening,lines:opening.lines.map(l=>l.account==='1405'?{account:'1123',contactId:'c',debit:100}:l)};
 assert.deepEqual(validateRecord(fixed,[settings,contact,completed,fixed]),[]);
});
test('工资不带入历史预扣数据，需要为期前入职员工核实实扣额，未来记录不阻塞早期月结',()=>{
 const employee={kind:'employee',id:'e',name:'测试',joinDate:'2026-01-01'};
 const pay={kind:'payroll',id:'pay',employeeId:'e',gross:3000,month:'2026-12',payDate:'2026-12-08'};
 const requirePit=(pay,month)=>calculate([...records,employee,pay],month).issues.some(i=>i.text.includes('实扣个税'));
 assert.equal(requirePit(pay,'2026-11'),false);
 assert.equal(requirePit(pay,'2026-12'),true);
 assert.equal(requirePit({...pay,actualPit:0},'2026-12'),false);
});
