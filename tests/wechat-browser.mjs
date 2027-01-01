// Real React renderer, disposable HTTPS workspace and signed loopback hub.
// No external network access, real evidence, merchant credentials or payment.
import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {existsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {openHub,hubServer} from '../network/hub.mjs';
import {firstOwnerFixture,firstOwnerForm} from './first-owner-https-fixture.mjs';

const phone='Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/134.0 Mobile Safari/537.36';
const path='/payments/wechat/checkout/',merchant='https://biin.work';
const button=(page,name)=>page.getByRole('button',{name,exact:true}).first();
async function open(page,tab='协作网络'){
 await button(page,'打开导航').click();
 await button(page.locator('#workspace-navigation'),tab).click();
}
async function shot(page,name,cashier=false){
 if(!process.env.BIIN_H5_SHOTS)return;
 await page.evaluate(()=>document.fonts.ready);
 const area=page.locator(cashier?'main':'.en-wrap');
 const notice=await area.evaluateHandle(el=>{
  const mark=document.createElement('div');
  mark.textContent='隔离演示　·　价格及订单仅作示例，不发生扣款';
  mark.style.cssText='background:#e9edff;color:#354998;border:1px solid #ced6f8;border-radius:16px;padding:7px;text-align:center;font:500 13px/1.5 system-ui,sans-serif';
  if(el.tagName==='MAIN')mark.style.marginBottom='18px';
  el.prepend(mark);return mark;
 });
 try{await (cashier?page:area).screenshot({style:'.topbar{visibility:hidden!important}',path:join(process.env.BIIN_H5_SHOTS,name+'.png'),animations:'disabled'})}
 finally{await notice.evaluate(el=>el.remove())}
}

test('手机工作台 · 仅系统浏览器进入 H5 收银台，关闭或旧中台无扫码降级，刷新沿用原订单',{timeout:120000},async t=>{
 const dir=mkdtempSync(join(tmpdir(),'biin-wechat-mobile-')),previous=process.env.BIIN_ENROLLMENT_ORIGIN;
 let hub,legacy=false,settled=false;
 const server=hubServer(new Proxy({}, {get:(_,key)=>key==='enroll'?async(packet,req)=>{
  const result=await hub.enroll(packet,req);
  if(legacy&&packet.data.action==='catalog'){
   assert.equal(packet.data.wechatH5,true);
   assert.ok(result.channels.includes('wechat'));
   delete result.wechatH5;
  }
  return result;
 }:hub[key]})).listen(0,'127.0.0.1');
 await once(server,'listening');
 const origin='http://127.0.0.1:'+server.address().port;
 process.env.BIIN_ENROLLMENT_ORIGIN=origin;
 t.after(async()=>{
  if(previous===undefined)delete process.env.BIIN_ENROLLMENT_ORIGIN;else process.env.BIIN_ENROLLMENT_ORIGIN=previous;
  server.closeAllConnections();await new Promise(done=>server.close(done));hub?.close();
  rmSync(dir,{recursive:true,force:true});
 });
 const calls=[];
 const demo='https://wx.tenpay.com/cgi-bin/mmpayweb-bin/checkmweb?prepay_id=demo-unusable';
 const gateway={validateGateway(){},async createPayment(o){calls.push(o);return {h5Url:demo}},
  async verifyPayment(o){return {paid:settled,transactionId:'demo-'+o.id,amountCents:o.amountCents}}};
 hub=openHub(dir,{origin,gateway,query:assert.fail,chat:assert.fail});
 const admin=(action,data={})=>hub.enrollment.admin({action,...data},'fixture-owner');
 const set=wechatScenes=>admin('channel',{channel:'wechat',enabled:true,credentials:{synthetic:true},wechatScenes});
 set(['web','android']);
 const {revision,plans,support}=admin('status');
 admin('settings',{revision,mode:'paid',plans,support,ocr:false});
 const app=await firstOwnerFixture(t);
 if(!app)return;
 const browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),
  args:['--ignore-certificate-errors-spki-list='+app.spki,'--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
 t.after(()=>browser.close());
 const errors=[],handoffs=[];
 async function device(ua,setup=false){
  const context=await browser.newContext({viewport:{width:412,height:900},deviceScaleFactor:3,userAgent:ua,
   isMobile:true,hasTouch:true,locale:'zh-CN',serviceWorkers:'block',reducedMotion:'reduce'});
  context.setDefaultTimeout(24000);
  context.on('weberror',e=>errors.push(e.error().message));
  // Route the exact merchant URL to loopback only. Never follow a payment link.
  await context.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url());
   if(url.origin===app.origin)return route.continue();
   if(url.href===demo){
    handoffs.push('mock');
    assert.equal(request.headers().referer,merchant+'/');
    return route.fulfill({contentType:'text/html',body:'<p>isolated gateway</p>'});
   }
   if(url.origin!==merchant||url.pathname!==path||url.search)return route.abort();
   const headers={'user-agent':ua,'x-biin-browser-ip':'203.0.113.15'};
   if(request.method()==='POST'){
    assert.ok(['inspect','prepare'].includes(request.postDataJSON().action));
    headers.origin=request.headers().origin;
    headers['content-type']=request.headers()['content-type'];
   }
   handoffs.push(request.method());
   const res=await fetch(origin+path,{method:request.method(),headers,body:request.postData(),redirect:'error'});
   return route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:await res.text()});
  });
  const page=await context.newPage();
  await page.goto(app.origin+'/ledger/access/'+(setup?'#setup='+await app.issue():''));
  if(!setup)await page.getByRole('heading',{name:'登录工作室',exact:true}).waitFor();
  const {username,password}=firstOwnerForm;
  const values=setup?{...firstOwnerForm,brand:'柏应演示工作室',confirmPassword:password}:{username,password};
  for(const [field,value] of Object.entries(values))await page.locator('input[name="'+field+'"]').fill(value);
  await button(page,setup?'创建工作台':'登录').click();
  await page.waitForURL(url=>url.pathname==='/ledger/');
  await open(page);
  return page;
 }
 const page=await device(phone,true);
 await button(page,'企业 / 组织').click();
 await page.locator('.en-upload input').setInputFiles('build/icon.png');
 await page.locator('.en-upload img').waitFor();
 await page.getByLabel('企业全称',{exact:false}).fill('合成演示主体');
 await page.locator('.en-agree input').check();
 await button(page,'提交审核').click();
 await button(page,'查看进度').waitFor();
 admin('decide',{id:admin('status').pending[0].id,approve:true});
 const reload=async()=>{await page.reload();await button(page,'打开导航').waitFor();await open(page)};
 const noPay=async p=>{
  await p.getByText(/此浏览器暂未开放付款/).waitFor();
  assert.equal(await p.locator('.en-pay,.en-qr').count(),0);
 };
 await button(page,'查看进度').click();
 await noPay(page);
 set(['web','android','h5']);
 legacy=true;await reload();await noPay(page);legacy=false;
 const wechat=await device(phone+' MicroMessenger/8.0.51');
 await noPay(wechat);await wechat.context().close();
 const webview=await device(phone.replace('14)','14; wv)')+' BIINMobile/1');
 await webview.getByText('在柏应内开通').waitFor();
 assert.equal(await webview.locator('.en-pay,.en-qr').count(),0);
 await webview.context().close();
 await reload();
 await page.locator('.en-price').last().click();
 const pay=page.locator('button.en-pay');
 await pay.filter({hasText:/微信支付\s*¥199/}).waitFor();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await shot(page,'01-h5-plans');
 await pay.click();
 const link=page.getByRole('link',{name:'前往柏应收银台'});
 await link.waitFor();
 assert.equal(await page.locator('.en-qr').count(),0);
 assert.ok(await link.evaluate(a=>a.origin==='https://biin.work'&&a.pathname==='/payments/wechat/checkout/'&&
  /^#[-_a-zA-Z0-9]{43}$/.test(a.hash)&&!a.search&&a.relList.contains('noreferrer')&&a.relList.contains('noopener')));
 assert.deepEqual(handoffs,[]);
 await shot(page,'02-h5-order');
 const first=admin('status').orders[0];
 assert.equal(first.amountCents,19900);
 await reload();await button(page,'继续原订单').click();await link.waitFor();
 assert.deepEqual(admin('status').orders.map(o=>o.id),[first.id]);
 const [cashier]=await Promise.all([page.waitForEvent('popup'),link.click()]);
 await cashier.locator('#pay').waitFor();
 assert.equal(cashier.url(),merchant+path);
 assert.equal(await cashier.locator('#price').innerText(),'¥199.00');
 assert.ok((await cashier.locator('#order').innerText()).endsWith(first.id.slice(-8)));
 await shot(cashier,'03-h5-cashier',true);
 assert.deepEqual(calls,[]);
 await button(cashier,'前往微信支付').click();
 await cashier.getByText('isolated gateway').waitFor();
 assert.deepEqual(calls.map(o=>[o.id,o.wechatH5,o.payerClientIp]),[[first.id,true,'203.0.113.15']]);
 await cashier.close();
 assert.deepEqual(handoffs,['GET','POST','POST','mock']);
 set(['web','android']);
 await reload();await button(page,'继续原订单').click();
 await page.locator('.en-error').filter({hasText:/暂未开放/}).waitFor();
 await button(page,'查询付款结果并开通').click();
 await page.getByText(/还未确认收款/).waitFor();
 assert.equal(calls.length,1);assert.deepEqual(hub.list(),[]);
 // The gateway confirms the original order after H5 has been disabled.
 settled=true;
 await button(page,'查询付款结果并开通').click();
 await button(page,'编辑主页').waitFor();
 const [{code}]=hub.list();
 hub.providers.admin({action:'save',provider:'qcc',key:randomBytes(20).toString('hex'),secret:randomBytes(20).toString('hex')},'test');
 hub.providers.admin({action:'grant',code,qcc:10,doubao:0,scenes:['search'],revision:0},'test');
 admin('billingSettings',{...admin('billing').settings,enabled:true});
 await open(page,'公司与设置');
 const wallet=page.locator('#service-billing');
 await wallet.locator('summary').click();
 await wallet.getByText(/当前暂无可用充值方案/).waitFor();
 assert.equal(await button(wallet,'充值服务点').count(),0);
 set(['h5']);
 await button(wallet,'刷新账单').click();
 await button(wallet,'充值服务点').click();
 await button(wallet,'微信支付').waitFor();
 await wallet.locator('.sb-consent input').check();
 await wallet.locator('.sb-pay .sb-main').click();
 await wallet.getByRole('link',{name:'前往柏应收银台'}).waitFor();
 await wallet.locator('summary').click();
 await wallet.locator('.sb-pay').waitFor({state:'hidden'});
 await wallet.locator('summary').click();
 await button(wallet,'继续原订单').click();
 await wallet.getByRole('link',{name:'前往柏应收银台'}).waitFor();
 assert.equal(await wallet.locator('.en-qr').count(),0);
 assert.equal(calls.length,1);assert.deepEqual(errors,[]);
});
