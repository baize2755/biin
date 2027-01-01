const root=document.querySelector('#console'), dlg=document.querySelector('#by-dialog'), msg=document.querySelector('#by-toast');
const html=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const datestr=v=>v?new Date(v).toLocaleString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Shanghai'}):'—';
const money=cents=>'¥'+(cents/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const roles={owner:'主管理员',manager:'成员管理员',observer:'只读管理员'};
const states={invited:'待接单',accepted:'执行中',revision:'修改中',delivered:'待验收',approved:'待付款',paid:'待确认收款',settled:'已结清',declined:'已谢绝',cancelled:'已撤回'};
const logNames={'bind-public':'绑定公网协作域名','hub.update.upload':'中台升级包验签通过','hub.update.cancel':'移除中台升级包','hub.update.apply':'确认中台升级','release.publish':'发布新版本','release.withdraw':'撤回版本',join:'接入工作室',restore:'恢复柏应号',invite:'签发邀请',cancelInvites:'取消所有邀请',cancelInvite:'取消邀请',revoke:'旧设备已解除',detach:'解除设备',permissions:'调整工作室权限',suspend:'更改接入状态',order:'发出委托',accept:'接受委托',decline:'谢绝委托',cancel:'撤回委托',quote:'重新报价',acceptQuote:'确认新报价',rejectQuote:'拒绝新报价',withdrawQuote:'撤回报价',propose:'提出变更',acceptChange:'确认变更',rejectChange:'拒绝变更',deliver:'提交交付',revise:'要求修改',approve:'通过验收',pay:'登记付款',receipt:'确认收款',share:'共享项目',unshare:'停止共享','project-progress':'同步项目进度',profile:'更新能力卡','admin-activation':'签发运营激活链接','admin-activated':'开通运营账号','admin-login':'登录中台','admin-denied':'登录未通过','admin-enabled':'变更账号状态','admin-role':'调整运营角色','admin-logout':'退出中台'};
const links={overview:'运营概览',members:'工作室',orders:'协作单',services:'服务与计费',billing:'入网与订单',templates:'合同模板',releases:'版本发布',accounts:'运营账号',logs:'操作记录'};
const icons={
 billing:'M4 3h16v18l-4-2-4 2-4-2-4 2z M8 8h8 M8 13h6',
 templates:'M5 3h10l4 4v14H5z M14 3v5h5 M9 12h6 M9 16h5',
 overview:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
 members:'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2 M8.5 3a4 4 0 1 0 .01 0 M16 4a4 4 0 0 1 0 7.5 M18 14a5 5 0 0 1 4 5v2',
 orders:'M5 3h14v18H5z M9 8h6 M9 12h6 M9 16h4',
 services:'M13 8a5 5 0 1 1 3 5l-8 8H3v-5l8-8z M18 6v1',
 releases:'M4 15v5h16v-5 M12 16V3 M6 9l6-6 6 6',
 accounts:'M12 2l8 3v6q0 6-8 11-8-5-8-11V5z M8.5 11l2.5 2.5 5-5',
 logs:'M3 12a9 9 0 1 1 3 6.7 M3 5v7h7 M12 7v5l3 2',
 refresh:'M20 11a8 8 0 1 0-1 5 M20 4v7h-7',
 exit:'M10 3H4v18h6 M10 12h11 M16 7l5 5-5 5',
 plus:'M12 4v16M4 12h16'
};
const icon=k=>'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+icons[k]+'"/></svg>';
const brand='<div class="by-brand"><span><i></i><i></i><i></i></span><strong>BIIN</strong>柏应运营中台</div>';
const byId=id=>document.getElementById(id);
const badge=(s,k='')=>'<span class="by-badge '+k+'">'+html(s)+'</span>';
const blank=text=>'<p class="by-blank">'+html(text)+'</p>';
let timer,admin,csrf,data,page='overview',filter='',search='',offset=0,starting=false,generation=0;
let accessGeneration=0,managementOrigin=location.origin;
const isOwner=()=>admin?.role==='owner',canInvite=()=>isOwner()||admin?.role==='manager';
// The operations console only uses local, fixed copy. No account, field or record is included.
const tips={
 templates:['合同模板','上传 Word 文件，选择我方角色，检查待填位置和资料来源。发布后，工作室可以同步模板。','替换会生成新版本，停用可停止后续分发。已经同步的副本和已签合同会保留。'],
 billing:['入网与订单','入网费和服务点充值统一查单。在订单详情中取消未付款的微信或支付宝订单，处理开票、退款登记和入网售后。','在「入网审核」查看新申请。「入网方案」设置周期和联系方式。「收款渠道」管理商户信息。'],
 channels:['收款渠道','选择渠道配置商户凭据。微信和支付宝下单时自动带上通知地址。Apple 和华为需复制地址到平台后台。完成测试后再启用。','收到通知后，在「订单与开票」核对支付状态。标记「已核对」只移除待办，不会退款、扣回服务点或调整会员期。'],
 merchant:['配置收款渠道','首次配置或更换凭据时填写完整一组，粘贴 PEM 时保留首尾标记和换行。只调整收款场景或启用状态时，凭据可留空。微信的三种产品须分别审核。','先在隔离环境验证支付、取消、重复通知和退款。保存成功不代表已通过平台验收。不要分享私钥或截图。'],
 admission:['入网与支付','先保存客服和商户信息。添加服务周期、定价与商店商品，核对后选择开通方式。','自助模式下，新人须经审核。已有柏应号可恢复。只有付费订单经支付渠道核验成功才能开通，审核人员无法代替平台确认收款。'],
 link:['管理员开通链接','把负责人私下发给你的完整开通链接粘贴到输入框，再验证。','只使用本中台签发的链接。链接过期或已用过时，请向签发人重新领取。'],
 setup:['开通柏应中台','账号用英文字母开头，共 3–40 位。密码用 12–128 位，包含英文字母和数字，再输入一次。','这是首位主管理员。请妥善保存登录资料，不要与其他成员共用账号。'],
 activate:['开通运营账号','核对已指定的账号，连续两次输入同一个密码。密码用 12–128 位，包含英文字母和数字。','账号不属于你时，请联系签发人核对，不要继续激活。'],
 login:['管理员登录','填写中台运营账号和密码。第一次收到开通链接时，点「使用管理员开通链接」。','工作室成员请从自己的工作台登录。不要把密码或开通链接发给他人。'],
 reconnect:['重新连接','检查网络和中台地址，再点「重试连接」。','开通结果不明确时，先向负责人核实账号状态。'],
 overview:['运营概览','点工作室数量查看接入状态，点委托金额查看相关协作单。','已登记付款来自成员登记。实际结算金额请核对双方凭据。'],
 members:['工作室','按名称、柏应号或城市查找。需要接入新工作室时，先查重，再点「分配柏应号」。','先确认接入对象。工作室邀请只用于接入协作网络。'],
 browse:['工作室','按名称、柏应号或城市查找，用状态筛选可连接、已暂停或已解除的工作室。','当前账号只读。需要变更接入权限时，请联系主管理员。'],
 orders:['协作单','按委托名称、工作室或号码查找，用状态筛选后点「详情」。','留意委托金额和已登记付款的差额，实际结算以双方凭据为准。'],
 services:['服务与计费','按名称或柏应号找到工作室，点「管理授权」一次设置每日额度、查询用途和是否免扣点。','服务定价统一管理收费开关、单价及充值方案。豆包默认免费。请在上方检查中台凭据状态。'],
 hubUpgrade:['中台自身升级','选择 .biinhub 中台升级包，先上传验签，再核对版本与说明。确认后才会重启。','工作台 OTA 和桌面管理端安装包不能在这里使用。升级会短时中断协作，请提前安排。'],
 releases:['版本发布','先选发布类型和平台，填三段版本号与更新说明。按页面提示选安装包或下载地址，核对校验值。','先核对签名和分发范围。撤回发布不会移除已下载的文件。'],
 accounts:['运营账号','先查重。新增账号时核对人员职责，给每个人分配独立账号和必要的角色。','只读管理员也能查看协作金额，请先确认对方可以接触这些信息。'],
 logs:['操作记录','按操作者、事件或记录信息搜索最近 200 条操作。','时间按北京时间显示。没有搜到时，请先检查关键词和记录范围。'],
 invite:['分配柏应号','指定号码时填首位非零的六位数字。留空则领取时自动分配。可在备注填工作室简称。','生成后先核实接收人，完整邀请链接只在本次显示。'],
 inviteLink:['工作室接入邀请','对方需在工作台的「协作网络」里粘贴邀请，24 小时内可领取一次。','链接关闭后不再完整显示，请通过私密渠道交给已核实的工作室。'],
 activateLink:['运营账号激活链接','请核对账号与本人身份，用私密渠道交付链接。对方需在 30 分钟内激活。','链接只能使用一次，关闭后不再完整显示。'],
 cancelInvite:['撤销邀请','核对邀请备注、预留号码和接收人，确认邀请仍未领取。','撤销后原链接立即失效，预留号码会释放。'],
 detail:['协作单详情','按协作单号核对发起方与承接方，再对照约定日期和履约状态。','已登记付款不代表对方已确认收款。'],
 member:['工作室权限','先核对柏应号，再按实际职责分别选择发单、接单、编辑名片和邀请成员权限。','取消发单和接单权限不会终止已经接受的委托。'],
 recover:['恢复原号','核实工作室身份，确认对方需要用新设备接回原柏应号。','领取后可查看原号的协作历史，之前的恢复邀请会失效。'],
 revoke:['解除旧设备','先核对工作室和柏应号，确认旧设备需要退出协作网络。','解除会立即切断旧设备的访问。再次接入需要恢复邀请。'],
 suspend:['暂停接入','先核对工作室和进行中的委托，再评估能否暂停。','暂停会阻止工作室查看和更新协作记录，未领取的邀请也会失效。'],
 resume:['恢复接入','核对柏应号、原工作台和当前负责人。','恢复后原工作台将重新获得访问权限。'],
 account:['新增运营账号','账号用英文字母开头，共 3–40 位。只查记录选只读管理员，需要邀请普通工作室时才选成员管理员。','两种角色都能查看委托金额，请先确认授权范围。'],
 manage:['管理运营账号','核对账号归属和职责。调整已激活账号的角色后，对方需要重新登录。','重新激活会使原密码和会话失效。'],
 reset:['重新激活账号','先通过可信渠道核实本人身份，确认需要重设登录凭据。','旧密码与已有会话会失效。新链接仅交给账号本人。'],
 enabled:['恢复账号','核对账号本人和当前角色，确认仍有访问需要。','恢复后，已有有效密码的账号可继续使用原密码登录。'],
 disable:['停用账号','核对人员和账号，先查清由该账号创建的待领取邀请。','停用会使已有会话、激活链接和待领取邀请失效。'],
 doubao:['配置中台豆包','在密钥栏填写中台自有的方舟 Agent Plan API Key。','密钥保存后不会回显，更换会影响全部已获授权的工作室。'],
 qcc:['配置中台企查查','将中台同一组凭据中的 API Key 和 Secret 分别填入对应栏。','密钥保存后不会回显，更换前请核对已获授权的工作室。'],
 revokedGrant:['管理服务授权','工作室已解除，请先核对柏应号和已有授权。','当前只能关闭授权，不能为这个工作室开通新服务。'],
 noService:['管理服务授权','请先在「中台服务凭据」中配置所需服务，再回来填写每日次数。','服务尚未配置，次数栏暂不可填写。凭据只在对应的服务配置表单中输入。'],
 grant:['管理服务授权','按服务填写每日次数上限，填 0 关闭。开通企查查时至少选择一种允许的查询。','每日次数按北京时间统计，修改上限不会清零当天用量。调用可能产生费用。'],
 clear:['停用中台服务','核对服务名称和当前使用该服务的工作室，确认影响范围。','停用会清除中台凭据并关闭全部相关授权，成员自有凭据不受影响。']
};
const stars='<svg width="23" height="23" viewBox="0 0 24 24" aria-hidden="true"><path fill="#5763ce" d="M10 2Q11.5 11 20 13Q11.5 14.5 10 23Q8.5 14.5 0 13Q8.5 11 10 2Z"/><path fill="#8d62df" d="M19 0Q20 4 24 5Q20 6 19 10Q18 6 14 5Q18 4 19 0Z"/><path fill="#7295eb" d="M19 16Q20 19 23 20Q20 21 19 24Q18 21 15 20Q18 19 19 16Z"/></svg>';
const helpButton=topic=>'<button type="button" class="by-star" aria-label="小星星操作提示" aria-haspopup="dialog" data-help="'+html(topic)+'">'+stars+'</button>';
const closeHelp=()=>byId('by-help')?.close();
function showHelp(topic){
 if(topic==='members'&&!canInvite())topic='browse';
 if(topic==='billing'&&section==='channels')topic='channels';
 if(!Object.hasOwn(tips,topic)||byId('by-help'))return;
 const [title,step,note]=tips[topic];
 // A separate native dialog keeps the current form, focus and pending confirmation intact.
 const help=document.createElement('dialog');
 help.id='by-help';
 help.setAttribute('aria-labelledby','by-help-title');
 help.innerHTML='<h2 id="by-help-title">'+stars+html(title)+' · 操作提示</h2>'+
  '<h3>怎么做</h3><p>'+html(step)+'</p><h3>注意事项</h3><p>'+html(note)+'</p>'+
  '<button type="button" class="by-btn" autofocus>关闭提示</button>';
 help.querySelector('button').onclick=()=>help.close();
 help.onclose=()=>help.remove();
 document.body.append(help);
 help.showModal();
}

function toast(message,error=false){clearTimeout(timer);msg.className=error?'by-bad':'by-good';msg.textContent=message;timer=setTimeout(()=>{msg.textContent=''},4300)}
async function api(url,body,access=false){
 const expected=admin;
 const request=fetch('/admin'+url,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',headers:body===undefined?{}:{'Content-Type':'application/json','X-Baoying-CSRF':csrf||''},body:body===undefined?undefined:JSON.stringify(body),...(access?{redirect:'error',signal:AbortSignal.timeout(url==='/templates'?120000:body?.action==='cancelOrder'?45000:12000)}:{})});
 body=undefined;
 const res=await request;
 const result=await res.json().catch(()=>({error:'服务返回异常，请刷新。'}));
 if(!res.ok){
   if(res.status===401&&expected&&admin===expected)login();
   throw Object.assign(Error(result?.error||'服务暂不可用。'),{status:res.status});
 }
 return result;
}
function clearConsole(){
 closeHelp();
 admin=null;csrf='';data=null;generation++;starting=false;dlg.close();dlg.innerHTML='';page='overview';filter=search='';offset=0;
}
function accessCard(title,description,content,topic){
 closeHelp();
 const loading=!topic;
 document.title=title+' · 柏应运营中台';
 root.innerHTML='<main class="by-login"><section aria-labelledby="by-access-title">'+brand+
  '<div class="by-headline"><h1 id="by-access-title" tabindex="-1">'+html(title)+'</h1>'+(topic?helpButton(topic):'')+'</div><p class="by-access-summary"'+(loading?' role="status"':'')+'>'+html(description)+'</p>'+content+'</section></main>';
 if(!loading)byId('by-access-title').focus({preventScroll:true});
}
function setupFragment(fragment){return /^#setup=([A-Za-z0-9_-]{43})$/.exec(fragment)?.[1]||''}
function rememberManagementOrigin(value){
 try{
  const address=new URL(value);
  const loopback=location.protocol==='http:'&&location.hostname==='127.0.0.1';
  if(address.origin===value&&(address.origin===location.origin||
      (loopback&&(address.protocol==='https:'||(address.protocol==='http:'&&address.hostname==='127.0.0.1')))))managementOrigin=value;
 }catch{}
}
function pastedSetup(value){
 try{
  const address=new URL(value);
  if(address.origin===managementOrigin&&address.pathname==='/admin/'&&value===address.origin+'/admin/'+address.hash)
   return setupFragment(address.hash);
 }catch{}
 return '';
}
function accessButton(selector,action){const button=root.querySelector(selector);if(button)button.onclick=action}
function privateLink(allowLogin=false,message='',currentAdmin=null,resumeSetup=false){
 const back=currentAdmin?'返回运营中台':resumeSetup?'继续当前开通':allowLogin?'返回登录':'';
 accessCard('开通柏应中台','打开部署负责人或主管理员私下发给你的开通链接。若已在此页，可直接粘贴完整链接。',
  '<form method="post"><label>管理员开通链接<input name="setupLink" type="password" inputmode="url" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="2048" required placeholder="完整链接"></label>'+
  '<p class="by-error" role="alert">'+html(message)+'</p><button class="by-btn main" type="submit">验证开通链接</button></form>'+
  (back?'<button type="button" class="by-link" data-access-back>'+back+'</button>':''),'link');
 const form=root.querySelector('form'),field=form.elements.setupLink;
 form.onsubmit=e=>{
  e.preventDefault();
  let ticket=pastedSetup(field.value.trim());
  field.value='';
  if(!ticket){form.querySelector('.by-error').textContent='请粘贴此柏应中台签发的完整管理员开通链接。';field.focus();return}
  void enterAccess(true,ticket);
  ticket='';
 };
 accessButton('[data-access-back]',()=>{
  if(currentAdmin)void begin(currentAdmin);
  else if(resumeSetup)void enterAccess();
  else login();
 });
}
function login(){
 accessGeneration++;
 clearConsole();
 showCredentials();
}
function showCredentials(setup,allowLogin=false,message=''){
 const firstOwner=setup?.firstOwner===true;
 const title=setup?(firstOwner?'开通柏应中台':'开通运营账号'):'管理员登录';
 const description=setup?(firstOwner?'设置首位主管理员。请保存你设定的运营账号和密码。':'为已指定的运营账号设置密码。'):
  '使用柏应运营账号登录。工作室成员请使用自己的工作台。';
 const action=setup?(firstOwner?'开通并登录':'激活并登录'):'进入中台';
 accessCard(title,description,'<form method="post">'+
  '<div class="by-auth-field"><label for="by-access-username">运营账号</label><input id="by-access-username" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" value="'+html(setup?.username||'admin')+'" required maxlength="40"'+(setup&&!firstOwner?' readonly':'')+(firstOwner?' aria-describedby="by-username-rule"':'')+'>'+
  (firstOwner?'<p id="by-username-rule" class="by-auth-note">可修改。3–40 位，英文字母开头。</p>':'')+'</div>'+
  '<div class="by-auth-field"><label for="by-access-password">'+(setup?'设置密码':'密码')+'</label><div class="by-password"><input id="by-access-password" name="password" type="password" autocomplete="'+(setup?'new':'current')+'-password" required minlength="12" maxlength="'+(setup?'128':'256')+'"'+(setup?' aria-describedby="by-password-rule"':'')+'><button type="button" data-access-password aria-controls="by-access-password">显示</button></div>'+
  (setup?'<p id="by-password-rule" class="by-auth-note">12–128 位，包含英文字母和数字。</p>':'')+'</div>'+
  (setup?'<label>再次输入密码<input type="password" name="check" autocomplete="new-password" required minlength="12" maxlength="128"></label>':'')+
  '<p class="by-error" role="alert">'+html(message)+'</p><button class="by-btn main" type="submit">'+action+'</button></form>'+
  (setup?'<p class="by-auth-note by-auth-foot">开通会话有效至 '+html(datestr(setup.expiresAt))+'（北京时间）</p>':'')+
  '<button type="button" class="by-link" data-access-link>'+(setup?'使用其他开通链接':'使用管理员开通链接')+'</button>',setup?(firstOwner?'setup':'activate'):'login');
 const form=root.querySelector('form');
 accessButton('[data-access-password]',e=>{
  const field=form.elements.password,visible=field.type==='text';
  field.type=visible?'password':'text';e.currentTarget.textContent=visible?'显示':'隐藏';
 });
 accessButton('[data-access-link]',()=>privateLink(!setup||allowLogin,'',null,!!setup));
 form.onsubmit=async e=>{
  e.preventDefault();const button=form.querySelector('[type=submit]'),alert=form.querySelector('.by-error'),link=root.querySelector('[data-access-link]');
  if(button.disabled)return;
  const username=form.elements.username.value.trim(),password=form.elements.password.value;
  if(setup){
   if(firstOwner&&!/^[A-Za-z][A-Za-z0-9_.-]{2,39}$/.test(username)){
    alert.textContent='账号须为 3–40 位，字母开头，可使用字母、数字、点、下划线或短横线。';return;
   }
   if(!/[A-Za-z]/.test(password)||!/[0-9]/.test(password)||password.trim().length<12){
    alert.textContent='密码须为 12–128 位，包含英文字母和数字。';return;
   }
   if(password!==form.elements.check.value){alert.textContent='两次输入的密码不一致。';return}
  }
  alert.textContent='';button.disabled=true;link.disabled=true;button.textContent=setup?'正在开通…':'正在登录…';
  try{
   const result=await api(setup?'/setup':'/login',{username,password},true);
   if(!root.contains(form))return;
   if(!result?.admin||!result.csrf)throw Error('暂时无法确认登录，请刷新后再试。');
   form.reset();await begin(result);if(setup)toast('账号已启用，下次请用 '+result.admin.username+' 登录。');
  }catch(err){
   if(!root.contains(form))return;
   if(setup&&[401,410].includes(err.status))privateLink(allowLogin,'开通会话已失效，请重新领取并打开开通链接。');
   else alert.textContent=err.status?err.message:'请求未完成，请检查网络后重试。';
  }finally{button.disabled=false;link.disabled=false;button.textContent=action}
 };
}
function setupInfo(value){
 return value&&typeof value.username==='string'&&typeof value.firstOwner==='boolean'&&Number.isFinite(value.expiresAt)?value:null;
}
function setupError(error){
 if(error?.status===429)return '验证次数过多，请稍后重试。';
 if(error?.status>=400&&error.status<500)return '开通链接已使用、过期或不可用。请联系签发人重新领取。';
 return '暂时无法验证开通链接，请检查网络后重新打开或粘贴链接。';
}
async function enterAccess(hasLink=false,ticket=''){
 const attempt=++accessGeneration;
 clearConsole();
 accessCard(hasLink?'验证开通链接':'连接柏应中台',hasLink?'正在核验开通链接…':'正在检查登录状态…','');
 let exchange,problem='';
 if(hasLink){
  if(ticket){
   try{
    const request=api('/setup/exchange',{ticket},true);
    ticket='';
    exchange=setupInfo((await request)?.setup);
    if(!exchange)problem=setupError();
   }catch(error){problem=setupError(error)}
  }else problem='开通链接不完整，请重新粘贴完整链接。';
 }
 if(attempt!==accessGeneration)return;
 let info;
 try{info=await api('/session',undefined,true)}catch{}
 if(attempt!==accessGeneration)return;
 rememberManagementOrigin(info?.managementOrigin);
 const setup=setupInfo(info?.setup);
 if(setup)return showCredentials(setup,info.needsSetup===false&&!setup.firstOwner,problem?'未验证新链接，当前开通会话仍可继续。':'');
 if(exchange&&!info)return showCredentials(exchange,!exchange.firstOwner);
 if(exchange)problem='浏览器未保留开通会话。请允许本站使用 Cookie，并重新领取链接。';
 if(problem)return privateLink(info?.needsSetup===false,problem,info?.admin?info:null);
 if(info?.admin)return begin(info);
 if(info?.needsSetup===true)return privateLink();
 if(info?.needsSetup===false)return login();
 accessCard('暂时无法连接','请检查网络后重试。','<button class="by-btn main" type="button" data-access-retry>重试连接</button>','reconnect');
 accessButton('[data-access-retry]',()=>{void enterAccess()});
}
function enterFromAddress(){
 const fragment=location.hash;
 if(fragment)history.replaceState(null,'',location.pathname);
 return enterAccess(new URLSearchParams(fragment.slice(1)).has('setup'),setupFragment(fragment));
}
async function begin(session){
 closeHelp();
 if(!session?.admin)return login();
 csrf=session.csrf;admin=session.admin;
 document.title='柏应 · 运营中台';
 root.innerHTML='<div class="by-app"><header>'+brand+'<div class="by-identity"><span>'+html(admin.username)+' · '+roles[admin.role]+'</span><button class="by-btn" id="by-exit">'+icon('exit')+'退出</button></div></header><nav>'+Object.entries(links).filter(([k])=>isOwner()||!['releases','accounts','services','templates','billing'].includes(k)).map(([k,v])=>'<button data-nav="'+k+'">'+icon(k)+v+'</button>').join('')+'</nav><main class="by-main"><div class="by-title"><div class="by-headline"><h1 id="by-title"></h1>'+helpButton('')+'</div><div id="by-time"></div><button class="by-btn" id="by-refresh">'+icon('refresh')+'刷新</button></div><div id="by-body"></div><footer>协作金额来自委托约定或成员登记。收款与开票请核对原渠道凭据。时间按北京时间显示。</footer></main></div>';
 byId('by-exit').onclick=async()=>{try{await api('/logout',{});login()}catch(e){toast(e.message,true)}};
 byId('by-refresh').onclick=()=>{if(!busy&&canLeaveTariff())void refresh()};
 await refresh();
}
async function refresh(){
 if(starting||!admin)return;
 starting=true;const ticket=++generation;
 try{const result=await api('/state');if(ticket!==generation)return;data=result;render()}catch(e){if(ticket===generation)toast(e.message,true)}finally{if(ticket===generation)starting=false}
}
function canLeaveTariff(){
 return !document.querySelector('#by-tariff[data-dirty],#ad-settings[data-dirty]')||confirm('当前设置尚未保存，要放弃修改吗？');
}
function nav(k){if(!(k in links)||!data||!canLeaveTariff())return;page=k;section='';filter=search='';offset=0;render();window.scrollTo(0,0)}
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
 return '<div class="by-kpis">'+totals.map(([n,label,sub,target])=>'<button data-nav="'+target+'"><span>'+label+'</span><strong>'+n+'</strong><small>'+sub+' ↗</small></button>').join('')+'</div><div class="by-cols"><section class="by-block"><div class="by-sub"><h2>近七日新委托</h2><small>共 '+counts.reduce((s,n)=>s+n,0)+' 单</small></div><div class="by-graph">'+days.map((d,i)=>'<div><b>'+counts[i]+'</b><svg width="100%" height="92" viewBox="0 0 64 90" preserveAspectRatio="none" aria-hidden="true"><rect width="64" height="90" rx="6" fill="#edf0fa"/><rect y="'+(90-counts[i]/Math.max(...counts,1)*90)+'" width="64" height="'+(counts[i]/Math.max(...counts,1)*90)+'" rx="6" fill="#485ec1"/></svg><small>'+d.slice(5).replace('-','/')+'</small></div>').join('')+'</div></section><section class="by-block"><div class="by-sub"><h2>协作进度</h2></div>'+[['待接单',['invited']],['执行与修改',['accepted','revision']],['待验收',['delivered']],['待结算',['approved','paid']],['已结清',['settled']]].map(([label,keys])=>'<div class="by-stage">'+label+'<strong>'+data.orders.filter(o=>keys.includes(o.status)).length+'</strong></div>').join('')+'</section></div><section class="by-block"><div class="by-sub"><h2>最近协作</h2><button class="by-btn" data-nav="orders">全部协作单 →</button></div>'+(data.orders.length?orderTable(data.orders.slice(0,6)):blank('工作室之间发出委托后，会显示在这里。'))+'</section>';
}
const permNames={order:'发单',receive:'接单',publish:'编辑名片',invite:'邀请成员'};
function members(rows){
 return table(['工作室','状态','接入权限','接入时间',''],rows.map(m=>[
  pair(m.name,m.code+' · '+(m.city||'未填城市')),m.revoked?badge('已解除','quiet'):m.suspended?badge('已暂停','wait'):m.available&&m.permissions.receive?badge('接单中'):badge('暂不接单','quiet'),
  html(Object.keys(permNames).filter(k=>m.permissions[k]).map(k=>permNames[k]).join(' / ')||'只读及履约'),datestr(m.created),isOwner()?btn(m.revoked?'恢复原号':'管理','member',m.code):'—'
 ]))
}
function inviteDestination(){
 if(data.origin.startsWith('http:'))return '<p role="alert"><b>仅限本机</b> · 只有与中台同一台服务器上的工作台可以领取。跨服务器请先配置 HTTPS 协作域名。</p>';
 return '<p>工作室将连接至 <b>'+html(data.origin)+'</b>。请核对协作地址。</p>';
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
 return table(['发生时间','操作者','事件','信息'],rows.map(x=>[datestr(x.at),html(x.member),html(logNames[x.name]||x.name),html(Object.entries(x.details).map(([k,v])=>(logKeys[k]||k)+' '+(typeof v==='boolean'?v?'是':'否':k==='role'?roles[v]:k==='expiry'?datestr(v):k==='scene'?sceneNames[v]||v:v)).join(' · ')||'—')]))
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
const providerNames={doubao:'豆包',qcc:'企查查'};
const sceneNames={search:'工商基础查询',fuzzy:'企业模糊搜索',verify:'企业信息核验',identity:'客户身份识别（KYC）',risk:'合作风险排查',report:'综合调查报告'};
const serviceLogs={
 'billing.cancelled':'取消未付充值订单','admission.cancelled':'取消未付入网订单','billing.closed':'关闭充值订单','checkout.closed':'关闭入网订单',
 'billing.pricing':'更新服务定价','billing.free':'调整工作室计费','billing.refund':'登记服务点退款','billing.order':'创建充值订单','billing.paid':'充值已核验','billing.accept':'确认服务单价',
 'invoice.request':'申请开票','invoice.view':'查看开票信息','invoice.returned':'退回开票申请','invoice.issued':'登记已开票','service.debit':'服务扣点','service.release':'退回预留服务点',
 'provider-grant':'调整服务授权','provider-use-doubao':'使用中台豆包','provider-use-qcc':'使用中台企查查',
 'provider-qcc-save':'配置企查查','provider-qcc-clear':'停用企查查','provider-doubao-save':'配置豆包','provider-doubao-clear':'停用豆包'
};
Object.assign(logNames,serviceLogs,{'template-add':'发布合同模板','template-replace':'更新合同模板','template-disable':'停用合同模板','template-enable':'重新发布合同模板'});
Object.assign(logKeys,{qcc:'企查查每日上限',doubao:'豆包每日上限',scene:'用途'});

// Two work areas. Grant, quota and charge mode share one studio record.
let section='';
const sections={services:{access:'工作室权限',settings:'服务定价'},billing:{orders:'订单与开票',review:'入网审核',plans:'入网方案',channels:'收款渠道'}};
function center(el,orderId=''){
 if(!isOwner())return;
 const choices=sections[page];
 if(!Object.hasOwn(choices,section))section=Object.keys(choices)[0];
 el.innerHTML='<div class="by-switch" role="group" aria-label="'+links[page]+'">'+Object.entries(choices).map(([key,label])=>
  '<button type="button" aria-pressed="'+(key===section)+'" data-section="'+key+'">'+label+'</button>').join('')+'</div><div id="by-area"></div>';
 const area=byId('by-area');
 el.querySelector('.by-switch').onclick=e=>{
  const key=e.target.closest('button')?.dataset.section;
  if(!key||busy||key===section||!canLeaveTariff())return;
  section=key;center(el);
 };
 if(section==='access')return serviceSettings(area);
 if(section==='orders'||section==='settings')return billingSettings(area,section,orderId);
 return admissionSettings(area,section);
}
async function serviceSettings(el){
 if(!isOwner())return;
 el.innerHTML='<div id="by-services"><p role="status">正在核对服务状态…</p></div>';
 const panel=byId('by-services'),owner=admin;
 let state,wallets,grants;
 const active=()=>owner===admin&&panel.isConnected&&isOwner();
 const lookup=code=>grants.get(code)||{code,qcc:0,doubao:0,usedQcc:0,usedDoubao:0,scenes:[],revision:0};
 const price=k=>state.billing.rates[k==='report'?'risk':k];
 function usage(id,g,w){
  const limit=g[id],used=id==='qcc'?g.usedQcc:g.usedDoubao;
  if(!limit)return badge('未授权','quiet');
  const keys=id==='qcc'?g.scenes:['doubao'];
  const paused=keys.filter(k=>price(k)==null),cost=keys.filter(k=>price(k)>0).map(price);
  const problem=state.readiness[id]!=='ready'?'凭据异常':used>=limit?'今日已用完':
   paused.length===keys.length?'单价已暂停':!w?'计费状态待刷新':
   !w.free&&cost.length&&!state.billing.settings.enabled?'计费暂停':
   !w.free&&cost.length&&!w.confirmed?'待主账号确认单价':
   !w.free&&cost.length&&w.balance<Math.min(...cost)?'余额不足':
   !w.free&&cost.length&&w.balance<Math.max(...cost)?'部分查询余额不足':
   paused.length?paused.length+' 项已暂停':'';
  return '<b>'+html(used)+' / '+html(limit)+' 次</b><progress value="'+used+'" max="'+limit+'" aria-label="'+providerNames[id]+'今日用量"></progress>'+
   (problem?badge(problem,'wait'):'<small>'+(id==='qcc'?keys.length+' 项查询':'今日剩余 '+(limit-used)+' 次')+'</small>');
 }
 function memberList(){
  const q=byId('by-service-find').value.trim().toLowerCase();
  const selected=data.members.filter(m=>!q||[m.code,m.name].join(' ').toLowerCase().includes(q));
  byId('by-service-rows').innerHTML=table(['工作室 / 柏应号','豆包 · 今日用量','企查查 · 今日用量','计费方式','可用服务点','操作'],selected.map(m=>{
   const g=lookup(m.code),w=wallets.get(m.code);
   return [pair(m.name,m.code)+(m.revoked?badge('已解除','quiet'):m.suspended?badge('已暂停','wait'):''),
    usage('doubao',g,w),usage('qcc',g,w),w?badge(w.free?'免扣点':'按服务定价',w.free?'done':'quiet'):'待刷新',
    w?'<b>'+w.balance.toLocaleString('zh-CN')+' 点</b>'+(w.held?'<small>预留 '+w.held+' 点</small>':''):'—',
    '<button class="by-btn" type="button" data-grant="'+html(m.code)+'">管理授权</button>'];
  }));
 }
 function draw(){
  if(!active())return;
  const query=byId('by-service-find')?.value||'';
  grants=new Map(state.grants.map(g=>[g.code,g]));
  wallets=new Map(state.billing.studios.map(w=>[w.code,w]));
  const settings=state.billing.settings;
  const pricing=settings.enabled?'按量计费已启用':'按量计费已暂停';
  panel.innerHTML='<div class="by-service-pair">'+Object.entries(providerNames).map(([id,name])=>{
   const broken=state.readiness[id]==='unreadable',configured=state[id];
   const scopes=Object.keys(settings.costs).filter(k=>price(k)>0);
   const desc=id==='doubao'?(settings.doubaoPaid?price(id)+' 点 / 次':'免费使用'):(scopes.length?'查询 '+Math.min(...scopes.map(price))+' 点起':'全部查询已暂停');
   return '<section class="by-provider '+id+'"><div class="by-sub"><h2>'+name+'</h2>'+
    (broken?badge('凭据无法读取','danger'):configured?badge('凭据已保存','done'):badge('待配置凭据','wait'))+'</div>'+
    '<strong>'+desc+'</strong><div class="by-sub"><small>'+state.grants.filter(g=>g[id]>0).length+' 家已授权</small>'+
    '<div class="by-actions"><button class="by-btn" type="button" data-key="'+id+'">'+(configured?'更换':'配置')+name+'</button>'+
    (configured?'<button class="by-btn danger" type="button" data-clear="'+id+'">停用并清除</button>':'')+'</div></div></section>';
  }).join('')+'</div><section class="by-block"><div class="by-sub"><h2>工作室用量与权限</h2><input type="search" id="by-service-find" aria-label="筛选工作室" placeholder="工作室名称或柏应号" value="'+html(query)+'"></div>'+
   '<div class="by-usage-note">'+badge(pricing,settings.enabled?'done':'wait')+'<p>'+(settings.enabled?'工作室主账号确认单价后才扣点。':'收费项目暂停，免费服务和免扣点工作室不受影响。')+'每日用量按北京时间重置。</p>'+
   '<button type="button" class="by-btn" data-pricing>调整定价</button></div><div id="by-service-rows"></div></section>';
  byId('by-service-find').oninput=memberList;
  memberList();
 }
 async function save(body){
  if(!active()||busy)return;
  const action=body.action;
  busy=true;
  try{
   const request=api('/providers',{...body,serviceCenter:true},true);
   body=undefined;
   const status=await request;
   if(!active())return;
   state=status;
   dlg.close();draw();toast(action==='grant'?'成员授权已更新':action==='save'?'凭据已保存，未发起服务调用':'已停用服务并清除相关授权');
  }catch(e){
   if(active())error(action==='save'?Error('保存失败，请重新核对服务凭据和权限。'):e);
  }finally{busy=false}
 }
 function credentials(id){
  const label=providerNames[id];
  modal(id,'配置中台'+label,'<p>仅在此处输入中台自有凭据。保存后不会回显。更换凭据会影响已开通该服务的工作室。</p>'+
   '<form autocomplete="off"><label>'+label+(id==='qcc'?' API Key':' Agent Plan API Key')+'<input name="key" type="password" autocomplete="new-password" spellcheck="false" required minlength="6" maxlength="512"></label>'+
   (id==='qcc'?'<label>企查查 Secret<input name="secret" type="password" autocomplete="new-password" spellcheck="false" required minlength="6" maxlength="512"></label>':'')+
   '<button class="by-btn main" type="submit">保存凭据</button></form>');
  const form=dlg.querySelector('form');
  form.onsubmit=e=>{
   e.preventDefault();
   if(busy)return;
   const val=Object.fromEntries(new FormData(form));
   form.reset();
   void save({action:'save',provider:id,...val});
  };
 }
 function authorize(code){
  const m=data.members.find(member=>member.code===code);
  if(!m)return;
  const g=lookup(code),w=wallets.get(code);
  if(!w)return toast('工作室状态已变更，请刷新。',true);
  const limit=id=>'<label>'+providerNames[id]+'每日上限（次）<input type="number" inputmode="numeric" name="'+id+'" step="1" min="0" max="1000" value="'+html(g[id])+'" required '+(!state[id]||m.revoked?'disabled':'')+'></label>';
  const topic=m.revoked?'revokedGrant':!state.qcc&&!state.doubao?'noService':'grant';
  modal(topic,'管理服务授权','<p>'+html(m.name)+' · '+html(code)+'。每天每项最多 1000 次，填 0 关闭。已用次数当天保留。'+(m.revoked?'工作室已解除，仅可关闭授权。':'')+'</p><form><label>计费方式<select name="mode" '+(m.revoked?'disabled':'')+'><option value="standard">按服务定价</option><option value="free" '+(w.free?'selected':'')+'>免扣点</option></select></label>'+
   '<small data-mode-hint></small><div class="by-limits">'+limit('doubao')+limit('qcc')+'</div>'+
   '<fieldset id="by-scopes"><legend>企查查允许的查询</legend><p>工商基础查询需提供企业全称。模糊搜索需单独勾选，每页最多 5 家，翻页可能另行收费。风险排查与综合报告单独授权，同一企业可复用有效结果。</p>'+Object.entries(sceneNames).map(([key,label])=>checkbox(key,label,g.scenes.includes(key))).join('')+'</fieldset>'+
   '<button class="by-btn main" type="submit">保存授权</button></form>');
  const form=dlg.querySelector('form'),scopes=byId('by-scopes');
  function update(){
   const enableQcc=!form.elements.qcc.disabled&&+form.elements.qcc.value>0;
   scopes.disabled=!enableQcc;scopes.hidden=!enableQcc;
   form.querySelector('[data-mode-hint]').textContent=form.elements.mode.value==='free'?'已授权服务由中台承担费用，额度和入网费不变。':'按各项服务定价执行。切回按量收费后需工作室主账号确认单价。';
  }
  form.oninput=update;update();
  form.onsubmit=e=>{
   e.preventDefault();
   const v=Object.fromEntries(new FormData(form));
   const qcc=Number(v.qcc||0),doubao=Number(v.doubao||0);
   const scenes=Object.keys(sceneNames).filter(s=>qcc&&v[s]);
   if(qcc&&!scenes.length)return error(Error('开通企查查时，请至少勾选一项允许的查询。'));
   const free=v.mode==='free',change=!m.revoked&&free!==w.free;
   if(change&&!confirm('确认将「'+m.name+'」调整为'+(free?'免扣点？调用费用由中台承担。':'按服务定价？工作室主账号需重新确认收费。')))return;
   void save({action:'grant',code,qcc,doubao,scenes,revision:g.revision,...(change?{billing:{free,revision:w.revision}}:{})});
  };
 }
 panel.onclick=e=>{
  const button=e.target.closest('button');if(!button||busy||!active())return;
  const {key,clear,grant}=button.dataset;
  if(button.hasAttribute('data-pricing'))return el.parentNode.querySelector('[data-section=settings]').click();
  if(key)return credentials(key);
  if(grant)return authorize(grant);
  if(clear){
   modal('clear','停用中台'+providerNames[clear],'<p>这会清除该服务的中台凭据，并关闭所有工作室对此服务的授权。成员自有凭据不变。</p><button class="by-btn danger" type="button" id="by-confirm-clear">确认停用并清除</button>');
   byId('by-confirm-clear').onclick=()=>save({action:'clear',provider:clear});
  }
 };
 try{
  state=await api('/providers',{action:'status',serviceCenter:true},true);
  draw();
 }catch(e){if(active())panel.textContent='无法读取服务配置，请检查中台版本和权限。'}
}

async function render(){
 const el=byId('by-body');
 for(const a of root.querySelectorAll('nav button'))a.setAttribute('aria-current',String(a.dataset.nav===page));
 byId('by-title').textContent=links[page];
 byId('by-time').textContent='更新于 '+datestr(data.now);
 if(page==='overview')el.innerHTML=overview();
 else if(page==='accounts')el.innerHTML=accounts();
 else if(page==='billing'||page==='services')await center(el);
 else if(page==='templates'&&isOwner()){
  el.innerHTML='<div id="by-templates"></div>';
  await templatePanel({root:byId('by-templates'),request:body=>api('/templates',body,true),html,notify:toast,isOwner:isOwner()});
 }
 else if(page==='releases'){
  if(!isOwner())return;
  el.innerHTML='<section class="by-block"><h2>工作台与应用</h2><p>首次为工作台启用 OTA 前，请通过线下可信渠道核对本网络的签名公钥指纹。变更信任根时需要重新核实。</p><div id="by-release"></div></section>';
  const dest=byId('by-release');
  if(!byId('by-release-css')){
   const sheet=document.createElement('link');sheet.id='by-release-css';sheet.href='/admin/release-panel.css';sheet.rel='stylesheet';document.head.append(sheet);
  }
  try{const {mount}=await import('/admin/release-panel.mjs');if(dest.isConnected)await mount(dest,{api,csrf,toast,helpButton,showHelp})}catch(e){dest.textContent='发布服务暂不可用。'+e.message}
 }else{
  const m=page==='members',o=page==='orders',options=o?states:m?{active:'可连接',suspended:'已暂停',revoked:'已解除'}:null;
  el.innerHTML='<section class="by-block"><div class="by-sub"><input id="by-find" type="search" aria-label="搜索" placeholder="'+(o?'搜索委托名称、工作室或号码':m?'搜索工作室、号码或城市':'搜索最近 200 条操作')+'" value="'+html(search)+'">'+(options?'<select id="by-filter" aria-label="筛选状态"><option value="">全部状态</option>'+Object.entries(options).map(([k,label])=>'<option value="'+k+'" '+(filter===k?'selected':'')+'>'+label+'</option>').join('')+'</select>':'')+(m&&canInvite()?btn(icon('plus')+'分配柏应号','invite','','main'):'')+'</div><div id="by-rows"></div></section>'+(m?inviteList():'');
  byId('by-find').oninput=e=>{search=e.target.value;offset=0;updateList()};
  if(options)byId('by-filter').onchange=e=>{filter=e.target.value;offset=0;updateList()};
  updateList();
 }
}
function modal(topic,title,content){
 closeHelp();
 dlg.innerHTML='<div class="by-sub"><div class="by-headline"><h2 id="by-heading">'+html(title)+'</h2>'+helpButton(topic)+'</div>'+btn('×','close')+'</div><div class="by-content">'+content+'</div><p class="by-error" role="alert"></p>';
 if(!dlg.open)dlg.showModal();
}
dlg.onclose=()=>{closeHelp();dlg.innerHTML=''};
const discardMerchant=()=>!dlg.querySelector('.ad-merchant[data-dirty]')||(!busy&&confirm('渠道设置尚未保存，确认放弃修改？'));
dlg.oncancel=e=>{if(!discardMerchant())e.preventDefault()};
const error=e=>{if(dlg.open)dlg.querySelector('.by-error').textContent=e.message;else toast(e.message,true)};
let busy=false;
async function submit(body){
 if(busy)return;
 busy=true;
 try{
  if(['invite','recover'].includes(body.action)&&data.origin.startsWith('http:')&&location.protocol==='https:')
   throw Error('中台仍绑定本机，无法签发跨服务器邀请。请先完成协作域名核对。');
  const result=await api('/command',body);
  if(result.ticket){
   const member=['invite','recover'].includes(body.action);
   modal(member?'inviteLink':'activateLink',member?'工作室接入邀请':'运营账号激活链接',(member?inviteDestination():'')+'<p>'+(member?'请核对身份后私下发送。对方在自己的工作台「协作网络」粘贴邀请，24 小时内可领取一次。':'账号 <b>'+html(body.username)+'</b>。仅供本人 30 分钟内激活一次，请通过私密渠道交付。')+'</p><textarea id="by-secret" aria-label="一次性链接" readonly>'+html(result.ticket)+'</textarea><p>关闭后不再显示完整地址。</p>'+btn('复制链接','copy','','main'));
  }else{dlg.close();toast('操作已记录')}
  await refresh()
 }catch(e){error(e)}finally{busy=false}
}
function form(topic,title,body,action,label='保存'){
 modal(topic,title,'<form>'+body+'<button class="by-btn main" type="submit">'+label+'</button></form>');
 const f=dlg.querySelector('form');
 f.onsubmit=e=>{e.preventDefault();submit(action(Object.fromEntries(new FormData(f))))}
}
const selectRole=r=>'<label>角色<select name="role"><option value="observer">只读管理员</option><option value="manager" '+(r==='manager'?'selected':'')+'>成员管理员</option></select></label>';
const checkbox=(name,label,on=false)=>'<label class="by-check"><input type="checkbox" name="'+name+'" '+(on?'checked':'')+'>'+label+'</label>';
const ask=(t,p,b,label='确认')=>{
 let topic=b.action;
 if(topic==='suspend'&&!b.suspended)topic='resume';
 if(topic==='enabled'&&!b.enabled)topic='disable';
 modal(topic,t,'<p>'+html(p)+'</p>'+btn(label,'confirm','','main'));
 dlg.querySelector('[data-act=confirm]').onclick=()=>submit(b);
};
function act(action,id){
 if(action==='copy'){
   const input=byId('by-secret');input.select();
   navigator.clipboard?.writeText(input.value).then(()=>{dlg.querySelector('[data-act=copy]').textContent='已复制'}).catch(()=>{input.select()});return;
 }
 if(action==='close'){if(discardMerchant())dlg.close();return}
 if(action==='prev'||action==='next'){offset+=action==='prev'?-30:30;updateList();return}
 if(action==='invite')return form('invite','分配柏应号',inviteDestination()+'<label>指定六位号码（可留空）<input name="code" inputmode="numeric" maxlength="6" pattern="[1-9][0-9]{5}" placeholder="留空时，领取后自动分配"></label><label>备注（只有中台可见）<input name="note" maxlength="48" placeholder="如工作室简称"></label>'+(isOwner()?checkbox('invite','允许该工作室邀请新成员'):'')+'<p>拥有邀请权限的工作室仍然不能登录中台。</p>',v=>({action,code:v.code,note:v.note,invite:!!v.invite}),'生成一次性邀请');
 if(action==='account')return form('account','新增运营账号','<label>登录账号<input required name="username" minlength="3" maxlength="40" placeholder="以字母开头，至少三位"></label>'+selectRole()+'<p>这两种角色都可以查看网络委托金额，请核对人员身份。</p>',v=>({action,...v}),'生成激活链接');
 if(action==='cancelInvite')return ask('撤销邀请','未领取的邀请会立即失效，预留号码将释放。',{action,id},'确认撤销');
 if(action==='detail'){
  const o=data.orders.find(x=>x.id===id);
  modal('detail',o.title,'<dl>'+[['协作单号',o.id],['状态',states[o.status]],['发起',o.fromName+' · '+o.client],['承接',o.toName+' · '+o.supplier],['开始工作',o.workStart||'未约定'],['结束工作',o.workEnd||'未约定'],['交付',o.due],['约定付款',o.payDue],['委托金额',money(o.amountCents)],['已登记付款',money(o.paidCents)],['更新',datestr(o.updated)]].map(([k,v])=>'<dt>'+k+'</dt><dd>'+html(v)+'</dd>').join('')+'</dl><p>中台仅提供业务摘要，不显示共享材料、私有备注、单方财务和客户数据。</p>');return
 }
 if(['member','revoke','suspend'].includes(action)){
  const m=data.members.find(m=>m.code===id),name=m.name+' · '+id;
  if(m.revoked)return ask('恢复 '+name,'请先核实工作室真实身份。新设备领取后可以查阅此号码的全部协作历史，之前的恢复邀请将失效。',{action:'recover',code:id},'生成恢复邀请');
  if(action==='revoke')return ask('解除 '+name,'旧设备将立即失去访问权，号码与历史委托保留。重新接入需要恢复邀请。',{action,code:id},'确认解除');
  if(action==='suspend')return ask((m.suspended?'恢复接入 ':'暂停接入 ')+name,m.suspended?'原工作台将恢复访问。':'该工作室将从目录隐藏，无法查看或更新协作记录，未领取的邀请将失效。请先确认在途委托。',{action,code:id,suspended:!m.suspended});
  form('member',name,'<p>权限仅作用于柏应网络。取消发单和接单不会中止已接受的协议。</p>'+Object.entries(permNames).map(([k,v])=>checkbox(k,v,m.permissions[k])).join(''),v=>({action:'permissions',code:id,...Object.fromEntries(Object.keys(permNames).map(k=>[k,!!v[k]]))}),'保存权限');
  dlg.querySelector('.by-content').insertAdjacentHTML('beforeend','<div class="by-actions">'+btn(m.suspended?'恢复接入':'暂停接入','suspend',id)+btn('解除旧设备','revoke',id,'danger')+'</div>');return
 }
 if(['manage','enabled','reset'].includes(action)){
  const a=data.admins.find(a=>a.username===id);
  if(action==='enabled')return ask('切换账号状态',a.enabled?'停用后已有会话、激活链接和该账号创建的待领取邀请立即失效。':'该账号可以重新使用原密码登录。',{action,username:id,enabled:!a.enabled});
  if(action==='reset')return ask('重新激活 '+id,'旧密码与会话立即失效。请核实本人身份并发送新的激活链接。',{action,username:id},'重置密码并重新激活');
  if(a.ready)form('manage',id,selectRole(a.role)+'<p>修改后对方需重新登录。</p>',v=>({action:'role',username:id,...v}),'保存角色');
  else modal('manage',id,'<p>账号暂无有效密码，可以重新发放激活链接。</p>');
  dlg.querySelector('.by-content').insertAdjacentHTML('beforeend','<div class="by-actions">'+(a.enabled||a.ready?btn(a.enabled?'停用账号':'恢复账号','enabled',id):'')+btn('重新激活','reset',id,'danger')+'</div>');
 }
}
for(const target of [root,dlg])target.addEventListener('mousedown',e=>{
 // Let the browser return the caret to the same field when the hint closes.
 if(e.target.closest('.by-star')&&document.activeElement.matches('input,textarea,select'))e.preventDefault();
});
for(const target of [root,dlg])target.addEventListener('click',e=>{
 if(e.target.closest('#by-release'))return;
 const b=e.target.closest('button');if(!b)return;
 if(b.hasAttribute('data-help'))return showHelp(b.dataset.help||page);
 if(busy)return;
 try{if(b.dataset.nav)nav(b.dataset.nav);else if(b.dataset.act)act(b.dataset.act,b.dataset.id)}catch(err){error(err)}
});
window.addEventListener('hashchange',()=>{
 if(new URLSearchParams(location.hash.slice(1)).has('setup'))void enterFromAddress();
});
void enterFromAddress();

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

async function admissionSettings(el,tab){
 if(!isOwner())return;
 el.innerHTML='<section class="by-block by-admit"><p role="status">正在核对开通设置…</p></section>';
 const panel=el.firstChild,who=admin;
 const live=()=>panel.isConnected&&admin===who&&isOwner();
 const titles={wechat:'微信支付',alipay:'支付宝',apple:'Apple 内购',huawei:'华为应用内支付'};
 const keys={apple:['bundleId','appAppleId','issuerId','keyId','privateKey','rootCert'],huawei:['appId','issuerId','keyId','privateKey','rootCert'],
 wechat:['appId','mchId','serialNo','publicKeyId','apiV3Key','privateKey','publicKey'],alipay:['appId','sellerId','privateKey','publicKey']};
 const names={bundleId:'应用 Bundle ID',appAppleId:'数字 Apple ID（选填）',appId:'应用 App ID',issuerId:'签发者 Issuer ID',keyId:'密钥 Key ID',privateKey:'服务端签名私钥 PEM',rootCert:'平台根证书 PEM',publicKey:'支付平台公钥 PEM',mchId:'商户号',serialNo:'商户证书序列号',publicKeyId:'微信支付公钥 ID',apiV3Key:'APIv3 密钥（32 位字母或数字）',sellerId:'收款方 PID'};
 const setup={
  wechat:'仅选择微信已批准的支付产品。各场景共用商户号、App ID 和通知地址，适用于协作入网和服务点充值。',
  alipay:'用同一应用签约 App 支付和电脑网站支付。选择 RSA2 普通公钥模式，核对收款方 PID，粘贴应用私钥和支付宝公钥。',
  apple:'在 App Store Connect 创建内购密钥，使用 Apple Root CA - G3 根证书。数字 Apple ID 可在正式环境额外核对应用。',
  huawei:'开通中国站点 IAP 服务端接口，填写数字 App ID、IAP 密钥和 Huawei CBG Root CA G2 根证书。'
 };
 const statuses={paid:'支付已核验',refund:'退款通知',review:'需核对',test:'测试通知',ignored:'已忽略',pending:'待核验'};
 let state;
 const notification=key=>state.notifications?.find(n=>n.channel===key);
 const send=async(body,dialog=false)=>{
  if(busy||!live())return;
  busy=true;
  try{
   const next=await api('/admission',body,true);
   if(!live())return;
   if(dialog)dlg.close();
   state=next;draw();toast(body.action==='resolveNotification'?'已标记核对，订单和权益未变':body.action==='channel'?'已保存渠道设置':'已更新入网设置');
  }catch(e){if(live())error(e)}finally{busy=false}
 };
 const field=(key,title,value='',extra='')=>'<label>'+title+'<input name="'+key+'" value="'+html(value)+'" '+extra+'></label>';
 const plan=p=>'<fieldset data-plan="'+html(p.id)+'">'+field('title','方案',p.title,'maxlength="20" required')+field('months','月数',p.months,'type="number" min="1" max="60" required')+
  field('price','原价（元）',(p.priceCents/100).toFixed(2),'type="number" step=".01" min=".01" max="99999.99" required')+
  field('discount','实付 %',p.discount,'type="number" step="1" min="1" max="100" required')+
  field('apple','Apple 商品 ID',p.apple)+field('appleCents','Apple 价（元）',p.appleCents?(p.appleCents/100).toFixed(2):'','type="number" min=".01" step=".01"')+
  field('huawei','华为商品 ID',p.huawei)+field('huaweiCents','华为价（元）',p.huaweiCents?(p.huaweiCents/100).toFixed(2):'','type="number" min=".01" step=".01"')+'<output></output><button class="by-btn danger" type="button" data-remove>移除</button></fieldset>';
 const wxProducts=[
  ['web','电脑扫码','Native 支付 · 网页、Mac 和 Windows'],
  ['android','安卓应用','APP 支付 · 在柏应 App 内调起微信'],
  ['h5','手机浏览器','H5 支付 · 仅微信外，需审核 biin.work']
 ];
 const wxSelection=row=>row?.wechatScenes??['web','android'];
 function wxDiagnostics(row){
  const health=state.wechatHealth;
  if(!health)return '';
  const reasons={'WX-SIGN':'核对商户证书序列号、配套签名私钥和服务器时间','WX-KEY':'核对微信支付公钥与公钥 ID',
   'WX-BIND':'核对 AppID 与商户号的绑定','WX-AUTH':'核对商户状态和对应支付产品权限','WX-PARAM':'核对下单参数与收款场景',
   'WX-ORDER':'请先查原订单，避免重复付款','WX-NET':'检查到微信的连接，稍后查原单','WX-REVIEW':'请人工核对原订单和退款记录'};
  const notes=[];
  if(!health.billing)notes.push('服务点充值已暂停，请核对「服务与计费 → 服务定价」。');
  if(row&&wxSelection(row).includes('android')&&!health.androidPriced)
   notes.push('安卓充值未定价。请在「服务定价」填写安卓佣金，无佣金填 0。');
  const rows=(health.issues||[]).filter(i=>Object.hasOwn(reasons,i.code));
  return notes.map(text=>'<small class="ad-scope">'+text+'</small>').join('')+
   (rows.length?'<details class="ad-scope" open><summary>微信支付异常 · '+html(rows[0].code)+'</summary>'+
    rows.map(i=>'<p><b>'+html(wxProducts.find(p=>p[0]===i.scene)?.[1]||'微信')+' · '+(i.action==='prepay'?'下单':'查单')+'</b> '+datestr(i.at)+'<br>'+html(reasons[i.code])+'。 '+html(i.code)+'</p>').join('')+
    '<small>仅显示本次启动后 24 小时内各场景最近的未解决异常。凭据保存后仍需验证实际支付。</small></details>':'');
 }
 function wxOptions(row){
  const selected=wxSelection(row);
  return '<div class="ad-scenes" role="group" aria-label="微信收款场景"><strong>收款场景</strong>'+
   wxProducts.map(([id,label,desc])=>'<label class="ad-check"><input type="checkbox" name="wechatScenes" value="'+id+'"'+
    (selected.includes(id)?' checked':'')+(id==='h5'&&!state.wechatH5Ready&&!selected.includes(id)?' disabled':'')+'>'+
    '<span><b>'+label+'</b><small>'+desc+'</small></span></label>').join('')+
   (!state.wechatH5Ready?'<small>手机收银台尚未就绪，H5 暂不可用。电脑扫码和安卓支付不受影响。</small>':'')+'</div>';
 }
 function merchant(key){
  const existing=state.channels.find(r=>r.channel===key),update=notification(key)?.needsUpdate;
  const store=key==='apple'||key==='huawei';
  const labels=keys[key].map(k=>{
   // Keep the original PEM line breaks. Single-line password fields strip them on paste.
   if(['privateKey','publicKey','rootCert'].includes(k))return '<label>'+names[k]+'<textarea name="'+k+'" rows="2" spellcheck="false" autocomplete="off"></textarea></label>';
   const rule=k==='apiV3Key'?' pattern="[a-zA-Z0-9]{32}" title="请填写 32 位英文字母或数字"':k==='appAppleId'?' pattern="[0-9]{1,16}" inputmode="numeric" title="请填写 1 至 16 位数字"':'';
   return field(k,names[k],'','type="password" autocomplete="off" spellcheck="false"'+rule);
  }).join('');
  modal('merchant',titles[key],'<form class="by-admit ad-merchant" autocomplete="off"><p>'+setup[key]+
   (store?' 入网绑定非续期商品，充值绑定消耗型商品。核对商品 ID 和人民币实价。':'')+'</p>'+
   (key==='wechat'?wxOptions(existing):'')+
   (update?'<p class="ad-warning">原配置需要更新才能接收通知，请重新填写整组凭据。</p>':'')+
   '<details '+(!existing||update?'open':'')+'><summary>'+(existing?'更换商户凭据':'填写商户凭据')+'</summary>'+
   '<p>请填写整组凭据，PEM 保留首尾标记与换行。保存后加密存放，不再显示。'+(existing&&!update?'仅调整场景或启用状态可留空。':'')+'</p>'+
   '<div class="ad-credentials">'+labels+'</div></details>'+
   '<label class="ad-check"><input name="enabled" type="checkbox" '+(existing?.enabled?'checked':'')+'>'+
   (state.sandbox?'启用此渠道，仅供隔离测试':'启用此渠道，可接受真实付款')+'</label><button class="by-btn main">保存渠道</button></form>');
  const f=dlg.querySelector('form');
  f.oninput=()=>{f.dataset.dirty='';dlg.querySelector('.by-error').textContent=''};
  f.onsubmit=async e=>{
   e.preventDefault();
   if(busy||!live())return;
   const scope={};
   if(key==='wechat'){
    scope.wechatScenes=Array.from(f.querySelectorAll('[name=wechatScenes]:checked'),x=>x.value);
    if(!scope.wechatScenes.length){
     const first=f.querySelector('[name=wechatScenes]');
     first.setCustomValidity('请至少选择一种收款场景。要全部暂停，请关闭下方的渠道开关。');
     first.reportValidity();first.setCustomValidity('');return;
    }
   }
   const pairs=keys[key].map(k=>[k,f.elements[k].value.trim()]);
   const enabled=f.elements.enabled.checked,replace=pairs.some(([,v])=>v);
   if(!existing||replace||(enabled&&update)){
    const missing=pairs.find(([k,v])=>k!=='appAppleId'&&!v);
    if(missing){
     f.querySelector('details').open=true;
     const input=f.elements[missing[0]];
     input.setCustomValidity('请填写'+names[missing[0]]+'。');
     input.reportValidity();input.setCustomValidity('');
     return;
    }
   }
   if(enabled&&!state.sandbox&&!confirm('请确认已完成商户审核、实机验单和退款演练。启用后可接受真实付款。'))return;
   const credentials=replace?Object.fromEntries(pairs.filter(([,v])=>v)):undefined;
   const save=f.querySelector('.main');
   save.disabled=true;save.textContent='正在保存…';
   await send({action:'channel',channel:key,enabled,credentials,...scope},true);
   save.disabled=false;save.textContent='保存渠道';
  };
 }
 function channels(){
  const usage={
   wechat:'三种场景共用此通知地址，下单时自动带入。退款通知可另配同一地址。',
   alipay:'下单时自动发送。退款可能没有通知，请核对平台账单。',
   apple:'复制到 App Store Server Notifications V2 的'+(state.sandbox?'沙盒':'正式')+'环境。',
   huawei:state.sandbox?'请使用独立的华为沙盒测试账号。':'复制到华为 IAP 正式环境的关键事件通知 V3。'
  };
  const reviews=state.paymentReviews||[];
  return '<div data-pane="channels"><p>中台自动生成各渠道的通知地址。先保存凭据，完成测试后再启用。停用后仍可核验原订单。</p>'+
   '<div class="ad-gates">'+Object.entries(titles).map(([key,title])=>{
    const row=state.channels.find(c=>c.channel===key),n=notification(key);
    const url=n?.notifyUrl?.startsWith('https://')?n.notifyUrl:'';
    const status=n?.lastAt?'最近通知 · '+datestr(n.lastAt)+' · '+(statuses[n.lastStatus]||'已接收'):'暂无通知';
    const blocked=state.sandbox&&['wechat','alipay'].includes(key);
    return '<section class="ad-gate" aria-label="'+title+'"><div class="ad-channel"><b>'+title+'</b>'+
     badge(!row?'未配置':!row.enabled?'已停用':blocked||n?.needsUpdate?'暂不可用':'已启用',row?.enabled&&!blocked&&!n?.needsUpdate?'done':'quiet')+(n?.needsUpdate?badge('需补录凭据','wait'):'')+
     (n?.pendingReviews?badge(n.pendingReviews+' 条待核对','wait'):'')+'</div>'+
     (key==='wechat'&&row?'<small class="ad-scope">已选场景　'+(wxProducts.filter(([id])=>wxSelection(row).includes(id)).map(([,t])=>t).join(' · ')||'请重新选择')+'</small>':'')+
     (key==='wechat'?wxDiagnostics(row):'')+
     '<div class="ad-target">'+(url?'<code>'+html(url)+'</code><small>'+usage[key]+'</small>':'<p>暂无通知地址，请核对中台版本和公网 HTTPS 协作域名。</p>')+'</div>'+
     '<small class="ad-last">'+(blocked?'隔离测试环境停用此渠道':html(status))+'</small>'+
     '<div class="ad-tools">'+(url?'<button type="button" class="by-btn" data-copy-url="'+key+'" aria-label="复制'+title+'通知地址">复制地址</button>':'')+
     (!blocked?'<button type="button" class="by-btn" data-gate="'+key+'" aria-label="'+(row?'管理':'配置')+title+'">'+(row?'管理':'配置')+'</button>':'')+'</div></section>';
   }).join('')+'</div>'+
   (reviews.length?'<section class="ad-reviews"><h3>待核对通知</h3><p>请核实渠道账单和原订单。标记「已核对」只移除待办，不会发起或登记退款，也不会调整服务点和会员期。</p>'+
    reviews.map((r,i)=>'<div class="ad-review"><div><b>'+html(titles[r.channel])+' · '+(r.kind==='refund'?'退款通知':'交易待核对')+'</b> <small>'+datestr(r.created)+'</small>'+
     '<p>'+(r.orderId?'订单号 '+html(r.orderId):'未匹配到订单，请查渠道账单')+'</p></div>'+
     '<strong>'+(Number.isSafeInteger(r.amountCents)?(r.kind==='refund'?'退款金额 ':'通知金额 ')+money(r.amountCents):'金额待核对')+'</strong>'+
     '<div class="ad-tools">'+(r.orderId?'<button type="button" class="by-btn" data-find-order="'+html(r.orderId)+'">查订单</button>':'')+
     '<button type="button" class="by-btn" data-resolve="'+i+'">已核对</button></div></div>').join('')+'</section>':'')+
   '<details><summary>如何测试收款和处理退款</summary><p>使用独立测试中台和测试账号，Apple 与华为需在各自沙盒中测试。微信和支付宝不使用商店沙盒，真实付款演练须另行授权。</p>'+
   '<p>测试支付、取消、重复通知和退款。刷新此页核对通知时间，再到「订单与开票」核对金额、交易号和支付状态。已扣款但待核验时只查原单，请勿重复付款。</p>'+
   '<p>退款先在原渠道办理。确认全额到账并核对开票记录后，在订单详情登记服务点退款，或进入「入网售后」登记入网退款。部分退款请联系财务核对。</p></details></div>';
 }
 async function copyUrl(b){
  const code=b.closest('.ad-gate').querySelector('code');
  try{
   await navigator.clipboard.writeText(code.textContent);
   if(live())toast('已复制'+titles[b.dataset.copyUrl]+'通知地址');
  }catch{
   if(!live()||!code.isConnected)return;
   window.getSelection()?.selectAllChildren(code);
   toast('无法自动复制，请手动复制选中的通知地址。',true);
  }
 }
 async function inspect(id){
  try{
   const data=await api('/admission',{action:'inspect',id},true);
   if(!live())return;
   modal('admission','核对'+(data.identityType==='personal'?'身份证':'营业执照'),'<div class="by-admit"><b>'+html(data.legalName)+'</b><p>公开名称 · '+html(data.name)+'</p><img alt="待核对证件" class="ad-proof"><p>核对主体与证件，勿保存或转发。处理后系统删除本次审核材料。</p>'+field('reason','退回原因（请勿填写证件号码）','','maxlength="100"')+'<div class="by-actions"><button class="by-btn" data-review="no">退回补充</button><button class="by-btn main" data-review="yes">审核通过</button></div></div>');
   dlg.querySelector('.ad-proof').src=data.image;
   for(const b of dlg.querySelectorAll('[data-review]'))b.onclick=()=>send({action:'decide',id,approve:b.dataset.review==='yes',reason:dlg.querySelector('[name=reason]').value},true);
  }catch(e){if(live())error(e)}
 }
 function draw(){
  panel.innerHTML='<div class="ad-head"><h2>'+(tab==='channels'?'收款渠道':'协作网络')+'</h2>'+(state.sandbox?badge('隔离测试环境','wait'):'')+badge(({free:'免费开通',invite:'仅限邀请',paid:'按方案收费'})[state.mode],'done')+'</div>'+
   (tab==='channels'?channels():'<p>已有成员保持原有权限。自助模式下，新成员先审核再开通，原号恢复不收费。独立工作台始终可用。</p>')+
   '<div data-pane="review"><h3>身份审核 · '+state.pending.length+'</h3>'+ (state.pending.length?table(['公开名称','类型','提交时间','操作'],state.pending.map(r=>[html(r.name),r.kind==='personal'?'个人':'企业 / 组织',datestr(r.created),'<button class="by-btn" data-inspect="'+r.id+'">查看材料</button>'])):'<p>没有待审申请</p>')+'</div>'+
   '<form id="ad-settings" data-pane="plans"><h3>开通方式</h3><div class="ad-options">'+[['invite','仅限邀请'],['free','免费开通'],['paid','按方案收费']].map(([mode,text])=>'<label class="ad-check"><input type="radio" name="mode" value="'+mode+'" '+(state.mode===mode?'checked':'')+'>'+text+'</label>').join('')+'</div>'+
   '<label class="ad-check"><input type="checkbox" name="publishOffers" '+(state.publishOffers?'checked':'')+'>仅限邀请时也在公开体验页展示网页方案</label><p>核价不会开通自助入网或支付。按方案收费时自动公开网页价，免费开通时不展示价格。 <a href="https://biin.work/ledger/experience/" rel="noopener noreferrer" target="_blank">查看公开体验 ↗</a></p>'+
   '<details '+(state.mode==='paid'||state.publishOffers?'open':'')+'><summary>方案与折扣 · '+state.plans.length+' 项</summary><p>可以同时提供多个周期。实付 90% 即九折，100% 为原价。网页按折后价收费。启用服务计费后，移动端在折后价上增加 20% 并计入渠道佣金。请核对「服务与计费 → 服务定价」的佣金。商店实价须与对应商品一致，不会自动修改。未绑定商品或未填写实价时，该商店的加价方案不可用。一次购买，到期不自动扣费。</p><div id="ad-plans">'+state.plans.map(plan).join('')+'</div><button type="button" class="by-btn" id="ad-add">＋ 添加方案</button></details>'+
   '<h3>资料识别与支持</h3><label class="ad-check"><input type="checkbox" name="ocr" '+(state.ocr?'checked':'')+'>允许用户单独同意后，用中台豆包提取证件名称</label><p>每天最多 100 次，每份工作台身份最多 3 次。请先配置豆包并核准资料处理范围。</p><div class="ad-contact">'+field('email','反馈邮箱',state.support.email,'type="email" required')+field('feishu','飞书联系链接（选填）',state.support.feishu,'type="url"')+'</div><button class="by-btn main">保存开通设置</button></form>';
  for(const item of panel.querySelectorAll('[data-pane]'))item.hidden=item.dataset.pane!==tab;
  const review=byId('by-body').querySelector('[data-section=review]');
  review.textContent='入网审核'+(state.pending.length?' · '+state.pending.length:'');
  for(const b of panel.querySelectorAll('[data-gate]'))b.onclick=()=>merchant(b.dataset.gate);
  for(const b of panel.querySelectorAll('[data-copy-url]'))b.onclick=()=>copyUrl(b);
  for(const b of panel.querySelectorAll('[data-find-order]'))b.onclick=()=>{
   if(busy||!live())return;
   section='orders';void center(byId('by-body'),b.dataset.findOrder);
   byId('by-body').querySelector('[data-section=orders]').focus();
  };
  for(const b of panel.querySelectorAll('[data-resolve]'))b.onclick=()=>{
   if(busy||!live())return;
   const r=state.paymentReviews[b.dataset.resolve];
   if(confirm('确认已核对'+titles[r.channel]+'的渠道账单和订单？标记后移除此条待办，不会退款或调整权益。'))
    void send({action:'resolveNotification',id:r.id,confirmed:true});
  };
  for(const b of panel.querySelectorAll('[data-inspect]'))b.onclick=()=>inspect(b.dataset.inspect);
  const f=panel.querySelector('form'),plans=byId('ad-plans');
  f.oninput=()=>{f.dataset.dirty=''};
  f.addEventListener('click',e=>{if(e.target.closest('#ad-add,[data-remove]'))f.dataset.dirty=''});
  const boxes=()=>[...plans.querySelectorAll('fieldset')];
  function prices(){
   for(const box of boxes()){
    const val=k=>box.querySelector('[name="'+k+'"]').value;
    box.querySelector('output').textContent=money(Math.round(Math.round(Number(val('price'))*100)*Number(val('discount'))/100));
   }
  }
  prices();plans.oninput=prices;
  plans.onclick=e=>{if(e.target.matches('[data-remove]'))e.target.closest('fieldset').remove()};
  byId('ad-add').onclick=()=>{if(boxes().length<12){plans.insertAdjacentHTML('beforeend',plan({id:'p'+Date.now(),title:'半年',months:6,priceCents:10800,discount:100}));prices()}};
  f.onsubmit=e=>{
   e.preventDefault();
   const mode=f.elements.mode.value;
   if(mode!==state.mode&&!confirm(mode==='invite'?'关闭新申请？未结订单仍可继续核对。':'启用自助开通后，普通邀请将停用，原号恢复不受影响。确认保存？'))return;
   void send({action:'settings',revision:state.revision,mode,publishOffers:f.elements.publishOffers.checked,ocr:f.elements.ocr.checked,support:{email:f.elements.email.value,feishu:f.elements.feishu.value},plans:boxes().map(box=>{
    const val=k=>box.querySelector('[name="'+k+'"]').value.trim();
    return {id:box.dataset.plan,title:val('title'),months:Number(val('months')),priceCents:Math.round(Number(val('price'))*100),discount:Number(val('discount')),apple:val('apple'),huawei:val('huawei'),appleCents:Math.round(Number(val('appleCents'))*100),huaweiCents:Math.round(Number(val('huaweiCents'))*100)};
   })});
  };
 }
 try{state=await api('/admission',{action:'status'},true);if(live())draw()}catch(e){if(live())panel.textContent=e.message}
}

// Same owner-only admission API, separate views for service billing and collaboration settlements.
async function billingSettings(el,tab,orderId=''){
 if(!isOwner())return;
 el.innerHTML='<section class="by-block by-billing"><p role="status">正在核对服务账单…</p></section>';
 const panel=el.firstChild,who=admin;
 const live=()=>panel.isConnected&&who===admin&&isOwner();
 const title={apple:'Apple 内购',huawei:'华为应用内支付',wechat:'微信支付',alipay:'支付宝'};
 const channels={wechat:'https://pay.wechatpay.cn/',alipay:'https://channelinvoice.alipay.com/'};
 const statuses={ordered:'待核验',paid:'已支付',refunded:'已退款',closed:'已关闭'};
 const invoiceStates={none:'未申请',requested:'待开票',returned:'已退回',issued:'已开票',store:'平台开票'};
 const titles=title,rows=statuses;
 let current,query={filter:orderId,invoiceOnly:false,page:0};
 const points=n=>n.toLocaleString('zh-CN')+' 点';
 const field=(name,label,value='',attrs='')=>'<label>'+label+'<input name="'+name+'" value="'+html(value)+'" '+attrs+'></label>';
 const button=(key,value,text,primary=false)=>'<button type="button" class="by-btn'+(primary?' main':'')+'" data-'+key+'="'+html(value)+'">'+text+'</button>';
 const type=o=>o.kind==='credits'?'服务点充值':'协作入网';
 async function send(body,success=''){
  if(!live()||busy)return;
  busy=true;
  panel.setAttribute('aria-busy','true');
  try{
   const result=await api('/admission',body,true);
   if(!live())return;
   if(body.action==='invoiceDetail')return result;
   if(body.action==='cancelOrder'){
    if(result?.paid!==true&&result?.closed!==true)throw Error('渠道尚未确认关闭，订单仍待核验。请稍后核对原交易。');
    success=result.paid?'已核实付款，订单未取消。':'订单已取消，原记录已保留。';
    dlg.close();
    // Keep the operator's exact search and page, including when payment won the race.
    try{current=await api('/admission',{action:'billing',...query},true)}
    catch{throw Error(success+'订单列表未更新，请重新查询。')}
    if(!live())return;
   }else{
    if(body.action==='billing')query={filter:body.filter,invoiceOnly:body.invoiceOnly,page:body.page};
    else{query={filter:'',invoiceOnly:false,page:0};dlg.close()}
    current=result;
   }
   draw();
   if(success)toast(success);
  }catch(e){
   if(!live())return;
   if(!current)panel.textContent='账单暂不可用。'+e.message;
   else error(e);
  }finally{busy=false;panel.removeAttribute('aria-busy')}
 }
 function get(q){return send({action:'billing',...q})}
 function draw(){
  const on=current.settings.enabled;
  panel.innerHTML='<div class="bb-view"></div>';
  const view=panel.querySelector('.bb-view');
  if(tab==='orders'){
   const review=byId('by-body').querySelector('[data-section=review]');
   review.textContent='入网审核'+(current.reviews?' · '+current.reviews:'');
   orders(view);
  }
  else{
   tariff(view);
   view.querySelector('h2').insertAdjacentHTML('beforeend',' '+badge(on?'按量计费已启用':'按量计费已暂停',on?'done':'wait'));
  }
 }
 function orders(view){
  view.innerHTML='<h2>入网费与服务点充值</h2><form class="bb-search"><input aria-label="订单查询" name="term" placeholder="完整订单号、渠道交易号或柏应号" maxlength="256" value="'+html(query.filter)+'">'+
   checkbox('pending','只看待开票'+(current.invoices?' · '+current.invoices:''),query.invoiceOnly)+'<button class="by-btn main">查询订单</button>'+button('clear','','清除')+'</form>'+
   table(['订单号 / 时间','工作室','项目','支付渠道','金额','支付状态','发票','操作'],current.orders.map(r=>[
    pair(r.id,datestr(r.created)),pair(r.name||'待接入',r.code),pair(type(r),r.kind==='credits'?points(r.points):r.title),
    html(title[r.channel]),'<b class="bb-money">'+money(r.amountCents)+'</b>',badge(statuses[r.status],r.status==='paid'?'done':'quiet'),
    r.status==='paid'?badge(invoiceStates[r.invoice.status],r.invoice.status==='requested'?'wait':'quiet'):'—',
    button('bill',r.id,r.invoice.status==='requested'?'办理开票':'详情',r.invoice.status==='requested')
   ]))+'<div class="by-pages"><small>第 '+(query.page+1)+' 页 · 入网费与服务点充值，交易以原渠道记录为准。</small>'+
   (query.page?button('page',query.page-1,'上一页'):'')+(current.hasMore?button('page',query.page+1,'下一页'):'')+'</div>';
  const form=view.querySelector('form');
  form.onsubmit=e=>{e.preventDefault();void get({filter:form.elements.term.value.trim(),invoiceOnly:form.elements.pending.checked,page:0})};
  form.querySelector('[data-clear]').onclick=()=>get({filter:'',invoiceOnly:false,page:0});
  for(const b of view.querySelectorAll('[data-page]'))b.onclick=()=>get({...query,page:Number(b.dataset.page)});
  for(const b of view.querySelectorAll('[data-bill]'))b.onclick=()=>detail(current.orders.find(r=>r.id===b.dataset.bill));
 }
 async function detail(o){
  if(busy||!o||!live())return;
  const fields=[['工作室',o.name||'待接入'],['柏应号',o.code||'—'],['订单号',o.id],['下单时间',datestr(o.created)],
   ['交易渠道',title[o.channel]],['渠道交易号',o.transaction||(o.status==='ordered'?'待核验':'—')],['金额',money(o.amountCents)],['支付状态',statuses[o.status]]];
  const invoice=o.invoice,requested=o.status==='paid'&&invoice.status==='requested'&&Object.hasOwn(channels,o.channel);
  // Illustrative split of an inclusive price, in fen. Never sent to a payment or invoicing service.
  let invoiceInfo='';
  if(o.status==='paid'&&Object.hasOwn(channels,o.channel)){
   if(o.kind==='membership'){
    const tax=Math.round(o.amountCents*6/106);
    invoiceInfo='<div class="bb-vat"><strong>含税价试算 · 如适用一般计税 6%</strong><div><span>不含税金额 '+money(o.amountCents-tax)+'</span><span>税额 '+money(tax)+'</span></div>'+
     '<small>仅供核对，开票不另收费用。请按实际业务确认适用税率。</small></div>';
   }else if(requested){
    invoiceInfo='<div class="bb-prepay">服务点充值涉及预收款。请先核对开票时点和适用税目，开票不另收费用。</div>';
   }
  }
  if(requested){
   const info=await send({action:'invoiceDetail',id:o.id});
   if(!info||!live())return;
   fields.push(['发票抬头',info.title],['纳税人识别号',info.taxId||'个人'],['收票邮箱',info.email]);
  }else if(o.status==='paid'){
   fields.push(['开票状态',invoiceStates[invoice.status]]);
   if(invoice.number)fields.push(['发票号码',invoice.number]);
   if(invoice.note)fields.push(['说明',invoice.note]);
  }
  const refund=o.kind==='credits'&&o.status==='paid'&&!['requested','issued'].includes(invoice.status);
  const cancellable=o.status==='ordered'&&Object.hasOwn(channels,o.channel);
  modal('billing',requested?'办理开票':type(o)+' · 订单详情','<div class="bb-detail"><dl>'+
   fields.map(([label,value])=>'<dt>'+label+'</dt><dd>'+html(value)+'</dd>').join('')+'</dl>'+
   invoiceInfo+(requested?'<a class="by-btn" target="_blank" rel="noopener noreferrer" href="'+channels[o.channel]+'">前往'+title[o.channel]+'商户平台 ↗</a>'+
    '<p>先核对原交易，按渠道要求完成开票和交付。这里仅登记结果，不会自动开票。</p>'+
    '<form>'+field('number','发票号码','','maxlength="40"')+field('note','说明或退回原因（用户可见）','','maxlength="100"')+
    '<button class="by-btn main">登记已开票</button><button class="by-btn" type="button" data-return>退回补充</button></form>':'')+
   (refund?'<details><summary>登记全额退款</summary><p>只登记已完成的渠道退款，并收回 '+points(o.points)+'。不会向用户转账。余额不足时请联系财务。</p>'+
    '<form>'+field('transaction','输入原渠道交易号核对','','required maxlength="256" autocomplete="off"')+'<button class="by-btn danger">登记已全额退款</button></form></details>':'')+
   (cancellable?'<div class="bb-close-order"><small>仅关闭渠道确认未付的订单，保留记录。已付款的订单不会退款。</small>'+
    '<button type="button" class="by-btn danger" data-cancel-order>取消订单</button></div>':'')+
   (o.kind==='membership'&&o.status==='paid'?'<button type="button" class="by-btn" data-care>入网售后</button>':'')+'</div>');
  const cancel=dlg.querySelector('[data-cancel-order]');
  if(cancel)cancel.onclick=async()=>{
   if(busy||!live()||!confirm('取消这笔'+type(o)+'订单？\n'+(o.name||'待接入')+' · '+title[o.channel]+' · '+money(o.amountCents)+'\n订单号 '+o.id+
    '\n\n仅关闭渠道确认未付的订单，保留记录。已付款会按原订单处理，不会退款。'))return;
   dlg.querySelector('.by-error').textContent='';
   cancel.disabled=true;cancel.textContent='核对中…';
   try{await send({action:'cancelOrder',orderId:o.id,confirmed:true})}
   finally{cancel.disabled=false;cancel.textContent='取消订单'}
  };
  const care=dlg.querySelector('[data-care]');
  if(care)care.onclick=()=>lookup(o.id);
  const form=dlg.querySelector('form');
  if(requested){
   const finish=issued=>{
    const number=form.elements.number.value.trim(),note=form.elements.note.value.trim();
    if(issued?!number:!note)return error(Error(issued?'请填入原渠道已开具的发票号码。':'请填写退回原因。'));
    if(!confirm(issued?'确认发票已经开具并交付？':'确认退回工作室补充资料？'))return;
    void send({action:'invoiceResult',id:o.id,number:issued?number:'',issued,note,confirmed:true},issued?'已登记开票结果':'已退回补充');
   };
   form.onsubmit=e=>{e.preventDefault();finish(true)};
   form.querySelector('[data-return]').onclick=()=>finish(false);
  }
  if(refund)form.onsubmit=e=>{
   e.preventDefault();
   const transaction=form.elements.transaction.value.trim();
   if(transaction!==o.transaction)return error(Error('与原渠道交易号不一致。'));
   if(confirm('请确认原渠道已经全额退款。登记后将收回对应服务点。'))
    void send({action:'billingRefund',id:o.id,transaction,confirmed:true},'已登记全额退款');
  };
 }
 async function lookup(id){
  try{
   const r=await api('/admission',{action:'lookup',id},true);
   if(!live())return;
   const care=r.until&&r.status==='paid';
   modal('admission','核对入网订单','<div class="by-admit"><b>'+html(r.name)+'　'+html(r.code)+'</b><p>'+html(titles[r.channel])+' · '+money(r.amountCents)+' · '+html(rows[r.status])+'</p><small>订单号　'+html(r.id)+'</small><small>渠道交易号　'+html(r.transaction||'待支付平台核对')+'</small>'+
    (r.until?'<p>服务期至 '+datestr(r.until)+'</p>':'')+(care?'<details><summary>延长服务期或登记已完成的全额退款</summary><p>仅用于售后。补偿月份不会扣款。退款须先在支付渠道完成，登记后停止新业务，已有项目仍可履约。</p>'+
    field('months','补偿月数','1','type="number" min="1" max="12"')+'<button class="by-btn" data-service="extend">免费延长</button>'+
    field('txn','全额退款完成后，填入原渠道交易号')+'<button class="by-btn danger" data-service="refunded">登记已全额退款</button></details>':'')+'</div>');
   for(const b of dlg.querySelectorAll('[data-service]'))b.onclick=()=>{
    const kind=b.dataset.service,months=Number(dlg.querySelector('[name=months]').value);
    if(!confirm(kind==='extend'?'确认免费延长 '+months+' 个月？':'已在支付平台核实全额退款成功？本操作只登记并停止新业务，不能发起退款。'))return;
    void aftercare({action:'aftercare',id:r.id,until:r.until,kind,confirm:true,months,transaction:dlg.querySelector('[name=txn]').value});
   };
  }catch(e){if(live())error(e)}
 }
 async function aftercare(body){
  if(busy||!live())return;
  busy=true;
  try{
   await api('/admission',body,true);
   if(!live())return;
   dlg.close();toast('入网售后已更新');
  }catch(e){if(live())error(e);return}finally{busy=false}
  await get(query);
 }
 function tariff(view){
  const settings=current.settings;
  const places={android:'安卓',ios:'Apple',harmony:'华为'};
  const stores={apple:'Apple',huawei:'华为'};
  const scaled=(v,scale)=>v==null?'':v/scale;
  const input=(name,label,v,attrs)=>field(name,label,v,'type="number" inputmode="decimal" '+attrs);
  const costs=['search','fuzzy','verify','identity','risk'];
  const plan=p=>'<fieldset data-pack="'+html(p.id)+'"><div class="bb-plan">'+
   field('title','套餐名称',p.title,'required maxlength="20"')+
   input('points','服务点',p.points,'required min="100" max="1000000" step="100"')+
   '<output></output>'+button('remove','','移除')+'</div><div class="bb-grid">'+
   Object.entries(stores).map(([id,name])=>field(id,name+' 商品 ID',p[id],'maxlength="128"')+
    input(id+'Cents',name+' 商店实价（元）',p[id+'Cents']?p[id+'Cents']/100:'','min=".01" step=".01"')).join('')+'</div></fieldset>';
  view.innerHTML='<form id="by-tariff"><section><h2>服务用量定价</h2><p>网页充值 1 元兑换 100 点，服务点不过期。调价后，工作室主账号须重新确认单价。</p>'+
   '<div class="bb-doubao"><div class="bb-choice">'+checkbox('doubaoPaid','豆包按次扣点',settings.doubaoPaid===true)+'<span role="status"></span></div>'+
   '<p>默认免费，已获授权的工作室可直接使用，仍受每日额度限制。</p>'+
   '<div class="bb-paid-fields">'+input('doubao','每次成功调用扣点',settings.doubao,'required min="1" max="1000000" step="1"')+
   '<small>任务可能多次调用，工作室主账号确认单价后才会扣点。</small></div></div>'+
   '<h3>企查查</h3><p>填写实际套餐的人民币单价，留空暂停该项。按成本加 20% 后向上取整到 1 点。风险排查和报告共用查询结果。</p>'+
   '<div class="bb-costs">'+costs.map(k=>'<div>'+input(k,sceneNames[k]+'（元/'+(k==='fuzzy'?'页':'次')+'）',scaled(settings.costs[k],10000),'step=".0001" min=".0001" max="1000"')+'<output></output></div>').join('')+'</div>'+
   '</section>'+
   '<section><h2>移动端佣金与加价</h2><p>同时影响充值和入网。移动价 = 网页价 × 1.2 ÷（1 − 佣金率），向上取整到分。根据实际渠道协议填写，留空关闭该端，0 表示无佣金。只显示参考下限，不会更改商店商品。</p>'+
   '<div class="bb-grid">'+Object.entries(places).map(([id,name])=>input(id,name+' 佣金（%）',scaled(settings.fees[id],100),'min="0" max="60" step=".01"')).join('')+'</div></section>'+
   '<section><div class="by-sub"><h2>充值方案</h2>'+button('add','','＋ 添加方案')+'</div>'+
   '<p>每次充值按订单单独核验。Apple 和华为请绑定对应消耗型商品，实价需达到下限并与商店一致，未提供的商品不会展示。</p>'+
   '<div id="bb-packs">'+settings.plans.map(plan).join('')+'</div></section>'+
   '<div class="bb-save">'+checkbox('enabled','启用按量扣点和充值',settings.enabled)+'<button class="by-btn main">保存服务定价</button></div></form>';
  const form=byId('by-tariff'),list=byId('bb-packs');
  const value=(name,box=form)=>box.querySelector('[name="'+name+'"]').value.trim();
  const price=(name,scale,box)=>value(name,box)===''?null:Math.round(Number(value(name,box))*scale);
  const fees=()=>Object.fromEntries(Object.keys(places).map(k=>[k,price(k,100)]));
  const plans=()=>[...list.querySelectorAll('[data-pack]')];
  function preview(){
   const paid=form.elements.doubaoPaid.checked;
   form.querySelector('.bb-paid-fields').hidden=!paid;
   form.elements.doubao.disabled=!paid;
   form.querySelector('.bb-choice [role=status]').textContent=!paid?'免费':form.elements.enabled.checked?'按次收费':'计费暂停';
   for(const k of costs){
    const field=form.elements[k],cost=price(k,10000);
    field.parentNode.nextElementSibling.textContent=cost==null?'暂未定价':points(Math.ceil(cost*12/1000))+' / '+(k==='fuzzy'?'页':'次');
   }
   for(const box of plans()){
    const amount=Number(value('points',box));
    box.querySelector('output').textContent=['网页 '+money(amount),...Object.entries(fees()).map(([k,v])=>
     places[k]+(v==null?' 未开通':' ≥ '+money(Math.ceil(amount*12000/(10000-v)))))].join('　');
   }
  }
  function dirty(){form.dataset.dirty='';preview()}
  form.oninput=dirty;
  form.querySelector('[data-add]').onclick=()=>{
   if(plans().length>=12)return toast('最多可保存 12 个方案。',true);
   list.insertAdjacentHTML('beforeend',plan({id:'p'+crypto.randomUUID().slice(0,16),title:'服务点充值',points:1000}));
   dirty();list.lastElementChild.querySelector('input').focus();
  };
  list.onclick=e=>{
   if(!e.target.matches('[data-remove]'))return;
   if(plans().length===1)return toast('至少保留一个方案。',true);
   e.target.closest('[data-pack]').remove();dirty();
  };
  form.onsubmit=e=>{
   e.preventDefault();
   const doubaoPaid=form.elements.doubaoPaid.checked;
   const hasPaid=doubaoPaid||costs.some(k=>price(k,10000)!=null);
   const enabled=form.elements.enabled.checked&&hasPaid;
   const doubao=doubaoPaid?Number(value('doubao')):settings.doubao;
   const notice=!doubaoPaid?'豆包免费。':enabled?'豆包每次成功调用扣 '+points(doubao)+'。':'豆包收费已选，计费暂停期间普通工作室无法调用。';
   const effect=enabled?'保存后收费项目需主账号确认单价。':!hasPaid?'没有收费项目，将暂停计费和充值。':'暂停计费和充值，保留已付款订单。';
   if(!confirm(notice+effect+'确认保存定价并更新移动端报价？'))return;
   void send({action:'billingSettings',revision:settings.revision,enabled,doubaoPaid,
    costs:Object.fromEntries(costs.map(k=>[k,price(k,10000)])),doubao,fees:fees(),
    plans:plans().map(box=>({id:box.dataset.pack,title:value('title',box),points:Number(value('points',box)),
      apple:value('apple',box),appleCents:price('appleCents',100,box)||0,huawei:value('huawei',box),huaweiCents:price('huaweiCents',100,box)||0}))
   },'服务定价已保存');
  };
  preview();
 }
 await get(query);
}

// Hub contract library. Document data lives only in this view and on the hub.
async function templatePanel({root,request,html,notify,isOwner}){
 if(!isOwner){root.innerHTML='<p class="by-blank">请由主管理员管理合同模板。</p>';return}
 const q=selector=>root.querySelector(selector);
 const button=(text,action,kind='')=>'<button type="button" class="by-btn '+kind+'" data-tpl="'+action+'">'+text+'</button>';
 const label=role=>role==='通用'?role:'我方'+role;
 const fileIcon='<svg width="24" height="24" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.65" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2h8l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm7 0v6h6M8 12h7M8 16h5"/></svg>';
 const party={name:'单位名称',taxId:'税号',address:'注册地址',phone:'开票电话',bank:'开户银行',bankAccount:'银行账号',representative:'签约代表',mailAddress:'邮寄地址',contactName:'收件人',contactPhone:'联系手机',email:'邮箱',postcode:'邮编'};
 const bindings=[['','手工填写'],...['partyA','partyB'].flatMap(p=>Object.entries(party).map(([k,v])=>[p+'.'+k,(p==='partyA'?'甲方':'乙方')+' · '+v])),['project.name','项目名称'],['contract.name','合同名称'],['contract.bodyNumber','合同正文编号'],['contract.signDate','签约日期'],
  ...Object.entries({gross:'含税总价',net:'不含税总价',grossUpper:'含税大写',netUpper:'不含税大写',taxRate:'税率（含 %）',depositRate:'首款比例（含 %）',deposit:'首款金额',depositUpper:'首款大写',balanceRate:'尾款比例（含 %）',balance:'尾款金额',balanceUpper:'尾款大写'}).map(([k,v])=>['finance.'+k,v])];
 const busy=on=>{root.inert=on;root.setAttribute('aria-busy',String(on))};
 let items=[],role='',query='',draft,mark,working=false,dirty=false;
 root.innerHTML='<section class="by-block tpl-library"><div class="tpl-heading"><div><h2>共享模板库 <span data-count></span></h2><p>已接入的工作室可在「合同 → 模板库」同步。每次只新增版本，保留本地模板和历史合同。</p></div>'+
  button('＋ 上传模板','upload','main')+'</div><div class="tpl-search"><div>'+['','甲方','乙方','通用'].map(r=>'<button type="button" data-role="'+r+'" aria-pressed="'+(!r)+'">'+(r?label(r):'全部')+'</button>').join('')+'</div><input type="search" placeholder="搜索模板名称" aria-label="搜索模板名称"></div><div class="tpl-list" aria-live="polite"><p role="status">正在加载模板…</p></div></section>'+
  '<input type="file" hidden accept=".docx" aria-label="选择 Word 模板"><dialog class="tpl-editor" aria-labelledby="tpl-title"></dialog>';
 const dialog=q('.tpl-editor'),file=q('input[type="file"]');
 function display(){
  const list=items.filter(item=>(!role||role===item.role)&&item.name.toLocaleLowerCase().includes(query));
  q('[data-count]').textContent=items.filter(i=>i.enabled).length+' 份已发布';
  q('.tpl-list').innerHTML=list.length?list.map(item=>'<article data-id="'+html(item.id)+'"><span class="tpl-file">'+fileIcon+'</span><div class="tpl-identity"><h3>'+html(item.name)+'</h3><small>'+label(item.role)+' · v'+item.revision+' · '+html(datestr(item.updated))+'</small></div>'+
   '<div class="tpl-fieldcount"><strong>'+item.fieldCount+'</strong> 个待填项<small>'+item.boundCount+' 项可自动带入</small></div>'+
   '<span class="tpl-state'+(item.enabled?'':' off')+'">'+(item.enabled?'已发布':'已停用')+'</span><div class="tpl-actions">'+button('查看与编辑','edit')+button(item.enabled?'停用':'重新发布','toggle','tpl-link')+'</div></article>').join(''):
   '<div class="by-blank">'+(items.length?'没有符合条件的模板。':'上传一份 .docx 文件，选择我方角色并核对待填项后发布。')+'</div>';
 }
 function diagnostic(text){
  if(dialog.open)q('.tpl-warning').textContent=text;
  else notify(text,true);
 }
 async function run(task){
  if(working)return;
  working=true;busy(true);if(dialog.open)dialog.inert=true;
  try{await task()}catch(e){diagnostic(e.message)}
  finally{working=false;busy(false);dialog.inert=false}
 }
 function preview(){
  const spans=new Map();
  draft.fields.forEach((f,i)=>{
   const key=f.part+':'+f.paragraph;
   if(!spans.has(key))spans.set(key,[]);
   spans.get(key).push({...f,i});
  });
  q('.tpl-preview').innerHTML=draft.info.paragraphs.map((p,n)=>{
   if(!p.text.trim()&&!spans.has(p.part+':'+p.index))return '';
   let position=0,out='';
   for(const f of (spans.get(p.part+':'+p.index)||[]).sort((a,b)=>a.start-b.start)){
    out+=html(p.text.slice(position,f.start))+'<mark data-mark="'+f.i+'" title="'+html(f.label)+'">'+html(f.original)+'</mark>';position=f.start+f.original.length;
   }
   return '<p data-para="'+n+'">'+out+html(p.text.slice(position))+'</p>';
  }).join('');
 }
 function fields(){
  mark=null;q('[data-tpl="add"]').disabled=true;
  q('[data-field-count]').textContent=draft.fields.length;
  q('.tpl-fields').innerHTML=draft.fields.length?draft.fields.map((f,i)=>'<div data-field="'+i+'"><div><button type="button" class="tpl-locate" data-tpl="locate" title="定位原文">'+(i+1)+'  ·  '+html(f.original.slice(0,48))+'</button>'+
    button('移除','remove','tpl-link')+'</div><input aria-label="第 '+(i+1)+' 项名称" maxlength="80" data-prop="label" value="'+html(f.label)+'" placeholder="填写字段名称"><select aria-label="第 '+(i+1)+' 项来源" data-prop="binding">'+
    bindings.map(([key,title])=>'<option value="'+key+'"'+(f.binding===key?' selected':'')+'>'+title+'</option>').join('')+'</select></div>').join(''):
   '<p>尚未设置待填项。选中原文中的占位文字，点击「设为待填项」。</p>';
  preview();
 }
 function focusField(index,source){
  for(const el of dialog.querySelectorAll('.tpl-current'))el.classList.remove('tpl-current');
  const row=q('[data-field="'+index+'"]'),anchor=q('[data-mark="'+index+'"]');
  row?.classList.add('tpl-current');anchor?.classList.add('tpl-current');
  (source?anchor:row)?.scrollIntoView({block:'center'});
 }
 function edit(){
  dialog.innerHTML='<div class="tpl-heading"><div><h2 id="tpl-title">'+(draft.id?'编辑合同模板':'发布合同模板')+'</h2><p>核对原文与待填项。发布前请移除真实签章、账号及客户信息。</p></div>'+button('关闭','close')+'</div>'+
   '<div class="tpl-meta"><label>模板名称<input required maxlength="80" value="'+html(draft.name)+'" data-name></label><label>适用角色<select data-side>'+['甲方','乙方','通用'].map(r=>'<option value="'+r+'"'+(r===draft.role?' selected':'')+'>'+label(r)+'</option>').join('')+'</select></label>'+button('替换 Word','replace')+'</div>'+
   '<div class="tpl-body"><div><div class="tpl-heading"><strong>原文定位</strong>'+button('设为待填项','add')+'</div><p>拖选单段文字新增字段，点击高亮查看填写来源。</p><div class="tpl-preview" tabindex="0"></div></div>'+
   '<div><div class="tpl-heading"><strong>待填项 · <span data-field-count></span></strong></div><p>设置显示名称和来源。金额比例自带百分号。</p><div class="tpl-fields"></div></div></div>'+
   '<div class="tpl-foot"><div><p class="tpl-warning" role="alert"></p><small>'+(draft.enabled?'已接入的工作室可同步此版本。':'保存后仍为停用状态，重新发布后方可同步。')+'</small></div>'+button(!draft.enabled?'保存修改':draft.id?'保存并发布新版':'确认发布','save','main')+'</div>';
  fields();
  if(!dialog.open&&root.isConnected)dialog.showModal();
 }
 function close(){dialog.close();dialog.innerHTML='';draft=null;mark=null;dirty=false}
 function discard(){if(!working&&(!dirty||confirm('放弃本次未保存的修改？')))close()}
 dialog.oncancel=e=>{e.preventDefault();discard()};
 function selection(){
  const s=window.getSelection();
  const p=(s?.anchorNode?.nodeType===1?s.anchorNode:s?.anchorNode?.parentElement)?.closest('[data-para]');
  if(!p||!dialog.contains(p)||!p.contains(s.focusNode)||s.isCollapsed){mark=null;q('[data-tpl="add"]').disabled=true;return}
  const range=s.getRangeAt(0),before=range.cloneRange();before.selectNodeContents(p);before.setEnd(range.startContainer,range.startOffset);
  const para=draft.info.paragraphs[Number(p.dataset.para)],original=range.toString(),start=before.toString().length;
  mark={part:para.part,paragraph:para.index,start,original};q('[data-tpl="add"]').disabled=!original.length;
 }
 dialog.onpointerup=e=>{if(e.target.closest('.tpl-preview'))selection()};
 dialog.onkeyup=e=>{if(e.target.closest('.tpl-preview'))selection()};
 dialog.oninput=e=>{
  dirty=true;
  if(e.target.hasAttribute('data-name'))draft.name=e.target.value;
  if(e.target.hasAttribute('data-side'))draft.role=e.target.value;
  if(e.target.dataset.prop)draft.fields[Number(e.target.closest('[data-field]').dataset.field)][e.target.dataset.prop]=e.target.value;
 };
 q('.tpl-search input').oninput=e=>{query=e.target.value.trim().toLocaleLowerCase();display()};
 file.onchange=()=>{
  const picked=file.files[0];file.value='';if(!picked)return;
  if(!/\.docx$/i.test(picked.name)||picked.size>4194304)return diagnostic('请选择 4 MB 以内的 .docx 模板。');
  void run(async()=>{
   const content=await new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result).split(',')[1]);
    reader.onerror=()=>reject(Error('文件读取失败，请重新选择。'));reader.readAsDataURL(picked);
   });
   const result=await request({action:'inspect',content});
   draft={...(dialog.open?draft:{name:picked.name.slice(0,-5).slice(0,80),role:'甲方',enabled:true}),content,...result};
   dirty=true;edit();
  });
 };
 root.onclick=e=>{
  if(working)return;
  const b=e.target.closest('button'),anchor=e.target.closest('[data-mark]');
  if(anchor&&!window.getSelection()?.toString())return focusField(anchor.dataset.mark,false);
  if(!b)return;
  if(b.hasAttribute('data-role')){
   role=b.dataset.role;
   for(const el of root.querySelectorAll('[data-role]'))el.setAttribute('aria-pressed',String(el===b));
   display();return;
  }
  const action=b.dataset.tpl,item=items.find(t=>t.id===b.closest('article')?.dataset.id);
  if(action==='close')return discard();
  if(action==='upload'||action==='replace'){
   if(action==='upload'||confirm('替换将按新文件重新识别待填项，保存后生效。是否继续？'))file.click();
   return;
  }
  if(action==='locate'||action==='remove'){
   const index=Number(b.closest('[data-field]').dataset.field);
   if(action==='locate')return focusField(index,true);
   draft.fields.splice(index,1);dirty=true;fields();return;
  }
  if(action==='add'&&mark){
   if(draft.fields.length>=200||mark.original.length>4000)return diagnostic('最多 200 个待填项，每项最多 4000 字。');
   if(draft.fields.some(f=>f.part===mark.part&&f.paragraph===mark.paragraph&&f.start<mark.start+mark.original.length&&mark.start<f.start+f.original.length))
    return diagnostic('选区与已有待填项重叠，请重新选择。');
   draft.fields.push({...mark,id:crypto.randomUUID(),binding:'',label:'待填写（'+(draft.fields.length+1)+'）',enabled:true});
   dirty=true;fields();focusField(draft.fields.length-1,false);q('.tpl-warning').textContent='';return;
  }
  if(action==='edit')return void run(async()=>{
   const details=await request({action:'detail',id:item.id,revision:item.revision});
   draft={...item,...details};dirty=false;edit();
  });
  if(action==='toggle'){
   const note=item.enabled?'停用后将不再向工作室提供此模板，已同步的副本保留。':'重新发布后，已接入的工作室可同步此模板。';
   if(confirm('「'+item.name+'」'+note+'是否继续？'))void run(async()=>{
    ({items}=await request({action:'enable',id:item.id,revision:item.revision,enabled:!item.enabled}));
    display();notify(item.enabled?'已停止分发此模板。':'模板已重新发布。');
   });
   return;
  }
  if(action==='save'){
   const {id,revision,enabled,name,role:side,content,fields:values}=draft;
   if(!name.trim()||values.some(f=>!f.label.trim()))return diagnostic('请填写模板名称和每个待填项的名称。');
   if(!values.length&&!confirm('此模板尚无待填项，仍要保存吗？'))return;
   void run(async()=>{
    ({items}=await request({action:'save',id,revision,enabled,name,role:side,content,fields:values}));
    close();display();notify(enabled?'模板已发布，工作室可在合同模板库同步。':'已保存，模板仍处于停用状态。');
   });
  }
 };
 try{({items}=await request({action:'list'}));display()}
 catch(e){q('.tpl-list').innerHTML='<p role="alert">'+html(e.message)+'</p>'}
}
