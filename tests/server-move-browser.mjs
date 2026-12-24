// Run with a temporary old site, synthetic receiver and no remote network.
// The upload and restore of the generated .baice run against real SQLite.
import test from 'node:test';
import {VERSION} from '../lib/ledger.mjs';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {chromium} from 'playwright';
import path from 'node:path';
import fs from 'node:fs';
import {firstOwnerFixture,firstOwnerForm} from './first-owner-https-fixture.mjs';

const button=(root,name)=>root.getByRole('button',{name,exact:true});
test('从旧站向导自动搬家，无需预装新工作台，保留两类文件导入与重置',{timeout:100000},async t=>{
 const app=await firstOwnerFixture(t,{managed:true,mockServerMove:true});if(!app)return;
 const browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE||'/usr/bin/chromium',
  args:['--ignore-certificate-errors-spki-list='+app.spki]});
 t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1320,height:984},locale:'zh-CN'});
 page.setDefaultTimeout(22000);
 const errors=[],actions=[];
 const password=randomBytes(19).toString('hex');
 page.on('pageerror',error=>errors.push(error.name));
 page.on('request',r=>{
  if(r.url().endsWith('/api/maintenance/server-move')&&r.method()==='POST')actions.push(r.postDataJSON().action);
  if(r.url().includes(password))errors.push('password in url');
 });
 await page.route('**/*',route=>new URL(route.request().url()).origin===app.origin?route.continue():route.abort());
 try{await page.goto(app.origin+'/ledger/access/#setup='+await app.issue())}catch{throw Error('临时开通页不可用')}
 for(const [name,value] of Object.entries({...firstOwnerForm,brand:'春日样片工作室',confirmPassword:firstOwnerForm.password})){
  await page.locator('input[name="'+name+'"]').fill(value);
 }
 await button(page,'创建工作台').click();
 await button(page,'公司与设置').first().click();
 const desk=page.getByRole('region',{name:'工作台与备份'});
 const wizard=desk.locator('.ws-server-move');
 const input=name=>wizard.locator('[name="'+name+'"]');
 const shot=async name=>{
  if(!process.env.BIIN_TEST_SCREENSHOTS)return;
  assert.equal(await desk.locator('input[type=password]').evaluateAll(fields=>fields.some(f=>f.value)),false);
  await page.evaluate(()=>document.fonts.ready);
  await desk.screenshot({animations:'disabled',path:path.join(process.env.BIIN_TEST_SCREENSHOTS,name+'.png'),
   mask:[desk.locator('bdi').filter({hasText:/127\.0\.0\.1|localhost/})],maskColor:'#e3ebe8'});
 };
 await desk.getByText('高级维护',{exact:true}).click();
 for(const name of ['导入片场账本','旧站打包','新站导入','重置工作台','搬到空白服务器'])await button(desk,name).waitFor();
 assert.equal(await desk.getByRole('button',{name:/复制给/}).count(),0);
 await shot('01-maintenance');
 await button(desk,'搬到空白服务器').click();
 await input('domain').fill('new.example.test');
 assert.equal(await input('username').inputValue(),'root');
 assert.equal(await input('port').inputValue(),'22');
 await shot('02-address');
 await page.setViewportSize({width:375,height:844});
 assert.ok(await wizard.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 await shot('03-mobile');
 await input('currentPassword').fill(firstOwnerForm.password);
 await button(wizard,'核对新服务器').click();
 await input('verified').waitFor();
 assert.equal(await input('password').isDisabled(),true);
 assert.ok(await wizard.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 await page.setViewportSize({width:1320,height:984});
 await shot('04-identity');
 await input('verified').check();
 await input('region').selectOption('outside');
 await input('password').fill(password);
 await button(wizard,'检查新服务器').click();
 await input('agreeTls').waitFor();
 assert.ok((await wizard.innerText()).includes('与旧站相同的工作台 '+VERSION));
 await shot('05-check');
 assert.equal(await button(wizard,'确认搬家').isDisabled(),true);
 await input('agreeTls').check();
 assert.equal(await button(wizard,'确认搬家').isDisabled(),true);
 await input('confirm').check();
 await input('currentPassword').fill(firstOwnerForm.password);
 await button(wizard,'确认搬家').click();
 const newSite=wizard.getByRole('link',{name:'新站登录'});
 await newSite.or(wizard.getByRole('alert')).first().waitFor();
 assert.ok(await newSite.isVisible(),(await wizard.getByRole('alert').allTextContents()).join(' '));
 assert.equal(await newSite.getAttribute('href'),'https://new.example.test/ledger/access/');
 await shot('06-success');
 assert.deepEqual(actions,['identify','check','start']);
 assert.equal(await page.evaluate(secret=>JSON.stringify([{...localStorage},{...sessionStorage}]).includes(secret),password),false);
 assert.ok(!app.logs().includes(password));
 await page.reload();
 await page.getByRole('link',{name:'登录新站'}).waitFor();
 assert.equal(await page.getByText('恢复旧站使用',{exact:true}).isVisible(),false);
 assert.ok(fs.existsSync(path.join(path.dirname(app.dataRoot),'receiver/data/data/filmledger.sqlite3')));
 assert.deepEqual(errors,[]);
});
