import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {initializeStore,OWNER} from '../desktop/store.mjs';
import {writeZip} from '../desktop/archive.mjs';
import encode from '../desktop/vendor/jpeg-js/encoder.cjs';
import {decodeJpeg} from '../desktop/vendor/thumbnail/decoders.mjs';
import {attachmentThumbnail} from '../cloud/thumbnail.mjs';
import {requireLocalPath} from '../cloud/agency-authority.mjs';

function fixture(t) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'biin-thumb-')),store=initializeStore(dir);
 t.after(()=>{store.close();fs.rmSync(dir,{recursive:true,force:true})});
 const add=(name,data,id=randomUUID())=>{
  const key=OWNER+'/'+id;
  fs.writeFileSync(store.filePath(key),data);
  store.sqlite.prepare('INSERT INTO ledger_uploads VALUES(?,?,?,?,?,?,?)').run(id,OWNER,name,'application/octet-stream',data.length,key,new Date().toISOString());
  return id;
 };
 return {dir,store,add};
}
function pdf(pages){
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];const ids=[];
 for(let i=0;i<pages;i++){const pageId=objects.length+1,contentId=pageId+1;ids.push(pageId+' 0 R');objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 240] /Resources << /Font << /F1 3 0 R >> >> /Contents '+contentId+' 0 R >>');const data='BT /F1 16 Tf 30 180 Td (Receipt sample 1060.00) Tj ET';objects.push('<< /Length '+Buffer.byteLength(data)+' >>\nstream\n'+data+'\nendstream');}
 objects[1]='<< /Type /Pages /Kids ['+ids.join(' ')+'] /Count '+pages+' >>';let s='%PDF-1.4\n',offsets=[0];for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(s));s+=(i+1)+' 0 obj\n'+objects[i]+'\nendobj\n';}const start=Buffer.byteLength(s);s+='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n';return Buffer.from(s);
}
function dimensions(thumb) {
 assert.equal(thumb.mime,'image/jpeg');
 const bytes=Buffer.from(thumb.base64,'base64');
 assert.ok(bytes.length<=256*1024);
 const {width,height}=decodeJpeg(bytes);
 return [width,height];
}
test('PDF 首页按需渲染、并发去重，不写原件、不跨工作台或已删除的记录复用',async t=>{
 const {store,add}=fixture(t),other=fixture(t);
 const bytes=pdf(5),id=add('票据.pdf',bytes),file=store.filePath(OWNER+'/'+id);
 const before=store.snapshot();
 const [a,b]=await Promise.all([attachmentThumbnail(store,id),attachmentThumbnail(store,id)]);
 assert.equal(a,b);
 assert.equal(a,await attachmentThumbnail(store,id));
 assert.ok(Math.max(...dimensions(a))<=880);
 assert.deepEqual(fs.readFileSync(file),bytes);
 assert.deepEqual(store.snapshot(),before);
 other.add('合同.pdf',Buffer.from('%PDF-wrong'),id);
 await assert.rejects(attachmentThumbnail(other.store,id),{status:422});
 fs.unlinkSync(file);
 await assert.rejects(attachmentThumbnail(store,id),{status:409});
 store.sqlite.prepare('DELETE FROM ledger_uploads WHERE id=?').run(id);
 await assert.rejects(attachmentThumbnail(store,id),{status:404});
});
test('图片小图保留比例，含 PNG、JPEG 和 WebP，无需打开原件',async t=>{
 const {store,add}=fixture(t);
 for (const [name,data] of [
  ['图片.png','iVBORw0KGgoAAAANSUhEUgAAAAcAAAADCAIAAADQoYKSAAAAFElEQVR4nGP8Xx/AgAGYMIVwigIAdTcB1H7wn58AAAAASUVORK5CYII='],
  ['封面.webp','UklGRjoAAABXRUJQVlA4IC4AAADQAQCdASoHAAMAAUAmJaACdLoB+AADsAD+7a/f/nYNiXa8c//srH0rH0rH7lAA']]){
  assert.deepEqual(dimensions(await attachmentThumbnail(store,add(name,Buffer.from(data,'base64')))),[7,3]);
 }
 const large=encode({width:1800,height:900,data:Buffer.alloc(1800*900*4,255)},68).data;
 assert.deepEqual(dimensions(await attachmentThumbnail(store,add('扫描件.JPEG',large))),[880,440]);
 const exif=Buffer.from('ffe1002245786966000049492a0008000000010012010300010000000600000000000000','hex');
 const rotated=Buffer.concat([large.subarray(0,2),exif,large.subarray(2)]);
 assert.deepEqual(dimensions(await attachmentThumbnail(store,add('手机照片.jpg',rotated))),[440,880]);
});
test('合同只取有限的 DOCX 正文，无解析条件不退回原文件',async t=>{
 const {store,dir,add}=fixture(t);
 const f=path.join(dir,'sample.docx');
 writeZip(f,[{name:'[Content_Types].xml',bytes:Buffer.from('<Types/>')},
  {name:'word/document.xml',bytes:Buffer.from('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>'+'示范合同'.repeat(200)+'</w:t></w:r></w:p></w:body></w:document>')}]);
 assert.deepEqual(await attachmentThumbnail(store,add('示范.docx',fs.readFileSync(f))),{previewKind:'text',text:'示范合同'.repeat(105)});
 for(const [name,status] of [['a.mp4',415],['b.png',422],['c.docx',422]])await assert.rejects(attachmentThumbnail(store,add(name,Buffer.from('not media'))),{status});
 const id=add('超限.jpg',Buffer.alloc(1));
 store.sqlite.prepare('UPDATE ledger_uploads SET size=? WHERE id=?').run(25*1024*1024,id);
 await assert.rejects(attachmentThumbnail(store,id),{status:413});
 await assert.rejects(attachmentThumbnail(store,'../'),{status:400});
});
test('缩略图只允许与附件相同的读取权限',()=>{
 const route='/api/files/'+randomUUID()+'/thumbnail';
 const actor={source:'local',roles:[],permissions:['finance.read']};
 requireLocalPath(actor,'GET',route);
 for(const other of [{permissions:[]},{permissions:['project.read']},{roles:['employee']}]){
  assert.throws(()=>requireLocalPath({...actor,...other},'GET',route));
 }
 assert.throws(()=>requireLocalPath(actor,'POST',route));
});
