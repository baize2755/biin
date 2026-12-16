const root=document.querySelector('#console'), dlg=document.querySelector('#by-dialog'), msg=document.querySelector('#by-toast');
const ticket=new URLSearchParams(location.hash.slice(1)).get('setup');
if(location.hash)history.replaceState(null,'',location.pathname);
const html=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const datestr=v=>v?new Date(v).toLocaleString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Shanghai'}):'—';
const money=cents=>'¥'+(cents/100).toLocaleString('zh-CN',{minimumFractionDigits:cents%100?2:0,maximumFractionDigits:2});
const roles={owner:'主管理员',manager:'成员管理员',observer:'只读管理员'};
const states={invited:'待接单',accepted:'执行中',revision:'修改中',delivered:'待验收',approved:'待付款',paid:'待确认收款',settled:'已结清',declined:'已谢绝',cancelled:'已撤回'};
const logNames={'release.publish':'发布新版本','release.withdraw':'撤回版本',join:'接入工作室',restore:'恢复柏应号',invite:'签发邀请',cancelInvites:'取消所有邀请',cancelInvite:'取消邀请',revoke:'旧设备已解除',detach:'解除设备',permissions:'调整工作室权限',suspend:'更改接入状态',order:'发出委托',accept:'接受委托',decline:'谢绝委托',cancel:'撤回委托',quote:'重新报价',acceptQuote:'确认新报价',rejectQuote:'拒绝新报价',withdrawQuote:'撤回报价',propose:'提出变更',acceptChange:'确认变更',rejectChange:'拒绝变更',deliver:'提交交付',revise:'要求修改',approve:'通过验收',pay:'登记付款',receipt:'确认收款',share:'共享项目',unshare:'停止共享','project-progress':'同步项目进度',profile:'更新能力卡','admin-activation':'签发运营激活链接','admin-activated':'开通运营账号','admin-login':'登录中台','admin-denied':'登录未通过','admin-enabled':'变更账号状态','admin-role':'调整运营角色','admin-logout':'退出中台'};
const links={overview:'运营概览',members:'工作室',orders:'协作单',releases:'版本发布',accounts:'运营账号',logs:'操作记录'};
const icons={
 overview:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
 members:'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2 M8.5 3a4 4 0 1 0 .01 0 M16 4a4 4 0 0 1 0 7.5 M18 14a5 5 0 0 1 4 5v2',
 orders:'M5 3h14v18H5z M9 8h6 M9 12h6 M9 16h4',
 releases:'M4 15v5h16v-5 M12 16V3 M6 9l6-6 6 6',
 accounts:'M12 2l8 3v6q0 6-8 11-8-5-8-11V5z M8.5 11l2.5 2.5 5-5',
 logs:'M3 12a9 9 0 1 1 3 6.7 M3 5v7h7 M12 7v5l3 2',
 refresh:'M20 11a8 8 0 1 0-1 5 M20 4v7h-7',
 exit:'M10 3H4v18h6 M10 12h11 M16 7l5 5-5 5',
 plus:'M12 4v16M4 12h16'
};
const icon=k=>'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+icons[k]+'"/></svg>';
const brand='<div class="by-brand"><span><i></i><i></i><i></i></span><strong>柏应</strong>运营中台</div>';
const byId=id=>document.getElementById(id);
const badge=(s,k='')=>'<span class="by-badge '+k+'">'+html(s)+'</span>';
const blank=text=>'<p class="by-blank">'+html(text)+'</p>';
let timer,admin,csrf,data,page='overview',filter='',search='',offset=0,starting=false,generation=0;
const isOwner=()=>admin?.role==='owner',canInvite=()=>isOwner()||admin?.role==='manager';
function toast(message,error=false){clearTimeout(timer);msg.className=error?'by-bad':'by-good';msg.textContent=message;timer=setTimeout(()=>{msg.textContent=''},4300)}
async function api(url,body){
 const res=await fetch('/admin'+url,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',headers:body===undefined?{}:{'Content-Type':'application/json','X-Baoying-CSRF':csrf||''},body:body===undefined?undefined:JSON.stringify(body)});
 const result=await res.json().catch(()=>({error:'服务返回异常，请刷新。'}));
 if(!res.ok){
   if(res.status===401&&admin)login();
   throw Error(result.error||'服务暂不可用。');
 }
 return result;
}
function login(setup=''){
 admin=null;csrf='';data=null;generation++;dlg.close();dlg.innerHTML='';page='overview';filter=search='';offset=0;
 root.innerHTML='<main class="by-login"><section>'+brand+'<h1>'+(setup?'开通运营账号':'管理员登录')+'</h1><p>'+(setup?'设置独立密码。激活链接只可使用一次。':'仅限柏应网络运营人员。工作室成员请在自己的工作台接单。')+'</p><form>'+(setup?'':'<label>运营账号<input name="username" autocomplete="username" placeholder="管理员账号" value="admin" required maxlength="40"></label>')+'<label>'+(setup?'设置密码':'密码')+'<input name="password" type="password" autocomplete="'+(setup?'new':'current')+'-password" placeholder="至少 12 位" required minlength="12" maxlength="256"></label>'+(setup?'<label>再次输入密码<input type="password" name="check" autocomplete="new-password" required minlength="12" maxlength="256"></label>':'')+'<p class="by-error" role="alert"></p><button class="by-btn main" type="submit">'+(setup?'激活并登录':'进入中台')+'</button></form><small>成员邀请和六位柏应号不能登录中台。</small></section></main>';
 const form=root.querySelector('form');
 form.onsubmit=async e=>{
  e.preventDefault();const values=Object.fromEntries(new FormData(form)),btn=form.querySelector('button');
  if(btn.disabled)return;btn.disabled=true;
  try{
   if(setup&&values.password!==values.check)throw Error('两次输入的密码不同。');
   const result=await api(setup?'/setup':'/login',{username:values.username,password:values.password,ticket:setup||undefined});
   form.reset();await begin(result);if(setup)toast('账号已启用，下次请用 '+result.admin.username+' 登录。');
  }catch(err){form.querySelector('.by-error').textContent=err.message}finally{btn.disabled=false}
 };
}
async function begin(session){
 if(!session?.admin)return login();
 csrf=session.csrf;admin=session.admin;
 root.innerHTML='<div class="by-app"><header>'+brand+'<div class="by-identity"><span>'+html(admin.username)+' · '+roles[admin.role]+'</span><button class="by-btn" id="by-exit">'+icon('exit')+'退出</button></div></header><nav>'+Object.entries(links).filter(([k])=>isOwner()||!['releases','accounts'].includes(k)).map(([k,v])=>'<button data-nav="'+k+'">'+icon(k)+v+'</button>').join('')+'</nav><main class="by-main"><div class="by-title"><h1 id="by-title"></h1><div id="by-time"></div><button class="by-btn" id="by-refresh">'+icon('refresh')+'刷新</button></div><div id="by-body"></div><footer>本中台仅汇总经柏应发生的协作，金额为委托约定或成员登记。交易和实际结算以双方凭据为准。时间按北京时间显示。</footer></main></div>';
 byId('by-exit').onclick=async()=>{try{await api('/logout',{});login()}catch(e){toast(e.message,true)}};
 byId('by-refresh').onclick=refresh;
 await refresh();
}
async function refresh(){
 if(starting||!admin)return;
 starting=true;const ticket=++generation;
 try{const result=await api('/state');if(ticket!==generation)return;data=result;render()}catch(e){toast(e.message,true)}finally{starting=false}
}
function nav(k){if(!(k in links)||!data)return;page=k;filter=search='';offset=0;render();window.scrollTo(0,0)}
function btn(label,action,id='',kind=''){return '<button type="button" class="by-btn '+kind+'" data-act="'+action+'" data-id="'+html(id)+'">'+label+'</button>'}
function table(labels,rows){
 if(!rows.length)return blank('暂无匹配记录');
 return '<div class="by-scroll"><table class="by-table"><thead><tr>'+labels.map(c=>'<th>'+c+'</th>').join('')+'</tr></thead><tbody>'+rows.map(cells=>'<tr>'+cells.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
const pair=(s,more)=>'<b>'+html(s)+'</b><small>'+html(more)+'</small>';
const status=o=>badge(states[o.status]||o.status,['cancelled','declined'].includes(o.status)?'quiet':o.status==='settled'?'done':o.status==='invited'?'wait':'');
function orderTable(rows){
 return table(['委托名称','发起方 → 承接方','工作档期 / 交付日','金额 / 已登记付款','进度',''],rows.map(o=>[
  pair(o.title,datestr(o.updated)),pair(o.fromName+' → '+o.toName,o.client+' → '+o.supplier),pair(o.workStart?o.workStart+(o.workEnd&&o.workEnd!==o.workStart?' 至 '+o.workEnd:''):'未约定',o.due+' 交付'),
  pair(money(o.amountCents),money(o.paidCents)),status(o),btn('详情','detail',o.id)
 ]))
}
function overview(){
 const valid=data.orders.filter(o=>!['cancelled','declined','invited'].includes(o.status)),active=data.members.filter(m=>!m.suspended&&!m.revoked),now=data.now;
 const totals=[[active.length,'可连接工作室',data.members.length+' 家已接入','members'],[valid.filter(o=>o.status!=='settled').length,'履约及结算中',data.orders.filter(o=>o.status==='invited').length+' 单待接','orders'],
 [money(valid.reduce((s,o)=>s+o.amountCents,0)),'已承接委托总额',valid.length+' 单已承接','orders'],[money(valid.reduce((s,o)=>s+o.paidCents,0)),'已登记付款',valid.filter(o=>o.status==='settled').length+' 单已结清','orders']];
 const days=Array.from({length:7},(_,i)=>new Date(Date.parse(now)+8*3600000-(6-i)*86400000).toISOString().slice(0,10));
 const created=data.orders.map(o=>new Date(Date.parse(o.createdAt)+8*3600000).toISOString().slice(0,10));
 const counts=days.map(d=>created.filter(v=>v===d).length);
 return '<div class="by-kpis">'+totals.map(([n,label,sub,target])=>'<button data-nav="'+target+'"><span>'+label+'</span><strong>'+n+'</strong><small>'+sub+' ↗</small></button>').join('')+'</div><div class="by-cols"><section class="by-block"><div class="by-sub"><h2>近七日新委托</h2><small>共 '+counts.reduce((s,n)=>s+n,0)+' 单</small></div><div class="by-graph">'+days.map((d,i)=>'<div><b>'+counts[i]+'</b><svg width="100%" height="92" viewBox="0 0 64 90" preserveAspectRatio="none" aria-hidden="true"><rect width="64" height="90" rx="6" fill="#edf3f1"/><rect y="'+(90-counts[i]/Math.max(...counts,1)*90)+'" width="64" height="'+(counts[i]/Math.max(...counts,1)*90)+'" rx="6" fill="#16866d"/></svg><small>'+d.slice(5).replace('-','/')+'</small></div>').join('')+'</div></section><section class="by-block"><div class="by-sub"><h2>协作进度</h2></div>'+[['待接单',['invited']],['执行与修改',['accepted','revision']],['待验收',['delivered']],['待结算',['approved','paid']],['已结清',['settled']]].map(([label,keys])=>'<div class="by-stage">'+label+'<strong>'+data.orders.filter(o=>keys.includes(o.status)).length+'</strong></div>').join('')+'</section></div><section class="by-block"><div class="by-sub"><h2>最近协作</h2><button class="by-btn" data-nav="orders">全部协作单 →</button></div>'+(data.orders.length?orderTable(data.orders.slice(0,6)):blank('工作室之间发出委托后，会显示在这里。'))+'</section>';
}
const permNames={order:'发单',receive:'接单',publish:'编辑名片',invite:'邀请成员'};
function members(rows){
 return table(['工作室','状态','接入权限','接入时间',''],rows.map(m=>[
  pair(m.name,m.code+' · '+(m.city||'未填城市')),m.revoked?badge('已解除','quiet'):m.suspended?badge('已暂停','wait'):m.available&&m.permissions.receive?badge('接单中'):badge('暂不接单','quiet'),
  html(Object.keys(permNames).filter(k=>m.permissions[k]).map(k=>permNames[k]).join(' / ')||'只读及履约'),datestr(m.created),isOwner()?btn(m.revoked?'恢复原号':'管理','member',m.code):'—'
 ]))
}
function inviteList(){
 if(!canInvite()||!data.invites.length)return '';
 return '<section class="by-block"><div class="by-sub"><h2>未领取的邀请</h2><small>仅创建时显示完整链接</small></div>'+table(['预留号码','邀请备注','类型','创建人','失效时间',''],data.invites.map(i=>[html(i.restore||i.code||'自动分配'),html(i.note||'—'),i.restore?'恢复原号':i.admin?'可邀请成员':'普通工作室',html(i.issuer),datestr(i.expiry),isOwner()||i.issuer==='ops:'+admin.username?btn('撤销','cancelInvite',i.id):'—']))+'</section>';
}
function accounts(){
 return '<section class="by-block"><div class="by-sub"><h2>中台登录权限</h2>'+btn(icon('plus')+'新增运营账号','account','','main')+'</div><p>主管理员可以授权、解除工作室和发布版本。成员管理员可以查看运营数据、邀请普通工作室。只读管理员可以查看协作和操作记录。</p>'+table(['运营账号','角色','状态','最近登录',''],data.admins.map(a=>[
 html(a.username),roles[a.role],a.enabled?(a.ready?badge('可登录'):badge(a.setup_until>Date.now()?'待激活':'已过期','wait')):badge('停用','quiet'),datestr(a.last_login),
 a.role==='owner'?'当前账号':btn('管理','manage',a.username)
 ]))+'</section>'
}
const logKeys={platform:'平台',sha256:'文件校验值',code:'柏应号',id:'记录',restore:'恢复原号',reserve:'预留号',expiry:'截止',issuer:'创建人',count:'数量',version:'版本',enabled:'账号启用',suspended:'暂停',role:'角色',username:'账号',admin:'邀请权限',...permNames};
function activity(rows){
 return table(['发生时间','操作者','事件','信息'],rows.map(x=>[datestr(x.at),html(x.member),html(logNames[x.name]||x.name),html(Object.entries(x.details).map(([k,v])=>(logKeys[k]||k)+' '+(typeof v==='boolean'?v?'是':'否':k==='role'?roles[v]:k==='expiry'?datestr(v):v)).join(' · ')||'—')]))
}
function updateList(){
 const q=search.trim().toLowerCase(),m=page==='members',o=page==='orders';
 const rows=(m?data.members:o?data.orders:data.log).filter(x=>{
  if(q&&!(o?[x.fromName,x.toName,x.client,x.supplier,x.title,x.id]:m?[x.name,x.code,x.city]:[x.name,logNames[x.name],x.member,JSON.stringify(x.details)]).join(' ').toLowerCase().includes(q))return false;
  if(!filter)return true;
  if(o)return x.status===filter;
  return filter===(x.revoked?'revoked':x.suspended?'suspended':'active')
 });
 if(offset>=rows.length)offset=0;
 const shown=rows.slice(offset,offset+30);
 byId('by-rows').innerHTML=(m?members:o?orderTable:activity)(shown)+'<div class="by-pages"><small>'+rows.length+' 条记录</small>'+(offset?btn('上一页','prev'):'')+(offset+30<rows.length?btn('下一页','next'):'')+'</div>';
}
async function render(){
 const el=byId('by-body');
 for(const a of root.querySelectorAll('nav button'))a.setAttribute('aria-current',String(a.dataset.nav===page));
 byId('by-title').textContent=links[page];
 byId('by-time').textContent='更新于 '+datestr(data.now);
 if(page==='overview')el.innerHTML=overview();
 else if(page==='accounts')el.innerHTML=accounts();
 else if(page==='releases'){
  if(!isOwner())return;
  el.innerHTML='<section class="by-block"><h2>工作台与应用</h2><p>首次为工作台启用 OTA 前，请通过线下可信渠道核对本网络的签名公钥指纹。变更信任根时需要重新核实。</p><div id="by-release"></div></section>';
  const dest=byId('by-release');
  if(!byId('by-release-css')){
   const sheet=document.createElement('link');sheet.id='by-release-css';sheet.href='/admin/release-panel.css';sheet.rel='stylesheet';document.head.append(sheet);
  }
  try{const {mount}=await import('/admin/release-panel.mjs');if(dest.isConnected)await mount(dest,{api,csrf,toast})}catch(e){dest.textContent='发布服务暂不可用。'+e.message}
 }else{
  const m=page==='members',o=page==='orders',options=o?states:m?{active:'可连接',suspended:'已暂停',revoked:'已解除'}:null;
  el.innerHTML='<section class="by-block"><div class="by-sub"><input id="by-find" type="search" aria-label="搜索" placeholder="'+(o?'搜索委托名称、工作室或号码':m?'搜索工作室、号码或城市':'搜索最近 200 条操作')+'" value="'+html(search)+'">'+(options?'<select id="by-filter" aria-label="筛选状态"><option value="">全部状态</option>'+Object.entries(options).map(([k,label])=>'<option value="'+k+'" '+(filter===k?'selected':'')+'>'+label+'</option>').join('')+'</select>':'')+(m&&canInvite()?btn(icon('plus')+'分配柏应号','invite','','main'):'')+'</div><div id="by-rows"></div></section>'+(m?inviteList():'');
  byId('by-find').oninput=e=>{search=e.target.value;offset=0;updateList()};
  if(options)byId('by-filter').onchange=e=>{filter=e.target.value;offset=0;updateList()};
  updateList();
 }
}
function modal(title,content){
 dlg.innerHTML='<div class="by-sub"><h2 id="by-heading">'+html(title)+'</h2>'+btn('×','close')+'</div><div class="by-content">'+content+'</div><p class="by-error" role="alert"></p>';
 if(!dlg.open)dlg.showModal();
}
dlg.onclose=()=>{dlg.innerHTML=''};
const error=e=>{if(dlg.open)dlg.querySelector('.by-error').textContent=e.message;else toast(e.message,true)};
let busy=false;
async function submit(body){
 if(busy)return;
 busy=true;
 try{
  const result=await api('/command',body);
  if(result.ticket){
   const member=['invite','recover'].includes(body.action);
   modal(member?'工作室接入邀请':'运营账号激活链接','<p>'+(member?'请核对身份后私下发送。对方在自己的工作台「协作网络」粘贴邀请，24 小时内可领取一次。':'账号 <b>'+html(body.username)+'</b>。仅供本人 30 分钟内激活一次，请通过私密渠道交付。')+'</p><textarea id="by-secret" aria-label="一次性链接" readonly>'+html(result.ticket)+'</textarea><p>关闭后不再显示完整地址。</p>'+btn('复制链接','copy','','main'));
  }else{dlg.close();toast('操作已记录')}
  await refresh()
 }catch(e){error(e)}finally{busy=false}
}
function form(title,body,action,label='保存'){
 modal(title,'<form>'+body+'<button class="by-btn main" type="submit">'+label+'</button></form>');
 const f=dlg.querySelector('form');
 f.onsubmit=e=>{e.preventDefault();submit(action(Object.fromEntries(new FormData(f))))}
}
const selectRole=r=>'<label>角色<select name="role"><option value="observer">只读管理员</option><option value="manager" '+(r==='manager'?'selected':'')+'>成员管理员</option></select></label>';
const checkbox=(name,label,on=false)=>'<label class="by-check"><input type="checkbox" name="'+name+'" '+(on?'checked':'')+'>'+label+'</label>';
const ask=(t,p,b,label='确认')=>{modal(t,'<p>'+html(p)+'</p>'+btn(label,'confirm','','main'));dlg.querySelector('[data-act=confirm]').onclick=()=>submit(b)};
function act(action,id){
 if(action==='copy'){
   const input=byId('by-secret');input.select();
   navigator.clipboard?.writeText(input.value).then(()=>{dlg.querySelector('[data-act=copy]').textContent='已复制'}).catch(()=>{input.select()});return;
 }
 if(action==='close'){dlg.close();return}
 if(action==='prev'||action==='next'){offset+=action==='prev'?-30:30;updateList();return}
 if(action==='invite')return form('分配柏应号','<label>指定六位号码（可留空）<input name="code" inputmode="numeric" maxlength="6" pattern="[1-9][0-9]{5}" placeholder="留空时，领取后自动分配"></label><label>备注（只有中台可见）<input name="note" maxlength="48" placeholder="如工作室简称"></label>'+(isOwner()?checkbox('invite','允许该工作室邀请新成员'):'')+'<p>拥有邀请权限的工作室仍然不能登录中台。</p>',v=>({action,code:v.code,note:v.note,invite:!!v.invite}),'生成一次性邀请');
 if(action==='account')return form('新增运营账号','<label>登录账号<input required name="username" minlength="3" maxlength="40" placeholder="以字母开头，至少三位"></label>'+selectRole()+'<p>这两种角色都可以查看网络委托金额，请核对人员身份。</p>',v=>({action,...v}),'生成激活链接');
 if(action==='cancelInvite')return ask('撤销邀请','未领取的邀请会立即失效，预留号码将释放。',{action,id},'确认撤销');
 if(action==='detail'){
  const o=data.orders.find(x=>x.id===id);
  modal(o.title,'<dl>'+[['协作单号',o.id],['状态',states[o.status]],['发起',o.fromName+' · '+o.client],['承接',o.toName+' · '+o.supplier],['开始工作',o.workStart||'未约定'],['结束工作',o.workEnd||'未约定'],['交付',o.due],['约定付款',o.payDue],['委托金额',money(o.amountCents)],['已登记付款',money(o.paidCents)],['更新',datestr(o.updated)]].map(([k,v])=>'<dt>'+k+'</dt><dd>'+html(v)+'</dd>').join('')+'</dl><p>中台仅提供业务摘要，不显示共享材料、私有备注、单方财务和客户数据。</p>');return
 }
 if(['member','revoke','suspend'].includes(action)){
  const m=data.members.find(m=>m.code===id),name=m.name+' · '+id;
  if(m.revoked)return ask('恢复 '+name,'请先核实工作室真实身份。新设备领取后可以查阅此号码的全部协作历史，之前的恢复邀请将失效。',{action:'recover',code:id},'生成恢复邀请');
  if(action==='revoke')return ask('解除 '+name,'旧设备将立即失去访问权，号码与历史委托保留。重新接入需要恢复邀请。',{action,code:id},'确认解除');
  if(action==='suspend')return ask((m.suspended?'恢复接入 ':'暂停接入 ')+name,m.suspended?'原工作台将恢复访问。':'该工作室将从目录隐藏，无法查看或更新协作记录，未领取的邀请将失效。请先确认在途委托。',{action,code:id,suspended:!m.suspended});
  form(name,'<p>权限仅作用于柏应网络。取消发单和接单不会中止已接受的协议。</p>'+Object.entries(permNames).map(([k,v])=>checkbox(k,v,m.permissions[k])).join(''),v=>({action:'permissions',code:id,...Object.fromEntries(Object.keys(permNames).map(k=>[k,!!v[k]]))}),'保存权限');
  dlg.querySelector('.by-content').insertAdjacentHTML('beforeend','<div class="by-actions">'+btn(m.suspended?'恢复接入':'暂停接入','suspend',id)+btn('解除旧设备','revoke',id,'danger')+'</div>');return
 }
 if(['manage','enabled','reset'].includes(action)){
  const a=data.admins.find(a=>a.username===id);
  if(action==='enabled')return ask('切换账号状态',a.enabled?'停用后已有会话、激活链接和该账号创建的待领取邀请立即失效。':'该账号可以重新使用原密码登录。',{action,username:id,enabled:!a.enabled});
  if(action==='reset')return ask('重新激活 '+id,'旧密码与会话立即失效。请核实本人身份并发送新的激活链接。',{action,username:id},'重置密码并重新激活');
  if(a.ready)form(id,selectRole(a.role)+'<p>修改后对方需重新登录。</p>',v=>({action:'role',username:id,...v}),'保存角色');
  else modal(id,'<p>账号暂无有效密码，可以重新发放激活链接。</p>');
  dlg.querySelector('.by-content').insertAdjacentHTML('beforeend','<div class="by-actions">'+(a.enabled||a.ready?btn(a.enabled?'停用账号':'恢复账号','enabled',id):'')+btn('重新激活','reset',id,'danger')+'</div>');
 }
}
for(const target of [root,dlg])target.addEventListener('click',e=>{
 if(e.target.closest('#by-release'))return;
 const b=e.target.closest('button');if(!b||busy)return;
 try{if(b.dataset.nav)nav(b.dataset.nav);else if(b.dataset.act)act(b.dataset.act,b.dataset.id)}catch(err){error(err)}
});
(async()=>{
 if(ticket)return login(ticket);
 try{await begin(await api('/session'))}catch(e){login();toast(e.message,true)}
})();

// Empty an expired admin view, and keep the overview current without interrupting a form.
async function updateActive(){
 if(!admin||document.hidden||busy||starting)return;
 if(page==='overview'&&!dlg.open)return refresh();
 const expected=admin;
 try{
  const info=await api('/session');
  if(admin===expected&&(!info?.admin||info.csrf!==csrf))login();
 }catch{}
}
setInterval(updateActive,60000);
document.addEventListener('visibilitychange',updateActive);
