// Isolated HTTPS only. Weather and generated prose are simulated at the network boundary.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {chromium} from 'playwright';
import {firstOwnerFixture,firstOwnerForm} from './first-owner-https-fixture.mjs';

test('工作台总览 · 真实收付、按需简报、在本机匹配城市与拒绝定位', {timeout:90000},async t=>{
 const app=await firstOwnerFixture(t,{managed:true});
 if(!app)return;
 const root='/ledger/api/mobile/';
 const path=path=>app.origin+root+path;
 for(const method of ['brief','weather'])assert.equal((await app.public(root+method)).status,401);
 const browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE||'/usr/bin/chromium',
   args:['--ignore-certificate-errors-spki-list='+app.spki]});
 t.after(()=>browser.close());
 const context=await browser.newContext({locale:'zh-CN',viewport:{width:1366,height:980},
  geolocation:{latitude:31.2314,longitude:121.4756},reducedMotion:'reduce'});
 const page=await context.newPage();
 page.setDefaultTimeout(7500);
 const button=name=>page.getByRole('button',{name,exact:true});
 const errors=[];
 const urls=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>new URL(route.request().url()).origin===app.origin?route.continue():route.abort());
 await page.goto(app.origin+'/ledger/access/#setup='+await app.issue());
 const data={...firstOwnerForm,brand:'青岚影像工作室',confirmPassword:firstOwnerForm.password};
 for(const [name,value] of Object.entries(data))await page.locator('input[name="'+name+'"]').fill(value);
 await button('创建工作台').click();
 const home=page.locator('.bw-home');
 await home.waitFor();
 const shot=async name=>{
  if(!process.env.BIIN_HOME_SHOTS)return;
  const dir=process.env.BIIN_HOME_SHOTS;
  fs.mkdirSync(dir,{recursive:true});
  await page.screenshot({path:dir+'/'+name+'.png',animations:'disabled',caret:'hide'});
 };
 const headers={Cookie:(await context.cookies(path('brief'))).map(c=>c.name+'='+c.value).join('; ')};
 const get=route=>app.public('/ledger/api/'+route,{headers});
 const initial=(await get('mobile/brief')).data;
 assert.equal(initial.canAsk,false);
 assert.equal(initial.ai,false);
 assert.ok(initial.greeting&&initial.summary&&Array.isArray(initial.agenda));
 assert.equal((await app.public(root+'brief',{method:'POST',headers:{...headers,Origin:app.origin},body:{}})).status,403);
 assert.equal((await get('mobile/weather?city=example.invalid')).status,400);
 assert.equal((await app.public(root+'weather',{method:'POST',headers,body:{}})).status,405);
 const cityList=(await get('mobile/weather')).data;
 assert.ok(cityList.places.length>100);
 assert.ok(cityList.cities.includes('上海'));
 const month=initial.date.slice(0,7);
 const records=[
  {id:'hc',kind:'contact',name:'青禾文化',role:'客户'},
  {id:'hs',kind:'contact',name:'漫影器材',role:'供应商'},
  {id:'hp',kind:'project',name:'山海之间 · 春季品牌片',code:'P-026',status:'制作中',contactId:'hc',rate:6,budget:175000,contract:360000},
  ...[['receive_advance',261890,'hc'],['prepay_vendor',151745.29,'hs'],['sale_ar',106000,'hc']].map(([type,amount,contactId],index)=>({
   kind:'entry',id:'hw-'+index,doc:'H-0'+index,type,amount,contactId,projectId:'hp',date:initial.date,rate:index===2?6:0,evidence:'齐全'
  }))
 ];
 const seed=await app.public('/ledger/api/data',{method:'POST',headers,body:{
   revision:(await get('data')).data.revision,ops:records.map(record=>({action:'save',record}))}});
 assert.equal(seed.status,200,seed.data?.error);
 for(const [title,fromTime,toTime] of [['外景勘察与机位确认','09:30','11:00'],['客户提案沟通','14:00','15:30']]){
  const {personalVersion}= (await get('calendar/state')).data;
  const saved=await app.public('/ledger/api/calendar/personal',{method:'POST',headers:{...headers,Origin:app.origin},body:{
    personalVersion,title,start:initial.date,end:initial.date,fromTime,toTime,note:'',busy:true,done:false}});
  assert.equal(saved.status,200,saved.data?.error);
 }
 const metrics=(await get('mobile/overview?month='+month)).data.metrics;
 assert.equal(metrics.customerReceived,26189000);
 assert.equal(metrics.supplierPaid,15174529);
 let asked=0;
 await page.route(path('brief'),async route=>{
  const r=await get('mobile/brief');
  const data=r.data;
  if(route.request().method()==='POST'){
   asked++;
   assert.equal(route.request().postData(),'{}');
   return route.fulfill({json:{...initial,canAsk:true,ai:true,summary:'今天有 2 项安排。别忘了整理提案反馈，留给明天跟进。'}});
  }
  return route.fulfill({json:{...data,canAsk:true}});
 });
 await page.route(path('weather')+'?*',async route=>{
  const url=new URL(route.request().url());
  if(!url.search)return route.fallback();
  urls.push(url.href);
  return route.fulfill({json:{city:url.searchParams.get('city'),label:'多云',condition:'cloudy',temperature:18,asOf:new Date().toISOString()}});
 });
 await page.reload();
 await home.waitFor();
 await page.locator('.bw-bar input').fill(month);
 await page.getByText('261,890.00',{exact:false}).first().waitFor();
 assert.equal(asked,0);
 assert.deepEqual(urls,[]);
 await button('AI 简报').click();
 await page.getByText(/整理提案反馈/).waitFor();
 assert.equal(asked,1);
 await context.grantPermissions(['geolocation'],{origin:app.origin});
 const weather=page.locator('.bw-weather');
 await weather.click();
 await button('使用当前位置').click();
 await weather.filter({hasText:'上海'}).waitFor();
 assert.equal(decodeURIComponent(urls.at(-1)),path('weather?city=上海'));
 assert.equal(await page.evaluate(()=>JSON.stringify(localStorage).includes('31.2314')),false);
 await shot('web');
 async function verifyWidths(large=false){
  for(const width of [320,360,390,530,768,1024,1440]){
   await page.setViewportSize({width,height:915});
   if(width===390)await shot(large?'web-large':'web-narrow');
   const amounts=await home.locator('.bw-bar strong').evaluateAll(elements=>elements.map(e=>({
     value:e.textContent,lines:e.offsetHeight/parseFloat(getComputedStyle(e).lineHeight),
     fits:e.getBoundingClientRect().right<=e.parentElement.getBoundingClientRect().right+1
   })));
   assert.equal(amounts.length,6);
   assert.ok(amounts.every(i=>i.lines<1.1&&i.fits),width+JSON.stringify(amounts));
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  }
 }
 await verifyWidths();
 await button('隐藏首页金额').click();
 assert.equal(await home.locator('.bw-redacted').count(),6);
 assert.doesNotMatch(await home.innerText(),/[¥￥]|261,890|151,745|106,000/);
 assert.doesNotMatch(await home.ariaSnapshot(),/[¥￥]|261,890|151,745|106,000/);
 await shot('web-private');
 await page.reload();
 await button('显示首页金额').waitFor();
 assert.equal(await home.locator('.bw-redacted').count(),6);
 await button('显示首页金额').click();
 await page.getByText('261,890.00',{exact:false}).first().waitFor();
 await weather.filter({hasText:'上海'}).waitFor();
 await weather.click();await button('关闭天气').click();
 await context.clearPermissions();
 await page.evaluate(()=>Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition:(_,deny)=>deny()}}));
 await weather.click();
 await button('使用当前位置').click();
 await page.getByText(/定位未成功/).waitFor();
 await page.getByLabel('搜索城市').fill('深圳');
 await button('深圳').click();
 await weather.filter({hasText:'深圳'}).waitFor();
 assert.equal(urls.length,3);
 await weather.click();await button('关闭天气').click();
 await weather.filter({hasText:'选择城市'}).waitFor();
 // Several legitimate entries can add up to more than the single-entry cap.
 const lots=Array.from({length:22},(_,i)=>({...records[i<10?3:4],id:'long'+i,doc:'L-'+i,amount:9876543210.01}));
 const large=await app.public('/ledger/api/data',{method:'POST',headers,body:{
   revision:(await get('data')).data.revision,ops:lots.map(record=>({action:'save',record}))}});
 assert.equal(large.status,200,large.data?.error);
 await page.reload();
 await home.waitFor();
 await page.locator('.bw-bar input').fill(month);
 await home.locator('.bw-flows').getByText(/98,765,693,990\.10/).waitFor();
 await home.locator('.bw-kpis').getByText(/-19,752,976,275\.31/).waitFor();
 await verifyWidths(true);
 await button('隐藏首页金额').click();
 assert.doesNotMatch(await home.ariaSnapshot(),/98,765,693|19,752,976|118,518,670/);
 await button('记线索').click();
 await page.locator('.bw-home').waitFor({state:'hidden'});
 assert.deepEqual(errors,[]);
});
