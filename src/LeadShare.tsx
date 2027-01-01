import {useEffect,useSyncExternalStore} from 'react';
import {Inbox, X} from 'lucide-react';

type Packet={files:File[];text:string;error?:string};
let staged:Packet|null=null;
let user:string|undefined;
let expiry:number|undefined;
const listeners=new Set<()=>void>();
function subscribe(listener:()=>void){listeners.add(listener);return ()=>{listeners.delete(listener)}}
function update(packet:Packet|null){
 if(expiry!==undefined)window.clearTimeout(expiry);
 staged=packet;
 if(staged)expiry=window.setTimeout(discardShare,3600000);
 for(const listener of listeners)listener();
}
export function discardShare(){update(null)}
export function useLeadShare(){return useSyncExternalStore(subscribe,()=>staged,()=>null)}
function receive(){
 if(typeof window==='undefined'||!['/ledger/','/ledger/index.html'].includes(location.pathname))return;
 const hash=new URLSearchParams(location.hash.slice(1));
 let ticket=hash.get('lead-share');
 try{
  ticket=ticket||sessionStorage.getItem('biin-lead-ticket');
  sessionStorage.removeItem('biin-lead-ticket');
 }catch{}
 if(!ticket||!/^(?:invalid|[0-9a-f-]{36})$/.test(ticket))return;
 if(hash.has('lead-share'))history.replaceState(null,'',location.pathname+location.search);
 const failure=(error:string)=>update({text:'',files:[],error});
 if(ticket==='invalid'){failure('未接收本次分享。支持 8 份以内的截图或文档，单份 8 MB，合计 24 MB。');return}
 const expired=()=>failure('分享已过期，请重新分享或从本机选择文件。');
 const worker=navigator.serviceWorker?.controller;
 if(!worker){expired();return}
 const {port1,port2}=new MessageChannel();
 const timer=window.setTimeout(()=>{port1.close();expired()},4500);
 port1.onmessage=e=>{
  window.clearTimeout(timer);port1.close();
  const input=e.data;
  if(!input||typeof input.text!=='string'||!Array.isArray(input.files)){expired();return}
  update({text:input.text,files:input.files});
 };
 worker.postMessage({type:'biin-lead-share',id:ticket},[port2]);
 window.addEventListener('pagehide',()=>{window.clearTimeout(timer);port1.close();discardShare()},{once:true});
}
receive();

export default function LeadShareNotice({account,allowed,open}:{account:string;allowed:boolean;open:()=>void}){
 const share=useLeadShare();
 useEffect(()=>{
  if(!share)return;
  if(user&&user!==account){discardShare();return}
  user=account;
 },[account,share]);
 if(!share||(user&&user!==account))return null;
 return <aside className="sl-inbox" role="status">
  <Inbox size={21}/><div><strong>{share.error||'有一组材料等待导入'}</strong>
   {!share.error&&<p>{allowed?'只在本机临时保留，确认后再导入工作室。':'当前账号没有内部材料权限，请使用有权限的账号重新分享。'}</p>}
  </div>
  {!share.error&&allowed&&<button className="button primary" type="button" onClick={open}>核对并记线索</button>}
  <button className="icon-button" type="button" onClick={discardShare} aria-label="清除本机分享"><X size={18}/></button>
 </aside>;
}
