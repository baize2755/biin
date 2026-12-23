import {FinanceHighlight} from './JointFinance';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {ArrowDown,ArrowLeft,ArrowRight,ArrowUp,ChevronRight,FileText,Plus,RefreshCw,ShieldAlert,X} from 'lucide-react';
import {projectContractAmounts} from '../lib/project-addons.mjs';
import {budgetSnapshot} from '../lib/partner-budget.mjs';
import {partnershipCostTypes} from '../lib/partnership-reconcile.mjs';
import {splitExpense,splitCents} from '../lib/partnership-money.mjs';
import {CompanyLookup} from './CompanyServices';
import {BudgetEditor,Ratio,Split,Amount,initialBudget,validBudget,cents,money,pct,type Stage,type BudgetDraft} from './PartnershipBudget';

type Member={code:string;name:string;available:boolean};
type Share={code:string;bps:number;budgetCents:number;expectedProfitCents:number;profitCents:number;payoutCents:number;dueCents:number;pendingCents:number;paidCents:number};
type Invoice='pending'|'received'|'none';
type Part={code:string;amountCents:number;state:'due'|'paid'|'verified'};
type Expense={financeId?:string;id:string;title:string;amountCents:number;taxCents:number;invoice:Invoice;ref:string;parts:Part[]};
type Item={financeOpen?:boolean;financeReservedCents?:number;id:string;version:number;projectId:string;owner:string;invitees:string[];current:string;title:string;poolBps:number;remainingBps:number;status:'inviting'|'active'|'cancelled'|'settled';budgetCents:number;revenueCents:number;actualRevenueCents:number;expenseCents:number;stages:Stage[];my:Share;shares:Share[];expenses:Expense[]};
type Entry={id:string;kind:string;projectId:string;type:string;doc:string;invoice?:string;vat?:string|number;amount:string|number;date:string};
type Project={id:string;code?:string;name:string;budget?:string|number;status?:string};
type Context={me:Member;members:Member[];records:any[];orders:any[];onBook?:(job:any)=>void};
type Act=(body:Record<string,unknown>,message:string)=>void;
const states={inviting:'依次邀请中',active:'执行中',settled:'已清分',cancelled:'已取消'};
const invoices={pending:'待补票',received:'已收票',none:'无需开票'};
const payments={due:'待支付',paid:'待核实',verified:'已核实'};
const name=(c:Context,code:string)=>code===c.me.code?'我方':c.members.find(m=>m.code===code)?.name||code;
const risk='按项目总份额分配收益，也按同一比例共担支出及亏损。预计利润不保证，项目份额不授予公司股权。';
const errorText=(e:unknown)=>e instanceof Error?e.message:'网络未返回结果，请刷新后核对。';
const mine=(x:Item)=>x.my.code===x.owner;
const todo=(x:Item)=>x.status==='inviting'&&x.current===x.my.code?'待选份额':x.status==='active'&&x.my.dueCents?'待支付':x.status==='active'&&mine(x)&&x.shares.some(s=>s.pendingCents)?'待核实':'';
const entriesFor=(ctx:Context,x:Item):Entry[]=>ctx.records.filter(e=>e.kind==='entry'&&e.projectId===x.projectId&&partnershipCostTypes.includes(e.type));
const linkedRef=(e:Entry)=>'entry-'+e.id;
const toYuan=(n:number)=>String(n/100);
const rowKey=(x:Item)=>x.id+':'+x.version;
const nonnegative=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<=100_000_000_000;
function validLedger(x:Item){
 if(![x.expenseCents,x.budgetCents,x.revenueCents,x.actualRevenueCents].every(nonnegative)||x.expenseCents>x.budgetCents||
    x.expenses.reduce((sum,e)=>sum+e.amountCents,0)!==x.expenseCents)return false;
 if(!x.shares.every(s=>s.bps>=0&&s.bps<=10000&&[s.paidCents,s.pendingCents,s.dueCents,s.budgetCents].every(nonnegative)))return false;
 if(!mine(x))return x.shares.length===1&&x.shares[0].code===x.my.code;
 if(x.shares.reduce((sum,s)=>sum+s.bps,0)!==10000)return false;
 const limits=splitCents(x.budgetCents,x.shares);
 const spent=x.shares.map(s=>s.pendingCents+s.dueCents+s.paidCents);
 return spent.every((amount,i)=>amount<=limits[i])&&spent.reduce((sum,a)=>sum+a,0)===x.expenseCents;
}
const validPart=(p:Part)=>typeof p?.code==='string'&&Number.isSafeInteger(p.amountCents)&&Object.hasOwn(payments,p.state);
const validShare=(s:Share)=>typeof s?.code==='string'&&[s.bps,s.budgetCents,s.expectedProfitCents,s.profitCents,s.payoutCents,s.dueCents,s.pendingCents,s.paidCents].every(Number.isSafeInteger);
async function request(body:Record<string,unknown>,code:string):Promise<Item[]>{
 const data=await window.filmledger.opc('/partnerships',body);
 const valid=(x:Item)=>typeof x?.id==='string'&&typeof x.title==='string'&&typeof x.owner==='string'&&Object.hasOwn(states,x.status)&&x.my?.code===code&&validShare(x.my)&&
  [x.version,x.remainingBps,x.poolBps,x.revenueCents,x.budgetCents,x.expenseCents,x.actualRevenueCents].every(Number.isSafeInteger)&&Array.isArray(x.invitees)&&x.invitees.every(s=>typeof s==='string')&&
  Array.isArray(x.stages)&&x.stages.every(s=>typeof s?.name==='string'&&Number.isInteger(s.bps))&&Array.isArray(x.shares)&&x.shares.every(validShare)&&
  Array.isArray(x.expenses)&&x.expenses.every(e=>typeof e?.id==='string'&&typeof e.title==='string'&&typeof e.ref==='string'&&Object.hasOwn(invoices,e.invoice)&&Number.isSafeInteger(e.amountCents)&&Number.isSafeInteger(e.taxCents)&&Array.isArray(e.parts)&&e.parts.every(validPart))&&
  validLedger(x);
 if(!Array.isArray(data?.items)||!data.items.every(valid))throw Error('请核对柏应与工作台是否均已升级到支持合伙的版本。');
 return data.items;
}

function Metric({title,amount}:{title:string;amount:number}){
 return <div><small>{title}</small><strong data-loss={amount<0}>{money(amount)}</strong></div>
}
function Agree({children,value,set}:{children:ReactNode;value:boolean;set:(value:boolean)=>void}){
 return <label className="pt-agree"><input type="checkbox" checked={value} onChange={e=>set(e.target.checked)}/><span>{children}</span></label>
}
function Confirm({label,children,confirm,primary=false}:{label:string;children:ReactNode;confirm:()=>void;primary?:boolean}){
 const [open,show]=useState(false);
 return open?<div className="pt-review"><span>{children}</span><div className="pt-actions"><button type="button" className="pt-btn" onClick={()=>show(false)}>取消</button><button type="button" className="pt-btn pt-primary" onClick={()=>{show(false);confirm()}}>确认{label}</button></div></div>:
  <button type="button" className={'pt-btn'+(primary?' pt-primary':'')} onClick={()=>show(true)}>{label}</button>
}

function chooseDraft(ctx:Context,id:string){
 const p=ctx.records.find(r=>r.kind==='project'&&r.id===id);
 const commitment=budgetSnapshot(ctx.orders,ctx.me.code)[id];
 return initialBudget(id,projectContractAmounts(ctx.records).get(id)?.totalCents||0,Math.round(Number(p?.budget||0)*100)+(commitment?.committed||0)+(commitment?.extras||0));
}
function Plan({ctx,items,projectId,seed,canInvite,act,close}:{ctx:Context;items:Item[];projectId:string;seed?:BudgetDraft;canInvite:boolean;act:Act;close:()=>void}){
 const projects:Project[]=ctx.records.filter(p=>p.kind==='project'&&p.status!=='已归档');
 const [draft,setDraft]=useState(()=>seed||chooseDraft(ctx,projectId));
 const [locked,lock]=useState(true);
 const [title,describe]=useState(''),[pool,setPool]=useState(2000),[invitees,order]=useState<string[]>([]);
 const [invite,proceed]=useState(false),[agreed,accept]=useState(false);
 const current=projects.find(p=>p.id===draft.projectId);
 const existing=items.find(x=>x.status!=='cancelled'&&x.owner===ctx.me.code&&x.projectId===draft.projectId);
 const move=(i:number,by:number)=>{const next=[...invitees];next.splice(i,1);next.splice(i+by,0,invitees[i]);order(next);accept(false)};
 const budget=cents(draft.budget),revenue=cents(draft.revenue);
 const valid=!!current&&!existing&&validBudget(draft)&&canInvite&&!locked;
 const people=ctx.members.filter(m=>m.code!==ctx.me.code&&m.available);
 const terms={projectId:draft.projectId,title:title.trim(),invitees,poolBps:pool,revenueCents:revenue,budgetCents:budget,stages:draft.stages.map(s=>({...s,name:s.name.trim()}))};
 return <div className="pt-stack pt-card" data-biin-draft="pending">
  <div className="pt-row"><h3>{invite?'确认项目份额':'项目预算'}</h3><button type="button" className="pt-btn pt-icon" aria-label="关闭预算编辑" onClick={close}><X/></button></div>
  {!invite?<>{!projects.length?<p>请在项目中立项，再回来分析预算。</p>:<>
   <label>工作台项目<select value={draft.projectId} onChange={e=>{lock(true);setDraft(chooseDraft(ctx,e.target.value));order([]);describe('');accept(false)}}>
    <option value="">请选择已立项的项目</option>{projects.map(p=><option key={p.id} value={p.id}>{[p.code,p.name].filter(Boolean).join(' · ')}</option>)}
   </select></label>
   {current&&<BudgetEditor key={draft.projectId} value={draft} onPending={lock} change={next=>setDraft(old=>old.projectId===next.projectId?next:old)}>请复核含税回款、可抵扣进项及已确认采购，按实际现金收支试算。</BudgetEditor>}
   {existing?<p>已有合伙约定，保存本地预算不会改变已发出的条款。</p>:!canInvite?<small>可以独立管理预算。发起合伙需连接协作网络并有发单权限。</small>:
    <button type="button" className="pt-btn pt-primary" disabled={!valid} onClick={()=>{proceed(true);accept(false)}}>下一步 · 邀请合伙人<ArrowRight/></button>}
  </>}</>:<>
   <button type="button" className="pt-btn pt-text" onClick={()=>proceed(false)}><ArrowLeft/>返回预算 · {current?.name}</button>
   <div className="pt-metrics"><Metric title="预计收入" amount={revenue}/><Metric title="共担上限" amount={budget}/><Metric title="预计盈亏" amount={revenue-budget}/></div>
   <label>对外项目名称<input value={title} placeholder="给伙伴看的项目简称" maxLength={120} onChange={e=>{describe(e.target.value);accept(false)}}/></label>
   <div className="pt-row"><strong>开放 {pct(pool)}</strong><span>我方至少保留 {pct(10000-pool)}</span></div>
   <Ratio label="开放项目份额" min={1} bps={pool} onChange={bps=>{setPool(bps);accept(false)}}/>
   <small>先选者从开放份额中认领，后选者只能认领余量。邀请结束后，未分配份额归我方。</small>
   <label>按顺序添加伙伴<select value="" disabled={invitees.length>=20} onChange={e=>{if(e.target.value)order([...invitees,e.target.value]);accept(false)}}>
    <option value="">选择下一位合伙人</option>{people.filter(m=>!invitees.includes(m.code)).map(m=><option key={m.code} value={m.code}>{m.name} · {m.code}</option>)}
   </select></label>
   {!people.length&&<small>当前没有可接收邀请的工作室。</small>}
   {invitees.map((code,i)=><div className="pt-invitee" key={code}>
    <div className="pt-row"><span>{i+1}. {name(ctx,code)} · {code}</span>
     <div className="pt-actions">
      <CompanyLookup scene="risk" keyword={name(ctx,code)} label={'核查合作企业 '+name(ctx,code)} iconOnly/>
      <button className="pt-btn pt-icon" type="button" aria-label={'提前 '+name(ctx,code)} disabled={!i} onClick={()=>move(i,-1)}><ArrowUp/></button>
      <button className="pt-btn pt-icon" type="button" aria-label={'推后 '+name(ctx,code)} disabled={i===invitees.length-1} onClick={()=>move(i,1)}><ArrowDown/></button>
      <button className="pt-btn pt-icon" type="button" aria-label={'移除 '+name(ctx,code)} onClick={()=>{order(invitees.filter(c=>c!==code));accept(false)}}><X/></button>
     </div>
    </div>
   </div>)}
   <div className="pt-risk"><ShieldAlert/>{risk}</div>
   <Agree value={agreed} set={accept}>我接受收益与风险，确认按此顺序发出邀请。柏应及受邀者可见项目简称、预计收入、预算分项与开放份额，合伙人还可见共同费用与票税状态。最终认领完成后份额锁定。</Agree>
   <button type="button" className="pt-btn pt-primary" disabled={!valid||!agreed||!terms.title||!invitees.length||!invitees.every(code=>people.some(m=>m.code===code))} onClick={()=>act({action:'create',...terms,riskAccepted:true},'已发起顺序邀请')}>发起项目合伙</button>
  </>}
 </div>
}

function Claim({x,act}:{x:Item;act:Act}){
 const [bps,choose]=useState(Math.min(1000,x.remainingBps)),[agreed,accept]=useState(false);
 const cap=Math.ceil(x.budgetCents*bps/10000);
 return <div className="pt-stack pt-card">
  <div className="pt-row"><h3>认领 {pct(bps)}</h3><span>当前可选 {pct(x.remainingBps)}</span></div>
  <Ratio label="认领项目份额" min={1} max={x.remainingBps} bps={bps} onChange={n=>{choose(n);accept(false)}}/>
  <small>选择的是整个项目的百分比。其余 {pct(x.remainingBps-bps)} 会流转给下一位或归还发起人。</small>
  <div className="pt-metrics">
   <Metric title="我的预计利润" amount={Math.round((x.revenueCents-x.budgetCents)*bps/10000)}/>
   <Metric title="最多需共担" amount={cap}/><Metric title="零回款且预算用尽" amount={-cap}/>
  </div>
  <div className="pt-risk"><ShieldAlert/>{risk}</div>
  <Agree value={agreed} set={accept}>我已核对分项与风险，同意认领 {pct(bps)}，并按约定共担费用。金额按分取整，以最终清单为准。</Agree>
  <div className="pt-actions">
   <button className="pt-btn pt-primary" type="button" disabled={!agreed} onClick={()=>act({action:'claim',bps,riskAccepted:true},'已确认认领')}>确认认领 {pct(bps)}</button>
   <Confirm label="谢绝邀请" confirm={()=>act({action:'decline'},'已谢绝邀请')}>放弃本次认领机会，继续流转。</Confirm>
  </div>
 </div>
}

function InvoiceForm({invoice,setInvoice,tax,setTax}:{invoice:Invoice;setInvoice:(v:Invoice)=>void;tax:string;setTax:(v:string)=>void}){
 return <div className="pt-pair"><label>发票状态<select value={invoice} onChange={e=>setInvoice(e.target.value as Invoice)}>{Object.entries(invoices).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
  <Amount label="已含税额（元）" value={tax} onChange={setTax}/></div>
}
function AddExpense({ctx,x,act}:{ctx:Context;x:Item;act:Act}){
 const [title,describe]=useState(''),[amount,set]=useState(''),[tax,setTax]=useState('0'),[invoice,mark]=useState<Invoice>('pending'),[ref,link]=useState('');
 const [review,show]=useState(false);
 const entries=entriesFor(ctx,x).filter(e=>!x.expenses.some(exp=>exp.ref===linkedRef(e)));
 const row=entries.find(e=>linkedRef(e)===ref);
 function choose(v:string){
  const e=entries.find(r=>linkedRef(r)===v);
  link(v);set(String(e?.amount||''));setTax(String(e?.vat||'0'));mark(e?.invoice?'received':'pending');describe('');
 }
 const amountCents=cents(amount),taxCents=cents(tax);
 const valid=amountCents>0&&amountCents<=x.budgetCents-x.expenseCents&&taxCents>=0&&taxCents<=amountCents&&(!ref||!!row&&cents(String(row.amount))===amountCents);
 const split=valid?splitExpense(amountCents,x.expenseCents,x.budgetCents,x.shares,x.shares.map(s=>s.dueCents+s.pendingCents+s.paidCents)):[];
 return <details className="pt-card" data-biin-draft={title||ref||amount||tax!=='0'||invoice!=='pending'?'pending':undefined}><summary><Plus/>录入共同开支<ChevronRight/></summary>
 <div className="pt-stack">
  <label>关联本项目费用流水<select value={ref} onChange={e=>choose(e.target.value)}>
   <option value="">直接录入共同费用</option>{entries.map(e=><option key={e.id} value={linkedRef(e)}>{e.date} · {e.doc} · {money(cents(String(e.amount)))}</option>)}
  </select></label>
  {row&&<small>本地单号 {row.doc} · {row.invoice?'发票 '+row.invoice:'未记录票号'}，请核实票税。发票原件和票号不共享。</small>}
  <div className="pt-pair"><label>对外费用名称<input maxLength={120} value={title} placeholder="例如 场地租用" onChange={e=>describe(e.target.value)}/></label>
   <Amount label="含税总额（元）" value={amount} onChange={set} readOnly={!!row}/></div>
  <InvoiceForm invoice={invoice} setInvoice={mark} tax={tax} setTax={setTax}/>
  <small>可用预算 {money(x.budgetCents-x.expenseCents)}。已含税额不重复扣减。请勿再次分摊已录入的费用。</small>
  {amountCents>x.budgetCents-x.expenseCents&&<div role="alert">超出共同预算，不能生成待支付款。</div>}
  {taxCents>amountCents&&<div role="alert">税额不能高于含税总额。</div>}
  {valid&&<div className="pt-breakdown">{x.shares.map((s,i)=><div key={s.code} className="pt-row"><span>{name(ctx,s.code)} · {pct(s.bps)}</span><b>{money(split[i])}</b></div>)}</div>}
  {review&&valid&&title.trim()?<div className="pt-review"><span>确认向合伙人公开「{title.trim()}」{money(amountCents)} 及票税状态？将按上表产生待支付款，金额确认后不能撤回。不会自动转账或入账。</span>
   <div className="pt-actions"><button className="pt-btn" type="button" onClick={()=>show(false)}>返回核对</button><button className="pt-btn pt-primary" type="button" onClick={()=>act({action:'expense',title:title.trim(),amountCents,invoice,taxCents,ref},'已生成共担明细')}>确认分摊</button></div></div>:
   <button className="pt-btn pt-primary" type="button" disabled={!valid||!title.trim()} onClick={()=>show(true)}>核对分摊</button>}
 </div></details>
}

function Bill({row,ctx,x,act}:{row:Expense;ctx:Context;x:Item;act:Act}){
 const [tax,set]=useState(toYuan(row.taxCents)),[invoice,mark]=useState(row.invoice);
 const taxCents=cents(tax),owner=mine(x),editable=owner&&x.status==='active';
 if(row.financeId)return <article className="pt-bill"><div className="pt-row"><b>{row.title}</b><b>{money(row.amountCents)}</b></div>
  <small>{invoices[row.invoice]} · {row.parts.some(p=>p.state!=='verified')?'资金核对中':'已核实'} · 在「资金与收益」处理</small></article>;
 const entry=owner&&row.ref?entriesFor(ctx,x).find(e=>linkedRef(e)===row.ref):undefined;
 return <article className="pt-stack pt-bill">
  <div className="pt-row"><b>{row.title}</b><b>{money(row.amountCents)}</b></div>
  <small>{invoices[row.invoice]} · 已含税额 {money(row.taxCents)}</small>
  {owner&&row.ref&&<div className="pt-row">{entry?<>
   <small>{entry.doc} · {entry.invoice?'发票 '+entry.invoice:'待核实票号'}{cents(String(entry.amount))!==row.amountCents?' · 金额发生变化，请复核':''}</small>
   {ctx.onBook&&<button className="pt-btn pt-text" type="button" onClick={()=>ctx.onBook?.({linkedEntry:entry.id,projectId:x.projectId})}><FileText/>打开流水</button>}
  </>:<small>关联业务号 {row.ref} · 请在财务中核对</small>}</div>}
  {editable&&<details><summary>更新票税状态<ChevronRight/></summary><div className="pt-stack">
   <InvoiceForm invoice={invoice} setInvoice={mark} tax={tax} setTax={set}/>
   <button type="button" className="pt-btn" disabled={!(taxCents>=0&&taxCents<=row.amountCents)||invoice===row.invoice&&taxCents===row.taxCents} onClick={()=>act({action:'invoice',expenseId:row.id,invoice,taxCents},'已更新票税状态')}>保存票税状态</button>
  </div></details>}
  {row.parts.map(p=><div className="pt-row" key={p.code}>
   <span>{name(ctx,p.code)} · {money(p.amountCents)} · {payments[p.state]}</span>
   {x.status==='active'&&!owner&&p.state==='due'&&<Confirm label="登记已支付" confirm={()=>act({action:'pay',expenseId:row.id},'已提交付款记录，待发起人核实')}>已在线下向 {name(ctx,x.owner)} 支付 {money(p.amountCents)}？此操作只登记状态。</Confirm>}
   {editable&&(p.state==='paid'||p.code===x.owner&&p.state==='due')&&<Confirm label={p.code===x.owner?'核实我方支付':'核实收款'} confirm={()=>act({action:'verify',expenseId:row.id,code:p.code},'已完成核实')}>请核实 {name(ctx,p.code)} 的 {money(p.amountCents)} 已支付，确认后纳入清分。</Confirm>}
  </div>)}
 </article>
}
function Settle({ctx,x,act}:{ctx:Context;x:Item;act:Act}){
 const [revenue,set]=useState(''),[approved,accept]=useState(false);
 const net=cents(revenue);
 const ready=!x.financeOpen&&x.expenses.every(e=>e.invoice!=='pending'&&e.parts.every(p=>p.state==='verified'));
 const payouts=Number.isSafeInteger(net)?splitCents(net,x.shares):[];
 return <details className="pt-card"><summary>结算与清分<ChevronRight/></summary>
  <div className="pt-stack">
   {x.financeOpen?<p>请先在「资金与收益」完成相关审批、付款、预付结转与到账核实。</p>:!ready?<p>请先核实所有分摊付款，并处理待补票事项。</p>:<>
    <Amount label="实际净回款（元）" value={revenue} onChange={v=>{set(v);accept(false)}}/>
    <small>先扣除尚未列入共同费用的项目税费。不要再次扣除已分摊的费用。零回款请填 0。</small>
    {payouts.length>0&&<>
     <div className="pt-row"><b>项目实际盈亏</b><strong data-loss={net<x.expenseCents}>{money(net-x.expenseCents)}</strong></div>
     {x.shares.map((s,i)=><div key={s.code} className="pt-row"><span>{name(ctx,s.code)} · 应分 {money(payouts[i])}</span><b data-loss={payouts[i]<s.paidCents}>利润 {money(payouts[i]-s.paidCents)}</b></div>)}
     <Agree value={approved} set={accept}>回款与共同支出已核实，各方已在线下确认分配结果。确认清分将锁定本项目费用和结算金额，不会自动转账或报税。</Agree>
     <button type="button" disabled={!approved} className="pt-btn pt-primary" onClick={()=>act({action:'settle',actualRevenueCents:net},'已锁定结算清单')}>确认清分并锁定</button>
    </>}
   </>}
  </div>
 </details>
}

function Detail({x,ctx,act,close}:{x:Item;ctx:Context;act:Act;close:()=>void}){
 const owner=mine(x),settled=x.status==='settled',tentative=x.status==='inviting';
 const tax=x.expenses.reduce((sum,e)=>sum+e.taxCents,0);
 return <div className="pt-stack">
  <div className="pt-row">
   <button type="button" className="pt-btn pt-text" onClick={close}><ArrowLeft/>合伙项目</button>
   <small>{states[x.status]} · V{x.version}</small>
  </div>
  <section className="pt-card pt-stack">
   <div className="pt-row"><h3>{x.title}</h3><small>发起人 · {name(ctx,x.owner)}（{x.owner}）</small></div>
   <div className="pt-metrics">
    <Metric title="预计项目收入" amount={x.revenueCents}/><Metric title="共担预算" amount={x.budgetCents}/>
    <Metric title="预计项目盈亏" amount={x.revenueCents-x.budgetCents}/>
   </div>
   {!!x.stages.length&&<Split stages={x.stages} total={x.budgetCents}/>}
   <small>开放 {pct(x.poolBps)} · {tentative?'剩余可选 '+pct(x.remainingBps):x.status==='cancelled'?'本轮未生效':'剩余 '+pct(x.remainingBps)+' 已归还发起人'}</small>
  </section>
  {!tentative&&x.status!=='cancelled'&&<FinanceHighlight bookId={x.id}/>}
  {tentative&&x.current===ctx.me.code?<Claim x={x} act={act}/>:x.status!=='cancelled'&&<>
   <section className="pt-card pt-stack">
    <div className="pt-row"><h3>{owner?'合伙人明细':'我的份额'}</h3>{tentative&&<small>我方暂计，待认领结束锁定</small>}</div>
    {x.shares.map(s=><div className="pt-share" key={s.code}>
     <div className="pt-row"><b>{name(ctx,s.code)} · {pct(s.bps)}</b>
      <strong data-loss={(settled?s.profitCents:s.expectedProfitCents)<0}>{settled?'结算利润':'预计利润'} {money(settled?s.profitCents:s.expectedProfitCents)}</strong>
     </div>
     <small>共担上限 {money(s.budgetCents)}{!tentative&&' · 已核实 '+money(s.paidCents)}{s.pendingCents>0&&' · 待核实 '+money(s.pendingCents)}{s.dueCents>0&&' · 待支付 '+money(s.dueCents)}</small>
     {settled&&<p>应分回款 {money(s.payoutCents)}，含已承担的支出。实际盈亏为应分回款减去已承担支出。</p>}
    </div>)}
    {tentative&&owner&&<><small>第 {x.invitees.indexOf(x.current)+1} / {x.invitees.length} 位，等待 {name(ctx,x.current)} 认领</small>
     <div className="pt-actions"><Confirm label="跳过当前伙伴" confirm={()=>act({action:'skip'},'已跳过该伙伴')}>将跳过 {name(ctx,x.current)}，如果已到最后一位，本轮将结束。</Confirm>
      <Confirm label="撤回整轮" confirm={()=>act({action:'cancel'},'已撤回本轮邀请')}>撤回后，本轮已认领的份额全部失效。</Confirm>
     </div>
    </>}
   </section>
   {!tentative&&<>
    <div className="pt-card pt-stack"><h3>共同开支 · {x.expenses.length} 笔</h3>
     <div className="pt-metrics"><Metric title="已分摊" amount={x.expenseCents}/><Metric title="其中已含税" amount={tax}/>{settled?<Metric title="实际净回款" amount={x.actualRevenueCents}/>:<Metric title="我的待支付" amount={x.my.dueCents}/>}</div>
     <small>按实际现金收支清分，已含税额仅供核对。各方按实际合同、发票与付款核实抵扣、入账及申报。项目盈亏不能直接作应税利润。</small>
     {x.expenses.map(row=><Bill key={row.id} row={row} x={x} ctx={ctx} act={act}/>)}
    </div>
    {owner&&!settled&&<>{x.financeReservedCents?<small>请先在「资金与收益」处理未结款项，再关联其他费用流水。</small>:<AddExpense ctx={ctx} x={x} act={act}/>}<Settle ctx={ctx} x={x} act={act}/></>}
   </>}
  </>}
 </div>
}

export function OfflineBudget({records,close}:{records:any[];close:()=>void}){
 const ctx:Context={records,me:{name:'',code:'',available:false},members:[],orders:[]};
 return <div className="pt-root" data-biin-panel="partnerships">
  <Plan ctx={ctx} items={[]} canInvite={false} projectId="" act={()=>{}} close={close}/>
 </div>
}

export default function Partnerships({ctx,seed,projectId,canInvite,notify,initialId=''}:{ctx:Context;initialId?:string;seed?:BudgetDraft;projectId:string;canInvite:boolean;notify:(message:string)=>void}){
 const [items,set]=useState<Item[]>([]),[selected,open]=useState(initialId),[creating,create]=useState(!!seed&&!initialId);
 useEffect(()=>{if(initialId){open(initialId);create(false)}},[initialId]);
 const [error,warn]=useState(''),[busy,wait]=useState(false),[loaded,ready]=useState(false);
 const serial=useRef(0),writing=useRef(false),last=useRef({json:'',id:''});
 const focused=items.find(x=>x.id===selected);
 const errorBox=useRef<HTMLDivElement>(null);
 const me=ctx.me.code;
 async function load(body:Record<string,unknown>={action:'list'},message=''){
  if(writing.current)return;
  const isWrite=body.action!=='list';
  writing.current=isWrite;
  const stamp=++serial.current;warn('');wait(true);
  try{
   if(isWrite){
    const json=JSON.stringify(body);
    if(last.current.json!==json)last.current={json,id:crypto.randomUUID()};
    body={...body,requestId:last.current.id};
   }
   const data=await request(body,me);
   if(serial.current!==stamp)return;
   set(data);ready(true);
   if(body.action==='create'){
    create(false);open(data.find(x=>x.projectId===body.projectId&&x.owner===me&&x.status!=='cancelled')?.id||'');
   }
   if(isWrite)window.dispatchEvent(new CustomEvent('baice-orders-changed',{detail:{from:'desk'}}));
   if(message)notify(message);
  }catch(e){
   if(serial.current===stamp){warn(errorText(e));requestAnimationFrame(()=>errorBox.current?.scrollIntoView({block:'nearest'}))}
  }finally{writing.current=false;if(serial.current===stamp)wait(false)}
 }
 useEffect(()=>{
  void load();
  const refresh=()=>void load();
  window.addEventListener('biin-funds-update',refresh);
  return ()=>{serial.current++;window.removeEventListener('biin-funds-update',refresh)};
 },[me]);
 const active=items.filter(todo),others=items.filter(x=>!todo(x));
 const title=focused?'合伙详情':creating?'预算与邀请':'合伙项目';
 return <div className="pt-root pt-stack" data-biin-panel="partnerships">
  <div className="pt-row"><h2>{title}</h2><div className="pt-actions">
   <button type="button" className="pt-btn" disabled={busy} onClick={()=>void load()}><RefreshCw/>更新列表</button>
   {!focused&&!creating&&<button className="pt-btn pt-primary" type="button" disabled={busy} onClick={()=>create(true)}><Plus/>{canInvite?'新建合伙':'预算试算'}</button>}
  </div></div>
  {error&&<div role="alert" ref={errorBox}>{error} 请更新列表核实操作结果。</div>}
  <fieldset className="pt-stack" disabled={busy}>
   {creating?<Plan ctx={ctx} items={items} projectId={projectId} seed={seed} canInvite={canInvite&&loaded} close={()=>create(false)} act={(body,msg)=>void load(body,msg)}/>:
    focused?<Detail key={rowKey(focused)} x={focused} ctx={ctx} close={()=>open('')} act={(body,msg)=>void load({id:focused.id,version:focused.version,...body},msg)}/>:
    <>
     <small>按份额分配项目收益和共同支出。固定价格的能力采购仍在「找伙伴」中进行。</small>
     {busy&&<small role="status">正在同步合伙信息…</small>}
     {loaded&&!items.length&&<div className="pt-card pt-stack"><h3>还没有合伙项目</h3><p>先选择项目并分配预算，再依次邀请伙伴。收到的合伙邀请也会显示在这里。</p></div>}
     {[...active,...others].map(x=><button type="button" key={x.id} className="pt-item" onClick={()=>open(x.id)}>
      <span><b>{x.title}</b><small>{name(ctx,x.owner)} 发起 · {states[x.status]}{x.status!=='cancelled'&&x.my.bps>0?' · 我方 '+pct(x.my.bps):''}</small></span>
      <span>{todo(x)?<b className="pt-todo">{todo(x)} {x.my.dueCents?money(x.my.dueCents):''}</b>:x.status!=='cancelled'&&<b>{x.status==='settled'?'结算利润 '+money(x.my.profitCents):'预计利润 '+money(x.my.expectedProfitCents)}</b>}<ChevronRight/></span>
     </button>)}
    </>}
  </fieldset>
 </div>
}
