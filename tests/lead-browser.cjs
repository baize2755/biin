const {chromium}=require("playwright"),cp=require('child_process'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const scratch=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'baice-lead-browser-'));
const { firstOwnerPage } = require('./first-owner-fixture.cjs');
const root=path.resolve(process.env.APPCHECK||'./'),dir=fs.mkdtempSync(path.join(scratch,'verify-')),port=18459,local='http://127.0.0.1:'+port+'/ledger/';
let child,b,page,closed;
const password='Baice!'+require('crypto').randomBytes(15).toString('hex');
const start=()=>{
 child=cp.spawn((fs.existsSync(path.resolve(root,'runtime/node.exe'))?path.resolve(root,'runtime/node.exe'):process.execPath),['start.mjs','--no-open'],{cwd:root,env:{...process.env,ARK_API_KEY:'',BAICE_ARK_KEY:'',BAICE_ARK_MODEL:'',AI_INTERNAL_URL:'',BAICE_LEAD_ARK_KEY:'',BAICE_LEAD_ARK_MODEL:'',BAICE_PUBLIC_ORIGIN:'',BAICE_STATEMENT_ARK_KEY:'',BAICE_STATEMENT_ARK_MODEL:'',LEDGER_PORT:String(port),LEDGER_DATA_DIR:dir},stdio:['ignore','pipe','pipe']});
 child.stdout.resume();
 closed=new Promise(resolve=>child.once('close',resolve));
 child.stderr.on('data',d=>console.log(d.toString().slice(0,500)));
 return firstOwnerPage(port,dir,child);
};
const snap=async name=>{await page.waitForTimeout(450);await page.screenshot({path:path.resolve(scratch,name+'.png')})};
(async()=>{try{
 const link=await start();assert.ok(link.includes('#setup='));console.log('first startup');
 b=await chromium.launch({...(process.env.BIIN_TEST_CHROMIUM_PATH?{executablePath:process.env.BIIN_TEST_CHROMIUM_PATH}:{channel:'chrome'}),headless:true,downloadsPath:dir}); page=await b.newPage({viewport:{width:1440,height:900}});page.setDefaultTimeout(5700);
 page.on('pageerror',e=>console.log('PAGEERROR',e.message.slice(0,500)));
 page.on('response',async r=>{if(r.status()>=400)console.log('http',new URL(r.url()).pathname,r.status(),(await r.text().catch(()=>'')).slice(0,125))});
 const status=await fetch(local+'api/data');assert.equal(status.status,401);
 await page.goto(link);await page.locator('[name=brand]').fill('柏策');await page.locator('[name=month]').fill('2026-11');await page.locator('[name=password]').fill(password);await page.locator('[name=confirmPassword]').fill(password);await page.locator('#go').click();
 await page.locator('.bw-home').waitFor();await snap('home');
 const nav=name=>page.locator('.sidebar nav').getByText(name,{exact:true}).click();
 const btn=name=>page.getByRole('button',{name,exact:true}).first().click();
 const body=await page.request.get(local+'api/leads/status');assert.equal(body.status(),200);assert.equal((await body.json()).aiReady,false);
 assert.equal((await fetch(local+'api/leads/status')).status,401);
 const crm=async()=>await(await page.request.get(local+'api/crm')).json();
 await nav('商务与客户');await btn('从材料识别');await page.locator('.sl-card').waitFor();
 await page.locator('.sl-card input[type=file][multiple]').setInputFiles([
  {name:'春季客户Brief.txt',mimeType:'text/plain',buffer:Buffer.from('客户：澄野饮品\n联系人：小顾\n需求：春季品牌 TVC，30 秒主片和 15 秒竖版\n预算：12 万元\n档期：3 月 16 日拍摄')},
  {name:'客户补充.md',mimeType:'text/markdown',buffer:Buffer.from('交付：成片和竖版剪辑')},
 ]);
 await page.locator('.sl-files a').nth(1).waitFor();await btn('本地提取');
 await page.locator('.sl-review').waitFor();
 assert.equal((await crm()).leads.length,0);
 await page.locator('.sl-review .sl-advice summary').click();await page.locator('.sl-advice').getByText('怎么安排制作').waitFor();await page.locator('.sl-advice').scrollIntoViewIfNeeded();await snap('lead-review');
 await page.getByRole('button',{name:/带入表单/}).click();
 const dlg=page.locator('dialog.sl-modal');
 assert.equal(await dlg.locator('select[name=categoryId]').inputValue(),'tvc');
 assert.equal(await dlg.locator('input[name=expected]').inputValue(),'120000');
 await dlg.locator('button[type=submit]').click();await dlg.waitFor({state:'detached'});
 const now=await crm();assert.equal(now.leads.length,1);assert.equal(now.leads[0].materials.length,2);
 assert.equal(now.leads[0].company,'澄野饮品');assert.equal(now.leads[0].person,'小顾');assert.equal(now.clients.length,0);
 await page.locator('.acrm-lead button').filter({hasText:/春季品牌/}).first().click();
 assert.equal(await page.locator('.sl-original a').count(),2);
 await btn('打开项目总览');await page.locator('dialog.gv').waitFor();
 assert.ok(await page.locator('dialog.gv input').evaluateAll(boxes=>boxes.some(b=>b.value.includes('春季品牌'))));
 await page.keyboard.press('Escape');await page.locator('dialog.gv').waitFor({state:'hidden'});
 await page.locator('.acrm-lead button').filter({hasText:/春季品牌/}).first().click();
 await page.locator('dialog[open]').getByRole('button',{name:'转商机',exact:true}).click();await btn('确认转为商机');await btn('客户 Brief');
 await page.locator('.sl-original a').first().waitFor();assert.equal((await crm()).opportunities[0].categoryId,'tvc');
 await btn('返回商机跟进');await btn('从材料识别');await btn('从云盘选择');
 await page.locator('.sl-cloud-list button').filter({hasText:'春季客户Brief.txt'}).click();await page.locator('.sl-cloud-list button').filter({hasText:'客户补充.md'}).click();
 await page.getByRole('button',{name:/添加所选/}).click();await page.locator('.sl-files a').nth(1).waitFor();
 await page.setViewportSize({width:390,height:844});await snap('mobile-lead');
 assert.ok(await dlg.evaluate(d=>d.scrollWidth<=d.clientWidth+1));
 await btn('粘贴聊天');await page.getByLabel('粘贴客户沟通文字').fill('请联系 xxx@example.com');await btn('本地提取');
 await page.locator('.sl-review').waitFor();assert.ok((await page.locator('.sl-review').innerText()).includes('xxx@example.com'));
 await btn('取消');assert.equal((await crm()).leads.length,1);
 await page.setViewportSize({width:1420,height:932});await btn('公司与设置');await page.locator('#assistant-settings > summary').click();
 await page.locator('#assistant-settings').scrollIntoViewIfNeeded();await snap('assistant');
 assert.equal((await fetch(local+'api/assistant/status')).status,401);
 const report=await(await page.request.get(local+'api/assistant/status')).json();
 assert.equal(report.configured,false);assert.equal(report.mode,'agent_plan');
 assert.equal(await page.locator('#assistant-settings input[type=password]').count(),1);
 assert.equal(await page.locator('#assistant-settings input[type=file]').count(),0);
 await page.locator('#assistant-settings').getByText('连接并保存',{exact:true}).waitFor();
 assert.equal((await(await page.request.get(local+'api/leads/status')).json()).aiReady,false);
 assert.equal((await(await page.request.get(local+'api/opening/status')).json()).aiReady,false);
  console.log('PASS lead capture, two private uploads, draft only, CRM conversion and material retention, multi-select, paste, mobile layout',scratch);

}catch(e){console.error(e.message.slice(0,600),e.stack?.split('\n').find(x=>x.includes('lead-browser.cjs')));if(page){console.log((await page.locator('body').innerText()).slice(-480));await snap('failure')}console.log(scratch);process.exitCode=1}finally{if(b)await b.close();child?.kill()}})()
