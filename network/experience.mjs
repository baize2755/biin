// Anonymous guest workspace. No account, payment or network write API is reachable
// from this adapter. Replay a short, closed set of choices using the real order
// validation, price checks and state transitions on a fresh object each time.
import {randomBytes} from 'node:crypto';
import {isIP} from 'node:net';
import {clean,fail,number,obj} from './protocol.mjs';
import {renderTrial} from './experience-view.mjs';

const path='/ledger/experience/';
const site='https://biin.work';
const mail='liutong@foomym.com';
const services=[
 ['graphic','平面设计','主视觉海报','张',160000,'交付两种尺寸的宣传海报和可编辑源文件。','栖野设计','版式、字形与印刷色彩'],
 ['motion','动态影像','产品短片剪辑','条',280000,'交付 30 秒横版成片和竖版适配文件。','映川影像','选镜、节奏与画面衔接'],
 ['sound','声音制作','品牌声音设计','条',120000,'交付 15 秒混音成品与分轨音频。','听海声音','声音标识与动态混音']
].map(([id,group,name,unit,priceCents,scope,partner,review])=>({id,group,name,unit,priceCents,scope,partner,review}));
const bad=()=>fail('请重新核对体验单。',400);
function fields(row,allowed){
 obj(row);
 if(Object.keys(row).some(k=>!allowed.includes(k)))bad();
}
export function publicRates(cfg){
 // Invitation-only networks must explicitly publish a tariff. Old demonstration
 // rates and private store SKUs must not leak onto the public website.
 const publish=cfg.mode==='paid'||(cfg.mode==='invite'&&cfg.publishOffers===true);
 const offers=publish?cfg.plans.map(({id,title,months,amountCents})=>({id,title,months,amountCents})):[];
 return {mode:cfg.mode,revision:cfg.revision,offers,support:mail};
}
export function trialOrder(input,rules){
 fields(input,['service','quantity','due','payDue','steps','amountCents','counterCents']);
 const {service,quantity,due,payDue,steps,amountCents,counterCents}=input;
 const item=services.find(v=>v.id===service);
 if(!item||!Array.isArray(steps)||steps.length>12)bad();
 if(steps.filter(v=>v==='quote').length>1||steps.filter(v=>v==='deliver').length>4||
   steps.includes('quote')!==Object.hasOwn(input,'counterCents')||counterCents===amountCents)bad();
 const qty=number(quantity,'数量',1,99);
 const total=number(amountCents,'委托金额',1,99999999);
 const requestId='trialworkspace01',code='100001',supplier='100002';
 const data=clean('order',{to:supplier,requestId,title:item.name,scope:item.scope,
  profileVersion:1,lines:[{id:service,qty}],amountCents:total,due,payDue});
 const profile={name:item.partner,available:true,version:1,services:[item]};
 let order=rules.makeOrder(code,{name:'我的工作室'},profile,data);
 for(const next of steps){
  if(!['quote','acceptQuote','rejectQuote','accept','deliver','revise','approve'].includes(next))bad();
  const provider=['quote','accept','deliver'].includes(next);
  const action=clean('action',{id:order.id,version:order.version,action:next,requestId,
   ...(next==='quote'?{amountCents:number(counterCents,'调整报价',1,99999999),note:'根据交付要求调整报价'}:{}),
   ...(next==='deliver'?{url:site+path,note:order.status==='revision'?'已按反馈修改，请复核。':'首版已交付，请验收。'}:{}),
   ...(next==='revise'?{note:'请调整'+item.review+'，再提交一版。'}:{})});
  order=rules.advance(order,action,provider?supplier:code);
 }
 return {status:order.status,amountCents:order.amountCents,counterCents:order.quote?.amountCents,
  versions:order.deliveries.length,events:order.events.map(e=>({by:e.by===code?'委托方':'接单方',note:e.note}))};
}
export function createExperience(config,rules){
 return async function experience(req,res){
  if(req.url!==path||req.headers.cookie||req.headers.authorization||req.socket.remoteAddress!=='127.0.0.1'||
    !isIP(req.headers['x-biin-browser-ip']||''))fail('页面不存在。',404);
  const nonce=randomBytes(16).toString('hex');
  const send=(type,value)=>{
   const data=Buffer.from(value);
   res.writeHead(200,{'content-type':type+'; charset=utf-8','content-length':data.length,
    'cache-control':'private, no-store','referrer-policy':'no-referrer','x-frame-options':'DENY','x-content-type-options':'nosniff',
    'content-security-policy':"default-src 'none'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'; img-src 'self' data:; connect-src 'self'; style-src 'nonce-"+nonce+"'; script-src 'nonce-"+nonce+"'"});
   res.end(req.method==='HEAD'?undefined:data);
  };
  if(req.method==='GET'||req.method==='HEAD'){
   return send('text/html',renderTrial(publicRates(config()),services,nonce));
  }
  if(req.method!=='POST'||req.headers.origin!==site||req.headers['content-type']!=='application/json')fail('请在柏应网站体验。',403);
  let n=0;
  const chunks=[];
  for await(const part of req){n+=part.length;if(n>768)fail('内容太长。',413);chunks.push(part)}
  let body;
  try{body=obj(JSON.parse(Buffer.concat(chunks).toString('utf8')))}catch{bad()}
  if(Object.hasOwn(body,'plan')){
   fields(body,['plan','revision']);
   const rates=publicRates(config()),plan=rates.offers.find(p=>p.id===body.plan);
   if(!plan||rates.revision!==body.revision)fail('服务方案已更新，请刷新页面重新核对。',409);
   return send('application/json',JSON.stringify({plan,mode:rates.mode}));
  }
  return send('application/json',JSON.stringify(trialOrder(body,rules)));
 };
}
