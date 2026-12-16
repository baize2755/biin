// All assets must be supplied by the publisher. The page has no runtime, analytics or CDN dependencies.
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const titles={hero:'首页',about:'关于我们',works:'精选作品',services:'服务能力',contact:'联系合作',text:'',media:'',solutions:'业务方案',link:'',deck:'公司介绍'};
const subtitles={hero:'',about:'About',works:'Selected work',solutions:'What we do',deck:'Studio profile',services:'Services',contact:'Get in touch',text:'',media:''};
const digits=i=>String(i).padStart(2,'0');
const paragraph=s=>s?'<p>'+escape(s)+'</p>':'';
const art=()=>'<div class="art" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span><span></span></div>';
const currency=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:2});
const blank='target="_blank" rel="noopener noreferrer"';
export function sitePolicy(offline=false){
 const src=offline?"'self' file:":"'self'";
 return `default-src 'none'; img-src ${src} data:; media-src ${src}; frame-src ${src}; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'`;
}
export function renderWebsite(site,assetUrl,{offline=false,slideUrl=id=>assetUrl(id)+'/slides'}={}){
 const {sections,theme,accent}=site;
 const name=escape(site.name);
 const links=sections.map((s,i)=>s.type!=='hero'&&titles[s.type]?`<a href="#s${i}">${escape(s.title||titles[s.type])}</a>`:'').join('');
 const count=sections.find(s=>s.type==='works')?.items.length||0;
 const carousel=site.workLayout==='reel'&&count>1;
 const brand=site.logo?`<img src="${escape(assetUrl(site.logo.id))}" alt="${site.logoOnly?name:''}">${site.logoOnly?'':name}`:'<i></i>'+name;
 const contactIndex=sections.findIndex(s=>s.type==='contact');
 function media(photo,label,cover='',linkImage=false,lazy=false){
   const src=photo?escape(assetUrl(photo.id)):escape(cover);
   if(!src)return art();
   if(photo?.video)return `<video controls playsinline preload="metadata" aria-label="${escape(label)}" src="${src}"${cover?' poster="'+escape(cover)+'"':''}>请使用支持视频播放的浏览器。</video>`;
   const img=`<img src="${src}" alt="${escape(label)}" decoding="async"${lazy?' loading="lazy"':''}>`;
   return linkImage&&photo?`<a class="zoom" href="${src}" ${blank} aria-label="查看大图 ${escape(label)}">${img}</a>`:img;
 }
 function work(w,i){
   const title=escape(w.title),url=escape(w.url);
   let thumbnail=media(w.photo,w.title,w.cover,!url,true);
   if(url&&!w.photo?.video)thumbnail=`<a href="${url}" ${blank} tabindex="-1" aria-hidden="true">${thumbnail}</a>`;
   const badge=w.label?`<a href="#offer-${w.solutionIndex}" class="job-tag">${escape(w.label)}</a>`:'';
   const controls=carousel?`<div class="pager"><a href="#case-${(i+count-1)%count}" aria-label="上一件">←</a>${digits(i+1)} / ${digits(count)}<a href="#case-${(i+1)%count}" aria-label="下一件">→</a></div>`:'';
   return `<article class="work" id="case-${i}"><div class="screen">${thumbnail}</div><div class="caption"><small>${digits(i+1)}</small>
   <div>${badge}<h3>${url?`<a href="${url}" ${blank}>${title} ↗</a>`:title}</h3>${paragraph(w.description)}</div>${controls}</div></article>`;
 }
 function solution(o,i) {
   const target=o.workIndex>=0?'#case-'+o.workIndex:contactIndex!==-1?'#s'+contactIndex:'';
   const link=target?`<a href="${target}">${o.workIndex>=0?'查看相关案例':'洽谈合作'} ↘</a>`:'';
   const picture=o.photo?`<div class="offer-img">${media(o.photo,o.name,'',true,true)}</div>`:'';
   return `<article id="offer-${i}" class="offer">${picture}<div><small>${digits(i+1)}</small><h3>${escape(o.name)}</h3>${paragraph(o.description)}</div>${link}</article>`;
 }
 function deck(s) {
   const pdf=s.doc.ext==='pdf'?s.doc:s.pdf;
   const doc=escape(assetUrl(s.doc.id));
   const reader=pdf?escape(assetUrl(pdf.id)):s.doc.ext==='pptx'?escape(slideUrl(s.doc.id)):'';
   const size=s.doc.size<1048576?Math.ceil(s.doc.size/1024)+' KB':(s.doc.size/1048576).toFixed(1)+' MB';
   const format=s.doc.ext.toUpperCase();
   const preview=reader?`<a class="file-action" href="${reader}" ${blank}>${pdf?'查看 PDF':'PPTX 图文简读'} ↗</a>`:'';
   const inline=pdf&&!offline?`<details class="pdf"><summary>在本页阅读</summary><iframe title="公司介绍 PDF" src="${reader}#view=FitH" loading="lazy" referrerpolicy="no-referrer"></iframe><p>若浏览器不支持内嵌 PDF，可在新窗口查看或下载。</p></details>`:'';
   return `<div class="deck-actions">${preview}<a download="company-profile.${s.doc.ext}" class="file-action" href="${doc}">下载 ${format} ↓<small>${size}</small></a></div>${inline}`;
 }
 function service(a){
   const price=a.price===undefined?'':a.price?'¥'+currency.format(a.price/100)+(a.unit?' / '+escape(a.unit):''):'面议';
   return `<li><span>${escape(a.group)}</span><div><h3>${escape(a.name)}</h3>${paragraph(a.scope)}</div>${price?'<strong>'+price+'</strong>':''}</li>`;
 }
 function block(s,i){
   const id='s'+i, title=escape(s.title||titles[s.type]), sub=subtitles[s.type];
   const heading=title?`<h2>${title}${sub?'<small lang="en">'+sub+'</small>':''}</h2>`:'';
   const text=paragraph(s.text);
   let content='';
   switch(s.type){
    case 'hero':{
      const portrait=s.avatar||s.icon?media(s.avatar,'',s.icon):'';
      const identity=portrait||s.city?`<div class="identity">${portrait}<span>${escape(s.city)}</span></div>`:'';
      const action=contactIndex!==-1?`<a class="button" href="#s${contactIndex}">洽谈合作 <span>↘</span></a>`:'';
      const picture=s.reel?`<video controls playsinline preload="metadata" aria-label="${title}" src="${escape(assetUrl(s.reel.id))}"${s.photo?' poster="'+escape(assetUrl(s.photo.id))+'"':''}>请使用支持视频播放的浏览器。</video>`:media(s.photo,s.title);
      content=`<div class="lead">${identity}<h1>${title}</h1>${text}${action}</div><div class="visual">${picture}</div>`;
      break;
    }
    case 'works':content=heading+text+`<div class="gallery${carousel?' reel':''}"${carousel?' tabindex="0" aria-label="可左右滑动的案例"':''}>`+s.items.map(work).join('')+'</div>';break;
    case 'solutions':content=heading+text+'<div class="offer-grid">'+s.items.map(solution).join('')+'</div>';break;
    case 'link':content=`<a href="${escape(s.url)}" ${blank} class="outside"><div><h2>${title||escape(s.host)}</h2>${text}</div><b>${escape(s.caption||'前往主页')} <span>↗</span></b></a>`;break;
    case 'deck':content=heading+text+deck(s);break;
    case 'services':content=heading+text+'<ul>'+s.items.map(service).join('')+'</ul>';break;
    case 'contact':{
      const email=s.email?`<a href="mailto:${escape(encodeURIComponent(s.email).replace('%40','@'))}">${escape(s.email)} ↗</a>`:'';
      const number=s.phone.replace(/[^0-9+]/g,'');
      const phone=number?`<a href="tel:${number}">${escape(s.phone)} ↗</a>`:escape(s.phone);
      content=heading+`<div>${text}<address>${email}${phone}</address></div>`;break;
    }
    case 'about':case 'text':content=heading+text;break;
    case 'media':content=heading+'<figure>'+media(s.photo,s.title,'',true,true)+text+'</figure>';break;
   }
   const kind=s.type==='text'&&heading?'text titled':s.type;
   return `<section id="${id}" class="${kind}">${content}</section>`;
 }
 return `<!doctype html>
<html lang="zh-CN" data-motion="${site.motion===false?'off':'soft'}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${sitePolicy(offline)}">
<meta name="referrer" content="no-referrer"><meta name="robots" content="noindex,nofollow,noarchive">
<title>${name}</title><style>:root{--accent:${accent}}${css}${experience}</style></head>
<body class="${theme}" id="top"><header><a class="brand" href="#top">${brand}</a><nav>${links}</nav></header>
<main>${sections.map(block).join('\n')}</main>
<footer><span>© ${name}</span><a href="#top">回到顶部 ↑</a></footer></body></html>`;
}
const css=`
*{box-sizing:border-box}
html{scroll-behavior:smooth;scroll-padding-top:22px}
body{--bg:#f8f6ee;--ink:#20241f;--muted:#66685d;--line:#24220f30;--radius:2px;--display:Georgia,"Songti SC",STSong,SimSun,serif;--space:clamp(52px,7.3vw,116px);color:var(--ink);background:var(--bg);margin:auto;width:min(89%,1420px);font:17px/1.6 "Helvetica Neue",Arial,"PingFang SC","Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
.noir{--bg:#101111;--ink:#f7f8f4;--muted:#a3a7a1;--line:#ffffff38;--radius:6px;--display:inherit}
.studio{--bg:#fff;--ink:#131d2c;--muted:#515969;--line:#12141829;--radius:24px;--display:inherit}
a{color:inherit;text-decoration:none}a:hover{text-decoration:underline;text-underline-offset:.22em}
:focus-visible{outline:3px solid currentColor;outline-offset:4px}
header,footer,.brand,nav,.button,.identity,h2,.caption{display:flex;align-items:center;gap:16px}
header,footer{justify-content:space-between;padding:26px 0;gap:20px 40px;flex-wrap:wrap}
footer{font-size:14px;border-top:1px solid var(--line)}.brand{font-size:20px;font-weight:700;gap:10px;max-width:100%}
i{width:23px;aspect-ratio:1;flex:none;display:block;border-radius:50% 50% 0;background:var(--accent);transform:rotate(-20deg);box-shadow:inset 0 0 0 1px var(--line)}
nav{flex-wrap:wrap;font-size:14px;gap:15px 32px}nav a{max-width:14em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
section{border-top:1px solid var(--line);padding:var(--space) 0}
h1,h2,h3,p,figure,ul{margin:0}h1,h2{font-family:var(--display);line-height:1.15;text-wrap:balance}
h1{font-size:clamp(50px,6.1vw,106px);letter-spacing:-.04em}h2{font-size:clamp(30px,3.2vw,48px);flex-wrap:wrap;align-items:baseline}
small{font:normal 12px/1.4 "SFMono-Regular",Consolas,monospace;text-transform:uppercase;letter-spacing:.1em;color:var(--muted)}
h3{font-size:clamp(20px,1.6vw,26px);line-height:1.4}
p{white-space:pre-wrap;line-height:1.87;color:var(--muted)}h2+p{margin-top:18px}.hero{display:grid;grid-template-columns:1fr 1.06fr;align-items:center;gap:4%;padding:clamp(26px,4vw,70px) 0}
.hero>*{min-width:0}.lead{padding:30px 0}.lead p{font-size:clamp(18px,1.6vw,26px);margin-top:24px;line-height:1.65}
.identity{margin-bottom:24px;gap:12px;font-size:14px;font-weight:600}
.identity img{width:54px;height:54px;border-radius:50%;object-fit:cover}
.button{background:var(--ink);color:var(--bg);display:inline-flex;margin-top:38px;padding:12px 22px;border-radius:60px;font-size:16px}
.button span{font-size:20px;transition:transform .3s}.button:hover span{transform:translate(3px,3px)}
img,video{display:block;width:100%;max-width:100%}video{background:#08090a;max-height:85vh}
.visual,.screen,figure img,figure video{overflow:hidden;border-radius:var(--radius)}
.visual{height:clamp(400px,41vw,680px)}.visual img,.screen img{height:100%;object-fit:cover}
.art{position:relative;overflow:hidden;isolation:isolate;height:100%;background:linear-gradient(140deg,#0001,transparent 45%,#0006),var(--accent)}
.art span{position:absolute;top:-2%;left:8%;width:82%;height:135%;border-radius:50%;transform:rotate(33deg);background:linear-gradient(110deg,#fffb,transparent 50%,#03081530 70%,#fff7);box-shadow:0 4px 40px #00182730}
.art span:nth-child(2){left:18%;top:-6%}.art span:nth-child(3){left:28%;top:-10%}.art span:nth-child(4){left:38%;top:-14%}.art span:nth-child(5){left:48%;top:-18%}.art span:nth-child(6){left:58%;top:-22%}
.gallery{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:52px 2.4vw;margin-top:38px}
.work:only-child{grid-column:1/-1}.screen{aspect-ratio:16/10;background:#0001}.screen a,.screen video{display:block;height:100%}
.screen img{transition:transform .55s ease}.screen a:hover img{transform:scale(1.035)}
.work:nth-child(3n+2) .art{transform:rotate(180deg);filter:saturate(.65)}.work:nth-child(3n+3) .art{transform:scaleX(-1)}
.caption{margin-top:18px;align-items:baseline}.caption p,li p{font-size:16px;margin-top:8px}
ul{padding:0;margin-top:36px}li{list-style:none;border-top:1px solid var(--line);display:grid;grid-template-columns:20% 1fr auto;gap:16px;align-items:baseline;padding:25px 0}
li span{color:var(--muted);font-size:15px}li strong{font-size:18px;font-weight:500}
.about,.contact,.text.titled{display:grid;grid-template-columns:35% 1fr;gap:28px;align-items:start}
.about p,.text p,.contact p{font-size:clamp(18px,1.55vw,24px);margin:0;max-width:46em;color:inherit}
address{font-style:normal}address a{display:block;max-width:100%;width:fit-content;font-size:clamp(24px,3vw,50px);letter-spacing:-.025em;border-bottom:2px solid var(--accent);margin-top:18px}
h2+figure{margin-top:32px}figure p{margin-top:16px}figure img{max-height:85vh;object-fit:contain}
.noir .hero{display:flex;flex-direction:column;align-items:stretch;gap:28px;padding-top:0}
.noir .visual{height:clamp(320px,40vw,650px);order:-1;border-radius:0}
.noir .lead{display:flex;gap:16px 4%;align-items:center;flex-wrap:wrap;padding:0}
.noir .lead p{flex:1 0 30%;min-width:min(100%,240px);margin:0}.noir .button{margin-top:0}.noir .identity{flex-basis:100%;margin:0}
.noir .gallery{gap:46px 12px}.noir .screen{aspect-ratio:16/9}
.studio .hero{border:0;padding:clamp(24px,4vw,76px);background:#f3f5f7;background:color-mix(in srgb,var(--accent) 10%,white);border-radius:32px;margin-bottom:calc(var(--space)*.2)}
.studio .hero+section{border-top:0;padding-top:calc(var(--space)*.62)}
.studio .visual{height:clamp(320px,36vw,550px)}.studio li{border:0;padding:26px;border-radius:var(--radius);background:#f5f6f8;margin-top:10px}
@media(max-width:760px){
body{width:90%;font-size:16px}header{padding:20px 0;gap:16px}nav{font-size:13px;gap:10px 18px}
.hero,.about,.contact,.text.titled,.gallery{grid-template-columns:minmax(0,1fr);gap:26px}
.lead{padding:8px 0}.button{margin-top:22px}.visual,.noir .visual,.studio .visual{height:clamp(240px,74vw,480px)}
.noir .lead{display:block}.noir .identity{margin-bottom:18px}.noir .lead p,.noir .button{margin-top:20px}
.studio .hero{padding:20px}.studio h1{font-size:42px}
.gallery{row-gap:36px}.gallery,ul{margin-top:24px}.caption{gap:10px}
li{grid-template-columns:1fr;gap:8px}.studio li{padding:20px}li>span:empty{display:none}
}
.visual,.studio .visual,.noir .visual{height:auto;align-self:center;width:100%;max-height:none}
.visual img{height:auto;max-height:72vh;object-fit:contain}
.lead p{text-wrap:pretty}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}*{transition:none!important}}
`;


const experience=`
header{padding:24px 0}
.brand img{height:44px;width:auto;max-width:min(32vw,175px);object-fit:contain}
.brand{min-width:0;line-height:1.28}
.brand i{width:22px}
nav{gap:12px 28px}
nav a{position:relative;padding:5px 0}
nav a:after{content:"";position:absolute;inset:auto 0 2px;height:2px;background:var(--accent);transform:scaleX(0);transform-origin:left;transition:transform .2s ease-out}
nav a:hover{text-decoration:none}
nav a:is(:hover,:focus-visible):after{transform:scaleX(1)}
.visual .art{height:auto;aspect-ratio:1.34/1}
.visual video{max-height:69vh;border-radius:inherit}
.noir .visual .art{aspect-ratio:2.36/1}
.noir .hero h1{font-size:clamp(56px,9vw,146px);font-weight:570}
.noir .hero .lead{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;column-gap:16px}
.noir .lead :is(h1,p,.identity){grid-column:1}.noir .lead .button{justify-self:start}
.paper{--radius:4px}
.paper .hero{grid-template-columns:minmax(0,1fr) minmax(0,1.35fr)}
.paper .lead h1{line-height:1.12}
.hero .visual{position:relative}
.offer-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(276px,100%),1fr));gap:44px 30px;margin-top:40px}
@media(min-width:650px) and (max-width:1341px){.offer-grid:has(>.offer:nth-child(4):last-child){grid-template-columns:repeat(2,minmax(0,1fr))}}
.offer{padding-top:20px;border-top:1px solid var(--line);display:flex;flex-direction:column;gap:14px;transition:border-color .2s ease}
.offer:hover,.offer:target{border-color:var(--accent)}
.offer small{display:block;font-size:13px;color:var(--muted);letter-spacing:0}
.offer h3{margin-top:8px;font-size:clamp(23px,1.95vw,35px);font-weight:620}
.offer p{font-size:16px;margin-top:8px;line-height:1.72}
.offer>a{font-size:15px;width:fit-content;padding:6px 0;margin-top:auto;border-bottom:2px solid var(--accent)}
.offer-img{aspect-ratio:16/9;overflow:hidden;border-radius:calc(var(--radius)*.65)}
.offer-img a{display:block;height:100%}
.offer-img img{width:100%;height:100%;object-fit:cover;transition:transform .45s ease}
.offer:hover img{transform:scale(1.025)}
.outside,.file-action,.deck-actions,.pager,.outside b{display:flex;align-items:center;gap:15px;flex-wrap:wrap}
.outside{justify-content:space-between;gap:28px;position:relative}
.outside>div{max-width:min(710px,100%)}
.outside:hover,.file-action:hover{text-decoration:none}
.outside b{font-size:16px;font-weight:540}
.outside b span{display:grid;place-items:center;width:62px;aspect-ratio:1;font-size:28px;border-radius:50%;color:var(--bg);background:var(--ink);transition:transform .25s ease}
.outside:hover b span{transform:translate(3px,-3px) rotate(7deg)}
.link{padding:clamp(36px,5vw,84px) 0}
.deck-actions{margin-top:25px}
.file-action{border-radius:40px;border:1px solid var(--line);padding:13px 22px;font-size:16px;line-height:1.4}
.file-action:first-child{background:var(--ink);color:var(--bg);border-color:var(--ink)}
.file-action:hover{box-shadow:0 0 0 2px var(--accent)}
.pdf summary{cursor:pointer;width:fit-content;padding:18px 0;font-size:15px}
.pdf iframe{width:100%;border:0;border-radius:var(--radius);height:75vh;background:var(--line)}
.pdf p{font-size:14px}
.job-tag{display:inline-block;font-size:14px;line-height:1.5;margin-bottom:8px;color:var(--muted)}
.work,.caption>*{min-width:0}
.caption{flex-wrap:wrap;gap:12px}
.caption>div:first-of-type{flex:1 1 180px}
.pager{gap:10px;font-size:13px;font-variant-numeric:tabular-nums}
.pager a{min-width:44px;min-height:44px;display:inline-flex;align-items:center;justify-content:center;font-size:23px;border:1px solid var(--line);border-radius:50%}
.pager a:hover{background:var(--ink);color:var(--bg);text-decoration:none}
.work:target .screen{box-shadow:0 0 0 3px var(--accent)}
.gallery.reel{display:flex;gap:20px;overflow:auto;scroll-snap-type:x mandatory;scroll-behavior:smooth;overscroll-behavior-x:contain;padding-bottom:10px;scrollbar-width:thin;scrollbar-color:var(--line) transparent}
.reel .work{flex:none;width:83%;scroll-snap-align:start}
.reel .screen{aspect-ratio:16/9;max-height:73vh}
.reel .screen img,.reel .screen video{object-fit:contain;background:#0c0c0c}
.reel .work:target .screen{box-shadow:none}
.reel .work:target h3{text-decoration:underline;text-decoration-color:var(--accent);text-underline-offset:6px}
.work .screen video{object-fit:contain}
@media(min-width:1080px){.paper .gallery:not(.reel) .work:first-child:nth-last-child(odd){grid-column:1/-1}.paper .gallery:not(.reel) .work:first-child:nth-last-child(odd) .screen{aspect-ratio:2/1}}
@media(max-width:760px){
 header{gap:15px;padding:20px 0}
 .brand{font-size:18px}.brand img{height:34px;max-width:35vw}
 nav{flex:1 1 100%;gap:4px 20px;line-height:1.5}
 .hero,.paper .hero{grid-template-columns:1fr;gap:24px}
 .hero .lead{padding:6px 0}
 .noir .hero .lead{display:block}
 .reel .work{width:93%}.caption .pager{flex-basis:100%}
 .offer-grid{gap:26px}.offer h3{font-size:23px}.offer p{font-size:15px}
 .file-action{padding:12px 16px;font-size:15px}.deck-actions{gap:9px}
 .outside b span{width:48px;font-size:22px}.outside h2{font-size:30px}
 .link{padding-block:30px}
 .visual .art,.noir .visual .art{aspect-ratio:1.55/1}
 .gallery{gap:36px}
}
@keyframes appear{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
@keyframes iris{from{clip-path:inset(10% 2% round var(--radius))}to{clip-path:inset(0 round var(--radius))}}
@keyframes turn{from{transform:translate(-4%,0) rotate(18deg)}to{transform:translate(0) rotate(33deg)}}
@media(prefers-reduced-motion:no-preference){
 html[data-motion=soft] .hero .lead{animation:appear .45s cubic-bezier(.18,.7,.2,1) both}
 html[data-motion=soft] .hero .visual{animation:iris .65s cubic-bezier(.18,.7,.2,1) both}
 html[data-motion=soft] .art span{animation:turn 1.4s cubic-bezier(.17,.72,.23,1) both}
 @supports(animation-timeline:view()){
   html[data-motion=soft] :is(.offer,.gallery:not(.reel) .work,.outside,.deck-actions){animation:appear linear both;animation-timeline:view();animation-range:entry 0% entry 26%}
 }
}
html[data-motion=off],html[data-motion=off] *{scroll-behavior:auto!important;animation:none!important;transition:none!important}
@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important;transition:none!important;animation:none!important}}
`;
