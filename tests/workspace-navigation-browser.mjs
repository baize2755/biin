// Exercise the built cloud renderer in an isolated HTTPS workbench.
import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {firstOwnerFixture,firstOwnerForm} from './first-owner-https-fixture.mjs';

test('工作台侧栏 · 拖动吸附、键盘、记忆、短屏与移动抽屉互不干扰',{timeout:90000},async t=>{
 const app=await firstOwnerFixture(t,{managed:true});
 if(!app)return;
 const browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE||'/usr/bin/chromium',
  args:['--ignore-certificate-errors-spki-list='+app.spki]});
 t.after(()=>browser.close());
 const page=await browser.newPage({locale:'zh-CN',viewport:{width:1366,height:980},reducedMotion:'reduce'});
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>new URL(route.request().url()).origin===app.origin?route.continue():route.abort());
 page.setDefaultTimeout(9000);
 const button=(name,root=page)=>root.getByRole('button',{name,exact:true});
 const sidebar=page.locator('#workspace-navigation');
 const grip=page.getByRole('separator',{name:'调整侧栏宽度'});
 const measure=async expected=>{
  await page.waitForFunction(w=>document.getElementById('workspace-navigation')?.offsetWidth===w,expected);
  assert.equal(await grip.getAttribute('aria-valuenow'),String(expected));
  assert.equal((await page.locator('.main-shell').boundingBox()).x,expected);
 };
 const fits=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),JSON.stringify(page.viewportSize()));
 const drag=async (goal,cancel=false)=>{
  const box=await grip.boundingBox(),y=box.y+box.height/2;
  await page.mouse.move(box.x+box.width/2,y);
  await page.mouse.down();
  await page.mouse.move(goal-1-box.width/2,y,{steps:7});
  if(cancel)await page.keyboard.press('Escape');
  await page.mouse.up();
 };
 await page.goto(app.origin+'/ledger/access/#setup='+await app.issue());
 const sample={...firstOwnerForm,brand:'青岚影像工作室',confirmPassword:firstOwnerForm.password};
 for(const [name,value] of Object.entries(sample))await page.locator('input[name="'+name+'"]').fill(value);
 await button('创建工作台').click();
 await page.locator('.bw-home').waitFor();
 await measure(248);
 assert.ok(await sidebar.locator('.brand>div').evaluate(el=>el.scrollWidth<=el.clientWidth));
 await drag(298);await measure(298);
 await drag(70,true);await measure(298);
 await drag(100);await measure(72);
 await page.reload();
 await page.locator('.bw-home').waitFor();
 await measure(72);
 const projects=button('项目管理',sidebar);
 assert.equal(await projects.locator('span').first().isVisible(),false);
 await projects.focus();
 await page.locator('.rail-hint',{hasText:'项目管理'}).waitFor();
 await page.keyboard.press('Escape');
 await page.locator('.rail-hint').waitFor({state:'hidden'});
 await projects.hover();
 await page.locator('.rail-hint',{hasText:'项目管理'}).waitFor();
 await projects.click();
 await page.locator('.breadcrumb b',{hasText:'项目管理'}).waitFor();
 await button('展开侧栏').click();
 await measure(298);
 await button('收起侧栏').click();
 await measure(72);
 await drag(120);await measure(72);
 await drag(256);await measure(256);
 await grip.focus();
 await page.keyboard.press('ArrowLeft');await measure(244);
 await page.keyboard.press('Shift+ArrowRight');await measure(284);
 await page.keyboard.press('End');await measure(340);
 await page.keyboard.press('Home');await measure(72);
 await page.keyboard.press('Enter');await measure(340);
 await page.reload();
 await measure(340);
 await grip.dblclick();await measure(248);
 for(const width of [1200,1101,1024,920,820,768,761]){
  await page.setViewportSize({width,height:605});
  await measure(Math.max(202,Math.min(248,width-584)));
  await button('项目管理',sidebar).click();
  await page.locator('.breadcrumb b',{hasText:'项目管理'}).waitFor();
  await fits();
  await button('工作台',sidebar).click();
  await page.locator('.bw-home').waitFor();
  await fits();
 }
 await button('收起侧栏').click();await measure(72);
 for(const width of [320,390,760]){
  await page.setViewportSize({width,height:760});
  const menu=button('打开导航');
  await menu.click();
  await button('关闭导航').waitFor();
  assert.equal(await grip.isVisible(),false);
  assert.ok(await projects.locator('span').first().isVisible());
  await page.keyboard.press('Escape');
  await sidebar.waitFor({state:'hidden'});
  assert.ok(await menu.evaluate(el=>el===document.activeElement));
  await fits();
 }
 await page.setViewportSize({width:1366,height:620});
 await measure(72);
 await button('公司与设置',sidebar).click();
 await page.locator('.breadcrumb b',{hasText:'公司与设置'}).waitFor();
 await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
 assert.ok(Math.abs((await sidebar.boundingBox()).y)<1);
 assert.ok(Math.abs((await page.locator('.topbar').boundingBox()).y)<1);
 await fits();
 assert.deepEqual(errors,[]);
});
