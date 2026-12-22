const groups={
 ota:{name:'工作台 OTA',hint:'选择构建工具生成的 .bup。安装时会先备份数据并重启工作台服务。'},
 cloud:{name:'云端客户端',hint:'供已有服务器的工作室使用。首次连接时填写工作室服务器的 HTTPS 地址。'},
 local:{name:'纯本地安装包',hint:'工作台和数据留在使用者的电脑上。安装此版本不会自动迁移云端账套。'},
 mobile:{name:'移动端',hint:'上传已签名的安装包，或使用官方应用商店链接。iOS 优先使用 App Store 或 TestFlight。'},
 hub:{name:'柏应管理端',hint:'仅柏应超级管理员可下载。不会出现在工作室的版本中心。'}
};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const mime=meta=>meta.types.map(ext=>'.'+ext).join(', ');
const byteSize=n=>n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(1)+' MB';
export async function mount(container,{api,csrf,toast}){
 let group='ota';
 const show=state=>{
  const defs=state.platforms;
  if(!defs)throw Error('请先更新柏应中台，再刷新此页。');
  const chips=Object.entries(groups).map(([id,g])=>'<button type="button" data-filter="'+id+'" aria-pressed="'+(id===group)+'">'+g.name+'</button>').join('');
  const rows=state.items.filter(m=>defs[m.platform]?.group===group);
  const cards=rows.map(m=>{
   const url=m.url&&new URL(m.url);
   const source=url?esc(url.hostname):byteSize(m.size);
   const active=!m.withdrawn;
   const action=active?(url?'<a href="'+esc(m.url)+'" rel="noopener noreferrer" target="_blank">打开链接 ↗</a>':'<a href="/admin/releases/download?id='+encodeURIComponent(m.id)+'" download>下载文件</a>')+'<button type="button" data-withdraw="'+esc(m.id)+'">撤回发布</button>':'<small>已撤回</small>';
   const digest=url&&group==='mobile'?'':'<span>文件 SHA-256</span><code>'+esc(m.sha256)+'</code>';
   return '<article><div><b>'+esc(defs[m.platform].name)+'　'+esc(m.version)+'</b> <small>'+esc(new Date(m.at).toLocaleString('zh-CN'))+' · '+source+'</small><p>'+esc(m.notes)+'</p><details><summary>发布详情</summary><code>'+esc(m.url||m.name)+'</code>'+digest+'</details></div><div class="brp-actions">'+action+'</div></article>'
  }).join('');
  const options=Object.entries(defs).filter(([,m])=>m.group===group).map(([k,m])=>'<option value="'+k+'">'+esc(m.name)+'</option>').join('');
  const target=group==='hub'?'柏应超级管理员':'已接入的工作室管理员';
  container.innerHTML='<div class="brp"><div class="brp-title"><div><h2>版本发布</h2><p>每个平台单独管理版本。撤回后柏应停止分发，已安装的版本不受影响。</p></div><button type="button" data-refresh>刷新</button></div>'+
   '<details class="brp-key"><summary>核对发布方签名指纹</summary><p>通过可信渠道把完整指纹交给工作室管理员，首次安装前逐位核对。请单独保管网络数据目录内的发布私钥。</p><code>'+esc(state.fingerprint)+'</code></details>'+
   '<div class="brp-filters" role="group" aria-label="发布类型">'+chips+'</div>'+
   '<form class="brp-form"><h3>'+groups[group].name+' · 发布到'+target+'</h3><div><label>平台<select name="platform">'+options+'</select></label><label>版本号<input name="ver" placeholder="例如 3.5.0" maxlength="17" required></label></div>'+
   '<p>'+groups[group].hint+'</p><label>更新说明<textarea rows="3" name="notes" placeholder="说明改动、适用设备和升级前注意事项" maxlength="850" required></textarea></label>'+
   '<label>安装包<input name="file" type="file"></label><p data-hint></p>'+
   '<label data-link hidden>或使用 HTTPS 下载地址<input type="url" name="address" maxlength="1800" placeholder="https://"></label>'+
   '<label data-sha>文件 SHA-256<input type="text" name="sha" pattern="[a-fA-F0-9]{64}" placeholder="选填，上传时比对构建工具提供的校验值" maxlength="64"></label><p data-note></p>'+
   '<label class="brp-check"><input type="checkbox" name="review" required>已核对用途、版本、签名和分发范围，确认发布给'+target+'</label>'+
   '<div class="brp-foot"><button type="submit">确认发布</button><span role="status"></span></div></form>'+
   '<h3>发布记录 · '+rows.length+'</h3>'+(cards||'<p>此类型尚无发布记录。</p>')+'</div>';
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
  const busy=flag=>{for(const b of container.querySelectorAll('button'))b.disabled=flag};
  choose();field('platform').onchange=choose;field('address').oninput=linkChange;
  for(const b of container.querySelectorAll('[data-filter]'))b.onclick=()=>{
   if(group===b.dataset.filter)return;
   if((field('notes').value||field('file').files.length||field('address').value)&&!confirm('切换类型会清空当前发布草稿，是否继续？'))return;
   group=b.dataset.filter;show(state)
  };
  el('[data-refresh]').onclick=()=>load();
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
  for(const b of container.querySelectorAll('[data-withdraw]'))b.onclick=async()=>{if(!confirm('确认撤回？柏应将停止分发此版本。已下载的文件和外部链接仍可能有效。'))return;try{show(await api('/releases/withdraw',{id:b.dataset.withdraw}));toast('已撤回发布')}catch(e){toast(e.message,true)}};
 };
 async function load(){try{show(await api('/releases/list'))}catch(e){container.textContent=e.message;toast(e.message,true)}}await load()
}
