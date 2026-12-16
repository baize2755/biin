// Extract the visible slides only. Never run Office, expand macros, fetch remote media,
// use notes, or serve unescaped XML. The published preview rechecks the file permission.
import {readFileSync} from 'node:fs';
import {unzipBytes} from '../desktop/docx.mjs';
import {siteError} from './website.mjs';
const safe=s=>String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const decode=s=>s.replace(/&(amp|lt|gt|apos|quot|#\d{1,7}|#x[\da-fA-F]{1,6});/g,(_,v)=>{
 if(v[0]!=='#')return {amp:'&',lt:'<',gt:'>',apos:"'",quot:'"'}[v];
 const n=parseInt(v[1]==='x'?v.slice(2):v.slice(1),v[1]==='x'?16:10);
 return n>31&&n<=0x10ffff?String.fromCodePoint(n):'';
});
function rels(s){
 const map=new Map();
 for(const m of s.matchAll(/<(?:\w+:)?Relationship\s+[^>]{1,4096}>/g)){
  if(/TargetMode=['"]External/i.test(m[0]))continue;
  const id=m[0].match(/\bId=['"]([\w.-]+)['"]/),target=m[0].match(/\bTarget=['"]([^"']+)['"]/);
  if(id&&target)map.set(id[1],target[1]);
 }
 return map;
}
const fail=()=>siteError('无法生成 PPTX 简读版。请在「公司介绍」添加同版 PDF 供客户预览，或改用无加密的标准 PPTX。');
const ext=id=>id.match(/^(?:\.\.\/|\/ppt\/)media\/([-\w.]+\.(?:png|jpg|jpeg))$/i)?.[1];
export function slidePreview(drive,id){
 const info=drive.describe(id);
 if(info.size>24*1024*1024)throw siteError('大于 24 MB 的 PPTX 请配套上传 PDF 预览版。');
 let parts;
 try{parts=unzipBytes(readFileSync(drive.filePath(id)))}catch{throw fail()}
 const xml=key=>{
  const v=parts.get(key);
  if(!v||v.length>2*1024*1024)return '';
  const s=v.toString('utf8');
  if(/<!DOCTYPE|<!ENTITY/.test(s))throw fail();
  return s;
 };
 if([...parts.keys()].some(k=>/vbaProject|activeX|embeddings\//i.test(k)))throw fail();
 const order=xml('ppt/presentation.xml'),links=rels(xml('ppt/_rels/presentation.xml.rels'));
 const keys=Array.from(order.matchAll(/<p:sldId\s+[^>]{0,500}?r:id=["']([\w.-]+)["']/g),m=>links.get(m[1]))
  .map(s=>s?.match(/^(?:\/ppt\/)?slides\/(slide\d+\.xml)$/)?.[1]);
 if(!keys.length||keys.length>150)throw fail();
 let budget=10*1024*1024,volume=0;
 const pages=[];
 for(const key of keys){
  if(!key)throw fail();
  const s=xml('ppt/slides/'+key);
  if(!s)throw fail();
  if(/<p:sld\b[^>]*\bshow=["'](?:0|false)["']/.test(s))continue;
  const map=rels(xml('ppt/slides/_rels/'+key+'.rels'));
  const photos=[],lines=[];
  let skipped=0;
  for(const shape of s.matchAll(/<p:(sp|pic)\b[^>]*>([\s\S]*?)<\/p:\1>/g)){
   if(/<p:cNvPr\b[^>]*\bhidden=['"](?:1|true)['"]/.test(shape[2]))continue;
   if(shape[1]==='sp'){
    for(const p of shape[2].matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)){
     const value=Array.from(p[1].matchAll(/<a:t(?:\s[^>]*)?>([^<]*)<\/a:t>/g),v=>decode(v[1])).join('').trim();
     if(value){
      volume+=value.length;
      if(volume>150000||lines.length>=250)throw fail();
      lines.push(safe(value));
     }
    }
   }else{
    const k=shape[2].match(/<a:blip\b[^>]*\br:embed=["']([\w.-]+)["']/)?.[1];
    const media=ext(map.get(k)||'');
    const b=media&&parts.get('ppt/media/'+media);
    if(!b||b.length>budget||photos.length>=8){skipped++;continue}
    const type=b.length>12&&b.readUInt32BE(0)===0x89504e47?'png':b.length>12&&b.readUInt16BE(0)===0xffd8?'jpeg':'';
    if(!type){skipped++;continue}
    budget-=b.length;
    photos.push('<img loading="lazy" alt="演示图" src="data:image/'+type+';base64,'+b.toString('base64')+'">');
   }
  }
  const i=pages.length+1;
  pages.push('<section id="p'+i+'"><small>'+String(i).padStart(2,'0')+'</small>'+(lines.length?'<div><h2>'+lines[0]+'</h2>'+lines.slice(1).map(t=>'<p>'+t+'</p>').join('')+'</div>':'')+
   (photos.length?'<div class="images">'+photos.join('')+'</div>':'')+((!photos.length&&!lines.length)||skipped?'<p>完整排版和其余画面请查看原文件。</p>':'')+'</section>');
 }
 if(!pages.length)throw fail();
 return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; base-uri \'none\'"><title>公司介绍 · PPTX 简读版</title><style>body{margin:auto;width:min(920px,90%);background:#f0f3f0;color:#14241e;font:16px/1.7 system-ui,sans-serif;overflow-wrap:anywhere}h1{font-size:22px;margin-bottom:4px}h2{font-size:clamp(21px,2.5vw,36px);margin:0 0 14px}small{display:block;color:#466957;font:600 16px/1.6 monospace;margin-bottom:1em}section{background:white;padding:clamp(24px,5vw,70px);border-radius:16px;margin:20px 0}p{margin:.45em 0}.images{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(250px,100%),1fr));gap:10px;margin-top:16px}img{width:100%;max-height:65vh;object-fit:contain}a{color:#246357;margin-right:18px}</style><h1>公司介绍 · PPTX 简读版</h1><p>共 '+pages.length+' 页可见幻灯片。仅提取部分图文，完整设计、图表和动画请下载原件查看。</p><nav>'+pages.map((_,i)=>'<a href="#p'+(i+1)+'">'+(i+1)+'</a>').join('')+'</nav>'+pages.join('')+'</html>';
}