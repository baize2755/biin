import {useEffect, useRef, useState, type ReactNode} from 'react';
import {createPortal} from 'react-dom';

type Thumb = {previewKind:string, mime?:string, base64?:string, text?:string};
type Peek = {left:number,top:number,width:number,height:number,image?:string,text?:string};

function placement(target: HTMLElement) {
  const r = target.getBoundingClientRect(), w = window.innerWidth, h = window.innerHeight;
  const width = Math.min(468, w - 32);
  const x = r.left - width - 12 >= 12 ? r.left - width - 12 :
    r.right + width + 24 <= w ? r.right + 12 : -1;
  const above = r.top > h - r.bottom;
  const height = Math.min(425, x >= 0 ? h - 32 : (above ? r.top : h - r.bottom) - 24);
  if (height < 135 || width < 160) return;
  return {width, height, left: x >= 0 ? x : Math.min(Math.max(16,r.left),w-width-16),
    top: x >= 0 ? Math.max(16,Math.min(h-height-16,(r.top+r.bottom-height)/2)) :
      above ? r.top-height-12 : r.bottom+12};
}

// Preserve native links, existing download actions and keyboard navigation.
// A short dwell avoids issuing requests as the pointer crosses a long ledger.
export default function AttachmentPeek({id,name,children}:{id:string,name:string,children:ReactNode}) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [active,setActive] = useState(false);
  const [view,setView] = useState<Peek>();
  useEffect(()=>{
    if (!active || !id || typeof (window as any).filmledger?.attachmentThumbnail !== 'function') return;
    let live=true;
    const dismiss = ()=>{ live=false;setActive(false);setView(undefined); };
    const key = (e:KeyboardEvent)=>{ if(e.key==='Escape') dismiss(); };
    const timer = window.setTimeout(async()=>{
      try {
        if(!live || !anchor.current) return;
        const result:Thumb=await (window as any).filmledger.attachmentThumbnail(id);
        if(!live || !anchor.current || document.hidden) return;
        const rect=placement(anchor.current);
        if(!rect) return;
        if(result.previewKind==='image' && result.mime==='image/jpeg' && result.base64 && result.base64.length<=350000)
          setView({...rect,image:'data:image/jpeg;base64,'+result.base64});
        else if(result.previewKind==='text' && result.text) setView({...rect,text:result.text.slice(0,420)});
      } catch { /* An old server or unsupported file leaves the link usable. */ }
    },220);
    window.addEventListener('keydown',key);
    window.addEventListener('scroll',dismiss,true);
    window.addEventListener('resize',dismiss);
    window.addEventListener('blur',dismiss);
    document.addEventListener('visibilitychange',dismiss);
    return ()=>{
      live=false; window.clearTimeout(timer);
      window.removeEventListener('keydown',key);
      window.removeEventListener('scroll',dismiss,true);
      window.removeEventListener('resize',dismiss);
      window.removeEventListener('blur',dismiss);
      document.removeEventListener('visibilitychange',dismiss);
    };
  },[active,id]);
  useEffect(()=>{ setView(undefined); },[id]);
  const close=()=>{setActive(false);setView(undefined)};
  return <span ref={anchor} className="attachment-peek" onMouseEnter={()=>setActive(true)}
    onFocus={()=>setActive(true)} onMouseLeave={close} onBlur={close} onClickCapture={close}>
    {children}
    {active && view && createPortal(<aside className="attachment-float" role="tooltip"
      style={{width:view.width, maxHeight:view.height, left:view.left, top:view.top}}>
      <div><strong>{name}</strong><small>{view.text?'正文摘录':/\.pdf$/i.test(name)?'第 1 页':'图片预览'}</small></div>
      {view.image ? <img src={view.image} alt={name} style={{maxHeight:view.height-69}} onError={close}/> :
        <p style={{maxHeight:view.height-69}}>{view.text}</p>}
    </aside>,anchor.current?.closest('dialog[open]') || document.body)}
  </span>;
}
