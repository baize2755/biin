// Browser -> disposable HTTPS workspace -> signed loopback hub. No real merchants or evidence.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {once} from 'node:events';
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {openHub,hubServer} from '../network/hub.mjs';
import {firstOwnerFixture,firstOwnerForm} from './first-owner-https-fixture.mjs';

test('柏应 · 审核、付费、开通与老用户直达',{timeout:165000},async t=>{
 const dir=mkdtempSync(join(tmpdir(),'biin-admission-'));
 let hub;
 const server=hubServer({handleControl:(...args)=>hub.handleControl(...args),enroll:(...args)=>hub.enroll(...args),process:(...args)=>hub.process(...args)}).listen(0,'127.0.0.1');
 await once(server,'listening');
 const origin='http://127.0.0.1:'+server.address().port;
 const previous=process.env.BIIN_ENROLLMENT_ORIGIN;
 process.env.BIIN_ENROLLMENT_ORIGIN=origin;
 t.after(async()=>{
  if(previous===undefined)delete process.env.BIIN_ENROLLMENT_ORIGIN;else process.env.BIIN_ENROLLMENT_ORIGIN=previous;
  server.closeAllConnections();await new Promise(done=>server.close(done));hub?.close();rmSync(dir,{recursive:true,force:true});
 });
 const opened=[];
 const gateway={validateGateway(){},async createPayment(o){opened.push(o);return {codeUrl:'weixin://wxpay/bizpayurl?test=EXAMPLE'}},
  async verifyPayment(o){return opened.length<=3?{paid:false,closed:true}:{paid:true,transactionId:'demo',amountCents:o.amountCents}}};
 hub=openHub(dir,{origin,gateway});
 hub.enrollment.admin({action:'channel',channel:'wechat',enabled:true,credentials:{synthetic:true}},'test');
 const app=await firstOwnerFixture(t);if(!app)return;
 const browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),
 args:['--ignore-certificate-errors-spki-list='+app.spki]});
 t.after(()=>browser.close());
 const errors=[];
 async function newPage(){
  const page=await browser.newPage({viewport:{width:1440,height:1060},locale:'zh-CN'});
  page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>[origin,app.origin].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
  page.on('dialog',async d=>{await d.accept()});
  return page;
 }
 const shoot=async(p,n)=>{if(process.env.BIIN_DEMO_SHOTS)await p.screenshot({path:join(process.env.BIIN_DEMO_SHOTS,n+'.png'),fullPage:true,animations:'disabled'})};
 const ops=await newPage(),page=await newPage();
 const btn=(scope,name)=>scope.getByRole('button',{name,exact:true}).first();
 await ops.goto(hub.issueSetup());
 for(const [k,v] of [['运营账号','owner'],['设置密码',firstOwnerForm.password],['再次输入密码',firstOwnerForm.password]])await ops.getByLabel(k,{exact:true}).fill(v);
 await btn(ops,'开通并登录').click();
 await btn(ops,'入网与订单').click();await btn(ops,'入网方案').click();
 await ops.getByLabel('反馈邮箱').fill('help@example.invalid');
 await ops.getByLabel('按方案收费').check();
 await btn(ops,'保存开通设置').click();
 await ops.locator('.ad-head').getByText('按方案收费').waitFor();
 if(process.env.BIIN_DEMO_SHOTS)await ops.locator('#by-toast').filter({hasText:/已更新/}).waitFor({state:'hidden'});
 await shoot(ops,'ops');
 await page.goto(app.origin+'/ledger/access/#setup='+await app.issue());
 for(const [field,value] of Object.entries({...firstOwnerForm,brand:'映川影像',confirmPassword:firstOwnerForm.password}))
  await page.locator('input[name="'+field+'"]').fill(value);
 await btn(page,'创建工作台').click();
 await page.locator('.bw-home').waitFor();
 const open=async()=>btn(page.locator('.sidebar'),'协作网络').click();
 await open();await page.locator('.en-toggle').waitFor();
 await shoot(page,'admission');
 await page.setViewportSize({width:390,height:920});
 await page.waitForTimeout(200);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
 await shoot(page,'narrow');
 await page.setViewportSize({width:1440,height:980});
 await btn(page,'企业 / 组织').click();
 await page.locator('.en-upload input').setInputFiles('build/icon.png');
 await page.locator('.en-upload img').waitFor();
 await page.getByLabel('企业全称',{exact:false}).fill('合成演示主体');
 await page.getByLabel('公开名称',{exact:true}).fill('映川影像');
 await page.locator('.en-agree input').check();
 await btn(page,'提交审核').click();
 await btn(page,'查看进度').waitFor();
 await ops.locator('[data-section=review]').click();await btn(ops,'查看材料').click();await btn(ops,'审核通过').click();
 await ops.getByText('没有待审申请').waitFor();
 await btn(page,'查看进度').click();await page.locator('.en-price').last().click();
 await shoot(page,'checkout');
 await page.locator('.en-pay').click();await page.locator('.en-qr img').waitFor();
 // Simulate a page reopened after its first checkout expires. Verifying cannot initiate a charge.
 hub.db.prepare("UPDATE by_checkout SET metadata=json_set(metadata,'$.expiresAt',?) WHERE id=?").run(Date.now()-1000,opened[0].id);
 await page.reload();await page.locator('.sidebar').waitFor();await open();
 await btn(page,'核对并重新发起').waitFor();
 assert.equal(await page.locator('.en-qr').count(),0);
 assert.equal(await btn(page,'继续原订单').count(),0);
 await shoot(page,'checkout-expired');
 await btn(page,'核对并重新发起').click();
 await page.getByText(/原订单已关闭/).waitFor();
 await page.locator('.en-price').last().click();
 assert.equal(opened.length,1);assert.equal(hub.list().length,0);
 await page.locator('.en-pay').click();await page.locator('.en-qr img').waitFor();
 assert.equal(opened.length,2);assert.notEqual(opened[0].id,opened[1].id);
 // Voluntary cancellation preserves approval and cannot activate or start a new charge.
 await btn(page,'取消订单').waitFor();
 await shoot(page,'checkout-cancel');
 await btn(page,'取消订单').click();
 await page.getByText(/订单已取消/).waitFor();
 assert.equal(opened.length,2);
 assert.equal(await page.locator('.en-qr').count(),0);
 assert.equal(hub.list().length,0);
 await page.locator('.en-pay').click();await page.locator('.en-qr img').waitFor();
 // Owner can cancel membership as well, retaining its record. Refresh a stale workspace checkout.
 await btn(ops,'订单与开票').click();
 await ops.getByLabel('订单查询').fill(opened[2].id);
 await btn(ops,'查询订单').click();
 await ops.getByText(opened[2].id,{exact:true}).waitFor();
 await btn(ops.locator('.by-billing'),'详情').click();
 const detail=ops.locator('#by-dialog');
 await detail.getByText(/协作入网 · 订单详情/).waitFor();
 await btn(detail,'取消订单').click();
 await detail.waitFor({state:'hidden'});
 await ops.locator('.by-billing').getByText('已关闭',{exact:true}).waitFor();
 assert.equal(await ops.getByLabel('订单查询').inputValue(),opened[2].id);
 assert.equal(hub.list().length,0);
 await page.reload();await page.locator('.sidebar').waitFor();await open();
 await page.locator('.en-price').last().click();
 await page.locator('.en-pay').click();await page.locator('.en-qr img').waitFor();
 assert.equal(new Set(opened.map(o=>o.id)).size,4);
 await btn(page,'查询付款结果并开通').click();await btn(page,'编辑主页').waitFor();
 await shoot(page,'joined');
 assert.equal(hub.list().length,1);
 assert.equal((await page.locator('.op-mast').textContent()).includes('合成演示主体'),false);
 await page.reload();await page.locator('.sidebar').waitFor();await open();
 await page.getByText(/我的柏应号/).first().waitFor();
 assert.equal(await page.locator('.en-wrap').count(),0);assert.deepEqual(errors,[]);
});
