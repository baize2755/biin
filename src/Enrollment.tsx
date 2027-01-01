import {useEffect,useState,useRef,type ReactNode} from 'react';
import {ArrowRight,Check,Clapperboard,ContactRound,Handshake,ShieldCheck,RefreshCw,Mail,MessagesSquare,UploadCloud,Sparkles} from 'lucide-react';
import QRCode from 'qrcode-generator';
// @ts-expect-error Inlined into the offline renderer by esbuild.
import links from './network-links.webp';
type Contact={email:string;feishu:string};
type Plan={id:string;months:number;title:string;amountCents:number;priceCents:number};
export type CheckoutOrder={id:string;channel:string;amountCents:number;planId:string;platform:string;wechatH5?:boolean;expiresAt?:number;expiresInMs?:number;expired?:boolean;payload?:{url?:string;codeUrl?:string;cashierUrl?:string}};
type Offer={wechatH5?:boolean;purchaseBlock?:string;mode:'paid'|'free'|'invite';revision:number;plans:Plan[];channels:string[];ocr:boolean;support:Contact;application?:{name:string;status:string;reason?:string;order?:CheckoutOrder}};
const fallback={email:'liutong@foomym.com',feishu:''};
const ask=(action:string,fields:Record<string,unknown>={})=>window.filmledger.opc('/enroll',{action,platform:'web',...webScene(),...fields}) as Promise<any>;
const money=(n:number)=>'¥'+(n/100).toFixed(2).replace(/\.00$/,'');
const channelName=(c:string)=>({wechat:'微信支付',alipay:'支付宝',huawei:'华为应用内支付',apple:'Apple 内购'}[c]||'原支付渠道');
function Contacts({support=fallback}:{support?:Contact}){
 const email=/^[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}$/.test(support.email)?support.email:fallback.email;
 return <div className="en-contact"><span>咨询与反馈</span><a href={'mailto:'+email}><Mail size={15}/>{email}</a>
  {/^https:\/\/([\w-]+\.)*feishu\.cn\//.test(support.feishu)&&<a href={support.feishu} target="_blank" rel="noopener noreferrer"><MessagesSquare size={15}/>联系飞书客服</a>}</div>
}
export function Support(){
 const [info,set]=useState(fallback);
 useEffect(()=>{let ok=true;ask('support').then(v=>{if(ok&&v?.email)set(v)}).catch(()=>{});return()=>{ok=false}},[]);
 return <Contacts support={info}/>;
}
async function documentPhoto(file:File){
 if(file.size>12*1024*1024||!['image/jpeg','image/png'].includes(file.type))throw Error('请选择 12 MB 内的 JPG 或 PNG 图片。');
 const image=await createImageBitmap(file);
 try{
  if(image.width*image.height>44000000)throw Error('图片像素过高，请裁剪证件区域后重试。');
  const scale=Math.min(1,1600/Math.max(image.width,image.height));
  const canvas=document.createElement('canvas');canvas.width=Math.round(image.width*scale);canvas.height=Math.round(image.height*scale);
  const ctx=canvas.getContext('2d')!;ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
  for(const q of [.88,.76,.64]){
   const jpeg=canvas.toDataURL('image/jpeg',q);
   if(jpeg.length<=2097175)return jpeg;
  }
  throw Error('请裁剪证件区域后重试。');
 }finally{image.close()}
}
export function isNative(){
 const ua=navigator.userAgent;
 return 'BiinMobile' in window||/BIINMobile\/|BIIN-Harmony|ArkWeb|; wv\)/i.test(ua)||(/iPhone|iPad|iPod/.test(ua)&&/AppleWebKit/.test(ua)&&!/Safari\//.test(ua));
}
// Never let a desktop QR fallback masquerade as a phone checkout on an older hub.
function phone(){
 return /iPhone|iPod|Android.+Mobile/i.test(navigator.userAgent)&&!/Electron/i.test(navigator.userAgent);
}
export function webScene(){
 return phone()&&!isNative()&&!/MicroMessenger|Weibo|QQ\//i.test(navigator.userAgent)?{wechatH5:true}:{};
}
export function webChannels(v:{wechatH5?:boolean;channels:string[]}){
 return v.channels.filter(c=>c!=='wechat'||(!isNative()&&(!phone()||!!webScene().wechatH5&&v.wechatH5===true)));
}
export function payTitle(c:string){
 return c==='wechat'?(phone()?'微信支付':'微信扫码支付'):channelName(c);
}
export function paymentUnavailable(block?:string){
 if(block==='fee_unset')return '此端暂未定价，请联系运营方核对。';
 if(block==='no_plan')return '请联系运营方核对可用套餐。';
 return phone()?'此浏览器暂未开放付款。可在电脑工作台查看可用渠道。':'请联系运营方核对支付渠道。';
}
export function canResume(order:CheckoutOrder){
 return order.platform==='web'&&!isNative()&&(order.channel==='alipay'||order.channel==='wechat'&&(order.wechatH5?!!webScene().wechatH5:!phone()));
}
export function canVerify(order:CheckoutOrder){
 return !isNative()&&['web','android'].includes(order.platform)&&['wechat','alipay'].includes(order.channel);
}
export function confirmCancellation(order:CheckoutOrder,subject:string){
 return window.confirm(`取消这笔${subject}订单？\n${channelName(order.channel)} · ${money(order.amountCents)}\n订单号 ${order.id}\n\n仅关闭渠道确认未付的订单，保留记录。已付款会按原订单处理，不会退款。`);
}
export function originalPayment(order:CheckoutOrder){
 // Query the original scene even on a different device. No launch data or proof from that device is required.
 return {orderId:order.id,platform:order.platform,wechatH5:order.wechatH5};
}
export function usePaymentExpired(order?:CheckoutOrder){
 // Prefer the server duration so an incorrect device clock cannot block a valid payment.
 // UI expiry hides the old link. Only the hub can clear an order.
 const [elapsedId,mark]=useState('');
 useEffect(()=>{
  if(!order||!canVerify(order)||order.expired)return;
  const remaining=order.expiresInMs??(order.expiresAt?order.expiresAt-Date.now():undefined);
  if(remaining===undefined)return;
  const timer=window.setTimeout(()=>mark(order.id),Math.max(0,remaining));
  return()=>window.clearTimeout(timer);
 },[order]);
 return !!order&&canVerify(order)&&(order.expired===true||order.id===elapsedId||
  (order.expiresInMs!=null?order.expiresInMs<=0:!!order.expiresAt&&order.expiresAt<=Date.now()));
}
export function Receipt({order,resume}:{order:CheckoutOrder;resume:()=>void}){
 if(order.platform==='android')return <p>请在安卓应用继续支付，也可在这里核对付款结果。</p>;
 if(!canResume(order))return <p>{order.wechatH5?'请在原手机的系统浏览器继续支付。':'请在电脑工作台继续微信扫码支付。'}已扣款可直接查询结果。</p>;
 if(order.channel==='wechat'&&order.wechatH5){
  const link=order.payload?.cashierUrl;
  return link&&/^https:\/\/biin\.work\/payments\/wechat\/checkout\/#[-_A-Za-z0-9]{43}$/.test(link)?
   <div className="en-handoff"><a className="en-pay" target="_blank" rel="noreferrer noopener" href={link}>前往柏应收银台 <ArrowRight size={16}/></a>
    <p>请在新页面核对金额，付款后回到这里查询结果。</p><button className="op-btn" onClick={resume}>入口过期，刷新原订单</button></div>:
   <button className="op-btn" onClick={resume}>继续原订单</button>;
 }
 const code=order.payload?.codeUrl,url=order.payload?.url;
 if(order.channel==='wechat'&&code&&/^weixin:\/\/wxpay\/bizpayurl\?[A-Za-z0-9_.~%=&+-]{1,512}$/.test(code)){
  const qr=QRCode(0,'M');qr.addData(code);qr.make();
  return <div className="en-qr"><img src={qr.createDataURL(5,20)} alt="使用微信扫描付款二维码"/><small>请用手机微信「扫一扫」，核对收款方和金额</small></div>
 }
 if(order.channel==='alipay'&&url?.startsWith('https://openapi.alipay.com/gateway.do?'))return <a className="en-pay" href={url} target="_blank" rel="noreferrer noopener">前往支付宝收银台 <ArrowRight size={16}/></a>
 return <button className="op-btn" onClick={resume}>继续原订单</button>;
}
export function Enrollment({children,workspace,invited,activate}:{children:ReactNode;workspace:string;invited:boolean;activate:()=>Promise<void>}){
 const [offer,setOffer]=useState<Offer>(),[error,setError]=useState(''),[busy,wait]=useState(false),[legacy,setLegacy]=useState(invited);
 const [name,setName]=useState(workspace.slice(0,50)),[city,setCity]=useState(''),[legal,setLegal]=useState(''),[kind,setKind]=useState('personal'),[image,setImage]=useState(''),[consent,allow]=useState(false);
 const [plan,select]=useState(''),[order,setOrder]=useState<CheckoutOrder>(),[status,note]=useState('');
 const locked=useRef(false);
 function accept(v:Offer){
  if(!v||!Array.isArray(v.plans)||!Array.isArray(v.channels))throw Error('请联系运营方核对中台版本。');
  setOffer({...v,channels:webChannels(v)});select(p=>v.plans.some(a=>a.id===p)?p:v.plans[0]?.id||'');
  const current=v.application?.order;
  setOrder(prev=>prev&&current?.id===prev.id?{...current,payload:prev.payload}:current);
 }
 const refresh=async()=>accept(await ask('catalog'));
 useEffect(()=>{let live=true;ask('catalog').then(data=>{if(live)accept(data)}).catch(()=>{if(live)setError('暂时无法获取开通方案。已有邀请可直接使用。')});return()=>{live=false}},[]);
 async function run(task:()=>Promise<void>){
  if(locked.current)return;locked.current=true;wait(true);setError('');note('');
  try{await task()}catch(e){setError(e instanceof Error?e.message:'请检查连接并刷新。已付款请勿重复支付。')}
  finally{locked.current=false;wait(false)}
 }
 const app=offer?.application,stage=app?.status,paid=offer?.mode==='paid';
 const expired=usePaymentExpired(order);
 const chosen=offer?.plans.find(p=>p.id===plan);
 const retry=()=>void run(refresh);
 function clear(){setImage('');setLegal('');allow(false)}
 const submit=()=>run(async()=>{accept(await ask('apply',{name,city,legalName:legal,identityType:kind,consent,image}));clear()});
 const buy=(channel:string)=>run(async()=>{
  if(order&&(expired||!canResume(order)))return;
  if(channel==='wechat'&&!offer?.channels.includes(channel))throw Error('此付款方式暂未开放，请先查询原订单。');
  try{
   const planId=order?.planId||plan;
   const result=await ask('order',{planId,revision:offer?.revision,channel,resumeOrderId:order?.id});
   if(!result.order?.id||result.order.platform!=='web'||result.order.planId!==planId||order&&result.order.id!==order.id||
    result.order.amountCents!==(order?.amountCents??chosen?.amountCents)||result.order.channel!==channel)throw Error('订单信息发生变化，请刷新后核对。');
   setOrder(result.order);await refresh();
  }catch(e){await refresh().catch(()=>{});throw e}
 });
 const checkOrder=(action:'verify'|'cancel')=>{
  const cancel=action==='cancel';
  if(!order||!canVerify(order)||locked.current||cancel&&!confirmCancellation(order,'协作入网'))return;
  return run(async()=>{
   // Remove the live payment link while the hub checks for a concurrent payment.
   if(cancel)setOrder({...order,payload:undefined});
   const r=await ask(action,{...originalPayment(order),proof:{},...(cancel?{confirmed:true}:{})})
    .catch(async e=>{await refresh().catch(()=>{});throw e});
   if(r.paid===true){await activate();return}
   await refresh();
   if(cancel)note(r.closed===true?'订单已取消，入网审核结果保留。':'渠道尚未确认关闭，订单仍待核验。请稍后查询，勿重复支付。');
   else note(r.closed?'原订单已关闭，请核对最新方案后重新下单。如有扣款，请先联系客服。':'还未确认收款。请稍后再查询，无需重复支付。');
  });
 };
 function step(){
  if(stage==='paid'||stage==='joined'||stage==='approved'&&offer?.mode==='free')return <>
   <ShieldCheck size={30}/><h3>{stage==='paid'?'已确认付款':'可以加入协作网络了'}</h3>
   <p>中台将为「{app?.name}」分配柏应号并自动连接。</p><button className="en-pay" onClick={()=>run(activate)}>开通并完善名片 <ArrowRight size={16}/></button></>;
  if((order||paid)&&isNative())return <><ShieldCheck size={28}/><h3>在柏应内开通</h3><p>返回应用的「协作网络」核对方案和购买记录。已付款请勿重复支付。</p></>;
  if(order)return <>
   <small className={expired?'en-expired':undefined}>{channelName(order.channel)} · {expired?'支付窗口已到期':'待确认'}</small><h3>{money(order.amountCents)}</h3><small>订单号 {order.id}</small>
   {!canVerify(order)?<p>请在原设备查看付款记录，返回应用完成开通。</p>:<>
    {expired?<p>先核对原订单。付款成功后继续开通，确认未付并关单后可重选方案。</p>:
     <Receipt order={order} resume={()=>buy(order.channel)}/>}
    <button className="en-pay" onClick={()=>checkOrder('verify')}>{expired?'核对并重新发起':'查询付款结果并开通'}</button>
    <button type="button" className="en-plain en-cancel" onClick={()=>checkOrder('cancel')}>取消订单</button></>}
   <small>已扣款请勿重复支付。遇到问题请提供订单号，勿发送证件。</small></>;
  if(stage==='review')return <><small>01　提交完成</small><h3>正在审核「{app?.name}」</h3><p>你可以离开这里继续工作。审核通过后，回到协作网络{paid?'选择方案':'领取柏应号'}。</p>
   <button className="en-pay" onClick={retry}><RefreshCw size={16}/>查看进度</button>
   <button className="en-plain" onClick={()=>run(async()=>{accept(await ask('withdraw'))})}>撤回申请并删除材料</button></>;
  if(stage==='approved'&&paid)return <><small>02　身份审核通过</small><h3>选择协作周期</h3>
   {offer?.plans.map(p=><button className="en-price" key={p.id} aria-pressed={plan===p.id} onClick={()=>select(p.id)}><span>{p.title} · {p.months} 个月</span><strong>{p.amountCents!==p.priceCents&&<del>{money(p.priceCents)}</del>} {money(p.amountCents)}</strong></button>)}
   <small>开通之日起计算，到期不自动续费。已有委托可继续处理。</small>
   {offer?.channels.length&&chosen&&!offer.purchaseBlock?offer.channels.map(c=><button className="en-pay" key={c} onClick={()=>buy(c)}>{payTitle(c)}　{money(chosen.amountCents)}</button>):
    <><p>{paymentUnavailable(offer?.purchaseBlock)}</p><button className="en-plain" onClick={retry}><RefreshCw size={16}/>刷新方案</button></>}</>;
  if(offer?.mode==='invite'||legacy&&!stage||!offer&&error)return <>{children}</>;
  if(!offer)return <><p>正在获取开通方式…</p><button className="en-plain" onClick={()=>setLegacy(true)}>我有邀请链接</button></>;
  return <><small>01　确认入网身份</small><h3>{paid?'申请加入':'免费申请加入'}</h3>
   {stage==='rejected'&&<p role="alert">请补充材料 · {app?.reason}</p>}
   {paid&&<div className="en-rates">{offer.plans.map(p=><span key={p.id}>{p.title} {money(p.amountCents)}</span>)}</div>}
   <div className="en-toggle">{['personal','company'].map(k=><button key={k} aria-pressed={kind===k} onClick={()=>{if(k!==kind){setKind(k);clear()}}}>{k==='personal'?'个人':'企业 / 组织'}</button>)}</div>
   <div className="en-fields"><label>公开名称<input maxLength={50} value={name} placeholder="你的名字或工作室" onChange={e=>setName(e.target.value)}/></label>
   <label>所在城市<input maxLength={40} value={city} placeholder="选填" onChange={e=>setCity(e.target.value)}/></label></div>
   <label className="en-upload">{image?<img src={image} alt="本地证件预览"/>:<UploadCloud size={22}/>}
    {image?'更换图片':kind==='personal'?'选择身份证人像面':'选择营业执照'}
    <input type="file" accept="image/jpeg,image/png" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void run(async()=>{clear();setImage(await documentPhoto(f))})}}/></label>
   <label>{kind==='personal'?'证件姓名':'企业全称'} · 仅供审核<input maxLength={100} value={legal} onChange={e=>setLegal(e.target.value)}/></label>
   {offer.ocr&&image&&<button className="en-plain" onClick={()=>{if(confirm('是否单独同意将本次证件照片发送至中台的豆包服务，仅用于提取名称？也可取消并手动填写。'))void run(async()=>{setLegal((await ask('recognize',{image,identityType:kind,consent:true})).name);note('请核对识别结果。')})}}><Sparkles size={15}/>用豆包识别名称</button>}
   <label className="en-agree"><input type="checkbox" checked={consent} onChange={e=>allow(e.target.checked)}/>我同意将证件与姓名提交柏应中台核对入网身份。仅主管理员可审核，处理后删除，待审最多保留 7 天。成员只见身份类型与公开资料。</label>
   <button className="en-pay" disabled={!consent||!name.trim()||!legal.trim()||!image} onClick={submit}>提交审核 <ArrowRight size={16}/></button>
   <small>{paid?'通过后再选择方案，本次不扣款。':'审核通过后即可免费开通。'}</small></>
 }
 return <div className="en-wrap">
  <section className="en-story"><div className="en-hero"><div><span>柏应　/　协作网络</span><h2>把擅长的事，<br/>带进下一部片。</h2></div><img src={links} alt=""/></div>
   <div className="en-list">{([[ContactRound,'亮出你的拿手活','放上作品、服务和报价，让制片人找到你。'],[Clapperboard,'为下一场戏找搭档','从航拍到调色，按城市、作品和档期挑选伙伴。'],[Handshake,'从邀约到交付','发委托、接单或组队合伙，双方确认每一步。']] as const).map(([Icon,title,sub])=><div key={title}><Icon size={21}/><div><b>{title}</b><p>{sub}</p></div></div>)}</div>
   <small><ShieldCheck size={17}/>客户和账本留在你的服务器，独立使用无需入网。</small>
  </section>
  <section className="en-card"><fieldset disabled={busy}>{step()}</fieldset>
   {status&&<p role="status">{status}</p>}{error&&<div className="en-error" role="alert">{error} <button onClick={retry}>刷新</button></div>}
   {legacy&&offer&&offer.mode!=='invite'&&!stage&&<button className="en-plain" onClick={()=>setLegacy(false)}>返回自助开通</button>}
   <Contacts support={offer?.support}/>
  </section>
 </div>
}
