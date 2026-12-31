const groups={
 ota:{name:'工作台 OTA',hint:'选择构建工具生成的 .bup。安装时会先备份数据并重启工作台服务。'},
 cloud:{name:'云端客户端',hint:'供已有服务器的工作室使用。首次连接时填写工作室服务器的 HTTPS 地址。'},
 local:{name:'纯本地安装包',hint:'工作台和数据留在使用者的电脑上。安装此版本不会自动迁移云端账套。'},
 mobile:{name:'移动端',hint:'上传已签名的安装包，或使用官方应用商店链接。iOS 优先使用 App Store 或 TestFlight。'},
 hub:{name:'柏应管理端',hint:'仅柏应超级管理员可下载桌面管理客户端。更新服务器请点「中台自身升级」。'}
};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const mime=meta=>meta.types.map(ext=>'.'+ext).join(', ');
const byteSize=n=>n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(1)+' MB';
const hubPath='/hub-upgrade/';
const hubLimit=24*1024*1024;
const hubLabels={
 idle:'选择中台升级包',staged:'核对升级信息',queued:'已提交，等待安装',running:'中台正在升级',
 success:'中台升级成功',rolledBack:'已回退到原版本',failed:'升级未完成'
};

async function uploadHub(file,csrf){
 const response=await fetch('/admin'+hubPath+'upload',{
  method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(120000),
  headers:{'Content-Type':'application/octet-stream','X-Baoying-CSRF':csrf},body:file
 });
 const result=await response.json().catch(()=>null);
 if(!response.ok)throw Object.assign(Error(result?.error||'上传失败，请检查文件和网络。'),{status:response.status});
 return result;
}

function hubContent(state){
 if(typeof state?.enabled!=='boolean')throw Error();
 const {enabled,status,currentVersion,version,notes,size,sha256,message}=state;
 const info=message?'<p>'+esc(message)+'</p>':'';
 const current=currentVersion?'<span>当前版本 '+esc(currentVersion)+'</span>':'';
 if(!enabled)return current+'<h3>暂时无法升级</h3>'+info+
  '<details><summary>首次使用，如何启用中台更新程序？</summary>'+
  '<p>请让部署人员在中台服务器上安装独立更新程序，并配置签名公钥。只需配置一次，完成后点「刷新状态」。</p></details>';
 const staged=status==='staged',waiting=status==='queued'||status==='running';
 if(!Object.hasOwn(hubLabels,status)||!current||staged&&(!version||!/^[a-f0-9]{64}$/i.test(sha256)))throw Error();
 const active=status==='idle'?0:staged?1:2;
 const steps=['上传验签','核对确认','查看结果'].map((text,i)=>
  '<li'+(i===active?' aria-current="step"':'')+'>'+(i+1)+' '+text+'</li>').join('');
 const target=version&&version!==currentVersion?'<strong>目标版本 '+esc(version)+'</strong>':'';
 const content='<ol aria-label="升级步骤">'+steps+'</ol><div class="brp-hub-versions">'+current+target+'</div>'+
  '<h3>'+hubLabels[status]+'</h3>'+info;
 if(waiting)return content+'<p>中台重启时可能暂时断开，请稍后点「刷新状态」。如需重新登录，请回到「版本发布 → 中台自身升级」查看结果。</p>';
 if(staged)return content+
  '<b class="brp-verified">✓ 来源签名与文件完整性已验证</b>'+
  '<p class="brp-notes" tabindex="0"><b>更新说明</b>\n'+esc(notes||'此版本未填写更新说明。')+'</p>'+
  '<details><summary>查看升级包校验值'+(size?' · '+byteSize(size):'')+'</summary>SHA-256<code>'+esc(sha256)+'</code></details>'+
  '<p class="brp-impact">中台和协作网络将短时停服。更新程序会在停服后备份，再切换新版本。请提前通知使用者并另存重要数据。重启后可能需要重新登录。</p>'+
  '<label class="brp-check"><input type="checkbox">我已核对版本和备份，可以暂停服务</label>'+
  '<div class="brp-foot"><button type="button" class="brp-main" data-apply disabled>确认升级中台</button>'+
  '<button type="button" data-cancel>移除升级包</button></div>';
 return content+(status==='success'?'<p>请刷新网页以加载新界面。如登录已失效，请重新登录。</p>':
   status!=='idle'?'<p class="brp-impact">重试前，请先核对当前版本、服务状态和上次升级结果。</p>':'')+
  '<label class="brp-hub-picker"><span>'+(status==='idle'?'选择文件':'选择新升级包')+'</span><bdi>未选择文件</bdi>'+
  '<input type="file" aria-label="选择中台升级包" accept=".biinhub" aria-describedby="brp-hub-rule"></label>'+
  '<p id="brp-hub-rule">选择一个已签名的 .biinhub 文件，最大 24 MiB。上传只校验升级包，确认后才会安装。</p>'+
  '<button type="button" class="brp-main" data-upload disabled>上传并校验</button>';
}

// Keep the distribution form and its draft intact while upgrading this server.
// Reopening always reads authoritative state. Never retry a write after a disconnect.
function openHubUpgrade(container,{api,csrf,helpButton,showHelp}){
 const panel=document.createElement('dialog');
 const guide=helpButton&&showHelp?helpButton('hubUpgrade'):'';
 panel.className='brp-hub';
 panel.setAttribute('aria-labelledby','brp-hub-title');
 panel.innerHTML='<div class="brp-hub-head"><h2 id="brp-hub-title">中台自身升级</h2>'+guide+
  '<button type="button" aria-label="关闭升级向导" data-close autofocus>×</button>'+
  '<p>仅更新这台运营中台服务器。工作台 OTA 和桌面管理端仍在原页面发布。</p></div>'+
  '<div data-content></div><p role="alert"></p><div class="brp-foot"><span role="status"></span>'+
  '<button type="button" data-status>刷新状态</button></div>';
 const el=s=>panel.querySelector(s);
 const content=el('[data-content]'),note=el('[role=status]'),error=el('[role=alert]');
 let busy=false;
 const draw=state=>{
  content.innerHTML=hubContent(state);
  panel.scrollTop=0;
  const input=el('input'),apply=el('[data-apply]'),upload=el('[data-upload]');
  if(upload){
   const check=()=>{
    const file=input.files[0];
    el('bdi').textContent=file?.name||'未选择文件';
    error.textContent=!file?'':!file.name.toLowerCase().endsWith('.biinhub')?'请选择中台专用的 .biinhub 文件。':
     !file.size||file.size>hubLimit?'文件为空或超过 24 MiB，请重新选择。':'';
    upload.disabled=!file||!!error.textContent;
    return upload.disabled?null:file;
   };
   input.onchange=check;
   upload.onclick=()=>{const file=check();if(file)run('upload',file)};
  }
  if(apply){
   input.onchange=()=>{apply.disabled=!input.checked};
   apply.onclick=()=>{if(input.checked)run('apply',{sha256:state.sha256})};
   el('[data-cancel]').onclick=()=>run('cancel',{sha256:state.sha256});
  }
 };
 const run=async (action,body)=>{
  if(busy||!panel.open)return;
  busy=true;
  content.inert=true;
  el('[data-status]').disabled=true;
  el('[data-close]').disabled=action!=='status';
  error.textContent='';
  note.textContent={status:'正在获取升级状态…',upload:'正在上传并验签…',apply:'正在提交升级请求…',cancel:'正在移除升级包…'}[action];
  try{
   const state=await (action==='upload'?uploadHub(body,csrf):api(hubPath+action,body,true));
   if(!panel.open||!panel.isConnected)return;
   draw(state);
   const time=new Date(state.updatedAt);
   note.textContent=state.updatedAt&&!Number.isNaN(time.getTime())?'状态更新于 '+time.toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}):'';
  }catch(e){
   if(!panel.open||!panel.isConnected)return;
   content.replaceChildren();
   note.textContent='';
   const reason=e.status===401?'登录已失效，请刷新网页并重新登录。':e.status===404?'请检查中台是否已完成首次部署。':
    e.status&&e.status<500?e.message:'暂时无法核实中台状态。';
   error.textContent=reason+(e.status===401?'':action==='apply'?' 请勿重复提交，稍后刷新状态或重新登录查看结果。':' 请刷新状态后再继续。');
  }finally{
   busy=false;
   content.inert=false;
   el('[data-status]').disabled=el('[data-close]').disabled=false;
   if(panel.open&&panel.isConnected&&action!=='status'){
    const heading=el('h3')||error;
    heading.tabIndex=-1;
    heading.focus({preventScroll:true});
   }
  }
 };
 if(guide)el('[data-help]').onclick=()=>showHelp('hubUpgrade');
 el('[data-status]').onclick=()=>run('status');
 el('[data-close]').onclick=()=>panel.close();
 panel.oncancel=e=>{if(el('[data-close]').disabled)e.preventDefault()};
 panel.onclose=()=>panel.remove();
 container.append(panel);
 panel.showModal();
 run('status');
}

export async function mount(container,services){
 const {api,csrf,toast}=services;
 let group='ota';
 const show=state=>{
  const defs=state.platforms;
  if(!defs)throw Error('请先更新柏应中台，再刷新此页。');
  const chips=Object.entries(groups).map(([id,g])=>'<button type="button" data-filter="'+id+'" aria-pressed="'+(id===group)+'">'+g.name+'</button>').join('');
  const rows=state.items.filter(m=>defs[m.platform]?.group===group);
  const card=m=>{
   const url=m.url&&new URL(m.url);
   const source=url?esc(url.hostname):byteSize(m.size);
   const active=!m.withdrawn;
   const action=active?(url?'<a href="'+esc(m.url)+'" rel="noopener noreferrer" target="_blank">打开链接 ↗</a>':'<a href="/admin/releases/download?id='+encodeURIComponent(m.id)+'" download>下载文件</a>')+'<button type="button" data-withdraw="'+esc(m.id)+'">撤回发布</button>':'<small>已撤回</small>';
   const digest=url&&group==='mobile'?'':'<span>文件 SHA-256</span><code>'+esc(m.sha256)+'</code>';
   return '<article><div><div class="brp-version"><b>'+esc(m.version)+'</b><span>'+esc(defs[m.platform].name)+'</span></div><small>'+esc(new Date(m.at).toLocaleString('zh-CN'))+' · '+source+'</small><details><summary>发布详情</summary><p>'+esc(m.notes)+'</p><code>'+esc(m.url||m.name)+'</code>'+digest+'</details></div><div class="brp-actions">'+action+'</div></article>';
  };
  const options=Object.entries(defs).filter(([,m])=>m.group===group).map(([k,m])=>'<option value="'+k+'">'+esc(m.name)+'</option>').join('');
  const target=group==='hub'?'柏应超级管理员':'已接入的工作室管理员';
  container.innerHTML='<div class="brp"><div class="brp-title"><div><h2>安装包与下载链接</h2><p>每个平台单独管理版本。撤回后柏应停止分发，已安装的版本不受影响。</p></div><div class="brp-foot"><button type="button" data-upgrade aria-haspopup="dialog">中台自身升级</button><button type="button" data-refresh>刷新</button></div></div>'+
   '<details class="brp-key"><summary>核对发布方签名指纹</summary><p>通过可信渠道把完整指纹交给工作室管理员，首次安装前逐位核对。请单独保管网络数据目录内的发布私钥。</p><code>'+esc(state.fingerprint)+'</code></details>'+
   '<div class="brp-filters" role="group" aria-label="发布类型">'+chips+'</div>'+
   '<div class="brp-split"><form class="brp-form"><h3>发布新版本</h3><p>'+groups[group].name+' · 发布到'+target+'</p><div><label>平台<select name="platform">'+options+'</select></label><label>版本号<input name="ver" placeholder="例如 3.5.0" maxlength="17" required></label></div>'+
   '<p>'+groups[group].hint+'</p><label>更新说明<textarea rows="3" name="notes" placeholder="说明改动、适用设备和升级前注意事项" maxlength="850" required></textarea></label>'+
   '<label>安装包<input name="file" type="file"></label><p data-hint></p>'+
   '<label data-link hidden>或使用 HTTPS 下载地址<input type="url" name="address" maxlength="1800" placeholder="https://"></label>'+
   '<label data-sha>文件 SHA-256<input type="text" name="sha" pattern="[a-fA-F0-9]{64}" placeholder="选填，上传时比对构建工具提供的校验值" maxlength="64"></label><p data-note></p>'+
   '<label class="brp-check"><input type="checkbox" name="review" required>已核对用途、版本、签名和分发范围，确认发布给'+target+'</label>'+
   '<div class="brp-foot"><button type="submit">确认发布</button><span role="status"></span></div></form>'+
   '<section class="brp-history"><div class="brp-title"><h3>发布记录 · '+rows.length+'</h3><select aria-label="筛选发布状态" data-history><option value="all">全部状态</option><option value="active">分发中</option><option value="withdrawn">已撤回</option></select></div>'+
   '<div data-rows></div><div class="brp-pages"><button type="button" data-prev>上一页</button><span aria-live="polite"></span><button type="button" data-next>下一页</button></div></section></div></div>';
  const el=s=>container.querySelector(s),form=el('form'),field=k=>form.elements.namedItem(k);
  const linkChange=()=>{
   const external=!!field('address').value.trim(),store=group==='mobile'&&external,harmony=field('platform').value==='harmony';
   field('sha').disabled=el('[data-sha]').hidden=store;field('sha').required=!store&&(external||harmony);
   field('sha').placeholder=field('sha').required?'必填，安装包文件的完整 SHA-256':'选填，上传时比对构建工具提供的校验值';
   el('[data-note]').textContent=harmony?(store?'请填写华为 AppGallery 官方应用详情链接。':'请先用官方工具核对签名与分发资格。HAP 用于授权测试或受管分发，APP 交给发布人员。'):
    store?'请填写公开商店链接，不包含私密凭证。':external?'请使用固定版本、无需口令的 HTTPS 地址。外链文件由使用者在安装前自行核对 SHA-256。':'柏应将计算摘要并对发布记录签名。请先核验操作系统签名与安装包实际内容。'
  };
  const choose=()=>{
   const meta=defs[field('platform').value];el('[data-link]').hidden=field('address').disabled=group==='ota';
   for(const n of ['address','sha','file'])field(n).value='';field('review').checked=false;
   field('file').accept=mime(meta).replaceAll(' ','');field('file').required=group==='ota';
   el('[data-hint]').textContent=mime(meta)+'　·　上限 '+(group==='ota'?'48':'512')+' MB';linkChange()
  };
  const dirty=()=>['ver','notes','address','sha','file'].some(k=>!!field(k).value)||field('review').checked;
  const mayLeave=()=>!dirty()||confirm('这次操作会清空尚未提交的发布草稿，是否继续？');
  let page=0;
  function history(){
   const value=el('[data-history]').value,items=rows.filter(r=>value==='all'||(value==='withdrawn')===!!r.withdrawn);
   const size=4,last=Math.max(0,Math.ceil(items.length/size)-1);
   page=Math.min(Math.max(page,0),last);
   el('[data-rows]').innerHTML=items.slice(page*size,(page+1)*size).map(card).join('')||'<p>暂无符合条件的发布记录。</p>';
   el('.brp-pages').hidden=!last;
   el('.brp-pages span').textContent=(page+1)+' / '+(last+1);
   el('[data-prev]').disabled=page===0;
   el('[data-next]').disabled=page===last;
  }
  el('[data-history]').onchange=()=>{page=0;history()};
  el('[data-prev]').onclick=()=>{page--;history()};
  el('[data-next]').onclick=()=>{page++;history()};
  history();
  const busy=flag=>{for(const b of container.querySelectorAll('button,[data-history]'))b.disabled=flag;if(!flag)history()};
  choose();field('platform').onchange=choose;field('address').oninput=linkChange;
  for(const b of container.querySelectorAll('[data-filter]'))b.onclick=()=>{
   if(group===b.dataset.filter)return;
   if(!mayLeave())return;
   group=b.dataset.filter;show(state)
  };
  el('[data-upgrade]').onclick=()=>openHubUpgrade(el('.brp'),services);
  el('[data-refresh]').onclick=()=>{if(mayLeave())load()};
  form.onsubmit=async e=>{
   e.preventDefault();
   const platform=field('platform').value,version=field('ver').value.trim(),notes=field('notes').value.trim(),url=field('address').value.trim(),file=field('file').files[0];
   if((!!file===!!url)||!notes||!/^\d+\.\d+\.\d+$/.test(version))return toast('请填写版本、说明，并且只选文件或链接中的一种。',true);
   if(file&&(file.size<1||file.size>(group==='ota'?48:512)*1048576))return toast('文件为空或超出大小限制。',true);
   if(!confirm('确认将 '+defs[platform].name+' '+version+' 发布给'+target+'？'))return;
   const status=el('[role=status]');busy(true);status.textContent='正在上传并校验，请勿关闭页面…';
   try{
    const query=new URLSearchParams({platform,version,url,name:file?.name||'',sha256:field('sha').disabled?'':field('sha').value.trim()});
    const res=await fetch('/admin/releases/publish?'+query,{method:'POST',headers:{'X-Baoying-CSRF':csrf,'X-Biin-Notes':btoa(String.fromCharCode(...new TextEncoder().encode(notes))),'content-type':'application/octet-stream'},body:file||new Uint8Array()});
    const data=await res.json();if(!res.ok)throw Error(data.error||'上传失败。');
    show(data);toast('已发布 '+version);
   }catch(err){busy(false);status.textContent=err.message;toast(err.message,true)}
  };
  el('[data-rows]').onclick=async e=>{
   const b=e.target.closest('[data-withdraw]');
   if(!b||b.disabled||!confirm('确认撤回？柏应将停止分发此版本。已下载的文件和外部链接仍可能有效。'))return;
   busy(true);
   try{
    const result=await api('/releases/withdraw',{id:b.dataset.withdraw});
    state.items=result.items;rows.splice(0,rows.length,...result.items.filter(m=>defs[m.platform]?.group===group));toast('已撤回发布');
   }catch(e){toast(e.message,true)}finally{busy(false)}
  };
 };
 async function load(){try{show(await api('/releases/list'))}catch(e){container.textContent=e.message;toast(e.message,true)}}await load()
}
