import {useEffect,useRef,useState,type KeyboardEvent,type PointerEvent} from 'react';

// The stored preference is independent of the screen so temporarily narrowing a
// window or opening the mobile drawer never overwrites a chosen desktop width.
const STORAGE_KEY='biin.navigation.v1';
const ICONS=72, MIN=202, MAX=340, DEFAULT=248;
type Preference={width:number; collapsed:boolean};
const clamp=(value:number,limit:number)=>Math.round(Math.min(limit,Math.max(MIN,value)));
const available=()=>clamp(window.innerWidth-584,MAX);

function read():Preference{
 try{
  const value=JSON.parse(localStorage.getItem(STORAGE_KEY)||'null');
  if(Number.isInteger(value?.width)&&typeof value.collapsed==='boolean'){
   return {width:clamp(value.width,MAX),collapsed:value.collapsed};
  }
 }catch{/* Layout still works when the browser blocks local storage. */}
 return {width:DEFAULT,collapsed:false};
}

export function useNavigationRail(){
 const [preference,setPreference]=useState(read);
 const [limit,setLimit]=useState(available);
 const [preview,setPreview]=useState<number|null>(null);
 const drag=useRef<{id:number;start:number;width:number;next:number}|null>(null);
 const width=preview??(preference.collapsed?ICONS:Math.min(preference.width,limit));
 const compact=width===ICONS;

 function commit(next:Preference){
  setPreference(next);
  try{localStorage.setItem(STORAGE_KEY,JSON.stringify(next))}catch{/* session only */}
 }
 function toggle(){commit({...preference,collapsed:!compact})}
 function setWidth(value:number){
  commit(value===ICONS?{...preference,collapsed:true}:{width:clamp(value,limit),collapsed:false});
 }
 function cancel(){
  drag.current=null;
  setPreview(null);
 }
 useEffect(()=>{
  const resize=()=>{cancel();setLimit(available())};
  window.addEventListener('resize',resize);
  window.addEventListener('blur',cancel);
  return ()=>{
   window.removeEventListener('resize',resize);
   window.removeEventListener('blur',cancel);
  };
 },[]);
 function begin(event:PointerEvent<HTMLDivElement>){
  if(event.button!==0||!event.isPrimary||drag.current)return;
  event.currentTarget.focus({preventScroll:true});
  event.currentTarget.setPointerCapture(event.pointerId);
  drag.current={id:event.pointerId,start:event.clientX,width,next:width};
  setPreview(width);
 }
 function resize(event:PointerEvent<HTMLDivElement>){
  const active=drag.current;
  if(!active||active.id!==event.pointerId)return;
  const target=active.width+event.clientX-active.start;
  // Leave a small dead band so the panel won't chatter around its snap point.
  active.next=target<(active.next===ICONS?158:132)?ICONS:clamp(target,limit);
  setPreview(active.next);
 }
 function end(event:PointerEvent<HTMLDivElement>){
  const active=drag.current;
  if(!active||active.id!==event.pointerId)return;
  if(active.next!==active.width)setWidth(active.next);
  cancel();
 }
 function key(event:KeyboardEvent<HTMLDivElement>){
  if(event.key==='Escape'&&drag.current){cancel();event.preventDefault();return}
  if(drag.current)return;
  const step=event.shiftKey?40:12;
  switch(event.key){
   case 'ArrowLeft':setWidth(width<=MIN?ICONS:width-step);break;
   case 'ArrowRight':compact?toggle():setWidth(width+step);break;
   case 'Home':setWidth(ICONS);break;
   case 'End':setWidth(limit);break;
   case 'Enter':case ' ':toggle();break;
   default:return;
  }
  event.preventDefault();
 }
 return {
  width,compact,toggle,dragging:preview!==null,
  separator:{
   'aria-valuemin':ICONS,'aria-valuemax':limit,'aria-valuenow':width,
   'aria-valuetext':compact?'仅显示图标':width+' 像素',
   onPointerDown:begin,onPointerMove:resize,onPointerUp:end,onLostPointerCapture:cancel,
   onPointerCancel:cancel,onDoubleClick:()=>commit({width:DEFAULT,collapsed:false}),onKeyDown:key,
  }
 };
}
