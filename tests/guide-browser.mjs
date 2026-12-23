import {chromium} from 'playwright';
import {test} from 'node:test';
import {X509Certificate} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import desktop from '../install/connection.cjs';
import {firstOwnerFixture, firstOwnerForm} from './first-owner-https-fixture.mjs';

const dir=new URL('../cloud/public/guide/',import.meta.url);
const version=JSON.parse(fs.readFileSync(new URL('../docs/guide-version.json',import.meta.url)));
async function start(t,app){
 const executablePath=process.env.BROWSER_EXECUTABLE||(fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined);
 const browser=await chromium.launch({executablePath,headless:true,args:['--ignore-certificate-errors-spki-list='+app.spki]});
 t.after(()=>browser.close());
 const page=await browser.newPage({acceptDownloads:true,viewport:{width:1350,height:920}});
 page.setDefaultTimeout(8000);
 return page;
}
async function pdf(page){
 const downloaded=page.waitForEvent('download');
 await page.getByRole('link',{name:'导出 PDF'}).click();
 const file=await downloaded;
 assert.ok(fs.readFileSync(await file.path()).equals(fs.readFileSync(new URL('manual.pdf',dir))));
}

test('外链匿名阅读、AI 跨篇导航、搜索、手机图解和整本 PDF 匹配，无账套请求',{timeout:60000},async t=>{
 const app=await firstOwnerFixture(t);
 if(!app)return;
 const page=await start(t,app);
 const errors=[],unexpected=[],images=new Set();
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 await page.route('**/*',r=>{
  const url=new URL(r.request().url());
  if(url.origin!==app.origin||!url.pathname.startsWith('/ledger/guide/')||url.search){
   unexpected.push(url.pathname);
   return r.abort();
  }
  if(url.pathname.endsWith('.png'))images.add(url.pathname);
  return r.continue();
 });
 await page.goto(app.origin+'/ledger/guide/#intelligence');
 const sheet=page.locator('.og34-sheet');
 await sheet.getByRole('heading',{name:'一条广告片，哪些事可以交给 AI？'}).waitFor();
 assert.equal(await sheet.locator('.og34-route button').count(),0);
 await sheet.getByRole('button',{name:'调整项目预算'}).click();
 await page.waitForURL('**/#budget');
 await page.goBack();
 await sheet.getByText('哪些事情还需要我确认？').click();
 await sheet.getByText(/AI 提供草稿和建议/).waitFor();
 await page.getByLabel('搜索使用指南').fill('迁移');
 await page.locator('.og34-result').first().click();
 await page.waitForURL('**/#migrate');
 await page.reload();
 await sheet.getByText('换云服务商，直接搬到空白服务器').waitFor();
 await sheet.getByRole('button',{name:'放大示例图 · 搬到空白服务器'}).waitFor();
 await page.goto(app.origin+'/ledger/guide/#reset');
 await sheet.getByText('已有数据挡住导入时，怎样安全清空？').waitFor();
 await sheet.getByRole('button',{name:'放大示例图 · 重置工作台'}).waitFor();
 await pdf(page);
 await page.setViewportSize({width:375,height:812});
 const select=page.getByLabel('选择指南章节');
 const ids=await select.locator('option').evaluateAll(list=>list.map(el=>el.value));
 assert.equal(ids.length,version.topics);
 for(const id of ids){
  await select.selectOption(id);
  await page.waitForURL('**/#'+id);
  await sheet.locator('img').evaluateAll(imgs=>Promise.all(imgs.map(im=>im.decode())));
  assert.ok(await sheet.locator('.gm-example,.gm-flow').count(),id);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),id+' horizontal overflow');
 }
 assert.equal(images.size,version.images);
 await select.selectOption('lead');
 await sheet.locator('.gm-enlarge').first().click();
 await page.getByRole('dialog').getByRole('button',{name:'关闭示例图'}).click();
 await page.locator('.gm-share').click();
 await page.getByRole('dialog').getByText(/当前使用本机或内网地址/).waitFor();
 assert.equal((await page.context().cookies()).length,0);
 assert.deepEqual(unexpected,[]);
 assert.deepEqual(errors,[]);
});

test('登录后的桌面云端连接版只分享远端 HTTPS 域名与公开章节，账号参数不外传',{timeout:55000},async t=>{
 const app=await firstOwnerFixture(t);
 if(!app)return;
 const pin=new X509Certificate(fs.readFileSync(path.join(path.dirname(app.dataRoot),'tls.crt'))).fingerprint256;
 const client=await desktop.verify(desktop.parse('cloud',{address:app.origin,pin}).profile);
 const bridge=await desktop.bridge(client);
 t.after(()=>bridge.close());
 const page=await start(t,app);
 fs.writeFileSync(path.join(app.dataRoot,'bridge.secret'),app.bearer.Authorization.slice(7),{flag:'wx',mode:0o600});
 try{await page.goto(bridge.open('#setup='+await app.issue()))}catch{throw Error('临时工作台创建失败')}
 for(const [name,value] of Object.entries({...firstOwnerForm,confirmPassword:firstOwnerForm.password}))
  await page.locator('input[name="'+name+'"]').fill(value);
 const press=name=>page.getByRole('button',{name,exact:true}).click();
 await press('创建工作台');
 await page.locator('.sidebar').getByRole('button',{name:'使用指南'}).click();
 assert.equal(await page.getByRole('link',{name:'导出 PDF'}).getAttribute('href'),'/ledger/api/guide/manual.pdf');
 await pdf(page);
 await press('分享指南');
 await page.getByRole('dialog').getByText(/当前使用本机或内网地址/).waitFor();
 await press('关闭分享');
 const host='https://desk.example.org:8443';
 await page.evaluate(origin=>{window.BAICE_PUBLIC_ORIGIN=origin},host);
 await press('AI 能帮我做什么？');
 await press('分享指南');
 const field=page.getByLabel('指南外链');
 assert.equal(await field.inputValue(),host+'/ledger/guide/');
 await page.getByLabel(/当前这篇/).check();
 assert.equal(await field.inputValue(),host+'/ledger/guide/#intelligence');
 await page.context().grantPermissions(['clipboard-write','clipboard-read']);
 await press('复制链接');
 await page.getByText('链接已复制，可以发送给同事了。').waitFor();
 assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),host+'/ledger/guide/#intelligence');
 await press('关闭分享');
 await page.evaluate(origin=>{window.BAICE_PUBLIC_ORIGIN=origin+'/?invalid=1'},host);
 await press('回到入门示例');
 await press('分享指南');
 assert.equal(await field.count(),0);
 await press('关闭分享');
 await page.locator('.og34-route button').click();
 await page.locator('.og34').waitFor({state:'detached'});
});
