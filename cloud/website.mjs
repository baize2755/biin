import {slidePreview} from '../lib/website-slides.mjs';
import { randomBytes } from 'node:crypto';
import {cleanDraft,publicSite,describeMedia,extensions,siteError} from '../lib/website.mjs';
import {renderWebsite,sitePolicy} from '../lib/website-render.mjs';
import {exportZip} from '../lib/website-zip.mjs';

const api='/api/website/',share='/share/w/';
const token=()=>randomBytes(24).toString('base64url');
const notFound=()=>siteError('此页面或素材已不可用。',404);
const changed=()=>siteError('另一个窗口已修改门户，请保留当前修改并刷新后重试。',409);
const maxBody=7*1024*1024; // re-encoded thumbnails for up to 30 portfolio entries
function origin(req){
  let u;
  try{
    u=new URL(process.env.BAICE_PUBLIC_ORIGIN||'http://127.0.0.1:'+(process.env.LEDGER_PORT||req.socket?.localPort||8787));
  }catch{}
  const localOnly=u&&['127.0.0.1','[::1]','localhost'].includes(u.hostname);
  if(!u||u.username||u.password||!(u.protocol==='https:'||localOnly&&u.protocol==='http:'))
    throw siteError('请配置有效的 HTTPS 门户访问地址。');
  return {base:u.origin+'/ledger'+share,localOnly};
}
async function body(req){
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))throw siteError('请使用 JSON 格式保存。',415);
  if(Number(req.headers['content-length'])>maxBody)throw siteError('页面内容过大，请减少封面或使用云盘素材。',413);
  const chunks=[];
  let size=0;
  for await(const chunk of req){
    size+=chunk.length;
    if(size>maxBody)throw siteError('页面内容过大，请减少封面或使用云盘素材。',413);
    chunks.push(chunk);
  }
  let data;
  try{data=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{}
  if(!Number.isSafeInteger(data?.revision)||data.revision<0)throw siteError('请刷新并核对门户版本。');
  return data;
}
function reply(req,res,status,type,content){
  const bytes=Buffer.from(content);
  res.writeHead(status,{'Content-Type':type+'; charset=utf-8','Content-Length':bytes.length});
  res.end(req.method==='HEAD'?undefined:bytes);
}
function page(req,res,html){
  res.setHeader('Content-Security-Policy',sitePolicy()+"; frame-ancestors 'none'; object-src 'none'");
  res.setHeader('X-Frame-Options','DENY');
  return reply(req,res,200,'text/html',html);
}

function slideIds(view){
 return [...new Set(view.sections.filter(s=>s.type==='deck'&&s.doc.ext==='pptx'&&!s.pdf).map(s=>s.doc.id))];
}
// Drafts include hidden blocks and assets absent from the public projection.
// Count occurrences so old broken slots can be removed one at a time, but an
// earlier tab cannot add a reference to a file subsequently moved to trash.
function draftAssets(site){
  const refs=new Map();
  function add(slot,id){
    if(!id)return;
    const key=slot+':'+id;
    const ref=refs.get(key)||{id,count:0};
    ref.count++;
    refs.set(key,ref);
  }
  if(site){
    for(const key of ['logoId','avatarId','heroId','showreelId'])add(key,site[key]);
    for(const b of site.blocks){
      add('block:'+b.id,b.fileId);
      add('preview:'+b.id,b.pdfId);
    }
    for(const s of site.solutions)add('solution:'+s.id,s.fileId);
    for(const w of site.portfolio)add('portfolio',w.fileId);
  }
  return refs;
}
function publishSnapshot(draft,drive,link,slides){
  const view=publicSite(draft,drive);
  const ids=slideIds(view);
  ids.forEach(slides);
  const members=view.assets.map(a=>({...a,key:token(),...(ids.includes(a.id)?{slides:true}:{})}));
  const ref=new Map(members.map(m=>[m.id,'/ledger'+share+link+'/m/'+m.key]));
  return {html:renderWebsite(view,id=>ref.get(id)),manifest:JSON.stringify(members)};
}
function offline(req,res,draft,drive){
  const view=publicSite(draft,drive);
  const names=new Map();
  const files=view.assets.map((a,i)=>{
    const name='assets/media-'+String(i+1).padStart(3,'0')+'.'+extensions.get(a.mime);
    names.set(a.id,name);
    return {name,size:a.size,open:()=>drive.filePath(a.id)};
  });
  const slides=new Map();
  for(const id of slideIds(view)){
    const name=names.get(id)+'.html';
    slides.set(id,name);
    files.push({name,bytes:Buffer.from(slidePreview(drive,id))});
  }
  const html=renderWebsite(view,id=>names.get(id),{offline:true,slideUrl:id=>slides.get(id)});
  return exportZip(req,res,[{name:'index.html',bytes:Buffer.from(html)},...files]);
}

export function createWebsite({store,drive}){
  const db=store.sqlite;
  db.exec(`CREATE TABLE IF NOT EXISTS agency_website(
    id INTEGER PRIMARY KEY CHECK (id=1), revision INTEGER NOT NULL DEFAULT 0,
    draft TEXT, token TEXT, published_at TEXT, html TEXT, manifest TEXT
  );
  INSERT OR IGNORE INTO agency_website(id) VALUES (1);
  CREATE TABLE IF NOT EXISTS agency_brand(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL DEFAULT 0, logo TEXT);
  INSERT OR IGNORE INTO agency_brand(id) VALUES(1)`);
  // Write the publication, its exact asset allow-list and its revision atomically.
  // Saving a draft deliberately leaves the previous customer link untouched.
  const slideCache=new Map();
  function slides(id){
    const media=describeMedia(drive,id,'公司介绍');
    if(extensions.get(media.mime)!=='pptx')throw notFound();
    if(!slideCache.has(id)){
      const html=slidePreview(drive,id);
      if(slideCache.size>=3)slideCache.delete(slideCache.keys().next().value);
      slideCache.set(id,html);
    }
    return slideCache.get(id);
  }
  function brandState(){
    const row=db.prepare('SELECT logo,revision FROM agency_brand WHERE id=1').get();
    let id='';
    try{if(row.logo&&describeMedia(drive,row.logo).mime.startsWith('image/'))id=row.logo}catch{}
    return {revision:row.revision,id,url:id?'/ledger/api/drive/file/'+id:'',unavailable:!!row.logo&&!id};
  }
  function setBrand(data){
    const id=data.id;
    if(typeof id!=='string'||(id&&!/^[a-zA-Z0-9_-]{1,128}$/.test(id)))throw siteError('品牌标志文件无效。');
    if(id&&!describeMedia(drive,id,'品牌标志').mime.startsWith('image/'))throw siteError('品牌标志需要选择图片。');
    if(!db.prepare('UPDATE agency_brand SET logo=?,revision=revision+1 WHERE id=1 AND revision=?').run(id,data.revision).changes)
     throw siteError('品牌标志已在其他窗口更新，请刷新后重试。',409);
  }
  const current=()=>db.prepare('SELECT revision,draft,token,published_at FROM agency_website WHERE id=1').get();
  const state=(req,row=current())=>{
    const {base,localOnly}=origin(req);
    return {revision:row.revision,draft:row.draft?JSON.parse(row.draft):null,localOnly,
      published:row.token?{url:base+row.token,publishedAt:row.published_at}:null};
  };
  function update(action,data){
    const row=current();
    if(row.revision!==data.revision)throw changed();
    let result;
    if(action==='unpublish'){
      result=db.prepare(`UPDATE agency_website SET revision=revision+1,token=NULL,
        published_at=NULL,html=NULL,manifest=NULL WHERE id=1 AND revision=?`).run(row.revision);
    }else{
      const draft=cleanDraft(data.draft);
      let previous=new Map();
      if(row.draft){
        try{previous=draftAssets(cleanDraft(JSON.parse(row.draft)))}catch{
          // Older draft formats may be replaced. Validate every new reference.
        }
      }
      for(const [slot,ref] of draftAssets(draft)){
        if((previous.get(slot)?.count||0)>=ref.count)continue;
        let media;
        try{media=drive.describeDraft?drive.describeDraft(ref.id):drive.describe(ref.id)}catch{}
        if(!media||media.id!==ref.id||media.legacy||media.trash)
          throw siteError('所选门户素材已失效或位于回收站，请恢复原件或重新选择。请同时检查隐藏模块。',409);
      }
      if(action==='save'){
        result=db.prepare('UPDATE agency_website SET revision=revision+1,draft=? WHERE id=1 AND revision=?')
          .run(JSON.stringify(draft),row.revision);
      }else{
        const key=row.token||token();
        const {html,manifest}=publishSnapshot(draft,drive,key,slides);
        result=db.prepare(`UPDATE agency_website SET revision=revision+1,draft=?,token=?,
          published_at=?,html=?,manifest=? WHERE id=1 AND revision=?`)
          .run(JSON.stringify(draft),key,new Date().toISOString(),html,manifest,row.revision);
      }
    }
    if(!result.changes)throw changed();
  }
  async function customer(req,res,path){
    const match=/^\/share\/w\/([A-Za-z0-9_-]{32})(?:\/m\/([A-Za-z0-9_-]{32})(\/slides)?)?\/?$/.exec(path);
    if(!match)throw notFound();
    if(!match[2]){
      const row=db.prepare('SELECT html FROM agency_website WHERE id=1 AND token=?').get(match[1]);
      if(!row?.html)throw notFound();
      return page(req,res,row.html);
    }
    const row=db.prepare('SELECT manifest FROM agency_website WHERE id=1 AND token=?').get(match[1]);
    if(!row?.manifest)throw notFound();
    const entry=JSON.parse(row.manifest).find(a=>a.key===match[2]);
    if(!entry)throw notFound();
    try{
      const info=describeMedia(drive,entry.id);
      if(info.mime!==entry.mime||info.size!==entry.size)throw notFound();
      if(match[3]){
        if(!entry.slides)throw notFound();
        return page(req,res,slides(entry.id));
      }
      return await drive.serve(req,res,entry.id);
    }catch{throw notFound()}
  }
  async function handle({req,res,path,actor,query}){
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Robots-Tag','noindex, nofollow, noarchive');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    try{
      const read=req.method==='GET'||req.method==='HEAD';
      if(path.startsWith(share)){
        if(!read)throw siteError('不支持此操作。',405);
        return await customer(req,res,path);
      }
      if(!path.startsWith(api))throw notFound();
      if(actor?.source!=='local'||!actor.roles?.includes('admin'))throw siteError('请使用本工作室管理员账号。',403);
      const action=path.slice(api.length);
      if(action==='brand'){
        if(!read){
          if(req.method!=='POST')throw siteError('不支持此操作。',405);
          setBrand(await body(req));
        }
        return reply(req,res,200,'application/json',JSON.stringify(brandState()));
      }
      if(['save','publish','unpublish'].includes(action)){
        if(req.method!=='POST')throw siteError('请通过门户编辑器操作。',405);
        origin(req);
        update(action,await body(req));
        return reply(req,res,200,'application/json',JSON.stringify(state(req)));
      }
      if(!read)throw siteError('不支持此操作。',405);
      if(action==='state')return reply(req,res,200,'application/json',JSON.stringify(state(req)));
      if(!['preview','export','slides'].includes(action))throw notFound();
      const row=current();
      const requested=query?.get('revision');
      if(requested!=null&&requested!==String(row.revision))throw changed();
      if(!row.draft)throw siteError('请先保存门户草稿。');
      const draft=cleanDraft(JSON.parse(row.draft));
      if(action==='export')return await offline(req,res,draft,drive);
      const view=publicSite(draft,drive,{preview:true});
      const ids=slideIds(view);
      if(action==='slides'){
        const id=query?.get('id');
        if(!ids.includes(id))throw notFound();
        return page(req,res,slides(id));
      }
      ids.forEach(slides);
      return page(req,res,renderWebsite(view,id=>'/ledger/api/drive/file/'+id,{slideUrl:id=>'/ledger/api/website/slides?revision='+row.revision+'&id='+id}));
    }catch(e){
      if(res.headersSent||res.destroyed)return res.destroy();
      const status=e.siteError?e.status:500;
      const message=e.siteError?e.message:'门户操作未完成，请检查服务配置与磁盘空间后重试。';
      return reply(req,res,status,'application/json',JSON.stringify({error:message}));
    }
  }
  return {handle};
}
