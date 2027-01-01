// Local assets and a synthetic management API. Never submit credentials or create a payment.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {test} from 'node:test';
import {chromium} from 'playwright';

test('收款渠道 · 通知、凭据和人工核对',{timeout:60000},async t=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE||
  (existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined)});
 t.after(()=>browser.close());
 const page=await browser.newPage({locale:'zh-CN',reducedMotion:'reduce'});
 page.setDefaultTimeout(5000);
 const errors=[],calls=[],other=[];
 page.on('pageerror',e=>errors.push(e.message));
 // Do not read or change the host clipboard.
 await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
  async writeText(text){window.copied=text}
 }}));
 const origin='https://ops.example.invalid',hub='https://'+('example-'.repeat(6))+'hub.example.invalid';
 const channels=['wechat','alipay','apple','huawei'],now=Date.now(),orderId='a'.repeat(32);
 const status={mode:'invite',wechatHealth:{billing:true,androidPriced:false,issues:[{scene:'web',code:'WX-SIGN',action:'prepay',at:now}]},support:{email:'test@example.invalid'},plans:[],pending:[],
  channels:[{channel:'wechat',enabled:false},{channel:'alipay',enabled:true}],
  notifications:channels.map((channel,i)=>({channel,notifyUrl:hub+'/payments/'+channel+'/notify',
   needsUpdate:i===0,lastAt:i?now:0,lastStatus:['','paid','test','refund'][i],pendingReviews:i===3?2:0})),
  paymentReviews:[{id:'a'.repeat(64),channel:'huawei',orderId,amountCents:26189000,created:now,kind:'refund'},
   {id:'b'.repeat(64),channel:'huawei',orderId:'',amountCents:null,created:now,kind:'review'}]};
 let expire=false,role='owner';
 await page.route('**/*',r=>{
  const req=r.request(),url=new URL(req.url()),p=url.pathname;
  if(url.origin!==origin||!p.startsWith('/admin/')){other.push(p);return r.abort()}
  const file={'/admin/':'control.html','/admin/control-panel.mjs':'control-panel.mjs','/admin/control-panel.css':'control-panel.css'}[p];
  if(file)return r.fulfill({path:'network/'+file,contentType:file.endsWith('mjs')?'text/javascript':file.endsWith('css')?'text/css':'text/html'});
  if(p==='/admin/session')return r.fulfill({json:{admin:{username:'demo',role},csrf:'synthetic'}});
  if(p==='/admin/state')return r.fulfill({json:{orders:[],members:[],now:new Date(),origin:hub}});
  if(p!=='/admin/admission'){other.push(p);return r.abort()}
  const body=req.postDataJSON();
  calls.push(body);
  if(expire)return r.fulfill({status:401,json:{error:'会话已结束'}});
  if(body.action==='billing')return r.fulfill({json:{orders:[],settings:{}}});
  if(body.action==='resolveNotification')status.paymentReviews=status.paymentReviews.filter(n=>n.id!==body.id);
  return r.fulfill({json:status});
 });
 const dialog=page.locator('#by-dialog'),save=dialog.getByRole('button',{name:'保存渠道'});
 const open=key=>page.locator('[data-gate='+key+']').click();
 const field=name=>dialog.locator('[name='+name+']');
 const selectChannels=()=>page.locator('[data-section=channels]').click();
 const checkSize=async(width,height)=>{
  await page.setViewportSize({width,height});
  assert.ok(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('.ad-gate,dialog[open]')]
   .every(el=>el.scrollWidth<=el.clientWidth+1)),'页面或表单横向溢出 '+width);
 };
 await page.goto(origin+'/admin/');
 await page.locator('[data-nav=billing]').click();
 await page.locator('.bb-search').waitFor();
 await selectChannels();
 await page.getByText('需补录凭据').waitFor();
 await page.getByText(/安卓充值未定价/).waitFor();
 await page.getByText(/微信支付异常 · WX-SIGN/).waitFor();
 assert.equal(await page.locator('.ad-gate').count(),4);
 for(const width of [320,390,768,920,1440])await checkSize(width,960);
 for(const n of status.notifications){
  await page.locator('[data-copy-url='+n.channel+']').click();
  assert.equal(await page.evaluate(()=>window.copied),n.notifyUrl);
 }
 await page.evaluate(()=>{navigator.clipboard.writeText=async()=>{throw Error('不可用')}});
 await page.locator('[data-copy-url=wechat]').click();
 assert.equal(await page.evaluate(()=>getSelection().toString()),status.notifications[0].notifyUrl);
 await page.getByText('金额待核对').waitFor();
 await page.getByText('¥261,890.00').waitFor();
 assert.equal(await page.locator('[data-find-order]').count(),1);
 await page.locator('[data-find-order]').click();
 await page.locator('.bb-search').waitFor();
 assert.equal(calls.at(-1).filter,orderId);
 await selectChannels();
 const resolve=page.locator('[data-resolve]').first();
 page.once('dialog',d=>d.dismiss());
 await resolve.click();
 assert.equal(calls.at(-1).action,'status');
 page.once('dialog',d=>d.accept());
 await resolve.click();
 await page.getByText('¥261,890.00').waitFor({state:'hidden'});
 assert.deepEqual(calls.at(-1),{action:'resolveNotification',id:'a'.repeat(64),confirmed:true});

 await open('wechat');
 assert.equal(await field('wechatScenes').count(),3);
 const scenes=dialog.locator('input[name=wechatScenes]');
 assert.equal(await scenes.nth(2).isDisabled(),true);
 assert.equal(await scenes.nth(2).isChecked(),false);
 await scenes.nth(0).uncheck();await scenes.nth(1).uncheck();
 await save.click();assert.equal(calls.at(-1).action,'resolveNotification');
 await scenes.nth(0).check();
 for(const [width,height] of [[320,640],[390,844],[844,390],[1440,960]])await checkSize(width,height);
 assert.equal(await field('notifyUrl').count(),0);
 assert.equal(await field('apiV3Key').getAttribute('type'),'password');
 assert.equal(await field('privateKey').evaluate(el=>getComputedStyle(el).webkitTextSecurity),'disc');
 const key='X'.repeat(32),pem='SYNTHETIC\nMULTILINE';
 await field('apiV3Key').fill(key.slice(1));
 await save.click();
 assert.equal(await field('apiV3Key').evaluate(el=>el.validity.patternMismatch),true);
 await field('apiV3Key').fill(key);
 await field('privateKey').fill(pem);
 await dialog.locator('.by-star').click();
 await page.getByText('配置收款渠道 · 操作提示').waitFor();
 await page.keyboard.press('Escape');
 await page.locator('#by-help').waitFor({state:'detached'});
 page.once('dialog',d=>d.dismiss());
 await page.keyboard.press('Escape');
 assert.equal(await field('privateKey').inputValue(),pem);
 assert.equal(calls.at(-1).action,'resolveNotification');
 for(const name of ['appId','mchId','serialNo','publicKeyId','publicKey'])await field(name).fill('synthetic');
 await save.click();
 await dialog.waitFor({state:'hidden'});
 const saved=calls.at(-1);
 assert.equal(saved.channel,'wechat');
 assert.equal(saved.enabled,false);
 assert.deepEqual(saved.wechatScenes,['web']);
 status.wechatH5Ready=true;
 status.notifications[0].needsUpdate=false;
 status.channels[0].wechatScenes=['web'];
 assert.equal(saved.credentials.apiV3Key,key);
 assert.equal(saved.credentials.privateKey,pem);
 assert.equal('notifyUrl' in saved.credentials,false);
 await open('alipay');
 await field('enabled').uncheck();
 await save.click();
 await dialog.waitFor({state:'hidden'});
 assert.deepEqual(calls.at(-1),{action:'channel',channel:'alipay',enabled:false});
 await open('wechat');
 assert.equal(await scenes.nth(0).isChecked(),true);
 assert.equal(await scenes.nth(1).isChecked(),false);
 await scenes.nth(2).check();
 await save.click();await dialog.waitFor({state:'hidden'});
 assert.deepEqual(calls.at(-1),{action:'channel',channel:'wechat',enabled:false,wechatScenes:['web','h5']});
 await open('apple');
 await field('appAppleId').fill('invalid');
 assert.equal(await field('appAppleId').evaluate(el=>el.validity.patternMismatch),true);
 await field('appAppleId').fill('');
 for(const name of ['bundleId','issuerId','keyId','privateKey','rootCert'])await field(name).fill('synthetic');
 await save.click();
 await dialog.waitFor({state:'hidden'});
 assert.equal('appAppleId' in calls.at(-1).credentials,false);
 expire=true;
 await open('huawei');
 for(const name of ['appId','issuerId','keyId','privateKey','rootCert'])await field(name).fill('synthetic');
 await save.click();
 await page.getByText('管理员登录').waitFor();
 assert.equal(await page.locator('.ad-merchant,.ad-gate').count(),0);
 role='observer';
 await page.reload();
 await page.locator('.by-kpis').waitFor();
 assert.equal(await page.locator('[data-nav=billing]').count(),0);
 assert.deepEqual(errors,[]);
 assert.deepEqual(other,[]);
});
