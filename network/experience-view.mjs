// A public tool, built into the hub's signed provider bundle. No CDN or app session.
// Keep this browser function self-contained, including when bundled by esbuild.
function studio({rates,services}){
 const $=id=>document.getElementById(id);
 const write=(id,value)=>{$(id).textContent=value};
 const money=cents=>'¥'+(cents/100).toLocaleString('zh-CN',{maximumFractionDigits:2});
 const amount=id=>{
  const raw=$(id).value.trim();
  const cents=Math.round(Number(raw)*100);
  if(!/^\d{1,6}(?:\.\d{1,2})?$/.test(raw)||!Number.isSafeInteger(cents)||cents<1||cents>99999999){
   $(id).focus();throw Error('请填写 0.01 至 999999.99 元之间的金额，最多保留两位小数。');
  }
  return cents;
 };
 function date(plus){
  const now=new Date();
  now.setDate(now.getDate()+plus);
  return [now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
 }
 const focusAt=node=>{
  node.focus({preventScroll:true});
  node.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
 };
 async function send(body){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),13000);
  try{
   const res=await fetch('/ledger/experience/',{method:'POST',headers:{'Content-Type':'application/json'},
    credentials:'omit',cache:'no-store',redirect:'error',signal:controller.signal,body:JSON.stringify(body)});
   if(res.status===409&&body.plan)throw Error('方案已更新，请刷新页面后再次核对。');
   if(res.status===429)throw Error('操作较频繁，请稍后再试。');
   if(!res.ok)throw Error('本次操作未完成，请核对金额、日期和当前步骤后重试。');
   return await res.json();
  }catch(e){
   if(e instanceof TypeError||e.name==='AbortError')throw Error('连接暂时不可用，当前内容已保留，请重试。');
   throw e;
  }finally{clearTimeout(timer)}
 }
 function save(name,rows){
  const url=URL.createObjectURL(new Blob(['\ufeff',rows.join('\r\n')],{type:'text/plain;charset=utf-8'}));
  const link=document.createElement('a');
  link.download=name+'.txt';link.href=url;document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
 }
 const dialog=$('quote');
 let inquiry=0;
 $('close').onclick=()=>dialog.close();
 dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()});
 for(const btn of document.querySelectorAll('[data-plan]'))btn.onclick=async()=>{
  const plan=rates.offers.find(p=>p.id===btn.dataset.plan);
  write('quoteTitle',plan.title+'入网方案');write('quoteStatus','正在向柏应运营中台核对价格…');
  $('offer').hidden=true;dialog.showModal();
  const id=++inquiry;
  try{
   const result=await send({revision:rates.revision,plan:plan.id});
   if(inquiry!==id)return;
   const p=result.plan;
   if(result.mode!==rates.mode||p.amountCents!==plan.amountCents||p.months!==plan.months)throw Error('方案已更新，请刷新后重新核对。');
   write('quoteStatus','已核对网页方案 · '+date(0));write('quotePrice',money(p.amountCents));
   write('term',p.months+' 个月');$('offer').hidden=false;
   const summary=['柏应协作网络 · 网页方案核对单',date(0),'','服务项目　工作室协作网络使用权','服务内容　展示服务、委托接单、交付验收、对账跟进',
    '方案　'+p.title+'（'+p.months+' 个月）','服务费　'+money(p.amountCents)+' / 工作室','期限自开通起计算，单次购买。','协作双方约定的项目费用另行结算。',
    $('route').textContent,'本单仅供核价，不构成交易或付款凭证。','','开发、运营、销售及开票　杭州推拉摇移文化传媒有限公司',
    '网站备案与微信支付商户　福毛养猫（杭州）科技有限公司','开通、售后及退款咨询　'+rates.support,'https://biin.work/ledger/experience/'];
   $('quoteDownload').onclick=()=>save('柏应协作网络-'+p.months+'个月-'+date(0),summary);
   $('ask').href='mailto:'+rates.support+'?subject='+encodeURIComponent('咨询柏应协作网络 · '+p.months+' 个月')+'&body='+
    encodeURIComponent('你好，我想了解柏应协作网络的开通条件和流程，已核对 '+p.months+' 个月方案，网页服务费 '+money(p.amountCents)+'。请回复本邮箱。');
  }catch(e){if(inquiry===id)write('quoteStatus',e.message)}
 };
 let item,order,reply,busy=false;
 $('due').value=date(7);$('payDue').value=date(14);
 $('due').onchange=()=>{if($('payDue').value<$('due').value)$('payDue').value=$('due').value};
 function updatePrice(){
  const count=Number($('count').value);
  if(Number.isInteger(count)&&count>0&&count<100)$('total').value=String(item.priceCents*count/100);
 }
 function select(id){
  if(busy||order)return;
  item=services.find(s=>s.id===id);
  for(const el of document.querySelectorAll('[data-pick]'))el.setAttribute('aria-pressed',String(el.dataset.pick===item.id));
  $('title').value=item.name;$('scope').value=item.scope;$('count').value='1';
  write('unit','数量（'+item.unit+'）');write('unitPrice','参考单价 '+money(item.priceCents)+' / '+item.unit+' · 可协商');
  updatePrice();write('notice','');
 }
 for(const option of document.querySelectorAll('[data-pick]'))option.onclick=()=>select(option.dataset.pick);
 $('count').oninput=updatePrice;
 select(services[0].id);
 function draft(){
  const count=Number($('count').value);
  if(!Number.isInteger(count)||count<1||count>99)throw Error('请填写 1 到 99 之间的整数数量。');
  if(!$('title').value.trim()||!$('scope').value.trim())throw Error('请填写项目名称和交付要求。');
  if(!$('due').value||!$('payDue').value||$('due').value>$('payDue').value||![$('due').value,$('payDue').value].every(d=>/^20\d\d-\d\d-\d\d$/.test(d)))throw Error('请核对日期，付款日不能早于交付日。');
  return {service:item.id,quantity:count,due:$('due').value,payDue:$('payDue').value,amountCents:amount('total'),steps:[]};
 }
 const labels={invited:'待接单',accepted:'待交付',revision:'修改中',delivered:'待验收',approved:'已验收'};
 function download(pdf=false){
  try{
   const d=order||draft();
   const rows=['柏应协作网络　'+(order?'协作体验记录':'项目委托需求单'),'生成日期　'+date(0),'',
    '项目　'+$('title').value.trim(),'服务　'+item.group+' · '+d.quantity+item.unit,'交付要求　'+$('scope').value.trim(),
    '预计交付　'+d.due,'约定付款　'+d.payDue,'委托预算　'+money(d.amountCents)];
   if(order)rows.push('当前金额　'+money(reply.amountCents),'状态　'+labels[reply.status],'','过程记录',...reply.events.map((e,i)=>(i+1)+'　'+e.by+'　'+e.note));
   rows.push('','由柏应免费协作工具生成。仅供沟通参考，未对外发送、签约或付款，不作为交易凭据。','https://biin.work/ledger/experience/');
   if(pdf===true){
    const page=$('paper');
    page.replaceChildren();
    const add=(name,value)=>{const el=document.createElement(name);el.textContent=value;page.append(el)};
    add('b','BIIN  /  柏应协作网络');add('h1',rows[0].split('　').at(-1));
    for(const row of rows.slice(1))if(row)add(row==='过程记录'?'h3':'p',row);
    window.print();
    return;
   }
   save('柏应-'+(order?'协作体验记录':'委托需求单')+'-'+date(0),rows);write('notice','已生成文本文件，请在浏览器下载中查看。');
  }catch(e){write('notice',e.message)}
 }
 $('exportDraft').onclick=download;$('exportOrder').onclick=download;
 const done=$('progress');
 function paint(){
  const {status,events,versions,counterCents,amountCents}=reply;
  const quoted=status==='invited'&&!!counterCents;
  const key=quoted?'quoted':status;
  const phase={invited:1,quoted:1,accepted:2,revision:2,delivered:3,approved:4}[key];
  for(const [i,node] of [...document.querySelectorAll('.steps li')].entries()){
   node.className=i<phase?'past':i===phase?'now':'';
  }
  write('job',$('title').value.trim());write('partner',item.partner+' · 示例伙伴');
  write('jobScope',$('scope').value.trim());write('jobDue',order.due+' 交付 · '+order.payDue+' 付款');
  write('status',quoted?'报价待确认':labels[status]);write('jobPrice',money(amountCents));
  write('role',({invited:'接单方',quoted:'委托方',accepted:'接单方',revision:'接单方',delivered:'委托方',approved:'双方'})[key]);
  write('prompt',({invited:'接受预算，或提出新的报价',quoted:'对方报价 '+money(counterCents||0)+'，是否接受？',accepted:'双方已确认，提交首版成果',
   revision:'根据反馈提交修改版',delivered:'第 '+versions+' 版已交付，请验收',approved:'验收完成，约定应付 '+money(amountCents)})[key]);
  write('advice',({invited:'你现在代示例伙伴回应委托。',quoted:'接受后，协作单会采用协商后的金额。',accepted:'体验中自动附上示例交付说明，不必上传文件。',
   revision:'请调整'+item.review+'，再提交一版。',delivered:'核对'+item.review+'。'+(versions>=4?'体验最多提交四版。':'如需修改，可将要求反馈给接单方。'),
   approved:'你可以导出这份记录。体验结束，未产生应付款或资金划转。'})[key]);
  for(const node of document.querySelectorAll('[data-when]'))node.hidden=!node.dataset.when.split(' ').includes(key);
  $('negotiate').hidden=key!=='invited'||order.steps.includes('quote');$('negotiate').open=false;
  $('revise').hidden=key!=='delivered'||versions>=4;
  $('counter').value=String(Math.min(amountCents+20000,99999999)/100);
  const track=$('track');track.replaceChildren();
  for(const event of events){
   const li=document.createElement('li'),small=document.createElement('b');
   small.textContent=event.by;li.append(small,document.createTextNode(event.note));track.append(li);
  }
  $('editor').hidden=true;done.hidden=false;
 }
 async function progress(action){
  if(busy)return;
  busy=true;write('notice','');
  const buttons=[...document.querySelectorAll('#studio button')];
  buttons.forEach(b=>b.disabled=true);
  try{
   let next;
   if(!order)next=draft();
   else{
    next={...order,steps:[...order.steps,action]};
    if(action==='quote'){
     next.counterCents=amount('counter');
     if(next.counterCents===order.amountCents)throw Error('新报价与原预算相同，可以直接接受委托。');
    }
   }
   const result=await send(next);order=next;reply=result;
   paint();focusAt($('studio'));
  }catch(e){write('notice',e.message)}
  finally{busy=false;buttons.forEach(b=>b.disabled=false)}
 }
 $('editor').onsubmit=e=>{e.preventDefault();progress('start')};
 for(const node of document.querySelectorAll('[data-act]'))node.onclick=()=>progress(node.dataset.act);
 $('again').onclick=()=>{
  if(busy)return;
  order=null;reply=null;done.hidden=true;$('editor').hidden=false;
  for(const node of document.querySelectorAll('.steps li'))node.className='';
  document.querySelector('.steps li').className='now';write('notice','');focusAt($('studio'));
 };
 for(const node of document.querySelectorAll('a[href="#studio"],a[href="#plans"]'))node.onclick=e=>{
  e.preventDefault();
  const dest=node.hash.slice(1);
  history.replaceState(null,'','/ledger/experience/#'+dest);focusAt($(dest));
 };
 $('print').onclick=$('printDraft').onclick=()=>download(true);
}


const css=`
*{box-sizing:border-box}
:root{--ink:#13264c;--muted:#566989;--blue:#364cc0;--line:#dde5f4;--soft:#eff3ff;--edge:clamp(16px,4vw,64px);color-scheme:light}
html{scroll-behavior:smooth;scroll-padding-top:20px}
body{margin:0;background:radial-gradient(ellipse 65% 440px at 95% 0,#e2f6fa,transparent),radial-gradient(ellipse 70% 550px at 9% 1%,#e9ebff,transparent),#f5f7fc;color:var(--ink);font:15px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif;-webkit-font-smoothing:antialiased}
[hidden]{display:none!important}
h1,h2,h3,p,ul,ol,dl,dd{margin:0}
h1,h2,h3{line-height:1.35;letter-spacing:-.025em;text-wrap:balance}
h2{font-size:clamp(22px,2vw,27px)}
p{color:var(--muted);text-wrap:pretty}#paper{display:none}#plans:focus{outline:none}
body>header,body>main,body>footer{max-width:1140px;width:calc(100% - var(--edge)*2);margin-inline:auto}
header,nav,.line,.group,.brand,.split,.pill,.select,.plan,.board,.tags,.action,footer,.cost{display:flex;align-items:center;gap:14px}
header,footer,.line,.split,.plan,.board{justify-content:space-between}
header{height:86px}
a,button,summary{cursor:pointer}
a{text-decoration:none;color:var(--blue)}
a:hover{text-decoration:underline;text-underline-offset:5px}
button,input,textarea{font:inherit;color:inherit}
button{background:transparent;border:0;padding:0}
button:disabled{opacity:.55;cursor:wait}
:focus-visible{outline:3px solid #8296ff;outline-offset:3px}
.brand{gap:10px;font-size:21px;letter-spacing:.02em;color:var(--ink);font-weight:800}
.brand:hover{text-decoration:none}
.brand img{border-radius:26%;box-shadow:0 4px 14px #4653b32b}
.brand span{border-left:1px solid #b6c4dd;padding-left:14px;font-size:16px;font-weight:600;letter-spacing:0}
nav{gap:28px;font-weight:500}
nav a{color:#30456a}
.btn{display:inline-flex;gap:10px;align-items:center;justify-content:center;border-radius:13px;font-weight:600;font-size:15px;line-height:1.4;padding:13px 21px;min-height:46px;transition:background .18s,box-shadow .18s,transform .18s}
.btn:hover,.plan:hover{transform:translateY(-2px);text-decoration:none;box-shadow:0 8px 20px #2035791a}
.btn i,.plan i{font:normal 21px/1 sans-serif}
.light{background:var(--soft);color:var(--blue)}
.dark{color:#fff;background:linear-gradient(105deg,#354bb7,#5652c9);box-shadow:0 5px 14px #253c9320}
nav .btn{font-size:14px;padding:10px 17px;min-height:41px;background:#ffffffcc;border:1px solid #ffffff;color:var(--blue)}
.hero{position:relative;isolation:isolate;overflow:hidden;padding:clamp(30px,4vw,54px) clamp(24px,5vw,64px);border-radius:32px;background:radial-gradient(ellipse 32% 160% at 100% 115%,#8ddbdc78,transparent),radial-gradient(ellipse 44% 130% at 65% 0%,#8374ef88,transparent),linear-gradient(120deg,#1c2d79 5%,#404db5 54%,#715bd5);color:white}
.hero h1{font-size:clamp(32px,3.4vw,47px);letter-spacing:-.025em;line-height:1.24;margin:12px 0 16px}
.hero p{color:#eef3ff;font-size:16px;max-width:490px;max-width:min(54%,490px);line-height:1.8}
.eyebrow,.pill,.tag{font-weight:600;font-size:13px;line-height:1.5}
.eyebrow{display:flex;align-items:center;gap:9px;color:#d8e0ff;letter-spacing:.1em}
.eyebrow:before{content:'';width:8px;height:8px;display:inline-block;background:#9cffe5;border-radius:100%;box-shadow:0 0 0 4px #9cffe520}
.hero .group{gap:22px;margin-top:24px}
.hero .btn{background:#fff;color:#3445ad}
.hero .plain{color:#f4f6ff;font-size:15px}
.art{position:absolute;z-index:-1;right:2.1%;width:44%;height:96%;top:2%}
.rays{position:absolute;right:-18%;bottom:-56%;width:94%;z-index:-2;pointer-events:none}
.box{border:1px solid var(--line);box-shadow:0 10px 32px #243d7510;background:white;border-radius:26px;padding:clamp(18px,3vw,32px);margin-top:22px}
.board{gap:32px}
.board>.intro{max-width:326px}
.board h2{font-size:22px;margin:0 0 6px}
.board p,.muted,small,footer,.info{font-size:13px;color:var(--muted)}
.board .intro p{line-height:1.75}
.pill{background:var(--soft);color:var(--blue);border-radius:20px;padding:4px 11px;display:inline-flex;white-space:nowrap}
.intro .pill{margin-bottom:10px}
.rates{flex:1;display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:14px}
.plan{position:relative;display:block;border-radius:18px;padding:17px 21px;border:1px solid #dce3fa;background:#f5f8ff;text-align:left;transition:.18s;min-width:0}
.plan:hover{border-color:#919ff5}
.plan.best{background:linear-gradient(115deg,#eeefff,#f2f2ff 54%,#e8f5fe);border-color:#cdd4ff}
.plan .label{font-size:16px;font-weight:650;overflow-wrap:anywhere}
.tag{display:inline-flex;background:#494ec5;color:white;border-radius:7px;padding:2px 7px;font-size:12px}
.plan strong,.big{font:700 32px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;letter-spacing:-.03em;font-variant-numeric:tabular-nums}
.cost{gap:8px;align-items:baseline;margin:5px 0 6px}
.cost small{font-size:13px}
.view{color:var(--blue);font-weight:550;font-size:14px}
.view i{margin-left:5px}
#plans>small{display:block;margin-top:18px;border-top:1px solid var(--line);padding-top:14px;line-height:1.65}
#studio{margin-top:32px;outline:none;scroll-margin-top:3px}
#studio p,.info p{margin-top:6px;font-size:14px}
#studio .line{align-items:start}
.steps{list-style:none;display:grid;grid-template-columns:repeat(4,1fr);padding:0;margin:23px 0 25px;counter-reset:step;background:#f5f7fc;border-radius:14px;overflow:hidden;color:#61708b}
.steps li{font-size:14px;display:flex;justify-content:center;gap:10px;align-items:center;padding:13px 0;font-weight:550}
.steps li:before{counter-increment:step;content:counter(step);display:inline-grid;place-items:center;width:23px;height:23px;border:1px solid #cfdaec;border-radius:100%;font-size:12px}
.steps li.now{color:white;background:linear-gradient(120deg,#4256c9,#5854be);border-radius:14px}
.steps .past{color:#404bb4;background:#e9eeff}
.steps .past:before{content:'✓';background:#d9e2ff;border-color:transparent}
.select{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin-bottom:22px}
.select button{display:flex;align-items:center;text-align:left;gap:15px;padding:14px;background:white;border-radius:15px;border:1px solid var(--line);line-height:1.45;transition:.2s}
.select button[aria-pressed=true]{box-shadow:inset 0 0 0 1px #5c6ada;border-color:#5c6ada;background:#f6f8ff}
.select button[aria-pressed=true] b{color:#3547b7}
.select svg{width:52px;height:52px;flex:none}
.select small,.select b{display:block}
.select small{margin-top:3px}
.fields,.details,.cols{display:grid;grid-template-columns:1fr 1fr;gap:16px 26px}
.fields{grid-template-rows:auto auto auto}
.twocols{display:grid;grid-template-columns:.8fr 1.2fr;gap:16px}
label{display:block;font-size:14px;font-weight:550}
label>small{font-weight:400}
#unitPrice{display:block;font-size:12px}
input,textarea{display:block;padding:11px 13px;border:1px solid #d3ddee;border-radius:11px;width:100%;min-width:0;min-height:46px;font-weight:400;font-size:16px;background:#fff;margin:6px 0 0;line-height:1.45}
input:focus,textarea:focus{outline:2px solid #7f93f1;outline-offset:1px}
textarea{resize:vertical;height:132px}
.scope{grid-column:1;grid-row:2 / 4}
.fields .split{gap:8px}
.action{flex-wrap:wrap;margin-top:20px}
#editor .action{border-top:1px solid var(--line);padding-top:20px;justify-content:flex-end}
#editor .action small{margin-right:auto}
#notice:not(:empty){color:#424dae;font-size:14px;margin-top:15px;padding:12px;background:#f0f3ff;border-radius:11px;overflow-wrap:anywhere}
.details{grid-template-columns:1.05fr 1fr;align-items:start;gap:26px}
.job{padding:23px;background:linear-gradient(135deg,#f0f2ff,#f1f8ff);border-radius:17px;overflow-wrap:anywhere}
.job p{white-space:pre-wrap}
h3{font-size:19px}
.job .split{margin-bottom:12px}
.job hr{margin:19px 0;border:0;border-top:1px solid #d8e3f9}
.job .big{display:block}
.job .pill{background:white}
.job label{margin-top:10px}
summary,.text{font-size:14px;color:#3344ae;font-weight:600}
summary{padding:15px 0 3px}
#track{list-style:none;margin:18px 0 0;padding:0 0 0 7px}
#track li{border-left:2px solid #e1e8fb;position:relative;display:grid;grid-template-columns:47px 1fr;align-items:start;padding:0 0 18px 20px;gap:11px;color:#435575;font-size:14px}
#track li:last-child{border-color:transparent}
#track li:before{content:'';width:10px;height:10px;position:absolute;left:-6px;top:6px;border-radius:50%;background:#a2b0dd;box-shadow:0 0 0 4px white}
#track li:last-child:before{background:#4b52c1;box-shadow:0 0 0 4px #e9edfe}
#track li b{font-size:13px;color:#3447a4}
.info{display:grid;grid-template-columns:1.1fr 1fr;gap:26px;padding:30px 0 26px;line-height:1.9}
.info h3{font-size:16px;color:var(--ink)}
footer{border-top:1px solid #d8e2f3;padding:20px 0 32px;flex-wrap:wrap}
footer .group{gap:20px}
footer a{color:#41557c}
dialog{padding:0;margin:auto;border:0;width:min(92vw,490px);border-radius:23px;box-shadow:0 36px 100px #101d5240;color:var(--ink);max-height:90dvh}
dialog::backdrop{background:#17244b73;backdrop-filter:blur(4px)}
.dialog{padding:24px}
#close{width:39px;height:39px;border-radius:12px;background:#eff3fa;color:#334a74;font-size:24px;line-height:1}
dialog h2{font-size:22px}
dialog p{font-size:14px;color:#415474;margin:14px 0 6px}
dialog dl{background:linear-gradient(135deg,#eef1ff,#eaf7ff);border-radius:16px;padding:18px;margin-top:14px}
dialog dl div{display:flex;justify-content:space-between;align-items:center;gap:10px}
dt{font-size:14px;color:var(--muted)}
dd{font-weight:650}
dialog .action{gap:9px}
dialog .action .btn{flex:1;padding-inline:8px}
dialog small{display:block;margin:12px 0}
@media(max-width:1000px){
 .board{display:block}
 .board>.intro{max-width:none;margin-bottom:15px}
 .board .intro h2{display:inline-block;vertical-align:middle;margin:0 12px 6px 0}
 .intro .pill{float:right;margin:2px 0 0}
 .rates{grid-template-columns:repeat(2,minmax(0,1fr))}
 .select button{gap:8px}
 .select svg{width:42px;height:42px}
 .select small{font-size:12px}
 .fields,.details,.cols{gap:14px}
 .twocols{gap:12px}
}
@media(max-width:740px){
 nav>a:not(.btn){display:none}
 header{height:67px}
 .brand{font-size:18px;gap:8px}
 .brand img{width:31px;height:31px}
 .brand span{font-size:14px;padding-left:9px}
 nav .btn{padding:7px 12px;font-size:13px;min-height:37px}
 .hero{padding:27px 22px;border-radius:24px}
 .hero p{max-width:100%;font-size:14px}
 .hero h1{font-size:clamp(26px,6.8vw,35px);margin:10px 0 12px}
 .hero .group{margin-top:18px;gap:16px}
 .hero .plain{font-size:14px}
 .art{width:31%;height:auto;top:14px;right:-6px}
 .rays{width:155%;right:-53%;bottom:-50%}
 .box{margin-top:16px;border-radius:21px}
 .btn{font-size:14px;min-height:43px;padding:10px 16px}
 .plan{padding:14px}
 .rates{gap:9px}
 .plan .split{justify-content:start;gap:6px;flex-wrap:wrap}
 .plan .label{font-size:15px}
 .plan .tag{font-size:11px;padding:2px 5px}
 .cost{display:block}
 .plan strong{font-size:28px}
 .cost small{display:block;font-size:12px}
 #studio{margin-top:16px}
 #studio .line{flex-wrap:wrap;gap:9px}
 #studio p,.info p{font-size:13px}
 .steps{margin:18px 0}
 .steps li{font-size:13px;gap:6px;padding:10px 0}
 .steps li:before{width:18px;height:18px;font-size:11px}
 .select{gap:7px;margin-bottom:16px}
 .select button{display:block;padding:11px 0;text-align:center}
 .select svg{width:34px;height:34px}
 .select small{display:none}
 .select b{font-size:13px}
 .fields,.details,.info{grid-template-columns:100%}
 .scope{grid-row:auto;grid-column:auto}
 textarea{height:84px}
 .fields .cols,.fields .twocols{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
 input{padding:10px 7px}
 .action{gap:9px;margin-top:16px}
 #editor .action{padding-top:15px}
 #editor .action small{width:100%}
 .job{padding:16px}
 .info{gap:15px;padding:22px 5px 20px}
 footer{display:block;font-size:12px}
 footer .group{margin-top:9px}
 .dialog{padding:19px}
}
@media(max-width:370px){
 .art{width:25%;top:22px;right:1px}
 .hero{padding:22px 16px}
 .hero h1{font-size:24px}
 .tag{display:none}
 .plan{padding:10px}
 .plan strong{font-size:25px}
 .steps li{gap:4px;font-size:12px}
 .btn{padding-inline:12px}
 .select b{font-size:12px}
}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}*,*:before{transition:none!important}}
@media print{
 @page{size:A4;margin:20mm}
 body{background:#fff}
 body>header,body>main,body>footer,dialog{display:none!important}
 #paper{display:block;font-size:11pt;line-height:1.65;overflow-wrap:anywhere;white-space:pre-wrap}
 #paper b{color:var(--blue)}
 #paper h1{margin:14px 0 20px;padding-bottom:14px;border-bottom:2px solid var(--blue)}
 #paper h3{margin:20px 0 8px}
 #paper p{margin:8px 0;color:#182138;break-inside:avoid}
 #paper p:nth-last-child(2){padding-top:14px;border-top:1px solid #ccd3e1;margin-top:25px}
 #paper p:nth-last-child(-n+2){font-size:9pt;color:#51617e}
}
`;

const illustration=`<svg class="rays" aria-hidden="true" viewBox="0 0 760 420" fill="none">
${Array.from({length:36},(_,j)=>`<path d="M -10 ${392-j*5} C 280 ${420-j*7} 290 ${4+j*7} 482 ${63+j*4} S 730 286 820 ${60+j*6}" stroke="#c9e9ff" stroke-width=".75" opacity=".24"/>`).join('')}</svg>
<svg class="art" aria-hidden="true" viewBox="0 0 490 334" fill="none">
<defs>
<linearGradient id="a1" x2=".6" y2="1"><stop stop-color="#f5fcff"/><stop offset="1" stop-color="#ccd5ff"/></linearGradient>
<linearGradient id="a2" x2=".7" y2=".8"><stop stop-color="#b2ecff"/><stop offset="1" stop-color="#7376e9"/></linearGradient>
<linearGradient id="a3" x2=".7" y2="1"><stop stop-color="#565ae3"/><stop offset="1" stop-color="#a6b5ff"/></linearGradient>
<linearGradient id="a4" x2=".6" y2="1"><stop stop-color="#a1ffe2"/><stop offset="1" stop-color="#6bdddf"/></linearGradient>
<filter id="a5" x="-50%" y="-50%" width="200%" height="220%"><feDropShadow dx="0" dy="16" stdDeviation="14" flood-color="#0b1470" flood-opacity=".36"/></filter>
</defs>
<g stroke="#d3e4ff" opacity=".45"><ellipse cx="246" cy="165" rx="221" ry="89" transform="rotate(-18 246 165)" stroke-dasharray="5 6"/><ellipse cx="246" cy="165" rx="158" ry="142" transform="rotate(-26 246 165)" opacity=".5"/></g>
<g transform="translate(225 181) rotate(16)" filter="url(#a5)">
<rect width="197" height="212" rx="24" x="-50" y="-123" fill="url(#a2)" stroke="#c2d7ff" stroke-width="2"/>
<path d="M70 -94H118M54 -77H118M88 -60H118M91 -43H118" stroke="white" opacity=".75" stroke-width="7" stroke-linecap="round"/>
</g>
<g transform="translate(207 156) rotate(-12)" filter="url(#a5)">
<rect width="188" height="230" x="-94" y="-115" rx="24" fill="url(#a1)" stroke="#fff" stroke-width="2"/>
<rect x="-76" y="-92" width="152" height="106" rx="13" fill="url(#a2)"/>
<circle cx="39" cy="-59" r="20" fill="#fff9df"/>
<path d="M-76 -9Q-20 -78 13 -30L59 14H-64Q-76 14 -76 0" fill="url(#a3)"/>
<path d="M-47 14Q13 -47 76 -25V1Q76 14 63 14" fill="#4c5bc2"/>
<g stroke-linecap="round" stroke-width="9"><path d="M-69 43H4" stroke="#5464c1"/><path d="M-69 65H48M-69 85H9" stroke="#afbdec"/></g>
</g>
<g transform="translate(317 227) rotate(8)" filter="url(#a5)"><rect x="-46" y="-46" width="92" height="92" rx="27" fill="url(#a4)" stroke="#c9fff1" stroke-width="2"/><path d="M-20 0L-5 15 21 -15" stroke="#20647c" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/></g>
<g transform="translate(86 191) rotate(-12)" filter="url(#a5)"><rect x="-37" y="-36" width="74" height="57" rx="17" fill="url(#a3)" stroke="#d0deff" stroke-width="2"/><path d="M-21 18L-23 32 -4 19" fill="#9eacfc"/><path d="M-19 -8H-18M0 -8H1M18 -8H19" stroke="white" stroke-width="8" stroke-linecap="round"/></g>
<path d="M366 8Q367 34 390 35Q367 39 366 60Q364 39 341 35Q365 34 366 8M65 68Q66 82 80 83Q66 85 65 99Q63 84 50 83Q63 82 65 68" fill="#f1fffb"/>
<circle cx="447" cy="133" r="7" fill="#a4fff2"/><circle cx="115" cy="293" r="5" fill="#d5ddff"/>
</svg>`;
const badges=[
 '<rect width="52" height="52" rx="14" fill="#e1e8ff"/><path d="M13 37l3-11L34 8l10 10-18 18-11 3z" fill="#5361ce"/><path d="M16 26l10 10-13 3z" fill="#8799ef"/><path d="M25 39h15M30 14l9 9" stroke="#fff" stroke-width="3"/>',
 '<rect width="52" height="52" rx="14" fill="#ece5ff"/><path fill="#8260d4" d="M9 19h34v17a4 4 0 0 1-4 4H13a4 4 0 0 1-4-4z"/><path d="M9 14l32-5 1 6-32 5" fill="#a991f1"/><path d="M23 24l10 6-10 6" fill="#fff"/>',
 '<rect width="52" height="52" rx="14" fill="#daf4f7"/><path d="M12 24v5m7-12v18m7-25v32m7-21v10m7-12v14" stroke="#377894" stroke-width="4" stroke-linecap="round"/>'
];
const escape=text=>String(text).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const money=n=>'¥'+(n/100).toLocaleString('zh-CN',{maximumFractionDigits:2});
export function renderTrial(rates,services,nonce){
 const {mode,offers,support}=rates;
 const params=JSON.stringify({rates,services}).replaceAll('<','\\u003c');
 const trial=mode==='invite',free=mode==='free';
 const six=offers.find(x=>x.months===6);
 const options=offers.map(p=>{
  const saving=six&&p.months===12?six.amountCents*2-p.amountCents:0;
  return `<button type="button" class="plan${saving>0?' best':''}" data-plan="${escape(p.id)}" aria-haspopup="dialog">
  <span class="split"><span class="label">${escape(p.title)}</span>${saving>0?`<span class="tag">省 ${money(saving)}</span>`:''}</span>
  <span class="cost"><strong>${money(p.amountCents)}</strong><small>/ ${p.months} 个月</small></span>
  <span class="view">核对方案 <i>→</i></span></button>`;
 }).join('');
 const badge=trial?'凭邀请开通':free?'免费入网':'付费入网';
 const route=trial?'请先联系运营方获取邀请。由管理员在自己的工作台打开「协作网络」，使用邀请链接加入。':'请由管理员登录自己的工作台，打开「协作网络」，按提示提交资料并选择可用方案。';
 const provider='杭州推拉摇移文化传媒有限公司',merchant='福毛养猫（杭州）科技有限公司';
 return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>柏应协作网络 · 在线体验与入网方案</title><link rel="canonical" href="https://biin.work/ledger/experience/">
 <meta name="description" content="面向创作者和工作室，展示服务、发出项目委托、协商报价、交付验收。免费制作需求单并核对柏应协作网络的入网方案。">
 <link rel="icon" href="/ledger/icon.png"><style nonce="${nonce}">${css}</style></head>
 <body id="top"><header><a class="brand" href="#top"><img src="/ledger/icon.png" width="39" height="39" alt="">柏应<span>协作网络</span></a>
 <nav aria-label="服务导航"><a href="#studio">在线体验</a><a href="#plans">入网方案</a><a href="#contact">联系与售后</a><a class="btn" href="/ledger/access/">登录工作台 <i>↗</i></a></nav></header>
 <main>
 <section class="hero">${illustration}
 <div class="eyebrow">柏应 · 创作协作服务</div>
 <h1>从委托到验收，<br>每次合作有据可查</h1>
 <p>工作室可以展示服务、找到合适的伙伴。从一张海报到一支短片，把报价、交期和每一版反馈都记在同一张协作单里。</p>
 <div class="group"><a class="btn" href="#studio">免费体验协作 <i>→</i></a><a class="plain" href="#plans">查看入网方案 ↓</a></div></section>
 <section id="plans" tabindex="-1" class="box" aria-labelledby="plans-title"><div class="board"><div class="intro">
 <span class="pill">${badge}</span><h2 id="plans-title">工作室入网方案</h2>
 <p>${free?'工作室管理员可在协作网络申请开通。':'按工作室收取服务费，包含名片展示、发单接单、交付验收和对账跟进。'}</p></div>
 <div class="rates">${options||`<div><p>${free?'当前入网无需购买方案。':'当前仅限邀请，暂未公开入网报价。'}</p><a href="#contact">查看开通方式 →</a></div>`}</div></div>
 <small>${offers.length?'网页价格由柏应运营中台提供。'+(offers.some(p=>p.months===12&&six&&p.amountCents<2*six.amountCents)?'全年节省金额按两次半年费用计算。':'')+'':''}具体项目费用由协作双方另行约定。此页不收款。</small></section>
 <section id="studio" class="box" tabindex="-1" aria-labelledby="studio-title"><div class="line">
 <div><h2 id="studio-title">试做一张协作单</h2><p>免费制作需求单，轮流体验委托方和接单方。使用示例伙伴，不发出真实订单。刷新前请导出记录。</p></div>
 <span class="pill">免登录 · 免费使用</span></div>
 <ol class="steps"><li class="now">委托</li><li>接单</li><li>交付</li><li>验收</li></ol>
 <noscript>请启用浏览器的 JavaScript 以使用在线体验和实时核价功能。</noscript>
 <form id="editor" autocomplete="off">
 <div class="select" role="group" aria-label="选择服务">
 ${services.map((s,i)=>`<button type="button" data-pick="${s.id}" aria-pressed="${!i}"><svg viewBox="0 0 52 52" aria-hidden="true">${badges[i]}</svg><span><b>${s.group}</b><small>${s.name}</small></span></button>`).join('')}</div>
 <div class="fields">
 <label>项目名称<input id="title" maxlength="96" required></label>
 <div class="twocols"><label><span id="unit">数量</span><input id="count" type="number" inputmode="numeric" min="1" max="99" required></label>
 <label>委托预算（元）<input id="total" inputmode="decimal" maxlength="9" required><small id="unitPrice"></small></label></div>
 <label class="scope">交付要求<textarea id="scope" maxlength="800" required></textarea></label>
 <div class="cols"><label>交付日期<input type="date" id="due" required></label><label>约定付款日<input type="date" id="payDue" required></label></div>
 </div>
 <div class="action"><small>标题和要求保留在本页，服务、数量、日期和金额用于临时计算。</small>
 <button type="button" class="text" id="printDraft">打印需求单</button><button type="button" class="btn light" id="exportDraft">导出文本</button><button class="btn dark" type="submit">体验发单 <i>→</i></button></div>
 </form>
 <div id="progress" hidden aria-live="polite"><div class="details">
 <div class="job"><div class="split"><h3 id="job"></h3><span class="pill" id="status"></span></div>
 <small id="partner"></small><p id="jobScope"></p><strong id="jobPrice" class="big"></strong><small id="jobDue"></small>
 <hr><div class="split"><span id="role" class="pill"></span><small>当前体验身份</small></div>
 <h3 id="prompt"></h3><p id="advice"></p>
 <div class="action">
 <button class="btn dark" data-act="accept" data-when="invited">接受委托</button>
 <button class="btn dark" data-act="acceptQuote" data-when="quoted">接受新报价</button>
 <button class="btn light" data-act="rejectQuote" data-when="quoted">退回报价</button>
 <button class="btn dark" data-act="deliver" data-when="accepted revision">提交示例成果</button>
 <button class="btn dark" data-act="approve" data-when="delivered">确认验收</button>
 <button class="btn light" data-act="revise" id="revise" data-when="delivered">请对方修改</button>
 <button class="btn dark" id="exportOrder" data-when="approved">导出协作记录</button>
 <button class="btn light" id="print" data-when="approved">打印</button></div>
 <details id="negotiate"><summary>提出新报价</summary><label>调整后总价（元）<input id="counter" inputmode="decimal" maxlength="9"></label><div class="action"><button class="btn light" data-act="quote">提交报价</button></div></details>
 </div>
 <div><div class="split"><h3>协作进度</h3><button class="text" id="again">重新编辑</button></div>
 <ol id="track"></ol></div></div></div><p id="notice" role="status"></p>
 </section>
 <section id="contact" class="info">
 <div><h3>如何正式加入</h3><p>${route}</p>
 <div class="group"><a href="/ledger/access/">登录工作台 ↗</a><a href="/ledger/guide/#network">使用指南 ↗</a><a href="https://biin-setup.bzhome.site/" rel="noreferrer">部署教程 ↗</a></div></div>
 <div><h3>开通与售后</h3><p>申请开通、订单查询、开票或退款咨询，请联系 <a href="mailto:${support}">${support}</a>。如已下单，请附订单号，勿发送密码或证件。</p><p>投诉或退款申请由运营方核对订单与开通记录，通过邮件反馈处理结果。有异议可回复原邮件申请复核。</p>
 <p>开发运营、销售及开票　${provider}<br>网站备案及微信支付商户　${merchant}</p></div></section>
 </main><footer><div>© 柏应 BIIN　<a href="https://beian.miit.gov.cn/" rel="noreferrer">浙ICP备2024083904号-3</a></div>
 <div class="group"><a href="https://www.biin.work/">柏应官网</a><a href="https://www.biin.work/privacy.html">隐私说明</a><a href="#top">回到顶部 ↑</a></div></footer>
 <section id="paper" aria-label="打印内容"></section><dialog aria-labelledby="quoteTitle" id="quote"><div class="dialog"><div class="split"><h2 id="quoteTitle">核对入网方案</h2><button id="close" aria-label="关闭">×</button></div>
 <p id="quoteStatus" role="status"></p>
 <div id="offer" hidden><dl><div><dt>服务项目</dt><dd>柏应协作网络</dd></div><div><dt>工作室数量</dt><dd>1 家</dd></div>
 <div><dt>使用期限</dt><dd id="term"></dd></div><div><dt>网页服务费</dt><dd id="quotePrice" class="big"></dd></div></dl>
 <p>自开通起计算服务期，单次购买。项目委托费另行约定。</p><p id="route">${route}</p>
 <small>销售开票　${provider}<br>微信支付商户　${merchant}</small>
 <div class="action"><button id="quoteDownload" class="btn light">下载核价单</button><a class="btn dark" id="ask" href="mailto:${support}">联系开通 ↗</a></div>
 <small>本次仅核价，不创建订单、不扣款。<a href="/ledger/access/">已有工作台账号？登录 ↗</a></small></div>
 </div></dialog><script nonce="${nonce}">(${studio.toString()})(${params});</script></body></html>`;
}
