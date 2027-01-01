import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Wallet,ChevronRight,RefreshCw,ReceiptText,ArrowUpRight,ArrowDownLeft,Eye,EyeOff,Check} from 'lucide-react';
import {isNative,Receipt,webScene,webChannels,payTitle,canResume,canVerify,confirmCancellation,originalPayment,usePaymentExpired,paymentUnavailable,type CheckoutOrder} from './Enrollment';

const serviceNames={doubao:'豆包助手',search:'工商基础查询',fuzzy:'企业模糊搜索',verify:'企业信息核验',identity:'客户身份识别',risk:'合作风险排查'};
export type ServiceRates=Record<keyof typeof serviceNames,number|null>;
const channels:Record<string,string>={alipay:'支付宝',wechat:'微信支付',huawei:'华为应用内支付',apple:'Apple 内购'};
const paymentState={ordered:'待核验',paid:'已支付',closed:'已关闭',refunded:'已退款'};
const invoiceState={requested:'开票中',issued:'已开票',returned:'重新申请',none:'申请开票',store:'平台开票'};
const tabs={orders:'我的订单',ledger:'使用明细',rates:'服务单价'};
type Plan={id:string;title:string;points:number;amountCents:number};
type Order=CheckoutOrder&{revision?:number;points:number};
type AccountOrder={
 id:string;kind:'credits'|'membership';title:string;points:number;amountCents:number;channel:string;created:number;
 status:keyof typeof paymentState;invoice:{status:keyof typeof invoiceState;number?:string;note?:string};
};
type Bill={wechatH5?:boolean;purchaseBlock?:string;
 code:string;balance:number;held:number;free:boolean;accepted:boolean;enabled:boolean;paidAccess?:boolean;revision:number;
 rates:ServiceRates;orders:AccountOrder[];plans:Plan[];pending?:Order;channels:string[];hasMore:boolean;
 ledger:{id:string;created:number;description:string;delta:number;orderId:string}[];
};
const dateText=(n:number)=>new Date(n).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
const points=(n:number)=>n.toLocaleString('zh-CN')+' 点';
const amount=(n:number)=>'¥'+(n/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const request=(action:string,body:Record<string,unknown>={})=>window.filmledger.opc('/billing',{action,platform:'web',...webScene(),...body});
function purchaseReason(b:Bill){
 if(b.free||b.purchaseBlock==='free')return '本工作室免扣点，无需充值。';
 if(!b.enabled||b.purchaseBlock==='billing_off')return '运营方暂未开启按量计费，充值暂停。';
 if(b.paidAccess===false||b.purchaseBlock==='no_access')return '本工作室未获授权使用收费项目。需要使用时，请联系运营方开通。';
 return '当前暂无可用充值方案。'+paymentUnavailable(b.purchaseBlock);
}

export default function ServiceBilling(){
 const [open,expand]=useState(false);
 return <details id="service-billing" className="w31-entry" onToggle={e=>expand(e.currentTarget.open)}>
  <summary><span><Wallet size={18}/>服务点与订单</span><small>余额 · 充值 · 开票</small><ChevronRight size={16}/></summary>
  {open&&(isNative()?<p>请在柏应应用的「我的 → {/BIIN-Harmony|ArkWeb/i.test(navigator.userAgent)?'工作台设置 → ':''}服务点与订单」查看。</p>:<ServiceAccount/>)}
 </details>;
}
function Tariff({rates}:{rates:ServiceRates}){
 return <div className="sb-rates">
  {(Object.keys(serviceNames) as (keyof ServiceRates)[]).map(id=>{
   const cost=rates[id];
   return <div key={id}><span>{serviceNames[id]}</span><b>{cost==null?'暂未开放':cost===0?'免费':points(cost)+' / '+(id==='fuzzy'?'页':'次')}</b></div>;
  })}
 </div>;
}
function InvoiceForm({order,submit,cancel}:{order:AccountOrder;submit:(body:Record<string,string>)=>void;cancel:()=>void}){
 const [company,changeType]=useState(true);
 function send(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  const data=new FormData(e.currentTarget);
  const field=(k:string)=>String(data.get(k)||'').trim();
  submit({title:field('title'),taxId:field('taxId').toUpperCase(),email:field('email')});
 }
 return <form className="sb-invoice" autoComplete="off" onSubmit={send}>
  <h3>{channels[order.channel]} · 申请开票　{amount(order.amountCents)}</h3>
  <small>按原订单实付金额申请，开票不另收费用。</small>
  <div className="sb-actions">{['企业','个人'].map((s,i)=><button key={s} type="button" aria-pressed={company===(i===0)} onClick={()=>changeType(i===0)}>{s}</button>)}</div>
  <label>发票抬头<input name="title" key={company?'company':'personal'} placeholder={company?'公司全称':'姓名'} maxLength={100} required/></label>
  {company&&<label>统一社会信用代码<input name="taxId" pattern="[A-Za-z0-9]{18}" maxLength={18} placeholder="18 位字母和数字" required/></label>}
  <label>收票邮箱<input name="email" type="email" required maxLength={120}/></label>
  <label className="sb-consent"><input type="checkbox" required/>我已核对信息，同意交给柏应运营方通过{channels[order.channel]}渠道办理。提交申请后请等待核实。</label>
  <div className="sb-actions"><button className="sb-main">提交开票申请</button><button type="button" onClick={cancel}>取消</button></div>
 </form>;
}
function ServiceAccount(){
 const [bill,setBill]=useState<Bill>(),[tab,choose]=useState<keyof typeof tabs>('orders'),[page,setPage]=useState(0);
 const [plan,select]=useState(''),[channel,payVia]=useState(''),[consent,agree]=useState(false),[charge,toggle]=useState(false);
 const [invoice,setInvoice]=useState(''),[busy,wait]=useState(false),[hidden,hide]=useState(false);
 const [message,say]=useState(''),[error,fail]=useState('');
 const lock=useRef(false),key=useRef(''),active=useRef(false);
 function load(b:Bill,index=0){
  if(!active.current)return;
  if(!/^\d{6}$/.test(b?.code)||!Number.isSafeInteger(b.balance)||!b.rates||![b.channels,b.orders,b.plans,b.ledger].every(Array.isArray)||
    !b.plans.every(p=>typeof p.id==='string'&&Number.isSafeInteger(p.points)&&p.points>0&&p.amountCents===p.points))
   throw Error('未能核对服务点与价格，请检查工作台和中台版本。');
  b={...b,channels:webChannels(b)};
  setBill(b);setPage(index);agree(false);toggle(false);setInvoice('');
  select(b.plans[0]?.id||'');payVia(b.channels.find(v=>['wechat','alipay'].includes(v))||'');
  return b;
 }
 async function run(action:()=>Promise<unknown>){
  if(lock.current)return;
  lock.current=true;wait(true);fail('');say('');
  try{await action()}
  catch(e){fail(e instanceof Error?e.message:'连接暂不可用，请刷新后核对订单。')}
  finally{lock.current=false;wait(false)}
 }
 const read=async(index=0)=>load(await request('status',{page:index}),index);
 useEffect(()=>{active.current=true;void run(()=>read());return()=>{active.current=false}},[]);
 function change(next:keyof typeof tabs){
  choose(next);say('');fail('');
  if(page)void run(()=>read());
 }
 const pending=bill?.pending,chosen=bill?.plans.find(p=>p.id===plan);
 const expired=usePaymentExpired(pending);
 const paidService=bill&&!bill.free&&bill.enabled&&
   (bill.paidAccess??Object.values(bill.rates).some(n=>n!=null&&n>0));
 const canBuy=paidService&&chosen&&channel&&!bill?.purchaseBlock;
 const buy=()=>run(async()=>{
  if(!bill||isNative()||(!pending&&(!consent||!canBuy)))return;
  const planId=pending?.planId||plan,method=pending?.channel||channel;
  if(pending&&(expired||!canResume(pending)))return;
  if(method==='wechat'&&!bill.channels.includes(method))throw Error('此付款方式暂未开放，请先查询原订单。');
  if(!key.current)key.current=crypto.randomUUID();
  const intended=pending||chosen!;
  try{
   const {order}:{order:Order}=await request('order',{expectedCode:bill.code,revision:pending?.revision??bill.revision,channel:method,planId,requestId:key.current,confirmed:true,resumeOrderId:pending?.id});
   if(order?.platform!=='web'||order.amountCents!==intended.amountCents||order.points!==intended.points||order.planId!==planId||
     order.channel!==method||!order.id||(pending&&pending.id!==order.id))throw Error('订单信息发生变化，请刷新后核对。');
   setBill({...bill,pending:order});toggle(false);agree(false);key.current='';
  }catch(e){await read().catch(()=>{});throw e}
 });
 const checkOrder=(action:'verify'|'cancel')=>{
  const cancel=action==='cancel';
  if(!bill||!pending||!canVerify(pending)||lock.current||cancel&&!confirmCancellation(pending,'服务点充值'))return;
  return run(async()=>{
   if(cancel)setBill({...bill,pending:{...pending,payload:undefined}});
   const result=await request(action,{expectedCode:bill.code,...originalPayment(pending),...(cancel?{confirmed:true}:{})})
    .catch(async(e:unknown)=>{await read().catch(()=>{});throw e});
   if(result?.paid!==true&&result?.closed!==true){
    if(cancel)await read();
    say(cancel?'渠道尚未确认关闭，订单仍待核验。请稍后查询，勿重复支付。':'暂未核实收款，稍后请再查询。已付款请勿重复支付。');return;
   }
   key.current='';setBill(undefined);choose('orders');
   const next=await read();
   if(result.paid){say(cancel?'已核实付款，订单未取消，服务点已到账。':'支付已核验，服务点已到账。');return}
   if(cancel){say('订单已取消，记录保留在「我的订单」。');return}
   const reopen=next&&!next.pending&&!next.purchaseBlock&&next.enabled&&!next.free&&next.paidAccess!==false&&
    next.plans.length>0&&next.channels.some(c=>['alipay','wechat'].includes(c));
   if(reopen)toggle(true);
   say('原订单已关闭。'+(reopen?'请核对最新金额，重新确认后再付款。':'')+'如有扣款，请先联系运营方。');
  });
 };
 const confirm=()=>run(async()=>{
  load(await request('accept',{expectedCode:bill?.code,confirmed:true,revision:bill?.revision}));
  say('已确认当前单价，仅收费服务按成功调用扣点。');
 });
 const submitInvoice=(body:Record<string,string>)=>run(async()=>{
  load(await request('invoice',{expectedCode:bill?.code,orderId:invoice,confirmed:true,...body}));
  say('已提交开票申请，可在「我的订单」查看进度。');
 });
 const refresh=()=>void run(()=>read());
 const rows=bill?.orders.filter(o=>!invoice||o.id===invoice);
 const notice=<>{error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}</>;
 if(!bill)return <div className="sb">{notice}{busy?<p role="status">正在核对余额与订单…</p>:<button onClick={refresh}>重新读取</button>}</div>;
 const freeAI=bill.rates.doubao===0;
 const mode=bill.free?'服务免扣点':paidService?(bill.accepted?'按使用量扣点':'待确认收费项目单价'):
   !bill.enabled&&Object.values(bill.rates).some(n=>n!=null&&n>0)?'付费服务暂停':freeAI?'':'暂无收费项目';
 const tariff=<><Tariff rates={bill.rates}/><p>服务范围和每日限额见「企业核验与服务来源」。
  {paidService&&(bill.rates.doubao?'收费服务按成功调用次数扣点，同一任务可能多次调用。':'仅收费查询按成功调用扣点。')}
  复用缓存或使用自有凭据不扣点。</p></>;
 return <fieldset className="sb" disabled={busy} aria-busy={busy}>
  {!invoice&&<>
   <div className={pending||!canBuy?'sb-hero sb-compact':'sb-hero'}>
    <div className="sb-wallet">
     <div>可用服务点<button aria-label={hidden?'显示服务点余额':'隐藏服务点余额'} onClick={()=>hide(!hidden)}>{hidden?<EyeOff size={16}/>:<Eye size={16}/>}</button></div>
     <strong>{hidden?'••••':bill.balance.toLocaleString('zh-CN')}</strong>
     <small>柏应号 {bill.code}{!bill.free&&freeAI&&'　·　豆包免费'}{mode&&'　·　'+mode}
      {bill.held>0&&<>　·　预留 {hidden?'••••':points(bill.held)}</>}</small>
    </div>
    <div className="sb-actions">
     <button aria-label="刷新账单" onClick={refresh}><RefreshCw size={17}/></button>
     {!pending&&canBuy&&<button className="sb-main" aria-expanded={charge} onClick={()=>{toggle(!charge);agree(false);key.current='';fail('');say('')}}>
      {charge?'收起充值':'充值服务点'}</button>}
    </div>
   </div>
   {notice}
   {pending?<div className="sb-pay">
    <div><small className={expired?'en-expired':undefined}>{expired?'支付窗口已到期':'待核验'} · {channels[pending.channel]}</small><h3>{amount(pending.amountCents)}　{points(pending.points)}</h3>
    <small>订单号 {pending.id}</small></div>
    {canVerify(pending)?
     <>{expired?<p>先核对原订单。付款成功后服务点会自动到账，确认未付并关单后可重新充值。</p>:
      <Receipt order={pending} resume={buy}/>}<div className="sb-actions">
      <button onClick={()=>checkOrder('verify')} className="sb-main">{expired?'核对并重新发起':'查询付款结果'}</button>
      <button type="button" onClick={()=>checkOrder('cancel')} className="sb-cancel">取消订单</button>
     </div><p>已扣款请勿重复支付。</p></>:
     <p>请在原购买设备的柏应应用内核对这笔订单。已扣款请勿重复支付。</p>}
   </div>:charge&&canBuy?<div className="sb-pay">
    <h3>选择充值金额</h3>
    <div className="sb-plans">{bill.plans.map(v=><button key={v.id} aria-pressed={plan===v.id} onClick={()=>{select(v.id);agree(false);key.current=''}}>
     <small>{v.title===v.points+' 服务点'?points(v.points):v.title+' · '+points(v.points)}</small><b>{amount(v.amountCents)}</b>
    </button>)}</div>
    <div className="sb-actions">{bill.channels.filter(v=>['wechat','alipay'].includes(v)).map(c=>
     <button key={c} aria-pressed={channel===c} onClick={()=>{payVia(c);agree(false);key.current=''}}>{channel===c&&<Check size={15}/>}{payTitle(c)}</button>)}</div>
    {tariff}
    <label className="sb-consent"><input type="checkbox" checked={consent} onChange={e=>agree(e.target.checked)}/>我确认以上单价，同意下单后仅对收费项目按使用量扣点。服务点不过期，不可提现。</label>
    <div><button className="sb-main" disabled={!consent} onClick={buy}>确认支付　{amount(chosen.amountCents)}</button></div>
   </div>:paidService&&!bill.accepted?<div className="sb-pay">
    <h3>确认后才会扣点</h3>{tariff}<div className="sb-actions"><button className={canBuy?'':'sb-main'} onClick={confirm}>同意以上单价并启用扣点</button></div>
   </div>:null}
   {!pending&&!canBuy&&<p>{purchaseReason(bill)}</p>}
   {!pending&&!bill.free&&!paidService&&freeAI&&<p>豆包在每日授权额度内免费使用，无需充值或确认单价。</p>}
  </>}
  {!charge&&<>
   {!invoice&&<div className="sb-tabs">{(Object.keys(tabs) as (keyof typeof tabs)[]).map(k=>
    <button key={k} aria-pressed={tab===k} onClick={()=>change(k)}>{tabs[k]}</button>)}</div>}
   {tab==='rates'?(bill.free?<p>本工作室享受服务免扣点。调用仍需在授权范围和每日限额内。</p>:paidService&&!bill.accepted&&!pending?<p>请查看上方单价，确认后启用。</p>:tariff)
    :tab==='ledger'?<>
     {bill.ledger.map(v=><div className="sb-row" key={v.id}>
      <i>{v.delta>0?<ArrowDownLeft size={19}/>:<ArrowUpRight size={19}/>}</i>
      <div><b>{v.description}</b><small>{dateText(v.created)}{v.orderId&&' · '+v.orderId}</small></div>
      <b className="sb-total">{v.delta>0?'+':''}{points(v.delta)}</b>
     </div>)}
     {!bill.ledger.length&&<p>本页暂无使用明细。</p>}
    </>:<>
     {rows?.map(o=>{
      const status=o.invoice?.status||'none',store=['apple','huawei'].includes(o.channel);
      return <div key={o.id}>
       <div className="sb-row">
        <i><ReceiptText size={18}/></i>
        <div><b>{o.kind==='membership'?'协作网络':'服务点充值'} · {o.kind==='membership'?o.title:points(o.points)}</b>
         <small>{dateText(o.created)}　{channels[o.channel]}　{paymentState[o.status]}</small><small>订单号 {o.id}</small>
         {o.status==='paid'&&store&&<p>请在{channels[o.channel]}的购买记录中查看收据或按平台指引申请发票。</p>}
         {status==='issued'&&<small>发票号码 {o.invoice.number}</small>}
         {['returned','issued'].includes(status)&&o.invoice.note&&<p>{o.invoice.note}</p>}
        </div>
        <div className="sb-total"><b>{amount(o.amountCents)}</b>
         {!invoice&&o.status==='paid'&&!store&&(['none','returned'].includes(status)?
          <button onClick={()=>{setInvoice(o.id);say('');fail('')}}>{invoiceState[status]}</button>:<small>{invoiceState[status]}</small>)}
        </div>
       </div>
       {invoice===o.id&&<><InvoiceForm order={o} submit={submitInvoice} cancel={()=>{setInvoice('');fail('')}}/>{notice}</>}
      </div>;
     })}
     {!rows?.length&&<p>本页暂无订单。协作入网和充值订单都会显示在这里。</p>}
    </>}
   {!invoice&&tab!=='rates'&&(page>0||bill.hasMore)&&<div className="sb-actions">
    <button disabled={!page} onClick={()=>run(()=>read(page-1))}>上一页</button>第 {page+1} 页
    <button disabled={!bill.hasMore} onClick={()=>run(()=>read(page+1))}>下一页</button>
   </div>}
  </>}
  {busy&&<small role="status">处理中…</small>}
 </fieldset>;
}
