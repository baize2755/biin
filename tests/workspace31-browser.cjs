const {chromium}=require("playwright"),cp=require('child_process'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const scratch=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'baice-31-browser-'));
const root=path.resolve(process.env.APPCHECK||'./'),dir=fs.mkdtempSync(path.join(scratch,'verify-')),port=18577,local='http://127.0.0.1:'+port+'/ledger/';
let child,b,page,closed;
const password='Baice!'+require('crypto').randomBytes(15).toString('hex');
const start=async()=>new Promise((resolve,reject)=>{
 let s='';child=cp.spawn((fs.existsSync(path.resolve(root,'runtime/node.exe'))?path.resolve(root,'runtime/node.exe'):process.execPath),['start.mjs','--no-open'],{cwd:root,env:{...process.env,AI_INTERNAL_URL:'',BAICE_PUBLIC_ORIGIN:'',BAICE_STATEMENT_ARK_KEY:'',BAICE_STATEMENT_ARK_MODEL:'',LEDGER_PORT:String(port),LEDGER_DATA_DIR:dir},stdio:['ignore','pipe','pipe']});
 closed=new Promise(r=>child.once('close',c=>{r();if(c)reject(Error('启动失败 '+c))}));
 child.stderr.on('data',d=>console.log(d.toString().slice(0,500)));
 child.stdout.on('data',d=>{s+=d;const m=s.match(/http:\/\/127\.0\.0\.1:\d+\/ledger\/access\/(?:#setup=[A-Za-z0-9_-]+)?\s/);if(m)resolve(m[0].trim())});
});
const snap=async name=>{await page.waitForTimeout(450);await page.screenshot({path:path.resolve(scratch,name+'.png')})};
(async()=>{try{
 const link=await start();assert.ok(link.includes('#setup='));console.log('first startup');
 b=await chromium.launch({channel:'chrome',headless:true,downloadsPath:dir}); page=await b.newPage({viewport:{width:1440,height:900}});page.setDefaultTimeout(5700);
 page.on('pageerror',e=>console.log('PAGEERROR',e.message.slice(0,500)));
 page.on('response',async r=>{if(r.status()>=400)console.log('http',new URL(r.url()).pathname,r.status(),(await r.text().catch(()=>'')).slice(0,125))});
 const status=await fetch(local+'api/data');assert.equal(status.status,401);
 await page.addInitScript(()=>{const make=URL.createObjectURL.bind(URL);URL.createObjectURL=function(blob){window.latestBlob=blob;return make(blob)}});await page.goto(link);await page.locator('[name=brand]').fill('柏策');await page.locator('[name=month]').fill('2026-11');await snap('setup');await page.locator('[name=password]').fill(password);await page.locator('#go').click();
 await page.locator('.bw-home').waitFor();await snap('home');
 const nav=name=>page.locator('.sidebar nav').getByText(name,{exact:true}).click();
 const btn=name=>page.getByRole('button',{name,exact:true}).first().click();
 const val=(name,value)=>page.getByLabel(name,{exact:true}).first().fill(value);
 const data=async()=>await (await page.request.get(local+'api/data')).json();


 page.setDefaultTimeout(9000);
 page.on('dialog',d=>d.accept());
 const first=await data();
 for(const url of ['api/drive/state','api/website/state','api/opening/status'])assert.equal((await fetch(local+url)).status,401);
 const api=async(name)=>await (await page.request.get(local+'api/'+name)).json();
 const Balance='科目余额表 2026年10月\n科目编码,科目名称,期末借方余额,期末贷方余额\n1002,银行存款,1500,\n4001,实收资本,,1200\n4104,未分配利润,,300';
 const Profit='利润表 2026年10月\n项目,本年累计金额\n营业收入,400\n所得税费用,100';
 await btn('公司与设置');await page.locator('.w31-entry > summary').filter({hasText:'旧账启用'}).click();await snap('opening-form');await page.locator('.opdesk').waitFor();
 const statement=async(name,v)=>{await page.locator('.opdesk input[type=file]').setInputFiles({name,mimeType:'text/csv',buffer:Buffer.from(v)});await btn('带入下方核对')};
 await statement('余额表.csv',Balance);await statement('利润表.csv',Profit);await btn('空项补 0');await page.locator('.opdesk > label input[type=checkbox]').check();
 await snap('opening');await btn('确认启用台账');await page.waitForTimeout(900);
 const saved=(await data()).records.find(x=>x.kind==='opening');assert.equal(saved?.month,'2026-11');
 assert.equal((await api('drive/state')).files.filter(f=>f.private).length,2);console.log('opening confirmed, originals archived',saved.lines.length);
 await nav('财务报表');await btn('资产负债表');await page.getByText('启用期初余额（元）',{exact:true}).waitFor();assert((await page.locator('main').innerText()).includes('1,500.00')); await page.waitForTimeout(340);console.log('report', (await page.locator('main').innerText()).slice(0,101));
 await nav('工作云盘');
 const art=await page.evaluate(()=>{let c=document.createElement('canvas');c.width=1260;c.height=720;let g=c.getContext('2d'),bg=g.createLinearGradient(0,0,1260,660);bg.addColorStop(0,'#e2b884');bg.addColorStop(.42,'#ff6444');bg.addColorStop(1,'#131f50');g.fillStyle=bg;g.fillRect(0,0,c.width,c.height);for(let i=0;i<11;i++){g.beginPath();g.arc(850,380,280-i*16,0,Math.PI*2);g.strokeStyle='#f2e9dc';g.lineWidth=3;g.stroke()}g.fillStyle='#fff';g.font='bold 105px Arial';g.fillText('STILL',85,310);g.fillText('MOTION',85,420);g.font='26px Arial';g.fillText('STUDIO   /   01      •     2026',92,560);return c.toDataURL().split(',')[1]});
 await page.locator('.drv input[type=file]').setInputFiles({name:'样片主视觉.png',mimeType:'image/png',buffer:Buffer.from(art,'base64')});
 await page.locator('.drv').getByText('样片主视觉.png',{exact:true}).first().waitFor();
 if(!await page.getByRole('button',{name:'生成链接',exact:true}).count())await page.locator('.drv').getByText('样片主视觉.png',{exact:true}).first().click();
 await snap('drive');await btn('生成链接');
 const share=await page.getByLabel('分享链接',{exact:true}).inputValue();
 const getShare=async url=>await fetch(url,{headers:{Range:'bytes=0-15'}});
 assert.equal((await getShare(share)).status,206);await btn('撤销');await page.waitForTimeout(440);assert.ok((await getShare(share)).status>=400);
 console.log('drive anonymous range and link revocation ok');
 await nav('公司与设置');await btn('门户网站');await page.locator('.wb-layout').waitFor();await snap('web1');
 await page.locator('.wb-mast').click();await page.getByLabel('网站名称').fill('柏策影像');
 await btn('返回');const before=await page.locator('.wb-row-name').allTextContents();
 const grip=page.locator('.wb-grip'),a=await grip.nth(1).boundingBox(),z=await grip.nth(2).boundingBox();
 await page.mouse.move(a.x+4,a.y+4);await page.mouse.down();await page.waitForTimeout(260);await page.mouse.move(z.x+6,z.y+z.height+3,{steps:18});await page.waitForTimeout(280);await page.mouse.up();await page.waitForTimeout(270);
 const after=await page.locator('.wb-row-name').allTextContents();console.log('drag',before,after);assert.notDeepEqual(before,after);
 console.log((await page.locator('.wb-layout').innerText()).slice(-400));
 await page.locator('.wb-row-name').filter({hasText:'首屏'}).first().click();
 await page.getByLabel('一句话介绍').fill('从品牌创意到片场执行，记录每个好故事。');
 await page.locator('.wb-layout').getByText('从云盘选择',{exact:true}).first().click();
 await page.locator('.drv').getByText('样片主视觉.png',{exact:true}).first().click();
 await btn('使用此文件');await btn('返回');
 await page.locator('.wb-visual img').first().waitFor();
 
 await btn('保存草稿');await page.waitForTimeout(440);await snap('website');
 await btn('发布网站');await btn('确认发布');
 const url=await page.getByRole('link',{name:'查看网站'}).getAttribute('href');
 const visitor=await b.newPage({viewport:{width:1390,height:835}});let resp=await visitor.goto(url);assert.equal(resp.status(),200);
 const text=await visitor.locator('body').innerText();assert.ok(text.includes('柏策影像'));assert.ok(!/银行存款|未分配利润|余额表|实收资本/.test(text));console.log('public view verified');
 await visitor.waitForSelector('.visual img');assert(await visitor.locator('.visual img').evaluate(e=>e.naturalWidth>0));await visitor.screenshot({path:path.join(scratch,'guest.png')});
 await visitor.setViewportSize({width:390,height:844});assert.equal(await visitor.evaluate(()=>document.documentElement.scrollWidth),390);await visitor.close();
 await btn('导出网站');const dl=page.waitForEvent('download');await btn('下载 ZIP');const archive=await dl; await archive.saveAs(path.join(scratch,'website-test.zip'));
 await btn('撤回发布');await btn('确认撤回');await page.waitForTimeout(500);assert.ok((await fetch(url)).status>=400);console.log('portal export/withdraw ok');
 await nav('工作云盘');await page.waitForTimeout(260);await page.setViewportSize({width:390,height:844});await snap('mobile-drive');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
 console.log('ALL WORKSPACE 31 SMOKE PASSED',scratch);

} catch(e){console.error(e.message.slice(0,550),e.stack?.split('\n').find(x=>x.includes('browser.cjs')));if(page){console.log((await page.locator('body').innerText()).slice(-450));await snap('error')}process.exitCode=1}finally{if(b)await b.close();child?.kill()}})()
