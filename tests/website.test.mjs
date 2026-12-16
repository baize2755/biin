import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createServer} from 'node:http';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {once} from 'node:events';
import {createWebsite} from '../cloud/website.mjs';
import {createDrive} from '../cloud/drive.mjs';
import {readZip} from '../desktop/archive.mjs';
import {cleanDraft,publicSite} from '../lib/website.mjs';
import {renderWebsite} from '../lib/website-render.mjs';

const photo=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const makeDraft=({cover,privateId,video})=>({
  name:'映像工作室',city:'杭州',theme:'paper',accent:'#336633',
  headline:'让城市被看见 <script>alert(5)</script>',heroId:cover,bio:'隐藏简介',
  contact:'联系合作',email:'hello@example.com',phone:'+86 123 456',
  services:[{id:'not-for-customers',name:'导演',priceCents:379900,unit:'机位',group:'摄制',scope:'拍摄与监制'}],
  portfolio:[{fileId:video,title:'短片'},{fileId:cover,title:'作品二',url:'https://example.com/?a=3&b=4'}],
  crm:'敏感业务记录',agentSecret:'network-secrets',
  blocks:[{type:'hero'},{type:'text',title:'广告与纪录',text:'杭城印象'},
    {type:'media',fileId:privateId,hidden:true},{type:'about',hidden:true},
    {type:'services'},{type:'works'},{type:'contact'}]
});
const actor={source:'local',roles:['admin']};

test('网站、云盘和 SQLite 使用同一套真实 HTTP 接口，允许撤回、导出、只读快照和权限控制',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'website-test-'));
  const sqlite=new DatabaseSync(join(dir,'ledger.db'));
  const store={sqlite};
  const drive=createDrive({store,root:dir});
  let site=createWebsite({store,drive});
  const prev=process.env.BAICE_PUBLIC_ORIGIN,port=process.env.LEDGER_PORT;
  delete process.env.BAICE_PUBLIC_ORIGIN;
  delete process.env.LEDGER_PORT;
  const server=createServer(async(req,res)=>{
    const url=new URL(req.url,'http://localhost');
    const path=url.pathname.slice(7);
    const session=req.headers['session']==='owner'?actor:null;
    await (path.startsWith('/api/drive/')?drive:site).handle({req,res,path,actor:session,query:url.searchParams});
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async()=>{
    if(prev===undefined)delete process.env.BAICE_PUBLIC_ORIGIN;else process.env.BAICE_PUBLIC_ORIGIN=prev;
    if(port===undefined)delete process.env.LEDGER_PORT;else process.env.LEDGER_PORT=port;
    await new Promise(done=>server.close(done));
    sqlite.close();
    rmSync(dir,{recursive:true,force:true});
  });
  const base='http://127.0.0.1:'+server.address().port;
  const call=(op,data)=>fetch(base+'/ledger/api/website/'+op,{method:data?'POST':'GET',
    headers:{session:'owner','Content-Type':'application/json'},body:JSON.stringify(data)});
  const read=async(op,data)=>{
    const response=await call(op,data);
    const out=await response.json();
    assert.equal(response.status,200,JSON.stringify(out.error));
    return out;
  };
  const cover=drive.put({name:'内部拍摄花絮.png',bytes:photo,private:false}).id;
  const privateId=drive.put({name:'账单.png',bytes:photo,private:true}).id;
  const videoBytes=Buffer.concat([Buffer.from('\0\0\0 ftypisom'),Buffer.alloc(180_000,9)]);
  const video=drive.put({name:'unreleased-video.mp4',bytes:videoBytes,private:false}).id;
  const ignored=drive.put({name:'not-selected.png',bytes:photo,private:false}).id;
  const draft=makeDraft({cover,privateId,video});
  const leaked=new RegExp(['网络密钥','敏感业务记录','network-secrets','3,799','379900','隐藏简介','机位','/api/','<script>','内部拍摄花絮','unreleased-video','not-for-customers',cover,privateId,video,ignored].join('|'));
  assert.deepEqual(await read('state'),{revision:0,draft:null,localOnly:true,published:null});
  assert.equal((await fetch(base+'/ledger/api/website/state')).status,403);
  assert.equal((await call('preview')).status,400);
  assert.equal((await read('save',{draft,revision:0})).revision,1);
  assert.equal((await call('publish',{draft,revision:0})).status,409);
  assert.equal((await call('preview?revision=0')).status,409);
  assert.equal((await call('export?revision=0')).status,409);
  assert.equal((await call('publish',{draft:{...draft,heroId:privateId},revision:1})).status,400);
  assert.equal((await call('publish',{draft:{...draft,heroId:video},revision:1})).status,400);
  const preview=await (await call('preview')).text();
  assert.match(preview,new RegExp('/ledger/api/drive/file/'+cover));
  assert.equal((await read('state')).published,null);
  assert.equal((await fetch(base+'/ledger/api/website/preview')).status,403);
  const {published,revision}=await read('publish',{draft,revision:1});
  assert.equal(revision,2);
  assert.ok(published.url.startsWith(base+'/ledger/share/w/'));
  const response=await fetch(published.url);
  const html=await response.text();
  assert.equal(response.status,200);
  assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  assert.match(html,/&lt;script&gt;/);
  assert.match(html,/导演/);
  assert.doesNotMatch(html,leaked);
  assert.ok(html.indexOf('杭城印象')<html.indexOf('导演'));
  const media=[...html.matchAll(/src="(\/ledger\/share\/w\/[^"]+)"/g)].map(m=>base+m[1]);
  assert.equal(media.length,3);
  assert.equal(media[0],media[2]);
  const image=await fetch(media[0]);
  assert.match(image.headers.get('content-disposition'),/media\.png/);
  assert.deepEqual(Buffer.from(await image.arrayBuffer()),photo);
  const range=await fetch(media[1],{headers:{Range:'bytes=7-23'}});
  assert.equal(range.status,206);
  assert.deepEqual(Buffer.from(await range.arrayBuffer()),videoBytes.subarray(7,24));
  assert.equal((await fetch(media[1],{headers:{Range:'bytes=899999-'}})).status,416);
  assert.equal((await fetch(published.url+'/m/'+ignored)).status,404);
  assert.equal((await fetch(published.url,{method:'HEAD'})).status,200);
  assert.equal((await fetch(published.url,{method:'POST'})).status,405);
  const exportResponse=await call('export?revision=2');
  assert.equal(exportResponse.status,200);
  const zip=Buffer.from(await exportResponse.arrayBuffer());
  assert.equal(zip.length,Number(exportResponse.headers.get('content-length')));
  const file=join(dir,'portfolio.zip');
  writeFileSync(file,zip);
  const archive=readZip(file);
  try{
    assert.deepEqual([...archive.entries.keys()],['index.html','assets/media-001.png','assets/media-002.mp4']);
    const index=archive.entries.get('index.html').read().toString();
    assert.doesNotMatch(index,leaked);
    assert.doesNotMatch(index,/\/ledger\//);
    assert.match(index,/src="assets\/media-002.mp4"/);
    assert.deepEqual(archive.entries.get('assets/media-001.png').read(),photo);
    assert.deepEqual(archive.entries.get('assets/media-002.mp4').read(),videoBytes);
  }finally{archive.close()}
  const saved={...draft,showPrices:true,name:'尚未交付',theme:'noir'};
  await read('save',{draft:saved,revision:2});
  site=createWebsite({store,drive});
  assert.equal(await (await fetch(published.url)).text(),html);
  assert.match(await (await call('preview')).text(),/3,799/);
  const fresh=await read('publish',{draft:saved,revision:3});
  assert.equal(fresh.published.url,published.url);
  assert.equal((await fetch(media[0])).status,404);
  const newHtml=await (await fetch(published.url)).text();
  assert.match(newHtml,/3,799/);
  const newMedia=base+newHtml.match(/src="(\/ledger\/share\/w\/[^"]+)"/)[1];
  assert.equal((await fetch(newMedia)).status,200);
  sqlite.prepare('UPDATE drive_files SET private=1 WHERE id=?').run(cover);
  assert.equal((await fetch(newMedia)).status,404);
  assert.equal((await call('export')).status,400);
  assert.equal((await read('unpublish',{revision:4})).published,null);
  assert.equal((await fetch(published.url)).status,404);
  const next=await read('publish',{draft:{...saved,blocks:[{type:'contact'}]},revision:5});
  assert.notEqual(next.published.url,published.url);
  assert.equal((await fetch(published.url)).status,404);
  assert.doesNotMatch(await (await fetch(next.published.url)).text(),/杭州|导演|杭城印象|379900/);
  process.env.BAICE_PUBLIC_ORIGIN='https://portfolio.example.com';
  const remote=await read('state');
  assert.equal(remote.localOnly,false);
  assert.equal(new URL(remote.published.url).hostname,'portfolio.example.com');
});

test('公开渲染模板按白名单处理资料与嵌入，覆盖三种主题',()=>{
  const d={name:' <img src=evil> ',blocks:[{type:'hero'},{type:'services'}],showPrices:'false',
    services:[{name:'创意',priceCents:62900,unit:'次'}]};
  for(const theme of ['noir','paper','studio']){
    const view=publicSite(cleanDraft({...d,theme}),null);
    const html=renderWebsite(view,()=>null);
    assert.match(html,/&lt;img src=evil&gt;/);
    assert.doesNotMatch(html,/629|<img src=evil>|机位/);
    assert.match(html,new RegExp('body class="'+theme+'"'));
  }
  for(const url of ['javascript:alert(1)','http://abc.com','file:///media','https://example.com/ledger/api/data','https://user:pwd@example.com']){
    assert.throws(()=>cleanDraft({...d,portfolio:[{url}]}));
  }
  assert.throws(()=>cleanDraft({...d,blocks:[{type:'<svg>'}]}));
  assert.throws(()=>cleanDraft({...d,blocks:[{type:'hero',hidden:'true'}]}));
  assert.throws(()=>cleanDraft({...d,accent:'red;'}));
  assert.throws(()=>cleanDraft({...d,avatar:'data:image/svg+xml;...'}));
  assert.throws(()=>publicSite(cleanDraft({...d,blocks:[{type:'hero',hidden:true}]}),null));
});

test('旧窗口不能在草稿、隐藏模块和发布快照重新引用已删除的素材，历史失效引用可分次移除',async t=>{
  const root=mkdtempSync(join(tmpdir(),'portal-draft-guard-'));
  const sqlite=new DatabaseSync(':memory:'),store={sqlite};
  const drive=createDrive({store,root}),site=createWebsite({store,drive});
  const server=createServer(async(req,res)=>{
    const url=new URL(req.url,'http://127.0.0.1');
    await site.handle({req,res,path:url.pathname,query:url.searchParams,actor});
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async()=>{
    await new Promise(done=>server.close(done));
    sqlite.close();
    rmSync(root,{recursive:true,force:true});
  });
  const area='http://127.0.0.1:'+server.address().port+'/api/website/';
  async function post(op,draft,revision=0){
    const r=await fetch(area+op,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision,draft})});
    const data=await r.json();
    return {status:r.status,...data};
  }
  const id=drive.put({name:'样例.png',bytes:photo,private:false}).id;
  const draft={name:'虚构样板',blocks:[{type:'contact'}]};
  const stale=[
    {logoId:id},{heroId:id},{showreelId:id},{avatarId:id},
    {blocks:[...draft.blocks,{type:'deck',pdfId:id,hidden:true}]},
    {blocks:[...draft.blocks,{type:'media',fileId:id,hidden:true}]},
    {solutions:[{id:'s',fileId:id}]},{portfolio:[{fileId:id}]}
  ];
  sqlite.prepare('UPDATE drive_files SET trash=1 WHERE id=?').run(id);
  for(const patch of stale){
    for(const op of ['save','publish']){
      const r=await post(op,{...draft,...patch});
      assert.equal(r.status,409);
      assert.match(r.error,/回收站/);
    }
  }
  assert.equal((await post('save',{...draft,heroId:'missing-file'})).status,409);
  assert.equal(sqlite.prepare('SELECT revision FROM agency_website').get().revision,0);
  const old={...draft,heroId:id,logoId:id};
  sqlite.prepare('UPDATE agency_website SET draft=?').run(JSON.stringify(old));
  assert.equal((await post('save',{...draft,heroId:id})).revision,1);
  assert.equal((await post('save',old,1)).status,409);
  assert.equal((await post('save',draft,1)).revision,2);
});
