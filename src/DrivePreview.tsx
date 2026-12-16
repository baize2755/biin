import React,{useEffect,useState} from 'react';
import {FileText,Trash2,Play,Music,ExternalLink} from 'lucide-react';
import type {DriveFile} from './Drive';
const call=(route:string,body?:any)=>(window as any).filmledger.drive(route,body);
const errorText=(e:any)=>e?.message||'操作未完成，请重试。';
const sizeLabel=(n:number)=>n<1024?n+' B':n<1048576?Math.ceil(n/1024)+' KB':n<1073741824?(n/1048576).toFixed(1)+' MB':(n/1073741824).toFixed(2)+' GB';
const date=(s:string)=>new Date(s).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
const image=(mime:string)=>/^image\/(jpeg|png|webp|avif|gif)$/.test(mime);
const suffix=(s:string)=>s.split('.').pop()?.toLowerCase()||'';
function Mark({f}:{f:DriveFile}){
 if(f.trash)return <Trash2 size={19}/>;
 if(image(f.mime))return <img loading="lazy" src={f.url} alt=""/>;
 if(f.mime.startsWith('video/'))return <Play size={19}/>;
 if(f.mime.startsWith('audio/'))return <Music size={19}/>;
 return <FileText size={19}/>;
}
function Preview({file:f}:{file:DriveFile}){
 const [text,setText]=useState('正在提取正文…'),type=suffix(f.name);
 const readable=['docx','txt','md','srt','csv'].includes(type)&&!f.trash;
 useEffect(()=>{
  if(!readable)return;
  let live=true;
  call('/text/'+f.id).then((data:any)=>{if(live)setText((data.text||'未读到文字。')+(data.truncated?'\n… 下载原件阅读全文':''))}).catch((e:any)=>{if(live)setText(errorText(e))});
  return ()=>{live=false};
 },[f.id,readable]);
 if(f.trash)return null;
 return <div className="drv-preview">{image(f.mime)?<a href={f.url} target="_blank" rel="noreferrer"><img alt={f.name} src={f.url}/></a>
  :f.mime.startsWith('video/')?<video src={f.url} controls preload="metadata" playsInline/>
  :f.mime.startsWith('audio/')?<audio src={f.url} controls preload="metadata"/>
  :f.mime==='application/pdf'?<a href={f.url} target="_blank" rel="noreferrer"><ExternalLink size={15}/>打开 PDF 预览</a>
  :readable?<pre>{text}</pre>:<span>下载后可在本机打开 {type.toUpperCase()} 文件</span>}</div>
}

export {Mark,Preview,sizeLabel,date,image,suffix};
