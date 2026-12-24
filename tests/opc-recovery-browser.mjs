// Local disposable workspace & hub. Only the connection between them is interrupted.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {once} from 'node:events';
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {openHub,hubServer} from '../network/hub.mjs';
import {firstOwnerFixture,firstOwnerForm} from './first-owner-https-fixture.mjs';
import {guideDetail} from './guide-capture-details.mjs';

test('管理员在协作工作台遇到断网和远端解除后可以恢复原号或本地断开',{timeout:80000},async t=>{
 const app=await firstOwnerFixture(t);
 if(!app)return;
 const dir=mkdtempSync(join(tmpdir(),'biin-recover-'));
 let offline=false;
 const server=hubServer({process(op,msg,req){
  if(offline){req.socket.destroy();throw Error('模拟不可达')}
  return hub.process(op,msg,req);
 }}).listen(0,'127.0.0.1');
 await once(server,'listening');
 const hub=openHub(dir,{origin:'http://127.0.0.1:'+server.address().port});
 t.after(async()=>{
  server.closeAllConnections();
  await new Promise(done=>server.close(done));
  hub.close();rmSync(dir,{recursive:true,force:true});
 });
 const executablePath=process.env.BROWSER_EXECUTABLE||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined);
 const browser=await chromium.launch({headless:true,executablePath,args:['--ignore-certificate-errors-spki-list='+app.spki]});
 t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1230,height:850},deviceScaleFactor:1,locale:'zh-CN'});
 page.setDefaultTimeout(7000);
 const errors=[];
 page.on('pageerror',err=>errors.push(err.message));
 await page.route('**/*',r=>new URL(r.request().url()).origin===app.origin?r.continue():r.abort());
 try{await page.goto(app.origin+'/ledger/access/#setup='+await app.issue())}catch{throw Error('初始化失败')}
 for(const [field,value] of Object.entries({...firstOwnerForm,confirmPassword:firstOwnerForm.password})){
  await page.locator('input[name="'+field+'"]').fill(value);
 }
 const btn=(name,scope=page)=>scope.getByRole('button',{name,exact:true}).first();
 await btn('创建工作台').click();
 await page.locator('.bw-home').waitFor();
 const opc=(path,body)=>page.evaluate(([p,b])=>window.filmledger.opc(p,b),[path,body]);
 const {me:{code}}=await opc('/join',{name:'样片工作室',invitation:hub.invite({reserve:'123456'})});
 const desk=page.locator('.op-net');
 const base='/ledger/api/opc/';
 const headers={Cookie:(await page.context().cookies(app.origin+base)).map(c=>c.name+'='+c.value).join('; ')};
 assert.equal((await app.public(base+'connection')).status,401);
 const rev=(await opc('/connection')).revision;
 for(const op of ['restore','replace','forget']){
  const blocked=await app.public(base+op,{method:'POST',headers:{...headers,Origin:'https://other.invalid'},body:{confirm:true,revision:rev}});
  assert.equal(blocked.status,403);
 }
 offline=true;
 await btn('协作网络',page.locator('.sidebar')).click();
 const panel=desk.locator('.op-recovery'),dialog=desk.locator('dialog');
 const shot=async name=>{
  if(process.env.BIIN_RECOVERY_SHOTS)await page.screenshot({path:join(process.env.BIIN_RECOVERY_SHOTS,name+'.png'),animations:'disabled'});
 };
 await panel.waitFor();
 assert.match(await panel.innerText(),/123456/);
 await shot('offline');
 await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{window.copied=value}}}));
 await btn('复制连接诊断').click();
 const lines=(await page.evaluate(()=>window.copied)).split('\n');
 assert.equal(lines.length,4);
 assert.equal(lines[0],'柏应工作台 · 协作网络');
 assert.equal(new Date(lines[1]).toISOString(),lines[1]);
 assert.equal(lines[2],hub.origin+'/v1/state');
 assert.equal(lines[3],'OPC-OFFLINE');
 for(const width of [320,390,768,1230]){
  await page.setViewportSize({width,height:850});
  await page.evaluate(()=>document.fonts.ready);
  assert.ok(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+1),String(width));
  if(width===390)await shot('mobile');
 }
 await btn('仅断开本地连接').click();
 assert.equal(await btn('确认断开').isDisabled(),true);
 await page.keyboard.press('Escape');
 await dialog.waitFor({state:'detached'});
 assert.equal((await opc('/connection')).code,code);
 offline=false;
 await btn('重新连接').click();
 await desk.locator('.op-settings').waitFor();
 assert.equal((await opc('/state')).me.code,code);
 offline=true;
 await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
 await panel.waitFor();
 assert.match(await panel.innerText(),/上次同步/);
 hub.revoke(code);
 await btn('刷新',desk).click();
 await panel.waitFor();
 await btn('恢复原号').click();
 await dialog.waitFor();
 await shot('restore');
 const ticket=dialog.locator('input[type=password]');
 const example='https://example.invalid/#join='+'Q'.repeat(43);
 await ticket.fill(example);
 assert.ok(await btn('确认恢复原号').isDisabled());
 await btn('小星星操作提示',dialog).click();
 const help=page.locator('.biin-star-panel');
 await help.getByText('恢复协作连接',{exact:true}).waitFor();
 assert.equal(await help.getByText('生成 AI 示例').count(),0);
 await btn('关闭操作提示').click();
 assert.equal(await ticket.inputValue(),example);
 await btn('取消').click();
 await btn('仅断开本地连接').click();
 await dialog.locator('input[type=checkbox]').check();
 await btn('确认断开').click();
 await panel.getByText('本地已断开',{exact:true}).waitFor();
 assert.equal(await opc('/connection'),null);
 offline=false;
 await btn('恢复原号').click();
 await ticket.fill(hub.invite());
 await btn('确认恢复原号').click();
 await dialog.getByText(/邀请与原柏应号不符/).waitFor();
 assert.equal(hub.list().length,1);
 await ticket.fill(hub.invite({restore:code}));
 await btn('确认恢复原号').click();
 await desk.locator('.op-settings').waitFor();
 assert.match(await desk.innerText(),/样片工作室/);
 assert.equal((await opc('/state')).me.code,code);
 hub.revoke(code);
 await btn('刷新',desk).click();
 await panel.getByText('中台已解除接入',{exact:true}).waitFor();
 // Only display a fictional, non-routable public address in the illustration.
 if(process.env.BIIN_GUIDE_CAPTURE==='1'){
  await panel.locator('.op-recovery-id small').last().evaluate(e=>e.textContent='https://network.example');
  assert.doesNotMatch(await panel.innerText(),/localhost|127\.0\.0\.1|#join|#setup/);
  await guideDetail(panel,'networkRecovery','恢复原号','恢复原号','认准原柏应号。用运营中台为这个号码生成的恢复邀请接回历史。');
 }
 await btn('更换连接').click();
 await ticket.fill(hub.invite({reserve:'654321'}));
 assert.ok(await btn('确认更换').isDisabled());
 await dialog.locator('input[type=checkbox]').check();
 await btn('确认更换').click();
 await desk.locator('.op-settings').waitFor();
 assert.equal((await opc('/state')).me.code,'654321');
 assert.equal(hub.list().length,2);
 assert.deepEqual(errors,[]);
});
