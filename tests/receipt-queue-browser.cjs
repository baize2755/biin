// Isolated queue/attachment tests. No user data, network or real model calls.
// node tests/receipt-queue-browser.cjs (Chrome + Playwright)
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright'),{build}=require('esbuild');
const dir=path.resolve(__dirname,'../src');
const boot=[
 'import {createRoot} from "react-dom/client";',
 'const root=createRoot(document.querySelector("main"));',
 'const initial={kind:"entry",id:"fixture",date:"2026-12-16",doc:"YW-202612-0001",type:"",amount:"",rate:6,vat:"",deductible:false,evidence:"待补"};',
 'const org={kind:"settings",id:"settings",name:"测试公司",taxId:"TEST-01",startDate:"2026-01-01"};',
 'const vendor={kind:"contact",id:"vendor",name:"虚构灯光社",taxId:"TEST-02"};',
 'window.openDraft=(task,other=false)=>{const rows=[org,vendor];if(other)rows.push({...initial,kind:"entry",id:"newer"});root.render(<React.StrictMode><RecordForm initial={task?.draft.initial||initial} records={rows} calc={{month:"2026-12"}} mode="real" taskAccess={!window.direct} receiptTask={task} caseRoot="linked" saving={false} close={()=>root.render(null)} onSave={r=>window.posts.push(r)} notify={s=>window.messages.push(s)}/></React.StrictMode>)};',
 'window.openDraft();'
].join('\n');
(async()=>{
 const out=await build({stdin:{contents:fs.readFileSync(path.join(dir,'FilmApp.tsx'),'utf8')+'\n'+boot,loader:'tsx',resolveDir:dir},bundle:true,write:false,plugins:[{name:'styles',setup(b){b.onResolve({filter:/\.css$/},r=>({namespace:'style',path:r.path}));b.onLoad({filter:/.*/,namespace:'style'},()=>({contents:'',loader:'js'}))}}],format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},platform:'browser',target:['chrome100']});
 const browser=await chromium.launch(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE,headless:true}:{channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1380,height:910}});page.setDefaultTimeout(6500);
  const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.message.slice(0,180))});page.on('dialog',async dialog=>dialog.accept());
  const css=['style','baice-brand','baice-refined','work','workspace31','workspace32','workspace33'].map(n=>fs.readFileSync(path.join(dir,n+'.css'),'utf8').replace(/^@import.*$/gm,'')).join('\n');
  await page.route('**/*',r=>r.request().url()==='http://localhost/'?r.fulfill({contentType:'text/html',body:'<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"><style>'+css+'</style></head><body><main></main></body></html>'}):r.abort());
  await page.goto('http://localhost/');
  await page.evaluate(()=>{
   window.BAICE_STANDALONE=true;window.BAICE_AI=true;
   window.jobs={};window.uploads=0;window.messages=[];window.posts=[];window.creations=[];
   window.fetch=async(url,options)=>{
    if(url!=='/api/files')throw Error('unexpected external request');
    return Response.json({id:'file-'+(++window.uploads),name:options.body.get('file').name});
   };
   window.filmledger={cloud:true,receipts:{recognize(){throw Error('unexpected nonqueued recognition')}},workspaceFetch:async (route,opts)=>{
    const id=new URL(route,location.origin).searchParams.get('id');
    if(id)return window.jobs[id]?Response.json(window.jobs[id]):Response.json({error:'任务不存在'},{status:404});
    const q=JSON.parse(opts.body);
    switch(q.action){
     case 'start':window.jobs[q.id]={...q,status:'running'};window.creations.push(q.id);break;
     case 'draft':window.jobs[q.id].draft=q.draft;break;
     case 'remove':delete window.jobs[q.id];break;
     default:throw Error('unexpected task action');
    }
    return Response.json({ok:true});
   }};
   window.job=()=>Object.values(window.jobs).at(-1);
   window.finish=(error='',wrong=false)=>{
    const j=window.job();j.status=error?'failed':'done';j.error=error;
    if(!error)j.result={source:'pdf-text',fileId:wrong?'outdated':j.input.fileId,model:'pdf-text',warnings:[],documents:[{key:'0',kind:'invoice',invoiceType:'电子发票',invoiceNumber:'00001234567890123456',issueDate:'2026-12-11',currency:'CNY',totalAmount:1060,netAmount:1000,taxAmount:60,taxRate:6,seller:{name:'虚构灯光社',taxId:'TEST-02'},buyer:{name:'测试公司',taxId:'TEST-01'},payer:{},payee:{},summary:'器材租赁',projectName:'',confidence:{date:.99,totalAmount:.99,taxAmount:.99,taxRate:.99,invoiceNumber:.99,seller:.99,buyer:.99,summary:.99},extractionWarnings:[],warnings:[],fields:{}}]};
   };
  });
  await page.addScriptTag({content:out.outputFiles[0].text});
  const field=name=>page.getByLabel(name,{exact:true}),btn=name=>page.getByRole('button',{name,exact:true});
  const upload=async(name='测试.pdf')=>{await page.locator('.record-drawer input[type=file]').setInputFiles({name,mimeType:'application/pdf',buffer:Buffer.from('fixture')});await btn('转到后台').waitFor();await page.waitForFunction(()=>!!window.job())};
  const closed=()=>page.waitForFunction(()=>!document.querySelector('.record-drawer'));
  const reopen=async()=>{await page.evaluate(()=>window.openDraft(structuredClone(window.job()),true));await page.locator('.record-drawer').waitFor()};
  const amount=field('含税金额 / 实际收付额'),vat=field('本行票面税额（选填）');
  await upload();
  await field('业务场景').selectOption('mgmt_ap');await amount.fill('123.45');await field('业务日期').fill('2026-12-12');await field('摘要').fill('今天先核对');
  await btn('转到后台').click();await closed();assert.equal(await page.evaluate(()=>window.job().draft.caseRoot),'linked');
  await reopen();
  await btn('转到后台').waitFor();
  assert.equal(await amount.inputValue(),'123.45');
  await field('摘要').fill('后台恢复后补录');
  await btn('关闭录入窗口').click();await closed();
  assert.deepEqual(await page.evaluate(()=>[window.creations.length,window.job().status]),[1,'running']);
  await page.evaluate(()=>window.finish());await reopen();
  await page.locator('.receipt-applied').waitFor();
  assert.equal(await amount.inputValue(),'123.45');assert.equal(await field('业务日期').inputValue(),'2026-12-12');
  assert.equal(await field('摘要').inputValue(),'后台恢复后补录');assert.equal(await field('内部单据号').inputValue(),'YW-202612-0002');
  assert.equal(await vat.inputValue(),'60');assert.equal(await field('发票号码').inputValue(),'00001234567890123456');
  await page.getByText('已从 PDF 原文提取',{exact:true}).waitFor();
  await page.evaluate(()=>window.dispatchEvent(new Event('dismiss-entry-task')));await closed();await reopen();
  assert.deepEqual(await page.evaluate(()=>[window.creations.length,window.job().draft.record.receiptRecognitions.length,window.posts.length]),[1,1,0]);
  await btn('撤销本次填入').click();assert.equal(await amount.inputValue(),'123.45');assert.equal(await field('发票号码').inputValue(),'');
  await btn('放弃草稿').click();await closed();
  console.log('PASS minimize, restore, number collision, manual edits, VAT, undo, no repeated task or save');
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>window.openDraft());await upload();await page.evaluate(()=>window.finish('柏策work暂未完成此操作，请稍后重试。'));
  await btn('重试识别').waitFor();assert.match(await page.getByRole('alert').textContent(),/当前附件|PDF/);
  await btn('重试识别').click();await page.waitForFunction(()=>window.creations.length===3&&Object.keys(window.jobs).length===1);
  await field('业务场景').selectOption('mgmt_ap');await vat.fill('16');await page.evaluate(()=>window.finish());
  await page.locator('.receipt-applied').waitFor();assert.equal(await vat.inputValue(),'16');
  assert.deepEqual(await page.evaluate(()=>[window.uploads,window.posts.length]),[2,0]);
  assert.ok(await page.evaluate(()=>{const el=document.querySelector('.record-drawer');return el.scrollWidth<=el.clientWidth+1}));
  await btn('放弃草稿').click();await closed();
  console.log('PASS mobile, error, retry, one copy of upload, one active task');
  await page.evaluate(()=>window.openDraft());await upload();await page.evaluate(()=>window.finish('',true));
  await btn('重试识别').waitFor();assert.match(await page.getByRole('alert').textContent(),/不一致/);
  await btn('重试识别').click();await btn('转到后台').waitFor();
  await btn('移除附件关联测试.pdf').click();await page.waitForFunction(()=>!window.job());
  await page.waitForTimeout(950);
  assert.equal(await page.locator('.receipt-result').count(),0);assert.equal(await amount.inputValue(),'');
  assert.deepEqual(errors,[]);
  console.log('PASS reject wrong file and stale response after unlink');
  await btn('取消').click();await closed();
  await page.evaluate(()=>{
   window.direct=true;
   window.filmledger.receipts.recognize=()=>new Promise((_,reject)=>{window.failDirect=()=>reject(Error('豆包视觉连接凭据无效，请检查模型配置。'))});
   window.openDraft();
  });
  await page.locator('.record-drawer input[type=file]').setInputFiles({name:'记录.png',mimeType:'image/png',buffer:Buffer.from('fixture')});
  await page.waitForFunction(()=>!!window.failDirect);await field('摘要').fill('服务异常，暂存手写');
  await page.evaluate(()=>window.failDirect());
  await btn('重试识别').waitFor();
  assert.match(await page.getByRole('alert').textContent(),/连接凭据无效/);
  assert.equal(await field('摘要').inputValue(),'服务异常，暂存手写');
  assert.equal(await page.evaluate(()=>Object.keys(window.jobs).length),0);
  assert.deepEqual(errors,[]);
  console.log('PASS non-queue fallback, safe error and manual input');
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
