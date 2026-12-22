import {createContext,useContext,useEffect,useRef,useState,type ReactNode,type FormEvent} from 'react';
import {createPortal} from 'react-dom';
import {ArrowRight,ArrowLeft,ArrowUpRight,ChevronDown,Download,Landmark,Plus,ReceiptText,RefreshCw,Settings2,Sparkles,Wallet,X} from 'lucide-react';
import {money,pct,cents} from './PartnershipBudget';

type Row=Record<string,any>;
type Balance={code:string;name:string;bps:number;advancedCents:number;shareCents:number;dueCents:number;receiveCents:number;pendingCents:number;expectedProfitCents:number;profitCents:number;payoutCents:number};
type Bank={name:string;bank:string;account:string};
type Invoice='pending'|'received'|'none';
type Line={id:string;kind:'call'|'claim';title:string;reason:string;supplier:string;stage:'prepay'|'progress'|'full'|'expense';amountCents:number;invoice:Invoice;invoiceTitle:string;taxCents:number;ref:string;explanation:string;source:string;by:string;state:'pending'|'approved'|'returned'|'rejected';note:string;paid:boolean;vendorRef:string;acceptance?:string;recognized:boolean;evidence:string;fileName:string;createdAt:string;parts:{code:string;amountCents:number}[]};
type Transfer={id:string;from:string;to:string;amountCents:number;state:'pending'|'verified'|'returned';ref:string;createdAt:string};
type Posting={id:string;title:string;hint:string;type:string;amountCents:number;entryId:string;state:'ready'|'posted'|'check'};
type Book={id:string;kind:'partnership'|'order';owner:string;title:string;projectId:string;version:number;status:'active'|'settled';budgetCents:number;revenueCents:number;costCents:number;requestedCents:number;prepaidCents:number;reservedCents:number;my:Balance;balances:Balance[];bank:Bank|null;delegates:string[];limitCents:number;categories:string;lines:Line[];transfers:Transfer[];postings:Posting[]};
type Command=(body:Row)=>Promise<void>;
type Input={book:Book;run:Command;records:Row[]};
type Screen='费用'|'往来'|'本方入账'|'call'|'claim'|'settings';
const invoices={pending:'待补票',received:'已收票',none:'无需开票'};
const stages={prepay:'预付款',progress:'中期款',full:'全款',expense:'报销'};
const states={pending:'待审批',approved:'已通过',returned:'退回补充',rejected:'已拒绝'};
const owner=(b:Book)=>b.owner===b.my.code;
const who=(b:Book,code:string)=>code===b.my.code?'我方':b.balances.find(r=>r.code===code)?.name||code;
const shortDate=(s:string)=>s?.slice(0,10);
const errorText=(e:unknown)=>e instanceof Error?e.message:'未收到结果，请刷新后核对。';
const request=(body:Row)=>window.filmledger.opc('/finance',body);
function readBooks(data:any,code:string){
 if(!code||data?.code!==code||!Array.isArray(data.books)||!data.books.every((b:Book)=>
   b.my?.code===code&&Array.isArray(b.balances)&&Array.isArray(b.lines)&&Array.isArray(b.transfers)&&Array.isArray(b.postings)&&
   [b.version,b.costCents,b.reservedCents,b.my.advancedCents,b.my.receiveCents,b.my.dueCents].every(Number.isSafeInteger)))
   throw Error('请核对工作台与中台版本，并重新同步项目资金。');
 return data.books as Book[];
}
const FinanceContext=createContext<{code:string;open:(id:string,screen?:Screen)=>void}>({code:'',open:()=>{}});
export function JointFinance({children,code,records,onPosted}:{children:ReactNode;code:string;records:Row[];onPosted:()=>void}){
 const [active,set]=useState<{id:string;screen:Screen;code:string}>();
 useEffect(()=>{
  set(current=>current?.code===code?current:current&&!current.code&&!current.id?{...current,code}:undefined);
 },[code]);
 return <FinanceContext.Provider value={{code,open:(id,screen='费用')=>set({id,screen,code})}}>
  {children}
  {active?.code===code&&createPortal(<FinanceDialog key={code} {...active} records={records} close={()=>set(undefined)} onPosted={onPosted}/>,document.body)}
 </FinanceContext.Provider>
}
export function useOpenFunds(){return useContext(FinanceContext).open}
function Figures({items}:{items:[string,number][]}){
 return <div className="jf-figures">{items.map(([label,value])=><div key={label}><small>{label}</small><b>{money(value)}</b></div>)}</div>
}
function Hero({book:b}:{book:Book}){
 const partnership=b.kind==='partnership',final=b.status==='settled',m=b.my;
 const main=partnership?(final?m.profitCents:m.expectedProfitCents):b.revenueCents;
 return <div className="jf-hero">
  <div className="jf-row"><span>{partnership?(final?'我的结算利润':'我的预计利润'):'约定委托费'}</span>
   <span className="jf-chip">{partnership?'我的份额 '+pct(m.bps):owner(b)?'委托方':'承接方'}</span></div>
  <strong>{money(main)}</strong>
  <Figures items={[['我方已垫付',m.advancedCents],['待补款',m.dueCents],['待收回',m.receiveCents]]}/>
  {m.pendingCents>0&&<small>其中 {money(m.pendingCents)} 待核实到账，请勿重复汇款</small>}
 </div>
}
// Read only on a visible detail view. Do not retain financial data when switching workspaces.
export function FinanceHighlight({projectId,bookId,local}:{projectId?:string;bookId?:string;local?:{profit:number;cash:number;cost:number;month:string}}){
 const {code,open}=useContext(FinanceContext);
 const [state,set]=useState<{books:Book[];error?:string}>();
 const [index,pick]=useState(0);
 useEffect(()=>{
  if(!code){set(undefined);return}
  let seq=0;
  set(undefined);pick(0);
  const refresh=()=>{
   const token=++seq;
   request({action:'list'}).then((data:unknown)=>{
    if(token!==seq)return;
    const books=readBooks(data,code).filter(b=>bookId?b.id===bookId:b.projectId===projectId)
     .sort((a,b)=>Number(b.kind==='partnership')-Number(a.kind==='partnership'));
    set({books});
   }).catch((e:unknown)=>{if(seq===token)set({books:[],error:errorText(e)})})
  };
  refresh(); window.addEventListener('biin-funds-update',refresh);
  return ()=>{seq++;window.removeEventListener('biin-funds-update',refresh)}
 },[code,bookId,projectId]);
 const selected=state?.books[index]||state?.books[0];
 const b=selected?.my.code===code?selected:undefined;
 if(!b&&!local&&!state?.error)return null;
 return <section className="jf pt-root jf-panel" aria-label="资金与收益">
  <div className="jf-row"><h3><Wallet/>资金与收益</h3>{b&&<button type="button" className="jf-link" onClick={()=>open(b.id)}>查看明细<ArrowUpRight/></button>}</div>
  {b?<>{state!.books.length>1?<select aria-label="切换资金项目" value={b.id} onChange={e=>pick(state!.books.findIndex(row=>row.id===e.target.value))}>
   {state!.books.map(row=><option key={row.id} value={row.id}>{row.kind==='order'?'委托':'合伙'} · {row.title}</option>)}</select>:<small>{b.title}</small>}
   <Hero book={b}/>
   <div className="jf-row">
    <small>{b.kind==='partnership'?'已确认成本 '+money(b.costCents):b.limitCents?'已审批报销 '+money(b.costCents):'包干费用在本方工作台报销'}</small>
    {b.prepaidCents>0&&<small>预付待结转 {money(b.prepaidCents)}</small>}
    <button type="button" className="jf-link" onClick={()=>open(b.id)}>{b.kind==='partnership'?'共同付款与报销':'委托报销与结算'}<ArrowRight/></button>
   </div>
  </>:local&&<><small>本方账套 · 截至 {local.month}</small>
   <Figures items={[[ '项目毛利参考',local.profit],['累计投入',local.cost],['现金净流入',local.cash]]}/></>}
  {state?.error&&<small role="alert">协作资金同步失败，{state.error}</small>}
 </section>
}
function field(data:FormData,key:string){return String(data.get(key)||'').trim()}
function amount(value:string){
 const n=cents(value);
 if(!Number.isFinite(n))throw Error('请填写有效金额，最多保留两位小数。');
 return n;
}
function invoiceData(data:FormData){
 const invoice=field(data,'invoice');
 return {invoice,invoiceTitle:invoice==='received'?field(data,'invoiceTitle'):'',taxCents:invoice==='received'?amount(field(data,'tax')||'0'):0};
}
function InvoiceFields({line}:{line?:Line}){
 const [status,set]=useState<Invoice>(line?.invoice||'pending');
 return <>
  <label>发票状态<select name="invoice" value={status} onChange={e=>set(e.target.value as Invoice)}>{Object.entries(invoices).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
  {status==='received'&&<div className="pt-pair"><label>发票抬头<input required name="invoiceTitle" maxLength={120} defaultValue={line?.invoiceTitle} placeholder="票面购买方全称"/></label>
   <label>已含税额（元）<input inputMode="decimal" name="tax" placeholder="0.00" defaultValue={line?.taxCents?line.taxCents/100:''}/></label></div>}
 </>
}
function Sheet({children,submit,label,ask}:{children:ReactNode;submit:(data:FormData)=>Promise<void>;label:string;ask?:string}){
 const [error,warn]=useState(''),[busy,set]=useState(false);
 async function send(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  if(busy||ask&&!window.confirm(ask))return;
  const d=new FormData(e.currentTarget);
  set(true);warn('');
  try{await submit(d)}catch(e){warn(errorText(e))}finally{set(false)}
 }
 return <form className="pt-stack jf-sheet" onSubmit={send} onChange={()=>warn('')}>
  {children}
  {error&&<div role="alert">{error}</div>}
  <button className="pt-btn pt-primary" type="submit" disabled={busy}>{busy?'正在提交…':label}</button>
 </form>
}
function BankAccount({bank}:{bank:Bank}){
 return <div className="jf-bank"><b><Landmark/>发起方对公收款账户</b><span>{bank.name}</span><span>{bank.bank}</span><strong>{bank.account}</strong>
  <small>汇款前请通过既有渠道独立核实户名和账号。系统只登记凭证，不会扣款。</small></div>
}
function Rules({book:b,run,records}:Input){
 const order=b.kind==='order';
 const [mode,set]=useState(b.limitCents?'extra':'fixed');
 const name=b.bank?.name||records.find(x=>x.kind==='settings')?.name||'';
 const others=b.balances.filter(row=>row.code!==b.owner);
 return <Sheet label={order?'保存报销约定':'保存收款与授权'} ask={order?'已与承接方约定费用范围和上限？此操作不改变原委托金额。':'已核实对公账户与授权范围？这些资料会向本项目合伙人展示。'}
  submit={d=>run(order?{action:'settings',categories:mode==='fixed'?'':field(d,'categories'),limitCents:mode==='fixed'?0:amount(field(d,'limit'))}:
   {action:'settings',bank:{name:field(d,'name'),bank:field(d,'bank'),account:field(d,'account').replace(/\s/g,'')},delegates:d.getAll('delegates')})}>
  {order?<><label>费用承担方式<select value={mode} onChange={e=>set(e.target.value)}><option value="fixed">包干价</option><option value="extra">服务费＋实报实销</option></select></label>
   {mode==='extra'&&<><label>另行报销上限（元）<input inputMode="decimal" name="limit" required defaultValue={b.limitCents?b.limitCents/100:''}/></label>
    <label>允许报销的费用<textarea name="categories" maxLength={300} required placeholder="如出差交通、住宿，设备租赁须预先核准" defaultValue={b.categories}/></label></>}
   <small>请按双方书面约定填写。已含在委托费或其他采购里的成本不能重复报销。</small></>:
   <><label>收款单位<input name="name" maxLength={120} required defaultValue={name}/></label>
    <label>开户行<input name="bank" maxLength={120} required defaultValue={b.bank?.bank} placeholder="填写完整支行名称"/></label>
    <label>对公账号<input name="account" required inputMode="numeric" maxLength={48} defaultValue={b.bank?.account} autoComplete="off"/></label>
    <strong>允许以下伙伴申请共同付款</strong>
    {others.map(row=><label key={row.code} className="pt-agree"><input type="checkbox" name="delegates" value={row.code} defaultChecked={b.delegates.includes(row.code)}/>{row.name} · {pct(row.bps)}</label>)}
    <small>申请由发起方审批后生效。伙伴不能更改收款账户。所有合伙人均可提交本方报销。</small></>}
 </Sheet>
}
async function attachment(input:FormData){
 const file=input.get('file');
 if(!(file instanceof File)||!file.name)return;
 if(!file.size||file.size>4*1024*1024||!/^.+\.(pdf|jpe?g|png)$/i.test(file.name))throw Error('请选一份 4 MB 以内的 PDF、JPG 或 PNG 材料。');
 const content=await new Promise<string>((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(String(reader.result).split(',')[1]);
  reader.onerror=()=>reject(Error('读取附件失败，请重新选择。'));
  reader.readAsDataURL(file);
 });
 return {name:file.name,content};
}
function Submit({book:b,run,kind,prior}:Input&{kind:Line['kind'];prior?:Line}){
 const call=kind==='call',order=b.kind==='order';
 const [stage,set]=useState(prior?.stage||'prepay');
 const left=order?b.limitCents-b.costCents-b.lines.filter(l=>l.state==='pending').reduce((sum,l)=>sum+l.amountCents,0):b.budgetCents-b.reservedCents;
 const [raw,enter]=useState(prior?String(prior.amountCents/100):'');
 const n=cents(raw);
 return <Sheet label={owner(b)?call?'发布共同付款':'登记本方已垫付':'提交审批'} ask={owner(b)?'请核对金额、用途和附件。确认后将向合伙人公布并参与分摊。':order?'请确认费用及附件可共享给委托方，且未包含在服务费中。':'审批通过后，项目合伙人可见费用及附件。请先移除无关隐私资料。'}
  submit={async d=>{
   const amountCents=amount(raw);
   if(!amountCents||amountCents>left)throw Error('金额须为正数且不超过剩余额度。');
   await run({action:'submit',kind,stage:call?stage:'expense',amountCents,title:field(d,'title'),reason:field(d,'reason'),supplier:field(d,'supplier'),
    ref:field(d,'ref'),evidence:field(d,'evidence'),file:await attachment(d),...invoiceData(d)});
  }}>
  <div className="jf-note">{call?'汇入发起方对公账户，发起方另行登记供应商付款。':order?'先核对约定范围 · '+b.categories:'限本方公司已垫付的共同费用。员工个人垫付请先办理本方报销。'} 可用 {money(left)}</div>
  {call&&<label>付款阶段<select value={stage} onChange={e=>set(e.target.value as Line['stage'])}><option value="prepay">预付款</option><option value="progress">中期款</option><option value="full">全款</option></select></label>}
  <div className="pt-pair"><label>费用名称<input name="title" required maxLength={100} placeholder={call?'如制作预付款':'如场地租用'} defaultValue={prior?.title}/></label>
   <label>含税金额（元）<input name="amount" required inputMode="decimal" value={raw} onChange={e=>enter(e.target.value)} placeholder="0.00"/></label></div>
  {n>left&&<div role="alert">超出本次可用额度 {money(n-left)}</div>}
  <label>实际供应商<input name="supplier" required maxLength={100} defaultValue={prior?.supplier}/></label>
  <label>付款用途<textarea name="reason" required maxLength={500} placeholder="说明这笔钱支持哪项工作、何时需要" defaultValue={prior?.reason}/></label>
  <label>业务单号<input name="ref" required maxLength={80} placeholder="合同期次、报销单号等唯一标识" defaultValue={prior?.ref}/></label>
  <label>材料说明<textarea name="evidence" required maxLength={1000} placeholder="合同约定、费用明细或付款依据" defaultValue={prior?.evidence}/></label>
  <label>补充附件（选填）<input type="file" name="file" accept="application/pdf,image/jpeg,image/png"/></label>
  <small>一份 PDF、JPG 或 PNG，最多 4 MB。{order?'材料会向委托方公开。':'审批通过的材料会向本项目全体合伙人公开。'}请先遮挡无关的个人信息。{prior?.fileName?'重新提交时请重新选择原附件。':''}</small>
  <InvoiceFields line={prior}/>
  {call&&stage!=='prepay'&&<small>中期款、全款登记支付即确认成本。请先核实交付和验收，尚未验收的款项按预付处理。</small>}
  {call&&stage==='prepay'&&<small>预付款先占用预算，待实际付款和验收结转后才计入成本。</small>}
  <small><Sparkles/>自动生成用途说明，仅向已授权的豆包提供名称、阶段、金额与用途。请勿在其中填写银行账号或其他隐私资料。</small>
 </Sheet>
}
function FileLink({id,line:l}:{id:string;line:Line}){
 const [busy,set]=useState(false),[error,warn]=useState('');
 async function download(){
  if(busy)return;
  set(true);warn('');
  try{
   const {name,content}=await request({action:'file',id,lineId:l.id});
   if(name!==l.fileName||!content||content.length>5592408||!/\.(pdf|png|jpe?g)$/i.test(name))throw Error('请重新核实附件。');
   const bytes=Uint8Array.from(atob(content),ch=>ch.charCodeAt(0));
   const url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
   const a=document.createElement('a');a.href=url;a.download=name;a.click();
   setTimeout(()=>URL.revokeObjectURL(url),30000);
  }catch(e){warn(errorText(e))}finally{set(false)}
 }
 return <><button type="button" className="jf-link" onClick={download} disabled={busy}><Download/>{l.fileName}</button>{error&&<small role="alert">{error}</small>}</>
}
function PayReference({label,ask,save}:{label:string;ask:string;save:(ref:string)=>Promise<void>}){
 return <Sheet label={label} ask={ask} submit={d=>save(field(d,'ref'))}>
  <label>银行回单号<input name="ref" required maxLength={80} placeholder="请填实际汇款回单号"/></label>
 </Sheet>
}
function Review({book:b,run,line:l}:Input&{line:Line}){
 const [decision,choose]=useState('approve');
 const call=l.kind==='call',approved=l.state==='approved',active=owner(b)&&(b.status==='active'||b.kind==='order');
 const isDue=approved&&call&&!l.paid;
 return <details className="jf-card" open={active&&(l.state==='pending'||isDue)}>
  <summary><div className="jf-flex"><span className="jf-icon">{call?<Landmark/>:<ReceiptText/>}</span>
   <div><b>{l.title}</b><small>{stages[l.stage]} · {who(b,l.by)} · {shortDate(l.createdAt)}</small></div></div>
   <div className="jf-right"><b>{money(l.amountCents)}</b><small data-hot={l.state==='pending'||isDue}>{approved&&call?isDue?'待付供应商':l.recognized?'已结转':'预付待验收':states[l.state]}</small></div>
   <ChevronDown/></summary>
  <div className="pt-stack">
   {l.explanation&&<div className="jf-note"><b><Sparkles/>{l.source==='豆包'?'豆包说明':'用途摘要'}</b><p>{l.explanation}</p></div>}
   <dl className="jf-facts">
    <dt>实际供应商</dt><dd>{l.supplier}</dd>
    <dt>业务单号</dt><dd>{l.ref}</dd>
    <dt>付款用途</dt><dd>{l.reason}</dd>
    <dt>材料依据</dt><dd>{l.evidence}</dd>
    {l.acceptance&&<><dt>验收依据</dt><dd>{l.acceptance}</dd></>}
    {l.vendorRef&&<><dt>付款回单</dt><dd>{l.vendorRef}</dd></>}
    <dt>发票归属</dt><dd>{invoices[l.invoice]}{l.invoiceTitle&&' · '+l.invoiceTitle}{l.taxCents>0&&' · 已含税 '+money(l.taxCents)}</dd>
    {l.note&&<><dt>审批意见</dt><dd>{l.note}</dd></>}
   </dl>
   {l.fileName&&<FileLink id={b.id} line={l}/>}
   {b.kind==='partnership'&&approved&&<div className="jf-splits">{l.parts.map(p=><div className="jf-row" key={p.code}><span>{who(b,p.code)}承担</span><b>{money(p.amountCents)}</b></div>)}
    <small>分摊明细仅供核对，请按「往来」中的抵扣后差额汇款。</small></div>}
   {active&&l.state==='pending'&&<Sheet label={decision==='approve'?'审批通过':decision==='return'?'退回补充':'拒绝申请'}
     ask={decision==='approve'?'已确认材料、发票归属及金额 '+money(l.amountCents)+'，且没有重复计入其他报销或采购？确认后将更新双方往来。':undefined}
     submit={d=>run({action:'review',lineId:l.id,decision,note:field(d,'note')})}>
     <label>审批结果<select value={decision} onChange={e=>choose(e.target.value)}><option value="approve">通过</option><option value="return">退回补充</option><option value="reject">拒绝</option></select></label>
     <label>审批意见<input name="note" required={decision!=='approve'} maxLength={300} placeholder={decision==='approve'?'选填':'说明原因，方便伙伴核对'}/></label>
   </Sheet>}
   {active&&isDue&&<PayReference label="登记已付供应商" ask={'已从公户向'+l.supplier+'支付 '+money(l.amountCents)+'？'+(l.stage==='prepay'?'预付待验收后再结转。':'已核对交付验收，登记即计入项目成本。')+'仅登记实际付款，不会发起转账。'} save={ref=>run({action:'vendorPaid',lineId:l.id,ref})}/>}
   {active&&approved&&l.paid&&!l.recognized&&<details><summary>验收并结转成本<ChevronDown/></summary>
    <Sheet label="确认预付结转" ask="已完成验收，确认将预付转为成本？无需再次支付。" submit={d=>run({action:'recognize',lineId:l.id,evidence:field(d,'evidence')})}>
     <label>验收或结算依据<textarea name="evidence" required maxLength={1000}/></label></Sheet></details>}
   {active&&approved&&<details><summary>核对发票归属<ChevronDown/></summary>
    <Sheet label="保存发票资料" submit={d=>run({action:'invoice',lineId:l.id,...invoiceData(d)})}><InvoiceFields line={l}/></Sheet></details>}
  </div>
 </details>
}
function Payments({book:b,run}:Input){
 const me=b.my.code;
 const rows=owner(b)?b.balances.filter(r=>r.code!==me):[b.my];
 const txs=[...b.transfers].reverse().sort((a,b)=>Number(b.state==='pending')-Number(a.state==='pending'));
 return <div className="pt-stack">
  <small>按同一项目、同一往来双方的已核实款项自动抵扣。只登记真实汇款，到账后由收款方确认。旧版共同开支仍在合伙详情核实。</small>
  {b.bank&&<BankAccount bank={b.bank}/>}
  {rows.map(r=>{
   const code=owner(b)?r.code:b.owner;
   const toPay=owner(b)?r.receiveCents:r.dueCents;
   const toCollect=owner(b)?r.dueCents:r.receiveCents;
   const pending=txs.find(t=>t.state==='pending'&&[t.from,t.to].includes(code));
   return <section className="jf-card pt-stack" key={code}>
    <div className="jf-row"><b>{who(b,code)} · {code}</b><strong>{toPay?'我方待付 '+money(toPay):toCollect?'我方待收 '+money(toCollect):'已结平'}</strong></div>
    {b.kind==='partnership'&&<small>{owner(b)?'对方':'我方'}应承担 {money(r.shareCents)}，累计垫付 {money(r.advancedCents)}</small>}
    {pending?<small>等待收款方核实回单 {pending.ref}，请勿重复汇款。</small>:toPay>0&&(!owner(b)&&!b.bank?<small>请等待发起方填写对公账户。</small>:
     <><small>{owner(b)?'请与对方独立核实收款单位、开户行和对公账号。':'请核实以上发起方对公账户，线下汇款后再登记。'}</small>
      <Sheet label="我已汇款" submit={async d=>{
        const n=amount(field(d,'amount'));
        if(n<=0||n>toPay)throw Error('请填写不高于待付差额的实际汇款金额。');
        if(window.confirm('已向 '+who(b,code)+' 汇款 '+money(n)+'？将通知对方核实到账。'))await run({action:'pay',code,ref:field(d,'ref'),amountCents:n});
       }}>
        <label>实际汇款（元）<input name="amount" required inputMode="decimal" defaultValue={toPay/100}/></label>
        <label>银行回单号<input name="ref" required maxLength={80}/></label>
       </Sheet></>)}
   </section>
  })}
  {txs.length>0&&<b>汇款记录</b>}
  {txs.map(t=><section key={t.id} className="jf-card pt-stack">
   <div className="jf-row"><span>{who(b,t.from)} → {who(b,t.to)}</span><b>{money(t.amountCents)}</b></div>
   <small>{t.state==='pending'?'待核实':t.state==='verified'?'已到账':'退回核对'} · {shortDate(t.createdAt)} · 回单 {t.ref}</small>
   {t.state==='pending'&&t.to===me&&<div className="pt-actions">
    <button type="button" className="pt-btn pt-primary" onClick={()=>{if(window.confirm('已在银行流水核实到账 '+money(t.amountCents)+'？'))void run({action:'verify',transferId:t.id,accept:true})}}>确认到账</button>
    <button type="button" className="pt-btn" onClick={()=>{if(window.confirm('未匹配到实际回款？请先与伙伴核对，避免重复付款。'))void run({action:'verify',transferId:t.id,accept:false})}}>退回核对</button>
   </div>}
  </section>)}
 </div>
}
function LocalPosting({book:b,run,records,posting:p}:Input&{posting:Posting}){
 const [linked,link]=useState('');
 const contacts=records.filter(r=>r.kind==='contact');
 const entries=records.filter(r=>r.projectId===b.projectId&&r.contactId&&!r.opcOrderId&&!b.postings.some(x=>x.entryId===r.id)&&
  (r.kind==='entry'&&cents(String(r.amount))===p.amountCents&&(r.type===p.type||p.type==='expense_bank'&&['vendor_bank','employee_expense','producer_expense'].includes(r.type))||
   p.type==='adjustment'&&r.kind==='adjustment'&&r.lines?.some((l:Row)=>cents(String(l.debit))===p.amountCents)));
 const row=records.find(r=>r.id===(p.entryId||linked));
 const date=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
 return <details className="jf-card">
  <summary><div><b>{p.title}</b><small data-hot={p.state==='check'}>{p.state==='ready'?'待核对':p.state==='posted'?'已入账':'请复核'} {row?.doc}</small></div><b>{money(p.amountCents)}</b><ChevronDown/></summary>
  <div className="pt-stack"><p>{p.hint}</p>
   {p.state==='ready'&&<Sheet label={linked?'确认关联原流水':'确认本方入账'} ask={'请核对实际交易、收付款、发票及所属账期。'+(linked?'仅关联本方已有凭证。':'将写入正式账套，已记过的业务请关联原流水。')}
    submit={d=>run({action:'post',projectId:b.projectId,postingId:p.id,date:row?.date||field(d,'date'),contactId:row?.contactId||field(d,'contactId'),entryId:linked||undefined,confirmed:true})}>
    {entries.length>0&&<label>选择已有流水<select value={linked} onChange={e=>link(e.target.value)}><option value="">另记一笔</option>
     {entries.map(e=><option key={e.id} value={e.id}>{e.date} · {e.doc} · {contacts.find(c=>c.id===e.contactId)?.name}</option>)}</select></label>}
    {row?<small>将关联 {row.doc}，不再新增同金额流水。</small>:<>
     <label>实际交易日期<input name="date" required type="date" defaultValue={date}/></label>
     <label>本方合作方<select aria-label="本方合作方" name="contactId" required defaultValue=""><option value="">选择对应档案</option>{contacts.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
     {!contacts.length&&<small>请先在本方工作台建立合作方档案。</small>}</>}
   </Sheet>}
  </div>
 </details>
}
function Postings(props:Input){
 const {book:b,run,records}=props;
 const project=records.find(r=>r.kind==='project'&&r.id===b.projectId);
 const projects=records.filter(r=>r.kind==='project'&&r.status!=='已归档');
 return <div className="pt-stack">
  <small>本方凭证只写入自己的账套。份额往来按实际协议核对，不能直接视为实缴出资、销售收入或可抵扣进项。</small>
  {project?<b>关联项目 · {project.name}</b>:!owner(b)&&b.kind==='partnership'?<Sheet label="关联本地项目" submit={d=>run({action:'bind',projectId:field(d,'projectId')})}>
   <label>本方项目<select name="projectId" required defaultValue=""><option value="">选择项目</option>{projects.map(p=><option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}</select></label>
   <small>关联后可以在该项目首页查看资金与收益。{!projects.length?'请先在本方工作台新建项目。':''}</small>
   </Sheet>:<small>请先核对原项目，或在协作单中关联本方项目。</small>}
  {b.postings.map(p=><LocalPosting {...props} key={p.id} posting={p}/>)}
  {project&&!b.postings.length&&<div className="jf-empty">暂时没有可登记的业务。审核垫付、登记供应商付款或核实到账后再查看。</div>}
 </div>
}
const sections=['费用','往来','本方入账'] as const;
function FinanceDialog({id,code,screen,close,onPosted,records}:{id:string;code:string;screen:Screen;close:()=>void;onPosted:()=>void;records:Row[]}){
 const ref=useRef<HTMLDialogElement>(null),body=useRef<HTMLDivElement>(null),generation=useRef(0),locked=useRef(false);
 const [books,update]=useState<Book[]>([]),[target,select]=useState(id),[tab,show]=useState<Screen>(screen),[prior,edit]=useState<Line>();
 const [notice,info]=useState(''),[error,warn]=useState(''),[busy,wait]=useState(false),[stamp,reload]=useState(0),[reset,resetForm]=useState(0);
 const last=useRef({input:'',requestId:''});
 const b=books.find(row=>row.id===target);
 const form=tab==='settings'||tab==='call'||tab==='claim';
 function top(){if(body.current)body.current.scrollTop=0}
 function leave(){if(!busy&&(!form||window.confirm('放弃未保存的内容并关闭？')))close()}
 useEffect(()=>{
  const dialog=ref.current!;
  dialog.showModal();
  return ()=>dialog.close();
 },[]);
 useEffect(()=>{
  if(!code)return;
  const token=++generation.current;
  wait(true);warn('');info('');
  request({action:'list'}).then((res:unknown)=>{
   if(token!==generation.current)return;
   const found=readBooks(res,code);update(found);
   if(target&&!found.some(row=>row.id===target))select('');
  }).catch((e:unknown)=>{if(token===generation.current){update([]);warn(errorText(e))}})
   .finally(()=>{if(token===generation.current)wait(false)});
  return ()=>{generation.current++}
 },[stamp,code]);
 function move(view:Screen,line?:Line){
  show(view);edit(line);info('');warn('');top();
 }
 const run:Command=async payload=>{
  if(!b||locked.current||busy)return;
  locked.current=true;wait(true);warn('');info('');
  try{
   const input=JSON.stringify([b.id,b.version,payload]);
   if(last.current.input!==input)last.current={input,requestId:crypto.randomUUID()};
   let explanation={};
   if(payload.action==='submit'){
    const {title,kind,stage,amountCents,reason}=payload;
    explanation=await request({action:'explain',id:b.id,title,kind,stage,amountCents,reason});
   }
   const result=await request({...explanation,...payload,id:b.id,version:b.version,requestId:last.current.requestId});
   update(readBooks(result,code));last.current={input:'',requestId:''};
   if(payload.action==='post')onPosted();
   window.dispatchEvent(new Event('biin-funds-update'));
   window.dispatchEvent(new CustomEvent('baice-orders-changed',{detail:{from:'desk'}}));
   resetForm(v=>v+1);
   if(form)move('费用');else top();
   info(({pay:'已登记，等待对方确认到账。',post:'已更新本方账套。',review:'审批结果已同步。',bind:'本方项目已关联。',submit:owner(b)?'已发布，前往「往来」核对差额。':'已提交，等待发起方审批。'} as Row)[payload.action]||'资金记录已更新。');
  }catch(e){warn(errorText(e));top()}finally{locked.current=false;wait(false)}
 };
 const active=b?.status==='active',joint=b?.kind==='partnership';
 const lines=b?[...b.lines].reverse().sort((a,b)=>Number(b.state==='pending')-Number(a.state==='pending')):[];
 const title=tab==='settings'?joint?'收款与授权':'委托报销约定':tab==='claim'?'提交报销':tab==='call'?'发起共同付款':'资金与收益';
 function back(){
  if(form)move('费用');
  else{select('');move('费用')}
 }
 return <dialog className="jf jf-dialog pt-root" aria-label="资金与收益" data-biin-panel="finance" ref={ref} onCancel={e=>{e.preventDefault();leave()}}>
  <header className="jf-row">
   <div className="jf-flex">
    {b&&<button className="jf-link" type="button" aria-label="返回上一级" disabled={busy} onClick={back}><ArrowLeft/></button>}
    <div><h2>{title}</h2>{b&&<small>{b.title}</small>}</div>
   </div>
   <div className="jf-flex">
    {!form&&code&&<button type="button" aria-label="刷新资金" className="jf-link" disabled={busy} onClick={()=>reload(v=>v+1)}><RefreshCw/></button>}
    <button type="button" className="jf-link" aria-label="关闭资金与收益" disabled={busy} onClick={leave}><X/></button>
   </div>
  </header>
  <div ref={body} className="jf-body">
   {error&&<div role="alert">{error} 请核实最新状态后再操作。</div>}
   {(notice||busy)&&<div role="status" className="jf-note">{busy?'正在同步…':notice}</div>}
   <fieldset disabled={busy} className="pt-stack" key={reset}>
    {!code?<p className="jf-empty">请先连接协作网络并刷新，即可查看项目资金。</p>:!b?<>{!books.length&&!busy&&!error&&<p className="jf-empty">暂无协作资金。合伙份额锁定或委托接单后，项目会显示在这里。</p>}
     {books.map(book=><button key={book.id} className="pt-item" type="button" onClick={()=>{select(book.id);move('费用')}}>
      <div><b>{book.title}</b><small>{book.kind==='partnership'?'项目合伙 · '+pct(book.my.bps):'委托 · '+(owner(book)?'发出':'承接')}{book.status==='settled'?' · 已结算':''}</small></div>
      <span>{book.my.dueCents?'待付 '+money(book.my.dueCents):book.my.receiveCents?'待收 '+money(book.my.receiveCents):'明细'}<ArrowRight/></span>
     </button>)}</>:tab==='settings'?<Rules book={b} run={run} records={records}/>:tab==='call'||tab==='claim'?<Submit book={b} run={run} records={records} kind={tab} prior={prior}/>:<>
     <Hero book={b}/>
     <div className="jf-tabs">{sections.map(view=><button type="button" key={view} aria-pressed={tab===view} onClick={()=>move(view)}>{view}{view==='往来'&&(b.my.dueCents||b.my.pendingCents)?' •':''}</button>)}</div>
     {tab==='往来'?<Payments book={b} run={run} records={records}/>:tab==='本方入账'?<Postings book={b} run={run} records={records}/>:<>
      {joint?<><Figures items={[[ '已确认成本',b.costCents],['待付供应商',b.requestedCents||0],['预付待结转',b.prepaidCents]]}/>
       <div className="jf-progress"><div style={{width:Math.min(100,100*b.reservedCents/Math.max(1,b.budgetCents))+'%'}}/></div>
       <small>我方承担 {money(b.my.shareCents)} · 剩余预算 {money(b.budgetCents-b.reservedCents)}<br/>
        {active?'预计利润按全部预算用完估算。旧版分摊仍在合伙详情核对。':'我方应分回款 '+money(b.my.payoutCents)+'，含前期承担的款项。'}</small></>:
       <p>{b.limitCents?'另行报销 · 上限 '+money(b.limitCents)+' · 已批准 '+money(b.costCents)+'。范围为 '+b.categories:'包干委托 · 内部开支在承接方报销。需要另计时，由委托方设置报销约定。'}</p>}
      {active&&<div className="pt-actions">
       {joint&&b.bank&&(owner(b)||b.delegates.includes(b.my.code))&&<button type="button" className="pt-btn pt-primary" onClick={()=>move('call')}><Plus/>{owner(b)?'发起共同付款':'申请共同付款'}</button>}
       {(joint||!owner(b)&&b.limitCents>0)&&<button type="button" className="pt-btn" onClick={()=>move('claim')}><ReceiptText/>提交报销</button>}
       {owner(b)&&<button type="button" className="pt-btn pt-text" onClick={()=>move('settings')}><Settings2/>{joint?b.bank?'收款与授权':'设置收款公户':'委托报销约定'}</button>}
      </div>}
      {joint&&b.bank&&<details className="jf-card"><summary>核对发起方收款信息<ChevronDown/></summary><BankAccount bank={b.bank}/></details>}
      {lines.map(l=><div key={l.id}>
       <Review book={b} run={run} records={records} line={l}/>
       {active&&l.by===b.my.code&&l.state==='returned'&&!lines.some(r=>r.id!==l.id&&r.ref===l.ref&&r.createdAt>l.createdAt)&&<button type="button" className="jf-link" onClick={()=>move(l.kind,l)}>补充后重新提交<ArrowRight/></button>}
      </div>)}
      {!lines.length&&<div className="jf-empty">{joint?'尚无共同付款或垫付报销。':'尚无单独报销。委托价款请在原协作单结算。'}</div>}
     </>}
    </>}
   </fieldset>
  </div>
 </dialog>
}
