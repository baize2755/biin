import React,{createContext,useContext,useState} from 'react';
import {HardDrive} from 'lucide-react';
import {DrivePicker,type DriveFile} from './Drive';

export const AssetAccess=createContext(false);
type Props={accept:string,onFile:(file:File)=>unknown,disabled?:boolean,label?:string,maxMB?:number,internal?:boolean,adopt?:boolean,confirmAI?:boolean};
const origin=Symbol('archivedSource');
export function adoptedFile(f:File){return (f as any)[origin] as string|undefined}
export function AssetButton({accept,onFile,disabled=false,label='从云盘选择',maxMB=24,internal=true,adopt=false,confirmAI=false}:Props){
 const allowed=useContext(AssetAccess);
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[err,setErr]=useState('');
 if(!allowed)return null;
 async function pick(item:DriveFile){
  if(busy)return;
  if(!item.size||item.size>maxMB*1024*1024){setOpen(false);setErr('本次业务附件限 '+maxMB+' MB 以内。');return}
  if(confirmAI&&!window.confirm('确认选用「'+item.name+'」？已配置识别服务时，所选材料将交给豆包处理。'))return;
  const api=(window as any).filmledger;
  setOpen(false);setBusy(true);setErr('');
  try{
   let file:File;
   {
    const response=await api.workspaceFetch(item.url,{cache:'no-store'});
    if(!response.ok)throw Error('原件读取失败，请刷新云盘。');
    const blob=await response.blob();
    if(blob.size!==item.size)throw Error('文件大小不符，请重试。');
    file=new File([blob],item.name,{type:item.mime});
   }
   if(adopt)Object.defineProperty(file,origin,{value:item.id});
   await onFile(file)
  }catch(e:any){setErr(e?.message||'读取失败，请重试。')}finally{setBusy(false)}
 }
 return <><button type="button" className="button w31-picker" disabled={disabled||busy} onClick={()=>{setOpen(true);setErr('')}}><HardDrive size={16}/>{busy?'正在读取…':label}</button>{err&&<small className="w31-error" role="alert">{err}</small>}{open&&<DrivePicker accept={accept} privateOnly={internal} allowPrivate onPick={pick} onClose={()=>setOpen(false)} notify={setErr}/>}</>
}
