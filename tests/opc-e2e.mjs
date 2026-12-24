import { firstOwnerPage } from './first-owner-fixture.cjs';
import { openHub, hubServer } from '../network/hub.mjs';
import { emptyPlan } from '../lib/project-lifecycle.mjs';
import os from 'node:os';
import fs from 'node:fs';import path from 'node:path';import { fileURLToPath } from 'node:url';import { once } from 'node:events';import { spawn } from 'node:child_process';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {randomBytes} from 'node:crypto';
// Run from a built source checkout with node tests/opc-e2e.mjs.
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const here=fs.mkdtempSync(path.join(os.tmpdir(),'baice-opc-e2e-'));
const scratch=here;
const shots=process.env.OPC_E2E_SCREENSHOTS==='1';
if(shots)console.log('测试截图和临时账套',here);
const require=createRequire(new URL('../package.json',import.meta.url));
const { chromium }=require('playwright');
const browser=await chromium.launch({...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{channel:'chrome'}),headless:true}).catch(()=>chromium.launch({channel:'msedge',headless:true})).catch(()=>chromium.launch({headless:true}));
const processes=[],pages=[],errors=[];
const hub=openHub(path.join(scratch,'hub'),{origin:'http://127.0.0.1:17503'});
const server=hubServer(hub);server.listen(17503,'127.0.0.1');await once(server,'listening');
async function api(page,route,body){
 const result=await page.request[body?'post':'get']('http://127.0.0.1:'+page.port+'/ledger/api/'+route,{headers:{Origin:'http://127.0.0.1:'+page.port},...(body?{data:body}:{})});
 const json=await result.json();if(!result.ok())throw Error('API '+route+' '+result.status()+' '+json.error);return json
}
async function setup(port,name){
 const child=spawn(process.execPath,['start.mjs','--no-open'],{windowsHide:true,cwd:root,env:{...process.env,BAICE_PUBLIC_ORIGIN:'',LEDGER_PORT:String(port),LEDGER_DATA_DIR:path.join(scratch,String(port))}});
 processes.push(child);
 child.stdout.resume();
 child.stderr.on('data',d=>{const err=d.toString();if(!err.includes('ExperimentalWarning'))console.log(err.slice(0,500))});
 const link=await firstOwnerPage(port,path.join(scratch,String(port)),child);
 const p=await browser.newPage({viewport:{width:1380,height:940}});
 p.port=port;pages.push(p);p.setDefaultTimeout(12000);
 p.on('pageerror',e=>{console.log('page error',e.message);errors.push(e.message)});
 p.on('response',async r=>{if(r.status()>=400&&r.status()!==409&&r.url().includes('/api/'))console.log(String(port),'response error',r.status(),r.url().split('?')[0],(await r.text().catch(()=>'')).slice(0,140))});
 p.on('dialog',d=>d.accept());
 await p.goto(link);
 await p.fill('input[name=brand]',name);
 assert.match(await p.locator('input[name=month]').inputValue(),/^\d{4}-\d{2}$/);
 const password=randomBytes(20).toString('hex')+'Q.';
 await p.fill('input[name=password]',password);
 await p.fill('input[name=confirmPassword]',password);
 await p.click('#go');await p.waitForURL(/\/ledger\/(#.*)?$/);
 const c=await api(p,'data');
 const contact={id:'sample-contact-'+port,kind:'contact',name:port===17501?'云野品牌（示例）':'本地客户-'+port,role:'客户'};
 const item={id:'sample-project-'+port,kind:'project',name:port===17501?'云野春日品牌 TVC':'仅本地项目-'+port,categoryId:'tvc',code:'P001',status:'制作中',contactId:contact.id,rate:6,budget:65000,contract:90000};
 await api(p,'data',{revision:c.revision,ops:[contact,item].map(record=>({action:'save',record}))});
 await p.reload();
 await p.locator('.sidebar button').filter({hasText:'协作网络'}).first().click();
 await p.waitForSelector('.op-join');return p;
}
const snap=async(p,name)=>shots&&p.screenshot({path:path.join(here,name+'.png'),animations:'disabled',fullPage:['profile','mobile','join'].includes(name)});
const click=(p,s)=>p.getByRole('button',{name:s,exact:true}).first().click();
const done=async p=>p.locator('dialog.op-sheet').waitFor({state:'detached'});
async function join(p,name,inv){
 await p.locator('.op-join input[type=password]').fill(inv);
 assert.equal(await p.locator('.op-join input[maxlength="50"]').inputValue(),name);
 await click(p,'确认加入');await p.waitForSelector('.op-mast');const state=await api(p,'opc/state');assert.match(state.me.code,/^[1-9]\d{5}$/);return state.me.code;
}
async function refreshed(p){const r=p.waitForResponse(r=>r.url().endsWith('/api/opc/state'));await click(p,'刷新');await r;await p.locator('.op-heading button:disabled').waitFor({state:'detached'})}
async function action(p,name,fill){await click(p,name);await p.waitForSelector('dialog.op-sheet');if(fill)await fill(p.locator('dialog'));await click(p,'确认 · '+name);await done(p)}
async function book(p,expected){
 await click(p,'前往记账');await p.waitForSelector('button[type=submit]:has-text("保存并记账")');await snap(p,'draft-'+expected);
 await click(p,'保存并记账');await p.locator('button[type=submit]:has-text("保存并记账")').waitFor({state:'detached'});
 const entries=(await api(p,'data')).records.filter(t=>t.kind==='entry'&&t.opcOrderId);
 assert.equal(entries.length,1);assert.equal(entries[0].projectId,'sample-project-'+p.port);assert.equal(entries[0].type,expected);assert.equal(Number(entries[0].amount),2800);
 console.log('booked',expected,entries[0].amount);
}
try{
 const [a,b]=await Promise.all([setup(17501,'柏策'),setup(17502,'北双')]);console.log('two workspaces initialized');
 await snap(a,'join');
 // Verify unusable server payload cannot crash the surrounding workbench.
 await a.route('**/ledger/api/opc/state',r=>r.fulfill({json:{connected:false}}),{times:1});
 await click(a,'刷新');await a.locator('.op-alert').filter({hasText:'数据不完整'}).waitFor();
 await click(a,'刷新');await a.waitForSelector('.op-join');console.log('malformed sync rejected and recovered');
 const ac=await join(a,'柏策',hub.invite({admin:true}));
 await click(a,'连接管理');await click(a,'生成邀请');
 const ticket=await a.locator('input[aria-label="一次性邀请链接"]').inputValue();
 const bc=await join(b,'北双',ticket);
 const iso=d=>new Date(Date.now()+(8+24*d)*3600000).toISOString().slice(0,10);
 await api(b,'calendar/personal',{personalVersion:0,title:'私人日程-仅本人可见',start:iso(1),end:iso(4)});
 assert.notEqual(ac,bc);console.log('invites, six digit ids OK');
 await click(b,'编辑主页');
 await snap(b,'editor');
 await b.locator('.op-pick').filter({hasText:'广告摄影师'}).first().click();
 await b.setViewportSize({width:375,height:812});
 await b.locator('.op-tune input[type=range]').press('ArrowRight');
 assert.equal(await b.locator('.op-tune input[type=number]').inputValue(),'1300');
 await snap(b,'mobile-editor');
 assert(await b.locator('dialog').evaluate(d=>d.scrollWidth<=d.clientWidth+2&&d.querySelector('.op-scroll').scrollWidth<=d.querySelector('.op-scroll').clientWidth+2));
 await b.setViewportSize({width:1380,height:940});
 await snap(b,'rate-editor');
 await click(b,'形象与作品');
 await b.locator('.ops-privacy input').check();
 await b.locator('input[placeholder="上海 / 杭州"]').fill('上海');
 await b.locator('input[placeholder*="广告导演"]').fill('商业摄影 · 人物与品牌纪录片');
 await click(b,'添加作品');
 await b.locator('.op-work-editor input[type=file]').setInputFiles(path.join(root,'build','icon.png'));
 await b.locator('.op-work-editor img').waitFor();
 await b.locator('[aria-label=作品名]').fill('品牌广告片');
 await b.locator('[aria-label=作品链接]').fill('https://example.test/work');
 await click(b,'发布主页');await done(b);console.log('profile OK');
 await snap(b,'profile');
 await a.locator('.sidebar button').filter({hasText:'项目管理'}).first().click();
 await a.locator('.bw-send').filter({hasText:'委托伙伴'}).first().click();
 await a.locator('.op-search input').fill(bc);
 await a.locator('.op-member').filter({hasText:'北双'}).click();
 await a.locator('.ops-busy summary').click();await a.locator('.ops-days').waitFor();await a.locator('.ops-busy summary').click();
 assert(!JSON.stringify(await api(a,'opc/state')).includes('私人日程-仅本人可见'));
 await a.locator('.op-service .op-pick').first().click();
 await a.locator('.op-qty button').last().click();
 await snap(a,'selected');
 await click(a,'填写委托');
 assert.equal(await a.locator('dialog input[type=number]').inputValue(),'2600');
 assert.equal(await a.locator('dialog select').inputValue(),'sample-project-17501');
 await a.locator('dialog input[maxlength="100"]').fill('上海品牌片双日拍摄');
 await a.locator('.op-share-box input[maxlength="96"]').fill('春日广告片');
 await a.locator('.op-share-box textarea').fill('外景双机位，成片三十秒');
 const box=a.locator('.op-share-box');
 await box.locator('.ops-money summary').click();
 await box.locator('label').filter({hasText:'制作预算'}).locator('input').check();
 const real=box.locator('label').filter({hasText:'显示原项目名称'}).locator('input');
 await real.check();await a.setViewportSize({width:1380,height:1080});await box.evaluate(el=>el.scrollIntoView({block:'start'}));await a.waitForTimeout(350);
 await snap(a,'share-fields');
 await a.setViewportSize({width:375,height:812});
 assert(await a.locator('dialog').evaluate(d=>d.scrollWidth<=d.clientWidth+2&&d.querySelector('.op-scroll').scrollWidth<=d.querySelector('.op-scroll').clientWidth+2));
 await a.setViewportSize({width:1380,height:940});
 await real.uncheck();
 await box.locator('.ops-money summary').click();
 await a.getByRole('button',{name:/从云盘添加资料/}).click();
 await a.locator('dialog.drv-dialog input[type=file]').setInputFiles({name:'拍摄要求.txt',mimeType:'text/plain',buffer:Buffer.from('测试双机位')});
 await a.getByRole('button',{name:/拍摄要求.txt/}).first().click();
 await click(a,'生成链接并选用');
 await a.locator('.op-share-box .op-material').waitFor();
 await snap(a,'checkout');await a.locator('dialog button[type=submit]').click();await done(a);
 await a.locator('.op-summary').waitFor();
 console.log('project delegation OK');
 // Coming back to the workbench should update the inbox without pressing refresh.
 await b.bringToFront();
 const updated=b.waitForResponse(r=>r.url().endsWith('/api/opc/state'));
 await b.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await updated;
 await b.locator('.op-tabs button').filter({hasText:'协作单'}).click();
 await b.locator('.op-job').first().click();await b.locator('.op-summary').waitFor();
 const record=await api(b,'opc/state');
 assert(!JSON.stringify(record).includes('sample-project-17501'));
 assert(!JSON.stringify(record).includes('云野品牌（示例）'));
 assert(!JSON.stringify(record).includes('云野春日品牌 TVC'));
 assert.equal(record.orders[0].projectView.name,'春日广告片');
 assert.equal(record.orders[0].projectView.details.budget,6500000);
 assert.equal(record.orders[0].projectView.details.contract,undefined);
 assert(record.orders[0].workStart && record.orders[0].workEnd);
 await b.locator('.ops-overlap.warn').first().waitFor();
 assert.equal(record.orders[0].projectView.brief,'外景双机位，成片三十秒');
 assert.equal(await (await fetch(record.orders[0].projectView.files[0].url)).text(),'测试双机位');
 await b.locator('.op-shared-project').filter({hasText:'拍摄要求.txt'}).waitFor();
 const db=await api(a,'data');
 const plan=emptyPlan('sample-project-17501');
 plan.tasks.push({id:'internal-task-1',title:'保密客户及报价',phase:'shoot',startDate:'2027-04-01',endDate:'2027-04-02',done:true,actualDate:'2027-04-02'});
 await api(a,'data',{revision:db.revision,ops:[{action:'save',record:plan}]});
 // No GET from the sender. Saving production progress should trigger a background push.
 for(let i=0;i<30;i++){
   const order=(await api(b,'opc/state')).orders[0];
   if(order.projectView.timeline.tasks.length){
     assert.equal(order.projectView.timeline.tasks[0].done,true);
     assert.equal(order.version,1);
     assert(!JSON.stringify(order).includes('保密客户及报价'));break;
   }
   await new Promise(resolve=>setTimeout(resolve,150));
 }
 await refreshed(b);
 await b.locator('.op-schedule').filter({hasText:'制作节点完成 1 / 1'}).waitFor();
 console.log('private production plan shared by phase only, background sync OK');
 await b.locator('.op-columns select').selectOption('sample-project-17502');
 await click(b,'保存关联');await b.getByText('保存关联',{exact:true}).waitFor({state:'detached'});
 await b.setViewportSize({width:390,height:860});await b.waitForFunction(()=>document.querySelector('.sidebar').getBoundingClientRect().right<=2);
 await snap(b,'mobile');assert(await b.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
 await action(b,'重新报价',async d=>{await d.locator('input[type=number]').fill('2900');await d.locator('textarea').fill('含交通')});
 await refreshed(a);await action(a,'退回报价');
 await refreshed(b);await action(b,'接受委托');console.log('quote and rejection OK');
 await refreshed(a);
 await action(a,'变更费用或交期',async d=>{await d.locator('input[type=number]').fill('200');await d.locator('textarea').fill('增加一场采访')});
 await refreshed(b);await action(b,'确认变更');
 await action(b,'提交交付',async d=>{await d.locator('input[type=url]').fill('https://example.test/v1');await d.locator('textarea').fill('第一版')});
 await refreshed(a);await action(a,'要求修改',async d=>d.locator('textarea').fill('请补片尾署名'));
 await refreshed(b);await action(b,'提交交付',async d=>d.locator('input[type=url]').fill('https://example.test/v2'));
 await refreshed(a);await action(a,'通过验收');console.log('revision and re-delivery OK');
 await action(a,'登记付款',async d=>{await d.locator('input[maxlength="140"]').fill('PAY-1');await d.locator('input[type=number]').fill('1000')});
 await click(a,'登记付款');await a.waitForSelector('dialog.op-sheet');
 await a.locator('dialog input[maxlength="140"]').fill('PAY-1');await click(a,'确认 · 登记付款');
 await a.locator('dialog .op-alert').filter({hasText:'凭证'}).waitFor();
 await a.locator('dialog input[maxlength="140"]').fill('PAY-2');await click(a,'确认 · 登记付款');await done(a);console.log('duplicate payment rejected');
 await refreshed(b);await action(b,'确认收款');await refreshed(a);
 const settled=(await api(a,'opc/state')).orders[0];assert.equal(settled.status,'settled');assert.equal(settled.paidCents,280000);
 console.log('accept, change, mobile delivery, approval, two payments and receipt passed');
 await b.setViewportSize({width:1380,height:940});
 await snap(a,'settled');
 // The test's direct data write simulated a second tab. Reload the ledger revision before booking.
 await a.reload();
 await a.locator('.sidebar button').filter({hasText:'协作网络'}).first().click();
 await a.locator('.op-tabs button').filter({hasText:'协作单'}).click();
 await a.locator('.op-job').first().click();await a.locator('.op-summary').waitFor();
 await book(a,'vendor_ap');await book(b,'sale_ar');
 assert.equal(errors.length,0);console.log('PASS integrated');
 {
  hub.revoke(bc);
  const revoked=await api(b,'opc/state');assert.equal(revoked.connected,false);
  await b.reload();await b.waitForSelector('.op-recovery');
  await click(b,'恢复原号');
  await b.locator('dialog.op-sheet input[type=password]').fill(hub.invite({restore:bc}));
  await click(b,'确认恢复原号');await done(b);
  const back=await api(b,'opc/state');
  assert.equal(back.me.code,bc);assert.equal(back.orders[0].status,'settled');assert.equal(back.orders[0].projectId,'sample-project-17502');
  assert.equal(back.me.services[0].priceCents,130000);console.log('PASS restored member, orders, project link and service');
 }
}catch(e){
 for(const p of pages){await snap(p,'failure-'+p.port).catch(()=>{});console.log(p.port,(await p.locator('body').innerText().catch(()=>'' )).slice(-750))}
 console.log(String(e).replace(/#(setup|join)=[^\s]+/g,'***').slice(0,700));process.exitCode=1
}finally{
 await browser.close();
 await Promise.all(processes.map(async child=>{if(child.exitCode!==null||child.signalCode!==null)return;const stopped=once(child,'exit');child.kill();await stopped}));
 server.closeAllConnections();server.close();hub.close();
 if(!shots&&path.dirname(here)===path.resolve(os.tmpdir())&&path.basename(here).startsWith('baice-opc-e2e-'))fs.rmSync(here,{recursive:true,force:true,maxRetries:6,retryDelay:250});
}

