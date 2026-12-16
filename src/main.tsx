import React from 'react';import {createRoot} from 'react-dom/client';import FilmApp from './FilmApp';
declare global{interface Window{filmledger:any}}
// All application requests stay inside Electron IPC; no HTTP listener or remote server.
window.fetch=async function(input:RequestInfo|URL,init?:RequestInit):Promise<Response>{
 const route=String(input);if(!window.filmledger) return Response.json({error:'请从安装后的“片场账本”桌面程序打开。正式数据仅在桌面版保存。'},{status:503});
 if(route==='/api/files'&&init?.method==='POST'){const file=(init.body as FormData).get('file');if(!(file instanceof File))return Response.json({error:'未选择附件'},{status:400});const data=await window.filmledger.attach({name:file.name,mime:file.type,bytes:await file.arrayBuffer()});return Response.json(data.body,{status:data.status});}
 if(!/^\/api\/data(?:\?.*)?$/.test(route))throw Error('离线版不允许访问网络接口');const result=await window.filmledger.request({route,method:init?.method||'GET',body:init?.body||null});return Response.json(result.body,{status:result.status});
};
document.addEventListener('click',event=>{const a=(event.target as HTMLElement)?.closest('a');if(!a)return;const href=a.getAttribute('href')||'';if(href.startsWith('/api/files/')){event.preventDefault();window.filmledger?.saveAttachment(href.slice('/api/files/'.length));}else if(/^https?:/.test(href)&&!window.filmledger?.cloud){event.preventDefault();window.filmledger?.openPolicy(href);} });
createRoot(document.getElementById('root')!).render(<React.StrictMode><FilmApp/></React.StrictMode>);
