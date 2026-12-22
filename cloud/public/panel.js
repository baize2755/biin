'use strict';
document.addEventListener('DOMContentLoaded',()=>{
 if(window.BAICE_STANDALONE)return;
 const button=document.createElement('button');button.className='fl-cloud-button';button.textContent='云端 · 小柏联动';document.body.appendChild(button);
 button.onclick=async()=>{
  await FLCloud.ready();const d=document.createElement('dialog');d.className='fl-panel';
  d.innerHTML='<header><div><span class="fl-kicker">YOUR WORK, TOGETHER</span><h2>云端账本，小柏记着。</h2><p>每台设备访问同一账套；重要节点交给小柏提醒。</p></div><button class="fl-close" aria-label="关闭">×</button></header><div class="fl-notice">这里是云端正式账套。原电脑的离线账套独立保留；首次迁入请导出 .flbackup 完整备份，再在这里导入。</div><div class="fl-grid"><section class="fl-box"><h3>节点提醒设置</h3><form id="fl-rules"><label class="fl-inline"><input type="checkbox" name="enabled">同步账本提醒到小柏</label><label>提前天数（逗号分隔，0表示当天）<input name="leads" placeholder="3,1,0" required></label><label>提醒时间（北京时间）<input name="time" type="time" required></label><label>播报房间（留空为任一在线终端）<input name="room" maxlength="40"></label><button class="fl-primary">保存提醒设置</button> <button type="button" id="fl-sync">立即同步</button></form><p id="fl-sync-status"></p></section><section class="fl-box"><h3>添加工作节点</h3><form id="fl-add"><label>要提醒什么<input name="title" required maxlength="240" placeholder="例如：美团项目交付终版"></label><label>类型<select name="category"><option value="delivery">交付</option><option value="invoice">开票 / 补票</option><option value="tax">财税申报 / 月结</option><option value="custom">其他</option></select></label><label>明确到期日<input name="date" type="date" required></label><label>备注<input name="note" maxlength="4000"></label><button class="fl-primary">保存节点</button></form></section></div><section class="fl-box"><h3>当前节点</h3><p>合同中心已填写日期的履约节点自动加入；未填日期的条件节点会列为待确认。</p><div class="fl-list" id="fl-nodes">正在读取…</div></section><section class="fl-box"><h3>完整备份与迁入</h3><p>包括账务、合同模板、签署原件、凭证附件、工作节点与操作记录。文件未加密，请妥善保管。</p><progress id="fl-backup-progress" aria-label="生成账务备份" max="100" hidden></progress><p id="fl-backup-status" role="status"></p><button id="fl-backup">导出完整备份</button> <button id="fl-save-backup" hidden>下载到本机</button> <button id="fl-restore">从 .flbackup 迁入</button> <a href="/" target="_blank" rel="noopener">打开小柏 AI ↗</a><p id="fl-message" role="status"></p></section>';
  document.body.appendChild(d);d.querySelector('.fl-close').onclick=()=>d.close();d.addEventListener('close',()=>d.remove());d.showModal();
  const msg=t=>d.querySelector('#fl-message').textContent=t;let rows=[],rev=0;
  async function refresh(){const r=await FLCloud.call('/api/rules'),f=d.querySelector('#fl-rules');f.enabled.checked=r.rules.enabled;f.leads.value=r.rules.leadDays.join(',');f.time.value=r.rules.time;f.room.value=r.rules.room;
   rows=[];let cursor='',page;do{page=await FLCloud.call('/api/data'+(cursor?'?cursor='+encodeURIComponent(cursor):''));if(rows.length&&rev!==page.revision)throw Error('读取时有其他设备更新，请重新打开');rev=page.revision;rows.push(...page.records);cursor=page.next}while(cursor);
   const nodes=r.snapshot.items,unique=[...new Map(nodes.map(n=>[n.key.replace(/:lead:\d+$/,''),n])).values()];
   const list=d.querySelector('#fl-nodes');list.innerHTML='';
   for(const n of unique){const row=document.createElement('div');row.className='fl-row';const label=document.createElement('span');label.textContent=n.title.replace(/ · (提前\d+天|到期提醒)$/,'');const small=document.createElement('small');small.textContent=n.note;label.appendChild(small);row.appendChild(label);
    if(n.key.startsWith('custom:')){const id=n.key.slice(7).replace(/:lead:\d+$/,'');const done=document.createElement('button');done.textContent='已完成';done.onclick=async()=>{try{const r=rows.find(x=>x.id===id);await FLCloud.call('/api/data',{revision:rev,ops:[{action:'save',record:{...r,done:true}}]});await refresh();msg('节点已完成，小柏将在一分钟内停止对应提醒。')}catch(e){msg(e.message)}};row.appendChild(done)}list.appendChild(row);
   }
   for(const n of r.snapshot.unscheduled){const row=document.createElement('div');row.className='fl-row';row.textContent=n.title+' · 待确认到期日';list.appendChild(row)}
   if(!list.children.length)list.textContent='还没有待处理节点，可在合同中心填写履约日期，或添加工作节点。';
  }
  async function sync(){const s=await FLCloud.aiCall('/api/integrations/ledger/sync',{});d.querySelector('#fl-sync-status').textContent=s.ok?'已同步 '+s.active+' 条提醒':s.error||'等待连接';}
  d.querySelector('#fl-sync').onclick=()=>sync().catch(e=>msg(e.message));
  d.querySelector('#fl-rules').onsubmit=async e=>{e.preventDefault();const f=e.target;try{await FLCloud.call('/api/rules',{enabled:f.enabled.checked,leadDays:f.leads.value.replace(/，/g,',').split(',').map(v=>Number(v.trim())),time:f.time.value,room:f.room.value.trim()});await refresh();await sync();msg('提醒设置已保存。')}catch(e){msg(e.message)}};
  d.querySelector('#fl-add').onsubmit=async e=>{e.preventDefault();const f=e.target;try{const info=await FLCloud.call('/api/info');await FLCloud.call('/api/data',{revision:info.revision,ops:[{action:'save',record:{id:crypto.randomUUID(),kind:'workReminder',title:f.elements.namedItem('title').value.trim(),category:f.category.value,dueDate:f.date.value,note:f.note.value.trim(),done:false}}]});f.reset();await refresh();await sync();msg('工作节点已保存。')}catch(e){msg(e.message)}};
  const start=d.querySelector('#fl-backup'),save=d.querySelector('#fl-save-backup');
  const progress=d.querySelector('#fl-backup-progress'),status=d.querySelector('#fl-backup-status');
  let timer,current;
  d.addEventListener('close',()=>clearTimeout(timer));
  async function update(begin=false){
   clearTimeout(timer);
   start.disabled=true;
   try{
    const job=await (begin?window.filmledger.backup():window.filmledger.backupStatus());
    if(!d.open)return;
    current=job;
    progress.hidden=job.state!=='running';save.hidden=job.state!=='ready';
    d.querySelector('#fl-restore').disabled=job.state==='running';
    if(job.state==='running'){
     if(job.percent!=null)progress.value=job.percent;else progress.removeAttribute('value');
     status.textContent=(job.phase==='verify'?'校验备份':job.phase==='pack'?'打包账务与附件':'读取账套快照')+
      (job.percent!=null?' '+job.percent+'%':'')+(job.etaSeconds?' · 预计还需约 '+job.etaSeconds+' 秒':' · 正在估算剩余时间')+'。可以关闭面板，稍后回来下载。';
     timer=setTimeout(update,1000);return;
    }
    if(job.state==='ready'){
     status.textContent=job.records+' 条记录 · '+job.files+' 个附件。请在 '+new Date(job.expiresAt).toLocaleTimeString('zh-CN')+' 前下载，重新导出会替换临时文件。';
     timer=setTimeout(update,Math.max(1000,Math.min(60000,job.expiresAt-Date.now()+100)));
    }else status.textContent=job.message||'';
   }catch(error){
    status.textContent=error.message;
    if(d.open&&current?.state==='running')timer=setTimeout(update,4000);
   }
   start.disabled=false;
  }
  start.onclick=()=>update(true);
  save.onclick=async()=>{
   save.disabled=true;
   try{
    const result=await window.filmledger.downloadBackup(current.id,(bytes,size)=>msg('正在下载 '+Math.floor(bytes*100/size)+'%'));
    msg(result.saved?'已保存到本机。':result.canceled?'已取消下载。':'请在浏览器下载列表中确认保存结果。');
   }catch(error){msg(error.message)}
   finally{save.disabled=false}
  };
  void update();
  d.querySelector('#fl-restore').onclick=async()=>{try{const r=await window.filmledger.restore();if(!r.canceled)location.reload()}catch(e){msg(e.message)}};
  try{await refresh()}catch(e){msg(e.message)}
 };
});
