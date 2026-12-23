// Run after npm run build:workspace. TLS, login, worker and downloads are real and
// loopback-only. The Linux migration exercise connects two in-memory streams
// and deliberately aborts at the stop boundary. No SSH, systemd or DNS changes.
// Set BIIN_TEST_LARGE_BACKUP=1 to include 512 MiB of synthetic media. Allow
// several GiB of free space for the encrypted archive, download and restore.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {PassThrough} from 'node:stream';
import {setTimeout as delay} from 'node:timers/promises';
import {test} from 'node:test';
import {chromium} from 'playwright';
import {restore} from '../lib/safecopy.mjs';
import {requestTransfer} from '../cloud/maintenance.mjs';
import {channel,sendWorkspace,receive} from '../tools/transfer.mjs';
import {firstOwnerFixture,firstOwnerForm} from './first-owner-https-fixture.mjs';

const button=(root,name)=>root.getByRole('button',{name,exact:true});
const field=(root,name)=>root.getByLabel(name,{exact:true});
const endpoint='/ledger/api/maintenance';
const mediaSize=process.env.BIIN_TEST_LARGE_BACKUP==='1'?512*1024*1024:0;

test('Chromium · 主账号后台备份、刷新下载与还原，Linux 配对预传及停写前确认', {timeout:mediaSize?240000:90000},async t=>{
 const app=await firstOwnerFixture(t);
 if(!app)return;
 const executablePath=process.env.BROWSER_EXECUTABLE||(fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined);
 const browser=await chromium.launch({headless:true,executablePath,args:['--ignore-certificate-errors-spki-list='+app.spki]});
 t.after(()=>browser.close());
 const page=await browser.newPage();
 page.setDefaultTimeout(mediaSize?120000:15000);
 const password=randomBytes(24).toString('hex');
 const errors=[],actions=[];
 let leaked=false;
 page.on('pageerror',()=>errors.push('pageerror'));
 page.on('request',req=>{
  if(req.url().includes(password))leaked=true;
  if(req.url()===app.origin+endpoint&&req.method()==='POST')actions.push(req.postDataJSON().action);
 });
 try{await page.goto(app.origin+'/ledger/access/#setup='+await app.issue())}catch{throw Error('无法打开隔离开通页')}
 for(const [name,value] of Object.entries({...firstOwnerForm,confirmPassword:firstOwnerForm.password})){
  await page.locator('input[name="'+name+'"]').fill(value);
 }
 await button(page,'创建工作台').click();
 const desk=page.getByRole('region',{name:'工作台与备份'});
 async function settings(){
  await button(page,'公司与设置').click();
  await desk.waitFor();
 }
 async function shot(name){
  if(process.env.BIIN_TEST_SCREENSHOTS){
   await desk.screenshot({path:path.join(process.env.BIIN_TEST_SCREENSHOTS,'biin027-'+name+'.png')});
  }
 }
 async function credentials(current=firstOwnerForm.password,repeat=password){
  await field(desk,'当前工作台登录密码').fill(current);
  await field(desk,'设置备份密码').fill(password);
  await field(desk,'再次输入备份密码').fill(repeat);
  await button(desk,'开始后台备份').click();
 }
 await settings();
 await button(desk,'导出完整备份').click();
 await shot('form');
 await credentials(firstOwnerForm.password,password+'x');
 await desk.getByText(/两次输入的备份密码不一致/).waitFor();
 assert.equal(actions.length,0);
 await credentials('QA-Synthetic-Wrong-Password');
 await desk.getByText(/密码不正确/).waitFor();
 assert.equal(await field(desk,'设置备份密码').inputValue(),'');
 // The fixture invokes cloud/server.mjs directly. Omit the startup secret once
 // to exercise a real worker failure, then mirror start.mjs for a valid backup.
 await credentials();
 await button(desk,'重试备份').waitFor();
 assert.equal(await desk.getByRole('link').count(),0);
 assert.doesNotMatch(await desk.innerText(),/bridge\.secret|\.sqlite3/);
 fs.writeFileSync(path.join(app.dataRoot,'bridge.secret'),app.bearer.Authorization.slice(7),{mode:0o600,flag:'wx'});
 const example='synthetic-customer-brief.txt';
 fs.writeFileSync(path.join(app.dataRoot,example),'虚构验收资料',{mode:0o600,flag:'wx'});
 const media=path.join('drive','synthetic-media.bin');
 if(mediaSize){
  fs.mkdirSync(path.join(app.dataRoot,'drive'),{recursive:true,mode:0o700});
  fs.writeFileSync(path.join(app.dataRoot,media),'Synthetic media',{mode:0o600,flag:'wx'});
  fs.truncateSync(path.join(app.dataRoot,media),mediaSize);
 }
 const started=Date.now();
 await button(desk,'重试备份').click();
 await credentials();
 await desk.getByRole('progressbar').waitFor();
 assert.equal(await desk.locator('input[type=password]').count(),0);
 if(mediaSize){
  // On fast machines packaging may end before a speed estimate is available.
  await desk.getByText(/预计还需|校验通过/).first().waitFor();
  if(await desk.getByRole('progressbar').count())await shot('large-progress');
 }else await shot('progress');
 await page.reload();
 await settings();
 const download=desk.getByRole('link',{name:'下载到本机',exact:true});
 await download.waitFor();
 assert.equal(await desk.getByRole('progressbar').count(),0);
 assert.match(await download.getAttribute('href'),/^\/ledger\/api\/maintenance\/download\/[a-f0-9-]{36}$/);
 if(mediaSize)t.diagnostic('隔离回环环境，点击重试至可下载 '+(Date.now()-started)+' ms');
 await shot(mediaSize?'large-ready':'ready');
 const [transfer]=await Promise.all([page.waitForEvent('download'),download.click()]);
 assert.match(transfer.suggestedFilename(),/^BIIN-.*\.baice$/);
 const base=path.dirname(app.dataRoot);
 const archive=path.join(base,'qa.baice'),destination=path.join(base,'new-opc');
 await transfer.saveAs(archive);
 if(mediaSize)t.diagnostic('重试至完成本机下载 '+(Date.now()-started)+' ms');
 restore({archive,destination,password});
 if(mediaSize){
  assert.equal(fs.statSync(path.join(destination,media)).size,mediaSize);
  t.diagnostic('重试至完成新目录恢复 '+(Date.now()-started)+' ms');
 }
 assert.equal(fs.readFileSync(path.join(destination,example),'utf8'),'虚构验收资料');
 const db=new DatabaseSync(path.join(destination,'data','filmledger.sqlite3'),{readOnly:true});
 try{
  assert.equal(db.prepare('SELECT username FROM agency_accounts WHERE username=?').get(firstOwnerForm.username).username,firstOwnerForm.username);
  assert.equal(db.prepare('SELECT count(*) AS n FROM agency_account_sessions').get().n,0);
 }finally{db.close()}
 await button(desk,'重新备份').click();
 await button(desk,'取消').click();
 await download.waitFor();
 assert.deepEqual(actions,['backup','backup','backup']);
 assert.ok(!leaked&&!app.logs().includes(password));
 assert.ok(!(await page.evaluate(()=>JSON.stringify([{...localStorage},{...sessionStorage}]))).includes(password));
 if(process.platform==='linux'){
  assert.equal(await desk.locator('details[open]').count(),0);
  await desk.getByText('高级维护',{exact:true}).click();
  await button(desk,'搬到空白服务器').waitFor();
  assert.equal(await desk.getByRole('button',{name:/复制给/}).count(),0);
  for(const name of ['导入片场账本','旧站打包'])assert.ok(await button(desk,name).isVisible());
  assert.equal(await button(desk,'开始迁移').count(),0);
  await shot('unpaired');
  await exerciseMigration({page,desk,app,settings,shot});
  assert.deepEqual(actions.slice(3),['prepare','switch']);
 }
 assert.deepEqual(errors,[]);
});

async function exerciseMigration({page,desk,app,settings,shot}){
 const target='qa.example.test',origin=app.origin,build=randomBytes(32).toString('hex');
 const root=app.dataRoot,destination=path.join(path.dirname(root),'transfer-target');
 fs.mkdirSync(path.join(root,'drive'),{recursive:true,mode:0o700});
 fs.writeFileSync(path.join(root,'drive','synthetic-transfer.bin'),Buffer.alloc(1024*1024,7),{flag:'wx',mode:0o600});
 const outgoing=new PassThrough(),incoming=new PassThrough();
 const destinationWire=channel(outgoing,incoming);
 const sourceWire=channel(incoming,outgoing);
 const held=Promise.withResolvers();
 let sent=0,freezeCalls=0,activated=false;
 // Simulate a slow connection until the browser displays actual measured progress.
 const wire={...sourceWire,async write(bytes){
  if(!sent)await delay(600);
  if(sent>=(mediaSize+1024*1024)/4)await held.promise;
  sent+=bytes.length;
  await sourceWire.write(bytes);
 }};
 const boundary=Error('Expected test abort before any service stop');
 const peer=receive({wire:destinationWire,root:destination,origin,build,activate:async()=>{activated=true}}).catch(e=>e);
 const sender=sendWorkspace({wire,root,origin,build,target,waitMs:30000,
  freeze:async()=>{freezeCalls++;throw boundary},
  resume:async()=>assert.fail('Source was never stopped')
 }).catch(e=>e).finally(()=>outgoing.end());
 try{
  for(let i=0;i<100;i++){
   if((await requestTransfer(root,{action:'status'})).status==='idle')break;
   await delay(20);
  }
  assert.equal((await requestTransfer(root,{action:'status'})).status,'idle');
  await page.reload();
  await settings();
  await desk.getByText('高级维护',{exact:true}).click();
  const start=button(desk,'开始迁移'),confirm=button(desk,'确认暂停并切换');
  await field(desk,'输入目标主机名').fill('other.example.test');
  assert.ok(await start.isDisabled());
  await field(desk,'输入目标主机名').fill(target);
  await field(desk,'当前工作台登录密码').fill(firstOwnerForm.password);
  await start.click();
  await desk.getByRole('progressbar').waitFor();
  await desk.getByText(/预计还需/).waitFor();
  assert.equal(freezeCalls,0);
  await shot('copying');
  held.resolve();
  await confirm.waitFor();
  assert.ok(await confirm.isDisabled());
  assert.equal((await requestTransfer(root,{action:'status'})).status,'prepared');
  assert.equal(freezeCalls,0);
  await page.setViewportSize({width:360,height:800});
  await field(desk,'再次输入目标主机名').fill(target);
  await shot('switch');
  assert.ok(await desk.evaluate(element=>element.scrollWidth<=element.clientWidth));
  await confirm.click();
  await desk.getByText(/连接可能中断/).waitFor();
  assert.equal(await sender,boundary);
  assert.equal(freezeCalls,1);
  assert.ok((await peer) instanceof Error);
  assert.ok(!activated&&!fs.existsSync(destination));
  assert.equal((await app.public('/ledger/health')).status,200);
 }finally{
  held.resolve();
  outgoing.destroy();
  incoming.destroy();
 }
}
