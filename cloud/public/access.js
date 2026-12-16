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
 document.title='开通工作室';q('h1').textContent='建立你的工作室';go.textContent='创建工作台';q('#setup').hidden=false;q('#confirm').hidden=false;fields.confirmPassword.required=true;fields.username.maxLength=64;q('#pass span').textContent='设置管理员密码';q('#hint').hidden=false;fields.password.autocomplete='new-password';fields.brand.required=true;fields.month.required=true;
 const d=new Date();fields.month.value=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');fields.brand.focus();
}else{
 fetch('../auth/me',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(r=>{if(r?.actor)after(r.actor)}).catch(()=>{});
}
q('#show').onclick=e=>{const plain=fields.password.type==='password';fields.password.type=plain?'text':'password';e.target.textContent=plain?'隐藏':'显示'};
form.onsubmit=async e=>{
 e.preventDefault();go.disabled=true;error.textContent='';
 try{
 const body={username:fields.username.value.trim(),password:fields.password.value};
 if(token){
 if(!/^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/.test(body.username))throw Error('账号限 3–64 位字母、数字、点、下划线或短横线，开头须为字母或数字。');
 if(!/[A-Za-z]/.test(body.password)||!/[0-9]/.test(body.password)||body.password.length<12)throw Error('密码至少 12 位，须含英文字母和数字。');
 if(body.password!==fields.confirmPassword.value)throw Error('两次输入的密码不一致。');
 }
 if(token)Object.assign(body,{token,brand:fields.brand.value.trim(),month:fields.month.value});
 const r=await fetch('../auth/'+(token?'activate':'login'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const v=await r.json();if(!r.ok)throw Error(v.error||'请核对信息');after(v.actor)
 }catch(e){error.textContent=e.message||'工作台未连接'}finally{go.disabled=false}
};