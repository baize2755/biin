// Exercise the managed service through both independent HTTPS origins.
// Neither the browser nor the temporary workspaces use production data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import path from 'node:path';
import {chromium} from 'playwright';
import {firstOwnerFixture,firstOwnerForm} from './first-owner-https-fixture.mjs';

const button=(root,name)=>root.getByRole('button',{name,exact:true});
const field=(root,name)=>root.getByLabel(name,{exact:true});
const password=randomBytes(20).toString('hex');
const old={...firstOwnerForm,brand:'春日样片工作室'};
const fresh={...firstOwnerForm,brand:'新工作台',username:'new-workspace',password:'New-Sample-Login-123'};
test('浏览器 · 两站整套搬家、重置、窄屏核对和重新登录',{timeout:160000},async t=>{
 const source=await firstOwnerFixture(t,{managed:true}),target=await firstOwnerFixture(t,{managed:true});
 if(!source||!target)return;
 const browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE||'/usr/bin/chromium',
  args:['--ignore-certificate-errors-spki-list='+source.spki+','+target.spki]});
 t.after(()=>browser.close());
 const errors=[];
 async function settings(page){
  await button(page,'公司与设置').first().click();
  const desk=page.getByRole('region',{name:'工作台与备份'});
  await desk.getByText('高级维护',{exact:true}).click();
  await button(desk,'新站导入').waitFor();
  return desk;
 }
 async function setup(app,account){
  const page=await browser.newPage({viewport:{width:1320,height:982},locale:'zh-CN'});
  await page.route('**/*',route=>new URL(route.request().url()).origin===app.origin?route.continue():route.abort());
  page.on('pageerror',e=>errors.push(e.name));
  page.setDefaultTimeout(25000);
  try{await page.goto(app.origin+'/ledger/access/#setup='+await app.issue())}catch{throw Error('未能打开临时开通页')}
  for(const [name,value] of Object.entries({...account,confirmPassword:account.password}))
   await page.locator('input[name="'+name+'"]').fill(value);
  await button(page,'创建工作台').click();
  return {page,desk:await settings(page)};
 }
 async function login(page){
  // A background access check sees a revoked cookie. It must not close the receipt.
  const stale=await page.evaluate(()=>window.filmledger.openingStatus().then(()=>false,()=>true));
  assert.equal(stale,true);
  await page.getByRole('link',{name:'重新登录'}).click();
  for(const name of ['username','password'])await page.locator('input[name="'+name+'"]').fill(old[name]);
  await button(page,'登录').click();
  return settings(page);
 }
 async function shot(name,desk){
  if(!process.env.BIIN_TEST_SCREENSHOTS)return;
  await desk.page().evaluate(()=>document.fonts.ready);
  assert.equal(await desk.locator('input[type=password]').evaluateAll(list=>list.some(i=>i.value)),false);
  const hosts=desk.locator('bdi').filter({hasText:/127\.0\.0\.1|localhost/});
  await desk.screenshot({path:path.join(process.env.BIIN_TEST_SCREENSHOTS,name+'.png'),animations:'disabled',mask:[hosts],maskColor:'#e3ebe8'});
 }
 async function pack(page,desk,name){
  await field(desk,'当前工作台登录密码').fill(old.password);
  await field(desk,'设置备份密码').fill(password);
  await field(desk,'再次输入备份密码').fill(password);
  await button(desk,name).click();
  const file=desk.getByRole('link',{name:'下载到本机'});
  await file.or(desk.getByRole('alert')).first().waitFor();
  assert.ok(await file.isVisible(),await desk.getByRole('alert').allTextContents());
  const [download]=await Promise.all([page.waitForEvent('download'),file.click()]);
  const saved=path.join(path.dirname(source.dataRoot),name+'.baice');
  await download.saveAs(saved);
  return saved;
 }
 const {page:oldPage,desk:oldDesk}=await setup(source,old);
 const {page,desk}=await setup(target,fresh);
 await shot('01-advanced',oldDesk);
 await button(oldDesk,'旧站打包').click();
 await shot('02-old-site',oldDesk);
 const file=await pack(oldPage,oldDesk,'暂停并打包');
 await oldPage.reload();
 await oldPage.getByRole('heading',{name:'旧站已暂停使用'}).waitFor();
 await oldPage.getByRole('link',{name:'下载搬家文件'}).waitFor();
 await button(desk,'新站导入').click();
 await field(desk,'整站备份文件').setInputFiles({name:'example.flbackup',mimeType:'application/octet-stream',buffer:Buffer.from('not-baice')});
 await desk.getByText(/这是片场账本备份/).waitFor();
 await field(desk,'整站备份文件').setInputFiles(file);
 await shot('03-new-site',desk);
 await field(desk,'备份密码').fill(password);
 await button(desk,'检查整站备份').click();
 const summary=desk.getByText('检查通过，尚未启用',{exact:true});
 await summary.or(desk.getByRole('alert')).first().waitFor();
 assert.ok(await summary.isVisible(),await desk.getByRole('alert').allTextContents());
 assert.ok((await desk.innerText()).includes(old.brand));
 assert.ok(await button(desk,'确认启用').isDisabled());
 await shot('04-preview',desk);
 await field(desk,'当前工作台登录密码').fill(fresh.password);
 await field(desk,'我已核对备份和目标工作台').check();
 await button(desk,'确认启用').click();
 await desk.getByText('搬家完成',{exact:true}).waitFor();
 const moved=await login(page);
 await button(moved,'重置工作台').click();
 await shot('05-reset',moved);
 await page.setViewportSize({width:390,height:844});
 await shot('06-mobile',moved);
 assert.ok(await moved.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 assert.equal(await button(moved,'确认重置').count(),0);
 await pack(page,moved,'备份后再重置');
 await field(moved,'我已保存备份，确认清空业务数据').waitFor();
 assert.ok(await button(moved,'确认重置').isDisabled());
 await page.setViewportSize({width:1320,height:982});
 await shot('07-confirm',moved);
 await field(moved,'当前工作台登录密码').fill(old.password);
 await field(moved,'我已保存备份，确认清空业务数据').check();
 await button(moved,'确认重置').click();
 await moved.getByText('重置完成',{exact:true}).waitFor();
 await shot('08-completed',moved);
 await login(page);
 await button(moved,'导入片场账本').click();
 await button(moved,'选择备份文件').waitFor();
 assert.deepEqual(errors,[]);
});
