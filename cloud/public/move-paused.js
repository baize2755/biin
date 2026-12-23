'use strict';
const el=id=>document.getElementById(id);
const show=text=>{el('message').textContent=text};
let timer;
async function status(body){
 clearTimeout(timer);
 try{
  const response=await fetch('./api/maintenance',body?{
   method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
  }:{cache:'no-store'});
  const result=await response.json();
  if(!response.ok){
   if(response.status===401&&!body)location.replace('./access/?mode=login');
   if(response.status===403)el('owner').hidden=true;
   return show(result.error||'请重新登录旧站主账号。');
  }
  if(!result.movePaused)return location.replace('./');
  el('owner').hidden=false;
  const backup=result.backup;
  const running=backup?.status==='running';
  el('file').hidden=backup?.status!=='ready';
  for(const button of document.querySelectorAll('form button'))button.disabled=running;
  if(!el('file').hidden){
   el('file').href='./api/maintenance/download/'+encodeURIComponent(backup.id);
   show('备份检查通过，可以下载。');
  }else if(running){
   show('正在打包和检查文件，请稍候…');
   timer=setTimeout(()=>status(),1500);
  }else show(backup?.error||'如未保存搬家文件，请重新打包。');
 }catch{show('暂时无法查看进度，请刷新页面重试。')}
}
for(const action of ['pack','resume']){
 const form=el(action).querySelector('form');
 form.onsubmit=async event=>{
  event.preventDefault();
  const {currentPassword,password,again}=Object.fromEntries(new FormData(form));
  if(action==='pack'&&password!==again)return show('两次备份密码不一致。');
  form.reset();
  const button=form.querySelector('button');button.disabled=true;
  await status(action==='pack'?{action:'backup',purpose:'move',password,currentPassword}:{action,currentPassword});
  if(!timer)button.disabled=false;
 };
}
el('out').onclick=async()=>{
 await fetch('./auth/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
 location.replace('./access/?mode=login');
};
status();
