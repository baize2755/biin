// A real local hub and an isolated HTTPS workbench exercise the same refresh
// handler as the 18-second poll, without racing a wall-clock delay.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {once} from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {chromium} from 'playwright';
import {createOpcNetwork} from '../cloud/opc-network.mjs';
import {openHub,hubServer} from '../network/hub.mjs';
import {firstOwnerFixture,firstOwnerForm} from './first-owner-https-fixture.mjs';

const button=(root,name)=>root.getByRole('button',{name,exact:true});
const field=(root,name)=>root.getByLabel(name,{exact:true});

test('浏览器 · 协作中台刷新委托缓存后仍可确认重置，再次登录保留两种导入入口',{timeout:90000},async t=>{
 const app=await firstOwnerFixture(t,{managed:true});if(!app)return;
 const scratch=path.dirname(app.dataRoot);
 let hub;
 const server=hubServer({process:(op,msg)=>hub.process(op,msg)});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(async()=>{
  server.closeAllConnections();await new Promise(done=>server.close(done));
  hub?.close();
 });
 hub=openHub(path.join(scratch,'hub'),{origin:'http://127.0.0.1:'+server.address().port});
 const browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE||'/usr/bin/chromium',
  args:['--ignore-certificate-errors-spki-list='+app.spki]});
 t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1320,height:982},locale:'zh-CN'});
 page.setDefaultTimeout(20000);
 await page.route('**/*',route=>new URL(route.request().url()).origin===app.origin?route.continue():route.abort());
 const errors=[];
 page.on('pageerror',e=>errors.push(e.name));
 const desk=page.getByRole('region',{name:'工作台与备份'});
 async function settings(){
  await button(page,'公司与设置').first().click();
  await desk.getByText('高级维护',{exact:true}).click();
  await button(desk,'重置工作台').waitFor();
 }
 function cachedOrders(){
  const db=new DatabaseSync(path.join(app.dataRoot,'data','filmledger.sqlite3'),{readOnly:true});
  try{return JSON.parse(db.prepare("SELECT data FROM agency_calendar WHERE key='orders'").get().data)}
  finally{db.close()}
 }
 try{await page.goto(app.origin+'/ledger/access/#setup='+await app.issue())}catch{throw Error('未能打开临时开通页')}
 for(const [name,value] of Object.entries({...firstOwnerForm,confirmPassword:firstOwnerForm.password}))
  await page.locator('input[name="'+name+'"]').fill(value);
 await button(page,'创建工作台').click();
 await settings();
 // Leave one actual invitation pending so a refresh cannot legitimately create a project.
 const recipient=await page.evaluate(async body=>{
  const {me}=await window.filmledger.opc('/join',body);
  const profile=await window.filmledger.opc('/profile',{...me,services:[
   {id:'prod',name:'制片',unit:'天',group:'制作',priceCents:100000}
  ]});
  return {code:profile.me.code,version:profile.me.version};
 },{invitation:hub.invite(),name:firstOwnerForm.brand});
 const project={kind:'project',id:'reset-demo',name:'合成样片'};
 const sender=createOpcNetwork({root:fs.mkdtempSync(path.join(scratch,'sender-')),
  store:{snapshot:()=>({records:[project]})},bridgeToken:randomBytes(32).toString('hex')});
 const send=(path,body)=>sender.handle({path,body,method:'POST',actor:{source:'local',roles:['admin']}});
 await send('/opc/join',{name:'委托方工作室',invitation:hub.invite()});
 await send('/opc/order',{to:recipient.code,title:'样片制片',scope:'统筹拍摄',projectId:project.id,
  projectView:{name:project.name,timeline:null},lines:[{id:'prod',qty:1}],amountCents:100000,
  profileVersion:recipient.version,due:'2027-03-15',payDue:'2027-03-21',requestId:randomUUID()});
 await page.evaluate(async()=>{
  await window.filmledger.opc('/partners');
  await window.filmledger.calendar('/personal',{personalVersion:0,title:'合成日程',start:'2027-03-11',end:'2027-03-11'});
 });
 await button(desk,'重置工作台').click();
 const password=randomBytes(20).toString('hex');
 await field(desk,'当前工作台登录密码').fill(firstOwnerForm.password);
 await field(desk,'设置备份密码').fill(password);
 await field(desk,'再次输入备份密码').fill(password);
 await button(desk,'备份后再重置').click();
 const link=desk.getByRole('link',{name:'下载到本机'});
 const alert=desk.getByRole('alert');
 await link.or(alert).first().waitFor();
 assert.ok(await link.isVisible(),(await alert.allTextContents()).join(' '));
 const [download]=await Promise.all([page.waitForEvent('download'),link.click()]);
 await download.saveAs(path.join(scratch,'reset.baice'));
 const confirm=field(desk,'我已保存备份，确认清空业务数据');
 await confirm.waitFor();
 assert.ok(await button(desk,'确认重置').isDisabled());
 const before=cachedOrders();
 assert.ok(before.meCode&&before.at);
 assert.equal(before.orders.length,1);
 assert.equal(before.orders[0].title,'样片制片');
 const [response]=await Promise.all([
  page.waitForResponse(r=>r.url()===app.origin+'/ledger/api/opc/partners'),
  page.evaluate(()=>window.dispatchEvent(new Event('baice-orders-changed')))
 ]);
 assert.equal(response.status(),200);
 assert.equal((await response.json()).connected,true);
 const after=cachedOrders();
 assert.notEqual(after.at,before.at);
 assert.deepEqual(after,{...before,at:after.at});
 await field(desk,'当前工作台登录密码').fill(firstOwnerForm.password);
 await confirm.check();
 await button(desk,'确认重置').click();
 const complete=desk.getByText('重置完成',{exact:true});
 await complete.or(alert).first().waitFor();
 assert.ok(await complete.isVisible(),(await alert.allTextContents()).join(' '));
 await page.getByRole('link',{name:'重新登录'}).click();
 for(const name of ['username','password'])await page.locator('input[name="'+name+'"]').fill(firstOwnerForm[name]);
 await button(page,'登录').click();
 await settings();
 await button(desk,'导入片场账本').waitFor();
 await button(desk,'新站导入').waitFor();
 assert.equal(await page.evaluate(async()=>(await window.filmledger.opc('/partners')).connected),false);
 assert.deepEqual(errors,[]);
});
