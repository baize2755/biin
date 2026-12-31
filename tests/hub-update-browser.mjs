import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {chromium} from 'playwright';

// Run the real owner console in a private browser context. Every response, including
// package verification and the restart, is synthetic. No network traffic leaves it.
test('中台自身升级 · 主管理员上传、确认、恢复和窄屏', {timeout:45000}, async t=>{
 const executablePath=process.env.BROWSER_EXECUTABLE||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined);
 const browser=await chromium.launch({headless:true,executablePath});
 t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1280,height:900}});
 page.setDefaultTimeout(4000);
 const base='https://console.biin.test/admin/',csrf='synthetic-session',errors=[],calls=[];
 const idle={enabled:true,currentVersion:'3.6.2',status:'idle',message:''};
 const staged={...idle,status:'staged',version:'3.6.3',sha256:'a'.repeat(64),size:1024*650,
  notes:'改善慢速网络下的工作台更新下载。',updatedAt:'2026-06-15T04:00:00Z'};
 const file={name:'hub.biinhub',mimeType:'application/octet-stream',buffer:Buffer.from([0,255,42])};
 let role='owner',state={...idle,enabled:false,message:'更新程序尚未就绪。'},rejectUpload=true,disconnect=false,expired=false,reads=0;
 const item={name:'BIIN 示例',group:'ota',types:['bup']};
 const json={
  state:{now:'2026-06-15T04:00:00Z',members:[],orders:[]},
  'releases/list':{fingerprint:'0'.repeat(64),platforms:{workspace:item},items:Array.from({length:10},(_,i)=>({
    id:'sample'+i,name:'biin.bup',platform:'workspace',size:12345678,at:'2026-06-15T04:00:00Z',
    notes:'工作台演示说明',version:'3.6.'+(10-i),withdrawn:i===8,sha256:'1'.repeat(64)
   }))}
 };
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const req=route.request(),uri=req.url(),key=uri.startsWith(base)?uri.slice(base.length):null;
  if(['','control-panel.mjs','release-panel.mjs','control-panel.css','release-panel.css'].includes(key)){
   return route.fulfill({path:fileURLToPath(new URL('../network/'+(key||'control.html'),import.meta.url))});
  }
  if(key==='session')return route.fulfill({json:{admin:{username:'owner-qa',role},csrf}});
  if(Object.hasOwn(json,key))return route.fulfill({json:json[key]});
  if(key==='hub-upgrade/status'&&req.method()==='GET'){
   reads++;
   return expired?route.fulfill({status:401,json:{error:'请登录'}}):route.fulfill({json:state});
  }
  if(['hub-upgrade/upload','hub-upgrade/cancel','hub-upgrade/apply'].includes(key)){
   const action=key.split('/')[1];
   calls.push(action);
   if(req.method()!=='POST'||req.headers()['x-baoying-csrf']!==csrf)errors.push('Invalid POST '+action);
   if(action==='upload'){
    if(req.headers()['content-type']!==file.mimeType||!file.buffer.equals(req.postDataBuffer()))errors.push('Invalid file');
    if(rejectUpload)return route.fulfill({status:403,json:{error:'升级包签名不匹配。'}});
    state=staged;
   }else{
    if(req.postData()!==JSON.stringify({sha256:staged.sha256}))errors.push('Invalid digest');
    state=action==='cancel'?idle:{...staged,status:'queued',message:'升级已提交。请勿重复操作。'};
    if(disconnect)return route.abort();
   }
   return route.fulfill({json:state});
  }
  errors.push('Unexpected request '+uri);
  return route.abort();
 });
 const shot=async name=>{
  const dir=process.env.BY_HUB_UPGRADE_SHOTS;
  if(dir)await page.screenshot({path:dir+'/'+name+'.png'});
 };
 const button=name=>page.getByRole('button',{name,exact:true});
 await page.goto(base);
 await button('版本发布').click();
 const draft=page.locator('.brp-form [name=notes]');
 await draft.fill('未提交的工作台发布说明');
 const history=page.locator('.brp-history article');
 assert.equal(await history.count(),4);
 await shot('releases');
 await button('下一页').click();
 assert.match(await history.first().innerText(),/3\.6\.6/);
 await button('下一页').click();
 assert.equal(await history.count(),2);
 assert.ok(await button('下一页').isDisabled());
 await page.locator('[data-history]').selectOption('withdrawn');
 assert.equal(await history.count(),1);
 assert.equal(await history.getByText('撤回发布').count(),0);
 await page.locator('[data-history]').selectOption('all');
 assert.equal(await draft.inputValue(),'未提交的工作台发布说明');
 assert.equal(reads,0);
 const open=button('中台自身升级'),panel=page.locator('dialog.brp-hub[open]');
 const refresh=button('刷新状态'),picker=panel.locator('input[type=file]');
 const upload=button('上传并校验'),apply=button('确认升级中台');
 const see=text=>panel.getByText(text).first().waitFor();
 await open.click();
 await see('暂时无法升级');
 await panel.locator('summary').click();
 await see('只需配置一次');
 assert.equal(await picker.count(),0);
 await shot('disabled');
 state={...idle,enabled:false,message:'另一场会话正在准备升级，请稍后再试。'};
 await refresh.click();
 await see('另一场会话');
 assert.equal(await picker.count(),0);
 state={...staged,sha256:'invalid'};
 await refresh.click();
 await see('暂时无法核实中台状态');
 assert.equal(await apply.count(),0);
 state=idle;
 await refresh.click();
 await picker.waitFor();
 await shot('choose');
 await picker.setInputFiles({...file,name:'studio.bup'});
 await see('请选择中台专用');
 assert(await upload.isDisabled());
 await picker.setInputFiles({...file,buffer:Buffer.alloc(0)});
 await see('文件为空');
 await picker.evaluate(input=>{
  const transfer=new DataTransfer();
  transfer.items.add(new File([new Uint8Array(24*1024*1024+1)],'too-large.biinhub'));
  input.files=transfer.files;
  input.dispatchEvent(new Event('change'));
 });
 assert(await upload.isDisabled());
 await see('超过 24 MiB');
 await picker.setInputFiles(file);
 assert.deepEqual(calls,[]);
 await upload.click();
 await see('升级包签名不匹配');
 assert.equal(await apply.count(),0);
 rejectUpload=false;
 await refresh.click();
 await picker.setInputFiles(file);
 await upload.click();
 await see('来源签名与文件完整性已验证');
 assert(await apply.isDisabled());
 await shot('verify');
 await panel.getByRole('checkbox').check();
 await panel.locator('[data-help]').focus();
 await page.keyboard.press('Enter');
 await page.locator('#by-help').waitFor();
 await button('关闭提示').click();
 assert(await panel.getByRole('checkbox').isChecked());
 await page.keyboard.press('Escape');
 await panel.waitFor({state:'detached'});
 assert.equal(await draft.inputValue(),'未提交的工作台发布说明');
 await open.click();
 await apply.waitFor();
 assert(await apply.isDisabled());
 await button('移除升级包').click();
 await picker.waitFor();
 assert.deepEqual(calls,['upload','upload','cancel']);
 await page.setViewportSize({width:390,height:844});
 await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
 await picker.setInputFiles(file);
 await upload.click();
 await apply.waitFor();
 await shot('verify-mobile');
 await panel.locator('summary').click();
 await see('状态更新于');
 for(const [width,height] of [[390,844],[768,1024],[844,390],[320,700]]){
  await page.setViewportSize({width,height});
  assert(await panel.evaluate(p=>p.scrollWidth===p.clientWidth&&document.documentElement.scrollWidth<=innerWidth&&
   [...p.querySelectorAll('button')].every(b=>b.getBoundingClientRect().height>=44)));
 }
 await panel.getByRole('checkbox').check();
 await apply.evaluate(b=>{b.click();b.click()});
 await see('已提交，等待安装');
 assert.equal(await apply.count(),0);
 assert.equal(await picker.count(),0);
 await shot('queued-mobile');
 for(const [status,title] of [['running','中台正在升级'],['rolledBack','已回退到原版本'],['failed','升级未完成'],['success','中台升级成功']]){
  state={...staged,status,currentVersion:status==='success'?staged.version:idle.currentVersion};
  await refresh.click();
  await see(title);
  assert.equal(await apply.count(),0);
 }
 assert.deepEqual(calls,['upload','upload','cancel','upload','apply']);
 state={...staged,notes:'<img src=x onerror=alert(1)>'+'很长的升级说明'.repeat(100)};
 disconnect=true;
 await refresh.click();
 await see('<img');
 assert.equal(await panel.locator('img').count(),0);
 assert(await panel.evaluate(p=>p.scrollWidth===p.clientWidth));
 await panel.getByRole('checkbox').check();
 await apply.click();
 await see('请勿重复提交');
 assert.equal(await apply.count(),0);
 await refresh.click();
 await see('已提交，等待安装');
 assert.equal(calls.filter(c=>c==='apply').length,2);
 expired=true;
 await refresh.click();
 await page.getByText('管理员登录',{exact:true}).waitFor();
 assert.equal(await panel.count(),0);
 role='observer';
 await page.reload();
 await page.locator('.by-graph').waitFor();
 assert.equal(await button('版本发布').count(),0);
 assert.equal(await open.count(),0);
 assert.deepEqual(errors,[]);
});
