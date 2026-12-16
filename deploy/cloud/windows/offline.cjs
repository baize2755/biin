const params=new URLSearchParams(location.search);
if(params.get('reason')==='identity'){
 document.querySelector('h1').textContent='无法确认服务器身份';
 document.querySelector('p').textContent='本次连接已停止。请检查电脑日期和时间，或向管理员确认是否需要更新云端客户端。'
}
const error=params.get('code');
if(error&&/^[A-Z0-9_ ·\-]{1,100}$/.test(error)){
 const diagnostics=document.createElement('div');
 diagnostics.textContent='连接诊断  '+error;
 diagnostics.style.cssText='margin-top:20px;font-size:13px;color:#617a71';
 document.querySelector('small').before(diagnostics)
}
