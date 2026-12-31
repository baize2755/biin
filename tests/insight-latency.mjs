// Standalone timing exercise. Hold the optional guide channel until an answer has rendered.
// Check the sequence and isolation. Measurements vary by host, so no synthetic speed threshold.
import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {chromium} from 'playwright';
import {taxToday} from '../lib/tax-reminders.mjs';
import {firstOwnerFixture,firstOwnerForm} from './first-owner-https-fixture.mjs';
test('柏应本地面板 · 延迟帮助并实测首屏、读取、恢复', {timeout:65000},async t=>{
 const app=await firstOwnerFixture(t,{managed:true,mockStudioModel:true});
 if(!app)return;
 const browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE||undefined,args:['--ignore-certificate-errors-spki-list='+app.spki]});
 t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1360,height:900},locale:'zh-CN',reducedMotion:'reduce'});
 page.setDefaultTimeout(10000);
 const errors=[],outbound=[],ops=[];
 page.on('pageerror',e=>errors.push(e.name));
 let release;
 const gate=new Promise(done=>release=done);
 await page.route('**/*',async r=>{
  let req=r.request(),url=new URL(req.url());
  if(url.origin!==app.origin){outbound.push(url.hostname);return r.abort()}
  if(url.pathname.endsWith('/mobile/guide')) {
   if(req.method()!=='GET')ops.push('explicit-generation');
   await gate;
  }
  if(url.pathname.endsWith('/mobile/insights')) ops.push(req.postDataJSON().action);
  await r.continue();
 });
 t.after(()=>release());
 await page.goto(app.origin+'/ledger/access/#setup='+await app.issue());
 const fields={...firstOwnerForm,brand:'春日设计工作室',confirmPassword:firstOwnerForm.password,month:taxToday().slice(0,7)};
 for (const [k,v] of Object.entries(fields))await page.locator('input[name="'+k+'"]').fill(v);
 const b=name=>page.getByRole('button',{name,exact:true}).first();
 await b('创建工作台').click();await page.locator('.bw-home').waitFor();
 await page.evaluate(async()=>{
  await document.fonts.ready;
  const report=window.delta={opening:[],returning:[],answer:[]};
  document.addEventListener('click',e=>{
   const button=e.target.closest('button');
   if(!button)return;
   const t=performance.now();
   const measure=(dst,test)=>{
     const record=()=>{if(test())report[dst].push(Math.round(performance.now()-t));else if(performance.now()-t<10000)requestAnimationFrame(record)};
     requestAnimationFrame(record);
   }
   const field=()=>document.querySelector('dialog[open] input[aria-label="问小星星"]:enabled');
   if(button.matches('.biin-star-trigger'))measure(!report.answer.length?'opening':'returning',field);
   if(button.matches('.is-send'))measure('answer',()=>document.querySelector('dialog[open] article:last-of-type .is-board'));
  },true)
 });
 const panel=page.locator('dialog.is-panel[open]');
 const input=panel.locator('input[aria-label="问小星星"]');
 for(let i=1;i<=4;i++){
  await b('小星星操作提示').click();
  await page.waitForFunction(i=>window.delta.opening.length>=i,i);
  if(i<4) await b('关闭操作提示').click();
 }
 assert.deepEqual(ops,[]);
 await input.fill('2026年12月2号我有活吗？');await b('发送问题').click();
 await page.waitForFunction(()=>window.delta.answer.length===1);
 assert.match(await panel.innerText(),/12月2日/);
 assert.deepEqual(ops,['ask']);
 release();
 for(let i=1;i<=3;i++){
  await b('关闭操作提示').click();await b('小星星操作提示').click();
  await page.waitForFunction(i=>window.delta.returning.length===i,i);
  assert.match(await panel.innerText(),/12月2日/);
 }
 assert.equal(ops.filter(k=>k==='ask').length,1);
 assert.equal(ops.filter(k=>k==='resume').length,3);
 assert.equal(ops.filter(k=>k==='explicit-generation').length,0);
 assert.deepEqual(errors,[]);
 assert.deepEqual(outbound,[]);
 t.diagnostic('柏应面板和查数首帧（毫秒） '+JSON.stringify(await page.evaluate(()=>window.delta)));
});
