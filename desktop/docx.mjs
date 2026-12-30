import fs from 'node:fs';import zlib from 'node:zlib';import crypto from 'node:crypto';
import {crc32,writeZip,sha256} from './archive.mjs';
import {xmlParagraphs} from './docx-text.mjs';
const LIMIT=32*1024*1024;
export function unzipBytes(input){
 const b=Buffer.from(input);if(b.length>24*1024*1024||b.length<22)throw Error('文件过大或不是有效的ZIP/DOCX');let end=-1;
 for(let i=b.length-22;i>=Math.max(0,b.length-65557);i--)if(b.readUInt32LE(i)===0x06054b50&&i+22+b.readUInt16LE(i+20)===b.length){end=i;break;}
 if(end<0)throw Error('无法读取压缩文件目录');const count=b.readUInt16LE(end+10),size=b.readUInt32LE(end+12),pos=b.readUInt32LE(end+16);if(count>1600||pos+size>end)throw Error('文件目录过大或损坏');let p=pos,total=0;const out=new Map();
 for(let i=0;i<count;i++){
  if(p+46>pos+size||b.readUInt32LE(p)!==0x02014b50)throw Error('ZIP目录损坏');const flag=b.readUInt16LE(p+8),method=b.readUInt16LE(p+10),crc=b.readUInt32LE(p+16),compressed=b.readUInt32LE(p+20),n=b.readUInt32LE(p+24),len=b.readUInt16LE(p+28),extra=b.readUInt16LE(p+30),comment=b.readUInt16LE(p+32),off=b.readUInt32LE(p+42);const name=b.subarray(p+46,p+46+len).toString('utf8');
  if((flag&1)||![0,8].includes(method)||!name||name.split('/').includes('..')||name.includes('\\')||name.startsWith('/')||out.has(name)||n>LIMIT||(total+=n)>LIMIT||off+30>pos)throw Error('不支持加密、异常路径或解压内容超过32MB的文件');
  if(b.readUInt32LE(off)!==0x04034b50)throw Error('ZIP文件头损坏');const at=off+30+b.readUInt16LE(off+26)+b.readUInt16LE(off+28);if(at+compressed>pos)throw Error('ZIP文件越界');const data=method===0?Buffer.from(b.subarray(at,at+compressed)):zlib.inflateRawSync(b.subarray(at,at+compressed),{maxOutputLength:Math.max(1,n)});if(data.length!==n||crc32(data)!==crc)throw Error('文件校验失败：'+name);out.set(name,data);p+=46+len+extra+comment;
 }return out;
}
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
export function paragraphs(parts){
 const out=[];
 for(const [part,b] of parts){
  if(!/^word\/(document|header\d+|footer\d+)\.xml$/.test(part))continue;
  out.push(...xmlParagraphs(b.toString('utf8')).map((p,index)=>({...p,part,index})));
 }
 return out;
}
export function inspectDocx(bytes){const parts=unzipBytes(bytes);if(!parts.has('word/document.xml')||!parts.has('[Content_Types].xml')||[...parts.keys()].some(n=>/vbaProject|activeX|embeddings\//i.test(n)))throw Error('仅支持不含宏和嵌入程序的标准.docx；.doc、PDF请先用Word另存为.docx');const p=paragraphs(parts);if(!p.length||p.reduce((s,x)=>s+x.text.length,0)>65000)throw Error('模板为空或文字超过6.5万字，请拆分后使用');return {sha256:sha256(bytes),paragraphs:p.map(({part,index,text})=>({part,index,text}))};}
export function makeField(p,start,original,label='待填内容',binding=''){if(!original||p.text.slice(start,start+original.length)!==original)throw Error('选中文字与模板定位不符');return {id:crypto.randomUUID(),part:p.part,paragraph:p.index,start,original,label,binding,enabled:true};}
export function detectBlanks(info){const fields=[];for(const p of info.paragraphs){for(const m of p.text.matchAll(/_{2,}|＿{2,}|[□]{2,}|\{\{[^{}]{1,50}\}\}|【待填[^】]*】/g))fields.push(makeField(p,m.index,m[0],m[0].startsWith('{{')?m[0].slice(2,-2):'待填写（'+(fields.length+1)+'）'));}return fields.slice(0,200);}
export function validateAnchors(info,fields){if(!Array.isArray(fields)||fields.length>200)throw Error('字段过多或格式无效');const occupied=new Map();for(const f of fields){const p=info.paragraphs.find(p=>p.part===f.part&&p.index===f.paragraph);if(!p||!Number.isInteger(f.start)||f.start<0||typeof f.original!=='string'||!f.original.length||p.text.slice(f.start,f.start+f.original.length)!==f.original)throw Error('字段“'+(f.label||'未命名')+'”与原模板不一致，请重新选择文字');const key=f.part+':'+f.paragraph;const spans=occupied.get(key)||[];if(spans.some(([a,b])=>f.start<b&&f.start+f.original.length>a))throw Error('字段位置重叠，请移除重复识别项');spans.push([f.start,f.start+f.original.length]);occupied.set(key,spans);}return fields;}
export function normalizeAI(info,result){const raw=Array.isArray(result.fields)?result.fields:[];const fields=[];let rejected=0;for(const f of raw.slice(0,200)){const p=info.paragraphs.find(p=>p.part===(f.part||'word/document.xml')&&p.index===Number(f.paragraph));if(!p||typeof f.original!=='string'||!f.original.length){rejected++;continue;}let start=Number(f.start);if(!Number.isInteger(start)||p.text.slice(start,start+f.original.length)!==f.original){start=p.text.indexOf(f.original);if(start<0||p.text.indexOf(f.original,start+1)>=0){rejected++;continue;}}const field=makeField(p,start,f.original,String(f.label||'待填写').slice(0,80),String(f.binding||'').slice(0,80));try{validateAnchors(info,[...fields,field]);fields.push(field)}catch{rejected++;}}if(!fields.length)throw Error('模型没有返回能与原模板逐字对应的字段，请使用手工选字');return {fields,rejected};}
function addPatches(changes,runs,start,end,value){
 let first=true;
 for(const run of runs){
  if(run.end<=start||run.start>=end)continue;
  const current=changes.get(run.offset)||{run,spans:[]},span={start:Math.max(0,start-run.start),end:Math.min(run.value.length,end-run.start),value:first?value:''};
  if(!current.spans.some(s=>s.start===span.start&&s.end===span.end&&s.value===span.value))current.spans.push(span);
  changes.set(run.offset,current);first=false;
 }
 return !first;
}
function fillValue(field,raw){
 const value=raw.replace(/\r\n?|[\u2028\u2029]/g,'\n');
 const label='字段「'+String(field.label||'未命名').slice(0,80)+'」';
 if(value.length>4000)throw Object.assign(Error(label+'最多填写 4000 字。'),{status:422});
 if(!value.isWellFormed()||/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/u.test(value)){
  throw Object.assign(Error(label+'包含无法写入 Word 的字符，请核对该字段的粘贴内容。'),{status:422});
 }
 return value;
}
function wordText(run,value){
 let tag=run.raw.slice(0,run.innerOffset);
 const space=/\bxml:space\s*=\s*(["'])[^"']*\1/;
 tag=space.test(tag)?tag.replace(space,'xml:space="preserve"'):tag.slice(0,-1)+' xml:space="preserve">';
 if(!value)return tag+'</w:t>';
 // A break or tab is a sibling of w:t in the same w:r, so the original run formatting is inherited.
 return value.split(/([\n\t])/).filter(Boolean).map(token=>{
  if(token==='\n')return '<w:br/>';
  if(token==='\t')return '<w:tab/>';
  return tag+escape(token)+'</w:t>';
 }).join('');
}
export function fillDocx(bytes,fields,values,destination){
 const info=inspectDocx(bytes);validateAnchors(info,fields);
 const parts=unzipBytes(bytes),ps=paragraphs(parts),patches=new Map();let changed=0;
 for(const f of fields){
  if(f.enabled===false||!Object.hasOwn(values,f.id))continue;
  const raw=String(values[f.id]);if(raw===f.original)continue;
  const value=fillValue(f,raw);
  const p=ps.find(p=>p.part===f.part&&p.index===f.paragraph),end=f.start+f.original.length;
  const changes=patches.get(f.part)||new Map();
  if(!addPatches(changes,p.runs,f.start,end,value))throw Error('不能定位替换文字');
  for(const mirror of p.mirrors||[]){
   const start=Math.max(f.start,mirror.start),stop=Math.min(end,mirror.end);
   if(start<stop&&!addPatches(changes,mirror.runs,start,stop,f.start>=mirror.start?value:''))throw Error('不能定位文本框兼容副本');
  }
  patches.set(f.part,changes);changed++;
 }

 for(const [part,map] of patches){
  let xml=parts.get(part).toString('utf8');
  for(const {run,spans} of [...map.values()].sort((a,b)=>b.run.offset-a.run.offset)){
   let value=run.value;
   for(const s of spans.sort((a,b)=>b.start-a.start))value=value.slice(0,s.start)+s.value+value.slice(s.end);
   xml=xml.slice(0,run.offset)+wordText(run,value)+xml.slice(run.offset+run.raw.length);
  }
  parts.set(part,Buffer.from(xml));
 }
 writeZip(destination,[...parts].map(([name,bytes])=>({name,bytes})));return {changed,sha256:sha256(fs.readFileSync(destination))};
}

// The shared library is read from the hub and imported into another studio's
// ledger. Validate on both ends, including bindings used for filling the DOCX.
const sharedBindings=new Set(['','project.name','contract.name','contract.bodyNumber','contract.signDate',
 ...['partyA','partyB'].flatMap(side=>'name taxId address phone bank bankAccount representative mailAddress contactName contactPhone email postcode'.split(' ').map(key=>side+'.'+key)),
 ...'gross net grossUpper netUpper taxRate depositRate deposit depositUpper balanceRate balance balanceUpper'.split(' ').map(key=>'finance.'+key)]);
const validKey=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(value)&&!Object.hasOwn(Object.prototype,value);
const validLabel=value=>typeof value==='string'&&value.trim().length&&value.length<=80&&!/[\x00-\x1f\x7f]/.test(value);
export function sharedTemplate(input,{inspect=false}={}){
 const {content,id,role,name}=input;
 if(typeof content!=='string'||!content.length||content.length>5592408||/[^A-Za-z0-9+/=]/.test(content))throw Error('请上传 4 MB 以内的 Word 模板。');
 const bytes=Buffer.from(content,'base64');
 if(bytes.length>4194304||bytes.toString('base64')!==content)throw Error('Word 文件内容异常或超过 4 MB。');
 const info=inspectDocx(bytes);
 if(info.paragraphs.length>6000)throw Error('文档段落太多，请精简后发布。');
 const source=inspect||input.fields===undefined?detectBlanks(info):input.fields;
 if(!Array.isArray(source)||source.length>200)throw Error('每份模板最多设置 200 个待填项。');
 const keys=new Set();
 const fields=source.map(field=>{
  const {id,part,paragraph,start,original,label,binding='',enabled=true}=field||{};
  if(!validKey(id)||keys.has(id)||!validLabel(label)||!sharedBindings.has(binding)||typeof enabled!=='boolean'||
    typeof original!=='string'||original.length>4000||!Number.isInteger(paragraph)||typeof part!=='string')throw Error('待填项的名称、来源或位置有误，请核对。');
  keys.add(id);
  return {id,part,paragraph,start,original,label:label.trim(),binding,enabled};
 });
 validateAnchors(info,fields);
 if(inspect)return {info,fields};
 if(!validKey(id)||!['甲方','乙方','通用'].includes(role)||!validLabel(name))throw Error('请填写模板名称并选择我方角色。');
 const template={id,name:name.trim(),role,sha256:info.sha256,fields};
 return {bytes,info,template,fingerprint:sha256(Buffer.from(JSON.stringify(template)))};
}
