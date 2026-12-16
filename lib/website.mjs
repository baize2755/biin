// Two separate projections. The editor keeps hidden sections. The public document
// contains only fields which are visible, and references no private upload URL.
export function siteError(message,status=400){
  return Object.assign(new Error(message),{status,siteError:true});
}
function expect(ok,message){if(!ok)throw siteError(message)}
function record(x){
  expect(x&&typeof x==='object'&&!Array.isArray(x),'站点数据格式无效。');
  return x;
}
function field(value,length,label){
  if(value==null)return '';
  expect(typeof value==='string'&&value.length<=length&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(value),'请检查'+label+'，最多 '+length+' 字。');
  return value.trim();
}
function rows(xs,n,label){
  if(xs==null)return [];
  expect(Array.isArray(xs)&&xs.length<=n,label+'最多 '+n+' 项。');
  return xs;
}
function fileId(v){
  const id=field(v,128,'云盘素材编号');
  expect(!id||/^[A-Za-z0-9_-]+$/.test(id),'云盘素材编号无效。');
  return id;
}
function picture(v,limit){
  if(!v)return '';
  expect(typeof v==='string'&&v.length<limit*4/3+32&&/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(v),'头像或封面须使用压缩的 JPEG 图片。');
  const decoded=Buffer.from(v.slice(23),'base64');
  expect(decoded.length>8&&decoded.length<=limit&&decoded.readUInt16BE(decoded.length-2)===0xffd9,'请检查头像或作品封面。');
  return v;
}
function href(v){
  const text=field(v,1200,'作品链接');
  if(!text)return '';
  let u;
  try{u=new URL(text)}catch{}
  expect(u&&/^https:\/\//i.test(text)&&u.protocol==='https:'&&!u.username&&!u.password&&!/[\s\\]/.test(text)&&!/^\/ledger\/(?:api|auth|access|internal)(?:\/|$)/i.test(u.pathname),
         '作品请使用客户可访问的 HTTPS 链接，或从云盘选择。');
  // Keep the original, length-limited form so escaped Chinese URLs can be edited again.
  return text;
}
function price(value){
  const n=value??0;
  expect(Number.isSafeInteger(n)&&n>=0&&n<=100_000_000_000,'服务报价需要有效的分值。');
  return n;
}
const types=['hero','works','services','about','contact','text','media','solutions','link','deck'];
const pdf='application/pdf',ppt='application/vnd.ms-powerpoint',pptx='application/vnd.openxmlformats-officedocument.presentationml.presentation';
const deckTypes=new Map([[pdf,'pdf'],[ppt,'ppt'],[pptx,'pptx']]);
export function cleanDraft(raw){
  const s=record(raw);
  const accent=field(s.accent,7,'强调色')||'#106954';
  expect(/^#[0-9a-f]{6}$/i.test(accent),'请选择有效的六位颜色。');
  const theme=s.theme||'paper';
  expect(['paper','noir','studio'].includes(theme),'请选择有效的站点模板。');
  const used=new Set(),ids=new Set();
  const blocks=rows(s.blocks,30,'模块').map((v,i)=>{
    const b=record(v),type=b.type;
    expect(types.includes(type)&&!used.has(type),'请检查重复的模块或未知模块类型。');
    if(!['media','text','link','deck'].includes(type))used.add(type);
    const id=field(b.id,80,'模块编号')||'block-'+i;
    expect(!ids.has(id),'模块编号重复。');
    ids.add(id);
    expect(b.hidden==null||typeof b.hidden==='boolean','模块可见性格式不正确。');
    return {id,type,title:field(b.title,100,'区块标题'),text:field(b.text,1800,'区块内容'),
      fileId:['media','deck'].includes(type)?fileId(b.fileId):'',hidden:b.hidden===true,
      ...(type==='deck'?{pdfId:fileId(b.pdfId)}:{}),
      ...(type==='link'?{url:href(b.url),caption:field(b.caption,40,'按钮文案')}:{}),
    };
  });
  const choices=new Set();
  const solutions=rows(s.solutions,32,'业务方案').map(v=>{
    const a=record(v),id=field(a.id,80,'方案编号');
    expect(id&&!choices.has(id),'请移除重复的业务方案。');
    choices.add(id);
    return {id,name:field(a.name,60,'方案名称'),description:field(a.description,500,'方案介绍'),fileId:fileId(a.fileId)};
  });
  const services=rows(s.services,200,'服务').map(v=>{
    const a=record(v);
    return {id:field(a.id,80,'服务编号'),name:field(a.name,60,'服务名'),group:field(a.group,30,'服务分类'),
      unit:field(a.unit,10,'服务单位'),scope:field(a.scope,300,'交付范围'),priceCents:price(a.priceCents)};
  });
  const portfolio=rows(s.portfolio,30,'作品').map(v=>{
    const w=record(v);
    return {title:field(w.title,100,'作品名'),description:field(w.description,500,'作品说明'),
      url:href(w.url),solution:field(w.solution,80,'所属业务'),fileId:fileId(w.fileId),cover:picture(w.cover,96*1024)};
  });
  return {
    name:field(s.name,60,'公司或工作室名称'),city:field(s.city,50,'城市'),headline:field(s.headline,180,'首页短介绍'),
    bio:field(s.bio,1800,'简介'),contact:field(s.contact,400,'联系说明'),email:field(s.email,180,'邮箱'),
    phone:field(s.phone,60,'电话'),avatarId:fileId(s.avatarId),avatar:picture(s.avatar,64*1024),
    logoId:fileId(s.logoId),logoOnly:s.logoOnly===true,showreelId:fileId(s.showreelId),solutions,
    motion:s.motion!==false,workLayout:s.workLayout==='reel'?'reel':'grid',
    heroId:fileId(s.heroId),theme,accent,showPrices:s.showPrices===true,services,portfolio,blocks
  };
}
export const extensions=new Map([
  ...deckTypes, ['image/jpeg','jpg'],['image/png','png'],['image/webp','webp'],['image/gif','gif'],['image/avif','avif'],
  ['video/mp4','mp4'],['video/webm','webm'],['video/quicktime','mov'],['video/x-m4v','m4v']
]);
export function describeMedia(drive,id,label='素材'){
  let media;
  try{media=drive.describe(id)}catch{}
  expect(media&&media.id===id&&media.private===false,label+'不可用或已设为私密，请重新选择云盘素材。');
  expect(extensions.has(media.mime),label+'格式暂不支持，请更换云盘文件。');
  return media;
}
export function publicSite(d,drive,{preview=false}={}){
  const assets=[];
  function put(id,label,kind=false){
    if(!id)return null;
    const info=describeMedia(drive,id,label);
    const ext=deckTypes.get(info.mime);
    if(kind==='deck'||kind==='pdf'){
      expect(kind==='pdf'?info.mime===pdf:ext,label+'需要选择 '+(kind==='pdf'?'PDF':'PDF、PPT 或 PPTX')+' 文件。');
    }else{
      expect(!ext,label+'需要图片或视频。');
      if(kind===true)expect(info.mime.startsWith('image/'),label+'需要选择图片。');
      if(kind==='video')expect(info.mime.startsWith('video/'),label+'需要选择视频。');
    }
    if(!assets.some(a=>a.id===id))assets.push({id,mime:info.mime,size:info.size});
    return {id,video:info.mime.startsWith('video/'),...(ext?{ext,size:info.size}:{})};
  }
  const sections=[];
  const logo=put(d.logoId,'品牌标志',true);
  const solutionsVisible=d.blocks.some(b=>b.type==='solutions'&&!b.hidden);
  const hasWorks=d.blocks.some(b=>b.type==='works'&&!b.hidden);
  const solutionIndex=new Map((d.solutions||[]).map((s,i)=>[s.id,i]));
  let decks=0;
  if(!preview)expect(d.name,'请先填写门户名称。');
  for(const b of d.blocks){
    if(b.hidden)continue;
    const view={type:b.type,title:b.title,text:b.text};
    switch(b.type){
      case 'hero':{
        view.title ||= d.name;
        view.text ||= d.headline;
        view.city=d.city;
        view.photo=put(d.heroId,'首屏素材',true);
        view.reel=put(d.showreelId,'首屏视频','video');
        view.avatar=put(d.avatarId,'头像',true);
        if(!view.avatar)view.icon=d.avatar;
        break;
      }
      case 'about':
        view.text ||= d.bio;
        if(!view.text&&!view.title)continue;
        break;
      case 'contact':{
        view.text ||= d.contact;
        if(!view.text&&!view.title&&!d.email&&!d.phone)continue;
        if(!preview&&d.email)expect(/^[^\s<>"?#&@]+@[^\s<>"?#&@]+\.[^\s<>"?#&@]+$/.test(d.email),'请核对公开邮箱。');
        view.email=d.email;view.phone=d.phone;
        break;
      }
      case 'solutions':
        view.items=(d.solutions||[]).map(a=>{
          if(!preview)expect(a.name,'请填写业务方案名称。');
          return {name:a.name,description:a.description,photo:put(a.fileId,'业务方案封面',true),
            workIndex:hasWorks?d.portfolio.findIndex(w=>w.solution===a.id):-1};
        });
        if(!view.items.length)continue;
        break;
      case 'link':
        if(!b.url&&!b.title&&!b.text&&!b.caption)continue;
        if(!preview)expect(b.url,'请为外链模块填写可公开的 HTTPS 地址。');
        if(!b.url)continue;
        view.url=b.url;view.caption=b.caption;view.host=new URL(b.url).hostname;
        break;
      case 'deck':
        if(!b.fileId&&!b.pdfId&&!b.title&&!b.text)continue;
        expect(++decks<=4,'最多同时展示 4 组公司资料。');
        view.doc=put(b.fileId,'公司资料','deck');
        if(!preview)expect(view.doc,'请为公司介绍模块选择文件。');
        if(!view.doc)continue;
        if(view.doc.ext!=='pdf')view.pdf=put(b.pdfId,'演示文稿预览','pdf');
        if(!preview&&view.doc.ext==='ppt')expect(view.pdf,'旧版 PPT 请配套上传 PDF 预览版，或另存为 PPTX。');
        break;
      case 'services':
        if(!preview)expect(d.services.every(a=>a.name),'请补充每项公开服务的名称。');
        view.items=d.services.filter(a=>a.name).map(a=>({name:a.name,scope:a.scope,group:a.group,
          ...(d.showPrices?{price:a.priceCents,unit:a.unit}:{})}));
        if(!view.items.length)continue;
        break;
      case 'works':
        view.items=d.portfolio.map(w=>{
          if(!preview)expect(w.title,'请补充每个公开作品的标题。');
          const photo=put(w.fileId,'作品「'+w.title+'」');
          const link=photo&&w.url&&/^\/ledger\/share\/d\//i.test(new URL(w.url).pathname)?'':w.url;
          const i=solutionsVisible?solutionIndex.get(w.solution):undefined;
          return {title:w.title,description:w.description,url:link,photo,
            ...(i!==undefined?{label:d.solutions[i].name,solutionIndex:i}:{}),
            ...(!photo||photo.video?{cover:w.cover}:{})};
        });
        if(!view.items.length)continue;
        break;
      case 'media':
        view.photo=put(b.fileId,'媒体区块');
        if(!preview)expect(view.photo,'请为可见的媒体模块选择文件。');
        if(!view.photo)continue;
        break;
      case 'text':
        if(!preview)expect(view.title||view.text,'请填写可见文字模块的标题或正文。');
        if(!view.title&&!view.text)continue;
    }
    sections.push(view);
  }
  if(!preview)expect(sections.length,'至少保留一个有内容的可见模块。');
  return {name:d.name,theme:d.theme,accent:d.accent,logo,logoOnly:d.logoOnly,motion:d.motion,workLayout:d.workLayout,sections,assets};
}
