/* The renderer has no account/session bridge and cannot make network requests. */
window.openDocument=async function(base64,name){
 const status=document.getElementById('status'),container=document.getElementById('document');
 status.textContent='正在打开 '+name;container.replaceChildren();
 try{
  if(typeof base64!=='string'||base64.length>34*1024*1024)throw Error('文件过大');
  const raw=atob(base64),bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
  await docx.renderAsync(bytes.buffer,container,null,{ignoreWidth:true,ignoreHeight:true,ignoreFonts:false,breakPages:true,renderAltChunks:false,renderComments:false,renderChanges:false,useBase64URL:true});
  status.textContent='';document.title=name;
 }catch(error){status.textContent='Word预览未完成：'+(error.message||'文件格式不支持')+'。可以保存原件后查看。';}
};
document.addEventListener('click',function(event){if(event.target.closest('a'))event.preventDefault();},true);
