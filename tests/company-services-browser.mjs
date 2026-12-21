// Run after npm run build:workspace. All upstream responses and secrets are synthetic.
import {queryQcc} from '../lib/qcc.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {chromium} from 'playwright';
import {openHub,hubServer} from '../network/hub.mjs';
import {firstOwnerFixture,firstOwnerForm} from './first-owner-https-fixture.mjs';

const click=(scope,name)=>scope.getByRole('button',{name,exact:true}).click();
const secret=()=>randomBytes(24).toString('hex');
const studio='虚构工作室甲';
const company={name:'示例映像有限公司',creditCode:'913100000000000000',status:'存续',legalPerson:'演示人'};
const wait=(scope,text)=>scope.getByText(text,{exact:true}).first().waitFor();

test('Chromium · 工作台查询和中台服务授权、限额及撤权', {timeout:70000},async t=>{
 const app=await firstOwnerFixture(t);
 if(!app)return;
 const directory=mkdtempSync(join(tmpdir(),'biin-company-browser-'));
 const queries=[],subjects=[],errors=[],credentials=Array.from({length:5},secret);
 let hub;
 const server=hubServer(new Proxy({}, {get:(_,key)=>hub[key]}));
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 t.after(async()=>{
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  hub?.close();
  rmSync(directory,{recursive:true,force:true,maxRetries:3});
 });
 const origin='http://127.0.0.1:'+server.address().port;
 hub=openHub(directory,{origin,query:async input=>{
  queries.push(input.scene);subjects.push(input.keyword);
  return queryQcc(input,async url=>{
   const info={Name:company.name,CreditCode:company.creditCode,OperName:company.legalPerson,Status:company.status};
   const route=new URL(url).pathname;
   if(route==='/ECIV4/GetBasicDetailsByName')return Response.json({Status:'200',Result:info});
   let data={...info};
   if(route==='/RiskControl/Scan'){
    const counters=['TaxIllegal','TaxAbnormal','TaxHurry','TaxReminder','ShiXin','ZhiXing','Exception','ChattelMortgage',
     'Liquidation','EquityPledge','SeriousIllegal','EquityFreeze','JudicialSale','Bankruptcy','Sumptuary','EnvPunishment','PublicSecurityNotice','AdminPenalty'];
    data={...data,InsuredCount:'23',TaxCreditList:[{Year:'2025',Level:'B'}],TaxOweNotice:{TotalCount:'1'},
     ...Object.fromEntries(counters.map(key=>[key,{TotalCount:'0'}]))};
   }else if(route==='/EnterpriseInfo/Verify'||route==='/CustomerDueDiligence/KYC'){
    data={...data,InsuredCount:route==='/EnterpriseInfo/Verify'?'21':'22'};
   }else throw Error('不可使用未授权接口');
   return Response.json({Status:'200',Result:{VerifyResult:1,Data:data}});
  });
 },chat:async()=>{throw Error('此测试不允许主动调用豆包')}});
 const executablePath=process.env.BROWSER_EXECUTABLE||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined);
 const browser=await chromium.launch({headless:true,executablePath,args:['--ignore-certificate-errors-spki-list='+app.spki]});
 t.after(()=>browser.close());
 const admin=await browser.newPage(),opc=await browser.newPage();
 for(const page of [admin,opc]){
  page.setDefaultTimeout(7000);
  page.on('pageerror',e=>errors.push(e.message));
 }
 try{await opc.goto(app.origin+'/ledger/access/#setup='+await app.issue())}catch{throw Error('工作台私密开通页不可用')}
 for(const [field,value] of Object.entries({...firstOwnerForm,confirmPassword:firstOwnerForm.password})){
  await opc.locator('input[name="'+field+'"]').fill(value);
 }
 await click(opc,'创建工作台');
 await opc.locator('.bw-home').waitFor();
 await opc.evaluate(invitation=>window.filmledger.opc('/join',invitation),{invitation:hub.invite(),name:studio});
 try{await admin.goto(hub.issueSetup())}catch{throw Error('中台开通页不可用')}
 const pw=secret();
 await admin.locator('input[name=password]').fill(pw);
 await admin.locator('input[name=check]').fill(pw);
 await click(admin,'开通并登录');
 await click(admin,'服务授权');
 const form=admin.locator('#by-dialog');
 async function setKey(provider,key,second){
  await click(admin,'配置'+provider);
  await form.locator('[name=key]').fill(key);
  if(second)await form.locator('[name=secret]').fill(second);
  await click(form,'保存凭据');
  await form.waitFor({state:'hidden'});
  assert.ok(!(await admin.content()).includes(key));
 }
 await setKey('企查查',credentials[0],credentials[1]);
 await setKey('豆包',credentials[2]);
 await click(admin,'管理授权');
 await form.locator('[name=qcc]').fill('3');
 await form.locator('[name=doubao]').fill('1');
 await form.locator('[name=terms]').check();
 await click(form,'保存授权');
 await wait(form,'开通企查查时，请至少勾选一项允许的查询。');
 for(const [id,number] of Object.entries({search:410,verify:2001,identity:2003,risk:2006,report:2006})){
  const label=await form.locator('[name='+id+']').evaluate(e=>e.closest('label').textContent);
  assert.ok(label.includes(String(number)));
 }
 for(const key of ['search','identity','risk','report'])await form.locator('[name='+key+']').check();
 await click(form,'保存授权');
 await form.waitFor({state:'hidden'});
 await wait(admin,'0 / 3 次');
 await click(opc,'公司与设置');
 const settings=opc.locator('#company-services');
 await settings.locator('summary').click();
 await click(settings,'配置自有企查查');
 await settings.getByLabel('企查查 API Key').fill(credentials[3]);
 await settings.getByLabel('企查查 Secret').fill(credentials[4]);
 await click(settings,'保存凭据');
 await wait(settings,'企查查凭据已保存，尚未发起付费查询。');
 assert.equal(await settings.locator('input[type=password]').count(),0);
 opc.once('dialog',d=>d.accept());
 await click(settings,'清除凭据');
 await wait(settings,'已清除工作台自有企查查凭据。');
 await click(settings,'查看中台授权');
 await wait(settings,'已读取当前工作室的中台授权。');
 for(const name of ['企查查','豆包']){
  await settings.getByLabel(name+'使用来源').selectOption('hub');
  const button=settings.getByRole('button',{name:'确认切换'+name});
  assert.equal(await button.isDisabled(),true);
  await settings.locator('.qcc-consent input').check();
  await button.click();
  await wait(settings,name+'已切换到柏应中台。');
 }
 await wait(opc,'柏应中台 · 按授权使用');
 assert.deepEqual(queries,[]);
 await opc.setViewportSize({width:390,height:844});
 await click(settings,'查询企业');
 const dialog=opc.locator('dialog.qcc-dialog');
 const ask=async()=>{
  await dialog.getByRole('checkbox').check();
  await dialog.locator('button[type=submit]').click();
 };
 await dialog.getByLabel('本地查找').fill('示例映像');
 await dialog.getByLabel('本地查找').press('Enter');
 assert.equal(await dialog.getByLabel('企业全称',{exact:true}).inputValue(),'');
 assert.equal(await dialog.getByRole('button',{name:'查询企查查 · 410'}).isDisabled(),true);
 assert.deepEqual(queries,[]);
 await dialog.getByLabel('企业全称',{exact:true}).fill(company.name);
 await ask();
 await wait(dialog,company.name);
 await click(dialog,'填写核验资料 · 2001');
 assert.equal(await dialog.getByLabel('统一社会信用代码').inputValue(),company.creditCode);
 await ask();
 await dialog.locator('[role=alert]').waitFor();
 assert.deepEqual(queries,['search']);
 await dialog.getByLabel('查询用途').selectOption('identity');
 await ask();
 await wait(dialog,'22 人（年度未提供）');
 await wait(dialog,'2003 · 客户身份识别结果');
 await dialog.getByLabel('查询用途').selectOption('risk');
 await ask();
 await wait(dialog,'2006 · 合作风险排查结果');
 await dialog.getByLabel('查询用途').selectOption('report');
 await ask();
 await wait(dialog,'23 人（年度未提供）');
 await wait(dialog,'本次未提供 参保年度');
 await wait(dialog,'欠税公告 1 条');
 assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 await ask();
 await dialog.getByText(/复用已有结果/).waitFor();
 assert.deepEqual(queries,['search','identity','risk']);
 await dialog.getByLabel('企业全称',{exact:true}).fill('另一家示例有限公司');
 await ask();
 await dialog.getByText(/额度已用完/).waitFor();
 await click(dialog,'关闭企业查询');
 await opc.setViewportSize({width:1220,height:880});
 await click(opc,'商务与客户');
 await click(opc,'记线索');
 const lead=opc.locator('dialog.sl-modal');
 await lead.getByLabel('客户或品牌').fill('示例映像');
 await click(lead,'工商基础查询');
 assert.equal(await dialog.getByLabel('本地查找').inputValue(),'示例映像');
 assert.equal(await dialog.getByLabel('企业全称',{exact:true}).inputValue(),'');
 await dialog.getByLabel('企业全称',{exact:true}).fill(company.name);
 await ask();
 await dialog.getByText(/复用已有结果/).waitFor();
 await click(dialog,'带入草稿');
 assert.equal(await lead.getByLabel('客户或品牌').inputValue(),company.name);
 assert.equal(await opc.evaluate(async()=>(await window.filmledger.agency.overview()).leads.length),0);
 await click(lead,'取消');
 await click(admin,'管理授权');
 await form.locator('[name=qcc]').fill('4');
 await form.locator('[name=verify]').check();
 await form.locator('[name=terms]').check();
 await click(form,'保存授权');
 await form.waitFor({state:'hidden'});
 await click(opc,'公司与设置');
 await settings.locator('summary').click();
 await click(settings,'查询企业');
 await dialog.getByLabel('查询用途').selectOption('verify');
 await dialog.getByLabel('企业全称',{exact:true}).fill(company.name);
 await dialog.getByLabel('统一社会信用代码').fill(company.creditCode);
 await ask();
 await wait(dialog,'21 人（年度未提供）');
 await click(admin,'管理授权');
 await form.locator('[name=qcc]').fill('0');
 await form.locator('[name=doubao]').fill('0');
 await click(form,'保存授权');
 await form.waitFor({state:'hidden'});
 await ask();
 await dialog.getByText(/未授权|授权已变更/).waitFor();
 assert.deepEqual(queries,['search','identity','risk','verify']);
 assert.deepEqual(subjects,Array(4).fill(company.name));
 // A source switch on another device must invalidate the dialog's prior consent.
 await opc.evaluate(()=>window.filmledger.opc('/providers',{action:'source',provider:'qcc',source:'local',confirmed:true}));
 await ask();
 await dialog.getByText(/查询来源已变更/).waitFor();
 assert.deepEqual(queries,['search','identity','risk','verify']);
 await click(dialog,'关闭企业查询');
 for(const key of credentials)assert.ok(!(await opc.content()).includes(key)&&!app.logs().includes(key));
 assert.deepEqual(errors,[]);
});
