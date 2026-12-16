'use strict';
(() => {
  let token = '';
  const el = (id) => document.getElementById(id);
  const status = el('status');
  const heading = el('title');
  const sheet = el('document');
  const subtitle = el('subtitle');
  const endpoint = new URL('../external/agency', location.href);
  const cash = new Intl.NumberFormat('zh-CN', { style:'currency', currency:'CNY' });
  const labels = {planned:'待签订',signed:'已签订',received:'已收货',toReview:'待确认',needsChanges:'已退回修改',accepted:'已验收'};
  let busy = false;
  let controller = null;
  function message(s,error=false){status.textContent=s;status.classList.toggle('error',error);}
  function node(tag,text,klass){const t=document.createElement(tag);if(text)t.textContent=text;if(klass)t.className=klass;return t;}
  function button(label,action,klass){
    const b=node('button',label,klass);b.type='button';b.addEventListener('click',action);return b;
  }
  function appendFields(fields){
    const wrap=node('dl');
    fields.filter(([,value])=>value!==null&&value!==undefined&&value!=='').forEach(([label,value])=>{
      const cell=node('div');cell.append(node('dt',label),node('dd',String(value)));wrap.append(cell);
    });
    return wrap;
  }
  function safeLink(value){
    try {
      const url=new URL(value);
      if(url.protocol!=='https:'||url.username||url.password)return null;
      return url.href;
    } catch { return null; }
  }
  async function send(action, feedback){
    if(busy)return false;
    busy=true;
    const active=new AbortController();
    controller=active;
    sheet.querySelectorAll('button').forEach(b=>{b.disabled=true});
    message(action==='read'?'正在核对共享链接…':'正在提交…');
    try {
      const response=await fetch(endpoint,{method:'POST',cache:'no-store',credentials:'omit',signal:active.signal,
        headers:{'Content-Type':'application/json'},body:JSON.stringify({token,action,...(feedback?{feedback}:{})})});
      const result=await response.json().catch(()=>null);
      if(controller!==active)return false;
      if(!response.ok||!result?.document)throw Error(result?.error||'协作链接暂不可用。');
      render(result);
      message(action==='read'?'':result.resource==='order'?'已提交接单回执，不代表已付款或签署合同。':'反馈已保存。');
      return true;
    } catch(error){
      if(controller!==active)return false;
      if(action==='read'){
        heading.textContent='这个协作链接不可用';
        subtitle.textContent='链接可能已撤销、到期或对应版本已变更。请联系项目对接人。';
        sheet.hidden=true;
      }
      message(error.message||'操作未完成，请重试。',true);
      return false;
    } finally {
      if(controller===active){
        busy=false;
        controller=null;
        sheet.querySelectorAll('button').forEach(b=>{b.disabled=false});
      }
    }
  }
  function render({resource,document:item,expiresAt}){
    const supplier=resource==='order';
    heading.textContent=supplier?'供应商协作':'客户审片';
    subtitle.textContent=supplier?'仅可查看这张采购单并登记接单回执。':'仅可查看此交付版本、提交反馈或确认验收。';
    const fields=[
      ['状态',labels[item.status]||item.status],['链接有效期',expiresAt?String(expiresAt).slice(0,10):null],
      ...(supplier?[['采购金额',typeof item.amount==='number'?cash.format(item.amount):null],
        ['计划交付',item.due],['接单回执',item.acknowledgedAt?'已确认接单':'未确认']]:
        [['当前版本',item.version?('V'+item.version):null],['反馈',item.feedback]]),
    ];
    sheet.replaceChildren(node('h2',item.title||'协作事项'),appendFields(fields));
    if(!supplier){
      const href=safeLink(item.link);
      if(href){const a=node('a','打开交付文件','action');a.href=href;a.target='_blank';a.rel='noopener noreferrer';sheet.append(a);}
    }
    const actions=node('div',null,'actions');
    if(supplier&&!item.acknowledgedAt)actions.append(button('确认收到采购单',()=>void send('accept'),'primary'));
    if(!supplier&&item.status==='toReview'){
      const review=node('div',null,'review'), label=node('label','反馈意见'), input=node('textarea');
      input.id='feedback';label.htmlFor=input.id;input.maxLength=1000;input.placeholder='例如，请补充收尾品牌标识。';
      review.append(label,input);sheet.append(review);
      actions.append(button('提交修改意见',()=>{
        const feedback=input.value.trim();
        if(!feedback){message('请填写要修改的内容。',true);input.focus();return;}
        void send('request_changes',feedback);
      }),button('验收此版本',()=>void send('accept',input.value.trim()),'primary'));
    }
    if(actions.childNodes.length)sheet.append(actions);
    sheet.hidden=false;
  }
  function readFragment(){
    controller?.abort();
    controller=null;
    busy=false;
    sheet.hidden=true;
    sheet.replaceChildren();
    token=new URLSearchParams(location.hash.slice(1)).get('token')||'';
    if(!/^[A-Za-z0-9_-]{40,64}$/.test(token)){
      heading.textContent='需要一条有效的协作链接';
      subtitle.textContent='请通过项目负责人发给你的完整链接打开。';
      message('');
      return;
    }
    heading.textContent='正在打开协作事项';
    subtitle.textContent='此链接只授权当前事项，不开放公司工作台。';
    // The secret travels in a URL fragment only and is removed from browser history.
    history.replaceState(null,'',location.pathname);
    void send('read');
  }
  window.addEventListener('hashchange',readFragment);
  readFragment();
})();
