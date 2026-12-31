import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {chromium} from 'playwright';
import {openHub,hubServer} from '../network/hub.mjs';

test('公开协作工具 · 真实规则与浏览器联测，多尺寸、离线导出、外发字段、核价与两种接单流程',{timeout:120000},async t=>{
 const dir=mkdtempSync(join(tmpdir(),'test-trial-')),h=openHub(dir,{origin:'http://127.0.0.1:18882'});
 const server=hubServer(h).listen(0,'127.0.0.1');await once(server,'listening');
 const port=server.address().port,path='/ledger/experience/',site='https://biin.work',url=site+path;
 const browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE||'/usr/bin/chromium'});
 t.after(async()=>{await browser.close();server.closeAllConnections();server.close();h.close();rmSync(dir,{recursive:true,force:true})});
 const plans=[['online-half','半年',6,29900],['online-year','全年',12,49900]].map(([id,title,months,priceCents])=>({id,title,months,priceCents,discount:100}));
 const config={action:'settings',mode:'invite',ocr:false,publishOffers:true,support:{email:'private@example.invalid',feishu:''},plans};
 h.enrollment.admin({...config,revision:0},'fixture');
 const shots=process.env.BIIN_EXPERIENCE_SHOTS;
 for(const width of [1440,390,320,375,430,740,768,990,1024,1280]){
  const page=await browser.newPage({viewport:{width,height:width>=850?1020:854},locale:'zh-CN',acceptDownloads:true,isMobile:width<700,hasTouch:width<700,reducedMotion:'reduce'});
  try{
   const errors=[],requests=[];
   page.on('pageerror',e=>errors.push(String(e).slice(0,160)));
   page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,200))});
   page.setDefaultTimeout(3400);
   await page.route('**/*',async r=>{
    const req=r.request();
    if(req.url()===site+'/ledger/icon.png')return r.fulfill({path:'cloud/public/icon.png'});
    if(req.url()!==url){errors.push(req.url());return r.abort()}
    const body=req.postData();
    if(body)requests.push(JSON.parse(body));
    const headers={'x-biin-browser-ip':'192.0.2.25'};
    if(body){headers.origin=req.headers().origin;headers['content-type']=req.headers()['content-type']}
    const response=await fetch('http://127.0.0.1:'+port+path,{method:req.method(),body,headers});
    return r.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
   });
   const check=async key=>{
    assert.deepEqual(errors,[]);
    const overflow=await page.evaluate(()=>Array.from(document.querySelectorAll('header,main,section:not(.hero),.hero h1,.hero p,.hero .group,nav,form,.fields,.rates,.plan,.select,.job,.action,dialog[open],footer,.info')).filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+1).map(e=>e.tagName+'#'+e.id+'.'+e.className+'@'+(e.scrollWidth-e.clientWidth)));
    assert.deepEqual(overflow,[],[width,key,...overflow].join(' '));
   };
   const shot=async key=>{
    if(shots&&[1440,390,320,768].includes(width))await page.screenshot({path:join(shots,'trial-'+width+'-'+key+'.png'),fullPage:key==='home'||key==='done'});
    await check(key);
   };
   await page.goto(url);await page.evaluate(()=>document.fonts.ready);
   await shot('home');assert.equal(await page.inputValue('#title'),'主视觉海报');
   await page.click('[data-plan="online-year"]');await page.waitForSelector('#offer:visible');
   assert.equal(await page.innerText('#quotePrice'),'¥499');await shot('plan');
   const download=async(selector,value)=>{
    const saved=page.waitForEvent('download');await page.click(selector);
    const path=await (await saved).path();assert.match(readFileSync(path,'utf8'),value);
   };
   if([1440,390].includes(width))await download('#quoteDownload',/核对单.*¥499/s);
   await page.click('#close');await page.click('.hero a[href="#studio"]');
   await page.click('[data-pick="motion"]');await page.fill('#count','2');assert.equal(await page.inputValue('#total'),'5600');
   const hidden='项目代号 · 柠檬派 <b>示例</b>';
   if(width===1440)await page.fill('#title',hidden);
   await page.fill('#scope','自定义交付要求');
   await page.fill('#total','8000.75');
   if(width===1440)await download('#exportDraft',/柠檬派.*自定义交付要求/s);
   if(width===1440){await page.evaluate(()=>{window.print=()=>{};});await page.click('#printDraft');assert.match(await page.locator('#paper').textContent(),/柠檬派/);assert.equal(await page.locator('#paper p b').count(),0);const file=await page.pdf();assert.ok(file.length>10000)}
   await page.click('#editor [type=submit]');await page.waitForSelector('#progress:visible');await shot('job');
   if(width===1440)assert.equal(await page.innerText('#job'),hidden);
   if(width===1440||width===390){
    await page.click('#negotiate summary');await page.fill('#counter','8123.90');
    await page.click('[data-act="quote"]');await page.click('[data-act="acceptQuote"]');
    await page.click('[data-act="deliver"]');await page.click('#revise');
   }else await page.click('[data-act="accept"]');
   await page.click('[data-act="deliver"]');await page.click('[data-act="approve"]');
   await page.waitForSelector('#exportOrder:visible');await shot('done');
   if(width===1440)await download('#exportOrder',/验收版本 2/);
   if(width===390)assert.equal(await page.locator('#track li').count(),7);
   await page.click('#again');assert.equal(await page.isVisible('#editor'),true);
   assert.doesNotMatch(JSON.stringify(requests),/自定义交付要求|柠檬派|示例|mailto|title|scope/);
   assert.deepEqual(errors,[]);
   console.log('体验与核价',width,requests.length);
  }finally{await page.close()}
 }
});
