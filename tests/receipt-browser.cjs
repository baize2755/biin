// Uses synthetic invoices and mocked APIs; never connects to the user's account.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const root=path.resolve(__dirname,'../cloud/public');
const company={kind:'settings',id:'settings',name:'测试影像公司',taxId:'91330000TEST1234567',startDate:'2026-11-01'},vendor={kind:'contact',id:'vendor',name:'测试器材公司',taxId:'91330000VENDOR12345'};
const confidence=Object.fromEntries(['date','totalAmount','taxAmount','taxRate','invoiceNumber','seller','buyer','payer','payee','summary','projectName'].map(k=>[k,.99]));
function doc(extra={}){return {key:'0',kind:'invoice',invoiceType:'电子发票',invoiceNumber:'00001234567890123456',issueDate:'2026-11-02',paymentDate:'',currency:'CNY',totalAmount:1060,netAmount:1000,taxAmount:60,taxRate:6,seller:{name:vendor.name,taxId:vendor.taxId},buyer:{name:company.name,taxId:company.taxId},payer:{},payee:{},summary:'灯光器材租赁',projectName:'',confidence,extractionWarnings:[],warnings:[],fields:{},...extra};}
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64');
const server=http.createServer((req,res)=>{const p=new URL(req.url,'http://local').pathname;if(p==='/account-session.js'){res.setHeader('Content-Type','application/javascript');return res.end('');}const name=p.replace(/^\/ledger\/?/,'')||'index.html';if(!/^[\w.-]+$/.test(name)||!fs.existsSync(path.join(root,name))){res.statusCode=404;return res.end('Not found');}res.setHeader('Content-Type',name.endsWith('.js')?'application/javascript':name.endsWith('.css')?'text/css':name.endsWith('.html')?'text/html':'application/octet-stream');res.end(fs.readFileSync(path.join(root,name)));});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const url='http://127.0.0.1:'+server.address().port+'/ledger/';
 const launch={headless:true,executablePath:process.env.BROWSER_EXECUTABLE||undefined,args:['--no-sandbox','--disable-dev-shm-usage']};
 if(process.env.BROWSER_ARGS_MODULE){launch.args=require(process.env.BROWSER_ARGS_MODULE).args;launch.env={...process.env,LD_LIBRARY_PATH:path.dirname(launch.executablePath),FONTCONFIG_PATH:path.join(path.dirname(launch.executablePath),'fonts')};}
 let browser;const pageErrors=[];
 async function setup({mode='single',mobile=false}={}){
  browser=await chromium.launch(launch);const instance=browser;const realContext=await instance.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:1000}}),page=await realContext.newPage();const context={async close(){await realContext.close().catch(()=>{});await instance.close();}};page.on('pageerror',e=>pageErrors.push(e.message));
  const state={uploads:0,recognitions:0,writes:[],rows:[company,vendor],revision:0,reply:null};
  await page.route('**/ledger/api/**',async route=>{const req=route.request(),p=new URL(req.url()).pathname.slice('/ledger'.length);let body,status=200;
   if(p==='/api/info')body={version:'1.3.4',cloud:true,records:state.rows.length,revision:state.revision};
   else if(p.startsWith('/api/data')){if(req.method()==='POST'){const b=JSON.parse(req.postData());state.writes.push(b);for(const op of b.ops){state.rows=state.rows.filter(r=>r.id!==op.record.id);if(op.action==='save')state.rows.push(op.record);}state.revision++;body={ok:true,revision:state.revision};}else body={records:state.rows,revision:state.revision};}
   else if(p==='/api/files'){state.uploads++;body={id:'10000000-0000-4000-8000-00000000000'+state.uploads,name:'测试票据.png',size:png.length};}
   else if(p==='/api/receipts/recognize'){state.recognitions++;if(mode==='model-key'){status=409;body={error:'豆包视觉连接凭据无效，请检查后台模型配置；附件已保留'};}else if(mode==='failure'&&state.recognitions===1){status=503;body={error:'模拟网络失败，请重试'};}else{if(mode==='deferred')await new Promise(resolve=>state.reply=resolve);body={ok:true,fileId:JSON.parse(req.postData()).fileId,model:'vision-test',warnings:[],documents:mode==='multiple'?[doc(),doc({key:'1',invoiceNumber:'00001234567890123457',totalAmount:2120,netAmount:2000,taxAmount:120})]:mode==='new-contact'?[doc({seller:{name:'新供应商公司',taxId:'91330000NEW12345678'}})]:[doc()]};}}
   else if(p.endsWith('/thumbnail')){
    state.thumbnails=(state.thumbnails||0)+1;
    const image=require('../desktop/vendor/jpeg-js/encoder.cjs')({width:16,height:10,data:Buffer.alloc(16*10*4,230)},60);
    body={previewKind:'image',mime:'image/jpeg',base64:image.data.toString('base64')};
   }
   else if(p==='/api/receipts/status')body={configured:true,model:'vision-test'};
   else{status=404;body={error:'unmocked '+p};}
   await route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
  });
  await page.goto(url);if(mobile)await page.getByRole('button',{name:'打开导航',exact:true}).click();await page.getByRole('button',{name:'发票与凭证',exact:true}).click();await page.getByRole('button',{name:'上传发票 / 凭证',exact:true}).click();
  const receiptDialog=page.getByRole('dialog',{name:'记一笔业务',exact:true});
  await receiptDialog.waitFor();
  const counterparty=receiptDialog.getByRole('combobox',{name:'合作方',exact:true});
  return {page,context,state,counterparty,upload:()=>page.locator('.record-drawer input[type=file]').setInputFiles({name:'测试票据.png',mimeType:'image/png',buffer:png})};
 }
 try{
  {const {page,context,state,counterparty,upload}=await setup();await upload();await page.locator('.receipt-applied').waitFor();await page.getByLabel('业务场景',{exact:true}).selectOption('mgmt_ap');assert.equal(await page.getByLabel('含税金额 / 实际收付额',{exact:true}).inputValue(),'1060');assert.equal(await page.getByLabel('本行票面税额（选填）',{exact:true}).inputValue(),'60');assert.equal(await page.getByLabel('发票号码',{exact:true}).inputValue(),'00001234567890123456');assert.equal(await counterparty.inputValue(),'vendor');assert.equal(state.writes.length,0);await page.getByRole('button',{name:'保存并记账',exact:true}).click();await page.waitForFunction(()=>!document.querySelector('.record-drawer'));assert.equal(state.writes.length,1);assert.equal(state.writes[0].ops.length,1);assert.equal(state.writes[0].ops[0].record.attachments.length,1);
   await page.getByLabel('查看月份',{exact:true}).fill(state.writes[0].ops[0].record.date.slice(0,7));
   const link=page.locator('.file-link').first();
   await link.waitFor({timeout:4000});
   assert.equal(state.thumbnails,undefined);
   await link.hover();
   const image=page.locator('.attachment-float img');
   await image.waitFor({timeout:4000});
   await page.waitForFunction(()=>document.querySelector('.attachment-float img')?.naturalWidth===16);
   await page.mouse.move(5,5);await image.waitFor({state:'hidden'});
   await link.focus();await image.waitFor({timeout:4000});
   await page.keyboard.press('Escape');await image.waitFor({state:'hidden'});
   assert.equal(state.thumbnails,2);
   assert.equal(state.writes.length,1);
   console.log('PASS hover + keyboard preview without opening the original');
   console.log('PASS upload → autofill → review → explicit save');await context.close();}
  {const {page,context,state,upload}=await setup({mode:'deferred'});await page.getByLabel('业务场景',{exact:true}).selectOption('mgmt_ap');await upload();await page.getByText('豆包正在识别票据…',{exact:true}).waitFor();await page.getByLabel('含税金额 / 实际收付额',{exact:true}).fill('123.45');const dateInput=page.getByLabel('业务日期',{exact:true}),day=new Date((await dateInput.inputValue())+'T12:00:00Z');day.setUTCDate(day.getUTCDate()+1);const editedDate=day.toISOString().slice(0,10);await dateInput.fill(editedDate);state.reply();await page.locator('.receipt-applied').waitFor();assert.equal(await page.getByLabel('含税金额 / 实际收付额',{exact:true}).inputValue(),'123.45');assert.equal(await page.getByLabel('业务日期',{exact:true}).inputValue(),editedDate);assert.ok(await page.locator('.receipt-conflicts').isVisible());await page.getByRole('button',{name:'撤销本次填入',exact:true}).click();assert.equal(await page.getByLabel('含税金额 / 实际收付额',{exact:true}).inputValue(),'123.45');assert.equal(await page.getByLabel('业务日期',{exact:true}).inputValue(),editedDate);assert.equal(await page.getByLabel('发票号码',{exact:true}).inputValue(),'');console.log('PASS preserve mid-request edits and undo automatic fields');await context.close();}
  {const {page,context,state,upload}=await setup({mode:'failure'});await upload();await page.getByText('附件已保留，识别未完成',{exact:true}).waitFor();assert.equal(await page.locator('.attached-file').count(),1);await page.getByRole('button',{name:'重试识别',exact:true}).click();await page.locator('.receipt-applied').waitFor();assert.equal(state.uploads,1);assert.equal(state.recognitions,2);console.log('PASS retry without a duplicate upload');await context.close();}
  {const {page,context,upload}=await setup({mode:'multiple'});await page.getByLabel('业务场景',{exact:true}).selectOption('mgmt_ap');await upload();await page.locator('.receipt-choices').waitFor();assert.equal(await page.getByLabel('含税金额 / 实际收付额',{exact:true}).inputValue(),'');await page.locator('.receipt-choices button').nth(1).click();await page.locator('.receipt-applied').waitFor();assert.equal(await page.getByLabel('含税金额 / 实际收付额',{exact:true}).inputValue(),'2120');await page.getByLabel('业务场景',{exact:true}).selectOption('deduct_vat');assert.equal(await page.getByLabel('本次税额',{exact:true}).inputValue(),'120');console.log('PASS select one invoice and recompute tax-only amount after scene change');await context.close();}
  {const {page,context,state,counterparty,upload}=await setup({mode:'new-contact',mobile:true});await upload();await page.locator('.receipt-applied').waitFor();await page.getByLabel('业务场景',{exact:true}).selectOption('mgmt_ap');assert.ok((await counterparty.locator('option:checked').textContent()).includes('新供应商公司'));await page.screenshot({path:process.env.QA_SCREENSHOT||'/tmp/filmledger-receipt-mobile.png',fullPage:true});await page.getByRole('button',{name:'保存并记账',exact:true}).click();await page.waitForFunction(()=>!document.querySelector('.record-drawer'));assert.equal(state.writes[0].ops.length,2);assert.equal(state.writes[0].ops[0].record.kind,'contact');assert.equal(state.writes[0].ops[1].record.contactId,state.writes[0].ops[0].record.id);console.log('PASS mobile new counterparty saved atomically with entry');await context.close();}
  {const {page,context,state,upload}=await setup({mode:'model-key'});await page.getByLabel('业务场景',{exact:true}).selectOption('mgmt_ap');await page.getByLabel('含税金额 / 实际收付额',{exact:true}).fill('123.45');await upload();await page.getByRole('alert').filter({hasText:'豆包视觉连接凭据无效'}).waitFor();assert.ok(await page.getByRole('dialog',{name:'记一笔业务'}).isVisible());assert.ok(page.url().includes('/ledger/'));assert.equal(await page.getByLabel('含税金额 / 实际收付额',{exact:true}).inputValue(),'123.45');assert.equal(state.uploads,1);assert.equal(state.writes.length,0);console.log('PASS invalid model credentials keep unsaved form and account page');await context.close();}
  assert.deepEqual(pageErrors,[]);console.log('6 browser flows passed; no page errors.');
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);server.close();process.exitCode=1});
