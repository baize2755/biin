import { firstOwnerPage } from './first-owner-fixture.cjs';
import { openHub, hubServer } from '../network/hub.mjs';

import os from 'node:os';
import fs from 'node:fs';import path from 'node:path';import { fileURLToPath } from 'node:url';import { once } from 'node:events';import { spawn } from 'node:child_process';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {randomBytes} from 'node:crypto';
// Run after build:workspace, with Chrome and Playwright. All accounts and materials are synthetic.
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const here=fs.mkdtempSync(path.join(os.tmpdir(),'baice-partners-'));
const scratch=here;
const shots=process.env.PARTNERS_SHOTS==='1';
if(shots)console.log('测试截图和临时账套',here);
const require=createRequire(new URL('../package.json',import.meta.url));
const { chromium }=require('playwright');
const browser=process.env.BROWSER_EXECUTABLE?await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE,headless:true}):await chromium.launch({channel:'chrome',headless:true}).catch(()=>chromium.launch({channel:'msedge',headless:true})).catch(()=>chromium.launch({headless:true}));
const processes=[],pages=[],errors=[];
const hub=openHub(path.join(scratch,'hub'),{origin:'http://127.0.0.1:19653'});
const server=hubServer(hub);server.listen(19653,'127.0.0.1');await once(server,'listening');
async function api(page,route,body){
 const result=await page.request[body?'post':'get']('http://127.0.0.1:'+page.port+'/ledger/api/'+route,{headers:{Origin:'http://127.0.0.1:'+page.port},...(body?{data:body}:{})});
 const json=await result.json();if(!result.ok())throw Error('API '+route+' '+result.status()+' '+json.error);return json
}
async function setup(port,name){
 const child=spawn(process.execPath,['start.mjs','--no-open'],{windowsHide:true,cwd:root,env:{...process.env,BIIN_ENROLLMENT_ORIGIN:'http://127.0.0.1:19653',BAICE_PUBLIC_ORIGIN:'',BAICE_LEAD_ARK_KEY:'',BAICE_STATEMENT_ARK_KEY:'',LEDGER_PORT:String(port),LEDGER_DATA_DIR:path.join(scratch,String(port))}});
 processes.push(child);
 child.stdout.resume();
 child.stderr.on('data',d=>{const err=d.toString();if(!err.includes('ExperimentalWarning'))console.log(err.slice(0,500))});
 const link=await firstOwnerPage(port,path.join(scratch,String(port)),child);
 const p=await browser.newPage({viewport:{width:1320,height:1110}});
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
 const contact={id:'sample-contact-'+port,kind:'contact',name:port===19651?'云野品牌（示例）':'本地客户-'+port,role:'客户'};
 const item={id:'sample-project-'+port,kind:'project',name:port===19651?'云野春日品牌 TVC':'仅本地项目-'+port,categoryId:'tvc',code:'P001',status:'制作中',contactId:contact.id,rate:6,budget:65000,contract:90000};
 await api(p,'data',{revision:c.revision,ops:[contact,item].map(record=>({action:'save',record}))});
 await p.reload();
 return p
}
const button=(page,label)=>page.getByRole('button',{name:label,exact:true}).first();
const openProjects=async page=>{
 await page.locator('.sidebar button').filter({hasText:'项目管理'}).first().click();
 await page.locator('.project-grid').waitFor();
}
const csv=Buffer.from('项目,供应商,金额\n拍摄棚租赁,南岸摄影棚,3600\n场景美术,云端美术,1850.50\n合计,5450.50');
try{
 const [a,b]=await Promise.all([setup(19651,'柏策'),setup(19652,'北双')]);
 const [buyer,vendor]=await Promise.all([[a,'柏策'],[b,'北双']].map(([page,name])=>api(page,'opc/join',{name,invitation:hub.invite()})));
 const profile=await api(b,'opc/profile',{...vendor.me,services:[{id:'producer',name:'执行制片',group:'制片',unit:'天',priceCents:180000}]});
 const order=await api(a,'opc/order',{projectId:'sample-project-19651',title:'春日品牌片 · 制片统筹',scope:'统筹拍摄场地与现场美术。',requestId:crypto.randomUUID(),profileVersion:profile.me.version,to:profile.me.code,amountCents:360000,lines:[{id:'producer',qty:2}],projectView:{name:'云野春日品牌 TVC',timeline:null,brief:'拍摄两天，请提交制作成本预算。',allowCost:true},workStart:'2027-04-05',workEnd:'2027-04-06',due:'2027-04-08',payDue:'2027-04-20'});
 const job=order.orders[0];
 const accepted=await api(b,'opc/action',{id:job.id,action:'accept',requestId:crypto.randomUUID(),version:job.version});
 assert(accepted.orders[0].projectId,'ack card');
 await Promise.all([a.reload(),b.reload()]);await Promise.all([a,b].map(openProjects));
 const card=p=>p.locator('.project-card').filter({hasText:'云野春日品牌 TVC'}).first();
 await card(b).click();
 const pt=p=>p.locator('section.pp-panel');
 await button(b,'填报制作成本').click();
 await pt(b).locator('input[type=file]').setInputFiles({name:'春日制片报价.csv',mimeType:'text/csv',buffer:csv});
 await button(b,'本地提取').click();
 await pt(b).getByText(/2 条建议/).waitFor();
 await pt(b).locator('select').selectOption('extra');
 await pt(b).locator('input[type=checkbox]').check();
 await pt(b).locator('textarea').fill('含税，两天搭景费用与摄影棚租金。');
 if(shots){await pt(b).evaluate(e=>e.scrollIntoView({block:'start'}));await b.waitForTimeout(550);await b.screenshot({path:path.join(here,'supplier.png')})}
 await button(b,'提交制作成本报价').click();
 await pt(b).getByText(/制作成本 V1 · 待确认/).waitFor();
 console.log('supplier built card and recognized itemized sheet');
 await card(a).click();await pt(a).getByRole('button',{name:'刷新'}).click();
 const cost=button(a,'确认制作成本');
 await cost.waitFor();await cost.scrollIntoViewIfNeeded();
 if(shots){await pt(a).evaluate(e=>e.scrollIntoView({block:'start'}));await a.waitForTimeout(430);await a.screenshot({path:path.join(here,'review.png')})}
 const download=a.waitForEvent('download');await pt(a).getByRole('button',{name:/下载原件/}).click();
 const received=await download;
 assert.deepEqual(fs.readFileSync(await received.path()),csv);
 await cost.click();
 await pt(a).getByText(/^¥74,050\.50?$/).first().waitFor();
 assert.equal((await api(a,'opc/partners')).budgets['sample-project-19651'].extras,545050);
 await a.setViewportSize({width:375,height:812});
 await a.waitForTimeout(300);
 assert(await pt(a).evaluate(n=>n.scrollWidth<=n.clientWidth+2),'mobile panel scroll');
 assert.deepEqual(errors,[]);
 console.log('PASS partner card, protected quote upload, buyer download & budget, 375px layout');
}catch(e){
 for(const p of pages){if(shots)await p.screenshot({path:path.join(here,'failed-'+p.port+'.png')}).catch(()=>{});console.log(p.port,(await p.locator('body').innerText().catch(()=>'' )).slice(-750))}
 console.log(String(e).replace(/#(setup|join)=[^\s]+/g,'***').slice(0,700));process.exitCode=1
}finally{
 await browser.close();
 await Promise.all(processes.map(async child=>{if(child.exitCode!==null||child.signalCode!==null)return;const stopped=once(child,'exit');child.kill();await stopped}));
 server.closeAllConnections();server.close();hub.close();
 if(!shots&&path.dirname(here)===path.resolve(os.tmpdir())&&path.basename(here).startsWith('baice-partners-'))fs.rmSync(here,{recursive:true,force:true,maxRetries:6,retryDelay:250});
}

