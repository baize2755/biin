// No live AI, company or external service.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {chromium} from 'playwright';
import {firstOwnerFixture,firstOwnerForm} from './first-owner-https-fixture.mjs';

test('小星星 · 同源、显式生成、项目草稿和窄屏项目操作', {timeout:90000},async t=>{
 const app=await firstOwnerFixture(t,{managed:true});
 if(!app)return;
 const root='/ledger/api/mobile/';
 const path=path=>app.origin+root+path;
 for(const method of ['guide?topic=project'])assert.equal((await app.public(root+method)).status,401);
 const browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE||'/usr/bin/chromium',
   args:['--ignore-certificate-errors-spki-list='+app.spki]});
 t.after(()=>browser.close());
 const context=await browser.newContext({locale:'zh-CN',viewport:{width:1366,height:980},
  geolocation:{latitude:31.2314,longitude:121.4756},reducedMotion:'reduce'});
 const page=await context.newPage();
 page.setDefaultTimeout(7500);
 const button=name=>page.getByRole('button',{name,exact:true});
 const errors=[];

 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>new URL(route.request().url()).origin===app.origin?route.continue():route.abort());
 await page.goto(app.origin+'/ledger/access/#setup='+await app.issue());
 const data={...firstOwnerForm,brand:'青岚影像工作室',confirmPassword:firstOwnerForm.password};
 for(const [name,value] of Object.entries(data))await page.locator('input[name="'+name+'"]').fill(value);
 await button('创建工作台').click();
 const home=page.locator('.bw-home');
 await home.waitFor();
 const shot=async name=>{
  if(!process.env.BIIN_STAR_SHOTS)return;
  const dir=process.env.BIIN_STAR_SHOTS;
  fs.mkdirSync(dir,{recursive:true});
  await page.screenshot({path:dir+'/'+name+'.png',animations:'disabled',caret:'hide'});
 };
 const headers={Cookie:(await context.cookies(path('guide'))).map(c=>c.name+'='+c.value).join('; ')};
 const get=route=>app.public('/ledger/api/'+route,{headers});
 const post=(body,more={})=>app.public(root+'guide',{method:'POST',headers:{...headers,...more},body});
 const local=await get('mobile/guide?topic=project');
 assert.equal(local.status,200);
 assert.equal(local.data.ai,false);
 assert.equal(local.data.canAsk,false);
 assert.match(local.data.summary,/项目编号/);
 for(const query of ['','?topic=toString','?topic=entry&topic=project','?topic=project&id=fixture','?title=project']){
  assert.equal((await get('mobile/guide'+query)).status,400,query);
 }
 assert.equal((await post({topic:'entry'})).status,403);
 assert.equal((await post({topic:'entry',title:'多余字段'})).status,400);
 assert.equal((await post({topic:'entry'},{Origin:'https://outside.invalid'})).status,403);
 const records=[
  {id:'guide-c',kind:'contact',name:'青禾文化',role:'客户'},
  {id:'guide-p',kind:'project',name:'山海之间 · 春季品牌片',code:'P-026',status:'制作中',contactId:'guide-c',rate:6,budget:62000,contract:98000}
 ];
 const seed=await app.public('/ledger/api/data',{method:'POST',headers,body:{
  revision:(await get('data')).data.revision,ops:records.map(record=>({action:'save',record}))}});
 assert.equal(seed.status,200);
 const revision=(await get('data')).data.revision;
 await page.reload();
 await home.waitFor();
 const star=button('小星星操作提示');
 const panel=page.locator('dialog.biin-star-panel');
 const tip=async (title,from=star)=>{
  await from.click();
  await panel.waitFor();
  if(await panel.locator('textarea[aria-label="问小星星"]').isVisible())await panel.getByRole('button',{name:'这页怎么用'}).click();
  await panel.getByRole('heading',{name:title,exact:true}).waitFor();
  assert.ok(await panel.getByText('注意事项',{exact:true}).isVisible());
 };
 const back=async()=>{await page.keyboard.press('Escape');await panel.waitFor({state:'detached'})};
 await tip('工作台');
 await shot('star');
 await back();
 assert.equal(await panel.count(),0);
 await page.locator('.bw-weather').click();
 await tip('天气与城市',page.locator('.bw-places .biin-star-trigger'));
 await back();
 await button('关闭天气设置').click();
 await button('新增日程').first().click();
 await tip('添加日程',page.locator('.ac-dlg .biin-star-trigger'));
 await back();
 await button('关闭日历弹窗').click();
 await button('记线索').click();
 const lead=page.locator('.sl-modal input[name="title"]');
 await lead.fill('样片制作需求');
 await tip('记线索',page.locator('.sl-modal .biin-star-trigger'));
 await back();
 await page.waitForFunction(()=>document.activeElement===document.querySelector('.sl-modal input[name="title"]'));
 assert.equal(await lead.inputValue(),'样片制作需求');
 await page.reload();
 const bodies=[],topics=[];
 await page.route(path('guide')+'*',route=>{
  const r=route.request();
  if(r.method()==='POST'){
   bodies.push(r.postDataJSON());
   return route.fulfill({json:{canAsk:true,ai:true,summary:'拍摄前先核对客户和项目编号。'}});
  }
  topics.push(new URL(r.url()).search);
  return route.fulfill({json:{canAsk:true,ai:false,summary:'模拟提示'}});
 });
 await page.locator('.sidebar button[aria-label="项目管理"]').click();
 const card=page.locator('button.project-card').filter({hasText:'山海之间'});
 await card.waitFor();
 const add=page.locator('.biin-project-add');
 assert.ok((await add.boundingBox()).width>60);
 for(const width of [390,320]){
  await page.setViewportSize({width,height:780});
  await page.evaluate(()=>document.fonts.ready);
  const box=await add.boundingBox();
  assert.ok(box.x>width-108&&box.x+box.width<width&&box.y>650&&box.y<735,JSON.stringify(box));
  await shot('list-'+width);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 }
 await tip('项目列表');
 await back();
 await add.click();
 const drawer=page.locator('.record-drawer');
 const draft=drawer.locator('input:not([type=hidden]):not([type=file]):not([readonly]):not([disabled])').first();
 await draft.fill('仅在本机的草稿');
 await tip('项目资料',drawer.locator('.biin-star-trigger'));
 await button('生成 AI 示例').waitFor();
 assert.deepEqual(bodies,[]);
 await shot('form-star');
 await button('生成 AI 示例').click();
 await panel.getByText('拍摄前先核对客户和项目编号。',{exact:true}).waitFor();
 assert.deepEqual(bodies,[{topic:'projectForm'}]);
 assert.deepEqual(topics,['?topic=projects','?topic=projectForm']);
 await back();
 assert.equal(await draft.inputValue(),'仅在本机的草稿');
 page.once("dialog",prompt=>{assert.match(prompt.message(),/尚未保存/);void prompt.accept()});
 await button('关闭录入窗口').click();
 await card.click();
 const detail=page.locator('.project-detail');
 await detail.waitFor();
 const actions=detail.locator('.biin-project-actions');
 await actions.waitFor();
 assert.ok(await detail.locator('.detail-title .biin-project-life').isVisible());
 assert.equal(await detail.getByRole('button',{name:'编辑项目'}).count(),0);
 await shot('detail-320');
 await tip('项目详情',detail.locator('.biin-star-trigger'));
 await button('关闭操作提示').click();
 await actions.locator('summary').click();
 await shot('menu-320');
 await actions.getByRole('button',{name:'编辑'}).click();
 await drawer.locator('input[value="山海之间 · 春季品牌片"]').waitFor();
 await button('关闭录入窗口').click();
 await page.setViewportSize({width:390,height:844});
 await card.click();
 await shot('detail-390');
 await actions.getByRole('button',{name:'记业务'}).click();
 const selected=await drawer.locator('select').evaluateAll(xs=>xs.map(x=>x.value));
 assert.ok(selected.includes('guide-p')&&selected.includes('guide-c'));
 await tip('记业务',drawer.locator('.biin-star-trigger'));
 await back();
 await button('关闭录入窗口').click();
 await card.click();
 await actions.getByRole('button',{name:'合同'}).click();
 assert.equal(await page.locator('[aria-label="按项目筛选合同"]').inputValue(),'guide-p');
 assert.equal((await get('data')).data.revision,revision);
 assert.deepEqual(errors,[]);
});
