import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createServer} from 'node:http';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {createWebsite} from '../cloud/website.mjs';
import {createDrive} from '../cloud/drive.mjs';
import {readZip,writeZip} from '../desktop/archive.mjs';
import {cleanDraft,publicSite} from '../lib/website.mjs';
import {renderWebsite} from '../lib/website-render.mjs';

const logo=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const owner={source:'local',roles:['admin']};
function makeSlides(file){
 const contents={
  '[Content_Types].xml':'<Types/>',
  'ppt/presentation.xml':'<p:presentation><p:sldIdLst><p:sldId id="1" r:id="rId1"/><p:sldId id="2" r:id="rId2"/></p:sldIdLst></p:presentation>',
  'ppt/_rels/presentation.xml.rels':'<Relationships><Relationship Id="rId1" Target="slides/slide1.xml"/><Relationship Id="rId2" Target="/ppt/slides/slide2.xml"/></Relationships>',
  'ppt/slides/slide1.xml':'<p:sld><p:sp><a:p><a:r><a:t>核心案例 &lt;TEST&gt;</a:t></a:r></a:p></p:sp><p:pic><a:blip r:embed="rId3"/></p:pic><p:pic><a:blip r:embed="rId4"/></p:pic></p:sld>',
  'ppt/slides/slide2.xml':'<p:sld show="0"><p:sp><a:p><a:r><a:t>隐藏页</a:t></a:r></a:p></p:sp></p:sld>',
  'ppt/slides/_rels/slide1.xml.rels':'<Relationships><Relationship Target="../media/image1.png" Id="rId3"/><Relationship Id="rId4" Target="https://example.info" TargetMode="External"/></Relationships>',
  'ppt/notesSlides/notesSlide1.xml':'<p:sld>演讲备注</p:sld>',
  'ppt/media/image1.png':logo
 };
 writeZip(file,Object.entries(contents).map(([name,value])=>({name,bytes:Buffer.from(value)})),{compress:true});
 return readFileSync(file);
}
test('公司 Logo、按需求选案例、PDF、PPTX 与客户页外链可复用，授权取消也适用于简读页和离线导出',async t=>{
 const root=mkdtempSync(join(tmpdir(),'portfolio-'));
 const sqlite=new DatabaseSync(join(root,'ledger.sqlite'));
 const store={sqlite};
 const drive=createDrive({store,root});
 const svc=createWebsite({store,drive});
 const prev=[process.env.BAICE_PUBLIC_ORIGIN,process.env.LEDGER_PORT];
 delete process.env.BAICE_PUBLIC_ORIGIN;delete process.env.LEDGER_PORT;
 const server=createServer(async(req,res)=>{
  const u=new URL(req.url,'http://localhost');
  const path=u.pathname.slice(7);
  await svc.handle({req,res,path,query:u.searchParams,actor:req.headers.owner?owner:null});
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{
  ['BAICE_PUBLIC_ORIGIN','LEDGER_PORT'].forEach((key,i)=>{if(prev[i]===undefined)delete process.env[key];else process.env[key]=prev[i]});
  await new Promise(done=>server.close(done));sqlite.close();rmSync(root,{recursive:true,force:true});
 });
 const base='http://127.0.0.1:'+server.address().port;
 const area=base+'/ledger/api/website/';
 const call=(op,data)=>fetch(area+op,{method:data?'POST':'GET',headers:{owner:'1','Content-Type':'application/json'},body:JSON.stringify(data)});
 const put=(name,bytes,privacy=false)=>drive.put({name,bytes,private:privacy}).id;
 const logoId=put('企业标志.png',logo),hidden=put('保密照片.png',logo,true);
 const pdf=put('客户手册.pdf',Buffer.from('%PDF-1.4\n%%EOF'));
 const pptx=put('对外简介.pptx',makeSlides(join(root,'profile.pptx')));
 assert.equal((await fetch(area+'brand')).status,403);
 assert.equal((await call('brand',{revision:0,id:hidden})).status,400);
 assert.equal((await call('brand',{revision:0,id:pdf})).status,400);
 assert.equal((await call('brand',{revision:0,id:logoId})).status,200);
 assert.equal((await call('brand',{revision:0,id:''})).status,409);
 const b=await (await call('brand')).json();
 assert.equal(b.id,logoId);assert.equal(b.revision,1);
 const draft={
  name:'北双',logoId,logoOnly:true,motion:false,workLayout:'reel',
  portfolio:[{title:'夏日样片',fileId:logoId,solution:'x'},{title:'花絮',fileId:logoId}],
  services:[{name:'内部工种',priceCents:190000}],solutions:[{id:'x',name:'TVC 广告',description:'公开方案'}],
  blocks:[{type:'hero'},{type:'solutions'},{type:'works'},{type:'link',title:'新片场主页',url:'https://www.xinpianchang.com/u123'},
   {type:'deck',fileId:pdf},{type:'deck',fileId:pptx},{type:'link',url:'https://hidden.example',hidden:true}]
 };
 assert.equal((await call('publish',{revision:0,draft:{...draft,logoId:hidden}})).status,400);
 const res=await call('publish',{revision:0,draft});
 const state=await res.json();assert.equal(res.status,200,state.error);
 const html=await (await fetch(state.published.url)).text();
 assert.match(html,/新片场主页/);assert.match(html,/https:\/\/www.xinpianchang.com\/u123/);
 assert.match(html,/href="#case-0"/);assert.match(html,/TVC 广告/);assert.match(html,/gallery reel/);
 assert.match(html,/data-motion="off"/);
 assert.doesNotMatch(html,new RegExp(['内部工种','190000','hidden.example','企业标志.png','对外简介','客户手册',hidden,pptx,pdf,logoId].join('|')));
 const brief=html.match(/href="(\/ledger\/share\/w\/[^"]+\/slides)"/)[1];
 const doc=html.match(/<iframe[^>]+src="([^"]+)"/)[1];
 const page=await (await fetch(base+brief)).text();
 assert.match(page,/核心案例 &lt;TEST&gt;/);assert.match(page,/data:image\/png/);
 assert.doesNotMatch(page,/隐藏页|演讲备注|example\.info|<script/);
 assert.equal((await fetch(base+doc)).headers.get('content-type'),'application/pdf');
 assert.equal((await fetch(base+brief.slice(0,-7))).headers.get('content-type'),'application/vnd.openxmlformats-officedocument.presentationml.presentation');
 const archive=await call('export');assert.equal(archive.status,200);
 const file=join(root,'site.zip');writeFileSync(file,Buffer.from(await archive.arrayBuffer()));
 const zip=readZip(file);
 try{
  const names=Array.from(zip.entries.keys()),index=zip.entries.get('index.html').read().toString();
  assert.ok(names.some(n=>n.endsWith('.pdf'))&&names.some(n=>n.endsWith('.pptx')));
  assert.ok(names.some(n=>n.endsWith('.pptx.html')&&index.includes(n)));
  assert.doesNotMatch(index,/\/ledger\/|<iframe/);
 }finally{zip.close()}
 const paired={...draft,blocks:[{type:'deck',fileId:pptx,pdfId:pdf}]};
 assert.equal((await call('save',{revision:1,draft:paired})).status,200);
 const preview=await (await call('preview')).text();
 assert.match(preview,/下载 PPTX/);assert.match(preview,/查看 PDF/);
 assert.doesNotMatch(preview,/\/slides\?/);
 sqlite.prepare('UPDATE drive_files SET private=1 WHERE id=?').run(pptx);
 assert.equal((await fetch(base+brief)).status,404);assert.equal((await call('export')).status,400);
});
test('旧草稿与推荐模块分离，外链限制协议，禁止把文档错误用作图片',()=>{
 const drive={describe:id=>({id,mime:id==='slides'?'application/vnd.ms-powerpoint':'application/pdf',private:false,size:200})};
 const draft={name:'柏策',blocks:[{type:'hero'}],services:[{name:'导演',priceCents:188800}]};
 const page=raw=>renderWebsite(publicSite(cleanDraft(raw),drive),id=>'/'+id);
 assert.doesNotMatch(page(draft),/导演/);
 for(const url of ['file:///tmp','javascript:alert(1)','https://user:pw@example.com','https://example.com/ledger/api/data'])assert.throws(()=>page({...draft,blocks:[{type:'link',url}]}));
 assert.throws(()=>page({...draft,blocks:[{type:'media',fileId:'pdf'}]}));
 assert.throws(()=>page({...draft,blocks:[{type:'deck',fileId:'slides'}]}));
 assert.match(page({...draft,blocks:[{type:'deck',fileId:'slides',pdfId:'pdf'}]}),/下载 PPT/);
});