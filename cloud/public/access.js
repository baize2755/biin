'use strict';
const q=s=>document.querySelector(s);
for(let i=0;i<66;i++){
 const path=document.createElementNS('http://www.w3.org/2000/svg','path');
 path.setAttribute('d','M -40 '+(220+i*3.75)+' C 150 '+(120+i*6.2)+' 170 '+(503-i*6.8)+' 327 '+(212-i*2.2)+' S 495 '+(148+i*6.2)+' 665 '+(64+i*2.8));
 path.setAttribute('fill','none');path.setAttribute('stroke','url(#a)');path.setAttribute('stroke-width','1');path.setAttribute('opacity',String(.22+i*.008));q('#ribbon').append(path)
}
const token=new URLSearchParams(location.hash.slice(1)).get('setup');
history.replaceState(null,'',location.pathname);
const form=q('form'),go=q('#go'),fields=form.elements,error=q('[role=alert]');
const after=a=>location.replace(a?.permissions?.some(k=>k.endsWith('.read')||k==='accounts.manage')?'/ledger/':'/ledger/portal/');
if(token){
 document.title='开通工作室';q('h1').textContent='建立你的工作室';go.textContent='创建工作台';q('#setup').hidden=false;q('#user').hidden=true;q('#pass span').textContent='设置管理员密码';q('#hint').hidden=false;fields.password.autocomplete='new-password';fields.brand.required=true;fields.month.required=true;
 const d=new Date();fields.month.value=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');fields.brand.focus();
}else{
 fetch('../auth/me',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(r=>{if(r?.actor)after(r.actor)}).catch(()=>{});
}
q('#show').onclick=e=>{const plain=fields.password.type==='password';fields.password.type=plain?'text':'password';e.target.textContent=plain?'隐藏':'显示'};
form.onsubmit=async e=>{
 e.preventDefault();go.disabled=true;error.textContent='';
 try{
 const body={username:fields.username.value.trim(),password:fields.password.value};
 if(token)Object.assign(body,{token,brand:fields.brand.value.trim(),month:fields.month.value});
 const r=await fetch('../auth/'+(token?'activate':'login'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const v=await r.json();if(!r.ok)throw Error(v.error||'请核对信息');after(v.actor)
 }catch(e){error.textContent=e.message||'工作台未连接'}finally{go.disabled=false}
};