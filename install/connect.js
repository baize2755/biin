'use strict';
const get=id=>document.getElementById(id),key=location.hash.slice(1);
history.replaceState(null,'','/');
const show=(id,s)=>get(id).textContent=s;
const tunnel='http://127.0.0.1:8790/admin/';
const ipv4=/^(?:\d{1,3}\.){3}\d{1,3}$/;
let current,brand='',savedIpPin=false;
for(let i=0;i<48;i++){
 const line=document.createElementNS('http://www.w3.org/2000/svg','path');
 line.setAttribute('d','M -30 '+(90+3*i)+' C 138 '+(260+4*i)+' 338 '+(245-i*3)+' 490 '+(120-i*2)+' S 640 '+(60+i*4)+' 712 '+(15+i*3));
 line.setAttribute('stroke','rgba(186,238,219,'+(.48-i*.006)+')');get('lines').append(line)
}
async function post(path,v){
 const res=await fetch(path,{method:'POST',headers:{'X-Biin-Window':key,'Content-Type':'application/json'},body:JSON.stringify(v),cache:'no-store'});
 const data=await res.json();
 if(!res.ok)throw Error(data.error||'窗口已过期，请从应用托盘重新打开。');
 return data;
}
function refreshGuidance(){
 get('more').hidden=current==='hub'&&!/^https:\/\//i.test(get('address').value.trim());
}
function feedback(error='',status=''){
 show('error',error);show('status',status);
}
function setSubmitting(value){
 for(const id of ['go','loop','clear','import'])get(id).disabled=value;
 for(const id of ['address','label','pin'])get(id).readOnly=value;
}
function addressHost(address){
 try{return new URL(address.includes('://')?address:'https://'+address).hostname}catch{return ''}
}
function displayName(){
 if(current!=='hub'){show('logo',get('label').value.trim()||brand||'独立工作台');document.title=(get('label').value.trim()||brand||'独立工作台')+' · 连接服务器'}
}
function fill(v){
 for(const id of ['address','label','pin'])get(id).value=v?.[id]||'';
 savedIpPin=!!v?.pin&&ipv4.test(addressHost(v.address));
 get('first-use').open=false;get('more').open=!!v?.pin;
 refreshGuidance();displayName();feedback();show('go','验证并连接　→');
}
post('/info',{}).then(v=>{
 current=v.kind;brand=v.brand||'';
 const hub=current==='hub';
 if(hub){
  document.body.classList.add('hub');show('eyebrow','柏应 · 私有管理');show('logo','柏应　/　BIIN');
  get('headline').replaceChildren('管理协作网络，',document.createElement('br'),'掌握每次发布。');
  show('sub','仅限平台管理员使用。工作室成员请打开自己的工作台。');
  show('title','连接柏应中台');show('hint','先建立专用 SSH 安全隧道，再连接本机管理地址。专用 HTTPS 管理地址由平台管理员提供。');
  show('address-label','私有管理地址');get('address').placeholder=tunnel;get('first-use').hidden=true;
  show('pin-title','专用 HTTPS 证书指纹');show('pin-help','仅用于获准的 HTTPS IPv4 管理地址。请从受信任的管理终端独立核对指纹。本机 SSH 隧道无需填写指纹。');
  show('lab','中台备注（选填）');get('label').placeholder='例如，运营中台';get('loop').hidden=false;
 }
 document.title=get('title').textContent+' · BIIN';
 if(v.connected)show('note','切换成功后，当前客户端与原服务器的连接会关闭。请先保存未提交的内容。');
 const config=hub?v.config||{address:tunnel}:v.config;
 fill({...config,label:brand||config?.label});feedback(v.issue);setSubmitting(false);get('address').focus();
}).catch(e=>show('error',e.message));
get('loop').onclick=()=>{fill({label:get('label').value,address:tunnel});get('address').focus()};
get('address').oninput=refreshGuidance;get('label').oninput=displayName;
get('pin').oninput=()=>{savedIpPin=false};
get('clear').onclick=()=>{fill(null);get('address').focus()};
get('import').onclick=()=>get('file').click();
get('file').onchange=async e=>{
 try{const file=e.target.files[0];if(!file)return;if(file.size>4096)throw Error();
  const v=JSON.parse((await file.text()).replace(/^\uFEFF/,''));
  if(v.kind!==current||typeof v.address!=='string'||v.address.includes('#')||Object.keys(v).some(k=>!['kind','address','label','pin'].includes(k))||[v.label,v.pin].some(x=>x!==undefined&&typeof x!=='string'))throw Error();
  if(get('go').disabled)return;
  fill(v);feedback('','已导入连接信息，请核对地址和来源后再连接。');get('address').focus();
 }catch{feedback('文件格式或应用类型不符，请选择对应的连接文件。')}finally{e.target.value=''}
};
get('form').onsubmit=async e=>{
 e.preventDefault();
 if(!current||get('go').disabled)return;
 feedback();setSubmitting(true);show('go','正在核验服务器…');
 try{
  const address=get('address').value.trim(),host=addressHost(address);
  let pin=get('more').hidden?'':get('pin').value.trim();
  if(current==='cloud'&&pin&&savedIpPin&&host.includes('.')&&!ipv4.test(host)){
   // A saved IPv4 fingerprint does not apply when switching to a DNS name.
   pin='';get('pin').value='';savedIpPin=false;get('more').open=false;
  }
  const v=await post('/connect',{address,label:get('label').value,pin});
  const u=new URL(v.next);
  if(u.protocol!=='http:'||u.hostname!=='127.0.0.1'||u.pathname!=='/.open')throw Error('入口无效。');
  get('address').value='';location.replace(u.href);
 }catch(e){
  feedback(e.message);
  if(!get('more').hidden&&(get('pin').value||ipv4.test(addressHost(get('address').value.trim()))&&e.message.includes('证书')))get('more').open=true;
  setSubmitting(false);show('go','重新验证　→');
 }
};
