import {useHomeText} from './HomeAmounts';
import React,{useEffect,useRef,useState} from 'react';
import {ChevronDown,LocateFixed,LoaderCircle,MapPin,Search,X} from 'lucide-react';

type Place={city:string,lat:number,lon:number};
type Catalog={cities:string[],places:Place[]};
type Forecast={city:string,temperature:number,condition:string,label:string,asOf:string};
type Brief={greeting:string,date:string,summary:string,canAsk:boolean,ai:boolean};
const auto='@nearby';
const clock=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const dayName=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'long',day:'numeric',weekday:'short'});
const isoDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'});

async function read<T>(path:string,signal:AbortSignal,ask=false):Promise<T>{
 const r=await window.filmledger.workspaceFetch('/ledger/api/mobile/'+path,{
  signal,cache:'no-store',mode:'same-origin',redirect:'error',
  ...(ask?{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}:{})
 });
 if(!r.ok)throw Error('unavailable');
 return r.json();
}

function nearest(coords:GeolocationCoordinates,places:Place[]){
 if(coords.accuracy>65000||coords.accuracy<0)return '';
 const rad=Math.PI/180;
 let selected='',best=65;
 for(const {city,lat,lon} of places){
  const a=Math.sin((lat-coords.latitude)*rad/2)**2+Math.cos(coords.latitude*rad)*Math.cos(lat*rad)*
    Math.sin((lon-coords.longitude)*rad/2)**2;
  const distance=12742*Math.asin(Math.sqrt(a));
  if(distance<=best){best=distance;selected=city}
 }
 return selected;
}

function Sky({condition}:{condition:string}){
 return <span className={'bw-sky sky-'+condition} aria-hidden="true">
   <i className="sky-sun"/><i className="sky-cloud"/>
   {['rain','storm','snow'].includes(condition)&&<i className="sky-drops">{[0,1,2,3,4].map(n=><i key={n}/>)}</i>}
 </span>
}

function Weather({account}:{account:string}){
 const key='biin.weather.v1.'+account;
 const [selected,select]=useState(()=>{try{return account?localStorage.getItem(key)||'':''}catch{return ''}});
 const [catalog,setCatalog]=useState<Catalog>(),[query,search]=useState(''),[notice,inform]=useState('');
 const [report,setReport]=useState<Forecast>(),[pending,waiting]=useState(false);
 const modal=useRef<HTMLDialogElement>(null);
 const current=useRef<AbortController|null>(null),catalogRequest=useRef<AbortController|null>(null);
 const permissionCleanup=useRef<(()=>void)|null>(null);
 const save=(choice:string)=>{
  select(choice);
  if(account)try{if(choice)localStorage.setItem(key,choice);else localStorage.removeItem(key)}catch{}
 };
 function stop(){
  current.current?.abort();
  current.current=null;
  waiting(false);
 }
 function clearChoice(message=''){
  stop();permissionCleanup.current?.();save('');setReport(undefined);inform(message);
 }
 function watchPermission(permission:PermissionStatus){
  permissionCleanup.current?.();
  const changed=()=>{
   if(permission.state!=='granted')clearChoice('定位未授权，请重新允许或手动选城市。');
  };
  permission.addEventListener?.('change',changed);
  permissionCleanup.current=()=>{
   permission.removeEventListener?.('change',changed);
   permissionCleanup.current=null;
  };
 }
 async function update(choice:string,explicit=false){
  stop();
  // A manual selection must disable future automatic lookups even if weather is offline.
  if(explicit&&choice!==auto){permissionCleanup.current?.();save(choice)}

  const controller=new AbortController();
  current.current=controller;
  const {signal}=controller;
  waiting(true);inform('');setReport(undefined);
  try{
   let city=choice;
   if(choice===auto){
    if(document.hidden)return;
    if(!navigator.geolocation||!window.isSecureContext)throw Error('此浏览器无法定位，请手动选城市。');
    if(!explicit){
     const permission=await navigator.permissions?.query({name:'geolocation'}).catch(()=>null);
     if(signal.aborted||document.hidden)return;
     if(permission?.state!=='granted'){clearChoice('定位未授权，请重新允许或手动选城市。');return}
     watchPermission(permission);
    }
    if(signal.aborted)return;
    const position=await new Promise<GeolocationPosition>((resolve,reject)=>{
     navigator.geolocation.getCurrentPosition(resolve,()=>reject(Error('定位未成功，可手动选城市或在系统设置中允许定位。')),
       {enableHighAccuracy:false,timeout:9000,maximumAge:300000});
    });
    if(signal.aborted||document.hidden)return;
    if(explicit){
     const permission=await navigator.permissions?.query({name:'geolocation'}).catch(()=>null);
     if(signal.aborted||document.hidden)return;
     if(permission?.state==='denied'){clearChoice('定位未授权，请手动选城市。');return}
     if(permission?.state==='granted')watchPermission(permission);
    }
    const places=catalog||await read<Catalog>('weather',signal);
    if(signal.aborted||document.hidden)return;
    city=nearest(position.coords,places.places);
    if(!city)throw Error('附近没有支持的城市，请手动选择。');
   }
   if(signal.aborted||(explicit&&!modal.current?.open))return;
   const result=await read<Forecast>('weather?city='+encodeURIComponent(city),signal);
   if(!signal.aborted&&(!explicit||modal.current?.open)){
    setReport(result);save(choice);
    if(explicit)modal.current?.close();
   }
  }catch(error){
   if(signal.aborted)return;
   const message=(error as Error).message;
   inform(/^(定位|此浏览器|附近)/.test(message)?message:'暂时未取得天气，请稍后再试。');
  }finally{if(!signal.aborted){current.current=null;waiting(false)}}
 }
 function open(){
  search('');
  modal.current?.showModal();
  if(catalog)return;
  catalogRequest.current?.abort();
  const request=new AbortController();
  catalogRequest.current=request;
  read<Catalog>('weather',request.signal).then(value=>{
   if(!request.signal.aborted)setCatalog(value);
  }).catch(()=>{if(!request.signal.aborted)inform('未取得城市列表，请确认工作台已更新。')});
 }
 useEffect(()=>{
  let last=document.hidden?0:Date.now();
  const refresh=()=>{
   if(document.hidden){
    if(current.current){stop();last=0}
    return;
   }
   if(!selected||current.current||Date.now()-last<15*60000||modal.current?.open)return;
   last=Date.now();void update(selected);
  };
  const timer=setInterval(refresh,60000);
  document.addEventListener('visibilitychange',refresh);
  return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',refresh)};
 },[selected]);
 useEffect(()=>{
  if(selected&&!document.hidden)void update(selected);
  return ()=>{current.current?.abort();catalogRequest.current?.abort();permissionCleanup.current?.()};
 },[]);
 const cities=catalog?.cities.filter(city=>city.includes(query.trim().replace(/市$/,'')))||[];
 return <>
  <button className="bw-weather" onClick={open} aria-haspopup="dialog" title="天气与城市">
   <Sky condition={report?.condition||'default'}/>
   <span>{report?<><b>{report.temperature}°C</b><small>{report.city} · {report.label}</small></>:
    <><b>{pending?'获取中…':notice?'天气暂缺':'天气'}</b><small><MapPin/>{notice?'重新选择':'选择城市'}</small></>}</span>
   <ChevronDown/>
  </button>
  <dialog ref={modal} className="bw-places" aria-label="天气与城市" onClose={()=>{
    if(modal.current?.open)return;
    catalogRequest.current?.abort();
    stop();
  }}>
   <div className="bw-label"><h2>天气与城市</h2><button aria-label="关闭天气设置" onClick={()=>modal.current?.close()}><X/></button></div>
   <p>仅在前台定位，坐标留在本机。向工作台发送附近的城市名，天气服务只接收城市中心坐标。</p>
   <button className="bw-locate" disabled={pending} onClick={()=>update(auto,true)}><LocateFixed/>{pending?'正在获取…':'使用当前位置'}</button>
   {notice&&<p role="status">{notice}</p>}
   <label><Search/><input type="search" placeholder="搜索城市" aria-label="搜索城市" value={query} onChange={e=>search(e.target.value)}/></label>
   <div className="bw-city-list">
    {cities.map(city=><button key={city} aria-pressed={city===selected} disabled={pending} onClick={()=>update(city,true)}>{city}</button>)}
    {catalog&&!cities.length&&<p>没有匹配的城市，请试试附近的城市。</p>}
   </div>
   <div className="bw-label">{report&&<small>{selected===auto?'自动 · ':''}{report.city} · 北京时间 {clock.format(new Date(report.asOf))} 预报</small>}
    {selected&&<button onClick={()=>{clearChoice();modal.current?.close()}}>关闭天气</button>}</div>
   <small>MET Norway · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a> · 气温取整，天气简译</small>
  </dialog>
 </>;
}

export function TodayAssistant({account,alert,cycle}:{account:string,alert:React.ReactNode,cycle:number}){
 const [brief,setBrief]=useState<Brief>(),[pending,waiting]=useState(false),[failed,setFailed]=useState(false);
 const [now,setNow]=useState(()=>new Date());
 const request=useRef<{controller:AbortController,ask:boolean}|null>(null);
 async function refresh(ask=false){
  // A timer or visibility event must never cancel a user-initiated generation.
  if(request.current?.ask)return;
  request.current?.controller.abort();
  const controller=new AbortController();
  request.current={controller,ask};
  waiting(ask);setFailed(false);
  try{
   const value=await read<Brief>('brief',controller.signal,ask);
   if(controller.signal.aborted)return;
   const time=new Date();
   setNow(time);
   if(value.date!==isoDay.format(time)||(ask&&!value.ai))throw Error('unavailable');
   setBrief(value);
  }catch{
   if(!controller.signal.aborted){if(!ask)setBrief(undefined);setFailed(true)}
  }finally{
   if(request.current?.controller===controller){request.current=null;waiting(false)}
  }
 }
 useEffect(()=>{void refresh()},[cycle]);
 useEffect(()=>{
  const tick=()=>{
   if(document.hidden)return;
   setNow(new Date());
   void refresh();
  };
  const timer=setInterval(tick,5*60000);
  document.addEventListener('visibilitychange',tick);
  return ()=>{request.current?.controller.abort();request.current=null;clearInterval(timer);document.removeEventListener('visibilitychange',tick)};
 },[]);
 const display=useHomeText();
 const data=brief?.date===isoDay.format(now)?brief:undefined;
 return <header className="bw-morning">
  <div className="bw-heading-line">
   <div><div className="bw-date">{dayName.format(now).replace('周',' · 周')}</div><h1>{data?.greeting||'你好'}</h1></div>{alert}
  </div>
  <div className="bw-assistant-text">
   <svg viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="bw-star"><stop stopColor="#089cce"/><stop offset="1" stopColor="#8258ef"/></linearGradient></defs>
    <path fill="url(#bw-star)" d="M13 3Q14 16 26 17Q14 18 13 31Q12 18 0 17Q12 16 13 3M25 0Q26 6 32 7Q26 8 25 14Q24 8 18 7Q24 6 25 0"/></svg>
   <div aria-live="polite">{display(data?.summary||'')||(failed?'今日简报暂不可用，请稍后刷新。':'正在整理今天的安排…')}
   {data?.canAsk&&<button disabled={pending} onClick={()=>refresh(true)} title="由豆包根据汇总数量提供建议，使用中台服务时会消耗额度">{pending?<><LoaderCircle className="spin"/>整理中</>:data.ai?'AI 更新':'AI 简报'}</button>}
   {failed&&data&&<small>暂时未能生成，已保留原简报。</small>}</div>
  </div>
  <Weather account={account}/>
 </header>;
}
