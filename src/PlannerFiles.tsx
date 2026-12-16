import {useRef,useState} from 'react';
import {Cloud,Paperclip,Upload,X,FileText} from 'lucide-react';
import {DrivePicker,type DriveFile} from './Drive';
import {sizeLabel} from './DrivePreview';

export type Attachment=Pick<DriveFile,'id'|'name'|'size'>;
export const unionFiles=(shared:Attachment[],specific:Attachment[])=>[
 ...new Map([...shared,...specific].map(f=>[f.id,f])).values()
];
const meta=({id,name,size}:DriveFile):Attachment=>({id,name,size});
const errors=(e:any)=>e?.message||'上传失败，请检查连接后重试。';
type Props={
 title:string;scope:'single'|'common';projectId:string;files:Attachment[];
 recipients?:number;common?:Attachment[];edit?:(files:Attachment[])=>void;
 busy:(label:string)=>void;lock:{current:boolean};local?:boolean;
};
export default function PlannerFiles({title,scope,projectId,files,recipients,common=[],edit,busy,lock,local}:Props){
 const [picking,pick]=useState(false),[warning,warn]=useState('');
 const upload=useRef<HTMLInputElement>(null);
 const all=unionFiles(common,files);
 const spare=12-all.length;
 function attach(selected:DriveFile[]){
  if(selected.some(f=>f.private||f.trash||f.legacy)){warn('仅内部或已删除的文件不能外发。');return}
  if(selected.length>spare){warn('每单最多 12 份，包含共用文件。');return}
  edit?.(unionFiles(files,selected.map(meta)));pick(false);
 }
 async function sendToDrive(batch:File[]){
  if(!batch.length||lock.current||!edit)return;
  warn('');
  if(batch.length>spare){warn('每单最多 12 份，包含共用文件。本次最多还能加 '+spare+' 份。');return}
  lock.current=true;
  const added:DriveFile[]=[],failures:string[]=[];
  try{
   for(const [i,file] of batch.entries()){
    busy('上传到云盘 '+(i+1)+' / '+batch.length+'…');
    try{
     if(file.size===0||file.size>2147483648)throw Error('仅支持非空且不超过 2 GB 的文件。');
     const q=new URLSearchParams({name:file.name,projectId});
     const res=await (window as any).filmledger.workspaceFetch('/ledger/api/drive/upload?'+q.toString(),{method:'POST',headers:{'content-type':'application/octet-stream'},body:file});
     const d=await res.json();
     if(!res.ok)throw Error(d.error||'请检查文件格式。');
     if(d.private)throw Error('已存入云盘仅内部区，未附加。');
     added.push(d as DriveFile);
    }catch(e){failures.push(file.name+' · '+errors(e))}
   }
   if(added.length)attach(added);
   if(failures.length)warn(failures.join(' / '));
  }finally{busy('');lock.current=false}
 }
 return <section className={'gv-files gv-f-'+scope} aria-label={title}>
  <div className="gv-files-heading"><b><Paperclip/>{title}</b><small>{edit?all.length+' / 12':all.length+' 份'}</small></div>
  {edit&&<div className="gv-files-tools">
   <button type="button" disabled={spare<=0} onClick={()=>{warn('');pick(true)}}><Cloud/>从云盘选</button>
   <button type="button" disabled={spare<=0} onClick={()=>upload.current?.click()}><Upload/>上传新文件</button>
   <input hidden type="file" multiple ref={upload} onChange={e=>{
    const batch=Array.from(e.currentTarget.files||[]);e.currentTarget.value='';void sendToDrive(batch);
   }}/>
  </div>}
  {all.length>0&&<ul>{all.map(f=>{
   const inherited=common.some(x=>x.id===f.id),own=files.some(x=>x.id===f.id);
   return <li key={f.id}><FileText/><a title={'下载查看 '+f.name} href={'/ledger/api/drive/file/'+f.id+'?download=1'} download={f.name}>{f.name}</a>
    <small>{inherited?'共用 · ':''}{sizeLabel(f.size)}</small>
    {edit&&own&&<button type="button" aria-label={'移除附件 '+f.name} title={inherited?'移除单独选择，仍将随共用文件发送':'从本次委托移除'} onClick={()=>{edit(files.filter(x=>x.id!==f.id));warn('')}}><X/></button>}</li>
  })}</ul>}
  {scope==='common'&&<small>发给当前 {recipients} 家伙伴。已单选的同一文件会移到此处。每家收到独立链接。</small>}
  {edit&&scope==='single'&&!!common.length&&<small>共用项请在「所有接收方可见」中调整，同一文件每单只发一次。</small>}
  {edit&&scope==='single'&&!all.length&&<small>仅此单可见。上传时先存入云盘，确认发单前不创建链接。</small>}
  {!!all.length&&scope==='single'&&!edit&&<small>链接有效期 30 天，持有链接即可下载。{local?'仅限同一台电脑访问。':''}</small>}
  {all.length>12&&<p className="gv-warn" role="alert">合并后超过 12 份，请移除部分文件。</p>}
  {warning&&<p className="gv-warn" role="alert">{warning}</p>}
  {picking&&<DrivePicker projectId={projectId} onClose={()=>pick(false)} onPick={f=>attach([f])}
   batch={{limit:spare,accept:attach,label:title,exclude:all.map(f=>f.id)}}/>}
 </section>
}
