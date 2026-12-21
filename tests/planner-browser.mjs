import { firstOwnerPage } from './first-owner-fixture.cjs';
import {createAssistantTasks} from '../cloud/assistant-tasks.mjs';
import { openHub, hubServer } from '../network/hub.mjs';

import os from 'node:os';
import fs from 'node:fs';import path from 'node:path';import { fileURLToPath } from 'node:url';import { once } from 'node:events';import { spawn } from 'node:child_process';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {randomBytes} from 'node:crypto';
// Run from a built source checkout with node tests/planner-browser.mjs.
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const here=fs.mkdtempSync(path.join(os.tmpdir(),'baice-planner-'));
const scratch=here;
const shots=process.env.PLANNER_SCREENSHOTS==='1';
if(shots)console.log('测试截图和临时账套',here);
const require=createRequire(new URL('../package.json',import.meta.url));
const { chromium }=require('playwright');
const browser=process.env.BROWSER_EXECUTABLE?await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE,headless:true}):await chromium.launch({channel:'chrome',headless:true}).catch(()=>chromium.launch({channel:'msedge',headless:true})).catch(()=>chromium.launch({headless:true}));
const processes=[],pages=[],errors=[];
const hub=openHub(path.join(scratch,'hub'),{origin:'http://127.0.0.1:18670'});
const server=hubServer(hub);server.listen(18670,'127.0.0.1');await once(server,'listening');
async function api(page,route,body){
 const result=await page.request[body?'post':'get']('http://127.0.0.1:'+page.port+'/ledger/api/'+route,{headers:{Origin:'http://127.0.0.1:'+page.port},...(body?{data:body}:{})});
 const json=await result.json();if(!result.ok())throw Error('API '+route+' '+result.status()+' '+json.error);return json
}
async function setup(port,name){
 const child=spawn(process.execPath,['start.mjs','--no-open'],{windowsHide:true,cwd:root,env:{...process.env,ARK_API_KEY:'',BAICE_ARK_KEY:'',BAICE_ARK_MODEL:'',BAICE_PUBLIC_ORIGIN:'',LEDGER_PORT:String(port),LEDGER_DATA_DIR:path.join(scratch,String(port))}});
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
 const state=await api(p,'opc/join',{name,city:'杭州',invitation:hub.invite({admin:false})});
 return {p,state}
}
const svc=(id,name,priceCents)=>({id,name,group:'拍摄',unit:'天',priceCents,scope:id==='editor'?'交付 30 秒主片和竖版预览。':'确认后交付现场素材及清单。'});
const snap=async(p,name)=>shots&&p.screenshot({path:path.join(here,name+'.png'),animations:'disabled'});
const click=(p,s)=>p.getByRole('button',{name:s,exact:true}).first().click();
try{
 const [{p:a},{p:b,state:bs},{p:c,state:cs}]=await Promise.all([setup(18671,'柏策'),setup(18672,'北双'),setup(18673,'春野视觉')]);
 await api(b,'opc/profile',{...bs.me,available:true,services:[svc('camera','广告摄影师',130000),svc('dop','摄影指导',300000)]});
 await api(c,'opc/profile',{...cs.me,available:true,services:[svc('editor','剪辑师',175000)]});
 const origin='http://127.0.0.1:18671';
 const seed=async(name,body)=>{const r=await a.request.post(origin+'/ledger/api/drive/upload?'+new URLSearchParams({name}),{headers:{Origin:origin,'Content-Type':'application/octet-stream'},data:Buffer.from(body)});assert.equal(r.status(),200);return await r.json()};
 const cut=await seed('剪辑说明.txt','cut-only'),music=await seed('配乐要求.txt','music-only');
 await a.reload();
 await a.locator('.sidebar button').filter({hasText:'协作网络'}).first().click();
 await a.locator('.op-planner').first().click();
 const w=a.locator('dialog.gv');
 await w.getByPlaceholder(/例如 夏日/).fill('青柠气泡水品牌片');
 await w.getByLabel('项目类别',{exact:true}).selectOption('tvc');
 await w.getByLabel(/本批可用预算/).fill('8000');
 await w.getByLabel(/需求与交付目标/).fill('新品上市 TVC，拍摄 1 天，剪辑 30 秒主片。');
 await w.locator('button.gv-member').filter({hasText:'北双'}).click();
 await w.locator('button.gv-member').filter({hasText:'春野视觉'}).click();
 await snap(a,'planner-choice');
 await click(w,'生成协作方案');await w.locator('.gv-totals').waitFor();
 assert.equal(await w.locator('.gv-order').count(),2);
 await w.locator('.gv-order select').first().selectOption('camera');
 await w.locator('.gv-order').first().getByLabel(/工作说明/).fill('按分镜拍摄两版产品特写，收工交付素材与镜头清单。');
 await w.locator('.gv-order').first().getByLabel(/提交供应商/).check();
 const common=w.locator('.gv-f-common'),camera=w.locator('.gv-order').filter({hasText:'北双'}).locator('.gv-f-single'),edit=w.locator('.gv-order').filter({hasText:'春野视觉'}).locator('.gv-f-single');
 const file=(name,text)=>({name,mimeType:'text/plain',buffer:Buffer.from(text)});
 await common.locator('input[type=file]').setInputFiles([file('分镜参考.txt','both'),file('预算与合同.txt','private')]);
 await common.getByText(/已存入云盘仅内部区/).waitFor();
 assert.equal(await common.locator('li').count(),1);
 await camera.locator('input[type=file]').setInputFiles([file('拍摄清单.txt','camera-only'),file('待移除.txt','not sent')]);
 await click(camera,'移除附件 待移除.txt');
 assert.equal(await camera.locator('li').count(),2);
 await click(edit,'从云盘选');
 const picker=a.locator('dialog.drv-dialog');
 await picker.getByText(cut.name,{exact:true}).click();await picker.getByText(music.name,{exact:true}).click();
 assert.equal(await picker.getByText('预算与合同.txt').count(),0);
 await click(picker,'选用 2 份文件');await picker.waitFor({state:'hidden'});
 assert.equal(await edit.locator('li').count(),3);
 assert.equal((await api(a,'drive/state')).shares.length,0);
 await camera.scrollIntoViewIfNeeded();await snap(a,'planner-files');
 await w.locator('.gv-body').evaluate(el=>el.scrollTop=0);await snap(a,'planner-board');
 await a.setViewportSize({width:390,height:844});
 await a.waitForTimeout(250);await snap(a,'planner-mobile');
 assert(await w.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.querySelector('.gv-body').scrollWidth<=el.querySelector('.gv-body').clientWidth+2));
 await a.setViewportSize({width:1380,height:940});
 await click(w,'核对委托');
 assert.equal((await api(a,'opc/state')).orders.length,0);
 assert(!(await api(a,'data')).records.some(r=>r.name==='青柠气泡水品牌片'));
 assert.equal((await api(a,'drive/state')).shares.length,0);
 assert.equal(await camera.locator('li').count(),2);assert.equal(await edit.locator('li').count(),3);
 assert.equal(await camera.getByText(cut.name).count(),0);
 await snap(a,'planner-review');
 await w.getByLabel(/已核对接收方/).check();
 // The first response is lost after the original order has been committed.
 let lost=false;
 await a.route('**/api/opc/order',async route=>{
  if(lost)return route.continue();
  lost=true;const first=await route.fetch();assert.equal(first.status(),200);
  const again=await route.fetch();assert.equal(again.status(),200);
  assert.equal((await api(a,'drive/state')).shares.length,2);
  await route.abort('connectionfailed');
 });
 await click(w,'确认建项目并发送 2 单');
 await w.getByText('部分委托未取得回执').waitFor();
 await click(w,'只重试未完成的委托');await w.getByText('全部委托已发出').waitFor();
 const orders=(await api(a,'opc/state')).orders;
 assert.equal(orders.length,2);assert.equal(orders.reduce((n,o)=>n+o.amountCents,0),305000);
 const project=(await api(a,'data')).records.filter(r=>r.kind==='project'&&r.name==='青柠气泡水品牌片');
 assert.equal(project.length,1);assert.equal(project[0].budget,0);assert(orders.every(o=>o.projectId===project[0].id));
 const order=(await api(b,'opc/state')).orders[0];
 assert.equal(order.projectView.allowCost,true);assert.notEqual(order.projectView.name,project[0].name);
 const other=(await api(c,'opc/state')).orders[0];
 assert(!other.projectView.allowCost);
 for(const [owner,view,expected] of [[b,order.projectView,['both','camera-only']],[c,other.projectView,['both','cut-only','music-only']]]){
  assert.equal(view.files.length,expected.length);
  const actual=[];
  for(const f of view.files){
   assert.deepEqual(Object.keys(f).sort(),['expiresAt','name','url']);
   const r=await owner.request.get(f.url);assert.equal(r.status(),200);
   actual.push((await r.body()).toString());
  }
  assert.deepEqual(actual.sort(),expected.slice().sort());
 }
 const before=await api(a,'drive/state');
 assert.equal(before.shares.length,5);
 assert.notEqual(order.projectView.files[0].url,other.projectView.files[0].url);
 const both=before.files.find(f=>f.name==='分镜参考.txt');
 await api(a,'drive/revoke',{id:before.shares.find(s=>s.fileId===both.id&&s.recipient===bs.me.code).id});
 assert.equal((await b.request.get(order.projectView.files[0].url)).status(),404);
 assert.equal((await c.request.get(other.projectView.files[0].url)).status(),200);
 console.log('PASS independent links, raw recipient downloads, removed and private files excluded, revoke-by-recipient, duplicate order replay');
 await click(w,'完成');await w.waitFor({state:'hidden'});
 const pid=project[0].id;
 const up=await a.request.post(origin+'/ledger/api/drive/upload?'+new URLSearchParams({projectId:pid,material:'1',stage:'需求',name:'气泡水材料（虚构）.txt'}),{headers:{Origin:origin,'Content-Type':'application/octet-stream'},data:Buffer.from('样片交付两版，突出冷藏的清凉感。')});
 assert.equal(up.status(),200);
 const f=await api(a,'drive/project?projectId='+pid);
 assert.equal(f.files.length,5);assert(f.files.every(file=>!file.ai));const ref=f.files.find(file=>file.name.includes('材料（虚构）'));
 await api(a,'drive/materials',{projectId:pid,action:'ai',ai:true,revision:f.revision,ids:[ref.id]});
 await a.evaluate(pid=>window.dispatchEvent(new CustomEvent('open-project-planner',{detail:{projectId:pid}})),pid);
 await w.locator('button.gv-member').filter({hasText:'北双'}).click();
 await w.getByLabel(/气泡水材料/).check();
 await click(w,'生成协作方案');await w.locator('.gv-totals').waitFor();
 assert.equal(await camera.locator('li').count(),0);
 await camera.locator('input[type=file]').setInputFiles([file('补拍说明.txt','reshoot-only')]);
 await camera.getByText('补拍说明.txt',{exact:true}).waitFor();
 await click(w,'核对委托');await w.getByLabel(/已核对接收方/).check();
 const removed=(await api(a,'drive/state')).files.find(f=>f.name==='补拍说明.txt');
 await api(a,'drive/private',{id:removed.id});
 await click(w,'确认发送 1 单');await w.getByText(/已更改、仅内部/).waitFor();
 assert.equal((await api(a,'opc/state')).orders.length,2);
 assert.equal((await api(a,'drive/state')).shares.length,5);
 await click(w,'继续调整');
 await click(camera,'移除附件 补拍说明.txt');
 await camera.locator('input[type=file]').setInputFiles([file('补拍定稿.txt','reshoot-only')]);
 await camera.getByText('补拍定稿.txt',{exact:true}).waitFor();
 await click(w,'核对委托');await w.getByLabel(/已核对接收方/).check();await click(w,'确认发送 1 单');
 await w.getByText('全部委托已发出').waitFor();
 const final=(await api(b,'opc/state')).orders.find(x=>x.id!==order.id);
 assert.deepEqual(final.projectView.files.map(f=>f.name),['补拍定稿.txt']);
 assert.equal((await api(a,'drive/state')).shares.length,6);
 assert.equal((await api(a,'opc/state')).orders.find(o=>o.id===final.id).projectId,pid);
 console.log('PASS existing project, stale file blocked, AI material not automatically attached');
 await click(w,'完成');await w.waitFor({state:'hidden'});
 // Exercise the same queue, intentionally replacing only the model response and
 // the encrypted disk boundary in this throwaway test ledger.
 await a.route('**/api/assistant/status',route=>route.fulfill({json:{configured:true,available:true}}));
 let aiCalls=0,autoBody,nextFailure=false;
 const gates=[];
 const actor={id:'synthetic',source:'local',username:'admin',roles:['admin']};
 const queue=createAssistantTasks({root:here,safe:{encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()},run:async(kind,input,who,signal)=>{
  assert.equal(kind,'planner');aiCalls++;autoBody=input;
  const fail=nextFailure;nextFailure=false;
  const data=await api(a,'project-planner',{...input,allowAI:false});
  if(!fail)await new Promise(done=>{gates.push(done);signal.addEventListener('abort',done,{once:true})});
  return fail?{...data,aiError:'模拟错误 429，请稍后重试。'}:{...data,source:'豆包',summary:input.brief}
 }});
 const tasks=()=>queue.handle(actor,{action:'list'}).tasks;
 const get=id=>queue.handle(actor,{action:'detail',id});
 await a.route('**/api/assistant/tasks*',async route=>{
  const req=route.request(),id=new URL(req.url()).searchParams.get('id');
  const payload=req.method()==='POST'?req.postDataJSON():id?{id,action:'detail'}:{action:'list'};
  try{await route.fulfill({json:queue.handle(actor,payload)})}
  catch(e){await route.fulfill({status:e.status||400,json:{error:e.message}})}
 });
 const queueView=a.locator('dialog.at-dialog');
 const onTask=async(taskId,shown=false)=>{
  if(!shown)await click(a,'AI 任务');
  await queueView.waitFor();
  await click(queueView,'刷新任务');
  const pos=tasks().findIndex(t=>t.id===taskId);
  await queueView.locator('article[data-state='+get(taskId).status+']').first().waitFor({state:'visible'});
  assert(pos>=0);
  if(!shown&&get(taskId).status==='running')await snap(a,'planner-task-detail');
  await queueView.locator('article').nth(pos).locator('button.at-view').click();
  await queueView.waitFor({state:'hidden'});
 };
 const openProject=async()=>a.evaluate(pid=>window.dispatchEvent(new CustomEvent('open-project-planner',{detail:{projectId:pid}})),pid);
 const wait=async(test)=>{for(let i=0;i<100;i++){if(test())return;await a.waitForTimeout(80)}throw Error('等待测试任务超时')};
 await openProject();
 await w.getByText('豆包自动规划').waitFor();
 await w.locator('button.gv-member').filter({hasText:'北双'}).click();
 const brief=w.getByLabel(/需求与交付目标/);
 await brief.fill('主机');
 await brief.fill('摄影师拍摄 1 天');
 await w.getByLabel(/气泡水材料/).check();
 await wait(()=>gates.length===1);assert.equal(aiCalls,1);
 assert.equal(autoBody.allowAI,true);assert.deepEqual(autoBody.files,[ref.id]);
 await w.getByText('在后台继续').waitFor();
 await snap(a,'planner-waiting');
 await a.setViewportSize({width:390,height:844});
 assert(await w.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.querySelector('.gv-body').scrollWidth<=el.querySelector('.gv-body').clientWidth+2));
 await a.setViewportSize({width:1380,height:940});
 assert(await brief.isEditable());
 await brief.fill('摄影师拍摄 2 天，新需求');
 gates[0]();
 await wait(()=>gates.length===2);
 assert.equal(await brief.inputValue(),'摄影师拍摄 2 天，新需求');
 assert.equal(tasks().length,1);
 const taskId=tasks()[0].id;
 await click(w,'在后台继续');await w.waitFor({state:'hidden'});
 await a.locator('.sidebar button').filter({hasText:'项目管理'}).first().click();
 assert.equal(get(taskId).status,'running');
 await onTask(taskId);await w.getByText('在后台继续').waitFor();
 assert.equal(await brief.inputValue(),'摄影师拍摄 2 天，新需求');
 assert(await w.getByLabel(/气泡水材料/).isChecked());
 assert(await w.locator('button.gv-member[aria-pressed="true"]').filter({hasText:'北双'}).count()===1);
 gates[1]();
 await w.locator('.gv-auto').getByText(/豆包/).waitFor();assert.equal(aiCalls,2);
 await snap(a,'planner-auto');
 await click(w,'调整方案');
 const scope=w.locator('.gv-order').first().getByLabel(/工作说明/);
 await scope.fill('人工修改保留');
 await click(w,'重新选择');await click(w,'继续调整');
 assert.equal(await scope.inputValue(),'人工修改保留');assert.equal(aiCalls,2);
 await click(w,'关闭项目总览');await w.waitFor({state:'hidden'});
 await a.reload();await a.locator('.sidebar button').filter({hasText:'项目管理'}).first().waitFor();
 await onTask(taskId);await scope.waitFor();assert.equal(await scope.inputValue(),'人工修改保留');assert.equal(aiCalls,2);
 assert.equal((await api(a,'opc/state')).orders.length,3);
 assert.equal((await api(a,'drive/state')).shares.length,6);
 await click(w,'核对委托');await w.getByLabel(/已核对接收方/).check();await click(w,'确认发送 1 单');
 await w.getByText('全部委托已发出').waitFor();
 assert.equal(tasks().length,0);
 await click(w,'完成');await w.waitFor({state:'hidden'});
 console.log('PASS non-blocking planner, refreshed input, reopening while running, restored edits after reload, cleared task after send');
 nextFailure=true;await openProject();await w.getByText('豆包自动规划').waitFor();
 await w.locator('button.gv-member').filter({hasText:'北双'}).click();
 await brief.fill('摄影师拍摄 1 天，补拍');
 await click(w,'生成协作方案');
 await w.locator('.gv-job-error').filter({hasText:/模拟错误 429/}).waitFor();
 await snap(a,'planner-error');
 await click(w,'使用本地方案');await w.locator('.gv-totals').getByText(/本地规则/).waitFor();
 assert.equal(aiCalls,3);
 await click(w,'关闭项目总览');await w.waitFor({state:'hidden'});
 nextFailure=true;await openProject();await w.getByText('豆包自动规划').waitFor();
 await w.locator('button.gv-member').filter({hasText:'北双'}).click();
 await brief.fill('摄影师拍摄 1 天，独立重试');
 await click(w,'生成协作方案');
 await w.getByRole('button',{name:'重试豆包'}).waitFor();
 await click(w,'关闭项目总览');await w.waitFor({state:'hidden'});
 const failed=tasks().find(t=>get(t.id).input.brief.includes('独立重试'));
 await onTask(failed.id);
 await click(w,'重试豆包');await wait(()=>gates.length===3);
 await click(w,'查看任务');await w.waitFor({state:'hidden'});await queueView.waitFor();gates[2]();
 await wait(()=>tasks().some(t=>t.status==='done'));
 const readyJob=tasks().find(t=>t.status==='done');
 await onTask(readyJob.id,true);await w.locator('.gv-totals').getByText(/豆包/).waitFor();
 assert.equal(aiCalls,5);
 assert.equal((await api(a,'opc/state')).orders.length,4);
 await click(w,'关闭项目总览');await w.waitFor({state:'hidden'});
 await openProject();await w.getByText('豆包自动规划').waitFor();
 await w.locator('button.gv-member').filter({hasText:'北双'}).click();
 await brief.fill('快速关窗前最后修改');
 await click(w,'关闭项目总览');await w.waitFor({state:'hidden'});
 await wait(()=>gates.length===4);assert.equal(autoBody.brief,'快速关窗前最后修改');
 gates[3]();await wait(()=>tasks().some(t=>get(t.id).input.brief==='快速关窗前最后修改'&&t.status==='done'));
 assert.equal(aiCalls,6);
 console.log('PASS quick close before debounce kept the final edits and enqueued once');
 queue.shutdown();
 console.log('PASS failed queue task identifies cause, explicit local choice, retry, direct reopen of completed plan without new model request');

 assert.equal(errors.length,0);
 console.log('PASS draft, selection + permissions, mobile width, create and batch, interrupted response + idempotent retry');
}catch(e){
 for(const p of pages.slice(0,1)){await snap(p,'failure').catch(()=>{});console.log(p.port,(await p.locator('body').innerText().catch(()=>'' )).replace(/#(setup|join)=[^\s]+/g,'***').slice(-460))}
 console.log(String(e.stack||e).replace(/#(setup|join)=[^\s]+/g,'***').slice(0,410));process.exitCode=1
}finally{
 await browser.close();
 await Promise.all(processes.map(async child=>{if(child.exitCode!==null||child.signalCode!==null)return;const stopped=once(child,'exit');child.kill();await stopped}));
 server.closeAllConnections();server.close();hub.close();
}
