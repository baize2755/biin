import {createContext,useContext,useEffect,useState} from 'react';
import {Eye,EyeOff} from 'lucide-react';

// The preference belongs to one origin/actor. Never persist the actual amounts.
export const HomeAmountsHidden=createContext(false);
export function useHomePrivacy(account:string){
 const key='biin.home.hideAmounts.'+account;
 const read=()=>{try{return localStorage.getItem(key)==='1'}catch{return false}};
 const [hidden,set]=useState(read);
 useEffect(()=>{
  function changed(e:StorageEvent){if(e.key===key||e.key===null)set(read())}
  window.addEventListener('storage',changed);
  return ()=>window.removeEventListener('storage',changed);
 },[key]);
 const label=hidden?'显示首页金额':'隐藏首页金额';
 const toggle=()=>{
  set(!hidden);
  try{localStorage.setItem(key,hidden?'0':'1')}catch{/* private browsing */}
 };
 return {hidden,button:<button className="bw-eye" type="button" onClick={toggle} title={label} aria-label={label}>
  {hidden?<EyeOff aria-hidden="true"/>:<Eye aria-hidden="true"/>}
 </button>};
}

export function useHomeText(){
 const hidden=useContext(HomeAmountsHidden);
 return (value:string)=>hidden?value?.replace(/(?:[¥￥$]|人民币|CNY|RMB)\s*[-+−]?\s*[\d,，]+(?:\.\d+)?(?:\s*[万亿]?元)?|[-+−]?\d[\d,，]*(?:\.\d+)?\s*[万亿]?元|[-+−]?\d[\d,，]*\.\d{2}(?!\d)/gi,'••••'):value;
}
