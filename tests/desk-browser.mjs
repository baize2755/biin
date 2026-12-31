import { firstOwnerPage } from './first-owner-fixture.cjs';
import { openHub, hubServer } from '../network/hub.mjs';

import os from 'node:os';
import fs from 'node:fs';import path from 'node:path';import { fileURLToPath } from 'node:url';import { once } from 'node:events';import { spawn } from 'node:child_process';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {randomBytes} from 'node:crypto';
// Run from a built source checkout with node tests/opc-e2e.mjs.
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const here=fs.mkdtempSync(path.join(os.tmpdir(),'baice-desk-e2e-'));
const scratch=here;
const shots=process.env.OPC_E2E_SCREENSHOTS==='1';
if(shots)console.log('测试截图和临时账套',here);
const require=createRequire(new URL('../package.json',import.meta.url));
const { chromium }=require('playwright');
const browser=process.env.BROWSER_EXECUTABLE?await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE,headless:true}):await chromium.launch({channel:'chrome',headless:true}).catch(()=>chromium.launch({channel:'msedge',headless:true})).catch(()=>chromium.launch({headless:true}));
const processes=[],pages=[],errors=[];
const hub=openHub(path.join(scratch,'hub'),{origin:'http://127.0.0.1:19363'});
const server=hubServer(hub);server.listen(19363,'127.0.0.1');await once(server,'listening');
async function api(page,route,body){
 const result=await page.request[body?'post':'get']('http://127.0.0.1:'+page.port+'/ledger/api/'+route,{headers:{Origin:'http://127.0.0.1:'+page.port},...(body?{data:body}:{})});
 const json=await result.json();if(!result.ok())throw Error('API '+route+' '+result.status()+' '+json.error);return json
}
async function setup(port,name){
 const child=spawn(process.execPath,['start.mjs','--no-open'],{windowsHide:true,cwd:root,env:{...process.env,BIIN_ENROLLMENT_ORIGIN:'http://127.0.0.1:19363',BAICE_LEAD_ARK_KEY:'',BAICE_LEAD_ARK_MODEL:'',BAICE_STATEMENT_ARK_KEY:'',BAICE_STATEMENT_ARK_MODEL:'',BAICE_PUBLIC_ORIGIN:'',LEDGER_PORT:String(port),LEDGER_DATA_DIR:path.join(scratch,String(port))}});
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
 const contact={id:'sample-contact-'+port,kind:'contact',name:port===19361?'云野品牌（示例）':'本地客户-'+port,role:'客户'};
 const item={id:'sample-project-'+port,kind:'project',name:port===19361?'云野春日品牌 TVC':'仅本地项目-'+port,categoryId:'tvc',code:'P001',status:'制作中',contactId:contact.id,rate:6,budget:65000,contract:90000};
 await api(p,'data',{revision:c.revision,ops:[contact,item].map(record=>({action:'save',record}))});
 await p.reload();
 await p.locator('.sidebar button').filter({hasText:'协作网络'}).first().click();
 await p.waitForSelector('.en-card form.op-form');return p;
}
const snap=async(p,name)=>shots&&p.screenshot({path:path.join(here,name+'.png'),animations:'disabled',fullPage:['desk-mobile'].includes(name)});
const click=(p,s)=>p.getByRole('button',{name:s,exact:true}).first().click();
const done=async p=>p.locator('dialog.op-sheet').waitFor({state:'detached'});
async function join(p,name,inv){
 await p.locator('.en-card form.op-form input[type=password]').fill(inv);
 assert.equal(await p.locator('.en-card form.op-form input[maxlength="50"]').inputValue(),name);
 await click(p,'确认加入');await p.waitForSelector('.op-net .op-settings');const state=await api(p,'opc/state');assert.match(state.me.code,/^[1-9]\d{5}$/);return state.me.code;
}
try{
 const [a,b]=await Promise.all([setup(19361,'柏策'),setup(19362,'北双')]);console.log('two workspaces initialized');
 await snap(a,'join');
 // Verify unusable server payload cannot crash the surrounding workbench.
 await a.route('**/ledger/api/opc/state',r=>r.fulfill({json:{connected:false}}),{times:1});
 await click(a,'刷新');await a.locator('.op-alert').filter({hasText:'数据不完整'}).waitFor();
 await click(a,'刷新');await a.waitForSelector('.en-card form.op-form');console.log('malformed sync rejected and recovered');
 const ac=await join(a,'柏策',hub.invite({admin:true}));
 await click(a,'连接管理');await click(a,'生成邀请');
 const ticket=await a.locator('input[aria-label="一次性邀请链接"]').inputValue();
 const bc=await join(b,'北双',ticket);
 const iso=d=>new Date(Date.now()+(8+24*d)*3600000).toISOString().slice(0,10);
 await api(b,'calendar/personal',{personalVersion:0,title:'私人日程-仅本人可见',start:iso(1),end:iso(4)});
 assert.notEqual(ac,bc);console.log('invites, six digit ids OK');
 await click(b,'编辑主页');
 const services=b.locator('.op-catalog .op-search input');
 await services.fill('监制');assert(await b.locator('.op-pick').getByText('监制',{exact:true}).count());
 await services.fill('摄影指导');
 await b.locator('.op-pick').getByText('摄影指导',{exact:true}).first().click();
 await b.locator('.op-tune input[type=number]').first().fill('3000');
 await click(b,'添加报价档位');
 const levels=b.locator('.op-variant-edit');
 await levels.nth(0).locator('.op-variant-line input').fill('常规拍摄');
 await levels.nth(1).locator('.op-variant-line input').fill('常规拍摄');
 await click(b,'发布主页');
 await b.locator('.op-alert').filter({hasText:'不能重复'}).waitFor();
 await levels.nth(1).locator('.op-variant-line input').fill('TVC 精拍');
 await levels.nth(1).locator('.op-tune input[type=number]').fill('5000');
 await levels.nth(1).locator('.op-tune input[type=range]').press('ArrowLeft');
 assert.equal(await levels.nth(1).locator('.op-tune input[type=number]').inputValue(),'4900');
 await levels.nth(1).locator('.op-tune input[type=range]').press('ArrowRight');
 await levels.nth(1).locator('textarea').fill('精拍含勘景及灯光测试，不含设备及摄影组。');
 await click(b,'添加报价档位');
 await levels.nth(2).locator('.op-variant-line button').click();
 assert.equal(await levels.count(),2);
 await b.setViewportSize({width:375,height:812});
 assert(await b.locator('dialog').evaluate(d=>d.scrollWidth<=d.clientWidth+2&&d.querySelector('.op-scroll').scrollWidth<=d.querySelector('.op-scroll').clientWidth+2));
 await b.setViewportSize({width:1440,height:1140});
 await levels.first().evaluate(e=>e.scrollIntoView({block:'start'}));await b.waitForTimeout(300);
 await click(b,'形象与作品');await click(b,'服务报价');await click(b,'发布主页');await done(b);
 await b.locator('.op-variant-head').filter({hasText:'¥3,000 – ¥5,000'}).waitFor();
 let profile=(await api(b,'opc/state')).me;
 assert.equal(profile.services.length,2);assert.equal(profile.services[1].parentId,'dop');assert.equal(profile.services[1].priceCents,500000);
 const key=profile.services[1].id;
 await click(b,'编辑主页');await b.locator('.op-tune input[type=range]').nth(1).press('ArrowLeft');await b.locator('.op-tune input[type=range]').nth(1).press('ArrowRight');
 await b.locator('.op-variant-edit').first().evaluate(e=>e.scrollIntoView({block:'start'}));await b.waitForTimeout(330);await snap(b,'desk-prices');
 await click(b,'发布主页');await done(b);
 profile=(await api(b,'opc/state')).me;assert.equal(profile.services[1].id,key);
 console.log('PASS two saved tiers, slide, delete, republish stable child IDs and no duplicates');
 await a.locator('.sidebar button').filter({hasText:'项目管理'}).first().click();
 await a.locator('.bw-send').filter({hasText:'委托伙伴'}).first().click();
 await a.locator('.op-member').filter({hasText:'北双'}).click();
 await a.locator('.op-variant-head').click();
 await a.locator('.op-pick').filter({hasText:'常规拍摄'}).click();
 await a.locator('.op-qty button').last().click();
 assert((await a.locator('.op-checkout').innerText()).includes('¥6,000'));
 await a.locator('.op-pick').filter({hasText:'TVC 精拍'}).click();
 assert((await a.locator('.op-checkout').innerText()).includes('¥10,000'));
 assert.equal(await a.locator('.op-service input:checked').count(),1);
 await click(a,'填写委托');
 assert.equal(await a.locator('dialog input[type=number]').first().inputValue(),'10000');
 await a.locator('dialog input[maxlength="100"]').fill('品牌片摄影指导 · 2 天');
 await a.locator('.op-share-box input[maxlength="96"]').fill('春日品牌 TVC');
 await a.locator('dialog button[type=submit]').click();await done(a);
 await a.locator('.op-summary').waitFor();
 const recorded=(await api(b,'opc/state')).orders[0];
 assert.equal(recorded.lines[0].id,key);assert.equal(recorded.lines[0].tier,'TVC 精拍');assert.equal(recorded.lines[0].qty,2);assert.equal(recorded.amountCents,1000000);
 console.log('PASS changing tier carries quantity, checkout and stored order snapshot match');
 const svc={id:'supervisor',name:'监制',unit:'天',scope:'拍摄进度及质量把关，含现场和成片审阅',group:'制片与跟项目',priceCents:250000};
 const aState=await api(a,'opc/state');
 const seller=(await api(a,'opc/profile',{...aState.me,services:[svc]})).me;
 const send=await api(b,'opc/order',{requestId:randomBytes(16).toString('hex'),projectId:'sample-project-'+b.port,to:ac,title:'发布会监制 · 现场及成片',scope:svc.scope,lines:[{id:svc.id,qty:1}],due:iso(7),payDue:iso(9),profileVersion:seller.version,amountCents:svc.priceCents});
 assert.equal(send.orders.length,2);
 await a.bringToFront();await a.reload();await a.locator('.op-lanes').waitFor();
 await a.locator('.op-lane.as-in .op-job').filter({hasText:'发布会监制'}).waitFor();
 await a.locator('.op-lane.as-out .op-job').filter({hasText:'摄影指导'}).waitFor();
 await a.waitForTimeout(370);await snap(a,'desk-work');
 await a.locator('.op-meters button').first().click();assert.equal(await a.locator('.op-job').count(),1);
 assert.equal(await a.locator('.op-lane.as-in .op-job').count(),1);
 await a.locator('.op-meters button').first().click();
 await a.locator('.op-search input').fill('摄影指导');assert.equal(await a.locator('.op-lane.as-out .op-job').count(),1);assert.equal(await a.locator('.op-job').count(),1);
 await a.locator('.op-search input').fill('');
 await a.setViewportSize({width:375,height:812});await snap(a,'desk-mobile');
 assert(await a.locator('.op-net').evaluate(n=>n.scrollWidth<=n.clientWidth+2));
 await a.locator('.as-out .op-job').first().click();await a.locator('.op-summary').waitFor();
 assert.equal(errors.length,0);
 console.log('PASS received and sent cards, status filter, search, phone layout and detail');
}catch(e){
 for(const p of pages){await snap(p,'failure-'+p.port).catch(()=>{});console.log(p.port,(await p.locator('body').innerText().catch(()=>'' )).slice(-750))}
 console.log(String(e).replace(/#(setup|join)=[^\s]+/g,'***').slice(0,700));process.exitCode=1
}finally{
 await browser.close();
 await Promise.all(processes.map(async child=>{if(child.exitCode!==null||child.signalCode!==null)return;const stopped=once(child,'exit');child.kill();await stopped}));
 server.closeAllConnections();server.close();hub.close();
 if(!shots&&path.dirname(here)===path.resolve(os.tmpdir())&&path.basename(here).startsWith('baice-desk-e2e-'))fs.rmSync(here,{recursive:true,force:true,maxRetries:6,retryDelay:250});
}

