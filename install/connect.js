'use strict';
const get=id=>document.getElementById(id),key=location.hash.slice(1);
history.replaceState(null,'','/');
const show=(id,s)=>get(id).textContent=s;
let current,brand='';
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
function mode(){
 const secure=get('address').value.trim().toLowerCase().startsWith('https://');
 get('more').hidden=!secure;if(!secure){get('more').open=false;get('pin').value=''}
}
function displayName(){
 if(current!=='hub'){show('logo',get('label').value.trim()||brand||'独立工作台');document.title=(get('label').value.trim()||brand||'独立工作台')+' · 连接服务器'}
}
function fill(v){
 for(const id of ['address','label','pin'])get(id).value=v?.[id]||'';
 get('more').open=!!v?.pin;mode();displayName();show('error','');
}
post('/info',{}).then(v=>{
 current=v.kind;brand=v.brand||'';
 const hub=current==='hub';
 if(hub){
  document.body.classList.add('hub');show('eyebrow','柏应 · 私有管理');show('logo','柏应　/　BIIN');
  get('headline').replaceChildren('管理协作网络，',document.createElement('br'),'掌握每次发布。');
  show('sub','仅限平台管理员使用。工作室成员请打开自己的工作台。');
  show('title','连接柏应中台');show('hint','先启动专属 SSH 安全隧道，再连接本机私有管理地址。公网柏策工作台地址和证书指纹不能用作柏应管理登录。');
  show('lab','中台备注（选填）');get('label').placeholder='例如，运营中台';get('loop').hidden=false;
 }
 document.title=get('title').textContent+' · BIIN';
 if(v.connected)show('note','切换成功后，当前客户端与原服务器的连接会关闭。请先保存未提交的内容。');
 fill(v.config||(hub?{label:'柏应私有中台',address:'http://127.0.0.1:8790/admin/'}:{label:brand}));show('error',v.issue);get('go').disabled=false;get('address').focus()
}).catch(e=>show('error',e.message));
get('loop').onclick=()=>fill({label:'柏应私有中台',address:'http://127.0.0.1:8790/admin/'});
get('address').oninput=mode;get('label').oninput=displayName;
get('clear').onclick=()=>{fill(null);get('address').focus()};
get('file').onchange=async e=>{
 try{const file=e.target.files[0];if(!file)return;if(file.size>4096)throw Error();
  const v=JSON.parse((await file.text()).replace(/^\uFEFF/,''));
  if(v.kind!==current||typeof v.address!=='string'||v.address.includes('#')||Object.keys(v).some(k=>!['kind','address','label','pin'].includes(k)))throw Error();
  fill(v);show('error','请核对地址和来源，确认是自己的服务器后再连接。');
 }catch{show('error','文件格式或应用类型不符，请选择对应的连接文件。')}finally{e.target.value=''}
};
get('form').onsubmit=async e=>{
 e.preventDefault();show('error','');get('go').disabled=true;show('go','正在核验服务器…');
 try{
  const v=await post('/connect',{address:get('address').value,label:get('label').value,pin:get('pin').value});
  const u=new URL(v.next);
  if(u.protocol!=='http:'||u.hostname!=='127.0.0.1'||u.pathname!=='/.open')throw Error('入口无效。');
  get('address').value='';location.replace(u.href);
 }catch(e){show('error',e.message);get('more').open=get('more').open||e.message.includes('证书');get('go').disabled=false;show('go','重新验证　→')}
};
