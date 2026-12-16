const names={workspace:'工作台',harmony:'鸿蒙',android:'Android',ios:'iOS'};
const hint={workspace:'选择构建工具生成的 .bup，同一版本只能发布一次。',harmony:'上传已签名的 HAP 或 APP，或填写应用市场 HTTPS 链接。',android:'上传已签名的 APK，或填写应用市场 HTTPS 链接。',ios:'推荐 App Store 或 TestFlight 的 HTTPS 链接。IPA 仅供有权安装的设备使用。'};
const types={workspace:'.bup',harmony:'.hap,.app',android:'.apk',ios:'.ipa'};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export async function mount(container,{api,csrf,toast}){
 const show=state=>{
  container.innerHTML='<div class="brp"><div class="brp-title"><div><h2>版本发布</h2><p>工作室自行选择安装时间。撤回后停止新下载，已经安装的版本不受影响。</p></div><button type="button" data-refresh>刷新</button></div>'+
  '<details class="brp-key"><summary>核对工作台签名指纹</summary><p>请通过可信渠道把下列完整指纹交给各工作室管理员。首次安装前逐位核对。请单独保管网络数据目录内的发布密钥。</p><code>'+esc(state.fingerprint)+'</code></details>'+
  '<form class="brp-form"><h3>发布新版本</h3><div><label>发布平台<select name="platform">'+Object.entries(names).map(([v,k])=>'<option value="'+v+'">'+k+'</option>').join('')+'</select></label><label>版本号<input name="ver" placeholder="例如 3.2.1" maxlength="17" required></label></div>'+
  '<label>更新说明<textarea rows="3" name="notes" placeholder="告诉工作室这次有哪些改进、需要注意什么" maxlength="850" required></textarea></label><label data-up>安装包<input name="file" type="file"></label><label data-link hidden>或使用官方应用链接<input type="url" name="address" placeholder="https://"></label><p data-hint></p><label class="brp-check"><input type="checkbox" name="review" required>已经核对版本、文件来源、适用设备和发布范围，确认发布给本网络成员</label><div class="brp-foot"><button type="submit">确认发布</button><span role="status"></span></div></form>'+
  '<h3>发布记录 · '+state.items.length+'</h3>'+(state.items.map(m=>'<article><div><b>'+esc(names[m.platform])+'　'+esc(m.version)+'</b> <small>'+esc(new Date(m.at).toLocaleString('zh-CN'))+' · '+(m.url?'外部商店链接':(m.size/1048576).toFixed(2)+' MB')+'</small><p>'+esc(m.notes)+'</p><details><summary>查看'+(m.url?'地址':'文件摘要')+'</summary><code>'+esc(m.url||m.sha256)+'</code></details></div>'+(m.withdrawn?'<small>已撤回</small>':'<button type="button" data-withdraw="'+esc(m.id)+'">撤回发布</button>')+'</article>').join('')||'<p>暂时没有发布记录。</p>')+'</div>';
  const el=s=>container.querySelector(s),form=el('form'),field=k=>form.elements.namedItem(k);
  const choose=()=>{
   const tag=field('platform').value;el('[data-link]').hidden=tag==='workspace';field('address').disabled=tag==='workspace';field('address').value='';field('file').value='';field('file').accept=types[tag];field('file').required=tag==='workspace';el('[data-hint]').textContent=hint[tag]+' '+(tag==='workspace'?'上限 48 MB。':'上限 512 MB。')
  };
  choose();field('platform').onchange=choose;
  el('[data-refresh]').onclick=()=>load();
  form.onsubmit=async e=>{
   e.preventDefault();const platform=field('platform').value,version=field('ver').value.trim(),notes=field('notes').value.trim(),url=field('address').value.trim(),file=field('file').files[0];
   if((!!file===!!url)||!notes||!/^\d+\.\d+\.\d+$/.test(version))return toast('请填写版本、说明，并且只选文件或链接中的一种。',true);
   if(!confirm('确认发布 '+names[platform]+' '+version+'？成员将可获取该版本。'))return;
   const button=el('[type=submit]'),status=el('[role=status]');button.disabled=true;status.textContent='正在上传并校验，请勿关闭页面…';
   try{
    const query=new URLSearchParams({platform,version,notes,url,name:file?.name||''});
    const res=await fetch('/admin/releases/publish?'+query,{method:'POST',headers:{'X-Baoying-CSRF':csrf,'content-type':'application/octet-stream'},body:file||new Uint8Array()});
    const data=await res.json();if(!res.ok)throw Error(data.error||'上传失败。');
    show(data);toast('已发布 '+version);
   }catch(err){button.disabled=false;status.textContent=err.message;toast(err.message,true)}
  };
  for(const b of container.querySelectorAll('[data-withdraw]'))b.onclick=async()=>{if(!confirm('确认撤回该版本？已安装的工作台不会自动降级。'))return;try{show(await api('/releases/withdraw',{id:b.dataset.withdraw}));toast('已撤回发布')}catch(e){toast(e.message,true)}};
 };
 async function load(){try{show(await api('/releases/list'))}catch(e){container.textContent=e.message;toast(e.message,true)}}await load()
}