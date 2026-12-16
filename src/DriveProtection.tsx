import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {ArrowUpRight,ChevronDown,ShieldCheck,Trash2,Unlink,AlertTriangle} from 'lucide-react';
import type {DriveFile} from './Drive';

export type DriveReference={kind:string;id:string;title:string;detail:string};
const hints:Record<string,string>={
 project:'在项目资料包中选中附件，点「移出」。',
 share:'撤销分享后，持有链接的人将无法打开原件。',
 order:'请先通知收件方，撤销后原委托中的下载链接将失效。',
 profile:'在协作网络的个人主页更换作品，或撤销作品分享。',
 brand:'在公司与设置中更换公司 Logo。',
 website:'在门户网站编辑器里替换素材，保存草稿。',
 published:'替换门户素材并重新发布，或将门户下线。',
 lead:'到商务与客户查看这条线索的原始材料。',
 contract:'到合同中心核对合同与原件。已归档原件受保护。',
 entry:'到收支与报销核对对应业务及随附凭证。',
 reimbursement:'到项目报销核对附件及报销凭证。',
 schedule:'到项目全周期核对关联资料或识别任务。',
 assistant:'在顶部「AI 任务」处理或移除关联草稿。',
 ledger:'请在对应的业务记录中核对附件。'
};
type Props={
 file:DriveFile;busy:boolean;showProject:(id:string)=>void;
 revoke:(id:string)=>void;openTasks:()=>void;
};
export function References({file,busy,showProject,revoke,openTasks}:Props){
 const [all,expand]=useState(false);
 const rows=file.references;
 if(!Array.isArray(rows))return <p className="drv36-locked">暂时无法核对引用，已暂停删除。请刷新云盘。</p>;
 if(!rows.length)return null;
 return <section className="drv36-refs" aria-label="引用位置">
  <div><ShieldCheck size={16}/><strong>{rows.length} 处引用</strong><small>受保护，无法删除</small></div>
  <ul>{(all?rows:rows.slice(0,2)).map((r,i)=><li key={r.kind+r.id+i}>
   <b>{r.title}</b><span>{r.detail}</span>
   <p>{hints[r.kind]||'请先到对应位置解除引用。'}</p>
   {r.kind==='project'&&<button type="button" disabled={busy} onClick={()=>showProject(r.id)}>打开项目资料<ArrowUpRight size={13}/></button>}
   {['share','order'].includes(r.kind)&&<button type="button" disabled={busy} onClick={()=>revoke(r.id)}><Unlink size={13}/>撤销此链接</button>}
   {r.kind==='assistant'&&<button type="button" disabled={busy} onClick={openTasks}>查看 AI 任务<ArrowUpRight size={13}/></button>}
  </li>)}</ul>
  {rows.length>2&&<button type="button" aria-expanded={all} onClick={()=>expand(!all)}>{all?'收起引用':'其余 '+(rows.length-2)+' 处引用'}<ChevronDown size={13}/></button>}
 </section>
}

export function Purge({file,busy,purge}:{file:DriveFile;busy:boolean;purge:()=>void}){
 const [opened,show]=useState(false);
 const ref=useRef<HTMLDialogElement>(null);
 const canDelete=!file.legacy&&file.trash&&file.references?.length===0;
 useEffect(()=>{
  if(!opened)return;
  const box=ref.current!;
  box.showModal();
  return ()=>box.close();
 },[opened]);
 return <>
  <button type="button" className="drv36-danger" disabled={busy||!canDelete} onClick={()=>show(true)}><Trash2 size={15}/>永久删除</button>
  {opened&&createPortal(<dialog ref={ref} className="drv36-purge" aria-labelledby="drv36-purge-title"
    onCancel={e=>{e.preventDefault();show(false)}}>
   <div><AlertTriangle size={19}/><h3 id="drv36-purge-title">永久删除这个文件？</h3></div>
   <b>{file.name}</b>
   <p>云盘原件将被彻底删除，无法从回收站恢复。已下载的副本不受影响。</p>
   <footer>
    <button type="button" onClick={()=>show(false)}>取消</button>
    <button type="button" disabled={busy||!canDelete} onClick={()=>{show(false);purge()}}>确认永久删除</button>
   </footer>
  </dialog>,document.body)}
 </>
}