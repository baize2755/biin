import { firstOwnerPage } from './first-owner-fixture.cjs';
import { openHub, hubServer } from '../network/hub.mjs';
import os from 'node:os';
import fs from 'node:fs';import path from 'node:path';import { fileURLToPath } from 'node:url';import { once } from 'node:events';import { spawn } from 'node:child_process';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {randomBytes} from 'node:crypto';
// Run from a built source checkout with node tests/quote-browser.mjs.
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const here=fs.mkdtempSync(path.join(os.tmpdir(),'baice-quote-e2e-'));
const scratch=here;
const shots=process.env.OPC_E2E_SCREENSHOTS==='1';
if(shots)console.log('测试截图和临时账套',here);
const require=createRequire(new URL('../package.json',import.meta.url));
const { chromium }=require('playwright');
const browser=process.env.BROWSER_EXECUTABLE?await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE,headless:true}):await chromium.launch({channel:'chrome',headless:true}).catch(()=>chromium.launch({channel:'msedge',headless:true})).catch(()=>chromium.launch({headless:true}));
const processes=[],pages=[],errors=[];
const hub=openHub(path.join(scratch,'hub'),{origin:'http://127.0.0.1:19923'});
const server=hubServer(hub);server.listen(19923,'127.0.0.1');await once(server,'listening');
async function api(page,route,body){
 const result=await page.request[body?'post':'get']('http://127.0.0.1:'+page.port+'/ledger/api/'+route,{headers:{Origin:'http://127.0.0.1:'+page.port},...(body?{data:body}:{})});
 const json=await result.json();if(!result.ok())throw Error('API '+route+' '+result.status()+' '+json.error);return json
}
async function setup(port,name){
 const child=spawn(process.execPath,['start.mjs','--no-open'],{windowsHide:true,cwd:root,env:{...process.env,BIIN_ENROLLMENT_ORIGIN:'http://127.0.0.1:19923',BAICE_PUBLIC_ORIGIN:'',AI_INTERNAL_URL:'',BAICE_STATEMENT_ARK_KEY:'',BAICE_STATEMENT_ARK_MODEL:'',LEDGER_PORT:String(port),LEDGER_DATA_DIR:path.join(scratch,String(port))}});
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
 const contact={id:'sample-contact-'+port,kind:'contact',name:'本地客户-'+port,role:'客户'};
 const item={id:'sample-project-'+port,kind:'project',name:'仅本地项目-'+port,code:'P001',status:'制作中',contactId:contact.id,rate:6,budget:65000,contract:0};
 await api(p,'data',{revision:c.revision,ops:[contact,item].map(record=>({action:'save',record}))});
 await p.reload();
 await p.locator('.sidebar button').filter({hasText:'协作网络'}).first().click();
 await p.waitForSelector('.en-card form.op-form');return p;
}
const snap=async(p,name)=>shots&&p.screenshot({path:path.join(here,name+'.png'),animations:'disabled',fullPage:['profile','mobile','join'].includes(name)});
const click=(p,s)=>p.getByRole('button',{name:s,exact:true}).first().click();
const done=async p=>p.locator('dialog.op-sheet').waitFor({state:'detached'});
async function join(p,name,inv){
 await p.locator('.en-card form.op-form input[type=password]').fill(inv);
 assert.equal(await p.locator('.en-card form.op-form input[maxlength="50"]').inputValue(),name);
 await click(p,'确认加入');await p.waitForSelector('.op-net .op-settings');const state=await api(p,'opc/state');assert.match(state.me.code,/^[1-9]\d{5}$/);return state.me.code;
}
try{
 const [a,b]=await Promise.all([setup(19921,'柏策'),setup(19922,'北双')]);
 const ac=await join(a,'柏策',hub.invite({admin:true}));
 const bc=await join(b,'北双',hub.invite({admin:false}));
 await click(b,'编辑主页');
 await b.setViewportSize({width:1450,height:1110});
 await b.locator('.qt-profile .qt-show').click();
 await b.locator('.qt-presets').getByRole('button',{name:'Blender 可控三维',exact:true}).click();
 await b.waitForTimeout(420);
 await snap(b,'guide-quote');
 await b.setViewportSize({width:390,height:844});
 await b.waitForTimeout(250);
 const widths=await b.locator('dialog').evaluate(d=>[d.scrollWidth,d.clientWidth,d.querySelector('.op-scroll').scrollWidth,d.querySelector('.op-scroll').clientWidth]);
 assert(widths[0]<=widths[1]+2&&widths[2]<=widths[3]+2,JSON.stringify(widths));
 await b.setViewportSize({width:1450,height:930});
 await b.getByRole('button',{name:'加入我的服务'}).click();
 assert.equal(await b.locator('.op-tune').count(),4);
 await b.locator('.qt-cost button.qt-show').nth(1).click();
 const input=b.locator('.qt-cost .qt-board');
 await input.getByLabel('投入工时').fill('8');await input.getByLabel('算力与模型（元）').fill('40');
 await click(b,'采用此单价');
 assert.equal(await b.locator('.op-tune input[type=number]').nth(1).inputValue(),'1550');
 await click(b,'发布主页');await done(b);
 const published=(await api(b,'opc/state')).me;assert.equal(published.services.length,4);
 assert.equal(published.services[1].priceCents,155000);assert.ok(!JSON.stringify(published).includes('hourly'));
 await a.locator('.sidebar button').filter({hasText:'项目管理'}).first().click();
 await a.locator('.bw-send').filter({hasText:'委托伙伴'}).first().click();
 await a.locator('.op-search input').fill(bc);
 await a.locator('.op-member').filter({hasText:'北双'}).click();
 await a.locator('.qt-buyer .qt-show').click();
 await a.locator('.qt-buyer').getByText('组合金额 ¥17,600').waitFor();
 await a.getByRole('button',{name:'按此组合选择'}).click();
 assert.deepEqual(await a.locator('.op-qty input').evaluateAll(ns=>ns.map(n=>n.value)),['1','6','30','1']);
 await click(a,'填写委托');
 assert.equal(await a.locator('dialog input[type=number]').first().inputValue(),'17600');
 console.log('PASS builder, mobile, rate, buyer quantities & checkout');
 const {id:clientId}=await api(b,'crm',{action:'save_client',name:'气泡水品牌示例'});
 await api(b,'crm',{action:'save_opportunity',title:'AI 项目实例',clientId,categoryId:'ai_3d'});
 await b.locator('.sidebar button').filter({hasText:'商务与客户'}).first().click();
 await b.getByText('商机跟进',{exact:true}).first().click();
 await b.getByText('AI 项目实例',{exact:true}).first().click();
 await click(b,'报价版本');
 await click(b,'新建报价');
 await b.locator('.qt-crm .qt-show').click();
 await b.locator('.qt-presets').getByRole('button',{name:'TVC 创意比稿',exact:true}).click();
 await b.locator('.qt-presets').getByRole('button',{name:/深度/}).click();
 await b.locator('.qt-crm').getByText('试算合计 ¥20,000').waitFor();
 await snap(b,'guide-quote-pitch');
 await click(b,'加入报价明细');
 await b.locator('.qt-crm .qt-show').click();
 await b.locator('.qt-presets').getByRole('button',{name:'舞台视觉与播放',exact:true}).click();
 await b.getByLabel('节目数').fill('4');
 await click(b,'加入报价明细');
 await b.locator('dialog.acrm-dialog button[type=submit]').click();
 await b.locator('dialog.acrm-dialog').waitFor({state:'hidden'});
 const after=await api(b,'crm');assert.equal(after.quotes[0].amountCents,3640000,JSON.stringify(after.quotes[0]));
 console.log('PASS CRM draft estimate TVC & VJ amount',after.quotes[0].amountCents);
 await b.locator('.sidebar button').filter({hasText:'项目管理'}).first().click();
 await b.getByRole('button',{name:/新建项目/}).first().click();
 await b.getByRole('button',{name:'搜索项目类别'}).click();
 await b.getByRole('searchbox',{name:'搜索项目类别'}).fill('晚会');
 await b.locator('.ct-results button').filter({hasText:'晚会 / 年会 / 盛典'}).click();
 assert.equal(await b.locator('select[name=categoryId]').first().inputValue(),'gala');
 await b.setViewportSize({width:390,height:844});await b.waitForTimeout(250);
 assert.equal(await b.locator('.ct-field').last().evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
 assert.deepEqual(errors,[]);console.log('PASS global category UI');
}catch(e){for(const p of pages){await snap(p,'failure-'+p.port).catch(()=>{});console.log(p.port,(await p.locator('body').innerText().catch(()=>'')).slice(-180))}throw e
}finally{
 await browser.close();
 await Promise.all(processes.map(async child=>{if(child.exitCode!==null||child.signalCode!==null)return;const stopped=once(child,'exit');child.kill();await stopped}));
 server.closeAllConnections();server.close();hub.close();
 if(!shots&&path.dirname(here)===path.resolve(os.tmpdir())&&path.basename(here).startsWith('baice-quote-e2e-'))fs.rmSync(here,{recursive:true,force:true,maxRetries:6,retryDelay:250});
}

