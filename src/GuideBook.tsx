import {ArrowUpRight,BookOpen,Clapperboard,ReceiptText,Sparkles,ArrowRight} from 'lucide-react';
import {chapters,allTopics} from './guideData';
import {GuideIllustration,pathFor} from './guideFigures';

const num=(n:number)=>String(n).padStart(2,'0');
const lookup=(id:string)=>allTopics.find(t=>t.id===id)!;
const pageFor=(id:string)=>num(allTopics.indexOf(lookup(id))+3);

export default function GuideBook({version}:{version:string}){
 return <>
  <section className="leaf cover">
   <header><span className="wordmark">BIIN <i/> 柏应</span><span>OPC　 /　 V{version}</span></header>
   <div className="cover-text">
    <span className="kicker"><BookOpen size={20}/>独立工作台</span>
    <h1>工作台使用指南</h1>
    <p>跟着示例做完一个项目<br/>从收到第一条需求，到核对最后一笔回款</p>
   </div>
   <div className="art">
    <svg className="loops" viewBox="0 0 800 400" aria-hidden="true">
     {Array.from({length:18},(_,i)=><path d={'M-20 '+(i*8+150)+' C 220 '+(-250+i*10)+', 500 '+(630-i*10)+', 820 '+(i*8+105)} key={i} stroke="#9dddd5" strokeWidth="1" opacity={.34} fill="none"/>)}
    </svg>
    <div className="tile note"><Sparkles/><div/><div/><div/></div>
    <div className="tile shoot"><Clapperboard/></div>
    <div className="tile cash"><ReceiptText/></div>
   </div>
   <div className="shortcuts">
    <a href="#index">查看目录<ArrowRight size={18}/></a>
    <a href="#intelligence">AI 能帮我做什么？<ArrowRight size={18}/></a>
    <a href="#first">第一次做项目<ArrowRight size={18}/></a>
   </div>
   <footer>图解手册　 /　 {chapters.length} 章 · {allTopics.length} 篇<span>示例数据仅供学习</span></footer>
  </section>
  <section className="leaf contents" id="index">
   <header><strong>BIIN　/　独立工作台</strong><span>使用指南　　 02</span></header>
   <h1>按你想做的事查找</h1>
   <p>点标题跳到对应页。每页底部都能返回目录。</p>
   <div className="columns">{[chapters.slice(0,4),chapters.slice(4)].map((list,i)=>
    <div key={i}>{list.map(section=>
     <section key={section.name}><h2><span>{num(chapters.indexOf(section)+1)}</span>{section.name}</h2>
      {section.topics.map(topic=><a key={topic.id} href={'#'+topic.id}><span>{topic.name}</span><i/>{pageFor(topic.id)}</a>)}
     </section>
    )}</div>)}</div>
  </section>
  {chapters.map((chapter,i)=>chapter.topics.map(t=>
   <section className="leaf lesson" id={t.id} key={t.id}>
    <header><strong>BIIN　/　独立工作台</strong><span>第 {num(i+1)} 章　 ·　{chapter.name}</span></header>
    <div className="lesson-title">
     <span className="kicker"><chapter.Icon size={17}/>{t.name}</span>
     <h1>{t.title}</h1>
     <p>{pathFor(t).join('　→　')}</p>
    </div>
    <div className="og34"><GuideIllustration topic={t} print/></div>
    <ol>{t.steps.map(([name,body,related],j)=>
      <li key={name}><b>{j+1}</b><div><h3>{name}{related&&<a href={'#'+related}>{lookup(related).name}　{pageFor(related)} <ArrowUpRight size={13}/></a>}</h3>
       <p>{body}</p></div></li>)}</ol>
    <aside><strong>{t.qa[0]}</strong><p>{t.qa[1]}</p></aside>
    <footer><a href="#index"><BookOpen size={15}/>返回目录</a><span>{pageFor(t.id)}　/　{allTopics.length+2}</span></footer>
   </section>
  ))}
 </>;
}
