// Use a disposable HTTPS workspace for the real settings, agenda and todo flows.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium} from 'playwright';
import {firstOwnerFixture,firstOwnerForm} from './first-owner-https-fixture.mjs';
import {taxToday} from '../lib/tax-reminders.mjs';
import {existsSync} from 'node:fs';

test('税务提醒按类同步到全局日历和首页，关闭保留选择，可直接跳转相应事项',{timeout:90000},async t=>{
 const app=await firstOwnerFixture(t);
 if(!app)return;
 const executablePath=process.env.BROWSER_EXECUTABLE||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined);
 const browser=await chromium.launch({headless:true,executablePath,args:['--ignore-certificate-errors-spki-list='+app.spki]});
 t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1260,height:960},locale:'zh-CN'});
 page.setDefaultTimeout(6000);
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>new URL(r.request().url()).origin===app.origin?r.continue():r.abort());
 const btn=(name,scope=page)=>scope.getByRole('button',{name,exact:true}).first();
 const nav=name=>btn(name,page.locator('.sidebar')).click();
 const desk=page.getByRole('region',{name:'智能税务提醒'});
 const toggle=desk.getByRole('switch',{name:'加入全局日历和待办'});
 const open=()=>btn('提醒设置',desk).click();
 const save=async()=>{await btn('保存提醒设置',desk).click();await toggle.waitFor({state:'hidden'})};
 const vat=desk.getByRole('checkbox',{name:'增值税及附加'});
 const today=taxToday();
 try{await page.goto(app.origin+'/ledger/access/#setup='+await app.issue())}catch{throw Error('临时工作台初始化失败')}
 for(const [k,v] of Object.entries({...firstOwnerForm,brand:'样片工作室',confirmPassword:firstOwnerForm.password,month:today.slice(0,7)})){
  await page.locator('input[name="'+k+'"]').fill(v);
 }
 await btn('创建工作台').click();
 await page.locator('.bw-home').waitFor();
 await nav('税务与月结');
 await open();
 await desk.getByLabel('增值税纳税人身份').selectOption('general');
 assert.equal(await toggle.isChecked(),true);
 await desk.getByRole('button',{name:/选择事项/}).click();
 await btn('清空选择',desk).click();
 assert.equal(await btn('保存提醒设置',desk).isDisabled(),true);
 await vat.check();
 const shots=process.env.BIIN_TAX_SHOTS;
 if(shots)await desk.locator('.tr29-calendar').screenshot({path:shots+'/calendar.png'});
 await page.setViewportSize({width:375,height:812});
 await toggle.scrollIntoViewIfNeeded();
 await page.waitForFunction(()=>{const e=document.querySelector('.tr29-calendar input');const r=e.getBoundingClientRect();return document.elementFromPoint(r.x+8,r.y+8)===e});
 assert.ok(await desk.locator('.tr29-calendar').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
 if(shots)await desk.locator('.tr29-calendar').screenshot({path:shots+'/calendar-narrow.png'});
 await page.setViewportSize({width:1260,height:960});
 await save();
 const api='/ledger/api/mobile/tax-reminders';
 const snapshot=async()=>page.evaluate(async p=>(await window.filmledger.workspaceFetch(p)).json(),api);
 const first=await snapshot();
 assert.deepEqual(first.calendar,{enabled:true,kinds:['vat']});
 const selected=first.events.find(e=>e.calendarSelected);
 assert.ok(selected);
 const result=await page.evaluate(async ([url,body])=>(await window.filmledger.workspaceFetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)})).status,
   [api,{action:'date',id:selected.id,revision:first.revision,dueDate:today}]);
 assert.equal(result,200);
 await page.reload();
 await nav('工作台');
 const todos=page.locator('#bw-todo-panel');
 await btn('税务',todos).click();
 await todos.getByText(selected.title,{exact:true}).first().click();
 const expanded=desk.locator('article:has([aria-expanded="true"])');
 await expanded.waitFor();
 assert.ok((await expanded.innerText()).includes(selected.period));
 await nav('全局日历');
 await btn('税务',page.locator('.ac-categories')).click();
 await page.locator('.ac-today-list [data-kind="tax"]').filter({hasText:selected.title}).first().click();
 await btn('查看税务提醒').click();
 await expanded.waitFor();
 assert.ok((await expanded.innerText()).includes(selected.period));
 await open();
 await toggle.uncheck();
 await save();
 assert.deepEqual((await snapshot()).calendar,{enabled:false,kinds:['vat']});
 assert.ok((await snapshot()).events.some(e=>e.id===selected.id));
 // The cached month must reflect the saved choice before the background GET can finish.
 const calendarRoute='**/api/calendar/state*';
 let release;
 const gate=new Promise(done=>release=done);
 const delayed=async route=>{await gate;await route.fallback()};
 await page.route(calendarRoute,delayed);
 const fresh=page.waitForResponse(r=>r.url().includes('/api/calendar/state')&&r.status()===200);
 try{
  await nav('全局日历');
  await page.locator('.ac-categories').waitFor();
  assert.equal(await page.locator('.ac-calendar button.ac-event[data-kind="tax"]').count(),0);
  assert.equal(await btn('刷新日历').isDisabled(),true);
 }finally{release();await page.unroute(calendarRoute,delayed)}
 await fresh;
 await page.waitForFunction(()=>document.querySelector('button[aria-label="刷新日历"]')?.disabled===false);
 assert.equal(await page.locator('.ac-calendar button.ac-event[data-kind="tax"]').count(),0);
 await nav('工作台');
 await btn('税务',todos).click();
 await todos.getByText('已关闭日历和待办中的税务提醒').waitFor();
 assert.equal(await todos.getByText(selected.title,{exact:true}).count(),0);
 await nav('税务与月结');
 await open();
 await toggle.check();
 assert.ok(await vat.isChecked());
 await save();
 assert.equal((await snapshot()).events.find(e=>e.id===selected.id).dueDate,today);
 assert.deepEqual(errors,[]);
});
