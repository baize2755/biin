// Run with node tests/lead-intake-browser.cjs after build:workspace. All records are synthetic.
// A real localhost origin is necessary to verify the installed share target and the POST → GET handoff.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require('playwright'),{build}=require('esbuild');
const dir=process.env.BIIN_INTAKE_CAPTURES;
const app=[
'import React from "react"; import {createRoot} from "react-dom/client";',
'import LeadDesk from "./src/LeadDesk"; import LeadShareNotice from "./src/LeadShare"; import {AssetAccess} from "./src/AssetButton";',
'const current={id:"lead1",title:"春季品牌提案",company:"澄野设计",phase:"proposal",person:"张老师",contact:"",notes:"",owner:"商务",next:"发送第一稿",followUpDate:"2027-03-12",source:"微信",status:"open",history:[],materials:[{id:"original",name:"原始需求.docx",mime:"",size:1000}]};',
'const crm={revision:3,clients:[{id:"client",name:"澄野设计"}],people:[],leads:[current]};',
'window.calls=[]; window.saved=[]; window.uploads=[]; window.version=2; window.ai=true;',
'window.filmledger={workspaceFetch:async(url,conf)=>{',
'if(url.endsWith("/status"))return Response.json({aiReady:window.ai,intakeVersion:window.version});',
'if(url.includes("/upload?")){const u=new URL(url,location.origin); if(u.searchParams.get("private")!=="1")throw Error("not private");',
'const name=u.searchParams.get("name"); window.uploads.push(name);return Response.json({id:"file"+window.uploads.length,name,size:conf.body.size,private:true,mime:conf.body.type})}',
'if(!url.endsWith("/recognize"))throw Error("unexpected network operation");',
'window.calls.push({text:conf.body.get("text"),ids:conf.body.getAll("id"),ai:conf.body.get("allowAI")});',
'return Response.json({intakeVersion:2,source:"本地提取",warnings:[],',
'draft:{title:"春季品牌提案",company:"澄野",person:"顾老师",contact:"sample_studio",expectedCents:2400000,source:"微信",notes:"提交品牌提案"},',
'follow:{note:"提交春季提案",phase:"submitted",next:"确认样张",followUpDate:"2027-03-16"},',
'matches:[{type:"lead",...current,reason:"客户名称相同 · 需求相似"},{id:"client",type:"client",title:"澄野设计",reason:"联系人相符"}]})}};',
'const root=createRoot(document.getElementById("app"));',
'function Test(){const [quick,show]=React.useState(0); const [can,allow]=React.useState(true);window.allow=allow;',
'const [rev,bump]=React.useState(crm.revision);window.bump=()=>bump(r=>r+1);',
'return <AssetAccess.Provider value={can}><LeadShareNotice account="demo" allowed={can} open={()=>show(n=>n+1)}/>',
'<LeadDesk key={quick} quickAdd={!!quick} crm={{...crm,revision:rev}} canWrite clearError={()=>{}} today="2027-03-07" save={async command=>{window.saved.push(command);if(command.action==="touch_lead"){current.history.push({actorName:"商务",date:"2027-03-07",...command,id:"event",materials:[{id:"file1",name:"方案.docx",size:100}]})}return true}}/></AssetAccess.Provider>}',
'root.render(<React.StrictMode><Test/></React.StrictMode>);'
].join('\n');
(async()=>{
 const {outputFiles}=await build({loader:{'.webp':'dataurl'},stdin:{contents:app,loader:'tsx',resolveDir:process.cwd()},bundle:true,write:false,format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},platform:'browser'});
 const manifest=JSON.parse(fs.readFileSync('cloud/public/manifest.webmanifest','utf8'));
 const target=manifest.share_target;
 assert.equal(target.method,'POST');assert.equal(target.action,'/ledger/share-lead');assert.equal(target.enctype,'multipart/form-data');
 assert.ok(target.params.files[0].accept.includes('application/pdf'));
 assert.equal(fs.readFileSync('cloud/public/sw.js','utf8'),fs.readFileSync('cloud/lead-share-worker.js','utf8'));
 const received=[],errors=[];
 const server=http.createServer((req,res)=>{
  received.push([req.method,req.url]);
  const send=(type,s)=>{res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'});res.end(s)};
  if(req.url==='/ledger/sw.js')return send('text/javascript',fs.readFileSync('cloud/public/sw.js'));
  if(req.url==='/ledger/test.js')return send('text/javascript',outputFiles[0].contents);
  if(req.url==='/ledger/style.css')return send('text/css',fs.readFileSync('cloud/public/style.css'));
  if(req.url==='/ledger/receive')return send('text/html; charset=UTF-8','<!DOCTYPE html><form action="'+target.action+'" enctype="'+target.enctype+'" method="post"><input name="text"><input type="file" name="'+target.params.files[0].name+'" multiple><button>share</button></form><script>navigator.serviceWorker.register("/ledger/sw.js", {scope:"/ledger/"})</script>');
  if(req.url==='/ledger/')return send('text/html; charset=UTF-8','<!DOCTYPE html><html lang="zh-CN"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/ledger/style.css"><style>html,body{overflow:auto;margin:0;padding:0}</style><main class="acrm" id="app"></main><script src="/ledger/test.js"></script></html>');
  res.writeHead(404);res.end();
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({...(process.env.BIIN_TEST_CHROMIUM_PATH?{executablePath:process.env.BIIN_TEST_CHROMIUM_PATH}:{channel:'chrome'}),headless:true});
 try{
 const a=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 a.setDefaultTimeout(5500);
 a.on('pageerror',e=>errors.push(e.message));a.on('request',req=>{if(!req.url().startsWith(origin)&&!req.url().startsWith('data:'))errors.push('unexpected origin')});
 const btn=name=>a.getByRole('button',{name,exact:true});
 const shot=async name=>{
  await a.waitForFunction(()=>!document.getAnimations().some(a=>a.playState==="running"&&a.effect?.getTiming().iterations===1));
  const overflow=await a.evaluate(()=>[...document.querySelectorAll('dialog[open], .sl-card,.sl-shared,.sl-review,.sl-existing,.sl-inbox')].filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.className));
  assert.deepEqual(overflow,[],name+' horizontal overflow');
  if(dir){fs.mkdirSync(dir,{recursive:true});await a.screenshot({path:path.join(dir,name+'.png'),animations:'disabled'})}
 };
 const share=async(text,filename)=>{
   await a.goto(origin+'/ledger/receive');
   await a.waitForFunction(()=>!!navigator.serviceWorker.controller);
   await a.locator('input[name=text]').fill(text);
   if(filename)await a.locator('input[type=file]').setInputFiles({name:filename,mimeType:'application/octet-stream',buffer:Buffer.from("Synthetic sample")});
   else await a.locator('input[type=file]').evaluate(n=>n.remove());
   await a.locator('button').click();
   await a.locator('.sl-inbox').waitFor();
   assert.equal(a.url(),origin+'/ledger/');
   assert.deepEqual(await a.evaluate(()=>[window.uploads,window.calls,window.saved]),[[],[],[]]);
   assert.equal(await a.evaluate(()=>localStorage.length+sessionStorage.length),0);
 };
 const text='顾老师：春季品牌提案已提交，3 月 16 日联系确认样张。';
 await share(text,'方案.docx');
 await shot('web-01-inbox');
 await btn('核对并记线索').click();
 await a.getByText('上传到内部云盘并导入').waitFor();
 await shot('web-02-confirm');
 await a.locator('input[name=title]').fill('保留我的文字');
 await btn('上传到内部云盘并导入').click();
 await btn('本地提取').waitFor();
 assert.deepEqual(await a.evaluate(()=>[window.uploads,window.calls,window.saved]),[['方案.docx'],[],[]]);
 assert.equal(await a.getByLabel('粘贴客户沟通文字').inputValue(),text);
 await btn('本地提取').click();
 await a.locator('.sl-existing').waitFor();
 assert.deepEqual(await a.evaluate(()=>window.calls),[{text,ids:['file1'],ai:'false'}]);
 await a.locator('.sl-existing').evaluate(n=>n.scrollIntoView({block:'start'}));
 await shot('web-03-match');
 await btn('使用客户名称').click();
 assert.equal(await a.getByPlaceholder('暂不知道可留空').inputValue(),'澄野设计');
 const choices=await a.locator('.sl-row input:checked').count();
 assert.ok(choices>0);
 await btn('追加跟进').click();
 await a.getByRole('dialog',{name:'追加跟进'}).waitFor();
 await shot('web-04-follow');
 assert.equal(await a.locator('[name=note]').inputValue(),'提交春季提案');
 assert.equal(await a.locator('[name=company]').inputValue(),'澄野设计');
 assert.equal(await a.locator('[name=next]').inputValue(),'发送第一稿');
 assert.equal(await a.locator('[name=phase]').inputValue(),'proposal');
 assert.equal(await a.locator('[name=followUpDate]').inputValue(),'2027-03-12');
 await btn('返回新建，恢复原稿').click();
 await a.locator('.sl-review').waitFor();
 assert.equal(await a.locator('.sl-row input:checked').count(),choices);
 assert.equal(await a.locator('input[name=title]').inputValue(),'保留我的文字');
 await btn('追加跟进').click();
 await btn('展开识别建议').click();
 for(const field of ['下一步','下次联系','建议阶段'])await a.locator('.sl-row').filter({hasText:field}).locator('input').check();
 await btn('带入表单 · 3').click();
 assert.equal(await a.locator('[name=next]').inputValue(),'确认样张');
 assert.equal(await a.locator('[name=followUpDate]').inputValue(),'2027-03-16');
 assert.equal(await a.locator('[name=phase]').inputValue(),'submitted');
 assert.deepEqual(await a.evaluate(()=>window.saved),[]);
 await btn('保存跟进').click();
 const [record]=await a.evaluate(()=>window.saved);
 assert.equal(record.id,'lead1');assert.equal(record.action,'touch_lead');assert.equal(record.contact,'sample_studio');
 assert.deepEqual(record.materialIds,['file1']);assert.ok(record.requestId.length===32);
 await btn('查看线索 春季品牌提案').click();
 await a.locator('.sl-original a').first().waitFor();
 assert.equal(await a.locator('.sl-original a').count(),2);
 await btn('推进时间线').click();
 await a.locator('.pitch-line .sl-original a').waitFor();
 await btn('更新进展').click();
 await btn('仅本地').click();await btn('粘贴聊天').click();
 await a.getByLabel('粘贴客户沟通文字').evaluate(el=>{
   const dt=new DataTransfer();dt.items.add(new File(['sample'],'微信截图.png',{type:'image/png'}));
   el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}));
 });
 await a.getByText('微信截图.png').waitFor();
 await btn('本地提取').click();
 await a.locator('.sl-review').waitFor();
 assert.equal(await a.locator('.sl-existing').count(),0);
 await a.evaluate(()=>window.bump());
 await a.getByText('线索已更新，请先核对最新内容，再重新填写。').waitFor();
 assert.ok(await btn('保存').isDisabled());
 await btn('取消').click();
 await a.evaluate(()=>window.version=1);
 await btn('查看线索 春季品牌提案').click();
 await btn('记跟进').click();
 await a.getByText('当前工作台暂不支持跟进识别，仍可手动记录。').waitFor();
 assert.equal(await a.locator('.sl-card').count(),0);
 await btn('取消').click();
 await a.evaluate(()=>window.allow(false));
 await btn('记线索').click();
 assert.equal(await a.locator('.sl-card').count(),0);
 await btn('取消').click();
 await share('一段分享内容','不支持.zip');
 await a.getByText(/未接收本次分享/).waitFor();
 await btn('清除本机分享').click();
 await a.setViewportSize({width:1340,height:950});
 await share(text);
 await btn('核对并记线索').click();
 await btn('导入聊天文字').click();await btn('本地提取').click();
 await a.locator('.sl-existing').waitFor();
 await shot('web-05-wide');
 await a.locator('.sl-row').filter({hasText:'下次联系'}).locator('input').check();
 await a.locator('.sl-review>.sl-actions .sl-main').click();
 await btn('保存').click();
 const [saved]=await a.evaluate(()=>window.saved);
 assert.equal(saved.action,'save_lead');assert.equal(saved.title,'春季品牌提案');assert.equal(saved.followUpDate,'2027-03-16');
 assert.deepEqual(received.filter(([m,p])=>m!=='GET'||p.includes('lead-share')||p.includes('share-lead')),[]);
 assert.deepEqual(errors,[]);
 console.log('PASS installed share POST stays on device, valid/invalid intake, local consent, re-selection, match and restoration, follow-up originals, timeline, paste, permissions, legacy server, conflict, new lead, narrow and wide screens');
 }catch(e){if(dir)await browser.contexts()[0]?.pages()[0]?.screenshot({path:path.join(dir,'web-failure.png')}).catch(()=>{});throw e}
 finally{await browser.close();server.closeAllConnections();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
