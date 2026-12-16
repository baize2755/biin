import {useState,useEffect} from 'react'
import {ImagePlus, Trash2} from 'lucide-react'
import {DrivePicker} from './Drive'
type Brand={id:string;url:string;revision:number;unavailable:boolean}
const key='baice-brand-update'
const api=(data?:{id:string;revision:number}):Promise<Brand>=>(window as any).filmledger.website('/brand',data)
export function useBrandLogo(enabled:boolean){
 const [state,setState]=useState<Brand|null>(null)
 useEffect(()=>{
  if(!enabled){setState(null);return}
  let active=true
  const updated=(e:Event)=>{active=false;setState((e as CustomEvent<Brand>).detail)}
  window.addEventListener(key,updated)
  api().then(res=>{if(active)setState(res)}).catch(()=>{})
  return ()=>{active=false;window.removeEventListener(key,updated)}
 },[enabled])
 return enabled?state:null
}
export async function setCommonLogo(id:string,revision:number){
 const logo=await api({id,revision})
 window.dispatchEvent(new CustomEvent(key,{detail:logo}))
 return logo
}
export default function BrandLogo({records,notify}:{records:any[];notify:(s:string)=>void}){
 const logo=useBrandLogo(true)
 const [pick,setPick]=useState(false),[busy,setBusy]=useState(false)
 async function apply(id:string){
  if(busy)return
  setBusy(true)
  try{
   const revision=logo?.revision??(await api()).revision
   await setCommonLogo(id,revision)
   setPick(false)
   notify(id?'已更新工作台 Logo，新建门户会自动复用':'已移除工作台 Logo')
  }catch(e:any){notify(e?.message||'未能保存 Logo，请重试。')}
  finally{setBusy(false)}
 }
 return <section className="wb-brand-box">
  <div>{logo?.id?<img src={logo.url} alt="企业 Logo"/>:<ImagePlus size={24}/>}</div>
  <div><h2>企业 Logo</h2>
   <p>{logo?.unavailable?'原文件已设为私密或移入回收站。':''}侧栏和新门户共用。已有门户请在网站设置中更新，重新发布后客户才能看到。</p></div>
  <button type="button" className="button" disabled={busy} onClick={()=>setPick(true)}>{logo?.id?'更换 Logo':'设置 Logo'}</button>
  {logo?.id&&<button className="button" type="button" aria-label="移除企业 Logo" disabled={busy} onClick={()=>apply('')}><Trash2 size={16}/></button>}
  {pick&&<DrivePicker records={records} accept="image" notify={notify} onClose={()=>setPick(false)} onPick={f=>apply(f.id)}/>}
 </section>
}
