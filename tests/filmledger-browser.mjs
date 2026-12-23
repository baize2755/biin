// Two independent loopback HTTPS servers and a real download between them.
// Run after npm run build:workspace. No external data, accounts or services.
import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {firstOwnerFixture,firstOwnerForm} from './first-owner-https-fixture.mjs';
import {filmledgerSource} from './filmledger-source.mjs';
import {ledgerSnapshot} from '../desktop/store.mjs';
import {inspectBackup} from '../desktop/backup.mjs';
import {calculate} from '../lib/ledger.mjs';

const button=(root,name)=>root.getByRole('button',{name,exact:true});
const large=process.env.BIIN_TEST_LARGE_IMPORT==='1';
const endpoint='/ledger/api/maintenance/filmledger';

test('跨服务器 · 从片场账本备份试导入、确认、对账，导出后搬到另一个工作台',{timeout:large?360000:120000},async t=>{
 const first=await firstOwnerFixture(t),second=await firstOwnerFixture(t);
 if(!first||!second)return;
 const executablePath=process.env.BROWSER_EXECUTABLE||'/usr/bin/chromium';
 const browser=await chromium.launch({headless:true,executablePath,args:['--ignore-certificate-errors-spki-list='+[first.spki,second.spki].join(',')]});
 t.after(()=>browser.close());
 const tmp=path.dirname(first.dataRoot),n=large?16:2;
 const {file,records}=filmledgerSource(tmp,n,17*1024*1024,{legacyRecords:true});
 const bill=records.find(r=>r.kind==='projectReimbursement');
 const initial=fs.readFileSync(path.join(tmp,'source','data','attachments',records.find(r=>r.attachments)?.attachments[0].id));
 const page=await browser.newPage({viewport:{width:1320,height:990},locale:'zh-CN'});
 const allowed=[first.origin,second.origin];
 await page.route('**/*',r=>allowed.includes(new URL(r.request().url()).origin)?r.continue():r.abort());
 const errors=[],writes=[];
 let chunks=0;
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{
  if(r.url().endsWith(endpoint+'/chunk'))chunks++;
  if(r.url().endsWith(endpoint)&&r.method()==='POST')writes.push(r.postDataJSON().action);
 });
 page.setDefaultTimeout(large?90000:20000);
 const desk=page.getByRole('region',{name:'工作台与备份'});
 const wizard=page.getByRole('region',{name:'导入片场账本'});
 const shot=async(name,area=wizard)=>{
  if(!process.env.BIIN_TEST_SCREENSHOTS)return;
  await page.evaluate(()=>document.fonts.ready);
  await area.screenshot({path:path.join(process.env.BIIN_TEST_SCREENSHOTS,name+'.png'),animations:'disabled'});
 };
 async function open(){
  await button(page,'公司与设置').first().click();
  await desk.getByText('高级维护',{exact:true}).click();
  await button(desk,'导入片场账本').waitFor();
 }
 async function setup(app,brand){
  try{await page.goto(app.origin+'/ledger/access/#setup='+await app.issue())}catch{throw Error('无法打开隔离开通页')}
  for(const [name,value] of Object.entries({...firstOwnerForm,brand,confirmPassword:firstOwnerForm.password})){
   await page.locator('input[name="'+name+'"]').fill(value);
  }
  await button(page,'创建工作台').click();
  await open();
  assert.ok((await desk.innerText()).includes('只搬账套'));
 }
 function read(app){
  const db=new DatabaseSync(path.join(app.dataRoot,'data','filmledger.sqlite3'),{readOnly:true});
  try{return ledgerSnapshot(db)}finally{db.close()}
 }
 async function choose(filename){
  await wizard.locator('input[accept=".flbackup"]').setInputFiles(filename);
  await button(wizard,'检查备份').click();
 }
 function redacted(text){
  assert.ok(!text.includes(bill.externalBankEnvelope));
  assert.doesNotMatch(text,/externalBankEnvelope|0000000012345678|测试垫付人|样例银行/);
 }
 async function checkNotice(){
  const notice=await wizard.innerText();
  assert.match(notice,/收款资料/);
  assert.match(notice,/\b1\s*张/);
  redacted(await wizard.innerHTML());
 }
 async function checkPrivateFields(app,result){
  assert.deepEqual(result.records.find(r=>r.id===bill.id),bill);
  const history=result.audit.filter(a=>a.record_id===bill.id);
  assert.equal(history.length,2);
  for(const value of history.flatMap(a=>[a.before,a.after]).filter(Boolean))
   assert.equal(JSON.parse(value).externalBankEnvelope,bill.externalBankEnvelope);
  assert.ok(result.audit.some(a=>a.action==='manualDelete'&&a.before==='{}'&&a.after===''));
  const cookies=await page.context().cookies(app.origin+'/ledger/api/data');
  const headers={Cookie:cookies.map(c=>c.name+'='+c.value).join('; ')};
  async function readPublic(route){
   const {status,data}=await app.public('/ledger/api/'+route,{headers});
   assert.equal(status,200);
   redacted(JSON.stringify(data));
   return data;
  }
  const visible=await readPublic('data');
  assert.ok(visible.records.some(r=>r.id===bill.id));
  const audit=await readPublic('data?audit=1');
  assert.equal(audit.audit.filter(a=>a.recordId===bill.id).length,history.length);
  const detail=await readPublic('reimbursements?id='+bill.id);
  assert.deepEqual(detail.bankAccount,{unavailable:true});
 }
 async function preview(){
  await wizard.getByText('检查通过，尚未写入').or(wizard.getByRole('alert')).first().waitFor();
  assert.equal(await wizard.getByRole('alert').count(),0,await wizard.innerText());
  assert.ok(await button(wizard,'确认导入').isDisabled());
  await checkNotice();
 }
 async function confirm(password){
  await wizard.getByLabel('当前工作台登录密码').fill(password);
  await wizard.getByLabel('我已核对备份和目标工作台').check();
  await button(wizard,'确认导入').click();
 }
 async function validate(app,brand){
  await wizard.getByText('导入完成',{exact:true}).or(wizard.getByRole('alert')).first().waitFor();
  assert.equal(await wizard.getByRole('alert').count(),0,await wizard.innerText());
  await checkNotice();
  const result=read(app);
  await checkPrivateFields(app,result);
  assert.equal(result.records.find(r=>r.kind==='settings').workspaceName,brand);
  assert.equal(result.records.length,records.length);
  assert.deepEqual(calculate(result.records).balance,calculate(records).balance);
  assert.equal(result.uploads.length,n);
  assert.equal(result.audit.filter(a=>a.action==='import-filmledger').length,app===first?1:2);
  for(const item of result.uploads)assert.equal(fs.statSync(path.join(app.dataRoot,'data','attachments',item.id)).size,item.size);
  const linked=result.records.find(r=>r.attachments?.length).attachments[0].id;
  assert.ok(initial.equals(fs.readFileSync(path.join(app.dataRoot,'data','attachments',linked))));
  const protectedDir=path.join(app.dataRoot,'auto-backups');
  const files=fs.readdirSync(protectedDir).filter(name=>name.startsWith('before-filmledger-'));
  assert.equal(files.length,1);
  const backup=inspectBackup(path.join(protectedDir,files[0]));
  try{assert.equal(backup.records,1);assert.equal(backup.data.records[0].workspaceName,brand)}finally{backup.zip.close()}
  assert.ok(!app.logs().includes(firstOwnerForm.password));
 }
 const sample='示例影像工作室';
 await setup(first,sample);
 await shot('01-maintenance',desk);
 await button(desk,'导入片场账本').click();
 const picker=wizard.locator('input[accept=".flbackup"]');
 await picker.setInputFiles({name:'错误格式.baice',mimeType:'application/octet-stream',buffer:Buffer.from('sample')});
 await wizard.getByText(/这是柏应的整套备份/).waitFor();
 assert.equal(writes.length,0);
 await picker.setInputFiles(file);
 await shot('02-file');
 await button(wizard,'检查备份').click();
 await preview();
 assert.ok(chunks>8);
 assert.equal(read(first).records.length,1);
 await shot('03-preview');
 await page.setViewportSize({width:375,height:840});
 assert.ok(await wizard.evaluate(e=>e.scrollWidth<=e.clientWidth));
 await shot('04-mobile');
 await page.setViewportSize({width:1320,height:990});
 await confirm('QA-bad-password-92');
 await wizard.getByRole('alert').waitFor();
 assert.match(await wizard.innerText(),/密码不正确/);
 assert.equal(read(first).records.length,1);
 await confirm(firstOwnerForm.password);
 await validate(first,sample);
 await shot('05-success');
 await button(wizard,'刷新工作台').click();
 await page.waitForLoadState('domcontentloaded');
 await open();
 await button(desk,'导入片场账本').click();
 const partCount=chunks;
 await choose(file);
 await wizard.getByRole('alert').waitFor();
 assert.match(await wizard.innerText(),/已有业务/);
 assert.equal(chunks,partCount);
 await button(wizard,'取消').click();
 await button(desk,'导出账套文件').click();
 const wait=page.waitForEvent('download');
 await desk.getByRole('link',{name:'下载账套文件'}).click();
 const download=await wait;
 const copy=path.join(tmp,'新服务器演练.flbackup');
 await download.saveAs(copy);
 assert.match(download.suggestedFilename(),/\.flbackup$/);
 await setup(second,'示例工作台乙');
 await button(desk,'导入片场账本').click();
 await choose(copy);
 await preview();
 await confirm(firstOwnerForm.password);
 await validate(second,'示例工作台乙');
 assert.equal(read(first).records.find(r=>r.kind==='settings').workspaceName,sample);
 assert.equal(writes.filter(v=>v==='confirm').length,3);
 assert.deepEqual(errors,[]);
 t.diagnostic('示例包 '+Math.round(fs.statSync(file).size/1048576)+' MiB，两次共 '+chunks+' 个分段。');
});
