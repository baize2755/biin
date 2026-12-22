import {useEffect, useMemo, useRef, useState} from 'react';
import {ArrowLeft,ArrowRight,ArrowUpRight,BookOpen,ChevronDown,ChevronRight,CircleHelp,Copy,Download,Sparkles,Link2,ListFilter,Search,X} from 'lucide-react';
import {pages} from './guideContent';
import {chapters} from './guideData';
import {guideRoot,pathFor,GuideIllustration} from './guideFigures';

type GuideProps={onNavigate?:(name:string)=>void;allowed?:readonly string[]};
const normalize=(value:string)=>value.normalize('NFKC').toLowerCase().replace(/[\s，、/·“”「」?？。]/g,'');
const topics=chapters.flatMap((chapter,group)=>chapter.topics.map(topic=>({
 ...topic,group,
 primary:normalize([topic.name,topic.title,topic.keywords,pages[topic.page],topic.path].join(' ')),
 secondary:normalize([chapter.name,...topic.steps.flatMap(([a,b])=>[a,b]),...topic.qa].join(' '))
})));
const lookup=(id:string)=>topics.find(t=>t.id===id)??topics[0];
const number=(n:number)=>String(n+1).padStart(2,'0');
const memory='opc.guide.article';
const suggestions=['记线索','合伙','报销','备份'];
// The signed-in desktop bridge serves pages on loopback. Share only the
// configured remote HTTPS origin; never copy session, query or hash values.
function shareOrigin(){
 try{
  const local=['127.0.0.1','localhost','[::1]'].includes(location.hostname);
  const raw=local?(window as Window & {BAICE_PUBLIC_ORIGIN?:string}).BAICE_PUBLIC_ORIGIN:location.origin;
  if(!raw)return '';
  const loc=new URL(raw),host=loc.hostname;
  if(loc.protocol!=='https:'||loc.origin!==raw||!host.includes('.')||/^([0-9]+\.){3}[0-9]+$/.test(host)
    ||/(?:^|\.)(?:local|localhost|internal|lan)$/.test(host))return '';
  return loc.origin;
 }catch{return ''}
}
function Share({article,title}:{article:string;title:string}){
 const modal=useRef<HTMLDialogElement>(null);
 const [section,select]=useState(false);
 const [status,report]=useState('');
 const input=useRef<HTMLInputElement>(null);
 const base=shareOrigin();
 const href=base+guideRoot+(section?'#'+article:'');
 async function copy(){
  try{await navigator.clipboard.writeText(href);report('链接已复制，可以发送给同事了。')}
  catch{input.current?.select();report('链接已选中，请用系统的复制功能。')}
 }
 return <><button className="gm-share" type="button" onClick={()=>{select(false);report('');modal.current?.showModal()}}><Link2 size={16}/>分享指南</button>
  <dialog className="gm-dialog gm-share-box" aria-label="分享使用指南" ref={modal} onClick={e=>{if(e.target===modal.current)modal.current.close()}}>
   <div><strong>分享使用指南</strong><button type="button" aria-label="关闭分享" onClick={()=>modal.current?.close()}><X size={19}/></button></div>
   {base?<section>
    <p>收件人无需登录，只能看到通用教程和示例图。链接会显示工作台域名，请确认对方能访问此站点。</p>
    <fieldset><legend>打开位置</legend>
     <label><input type="radio" name="guide-share" checked={!section} onChange={()=>{select(false);report('')}}/>整本指南</label>
     <label><input type="radio" name="guide-share" checked={section} onChange={()=>{select(true);report('')}}/>当前这篇 · {title}</label>
    </fieldset>
    <input ref={input} className="gm-url" readOnly value={href} aria-label="指南外链" onFocus={e=>e.target.select()}/>
    <button className="gm-copy" type="button" onClick={copy}><Copy size={16}/>复制链接</button>
    <p role="status">{status}</p>
   </section>:<p>当前使用本机或内网地址。请导出 PDF 发给对方，或从已对外开放的 HTTPS 域名进入工作台后分享。</p>}
  </dialog>
 </>;
}

export default function OpcGuide({onNavigate,allowed}:GuideProps){
 const external=!onNavigate;
 const downloadPath=external||location.protocol==='filmledger:'?guideRoot+'manual.pdf':'/ledger/api/guide/manual.pdf';
 const [article,setArticle]=useState(()=>{
  if(external)return lookup(location.hash.slice(1)||'first').id;
  if(allowed?.includes('projects')&&!allowed.includes('overview')&&!allowed.includes('settings'))return 'member';
  try{return lookup(sessionStorage.getItem(memory)||'first').id}catch{return 'first'}
 });
 const topic=lookup(article);
 const [opened,setOpened]=useState(topic.group);
 useEffect(()=>{
  if(!external)return;
  const read=()=>{
   const t=lookup(location.hash.slice(1)||'first');
   setArticle(t.id);setOpened(t.group);setPrevious('');setQuery('');resume('');focusArticle();
  };
  window.addEventListener('hashchange',read);
  return ()=>window.removeEventListener('hashchange',read);
 },[external]);
 const [query,setQuery]=useState('');
 const [lastSearch,resume]=useState('');
 const [previous,setPrevious]=useState('');
 const panel=useRef<HTMLDivElement>(null);
 const input=useRef<HTMLInputElement>(null);
 const searching=!!query.trim();
 const matches=useMemo(()=>{
  const terms=query.trim().split(/[\s，、/]+/).map(normalize).filter(Boolean);
  if(!terms.length)return [];
  return topics.map(item=>{
   const scores=terms.map(s=>normalize(item.name).includes(s)?8:item.primary.includes(s)?5:normalize(item.qa[0]).includes(s)?3:item.secondary.includes(s)?1:0);
   return {item,score:scores.includes(0)?0:scores.reduce<number>((a,b)=>a+b,0)};
  }).filter(row=>row.score>0).sort((a,b)=>b.score-a.score).map(row=>row.item);
 },[query]);
 const {Icon}=chapters[topic.group];
 const next=topics[(topics.indexOf(topic)+1)%topics.length];
 function focusArticle(){
  requestAnimationFrame(()=>{
   const el=panel.current;
   if(!el)return;
   el.focus({preventScroll:true});
   const rect=el.getBoundingClientRect();
   if(rect.top<74||rect.top>window.innerHeight*.48)el.scrollIntoView({block:'start'});
  });
 }
 function choose(id:string,viaLink=false){
  if(searching)resume(query);
  else if(!viaLink)resume('');
  setPrevious(viaLink?article:'');
  setArticle(id);setOpened(lookup(id).group);setQuery('');
  if(external)history.pushState(null,'','#'+id);
  else try{sessionStorage.setItem(memory,id)}catch{}
  focusArticle();
 }
 function search(term:string){setQuery(term);input.current?.focus({preventScroll:true})}
 const canOpen=onNavigate&&(!allowed||allowed.includes(topic.page));
 const path=pathFor(topic);
 return <div className="og34">
  <div className="gm-top">
   <span><BookOpen size={18}/>OPC 工作台<span className="gm-sub">图解手册</span></span>
   <div><a href={downloadPath} download="BIIN-OPC-使用指南.pdf"><Download size={16}/>导出 PDF</a>
    <Share article={article} title={topic.name}/></div>
  </div>
  <div className="og34-hero">
   <svg className="og34-contours" aria-hidden="true" viewBox="0 0 560 200" preserveAspectRatio="xMidYMid slice">
    {Array.from({length:15},(_,i)=><ellipse key={i} cx={206+i*4} cy={181-i*2} rx={124+i*13} ry={33+i*5} transform="rotate(-34 214 127)"/>)}
   </svg>
   <div className="og34-intro">

    <h1>使用指南</h1>
    <button type="button" className="gm-ai" onClick={()=>choose('intelligence')}><Sparkles size={15}/>AI 能帮我做什么？<ArrowRight size={14}/></button>
   </div>
   <div className="og34-find">
    <div className="og34-field">
     <Search size={18} aria-hidden="true"/>
     <input ref={input} type="search" aria-label="搜索使用指南" value={query} placeholder="搜索任务、菜单或问题" maxLength={80}
      onChange={e=>setQuery(e.currentTarget.value)} onKeyDown={e=>{
       if(e.nativeEvent.isComposing)return;
       if(e.key==='Escape'){e.preventDefault();search('')}
       if(e.key==='Enter'&&matches.length){e.preventDefault();choose(matches[0].id)}
      }}/>
     {query&&<button type="button" aria-label="清除搜索" onClick={()=>search('')}><X size={16}/></button>}
    </div>
    <div className="og34-suggestions"><span>常用</span>{suggestions.map(s=><button key={s} type="button" onClick={()=>search(s)}>{s}</button>)}</div>
   </div>
  </div>
  {searching?<section className="og34-results" aria-label="指南搜索结果">
   <div className="og34-resulthead"><strong role="status">{matches.length?matches.length+' 条相关指南':'没有匹配的指南'}</strong><button type="button" onClick={()=>search('')}><ArrowLeft size={15}/>返回目录</button></div>
   {!matches.length?<div className="og34-none"><ListFilter size={27}/><p>试试用更短的词，例如「委托」「排期」或「开票」。</p></div>:
    matches.map(item=><button type="button" key={item.id} className="og34-result" onClick={()=>choose(item.id)}>
      <div><small>{chapters[item.group].name}　/　{item.name}</small><strong>{item.title}</strong><span>{item.qa[0]}</span></div><ArrowRight size={17}/>
    </button>)}
  </section>:<div className="og34-body">
   <nav className="og34-index" aria-label="指南目录">
    <div className="og34-label"><span>按任务查找</span><span>{topics.length} 篇</span></div>
    {chapters.map(({Icon:Group,name,topics:list},i)=><div key={name} className="og34-group">
     <button type="button" className="og34-grouphead" aria-expanded={i===opened} onClick={()=>setOpened(i===opened?-1:i)}>
      <Group size={17}/><span>{name}</span><ChevronDown size={15}/>
     </button>
     {i===opened&&<div className="og34-contents">
      {list.map(t=><button key={t.id} type="button" aria-current={t.id===article?'page':undefined} onClick={()=>choose(t.id)}>{t.name}</button>)}
     </div>}
    </div>)}
   </nav>
   <label className="og34-smallindex"><ListFilter size={16}/>指南目录<select aria-label="选择指南章节" value={article} onChange={e=>choose(e.target.value)}>
    {chapters.map(c=><optgroup key={c.name} label={c.name}>{c.topics.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>)}
   </select></label>
   <div className="og34-reader" ref={panel} tabIndex={-1} aria-label={topic.title}>
    <article className="og34-sheet" key={article}>
     <div className="og34-toolbar">
      <span><Icon size={15}/>{chapters[topic.group].name}<ChevronRight size={13}/>{topic.name}</span>
      {previous?<button type="button" onClick={()=>choose(previous)}><ArrowLeft size={14}/>返回上篇</button>:
       lastSearch?<button type="button" onClick={()=>search(lastSearch)}><ArrowLeft size={14}/>返回搜索</button>:null}
     </div>
     <h2>{topic.title}</h2>
     <div className="og34-route">
      <div>{path.map((part,i)=><span key={part}>{i>0&&<ChevronRight size={13}/>}{part}</span>)}</div>
      {canOpen?<button type="button" onClick={()=>onNavigate(topic.page)}>打开{pages[topic.page]}<ArrowUpRight size={15}/></button>:allowed?<small>当前账号未开放此入口</small>:null}
     </div>
     <GuideIllustration topic={topic}/>
     <ol className="og34-steps">
      {topic.steps.map(([name,body,related],i)=><li key={name}>
       <span className="og34-num" aria-hidden="true">{number(i)}</span>
       <div><h3>{name}</h3><p>{body}</p>
        {related&&<button type="button" onClick={()=>choose(related,true)}>{lookup(related).name}<ArrowRight size={14}/></button>}
       </div></li>)}
     </ol>
     {topic.id==='ai'&&<GuideIllustration topic={topic} variant="queue"/>}
     {topic.id==='lead'&&<GuideIllustration topic={topic} variant="material"/>}
     <details className="og34-faq">
      <summary><CircleHelp size={17}/><span>{topic.qa[0]}</span><ChevronDown size={16}/></summary>
      <p>{topic.qa[1]}</p>
     </details>
    </article>
    <div className="og34-after">
     <button type="button" onClick={()=>choose(article==='first'?'today':'first')}><BookOpen size={15}/>{article==='first'?'查看每日待办指南':'回到入门示例'}</button>
     <button type="button" onClick={()=>choose(next.id)}><small>下一篇</small>{next.name}<ArrowRight size={16}/></button>
    </div>
   </div>
  </div>}
 </div>
}
