// Isolated compatibility check for the original cloud ledger served at /ledger/.
// Exercise the same loopback bridge as the desktop clients, with a fixture upstream.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import {pipeline} from 'node:stream';
import desktop from '../install/connection.cjs';
import {useServer} from './reimbursement-fixture.mjs';
import {inspectBackup} from '../desktop/backup.mjs';

await useServer(async h=>{
 await h.upload('sample.png',8);
 const proxy=http.createServer((req,res)=>{
  if(req.url==='/ledger/access/'){res.writeHead(302,{location:'/ledger/'});res.end();return}
  if(req.url==='/ledger/account-session.js'){res.writeHead(200,{'content-type':'application/javascript'});res.end('');return}
  const headers={...req.headers,...h.web,host:'127.0.0.1:'+h.port};
  if(req.headers.origin)headers.origin='http://'+headers.host;
  const request=http.request('http://'+headers.host+req.url.slice(7),{method:req.method,headers},response=>{
   res.writeHead(response.statusCode,response.headers);pipeline(response,res,()=>{});
  });
  request.on('error',()=>res.destroy());req.pipe(request);
 });
 const address=await desktop.listen(proxy);
 const bridge=await desktop.bridge({profile:{kind:'cloud',address},transport:http,agent:new http.Agent()});
 const browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE||undefined,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
  const page=await browser.newPage({acceptDownloads:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(10000);
  await page.goto(bridge.open());
  const settings=()=>page.getByRole('button',{name:'公司与设置',exact:true}).click();
  await settings();
  const panel=page.locator('.offline-panel');
  const started=page.waitForResponse(r=>r.url().endsWith('/api/backup/export')&&r.request().method()==='POST');
  await panel.getByRole('button',{name:/导出完整备份/}).click();
  assert.equal((await started).status(),202);
  await page.reload();
  await settings();
  const save=panel.getByRole('button',{name:'下载到本机',exact:true});
  const [received]=await Promise.all([page.waitForEvent('download'),save.click()]);
  assert.match(received.suggestedFilename(),/\.flbackup$/);
  const recovered=path.join(h.dir,'legacy-download.flbackup');
  await received.saveAs(recovered);
  const result=inspectBackup(recovered);
  try{assert.equal(result.files,1);assert.ok(result.records>=4)}finally{result.zip.close()}
  await page.getByRole('button',{name:'云端 · 小柏联动'}).click();
  await page.locator('#fl-save-backup').waitFor({state:'visible'});
  assert.match(await page.locator('#fl-backup-status').textContent(),/1 个附件/);
  assert.deepEqual(errors,[]);
  console.log('PASS ledger settings → background export → refresh → desktop bridge download → archive inspection → legacy panel');
 }finally{
  await browser.close();bridge.close();proxy.close();proxy.closeAllConnections();
 }
});
